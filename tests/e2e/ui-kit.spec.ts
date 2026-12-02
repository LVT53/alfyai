import { expect, type Locator, type Page, test } from "@playwright/test";
import { createProject } from "../../src/lib/server/services/projects";
import { createTourUser, markToursSeen } from "./artifact-tours-helpers";
import {
	ensureSidebarExpanded,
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
				const password = page.getByLabel(
					hungarian ? "Jelenlegi jelszó" : "Current password",
					{
						exact: true,
					},
				);

				for (const field of [name, select, password]) {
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
				const longName = "Árvíztűrő tükörfúrógép".repeat(4).slice(0, 80);
				await name.fill(longName);
				await expect(name).toHaveValue(longName);

				await password.fill("secret");
				await page.keyboard.press("Tab");
				const eye = page
					.getByRole("button", {
						name: hungarian ? "Jelszó megjelenítése" : "Show password",
						exact: true,
					})
					.and(page.locator(":focus"));
				await expect(eye).toBeFocused();
				await expect(eye).toHaveCSS("height", "44px");
				await expect(eye).toHaveCSS("width", "44px");
				await expect(eye).toHaveAttribute("aria-pressed", "false");
				await page.keyboard.press("Space");
				await expect(eye).toHaveAttribute(
					"title",
					hungarian ? "Jelszó elrejtése" : "Hide password",
				);
				await expect(eye).toHaveAttribute("aria-pressed", "true");
				await expect(password).toHaveAttribute("type", "text");
				await expect(password).toHaveValue("secret");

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
				});
				await expect(sendWithEnter).toBeVisible();
				await expect(sendWithEnter).toHaveCSS("width", "44px");
				await expect(sendWithEnter).toHaveCSS(
					"height",
					width < 640 ? "44px" : "24px",
				);
				expect(
					await sendWithEnter.evaluate(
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
