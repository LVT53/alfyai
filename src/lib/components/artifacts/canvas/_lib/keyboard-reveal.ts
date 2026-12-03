/**
 * The block a finger types in stays in view when the keyboard comes up (TR-D4).
 *
 * On Android the keyboard shortens the page (`interactive-widget=resizes-content`,
 * app.html); on iOS it covers the bottom of it and shrinks only the visual viewport.
 * Either way a block lower than the keyboard's top edge is hidden while the reader
 * types in it, and the browser cannot scroll it into view: the flow library undoes
 * its wrapper's scroll. So the camera does what the browser would have done: it pans,
 * by the least distance, never zoomed, ONCE per opening of the keyboard, after which
 * the camera is the reader's again. Nothing happens when the block is in view, when
 * the keyboard goes, when a field takes the focus with the pane and the viewport as
 * they were, or on a device that has no use for it (the board loads the watcher only
 * where the pointer is coarse, with `group-parts.ts`). The same arithmetic brings a
 * block's edit form into view when it opens (`revealForm`, loaded by the form itself,
 * on any pointer, only when a form opens).
 *
 * Loaded on demand and imports nothing the editor shares (a lazy part that did would
 * split that module out of the editor's chunk) and no flow library: it is handed the
 * camera's two members and the editor's own test for "a field the reader types in".
 * (`floating.ts`, the geometry the layers that float over the board share, is a lazy
 * part itself: the editor loads it with `import()`, never statically.)
 */
import { prefersReducedMotion } from "$lib/utils/motion";
import {
	PANE_EDGE_GAP,
	placeToolbar,
	rectsMeet,
	type ScreenRect,
} from "./floating";

/** How far the camera moves, in the screen's own pixels (the camera's own unit). */
type Pan = { x: number; y: number };

/** The camera, as the flow library keeps it. */
type RevealCamera = { x: number; y: number; zoom: number };

/** The two members of the flow library's helpers this needs. */
export type RevealFlow = {
	getViewport: () => RevealCamera;
	setViewport: (camera: RevealCamera, options: { duration: number }) => unknown;
};

/** The part of the page the reader sees, as the visual viewport reports it. */
type VisibleView = {
	offsetLeft: number;
	offsetTop: number;
	width: number;
	height: number;
};

/** How much room a block brought into view keeps around it, on the screen. */
export const REVEAL_MARGIN = 16;
/** How long the pan takes when motion is allowed (the Fit button's). */
export const REVEAL_PAN_MS = 200;
/** How long the pane and the visual viewport hold still before the block is looked at: a keyboard that opens in steps gets one pan, to where it ends. */
export const REVEAL_SETTLE_MS = 100;

const NODE = ".svelte-flow__node";

/** The part of the pane the reader can see: the pane, where the visual viewport is. */
export function visibleRoom(
	pane: ScreenRect,
	view: VisibleView | null,
): ScreenRect {
	if (!view) return { ...pane };
	return {
		left: Math.max(pane.left, view.offsetLeft),
		top: Math.max(pane.top, view.offsetTop),
		right: Math.min(pane.right, view.offsetLeft + view.width),
		bottom: Math.min(pane.bottom, view.offsetTop + view.height),
	};
}

/**
 * The least move along one axis that puts `start..end` inside `from..to` with
 * `margin` to spare, and none when it is inside already. A span too long for the
 * room starts at the margin instead, unless it fills the room as it is.
 */
function axisPan(
	start: number,
	end: number,
	from: number,
	to: number,
	margin: number,
): number {
	if (start >= from && end <= to) return 0;
	if (end - start + 2 * margin > to - from) {
		return start <= from && end >= to ? 0 : from + margin - start;
	}
	return start < from ? from + margin - start : to - margin - end;
}

/** What stands over the pane and must not stand over a block brought into view: one rectangle, or several. */
type Obstacles = ScreenRect | readonly ScreenRect[] | null;

/**
 * The pan, in screen pixels, that brings `block` fully into `room`, clear of the
 * `toolbar` standing in it (or of every one of them: the toolbar and the overview
 * stand in the pane's foot, side by side), with `margin` to spare: the least
 * distance, along each axis. A block too big for the room it has left (above the
 * toolbar, with its margin) is not tried: the `field` the reader types in is
 * brought in instead. There is no zoom in it: a pan is all it can say.
 */
export function revealPan(
	block: ScreenRect,
	field: ScreenRect,
	room: ScreenRect,
	toolbar: Obstacles,
	margin = REVEAL_MARGIN,
): Pan {
	const bars = toolbar === null ? [] : "left" in toolbar ? [toolbar] : toolbar;
	const floor = Math.min(room.bottom, ...bars.map((bar) => bar.top));
	const target =
		block.right - block.left + 2 * margin > room.right - room.left ||
		block.bottom - block.top + 2 * margin > floor - room.top
			? field
			: block;
	const x = axisPan(target.left, target.right, room.left, room.right, margin);
	// A bar is in the way of what is above it, once the block has panned along.
	const ceiling = Math.min(
		room.bottom,
		...bars
			.filter(
				(bar) => target.left + x < bar.right && target.right + x > bar.left,
			)
			.map((bar) => bar.top),
	);
	const y = axisPan(target.top, target.bottom, room.top, ceiling, margin);
	return { x, y };
}

/** What the reveal needs of the small toolbar the board hangs over the picked block: how big it is and the pane it is held inside, both on the screen. */
export type NodeToolbarPlace = {
	pane: ScreenRect;
	size: { width: number; height: number };
};

/** How far from that toolbar, from the bars and from the room's edge a field brought out from under the toolbar stands. */
const FIELD_GAP = PANE_EDGE_GAP;

const shifted = (rect: ScreenRect, pan: Pan): ScreenRect => ({
	left: rect.left + pan.x,
	top: rect.top + pan.y,
	right: rect.right + pan.x,
	bottom: rect.bottom + pan.y,
});

/** Where the board hangs the picked block's toolbar once the camera has moved by `pan`, on the screen: its own arithmetic (`placeToolbar`), which takes the pane's pixels. */
function toolbarAfter(
	block: ScreenRect,
	pan: Pan,
	place: NodeToolbarPlace,
): ScreenRect {
	const { pane, size } = place;
	const own = shifted(block, pan);
	const { rect } = placeToolbar(
		{
			left: own.left - pane.left,
			top: own.top - pane.top,
			right: own.right - pane.left,
			bottom: own.bottom - pane.top,
		},
		{ width: pane.right - pane.left, height: pane.bottom - pane.top },
		size,
	);
	return shifted(rect, { x: pane.left, y: pane.top });
}

/**
 * `revealPan` for a picked block, whose own small toolbar the board hangs over the pane
 * too (B1): above the block, or below it, or, in a pane too short for either (a phone's
 * with its keyboard up and the palette along its foot), held at the pane's top, over
 * whatever is there. `revealPan` brings the field to the top of such a pane, under the
 * held toolbar, and the reader cannot see what they type. Where the toolbar leaves the
 * field alone the answer is `revealPan`'s, to the pixel. Where it does not, the field
 * goes under the toolbar's held place, `FIELD_GAP` clear of it: the nearest place to
 * where `revealPan` put it, in the room above whatever stands in its columns. When the
 * zoom control stands in them and leaves no room, the field slides along to the nearest
 * place beside a bar, the block as well as the field clear of it (the control steps aside
 * for a block it would cover). With no place that clears the toolbar, `revealPan`'s.
 */
export function revealPanClearOfToolbar(
	block: ScreenRect,
	field: ScreenRect,
	room: ScreenRect,
	bars: readonly ScreenRect[],
	toolbar: NodeToolbarPlace | null,
	margin = REVEAL_MARGIN,
): Pan {
	const wanted = revealPan(block, field, room, bars, margin);
	if (toolbar === null) return wanted;
	const covered = (pan: Pan) =>
		rectsMeet(
			shifted(field, pan),
			toolbarAfter(block, pan, toolbar),
			FIELD_GAP / 2,
		);
	if (!covered(wanted)) return wanted;
	// The field's top is never above this: under the toolbar at the pane's top, wherever it hangs.
	const under =
		Math.max(room.top, toolbar.pane.top + PANE_EDGE_GAP + toolbar.size.height) +
		FIELD_GAP;
	const height = field.bottom - field.top;
	const beside = bars.flatMap((bar) => [
		bar.left - FIELD_GAP - Math.max(block.right, field.right),
		bar.right + FIELD_GAP - Math.min(block.left, field.left),
	]);
	let best: Pan | null = null;
	let least = Number.POSITIVE_INFINITY;
	for (const x of [wanted.x, ...beside]) {
		const left = field.left + x;
		const right = field.right + x;
		if (left < room.left || right > room.right) continue;
		const ceiling = Math.min(
			room.bottom,
			...bars
				.filter((bar) => left < bar.right && right > bar.left)
				.map((bar) => bar.top),
		);
		const lowest = ceiling - FIELD_GAP - height;
		if (under > lowest) continue;
		const y =
			Math.min(Math.max(field.top + wanted.y, under), lowest) - field.top;
		const distance = Math.abs(x - wanted.x) + Math.abs(y - wanted.y);
		if (distance < least && !covered({ x, y })) {
			best = { x, y };
			least = distance;
		}
	}
	return best ?? wanted;
}

/**
 * Where a block's edit form, drawn in the block at the board's zoom, has to be when
 * it opens (RC-F IMP-3): a block low on the board put its buttons below the pane,
 * with the board's toolbar over the rest of the form. The block comes whole into the
 * room the pane leaves, clear of the toolbar and of the overview (the zoom control
 * steps aside from a selected block by itself), or just the form's buttons when the
 * block is taller than that room. Nothing when it is where it can be used, so a form
 * that opens in view moves nothing. The camera is the reader's: this says how far to
 * pan, and for how long, once.
 */
export function revealForm(
	form: HTMLElement,
): { x: number; y: number; ms: number } | null {
	const root = form.closest<HTMLElement>(".canvas-board");
	if (!root) return null;
	const standing = [".canvas-toolbar", ".svelte-flow__minimap"].flatMap(
		(selector) => {
			const element = root.querySelector(selector);
			return element ? [element.getBoundingClientRect()] : [];
		},
	);
	// The block and its form: a form that lies over the block's content (an App's, a map's)
	// may reach past the block's own box.
	const own = form.getBoundingClientRect();
	const box = (form.closest(NODE) ?? form).getBoundingClientRect();
	const pan = revealPan(
		{
			left: Math.min(own.left, box.left),
			top: Math.min(own.top, box.top),
			right: Math.max(own.right, box.right),
			bottom: Math.max(own.bottom, box.bottom),
		},
		(form.querySelector(".edit__actions") ?? form).getBoundingClientRect(),
		visibleRoom(root.getBoundingClientRect(), window.visualViewport ?? null),
		standing,
	);
	return pan.x || pan.y
		? { ...pan, ms: prefersReducedMotion() ? 0 : REVEAL_PAN_MS }
		: null;
}

/** The picked block's own toolbar, when `block` is that block (only the picked block has one) and the board has drawn it. */
function nodeToolbarPlace(
	root: HTMLElement,
	block: HTMLElement,
): NodeToolbarPlace | null {
	const own = block.classList.contains("selected")
		? root.querySelector("[data-testid='canvas-node-toolbar']")
		: null;
	if (!own) return null;
	const { width, height } = own.getBoundingClientRect();
	if (!width || !height) return null;
	const { left, top, right, bottom } = root.getBoundingClientRect();
	return { pane: { left, top, right, bottom }, size: { width, height } };
}

/**
 * Watches `root` (the board) for a text field in a block taking the focus, and pans
 * the camera when what the reader can see shrinks over that block: the pane getting
 * shorter, or the visual viewport. That is what a keyboard does; a field that takes
 * the focus with nothing changing around it is left to the reader. Once the camera
 * has been panned for a keyboard it is left alone until the keyboard has gone and come
 * back. Returns what stops it.
 */
export function watchKeyboardReveal(
	root: HTMLElement,
	flow: RevealFlow,
	isField: (target: EventTarget | null) => boolean,
): () => void {
	const view = window.visualViewport ?? null;
	let field: HTMLElement | null = null;
	/** The camera has been panned for this opening of the keyboard. */
	let panned = false;
	/** What the reader could see at the last look, to tell a keyboard coming from one going. */
	let before: ScreenRect | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const roomNow = () => visibleRoom(root.getBoundingClientRect(), view);

	function look(): void {
		timer = undefined;
		const block = field?.closest<HTMLElement>(NODE);
		if (!field?.isConnected || !block) return;
		const room = roomNow();
		const was = before ?? room;
		before = room;
		// More to see than a moment ago: the keyboard went, and the next one is a new opening.
		if (room.bottom - room.top > was.bottom - was.top + 1) panned = false;
		const covered =
			room.top > was.top + 1 ||
			room.bottom < was.bottom - 1 ||
			room.left > was.left + 1 ||
			room.right < was.right - 1;
		if (panned || !covered) return;
		const controls = root.querySelectorAll(
			".canvas-toolbar, [data-testid='canvas-zoom']",
		);
		const pan = revealPanClearOfToolbar(
			block.getBoundingClientRect(),
			field.getBoundingClientRect(),
			room,
			Array.from(controls)
				.filter((control) => getComputedStyle(control).visibility === "visible")
				.map((control) => control.getBoundingClientRect()),
			nodeToolbarPlace(root, block),
		);
		if (!pan.x && !pan.y) return;
		panned = true;
		const camera = flow.getViewport();
		void flow.setViewport(
			{ x: camera.x + pan.x, y: camera.y + pan.y, zoom: camera.zoom },
			{ duration: prefersReducedMotion() ? 0 : REVEAL_PAN_MS },
		);
	}

	function soon(): void {
		if (!field) return;
		clearTimeout(timer);
		timer = setTimeout(look, REVEAL_SETTLE_MS);
	}

	function take(target: EventTarget | null): void {
		field =
			target instanceof HTMLElement && isField(target) && target.closest(NODE)
				? target
				: null;
		panned = false;
		if (field) before = roomNow();
		soon();
	}

	const focusIn = (event: FocusEvent) => take(event.target);
	const focusOut = (event: FocusEvent) => {
		if (event.target !== field) return;
		field = null;
		clearTimeout(timer);
	};

	root.addEventListener("focusin", focusIn, true);
	root.addEventListener("focusout", focusOut, true);
	view?.addEventListener("resize", soon);
	view?.addEventListener("scroll", soon);
	const observer =
		typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon);
	observer?.observe(root);
	// The part may arrive after the reader has put the focus in a field.
	if (root.contains(document.activeElement)) take(document.activeElement);

	return () => {
		root.removeEventListener("focusin", focusIn, true);
		root.removeEventListener("focusout", focusOut, true);
		view?.removeEventListener("resize", soon);
		view?.removeEventListener("scroll", soon);
		observer?.disconnect();
		clearTimeout(timer);
		field = null;
	};
}
