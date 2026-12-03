import type { I18nKey } from "$lib/i18n";
import { diffBoards } from "$lib/shared/artifacts/board-diff";
import type {
	CanvasBody,
	CanvasEdge,
	CanvasNode,
} from "$lib/shared/artifacts/canvas";
import { boardJson, emptyCanvasBody } from "$lib/shared/artifacts/canvas-body";
import { nodeRect } from "./board";
import { nodeWords } from "./comments";

type Patch<T> = { id: string; before?: T; after?: T };

export type ReviewTarget = {
	id: string;
	summary: string;
	facts: I18nKey[];
	previous?: string;
	label?: string;
	ghost?: ReturnType<typeof nodeRect>;
	nodes: Patch<CanvasNode>[];
	edges: Patch<CanvasEdge>[];
	frame?: Patch<CanvasNode> & { additions: string[] };
	after: CanvasBody;
};

function matchesNode(left?: CanvasNode, right?: CanvasNode): boolean {
	if (!left || !right) return left === right;
	const empty = emptyCanvasBody();
	return (
		boardJson({ ...empty, nodes: [left] }) ===
		boardJson({ ...empty, nodes: [right] })
	);
}

function matchesEdge(left?: CanvasEdge, right?: CanvasEdge): boolean {
	if (!left || !right) return left === right;
	return (
		left.source === right.source &&
		left.target === right.target &&
		left.label === right.label
	);
}

function touches(edge: CanvasEdge | undefined, id: string): boolean {
	return edge?.source === id || edge?.target === id;
}

export function reviewTargets(
	before: CanvasBody,
	after: CanvasBody,
	summary: string,
): ReviewTarget[] {
	const delta = diffBoards(before, after);
	const previous = new Map(before.nodes.map((node) => [node.id, node]));
	const next = new Map(after.nodes.map((node) => [node.id, node]));
	const previousEdges = new Map(before.edges.map((edge) => [edge.id, edge]));
	const nextEdges = new Map(after.edges.map((edge) => [edge.id, edge]));
	const replacements = new Map(
		delta.replacedNodes.map(({ from, to }) => [to, from]),
	);
	const replacedOld = new Set(replacements.values());
	const changedEdges = [
		...delta.addedEdges,
		...delta.removedEdges,
		...delta.changedEdges,
	].map((id) => ({
		id,
		before: previousEdges.get(id),
		after: nextEdges.get(id),
	}));
	return [
		...delta.touched,
		...delta.removedNodes.filter((id) => !replacedOld.has(id)),
	].map((id) => {
		const replacedId = replacements.get(id);
		const was = previous.get(replacedId ?? id);
		const now = next.get(id);
		const facts: I18nKey[] = [];
		const nodes: Patch<CanvasNode>[] = [];
		if (replacedId) {
			nodes.push({ id: replacedId, before: was }, { id, after: now });
		} else if (!matchesNode(was, now)) {
			nodes.push({ id, before: was, after: now });
		}
		if (!was) facts.push("artifacts.canvas.changes.added");
		else if (!now) facts.push("artifacts.canvas.changes.removed");
		else {
			if (was.width !== now.width || was.height !== now.height)
				facts.push("artifacts.canvas.changes.resized");
			if (
				was.position.x !== now.position.x ||
				was.position.y !== now.position.y ||
				was.parentId !== now.parentId
			)
				facts.push("artifacts.canvas.changes.moved");
		}
		const words = was && nodeWords(was);
		const revisedWords = Boolean(words && now && words !== nodeWords(now));
		const edges = changedEdges.filter((edge) =>
			[edge.before, edge.after].some(
				(end) => touches(end, id) || (replacedId && touches(end, replacedId)),
			),
		);
		for (const edge of edges) {
			const key = !edge.before
				? "artifacts.canvas.changes.arrowAdded"
				: !edge.after
					? "artifacts.canvas.changes.arrowRemoved"
					: "artifacts.canvas.changes.arrowChanged";
			if (!facts.includes(key)) facts.push(key);
		}
		if (facts.length === 0 && !revisedWords)
			facts.push("artifacts.canvas.changes.updated");
		const frameId = !was && now?.parentId ? now.parentId : undefined;
		const frameBefore = frameId ? previous.get(frameId) : undefined;
		const frameAfter = frameId ? next.get(frameId) : undefined;
		const frame =
			frameId &&
			frameBefore &&
			frameAfter &&
			!delta.touched.includes(frameId) &&
			!matchesNode(frameBefore, frameAfter)
				? {
						id: frameId,
						before: frameBefore,
						after: frameAfter,
						additions: delta.addedNodes.filter(
							(id) => next.get(id)?.parentId === frameId,
						),
					}
				: undefined;
		return {
			id,
			summary,
			facts,
			nodes,
			edges,
			frame,
			after,
			previous: revisedWords ? words || undefined : undefined,
			label: (now ? nodeWords(now) : was ? nodeWords(was) : null) ?? undefined,
			ghost: was && !now ? nodeRect(was, before.nodes) : undefined,
		};
	});
}

export function undoReviewTargets(
	current: CanvasBody,
	requested: readonly ReviewTarget[],
) {
	const currentNodes = new Map(current.nodes.map((node) => [node.id, node]));
	const currentEdges = new Map(current.edges.map((edge) => [edge.id, edge]));
	let put = requested.filter((target) => {
		// An arrow-only change still belongs to this block; later edits to that block win.
		if (
			!matchesNode(
				currentNodes.get(target.id),
				target.after.nodes.find((node) => node.id === target.id),
			)
		)
			return false;
		if (
			target.nodes.some(
				(node) => !matchesNode(currentNodes.get(node.id), node.after),
			)
		)
			return false;
		return target.edges.every(
			(edge) =>
				matchesEdge(currentEdges.get(edge.id), edge.after) ||
				matchesEdge(currentEdges.get(edge.id), edge.before),
		);
	});

	// Dependencies can make two reversals inseparable. Drop only the operations
	// that would remove someone else's edge or strand a child or restored edge.
	let lastCount = -1;
	while (put.length !== lastCount) {
		lastCount = put.length;
		const nodes = new Map(
			put.flatMap((target) =>
				target.nodes.map((patch) => [patch.id, patch] as const),
			),
		);
		const edges = new Map(
			put.flatMap((target) =>
				target.edges.map((patch) => [patch.id, patch] as const),
			),
		);
		const exists = (id: string) =>
			nodes.has(id) ? Boolean(nodes.get(id)?.before) : currentNodes.has(id);
		put = put.filter(
			(target) =>
				target.nodes.every((patch) => {
					if (patch.before?.parentId && !exists(patch.before.parentId))
						return false;
					if (patch.before) return true;
					return (
						!current.edges.some(
							(edge) => touches(edge, patch.id) && !edges.has(edge.id),
						) &&
						!current.nodes.some(
							(node) =>
								node.parentId === patch.id &&
								(!nodes.has(node.id) ||
									nodes.get(node.id)?.before?.parentId === patch.id),
						)
					);
				}) &&
				target.edges.every(
					({ before }) =>
						!before || (exists(before.source) && exists(before.target)),
				),
		);
	}

	const nodes = new Map(currentNodes);
	const edges = new Map(currentEdges);
	for (const target of put) {
		for (const patch of target.nodes) {
			if (patch.before) nodes.set(patch.id, patch.before);
			else nodes.delete(patch.id);
		}
		for (const patch of target.edges) {
			if (patch.before) edges.set(patch.id, patch.before);
			else edges.delete(patch.id);
		}
	}
	for (const { frame, after } of put) {
		if (!frame?.before || !matchesNode(currentNodes.get(frame.id), frame.after))
			continue;
		// A later child, or an Alfy addition that stayed, still needs the larger frame.
		if (
			[...nodes.values()].some(
				(node) =>
					node.parentId === frame.id &&
					(frame.additions.includes(node.id) ||
						!after.nodes.some((candidate) => candidate.id === node.id)),
			)
		)
			continue;
		nodes.set(frame.id, frame.before);
	}
	return {
		board: {
			...current,
			nodes: [...nodes.values()],
			edges: [...edges.values()],
		},
		put: new Set(put.map(({ id }) => id)),
		left: requested.length - put.length,
	};
}

/** A block already put back (by an Undo or by the reader) needs no mark after reload. */
export function reviewTargetReverted(
	board: CanvasBody,
	target: ReviewTarget,
): boolean {
	return (
		(target.nodes.length > 0 || target.edges.length > 0) &&
		target.nodes.every(({ id, before }) =>
			matchesNode(
				board.nodes.find((node) => node.id === id),
				before,
			),
		) &&
		target.edges.every(({ id, before }) =>
			matchesEdge(
				board.edges.find((edge) => edge.id === id),
				before,
			),
		)
	);
}
