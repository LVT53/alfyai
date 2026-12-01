import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { conversations, messages, users } from "../../src/lib/server/db/schema";
import {
	clearAdminConfig,
	login,
	openConversationComposer,
	waitForStableBoundingBox,
} from "./helpers";

/**
 * Everyday redesign — the composer bar, the "+" menu and the phone sheets.
 *
 * Three things this covers that nothing else does: the bar is five controls
 * and no bare "0"; the menu is a real menu for the keyboard; and on a phone
 * the menu and the model picker are sheets that sit at the bottom of the
 * VIEWPORT — the assertion that would have caught the containing-block bug,
 * where a sheet opened from the landing page's translated composer rendered
 * 200px up the screen.
 */

const PHONE = { width: 390, height: 844 };
/** The window the owner reported the "+" menu clipping on. */
const SHORT_DESKTOP = { width: 1280, height: 720 };

/** Every state of every bar icon paints nothing behind the glyph. */
const NO_FILL = new Set(["rgba(0, 0, 0, 0)", "transparent"]);

async function backgroundOf(locator: Locator): Promise<string> {
	return locator.evaluate(
		(element) => getComputedStyle(element).backgroundColor,
	);
}

/**
 * A computed `color` comes back as `rgb(...)`, while the palette tokens are
 * authored as hex. Resolve the token through the browser so the two are
 * comparable — and read it off the live document, so the assertion holds in
 * whichever theme the run is in.
 */
async function tokenRgb(page: Page, token: string): Promise<string> {
	return page.evaluate((name) => {
		const raw = getComputedStyle(document.documentElement)
			.getPropertyValue(name)
			.trim();
		if (raw === "") throw new Error(`${name} is not defined`);
		const probe = document.createElement("span");
		probe.style.color = raw;
		document.body.appendChild(probe);
		const resolved = getComputedStyle(probe).color;
		probe.remove();
		return resolved;
	}, token);
}

/**
 * A conversation with enough in it that the page scrolls and the composer
 * sits on the bottom edge of the window — which is the whole condition for
 * the "+" menu having nowhere to grow.
 *
 * Seeded rather than sent: the composer only has to BE at the bottom, and
 * driving twenty real turns through a model to get it there would make this
 * a test of the streaming stack.
 */
async function seedLongConversation(id: string): Promise<void> {
	const [admin] = await db
		.select()
		.from(users)
		.where(eq(users.email, "admin@local"))
		.limit(1);
	expect(admin, "the e2e admin must exist").toBeTruthy();

	await db.delete(messages).where(eq(messages.conversationId, id));
	await db.delete(conversations).where(eq(conversations.id, id));

	const now = new Date();
	await db.insert(conversations).values({
		id,
		userId: admin.id,
		title: "A conversation long enough to scroll",
		createdAt: now,
		updatedAt: now,
	});
	await db.insert(messages).values(
		Array.from({ length: 24 }, (_, index) => ({
			id: `${id}-msg-${index}`,
			conversationId: id,
			messageSequence: index + 1,
			role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
			content:
				index % 2 === 0
					? `Question number ${index / 2 + 1} about the battery rules.`
					: "A paragraph of answer, long enough that the thread scrolls and the composer ends up on the bottom edge of the window rather than in the middle of the page.",
			createdAt: now,
		})),
	);
}

async function openMenuAtBottom(page: Page, conversationId: string) {
	await page.setViewportSize(SHORT_DESKTOP);
	await login(page);
	await page.goto(`/chat/${conversationId}`, {
		waitUntil: "domcontentloaded",
	});
	await expect(page.getByTestId("message-input")).toBeVisible();
	await page.getByTestId("composer-tools-trigger").click();
	const menu = page.getByTestId("composer-tools-menu");
	await expect(menu).toBeVisible();
	return menu;
}

/**
 * Assert a sheet's bottom edge is the VIEWPORT's bottom edge.
 *
 * Polled, because the sheet flies up from below and a box measured on the
 * first frame is still 260px down the screen. This is the assertion that
 * would have caught the containing-block bug: a sheet rendered inside the
 * landing page's translated composer settles ~200px short of the bottom and
 * never reaches it.
 */
async function expectPinnedToViewportBottom(sheet: Locator) {
	await expect
		.poll(
			async () => {
				const box = await sheet.boundingBox();
				if (!box) return Number.POSITIVE_INFINITY;
				return Math.abs(box.y + box.height - PHONE.height);
			},
			{ timeout: 3000 },
		)
		.toBeLessThanOrEqual(2);
}

test("the landing connections popover keeps a long account list on screen", async ({
	page,
}) => {
	await page.setViewportSize({ width: 980, height: 480 });
	await login(page);
	await page.route("**/api/connections/active-capabilities", (route) =>
		route.fulfill({
			json: {
				served: ["calendar"],
				defaultOn: ["calendar"],
				accounts: [],
				connections: Array.from({ length: 16 }, (_, index) => ({
					id: `test-${index}`,
					label: "Google",
					provider: "google",
					accountIdentifier: `calendar-${index}@example.test`,
					status: "connected",
					defaultOn: true,
					capabilities: ["calendar"],
				})),
			},
		}),
	);
	await page.goto("/");
	const trigger = page.getByTestId("connections-toggle");
	await expect(trigger).toBeEnabled();
	await trigger.click();
	const popup = page.getByTestId("connections-popover");
	await waitForStableBoundingBox(popup);
	await expect(popup).toBeInViewport({ ratio: 1 });
	const master = popup.getByRole("switch", { name: "Use my connections" });
	const manage = popup.getByRole("button", { name: "Manage" });
	await expect(master).toBeInViewport({ ratio: 1 });
	await expect(manage).toBeInViewport({ ratio: 1 });
	const first = popup.getByTestId("connections-popover-account-test-0");
	const second = popup.getByTestId("connections-popover-account-test-1");
	const firstBox = await first.boundingBox();
	const secondBox = await second.boundingBox();
	if (!firstBox || !secondBox) throw new Error("account tiles have no bounds");
	expect(firstBox.y).toBe(secondBox.y);
	expect(firstBox.width).toBe(secondBox.width);
	expect(firstBox.x).toBeLessThan(secondBox.x);
	const last = popup.getByRole("switch", {
		name: "Google · calendar-15@example.test",
	});
	await last.click();
	await expect(last).toHaveAttribute("aria-checked", "false");
	await expect(master).toBeInViewport({ ratio: 1 });
	await expect(manage).toBeInViewport({ ratio: 1 });

	await page.setViewportSize({ width: 390, height: 560 });
	await waitForStableBoundingBox(popup);
	await expect(popup).toHaveClass(/connections-popover--sheet/);
	await expect(popup).toBeInViewport({ ratio: 1 });
	await expect(popup.locator(".account-list")).toHaveCSS(
		"grid-template-columns",
		/^\d+(?:\.\d+)?px$/,
	);
	await expect(manage).toBeInViewport({ ratio: 1 });
	await page.keyboard.press("Escape");
	await expect(trigger).toBeFocused();
});

test.describe("Composer Direction B — desktop", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await openConversationComposer(page);
	});

	test("the bar rests as plus, attach, accounts, thinking, send", async ({
		page,
	}) => {
		await expect(page.getByTestId("composer-tools-trigger")).toBeVisible();
		await expect(page.getByTestId("attach-toggle")).toBeVisible();
		await expect(page.getByTestId("connections-toggle")).toBeVisible();
		await expect(page.getByTestId("send-button")).toBeVisible();

		// No bare "0": with nothing connected the accounts icon rests
		// unfilled and carries no count at all.
		const accounts = page.getByTestId("connections-toggle");
		await expect(accounts).toHaveAttribute("aria-pressed", "false");
		await expect(accounts.locator(".composer-connections-count")).toHaveCount(
			0,
		);

		// Every control names itself AND its state, so one hover answers both
		// "what is this" and "is it on".
		const attachLabel = await page
			.getByTestId("attach-toggle")
			.getAttribute("aria-label");
		expect(attachLabel?.length ?? 0).toBeGreaterThan(0);
		expect(await page.getByTestId("attach-toggle").getAttribute("title")).toBe(
			attachLabel,
		);
	});

	test("the plus opens a menu the arrow keys can walk", async ({ page }) => {
		const trigger = page.getByTestId("composer-tools-trigger");
		await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
		await trigger.click();

		const menu = page.getByTestId("composer-tools-menu");
		await expect(menu).toBeVisible();
		await expect(trigger).toHaveAttribute("aria-expanded", "true");

		// Incognito redesign (one-way): the switch is gone from every menu —
		// it is armed once, on the landing page, before a conversation
		// exists (see incognito-indicator.spec.ts), and never appears here.
		await expect(page.getByTestId("incognito-toggle")).toHaveCount(0);
		// And Web search lives nowhere in here at all: the owner read the
		// switch as claiming the web was off until you flipped it. `/web`
		// still forces a search, and the chip above the composer shows it.
		await expect(page.getByTestId("composer-menu-web-search")).toHaveCount(0);

		// Roving focus: the first row holds it, ArrowDown moves it on, and
		// the row that has it is the only one with tabindex 0.
		const firstRow = page.getByTestId("composer-menu-attach");
		await expect(firstRow).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(firstRow).not.toBeFocused();
		await expect(menu.locator('[role="menuitem"][tabindex="0"]')).toHaveCount(
			1,
		);

		await page.keyboard.press("Escape");
		await expect(menu).toBeHidden();
	});

	// Was written against the Web search row, then against the incognito row
	// — both gone from the menu now (Web search never had a switch to begin
	// with; incognito redesign, one-way, moved arming it to the landing
	// page). Thinking is the switch every deployment draws, so it is the one
	// that can stand for the rule.
	test("a switch row flips in place and the menu stays open", async ({
		page,
	}) => {
		await page.getByTestId("composer-tools-trigger").click();
		const thinking = page.getByTestId("thinking-toggle");
		const before = await thinking.getAttribute("aria-checked");

		await thinking.click();

		await expect(thinking).toHaveAttribute(
			"aria-checked",
			before === "true" ? "false" : "true",
		);
		await expect(page.getByTestId("composer-tools-menu")).toBeVisible();
	});

	// The owner: "the icons have a circle behind them, and I liked it better
	// when the active colour accent was more low-key." Nothing paints a disc
	// now — at rest, on hover, or on. And nothing paints a dot either: the
	// 4px mark under an on glyph read as a fleck of dirt on a bar that sits
	// a few pixels above the text you are typing. The accent glyph is the
	// whole of "on".
	test("no icon paints a disc or a dot, in any state", async ({ page }) => {
		const attach = page.getByTestId("attach-toggle");
		expect(NO_FILL.has(await backgroundOf(attach))).toBe(true);

		await attach.hover();
		expect(NO_FILL.has(await backgroundOf(attach))).toBe(true);

		// The plus takes the same on-treatment while its menu is open.
		const plus = page.getByTestId("composer-tools-trigger");
		await plus.click();
		await expect(page.getByTestId("composer-tools-menu")).toBeVisible();
		await expect(plus).toHaveClass(/composer-face--on/);
		expect(NO_FILL.has(await backgroundOf(plus))).toBe(true);

		const after = await plus.evaluate((element) => {
			const style = getComputedStyle(element, "::after");
			return { content: style.content, background: style.backgroundColor };
		});
		// No generated dot: either the pseudo-element does not exist at all,
		// or it paints nothing.
		expect(after.content === "none" || NO_FILL.has(after.background)).toBe(
			true,
		);

		// What is left is the glyph, in the accent. Polled rather than read
		// once: the colour transitions in, and a single read right after the
		// click catches it a frame or two along the way.
		const box = await plus.boundingBox();
		expect(box).not.toBeNull();
		await page.mouse.move(0, 0);
		await expect
			.poll(() => plus.evaluate((element) => getComputedStyle(element).color))
			.toBe(await tokenRgb(page, "--accent"));

		// Hovering an on icon deepens it rather than dropping it back to the
		// resting colour the plain :hover rule would give.
		await page.mouse.move(
			(box?.x ?? 0) + (box?.width ?? 0) / 2,
			(box?.y ?? 0) + (box?.height ?? 0) / 2,
		);
		await expect
			.poll(() => plus.evaluate((element) => getComputedStyle(element).color))
			.toBe(await tokenRgb(page, "--accent-hover"));
	});
});

// The two defects that only show up with the composer where it actually
// lives: on the bottom edge of a short window, at the end of a real thread.
test.describe("Composer Direction B — a short window with the composer at the bottom", () => {
	const CONVERSATION_ID = "conv-composer-short-window";

	test.beforeEach(async () => {
		await seedLongConversation(CONVERSATION_ID);
	});

	// The defect: the menu opened upward from a fixed `bottom: calc(100% +
	// 8px)` with no measurement, so its top was simply cut off.
	test("the menu opens fully inside the viewport", async ({ page }) => {
		const menu = await openMenuAtBottom(page, CONVERSATION_ID);

		const box = await menu.boundingBox();
		expect(box).not.toBeNull();
		expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
		expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
		expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
			SHORT_DESKTOP.height,
		);
		expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
			SHORT_DESKTOP.width,
		);

		// Portalled, and measured — not an offset from the composer.
		await expect(
			menu.evaluate((element) => element.parentElement?.tagName ?? ""),
		).resolves.toBe("BODY");

		// Every row is reachable: the menu scrolls inside itself rather than
		// growing past the edge.
		const lastRow = page.getByTestId("composer-menu-style");
		await lastRow.scrollIntoViewIfNeeded();
		await expect(lastRow).toBeVisible();
	});

	// THIS CONVERSATION is two dropdowns, not two labelled rows with a small
	// control parked on the right. Each trigger spans its row — so the thing
	// you can click is as wide as the switch rows above it — and the icon
	// that used to narrow it is gone. The Model row's "?" is the one thing
	// still beside the trigger: the guide is a different destination from the
	// picker, and putting it inside the button would make one target of two.
	test("Model and Style are full-width pickers with no icon", async ({
		page,
	}) => {
		await openMenuAtBottom(page, CONVERSATION_ID);

		const switchBox = await page.getByTestId("thinking-toggle").boundingBox();
		const modelRow = page.locator(".menu-row-wrap--static").first();
		const modelRowBox = await modelRow.boundingBox();
		const modelTriggerBox = await page
			.getByTestId("model-selector-trigger")
			.boundingBox();
		if (!switchBox || !modelRowBox || !modelTriggerBox) {
			throw new Error("boxes not measurable");
		}

		// The row itself is a full menu row, like every switch above it.
		expect(Math.abs(modelRowBox.width - switchBox.width)).toBeLessThanOrEqual(
			1,
		);

		// And the trigger is the row, less only the "?" beside it. Measured as
		// edges rather than a width minus a guessed allowance: the row's own
		// padding and the gap before the "?" are layout details this test has
		// no business restating.
		const guideBox = await page
			.locator(".model-selector__guide-trigger")
			.first()
			.boundingBox();
		if (!guideBox) throw new Error("the model guide button is not drawn");
		// Starts at the row's leading edge...
		expect(modelTriggerBox.x - modelRowBox.x).toBeLessThanOrEqual(12);
		// ...runs up to the "?"...
		expect(
			guideBox.x - (modelTriggerBox.x + modelTriggerBox.width),
		).toBeLessThanOrEqual(12);
		// ...and the "?" ends at the row's trailing edge.
		expect(
			modelRowBox.x + modelRowBox.width - (guideBox.x + guideBox.width),
		).toBeLessThanOrEqual(12);

		await expect(
			page.getByTestId("model-selector-trigger").locator(".menu-row__icon"),
		).toHaveCount(0);

		// "Model" is the trigger's leading text, not a label outside it.
		await expect(
			page
				.getByTestId("model-selector-trigger")
				.locator(".model-selector__lead"),
		).toHaveText("Model");

		// Style has no help button, so its trigger spans the row edge to edge.
		const style = page.getByTestId("composer-menu-style");
		if ((await style.count()) === 0) return;
		const styleRowBox = await page
			.locator(".menu-row-wrap--static")
			.nth(1)
			.boundingBox();
		const styleBox = await style.boundingBox();
		if (!styleBox || !styleRowBox) throw new Error("boxes not measurable");
		expect(styleBox.x - styleRowBox.x).toBeLessThanOrEqual(12);
		expect(
			styleRowBox.x + styleRowBox.width - (styleBox.x + styleBox.width),
		).toBeLessThanOrEqual(12);
		// And the row it fills is a full menu row, like the switches above.
		expect(Math.abs(styleRowBox.width - switchBox.width)).toBeLessThanOrEqual(
			1,
		);
		await expect(style.locator(".model-selector__lead")).toHaveText("Style");
		await expect(style.locator(".menu-row__icon")).toHaveCount(0);
	});

	// The defect: the model list opened upward from the Model row, over the
	// menu's own Atlas / Incognito / account rows.
	test("the model flyout opens beside the menu, not over its rows", async ({
		page,
	}) => {
		const menu = await openMenuAtBottom(page, CONVERSATION_ID);
		await page.getByTestId("model-selector-trigger").click();

		const flyout = page.getByRole("listbox", { name: /model/i }).first();
		await expect(flyout).toBeVisible();

		const menuBox = await menu.boundingBox();
		const flyoutBox = await flyout.boundingBox();
		expect(menuBox).not.toBeNull();
		expect(flyoutBox).not.toBeNull();
		if (!menuBox || !flyoutBox) return;

		// Disjoint boxes: the flyout is entirely to one side of the menu.
		const clearOnTheRight = flyoutBox.x >= menuBox.x + menuBox.width;
		const clearOnTheLeft = flyoutBox.x + flyoutBox.width <= menuBox.x;
		expect(clearOnTheRight || clearOnTheLeft).toBe(true);

		// And inside the window it was clamped to.
		expect(flyoutBox.y).toBeGreaterThanOrEqual(0);
		expect(flyoutBox.y + flyoutBox.height).toBeLessThanOrEqual(
			SHORT_DESKTOP.height,
		);
		expect(flyoutBox.x + flyoutBox.width).toBeLessThanOrEqual(
			SHORT_DESKTOP.width,
		);

		// The Atlas row it used to cover is still readable.
		await expect(page.getByTestId("composer-menu-atlas")).toBeVisible();
	});

	// Style is a second, smaller list next to Model and had the same problem.
	test("the style flyout opens beside the menu too", async ({ page }) => {
		const menu = await openMenuAtBottom(page, CONVERSATION_ID);
		const style = page.getByTestId("composer-menu-style");
		if ((await style.count()) === 0) {
			test.skip(true, "no personality profiles in this deployment");
			return;
		}
		await style.click();

		const flyout = page.getByTestId("composer-submenu-style");
		await expect(flyout).toBeVisible();

		const menuBox = await menu.boundingBox();
		const flyoutBox = await flyout.boundingBox();
		if (!menuBox || !flyoutBox) throw new Error("boxes not measurable");
		expect(
			flyoutBox.x >= menuBox.x + menuBox.width ||
				flyoutBox.x + flyoutBox.width <= menuBox.x,
		).toBe(true);
	});
});

// Model, Style and Atlas used to open three different pickers: Model its own
// page-coloured panel with collapsible provider rows, Style a bare list with
// no heading, Atlas a stack of bordered radio cards. And the Style and Atlas
// flyouts were placed without their own height, so they sat against the top
// edge of the window rather than beside the row that opened them. They are
// one shell now (ComposerSubmenu), with one option row.
test.describe("Composer Direction B — the pickers the menu opens", () => {
	const CONVERSATION_ID = "conv-composer-pickers";
	const ATLAS_KEYS = ["ATLAS_WORKER_ENABLED", "PARALLEL_API_KEY"];
	const PICKERS = [
		{ trigger: "model-selector-trigger", submenu: "composer-submenu-model" },
		{ trigger: "composer-menu-style", submenu: "composer-submenu-style" },
		{ trigger: "composer-menu-atlas", submenu: "composer-submenu-atlas" },
	] as const;

	test.beforeEach(async ({ page }) => {
		await seedLongConversation(CONVERSATION_ID);
		await login(page);
		const response = await page.request.put("/api/admin/config", {
			data: {
				ATLAS_WORKER_ENABLED: "true",
				PARALLEL_API_KEY: "fake-composer-pickers-key",
			},
		});
		expect(response.ok(), `admin config -> ${response.status()}`).toBe(true);
	});

	test.afterEach(async ({ page }) => {
		await clearAdminConfig(page, ATLAS_KEYS);
	});

	/** What a picker looks like, as values the three can be compared on. */
	async function lookOf(submenu: Locator) {
		return submenu.evaluate((panel) => {
			const option = panel.querySelector<HTMLElement>('[role="option"]');
			const label = option?.querySelector<HTMLElement>(
				".submenu-option__label",
			);
			const title = panel.querySelector<HTMLElement>(
				".composer-submenu__title",
			);
			if (!option || !label || !title) {
				throw new Error("a picker without an option or a title");
			}
			const shell = getComputedStyle(panel);
			const row = getComputedStyle(option);
			return {
				background: shell.backgroundColor,
				border: shell.borderTopColor,
				radius: shell.borderTopLeftRadius,
				shadow: shell.boxShadow,
				padding: shell.paddingLeft,
				width: Math.round(panel.getBoundingClientRect().width),
				titleSize: getComputedStyle(title).fontSize,
				titleWeight: getComputedStyle(title).fontWeight,
				optionMinHeight: row.minHeight,
				optionRadius: row.borderTopLeftRadius,
				optionPadding: row.paddingLeft,
				labelSize: getComputedStyle(label).fontSize,
			};
		});
	}

	async function openPicker(page: Page, picker: (typeof PICKERS)[number]) {
		const menu = page.getByTestId("composer-tools-menu");
		if (!(await menu.isVisible())) {
			await page.getByTestId("composer-tools-trigger").click();
		}
		await expect(menu).toBeVisible();
		const trigger = page.getByTestId(picker.trigger);
		await expect(trigger).toBeEnabled();
		await trigger.click();
		const submenu = page.getByTestId(picker.submenu);
		await expect(submenu).toBeVisible();
		await waitForStableBoundingBox(submenu);
		return { trigger, submenu };
	}

	test("Model, Style and Atlas open one picker, beside the menu and level with their row", async ({
		page,
	}) => {
		await page.setViewportSize(SHORT_DESKTOP);
		await page.goto(`/chat/${CONVERSATION_ID}`, {
			waitUntil: "domcontentloaded",
		});
		await expect(page.getByTestId("message-input")).toBeVisible();
		const menu = page.getByTestId("composer-tools-menu");
		await page.getByTestId("composer-tools-trigger").click();
		await waitForStableBoundingBox(menu);
		const attach = await page.getByTestId("composer-menu-attach").boundingBox();
		const atlas = await page.getByTestId("composer-menu-atlas").boundingBox();
		if (!attach || !atlas) throw new Error("action tiles have no bounds");
		expect(attach.width).toBe(atlas.width);

		const looks = [];
		for (const picker of PICKERS) {
			const { trigger, submenu } = await openPicker(page, picker);
			looks.push(await lookOf(submenu));

			const menuBox = await menu.boundingBox();
			const rowBox = await trigger.boundingBox();
			const box = await submenu.boundingBox();
			if (!menuBox || !rowBox || !box) throw new Error("boxes not measurable");

			// Beside the menu, never over its rows.
			expect(
				box.x >= menuBox.x + menuBox.width || box.x + box.width <= menuBox.x,
				`${picker.submenu} overlaps the menu`,
			).toBe(true);
			// Level with the row that opened it, or as near as the window's
			// 12px margin allows — not pinned to the top edge.
			const expectedTop = Math.max(
				12,
				Math.min(rowBox.y, SHORT_DESKTOP.height - 12 - box.height),
			);
			expect(
				Math.abs(box.y - expectedTop),
				`${picker.submenu} top ${box.y}, row ${rowBox.y}`,
			).toBeLessThanOrEqual(1);
			expect(box.y + box.height).toBeLessThanOrEqual(SHORT_DESKTOP.height);

			// Escape leaves the picker, keeps the menu, and hands focus back
			// to the row.
			await page.keyboard.press("Escape");
			await expect(submenu).toBeHidden();
			await expect(menu).toBeVisible();
			await expect(trigger).toBeFocused();
		}

		expect(looks[1]).toEqual(looks[0]);
		expect(looks[2]).toEqual(looks[0]);
		// And it is the menu's own surface.
		const menuLook = await menu.evaluate((element) => {
			const style = getComputedStyle(element);
			return {
				background: style.backgroundColor,
				border: style.borderTopColor,
				shadow: style.boxShadow,
			};
		});
		expect({
			background: looks[0].background,
			border: looks[0].border,
			shadow: looks[0].shadow,
		}).toEqual(menuLook);
	});

	test("on a phone each picker is the same sheet over the menu's", async ({
		page,
	}) => {
		await page.setViewportSize(PHONE);
		// Loaded after the Atlas settings above, so the menu knows Atlas is on
		// (signing in already rendered "/" without them).
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await openConversationComposer(page);

		const looks = [];
		for (const picker of PICKERS) {
			const { submenu } = await openPicker(page, picker);
			await expectPinnedToViewportBottom(submenu);
			await expect(page.getByTestId(`${picker.submenu}-grabber`)).toBeVisible();
			looks.push(await lookOf(submenu));
			// The menu's scrim is still the only one.
			await expect(page.getByTestId("composer-tools-menu-scrim")).toHaveCount(
				1,
			);

			await page.keyboard.press("Escape");
			await expect(submenu).toBeHidden();
			await expect(page.getByTestId("composer-tools-menu")).toBeVisible();
		}

		expect(looks[1]).toEqual(looks[0]);
		expect(looks[2]).toEqual(looks[0]);
		expect(Number.parseFloat(looks[0].optionMinHeight)).toBeGreaterThanOrEqual(
			44,
		);
	});
});

test.describe("Composer Direction B — phone sheets", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize(PHONE);
		await login(page);
		await openConversationComposer(page);
	});

	test("the menu becomes a sheet pinned to the bottom of the viewport", async ({
		page,
	}) => {
		await page.getByTestId("composer-tools-trigger").click();

		const menu = page.getByTestId("composer-tools-menu");
		await expect(menu).toBeVisible();
		await expect(page.getByTestId("composer-tools-menu-scrim")).toBeVisible();

		// The grabber is a 36x4 bar inside a 44px drag strip.
		const grabber = page.getByTestId("composer-tools-menu-grabber");
		await expect(grabber).toBeVisible();
		await expect
			.poll(async () => (await grabber.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);

		// The whole point of the portal: the sheet's bottom edge is the
		// viewport's bottom edge, not wherever the composer happens to be.
		await expectPinnedToViewportBottom(menu);
		await expect(
			menu.evaluate((element) => element.parentElement?.tagName ?? ""),
		).resolves.toBe("BODY");

		// The bar keeps its 44px targets without a disc inside them.
		const barAttach = page.getByTestId("attach-toggle");
		await expect
			.poll(async () => (await barAttach.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);
		expect(
			await barAttach.evaluate(
				(element) => getComputedStyle(element, "::before").content,
			),
		).toBe("none");

		// Rows are 44px targets, full width.
		const attach = page.getByTestId("composer-menu-attach");
		await expect
			.poll(async () => (await attach.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);

		// The grabber is a dismissal, like every other sheet's.
		await grabber.click();
		await expect(menu).toBeHidden();
	});

	test("the model picker opens as a sheet from inside the menu", async ({
		page,
	}) => {
		await page.getByTestId("composer-tools-trigger").click();
		await page.getByTestId("model-selector-trigger").click();

		await expect(
			page.getByRole("listbox", { name: /model/i }).first(),
		).toBeVisible();
		const sheet = page.getByTestId("composer-submenu-model");

		await expectPinnedToViewportBottom(sheet);

		// A picker ends in Cancel and a positive button — negative left,
		// positive right.
		const footer = sheet.locator(".composer-submenu__footer");
		await expect(footer).toBeVisible();
		const buttons = footer.locator("button");
		await expect(buttons).toHaveCount(2);
		const firstBox = await buttons.nth(0).boundingBox();
		const secondBox = await buttons.nth(1).boundingBox();
		expect(firstBox?.x ?? 0).toBeLessThan(secondBox?.x ?? 0);

		// Escape leaves the picker but keeps the menu it was opened from.
		await page.keyboard.press("Escape");
		await expect(sheet).toBeHidden();
		await expect(page.getByTestId("composer-tools-menu")).toBeVisible();
	});

	// One scrim per screen, not one per sheet.
	//
	// `--scrim` is a single token so two surfaces cannot disagree about how
	// dark "dimmed" is — and two of them laid over each other disagree with
	// both: 0.32 over 0.32 reads as 0.54. The picker's scrim also sat ABOVE
	// the menu's own sheet, so the menu you opened the picker from went dark
	// behind it, which is exactly what the board rules out ("the thing they
	// were anchored to stays visible above the scrim").
	test("a sheet opened from a sheet does not dim the page twice", async ({
		page,
	}) => {
		await page.getByTestId("composer-tools-trigger").click();
		await expect(page.getByTestId("composer-tools-menu-scrim")).toBeVisible();

		await page.getByTestId("model-selector-trigger").click();
		await expect(
			page.getByTestId("composer-submenu-model-grabber"),
		).toBeVisible();

		// Exactly one element paints --scrim, and it is the menu's.
		const scrims = await page.evaluate(
			() =>
				[...document.querySelectorAll<HTMLElement>("body *")].filter(
					(element) => {
						const background = getComputedStyle(element).backgroundColor;
						return (
							element.getBoundingClientRect().width >= window.innerWidth &&
							element.getBoundingClientRect().height >= window.innerHeight &&
							/^rgba\(0, 0, 0, 0\.\d+\)$/.test(background)
						);
					},
				).length,
		);
		expect(scrims).toBe(1);

		// And the menu behind the picker is still legible rather than dimmed.
		await expect(page.getByTestId("composer-menu-attach")).toBeVisible();
	});

	// The containing-block bug, on the one sheet the portal work missed.
	//
	// The LANDING page is the case that matters: it centres its composer with
	// `translateY(-50%)`, which makes that layer the containing block for
	// anything `position: fixed` inside it. The Library picker measured
	// 390x401 starting 221px down an 844px screen — its backdrop covering a
	// strip of the page instead of the page, and the picker itself floating
	// 231px above the bottom edge.
	test("the Library picker fills the viewport, not the composer, on the landing page", async ({
		page,
	}) => {
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await expect(page.getByTestId("message-input")).toBeVisible();

		await page.getByTestId("attach-toggle").click();
		await expect(page.getByTestId("attachment-picker")).toBeVisible();
		await page.getByTestId("attachment-picker-library").click();

		const backdrop = page.locator(".linked-document-backdrop");
		await expect(backdrop).toBeVisible();
		await expect
			.poll(async () => {
				const box = await backdrop.boundingBox();
				if (!box) return null;
				return {
					x: Math.round(box.x),
					y: Math.round(box.y),
					width: Math.round(box.width),
					height: Math.round(box.height),
				};
			})
			.toEqual({ x: 0, y: 0, width: PHONE.width, height: PHONE.height });
	});
});
