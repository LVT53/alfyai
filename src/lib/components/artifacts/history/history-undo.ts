import {
	fetchArtifact,
	fetchArtifactVersions,
	saveArtifactBody,
} from "$lib/client/api/artifacts";
import type { RailEntry } from "./rail-model";
import { versionBody } from "./version-bodies";

type HistoryReverse = {
	matches: (body: string) => boolean;
	reverse: (body: string) => string | null;
};

/** Undo the moment's changed parts against the current body, after checking every later version. */
export async function undoHistoryMoment(
	artifactId: string,
	conversationId: string | null,
	entry: RailEntry,
	prepare: (before: string, after: string) => HistoryReverse | null,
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
	const change = prepare(before, after);
	if (!change?.matches(body)) return "changed";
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
			if (!change.matches(await readBody(version.id))) return "changed";
			expected--;
		}
	}
	const restoredBody = change.reverse(body);
	if (restoredBody === null) return "changed";
	const saved = await saveArtifactBody(
		artifactId,
		restoredBody,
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
