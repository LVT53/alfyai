import type { Page, Route } from "@playwright/test";
import type {
	MemoryDetail,
	MemoryOverview,
	MemoryPage,
	MemorySubjectIndex,
	MemorySubjectPage,
} from "../../src/lib/memory-types";
import { lastMentionedWords, mentionedAt } from "./memory-subjects-dates";

const scope = { kind: "personal" } as const;
const ref = (rowId: string) => ({ scope, generation: "g1", rowId });
const index: MemorySubjectIndex = {
	authority: "hindsight",
	scope,
	generation: "g1",
	status: "ready",
	subjects: [
		{
			subject: "about_you",
			count: 3,
			preview: "Speaks Hungarian, English and some Portuguese.",
			active: false,
			earlierCount: 0,
			earlierPreview: [],
		},
		{
			subject: "home_family",
			count: 1,
			preview: "Studies in Lisbon; spends holidays with her parents in Graz.",
			active: false,
			earlierCount: 0,
			earlierPreview: [],
		},
		{
			subject: "work_study",
			count: 2,
			preview: "Third-year architecture student at the University of Lisbon.",
			active: false,
			earlierCount: 2,
			earlierPreview: ["An exam on 12 November", "A group project that ended"],
		},
		{
			subject: "projects",
			count: 2,
			preview: "Building a memory app for her family.",
			active: true,
			earlierCount: 0,
			earlierPreview: [],
		},
		{
			subject: "interests",
			count: 1,
			preview: "Plays a board game with friends on Fridays.",
			active: false,
			earlierCount: 0,
			earlierPreview: [],
		},
	],
	earlier: {
		count: 5,
		preview: ["A flu", "A toothache", "An exam on 12 November"],
	},
	currentCount: 9,
};
const degree = {
	ref: ref("degree"),
	text: "Third-year architecture student at the University of Lisbon.",
	subject: "work_study" as const,
	kind: "lasting" as const,
	timeState: "current" as const,
	// Dated from today, and its words computed (memory-subjects-dates.ts): the
	// page adds the year to a date outside this one, so no fixed day stays right.
	lastMentionedAt: mentionedAt(),
	quietWeeks: null,
	earlierStates: [
		{ text: "Lived in Budapest", saidAt: "2025-03-14T09:30:00.000Z" },
	],
};
const thesis = {
	ref: ref("thesis"),
	text: "Writing a thesis on timber housing, due June 2027.",
	subject: "work_study" as const,
	kind: "ongoing" as const,
	timeState: "quiet" as const,
	lastMentionedAt: "2026-10-20T12:00:00.000Z",
	quietWeeks: 4,
	earlierStates: [],
};
const exam = {
	ref: ref("exam"),
	text: "An exam on 12 November.",
	subject: "work_study" as const,
	kind: "temporary" as const,
	timeState: "earlier" as const,
	lastMentionedAt: "2026-10-01T12:00:00.000Z",
	quietWeeks: null,
	earlierStates: [],
};
function subjectPage(
	subject: MemorySubjectPage["subject"],
	state: MemorySubjectPage["state"],
	entries: MemorySubjectPage["entries"],
): MemorySubjectPage {
	return {
		scope,
		generation: "g1",
		subject,
		state,
		entries,
		total: entries.length,
		nextCursor: null,
	};
}
const list: MemoryPage = {
	authority: "hindsight",
	scope,
	generation: "g1",
	rows: [
		{
			ref: degree.ref,
			text: degree.text,
			updatedAt: degree.lastMentionedAt,
			sourceCount: 1,
		},
	],
	nextCursor: null,
	total: 1,
	status: "ready",
};
const detail: MemoryDetail = {
	row: list.rows[0],
	sources: [],
	versions: [],
	canEdit: true,
	canRemove: true,
};
const OVERVIEW_TEXT =
	"Maya is a third-year architecture student in Lisbon who speaks Hungarian, English and some Portuguese, and is building a memory app for her family.";

const WORDS = {
	en: {
		subjects: ["About you", "Home and family", "Work and study", "Projects"],
		active: "active",
		earlier: "Earlier · 5",
		overview: "Overview of you",
		hint: "Written when you open it",
		search: "Search Memory",
		pane: "Work and study",
		lastMentioned: lastMentionedWords("en"),
		earlierState: "Earlier: Lived in Budapest · as of March 2025",
		quiet: "quiet 4 weeks",
		fold: "Earlier in Work and study · 2",
		back: "Memory",
		writing: "Writing your overview…",
		writingFrom: "From your 9 current entries.",
		written:
			"Written just now from your 9 current entries. It is written again whenever your Memory changes, and it is never sent to chats.",
		rewrite: "Rewrite",
		done: "Done",
	},
	hu: {
		subjects: ["Rólad", "Otthon és család", "Munka és tanulás", "Projektek"],
		active: "aktív",
		earlier: "Korábbiak · 5",
		overview: "Áttekintés rólad",
		hint: "Megnyitáskor készül",
		search: "Keresés a Memóriában",
		pane: "Munka és tanulás",
		lastMentioned: lastMentionedWords("hu"),
		earlierState: "Korábban: Lived in Budapest · 2025. március idején",
		quiet: "4 hete csendes",
		fold: "Korábbiak: Munka és tanulás · 2",
		back: "Memória",
		writing: "Készül az áttekintésed…",
		writingFrom: "9 aktuális bejegyzésedből.",
		written:
			"Most készült 9 aktuális bejegyzésedből. Ha változik a Memóriád, újra elkészül, és sosem kerül a beszélgetésekbe.",
		rewrite: "Újraírás",
		done: "Kész",
	},
} as const;

/** Serves the page's reads; the Overview's write waits until `release` is called. */
async function stub(page: Page, served: MemorySubjectIndex = index) {
	let release: () => void = () => {};
	const released = new Promise<void>((resolve) => {
		release = resolve;
	});
	const overviewWrites: unknown[] = [];
	const at = (path: string) => (url: URL) => url.pathname === path;
	await page.route(at("/api/knowledge/memory"), (route) =>
		route.fulfill({ json: list }),
	);
	await page.route(at("/api/knowledge/memory/degree"), (route) =>
		route.fulfill({ json: detail }),
	);
	await page.route(at("/api/knowledge/memory/subjects"), (route) =>
		route.fulfill({ json: served }),
	);
	await page.route(
		(url) => url.pathname.startsWith("/api/knowledge/memory/subjects/"),
		(route: Route) => {
			const url = new URL(route.request().url());
			const subject = url.pathname.split("/").at(-1);
			const state = url.searchParams.get("state");
			return route.fulfill({
				json:
					subject === "work_study" && state === "current"
						? subjectPage("work_study", "current", [degree, thesis])
						: subject === "work_study"
							? subjectPage("work_study", "earlier", [exam])
							: subjectPage("all", "earlier", [exam]),
			});
		},
	);
	await page.route(
		at("/api/knowledge/memory/scope-overview"),
		async (route) => {
			if (route.request().method() === "GET") {
				const none: MemoryOverview = {
					state: "none",
					currentCount: 9,
					text: null,
					writtenFrom: null,
					writtenAt: null,
				};
				return route.fulfill({ json: none });
			}
			overviewWrites.push(route.request().postDataJSON());
			await released;
			const written: MemoryOverview = {
				state: "written",
				currentCount: 9,
				text: OVERVIEW_TEXT,
				writtenFrom: 9,
				writtenAt: new Date().toISOString(),
			};
			return route.fulfill({ json: written });
		},
	);
	return { release, overviewWrites };
}

export { degree, exam, index, OVERVIEW_TEXT, stub, WORDS };
