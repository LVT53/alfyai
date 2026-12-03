// @vitest-environment jsdom
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { at, makeMoment, makeStep } from "./__fixtures__/moments";
import { latestMomentPhrase, momentPhraseKey } from "./moment-phrase";
import {
	clockTime,
	dayLabel,
	entryA11yName,
	entryDetail,
	entryHeadline,
	entryTimeLabel,
	statusLabel,
	type TextContext,
	whenLabel,
} from "./moment-text";
import { momentEntry, stepEntry } from "./rail-model";

const now = new Date("2026-10-11T12:00:00Z").getTime();

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(now);
});

afterEach(() => {
	vi.useRealTimers();
	uiLanguage.set("en");
});

describe("momentPhraseKey (the header's short headline of the latest moment)", () => {
	it("names who did what, from the author and the kind", () => {
		const cases: Array<[Parameters<typeof momentPhraseKey>, string]> = [
			[["document", "user", "user_edit"], "youEdited"],
			[["document", "user", "tick"], "youEdited"],
			[["document", "alfy", "alfy_edit"], "alfyChanged"],
			[["document", "alfy", "alfy_reply_edit"], "alfyChanged"],
			[["document", "alfy", "alfy_turn"], "alfyChanged"],
			[["document", "alfy", "first_draft"], "alfyWrote"],
			[["document", "user", "kept_from_chat"], "alfyWrote"],
			[["document", "alfy", "made_again"], "alfyWrote"],
			[["canvas", "alfy", "first_draft"], "alfyBuilt"],
			[["canvas", "alfy", "made_again"], "alfyBuilt"],
			[["app", "alfy", "app_made"], "alfyBuilt"],
			[["app", "alfy", "app_rebuilt"], "alfyRebuilt"],
			[["document", "user", "restore"], "youRestored"],
			[["document", "user", "undo_alfy_change"], "youUndid"],
			[["document", "user", "redo_alfy_change"], "youBroughtBack"],
			[["document", "user", "saved_as_copy"], "youEdited"],
			[["document", "user", "undo_restore"], "youEdited"],
		];
		for (const [args, expected] of cases) {
			expect(momentPhraseKey(...args), JSON.stringify(args)).toBe(
				`artifacts.history.phrase.${expected}`,
			);
		}
	});

	it("falls back on the author when the kind is not known yet (an item freshly opened from an older server), and on plain 'edited' when neither is", () => {
		expect(momentPhraseKey("document", "alfy", null)).toBe(
			"artifacts.history.phrase.alfyChanged",
		);
		expect(momentPhraseKey("document", "user", null)).toBe(
			"artifacts.history.phrase.youEdited",
		);
		expect(momentPhraseKey("document", null, null)).toBe(
			"artifacts.history.phrase.edited",
		);
	});
});

describe("latestMomentPhrase", () => {
	it("is the headline and the time the surfaces share, with an accessible name that is one sentence", () => {
		const phrase = latestMomentPhrase(
			"document",
			{ author: "alfy", kind: "alfy_edit", at: now - 12 * 60_000 },
			get(t),
		);
		expect(phrase).toEqual({
			headline: "Changed by Alfy",
			when: "12 min ago",
			text: "Changed by Alfy · 12 min ago",
			a11y: "History. Last change: changed by Alfy 12 min ago",
		});
	});

	it("speaks Hungarian in the second person, with the Hungarian time", () => {
		uiLanguage.set("hu");
		const phrase = latestMomentPhrase(
			"document",
			{ author: "user", kind: "restore", at: now - 5 * 60_000 },
			get(t),
		);
		expect(phrase).toEqual({
			headline: "Visszaállítottad",
			when: "5 perce",
			text: "Visszaállítottad · 5 perce",
			a11y: "Előzmények. Utolsó változás: visszaállítottad 5 perce",
		});
	});

	it("says just the headline when nothing says when", () => {
		expect(
			latestMomentPhrase(
				"app",
				{ author: "alfy", kind: "app_made", at: null },
				get(t),
			)?.text,
		).toBe("Built by Alfy");
	});

	it("is null when there is no moment at all (nothing has been heard about the item)", () => {
		expect(latestMomentPhrase("document", null, get(t))).toBeNull();
	});
});

// ---- the rail's words (versioning.md §3.2, §5.3, §8) ------------------------

// Sunday 11 October 2026, 12:00 local: "today" is the 11th, "yesterday" the 10th.
const NOW = at(2026, 10, 11, 12, 0);

function ctx(lang: "en" | "hu" = "en"): TextContext {
	uiLanguage.set(lang);
	return { t: get(t), lang, now: NOW };
}

describe("entryHeadline: who did what, in the reader's language", () => {
	const entry = (overrides: Parameters<typeof makeMoment>[0]) =>
		momentEntry(makeMoment(overrides));

	it("tells each kind in English", () => {
		const c = ctx();
		const cases: Array<[Parameters<typeof makeMoment>[0], string]> = [
			[
				{ versionNumber: 1, kind: "first_draft", author: "alfy" },
				"Alfy wrote the first draft",
			],
			[
				{
					versionNumber: 1,
					kind: "app_made",
					author: "alfy",
					text: "A tip calculator",
				},
				"Alfy built the app",
			],
			[
				{ versionNumber: 1, kind: "kept_from_chat" },
				"You kept Alfy's reply as a document",
			],
			[
				{ versionNumber: 1, kind: "saved_as_copy" },
				"You saved it as a new document",
			],
			[
				{ versionNumber: 2, kind: "made_again", author: "alfy" },
				"Alfy made it again",
			],
			[{ versionNumber: 2, kind: "user_edit" }, "You edited"],
			[
				{
					versionNumber: 2,
					kind: "tick",
					tick: { text: "Renew passport", checked: true },
				},
				"You ticked “Renew passport”",
			],
			[
				{
					versionNumber: 2,
					kind: "tick",
					tick: { text: "Renew passport", checked: false },
				},
				"You unticked “Renew passport”",
			],
			[
				{
					versionNumber: 3,
					kind: "alfy_edit",
					author: "alfy",
					text: "Moved the museum to Thursday",
				},
				"Alfy changed it",
			],
			[
				{ versionNumber: 3, kind: "alfy_edit", author: "alfy", text: null },
				"Alfy changed it",
			],
			[
				{ versionNumber: 3, kind: "alfy_reply_edit", author: "alfy" },
				"Alfy changed it",
			],
			[
				{
					versionNumber: 3,
					kind: "app_rebuilt",
					author: "alfy",
					text: "make it blue",
				},
				"Alfy rebuilt the app: “make it blue”",
			],
			[{ versionNumber: 5, kind: "redo_alfy_change" }, "You brought it back"],
			[{ versionNumber: 6, kind: "undo_restore" }, "You undid the restore"],
		];
		for (const [overrides, expected] of cases) {
			expect(entryHeadline(entry(overrides), c), expected).toBe(expected);
		}
	});

	it("a board's first version and edits say board, not text", () => {
		const c = ctx();
		expect(
			entryHeadline(
				entry({ versionNumber: 1, kind: "first_draft", author: "alfy" }),
				c,
				"canvas",
			),
		).toBe("Alfy made the board");
		expect(
			entryHeadline(
				entry({ versionNumber: 2, kind: "user_edit" }),
				c,
				"canvas",
			),
		).toBe("You changed the board");
	});

	it("an Undo says which change when it is not folded onto it, and is short when it is", () => {
		const c = ctx();
		const loose = entry({
			versionNumber: 6,
			kind: "undo_alfy_change",
			target: {
				versionId: "v4",
				versionNumber: 4,
				at: NOW,
				text: "Rainy-day plan",
			},
		});
		expect(entryHeadline(loose, c)).toBe(
			"You undid Alfy's change “Rainy-day plan”",
		);
		expect(
			entryHeadline(
				entry({ versionNumber: 6, kind: "undo_alfy_change", target: null }),
				c,
			),
		).toBe("You undid Alfy's change");
		const folded = stepEntry(
			makeMoment({ versionNumber: 4, fold: "undone" }),
			makeStep({ versionNumber: 5, kind: "undo_alfy_change" }),
		);
		expect(entryHeadline(folded, c)).toBe("You undid it");
	});

	it("a restore names the version it brought back by day and time, or by its name", () => {
		const c = ctx();
		const restore = (
			restoredFrom: ReturnType<typeof makeMoment>["restoredFrom"],
			label?: string,
		) =>
			entry({
				versionNumber: 7,
				kind: "restore",
				restoredFrom,
				...(label ? { label } : {}),
			});
		expect(
			entryHeadline(
				restore({
					versionId: "v2",
					versionNumber: 2,
					at: at(2026, 10, 10, 10, 9),
				}),
				c,
			),
		).toBe("You restored yesterday 10:09");
		expect(entryHeadline(restore(null), c)).toBe(
			"You restored an earlier version",
		);
	});

	it("one turn of Alfy's edits counts them", () => {
		const turn = entry({
			versionNumber: 9,
			kind: "alfy_turn",
			author: "alfy",
			fold: "alfy_turn",
			steps: [
				makeStep({ versionNumber: 7, kind: "alfy_edit", author: "alfy" }),
				makeStep({ versionNumber: 8, kind: "alfy_edit", author: "alfy" }),
				makeStep({ versionNumber: 9, kind: "alfy_edit", author: "alfy" }),
			],
		});
		expect(entryHeadline(turn, ctx())).toBe("Alfy made 3 changes");
	});

	it("is Hungarian, second person informal, with no English left in it (T8)", () => {
		const c = ctx("hu");
		expect(
			entryHeadline(
				entry({ versionNumber: 1, kind: "first_draft", author: "alfy" }),
				c,
			),
		).toBe("Alfy megírta az első vázlatot");
		expect(entryHeadline(entry({ versionNumber: 2 }), c)).toBe(
			"Szerkesztetted",
		);
		expect(
			entryHeadline(
				entry({ versionNumber: 3, kind: "alfy_reply_edit", author: "alfy" }),
				c,
			),
		).toBe("Alfy módosította");
		expect(
			entryHeadline(
				entry({
					versionNumber: 3,
					kind: "app_rebuilt",
					author: "alfy",
					text: "kék legyen",
				}),
				c,
			),
		).toBe("Alfy újraépítette: „kék legyen”");
		expect(
			entryHeadline(entry({ versionNumber: 1, kind: "kept_from_chat" }), c),
		).toBe("Megtartottad Alfy válaszát dokumentumként");
		expect(
			entryHeadline(
				entry({
					versionNumber: 3,
					kind: "alfy_edit",
					author: "alfy",
					text: null,
				}),
				c,
			),
		).toBe("Alfy módosította");
		expect(
			entryHeadline(
				entry({
					versionNumber: 7,
					kind: "restore",
					restoredFrom: {
						versionId: "v2",
						versionNumber: 2,
						at: at(2026, 10, 10, 10, 9),
					},
				}),
				c,
			),
		).toBe("Visszaállítottad: tegnap 10:09");
	});
});

describe("entryDetail: what changed, as a noun phrase that serves both authors", () => {
	const doc = (
		overrides: Partial<{
			changed: { count: number; first: string | null };
			added: { count: number; first: string | null };
			removed: { count: number; first: string | null };
			tab: string | null;
		}>,
	) =>
		momentEntry(
			makeMoment({
				versionNumber: 3,
				detail: {
					type: "document",
					changed: { count: 0, first: null },
					added: { count: 0, first: null },
					removed: { count: 0, first: null },
					tab: null,
					...overrides,
				},
			}),
		);

	it("names the first block changed and counts the rest", () => {
		const c = ctx();
		expect(
			entryDetail(doc({ changed: { count: 1, first: "Saturday" } }), c),
		).toBe("Changed “Saturday”");
		expect(
			entryDetail(doc({ changed: { count: 3, first: "Saturday" } }), c),
		).toBe("Changed “Saturday” and 2 more");
		expect(
			entryDetail(doc({ added: { count: 1, first: "Museum tickets" } }), c),
		).toBe("New: “Museum tickets”");
		expect(entryDetail(doc({ removed: { count: 1, first: "Old" } }), c)).toBe(
			"Removed: 1 paragraph",
		);
		expect(entryDetail(doc({ removed: { count: 2, first: "Old" } }), c)).toBe(
			"Removed: 2 paragraphs",
		);
	});

	it("joins what happened, adds the tab when it is not the first, and falls back to counts for blocks with no words", () => {
		const c = ctx();
		expect(
			entryDetail(
				doc({
					changed: { count: 1, first: "Saturday" },
					added: { count: 1, first: "Rain plan" },
					tab: "Budget",
				}),
				c,
			),
		).toBe("Changed “Saturday” · New: “Rain plan” · in Budget");
		expect(entryDetail(doc({ changed: { count: 2, first: null } }), c)).toBe(
			"Changed 2 paragraphs",
		);
	});

	it("is Hungarian", () => {
		const c = ctx("hu");
		expect(
			entryDetail(doc({ changed: { count: 3, first: "Szombat" } }), c),
		).toBe("Módosult: „Szombat” és még 2");
		expect(
			entryDetail(
				doc({ removed: { count: 1, first: "x" }, tab: "Költségvetés" }),
				c,
			),
		).toBe("Törölve: 1 bekezdés · lap: Költségvetés");
	});

	it("says lines for an App, a large change as large, and nothing when nothing changed", () => {
		const c = ctx();
		expect(
			entryDetail(
				momentEntry(
					makeMoment({
						versionNumber: 2,
						detail: { type: "app", linesAdded: 30, linesRemoved: 12 },
					}),
				),
				c,
			),
		).toBe("42 lines changed");
		expect(
			entryDetail(
				momentEntry(
					makeMoment({ versionNumber: 2, detail: { type: "large" } }),
				),
				c,
			),
		).toBe("Large change");
		expect(
			entryDetail(
				momentEntry(makeMoment({ versionNumber: 2, detail: { type: "none" } })),
				c,
			),
		).toBeNull();
	});

	it("announces the board count, Alfy's summary, and each detail without review status", () => {
		const entry = momentEntry(
			makeMoment({
				versionNumber: 2,
				kind: "alfy_edit",
				author: "alfy",
				text: "Planned Sunday",
				status: "waiting",
				detail: {
					type: "canvas",
					blocksTouched: 2,
					blocksMoved: 1,
					blocksReparented: 0,
					blocksAdded: { count: 0, first: null },
					blocksChanged: { count: 2, first: "Museum" },
					blocksRemoved: { count: 0, first: null },
					arrowsAdded: 0,
					arrowsChanged: 0,
					arrowsRemoved: 0,
				},
			}),
		);
		expect(entryHeadline(entry, ctx(), "canvas")).toBe("Alfy changed 2 blocks");
		expect(entryDetail(entry, ctx(), "canvas")).toBe("2 changed · 1 moved");
		expect(entryA11yName(entry, ctx(), "canvas")).toContain(
			"Planned Sunday. 2 changed · 1 moved.",
		);
		expect(entryA11yName(entry, ctx(), "canvas")).not.toContain(
			"Waiting for you",
		);
	});

	it("counts what a board's change touched", () => {
		const c = ctx();
		expect(
			entryDetail(
				momentEntry(
					makeMoment({
						versionNumber: 2,
						detail: {
							type: "canvas",
							blocksAdded: { count: 1, first: "Rain" },
							blocksChanged: { count: 0, first: null },
							blocksRemoved: { count: 0, first: null },
							blocksMoved: 3,
							blocksTouched: 4,
							blocksReparented: 0,
							arrowsAdded: 0,
							arrowsChanged: 0,
							arrowsRemoved: 0,
						},
					}),
				),
				c,
				"canvas",
			),
		).toBe("1 added, 3 moved");
	});
});

// RV-V M-12: three lines of the Hungarian read like a translation. The one that
// lists what to expect had a possessive that did not agree with its two owners, the
// one for a too-large version split a thought in two with a semicolon and a verb in
// the wrong place, and the help was a legend of nouns where the English has sentences.
describe("History's Hungarian lines that read as sentences", () => {
	const hu = (key: string, params?: Record<string, string>) => {
		uiLanguage.set("hu");
		return get(t)(key as never, params as never);
	};

	it("says what an empty history will hold without an owner it cannot agree with", () => {
		expect(hu("artifacts.history.oneVersion")).toBe(
			"Itt jelenik meg minden későbbi módosítás, akár te végzed, akár Alfy.",
		);
	});

	it("says a version too large to compare can still be restored", () => {
		expect(hu("artifacts.history.tooLarge")).toBe(
			"Túl nagy az összehasonlításhoz, de még visszaállíthatod",
		);
	});

	it("explains Undo and Restore in sentences, naming the buttons as they are labelled", () => {
		const help = hu("artifacts.history.help", { keys: "Ctrl+Z" });
		expect(help).toBe(
			"Ctrl+Z: visszavonja a saját legutóbbi lépéseidet. Alfy módosításánál a Visszavonom csak azt az egy módosítást vonja vissza. A Visszaállítás egy teljes korábbi változatot hoz vissza.",
		);
		// Its names are the pill's and the toolbar's own words.
		expect(hu("artifacts.document.change.undo")).toBe("Visszavonom");
		expect(hu("artifacts.history.restore")).toBe("Visszaállítás");
	});
});

describe("times and day groups", () => {
	it("writes the clock the way a person reads it, in both languages", () => {
		expect(clockTime(at(2026, 10, 11, 9, 5), "en")).toBe("09:05");
		expect(clockTime(at(2026, 10, 11, 21, 40), "hu")).toBe("21:40");
	});

	it("says relative time under an hour and the clock after it", () => {
		const c = ctx();
		expect(entryTimeLabel(NOW - 5_000, c)).toBe("just now");
		expect(entryTimeLabel(NOW - 12 * 60_000, c)).toBe("12 min ago");
		expect(entryTimeLabel(at(2026, 10, 11, 10, 9), c)).toBe("10:09");
		expect(entryTimeLabel(at(2026, 10, 10, 18, 40), c)).toBe("18:40");
		expect(entryTimeLabel(NOW - 12 * 60_000, ctx("hu"))).toBe("12 perce");
	});

	// RV-V M-1: the rail's clock ticks every 30 seconds, so a moment that landed since
	// the last tick is a little AHEAD of it. It read as a clock time ("22:13") next to
	// older rows saying "just now": one way of telling time in the rail.
	it("reads a moment that landed after the clock last ticked as just now", () => {
		const c = ctx();
		expect(entryTimeLabel(NOW + 1_000, c)).toBe("just now");
		expect(entryTimeLabel(NOW + 29_000, c)).toBe("just now");
		expect(entryTimeLabel(NOW + 59_000, c)).toBe("just now");
		expect(entryTimeLabel(NOW + 59_000, ctx("hu"))).toBe("épp most");
		// Further ahead than any tick (a clock that is wrong) is not "just now".
		expect(entryTimeLabel(NOW + 10 * 60_000, c)).toBe(
			clockTime(NOW + 10 * 60_000, "en"),
		);
	});

	it("names the day groups Today, Yesterday, then the weekday and date in the reader's locale", () => {
		expect(dayLabel(at(2026, 10, 11, 8, 0), ctx())).toBe("Today");
		expect(dayLabel(at(2026, 10, 10, 8, 0), ctx())).toBe("Yesterday");
		expect(dayLabel(at(2026, 10, 7, 8, 0), ctx())).toBe("Wednesday 7 October");
		expect(dayLabel(at(2026, 10, 11, 8, 0), ctx("hu"))).toBe("Ma");
		expect(dayLabel(at(2026, 10, 10, 8, 0), ctx("hu"))).toBe("Tegnap");
		expect(dayLabel(at(2026, 10, 7, 8, 0), ctx("hu"))).toBe(
			"október 7., szerda",
		);
	});

	it("writes a moment's day and time inside a sentence: today, yesterday, the weekday, then the date", () => {
		expect(whenLabel(at(2026, 10, 11, 10, 20), ctx())).toBe("today 10:20");
		expect(whenLabel(at(2026, 10, 10, 10, 9), ctx())).toBe("yesterday 10:09");
		expect(whenLabel(at(2026, 10, 7, 10, 9), ctx())).toBe("Wednesday 10:09");
		expect(whenLabel(at(2026, 8, 20, 10, 9), ctx())).toBe("20 Aug, 10:09");
		expect(whenLabel(at(2026, 10, 7, 10, 9), ctx("hu"))).toBe("szerda 10:09");
		expect(whenLabel(at(2026, 10, 11, 10, 20), ctx("hu"))).toBe("ma 10:20");
	});
});

describe("statusLabel and the option's accessible name", () => {
	it("says each review status in words", () => {
		const c = ctx();
		expect(statusLabel("waiting", c.t)).toBe("Waiting for you");
		expect(statusLabel("kept", c.t)).toBe("Kept");
		expect(statusLabel("undone", c.t)).toBe("Undone");
		expect(statusLabel("partly_kept", c.t)).toBe("Partly kept");
		expect(statusLabel("waiting", ctx("hu").t)).toBe("Rád vár");
	});

	it("reads an option as one sentence: day and time, headline, what changed, status", () => {
		const c = ctx();
		const entry = momentEntry(
			makeMoment({
				versionNumber: 4,
				kind: "alfy_edit",
				author: "alfy",
				text: "Rainy-day plan",
				at: at(2026, 10, 10, 10, 12),
				status: "undone",
				detail: {
					type: "document",
					changed: { count: 0, first: null },
					added: { count: 1, first: "Rain" },
					removed: { count: 0, first: null },
					tab: null,
				},
			}),
		);
		expect(entryA11yName(entry, c)).toBe(
			"Yesterday 10:12, Alfy changed 1 part. Rainy-day plan.",
		);
	});

	it("says where a version was restored from and what it equals, so a screen reader hears what the row shows", () => {
		const c = ctx();
		const source = momentEntry(
			makeMoment({
				versionNumber: 1,
				kind: "first_draft",
				author: "alfy",
				at: at(2026, 10, 10, 10, 0),
				restoredHere: [
					{ versionId: "v5", versionNumber: 5, at: at(2026, 10, 11, 10, 20) },
				],
				sameAs: {
					versionId: "v3",
					versionNumber: 3,
					at: at(2026, 10, 10, 18, 5),
				},
			}),
		);
		expect(entryA11yName(source, c)).toBe(
			"Yesterday 10:00, Alfy wrote the first draft. Same as yesterday 18:05. Restored from here · today 10:20.",
		);
	});

	it("includes the reader's name for the version and where it stands now", () => {
		const c = ctx();
		const named = momentEntry(
			makeMoment({
				versionNumber: 3,
				label: "Before the client call",
				at: at(2026, 10, 11, 9, 30),
				isNewest: true,
				containsNewest: true,
			}),
		);
		expect(entryA11yName(named, c)).toBe(
			"Before the client call. Today 09:30, You edited. Now.",
		);
	});
});

describe("an Image's moments", () => {
	const entry = (overrides: Parameters<typeof makeMoment>[0]) =>
		momentEntry(makeMoment(overrides));

	it("words the photo and the picked take in both languages", () => {
		const photo = entry({ versionNumber: 1, kind: "user_photo" });
		const take = entry({ versionNumber: 3, kind: "picked_take" });
		expect(entryHeadline(photo, ctx("en"))).toBe("Your photo");
		expect(entryHeadline(take, ctx("en"))).toBe("You picked another take");
		expect(entryHeadline(photo, ctx("hu"))).toBe("A fot\u00f3d");
		expect(entryHeadline(take, ctx("hu"))).toBe(
			"M\u00e1sik v\u00e1ltozatot v\u00e1lasztott\u00e1l",
		);
	});

	it("says how many pictures went into a version, and nothing for one", () => {
		const from = (sourceCount: number) =>
			entry({
				versionNumber: 2,
				detail: { type: "image", fileId: "f1", sourceCount },
			});
		expect(entryDetail(from(3), ctx("en"))).toBe("from 3 pictures");
		expect(entryDetail(from(3), ctx("hu"))).toBe("3 k\u00e9pb\u0151l");
		expect(entryDetail(from(1), ctx("en"))).toBeNull();
		expect(entryDetail(from(0), ctx("en"))).toBeNull();
	});
});

describe("an Image's own words (plan 2b T4)", () => {
	const entry = (overrides: Parameters<typeof makeMoment>[0]) =>
		momentEntry(makeMoment(overrides));

	it("says Alfy made the picture, never that it wrote a draft", () => {
		const first = entry({
			versionNumber: 1,
			kind: "first_draft",
			author: "alfy",
		});
		expect(entryHeadline(first, ctx("en"), "image")).toBe(
			"Alfy made the picture",
		);
		expect(entryHeadline(first, ctx("hu"), "image")).toBe(
			"Alfy elkészítette a képet",
		);
		// The Document keeps its own words.
		expect(entryHeadline(first, ctx("en"), "document")).toBe(
			"Alfy wrote the first draft",
		);
	});

	it("says Alfy changed the picture when its change has no words of its own", () => {
		const change = entry({
			versionNumber: 2,
			kind: "alfy_edit",
			author: "alfy",
		});
		expect(entryHeadline(change, ctx("en"), "image")).toBe(
			"Alfy changed the picture",
		);
		expect(entryHeadline(change, ctx("hu"), "image")).toBe(
			"Alfy módosította a képet",
		);
	});

	it("keeps the photo the person brought as their photo, in the rail and the strip", () => {
		const photo = entry({ versionNumber: 1, kind: "user_photo" });
		expect(entryHeadline(photo, ctx("en"), "image")).toBe("Your photo");
		expect(entryHeadline(photo, ctx("hu"), "image")).toBe("A fotód");
	});

	it("gives the header's phrase the picture's own words", () => {
		expect(momentPhraseKey("image", "alfy", "first_draft")).toBe(
			"artifacts.history.phrase.alfyMade",
		);
		expect(momentPhraseKey("image", "user", "user_photo")).toBe(
			"artifacts.history.phrase.yourPhoto",
		);
		expect(momentPhraseKey("image", "user", "picked_take")).toBe(
			"artifacts.history.phrase.youPicked",
		);
	});
});
