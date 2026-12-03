import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { conversations, messages, users } from "../../src/lib/server/db/schema";
import { createTourUser, markToursSeen } from "./artifact-tours-helpers";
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
const SHORT_DESKTOP = { width: 1440, height: 700 };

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

test("Thinking starts on and retains a fresh account's choice", async ({
	page,
}) => {
	const user = await createTourUser();
	await markToursSeen(user);
	await login(page, user.email, user.password);
	await page.goto("/");
	const plus = page.getByTestId("composer-tools-trigger");
	const thinking = page.getByTestId("thinking-toggle");
	await plus.click();
	await expect(thinking).toHaveAttribute("aria-checked", "true");
	await thinking.click();
	await expect(thinking).toHaveAttribute("aria-checked", "false");
	await page.reload();
	await plus.click();
	await expect(thinking).toHaveAttribute("aria-checked", "false");
});

test("the empty Connections button opens setup in the profile", async ({
	page,
}) => {
	await login(page);
	await page.route("**/api/connections/active-capabilities", (route) =>
		route.fulfill({
			json: { served: [], defaultOn: [], connections: [], accounts: [] },
		}),
	);
	for (const width of [1440, 320]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		await page.getByTestId("connections-toggle").click();
		const dialog = page.getByRole("dialog", { name: "Connections" });
		await expect(dialog.getByRole("switch")).toHaveCount(0);
		await dialog.getByRole("button", { name: "Open Connections" }).click();
		await expect(page.getByTestId("connections-locality")).toBeInViewport();
	}
});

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
	await expect(master).toBeFocused();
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

	await page.setViewportSize({ width: 1440, height: 700 });
	await waitForStableBoundingBox(popup);
	await expect(popup).toBeInViewport({ ratio: 1 });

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

test.describe("Composer — desktop", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await openConversationComposer(page);
	});

	test("the composer rests with its field and soft chips", async ({ page }) => {
		await expect(page.getByTestId("composer-tools-trigger")).toBeVisible();
		await expect(page.getByTestId("attach-toggle")).toBeVisible();
		await expect(page.getByTestId("connections-toggle")).toBeVisible();
		await expect(page.getByTestId("model-chip")).toBeVisible();
		await expect(page.getByTestId("send-button")).toBeVisible();

		// No bare "0": with nothing connected the accounts icon rests
		// unfilled and carries no count at all.
		const accounts = page.getByTestId("connections-toggle");
		await expect(accounts).toHaveAttribute("aria-pressed", "false");
		await expect(accounts.locator(".count-badge")).toHaveCount(0);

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

	test("centres the Library picker and closes its originating menu", async ({
		page,
	}) => {
		await page.getByTestId("composer-tools-trigger").click();
		await page.getByTestId("composer-menu-library").click();
		const picker = page.getByRole("dialog", { name: "Add from your Library" });
		await expect(picker).toBeVisible();
		await expect(page.getByTestId("composer-tools-menu")).toBeHidden();
		await waitForStableBoundingBox(picker);
		const box = await picker.boundingBox();
		const view = page.viewportSize();
		if (!box || !view) throw new Error("Missing Library picker bounds");
		expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(2);
		expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(2);
	});

	test("only keyboard focus rings the compact field", async ({ page }) => {
		const surface = page.locator(".composer-input-surface");
		const toolbar = page.getByTestId("composer-toolbar");
		const textarea = page.getByTestId("message-input");
		const plus = page.getByTestId("composer-tools-trigger");
		await waitForStableBoundingBox(surface);
		const resting = await surface.boundingBox();
		expect(resting?.height).toBeGreaterThanOrEqual(46);
		expect(resting?.height).toBeLessThanOrEqual(52);
		const restingToolbar = await toolbar.boundingBox();
		expect(restingToolbar?.height).toBeLessThanOrEqual(40);

		await textarea.click();
		await expect(surface).toHaveCSS("outline-style", "none");
		await plus.click();
		await expect(surface).toHaveCSS("outline-style", "none");
		// Hold callbacks from dismissal until after the next key so focus
		// restoration cannot pass by happening to finish in an earlier frame.
		await page.evaluate(() => {
			const schedule = window.requestAnimationFrame;
			const deferred: FrameRequestCallback[] = [];
			let released = false;
			window.requestAnimationFrame = (callback) =>
				schedule.call(window, (time) => {
					if (released) callback(time);
					else deferred.push(callback);
				});
			window.addEventListener(
				"composer-test-release-frame",
				() => {
					released = true;
					window.requestAnimationFrame = schedule;
					for (const callback of deferred) callback(performance.now());
				},
				{ once: true },
			);
		});
		try {
			await page.keyboard.press("Escape");
			await expect(plus).toBeFocused();
			await page.keyboard.press("Shift+Tab");
		} finally {
			await page.evaluate(async () => {
				window.dispatchEvent(new Event("composer-test-release-frame"));
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => resolve()),
				);
			});
		}
		await expect(textarea).toBeFocused();
		await expect(surface).toHaveCSS("outline-style", "solid");

		await textarea.fill("First line\nSecond line\nThird line");
		await expect
			.poll(async () => (await surface.boundingBox())?.height ?? 0)
			.toBeGreaterThan((resting?.height ?? 0) + 32);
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
		await page.keyboard.press("ArrowRight");
		await expect(menu.getByTestId("composer-menu-library")).toBeFocused();
		await page.keyboard.press("ArrowLeft");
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
});

// The two defects that only show up with the composer where it actually
// lives: on the bottom edge of a short window, at the end of a real thread.
test.describe("Composer — a short window with the composer at the bottom", () => {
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
			menu.evaluate(
				(element) =>
					element.closest(".menu-layer")?.parentElement?.tagName ?? "",
			),
		).resolves.toBe("BODY");

		// Every row is reachable: the menu scrolls inside itself rather than
		// growing past the edge.
		const lastRow = page.getByTestId("composer-menu-style");
		await lastRow.scrollIntoViewIfNeeded();
		await expect(lastRow).toBeVisible();
	});

	test("Model opens the same guide from the desktop chip and the full-width Model row", async ({
		page,
	}) => {
		await openMenuAtBottom(page, CONVERSATION_ID);
		const row = page.getByTestId("model-selector-trigger");
		await expect(row).toHaveAttribute("aria-haspopup", "dialog");
		await expect(row.locator(".menu-icon")).toBeVisible();
		const guide = page.getByRole("dialog", {
			name: "Which model should I use?",
		});
		await row.click();
		await expect(guide).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(guide).toBeHidden();
		await expect(row).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(page.getByTestId("composer-tools-menu")).toBeHidden();
		const chip = page.getByTestId("model-chip");
		await chip.click();
		await expect(guide).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(guide).toBeHidden();
		await expect(chip).toBeFocused();
	});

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

// Style and Atlas share ComposerSubmenu and its option row.
test.describe("Composer — the pickers the menu opens", () => {
	const CONVERSATION_ID = "conv-composer-pickers";
	const ATLAS_KEYS = ["ATLAS_WORKER_ENABLED", "PARALLEL_API_KEY"];
	const PICKERS = [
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

	test("Style and Atlas open one picker, beside the menu and level with their row", async ({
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
		expect(Number.parseFloat(looks[0].optionMinHeight)).toBeGreaterThanOrEqual(
			44,
		);
	});
});

test.describe("Composer — phone sheets", () => {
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
			menu.evaluate(
				(element) =>
					element.closest(".menu-layer")?.parentElement?.tagName ?? "",
			),
		).resolves.toBe("BODY");

		// The bar keeps its 44px targets.
		const barAttach = page.getByTestId("attach-toggle");
		await expect
			.poll(async () => (await barAttach.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);

		// Rows are 44px targets, full width.
		const attach = page.getByTestId("composer-menu-attach");
		await expect
			.poll(async () => (await attach.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);

		// The grabber is a dismissal, like every other sheet's.
		await grabber.click();
		await expect(menu).toBeHidden();
	});

	test("the Model row opens a bottom sheet with one active scrim", async ({
		page,
	}) => {
		await expect(page.getByTestId("model-chip")).toBeVisible();
		await page.getByTestId("composer-tools-trigger").click();
		const row = page.getByTestId("model-selector-trigger");
		const menuScrim = page.getByTestId("composer-tools-menu-scrim");
		await expect(menuScrim).toBeVisible();
		await expect
			.poll(async () => (await row.boundingBox())?.height ?? 0)
			.toBeGreaterThanOrEqual(44);
		await row.click();

		const sheet = page.getByRole("dialog", {
			name: "Which model should I use?",
		});
		await expect(sheet).toBeVisible();
		await expectPinnedToViewportBottom(sheet);
		await expect(menuScrim).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		await sheet
			.getByTestId("dialog-shell-footer")
			.getByRole("button", { name: "Close" })
			.click();
		await expect(sheet).toBeHidden();
		await expect(row).toBeFocused();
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

		const picker = page.getByRole("dialog", { name: "Add from your Library" });
		await expect(picker).toBeVisible();
		const backdrop = page.locator(".layer").filter({ has: picker });
		await expect(
			picker.getByRole("button", { name: "Add selected" }),
		).toHaveClass(/btn-primary/);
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
