/**
 * A popup that is painted in <body> and has to stay beside the control that
 * opened it.
 *
 * The composer's popups that open from a small control (the outline list
 * beside an attachment, the context ring's numbers) are `position: fixed` and
 * moved to <body> (`portalToBody`), because a fixed box is only the window's
 * while no ancestor has a transform and the home page centres its composer with
 * one. In <body> a popup is no longer next to its control in any CSS sense, so
 * where it stands is decided here, from two measurements only a browser can
 * make (the control's rectangle, the popup's own size) and the composer's own
 * arithmetic (`computeMenuPlacement`): above the control when the popup fits
 * there, below it when it does not and there is more room, never outside the
 * window.
 *
 * The control can move with no event at all: the home page's composer glides to
 * its place for 420ms after a resize, a pill grows when another file finishes
 * its read, a banner arrives above the composer. So while the popup is open the
 * control is looked at once a frame (one rectangle read; a resize and a scroll
 * are covered by the same look), and the popup's own size is watched too.
 *
 * The composer's command tray hangs off the whole composer rather than a small
 * control, so two things are the caller's to ask for: a width taken from the
 * control (the tray is as wide as the composer, less a little) with the popup
 * centred on it, and room measured against what is on screen. The tray opens
 * while the user types, and on a phone the keyboard is then up: it covers the
 * bottom of the window without making `innerHeight` any shorter, so "more room
 * below" would put the list under the keyboard.
 */
import {
	computeFlyoutPlacement,
	computeMenuPlacement,
	MENU_GAP,
	MENU_MARGIN,
} from "./composer-placement";

interface AnchoredPopupOptions {
	/** The control the popup hangs off. Read afresh every time: it may be bound late, and it moves. */
	anchor: () => Pick<Element, "getBoundingClientRect"> | null | undefined;
	/** The popup. Its own width and height decide where it can go. */
	popup: HTMLElement;
	/** The most the popup grows before its content scrolls, in px; its CSS caps it at the same number. */
	maxHeight: number;
	/** How close the popup may come to the window's left and right edges; the composer's own margin when left out. */
	sideMargin?: number;
	/**
	 * The popup's width, from the control's rectangle. Left out, the width is
	 * whatever the popup's CSS makes it.
	 */
	width?: (anchor: DOMRect) => number;
	/** "center": stand centred on the control rather than from its left edge. */
	align?: "start" | "center" | "end";
	/** Sidebar menus can prefer down, align with a point, or fly out to the side. */
	side?: "above" | "below" | "right" | "point";
	/**
	 * Measure the room against the part of the window that is on screen
	 * (`window.visualViewport`): a popup that opens while the user types, with
	 * a phone's keyboard over the bottom of the window.
	 */
	visibleViewport?: boolean;
	/**
	 * Receives the inline style that places the popup (`width` when it is the
	 * caller's, `left`, `top` or `bottom`, and `max-height`), and whether its
	 * content is taller than the room it was given, so that it has to scroll. A
	 * popup whose content fits need not clip anything that pokes out of it.
	 */
	onPlace: (style: string, scrolls: boolean) => void;
}

/** The band of the window that is on screen, in the window's coordinates. */
function visibleBand(options: AnchoredPopupOptions): {
	top: number;
	height: number;
	left: number;
	width: number;
} {
	const view = options.visibleViewport ? window.visualViewport : null;
	if (!view)
		return {
			top: 0,
			height: window.innerHeight,
			left: 0,
			width: window.innerWidth,
		};
	return {
		top: view.offsetTop,
		height: view.height,
		left: options.side ? view.offsetLeft : 0,
		width: options.side ? view.width : window.innerWidth,
	};
}

function place(options: AnchoredPopupOptions) {
	const { anchor, popup, maxHeight, sideMargin, onPlace } = options;
	const trigger = anchor();
	if (!trigger || typeof window === "undefined") return;
	const anchorRect = trigger.getBoundingClientRect();
	// Its own size decides where it can go: the width is whatever its CSS makes
	// it (or the caller's, from the control), the height is its content up to
	// the cap. Neither is a number the caller could write down, and a width that
	// is guessed leaves a short popup standing a phone's width away from its
	// control. A width that is the caller's is set before the height is read,
	// because the content wraps at the width it gets.
	const band = visibleBand(options);
	const viewport = { width: band.width, height: band.height };
	const ownWidth = options.width?.(anchorRect);
	const zoom = options.side ? popup.currentCSSZoom || 1 : 1;
	if (options.side) {
		popup.style.setProperty(
			"--menu-viewport-w",
			`${Math.max(0, band.width - 24) / zoom}px`,
		);
	}
	if (ownWidth !== undefined) popup.style.width = `${ownWidth / zoom}px`;
	const width =
		ownWidth ??
		(options.side
			? popup.offsetWidth * zoom
			: popup.getBoundingClientRect().width);
	const contentHeight =
		(popup.scrollHeight + popup.offsetHeight - popup.clientHeight) * zoom;
	const height = Math.min(contentHeight, maxHeight);
	// The arithmetic sees only the band that is on screen; its answer is put
	// back into the window's own coordinates, which `position: fixed` uses.
	const below = window.innerHeight - band.top - band.height;
	if (options.side === "right" || options.side === "point") {
		const rect = {
			left: anchorRect.left - band.left,
			right: anchorRect.right - band.left,
			top: anchorRect.top - band.top,
			bottom: anchorRect.bottom - band.top,
			width: anchorRect.width,
			height: anchorRect.height,
		};
		const menuRect =
			options.side === "point"
				? { ...rect, left: rect.left + 8, right: rect.right - 8 }
				: rect;
		const placement = computeFlyoutPlacement(rect, menuRect, viewport, {
			width,
			height,
		});
		const room = Math.min(maxHeight, placement.maxHeight);
		popup.style.transformOrigin = `${placement.placement === "right" ? "left" : "right"} top`;
		onPlace(
			`left:${(placement.left + band.left) / zoom}px;top:${(placement.top + band.top) / zoom}px;max-height:${room / zoom}px;`,
			contentHeight > room,
		);
		return;
	}
	const left =
		options.align === "center"
			? anchorRect.left + (anchorRect.width - width) / 2
			: options.align === "end"
				? anchorRect.right - width
				: anchorRect.left;
	const preferBelow = options.side === "below";
	const top = anchorRect.top - band.top;
	const bottom = anchorRect.bottom - band.top;
	const placement = computeMenuPlacement(
		{
			top: preferBelow ? band.height - bottom : top,
			bottom: preferBelow ? band.height - top : bottom,
			left: left - band.left,
			right: left + width - band.left,
			width,
			height: anchorRect.height,
		},
		viewport,
		width,
		height + MENU_GAP + MENU_MARGIN,
		sideMargin,
	);
	const mapTop = preferBelow ? placement.bottom : placement.top;
	const mapBottom = preferBelow ? placement.top : placement.bottom;
	const edge =
		mapTop !== null
			? `top:${(mapTop + band.top) / zoom}px;`
			: `bottom:${((mapBottom ?? 0) + below) / zoom}px;`;
	const room = Math.min(
		maxHeight,
		Math.max(0, placement.maxHeight - (options.side ? MENU_GAP : 0)),
	);
	if (options.side) {
		const origin = Math.max(
			0,
			Math.min(
				width,
				anchorRect.left + anchorRect.width / 2 - placement.left - band.left,
			),
		);
		popup.style.transformOrigin = `${origin / zoom}px ${mapTop !== null ? "top" : "bottom"}`;
	}
	const size = ownWidth === undefined ? "" : `width:${ownWidth / zoom}px;`;
	onPlace(
		`${size}left:${(placement.left + band.left) / zoom}px;${edge}max-height:${room / zoom}px;`,
		contentHeight > room,
	);
}

/**
 * Places the popup now, again whenever the control is not where the placement
 * was made for (or the window has another size), and again whenever the popup
 * changes size. Returns the teardown; the caller decides what the popup looks
 * like once it is no longer followed.
 */
export function followAnchor(options: AnchoredPopupOptions): () => void {
	/**
	 * What the placement is made for: where the control is, how big the window
	 * is, and how much of it is on screen (the keyboard comes and goes).
	 */
	const anchorKey = () => {
		const rect = options.anchor()?.getBoundingClientRect();
		const band = visibleBand(options);
		return [
			rect?.left,
			rect?.top,
			rect?.height,
			rect?.width,
			window.innerWidth,
			window.innerHeight,
			band.top,
			band.height,
			band.left,
			band.width,
			options.side ? options.popup.currentCSSZoom : 1,
		].join("|");
	};
	let placedFor = "";
	let placed = false;
	const run = () => {
		// A control that left the page (a row that was removed) or is not drawn
		// measures as an empty box at the corner of the window. The popup stays
		// where it was, and goes on with the control if it comes back.
		const box = options.anchor()?.getBoundingClientRect();
		if (
			placed &&
			box &&
			box.left === 0 &&
			box.top === 0 &&
			box.width === 0 &&
			box.height === 0
		)
			return;
		place(options);
		placed = true;
		placedFor = anchorKey();
	};
	let frame = 0;
	const follow = () => {
		if (anchorKey() !== placedFor) run();
		frame = requestAnimationFrame(follow);
	};
	run();
	frame = requestAnimationFrame(follow);
	const observer =
		typeof ResizeObserver === "undefined" ? null : new ResizeObserver(run);
	observer?.observe(options.popup);
	return () => {
		cancelAnimationFrame(frame);
		observer?.disconnect();
	};
}
