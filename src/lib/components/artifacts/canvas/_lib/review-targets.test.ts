import { describe, expect, it } from "vitest";
import { applyOp, type BoardOp } from "$lib/shared/artifacts/board-ops";
import { sampleBoard } from "$lib/shared/artifacts/canvas-fixtures.test-helpers";
import { reviewTargets, undoReviewTargets } from "./review-targets";

describe("board review undo", () => {
	it("restores a removed block and its connection to the surviving block", () => {
		const before = sampleBoard();
		const connected = before.edges[0];
		const after = applyOp(before, { op: "remove_node", id: connected.target });
		const targets = reviewTargets(before, after, "Removed a stop");
		const ghost = targets.find((target) => target.id === connected.target);
		expect(ghost?.ghost).toBeDefined();
		if (!ghost) throw new Error("Missing ghost");
		const undone = undoReviewTargets(after, [ghost]);
		expect(undone.left).toBe(0);
		expect(undone.board.nodes).toContainEqual(
			before.nodes.find(({ id }) => id === connected.target),
		);
		expect(undone.board.edges).toContainEqual(connected);
	});

	it("labels a changed arrow on both ends and restores only that arrow", () => {
		const before = sampleBoard();
		const arrow = before.edges[0];
		const after = {
			...before,
			edges: [{ ...arrow, label: "next" }, ...before.edges.slice(1)],
		};
		const targets = reviewTargets(before, after, "Relabelled the arrow");
		expect(targets.map(({ id }) => id)).toEqual(
			expect.arrayContaining([arrow.source, arrow.target]),
		);
		expect(
			targets.every(({ facts }) =>
				facts.includes("artifacts.canvas.changes.arrowChanged"),
			),
		).toBe(true);
		const undo = undoReviewTargets(after, targets.slice(0, 1));
		expect(undo.board.edges).toEqual(before.edges);
		expect(undo.board.nodes).toEqual(before.nodes);
	});

	it("shrinks a frame when its addition is undone and preserves a later resize", () => {
		const before = sampleBoard();
		const addition: BoardOp = {
			op: "add_node",
			node: {
				id: "new-card",
				type: "sticky",
				parentId: "frame-a",
				position: { x: 220, y: 80 },
				data: { kind: "sticky", tone: "yellow", text: "A new stop" },
			},
		};
		const size = (width: number): BoardOp => ({
			op: "update_node",
			id: "frame-a",
			data: { width, height: 300 },
		});
		const after = applyOp(applyOp(before, addition), size(500));
		const targets = reviewTargets(before, after, "Added a stop");
		expect(targets.map(({ id }) => id)).toEqual(["new-card"]);
		const frame = (nodes: typeof before.nodes) =>
			nodes.find(({ id }) => id === "frame-a");
		expect(frame(undoReviewTargets(after, targets).board.nodes)).toEqual(
			frame(before.nodes),
		);
		const edited = applyOp(after, size(560));
		expect(frame(undoReviewTargets(edited, targets).board.nodes)).toEqual(
			frame(edited.nodes),
		);
	});
});
