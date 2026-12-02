import { expect, test } from "@playwright/test";
import { createTourUser } from "./artifact-tours-helpers";
import { login, waitForHydration, waitForMotionToSettle } from "./helpers";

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
