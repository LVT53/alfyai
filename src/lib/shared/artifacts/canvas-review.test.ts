import { describe, expect, it } from "vitest";
import { applyOp, type BoardOp } from "./board-ops";
import type { CanvasBody } from "./canvas";
import { boardJson } from "./canvas-body";
import { sampleBoard } from "./canvas-fixtures.test-helpers";
import {
	type CanvasReviewVersion,
	computeCanvasReview,
	EMPTY_CANVAS_REVIEW,
} from "./canvas-review";

// What is still waiting for the reader on a board (ruling 63): each Alfy
// version newer than the reviewed marker, its touched blocks against its parent
// version, minus what the reader has since taken over.

function history(
	steps: {
		author: "user" | "alfy";
		ops: BoardOp[];
		summary?: string;
		body?: string;
	}[],
): CanvasReviewVersion[] {
	let board: CanvasBody = sampleBoard();
	const versions: CanvasReviewVersion[] = [
		{
			id: "v1",
			versionNumber: 1,
			author: "alfy",
			summary: "Alfy made the board",
			body: boardJson(board),
		},
	];
	for (const step of steps) {
		board = step.ops.reduce((current, op) => applyOp(current, op), board);
		versions.push({
			id: `v${versions.length + 1}`,
			versionNumber: versions.length + 1,
			author: step.author,
			summary:
				step.summary ?? (step.author === "alfy" ? "Alfy's edit" : "Edited"),
			body: step.body ?? boardJson(board),
		});
	}
	return versions;
}

const MOVE_MUSEUM: BoardOp = {
	op: "move",
	id: "note-museum",
	to: { x: 700, y: 90 },
};
const RETITLE: BoardOp = {
	op: "update_node",
	id: "text-1",
	data: { text: "Weekend plan (updated)" },
};
const ADD_COFFEE: BoardOp = {
	op: "add_node",
	node: {
		id: "note-coffee",
		type: "sticky",
		position: { x: 300, y: 500 },
		data: { kind: "sticky", text: "Coffee", tone: "yellow" },
	},
};

describe("what waits for the reader", () => {
	it("is nothing for a board Alfy never edited: there is no marker", () => {
		const state = computeCanvasReview({
			throughVersion: 0,
			versions: history([{ author: "alfy", ops: [MOVE_MUSEUM] }]),
		});
		expect(state).toEqual(EMPTY_CANVAS_REVIEW);
	});

	it("is the blocks Alfy's change touched, in the board's own order", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{ author: "alfy", ops: [ADD_COFFEE, MOVE_MUSEUM, RETITLE] },
			]),
		});
		expect(state.touchedIds).toEqual(["note-museum", "text-1", "note-coffee"]);
		expect(state.count).toBe(3);
		expect(state.changes).toEqual([
			{
				versionNumber: 2,
				summary: "Alfy's edit",
				touchedIds: ["note-museum", "text-1", "note-coffee"],
				removedCount: 0,
			},
		]);
		expect(state.latestAlfyVersion).toBe(2);
	});

	it("is nothing once the marker has reached Alfy's version (Keep)", () => {
		const state = computeCanvasReview({
			throughVersion: 2,
			versions: history([{ author: "alfy", ops: [MOVE_MUSEUM] }]),
		});
		expect(state.count).toBe(0);
		expect(state.changes).toEqual([]);
		expect(state.touchedIds).toEqual([]);
	});

	it("keeps a change waiting while the reader works on something else", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{ author: "alfy", ops: [MOVE_MUSEUM] },
				{
					author: "user",
					ops: [{ op: "move", id: "todo-1", to: { x: 10, y: 10 } }],
				},
			]),
		});
		expect(state.touchedIds).toEqual(["note-museum"]);
	});

	it("retains both targets when the reader later takes over a block", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{ author: "alfy", ops: [MOVE_MUSEUM, RETITLE] },
				{
					author: "user",
					ops: [
						{ op: "update_node", id: "text-1", data: { text: "My own title" } },
					],
				},
			]),
		});
		expect(state.touchedIds).toEqual(["note-museum", "text-1"]);
		expect(state.count).toBe(2);
	});

	it("keeps the original review target when the reader has taken it over", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{ author: "alfy", ops: [MOVE_MUSEUM] },
				{
					author: "user",
					ops: [{ op: "move", id: "note-museum", to: { x: 20, y: 20 } }],
				},
			]),
		});
		expect(state.count).toBe(1);
		expect(state.changes.map(({ versionNumber }) => versionNumber)).toEqual([
			2,
		]);
	});

	it("retains both Alfy revisions behind one acknowledgment", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{ author: "alfy", ops: [MOVE_MUSEUM], summary: "First" },
				{ author: "alfy", ops: [RETITLE], summary: "Second" },
			]),
		});
		expect(state.changes.map(({ versionNumber }) => versionNumber)).toEqual([
			2, 3,
		]);
		expect(state.touchedIds).toEqual(["note-museum", "text-1"]);
		expect(state.latestAlfyVersion).toBe(3);
	});
});

// F12: what waits is counted as the reader sees the change.
describe("what waits, counted as the reader sees it", () => {
	const ADD_FRAME_B: BoardOp = {
		op: "add_frame",
		id: "frame-b",
		label: "Sunday",
		position: { x: 700, y: 40 },
		size: { width: 300, height: 300 },
	};

	it("is one change for one note added, though a frame grew to hold it, another went aside and an arrow was drawn", () => {
		const state = computeCanvasReview({
			throughVersion: 2,
			versions: history([
				{ author: "user", ops: [ADD_FRAME_B] },
				{
					author: "alfy",
					ops: [
						{
							op: "add_node",
							node: {
								id: "note-new",
								type: "sticky",
								parentId: "frame-a",
								position: { x: 230, y: 60 },
								data: {
									kind: "sticky",
									text: "Schönbrunn, 9:00",
									tone: "mint",
								},
							},
						},
						{
							op: "update_node",
							id: "frame-a",
							data: { width: 460, height: 300 },
						},
						{ op: "move", id: "frame-b", to: { x: 760, y: 40 } },
						{
							op: "add_edge",
							edge: {
								id: "edge-new",
								source: "note-new",
								target: "note-museum",
							},
						},
					],
				},
			]),
		});
		expect(state.touchedIds).toEqual(["note-new"]);
		expect(state.count).toBe(1);
		expect(state.changes).toHaveLength(1);
		expect(state.changes[0].touchedIds).toEqual(["note-new"]);
	});

	it("is one change for a note rewritten, not one removed and one added", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{
					author: "alfy",
					ops: [
						{ op: "remove_node", id: "note-museum" },
						{
							op: "add_node",
							node: {
								id: "note-museum-new",
								type: "sticky",
								position: { x: 500, y: 60 },
								data: {
									kind: "sticky",
									text: "Museum, 14:00, audio guide",
									tone: "mint",
								},
							},
						},
					],
				},
			]),
		});
		expect(state.count).toBe(1);
		expect(state.removedCount).toBe(0);
		expect(state.touchedIds).toEqual(["note-museum-new"]);
		expect(state.changes[0].removedCount).toBe(0);
	});

	it("still says a block was taken away when nothing stands in its place", () => {
		const state = computeCanvasReview({
			throughVersion: 1,
			versions: history([
				{ author: "alfy", ops: [{ op: "remove_node", id: "note-museum" }] },
			]),
		});
		expect(state.removedCount).toBe(1);
		expect(state.count).toBe(1);
	});
});
