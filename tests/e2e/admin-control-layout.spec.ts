import { expect, type Locator, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { users } from "../../src/lib/server/db/schema";
import { createTourUser } from "./artifact-tours-helpers";
import { login, selectAdministrationSection } from "./helpers";

async function expectPlaceholderFits(input: Locator) {
	await expect(input).toBeVisible();
	const fits = await input.evaluate((element: HTMLInputElement) => {
		const style = getComputedStyle(element);
		const context = document.createElement("canvas").getContext("2d");
		if (!context) throw new Error("Cannot measure placeholder");
		context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
		const room =
			element.clientWidth -
			parseFloat(style.paddingLeft) -
			parseFloat(style.paddingRight);
		return context.measureText(element.placeholder).width <= room;
	});
	expect(fits).toBe(true);
}

async function expectKitSearch(input: Locator) {
	await expect(input).toBeVisible();
	const aligned = await input.evaluate((element) => {
		const icon = element
			.closest(".search")
			?.querySelector("svg")
			?.getBoundingClientRect();
		const field = element.getBoundingClientRect();
		return (
			icon &&
			icon.right <= field.left &&
			icon.top >= field.top &&
			icon.bottom <= field.bottom
		);
	});
	expect(aligned).toBe(true);
}

for (const width of [390, 1440]) {
	test.describe(`admin controls at ${width}px`, () => {
		test.use({
			viewport: { width, height: width === 390 ? 844 : 900 },
			hasTouch: width === 390,
			isMobile: width === 390,
		});
		for (const language of ["en", "hu"] as const) {
			for (const theme of ["light", "dark"] as const) {
				test(`analytics filters, configuration search and tabs in ${language}, ${theme}`, async ({
					page,
				}) => {
					const admin = await createTourUser(language, "admin");
					await db.update(users).set({ theme }).where(eq(users.id, admin.id));
					await login(page, admin.email, admin.password);
					const analyticsResponse = await page.request.get("/api/analytics");
					expect(analyticsResponse.ok()).toBe(true);
					const analytics = await analyticsResponse.json();
					await page.route("**/api/analytics*", (route) =>
						route.fulfill({
							json: {
								...analytics,
								perUser: [
									{
										userId: admin.id,
										email: admin.email,
										displayName: "Review",
										messageCount: 2,
										conversationCount: 1,
										modelCalls: 1,
										totalTokens: 45,
										totalCostUsd: 0,
									},
								],
							},
						}),
					);
					await page.goto("/admin#by-model");
					const filters = page.locator(".system-analytics-filters");
					await expect(filters.locator(".select select")).toHaveCount(3);
					const sizes = await filters.locator("select").evaluateAll((fields) =>
						fields.map((field) => ({
							width: field.getBoundingClientRect().width,
							height: field.getBoundingClientRect().height,
							font: parseFloat(getComputedStyle(field).fontSize),
						})),
					);
					expect(
						Math.max(...sizes.map((s) => s.width)) -
							Math.min(...sizes.map((s) => s.width)),
					).toBeLessThan(2);
					const clippedLabels = await filters
						.locator("select")
						.evaluateAll((fields) =>
							fields
								.filter((field) => {
									const style = getComputedStyle(field);
									const ctx = document.createElement("canvas").getContext("2d");
									if (!ctx) throw new Error("Cannot measure select label");
									ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
									return (
										ctx.measureText(field.selectedOptions[0].text).width >
										field.clientWidth -
											parseFloat(style.paddingLeft) -
											parseFloat(style.paddingRight)
									);
								})
								.map((field) => field.selectedOptions[0].text),
						);
					expect(clippedLabels).toEqual([]);
					const retired = filters.locator("label:has(input[type=checkbox])");
					await expect(retired.getByRole("checkbox")).toHaveCSS(
						"appearance",
						"none",
					);
					if (width === 390) {
						expect(sizes.every((s) => s.height >= 44 && s.font >= 16)).toBe(
							true,
						);
						expect(
							(await retired.boundingBox())?.height,
						).toBeGreaterThanOrEqual(44);
					}
					await selectAdministrationSection(page, "by-user");
					const byUser = page.locator("#system-analytics-byuser-panel");
					await expectKitSearch(byUser.getByRole("searchbox"));
					await expect(byUser.getByRole("checkbox").first()).toHaveCSS(
						"appearance",
						"none",
					);
					await selectAdministrationSection(page, "advanced");
					const scoped = page.getByTestId("advanced-filter");
					await expectPlaceholderFits(page.getByTestId("system-search"));
					await expectPlaceholderFits(scoped);
					await expectKitSearch(scoped);
					await expect(
						page.locator(".card").filter({ has: scoped }),
					).toBeVisible();
					const group = page.getByTestId("advanced-group-limits");
					if (width === 390)
						expect(
							(await group.locator(".sys-group-head").boundingBox())?.height,
						).toBeGreaterThanOrEqual(44);
					await selectAdministrationSection(page, "diagnostics");
					const tab = page.locator("#sys-tab-effectiveConfig");
					await expect(tab).toBeVisible();
					const item = tab.locator("..");
					await page.emulateMedia({ reducedMotion: "reduce" });
					await expect(item).toHaveCSS("transition-property", "none");
					await page.emulateMedia({ reducedMotion: "no-preference" });
					await expect(item).toHaveCSS(
						"transition-property",
						"background-color, color",
					);
					expect(
						await tab.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
					).toBe(true);
					if (width === 1440) {
						await page.mouse.move(0, 0);
						const initial = await item.evaluate(
							(el) => getComputedStyle(el).backgroundColor,
						);
						await tab.hover();
						await expect(item).not.toHaveCSS("background-color", initial);
						await tab.click();
					} else await tab.tap();
					const config = page.getByTestId("effective-config-section");
					await expect(config).toHaveClass(/card/);
					await expectKitSearch(config.getByRole("searchbox"));
					await expect(
						config.locator("tbody tr td:first-child").first(),
					).toHaveCSS("white-space", "nowrap");
				});
			}
		}
	});
}
