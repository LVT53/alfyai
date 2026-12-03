import { rebaseDocumentTyping } from "$lib/components/artifacts/document/document-autosave";
import { parseDocument } from "$lib/shared/artifact-document/blocks";

function blockHashes(markdown: string): Map<string, string> | null {
	const blocks = parseDocument(markdown, { mint: false }).blocks;
	// Without stable ids, a full Restore is the safe way to bring back the text.
	if (blocks.some(({ id }) => !id)) return null;
	return new Map(blocks.map(({ id, hash }) => [id, hash]));
}

export function prepareDocumentHistoryUndo(before: string, after: string) {
	const original = blockHashes(before);
	const applied = blockHashes(after);
	if (!original || !applied) return null;
	const affected = [...new Set([...original.keys(), ...applied.keys()])].filter(
		(id) => original.get(id) !== applied.get(id),
	);
	if (!affected.length) return null;

	function matches(markdown: string): boolean {
		const other = blockHashes(markdown);
		return (
			other !== null &&
			affected.every((id) => other.get(id) === applied?.get(id))
		);
	}

	return {
		matches,
		reverse: (body: string) =>
			rebaseDocumentTyping(after, before, body).markdown,
	};
}
