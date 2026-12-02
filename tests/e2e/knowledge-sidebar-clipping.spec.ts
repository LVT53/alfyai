// The sidebar and the Knowledge page at narrow widths, where the sidebar's
// Knowledge icon and the page's controls were once cut off (Task 9b).
//
// Measured, not eyeballed: every control in the sidebar and on the Knowledge
// page, and every icon in one, must lie wholly inside the boxes that clip it
// (`clipping-probe.ts`), at device pixel ratios 1 and 1.25 (a desktop at 125 %
// scaling), in the sidebar's collapsed rail and at its narrowest width.
//
// CLIPPING_SHOTS=<dir> also writes a screenshot of every state measured.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import commonDict from "../../src/lib/i18n/common";
import {
	cleanUpConversation,
	seedDocument,
	TITLE,
} from "./artifact-download-helpers";
import { findClippedControls } from "./clipping-probe";

const SHOTS = process.env.CLIPPING_SHOTS;
const SIZES = [
	{ width: 1440, height: 900 },
	{ width: 1280, height: 720 },
	// The narrowest desktop layout.
	{ width: 1024, height: 768 },
];
const RATIOS = [1, 1.25];
/** The sidebar's two narrow states: the icon rail, and dragged to its minimum. */
const SIDEBARS = [
	{ name: "collapsed", collapsed: true, width: 64 },
	{ name: "narrowest", collapsed: false, width: 240 },
] as const;
/** The sidebar as it opens by default. */
const DEFAULT_SIDEBAR = { name: "default", collapsed: false, width: 300 };
type Sidebar = { name: string; collapsed: boolean; width: number };
/** The sidebar's Search button, as it is named to assistive technology (the English interface). */
const SEARCH_BUTTON = commonDict.en["sidebar.searchConversations"];
/** Straddles the sidebar's edge on purpose: it is the edge you drag. */
const ON_THE_EDGE = /"Resize sidebar"/;

async function logIn(page: Page, baseURL: string) {
	await page.goto(`${baseURL}/login`, { waitUntil: "domcontentloaded" });
	const status = await page.evaluate(async () => {
		const response = await fetch("/api/auth/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email: "admin@local", password: "admin123" }),
		});
		return response.status;
	});
	expect(status, "the e2e admin logs in").toBe(200);
}

/** The Knowledge page with the sidebar as asked, fonts loaded and hydrated. */
async function openKnowledge(page: Page, baseURL: string, sidebar: Sidebar) {
	await page.goto(`${baseURL}/knowledge`, { waitUntil: "domcontentloaded" });
	await page.evaluate(({ collapsed, width }) => {
		localStorage.setItem("sidebarCollapsed", String(collapsed));
		localStorage.setItem("sidebarOpen", "true");
		localStorage.setItem("sidebarWidth", String(collapsed ? 240 : width));
	}, sidebar);
	await page.reload({ waitUntil: "domcontentloaded" });
	await page.waitForSelector("#svelte-announcer", { state: "attached" });
	await page.evaluate(() => document.fonts.ready);
	const panel = page.locator("aside.sidebar-panel");
	await expect
		.poll(async () => (await panel.boundingBox())?.width)
		.toBe(sidebar.width);
	await expect(page.locator(".document-row").first()).toBeVisible();
	// The sidebar's width animates; measure the layout it settles on. Only
	// what ends is waited for: a row still being read shows a spinner that
	// turns for as long as the document service is away (as it is in e2e), and
	// it moves nothing.
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					document
						.getAnimations()
						.filter(
							(animation) =>
								animation.effect?.getComputedTiming().endTime !== Infinity,
						).length,
			),
		)
		.toBe(0);
}

/** What is clipped in the sidebar and on the page, as readable lines. */
async function clipped(page: Page): Promise<string[]> {
	const found = [
		...(await findClippedControls(page, "aside.sidebar-panel")),
		...(await findClippedControls(page, "main")),
	];
	return found
		.filter((item) => !ON_THE_EDGE.test(item.what))
		.map(
			(item) =>
				`${item.what} cut by ${item.by} ${JSON.stringify(
					Object.fromEntries(
						Object.entries(item.overflow)
							.filter(([, side]) => side > 0)
							.map(([side, px]) => [side, Math.round(px * 100) / 100]),
					),
				)}`,
		);
}

/** Every size, ratio and sidebar state on one page, the screenshots on request. */
async function measureEverywhere(
	label: string,
	open: (
		size: { width: number; height: number },
		ratio: number,
	) => Promise<{ page: Page; done: () => Promise<void> }>,
	baseURL: string,
	ratio: number,
) {
	const problems: string[] = [];
	for (const size of SIZES) {
		const { page, done } = await open(size, ratio);
		try {
			await logIn(page, baseURL);
			for (const sidebar of SIDEBARS) {
				await openKnowledge(page, baseURL, sidebar);
				const state = `${label} ${size.width}x${size.height}@${ratio} ${sidebar.name}`;
				if (SHOTS) {
					mkdirSync(SHOTS, { recursive: true });
					await page.screenshot({
						path: join(SHOTS, `${state.replaceAll(" ", "-")}.png`),
					});
				}
				for (const line of await clipped(page))
					problems.push(`${state}: ${line}`);
			}
		} finally {
			await done();
		}
	}
	expect(problems, "controls drawn outside their boxes").toEqual([]);
}

const seeded: string[] = [];
test.beforeAll(async () => {
	// A library with rows in it: the rows and their controls must fit the pane.
	// Longer than the window, as the library is wherever other specs ran first
	// on this worker's database: rows below the fold are scrolled, not clipped.
	const fillers = Array.from({ length: 8 }, (_, i) => `Filler ${i + 1}`);
	for (const title of [TITLE, `${TITLE} (szombat–vasárnap)`, ...fillers]) {
		const { conversationId } = await seedDocument({ title });
		seeded.push(conversationId);
	}
});
test.afterAll(async () => {
	for (const conversationId of seeded.splice(0)) {
		await cleanUpConversation(conversationId);
	}
});

test.describe("The sidebar and the Knowledge page at narrow widths", () => {
	test.setTimeout(120_000);
	for (const ratio of RATIOS) {
		test(`the sidebar and the Knowledge page keep every control and icon inside its box at DPR ${ratio}`, async ({
			browser,
			baseURL,
		}) => {
			await measureEverywhere(
				"chromium",
				async (size, deviceScaleFactor) => {
					const context = await browser.newContext({
						viewport: size,
						deviceScaleFactor,
					});
					return {
						page: await context.newPage(),
						done: () => context.close(),
					};
				},
				baseURL as string,
				ratio,
			);
		});
	}

	// SectionLayout gives the Documents pane 880 px where the index fits,
	// then the pane takes the space the page column has when the index folds.
	test("the Knowledge pane shrinks with the main column at a narrow width", async ({
		browser,
		baseURL,
	}) => {
		const context = await browser.newContext({
			viewport: { width: 1440, height: 900 },
		});
		try {
			const page = await context.newPage();
			await logIn(page, baseURL as string);
			const pane = () =>
				page.locator(".section-layout > .section-body").evaluate((body) => ({
					body: body.getBoundingClientRect().width,
					layout: body.parentElement?.getBoundingClientRect().width ?? 0,
				}));

			await openKnowledge(page, baseURL as string, SIDEBARS[0]);
			expect((await pane()).body).toBe(880);
			await page.setViewportSize({ width: 1024, height: 768 });
			await openKnowledge(page, baseURL as string, SIDEBARS[1]);
			const narrow = await pane();
			expect(narrow.body).toBeLessThan(880);
			expect(narrow.body).toBeLessThanOrEqual(narrow.layout);
			expect(narrow.body).toBeGreaterThan(0);
		} finally {
			await context.close();
		}
	});

	// The Search button gives way at the narrowest sidebar by dropping its Ctrl+K
	// chip (a width container); the chip must still show by default.
	test("the Search button shows its shortcut chip at the default sidebar width and drops it at the narrowest", async ({
		browser,
		baseURL,
	}) => {
		const context = await browser.newContext({
			viewport: { width: 1280, height: 720 },
		});
		try {
			const page = await context.newPage();
			await logIn(page, baseURL as string);
			const chip = page.getByTestId("search-shortcut-hint");
			await openKnowledge(page, baseURL as string, DEFAULT_SIDEBAR);
			await expect(chip).toBeVisible();
			await openKnowledge(page, baseURL as string, SIDEBARS[1]);
			await expect(chip).toBeHidden();
			await expect(
				page.getByRole("button", { name: SEARCH_BUTTON }),
			).toContainText("Search");
		} finally {
			await context.close();
		}
	});
});
