import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

test.describe("Public pages", { tag: "@public" }, () => {
	test("keeps the About page and its example accessible in Hungarian", async ({
		page,
	}) => {
		const response = await page.goto("/about?lang=hu");
		expect(response?.status()).toBe(200);
		await expect(page.locator("html")).toHaveAttribute("lang", "hu");
		await expect(
			page.getByRole("heading", { name: "Személyes AI-asszisztens" }),
		).toBeVisible();
		await expect(
			page.getByRole("figure", { name: "Példabeszélgetés" }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "AlfyAI megnyitása" }),
		).toHaveAttribute("href", "/login");

		await page.getByRole("link", { name: "English" }).click();
		await expect(
			page.getByRole("heading", { name: "Your AI assistant" }),
		).toBeVisible();
	});

	test("jumps from the desktop privacy index and preserves a shareable section link", async ({
		page,
	}) => {
		const response = await page.goto("/privacy");
		expect(response?.status()).toBe(200);
		await waitForHydration(page);

		const index = page.getByRole("navigation", {
			name: "Privacy policy sections",
		});
		const sectionName = "Google user data";
		const link = index.getByRole("link", { name: sectionName, exact: true });
		const heading = page.getByRole("heading", {
			name: sectionName,
			exact: true,
		});
		await link.click();
		await expect(page).toHaveURL(/#googleData$/);
		await expect(heading).toBeInViewport();
		await expect(link).toHaveAttribute("aria-current", "true");
		await page.reload();
		await waitForHydration(page);
		await expect(heading).toBeInViewport();
	});

	test("offers the current privacy section in a phone sheet", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/privacy");
		await waitForHydration(page);
		const index = page.getByRole("navigation", {
			name: "Privacy policy sections",
		});
		await index.getByRole("button", { name: "Information we collect" }).click();
		const sheet = page.getByRole("dialog", { name: "Sections" });
		await expect(sheet).toBeVisible();
		await sheet
			.getByRole("link", { name: "Google user data", exact: true })
			.click();
		await expect(sheet).toBeHidden();
		await expect(
			index.getByRole("button", { name: "Google user data", exact: true }),
		).toBeFocused();
		await expect(
			page.getByRole("heading", { name: "Google user data", exact: true }),
		).toBeInViewport();
	});
});
