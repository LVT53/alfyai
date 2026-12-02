import { expect, test } from "@playwright/test";
import { loginThroughForm } from "./helpers";

test("[public] remembers Magyar on the device and keeps the sign-in address", async ({
	page,
	browser,
}) => {
	const address = "/login?next=%2Fguide&session=expired";
	await page.goto(address);
	await expect(page.locator("html")).toHaveAttribute("lang", "en");

	await page.getByRole("link", { name: "Magyar" }).click();
	await expect(page).toHaveURL(new URL(address, page.url()).href);
	await expect(page.locator("html")).toHaveAttribute("lang", "hu");
	await expect(page.getByRole("link", { name: "Magyar" })).toHaveAttribute(
		"aria-current",
		"true",
	);
	await expect(
		page.getByRole("heading", { name: "Bejelentkezés" }),
	).toBeVisible();

	await page.reload();
	await expect(
		page.getByRole("heading", { name: "Bejelentkezés" }),
	).toBeVisible();

	const withoutPreference = await browser.newContext({
		locale: "hu-HU",
		javaScriptEnabled: false,
	});
	try {
		const englishPage = await withoutPreference.newPage();
		await englishPage.goto(page.url());
		await expect(
			englishPage.getByRole("heading", { name: "Sign in" }),
		).toBeVisible();
		await expect(englishPage.locator("html")).toHaveAttribute("lang", "en");
	} finally {
		await withoutPreference.close();
	}
});

test.describe("Login Page", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto("/login", { waitUntil: "domcontentloaded" });
		await expect(
			page.getByRole("button", { name: "Show password" }),
		).toBeVisible();
	});

	test("page loads with email and password fields", async ({ page }) => {
		await expect(page.locator('input[name="email"]')).toBeVisible();
		await expect(page.locator('input[type="password"]')).toBeVisible();
		await expect(page.getByLabel("Remember me")).toBeVisible();
		await expect(page.locator('button[type="submit"]')).toContainText(
			"Sign in",
		);
	});

	test("Soft sign-in button follows theme, focus, touch size and reduced motion", async ({
		browser,
		page,
	}) => {
		const submit = page.getByRole("button", { name: "Sign in" });
		await expect(submit).toBeEnabled();
		await expect(page.locator("main form")).toHaveCSS("row-gap", "16px");

		await page.setViewportSize({ width: 1440, height: 900 });
		await page.emulateMedia({
			colorScheme: "light",
			reducedMotion: "no-preference",
		});
		await expect(submit).toHaveCSS("background-color", "rgb(174, 86, 48)");
		await expect(submit).toHaveCSS("color", "rgb(255, 255, 255)");
		await expect(submit).toHaveCSS("min-height", "38px");
		await expect(submit).toHaveCSS("border-radius", "10px");
		await expect(submit).toHaveCSS(
			"transition-duration",
			"0.1s, 0.1s, 0.1s, 0.1s",
		);
		await page.getByLabel("Remember me").focus();
		await page.keyboard.press("Tab");
		await expect(submit).toBeFocused();
		await expect(submit).toHaveCSS("outline-width", "2px");
		await expect(submit).toHaveCSS("outline-color", "rgb(193, 95, 60)");

		await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
		await expect(submit).toHaveCSS("background-color", "rgb(184, 90, 51)");
		await expect(submit).toHaveCSS("color", "rgb(255, 255, 255)");
		await expect
			.poll(() =>
				submit.evaluate((button) =>
					Math.max(
						...getComputedStyle(button)
							.transitionDuration.split(",")
							.map((duration) => Number.parseFloat(duration)),
					),
				),
			)
			.toBeLessThan(0.001);

		for (const width of [640, 639, 390, 320]) {
			await page.setViewportSize({ width, height: 844 });
			await expect(submit).toHaveCSS(
				"min-height",
				width >= 640 ? "38px" : "44px",
			);
			const box = await submit.boundingBox();
			expect(box).toBeTruthy();
			expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
		}

		const touchTablet = await browser.newContext({
			hasTouch: true,
			viewport: { width: 768, height: 900 },
		});
		try {
			const tablet = await touchTablet.newPage();
			await tablet.goto(page.url());
			await expect(tablet.getByRole("button", { name: "Sign in" })).toHaveCSS(
				"min-height",
				"44px",
			);
		} finally {
			await touchTablet.close();
		}
	});

	test("remember me toggle is submitted with credentials", async ({ page }) => {
		const submitted: { body?: Record<string, unknown> } = {};

		await page.route("**/api/auth/login", async (route) => {
			submitted.body = route.request().postDataJSON() as Record<
				string,
				unknown
			>;
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					user: {
						id: "user-1",
						email: "admin@local",
						displayName: "Admin User",
					},
				}),
			});
		});

		await page.fill('input[name="email"]', "admin@local");
		await page.fill('input[type="password"]', "admin123");
		await page.getByLabel("Remember me").check();
		await page.click('button[type="submit"]');

		await expect.poll(() => submitted.body).toBeDefined();
		expect(submitted.body).toMatchObject({
			email: "admin@local",
			password: "admin123",
		});
		expect([true, "true", "on"]).toContain(submitted.body?.rememberMe);
	});

	test("submitting valid credentials redirects to main app", {
		tag: "@smoke",
	}, async ({ page }) => {
		// Fill in valid credentials
		await page.fill('input[name="email"]', "admin@local");
		await page.fill('input[type="password"]', "admin123");

		// Submit the form
		await page.click('button[type="submit"]');

		// Wait for navigation and check URL
		await expect(page).toHaveURL("/", { timeout: 15000 });
	});

	test("submitting invalid credentials shows error message", async ({
		page,
	}) => {
		// Fill in invalid credentials
		await page.fill('input[name="email"]', "admin@local");
		await page.fill('input[type="password"]', "wrongpassword");

		// Submit the form
		await page.click('button[type="submit"]');

		// Check for error message
		await expect(page.locator('[role="alert"]')).toBeVisible({
			timeout: 10000,
		});
		await expect(page.locator('[role="alert"]')).toContainText(
			"Wrong email or password.",
		);
	});

	test("the error line sits directly above the button you are about to press again", async ({
		page,
	}) => {
		await page.fill('input[name="email"]', "admin@local");
		await page.fill('input[type="password"]', "wrongpassword");
		await page.click('button[type="submit"]');

		const error = page.getByTestId("login-error");
		await expect(error).toBeVisible({ timeout: 10000 });

		// Below the "Remember me" checkbox, above the submit button — not
		// stranded between the fields and the checkbox.
		const rememberBox = page.getByLabel("Remember me");
		const submit = page.locator('button[type="submit"]');
		const [rememberRect, errorRect, submitRect] = await Promise.all([
			rememberBox.boundingBox(),
			error.boundingBox(),
			submit.boundingBox(),
		]);
		if (!rememberRect || !errorRect || !submitRect) {
			throw new Error("Expected all three elements to be laid out");
		}
		expect(errorRect.y).toBeGreaterThan(rememberRect.y);
		expect(errorRect.y + errorRect.height).toBeLessThanOrEqual(submitRect.y);
	});

	test("error message disappears when user starts typing again", async ({
		page,
	}) => {
		// Fill in invalid credentials and submit
		await page.fill('input[name="email"]', "admin@local");
		await page.fill('input[type="password"]', "wrongpassword");
		await page.click('button[type="submit"]');

		// Verify error is shown
		await expect(page.locator('[role="alert"]')).toBeVisible({
			timeout: 10000,
		});

		// Start typing in email field - error should disappear
		await page.fill('input[name="email"]', "a");
		// Wait for error to disappear
		await expect(page.locator('[role="alert"]')).not.toBeVisible({
			timeout: 10000,
		});
	});
});

test("[public] returns to the chat after a signed-out visit", async ({
	page,
	browser,
}) => {
	await loginThroughForm(page);
	const created = await page.request.post("/api/conversations", {
		data: { title: "P2 return address" },
	});
	expect(created.ok()).toBe(true);
	const body = await created.json();
	const chatPath = `/chat/${body.id}`;
	const context = await browser.newContext();
	try {
		const signedOut = await context.newPage();
		await signedOut.goto(new URL(chatPath, page.url()).href);
		expect(new URL(signedOut.url()).searchParams.get("next")).toBe(chatPath);
		await signedOut.locator("#email").fill("admin@local");
		await signedOut.locator("#password").fill("admin123");
		await signedOut.getByRole("button", { name: "Sign in" }).click();
		await expect(signedOut).toHaveURL(new URL(chatPath, page.url()).href);
	} finally {
		await context.close();
		await page.request.delete(`/api/conversations/${body.id}`);
	}
});

test("[public] counts down Retry-After and permits another try", async ({
	page,
}) => {
	await page.route("**/api/auth/login", (route) =>
		route.fulfill({
			status: 429,
			headers: { "Retry-After": "2" },
			json: { errorKey: "login.tooManyAttempts" },
		}),
	);
	await page.goto("/login");
	await expect(
		page.getByRole("button", { name: "Show password" }),
	).toBeVisible();
	await page.locator("#email").fill("someone@example.com");
	await page.locator("#password").fill("password");
	const submit = page.getByRole("button", { name: "Sign in" });
	await submit.click();
	await expect(
		page.getByTestId("login-error").locator(".notice-text"),
	).toHaveText("Too many tries. Wait 2 seconds, then try again.");
	await expect(submit).toBeDisabled();
	await expect(
		page.getByTestId("login-error").locator(".notice-text"),
	).toHaveText("Too many tries. Wait 1 seconds, then try again.");
	await expect(submit).toBeEnabled();
});

test("[public] submits the password form in Hungarian without JavaScript", async ({
	page,
	browser,
}) => {
	await page.goto("/login");
	const context = await browser.newContext({ javaScriptEnabled: false });
	try {
		const native = await context.newPage();
		await native.goto(new URL("/login?lang=hu&next=%2Fguide", page.url()).href);
		await native.locator("#email").fill("admin@local");
		await native.locator("#password").fill("invalid");
		await native.getByRole("button", { name: "Bejelentkezés" }).click();
		await expect(native.getByTestId("login-error")).toHaveText(
			"Hibás e-mail-cím vagy jelszó.",
		);
		await native.locator("#email").fill("admin@local");
		await native.locator("#password").fill("admin123");
		await native.getByRole("button", { name: "Bejelentkezés" }).click();
		await expect(native).toHaveURL(new URL("/guide", page.url()).href);
	} finally {
		await context.close();
	}
});
