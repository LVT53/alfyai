import { expect, test } from "@playwright/test";
import { ensureSidebarExpanded, login, waitForHydration } from "./helpers";

const unknownPath = "/missing-page/with-a-typo";

test.describe("Errors", { tag: "@public" }, () => {
	test("keeps the desktop sidebar as it was and omits the composer on an unknown page", async ({
		page,
	}) => {
		await login(page);
		await ensureSidebarExpanded(page);

		const collapse = page.getByRole("button", { name: "Collapse sidebar" });
		const expand = page.getByRole("button", { name: "Expand sidebar" });
		await collapse.click();
		await expect(expand).toBeVisible();

		const first = await page.goto(unknownPath);
		expect(first?.status()).toBe(404);
		await expect(
			page.getByRole("heading", { name: "This page doesn't exist" }),
		).toBeVisible();
		await expect(page.getByTestId("message-input")).toHaveCount(0);
		await waitForHydration(page);
		await expect(expand).toBeVisible();

		await expand.click();
		await expect(collapse).toBeVisible();
		const second = await page.goto(unknownPath);
		expect(second?.status()).toBe(404);
		await waitForHydration(page);
		await expect(collapse).toBeVisible();
		await page.getByRole("link", { name: "Go home" }).click();
		await expect(page.getByTestId("message-input")).toBeVisible();
	});

	test("shows a real chat 404 at the original address", async ({ page }) => {
		await login(page);
		await page.setViewportSize({ width: 390, height: 844 });
		const path = "/chat/unknown-conversation";
		const response = await page.goto(path);
		expect(response?.status()).toBe(404);
		await expect(page).toHaveURL(path);
		await expect(
			page.getByRole("heading", { name: "This chat doesn't exist" }),
		).toBeVisible();
		await expect(page.getByText("It may have been deleted.")).toBeVisible();
		await waitForHydration(page);
		await expect(
			page.getByRole("button", { name: "Toggle sidebar" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Chat options" }),
		).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: "Start an incognito chat" }),
		).toHaveCount(0);
	});

	test("returns genuine HTTP statuses on direct authenticated requests", async ({
		page,
	}) => {
		await login(page);
		for (const [path, status] of [
			["/", 200],
			[unknownPath, 404],
			["/chat/unknown-conversation", 404],
			["/projects/unknown-project", 404],
		] as const) {
			const response = await page.request.get(path, { maxRedirects: 0 });
			expect(response.status(), path).toBe(status);
			expect(response.headers()["cache-control"]).toContain("no-store");
		}
	});

	test("keeps the original address through sign-in", async ({ page }) => {
		const deepLink = `${unknownPath}?filter=recent`;
		await page.goto(deepLink);
		const loginUrl = new URL(page.url());
		expect(loginUrl.pathname).toBe("/login");
		expect(loginUrl.searchParams.get("next")).toBe(deepLink);
	});

	test("leaves unknown API addresses out of the app shell", async ({
		page,
	}) => {
		await login(page);
		const response = await page.goto("/api/path-that-does-not-exist");
		expect(response?.status()).toBe(404);
		await expect(page.locator("header.public-bar")).toBeVisible();
		await expect(page.locator("aside.sidebar-panel")).toHaveCount(0);
	});
});
