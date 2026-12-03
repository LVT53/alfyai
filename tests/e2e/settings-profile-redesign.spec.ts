import { expect, type Page, test } from "@playwright/test";

import { createTourUser } from "./artifact-tours-helpers";
import { login, waitForMotionToSettle } from "./helpers";

const CARD_TITLES = [
	"Account",
	"Preferences",
	"Assistant",
	"Your activity",
	"Connections",
	"Data & privacy",
];

async function openSettings(page: Page) {
	await page.goto("/settings", { waitUntil: "domcontentloaded" });
	await page.waitForLoadState("networkidle");
	await expect(page.getByRole("heading", { name: "Account" })).toBeVisible({
		timeout: 15000,
	});
}

function cardBox(page: Page, title: string) {
	return page
		.getByRole("heading", { name: title, exact: true })
		.locator("xpath=ancestor::section[1]")
		.boundingBox();
}

function assistantCard(page: Page) {
	return page
		.getByRole("heading", { name: "Assistant", exact: true })
		.locator("xpath=ancestor::section[1]");
}

// Longer than the row is wide at either viewport, so "the preview truncates"
// is a real measurement rather than a string that happened to fit.
const LONG_INSTRUCTIONS =
	"Answer briefly unless I ask for detail. Metric units and 24-hour time. No emoji, no exclamation marks.";

test.describe("Settings — desktop", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await login(page);
	});

	test("scrolls between mounted sections without adding history", async ({
		page,
	}) => {
		await openSettings(page);
		const nav = page.getByRole("navigation", { name: "Settings sections" });
		const account = nav.getByRole("link", { name: "Account", exact: true });
		const assistant = nav.getByRole("link", { name: "Assistant", exact: true });
		await expect(account).toHaveAttribute("aria-current", "true");
		const initialHistory = await page.evaluate(() => history.length);
		await assistant.click();
		await expect(page).toHaveURL(/#assistant$/);
		await expect(assistant).toHaveAttribute("aria-current", "true");
		await expect(page.locator("#assistant-heading")).toBeInViewport();
		await expect(page.locator("#account-heading")).toBeAttached();
		await page.getByTestId("settings-scroller").evaluate((scroller) => {
			scroller.scrollTo({ top: scroller.scrollHeight, behavior: "instant" });
		});
		await expect(
			nav.getByRole("link", { name: "Data & privacy" }),
		).toHaveAttribute("aria-current", "true");
		expect(await page.evaluate(() => history.length)).toBe(initialHistory);
		await expect(page).toHaveURL(/#assistant$/);
	});

	test("opens Administration from the last index row", async ({ page }) => {
		await openSettings(page);
		const nav = page.getByRole("navigation", { name: "Settings sections" });
		await nav.getByRole("link", { name: "Administration" }).click();
		await expect(page).toHaveURL(/\/admin$/);
		await page
			.getByRole("link", { name: "Settings", exact: true })
			.last()
			.click();
		await expect(page).toHaveURL(/\/settings$/);
	});

	test("preserves direct hashes and legacy destinations", async ({ page }) => {
		for (const [incoming, expected, selector] of [
			["/settings#preferences", /#preferences$/, "#preferences-heading"],
			["/settings?section=memory", /#assistant$/, "#assistant-heading"],
			[
				"/settings?section=connections",
				/#connections$/,
				"#connections-heading",
			],
			["/settings/profile", /\/settings$/, "#account-heading"],
			[
				"/settings?section=skills&skill=example",
				/\/settings\/skills\?skill=example$/,
				"h1",
			],
			["/settings/admin", /\/admin$/, '[data-testid="admin-system-screen"]'],
			[
				"/settings?section=integrations",
				/\/admin#integrations$/,
				'[data-testid="system-page-integrations"]',
			],
			[
				"/settings?section=tool-health",
				/\/admin#diagnostics$/,
				'[data-testid="admin-system-screen"]',
			],
		] as const) {
			await page.goto(incoming);
			await expect(page).toHaveURL(expected);
			await expect(page.locator(selector)).toBeInViewport();
		}
	});

	test("keeps the OAuth return notice and consumes only its result", async ({
		page,
	}) => {
		await page.goto(
			"/settings?section=connections&connected=google&ref=example",
		);
		await expect(page.getByText("Connected to Google.")).toBeVisible();
		await expect(page).toHaveURL(/\/settings\?ref=example#connections$/);
		await expect(page.locator("#connections-heading")).toBeInViewport();
		await page.reload();
		await expect(page.getByText("Connected to Google.")).toHaveCount(0);
	});

	test("saves a name on blur and opens the password sheet independently", async ({
		page,
	}) => {
		await openSettings(page);
		const nameField = page.getByRole("textbox", { name: "Display Name" });
		const original = await nameField.inputValue();

		try {
			await nameField.fill(`${original} edited`);
			await nameField.press("Tab");
			await expect(page.getByTestId("account-name-status")).toHaveText("Saved");

			await page.getByRole("button", { name: "Change password" }).click();
			const sheet = page.getByRole("dialog", { name: "Change password" });
			await expect(sheet.getByLabel("Current password")).toBeVisible();
			await sheet.getByRole("button", { name: "Cancel" }).click();
			await expect(sheet).toBeHidden();
		} finally {
			await nameField.fill(original);
			await nameField.press("Tab");
			await expect(page.getByTestId("account-name-status")).toHaveText("Saved");
		}
	});

	test("rows light up on hover without moving", async ({ page }) => {
		await openSettings(page);

		// Match the `setting` class TOKEN: `setting-text` and
		// `settings` would both satisfy a naive contains().
		const row = page
			.getByText("Appearance", { exact: true })
			.locator(
				"xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' setting ')][1]",
			);
		await row.scrollIntoViewIfNeeded();
		const before = await row.boundingBox();
		const restingBackground = await row.evaluate(
			(el) => getComputedStyle(el).backgroundColor,
		);

		await row.hover();
		// The background fades in over --duration-standard, and a computed
		// style read on the first frame still returns the resting value.
		await expect
			.poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor))
			.not.toBe(restingBackground);
		const after = await row.boundingBox();

		if (!before || !after) throw new Error("Row did not lay out");
		expect(Math.abs(before.x - after.x)).toBeLessThan(1);
		expect(Math.abs(before.y - after.y)).toBeLessThan(1);
	});
});

test("a member cannot open Administration directly or from Settings", async ({
	page,
}) => {
	const user = await createTourUser("en");
	await login(page, user.email, user.password);
	await page.goto("/admin");
	await expect(page).toHaveURL(/\/settings$/);
	const nav = page.getByRole("navigation", { name: "Settings sections" });
	await expect(nav.getByRole("link", { name: "Administration" })).toHaveCount(
		0,
	);
	await expect(page.getByTestId("admin-system-screen")).toHaveCount(0);
});

test.describe("Assistant — personal instructions", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await login(page);
	});

	test("keeps personal instructions in Assistant and opens one dialog", async ({
		page,
	}) => {
		await openSettings(page);

		const card = assistantCard(page);
		const rows = card.locator("div.setting");
		await expect(rows.first()).toContainText("Personal instructions");

		// Whatever a previous run left behind is cleared first, so "nothing is
		// set" is a state this test makes rather than one it hopes for.
		const open = card.getByTestId("personal-instructions-open");
		await open.click();

		const dialog = page.getByRole("dialog");
		await expect(dialog).toBeVisible();
		await expect(
			dialog.getByRole("heading", { name: "Instructions" }),
		).toHaveCount(1);
		await expect(dialog.getByText("You", { exact: true })).toBeVisible();
		await expect(dialog.getByText("/ 2000")).toBeVisible();

		const box = page.getByRole("textbox", {
			name: "Instructions for Personal",
		});
		await box.fill("");
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "Save" })
			.click();
		await expect(page.getByRole("dialog")).toHaveCount(0);

		await expect(card.getByTestId("personal-instructions-preview")).toHaveText(
			"Not set",
		);
		await expect(card.getByTestId("personal-instructions-open")).toContainText(
			"Add instructions",
		);

		// Now set one, in the same dialog the /instruction entry point opens.
		await card.getByTestId("personal-instructions-open").click();
		await page
			.getByRole("textbox", { name: "Instructions for Personal" })
			.fill(LONG_INSTRUCTIONS);
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "Save" })
			.click();
		await expect(page.getByRole("dialog")).toHaveCount(0);

		await expect(card.getByTestId("personal-instructions-preview")).toHaveText(
			LONG_INSTRUCTIONS,
		);
		await expect(card.getByTestId("personal-instructions-open")).toContainText(
			"Edit",
		);

		// Persisted, not just held in the page.
		await page.reload({ waitUntil: "domcontentloaded" });
		await expect(
			assistantCard(page).getByTestId("personal-instructions-preview"),
		).toHaveText(LONG_INSTRUCTIONS, { timeout: 15000 });
	});
});

test.describe("Settings — 390px", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await login(page);
	});

	test("the instructions row's button is a 44px target and the preview never wraps", async ({
		page,
	}) => {
		await openSettings(page);

		await assistantCard(page).getByTestId("personal-instructions-open").click();
		const box = page.getByRole("textbox", {
			name: "Instructions for Personal",
		});
		await box.fill(LONG_INSTRUCTIONS);
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "Save" })
			.click();
		await expect(page.getByRole("dialog")).toHaveCount(0);

		const button = assistantCard(page).getByTestId(
			"personal-instructions-open",
		);
		const box2 = await button.boundingBox();
		if (!box2) throw new Error("Instructions button did not lay out");
		expect(box2.height).toBeGreaterThanOrEqual(44);

		// The preview is one line that truncates: the full text is in the
		// dialog, and a row that grows to five lines pushes Memory off the card.
		const preview = assistantCard(page).getByTestId(
			"personal-instructions-preview",
		);
		await expect(preview).toHaveCSS("white-space", "nowrap");
		const truncated = await preview.evaluate(
			(el) => el.scrollWidth > el.clientWidth + 1,
		);
		expect(truncated).toBe(true);
	});

	test("stacks the cards, ends on the danger card, and never scrolls sideways", async ({
		page,
	}) => {
		await openSettings(page);

		let previousBottom = -1;
		for (const title of CARD_TITLES) {
			const box = await cardBox(page, title);
			if (!box) throw new Error(`${title} did not lay out`);
			// One column: each card starts below the previous one.
			expect(box.y).toBeGreaterThan(previousBottom - 1);
			previousBottom = box.y + box.height;
			expect(box.x + box.width).toBeLessThanOrEqual(391);
		}

		const overflow = await page.evaluate(() => ({
			scrollWidth: document.documentElement.scrollWidth,
			clientWidth: document.documentElement.clientWidth,
		}));
		expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
	});

	test("opens the current section sheet and closes it from keyboard or selection", async ({
		page,
	}) => {
		await openSettings(page);
		const nav = page.getByRole("navigation", { name: "Settings sections" });
		const current = nav.getByRole("button", { name: "Account" });
		expect((await current.boundingBox())?.height).toBeGreaterThanOrEqual(44);
		await current.click();
		const sheet = page.getByRole("dialog", { name: "Sections" });
		await expect(sheet).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(sheet).toBeHidden();
		await expect(current).toBeFocused();
		await current.click();
		await sheet.getByRole("link", { name: "Connections" }).click();
		await expect(sheet).toBeHidden();
		await expect(
			nav.getByRole("button", { name: "Connections" }),
		).toBeVisible();
		await expect(page.locator("#connections-heading")).toBeInViewport();
		await expect(
			page.getByRole("switch", { name: "Send with Enter" }),
		).toBeHidden();
	});

	test("reflows at 320px and 200 percent zoom", async ({ page }) => {
		for (const width of [320, 720]) {
			await page.setViewportSize({ width, height: 640 });
			await openSettings(page);
			if (width === 720)
				await page.evaluate(() => {
					document.documentElement.style.zoom = "200%";
				});
			const nav = page.getByRole("navigation", { name: "Settings sections" });
			await expect(nav.getByRole("button")).toBeVisible();
			expect(
				await page
					.getByTestId("settings-scroller")
					.evaluate((element) => element.scrollWidth - element.clientWidth),
			).toBeLessThanOrEqual(1);
		}
	});

	test("keeps the private processing tooltip in bounds in Hungarian", async ({
		page,
	}) => {
		const user = await createTourUser("hu");
		await login(page, user.email, user.password);
		await page.goto("/settings#connections");
		await expect(page.locator(".section-index-current")).toBeVisible();
		const card = page.getByTestId("connections-locality");
		const trigger = card.locator(".tooltip-trigger");
		await trigger.focus();
		const tip = card.getByRole("tooltip");
		await expect(tip).toBeVisible();
		const box = await tip.boundingBox();
		expect(box?.x).toBeGreaterThanOrEqual(0);
		expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
		await page.keyboard.press("Escape");
		await expect(tip).toBeHidden();
		await expect(trigger).toBeFocused();
		expect(
			await page
				.getByTestId("settings-scroller")
				.evaluate((element) => element.scrollWidth - element.clientWidth),
		).toBeLessThanOrEqual(1);
	});

	test("keeps the selected period across the activity detail and Settings", async ({
		page,
	}) => {
		const historicalMonth = "2026-11";
		await page.route("**/api/analytics*", async (route) => {
			await route.fulfill({
				json: {
					availableMonths: [historicalMonth],
					timeline: [{ label: "2026-W48", tokens: 1234 }],
					personal: {
						byModel: [
							{
								model: "model1",
								displayName: "Example",
								msgCount: 1234,
								totalTokens: 1234,
								totalCostUsd: 3.4,
							},
						],
						byProvider: [],
						totalMessages: 1234,
						modelCalls: 1234,
						totalTokens: 1234,
						outputTokens: 1234,
						reasoningTokens: 0,
						totalCostUsd: 3.4,
						favoriteModel: "model1",
						chatCount: 1,
					},
				},
			});
		});
		await page.goto("/settings#activity");
		await expect(page.getByTestId("activity-summary-period")).toHaveText(
			"This month",
		);
		await page.getByRole("link", { name: /See details/ }).click();
		await expect(page).toHaveURL(/\/settings\/activity$/);
		await page.getByRole("button", { name: "This month", exact: true }).click();
		await page.getByRole("menuitemradio", { name: "November 2026" }).click();
		await expect(page.locator(".stat--tile")).toHaveCount(4);
		await expect(page.locator(".chart")).toHaveCount(1);
		const table = page.getByRole("table", { name: "Usage by model" });
		await expect(table).toBeVisible();
		const previousViewport = page.viewportSize();
		await page.setViewportSize({ width: 390, height: 844 });
		const headers = table.getByRole("columnheader");
		// In the records layout, sorting stays in a compact strip above the labelled cards.
		await expect
			.poll(() =>
				headers.evaluateAll(([first, second]) =>
					Math.abs(
						first.getBoundingClientRect().top -
							second.getBoundingClientRect().top,
					),
				),
			)
			.toBeLessThan(2);
		if (previousViewport) await page.setViewportSize(previousViewport);

		await page
			.getByRole("link", { name: "Settings", exact: true })
			.last()
			.click();
		await expect(page.getByTestId("activity-summary-period")).toHaveText(
			"November 2026",
		);
		await expect(page.locator("#activity-heading")).toBeInViewport();
		await expect(page.getByTestId("activity-open")).toBeFocused();
		await page.getByRole("link", { name: /See details/ }).click();
		await expect(
			page.getByRole("button", { name: "November 2026", exact: true }),
		).toBeVisible();
	});

	test("keeps a direct Connections jump in place as Activity loads", async ({
		page,
	}) => {
		let releaseActivity = () => {};
		const activityReady = new Promise<void>((resolve) => {
			releaseActivity = resolve;
		});
		await page.route("**/api/analytics*", async (route) => {
			await activityReady;
			await route.fulfill({
				json: {
					availableMonths: [],
					personal: { totalMessages: 1234, chatCount: 1, totalCostUsd: 3.4 },
				},
			});
		});
		try {
			await page.goto("/settings#connections");
			const heading = page.locator("#connections-heading");
			const current = page.locator(".section-index-current");
			await expect(current).toHaveText("Connections");
			await expect(heading).toBeInViewport();
			const initial = await heading.boundingBox();
			if (!initial) throw new Error("Connections has no layout");
			releaseActivity();
			await expect(
				page.locator("#activity").getByText("1,234", { exact: true }),
			).toBeAttached();
			await expect
				.poll(async () =>
					Math.abs(
						((await heading.boundingBox())?.y ?? Number.POSITIVE_INFINITY) -
							initial.y,
					),
				)
				.toBeLessThan(2);
			await expect(current).toHaveText("Connections");
		} finally {
			releaseActivity();
		}
	});

	test("every Account row action and password eye is at least 44px tall", async ({
		page,
	}) => {
		await openSettings(page);

		for (const target of [
			page.getByRole("button", { name: "Change photo" }),
			page.getByRole("button", { name: "Change email" }),
			page.getByRole("button", { name: "Change password" }),
			page.getByRole("textbox", { name: "Display Name" }),
		]) {
			const box = await target.boundingBox();
			if (!box) throw new Error("Control did not lay out");
			expect(box.height).toBeGreaterThanOrEqual(44);
		}

		await page.getByRole("button", { name: "Change password" }).click();
		const sheet = page.getByRole("dialog", { name: "Change password" });
		const eyes = sheet.getByRole("button", { name: "Show password" });
		await expect(eyes).toHaveCount(3);
		await waitForMotionToSettle(page);
		for (const eye of await eyes.all()) {
			const box = await eye.boundingBox();
			expect(box?.height).toBeGreaterThanOrEqual(44);
			expect(box?.width).toBeGreaterThanOrEqual(44);
		}
		await sheet.getByRole("button", { name: "Cancel" }).click();

		const seg = page
			.getByRole("group", { name: "Appearance" })
			.getByRole("button")
			.first();
		const segBox = await seg.boundingBox();
		if (!segBox) throw new Error("Segmented option did not lay out");
		expect(segBox.height).toBeGreaterThanOrEqual(44);
	});
});
