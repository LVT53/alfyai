import { expect, type Page, test } from "@playwright/test";
import type {
	MemoryDetail,
	MemoryPage,
	MemorySubjectIndex,
	MemorySubjectPage,
} from "../../src/lib/memory-types";
import { login, waitForHydration, waitForMotionToSettle } from "./helpers";
import { keepAdminOnTodaysMemoryPage } from "./memory-helpers";
import { stub } from "./memory-subjects-fixtures";

/**
 * The Memory page while Alfy is still learning: it asks again every few seconds
 * and nothing the person is looking at may move, dim, blink or start over. The
 * answers are made up (the server's side is subject-read.test.ts); what the
 * browser did with them is recorded on every change and every frame.
 */

const ROWS = 30;
const scope = { kind: "personal" } as const;
const UPDATING = /^Updating memories/;

type Status = MemoryPage["status"];

/** Every read is a newer Memory: another generation, one more memory in it. */
function serve() {
	const state = { status: "working" as Status, reads: 0, ready: 0 };
	const generation = () => `g${state.reads}`;
	const text = (row: number) =>
		row === 0
			? `The newest made-up memory, number ${state.reads}.`
			: `A made-up memory that stays as it is, number ${row}.`;
	const ref = (row: number) => ({
		scope,
		generation: generation(),
		rowId: `row-${row}`,
	});
	const rows = Array.from({ length: ROWS }, (_, row) => row);
	const list = (): MemoryPage => ({
		authority: "hindsight",
		scope,
		generation: generation(),
		status: state.status,
		rows: rows.map((row) => ({
			ref: ref(row),
			text: text(row),
			updatedAt: "2026-10-01T12:00:00.000Z",
			sourceCount: 1,
		})),
		nextCursor: null,
		total: ROWS + state.reads,
	});
	const index = (): MemorySubjectIndex => ({
		authority: "hindsight",
		scope,
		generation: generation(),
		status: state.status,
		subjects: (["about_you", "work_study", "projects"] as const).map(
			(subject) => ({
				subject,
				count: ROWS,
				preview: text(0),
				active: false,
				earlierCount: 0,
				earlierPreview: [],
			}),
		),
		earlier: { count: 0, preview: [] },
		currentCount: ROWS * 3,
	});
	const subject = (): MemorySubjectPage => ({
		scope,
		generation: generation(),
		subject: "work_study",
		state: "current",
		entries: rows.map((row) => ({
			ref: ref(row),
			text: text(row),
			subject: "work_study",
			kind: "lasting",
			timeState: "current",
			lastMentionedAt: "2026-10-01T12:00:00.000Z",
			quietWeeks: null,
			earlierStates: [],
		})),
		total: ROWS,
		nextCursor: null,
	});
	const detail = (): MemoryDetail => ({
		row: { ...list().rows[1] },
		sources: [],
		versions: [],
		canEdit: true,
		canRemove: true,
	});
	return { state, list, index, subject, detail };
}

async function open(page: Page) {
	const served = serve();
	await login(page);
	await page.setViewportSize({ width: 1280, height: 620 });
	await stub(page);
	const at = (path: string) => (url: URL) => url.pathname === path;
	await page.route(at("/api/knowledge/memory"), (route) => {
		served.state.reads++;
		if (served.state.status === "ready") served.state.ready++;
		return route.fulfill({ json: served.list() });
	});
	await page.route(at("/api/knowledge/memory/subjects"), (route) =>
		route.fulfill({ json: served.index() }),
	);
	await page.route(at("/api/knowledge/memory/subjects/work_study"), (route) =>
		route.fulfill({ json: served.subject() }),
	);
	await page.route(at("/api/knowledge/memory/row-1"), (route) =>
		route.fulfill({ json: served.detail() }),
	);
	await page.goto("/knowledge?tab=memory");
	await waitForHydration(page);
	return served;
}

type Recording = { frames: number; faults: string[]; said: string[] };

/**
 * Watches the elements that `parts` names: each must stay the same node, in the
 * page, enabled and undimmed, and the last of them where it is on the screen
 * (the page keeps its place by scrolling when a line appears above it).
 * Mutations catch a change that is undone before the next frame; frames catch
 * what CSS and the layout do.
 */
async function record(page: Page, parts: Record<string, string>) {
	await page.evaluate((selectors) => {
		const root = document.querySelector<HTMLElement>(
			'[data-testid="memory-replacement"]',
		);
		if (!root) throw new Error("the Memory page is not open");
		const nodes = Object.entries(selectors).map(([name, selector]) => {
			const node = document.querySelector<HTMLElement>(selector);
			if (!node) throw new Error(`nothing to watch for ${name}`);
			return { name, selector, node };
		});
		const place = nodes[nodes.length - 1].node;
		const top = place.getBoundingClientRect().top;
		const focused = document.activeElement;
		const faults = new Set<string>();
		const said: string[] = [];
		let frames = 0;
		const look = () => {
			for (const { name, selector, node } of nodes) {
				if (document.querySelector(selector) !== node)
					faults.add(`${name} was replaced`);
				if (node.matches(":disabled")) faults.add(`${name} was disabled`);
				for (
					let at: HTMLElement | null = node;
					at && at !== document.body;
					at = at.parentElement
				) {
					if (Number(getComputedStyle(at).opacity) < 1)
						faults.add(`${name} was dimmed`);
					if (at.getAttribute("aria-busy") === "true")
						faults.add(`${name} was busy`);
				}
			}
			if (document.activeElement !== focused) faults.add("the focus was lost");
			const line = [...root.querySelectorAll(".memory-status")]
				.map((element) => element.textContent?.trim())
				.join(" / ");
			if (said.at(-1) !== line) said.push(line);
		};
		const observer = new MutationObserver(look);
		observer.observe(root, {
			attributes: true,
			characterData: true,
			childList: true,
			subtree: true,
		});
		let running = true;
		const frame = () => {
			frames++;
			look();
			const moved = place.getBoundingClientRect().top - top;
			if (Math.abs(moved) > 1) faults.add(`the page moved by ${moved}`);
			if (running) requestAnimationFrame(frame);
		};
		look();
		requestAnimationFrame(frame);
		(window as unknown as { still: () => Recording }).still = () => {
			running = false;
			observer.disconnect();
			return { frames, faults: [...faults], said };
		};
	}, parts);
	return () =>
		page.evaluate(() =>
			(window as unknown as { still: () => Recording }).still(),
		);
}

const focusWindow = (page: Page) =>
	page.evaluate(() => window.dispatchEvent(new Event("focus")));

async function scrollDown(page: Page) {
	const top = await page
		.getByTestId("knowledge-scroller")
		.evaluate((scroller) => {
			scroller.scrollTop = 200;
			return scroller.scrollTop;
		});
	expect(top).toBe(200);
}

/** Memory looks finished for a moment, then goes on: a short job after another. */
async function pauseBetweenJobs(
	page: Page,
	{ state }: ReturnType<typeof serve>,
) {
	const before = state.ready;
	state.status = "ready";
	await expect(async () => {
		await focusWindow(page);
		expect(state.ready).toBeGreaterThan(before);
	}).toPass();
	const reads = state.reads;
	state.status = "working";
	await expect(async () => {
		await focusWindow(page);
		expect(state.reads).toBeGreaterThan(reads);
	}).toPass();
}

for (const layout of ["subjects", "list"] as const) {
	test(`stays still while Memory updates (${layout})`, async ({ page }) => {
		const undo = layout === "list" ? keepAdminOnTodaysMemoryPage() : () => {};
		try {
			const served = await open(page);
			const { state } = served;
			const category = page.getByRole("combobox", { name: "Memory space" });
			await expect(category).toBeEnabled();
			if (layout === "subjects") {
				await page.locator('[data-memory-subject="work_study"]').click();
				await expect(
					page.locator("[data-memory-subject-heading]"),
				).toBeVisible();
			}
			const stays = page.getByText("stays as it is, number 12.").last();
			await expect(stays).toBeVisible();
			await waitForMotionToSettle(page);
			await scrollDown(page);
			await category.evaluate((select) =>
				(select as HTMLElement).focus({ preventScroll: true }),
			);
			const reads = state.reads;
			const stop = await record(page, {
				"the category": ".memory-scope select",
				...(layout === "subjects"
					? {
							"a subject's row": '[data-memory-subject="projects"]',
							"the open subject": "[data-memory-subject-heading]",
						}
					: { "a memory": '[data-memory-row="row-12"]' }),
			});

			// The line comes once the work has lasted, and a gap between two jobs
			// does not make it blink.
			const line = page.getByText(UPDATING);
			await expect(line).toBeVisible({ timeout: 15_000 });
			await pauseBetweenJobs(page, served);
			// Every read brings a newer Memory, so the page asks every 3 seconds.
			await expect
				.poll(() => state.reads - reads, { timeout: 30_000 })
				.toBeGreaterThanOrEqual(5);
			// What was read did land: only the memory that changed is another one.
			await expect(
				page.getByText(`number ${state.reads}.`).first(),
			).toBeAttached();

			state.status = "ready";
			await expect(line).toHaveCount(0, { timeout: 15_000 });
			await expect(
				page
					.getByText(`The newest made-up memory, number ${state.reads}.`)
					.last(),
			).toBeAttached();
			const { frames, faults, said } = await stop();
			expect(faults).toEqual([]);
			expect(said.map((text) => UPDATING.test(text))).toEqual([
				false,
				true,
				false,
			]);
			expect(frames).toBeGreaterThan(60);
			await expect(category).toBeFocused();
		} finally {
			undo();
		}
	});
}

test("an open memory stays open and still while Memory updates", async ({
	page,
}) => {
	const undo = keepAdminOnTodaysMemoryPage();
	try {
		const { state } = await open(page);
		await page.locator('[data-memory-row="row-1"]').click();
		await expect(page.locator(".memory-back")).toBeVisible();
		await waitForMotionToSettle(page);
		const reads = state.reads;
		const stop = await record(page, {
			"the way back": ".memory-back",
			"the open memory": "[data-memory-heading]",
		});
		const asked = page.waitForResponse((response) =>
			response.url().includes("/api/knowledge/memory/row-1"),
		);
		// Coming back to the window reads the open memory again too.
		await focusWindow(page);
		await asked;
		await expect
			.poll(() => state.reads - reads, { timeout: 20_000 })
			.toBeGreaterThanOrEqual(3);
		const { faults, said } = await stop();
		expect(faults).toEqual([]);
		expect(said).toEqual([""]);
	} finally {
		undo();
	}
});
