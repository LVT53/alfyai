import { expect, test } from "@playwright/test";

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
		await expect(page.getByLabel("Email address")).toBeVisible();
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
		let submittedBody: Record<string, unknown> | null = null;

		await page.route("**/api/auth/login", async (route) => {
			submittedBody = route.request().postDataJSON() as Record<string, unknown>;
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

		await expect.poll(() => submittedBody).not.toBeNull();
		expect(submittedBody).toMatchObject({
			email: "admin@local",
			password: "admin123",
		});
		expect([true, "true", "on"]).toContain(submittedBody?.rememberMe);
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
			"Invalid email or password",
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
