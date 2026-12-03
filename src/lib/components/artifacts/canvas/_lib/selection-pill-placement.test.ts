import { describe, expect, it } from "vitest";
import { selectionPillPlacement } from "./selection-pill-placement";

// Where the pill a selection raises sits: below the blocks, where the block's own
// small toolbar (above them) is not, and above that toolbar when there is no room
// below (the board's own toolbar runs along the bottom of the pane).

const PANE = { width: 800, height: 600 };
const CAMERA = { x: 0, y: 0, zoom: 1 };

describe("where the selection's pill sits", () => {
	it("is below a block that has room under it, centred", () => {
		const placement = selectionPillPlacement(
			{ x: 100, y: 100, width: 200, height: 100 },
			CAMERA,
			PANE,
		);
		expect(placement).toEqual({ side: "below", x: 200, y: 200 });
	});

	it("goes above the block's own toolbar when the board's toolbar would cover it", () => {
		const placement = selectionPillPlacement(
			{ x: 100, y: 470, width: 200, height: 100 },
			CAMERA,
			PANE,
		);
		expect(placement).toEqual({ side: "above", x: 200, y: 470 });
	});

	it("reads the box through the camera: pan and zoom move where the room is", () => {
		// The same block, zoomed and panned so its bottom is at 300 * 0.5 + 400 = 550 on screen.
		const placement = selectionPillPlacement(
			{ x: 100, y: 100, width: 200, height: 200 },
			{ x: 0, y: 400, zoom: 0.5 },
			PANE,
		);
		expect(placement.side).toBe("above");
	});

	it("does not know the pane before it is measured, and then stays below", () => {
		const placement = selectionPillPlacement(
			{ x: 0, y: 5000, width: 10, height: 10 },
			CAMERA,
			{ width: 0, height: 0 },
		);
		expect(placement.side).toBe("below");
	});
});

// RC-3 N3: the pill is as wide as its two buttons and was centred on its block, so
// a block near an edge of the pane put it half outside (the phone's 390 wide
// pane), and on a review it sat on the change pill's Keep and Undo, which hang from
// the block below. It stays inside the pane and off the change pill.
describe("where the selection's pill is kept in the pane", () => {
	const SIZE = { width: 240, height: 38 };

	it("slides in from the edge of the pane, a gap inside it, on both sides", () => {
		// A block at the far left: centred it would run from -20 to 220.
		const left = selectionPillPlacement(
			{ x: 0, y: 100, width: 100, height: 100 },
			CAMERA,
			PANE,
			{ size: SIZE },
		);
		expect(left).toEqual({ side: "below", x: 128, y: 200 });
		const right = selectionPillPlacement(
			{ x: 720, y: 100, width: 100, height: 100 },
			CAMERA,
			PANE,
			{ size: SIZE },
		);
		expect(right).toEqual({ side: "below", x: 672, y: 200 });
	});

	it("clamps on the screen through the camera, and answers in board units", () => {
		// Zoomed to 0.5 with the camera at x = 10: the block's centre at board 50 is at screen 35.
		const placement = selectionPillPlacement(
			{ x: 0, y: 100, width: 100, height: 100 },
			{ x: 10, y: 0, zoom: 0.5 },
			PANE,
			{ size: SIZE },
		);
		// The bar's centre is at 8 + 120 = 128 on screen: (128 - 10) / 0.5 in board units.
		expect(placement.x).toBe(236);
	});

	it("centres it in a pane too narrow to hold it", () => {
		const placement = selectionPillPlacement(
			{ x: 0, y: 100, width: 100, height: 100 },
			CAMERA,
			{ width: 200, height: 600 },
			{ size: SIZE },
		);
		expect(placement.x).toBe(100);
	});

	describe("off the change pill", () => {
		// The change pill hangs above the next block down: its rect is where the bar
		// would go, under the selected block.
		const pillRect = { left: 60, top: 206, right: 310, bottom: 234 };
		const block = { x: 100, y: 100, width: 200, height: 100 };

		it("goes to the other side of the block when it would sit on the change pill", () => {
			const placement = selectionPillPlacement(block, CAMERA, PANE, {
				size: SIZE,
				avoid: pillRect,
			});
			expect(placement).toEqual({ side: "above", x: 200, y: 100 });
		});

		it("does not move for a change pill that is somewhere else", () => {
			const placement = selectionPillPlacement(block, CAMERA, PANE, {
				size: SIZE,
				avoid: { left: 400, top: 20, right: 650, bottom: 48 },
			});
			expect(placement).toEqual({ side: "below", x: 200, y: 200 });
		});

		it("slides along the side when both sides of the block are taken", () => {
			// One pill below the block, one above it (its own toolbar's 60 and the bar's 38): a
			// single wide rectangle across both, from the left edge to x = 330.
			const wide = { left: 0, top: 0, right: 330, bottom: 240 };
			const placement = selectionPillPlacement(block, CAMERA, PANE, {
				size: SIZE,
				avoid: wide,
			});
			expect(placement.side).toBe("below");
			// Right of the rectangle, a gap beyond it: its left edge is at 330 + 6 + 8, its centre 120 more.
			const screenLeft = placement.x - SIZE.width / 2;
			expect(screenLeft).toBeGreaterThanOrEqual(330);
		});

		it("never answers a place outside the pane for a side that is cut off", () => {
			// A block at the top of the pane, with the change pill below it: above would be
			// off the top edge, so the bar slides beside the pill instead of going there.
			const top = { x: 100, y: 10, width: 200, height: 100 };
			const placement = selectionPillPlacement(top, CAMERA, PANE, {
				size: SIZE,
				avoid: { left: 60, top: 116, right: 310, bottom: 144 },
			});
			expect(placement.side).toBe("below");
			expect(placement.x - SIZE.width / 2).toBeGreaterThanOrEqual(310);
		});
	});
});

// CV-B2: a block with no room above it for its own toolbar has the toolbar below it, and
// the pill, which hangs under the block, stands under the toolbar instead of on it.
describe("where the selection's pill sits when the block's own toolbar is below the block", () => {
	const SIZE = { width: 240, height: 38 };
	const block = { x: 100, y: 14, width: 200, height: 100 };
	// The block's bottom is at 114; its toolbar hangs 12 below that, 38 tall.
	const toolbarBelow = { left: 100, top: 126, right: 300, bottom: 164 };

	it("hangs under the toolbar, which is under the block, and says how much further than its usual gap", () => {
		const placement = selectionPillPlacement(block, CAMERA, PANE, {
			size: SIZE,
			toolbar: toolbarBelow,
		});
		// 164 + 6 (the gap to other layers) - 114 (the block's bottom) - 14 (the usual gap).
		expect(placement).toEqual({ side: "below", x: 200, y: 114, lift: 42 });
	});

	it("reads the toolbar and the block through the same camera: the lift is in screen pixels", () => {
		const placement = selectionPillPlacement(
			{ x: 100, y: 14, width: 200, height: 100 },
			{ x: 0, y: 0, zoom: 0.5 },
			PANE,
			{
				size: SIZE,
				// The block's bottom is at 57 on screen now; its toolbar 12 below it.
				toolbar: { left: 50, top: 69, right: 150, bottom: 107 },
			},
		);
		expect(placement.lift).toBe(107 + 6 - 57 - 14);
	});

	it("is where it always was when the toolbar is above the block, or there is none", () => {
		const toolbarAbove = { left: 100, top: 64, right: 300, bottom: 102 };
		const room = { x: 100, y: 100, width: 200, height: 100 };
		expect(
			selectionPillPlacement(room, CAMERA, PANE, {
				size: SIZE,
				toolbar: toolbarAbove,
			}),
		).toEqual({ side: "below", x: 200, y: 200 });
		expect(selectionPillPlacement(room, CAMERA, PANE, { size: SIZE })).toEqual({
			side: "below",
			x: 200,
			y: 200,
		});
	});

	it("goes above the block when there is not room under its toolbar either", () => {
		// A block low in the pane with a toolbar below it (above was cut off, or taken).
		const low = { x: 100, y: 350, width: 200, height: 100 };
		const placement = selectionPillPlacement(low, CAMERA, PANE, {
			size: SIZE,
			toolbar: { left: 100, top: 462, right: 300, bottom: 500 },
		});
		expect(placement.side).toBe("above");
		expect(placement.lift).toBeUndefined();
	});
});

// RC-F MIN-1 (RV-F M-5): above a block the pill stood a fixed 60 px over the block's top,
// which clears a toolbar of a pointer's size (36 px and its 12 px offset) and not a
// phone's (its buttons are 44 px: the bar is 52 tall), so on a phone the two overlapped.
describe("where the selection's pill sits above a block whose toolbar is above it", () => {
	// A phone: the pill and the toolbar are 52 tall; the block's top is at 379 and the
	// toolbar hangs 12 above it. The block is low in the pane, so the pill goes above.
	const SIZE = { width: 240, height: 52 };
	const pane = { width: 390, height: 508 };
	const block = { x: 80, y: 379, width: 150, height: 47 };
	const toolbarAbove = { left: 100, top: 315, right: 200, bottom: 367 };

	it("stands clear of the toolbar, a gap above it, as tall as it is: it says how much higher than its usual 60 px", () => {
		const placement = selectionPillPlacement(block, CAMERA, pane, {
			size: SIZE,
			toolbar: toolbarAbove,
		});
		// 379 (the block's top) - 315 (the toolbar's top) + 6 (the gap to other layers) - 60.
		expect(placement).toEqual({ side: "above", x: 155, y: 379, lift: 10 });
		// The pill's bottom is then 379 - 60 - 10 = 309: 6 px over the toolbar's top.
		expect(block.y - 60 - (placement.lift ?? 0)).toBe(toolbarAbove.top - 6);
	});

	it("reads the toolbar and the block through the same camera: the lift is in screen pixels", () => {
		const placement = selectionPillPlacement(
			{ x: 160, y: 758, width: 300, height: 94 },
			{ x: 0, y: 0, zoom: 0.5 },
			pane,
			{ size: SIZE, toolbar: toolbarAbove },
		);
		expect(placement.side).toBe("above");
		expect(placement.lift).toBe(379 - 315 + 6 - 60);
	});

	it("keeps the usual 60 px for a toolbar that is no taller than a pointer's", () => {
		const small = { left: 100, top: 331, right: 200, bottom: 367 };
		const withSmall = selectionPillPlacement(block, CAMERA, pane, {
			size: SIZE,
			toolbar: small,
		});
		const without = selectionPillPlacement(block, CAMERA, pane, {
			size: SIZE,
		});
		expect(withSmall).toEqual(without);
		expect(without.lift).toBeUndefined();
	});

	it("does not rise for a toolbar that hangs below the block", () => {
		const below = { left: 100, top: 438, right: 200, bottom: 490 };
		const withBelow = selectionPillPlacement(block, CAMERA, pane, {
			size: SIZE,
			toolbar: below,
		});
		expect(withBelow.side).toBe("above");
		expect(withBelow.lift).toBeUndefined();
	});
});

// RC-A #10 (FB-4's concern 6): on a narrow pane the zoom control stands over the board's
// toolbar, which the pill's bottom reserve (the toolbar's 72 px) does not count, so a
// block low on a full board had its pill hung under the zoom control.
describe("where the selection's pill stands clear of the controls over the board's corners", () => {
	const PHONE_PANE = { width: 390, height: 640 };
	const SIZE = { width: 240, height: 38 };
	/** A block whose pill, below it, would stand where the stacked zoom control is: 514 to 552 against a control at 530 to 580 (the board's toolbar is under that). */
	const LOW_BLOCK = { x: 60, y: 400, width: 200, height: 100 };
	const ZOOM = { left: 120, top: 530, right: 380, bottom: 580 };

	it("hangs below a block with room under it when nothing is in the way, as before", () => {
		const placement = selectionPillPlacement(LOW_BLOCK, CAMERA, PHONE_PANE, {
			size: SIZE,
		});
		expect(placement.side).toBe("below");
	});

	it("goes above the block when its place below would be on the zoom control", () => {
		const placement = selectionPillPlacement(LOW_BLOCK, CAMERA, PHONE_PANE, {
			size: SIZE,
			controls: [ZOOM],
		});
		expect(placement.side).toBe("above");
	});

	it("stays below when the control is somewhere else", () => {
		const placement = selectionPillPlacement(LOW_BLOCK, CAMERA, PHONE_PANE, {
			size: SIZE,
			controls: [{ left: 0, top: 10, right: 60, bottom: 50 }],
		});
		expect(placement.side).toBe("below");
	});

	it("places a compact action beside Zoom when both regular positions are blocked", () => {
		const placement = selectionPillPlacement(
			{ x: 172, y: 103, width: 116, height: 37 },
			CAMERA,
			{ width: 320, height: 308 },
			{
				size: { width: 262, height: 52 },
				overflowSize: { width: 44, height: 44 },
				toolbar: { left: 23, top: 40, right: 310, bottom: 92 },
				controls: [
					{ left: 120, top: 156, right: 308, bottom: 206 },
					{ left: 12, top: 208, right: 308, bottom: 308 },
				],
			},
		);
		expect(placement).toMatchObject({ overflow: true, side: "below" });
		expect(placement.x + 22).toBeLessThan(120);
	});

	it("falls back to the preferred side when both are covered, as it does for the change pill", () => {
		const everywhere = { left: 0, top: 0, right: 390, bottom: 640 };
		const placement = selectionPillPlacement(LOW_BLOCK, CAMERA, PHONE_PANE, {
			size: SIZE,
			controls: [everywhere],
		});
		expect(placement.side).toBe("below");
	});
});

it("docks the overflow action inside the short pane beside the block toolbar", () => {
	const placement = selectionPillPlacement(
		{ x: 210, y: 14, width: 148, height: 47 },
		CAMERA,
		{ width: 390, height: 168 },
		{
			size: { width: 263, height: 52 },
			overflowSize: { width: 44, height: 44 },
			toolbar: { left: 93, top: 8, right: 382, bottom: 60 },
			controls: [
				{ left: 190, top: 50, right: 378, bottom: 100 },
				{ left: 7, top: 102, right: 383, bottom: 156 },
			],
		},
	);
	expect(placement).toEqual({ side: "below", x: 30, y: -6, overflow: true });
});

it("docks the overflow action between the two toolbar rows in a 320px keyboard pane", () => {
	const placement = selectionPillPlacement(
		{ x: 168, y: 20, width: 108, height: 35 },
		CAMERA,
		{ width: 320, height: 168 },
		{
			size: { width: 263, height: 52 },
			overflowSize: { width: 44, height: 44 },
			toolbar: { left: 23, top: 8, right: 312, bottom: 60 },
			controls: [
				{ left: 120, top: 50, right: 308, bottom: 100 },
				{ left: 1, top: 110, right: 319, bottom: 164 },
			],
		},
	);
	expect(placement.overflow).toBe(true);
	expect(placement.y + 14).toBeGreaterThanOrEqual(62);
	expect(placement.y + 14 + 44).toBeLessThanOrEqual(108);
});

// A note being typed in, in a pane the keyboard has left 168 px tall: the field takes the
// strip under the block's toolbar, and the overflow action docks where it does not stand
// over what the reader types.
describe("the overflow action and the block being typed in", () => {
	const OPTIONS = {
		size: { width: 263, height: 52 },
		overflowSize: { width: 44, height: 44 },
	};
	const dockOf = (placement: { x: number; y: number }) => ({
		left: placement.x - 22,
		top: placement.y + 14,
		right: placement.x + 22,
		bottom: placement.y + 14 + 44,
	});
	const holds = (
		rect: { left: number; top: number; right: number; bottom: number },
		point: { x: number; y: number },
	) =>
		rect.left <= point.x &&
		point.x <= rect.right &&
		rect.top <= point.y &&
		point.y <= rect.bottom;
	/** The block's rectangle on the screen, with the identity camera. */
	const onScreen = (box: {
		x: number;
		y: number;
		width: number;
		height: number;
	}) => ({
		left: box.x,
		top: box.y,
		right: box.x + box.width,
		bottom: box.y + box.height,
	});

	// 320 px wide: the toolbar across the top, the zoom control and the palette below, and the
	// note (109 x 35) at the left of them, its field (98 x 10 at the block's top) under the toolbar.
	const NARROW = {
		box: { x: 3, y: 63, width: 109, height: 35 },
		pane: { width: 320, height: 168 },
		options: {
			...OPTIONS,
			toolbar: { left: 8, top: 8, right: 297, bottom: 60 },
			controls: [
				{ left: 120, top: 49, right: 308, bottom: 99 },
				{ left: 1, top: 109, right: 319, bottom: 163 },
			],
		},
		/** The field's centre. */
		field: { x: 57, y: 73 },
	};

	it("docks under the block's centre, over the field, when it is not told which block is typed in (the premise)", () => {
		const placement = selectionPillPlacement(
			NARROW.box,
			CAMERA,
			NARROW.pane,
			NARROW.options,
		);
		expect(placement.overflow).toBe(true);
		expect(holds(dockOf(placement), NARROW.field)).toBe(true);
	});

	it("docks where the block's centre and the field's are clear, when every place that is free covers some of the block", () => {
		const placement = selectionPillPlacement(NARROW.box, CAMERA, NARROW.pane, {
			...NARROW.options,
			keepClear: onScreen(NARROW.box),
		});
		expect(placement.overflow).toBe(true);
		const dock = dockOf(placement);
		expect(holds(dock, NARROW.field)).toBe(false);
		expect(
			holds(dock, {
				x: NARROW.box.x + NARROW.box.width / 2,
				y: NARROW.box.y + NARROW.box.height / 2,
			}),
		).toBe(false);
		// Still off the toolbar, the zoom control and the palette.
		for (const other of [NARROW.options.toolbar, ...NARROW.options.controls]) {
			expect(
				dock.left < other.right &&
					dock.right > other.left &&
					dock.top < other.bottom &&
					dock.bottom > other.top,
			).toBe(false);
		}
	});

	it("takes the place it would have taken when the block is nowhere near it", () => {
		// 390 px wide: the top right corner is free, above the zoom control.
		const wide = {
			box: { x: 34, y: 61, width: 148, height: 48 },
			pane: { width: 390, height: 168 },
			options: {
				...OPTIONS,
				toolbar: { left: 8, top: 8, right: 297, bottom: 60 },
				controls: [
					{ left: 190, top: 49, right: 378, bottom: 99 },
					{ left: 17, top: 101, right: 373, bottom: 155 },
				],
			},
		};
		const without = selectionPillPlacement(
			wide.box,
			CAMERA,
			wide.pane,
			wide.options,
		);
		const withBlock = selectionPillPlacement(wide.box, CAMERA, wide.pane, {
			...wide.options,
			keepClear: onScreen(wide.box),
		});
		expect(withBlock).toEqual(without);
		expect(holds(dockOf(without), { x: 108, y: 74 })).toBe(false);
	});
});
