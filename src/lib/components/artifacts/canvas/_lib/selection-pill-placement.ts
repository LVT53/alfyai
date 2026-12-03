/**
 * Where the pill a selection raises sits (Feature 2 · Artifacts, Slice 3): below
 * the selected blocks, centred, because their own small toolbar (Delete and the
 * block's controls) is above them; and above that toolbar when there is no room
 * below, the board's own toolbar running along the bottom of the pane. It is kept
 * inside the pane, off the controls over its corners (the zoom control, RC-A #10),
 * and off the change pill (RC-3 N3): the pill is as wide as its
 * two buttons, so a block near an edge of a phone's pane put it half outside, and
 * the change pill hangs from the block below, which is where this one goes. Pure
 * and in board space, like the geometry it reads, so it is unit-tested without a
 * browser.
 */
import {
	BOARD_TOOLBAR_CLEARANCE,
	PANE_EDGE_GAP,
	rectsMeet,
	type ScreenRect,
} from "./floating";
import type { Box } from "./review-geometry";

/** The pill's own size on the screen before it is measured (redesign §4.2 item 1: 38 tall). */
const DEFAULT_SIZE = { width: 240, height: 38 };
/** The gap between a block and the pill, on screen. */
const GAP = 14;
/** How far above a block a pill hangs to clear the block's own toolbar, on screen. */
const ABOVE_CLEARANCE = 60;
/** How close the pill may come to the change pill, on screen. */
const AVOID_GAP = 6;
/** More than any area on a screen: a place that covers the centre of the block being typed in loses to every one that does not. */
const CENTRE_COST = 1e9;

/** What `rect` covers of `block`: the area, and the centre counted a great deal more. */
function coverage(rect: ScreenRect, block: ScreenRect): number {
	const across =
		Math.min(rect.right, block.right) - Math.max(rect.left, block.left);
	const down =
		Math.min(rect.bottom, block.bottom) - Math.max(rect.top, block.top);
	const area = across > 0 && down > 0 ? across * down : 0;
	const x = (block.left + block.right) / 2;
	const y = (block.top + block.bottom) / 2;
	const centre =
		rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom;
	return centre ? area + CENTRE_COST : area;
}

export type SelectionPillPlacement = {
	side: "below" | "above";
	/** The point the pill hangs from, in board space: its centre line, and the edge of the box it is on. */
	x: number;
	y: number;
	/** How much further than its usual gap the pill hangs from the block, on the screen. Below the block: the block's own toolbar is under it, and the pill stands under that (CV-B2). Above it: the toolbar is taller than the usual clearance reckons with (a phone's, 52 px), and the pill stands over it. Left out when it is none. */
	lift?: number;
	overflow?: true;
};

type Camera = { x: number; y: number; zoom: number };
type Size = { width: number; height: number };

export function selectionPillPlacement(
	box: Box,
	camera: Camera,
	pane: Size,
	options: {
		/** The pill's size on the screen, as measured: a phone's is taller. */
		size?: Size;
		/** An overflow button takes the same actions when both sides are crowded. */
		overflowSize?: Size;
		/** Where the change pill is on the screen: this pill keeps off it. */
		avoid?: ScreenRect | null;
		/** Where the picked block's own toolbar is on the screen. Below the block (it had no room above), the pill hangs under it; above it, as ever, the pill clears it. */
		toolbar?: ScreenRect | null;
		/** What floats over the pane's corners and bottom (the zoom control, stacked above the board's toolbar on a narrow pane): the pill keeps off each, as it does off the change pill. */
		controls?: readonly ScreenRect[];
		/** The block the reader is typing in, on the screen. A pane the keyboard has left short may have no place for the docked action that is clear of it: it then covers the least of it, and never its centre. */
		keepClear?: ScreenRect | null;
	} = {},
): SelectionPillPlacement {
	let size = options.size ?? DEFAULT_SIZE;
	const avoid = options.avoid ?? null;
	const controls = options.controls ?? [];
	const keepClear = options.keepClear ?? null;
	const centre = box.x + box.width / 2;
	const screenCentre = centre * camera.zoom + camera.x;
	const screenTop = box.y * camera.zoom + camera.y;
	const screenBottom = (box.y + box.height) * camera.zoom + camera.y;
	const known = pane.width > 0 && pane.height > 0;
	// The block's toolbar hangs below it: the pill stands under the toolbar, not on it.
	const toolbar = options.toolbar ?? null;
	const lift =
		toolbar !== null && toolbar.top >= screenBottom
			? Math.max(0, toolbar.bottom + AVOID_GAP - screenBottom - GAP)
			: 0;
	// Above the block the toolbar is above it, and ABOVE_CLEARANCE is the room a toolbar
	// of a pointer's size takes: a taller one (a phone's) is cleared by its own height.
	const rise =
		toolbar !== null && toolbar.bottom <= screenTop
			? Math.max(0, screenTop - toolbar.top + AVOID_GAP - ABOVE_CLEARANCE)
			: 0;

	const inside = (centreX: number): number => {
		if (!known) return centreX;
		const least = PANE_EDGE_GAP + size.width / 2;
		const most = pane.width - PANE_EDGE_GAP - size.width / 2;
		return least > most
			? pane.width / 2
			: Math.min(Math.max(centreX, least), most);
	};
	const rectOf = (side: "below" | "above", centreX: number): ScreenRect => {
		const top =
			side === "below"
				? screenBottom + GAP + lift
				: screenTop - ABOVE_CLEARANCE - rise - size.height;
		return {
			left: centreX - size.width / 2,
			top,
			right: centreX + size.width / 2,
			bottom: top + size.height,
		};
	};
	const fits = (rect: ScreenRect): boolean =>
		(!known || (rect.top >= 0 && rect.bottom <= pane.height)) &&
		(avoid === null || !rectsMeet(rect, avoid, AVOID_GAP)) &&
		controls.every((control) => !rectsMeet(rect, control, AVOID_GAP));
	const placed = (side: "below" | "above", centreX: number) => ({
		side,
		x: (centreX - camera.x) / camera.zoom,
		y: side === "below" ? box.y + box.height : box.y,
		...(side === "below" && lift > 0 ? { lift } : {}),
		...(side === "above" && rise > 0 ? { lift: rise } : {}),
	});

	function candidates() {
		const noRoom =
			known &&
			screenBottom + GAP + lift + size.height >
				pane.height - BOARD_TOOLBAR_CLEARANCE;
		const preferred = noRoom ? "above" : "below";
		const sides = [
			preferred,
			preferred === "below" ? "above" : "below",
		] as const;

		// Try the centre of either side first, then slide past the obstructions.
		const middle = inside(screenCentre);
		const candidates: { side: "below" | "above"; centreX: number }[] =
			sides.map((side) => ({ side, centreX: middle }));
		for (const obstacle of avoid ? [avoid, ...controls] : controls) {
			for (const side of sides) {
				candidates.push(
					{
						side,
						centreX: inside(obstacle.right + AVOID_GAP + size.width / 2),
					},
					{ side, centreX: inside(obstacle.left - AVOID_GAP - size.width / 2) },
				);
			}
		}
		return {
			fallback: candidates[0],
			fit: candidates.find(({ side, centreX }) => fits(rectOf(side, centreX))),
		};
	}

	const ordinary = candidates();
	if (!ordinary.fit && options.overflowSize) {
		size = options.overflowSize;
		const compact = candidates().fit;
		if (compact)
			return { ...placed(compact.side, compact.centreX), overflow: true };
		// A keyboard can leave less height than the block and its two bars.
		// Dock the overflow action in the nearest free corner of the visible pane.
		const dockGap = 2;
		const topEdges = [
			PANE_EDGE_GAP,
			pane.height - PANE_EDGE_GAP - size.height,
			dockGap,
			pane.height - dockGap - size.height,
		];
		const obstacles = [
			...controls,
			...(toolbar ? [toolbar] : []),
			...(avoid ? [avoid] : []),
		];
		const horizontal = [inside(screenCentre), inside(0), inside(pane.width)];
		if (keepClear) horizontal.push(size.width / 2, pane.width - size.width / 2);
		for (const obstacle of keepClear ? [...obstacles, keepClear] : obstacles) {
			horizontal.push(
				inside(obstacle.right + dockGap + size.width / 2),
				inside(obstacle.left - dockGap - size.width / 2),
			);
			topEdges.push(
				obstacle.top - dockGap - size.height,
				obstacle.bottom + dockGap,
			);
		}
		// The first free place; with a block to keep clear of, the free place that covers least of it.
		let docked: { x: number; top: number; cost: number } | null = null;
		for (const top of topEdges) {
			for (const x of horizontal) {
				const rect = {
					left: x - size.width / 2,
					right: x + size.width / 2,
					top,
					bottom: top + size.height,
				};
				if (
					top < 0 ||
					rect.bottom > pane.height ||
					obstacles.some((obstacle) => rectsMeet(rect, obstacle, dockGap))
				) {
					continue;
				}
				const cost = keepClear ? coverage(rect, keepClear) : 0;
				if (docked === null || cost < docked.cost) docked = { x, top, cost };
				if (cost === 0) break;
			}
			if (docked?.cost === 0) break;
		}
		if (docked) {
			return {
				side: "below",
				x: (docked.x - camera.x) / camera.zoom,
				y: (docked.top - GAP - camera.y) / camera.zoom,
				overflow: true,
			};
		}
	}
	const found = ordinary.fit ?? ordinary.fallback;
	return placed(found.side, found.centreX);
}
