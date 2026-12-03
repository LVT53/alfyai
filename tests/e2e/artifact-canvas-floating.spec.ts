import { expect, type Page, test } from "@playwright/test";
import {
	applyArtifactOps,
	createArtifact,
	listVersions,
} from "../../src/lib/server/services/artifacts";
import type {
	CanvasBody,
	CanvasNode,
} from "../../src/lib/shared/artifacts/canvas";
import { boardJson } from "../../src/lib/shared/artifacts/canvas-body";
import {
	dragBetween,
	nodeBox,
	openCanvasPanel,
	openChatAndReload,
	settledCamera,
	testUserId,
} from "./artifact-canvas-helpers";
import { createEmptyConversation, login } from "./helpers";

// The layers that float over the board stay where the reader can use them (RC-3
// N3): the change pill inside the pane, the selection's pill inside the pane and
// never on the change pill's Keep and Undo (they hang from neighbouring blocks),
// and the zoom control out of the way of a selected block it would cover.

const UPPER = "note-upper";
const LOWER = "note-lower";

function note(id: string, x: number, y: number, text: string): CanvasNode {
	return {
		id,
		type: "sticky",
		position: { x, y },
		width: 180,
		data: { kind: "sticky", text, tone: "yellow" },
	};
}

/**
 * Two notes one above the other with 48 between them (where the change pill hangs:
 * 16 above the lower note's corner), the lower one changed by Alfy and waiting for
 * the reader's Keep or Undo, the panel open on it and the review bar in place.
 */
async function open(page: Page, at: { x: number; y: number }) {
	await login(page);
	const conversationId = await createEmptyConversation(page, "Floating");
	const userId = await testUserId();
	const board: CanvasBody = {
		version: 1,
		nodes: [
			note(UPPER, at.x, at.y, "Museum, 14:00"),
			note(LOWER, at.x, at.y + 112, "Lunch at the market"),
		],
		edges: [],
		viewport: { x: 0, y: 0, zoom: 1 },
		annotations: [],
	};
	const created = await createArtifact({
		userId,
		conversationId,
		kind: "canvas",
		title: "Floating board",
		body: boardJson(board),
		author: "user",
		versionSummary: "Created",
	});
	if (!created.ok) throw new Error(created.reason);
	const [newest] = await listVersions({
		userId,
		artifactId: created.artifact.id,
		conversationId,
		limit: 1,
	});
	const applied = await applyArtifactOps({
		userId,
		artifactId: created.artifact.id,
		conversationId,
		payload: {
			baseVersionId: newest.id,
			diff: {
				id: "d",
				summary: "Moved lunch",
				ops: [
					{ op: "update_node", id: LOWER, data: { text: "Lunch at 13:00" } },
				],
			},
		},
	});
	if (!applied.ok) throw new Error(applied.reason);
	await openChatAndReload(page, conversationId);
	await openCanvasPanel(page);
	// The review bar comes a moment after the board (the panel asks the server what
	// waits once the board is up, and loads the review's parts) and rises under it:
	// the board is shorter by the bar's height, the toolbar and the zoom control,
	// pinned to its bottom edge, stand higher by the same, and the board refits to
	// its pane until the reader touches it. A still board is no sign the bar is in
	// place: the bar comes in 0 px tall and stays so for a few frames before it
	// rises, and `openCanvasPanel`'s two still frames of the board can fall in them.
	// A note dragged to where the zoom control was then has the toolbar rise over
	// its lower edge. Nothing is measured before the bar has risen and the board
	// has been fitted to the shorter pane.
	await expect(page.getByTestId("canvas-review-bar")).toBeVisible();
	await settledCamera(page);
}

type Box = { x: number; y: number; width: number; height: number };

async function box(locator: ReturnType<Page["locator"]>): Promise<Box> {
	const found = await locator.boundingBox();
	if (!found) throw new Error("no box");
	return found;
}

const meet = (a: Box, b: Box) =>
	a.x < b.x + b.width &&
	a.x + a.width > b.x &&
	a.y < b.y + b.height &&
	a.y + a.height > b.y;

/** Whether a point of the page is on the element, or on something inside it. */
function topmostIs(page: Page, point: { x: number; y: number }, css: string) {
	return page.evaluate(
		({ x, y, css }) => document.elementFromPoint(x, y)?.closest(css) !== null,
		{ x: point.x, y: point.y, css },
	);
}

test.describe("the layers that float over a board", () => {
	test("on a phone, the zoom control steps aside from a selected block it would cover", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await open(page, { x: 12, y: 60 });
		const zoom = page.getByTestId("canvas-zoom");
		await expect(zoom).toBeVisible();
		const chip = await box(zoom);

		// Drag the upper note so its lower right corner is under the control. A drag
		// ends about a step short of where the pointer went (the first step of the
		// path only starts it), and the board is fitted to the pane it ended up in
		// (the review bar's arrival shortens the pane, and the board follows), so
		// the note starts higher and is a longer step short: aim well under the
		// control, not at its edge.
		const upper = await nodeBox(page, UPPER);
		await dragBetween(
			page,
			{ x: upper.x + 6, y: upper.y + 6 },
			{ x: chip.x - upper.width + 60, y: chip.y - upper.height + 40 },
		);
		const moved = await nodeBox(page, UPPER);
		expect(meet(moved, chip), "the note is under where the control is").toBe(
			true,
		);
		await expect(
			page.locator(`.svelte-flow__node[data-id="${UPPER}"]`),
		).toHaveClass(/selected/);

		// The control is out of the way: nothing of the block is under it. The press
		// made the camera the reader's, so the board no longer follows its pane: the
		// block stays where the drag left it, and its corner is taken from there.
		await expect(zoom).toBeHidden();
		const corner = {
			x: Math.min(moved.x + moved.width - 6, chip.x + chip.width - 6),
			y: Math.min(moved.y + moved.height - 6, chip.y + chip.height - 6),
		};
		await expect
			.poll(() => topmostIs(page, corner, ".svelte-flow__node"), {
				message: "the block's corner is the block",
			})
			.toBe(true);

		// Nothing selected: it comes back (a click on the empty top of the pane).
		const pane = await box(page.getByTestId("canvas-board"));
		await page.mouse.click(pane.x + pane.width - 40, pane.y + 60);
		await expect(zoom).toBeVisible();
	});
});
