import { expect, type Page, test } from "@playwright/test";
import { createArtifact } from "../../src/lib/server/services/artifacts";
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
	testUserId,
} from "./artifact-canvas-helpers";
import { createEmptyConversation, login } from "./helpers";

// The board selection offers a note and sends Ask Alfy to its own chat composer.

const MUSEUM = "note-museum";
const DINNER = "note-dinner";
const LUNCH = "note-lunch";
const CAMERA = { x: 16, y: 16, zoom: 1 };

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
		width: 180,
		...(parentId ? { parentId } : {}),
		data: { kind: "sticky", text, tone: "yellow" },
	};
}

function board(): CanvasBody {
	return {
		version: 1,
		nodes: [
			{
				id: "frame-saturday",
				type: "frame",
				position: { x: 20, y: 20 },
				width: 320,
				height: 260,
				data: { kind: "frame", label: "Saturday", width: 320, height: 260 },
			},
			note(LUNCH, 24, 64, "Lunch at the market", "frame-saturday"),
			note(MUSEUM, 420, 40, "Museum, 14:00"),
			note(DINNER, 420, 200, "Dinner, 19:30"),
		],
		edges: [],
		viewport: CAMERA,
		annotations: [],
	};
}

async function open(page: Page) {
	await login(page);
	const conversationId = await createEmptyConversation(page, "Selection");
	const userId = await testUserId();
	const created = await createArtifact({
		userId,
		conversationId,
		kind: "canvas",
		title: "Weekend board",
		body: boardJson(board()),
		author: "user",
		versionSummary: "Created",
	});
	if (!created.ok) throw new Error(created.reason);
	await openChatAndReload(page, conversationId);
	await openCanvasPanel(page);
	return { conversationId, artifactId: created.artifact.id, userId };
}

const node = (page: Page, id: string) =>
	page.locator(`.svelte-flow__node[data-id="${id}"]`);
const pill = (page: Page) => page.getByTestId("canvas-selection-pill");
const composer = (page: Page) => page.getByTestId("comment-composer");

/** A block is selected by a click on its corner: the middle of a note is its text. */
async function select(page: Page, id: string) {
	await node(page, id).click({ position: { x: 6, y: 6 } });
}

/** The museum and the dinner, together: a box drawn over both from empty board, the way a reader does it. */
async function selectBoth(page: Page) {
	const museum = await nodeBox(page, MUSEUM);
	const dinner = await nodeBox(page, DINNER);
	await dragBetween(
		page,
		{ x: museum.x - 24, y: museum.y - 24 },
		{ x: dinner.x + dinner.width + 24, y: dinner.y + dinner.height + 24 },
	);
}

test.describe("the pill a selection raises", () => {
	test("appears under the selected block, clear of the block's own toolbar, and hides on Escape", async ({
		page,
	}) => {
		await open(page);
		await expect(pill(page)).toBeHidden();

		await select(page, MUSEUM);
		await expect(pill(page)).toBeVisible();
		const toolbar = page.getByRole("toolbar", { name: "Selection" });
		await expect(toolbar).toBeVisible();
		await expect(
			toolbar.getByRole("button", { name: /^Ask Alfy/ }),
		).toBeVisible();
		await expect(toolbar.getByRole("button", { name: /^Note/ })).toBeVisible();

		// Under the block, centred, and not on top of the block's own toolbar (above the
		// block when there is room for it, below it when the block is too near the top of
		// the pane: the pill then stands under the toolbar).
		const block = await nodeBox(page, MUSEUM);
		const bar = await toolbar.boundingBox();
		if (!bar) throw new Error("no pill box");
		expect(bar.y).toBeGreaterThanOrEqual(block.y + block.height);
		expect(
			Math.abs(bar.x + bar.width / 2 - (block.x + block.width / 2)),
		).toBeLessThan(4);
		const blockToolbar = await page
			.getByTestId("canvas-node-toolbar")
			.first()
			.boundingBox();
		if (blockToolbar) {
			const apart =
				blockToolbar.y + blockToolbar.height <= bar.y ||
				bar.y + bar.height <= blockToolbar.y;
			expect(apart, "the pill is clear of the block's own toolbar").toBe(true);
			// The toolbar is on one side of the block or the other, never over it.
			const clear =
				blockToolbar.y + blockToolbar.height <= block.y ||
				blockToolbar.y >= block.y + block.height;
			expect(clear, "the toolbar is not over the block").toBe(true);
		}

		// Escape hides the pill and keeps the selection.
		await page.keyboard.press("Escape");
		await expect(pill(page)).toBeHidden();
		await expect(page.getByTestId("canvas-node-toolbar").first()).toBeVisible();
		// A different selection brings it back.
		await select(page, DINNER);
		await expect(pill(page)).toBeVisible();
	});

	test("is not there with nothing selected, and follows a selection of several blocks", async ({
		page,
	}) => {
		await open(page);
		await selectBoth(page);
		await expect(pill(page)).toBeVisible();
		// Under both, not just the first: level with the lower one.
		const upper = await nodeBox(page, MUSEUM);
		const lower = await nodeBox(page, DINNER);
		const bar = await pill(page).boundingBox();
		if (!bar) throw new Error("no pill box");
		expect(bar.y).toBeGreaterThanOrEqual(
			Math.max(upper.y + upper.height, lower.y + lower.height),
		);
		// Nothing selected: click the empty board.
		await page
			.locator(".svelte-flow__pane")
			.click({ position: { x: 30, y: 400 } });
		await expect(pill(page)).toBeHidden();
	});
});

test.describe("Comment and Ask Alfy open the composer on what is selected", () => {
	test("Comment opens an empty box on the block, and the pill steps aside while it is open", async ({
		page,
	}) => {
		await open(page);
		await select(page, MUSEUM);
		await page.getByTestId("canvas-selection-comment").click();
		await expect(composer(page)).toBeVisible();
		await expect(composer(page)).toContainText("New comment on: Museum, 14:00");
		await expect(composer(page).getByRole("textbox")).toHaveValue("");
		await expect(pill(page)).toBeHidden();
		await composer(page).getByRole("textbox").fill("Is this still right?");
		await composer(page).getByRole("button", { name: "Post" }).click();
		await expect(page.getByTestId("canvas-comment")).toContainText(
			"Is this still right?",
		);
	});

	test("Ask Alfy names the first of several selected blocks in the chat composer", async ({
		page,
	}) => {
		await open(page);
		await selectBoth(page);
		await page.getByTestId("canvas-selection-ask").click();
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"Museum, 14:00",
		);
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"+1 more",
		);
		await expect(page.getByTestId("message-input")).toHaveValue("");
		await expect(composer(page)).toBeHidden();
	});

	test("the toolbar's Ask Alfy handles the whole board and a selected block", async ({
		page,
	}) => {
		await open(page);
		await page.getByTestId("canvas-tool-ask").click();
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"The whole board",
		);
		await select(page, DINNER);
		await page.getByTestId("canvas-tool-ask").click();
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"Dinner, 19:30",
		);
	});
});

test("on a phone the board toolbar sits above the docked chat composer", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page);
	const ask = page.getByTestId("canvas-tool-ask");
	await ask.click();
	const foot = page.locator(".workspace-composer-foot");
	await expect(foot.getByTestId("message-input")).toBeFocused();
	await expect(foot.getByTestId("composer-board-quote")).toContainText(
		"The whole board",
	);
	const toolbar = await ask.boundingBox();
	const composer = await foot.boundingBox();
	expect(toolbar).not.toBeNull();
	expect(composer).not.toBeNull();
	if (!toolbar || !composer) return;
	expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(composer.y);
});

test.describe("by keyboard", () => {
	test.beforeEach(async ({ page }) => {
		// Pinned, so the chord pressed here is the one the app reads on any machine.
		await page.addInitScript(() => {
			Object.defineProperty(Navigator.prototype, "platform", {
				get: () => "Linux x86_64",
			});
			Object.defineProperty(Navigator.prototype, "userAgentData", {
				get: () => ({ platform: "Linux" }),
			});
		});
	});

	test("Ctrl+Alt+A asks Alfy and Ctrl+Alt+M comments, on the selected block", async ({
		page,
	}) => {
		await open(page);
		await select(page, MUSEUM);
		// The pill is what says it is ready (it and the comment parts load on the first selection).
		await expect(pill(page)).toBeVisible();
		await page.keyboard.press("Control+Alt+a");
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"Museum, 14:00",
		);
		await expect(composer(page)).toBeHidden();

		await select(page, DINNER);
		await expect(pill(page)).toBeVisible();
		await page.keyboard.press("Control+Alt+m");
		await expect(composer(page)).toContainText("New comment on: Dinner, 19:30");
		await expect(composer(page).getByRole("textbox")).toHaveValue("");
	});

	test("both buttons of the pill are reachable and work from the keyboard", async ({
		page,
	}) => {
		await open(page);
		await select(page, MUSEUM);
		const ask = page.getByTestId("canvas-selection-ask");
		await ask.focus();
		await expect(ask).toBeFocused();
		await expect(ask).toHaveAttribute("aria-keyshortcuts", "Control+Alt+A");
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"Museum, 14:00",
		);
		await page.keyboard.press("Escape");

		await select(page, MUSEUM);
		const comment = page.getByTestId("canvas-selection-comment");
		await comment.focus();
		await page.keyboard.press("Space");
		await expect(composer(page).getByRole("textbox")).toHaveValue("");
	});
});
