import { expect, type Page, test } from "@playwright/test";
import type { MemorySubjectIndex } from "../../src/lib/memory-types";
import { setUiLanguage } from "./artifact-document-polish-helpers";
import { login, waitForHydration, waitForMotionToSettle } from "./helpers";
import { keepAdminOnTodaysMemoryPage } from "./memory-helpers";
import {
	degree,
	exam,
	index,
	OVERVIEW_TEXT,
	stub,
	WORDS,
} from "./memory-subjects-fixtures";

// The Memory page once an account's labels are verified (Memory part 3,
// layout C), with browser contract fixtures as memory-replacement.spec.ts
// uses: the reads are the server's (subject-read.test.ts, overview.test.ts);
// this holds what the page draws from them, on a phone and a computer, in
// English and Hungarian. Synthetic data only.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

async function mount(
	page: Page,
	viewport: { width: number; height: number },
	served?: MemorySubjectIndex,
) {
	await page.setViewportSize(viewport);
	await login(page);
	const stubs = await stub(page, served);
	await page.goto("/knowledge?tab=memory");
	await waitForHydration(page);
	await expect(page.getByTestId("memory-subjects")).toBeVisible();
	return stubs;
}

/** Nothing on the page is wider than the window, and no row is wider than itself. */
async function expectNoOverflow(page: Page) {
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	const clipped = await page.evaluate(() =>
		[
			...document.querySelectorAll<HTMLElement>(
				".memory-subject-row, .memory-earlier-row, .memory-entry, .memory-overview-row, .memory-subjects-top",
			),
		]
			.filter((element) => element.scrollWidth > element.clientWidth + 1)
			.map((element) => element.className),
	);
	expect(clipped).toEqual([]);
}

test.afterEach(async () => {
	await setUiLanguage("en");
});

for (const language of ["en", "hu"] as const) {
	const words = WORDS[language];
	test(`a phone shows the index, a pushed subject, Earlier and the Overview sheet (${language})`, {
		tag: language === "en" ? "@smoke" : [],
	}, async ({ page }) => {
		await setUiLanguage(language);
		const { release, overviewWrites } = await mount(page, PHONE);
		const rows = page.locator(".memory-subject-row");
		await expect(rows).toHaveCount(5);
		for (const [i, name] of words.subjects.entries())
			await expect(rows.nth(i)).toContainText(name);
		await expect(rows.nth(3)).toContainText(words.active);
		const first = await rows.nth(0).boundingBox();
		const second = await rows.nth(1).boundingBox();
		expect(second?.y ?? 0).toBeGreaterThan(first?.y ?? 0);
		await expect(
			page.getByRole("button", { name: new RegExp(words.earlier) }),
		).toBeVisible();
		await expect(
			page.getByRole("searchbox", { name: words.search }),
		).toBeVisible();
		await expectNoOverflow(page);

		// An opened subject is a pushed screen with a back link to Memory.
		await rows.nth(2).click();
		const pane = page.getByTestId("memory-subject-pane");
		await expect(pane.getByRole("heading", { name: words.pane })).toBeFocused();
		await expect(rows.nth(0)).toBeHidden();
		await expect(pane).toContainText(words.lastMentioned);
		await expect(pane).toContainText(words.earlierState);
		await expect(pane).toContainText(words.quiet);
		await pane.getByRole("button", { name: new RegExp(words.fold) }).click();
		await expect(page.getByTestId("memory-earlier-fold")).toContainText(
			exam.text,
		);
		await expectNoOverflow(page);
		await pane.getByRole("button", { name: words.back }).click();
		await expect(rows.nth(2)).toBeFocused();

		// The Overview: a bottom sheet that writes itself, then Rewrite and Done.
		await page
			.getByRole("button", { name: new RegExp(words.overview) })
			.click();
		const sheet = page.getByTestId("memory-overview-sheet");
		await expect(sheet).toContainText(words.writing);
		await expect(sheet).toContainText(words.writingFrom);
		release();
		await expect(sheet).toContainText(OVERVIEW_TEXT);
		await expect(sheet).toContainText(words.written);
		await expect(
			page.getByRole("button", { name: words.rewrite, exact: true }),
		).toBeVisible();
		await waitForMotionToSettle(page);
		const dialog = await page.getByRole("dialog").boundingBox();
		expect(
			Math.round((dialog?.y ?? 0) + (dialog?.height ?? 0)),
		).toBeGreaterThanOrEqual(PHONE.height - 2);
		await expectNoOverflow(page);
		await page.getByRole("button", { name: words.done, exact: true }).click();
		await expect(sheet).toHaveCount(0);
		expect(overviewWrites).toEqual([{ rewrite: false }]);
	});

	test(`a computer shows tiles, the subject beside the index, and a centred Overview (${language})`, async ({
		page,
	}) => {
		await setUiLanguage(language);
		const { release } = await mount(page, DESKTOP);
		const rows = page.locator(".memory-subject-row");
		const first = await rows.nth(0).boundingBox();
		const second = await rows.nth(1).boundingBox();
		// Tiles: two subjects side by side.
		expect(Math.abs((first?.y ?? 0) - (second?.y ?? 1))).toBeLessThan(2);
		expect(second?.x ?? 0).toBeGreaterThan(first?.x ?? 0);

		// The opened subject is a pane beside the index, which becomes a list.
		await rows.nth(2).click();
		const pane = page.getByTestId("memory-subject-pane");
		await expect(pane.getByRole("heading", { name: words.pane })).toBeVisible();
		await expect(rows.nth(0)).toBeVisible();
		await expect(rows.nth(2)).toHaveAttribute("aria-current", "true");
		await expect(pane.getByRole("button", { name: words.back })).toBeHidden();
		const list = await rows.nth(0).boundingBox();
		const paneBox = await pane.boundingBox();
		expect(paneBox?.x ?? 0).toBeGreaterThan(
			(list?.x ?? 0) + (list?.width ?? 0),
		);
		await expect(pane).toContainText(words.earlierState);

		await page
			.getByRole("button", { name: new RegExp(words.overview) })
			.click();
		const sheet = page.getByTestId("memory-overview-sheet");
		await expect(sheet).toContainText(words.writing);
		release();
		await expect(sheet).toContainText(words.written);
		await waitForMotionToSettle(page);
		const dialog = await page.getByRole("dialog").boundingBox();
		const middle = (dialog?.y ?? 0) + (dialog?.height ?? 0) / 2;
		expect(Math.abs(middle - DESKTOP.height / 2)).toBeLessThan(
			DESKTOP.height / 4,
		);
		await page.getByRole("button", { name: words.done, exact: true }).click();
		await expect(sheet).toHaveCount(0);
	});
}

test("previews wrap to two lines and stop there, as the mockups draw them", async ({
	page,
}) => {
	const long =
		"A remembered detail that goes on about an ordinary matter, with more clauses and more words than a phone row has room for in two lines of text, so the page has to cut it short. ".repeat(
			2,
		);
	await mount(page, PHONE, {
		...index,
		subjects: index.subjects.map((item) =>
			item.subject === "about_you" ? { ...item, preview: long } : item,
		),
		earlier: { count: 5, preview: [long, long, long] },
	});
	const lines = (selector: string, nth: number) =>
		page
			.locator(selector)
			.nth(nth)
			.evaluate((element) => {
				const line = Number.parseFloat(getComputedStyle(element).lineHeight);
				return {
					lines: Math.round(element.clientHeight / line),
					cut: element.scrollHeight > element.clientHeight + 1,
				};
			});
	// A long preview is cut after two lines, ending in an ellipsis; a short one
	// that needs two shows both, and nothing is cut.
	expect(await lines(".memory-subject-preview", 0)).toEqual({
		lines: 2,
		cut: true,
	});
	expect(await lines(".memory-subject-preview", 2)).toEqual({
		lines: 2,
		cut: false,
	});
	// The Earlier row's title and preview read as two lines at most.
	expect(await lines(".memory-earlier-copy", 0)).toEqual({
		lines: 2,
		cut: true,
	});
	await expectNoOverflow(page);
});

test("Hungarian rows fit a 360px phone", async ({ page }) => {
	await setUiLanguage("hu");
	await mount(page, { width: 360, height: 780 });
	await expectNoOverflow(page);
	await page.locator(".memory-subject-row").nth(2).click();
	await expect(page.getByTestId("memory-subject-pane")).toContainText(
		WORDS.hu.quiet,
	);
	await expectNoOverflow(page);
});

test("a Workspace Search link opens its entry on the subject index, and Back returns to the index", async ({
	page,
}) => {
	await login(page);
	await stub(page);
	await page.goto(
		"/knowledge?tab=memory&memoryScope=personal&memoryEntry=degree&memoryQuery=architecture",
	);
	await waitForHydration(page);
	await expect(page.getByTestId("memory-detail")).toContainText(degree.text);
	await page.getByRole("button", { name: "Back to memories" }).click();
	await expect(page.getByTestId("memory-subjects")).toBeVisible();
	await expect(page.locator(".memory-subject-row")).toHaveCount(5);
});

test("an account whose labels are not verified keeps today's list", async ({
	page,
}) => {
	const restore = keepAdminOnTodaysMemoryPage();
	try {
		await login(page);
		await stub(page);
		await page.goto("/knowledge?tab=memory");
		await waitForHydration(page);
		await expect(page.getByTestId("memory-list")).toBeVisible();
		await expect(page.getByTestId("memory-subjects")).toHaveCount(0);
	} finally {
		restore();
	}
});
