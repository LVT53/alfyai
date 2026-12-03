import { expect, type Locator, type Page, test } from "@playwright/test";
import type { CanvasBody } from "../../src/lib/shared/artifacts/canvas";
import {
	type Camera,
	centreOf,
	expectCamera,
	KEYBOARD,
	openBoard,
	PAN_WAIT_MS,
	PHONE,
	placeInPane,
	settledCamera,
} from "./artifact-canvas-helpers";
import { expectTopmost } from "./helpers";

// The block a reader types in stays in view when the on-screen keyboard opens
// (TR-D4). TR-D3 made a board stop moving at the reader's first touch, which
// leaves a note lower than the keyboard's top edge behind the keyboard: with
// `interactive-widget=resizes-content` (app.html) the keyboard shortens the page,
// and the browser cannot scroll the note into view (the flow library undoes its
// wrapper's scroll). So the camera pans, by the least distance, once. Every flow
// here is real input: a finger's taps, a mouse, keys, the wheel; the keyboard is the
// viewport shrinking the way it does on Android.

const SHORT = { width: PHONE.width, height: PHONE.height - KEYBOARD };
const BLOCK = (id: string) => `.svelte-flow__node[data-id="${id}"]`;

/** A finger double-taps a note to type in it: its field has the focus. */
async function openForTyping(page: Page, id: string) {
	const at = await centreOf(page, id);
	await page.touchscreen.tap(at.x, at.y);
	await page.touchscreen.tap(at.x, at.y);
	const field = page.locator(`${BLOCK(id)} textarea`);
	await expect(field).toBeFocused();
	return { field, note: page.locator(BLOCK(id)) };
}

/** The clearance above the first visible Board control in this part's columns. */
async function clearance(page: Page, part: Locator): Promise<number> {
	const toolbar = await page.getByTestId("canvas-toolbar").boundingBox();
	const box = await part.boundingBox();
	if (!toolbar || !box) throw new Error("nothing to measure");
	const zoomControl = page.getByTestId("canvas-zoom");
	const zoom = (await zoomControl.isVisible())
		? await zoomControl.boundingBox()
		: null;
	const zoomInColumn =
		zoom && box.x < zoom.x + zoom.width && box.x + box.width > zoom.x;
	return (
		Math.min(toolbar.y, zoomInColumn ? zoom.y : Infinity) - (box.y + box.height)
	);
}

/** Whether the reader sees each part inside the pane, clear of its controls. */
async function inView(page: Page, ...parts: Locator[]): Promise<boolean> {
	const pane = await page.getByTestId("canvas-board").boundingBox();
	if (!pane) return false;
	for (const part of parts) {
		const box = await part.boundingBox();
		if (
			!box ||
			box.x < pane.x ||
			box.y < pane.y ||
			box.x + box.width > pane.x + pane.width ||
			(await clearance(page, part)) < 0
		) {
			return false;
		}
	}
	return true;
}

/** The keyboard opens: the page is shorter, and the camera has panned the parts into view by the time it has settled. */
async function keyboardOpens(page: Page, ...parts: Locator[]) {
	await page.setViewportSize(SHORT);
	await expect.poll(() => inView(page, ...parts)).toBe(true);
	return settledCamera(page);
}

/** Sample the note, its field, and all floating controls in the same frame above the keyboard. */
async function troubleWithField(page: Page): Promise<string[]> {
	const seen = await page.evaluate(() => {
		const rect = (element: Element | null) => {
			if (!element) return null;
			const { left, top, right, bottom } = element.getBoundingClientRect();
			return { left, top, right, bottom };
		};
		const field = document.querySelector(
			".svelte-flow__node.selected textarea",
		);
		const toolbar = document.querySelector(
			"[data-testid='canvas-node-toolbar']",
		);
		const box = rect(field);
		const note = field?.closest(".svelte-flow__node");
		const palette = document
			.querySelector("[data-testid='canvas-toolbar']")
			?.getBoundingClientRect();
		const fieldHits =
			box && field
				? [box.left + 1, (box.left + box.right) / 2, box.right - 1].map((x) => {
						const target = document.elementFromPoint(
							x,
							(box.top + box.bottom) / 2,
						);
						return target === field
							? "field"
							: (target?.getAttribute("data-testid") ??
									target?.getAttribute("class") ??
									"missing");
					})
				: [];

		return {
			page: { width: innerWidth, height: innerHeight },
			fieldHits,
			note: rect(note ?? null),
			overflow: rect(
				document.querySelector("[data-testid='canvas-selection-overflow']"),
			),
			palette: palette?.top ?? null,
			pane: rect(document.querySelector("[data-testid='canvas-board']")),
			field: box,
			toolbar: rect(toolbar),
			buttons: Array.from(toolbar?.querySelectorAll("button") ?? []).map(
				(button) => {
					const { width, height } = button.getBoundingClientRect();
					return { width, height };
				},
			),
		};
	});
	const { field, toolbar, pane } = seen;
	if (!field || !toolbar || !pane)
		return ["the field or its toolbar is not on the page"];
	const trouble: string[] = [];
	if (seen.fieldHits.some((hit) => hit !== "field"))
		trouble.push("field hits: " + JSON.stringify(seen.fieldHits));
	if (
		seen.note &&
		seen.palette != null &&
		seen.note.bottom > seen.palette + 0.5
	)
		trouble.push(
			"note crosses palette: " +
				JSON.stringify({
					note: seen.note,
					palette: seen.palette,
					field,
					toolbar,
				}),
		);

	const meet =
		field.left < toolbar.right &&
		field.right > toolbar.left &&
		field.top < toolbar.bottom &&
		field.bottom > toolbar.top;
	if (meet) trouble.push("the note's toolbar is over the field");
	if (
		seen.overflow &&
		field.left < seen.overflow.right &&
		field.right > seen.overflow.left &&
		field.top < seen.overflow.bottom &&
		field.bottom > seen.overflow.top
	) {
		trouble.push(
			"the overflow trigger covers the text field: " + JSON.stringify(seen),
		);
	}
	if (
		field.left < pane.left ||
		field.right > pane.right ||
		field.top < pane.top ||
		field.bottom > pane.bottom
	) {
		trouble.push("the field is not inside the board");
	}
	if (
		toolbar.left < 0 ||
		toolbar.top < 0 ||
		toolbar.right > seen.page.width ||
		toolbar.bottom > seen.page.height
	) {
		trouble.push("the note's toolbar is not inside the visible page");
	}
	if (seen.buttons.some((b) => b.width < 43.5 || b.height < 43.5)) {
		trouble.push("a button of the note's toolbar is smaller than a finger");
	}
	return trouble;
}

/** The camera went up and nowhere else: the same zoom, the same x. */
function expectLifted(camera: Camera, from: Camera) {
	expect(camera.zoom).toBeCloseTo(from.zoom, 3);
	expect(camera.x).toBeCloseTo(from.x, 1);
	expect(camera.y).toBeLessThan(from.y);
}

/** A part ends a small margin above the toolbar: the least distance, not a block flung to the top. */
async function expectSmallMargin(page: Page, part: Locator) {
	const gap = await clearance(page, part);
	expect(gap).toBeGreaterThanOrEqual(8);
	expect(gap).toBeLessThanOrEqual(24);
}

/** A checklist of sixteen rows: a block taller than what a phone shows above its keyboard. */
function longList(): CanvasBody {
	return {
		version: 1,
		nodes: [
			{
				id: "list",
				type: "checklist" as const,
				position: { x: 0, y: 0 },
				width: 340,
				data: {
					kind: "checklist" as const,
					items: Array.from({ length: 16 }, (_, index) => ({
						id: `item-${index + 1}`,
						text: `Item ${index + 1}`,
						done: false,
					})),
				},
			},
		],
		edges: [],
		// A camera of its own, so that the list stays where it is put (a board with a stored camera is not fitted).
		viewport: { x: 24, y: 16, zoom: 0.8 },
		annotations: [],
	};
}

/** Starts writing down the camera's y at every frame; `read` says every different value it had. */
async function watchCameraY(page: Page) {
	await page.evaluate(() => {
		const seen: number[] = [];
		(window as unknown as { __cameraY: number[] }).__cameraY = seen;
		const frame = () => {
			const match = /translate\(-?[\d.]+px,\s*(-?[\d.]+)px\)/.exec(
				document.querySelector<HTMLElement>(".svelte-flow__viewport")?.style
					.transform ?? "",
			);
			const y = match ? Number(match[1]) : null;
			if (y !== null && seen[seen.length - 1] !== y) seen.push(y);
			requestAnimationFrame(frame);
		};
		frame();
	});
	return () =>
		page.evaluate(
			() => (window as unknown as { __cameraY: number[] }).__cameraY,
		);
}

test.describe("on a phone, when the keyboard opens over the note being typed in", () => {
	test.use({ hasTouch: true, viewport: PHONE });

	test("the lowest note is panned up above the toolbar, by the least distance and never zoomed", async ({
		page,
	}) => {
		await openBoard(page, "Lowest note");
		const fitted = await settledCamera(page);
		const { field, note } = await openForTyping(page, "note-6");
		expectCamera(await settledCamera(page), fitted, "before the keyboard");
		expect(await inView(page, note)).toBe(true);

		const typing = await keyboardOpens(page, note, field);
		expectLifted(typing, fitted);
		await expectSmallMargin(page, note);

		// What they type is where they can see it, and the board does not move for it.
		await page.keyboard.type(" and more");
		await expect(field).toHaveValue("Note 6 and more");
		expectCamera(await settledCamera(page), typing, "while typing");
		const placed = await placeInPane(page, "note-6");

		// The keyboard goes: the camera stays and nothing jumps.
		await page.setViewportSize(PHONE);
		expectCamera(await settledCamera(page), typing, "with the keyboard closed");
		const after = await placeInPane(page, "note-6");
		expect(after.x).toBeCloseTo(placed.x, 1);
		expect(after.y).toBeCloseTo(placed.y, 1);
	});

	test("typing in the lowest note pans without zoom at 320 pixels", async ({
		page,
	}) => {
		await page.setViewportSize({ ...PHONE, width: 320 });
		await openBoard(page, "Lowest note at 320 pixels");
		const fitted = await settledCamera(page);
		// Select with a finger; the Edit button leaves the note's connection handles available.
		const at = await centreOf(page, "note-6");
		await page.touchscreen.tap(at.x, at.y);
		await page.getByTestId("canvas-node-edit").tap();
		const note = page.locator(BLOCK("note-6"));
		const field = note.locator("textarea");
		await expect(field).toBeFocused();
		expectCamera(await settledCamera(page), fitted, "before the keyboard");
		expect(await inView(page, note)).toBe(true);
		await page.setViewportSize({ ...SHORT, width: 320 });
		await expect.poll(() => inView(page, note, field)).toBe(true);
		expectLifted(await settledCamera(page), fitted);
		await expectSmallMargin(page, note);
	});

	for (const width of [320, 390]) {
		test(`the field being typed in is clear, and Zoom, the toolbar and selection actions receive taps, with ${width} × 364px visible`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: width === 320 ? 700 : 844 });
			await openBoard(page, "A short visible board");
			const note = await centreOf(page, "note-6");
			await page.touchscreen.tap(note.x, note.y);
			await page.getByTestId("canvas-node-edit").tap();
			await expect(
				page.locator(BLOCK("note-6")).locator("textarea"),
			).toBeFocused();
			await page.setViewportSize({ width, height: 364 });
			// B1: the pane is 168px tall, and the note's own toolbar was held over the field.
			// It hangs where it leaves the field to the reader (the field is moved out from
			// under it), and the layers that stay do not cover it either.
			await expect
				.poll(() => troubleWithField(page), {
					message: "the field being typed in is clear of the note's toolbar",
				})
				.toEqual([]);
			for (const id of [
				"canvas-zoom-in",
				"canvas-tool-comment",
				"canvas-selection-overflow",
			]) {
				await expectTopmost(page.getByTestId(id), {
					probe: "center",
					message: `${id} is above the docked composer`,
				});
			}
			await page.getByTestId("canvas-selection-overflow").tap();
			await expect(
				page.getByRole("menuitem", { name: /Ask Alfy/i }),
			).toBeVisible();
			const noteAction = page.getByTestId("canvas-selection-comment");
			await expectTopmost(noteAction, {
				probe: "center",
				message: "Note receives taps in the sheet",
			});
			await noteAction.tap();
			await expect(
				page.getByTestId("board-note-composer").getByRole("textbox"),
			).toBeVisible();
		});
	}

	test("a note in the row the toolbar sits over is lifted clear of it", async ({
		page,
	}) => {
		await openBoard(page, "Row under the toolbar");
		const fitted = await settledCamera(page);
		const { field, note } = await openForTyping(page, "note-4");

		const typing = await keyboardOpens(page, note, field);
		expectLifted(typing, fitted);
		await expectSmallMargin(page, note);
	});

	test("a keyboard that opens in two steps gets one pan, to where it ends", async ({
		page,
	}) => {
		await openBoard(page, "Two steps");
		const fitted = await settledCamera(page);
		const { field, note } = await openForTyping(page, "note-6");
		const read = await watchCameraY(page);

		// Two sizes one right after the other, as one keyboard opening in steps.
		await Promise.all([
			page.setViewportSize({ width: PHONE.width, height: 700 }),
			page.setViewportSize(SHORT),
		]);
		await expect.poll(() => inView(page, note, field)).toBe(true);
		const typing = await settledCamera(page);
		expect(typing.zoom).toBeCloseTo(fitted.zoom, 3);
		await expectSmallMargin(page, note);

		// One glide from where the board was to where it is: never up and back.
		const ys = await read();
		expect(ys[0]).toBeCloseTo(fitted.y, 1);
		expect(ys[ys.length - 1]).toBeCloseTo(typing.y, 1);
		expect(ys.every((y, at) => at === 0 || y <= ys[at - 1])).toBe(true);
	});

	test("a pan happens once per focus: a taller keyboard after it is the reader's to deal with", async ({
		page,
	}) => {
		await openBoard(page, "Once");
		const { field, note } = await openForTyping(page, "note-6");
		const revealed = await keyboardOpens(page, note, field);

		// The reader pinches the board (Control and the wheel, which is what a
		// touchpad's pinch is; the field keeps the focus): the camera is theirs, and a
		// keyboard that grows is not met with a pan.
		const pane = await page.getByTestId("canvas-board").boundingBox();
		if (!pane) throw new Error("no board");
		await page.mouse.move(pane.x + 40, pane.y + 60);
		await page.keyboard.down("Control");
		await page.mouse.wheel(0, -120);
		await page.keyboard.up("Control");
		const zoomed = await settledCamera(page);
		expect(zoomed.zoom).not.toBeCloseTo(revealed.zoom, 2);
		await expect(field).toBeFocused();

		await page.setViewportSize({
			width: PHONE.width,
			height: PHONE.height - KEYBOARD - 60,
		});
		await page.waitForTimeout(PAN_WAIT_MS);
		expectCamera(await settledCamera(page), zoomed, "a taller keyboard");
	});

	test("a block taller than the room has the field being typed in revealed", async ({
		page,
	}) => {
		await openBoard(page, "Long list", longList());
		const fitted = await settledCamera(page);
		const row = page.locator(`${BLOCK("list")} input[type="text"]`).nth(13);
		await row.tap();
		await expect(row).toBeFocused();
		expect(await inView(page, row)).toBe(true);

		const typing = await keyboardOpens(page, row);
		expect(typing.zoom).toBeCloseTo(fitted.zoom, 3);
		// The list cannot fit above the keyboard: it is the row that is brought in.
		expect(await inView(page, page.locator(BLOCK("list")))).toBe(false);
		await expectSmallMargin(page, row);
		await page.keyboard.type(" done");
		await expect(row).toHaveValue("Item 14 done");
	});

	test("a note inserted from the toolbar, open for typing, is brought in whole, and the board does not zoom for the keyboard", async ({
		page,
	}) => {
		await openBoard(page, "Insert");
		const fitted = await settledCamera(page);
		await page.getByTestId("canvas-insert-button").tap();
		await page.getByTestId("canvas-insert-sticky").tap();
		const field = page.locator(".svelte-flow__node textarea");
		await expect(field).toBeFocused();
		const note = page.locator(".svelte-flow__node.selected");
		// Insertion may move the camera to reveal the new note above the toolbar.
		const afterInsert = await settledCamera(page);
		expect(afterInsert.zoom).toBeCloseTo(fitted.zoom, 3);

		const typing = await keyboardOpens(page, note, field);
		expect(typing.zoom).toBeCloseTo(afterInsert.zoom, 3);
		await page.keyboard.type("Pack the tickets");
		await expect(field).toHaveValue("Pack the tickets");
	});
});

test.describe("on a phone, with motion", () => {
	test.use({ hasTouch: true, viewport: PHONE });

	test("the pan is a short glide over several frames", async ({ page }) => {
		await openBoard(page, "Glide");
		await settledCamera(page);
		const { field } = await openForTyping(page, "note-6");
		const read = await watchCameraY(page);

		await keyboardOpens(page, field);
		expect((await read()).length).toBeGreaterThan(2);
	});
});

test.describe("on a phone, asked for reduced motion", () => {
	test.use({ hasTouch: true, viewport: PHONE });

	test("the pan is instant: the camera is at its place in one step", async ({
		page,
	}) => {
		await openBoard(page, "Instant");
		await page.emulateMedia({ reducedMotion: "reduce" });
		const fitted = await settledCamera(page);
		const { field, note } = await openForTyping(page, "note-6");
		const read = await watchCameraY(page);

		const typing = await keyboardOpens(page, note, field);
		expect(typing.y).toBeLessThan(fitted.y);
		expect(await read()).toHaveLength(2);
	});
});

test.describe("on a desktop", () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test("nothing pans when the window shrinks over the note being typed in", async ({
		page,
	}) => {
		await openBoard(page, "Desktop");
		const fitted = await settledCamera(page);
		const at = await centreOf(page, "note-6");
		await page.mouse.dblclick(at.x, at.y);
		const field = page.locator(`${BLOCK("note-6")} textarea`);
		await expect(field).toBeFocused();

		await page.setViewportSize({ width: 1180, height: 640 });
		await page.waitForTimeout(PAN_WAIT_MS);
		// The window is now over the note, and the camera is where it was.
		expect(await inView(page, page.locator(BLOCK("note-6")))).toBe(false);
		expectCamera(await settledCamera(page), fitted, "window smaller");
	});
});
