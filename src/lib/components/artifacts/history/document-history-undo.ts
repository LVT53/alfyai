import {
	fetchArtifact,
	fetchArtifactVersions,
	saveArtifactBody,
} from "$lib/client/api/artifacts";
import { rebaseDocumentTyping } from "$lib/components/artifacts/document/document-autosave";
import { parseDocument } from "$lib/shared/artifact-document/blocks";
import type { RailEntry } from "./rail-model";
import { versionBody } from "./version-bodies";

function blockHashes(markdown: string): Map<string, string> | null {
	const blocks = parseDocument(markdown, { mint: false }).blocks;
	// Without stable ids, a full Restore is the safe way to bring back the text.
	if (blocks.some(({ id }) => !id)) return null;
	return new Map(blocks.map(({ id, hash }) => [id, hash]));
}

/** Undo the moment's changed parts against the current body, after checking every later version. */
export async function undoDocumentHistoryMoment(
	artifactId: string,
	conversationId: string | null,
	entry: RailEntry,
): Promise<{ version: number } | "changed" | "failed"> {
	const { artifact } = await fetchArtifact(artifactId, conversationId);
	const { body, bodyHash, versionNumber } = artifact;
	if (body === null || !bodyHash) return "failed";

	const parentVersionId =
		entry.parentVersionId ??
		(
			await fetchArtifactVersions(
				artifactId,
				conversationId,
				undefined,
				(entry.parentVersionNumber ?? entry.versionNumber - 1) + 1,
			)
		).find(
			(version) =>
				version.versionNumber ===
				(entry.parentVersionNumber ?? entry.versionNumber - 1),
		)?.id;
	if (!parentVersionId) return "failed";

	const readBody = (versionId: string) =>
		versionBody({
			artifactId,
			versionId,
			conversationId,
			// A coalesced latest version must use a different cache entry.
			nowVersionId: "",
			nowHash: "",
		});
	const [before, after] = await Promise.all([
		readBody(parentVersionId),
		versionNumber === entry.versionNumber
			? Promise.resolve(body)
			: readBody(entry.versionId),
	]);
	const original = blockHashes(before);
	const applied = blockHashes(after);
	if (!original || !applied) return "changed";
	const affected = [...new Set([...original.keys(), ...applied.keys()])].filter(
		(id) => original.get(id) !== applied.get(id),
	);
	if (!affected.length) return "changed";

	function matches(markdown: string): boolean {
		const other = blockHashes(markdown);
		return (
			other !== null &&
			affected.every((id) => other.get(id) === applied?.get(id))
		);
	}

	if (!matches(body)) return "changed";
	// Scan from newest to oldest and stop as soon as a later version changed a
	// part, including a change whose words were subsequently changed back.
	let expected = versionNumber - 1;
	while (expected > entry.versionNumber) {
		const page = await fetchArtifactVersions(
			artifactId,
			conversationId,
			undefined,
			expected + 1,
		);
		if (!page.length) return "failed";
		for (const version of page) {
			if (expected <= entry.versionNumber) break;
			if (version.versionNumber !== expected) return "failed";
			if (!matches(await readBody(version.id))) return "changed";
			expected--;
		}
	}
	const merged = rebaseDocumentTyping(after, before, body);
	const saved = await saveArtifactBody(
		artifactId,
		merged.markdown,
		versionNumber,
		conversationId,
		undefined,
		{
			baseHash: bodyHash,
			coalesce: false,
			summaryKind: "undid_alfy_change",
			summaryVersion: entry.versionNumber,
			...(entry.type === "moment" &&
			entry.moment.fold === "alfy_turn" &&
			entry.parentVersionNumber !== null
				? { summaryFromVersion: entry.parentVersionNumber + 1 }
				: {}),
		},
	);
	if (saved.ok) return { version: saved.version };
	return saved.reason === "stale" || saved.reason === "version_conflict"
		? "changed"
		: "failed";
}
