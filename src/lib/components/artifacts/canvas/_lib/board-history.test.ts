import { describe, expect, it } from "vitest";
import { boardJson } from "$lib/shared/artifacts/canvas-body";
import { createBoardHistory, HISTORY_LIMIT } from "./board-history";
import { replayBoardHistory } from "./board-history-replay";

describe("the board's own history", () => {
	it("undoes to the state a step left, and redoes to the state it reached", () => {
		const history = createBoardHistory();
		history.push(board(0, 0), board(1, 0));
		history.push(board(1, 0), board(2, 0));
		expect(history.undoDepth).toBe(2);
		expect(history.undo(board(2, 0))).toBe(board(1, 0));
		expect(history.undo(board(1, 0))).toBe(board(0, 0));
		expect(history.undo(board(0, 0))).toBeNull();
		expect(history.redo(board(0, 0))).toBe(board(1, 0));
		expect(history.redo(board(1, 0))).toBe(board(2, 0));
		expect(history.redo(board(2, 0))).toBeNull();
	});

	it("forgets what was undone once a new step is taken", () => {
		const history = createBoardHistory();
		history.push(board(0, 0), board(1, 0));
		history.undo(board(1, 0));
		expect(history.redoDepth).toBe(1);
		history.push(board(0, 0), board(0, 1));
		expect(history.redoDepth).toBe(0);
		expect(history.redo(board(0, 1))).toBeNull();
	});

	it("does not count the same state as a step", () => {
		const history = createBoardHistory();
		history.push(board(0, 0), board(0, 0));
		expect(history.undoDepth).toBe(0);
	});

	it("is bounded: past the limit the oldest step is forgotten, not the newest", () => {
		const history = createBoardHistory(3);
		for (let i = 0; i < 5; i++) history.push(board(i, 0), board(i + 1, 0));
		expect(history.undoDepth).toBe(3);
		expect(history.undo(board(5, 0))).toBe(board(4, 0));
		expect(history.undo(board(4, 0))).toBe(board(3, 0));
		expect(history.undo(board(3, 0))).toBe(board(2, 0));
		expect(history.undo(board(2, 0))).toBeNull();
	});

	it("keeps fifty steps by default", () => {
		expect(HISTORY_LIMIT).toBe(50);
		const history = createBoardHistory();
		for (let i = 0; i < 80; i++) history.push(board(i, 0), board(i + 1, 0));
		expect(history.undoDepth).toBe(50);
	});
});

function board(a: number, b: number, c = 0) {
	return boardJson({
		version: 1,
		nodes: [
			["a", a],
			["b", b],
			["c", c],
		].map(([rawId, rawX]) => ({
			id: String(rawId),
			position: { x: Number(rawX), y: 0 },
			type: "sticky",
			data: { kind: "sticky", text: String(rawId), tone: "mint" },
		})),
		edges: [],
		annotations: [],
		viewport: { x: 0, y: 0, zoom: 1 },
	});
}

describe("replaying the toolbar after a landing", () => {
	it("retains disjoint undo and redo steps in their original order", () => {
		const history = createBoardHistory();
		history.push(board(0, 0), board(1, 0));
		history.push(board(1, 0), board(2, 0));
		expect(history.undo(board(2, 0))).toBe(board(1, 0));
		const landed = board(1, 10, 20);
		history.rebase(
			board(1, 0),
			landed,
			replayBoardHistory({
				before: board(1, 0),
				after: landed,
			}),
		);
		expect(history.undoDepth).toBe(1);
		expect(history.redoDepth).toBe(1);
		expect(history.undo(landed)).toBe(board(0, 10, 20));
		expect(history.redo(board(0, 10, 20))).toBe(landed);
		expect(history.redo(landed)).toBe(board(2, 10, 20));
	});

	it("drops the overlapping part of a group step and an overlapping redo", () => {
		const history = createBoardHistory();
		history.push(board(0, 0), board(1, 1));
		history.push(board(1, 1), board(1, 2));
		expect(history.undo(board(1, 2))).toBe(board(1, 1));
		const landed = board(1, 1, 10);
		// Autosave merge kept the reader's B at 1 even though Alfy also changed it.
		history.rebase(
			board(1, 1),
			landed,
			replayBoardHistory({
				before: board(1, 0),
				after: board(1, 9, 10),
			}),
		);
		expect(history.redoDepth).toBe(0);
		expect(history.undo(landed)).toBe(board(0, 1, 10));
		expect(history.undo(board(0, 1, 10))).toBeNull();
	});
	it("keeps a reader-added block that now supports a landed arrow", () => {
		const history = createBoardHistory();
		const before = JSON.parse(board(0, 0));
		const added = JSON.parse(board(1, 0));
		before.nodes.pop();
		const landed = {
			...added,
			edges: [{ id: "route", source: "b", target: "c" }],
		};
		history.push(boardJson(before), boardJson(added));
		history.rebase(
			boardJson(added),
			boardJson(landed),
			replayBoardHistory({
				before: added,
				after: landed,
			}),
		);
		const undone = history.undo(boardJson(landed));
		expect(undone).toBe(
			boardJson({ ...landed, nodes: JSON.parse(board(0, 0)).nodes }),
		);
	});
});
