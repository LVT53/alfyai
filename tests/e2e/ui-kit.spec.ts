import { expect, type Locator, type Page, test } from "@playwright/test";
import { createMessage } from "../../src/lib/server/services/messages";
import { createProject } from "../../src/lib/server/services/projects";
import type { ToastFixtureWindow } from "../fixtures/ui/toast-kit-mount";
import { createTourUser, markToursSeen } from "./artifact-tours-helpers";
import {
	createEmptyConversation,
	ensureSidebarExpanded,
	expectTopmost,
	login,
	waitForHydration,
	waitForMotionToSettle,
} from "./helpers";

const fieldViewports = [
	{ width: 1440, height: 900, font: 14, target: 38 },
	{ width: 1280, height: 720, font: 14, target: 38 },
	{ width: 390, height: 844, font: 16, target: 44 },
	{ width: 360, height: 780, font: 16, target: 44, hungarian: true },
	{ width: 320, height: 640, font: 16, target: 44, hungarian: true },
	{ width: 720, height: 450, font: 14, target: 38, zoom: true },
];

test.describe("Fields", () => {
	for (const {
		width,
		height,
		font,
		target,
		hungarian,
		zoom,
	} of fieldViewports) {
		test.describe(`${width} × ${height}${zoom ? " at 200% zoom" : ""}`, () => {
			test.use({
				viewport: { width, height },
				deviceScaleFactor: zoom ? 2 : 1,
			});

			test("fields and Soft controls fit and keep their keyboard targets", async ({
				page,
			}) => {
				await page.emulateMedia({
					colorScheme: hungarian ? "dark" : "light",
					reducedMotion: hungarian ? "reduce" : "no-preference",
				});
				if (hungarian) {
					const user = await createTourUser("hu");
					await login(page, user.email, user.password);
				} else {
					await login(page);
				}

				await page.goto("/settings");
				await waitForHydration(page);
				await expect(page.locator("html")).toHaveAttribute(
					"lang",
					hungarian ? "hu" : "en",
				);
				if (zoom) {
					await page.locator("html").evaluate((root) => {
						root.style.zoom = "200%";
					});
				}

				const name = page.getByLabel(
					hungarian ? "Megjelenítési név" : "Display Name",
					{
						exact: true,
					},
				);
				const select = page.getByTestId("settings-default-model-select");

				for (const field of [name, select]) {
					await expect(field).toBeVisible();
					await expect(field).toHaveCSS("font-size", `${font}px`);
					const bounds = await field.boundingBox();
					expect(bounds).not.toBeNull();
					if (!bounds) throw new Error("A visible field has no bounds");
					expect(bounds.height).toBeGreaterThanOrEqual(
						zoom ? 2 * target : target,
					);
					expect(bounds.x).toBeGreaterThanOrEqual(0);
					expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
				}

				const softFill = await name.evaluate(
					(field) => getComputedStyle(field).backgroundColor,
				);
				await name.focus();
				await waitForMotionToSettle(page);
				await expect(name).toHaveCSS("outline-style", "solid");
				expect(
					await name.evaluate(
						(field) => getComputedStyle(field).backgroundColor,
					),
				).not.toBe(softFill);
				const originalName = await name.inputValue();
				const longName = "Árvíztűrő tükörfúrógép".repeat(4).slice(0, 80);
				await name.fill(longName);
				await expect(name).toHaveValue(longName);
				await name.fill(originalName);

				const changePassword = hungarian
					? "Jelszó módosítása"
					: "Change password";
				const passwordTrigger = page.getByRole("button", {
					name: changePassword,
				});
				await passwordTrigger.press("Enter");
				const sheet = page.getByRole("dialog", { name: changePassword });
				const password = sheet.getByLabel(
					hungarian ? "Jelenlegi jelszó" : "Current password",
					{ exact: true },
				);
				await expect(password).toBeVisible();
				await expect(password).toHaveCSS("font-size", `${font}px`);
				await waitForMotionToSettle(page);
				const passwordBounds = await password.boundingBox();
				if (!passwordBounds)
					throw new Error("The password field has no bounds");
				expect(passwordBounds.height).toBeGreaterThanOrEqual(
					zoom ? 2 * target : target,
				);
				expect(passwordBounds.x).toBeGreaterThanOrEqual(0);
				expect(passwordBounds.x + passwordBounds.width).toBeLessThanOrEqual(
					width + 1,
				);

				await password.fill("secret");
				await page.keyboard.press("Tab");
				const eye = sheet.locator(":focus");
				await expect(eye).toHaveAccessibleName(
					hungarian ? "Jelszó megjelenítése" : "Show password",
				);
				await expect(eye).toHaveCSS("height", "44px");
				await expect(eye).toHaveCSS("width", "44px");
				await page.keyboard.press("Space");
				await expect(eye).toHaveAccessibleName(
					hungarian ? "Jelszó elrejtése" : "Hide password",
				);
				await expect(password).toHaveAttribute("type", "text");
				await expect(password).toHaveValue("secret");
				await page.keyboard.press("Escape");
				await expect(sheet).toBeHidden();
				await expect(passwordTrigger).toBeFocused();

				const appearance = page.getByRole("group", {
					name: hungarian ? "Megjelenés" : "Appearance",
					exact: true,
				});
				const options = appearance.getByRole("button");
				await expect(options).toHaveCount(3);
				const chosen = appearance.getByRole("button", { pressed: true });
				await expect(chosen).toHaveCount(1);
				await expect(chosen).toHaveAttribute("tabindex", "0");
				await expect(appearance.locator("button[tabindex='-1']")).toHaveCount(
					2,
				);
				await chosen.focus();
				await expect(chosen).toBeFocused();
				await expect(chosen).toHaveCSS("outline-style", "solid");
				await waitForMotionToSettle(page);

				const track = await appearance.boundingBox();
				if (!track) throw new Error("The appearance track has no bounds");
				expect(track.x).toBeGreaterThanOrEqual(0);
				expect(track.x + track.width).toBeLessThanOrEqual(width + 1);
				if (width < 640) {
					const rowWidth = await appearance.evaluate(
						(el) => el.parentElement?.clientWidth,
					);
					expect(track.width).toBeCloseTo(rowWidth ?? 0, 0);
					for (const option of await options.all()) {
						const box = await option.boundingBox();
						expect(box?.height).toBeGreaterThanOrEqual(44);
						expect(box?.width).toBeGreaterThanOrEqual(44);
					}
				}

				const sendWithEnter = page.getByRole("switch", {
					name: hungarian ? "Küldés Enterrel" : "Send with Enter",
					exact: true,
					includeHidden: true,
				});
				const isPhone = width < 640;
				if (isPhone) {
					await expect(sendWithEnter).toBeHidden();
				}
				const activeSwitch = isPhone
					? page.getByRole("switch", {
							name: hungarian
								? "Tanulás a beszélgetéseinkből"
								: "Learn from our chats",
							exact: true,
						})
					: sendWithEnter;
				await expect(activeSwitch).toBeVisible();
				await expect(activeSwitch).toHaveCSS("width", "44px");
				await expect(activeSwitch).toHaveCSS(
					"height",
					isPhone ? "44px" : "24px",
				);
				expect(
					await activeSwitch.evaluate(
						(el) => getComputedStyle(el, "::before").height,
					),
				).toBe("24px");
			});
		});
	}
});

async function getProjectMenuTrigger(
	page: Page,
	language: "en" | "hu",
): Promise<Locator> {
	const hu = language === "hu";
	const user = await createTourUser(language);
	await markToursSeen(user);
	const project = await createProject(
		user.id,
		"Árvíztűrő tükörfúrógép ".repeat(4).trim(),
	);
	await login(page, user.email, user.password);
	await page.goto("/settings");
	await waitForHydration(page);
	if ((page.viewportSize()?.width ?? 0) < 1024) {
		await page
			.getByRole("button", {
				name: hu ? "Oldalsáv ki/bekapcsolása" : "Toggle sidebar",
			})
			.click();
	} else {
		await ensureSidebarExpanded(page);
	}
	const row = page.locator(
		`[data-testid="project-drop-target"][data-project-id="${project.id}"]`,
	);
	const projectSection = page.getByRole("button", {
		name: hu ? /Projektek.*kibontása/i : "Expand Projects section",
	});
	if (await projectSection.isVisible()) await projectSection.click();
	await waitForMotionToSettle(page);
	return row.getByRole("button", {
		name: hu ? "Projekt beállításai" : "Project options",
	});
}

async function trackMenuMotion(page: Page) {
	await page.evaluate(() => {
		const animate = Element.prototype.animate;
		const durations: number[] = [];
		Element.prototype.animate = function (keyframes, options) {
			if (this.matches(".menu-layer > .menu")) {
				const duration =
					typeof options === "number"
						? options
						: Number(options?.duration ?? 0);
				durations.push(duration);
				document.body.dataset.menuMotion = JSON.stringify(durations);
			}
			return animate.call(this, keyframes, options);
		};
	});
}

async function menuMotion(page: Page): Promise<number[]> {
	return page.evaluate(
		() => JSON.parse(document.body.dataset.menuMotion ?? "[]") as number[],
	);
}

async function starveVisibleHeight(page: Page) {
	await page.evaluate(() => {
		const viewport = window.visualViewport;
		if (!viewport) throw new Error("Missing visual viewport");
		const shorterHeight = Math.round(window.innerHeight / 2);
		Object.defineProperty(viewport, "height", {
			configurable: true,
			value: shorterHeight,
		});
		viewport.dispatchEvent(new Event("resize"));
	});
}

test.describe("Sidebar kit menus", () => {
	for (const { width, height, sheet, reduced, hu, zoom } of [
		{ width: 1440, height: 900, sheet: false, reduced: false },
		{ width: 1280, height: 720, sheet: false, reduced: true },
		{ width: 390, height: 844, sheet: true, reduced: false },
		{ width: 360, height: 780, sheet: true, reduced: true, hu: true },
		{ width: 320, height: 640, sheet: true, reduced: true },
		{ width: 844, height: 390, sheet: true, reduced: false },
		{ width: 720, height: 450, sheet: false, reduced: true, zoom: true },
	]) {
		test.describe(`${width} × ${height}${zoom ? " at 200% zoom" : ""}`, () => {
			test.use({
				viewport: { width, height },
				hasTouch: sheet,
				deviceScaleFactor: zoom ? 2 : 1,
			});
			test("flips or sheets within the viewport and keeps keyboard focus", async ({
				page,
			}) => {
				await page.emulateMedia({
					colorScheme: hu ? "dark" : "light",
					reducedMotion: reduced ? "reduce" : "no-preference",
				});
				const trigger = await getProjectMenuTrigger(page, hu ? "hu" : "en");
				if (zoom)
					await page.locator("html").evaluate((root) => {
						root.style.zoom = "200%";
					});
				await trackMenuMotion(page);
				await trigger.focus();
				await trigger.press("ArrowDown");
				const menu = page.getByRole("menu", {
					name: hu ? "Projekt beállításai" : "Project options",
				});
				await expect(menu).toBeVisible();
				const items = menu.getByRole("menuitem");
				await expect(items.first()).toBeFocused();
				await page.keyboard.press("End");
				await expect(items.last()).toBeFocused();
				await waitForMotionToSettle(page);
				const intro = await menuMotion(page);
				expect(intro.filter((duration) => duration > 0)).toEqual(
					reduced ? [] : [sheet ? 250 : 150],
				);
				const box = await menu.boundingBox();
				if (!box) throw new Error("Missing visible menu");
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
				expect(box.y).toBeGreaterThanOrEqual(0);
				expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
				if (sheet) {
					await expect(menu).toHaveClass(/menu--sheet/);
					expect(box.y + box.height).toBeCloseTo(height, 0);
					expect(box.height).toBeLessThanOrEqual(height * 0.9 + 1);
					await expect(items.first()).toHaveCSS("min-height", "44px");
					await starveVisibleHeight(page);
					await expect
						.poll(async () => {
							const visible = await menu.boundingBox();
							return visible ? Math.round(visible.y + visible.height) : null;
						})
						.toBe(Math.round(height / 2));
				} else {
					await expect(menu).not.toHaveClass(/menu--sheet/);
				}

				await page.keyboard.press("Escape");
				await expect(menu).toBeHidden();
				await expect(trigger).toBeFocused();
				await waitForMotionToSettle(page);
				const outro = (await menuMotion(page)).slice(intro.length);
				expect(outro.filter((duration) => duration > 0)).toEqual(
					reduced ? [] : [sheet ? 150 : 100],
				);
				if (!sheet) {
					await trigger.press("ArrowDown");
					await expect(items.first()).toBeFocused();
					await page.keyboard.press("Tab");
					await expect(menu).toBeHidden();
					await expect(trigger).not.toBeFocused();
				}
			});
		});
	}
});

async function narrowVisibleWidth(page: Page) {
	await page.evaluate(() => {
		const viewport = window.visualViewport;
		if (!viewport) throw new Error("Missing visual viewport");
		Object.defineProperties(viewport, {
			width: { configurable: true, value: window.innerWidth - 40 },
			offsetLeft: { configurable: true, value: 20 },
		});
		viewport.dispatchEvent(new Event("scroll"));
	});
}

async function trackDialogMotion(page: Page) {
	await page.evaluate(() => {
		const animate = Element.prototype.animate;
		const motion: Array<{
			duration: number;
			fade: boolean;
			transform: boolean;
		}> = [];
		Element.prototype.animate = function (keyframes, options) {
			const duration = Number(
				typeof options === "number" ? options : (options?.duration ?? 0),
			);
			if (
				duration > 0 &&
				this.matches(".layer .dialog") &&
				Array.isArray(keyframes)
			) {
				const first = keyframes[0];
				const last = keyframes.at(-1);
				motion.push({
					duration,
					fade: first?.opacity !== last?.opacity,
					transform: first?.transform !== last?.transform,
				});
				document.body.dataset.dialogMotion = JSON.stringify(motion);
			}
			return animate.call(this, keyframes, options);
		};
	});
}

async function dialogMotion(page: Page) {
	return page.evaluate(() => {
		const motion: Array<{
			duration: number;
			fade: boolean;
			transform: boolean;
		}> = JSON.parse(document.body.dataset.dialogMotion ?? "[]");
		return motion;
	});
}

const dialogMotionStep = (duration: number, fade: boolean) => ({
	duration,
	fade,
	transform: true,
});

test("chat delete opens a Soft confirm, focuses Cancel and returns focus", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await login(page);
	const title = "K5 confirmation";
	const conversationId = await createEmptyConversation(page, title);
	// The sidebar only lists chats with messages. Seed one without a model turn.
	await createMessage(conversationId, "user", title);
	await page.goto("/settings");
	await waitForHydration(page);
	await ensureSidebarExpanded(page);

	const row = page.getByTestId("conversation-item").filter({ hasText: title });
	await row.hover();
	const trigger = row.getByRole("button", { name: "Conversation options" });
	await trigger.click();
	await trackDialogMotion(page);
	await page.getByTestId("delete-option").click();

	const dialog = page.getByRole("dialog", {
		name: "Delete this conversation?",
	});
	const cancel = dialog.getByRole("button", { name: "Cancel" });
	const deleteButton = dialog.getByTestId("confirm-delete");
	await expect(cancel).toBeFocused();
	await expectTopmost(dialog, {
		message: "The confirmation paints over the app",
	});
	await expect(dialog).toHaveCSS("border-top-left-radius", "16px");
	await expect(deleteButton).toHaveCSS("color", "rgb(255, 255, 255)");
	const fills = await deleteButton.evaluate((button) => {
		const style = getComputedStyle(button);
		const reference = document.createElement("span");
		reference.style.backgroundColor = "var(--danger-fill)";
		button.appendChild(reference);
		const expected = getComputedStyle(reference).backgroundColor;
		reference.remove();
		return [style.backgroundColor, expected];
	});
	expect(fills[0]).toBe(fills[1]);
	expect(await dialogMotion(page)).toEqual([dialogMotionStep(150, true)]);

	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(trigger).toBeFocused();
	expect(await dialogMotion(page)).toEqual([
		dialogMotionStep(150, true),
		dialogMotionStep(100, true),
	]);
});

for (const { width, height, phone, hu, zoom, reduced } of [
	{ width: 390, height: 844, phone: true, reduced: false },
	{ width: 360, height: 780, phone: true, reduced: true, hu: true },
	{ width: 320, height: 640, phone: true, reduced: true, hu: true },
	{ width: 844, height: 390, phone: true, reduced: false },
	{ width: 720, height: 450, phone: false, reduced: true, zoom: true },
]) {
	test.describe(`Instructions form at ${width} × ${height}${zoom ? " at 200% zoom" : ""}`, () => {
		test.use({
			viewport: { width, height },
			hasTouch: phone,
			deviceScaleFactor: zoom ? 2 : 1,
		});

		test("keeps actions visible and keyboard reachable when space runs out", async ({
			page,
		}) => {
			await page.emulateMedia({
				colorScheme: hu ? "dark" : "light",
				reducedMotion: reduced ? "reduce" : "no-preference",
			});
			const user = await createTourUser(hu ? "hu" : "en");
			await markToursSeen(user);
			const longProjectName =
				width === 320 ? "Árvíztűrő tükörfúrógép ".repeat(4).trim() : undefined;
			const project = longProjectName
				? await createProject(user.id, longProjectName)
				: undefined;
			await login(page, user.email, user.password);
			await page.goto(project ? `/projects/${project.id}` : "/settings");
			await waitForHydration(page);
			await expect(page.locator("html")).toHaveAttribute(
				"lang",
				hu ? "hu" : "en",
			);
			if (zoom)
				await page.locator("html").evaluate((root) => {
					root.style.zoom = "200%";
				});

			await trackDialogMotion(page);
			const trigger = page.getByTestId(
				project ? "project-instructions-button" : "personal-instructions-open",
			);
			await trigger.focus();
			await trigger.press("Enter");
			const dialog = page.getByRole("dialog", {
				name: hu ? "Utasítások" : "Instructions",
			});
			const footer = dialog.getByTestId("dialog-shell-footer");
			const cancel = footer.getByRole("button", {
				name: hu ? "Mégse" : "Cancel",
			});
			const save = footer.getByRole("button", { name: hu ? "Mentés" : "Save" });
			await expect(dialog).toBeVisible();
			await waitForMotionToSettle(page);
			expect(await dialogMotion(page)).toEqual(
				reduced ? [] : [dialogMotionStep(250, false)],
			);

			if (phone) {
				const grabber = dialog.getByTestId("dialog-sheet-grabber");
				await expect(grabber).toHaveCSS("height", "44px");
				await starveVisibleHeight(page);
				await narrowVisibleWidth(page);
				await expect
					.poll(async () => {
						const box = await dialog.boundingBox();
						return box ? [Math.round(box.x), Math.round(box.width)] : null;
					})
					.toEqual([20, width - 40]);
				await expect
					.poll(async () => {
						const box = await dialog.boundingBox();
						return box ? Math.round(box.y + box.height) : null;
					})
					.toBe(Math.round(height / 2));
			}
			const before = await footer.boundingBox();
			if (!before) throw new Error("Missing dialog actions");
			const body = dialog.locator(".dialog-main");
			if (longProjectName) {
				const scope = dialog.getByTestId("scope-token");
				await expect(scope).toHaveAccessibleName(new RegExp(longProjectName));
				expect(
					await scope.evaluate((node) => {
						const label = node.querySelector("span");
						return !!label && label.scrollWidth > label.clientWidth;
					}),
				).toBe(true);
				await expect
					.poll(() =>
						body.evaluate((node) => node.scrollWidth - node.clientWidth),
					)
					.toBe(0);
				await expect
					.poll(() =>
						body.evaluate((node) => {
							const textarea = node.querySelector("textarea");
							const mirror = node.querySelector<HTMLElement>(
								".instructions-mirror",
							);
							return textarea && mirror
								? mirror.offsetWidth - textarea.clientWidth
								: null;
						}),
					)
					.toBe(2);
			}
			const bodyScrolled = await body.evaluate((node) => {
				node.scrollTop = node.scrollHeight;
				return node.scrollTop > 0;
			});
			if (width === 844) expect(bodyScrolled).toBe(true);
			const after = await footer.boundingBox();
			expect(after).toEqual(before);
			for (const action of [cancel, save]) {
				const box = await action.boundingBox();
				if (!box) throw new Error("A dialog action is outside the viewport");
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
				expect(box.y + box.height).toBeLessThanOrEqual(
					(phone ? Math.round(height / 2) : height) + 1,
				);
				expect(box.height).toBeGreaterThanOrEqual(phone ? 44 : 76);
			}
			if (phone) {
				expect((await cancel.boundingBox())?.width).toBeCloseTo(
					(await save.boundingBox())?.width ?? 0,
					0,
				);
			}

			await page.keyboard.press("Escape");
			await expect(dialog).toBeHidden();
			await expect(trigger).toBeFocused();
			expect(await dialogMotion(page)).toEqual(
				reduced
					? []
					: [dialogMotionStep(250, false), dialogMotionStep(150, false)],
			);
		});
	});
}

for (const phone of [false, true]) {
	test.describe(
		phone ? "Phone menu above a dialog" : "Desktop menu above a dialog",
		() => {
			test.use({
				viewport: phone
					? { width: 390, height: 844 }
					: { width: 1440, height: 900 },
				hasTouch: phone,
			});
			test("the portaled kit menu paints above its owning dialog and closes first", async ({
				page,
			}) => {
				await login(page);
				await page.goto("/settings");
				await waitForHydration(page);
				const styles = await page
					.locator('link[rel="stylesheet"], style[data-vite-dev-id]')
					.evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""));
				const { buildDialogKitFixture } = await import("./dialog-kit-fixture");
				const bundle = await buildDialogKitFixture();
				await page.route("**/__dialog-kit-fixture.js", (route) =>
					route.fulfill({ contentType: "text/javascript", body: bundle }),
				);
				await page.route("**/__dialog-kit-fixture", (route) =>
					route.fulfill({
						contentType: "text/html",
						body: `<!doctype html><html lang="en"><meta charset="utf-8">${styles}<body><script type="module" src="/__dialog-kit-fixture.js"></script></body></html>`,
					}),
				);
				await page.goto("/__dialog-kit-fixture");
				const open = page.getByRole("button", { name: "Open the dialog" });
				await open.click();
				const dialog = page.getByRole("dialog", { name: "Menu in a dialog" });
				const trigger = dialog.getByRole("button", { name: "Project options" });
				if (phone) {
					await expect(
						dialog.getByTestId("dialog-sheet-grabber"),
					).toBeFocused();
					await page.keyboard.press("Tab");
				}
				await expect(trigger).toBeFocused();
				await trigger.press("Enter");
				const menu = page.getByRole("menu", { name: "Project options" });
				const item = menu.getByRole("menuitem", { name: "Choose project" });
				await expect(item).toBeFocused();
				await expect(dialog).toHaveAttribute("aria-modal", "false");
				if (phone) {
					const menuSheet = page.getByRole("dialog", {
						name: "Project options",
					});
					await expect(menuSheet).toHaveAttribute("aria-modal", "true");
				}
				await expectTopmost(item, {
					probe: "center",
					message: "The menu row receives pointer input above the dialog",
				});
				const [menuItem, panel] = await Promise.all([
					item.boundingBox(),
					dialog.boundingBox(),
				]);
				if (!menuItem || !panel) throw new Error("Missing menu or dialog");
				const rowCenter = menuItem.y + menuItem.height / 2;
				expect(rowCenter).toBeGreaterThan(panel.y);
				expect(rowCenter).toBeLessThan(panel.y + panel.height);

				await page.keyboard.press("Escape");
				await expect(menu).toBeHidden();
				await expect(dialog).toBeVisible();
				await expect(dialog).toHaveAttribute("aria-modal", "true");
				await expect(trigger).toBeFocused();

				await trigger.press("Enter");
				await item.click();
				await expect(dialog.getByRole("status")).toHaveText("Project selected");
				await expect(trigger).toBeFocused();
				await page.keyboard.press("Escape");
				await expect(dialog).toBeHidden();
				await expect(open).toBeFocused();
			});
		},
	);
}

test.describe("Toast kit", () => {
	for (const { width, height, hungarian, zoom } of fieldViewports) {
		const touch = width <= 390;
		test.describe(`${width} × ${height}${zoom ? " at 200% zoom" : ""}`, () => {
			test.use({
				viewport: { width, height },
				hasTouch: touch,
				deviceScaleFactor: zoom ? 2 : 1,
			});

			test("aligns a short and multiline toast and clears the oldest entry", async ({
				page,
			}) => {
				const reduce = Boolean(hungarian);
				await page.emulateMedia({
					colorScheme: hungarian ? "dark" : "light",
					reducedMotion: reduce ? "reduce" : "no-preference",
				});
				await login(page);
				const styles = await page
					.locator('link[rel="stylesheet"], style[data-vite-dev-id]')
					.evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""));
				const { buildUiKitFixture } = await import("./ui-kit-fixture");
				const bundle = await buildUiKitFixture("toast");
				await page.route("**/__toast-kit-fixture.js", (route) =>
					route.fulfill({ contentType: "text/javascript", body: bundle }),
				);
				await page.route("**/__toast-kit-fixture", (route) =>
					route.fulfill({
						contentType: "text/html",
						body: `<!doctype html><html lang="${hungarian ? "hu" : "en"}"${zoom ? ' style="zoom:200%"' : ""}${hungarian ? ' class="dark"' : ""}><meta charset="utf-8">${styles}<body><script type="module" src="/__toast-kit-fixture.js"></script></body></html>`,
					}),
				);
				await page.goto("/__toast-kit-fixture");
				const region = page.getByTestId("toast-region");
				const toasts = page.getByTestId("toast-entry");
				await expect(region).toBeAttached();

				// Record real Web Animations even when a loaded worker polls after they finish.
				await page.evaluate(() => {
					const calls: { duration: number; position: string }[] = [];
					const animate = Element.prototype.animate;
					Element.prototype.animate = function (keyframes, options) {
						if (
							this.getAttribute("data-testid") === "toast-entry" &&
							typeof options === "object"
						) {
							calls.push({
								duration: Number(options.duration),
								position: getComputedStyle(this).position,
							});
						}
						return animate.call(this, keyframes, options);
					};
					Object.assign(window, { toastAnimations: calls });
				});

				await page.evaluate((hu) => {
					const { push } = (window as ToastFixtureWindow).toastKit;
					push(hu ? "Kész." : "Done.", "common.undo");
					push(
						hu
							? "A beszélgetést nem sikerült áthelyezni. Ellenőrizd a kapcsolatot."
							: "Couldn't move the chat. Check your connection.",
						"common.tryAgain",
					);
				}, hungarian);
				await expect(toasts).toHaveCount(2);
				await waitForMotionToSettle(page);
				for (const [index, toast] of (await toasts.all()).entries()) {
					const geometry = await toast.evaluate((entry) => {
						const box = entry.getBoundingClientRect();
						const parts = Array.from(entry.children, (node) => {
							const rect = node.getBoundingClientRect();
							return rect.y + rect.height / 2;
						});
						const text = entry.querySelector(".toast-text");
						const close = entry.querySelector(".toast-close");
						const action = entry.querySelector(".toast-action");
						if (!text || !close || !action)
							throw new Error("Missing a toast part");
						return {
							delta: Math.max(...parts) - Math.min(...parts),
							left: box.left,
							right: innerWidth - box.right,
							lines:
								text.getBoundingClientRect().height /
								(Number.parseFloat(getComputedStyle(text).lineHeight) *
									(document.documentElement.style.zoom ? 2 : 1)),
							actionSize: getComputedStyle(action).height,
							closeSize: getComputedStyle(close).width,
							iconSize: close.firstElementChild?.getAttribute("width"),
							topHit:
								document.elementFromPoint(
									close.getBoundingClientRect().x +
										close.getBoundingClientRect().width / 2,
									close.getBoundingClientRect().y - 5,
								) === close,
							leftHit:
								document.elementFromPoint(
									close.getBoundingClientRect().x - 5,
									close.getBoundingClientRect().y +
										close.getBoundingClientRect().height / 2,
								) === close,
						};
					});
					expect(geometry.delta).toBeLessThanOrEqual(1);
					expect(geometry.left).toBeGreaterThanOrEqual(16);
					expect(geometry.right).toBeGreaterThanOrEqual(16);
					if (index === 0) expect(geometry.lines).toBe(1);
					else expect(geometry.lines).toBeGreaterThanOrEqual(2);
					expect(geometry.actionSize).toBe("32px");
					expect(geometry.closeSize).toBe("32px");
					expect(geometry.iconSize).toBe("16");
					expect(geometry.topHit).toBe(touch);
					expect(geometry.leftHit).toBe(touch);
				}

				await page.evaluate(() => {
					const noticeLayer = document.createElement("div");
					noticeLayer.className = "notice-layer";
					noticeLayer.setAttribute("data-toast-avoid", "");
					noticeLayer.style.cssText = "position:fixed;inset:0 auto auto 0";
					for (const height of [48, 65]) {
						const notice = document.createElement("div");
						notice.className = "notice";
						notice.style.cssText = `width:200px;height:${height}px`;
						noticeLayer.append(notice);
					}
					document.body.prepend(noticeLayer);
				});
				const stack = page.locator(".notice-layer");
				const lastNotice = stack.locator(":scope > .notice").last();
				const gap = () =>
					Promise.all([toasts.first().boundingBox(), stack.boundingBox()]).then(
						([toast, notices]) =>
							toast && notices ? toast.y - notices.y - notices.height : null,
					);
				await expect.poll(gap).toBe(zoom ? 32 : 16);
				await lastNotice.evaluate((notice) => {
					(notice as HTMLElement).style.minHeight = "100px";
				});
				await expect.poll(gap).toBe(zoom ? 32 : 16);
				await lastNotice.evaluate((notice) => notice.parentElement?.remove());
				await expect
					.poll(async () => (await toasts.first().boundingBox())?.y)
					.toBe(zoom ? 32 : 16);

				await toasts
					.first()
					.getByRole("button", { name: hungarian ? "Visszavonás" : "Undo" })
					.click();
				await expect(toasts).toHaveCount(1);
				expect(
					await page.evaluate(
						() => (window as ToastFixtureWindow).toastKit.actions,
					),
				).toEqual(["common.undo"]);

				await page.evaluate(() => {
					const { push } = (window as ToastFixtureWindow).toastKit;
					for (const message of ["3", "4"]) push(message);
				});
				await expect(toasts).toHaveCount(3);
				await page.evaluate(() =>
					(window as ToastFixtureWindow).toastKit.push("5"),
				);
				await expect(toasts).toHaveText(["3", "4", "5"]);
				if (width === 390) {
					// Model the visual viewport remaining above an open phone keyboard.
					await page.evaluate(() => {
						const viewport = window.visualViewport;
						if (!viewport) throw new Error("Missing visual viewport");
						Object.defineProperty(viewport, "height", { value: 128 });
						viewport.dispatchEvent(new Event("resize"));
					});
					await expect
						.poll(async () => (await region.boundingBox())?.height)
						.toBe(128);
					const lastClose = toasts
						.last()
						.getByRole("button", { name: "Close" });
					await lastClose.focus();
					await expect
						.poll(async () => {
							const rect = await lastClose.boundingBox();
							return rect ? rect.y + rect.height : Infinity;
						})
						.toBeLessThanOrEqual(128);
					await lastClose.click();
					await expect(toasts).toHaveText(["3", "4"]);
				}
				const close = toasts
					.first()
					.getByRole("button", { name: hungarian ? "Bezárás" : "Close" });
				await close.click();
				await expect(toasts).toHaveText(width === 390 ? ["4"] : ["4", "5"]);

				const animations = await page.evaluate(
					() =>
						Reflect.get(window, "toastAnimations") as {
							duration: number;
							position: string;
						}[],
				);
				if (reduce) {
					expect(animations).toEqual([]);
				} else {
					expect(animations.map(({ duration }) => duration)).toContain(250);
					const exits = animations.filter(({ duration }) => duration === 150);
					expect(exits.length).toBeGreaterThanOrEqual(3);
					expect(exits.every(({ position }) => position === "absolute")).toBe(
						true,
					);
				}
			});
		});
	}
});

test.describe("Section index", () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test("Knowledge links keep the shared URL and support Back", async ({
		page,
	}) => {
		await login(page);
		await page.goto("/knowledge#memory");
		await waitForHydration(page);
		const documents = page.getByTestId("knowledge-section-documents");
		const memory = page.getByTestId("knowledge-section-memory");
		await expect(memory).toHaveAttribute("aria-current", "true");
		await documents.click();
		await expect(page).toHaveURL(/\/knowledge#documents$/);
		await expect(documents).toHaveAttribute("aria-current", "true");
		await memory.click();
		await expect(page).toHaveURL(/\?tab=memory#memory$/);
		await page.goBack();
		await expect(documents).toHaveAttribute("aria-current", "true");
		await page.goForward();
		await expect(memory).toHaveAttribute("aria-current", "true");
	});

	test("only the Knowledge column narrows when a file docks", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1280, height: 720 });
		const { cleanUpConversation, seedDocument } = await import(
			"./artifact-download-helpers"
		);
		const fixture = await seedDocument({ title: "Document for the dock" });
		try {
			await login(page);
			await ensureSidebarExpanded(page);
			await page.evaluate(() => localStorage.setItem("sidebarWidth", "480"));
			await page.goto("/knowledge");
			await waitForHydration(page);
			const nav = page.getByRole("navigation", {
				name: "Knowledge Base sections",
			});
			await expect(nav.getByRole("link", { name: "Documents" })).toBeVisible();
			await page.getByText(fixture.title, { exact: true }).click();
			await page
				.getByRole("button", {
					name: `Return ${fixture.title} to the docked workspace`,
				})
				.click();
			const trigger = nav.getByRole("button", { name: "Documents" });
			await expect(trigger).toBeVisible();
			await expect(page.getByTestId("documents-table-head")).toBeHidden();
			await trigger.click();
			const sheet = page.getByRole("dialog", { name: "Sections" });
			await expect(
				sheet.getByRole("link", { name: "Memory", exact: true }),
			).toBeVisible();
			await waitForMotionToSettle(page);
			const [content, panel] = await Promise.all([
				page.getByTestId("knowledge-scroller").boundingBox(),
				sheet.boundingBox(),
			]);
			if (!content || !panel)
				throw new Error("Missing knowledge column or sheet bounds");
			expect(Math.abs(panel.x - content.x)).toBeLessThan(2);
			expect(panel.x + panel.width).toBeLessThanOrEqual(
				content.x + content.width + 1,
			);
			await page.keyboard.press("Escape");
			await expect(trigger).toBeFocused();
			await page
				.getByRole("button", { name: "Close document workspace" })
				.click();
			await expect(nav.getByRole("link", { name: "Documents" })).toBeVisible();
		} finally {
			await cleanUpConversation(fixture.conversationId);
		}
	});

	test("the Knowledge sheet keeps its selection in Hungarian at 390px", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		const user = await createTourUser("hu");
		await login(page, user.email, user.password);
		await page.goto("/knowledge");
		await waitForHydration(page);
		const nav = page.getByRole("navigation", { name: "Tudásbázis szakaszai" });
		const trigger = nav.getByRole("button", { name: "Dokumentumok" });
		await trigger.click();
		const sheet = page.getByRole("dialog", { name: "Szakaszok" });
		await expect(
			sheet.getByRole("link", { name: "Dokumentumok" }),
		).toBeFocused();
		const memory = sheet.getByRole("link", { name: "Memória", exact: true });
		await expect(memory).toHaveCSS("min-height", "44px");
		await memory.click();
		const selected = nav.getByRole("button", { name: "Memória" });
		await expect(selected).toBeFocused();
		await expect(sheet).toBeHidden();
		await page.goBack();
		await expect(trigger).toBeVisible();
	});

	test("scroll mode preserves the hash during scrolling and keeps the selected row in view", async ({
		page,
	}) => {
		await login(page);
		await page.goto("/knowledge");
		await waitForHydration(page);
		const styles = await page
			.locator('link[rel="stylesheet"], style[data-vite-dev-id]')
			.evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""));
		const { buildUiKitFixture } = await import("./ui-kit-fixture");
		const bundle = await buildUiKitFixture("section-index");
		await page.route("**/__section-index-kit-fixture.js", (route) =>
			route.fulfill({ contentType: "text/javascript", body: bundle }),
		);
		await page.route("**/__section-index-kit-fixture", (route) =>
			route.fulfill({
				contentType: "text/html",
				body: `<!doctype html><html lang="en"><meta charset="utf-8">${styles}<body><script type="module" src="/__section-index-kit-fixture.js"></script></body></html>`,
			}),
		);
		await page.goto("/__section-index-kit-fixture#section-4");
		const nav = page.getByRole("navigation", { name: "Settings sections" });
		const second = nav.getByRole("link", { name: "Section 2", exact: true });
		await expect(nav.getByRole("link", { name: "Section 4" })).toHaveAttribute(
			"aria-current",
			"true",
		);
		await second.click();
		await expect(page).toHaveURL(/#section-2$/);
		await expect(second).toHaveAttribute("aria-current", "true");
		const scroller = page.locator("[data-page-column]");
		await expect
			.poll(() =>
				scroller.evaluate((node) => {
					const target = document.getElementById("section-2");
					return Math.round(
						(target?.getBoundingClientRect().top ?? 0) -
							node.getBoundingClientRect().top,
					);
				}),
			)
			.toBe(24);
		await page.getByRole("heading", { name: "Section 2", exact: true }).hover();
		await page.mouse.wheel(0, 10000);
		const last = nav.getByRole("link", { name: "Section 22", exact: true });
		await expect(last).toHaveAttribute("aria-current", "true");
		await expect(last).toBeInViewport();
		await expect(last).toContainText("999+");
		await expect(page).toHaveURL(/#section-2$/);
		await page.getByRole("button", { name: "Toggle side panel" }).click();
		const trigger = nav.getByRole("button", { name: "Section 22" });
		await trigger.click();
		const sheet = page.getByRole("dialog", { name: "Sections" });
		await expect(sheet.getByRole("link", { name: "Section 22" })).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(trigger).toBeFocused();
	});
});

test("the sidebar pair keeps a single row as the sidebar resizes", async ({
	page,
}) => {
	await login(page);
	for (const width of [240, 300, 480]) {
		await page.evaluate((width) => {
			localStorage.setItem("sidebarWidth", String(width));
		}, width);
		await page.reload({ waitUntil: "domcontentloaded" });
		await ensureSidebarExpanded(page);
		const pair = page.getByTestId("sidebar-link-pair");
		const knowledge = pair.getByRole("button", { name: "Open knowledge base" });
		const guide = pair.getByRole("button", { name: "Guide" });
		const knowledgeBox = await knowledge.boundingBox();
		const guideBox = await guide.boundingBox();
		expect(knowledgeBox).not.toBeNull();
		expect(guideBox).not.toBeNull();
		expect(knowledgeBox?.y).toBe(guideBox?.y);
		expect(knowledgeBox?.width).toBeCloseTo(guideBox?.width ?? 0, 0);
		expect(await pair.evaluate((row) => row.scrollWidth)).toBe(
			await pair.evaluate((row) => row.clientWidth),
		);
		if (width === 240) {
			await expect(knowledge.locator("svg")).toBeHidden();
			await expect(guide.locator("svg")).toBeHidden();
		} else {
			await expect(knowledge.locator("svg")).toBeVisible();
			await expect(guide.locator("svg")).toBeVisible();
		}
	}
});
