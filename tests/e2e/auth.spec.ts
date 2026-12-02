import { expect, test } from "@playwright/test";
import { loginThroughForm } from "./helpers";

test.describe("Authentication", () => {
	test("login page renders correctly", async ({ page }) => {
		await page.goto("/login");
		await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
		await expect(page.locator('[name="email"]')).toBeVisible();
		await expect(page.locator('[name="password"]')).toBeVisible();
		await expect(page.locator('button[type="submit"]')).toBeVisible();
		// Consistency pass: the first screen of the product carries the
		// wordmark, and the heading is on the serif title ramp.
		await expect(page.getByTestId("login-wordmark")).toBeVisible();
		await expect(page.getByTestId("login-wordmark")).toContainText("AlfyAI");
		const heading = page.getByRole("heading", { name: "Sign In" });
		await expect(heading).toHaveCSS("font-size", "24px");
		expect(
			await heading.evaluate((el) => getComputedStyle(el).fontFamily),
		).toContain("Libre Baskerville");
	});

	test("redirects unauthenticated users to login", async ({ page }) => {
		await page.goto("/");
		await expect(page).toHaveURL(/\/login/);
	});

	// A page request gets the login screen; an API request gets a 401 it can
	// act on. It used to get the same 303, which `fetch` follows — so the
	// caller was handed a 200 and the login page's HTML.
	//
	// The `x-session-expired` header is the discriminator the browser keys on,
	// and the one thing on this response that no other 401 in the app (a wrong
	// password on the login form, a wrong current password in Settings) can
	// carry. Pinned here because both halves of the client read it.
	test("answers an unauthenticated API call with 401 JSON, not a redirect", async ({
		request,
	}) => {
		const response = await request.get("/api/conversations", {
			maxRedirects: 0,
		});

		expect(response.status()).toBe(401);
		expect(response.headers()["content-type"]).toContain("application/json");
		expect(response.headers()["x-session-expired"]).toBe("1");
		expect(response.headers()["cache-control"]).toBe("private, no-store");
		expect(await response.json()).toMatchObject({ code: "session_expired" });
	});

	// The exception: an /api/ URL a person is looking at. A real navigation
	// carries Sec-Fetch-Mode: navigate, which page script cannot forge, so this
	// lands on the login screen rather than showing raw JSON in the viewport.
	test("sends a top-level navigation to an API URL to the login screen", async ({
		page,
	}) => {
		await page.goto("/api/knowledge/doc-1/download");
		await expect(page).toHaveURL(/\/login/);
	});

	test("keeps the public API routes reachable without a session", async ({
		request,
	}) => {
		const response = await request.get("/api/health", { maxRedirects: 0 });

		expect(response.status()).toBe(200);
	});

	// The client's half of the same contract — what the browser does with this
	// 401 — lives in tests/e2e/session-expiry.spec.ts, which owns the whole
	// signed-out surface (the row, its button, the announcement, the login
	// screen's explanation).

	test("shows error on invalid credentials", async ({ page }) => {
		await page.goto("/login");
		await page.waitForSelector('input[name="email"]', { state: "visible" });
		await page.fill('[name="email"]', "wrong@email.com");
		await page.fill('[name="password"]', "wrongpassword");
		await page.click('button[type="submit"]');
		await expect(page.locator('[role="alert"]')).toBeVisible({
			timeout: 10000,
		});
	});

	test("shows error on empty form submission", async ({ page }) => {
		await page.goto("/login");
		await page.waitForSelector('input[name="email"]', { state: "visible" });
		await page.fill('[name="email"]', " ");
		await page.fill('[name="password"]', " ");
		await page.click('button[type="submit"]');
		await expect(page.locator('[role="alert"]')).toBeVisible({
			timeout: 10000,
		});
	});

	test("logs in with valid credentials and redirects to app", async ({
		page,
	}) => {
		await loginThroughForm(page);
		await expect(page).toHaveURL("/");
		await expect(page.getByTestId("new-conversation")).toBeVisible({
			timeout: 10000,
		});
	});

	test("logs out successfully", async ({ page }) => {
		await loginThroughForm(page);
		await page.waitForURL("/");
		await page.getByRole("button", { name: "Account menu" }).click();
		await page.getByRole("menuitem", { name: "Log out" }).click();
		// ADR-0043 Slice 16: logout opens a ConfirmDialog before ending the
		// session; confirm it to proceed to /login.
		const confirmBtn = page.getByTestId("confirm-delete");
		if (await confirmBtn.isVisible().catch(() => false)) {
			await confirmBtn.click();
		}
		await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
	});

	// ADR-0043: logging out asks first on the phone as well.
	test("asks before logging out from the phone drawer", async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await loginThroughForm(page);
		await page.getByRole("button", { name: "Toggle sidebar" }).click();

		await page.getByRole("button", { name: "Account menu" }).click();
		await page.getByRole("menuitem", { name: "Log out" }).click();
		const confirmation = page.getByRole("dialog", { name: "Log out?" });
		await expect(confirmation).toBeVisible();

		// Cancelling keeps the session.
		await confirmation.getByRole("button", { name: "Cancel" }).click();
		await expect(confirmation).toBeHidden();
		await expect(page).toHaveURL("/");

		await page.getByRole("button", { name: "Account menu" }).click();
		await page.getByRole("menuitem", { name: "Log out" }).click();
		await page.getByTestId("confirm-delete").click();
		await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
	});
});
