// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryPage, MemorySubjectIndex } from "$lib/memory-types";
import { projects } from "$lib/stores/projects";
import { uiLanguage } from "$lib/stores/settings";
import KnowledgeMemoryView from "./KnowledgeMemoryView.svelte";

const api = vi.hoisted(() => ({
	fetchMemoryPage: vi.fn(),
	fetchMemoryQuarantine: vi.fn(),
	saveMemoryQuarantine: vi.fn(),
	fetchMemoryDetail: vi.fn(),
	submitMemoryAction: vi.fn(),
	fetchMemoryOperation: vi.fn(),
	fetchMemoryOperationByRequest: vi.fn(),
	fetchMemorySubjectIndex: vi.fn(),
	fetchMemorySubject: vi.fn(),
	fetchMemoryOverview: vi.fn(),
	writeMemoryOverview: vi.fn(),
}));
vi.mock("$lib/client/api/memory", () => api);
vi.mock("svelte/transition", () => ({
	fade: () => ({ duration: 0 }),
	fly: () => ({ duration: 0 }),
	scale: () => ({ duration: 0 }),
	slide: () => ({ duration: 0 }),
}));

const personal = { kind: "personal" } as const;
type Status = MemoryPage["status"];
function pageOf(status: Status, generation = "g1"): MemoryPage {
	return {
		authority: "hindsight",
		scope: personal,
		generation,
		rows: ["kayak", "oar"].map((rowId) => ({
			ref: { scope: personal, generation, rowId },
			text: `Synthetic ${rowId}`,
			updatedAt: "2026-11-18T09:00:00Z",
			sourceCount: 1,
		})),
		nextCursor: null,
		total: 2,
		status,
	};
}
function indexOf(generation = "g1") {
	return {
		authority: "hindsight",
		scope: personal,
		generation,
		status: "queued",
		subjects: [
			{
				subject: "projects",
				count: 2,
				preview: "Synthetic kayak",
				active: false,
				earlierCount: 0,
				earlierPreview: [],
			},
		],
		earlier: { count: 0, preview: [] },
		currentCount: 2,
	} as unknown as MemorySubjectIndex;
}

let hidden = false;
/** When each read of the list started, in seconds since the first one. */
let reads: number[] = [];
let started = 0;
/** Answers every read of the list from now on. */
function answer(reply: () => MemoryPage | Promise<MemoryPage>) {
	api.fetchMemoryPage.mockImplementation(async () => {
		reads.push((Date.now() - started) / 1000);
		return reply();
	});
}
const pass = (seconds: number) =>
	vi.advanceTimersByTimeAsync(Math.round(seconds * 1000));
async function show(layout: "list" | "subjects" = "list") {
	started = Date.now();
	const view = render(KnowledgeMemoryView, { memoryEnabled: true, layout });
	await pass(0);
	return view;
}
function setHidden(value: boolean) {
	hidden = value;
	document.dispatchEvent(new Event("visibilitychange"));
}
const switcher = () => screen.getByRole<HTMLSelectElement>("combobox");
const updating = () => screen.queryByText(/Updating memories/);

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	uiLanguage.set("en");
	projects.set([{ id: "p1", name: "Boats" }] as never);
	reads = [];
	hidden = false;
	vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
	answer(() => pageOf("queued"));
	api.fetchMemoryQuarantine
		.mockReset()
		.mockResolvedValue({ status: "unavailable", candidates: [] });
	api.fetchMemorySubjectIndex.mockReset().mockResolvedValue(indexOf());
	api.fetchMemorySubject.mockReset();
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	projects.set([]);
});

describe("a background refresh", () => {
	it.each(["list", "subjects"] as const)(
		"never disables, dims or remounts anything, and keeps the focus (%s)",
		async (layout) => {
			await show(layout);
			await fireEvent.change(switcher(), { target: { value: "p1" } });
			await pass(0);
			if (layout === "subjects") {
				await fireEvent.input(screen.getByRole("searchbox"), {
					target: { value: "synthetic" },
				});
				await pass(1);
			}
			const surface = screen.getByTestId(
				layout === "list" ? "memory-list" : "memory-subjects",
			);
			const rowOf = (name: RegExp) => screen.getByRole("button", { name });
			const row = rowOf(/Synthetic oar/);
			const scope = switcher();
			row.focus();
			const enabled = () =>
				[...surface.querySelectorAll("button,select,input")].filter((element) =>
					element.matches(":disabled"),
				);
			expect(enabled()).toEqual([]);

			// The refresh is under way.
			let land: (page: MemoryPage) => void = () => {};
			answer(() => new Promise((resolve) => (land = resolve)));
			const before = reads.length;
			await pass(3);
			expect(reads.length).toBe(before + 1);
			expect(enabled()).toEqual([]);
			expect(surface).not.toHaveAttribute("aria-busy", "true");
			expect(screen.queryByText("Loading memories…")).toBeNull();

			// It lands, with Memory changed under it.
			land(pageOf("queued", "g2"));
			await pass(0);
			expect(rowOf(/Synthetic oar/)).toBe(row);
			expect(row).toHaveFocus();
			expect(switcher()).toBe(scope);
			expect(scope.value).toBe("p1");
			expect(enabled()).toEqual([]);
		},
	);

	it("says nothing when one fails, and tries again", async () => {
		await show();
		answer(() => Promise.reject(new Error("offline")));
		await pass(3);
		expect(reads).toEqual([0, 3]);
		expect(screen.queryByText(/Couldn’t load memories/)).toBeNull();
		expect(screen.getByRole("button", { name: /Synthetic oar/ })).toBeVisible();
		answer(() => pageOf("ready"));
		await pass(6);
		expect(reads).toEqual([0, 3, 9]);
	});

	it("leaves a read the person asked for alone", async () => {
		await show();
		let land: (page: MemoryPage) => void = () => {};
		answer(() => new Promise((resolve) => (land = resolve)));
		await fireEvent.change(switcher(), { target: { value: "p1" } });
		await pass(0);
		window.dispatchEvent(new Event("focus"));
		await pass(20);
		expect(reads).toHaveLength(2);
		land(pageOf("ready"));
		await pass(0);
		expect(screen.getByRole("button", { name: /Synthetic oar/ })).toBeVisible();
	});

	it("reads again after a change that landed during another read, and says so when that fails", async () => {
		api.submitMemoryAction.mockResolvedValue({
			id: "op",
			status: "applied",
			retryable: false,
			errorCode: null,
			exclusionAcknowledged: false,
			cleanupPending: false,
			ref: null,
		});
		await show();
		await fireEvent.click(screen.getByRole("button", { name: "Add memory" }));
		await pass(0);
		let land: (page: MemoryPage) => void = () => {};
		answer(() => new Promise((resolve) => (land = resolve)));
		await pass(3);
		expect(reads).toEqual([0, 3]);
		await fireEvent.input(screen.getByRole("textbox"), {
			target: { value: "Synthetic" },
		});
		await fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
		await pass(0);
		expect(reads).toEqual([0, 3]);
		answer(() => Promise.reject(new Error("offline")));
		land(pageOf("ready"));
		await pass(0);
		expect(reads).toEqual([0, 3, 3]);
		expect(screen.getByText(/Couldn’t load memories/)).toBeVisible();
		expect(screen.getByRole("button", { name: /Synthetic oar/ })).toBeVisible();
	});

	it("keeps an open subject as it is while it is read again, and when that fails", async () => {
		const subjectOf = (generation: string, text: string) => ({
			scope: personal,
			generation,
			subject: "projects",
			state: "current",
			entries: [
				{
					ref: { scope: personal, generation, rowId: "kayak" },
					text,
					subject: "projects",
					kind: "ongoing",
					timeState: "current",
					lastMentionedAt: "2026-11-18T09:00:00Z",
					quietWeeks: null,
					earlierStates: [],
				},
			],
			total: 1,
			nextCursor: null,
		});
		api.fetchMemorySubject.mockResolvedValue(subjectOf("g1", "First words."));
		await show("subjects");
		await fireEvent.click(screen.getByRole("button", { name: /Projects/ }));
		await pass(0);
		const pane = screen.getByTestId("memory-subject-pane");
		const shown = pane.innerHTML;
		expect(shown).toContain("First words.");

		let refuse: (cause: Error) => void = () => {};
		api.fetchMemorySubject.mockImplementation(
			() =>
				new Promise((_resolve, reject) => {
					refuse = reject;
				}),
		);
		api.fetchMemorySubjectIndex.mockResolvedValue(indexOf("g2"));
		answer(() => pageOf("ready", "g2"));
		await pass(3);
		expect(api.fetchMemorySubject).toHaveBeenCalledTimes(2);
		expect(pane.innerHTML).toBe(shown);
		refuse(new Error("offline"));
		await pass(0);
		expect(pane.innerHTML).toBe(shown);

		// Nothing is updating any more, but the subject is still behind.
		api.fetchMemorySubject.mockResolvedValue(subjectOf("g2", "Second words."));
		await pass(3);
		expect(pane.innerHTML).toContain("Second words.");
		expect(screen.getByTestId("memory-subject-pane")).toBe(pane);
	});

	it("does not blink the button that checks a change by hand", async () => {
		api.submitMemoryAction.mockResolvedValue({
			id: "op",
			status: "queued",
			retryable: false,
			errorCode: null,
			exclusionAcknowledged: false,
			cleanupPending: false,
			ref: null,
		});
		api.fetchMemoryOperation.mockReturnValue(new Promise(() => {}));
		await show();
		await fireEvent.click(screen.getByRole("button", { name: "Add memory" }));
		await pass(0);
		await fireEvent.input(screen.getByRole("textbox"), {
			target: { value: "Synthetic" },
		});
		await fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
		await pass(0);
		const check = screen.getByRole("button", { name: "Check status" });
		await pass(5);
		expect(api.fetchMemoryOperation).toHaveBeenCalledTimes(1);
		expect(check).toBeEnabled();
	});
});

describe("how often the page asks again", () => {
	it("backs off from 3 to 30 seconds while nothing changes", async () => {
		await show();
		await pass(110);
		expect(reads).toEqual([0, 3, 9, 21, 45, 75, 105]);
	});

	it("is quick again once something changed", async () => {
		await show();
		await pass(10);
		answer(() => pageOf("queued", "g2"));
		await pass(18);
		expect(reads).toEqual([0, 3, 9, 21, 24]);
	});

	it("is quick again after the person acts", async () => {
		await show();
		await pass(30);
		await fireEvent.change(switcher(), { target: { value: "p1" } });
		await pass(9);
		expect(reads).toEqual([0, 3, 9, 21, 30, 33, 39]);
	});

	it.each(["failed", "ready"] as const)("stops at %s", async (status) => {
		await show();
		answer(() => pageOf(status));
		await pass(300);
		expect(reads).toEqual([0, 3]);
	});

	it("stops while the tab is hidden, and reads once when it is shown", async () => {
		await show();
		await pass(4);
		setHidden(true);
		await pass(300);
		expect(reads).toEqual([0, 3]);
		setHidden(false);
		window.dispatchEvent(new Event("focus"));
		await pass(3);
		expect(reads).toEqual([0, 3, 304, 307]);
	});

	it("does not start from a tab that was hidden while it read", async () => {
		await show();
		let land: (page: MemoryPage) => void = () => {};
		answer(() => new Promise((resolve) => (land = resolve)));
		await pass(3);
		setHidden(true);
		land(pageOf("queued"));
		await pass(300);
		expect(reads).toEqual([0, 3]);
	});

	it.each(["the list", "the subject index"])(
		"never asks again while %s is still being read",
		async (slow) => {
			await show("subjects");
			if (slow === "the list") answer(() => new Promise(() => {}));
			else
				api.fetchMemorySubjectIndex.mockImplementation(
					() => new Promise(() => {}),
				);
			await pass(300);
			expect(reads).toEqual([0, 3]);
			expect(api.fetchMemorySubjectIndex).toHaveBeenCalledTimes(2);
		},
	);

	it("asks nothing more once the page is left", async () => {
		const view = await show();
		view.unmount();
		await pass(300);
		expect(reads).toEqual([0]);
	});
});

describe("the updating line", () => {
	it("never shows for a short job", async () => {
		await show();
		answer(() => pageOf("ready"));
		for (let half = 0; half < 40; half++) {
			await pass(0.5);
			expect(updating()).toBeNull();
		}
	});

	it("shows once the work has lasted, and is said once however often the page asks", async () => {
		await show();
		await pass(3.5);
		expect(updating()).toBeNull();
		await pass(1);
		const line = updating();
		expect(line).toBeVisible();
		const region = line?.closest('[role="status"]');
		expect(region).toBeTruthy();
		const changes = vi.fn();
		const watcher = new MutationObserver(changes);
		watcher.observe(region as Element, {
			childList: true,
			characterData: true,
			subtree: true,
		});
		// Queued and working are the same thing to the person.
		answer(() => pageOf("working", "g2"));
		await pass(60);
		answer(() => pageOf("queued", "g3"));
		await pass(60);
		watcher.disconnect();
		expect(updating()).toBe(line);
		expect(changes).not.toHaveBeenCalled();
	});

	it("stays a moment once shown, so it does not blink away", async () => {
		await show();
		// Shown at 4 s; the read at 9 s would be past the moment, so ask at 5 s.
		await pass(5);
		expect(updating()).toBeVisible();
		answer(() => pageOf("ready"));
		window.dispatchEvent(new Event("focus"));
		await pass(2);
		expect(updating()).toBeVisible();
		await pass(1.5);
		expect(updating()).toBeNull();
	});

	it("goes at once with the category it was about", async () => {
		await show();
		await pass(5);
		expect(updating()).toBeVisible();
		answer(() => new Promise(() => {}));
		await fireEvent.change(switcher(), { target: { value: "p1" } });
		await pass(0);
		expect(updating()).toBeNull();
	});

	it("gives way at once to a failure", async () => {
		await show();
		await pass(5);
		answer(() => pageOf("failed"));
		window.dispatchEvent(new Event("focus"));
		await pass(0);
		expect(updating()).toBeNull();
		expect(screen.getByText(/couldn’t be updated/)).toBeVisible();
	});
});
