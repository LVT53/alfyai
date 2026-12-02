/** Toolbar chip state, labels, and the rows and keyboard order of the + menu. */

import type { SpotlightId } from "$lib/app-places";
import type { I18nKey } from "$lib/i18n";

/**
 * A tooltip, as a key plus its parameters. Returned rather than resolved so
 * this module stays free of the i18n store and the component keeps ownership
 * of translation — the same split the command parser already uses.
 *
 * `key` is an `I18nKey`, not a `string`: every other `$t` call in the
 * composer passes a literal the type checker can see, and this was the one
 * path that did not — the component had to launder it with `as I18nKey`, so
 * a typo in any of the eight keys below would have compiled, passed the
 * tests here (which assert the key strings, not that they resolve), and
 * printed `composerBar.attachOn` at people as a tooltip.
 */
export interface ComposerTooltip {
	key: I18nKey;
	params?: Record<string, string | number>;
}

/** The Connections chip shows a count only when an account is on. */
export function accountsBadge(onCount: number): number | null {
	return onCount > 0 ? onCount : null;
}

/**
 * Whether the attach icon is filled.
 *
 * It fills while there is a document on the message — an uploaded attachment
 * or a linked document — so the bar and the chip above it say the same thing,
 * and clearing either one clears both.
 */
export function attachIsOn(
	attachmentCount: number,
	linkedDocumentCount: number,
): boolean {
	return attachmentCount + linkedDocumentCount > 0;
}

/** Whether the accounts icon is filled: connected, and at least one on. */
export function accountsIsOn(
	hasConnections: boolean,
	onCount: number,
): boolean {
	return hasConnections && onCount > 0;
}

export function attachTooltip(
	canAttach: boolean,
	attachmentCount: number,
	linkedDocumentCount: number,
): ComposerTooltip {
	if (!canAttach) return { key: "composerBar.attachUnavailable" };
	const total = attachmentCount + linkedDocumentCount;
	if (total === 0) return { key: "composerBar.attachOff" };
	return { key: "composerBar.attachOn", params: { count: total } };
}

export function accountsTooltip(
	hasConnections: boolean,
	onCount: number,
	totalCount: number,
): ComposerTooltip {
	if (!hasConnections) return { key: "composerBar.accountsNone" };
	if (onCount === 0) return { key: "composerBar.accountsOff" };
	return {
		key: "composerBar.accountsOn",
		params: { on: onCount, total: totalCount },
	};
}

// ── The "+" menu ─────────────────────────────────────────────────────
//
// One menu holds everything the composer can do, in the order the board
// draws it: the actions this message can take, then the switches, then the
// two settings that are about the conversation rather than the message. The
// Thinking switch comes on by default for supported models. The
// row list is built here so the markup and the keyboard navigation are driven
// by the same array — a menu whose arrow keys walk a different list than the
// one on screen is the classic way this breaks.
//
// Accounts are NOT in here. The plug on the bar opens the per-account
// popover, and a second copy of the same switches behind the plus was two
// places to read the same state — so the menu no longer has an accounts
// section at all.

export type ComposerMenuRowKind =
	/** Does something and closes the menu (Attach file). */
	| "action"
	/** Opens a picker of its own (Skills, Atlas report, Model, Style). */
	| "nav"
	/** Flips in place; the menu stays open (Thinking). */
	| "switch";

/** The three headings the menu draws, in the order it draws them. */
const COMPOSER_MENU_SECTIONS = ["message", "switches", "conversation"] as const;

export type ComposerMenuSectionId = (typeof COMPOSER_MENU_SECTIONS)[number];

export interface ComposerMenuRow {
	id: string;
	kind: ComposerMenuRowKind;
	/** Rows sharing a section are drawn under one heading. */
	section: ComposerMenuSectionId;
	/** A row that is visible but cannot be chosen (Atlas or Thinking when unavailable). */
	disabled?: boolean;
}

export interface ComposerMenuInput {
	canAttach: boolean;
	skillsEnabled: boolean;
	atlasVisible: boolean;
	atlasAvailable: boolean;
	thinkingAvailable: boolean;
	personalityCount: number;
}

/** Rows in visual and keyboard order. Disabled rows may explain why. */
export function buildComposerMenuRows(
	input: ComposerMenuInput,
): ComposerMenuRow[] {
	const rows: ComposerMenuRow[] = [];

	rows.push({ id: "attach", kind: "action", section: "message" });
	rows.push({ id: "library", kind: "action", section: "message" });
	if (input.skillsEnabled) {
		rows.push({ id: "skills", kind: "nav", section: "message" });
	}
	if (input.atlasVisible) {
		rows.push({
			id: "atlas",
			kind: "nav",
			section: "message",
			disabled: !input.atlasAvailable,
		});
	}

	// No web-search switch. It was the row people read as "the web is off
	// unless I turn it on", which is not what it did: grounding happens on
	// its own, and this only forced it. The force is still reachable — the
	// `/web` command sets it, and the chip above the composer shows and
	// clears it — so the capability survives without a switch that
	// misdescribed the default.
	//
	// No incognito switch either, any more. Incognito redesign (one-way):
	// the toggle lived here and in the face's popover, both of which implied
	// a chat could be walked back out of incognito once it was in. It
	// cannot — the flag is armed once, on the landing page, before a
	// conversation exists, and stays for that conversation's whole life. The
	// only place left to arm it is the landing page's mask button; this menu
	// no longer mentions it at all.
	rows.push({
		id: "thinking",
		kind: "switch",
		section: "switches",
		disabled: !input.thinkingAvailable,
	});

	rows.push({ id: "model", kind: "nav", section: "conversation" });
	if (input.personalityCount > 0) {
		rows.push({ id: "style", kind: "nav", section: "conversation" });
	}

	return rows;
}

/** A heading and the rows drawn under it. */
export interface ComposerMenuSection {
	section: ComposerMenuSectionId;
	/** Each row with its index in the flat list the arrow keys walk. */
	entries: { row: ComposerMenuRow; index: number }[];
}

/**
 * The menu, grouped into the sections it draws.
 *
 * Replaces the old "is this row the first of its section" test, which could
 * only put a heading on a row that exists. A heading with nothing under it is
 * a heading about nothing, so an empty section is dropped — every one of them
 * now, since the accounts section (the one that used to survive empty, to
 * keep its "Manage connections" link reachable) is gone.
 *
 * The indices are the ones from the flat list, so the roving focus still
 * walks one array.
 */
export function groupComposerMenuRows(
	rows: readonly ComposerMenuRow[],
): ComposerMenuSection[] {
	return COMPOSER_MENU_SECTIONS.map((section) => ({
		section,
		entries: rows
			.map((row, index) => ({ row, index }))
			.filter((entry) => entry.row.section === section),
	})).filter((group) => group.entries.length > 0);
}

/**
 * Where the arrow keys move focus.
 *
 * Returns the next index, or `null` when the key is not one this menu owns —
 * so the caller knows whether to swallow the event. Wraps at both ends
 * (a menu with a dead end at the bottom makes you travel the whole list to
 * reach the row above the one you are on), and skips disabled rows so Atlas
 * cannot swallow focus while it is unconfigured.
 */
export function nextMenuIndex(
	rows: readonly { disabled?: boolean; section?: ComposerMenuSectionId }[],
	current: number,
	key: string,
	twoColumns = false,
): number | null {
	if (twoColumns && (key === "ArrowLeft" || key === "ArrowRight")) {
		const row = rows[current];
		if (row?.section !== "message") return null;
		const first = rows.findIndex((entry) => entry.section === "message");
		const isLeft = (current - first) % 2 === 0;
		const next = current + (isLeft ? 1 : -1);
		return isLeft === (key === "ArrowRight") &&
			rows[next]?.section === "message" &&
			!rows[next].disabled
			? next
			: null;
	}
	const selectable = rows
		.map((row, index) => ({ row, index }))
		.filter((entry) => !entry.row.disabled)
		.map((entry) => entry.index);
	if (selectable.length === 0) return null;

	if (key === "Home") return selectable[0];
	if (key === "End") return selectable[selectable.length - 1];

	const step = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
	if (step === 0) return null;

	// Where we are in the *selectable* list, or just before its start so that
	// a first ArrowDown lands on the first row.
	const position = selectable.indexOf(current);
	if (position === -1) {
		return step === 1 ? selectable[0] : selectable[selectable.length - 1];
	}

	const next = (position + step + selectable.length) % selectable.length;
	return selectable[next];
}

// ── Show me ──────────────────────────────────────────────────────────
//
/** The controls Show me can ring that live inside the "+" menu. */
export const COMPOSER_MENU_SPOTLIGHTS = [
	"composer.thinking",
	"composer.model",
	"composer.library",
	"composer.atlas",
] as const satisfies readonly SpotlightId[];

/** Whether a Show me for this control needs the "+" menu open. */
export function opensComposerMenu(spotlight: SpotlightId | null): boolean {
	return (
		spotlight !== null &&
		(COMPOSER_MENU_SPOTLIGHTS as readonly SpotlightId[]).includes(spotlight)
	);
}
