import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type {
	CanvasBody,
	CanvasNode,
} from "../../src/lib/shared/artifacts/canvas";
import {
	cameraOf,
	nodeBox,
	openCanvasPanel,
	openChatAndReload,
	seedCanvas,
	settledCamera,
} from "./artifact-canvas-helpers";
import { createEmptyConversation, login } from "./helpers";

// The comments column and the board (phase 5, FX-3, RC-A #7). The column takes 300 px
// off the right of the board's pane. A board the reader has the camera of (one saved
// with a camera of its own, or panned, or zoomed) is not re-fitted for it, so what was on
// its right side ended under the column. The camera is the reader's: the zoom stays and the
// board only slides over by what is needed to keep in view what they were looking at, and
// slides back when the column goes. Real pointer and keyboard input; the page is only
// asked what it shows.

const SHOTS = process.env.FX3_SHOTS ?? null;

function shot(name: string): string {
	if (!SHOTS) throw new Error("no screenshot folder");
	mkdirSync(SHOTS, { recursive: true });
	return join(SHOTS, name);
}

function note(
	id: string,
	x: number,
	y: number,
	text: string,
	parentId?: string,
): CanvasNode {
	return {
		id,
		type: "sticky",
		position: { x, y },
		width: 190,
		...(parentId ? { parentId } : {}),
		data: { kind: "sticky", text, tone: "yellow" },
	};
}

/** Three columns that fill the pane at the camera the board is saved with: the reader's own, so nothing re-fits it. */
function threeColumns(): CanvasBody {
	const frame = (id: string, label: string, x: number): CanvasNode => ({
		id,
		type: "frame",
		position: { x, y: 40 },
		width: 340,
		height: 300,
		data: { kind: "frame", label, width: 340, height: 300 },
	});
	return {
		version: 1,
		nodes: [
			frame("frame-sat", "Saturday", 40),
			note("note-sat", 20, 60, "Lunch at the market", "frame-sat"),
			frame("frame-sun", "Sunday", 420),
			note("note-sun", 20, 60, "Brunch, 10:30", "frame-sun"),
			note("note-east-1", 800, 60, "Dinner, 19:30"),
			note("note-east-2", 800, 200, "Concert, 21:00"),
		],
		edges: [],
		viewport: { x: 8, y: 24, zoom: 0.9 },
		annotations: [],
	};
}

const commentsButton = (page: Page) =>
	page.locator("[data-testid='artifact-comments-button']:visible");

async function open(page: Page, body: CanvasBody = threeColumns()) {
	await login(page);
	const conversationId = await createEmptyConversation(page, "Rail");
	await seedCanvas(conversationId, body);
	await openChatAndReload(page, conversationId);
	await openCanvasPanel(page);
}

async function pane(page: Page) {
	const box = await page.getByTestId("canvas-board").boundingBox();
	if (!box) throw new Error("no board");
	return box;
}

test.describe("RC-A #7: the comments column does not crop a board the reader has the camera of", () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test("opening it slides the board over by what is needed, keeps the zoom, and closing it slides it back", async ({
		page,
	}) => {
		await open(page);
		const before = await settledCamera(page);
		const east = await nodeBox(page, "note-east-2");
		const wide = await pane(page);
		// The setup is the audit's: the last column is in view with the whole pane.
		expect(east.x + east.width).toBeLessThan(wide.x + wide.width);

		await commentsButton(page).click();
		await expect(page.getByTestId("canvas-comments-rail")).toBeVisible();
		await expect
			.poll(
				async () => {
					const narrow = await pane(page);
					const box = await nodeBox(page, "note-east-2");
					return narrow.x + narrow.width - (box.x + box.width);
				},
				{ message: "room between the last column and the comments column" },
			)
			.toBeGreaterThanOrEqual(8);
		// The reader's camera is theirs: the zoom is what they left, and only the board slid.
		const opened = await settledCamera(page);
		expect(opened.zoom, "zoom").toBeCloseTo(before.zoom, 4);
		expect(opened.y, "y").toBeCloseTo(before.y, 1);
		expect(opened.x, "slid left").toBeLessThan(before.x);
		if (SHOTS) {
			await page.screenshot({
				path: shot("rc-a-7-rail-opened-touched-board.png"),
			});
		}

		await commentsButton(page).click();
		await expect(page.getByTestId("canvas-comments-rail")).toHaveCount(0);
		const closed = await settledCamera(page);
		expect(closed.x, "back where it was: x").toBeCloseTo(before.x, 0);
		expect(closed.y, "back where it was: y").toBeCloseTo(before.y, 0);
		expect(closed.zoom, "back where it was: zoom").toBeCloseTo(before.zoom, 4);
	});

	test("a board the reader moved themselves while the column was open is left where they put it when it closes", async ({
		page,
	}) => {
		await open(page);
		await commentsButton(page).click();
		await expect(page.getByTestId("canvas-comments-rail")).toBeVisible();
		await settledCamera(page);
		// The reader pans the board with the wheel (a touchpad's two-finger scroll).
		const board = await pane(page);
		await page.mouse.move(
			board.x + board.width / 2,
			board.y + board.height / 2,
		);
		await page.mouse.wheel(-120, 0);
		const placed = await settledCamera(page);

		await commentsButton(page).click();
		await expect(page.getByTestId("canvas-comments-rail")).toHaveCount(0);
		const closed = await settledCamera(page);
		expect(closed.x, "their camera").toBeCloseTo(placed.x, 0);
		expect(closed.y, "their camera").toBeCloseTo(placed.y, 0);
		expect((await cameraOf(page)).zoom).toBeCloseTo(placed.zoom, 4);
	});
});
