import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	artifacts,
	artifactVersions,
	messages,
} from "../../src/lib/server/db/schema";
import {
	applyOp,
	type BoardOp,
} from "../../src/lib/shared/artifacts/board-ops";
import type { CanvasBody } from "../../src/lib/shared/artifacts/canvas";
import {
	defaultNodeWidth,
	estimatedNodeHeight,
	NODE_WIDTH,
} from "../../src/lib/shared/artifacts/canvas-blocks";
import {
	boardJson,
	emptyCanvasBody,
} from "../../src/lib/shared/artifacts/canvas-body";
import {
	cameraOf,
	nodeBox,
	nodeCount,
	openCanvasPanel,
	openChatAndReload,
	savedStatus,
	seedCanvas,
	storedBoard,
} from "./artifact-canvas-helpers";
import { setUiLanguage } from "./artifact-document-polish-helpers";
import { createEmptyConversation, expectTopmost, login } from "./helpers";

// The Canvas kind, in the panel (Feature 2 · Artifacts, Slice 3, the board
// agent's part): a seeded board opens, draws its blocks, takes the note-shaped
// blocks from the Insert menu, saves what the reader does, and keeps its
// chrome clear of its content. Boards are seeded straight into the database —
// the convention artifacts-panel.spec.ts and artifact-app.spec.ts established,
// since `create_artifact` has no scriptable tool-call fixture.
//
// Drawing, connectors, reparenting, comments and Alfy's own changes belong to
// the slices after this one and are not exercised here.

const BOARD = {
	frame: "frame-saturday",
	note: "note-lunch",
	text: "text-plan",
	list: "list-pack",
	chart: "chart-budget",
	photo: "photo-trip",
} as const;

/** A board with every block kind this slice draws, and one it cannot (photos: their own slice), at the default camera so it is fitted on open. */
function seededBoard(): CanvasBody {
	return {
		version: 1,
		nodes: [
			{
				id: BOARD.frame,
				type: "frame",
				position: { x: 40, y: 40 },
				width: 360,
				height: 300,
				data: { kind: "frame", label: "Saturday", width: 360, height: 300 },
			},
			{
				id: BOARD.note,
				type: "sticky",
				parentId: BOARD.frame,
				position: { x: 20, y: 60 },
				width: 190,
				data: { kind: "sticky", text: "Lunch at the market", tone: "yellow" },
			},
			{
				id: BOARD.text,
				type: "text",
				position: { x: 480, y: 60 },
				width: 240,
				data: { kind: "text", text: "Weekend plan" },
			},
			{
				id: BOARD.list,
				type: "checklist",
				position: { x: 480, y: 160 },
				width: 260,
				data: {
					kind: "checklist",
					label: "Pack",
					items: [
						{ id: "i1", text: "Passport", done: true },
						{ id: "i2", text: "Charger", done: false },
					],
				},
			},
			{
				id: BOARD.chart,
				type: "chart",
				position: { x: 40, y: 400 },
				width: 360,
				data: {
					kind: "chart",
					label: "Budget",
					code: '{"type":"bar","data":{"labels":["A","B"],"datasets":[{"data":[3,5]}]}}',
				},
			},
			{
				id: BOARD.photo,
				type: "photo",
				position: { x: 480, y: 400 },
				data: { kind: "photo", items: [] },
			},
		],
		edges: [],
		viewport: { x: 0, y: 0, zoom: 1 },
		annotations: [],
	};
}

/**
 * Opens the Insert menu and waits until it has stopped growing. "From this chat"
 * is a chunk of its own (a dev server transforms it on first use, which takes
 * seconds on a busy machine) and then a read of the chat; counting or driving the
 * rows before both have landed measures a menu that is still changing under the
 * test. What arrives late is waited for, with a timeout that fits a loaded
 * machine; what the test asserts about the menu is unchanged.
 */
async function openInsertMenu(page: Page) {
	await page.getByTestId("canvas-insert-button").click();
	const popover = page.getByTestId("canvas-insert-menu");
	await expect(popover).toBeVisible();
	const section = popover.getByTestId("canvas-chat-blocks");
	await expect(section).toBeVisible({ timeout: 20_000 });
	await expect(section).toHaveAttribute("aria-busy", "false", {
		timeout: 20_000,
	});
	return popover;
}

test.describe("the Canvas kind, in the panel", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("opens a seeded board in the panel and paints its blocks", {
		tag: "@smoke",
	}, async ({ page }) => {
		const conversationId = await createEmptyConversation(
			page,
			"Put it on a board",
		);
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await expect(page.getByTestId("canvas-node")).toHaveCount(6);
		const kinds = await page
			.getByTestId("canvas-node")
			.evaluateAll((nodes) =>
				nodes.map((node) => node.getAttribute("data-kind")),
			);
		expect(kinds.sort()).toEqual(
			["checklist", "chart", "frame", "photo", "sticky", "text"].sort(),
		);
		await expect(page.getByText("Lunch at the market")).toBeVisible();
		await expect(page.getByText("Weekend plan")).toBeVisible();
		await expect(page.getByTestId("canvas-frame-label")).toHaveText("Saturday");
		await expect(
			page.getByRole("checkbox", { name: "Passport: toggle done" }),
		).toBeChecked();
		// A photo block with no photos in it is drawn (every kind has a component
		// now, so none is drawn as the missing-kind card), says so, and stays on the board.
		await expect(page.locator('[data-missing="true"]')).toHaveCount(0);
		await expect(page.getByText("No photos in this block.")).toBeVisible();
		// The chart is the chat's own: it painted a canvas element.
		await expect(
			page.getByTestId("canvas-chart").locator("canvas"),
		).toBeVisible();
	});

	// RV-3 C1: Alfy could write a checklist whose items share an id, and the board
	// draws its rows by id, so the panel never left its loading skeleton and the
	// board could only be deleted. It opens now, with every item on it.
	test("opens a board whose checklist repeats an item id, with every item on it", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"A board Alfy numbered twice",
		);
		const board = seededBoard();
		board.nodes.push({
			id: "list-doubled",
			type: "checklist",
			position: { x: 480, y: 40 },
			data: {
				kind: "checklist",
				label: "Doubled",
				items: [
					{ id: "1", text: "First thing", done: false },
					{ id: "1", text: "Second thing", done: true },
				],
			},
		});
		await seedCanvas(conversationId, board);
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const doubled = page
			.locator('[data-testid="canvas-node"][data-kind="checklist"]')
			.filter({ hasText: "Doubled" });
		await expect(doubled.getByRole("checkbox")).toHaveCount(2);
		await expect(
			doubled.getByRole("checkbox", { name: "First thing: toggle done" }),
		).not.toBeChecked();
		await expect(
			doubled.getByRole("checkbox", { name: "Second thing: toggle done" }),
		).toBeChecked();
	});

	// RV-3 C2: a block Alfy adds has no width of its own, and the board drew it as
	// wide as its words ran (a 120-character note came out 861 wide, through the
	// frame it was in), while Alfy was told a note is 190 wide. What Alfy adds is
	// stored 190 wide and drawn that wide, and is as tall as the estimate Alfy plans
	// with (never taller), so a board laid out from those numbers has no overlap.
	test("draws what Alfy adds inside its frame, as wide and as tall as Alfy is told", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"What Alfy made",
		);
		const TEXTS = [
			"Museum, 10:00",
			"Ebéd a Nagycsarnokban, utána séta a Duna-parton",
			"Ebéd a Nagycsarnokban, utána séta a Duna-parton a Szabadság hídtól a Margit-szigetig és vissza a belvárosba",
			"Ebéd a Nagycsarnokban, utána séta a Duna-parton a Szabadság hídtól a Margit-szigetig, majd vacsora egy kis étteremben a Belvárosban, végül esti koncert a Művészetek Palotájában",
		];
		// The board Alfy's own ops make, laid out the way its tool text says to.
		let board = emptyCanvasBody();
		const ops: BoardOp[] = [
			{
				op: "add_frame",
				id: "frame-sat",
				label: "Szombat",
				position: { x: 40, y: 40 },
				size: { width: 420, height: 700 },
			},
		];
		const heights: number[] = [];
		let y = 50;
		TEXTS.forEach((text, index) => {
			const node = {
				id: `note-${index}`,
				type: "sticky",
				parentId: "frame-sat",
				position: { x: 20, y },
				data: { kind: "sticky", text, tone: "yellow" },
			};
			ops.push({ op: "add_node", node } as BoardOp);
			const height = estimatedNodeHeight({
				type: "sticky",
				width: NODE_WIDTH,
				data: { kind: "sticky", text, tone: "yellow" },
			});
			heights.push(height);
			y += height + 10;
		});
		for (const op of ops) board = applyOp(board, op);
		await seedCanvas(conversationId, board);
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const frame = await nodeBox(page, "frame-sat");
		let previous: { bottom: number } | null = null;
		for (const [index, expected] of heights.entries()) {
			const id = `note-${index}`;
			// In board units, whatever the camera is doing.
			const drawn = await page
				.locator(`.svelte-flow__node[data-id="${id}"]`)
				.evaluate((el) => ({
					width: (el as HTMLElement).offsetWidth,
					height: (el as HTMLElement).offsetHeight,
				}));
			expect(drawn.width, `${id} width`).toBe(NODE_WIDTH);
			// Never taller than Alfy plans with, and not more than two lines shorter.
			expect(drawn.height, `${id} height`).toBeLessThanOrEqual(expected + 2);
			expect(drawn.height, `${id} height`).toBeGreaterThanOrEqual(
				expected - 40,
			);
			// Inside its frame, and clear of the note before it.
			const box = await nodeBox(page, id);
			expect(box.x, `${id} left`).toBeGreaterThanOrEqual(frame.x - 1);
			expect(box.x + box.width, `${id} right`).toBeLessThanOrEqual(
				frame.x + frame.width + 1,
			);
			expect(box.y + box.height, `${id} bottom`).toBeLessThanOrEqual(
				frame.y + frame.height + 1,
			);
			if (previous)
				expect(box.y, `${id} top`).toBeGreaterThanOrEqual(previous.bottom);
			previous = { bottom: box.y + box.height };
		}
	});

	// RV-3 C2, the board's half: a board stored before Alfy's blocks carried a width
	// has blocks with none, and they were drawn as wide as their words ran. They are
	// drawn at the width Alfy reads them at (RC-3 N1: a note's and a text's 190, a
	// checklist's and a chart's own), and the board's data is not changed by it.
	test("draws a board stored with no widths at the width Alfy reads it at", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"A board from before",
		);
		const words =
			"Ebéd a Nagycsarnokban, utána séta a Duna-parton a Szabadság hídtól a Margit-szigetig és vissza a belvárosba";
		const board: CanvasBody = {
			version: 1,
			nodes: [
				{
					id: "frame-old",
					type: "frame",
					position: { x: 40, y: 40 },
					width: 420,
					height: 600,
					data: { kind: "frame", label: "Szombat", width: 420, height: 600 },
				},
				{
					id: "note-old",
					type: "sticky",
					parentId: "frame-old",
					position: { x: 20, y: 60 },
					data: { kind: "sticky", text: words, tone: "yellow" },
				},
				{
					id: "text-old",
					type: "text",
					parentId: "frame-old",
					position: { x: 20, y: 240 },
					data: { kind: "text", text: words },
				},
				{
					id: "list-old",
					type: "checklist",
					parentId: "frame-old",
					position: { x: 20, y: 380 },
					data: {
						kind: "checklist",
						items: [{ id: "i1", text: words, done: false }],
					},
				},
			],
			edges: [],
			viewport: { x: 0, y: 0, zoom: 1 },
			annotations: [],
		};
		const artifactId = await seedCanvas(conversationId, board);
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const frame = await nodeBox(page, "frame-old");
		const readAt = {
			"note-old": NODE_WIDTH,
			"text-old": NODE_WIDTH,
			"list-old": defaultNodeWidth("checklist"),
		};
		for (const [id, width] of Object.entries(readAt)) {
			const drawn = await page
				.locator(`.svelte-flow__node[data-id="${id}"]`)
				.evaluate((el) => (el as HTMLElement).offsetWidth);
			expect(drawn, `${id} width`).toBe(width);
			const box = await nodeBox(page, id);
			expect(box.x + box.width, `${id} right`).toBeLessThanOrEqual(
				frame.x + frame.width + 1,
			);
		}
		// Opening it is not an edit: nothing was written, so there is one version.
		expect((await storedBoard(artifactId)).nodes.map((n) => n.width)).toEqual([
			420,
			undefined,
			undefined,
			undefined,
		]);
	});

	// RC-3 N1: Alfy's charts and checklists got a note's 190, and a chart 190 wide is
	// a sliver of a plot under its legend (planned at 84 tall, drawn ~143, so the
	// block below it sat on its axis) while a checklist cut its items off at about
	// 16 characters. A chart is 360 wide and is the height Alfy plans with, at any
	// zoom (Chart.js measures its box on the screen, so a board opened from further
	// away drew a chart that many times smaller and shorter), and a checklist is wide
	// enough for its items.
	for (const camera of [
		// The default camera: the board is fitted to the pane when it opens.
		{ name: "fitted on open", viewport: { x: 0, y: 0, zoom: 1 }, real: false },
		{ name: "at 100%", viewport: { x: 10, y: 10, zoom: 1 }, real: true },
		{ name: "at 50%", viewport: { x: 30, y: 30, zoom: 0.5 }, real: false },
		{ name: "at 150%", viewport: { x: 10, y: 10, zoom: 1.5 }, real: true },
	]) {
		test(`draws a chart and a checklist Alfy adds at the size Alfy is told, ${camera.name}`, async ({
			page,
		}) => {
			const conversationId = await createEmptyConversation(
				page,
				"A chart and a list",
			);
			const ITEMS = [
				"Útlevél és személyi igazolvány",
				"Telefon töltő és power bank szett",
				"Esőkabát és összecsukható esernyő",
				"Fényképezőgép és akkumulátor",
			];
			const chartData = {
				kind: "chart",
				label: "Eladás",
				code: '{"type":"bar","data":{"labels":["Alma","Körte","Szilva"],"datasets":[{"label":"Eladás","data":[30,20,25]}]}}',
			};
			const pieData = {
				kind: "chart",
				label: "Részesedés",
				code: '{"type":"pie","data":{"labels":["Alma","Körte"],"datasets":[{"data":[60,40]}]}}',
			};
			const chartHeight = estimatedNodeHeight({
				type: "chart",
				width: defaultNodeWidth("chart"),
				data: chartData as never,
			});
			const pieHeight = estimatedNodeHeight({
				type: "chart",
				width: defaultNodeWidth("chart"),
				data: pieData as never,
			});
			// The board Alfy's own ops make: a note planned 10 below the chart, as the
			// tool text tells the model to leave.
			let board = emptyCanvasBody();
			const ops: BoardOp[] = [
				{
					op: "add_node",
					node: {
						id: "chart-a",
						type: "chart",
						position: { x: 40, y: 40 },
						data: chartData,
					},
				},
				{
					op: "add_node",
					node: {
						id: "note-below",
						type: "sticky",
						position: { x: 40, y: 40 + chartHeight + 10 },
						data: { kind: "sticky", text: "Below the chart", tone: "mint" },
					},
				},
				{
					op: "add_node",
					node: {
						id: "chart-pie",
						type: "chart",
						position: { x: 900, y: 40 },
						data: pieData,
					},
				},
				{
					op: "add_node",
					node: {
						id: "list-a",
						type: "checklist",
						position: { x: 460, y: 40 },
						data: {
							kind: "checklist",
							label: "Csomagolás",
							items: ITEMS.map((text, index) => ({
								id: `i${index}`,
								text,
								done: false,
							})),
						},
					},
				},
			] as BoardOp[];
			for (const op of ops) board = applyOp(board, op);
			board = { ...board, viewport: camera.viewport };
			await seedCanvas(conversationId, board);
			await openChatAndReload(page, conversationId);
			await openCanvasPanel(page);
			// Chart.js draws after its own lazy import; wait for the plot.
			const plot = page
				.locator(`.svelte-flow__node[data-id="chart-a"]`)
				.locator("canvas");
			await expect(plot).toBeVisible();
			await expect(async () => {
				const drawn = await page
					.locator(`.svelte-flow__node[data-id="chart-a"]`)
					.evaluate((el) => (el as HTMLElement).offsetHeight);
				expect(Math.abs(drawn - chartHeight)).toBeLessThanOrEqual(2);
			}).toPass({ timeout: 10_000 });

			// A round chart is square, and is planned at the height it is drawn at too.
			await expect(async () => {
				const drawn = await page
					.locator(`.svelte-flow__node[data-id="chart-pie"]`)
					.evaluate((el) => (el as HTMLElement).offsetHeight);
				expect(Math.abs(drawn - pieHeight)).toBeLessThanOrEqual(2);
			}).toPass({ timeout: 10_000 });

			// In board units (layout pixels), whatever the camera is doing.
			const chartBox = await page
				.locator(`.svelte-flow__node[data-id="chart-a"]`)
				.evaluate((el) => ({
					width: (el as HTMLElement).offsetWidth,
					height: (el as HTMLElement).offsetHeight,
				}));
			expect(chartBox.width).toBe(defaultNodeWidth("chart"));
			expect(chartBox.height).toBeLessThanOrEqual(chartHeight + 2);
			const plotLayout = await plot.evaluate((el) => ({
				width: (el as HTMLCanvasElement).clientWidth,
				height: (el as HTMLCanvasElement).clientHeight,
			}));
			expect(plotLayout.height).toBeGreaterThanOrEqual(160);
			expect(plotLayout.width).toBeGreaterThanOrEqual(330);
			// On the screen, the two blocks do not meet, and the plot is a real size.
			const chart = await nodeBox(page, "chart-a");
			const below = await nodeBox(page, "note-below");
			expect(below.y).toBeGreaterThanOrEqual(chart.y + chart.height);
			if (camera.real && camera.viewport.zoom >= 1) {
				const onScreen = await plot.boundingBox();
				expect(onScreen?.height ?? 0).toBeGreaterThanOrEqual(120);
			}

			// Every item of the checklist is whole.
			const list = page.locator(`.svelte-flow__node[data-id="list-a"]`);
			expect(await list.evaluate((el) => (el as HTMLElement).offsetWidth)).toBe(
				defaultNodeWidth("checklist"),
			);
			const cut = await list
				.locator("input.row__text")
				.evaluateAll((inputs) =>
					inputs
						.filter(
							(input) =>
								(input as HTMLInputElement).scrollWidth >
								(input as HTMLInputElement).clientWidth,
						)
						.map((input) => (input as HTMLInputElement).value),
				);
			expect(cut, "items cut off").toEqual([]);
		});
	}

	test("draws the edges a board was saved with, label and all", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Saved edges");
		await seedCanvas(conversationId, {
			...seededBoard(),
			edges: [
				{ id: "edge-1", source: BOARD.note, target: BOARD.text, label: "then" },
			],
		});
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		// One edge, joining the two blocks it names, with the words it was saved with.
		await expect(page.locator(".svelte-flow__edge")).toHaveCount(1);
		await expect(
			page
				.locator(".svelte-flow__edge-label, .svelte-flow__edge-text")
				.filter({ hasText: "then" })
				.first(),
		).toBeAttached();
		const path = page.locator(".svelte-flow__edge-path").first();
		const d = await path.getAttribute("d");
		expect(d && d.length > 10).toBe(true);
		// RV-3 Minor 4: an arrow says which way it points (the note, then the text):
		// the stored direction was invisible, because no arrowhead was ever drawn.
		await expect(path).toHaveAttribute("marker-end", /url\(['"]?#/);
	});

	test("says what an empty board is for, and points at Insert", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "A fresh board");
		await seedCanvas(conversationId, emptyCanvasBody(), "Fresh board");
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await expect(page.getByTestId("canvas-empty")).toHaveText(
			"Empty board. Insert a block or draw on it.",
		);
		await expect(page.getByTestId("canvas-node")).toHaveCount(0);
	});

	test("inserts each note-shaped kind from the Insert menu, and saves them", {
		tag: "@smoke",
	}, async ({ page }) => {
		const conversationId = await createEmptyConversation(page, "Board to fill");
		const artifactId = await seedCanvas(
			conversationId,
			emptyCanvasBody(),
			"Board to fill",
		);
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const kinds = ["sticky", "text", "frame", "chart", "checklist"] as const;
		for (const [index, kind] of kinds.entries()) {
			await openInsertMenu(page);
			await page.getByTestId(`canvas-insert-${kind}`).click();
			await expect(page.getByTestId("canvas-node")).toHaveCount(index + 1);
			await expect(
				page.locator(`[data-testid="canvas-node"][data-kind="${kind}"]`),
			).toHaveCount(1);
			// What a reader writes opens for typing at once.
			if (kind === "sticky" || kind === "text" || kind === "frame") {
				const field = page.getByRole("textbox").last();
				await expect(field).toBeFocused();
				await page.keyboard.type(`${kind} words`);
				await page.keyboard.press("Escape");
			}
			await expect(page.getByTestId("canvas-empty")).toHaveCount(0);
			// Each block is a step of its own, and the menu is closed again.
			await expect(page.getByTestId("canvas-insert-menu")).toHaveCount(0);
		}

		await savedStatus(page);
		const stored = await storedBoard(artifactId);
		expect(stored.nodes.map((node) => node.type).sort()).toEqual(
			[...kinds].sort(),
		);
		const sticky = stored.nodes.find((node) => node.type === "sticky");
		expect(sticky?.data).toMatchObject({
			text: "sticky words",
			tone: "yellow",
		});
		const text = stored.nodes.find((node) => node.type === "text");
		expect(text?.data).toMatchObject({ text: "text words" });
		const frame = stored.nodes.find((node) => node.type === "frame");
		expect(frame?.data).toMatchObject({
			label: "frame words",
			width: 360,
			height: 260,
		});

		await page.reload({ waitUntil: "networkidle" });
		await openCanvasPanel(page);
		await expect(page.getByTestId("canvas-node")).toHaveCount(5);
		await expect(page.getByText("sticky words")).toBeVisible();
	});

	// RV-3 Minor 1: a note was staggered off blocks that sat at exactly its corner
	// and no others, so it landed on top of whatever was in the middle of the view
	// (and its tone toolbar took the click meant for the block beneath it).
	test("puts an inserted note on free ground, clear of what is in the middle of the view", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Crowded middle",
		);
		await seedCanvas(
			conversationId,
			{
				...emptyCanvasBody(),
				nodes: [
					{
						id: "note-middle",
						type: "sticky",
						position: { x: 0, y: 0 },
						width: 190,
						data: {
							kind: "sticky",
							text: "Museum, 14:00 - book ahead",
							tone: "yellow",
						},
					},
				],
			},
			"Crowded middle",
		);
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await openInsertMenu(page);
		await page.getByTestId("canvas-insert-sticky").click();
		await expect(page.getByTestId("canvas-node")).toHaveCount(2);
		await page.keyboard.press("Escape");

		const before = await nodeBox(page, "note-middle");
		const inserted = await page
			.locator('[data-testid="canvas-node"][data-selected="true"]')
			.evaluate((el) =>
				el.closest(".svelte-flow__node")?.getAttribute("data-id"),
			);
		if (!inserted) throw new Error("the inserted note is not selected");
		const added = await nodeBox(page, inserted);
		const apart =
			added.x + added.width <= before.x ||
			before.x + before.width <= added.x ||
			added.y + added.height <= before.y ||
			before.y + before.height <= added.y;
		expect(
			apart,
			"the inserted note lies clear of the one that was there",
		).toBe(true);
	});

	// RC-3 N7: Insert -> Frame was the one insert that was only staggered off the
	// blocks' corners, so a new frame landed across the frame that was in the middle
	// of the view and its notes (a frame is a backdrop, but one laid across another
	// has to be pulled apart before either can be used). It takes free ground like the
	// other blocks, clear of the frames too.
	test("puts an inserted frame on free ground, clear of the frame and the blocks in the middle of the view", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Crowded frames",
		);
		await seedCanvas(
			conversationId,
			{
				...emptyCanvasBody(),
				nodes: [
					{
						id: "frame-saturday",
						type: "frame",
						position: { x: 0, y: 0 },
						width: 360,
						height: 260,
						data: { kind: "frame", label: "Saturday", width: 360, height: 260 },
					},
					{
						id: "note-inside",
						type: "sticky",
						position: { x: 24, y: 64 },
						parentId: "frame-saturday",
						width: 190,
						data: { kind: "sticky", text: "Museum, 14:00", tone: "yellow" },
					},
					{
						id: "note-outside",
						type: "sticky",
						position: { x: 420, y: 40 },
						width: 190,
						data: { kind: "sticky", text: "Dinner, 19:30", tone: "mint" },
					},
				],
			},
			"Crowded frames",
		);
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await openInsertMenu(page);
		await page.getByTestId("canvas-insert-frame").click();
		await expect(page.getByTestId("canvas-node")).toHaveCount(4);
		await page.keyboard.press("Escape");

		const inserted = await page
			.locator('[data-testid="canvas-node"][data-selected="true"]')
			.evaluate((el) =>
				el.closest(".svelte-flow__node")?.getAttribute("data-id"),
			);
		if (!inserted) throw new Error("the inserted frame is not selected");
		const added = await nodeBox(page, inserted);
		for (const id of ["frame-saturday", "note-inside", "note-outside"]) {
			const other = await nodeBox(page, id);
			const apart =
				added.x + added.width <= other.x ||
				other.x + other.width <= added.x ||
				added.y + added.height <= other.y ||
				other.y + other.height <= added.y;
			expect(apart, `the inserted frame lies clear of ${id}`).toBe(true);
		}
	});

	test("closes the Insert menu on Escape, which hands focus back to Insert, and on a click outside, which leaves focus where the reader clicked", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Menu manners");
		await seedCanvas(conversationId, emptyCanvasBody(), "Menu manners");
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const insert = page.getByTestId("canvas-insert-button");
		const menu = page.getByTestId("canvas-insert-menu");

		await openInsertMenu(page);
		await expect(insert).toHaveAttribute("aria-expanded", "true");
		await expectTopmost(menu, {
			message: "the Insert menu paints above the board",
		});
		await page.keyboard.press("Escape");
		await expect(menu).toHaveCount(0);
		await expect(insert).toHaveAttribute("aria-expanded", "false");
		await expect(insert).toBeFocused();

		await insert.click();
		await expect(menu).toBeVisible();
		await page
			.getByTestId("canvas-board")
			.click({ position: { x: 40, y: 40 } });
		await expect(menu).toHaveCount(0);
		await expect(insert).toHaveAttribute("aria-expanded", "false");
		// A press elsewhere is the reader going elsewhere: nothing pulls focus
		// back into the toolbar, and nothing was inserted.
		await expect(insert).not.toBeFocused();
		expect(await nodeCount(page)).toBe(0);
	});

	test("moves between the menu's rows with the arrow keys, one tab stop", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Menu keys");
		await seedCanvas(conversationId, emptyCanvasBody(), "Menu keys");
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const popover = await openInsertMenu(page);
		const rows = page.getByRole("menuitem");
		// The five a reader writes and "Search the web…" (the web search is offered wherever there is a chat).
		await expect(rows).toHaveCount(6);
		// The popover puts focus on its first control in a timer of its own, straight
		// after it mounts; a row focused before that lands loses its focus to it (a
		// race a busy machine makes easy to lose). The keys are driven after it.
		await expect(popover.getByRole("button", { name: "Close" })).toBeFocused();
		await rows.first().focus();
		await page.keyboard.press("ArrowDown");
		await expect(rows.nth(1)).toBeFocused();
		await page.keyboard.press("End");
		await expect(rows.last()).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(rows.first()).toBeFocused();
		// Only the row that has the roving position is a tab stop.
		const tabStops = await rows.evaluateAll(
			(nodes) =>
				nodes.filter((node) => node.getAttribute("tabindex") === "0").length,
		);
		expect(tabStops).toBe(1);
	});

	test("a tick on the board is a saved edit: it survives a reload", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Tick me");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const charger = page.getByRole("checkbox", {
			name: "Charger: toggle done",
		});
		await expect(charger).not.toBeChecked();
		await charger.check();
		await expect(charger).toBeChecked();
		await savedStatus(page);

		const stored = await storedBoard(artifactId);
		const list = stored.nodes.find((node) => node.id === BOARD.list);
		expect(list?.data).toMatchObject({
			items: [
				{ id: "i1", done: true },
				{ id: "i2", done: true },
			],
		});
		// A photo block with no photos in it came through the save untouched.
		expect(
			stored.nodes.find((node) => node.id === BOARD.photo)?.data,
		).toMatchObject({ kind: "photo", items: [] });
		expect(stored.nodes).toHaveLength(6);

		await page.reload({ waitUntil: "networkidle" });
		await openCanvasPanel(page);
		await expect(
			page.getByRole("checkbox", { name: "Charger: toggle done" }),
		).toBeChecked();
	});

	test("undoes and redoes the reader's own steps, from the toolbar and from the keyboard", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Undo me");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const undo = page.getByTestId("canvas-undo");
		const redo = page.getByTestId("canvas-redo");
		await expect(undo).toBeDisabled();
		await expect(redo).toBeDisabled();

		const charger = page.getByRole("checkbox", {
			name: "Charger: toggle done",
		});
		await charger.check();
		await expect(undo).toBeEnabled();
		await undo.click();
		await expect(charger).not.toBeChecked();
		await expect(redo).toBeEnabled();
		await redo.click();
		await expect(charger).toBeChecked();

		// From the keyboard, with the focus on the board and not in a field.
		await page.getByTestId("canvas-tool-select").focus();
		// The command key is the emulated browser's own (`navigator.platform`,
		// which Playwright's desktop Chrome reports as Windows): Ctrl.
		await page.keyboard.press("Control+z");
		await expect(charger).not.toBeChecked();
		await page.keyboard.press("Control+Shift+z");
		await expect(charger).toBeChecked();
	});

	test("edits a note in place, on a double-click, and keeps what is typed", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Edit a note");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await page.getByTestId("canvas-sticky").dblclick();
		const field = page.getByRole("textbox", { name: "Sticky note" });
		await expect(field).toBeFocused();
		await field.fill("Lunch at the market, then the museum");
		await page.keyboard.press("Escape");
		await expect(field).toHaveCount(0);
		await expect(
			page.getByText("Lunch at the market, then the museum"),
		).toBeVisible();
		await savedStatus(page);
		const stored = await storedBoard(artifactId);
		expect(
			stored.nodes.find((node) => node.id === BOARD.note)?.data,
		).toMatchObject({ text: "Lunch at the market, then the museum" });
	});

	test("moves a block by dragging it, and saves where it was dropped", {
		tag: "@smoke",
	}, async ({ page }) => {
		const conversationId = await createEmptyConversation(page, "Move me");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const text = page.locator(`.svelte-flow__node[data-id="${BOARD.text}"]`);
		const box = await text.boundingBox();
		if (!box) throw new Error("the text block has no box");
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(
			box.x + box.width / 2 + 90,
			box.y + box.height / 2 + 50,
			{
				steps: 10,
			},
		);
		await page.mouse.up();
		await savedStatus(page);
		const moved = (await storedBoard(artifactId)).nodes.find(
			(node) => node.id === BOARD.text,
		);
		expect(moved?.position.x).toBeGreaterThan(480);
		expect(moved?.position.y).toBeGreaterThan(60);
	});

	test("deletes a selected block from its toolbar, and Undo brings it back", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Delete me");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await page.getByTestId("canvas-text").click();
		await expect(page.getByTestId("canvas-node-toolbar")).toBeVisible();
		await page.getByTestId("canvas-node-delete").click();
		await expect(page.getByTestId("canvas-node")).toHaveCount(5);
		await savedStatus(page);
		expect(
			(await storedBoard(artifactId)).nodes.some(
				(node) => node.id === BOARD.text,
			),
		).toBe(false);

		await page.getByTestId("canvas-undo").click();
		await expect(page.getByTestId("canvas-node")).toHaveCount(6);
		await expect(page.getByText("Weekend plan")).toBeVisible();
		await savedStatus(page);
		expect(
			(await storedBoard(artifactId)).nodes.some(
				(node) => node.id === BOARD.text,
			),
		).toBe(true);
	});

	test("deletes a selected block with the Delete key, but not while a field has the keyboard", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Keys delete");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		// Typing Backspace in a note's field edits the note; it never deletes it.
		await page.getByTestId("canvas-sticky").dblclick();
		const field = page.getByRole("textbox", { name: "Sticky note" });
		await expect(field).toBeFocused();
		await page.keyboard.press("Backspace");
		await expect(page.getByTestId("canvas-node")).toHaveCount(6);
		await page.keyboard.press("Escape");

		await page.getByTestId("canvas-text").click();
		await page.keyboard.press("Delete");
		await expect(page.getByTestId("canvas-node")).toHaveCount(5);
	});

	test("connects two blocks with one drag from an anchor: exactly one edge, with an id of the board's own", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Connect them");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await page.getByTestId("canvas-sticky").click();
		const anchor = page.locator(
			`.svelte-flow__handle[data-nodeid="${BOARD.note}"][data-handleid="right"]`,
		);
		await expect(anchor).toBeVisible();
		const from = await anchor.boundingBox();
		const target = await page
			.locator(`.svelte-flow__node[data-id="${BOARD.text}"]`)
			.boundingBox();
		if (!from || !target) throw new Error("no boxes");
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(
			target.x + target.width / 2,
			target.y + target.height / 2,
			{
				steps: 12,
			},
		);
		await page.mouse.up();
		await expect(page.locator(".svelte-flow__edge")).toHaveCount(1);
		await savedStatus(page);
		const { edges } = await storedBoard(artifactId);
		expect(edges).toHaveLength(1);
		expect(edges[0]).toMatchObject({ source: BOARD.note, target: BOARD.text });
		expect(edges[0].id.length).toBeGreaterThan(0);
		expect(edges[0].id.length).toBeLessThanOrEqual(128);
		expect(edges[0].id.startsWith("xy-edge__")).toBe(false);
	});

	test("moves a frame by its name chip, and what is inside it goes along", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Move the frame",
		);
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const chip = page.getByTestId("canvas-frame-label");
		const before = await page.getByTestId("canvas-sticky").boundingBox();
		const at = await chip.boundingBox();
		if (!at || !before) throw new Error("no boxes");
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
		await page.mouse.down();
		await page.mouse.move(at.x + at.width / 2 + 70, at.y + at.height / 2 + 45, {
			steps: 10,
		});
		await page.mouse.up();
		await savedStatus(page);

		const after = await page.getByTestId("canvas-sticky").boundingBox();
		expect(after && after.x - before.x).toBeGreaterThan(50);
		const stored = await storedBoard(artifactId);
		const frame = stored.nodes.find((node) => node.id === BOARD.frame);
		const note = stored.nodes.find((node) => node.id === BOARD.note);
		expect(frame?.position.x).toBeGreaterThan(40);
		// The note keeps its place INSIDE the frame: it moved with it.
		expect(note?.parentId).toBe(BOARD.frame);
		expect(note?.position).toEqual({ x: 20, y: 60 });
	});

	test("resizes a frame from a corner, and its size is the same on the node and in its data", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Resize me");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await page.getByTestId("canvas-frame-label").click();
		const corner = page.locator(
			`.svelte-flow__node[data-id="${BOARD.frame}"] .svelte-flow__resize-control.handle.bottom.right`,
		);
		await expect(corner).toBeVisible();
		const at = await corner.boundingBox();
		if (!at) throw new Error("no corner box");
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
		await page.mouse.down();
		await page.mouse.move(at.x + at.width / 2 + 60, at.y + at.height / 2 + 40, {
			steps: 8,
		});
		await page.mouse.up();
		await savedStatus(page);
		const frame = (await storedBoard(artifactId)).nodes.find(
			(node) => node.id === BOARD.frame,
		);
		expect(frame?.width).toBeGreaterThan(360);
		expect(frame?.height).toBeGreaterThan(300);
		expect(frame?.data).toMatchObject({
			kind: "frame",
			width: frame?.width,
			height: frame?.height,
		});
	});

	test("keeps the board's own content clear of the toolbar and the minimap", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(
			page,
			"Clear of chrome",
		);
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const toolbar = page.getByTestId("canvas-toolbar");
		await expect(toolbar).toBeVisible();
		const rects = await page.evaluate(() => {
			const box = (element: Element | null) => {
				if (!element) return null;
				const { left, top, right, bottom } = element.getBoundingClientRect();
				return { left, top, right, bottom };
			};
			return {
				board: box(document.querySelector('[data-testid="canvas-board"]')),
				toolbar: box(document.querySelector('[data-testid="canvas-toolbar"]')),
				minimap: box(document.querySelector(".svelte-flow__minimap")),
				zoom: box(document.querySelector('[data-testid="canvas-zoom"]')),
				nodes: Array.from(
					document.querySelectorAll('[data-testid="canvas-node"]'),
				).map((node) => box(node.closest(".svelte-flow__node"))),
			};
		});
		expect(rects.board).not.toBeNull();
		const overlaps = (
			a: { left: number; top: number; right: number; bottom: number },
			b: { left: number; top: number; right: number; bottom: number },
		) =>
			a.left < b.right &&
			a.right > b.left &&
			a.top < b.bottom &&
			a.bottom > b.top;
		const chrome = [rects.toolbar, rects.minimap, rects.zoom].filter(
			(rect): rect is NonNullable<typeof rect> => rect !== null,
		);
		expect(chrome.length).toBeGreaterThanOrEqual(2);
		for (const node of rects.nodes) {
			expect(node).not.toBeNull();
			for (const item of chrome) {
				expect(
					node && overlaps(node, item),
					"a block sits under the board's chrome",
				).toBe(false);
			}
		}
		// And every block is inside the board.
		const board = rects.board;
		if (!board) return;
		for (const node of rects.nodes) {
			expect(
				node && node.left >= board.left - 1 && node.right <= board.right + 1,
			).toBe(true);
			expect(
				node && node.top >= board.top - 1 && node.bottom <= board.bottom + 1,
			).toBe(true);
		}
	});

	test("the zoom buttons zoom the board, in and out, and the level says so", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Zoom me");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const level = page.getByTestId("canvas-zoom-level");
		const before = (await cameraOf(page)).zoom;
		await page.getByTestId("canvas-zoom-in").click();
		await expect
			.poll(async () => (await cameraOf(page)).zoom)
			.toBeCloseTo(before * 1.2, 2);
		await expect(level).toHaveText(`${Math.round(before * 1.2 * 100)}%`);
		await page.getByTestId("canvas-zoom-out").click();
		await page.getByTestId("canvas-zoom-out").click();
		await expect
			.poll(async () => (await cameraOf(page)).zoom)
			.toBeCloseTo(before / 1.2, 2);
	});

	test("a bare pan is not a save", async ({ page }) => {
		const conversationId = await createEmptyConversation(page, "Look around");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const before = (
			await db
				.select({ id: artifactVersions.id })
				.from(artifactVersions)
				.where(eq(artifactVersions.artifactId, artifactId))
		).length;
		// Pan with the Pan tool, then zoom with the chip.
		await page.getByTestId("canvas-tool-pan").click();
		const board = page.getByTestId("canvas-board");
		const box = await board.boundingBox();
		if (!box) throw new Error("board has no box");
		await page.mouse.move(box.x + 80, box.y + box.height - 160);
		await page.mouse.down();
		await page.mouse.move(box.x + 200, box.y + box.height - 200, { steps: 8 });
		await page.mouse.up();
		await page.getByTestId("canvas-zoom-in").click();
		// Long enough for a settle delay and an autosave debounce to have passed.
		await page.waitForTimeout(2_500);
		const after = (
			await db
				.select({ id: artifactVersions.id })
				.from(artifactVersions)
				.where(eq(artifactVersions.artifactId, artifactId))
		).length;
		expect(after).toBe(before);
		await expect(page.getByTestId("canvas-save-status")).toHaveText("");
	});

	test("says so when another writer got there first, and keeps the reader's board on screen until they reload", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Two writers");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await page.route("**/api/artifacts/*/body**", (route) =>
			route.fulfill({
				status: 409,
				contentType: "application/json",
				body: JSON.stringify({ ok: false, reason: "version_conflict" }),
			}),
		);
		await page.getByRole("checkbox", { name: "Charger: toggle done" }).check();
		const banner = page.getByTestId("canvas-conflict");
		await expect(banner).toBeVisible({ timeout: 10_000 });
		await expect(banner).toContainText(
			"Alfy or another window changed the board, so your last step was not saved. Reload to see the newest version.",
		);
		// The reader's own step is still on screen, and the board no longer takes new ones.
		await expect(
			page.getByRole("checkbox", { name: "Charger: toggle done" }),
		).toBeChecked();
		await expect(page.getByTestId("canvas-insert-button")).toBeDisabled();

		await page.unroute("**/api/artifacts/*/body**");
		await banner.getByRole("button", { name: "Reload" }).click();
		await expect(page.getByTestId("canvas-conflict")).toHaveCount(0);
		await expect(
			page.getByRole("checkbox", { name: "Charger: toggle done" }),
		).not.toBeChecked();
	});

	test("tells the reader when blocks could not be read, once, and lets them dismiss it", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Partly unreadable",
		);
		const artifactId = await seedCanvas(conversationId, seededBoard());
		// A body a version behind: a block of a kind nobody knows.
		const stored = JSON.parse(boardJson(seededBoard())) as CanvasBody;
		(stored.nodes as unknown[]).push({
			id: "ghost",
			type: "hologram",
			position: { x: 5, y: 5 },
			data: { kind: "hologram" },
		});
		await db
			.update(artifacts)
			.set({ contentText: JSON.stringify(stored) })
			.where(eq(artifacts.id, artifactId));
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const notice = page.getByTestId("canvas-dropped-notice");
		await expect(notice).toContainText(
			"1 block(s) could not be read and were left out.",
		);
		await expect(page.getByTestId("canvas-node")).toHaveCount(6);
		await notice.getByRole("button", { name: "Dismiss" }).click();
		await expect(notice).toHaveCount(0);
	});

	test("keeps working through a dropped connection: says so, and saves again when it is back", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Offline");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		await page.route("**/api/artifacts/*/body**", (route) =>
			route.abort("connectionrefused"),
		);
		await page.getByRole("checkbox", { name: "Charger: toggle done" }).check();
		const banner = page.getByTestId("canvas-offline");
		await expect(banner).toBeVisible({ timeout: 10_000 });
		await expect(banner).toContainText("You are offline.");
		// "Saved" stays off while nothing has been saved.
		await expect(page.getByTestId("canvas-save-status")).not.toHaveText(
			/Saved/,
		);
		// The board itself is still the reader's to use.
		await expect(page.getByTestId("canvas-insert-button")).toBeEnabled();

		await page.unroute("**/api/artifacts/*/body**");
		await page.evaluate(() => window.dispatchEvent(new Event("online")));
		await savedStatus(page);
		await expect(banner).toHaveCount(0);
		const list = (await storedBoard(artifactId)).nodes.find(
			(node) => node.id === BOARD.list,
		);
		expect(list?.data).toMatchObject({
			items: [{ done: true }, { done: true }],
		});
	});

	test("offers a retry when a save is refused, and says so when the board is too big or gone", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Refused saves");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		// A refusal that is not the reader's doing: a Retry, and it works.
		let refuse = true;
		await page.route("**/api/artifacts/*/body**", (route) =>
			refuse
				? route.fulfill({
						status: 400,
						contentType: "application/json",
						body: JSON.stringify({ ok: false, reason: "invalid_patch" }),
					})
				: route.continue(),
		);
		const charger = page.getByRole("checkbox", {
			name: "Charger: toggle done",
		});
		await charger.check();
		const failed = page.getByTestId("canvas-save-failed");
		await expect(failed).toContainText("Could not save the board.", {
			timeout: 10_000,
		});
		refuse = false;
		await failed.getByRole("button", { name: "Retry" }).click();
		await savedStatus(page);
		await expect(failed).toHaveCount(0);

		// Too big to save: a sentence, not silence.
		await page.unroute("**/api/artifacts/*/body**");
		await page.route("**/api/artifacts/*/body**", (route) =>
			route.fulfill({
				status: 413,
				contentType: "application/json",
				body: JSON.stringify({ ok: false, reason: "too_large" }),
			}),
		);
		await charger.uncheck();
		await expect(page.getByTestId("canvas-too-large")).toContainText(
			"This board is too big to save.",
			{ timeout: 10_000 },
		);

		// Deleted while open: the board area says so, and no further writes are tried.
		await page.unroute("**/api/artifacts/*/body**");
		await page.route("**/api/artifacts/*/body**", (route) =>
			route.fulfill({
				status: 404,
				contentType: "application/json",
				body: JSON.stringify({ ok: false, reason: "not_found" }),
			}),
		);
		await charger.check();
		await expect(page.getByTestId("canvas-deleted")).toContainText(
			"This board was deleted.",
			{ timeout: 10_000 },
		);
		await expect(page.getByTestId("canvas-board")).toHaveCount(0);
	});

	test("the chat's card says what the board holds and opens it", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Card and board",
		);
		const artifactId = await seedCanvas(
			conversationId,
			seededBoard(),
			"Weekend board",
		);
		// The message a create_artifact call leaves behind (artifact-delete.spec.ts's shape).
		await db.insert(messages).values({
			id: randomUUID(),
			conversationId,
			messageSequence: 900,
			role: "assistant",
			content: "Made the board.",
			toolCalls: JSON.stringify([
				{
					type: "tool_call",
					callId: "e2e-canvas-call",
					name: "create_artifact",
					input: { artifactType: "canvas", title: "Weekend board" },
					status: "done",
					outputSummary: 'Created Canvas "Weekend board"',
					sourceType: "tool",
					metadata: {
						ok: true,
						artifactId,
						artifactKind: "canvas",
						artifactTitle: "Weekend board",
					},
				},
			]),
			createdAt: new Date(),
		});
		await openChatAndReload(page, conversationId);

		const head = page.getByTestId("artifact-card-head");
		await expect(head).toContainText("Canvas · 6 blocks");
		// When it last changed, in words; the version number is History's
		// fine print and never on a card (ruling 76).
		await expect(head).toContainText(/edited /);
		await expect(head).not.toContainText(/\bv\d/);
		// No board is drawn in the chat: the card is the head, nothing more.
		await expect(page.locator(".svelte-flow")).toHaveCount(0);
		await head.click();
		await expect(page.getByTestId("canvas-board")).toBeVisible({
			timeout: 15_000,
		});
		await expect(page.getByTestId("canvas-node")).toHaveCount(6);
	});

	test("offers a retry when the board cannot be opened", async ({ page }) => {
		const conversationId = await createEmptyConversation(page, "Cannot open");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		let failing = true;
		await page.route(/\/api\/artifacts\/[^/?]+(\?.*)?$/, (route) =>
			failing && route.request().method() === "GET"
				? route.fulfill({ status: 500, body: "{}" })
				: route.continue(),
		);
		await page.getByTestId("artifact-count-button").click();
		await page
			.getByTestId("artifact-panel-list")
			.getByTestId("artifact-row")
			.first()
			.click();
		const error = page.getByTestId("canvas-load-error");
		await expect(error).toBeVisible({ timeout: 10_000 });
		await expect(error).toContainText("Could not open the board.");
		failing = false;
		await error.getByRole("button", { name: "Retry" }).click();
		await expect(page.getByTestId("canvas-board")).toBeVisible({
			timeout: 10_000,
		});
	});

	test("names every control and every block, and the keyboard reaches the toolbar before the blocks", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Names and order",
		);
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const toolbar = page.getByRole("toolbar", { name: "Canvas tools" });
		await expect(toolbar).toBeVisible();
		for (const name of [
			"Select",
			"Pan",
			"Draw",
			"Note",
			"Undo",
			"Redo",
			"Insert",
			"Ask Alfy",
		]) {
			await expect(toolbar.getByRole("button", { name })).toBeVisible();
		}
		// A mode says whether it is on; the menu button says what it opens.
		await expect(
			toolbar.getByRole("button", { name: "Select" }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(toolbar.getByRole("button", { name: "Pan" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		await expect(
			toolbar.getByRole("button", { name: "Insert" }),
		).toHaveAttribute("aria-haspopup", "menu");
		// Each block is announced by what it is and what it says.
		await expect(
			page.getByRole("group", { name: "Sticky note: Lunch at the market" }),
		).toBeVisible();
		await expect(
			page.getByRole("group", { name: "Text: Weekend plan" }),
		).toBeVisible();
		await expect(
			page.getByRole("group", { name: "Frame: Saturday" }),
		).toBeVisible();
		await expect(
			page.getByRole("group", { name: "Checklist: Pack" }),
		).toBeVisible();

		await expect(toolbar.getByRole("button", { name: "Note" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);

		// Tab order: Select, Pan, Draw, Comment (Undo and Redo are off with nothing
		// to undo), Insert, Ask Alfy, then on into the blocks.
		await toolbar.getByRole("button", { name: "Select" }).focus();
		await page.keyboard.press("Tab");
		await expect(toolbar.getByRole("button", { name: "Pan" })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(toolbar.getByRole("button", { name: "Draw" })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(toolbar.getByRole("button", { name: "Note" })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(toolbar.getByRole("button", { name: "Insert" })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(
			toolbar.getByRole("button", { name: "Ask Alfy" }),
		).toBeFocused();
		await page.keyboard.press("Tab");
		const landedOnABlock = await page.evaluate(() =>
			document.activeElement?.classList.contains("svelte-flow__node"),
		);
		expect(landedOnABlock).toBe(true);
		// And it shows where it is: a real outline, from the app's focus ring.
		const outline = await page.evaluate(() => {
			const style = getComputedStyle(document.activeElement as Element);
			return {
				style: style.outlineStyle,
				width: Number.parseFloat(style.outlineWidth),
			};
		});
		expect(outline.style).not.toBe("none");
		expect(outline.width).toBeGreaterThanOrEqual(2);
	});

	test("opens a block for editing from the keyboard: Enter on the focused note", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Keyboard edit");
		const artifactId = await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const note = page.getByRole("group", {
			name: "Sticky note: Lunch at the market",
		});
		await note.focus();
		await page.keyboard.press("Enter");
		const field = page.getByRole("textbox", { name: "Sticky note" });
		await expect(field).toBeFocused();
		await page.keyboard.type(", then coffee");
		await page.keyboard.press("Escape");
		// Focus is back on the note, not lost.
		await expect(note).toBeFocused();
		await savedStatus(page);
		expect(
			(await storedBoard(artifactId)).nodes.find(
				(node) => node.id === BOARD.note,
			)?.data,
		).toMatchObject({ text: "Lunch at the market, then coffee" });
	});

	test("collapses its toolbar on a phone: no Pan, and every button is a full-size touch target", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(page, "On the phone");
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);

		const toolbar = page.getByTestId("canvas-toolbar");
		await expect(toolbar).toBeVisible();
		await expect(page.getByTestId("canvas-tool-select")).toBeVisible();
		await expect(page.getByTestId("canvas-insert-button")).toBeVisible();
		await expect(page.getByTestId("canvas-tool-pan")).toHaveCount(0);
		const box = await toolbar.boundingBox();
		expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
		// No overview on a phone: the room is the board's.
		await expect(page.locator(".svelte-flow__minimap")).toHaveCount(0);
		// Every tool is a full-size touch target.
		for (const button of await toolbar.getByRole("button").all()) {
			const size = await button.boundingBox();
			expect(size && size.width >= 44 && size.height >= 44).toBe(true);
		}
		// The zoom sits above the toolbar, not under it.
		const ask = await toolbar
			.getByRole("button", { name: "Ask Alfy" })
			.boundingBox();
		const select = await page.getByTestId("canvas-tool-select").boundingBox();
		if (!ask || !select) throw new Error("Toolbar buttons have no layout");
		expect(ask.y).toBeCloseTo(select.y);
		const zoom = await page.getByTestId("canvas-zoom").boundingBox();
		expect(zoom && box && zoom.y + zoom.height <= box.y).toBe(true);
		await expect(
			page.getByRole("toolbar", { name: "Canvas tools" }),
		).toBeVisible();
	});
	test("keeps every Board control reachable at 320 pixels in Hungarian", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 800 });
		await page.emulateMedia({ colorScheme: "dark" });
		const conversationId = await createEmptyConversation(page, "Narrow Board");
		await seedCanvas(conversationId, seededBoard());
		await setUiLanguage("hu");
		try {
			await openChatAndReload(page, conversationId);
			await openCanvasPanel(page);

			const toolbar = page.getByTestId("canvas-toolbar");
			const ask = toolbar.getByRole("button", { name: "Alfy megkérdezése" });
			await expect(ask).toBeVisible();
			const pane = await page.getByTestId("canvas-board").boundingBox();
			const bar = await toolbar.boundingBox();
			const zoom = await page.getByTestId("canvas-zoom").boundingBox();
			if (!pane || !bar || !zoom)
				throw new Error("Board controls have no layout");
			expect(zoom.y + zoom.height).toBeLessThanOrEqual(bar.y);
			for (const button of await toolbar.getByRole("button").all()) {
				const size = await button.boundingBox();
				if (!size) throw new Error("Toolbar button has no layout");
				expect(size.width).toBeGreaterThanOrEqual(44);
				expect(size.height).toBeGreaterThanOrEqual(44);
				expect(size.x).toBeGreaterThanOrEqual(pane.x);
				expect(size.x + size.width).toBeLessThanOrEqual(pane.x + pane.width);
			}
			await expectTopmost(ask, {
				message: "Ask Alfy can receive a touch",
				probe: "center",
			});
		} finally {
			await setUiLanguage("en");
		}
	});
});

// RV-3 Minor 3: a finger is not a pointer. The connection anchors of a selected block
// are 9 px (5 px at a phone's fit zoom) and its resize corners 8 px, and neither had a
// larger hit area, so connecting or resizing with a finger was impractical. Each gets an
// invisible hit area of about 24 px on the screen, whatever the zoom, on a touch screen.
// F28 (ruling 77): a pointer is not a pin either. The resize corners keep their small dot
// and have that 24 px (the least WCAG 2.2 asks of a target) for a mouse too, and 44 px for
// a finger; the anchors, which a mouse has no need of, keep to the finger's alone.
/** The handles a selected block shows, and the ones a point 10 px from their centre does not reach. */
async function handlesMissedFromTenPixels(page: Page, id: string) {
	return page.evaluate((nodeId) => {
		const handles = [
			...document.querySelectorAll(
				`.svelte-flow__node[data-id="${nodeId}"] .svelte-flow__handle.canvas-anchor--shown, .svelte-flow__node[data-id="${nodeId}"] .svelte-flow__resize-control.handle`,
			),
		];
		const missed = handles
			.filter((handle) => {
				const rect = handle.getBoundingClientRect();
				const hit = document.elementFromPoint(
					rect.left + rect.width / 2 + 10,
					rect.top + rect.height / 2,
				);
				return !(hit === handle || handle.contains(hit));
			})
			.map((handle) => handle.className);
		return { total: handles.length, missed };
	}, id);
}

/** A board of one note, so the camera fits it large and its handles are far from each other. */
function oneNoteBoard(): CanvasBody {
	return {
		...emptyCanvasBody(),
		nodes: [
			{
				id: "note-alone",
				type: "sticky",
				position: { x: 0, y: 0 },
				width: 190,
				data: {
					kind: "sticky",
					text: "A note with a few more words, so it is not a sliver",
					tone: "yellow",
				},
			},
		],
	};
}

test.describe("a selected block's handles, by pointer", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("have a hit area of their own with a mouse: the resize corners are reached from 10 px, the anchors are not", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page, "Mouse handles");
		await seedCanvas(conversationId, oneNoteBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);
		const note = await nodeBox(page, "note-alone");
		await page.mouse.click(note.x + note.width / 2, note.y + note.height / 2);
		await expect(
			page.locator('.svelte-flow__node[data-id="note-alone"]'),
		).toHaveClass(/selected/);
		const { total, missed } = await handlesMissedFromTenPixels(
			page,
			"note-alone",
		);
		expect(total).toBe(8);
		// The four connection anchors are missed from 10 px; the four resize corners are not.
		expect(missed).toHaveLength(4);
		expect(missed.every((name) => name.includes("canvas-anchor"))).toBe(true);
	});
});

test.describe("on a touch screen", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("a selected block's anchors and resize corners can be hit from 10 px away", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Finger handles",
		);
		await seedCanvas(conversationId, oneNoteBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);
		expect(
			await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
		).toBe(true);
		const note = await nodeBox(page, "note-alone");
		await page.touchscreen.tap(
			note.x + note.width / 2,
			note.y + note.height / 2,
		);
		await expect(
			page.locator('.svelte-flow__node[data-id="note-alone"]'),
		).toHaveClass(/selected/);
		await page.waitForTimeout(400);
		const { total, missed } = await handlesMissedFromTenPixels(
			page,
			"note-alone",
		);
		expect(total).toBe(8);
		expect(missed).toEqual([]);
	});

	test("and so can a big block's when the board is zoomed far out: the hit area is 24 px on the screen, not on the board", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Far out handles",
		);
		await seedCanvas(conversationId, seededBoard());
		await openChatAndReload(page, conversationId);
		await openCanvasPanel(page);
		// The whole board fits the phone: far out.
		expect((await cameraOf(page)).zoom).toBeLessThan(0.6);
		const chip = page.getByTestId("canvas-frame-label").first();
		const at = await chip.boundingBox();
		if (!at) throw new Error("no frame chip");
		await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
		await expect(
			page.locator(`.svelte-flow__node[data-id="${BOARD.frame}"]`),
		).toHaveClass(/selected/);
		await page.waitForTimeout(400);
		const { total, missed } = await handlesMissedFromTenPixels(
			page,
			BOARD.frame,
		);
		expect(total).toBe(8);
		expect(missed).toEqual([]);
	});
});
