import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { artifacts, artifactVersions } from "../../src/lib/server/db/schema";
import { createArtifact } from "../../src/lib/server/services/artifacts";
import type {
	CanvasBody,
	CanvasNode,
} from "../../src/lib/shared/artifacts/canvas";
import { boardJson } from "../../src/lib/shared/artifacts/canvas-body";
import {
	AI_SMOKE_CANVAS_EDIT_FINAL_TEXT,
	AI_SMOKE_CANVAS_EDIT_MARKER,
	encodeCanvasEditScenarioPayload,
} from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import {
	cameraOf,
	dragBetween,
	nodeBox,
	openCanvasPanel,
	openChatAndReload,
	savedStatus,
	storedBoard,
	testUserId,
} from "./artifact-canvas-helpers";
import {
	createTemporaryFakeProviderModel,
	deleteTemporaryProvider,
	snapshotUserModelPreference,
	updateUserModelPreference,
} from "./artifact-live-edit.helpers";
import { setLanguage } from "./chat-item-turn-helpers";
import {
	createEmptyConversation,
	expectTopmost,
	login,
	sendMessage,
	waitForMotionToSettle,
} from "./helpers";

// Alfy's change to a board, seen and decided (Feature 2 · Artifacts, Slice 3, T6
// and ruling 63). A REAL `edit_artifact` call on a board, driven through the real
// `/api/chat/stream` by the fake OpenAI-compatible provider (the mechanism
// `artifact-document.spec.ts`'s "T8 live" established): the model is scripted with
// the exact ops, the real handler judges them and writes one Alfy version, and the
// open panel draws it. What the unit suites cannot see is here: that the frame and
// the pill really show, that the structure is drawn before the glide and the glide
// is a glide, that a change is decided as one change and survives a reload, and
// that a body built after the call settled does not draw it a second time.

const FRAME = "frame-saturday";
const LUNCH = "note-lunch";
const MUSEUM = "note-museum";
const DINNER = "note-dinner";
const PLAN = "text-plan";
const PHOTO = "photo-selected";
const OTHER_PHOTO = "photo-other";
const MUSEUM_AT = { x: 420, y: 40 };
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
				id: FRAME,
				type: "frame",
				position: { x: 20, y: 20 },
				width: 320,
				height: 260,
				data: { kind: "frame", label: "Saturday", width: 320, height: 260 },
			},
			note(LUNCH, 24, 64, "Lunch at the market", FRAME),
			note(MUSEUM, MUSEUM_AT.x, MUSEUM_AT.y, "Museum, 14:00"),
			note(DINNER, 420, 200, "Dinner, 19:30"),
			{
				id: PLAN,
				type: "text",
				position: { x: 420, y: 340 },
				data: { kind: "text", text: "Weekend plan" },
			},
		],
		edges: [],
		viewport: CAMERA,
		annotations: [],
	};
}

/** The change most tests script: a new frame with a note in it, and the museum moved. A highlight points at the lunch. */
const PLANNED_SUNDAY = [
	{
		op: "add_frame",
		id: "frame-sunday",
		label: "Sunday",
		position: { x: 20, y: 320 },
		size: { width: 320, height: 200 },
	},
	{
		op: "add_node",
		node: {
			id: "note-brunch",
			type: "sticky",
			parentId: "frame-sunday",
			position: { x: 20, y: 60 },
			data: { kind: "sticky", text: "Brunch, 10:30", tone: "mint" },
		},
	},
	{ op: "move", id: MUSEUM, to: { x: 470, y: 100 } },
	{ op: "highlight", ids: [LUNCH] },
];

const fakeProvider = createOpenAICompatibleProviderHarness();

test.beforeAll(async () => {
	await fakeProvider.start();
});
test.afterAll(async () => {
	await fakeProvider.stop();
});
test.beforeEach(async () => {
	await fakeProvider.reset();
});

type Scene = {
	conversationId: string;
	artifactId: string;
	cleanup: () => Promise<void>;
};

/** A board made through the service (its version's hash is real, which the edit tool's own write is checked against), a fake model to script it, the chat open on it. */
async function open(
	page: Page,
	options: { panel?: boolean; body?: CanvasBody } = {},
): Promise<Scene> {
	await login(page);
	const previousPreference = await snapshotUserModelPreference(page);
	const conversationId = await createEmptyConversation(page);
	const userId = await testUserId();
	const created = await createArtifact({
		userId,
		conversationId,
		kind: "canvas",
		title: "Weekend board",
		body: boardJson(options.body ?? board()),
		author: "user",
		versionSummary: "Created",
	});
	if (!created.ok) throw new Error(created.reason);
	const provider = await createTemporaryFakeProviderModel(
		page,
		fakeProvider.baseURL,
	);
	await updateUserModelPreference(page, provider.selectedModel);
	await openChatAndReload(page, conversationId);
	if (options.panel !== false) await openCanvasPanel(page);
	return {
		conversationId,
		artifactId: created.artifact.id,
		cleanup: async () => {
			await updateUserModelPreference(page, previousPreference);
			await deleteTemporaryProvider(page, provider.providerId);
		},
	};
}

/** What the reader asks the chat: the fake model answers it with an `edit_artifact` call of exactly these ops. */
async function askAlfy(
	page: Page,
	artifactId: string,
	ops: unknown[],
	summary = "Planned Sunday",
) {
	await sendMessage(
		page,
		`${AI_SMOKE_CANVAS_EDIT_MARKER} ${encodeCanvasEditScenarioPayload({ artifactId, summary, ops })}`,
	);
}

/** Observe the short arranging state on a paint frame, starting before the send. */
async function observeArranging(page: Page) {
	const frame = await page.waitForFunction(
		() => {
			const banner = document.querySelector('[data-testid="canvas-arranging"]');
			const outline = document.querySelector(
				'[data-testid="canvas-arranging-frame"]',
			);
			const ask = document.querySelector<HTMLButtonElement>(
				'[data-testid="canvas-tool-ask"]',
			);
			const visible = (el: Element | null) => {
				if (!el?.checkVisibility({ visibilityProperty: true })) return false;
				const box = el.getBoundingClientRect();
				return box.width > 0 && box.height > 0;
			};
			if (!visible(banner) || !visible(outline)) return null;
			return {
				label: banner?.textContent,
				disabled: ask?.disabled,
				title: ask?.title,
			};
		},
		undefined,
		{ polling: "raf", timeout: 20_000 },
	);
	return frame.jsonValue();
}

async function landed(page: Page) {
	await expect(page.getByText(AI_SMOKE_CANVAS_EDIT_FINAL_TEXT)).toBeVisible({
		timeout: 30_000,
	});
	await expect(page.getByTestId("canvas-review-bar")).toBeVisible({
		timeout: 15_000,
	});
}

async function versions(artifactId: string) {
	return db
		.select({
			versionNumber: artifactVersions.versionNumber,
			author: artifactVersions.author,
			summary: artifactVersions.summary,
		})
		.from(artifactVersions)
		.where(eq(artifactVersions.artifactId, artifactId))
		.orderBy(artifactVersions.versionNumber);
}

async function marker(artifactId: string) {
	const [row] = await db
		.select({ metadataJson: artifacts.metadataJson })
		.from(artifacts)
		.where(eq(artifacts.id, artifactId));
	return (JSON.parse(row.metadataJson ?? "{}") as { review?: unknown }).review;
}

const bar = (page: Page) => page.getByTestId("canvas-review-bar");
const rings = (page: Page) => page.getByTestId("canvas-alfy-ring");
const pulsing = (page: Page) => page.locator(".board-ring.is-pulsing");
const done = (page: Page) => bar(page).getByRole("button", { name: "Done" });
const undoAll = (page: Page) => page.getByRole("button", { name: /^Undo all/ });

test.describe("Alfy's change lands where the reader can see it", () => {
	test("frames what Alfy arranges, draws the structure first, glides what moves, and rings what was touched", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			const before = await nodeBox(page, MUSEUM);
			// A sampler in the page: where the museum is on every frame, and when the new
			// note first exists, so the order is measured rather than believed.
			await page.evaluate((id) => {
				const w = window as unknown as {
					__glide: { t: number; x: number }[];
					__brunchAt?: number;
				};
				w.__glide = [];
				const sample = () => {
					const el = document.querySelector(
						`.svelte-flow__node[data-id="${id}"]`,
					);
					if (el) {
						w.__glide.push({
							t: performance.now(),
							x: el.getBoundingClientRect().left,
						});
					}
					requestAnimationFrame(sample);
				};
				requestAnimationFrame(sample);
				new MutationObserver(() => {
					if (
						w.__brunchAt === undefined &&
						document.querySelector('.svelte-flow__node[data-id="note-brunch"]')
					) {
						w.__brunchAt = performance.now();
					}
				}).observe(document.body, { childList: true, subtree: true });
			}, MUSEUM);

			const [arranging] = await Promise.all([
				observeArranging(page),
				askAlfy(page, scene.artifactId, PLANNED_SUNDAY),
			]);
			expect(arranging?.label).toContain("Alfy is arranging the board…");

			await landed(page);
			await expect(page.getByTestId("canvas-arranging")).toBeHidden();
			await expect(page.getByTestId("canvas-arranging-frame")).toBeHidden();

			// The structure (the frame and its note) is on the board, the museum has moved.
			await expect(
				page.locator('.svelte-flow__node[data-id="note-brunch"]'),
			).toBeVisible();
			const after = await nodeBox(page, MUSEUM);
			expect(after.x).toBeGreaterThan(before.x + 30);

			// A glide, not a jump, and the structure came first.
			const samples = await page.evaluate(() => {
				const w = window as unknown as {
					__glide: { t: number; x: number }[];
					__brunchAt?: number;
				};
				return { glide: w.__glide, brunchAt: w.__brunchAt ?? null };
			});
			const start = samples.glide[0].x;
			const end = samples.glide[samples.glide.length - 1].x;
			expect(end).toBeGreaterThan(start + 30);
			const between = samples.glide.filter(
				(sample) => sample.x > start + 2 && sample.x < end - 2,
			);
			expect(between.length).toBeGreaterThan(3);
			const firstMove = samples.glide.find(
				(sample) => Math.abs(sample.x - start) > 1,
			);
			expect(samples.brunchAt).not.toBeNull();
			expect(samples.brunchAt as number).toBeLessThan(firstMove?.t ?? 0);

			// Every touched block is ringed, strongly at first; the lunch a highlight
			// pointed at is ringed for the moment too, and is not part of what waits.
			await expect(pulsing(page).first()).toBeVisible();
			const ringed = await rings(page).evaluateAll((elements) =>
				elements.map((element) => element.getAttribute("data-node-id")),
			);
			expect(ringed).toContain("frame-sunday");
			expect(ringed).toContain("note-brunch");
			expect(ringed).toContain(MUSEUM);
			expect(ringed).toContain(LUNCH);
			await expect(pulsing(page)).toHaveCount(0, { timeout: 10_000 });
			// After 3.2 s the ring rests; the lunch's is gone, the waiting three stay.
			await expect(rings(page)).toHaveCount(3);

			// One pill at the corner of what was touched, one bar below the board.
			await expect(bar(page)).toContainText("Alfy changed 3 blocks");
			await expect(bar(page).getByText("1 / 3")).toBeVisible();
			await expect(bar(page)).toContainText("Planned Sunday");

			// What was saved is Alfy's one version, with the diff's summary and a marker
			// that survives a reload.
			const rows = await versions(scene.artifactId);
			expect(rows.map((row) => [row.versionNumber, row.author])).toEqual([
				[1, "user"],
				[2, "alfy"],
			]);
			expect(rows[1].summary).toBe("Planned Sunday");
			expect(await marker(scene.artifactId)).toEqual({
				throughVersion: 1,
				keptBlockIds: [],
			});
			const stored = await storedBoard(scene.artifactId);
			expect(stored.nodes.some((node) => node.id === "note-brunch")).toBe(true);
		} finally {
			await scene.cleanup();
		}
	});

	// RV-3 Minor 2: a landing did not move the camera, so a change Alfy made off the
	// side of the pane was not seen at all.
	test("brings a change that landed wholly out of view into view", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			const before = await cameraOf(page);
			await askAlfy(
				page,
				scene.artifactId,
				[
					{
						op: "add_node",
						node: {
							id: "note-far",
							type: "sticky",
							position: { x: 3200, y: 2200 },
							data: { kind: "sticky", text: "Far away", tone: "yellow" },
						},
					},
				],
				"Added a note far away",
			);
			await landed(page);
			const pane = await page.getByTestId("canvas-board").boundingBox();
			if (!pane) throw new Error("no board");
			// The camera went to it: the new note is on the pane now.
			await expect
				.poll(
					async () => {
						const box = await nodeBox(page, "note-far");
						return (
							box.x >= pane.x &&
							box.x + box.width <= pane.x + pane.width &&
							box.y >= pane.y &&
							box.y + box.height <= pane.y + pane.height
						);
					},
					{ timeout: 5000 },
				)
				.toBe(true);
			expect((await cameraOf(page)).x).not.toBe(before.x);
		} finally {
			await scene.cleanup();
		}
	});

	test("toolbar Undo and Redo keep a reader move across an Alfy landing", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const scene = await open(page);
		try {
			const position = async (id: string) =>
				(await storedBoard(scene.artifactId)).nodes.find(
					(node) => node.id === id,
				)?.position;
			const dinnerBefore = await position(DINNER);
			const dinner = await nodeBox(page, DINNER);
			await dragBetween(
				page,
				{ x: dinner.x + 8, y: dinner.y + 8 },
				{ x: dinner.x + 52, y: dinner.y + 38 },
			);
			await savedStatus(page);
			const readerMove = await position(DINNER);
			expect(readerMove).not.toEqual(dinnerBefore);

			const museumAfter = { x: 470, y: 80 };
			const planAfter = { x: 480, y: 350 };
			await askAlfy(page, scene.artifactId, [
				{ op: "move", id: MUSEUM, to: museumAfter },
				{ op: "move", id: PLAN, to: planAfter },
			]);
			await landed(page);
			await expect(bar(page)).toContainText("Alfy changed 2 blocks");
			const undo = page.getByTestId("canvas-undo");
			const redo = page.getByTestId("canvas-redo");
			await expect(undo).toBeEnabled();
			await undo.click();
			await expect.poll(() => position(DINNER)).toEqual(dinnerBefore);
			expect(await position(MUSEUM)).toEqual(museumAfter);
			expect(await position(PLAN)).toEqual(planAfter);
			await redo.click();
			await expect.poll(() => position(DINNER)).toEqual(readerMove);
			expect(await position(MUSEUM)).toEqual(museumAfter);
			expect(await position(PLAN)).toEqual(planAfter);
		} finally {
			await scene.cleanup();
		}
	});

	test("toolbar drops a move on a block Alfy touched", async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const scene = await open(page);
		try {
			const dinner = await nodeBox(page, DINNER);
			await dragBetween(
				page,
				{ x: dinner.x + 8, y: dinner.y + 8 },
				{ x: dinner.x + 52, y: dinner.y + 38 },
			);
			await savedStatus(page);
			const undo = page.getByTestId("canvas-undo");
			await expect(undo).toBeEnabled();
			const dinnerAfter = { x: 510, y: 210 };
			await askAlfy(
				page,
				scene.artifactId,
				[{ op: "move", id: DINNER, to: dinnerAfter }],
				"Moved dinner",
			);
			await landed(page);
			await expect(bar(page)).toContainText("Moved dinner");
			await expect(undo).toBeDisabled();
			const saved = await storedBoard(scene.artifactId);
			expect(saved.nodes.find(({ id }) => id === DINNER)?.position).toEqual(
				dinnerAfter,
			);
		} finally {
			await scene.cleanup();
		}
	});

	test("on a phone the board changes bar shows its short title and 44px actions", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const scene = await open(page, { panel: false });
		try {
			await askAlfy(page, scene.artifactId, PLANNED_SUNDAY);
			await expect(page.getByText(AI_SMOKE_CANVAS_EDIT_FINAL_TEXT)).toBeVisible(
				{ timeout: 30_000 },
			);
			await openCanvasPanel(page);
			await expect(
				bar(page).getByText("3 blocks changed", { exact: true }),
			).toBeVisible();
			for (const button of [done(page), undoAll(page)]) {
				await expect(button).toBeVisible();
				expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
			}
		} finally {
			await scene.cleanup();
		}
	});

	test("steps through the touched blocks and centres the camera on each", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			await askAlfy(page, scene.artifactId, PLANNED_SUNDAY);
			await landed(page);
			await expect(pulsing(page)).toHaveCount(0, { timeout: 10_000 });

			const centre = async (id: string) => {
				const box = await nodeBox(page, id);
				return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
			};
			const paneCentre = async () => {
				const pane = await page.getByTestId("canvas-board").boundingBox();
				if (!pane) throw new Error("no pane");
				return { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 };
			};

			// Next: the second touched block (in the board's own order: the museum? the
			// frame first, then the note, then the museum — the museum was on the board
			// first, so the order is the board's: museum, frame-sunday, note-brunch).
			await page.getByRole("button", { name: "Next change" }).click();
			await expect(bar(page).getByText("2 / 3")).toBeVisible();
			const ring = page.locator(".board-ring.is-current");
			await expect(ring).toHaveCount(1);
			const activeId = await ring.getAttribute("data-node-id");
			expect(activeId).toBeTruthy();
			await expect
				.poll(
					async () => {
						const [c, p] = [
							await centre(activeId as string),
							await paneCentre(),
						];
						return Math.hypot(c.x - p.x, c.y - p.y);
					},
					{ timeout: 5000 },
				)
				.toBeLessThan(60);
		} finally {
			await scene.cleanup();
		}
	});

	test("names what Alfy skipped in the shared notice, and lets it go", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			await askAlfy(page, scene.artifactId, [
				{ op: "move", id: MUSEUM, to: { x: 470, y: 100 } },
				{ op: "move", id: "ghost", to: { x: 5, y: 5 } },
			]);
			await landed(page);
			await expect(bar(page)).toContainText("Left 1");
			await bar(page).getByRole("button", { name: "Show" }).click();
			await expect(bar(page)).toContainText(
				"a new block: nothing is at that position any more",
			);
			await expect(bar(page)).not.toContainText("ghost");
			await done(page).click();
			await expect(bar(page)).toBeHidden();
			// What did apply stands.
			expect(
				(await storedBoard(scene.artifactId)).nodes.find((n) => n.id === MUSEUM)
					?.position,
			).toEqual({ x: 470, y: 100 });
		} finally {
			await scene.cleanup();
		}
	});

	test("names what Alfy left alone when it refused every op: nothing to review, and no version", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			await askAlfy(page, scene.artifactId, [
				{ op: "move", id: "ghost", to: { x: 5, y: 5 } },
				{ op: "move", id: "phantom", to: { x: 9, y: 9 } },
			]);
			await expect(bar(page)).toContainText("Left 2", { timeout: 30_000 });
			await bar(page).getByRole("button", { name: "Show" }).click();
			await expect(bar(page)).toContainText("a new block");
			await expect(bar(page)).not.toContainText("ghost");
			await expect(undoAll(page)).toBeHidden();
			expect((await versions(scene.artifactId)).length).toBe(1);
		} finally {
			await scene.cleanup();
		}
	});

	test("a highlight rings for a moment and asks for nothing to review: it writes no version", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			await askAlfy(page, scene.artifactId, [
				{ op: "highlight", ids: [MUSEUM, DINNER] },
			]);
			await expect(pulsing(page).first()).toBeVisible({ timeout: 30_000 });
			await expect(pulsing(page)).toHaveCount(2);
			await expect(pulsing(page)).toHaveCount(0, { timeout: 10_000 });
			await expect(rings(page)).toHaveCount(0);
			await expect(bar(page)).toBeHidden();
			expect((await versions(scene.artifactId)).length).toBe(1);
			expect(await marker(scene.artifactId)).toBeUndefined();
		} finally {
			await scene.cleanup();
		}
	});
});

test.describe("Board changes on a Hungarian touch phone", () => {
	test.use({
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 844 },
	});
	test.beforeEach(() => setLanguage("hu"));
	test.afterEach(() => setLanguage("en"));

	test("lands with every changed block and the removed ghost above the single toolbar row", async ({
		page,
	}) => {
		const scene = await open(page);
		try {
			const toolbar = page.getByTestId("canvas-toolbar");
			await expect
				.poll(() =>
					toolbar
						.getByRole("button")
						.evaluateAll(
							(buttons) =>
								new Set(
									buttons.map((button) =>
										Math.round(button.getBoundingClientRect().top),
									),
								).size,
						),
				)
				.toBe(1);
			await page.getByTestId("canvas-fit").tap();
			await askAlfy(page, scene.artifactId, [
				{ op: "move", id: MUSEUM, to: { x: 470, y: 80 } },
				{ op: "update_node", id: DINNER, data: { text: "Dinner, 20:30" } },
				{ op: "move", id: LUNCH, to: { x: 65, y: 100 } },
				{
					op: "add_node",
					node: {
						id: "note-brunch",
						type: "sticky",
						position: { x: 420, y: 280 },
						data: { kind: "sticky", text: "Brunch, 10:30", tone: "mint" },
					},
				},
				{ op: "remove_node", id: PLAN },
			]);
			await expect(bar(page)).toBeVisible({ timeout: 30_000 });
			await expect(page.getByTestId("canvas-alfy-ghost")).toHaveCount(1);
			const marks = page
				.getByTestId("canvas-alfy-ring")
				.or(page.getByTestId("canvas-alfy-ghost"));
			await expect(marks).toHaveCount(5);
			await expect(page.getByTestId("composer-reply-peek")).toBeVisible();
			await waitForMotionToSettle(page);
			await expect
				.poll(async () => {
					const zoom = await page.getByTestId("canvas-zoom").boundingBox();
					const pane = await page.getByTestId("canvas-board").boundingBox();
					if (!zoom || !pane) return false;
					return marks.evaluateAll(
						(items, room) =>
							items.every((item) => {
								const box = item.getBoundingClientRect();
								return (
									box.left >= room.x &&
									box.right <= room.x + room.width &&
									box.top >= room.y &&
									box.bottom <= room.bottom
								);
							}),
						{ ...pane, bottom: zoom.y },
					);
				})
				.toBe(true);
		} finally {
			await scene.cleanup();
		}
	});

	test("the centre of Show in a 320px refusal bar receives a tap above the chat card", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 700 });
		const scene = await open(page);
		try {
			await askAlfy(page, scene.artifactId, [
				{ op: "move", id: LUNCH, to: { x: 65, y: 100 } },
				{
					op: "update_node",
					id: MUSEUM,
					data: { kind: "text", text: "Museum later" },
				},
			]);
			const show = bar(page).getByRole("button", { name: "Mutasd" });
			await expect(show).toBeVisible({ timeout: 30_000 });
			await expect(page.getByTestId("composer-reply-peek")).toBeVisible();
			await expectTopmost(show, {
				probe: "center",
				message: "Show receives a tap at its centre",
			});
			const line = page.getByTestId("document-landing-refusal");
			const summary = await line.textContent();
			await show.tap();
			await expect(line).not.toHaveText(summary ?? "");
		} finally {
			await scene.cleanup();
		}
	});
});

// V18: at 320 px the title of the changes bar ("4 blokk módosítva", "4 blocks
// changed") was cut to "4 blokk …" because the stepper and the two buttons took the
// row. Below 21rem the bar gives the title its own line and the stepper and the
// buttons move under it; from there up, the bar is the one row it always was.
test.describe("the changes bar's title at 320 px", () => {
	test.use({ hasTouch: true, isMobile: true });
	test.afterEach(() => setLanguage("en"));

	const TIDY_FOUR = [
		{ op: "move", id: MUSEUM, to: { x: 470, y: 80 } },
		{ op: "update_node", id: DINNER, data: { text: "Dinner, 20:30" } },
		{ op: "move", id: LUNCH, to: { x: 65, y: 100 } },
		{ op: "remove_node", id: PLAN },
	];

	/** What the bar shows of its title, measured where it is drawn. */
	function readBar(page: Page) {
		return bar(page).evaluate((element) => {
			const visible = (node: Element) => node.getBoundingClientRect().width > 0;
			const title = [
				...element.querySelectorAll<HTMLElement>(
					".changes-title-short, .changes-title-wide",
				),
			].find(visible);
			if (!title) throw new Error("the bar draws no title");
			const text = document.createRange();
			text.selectNodeContents(title);
			const lines = new Set(
				[...text.getClientRects()].map((rect) => Math.round(rect.top)),
			);
			const drawn = text.getBoundingClientRect();
			// The nearest ancestor that clips the text, up to the bar itself.
			let clip: Element | null = title;
			while (clip && !/hidden|clip/.test(getComputedStyle(clip).overflowX)) {
				if (clip === element) {
					clip = null;
					break;
				}
				clip = clip.parentElement;
			}
			const clipBox = (clip ?? element).getBoundingClientRect();
			const bounds = element.getBoundingClientRect();
			return {
				title: title.textContent?.trim() ?? "",
				lines: lines.size,
				pastRight: Math.max(0, drawn.right - clipBox.right),
				pastLeft: Math.max(0, clipBox.left - drawn.left),
				barHeight: bounds.height,
				barLeft: bounds.left,
				barRight: bounds.right,
				buttons: [...element.querySelectorAll("button")]
					.filter(visible)
					.map((button) => {
						const box = button.getBoundingClientRect();
						return {
							name: button.getAttribute("aria-label") ?? button.textContent,
							width: box.width,
							height: box.height,
							left: box.left,
							right: box.right,
						};
					}),
			};
		});
	}

	for (const [language, title] of [
		["hu", "4 blokk módosítva"],
		["en", "4 blocks changed"],
	] as const) {
		test(`reads whole in ${language === "hu" ? "Hungarian" : "English"}, in both themes, and keeps 44 px targets`, async ({
			page,
		}) => {
			await setLanguage(language);
			await page.setViewportSize({ width: 320, height: 700 });
			const scene = await open(page);
			try {
				await askAlfy(page, scene.artifactId, TIDY_FOUR, "Tidied Saturday");
				await expect(bar(page)).toBeVisible({ timeout: 30_000 });
				await waitForMotionToSettle(page);

				for (const colorScheme of ["dark", "light"] as const) {
					await page.emulateMedia({ colorScheme });
					await waitForMotionToSettle(page);
					const seen = await readBar(page);
					const where = `${language}, ${colorScheme}`;
					expect(seen.title, `the title (${where})`).toBe(title);
					expect(seen.lines, `the title is one line (${where})`).toBe(1);
					expect(seen.pastRight, `the title runs past its box (${where})`).toBe(
						0,
					);
					expect(
						seen.pastLeft,
						`the title starts inside its box (${where})`,
					).toBe(0);
					// The stepper's two arrows and the two buttons: whole, on the screen, finger-sized.
					expect(seen.buttons.length, "the bar's buttons").toBe(4);
					for (const button of seen.buttons) {
						expect(
							button.height,
							`${button.name} (${where})`,
						).toBeGreaterThanOrEqual(43.5);
						expect(
							button.width,
							`${button.name} (${where})`,
						).toBeGreaterThanOrEqual(43.5);
						expect(
							button.left,
							`${button.name} is on the screen`,
						).toBeGreaterThanOrEqual(seen.barLeft);
						expect(
							button.right,
							`${button.name} is on the screen`,
						).toBeLessThanOrEqual(seen.barRight + 0.5);
					}
				}

				// A finger steps through the changes from the second line.
				const next = bar(page).locator(".review-bar-nav button").nth(1);
				await next.tap();
				await expect(bar(page).locator(".review-bar-pos")).toHaveText("2 / 4");

				// Back at 390 and wider the bar is the one row it was.
				await page.setViewportSize({ width: 390, height: 844 });
				await waitForMotionToSettle(page);
				const wide = await readBar(page);
				expect(wide.title).toBe(title);
				expect(wide.pastRight).toBe(0);
				expect(wide.barHeight, "one row at 390").toBeLessThanOrEqual(64);
			} finally {
				await scene.cleanup();
			}
		});
	}
});

test("the toolbar's Ask Alfy waits while Alfy is arranging, and says why, then is back", async ({
	page,
}) => {
	const scene = await open(page);
	try {
		const ask = page.getByTestId("canvas-tool-ask");
		const [arranging] = await Promise.all([
			observeArranging(page),
			askAlfy(page, scene.artifactId, PLANNED_SUNDAY),
		]);
		expect(arranging?.disabled).toBe(true);
		expect(arranging?.title).toBe(
			"Alfy is still arranging. Try again in a moment.",
		);
		await landed(page);
		await expect(page.getByTestId("canvas-arranging")).toBeHidden();
		await expect(ask).toBeEnabled();
	} finally {
		await scene.cleanup();
	}
});

test("restores ghosts after reload and acknowledges when the board closes", async ({
	page,
}) => {
	const scene = await open(page, { panel: false });
	try {
		await askAlfy(page, scene.artifactId, [{ op: "remove_node", id: PLAN }]);
		await expect(page.getByText(AI_SMOKE_CANVAS_EDIT_FINAL_TEXT)).toBeVisible({
			timeout: 15_000,
		});
		await expect(page.getByTestId("stop-button")).toBeHidden();
		await test.step("reload and open the saved board", async () => {
			await page.reload({ waitUntil: "domcontentloaded" });
			await page
				.getByTestId("artifact-card-head")
				.filter({ hasText: "Changed 1 block of Weekend board" })
				.click({ timeout: 10_000 });
			await expect(page.getByTestId("canvas-editor")).toBeVisible();
		});
		await expect(page.getByTestId("canvas-alfy-ghost")).toContainText(
			"Weekend plan",
		);
		await page.getByTestId("artifact-count-button").click({ timeout: 5_000 });
		await expect(page.getByTestId("canvas-editor")).toBeHidden();
		await expect
			.poll(() => marker(scene.artifactId))
			.toEqual({ throughVersion: 2, keptBlockIds: [] });
		await page
			.getByTestId("artifact-card-head")
			.filter({ hasText: "Changed 1 block of Weekend board" })
			.click({ timeout: 10_000 });
		await expect(page.getByTestId("canvas-editor")).toBeVisible();
		await expect(bar(page)).toBeHidden();
		await expect(page.getByTestId("artifact-count-dot")).toBeHidden();
	} finally {
		await scene.cleanup();
	}
});

test("shows the details and undoes one ghost, then restores only unchanged blocks", {
	tag: "@smoke",
}, async ({ page }) => {
	const scene = await open(page);
	try {
		await askAlfy(
			page,
			scene.artifactId,
			[
				{ op: "move", id: MUSEUM, to: { x: 470, y: 80 } },
				{ op: "update_node", id: DINNER, data: { text: "Dinner, 20:30" } },
				{ op: "move", id: LUNCH, to: { x: 65, y: 100 } },
				{ op: "remove_node", id: PLAN },
			],
			"Tidied Saturday",
		);
		await landed(page);
		await expect(bar(page)).toContainText("Alfy changed 4 blocks");
		const card = page
			.getByTestId("artifact-card-head")
			.filter({ hasText: "Changed 4 blocks of Weekend board" });
		await expect(card).toBeVisible();
		await expect(rings(page)).toHaveCount(3);
		await page
			.locator(`.svelte-flow__node[data-id="${MUSEUM}"]`)
			.click({ position: { x: 8, y: 8 } });
		await expect(page.getByText("Moved", { exact: true })).toBeVisible();
		await page.keyboard.press("Escape");
		const ghost = page.getByTestId("canvas-alfy-ghost");
		await ghost.click();
		await expect(page.getByText("Removed", { exact: true })).toBeVisible();
		await page.getByRole("button", { name: "Undo this change" }).click();
		await expect(ghost).toBeHidden();
		await expect(
			page.locator(`.svelte-flow__node[data-id="${PLAN}"]`),
		).toBeVisible();
		const museum = await nodeBox(page, MUSEUM);
		await dragBetween(
			page,
			{ x: museum.x + 8, y: museum.y + 8 },
			{ x: museum.x + 48, y: museum.y + 38 },
		);
		await savedStatus(page);
		const readerBoard = await storedBoard(scene.artifactId);
		const readerMuseum = readerBoard.nodes.find(
			({ id }) => id === MUSEUM,
		)?.position;
		expect(readerMuseum).not.toEqual({ x: 470, y: 80 });
		await undoAll(page).click();
		await expect(bar(page)).toContainText(/Put back 2 blocks. Left 1 block/);
		const saved = await storedBoard(scene.artifactId);
		expect(saved.nodes.find(({ id }) => id === MUSEUM)?.position).toEqual(
			readerMuseum,
		);
		expect(saved.nodes.find(({ id }) => id === DINNER)?.data).toEqual(
			board().nodes.find(({ id }) => id === DINNER)?.data,
		);
		expect(saved.nodes.find(({ id }) => id === LUNCH)?.position).toEqual(
			board().nodes.find(({ id }) => id === LUNCH)?.position,
		);
		await done(page).click();
		await expect(bar(page)).toBeHidden();
		await expect(card).toContainText("Changed 4 blocks of Weekend board");
	} finally {
		await scene.cleanup();
	}
});

test("Ask Alfy sends a selected photo to chat and resizes only that photo", async ({
	page,
}) => {
	const body = board();
	body.nodes = [PHOTO, OTHER_PHOTO].map((id, index) => ({
		id,
		type: "photo",
		position: { x: 40 + index * 380, y: 80 },
		width: 340,
		data: { kind: "photo", items: [] },
	}));
	const scene = await open(page, { body });
	try {
		await page
			.locator(`.svelte-flow__node[data-id="${PHOTO}"]`)
			.click({ position: { x: 6, y: 6 } });
		await page.getByTestId("canvas-selection-ask").click();
		await expect(page.getByTestId("composer-board-quote")).toContainText(
			"Photo",
		);
		const request = page.waitForRequest(
			(req) =>
				req.method() === "POST" &&
				new URL(req.url()).pathname === "/api/chat/stream",
		);
		await sendMessage(page, "make it smaller");
		expect((await request).postDataJSON()).toMatchObject({
			message: "make it smaller",
			selection: { artifactId: scene.artifactId, blockIds: [PHOTO] },
		});
		await expect
			.poll(async () =>
				(await storedBoard(scene.artifactId)).nodes.map(({ id, width }) => ({
					id,
					width,
				})),
			)
			.toEqual([
				{ id: PHOTO, width: 240 },
				{ id: OTHER_PHOTO, width: 340 },
			]);
		await expect(
			page.locator(`.svelte-flow__node[data-id="${PHOTO}"]`),
		).toHaveCSS("width", "240px");
	} finally {
		await scene.cleanup();
	}
});
