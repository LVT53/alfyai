import { diffBoards } from "$lib/shared/artifacts/board-diff";
import type { CanvasBody } from "$lib/shared/artifacts/canvas";
import {
	boardJson,
	normalizeCanvasBody,
} from "$lib/shared/artifacts/canvas-body";
import type { BoardHistoryReplay } from "./board-history";

export type BoardRevision = {
	before: CanvasBody | string;
	after: CanvasBody | string;
};

const read = (input: CanvasBody | string) =>
	typeof input === "string"
		? normalizeCanvasBody(JSON.parse(input)).body
		: input;

type Entity = { id: string };
type Changes<T> = Map<string, T | undefined>;

function indexed<T extends Entity>(entries: T[]) {
	return new Map(entries.map((item) => [item.id, item]));
}

function same(left: unknown, right: unknown): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

function changes<T extends Entity>(
	before: T[],
	target: T[],
	current: T[],
	blocked: ReadonlySet<string>,
): Changes<T> {
	const base = indexed(before);
	const next = indexed(target);
	const live = indexed(current);
	const result: Changes<T> = new Map();
	for (const id of new Set([...base.keys(), ...next.keys()])) {
		if (blocked.has(id) || same(base.get(id), next.get(id))) continue;
		if (same(base.get(id), live.get(id))) result.set(id, next.get(id));
	}
	return result;
}

function apply<T extends Entity>(
	current: T[],
	target: T[],
	edits: Changes<T>,
): T[] {
	const live = indexed(current);
	for (const [id, value] of edits) {
		if (value) live.set(id, value);
		else live.delete(id);
	}
	// Keep the landed order of existing items. Restore missing items beside
	// their neighbours from the original step.
	const order = current.map(({ id }) => id);
	let after = -1;
	for (const { id } of target) {
		const existing = order.indexOf(id);
		if (existing >= 0) after = existing;
		else if (live.has(id)) order.splice(++after, 0, id);
	}
	return order.flatMap((id) => {
		const item = live.get(id);
		return item ? [item] : [];
	});
}

function protectedIds(revision: BoardRevision) {
	const before = read(revision.before);
	const after = read(revision.after);
	const delta = diffBoards(before, after);
	const nodes = new Set([
		...delta.touched,
		...delta.addedNodes,
		...delta.removedNodes,
		...delta.changedNodes,
		...delta.reparentedNodes,
		...delta.movedNodes.map(({ id }) => id),
	]);
	const edges = new Set([
		...delta.addedEdges,
		...delta.removedEdges,
		...delta.changedEdges,
	]);
	for (const { id, source, target } of [...before.edges, ...after.edges]) {
		if (nodes.has(source) || nodes.has(target)) edges.add(id);
	}
	const annotations = new Set(
		changes(
			before.annotations,
			after.annotations,
			before.annotations,
			new Set(),
		).keys(),
	);
	return { nodes, edges, annotations };
}

function replayStep(
	before: CanvasBody,
	target: CanvasBody,
	live: CanvasBody,
	ids: ReturnType<typeof protectedIds>,
): CanvasBody {
	const nodes = changes(before.nodes, target.nodes, live.nodes, ids.nodes);
	const edges = changes(before.edges, target.edges, live.edges, ids.edges);
	for (const { id, source, target: destination } of [
		...before.edges,
		...target.edges,
	]) {
		if (ids.nodes.has(source) || ids.nodes.has(destination)) edges.delete(id);
	}
	const annotations = apply(
		live.annotations,
		target.annotations,
		changes(
			before.annotations,
			target.annotations,
			live.annotations,
			ids.annotations,
		),
	);
	// A partial step can strand an arrow or child. Drop only the edits that
	// caused invalid dependencies, then check again against the remaining edits.
	for (;;) {
		const candidate = {
			...live,
			nodes: apply(live.nodes, target.nodes, nodes),
			edges: apply(live.edges, target.edges, edges),
			annotations,
		};
		const normalized = normalizeCanvasBody(candidate);
		const detached = diffBoards(candidate, normalized.body).reparentedNodes;
		const dangling = new Set(normalized.dropped.edges);
		if (!detached.length && !dangling.size) return normalized.body;
		const nodeById = indexed(candidate.nodes);
		let pruned = false;
		for (const id of detached) {
			const parentId = nodeById.get(id)?.parentId;
			if (parentId) pruned = nodes.delete(parentId) || pruned;
			pruned = nodes.delete(id) || pruned;
		}
		for (const { id, source, target: destination } of candidate.edges) {
			if (!dangling.has(id)) continue;
			if (!nodeById.has(source)) pruned = nodes.delete(source) || pruned;
			if (!nodeById.has(destination))
				pruned = nodes.delete(destination) || pruned;
			pruned = edges.delete(id) || pruned;
		}
		if (!pruned) return { ...live, annotations };
	}
}

/** Replay from the nearest step outward, with a separate cursor for each stack. */
export function replayBoardHistory(
	revision: BoardRevision,
): BoardHistoryReplay {
	const ids = protectedIds(revision);
	return (stack, before, landed) => {
		let original = read(before);
		let replayed = read(landed);
		let replayedJson = landed;
		const kept: string[] = [];
		for (let index = stack.length - 1; index >= 0; index--) {
			const target = read(stack[index]);
			replayed = replayStep(original, target, replayed, ids);
			original = target;
			const json = boardJson(replayed);
			if (json === replayedJson) continue;
			kept.push(json);
			replayedJson = json;
		}
		return kept.reverse();
	};
}
