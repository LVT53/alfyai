import { diffBoards } from "$lib/shared/artifacts/board-diff";
import type { CanvasBody } from "$lib/shared/artifacts/canvas";
import {
	boardJson,
	normalizeCanvasBody,
} from "$lib/shared/artifacts/canvas-body";

function readBoard(json: string): CanvasBody | null {
	const raw: unknown = JSON.parse(json);
	if (
		!raw ||
		typeof raw !== "object" ||
		!("nodes" in raw) ||
		!Array.isArray(raw.nodes)
	)
		return null;
	const { body, dropped, repaired } = normalizeCanvasBody(raw);
	return dropped.nodes.length ||
		dropped.edges.length ||
		dropped.annotations.length ||
		repaired.length
		? null
		: body;
}

function editedIds(before: CanvasBody, after: CanvasBody) {
	const delta = diffBoards(before, after);
	return {
		nodes: new Set([
			...delta.addedNodes,
			...delta.removedNodes,
			...delta.changedNodes,
			...delta.reparentedNodes,
			...delta.movedNodes.map(({ id }) => id),
		]),
		edges: new Set([
			...delta.addedEdges,
			...delta.removedEdges,
			...delta.changedEdges,
		]),
	};
}

function putBack<T extends { id: string }>(
	current: T[],
	before: T[],
	affected: Set<string>,
): T[] {
	const earlier = new Map(
		before.filter(({ id }) => affected.has(id)).map((item) => [item.id, item]),
	);
	const result = current.flatMap((item) => {
		if (!affected.has(item.id)) return [item];
		const replacement = earlier.get(item.id);
		earlier.delete(item.id);
		return replacement ? [replacement] : [];
	});
	return [...result, ...earlier.values()];
}

/** Reverse the whole moment, preserving the current camera, drawings and unrelated edits. */
export function prepareBoardHistoryUndo(beforeJson: string, afterJson: string) {
	const before = readBoard(beforeJson);
	const after = readBoard(afterJson);
	if (!before || !after) return null;
	const affected = editedIds(before, after);
	if (!affected.nodes.size && !affected.edges.size) return null;

	// The words or position of a changed arrow's endpoints are part of the guard.
	const guarded = new Set(affected.nodes);
	for (const { id, source, target } of [...before.edges, ...after.edges]) {
		if (!affected.edges.has(id)) continue;
		guarded.add(source);
		guarded.add(target);
	}

	return {
		matches(json: string): boolean {
			const board = readBoard(json);
			if (!board) return false;
			const edits = editedIds(after, board);
			return (
				![...edits.nodes].some((id) => guarded.has(id)) &&
				![...edits.edges].some((id) => affected.edges.has(id))
			);
		},
		reverse(json: string): string | null {
			const current = readBoard(json);
			if (!current) return null;
			const restored = {
				...current,
				nodes: putBack(current.nodes, before.nodes, affected.nodes),
				edges: putBack(current.edges, before.edges, affected.edges),
			};
			const normalized = readBoard(boardJson(restored));
			// A later arrow or frame can make the reversal unsafe, even though
			// the changed blocks themselves still match.
			if (
				!normalized ||
				diffBoards(restored, normalized).reparentedNodes.length
			)
				return null;
			return boardJson(normalized);
		},
	};
}
