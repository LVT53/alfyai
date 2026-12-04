/**
 * Where the docked panel and the chat share the stage (FB-3, ruling 77: F3, F4).
 *
 * The stage is the row the chat column and the docked panel sit in. The panel
 * asks for a width (its last drag, or the default), and the stage gives it that
 * unless the panel would take more than `DOCK_MAX_PERCENT` of it, or leave the
 * chat column under `CHAT_COLUMN_FLOOR`. The floor is where the composer stops
 * being usable (the friction audit measured a composer of 319 px at 1440 with
 * the sidebar open, 268 at 1280 and 134 at 1100, and ~340 as the one that
 * still is). The panel gives up width before the chat goes under it, and never
 * gets narrower than `DOCK_MIN_WIDTH`.
 *
 * The browser resolves the width itself: `dockedWidthCss` is the arithmetic as
 * a CSS `min()`/`max()`, so the panel's width follows the stage in the very
 * frame the stage changes (the sidebar folding, a window resize) with no script
 * between. `dockedPanelWidth` is the same arithmetic as a number, for the one
 * thing that needs the number itself: the panel's content, which is laid out at
 * its final width while the column grows (so the editor does not re-wrap through
 * every width on the way). `workspace-dock.test.ts` holds the two to each other.
 *
 * The sidebar's fold is its own rule (`sidebarFoldsForPanel`): the panel is the
 * surface being read while it is open, so the list steps back to its rail at
 * every desktop width, not only where the chat would be squeezed under the floor.
 */

/** The narrowest the chat column may be made by a docked panel. */
export const CHAT_COLUMN_FLOOR = 364;
/** The most of the stage a docked panel may take, in percent. */
const DOCK_MAX_PERCENT = 68;
/** The narrowest a docked panel gets, when the stage is too small for both it and the floor. */
export const DOCK_MIN_WIDTH = 320;

/** The width the docked panel has on a stage of `stage` px, asking for `preferred` px. */
export function dockedPanelWidth(preferred: number, stage: number): number {
	const wanted = Math.min(
		preferred,
		(stage * DOCK_MAX_PERCENT) / 100,
		stage - CHAT_COLUMN_FLOOR,
	);
	return Math.max(Math.min(DOCK_MIN_WIDTH, stage), wanted);
}

/** `dockedPanelWidth` as a CSS length, resolved against the stage by the browser. */
export function dockedWidthCss(preferred: number): string {
	return `max(min(${DOCK_MIN_WIDTH}px, 100%), min(${preferred}px, ${DOCK_MAX_PERCENT}%, calc(100% - ${CHAT_COLUMN_FLOOR}px)))`;
}

/**
 * Whether the left sidebar steps back to its rail while the side panel is open
 * (owner, 2026-12: opening the panel folds the list at every desktop width, the
 * list itself and an item alike, from any entry point — a card, the count
 * button, search, a restored panel). The panel is what the person is reading;
 * the list keeps a press away. The fold is the temporary one
 * (`setSidebarFoldNeeded`): the reader's own `sidebarCollapsed` is never
 * written, a press on the rail while the panel stays keeps it open
 * (`sidebarFoldDismissed`), and it returns to the reader's state when the panel
 * closes. A phone's panel is a drawer of its own and folds nothing.
 *
 * `tier` is the app's viewport tier, and `windowWidth > 0` is the browser's own
 * measure: the fold is only ever a desktop state, and nothing is folded before
 * the client has measured its window.
 */
export function sidebarFoldsForPanel(
	panelOpen: boolean,
	tier: "phone" | "tablet" | "desktop",
	windowWidth: number,
): boolean {
	return panelOpen && tier === "desktop" && windowWidth > 0;
}
