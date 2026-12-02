import { expect, test } from "@playwright/test";
import {
	loginThroughForm,
	waitForHydration,
	waitForMotionToSettle,
} from "./helpers";

/**
 * What the app does once the server stops accepting this tab's session.
 *
 * Before the session gate learned to answer API calls in their own language,
 * an expired session was silent: every call was redirected to the login page,
 * `fetch` followed the redirect, and callers parsed HTML as their payload —
 * models vanished, lists emptied, sends failed on a parse error, and nothing
 * on screen said why.
 */

/** Replaces the good cookie with one the server will refuse, as expiry does. */
async function killSessionServerSide(page: import("@playwright/test").Page) {
	await page.context().addCookies([
		{
			name: "session",
			value: "expired-session-token-for-e2e",
			url: page.url(),
		},
	]);
}

test.describe("Expired session", () => {
	test("shows only the signed-out band above the action that was refused", async ({
		page,
	}) => {
		await loginThroughForm(page);
		await waitForHydration(page);

		// Nothing to see while the session is good.
		await expect(page.getByTestId("session-expired-notice")).toBeHidden();

		await killSessionServerSide(page);

		// A real action, in the page the user is already looking at: opening
		// workspace search runs a search against the API.
		await page
			.getByRole("button", { name: "Search chats, memory, documents and more" })
			.click();

		const notice = page.getByTestId("session-expired-notice");
		await expect(notice).toBeVisible({ timeout: 15000 });
		await expect(notice).toContainText("You have been signed out");
		await expect(
			notice.getByRole("button", { name: /Sign in again/ }),
		).toBeVisible();

		await expect(notice).toHaveAttribute("role", "alert");
		await expect(
			page.locator("main").getByTestId("session-expired-notice"),
		).toHaveCount(1);

		for (const width of [320, 390, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			await waitForMotionToSettle(page);
			const band = await notice.boundingBox();
			const main = await page.locator("main").boundingBox();
			const reserve = await page.locator("main .notice-reserve").boundingBox();
			if (!band || !main || !reserve)
				throw new Error("Missing signed-out band or main column");
			expect(band.x).toBeGreaterThanOrEqual(main.x);
			expect(band.x + band.width).toBeLessThanOrEqual(main.x + main.width);
			expect(reserve.y + reserve.height).toBeGreaterThanOrEqual(
				band.y + band.height - 1,
			);
		}
		await expect(page.getByTestId("toast-entry")).toHaveCount(0);
	});

	// The other way in, and the other cause: no cookie at all rather than a bad
	// one, and the shell's own background refresh rather than something the
	// user pressed. The shell refreshes the conversation list whenever the
	// window regains focus — an ordinary API call through the shared HTTP
	// layer, and the most likely way a user actually meets an expired session.
	test("raises the row when the shell's own refresh is refused", async ({
		page,
		context,
	}) => {
		await loginThroughForm(page);
		await waitForHydration(page);

		await context.clearCookies();
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));

		await expect(page.getByTestId("session-expired-notice")).toBeVisible({
			timeout: 15000,
		});
		// And the tab stays where it is. A background refresh being refused is
		// not a reason to throw away whatever the user was in the middle of —
		// signing in from another tab heals this one on the next request.
		await expect(page).not.toHaveURL(/\/login/);
	});

	test("sends the user to a login screen that explains itself", async ({
		page,
	}) => {
		await loginThroughForm(page);
		await page.goto("/guide");
		await waitForHydration(page);
		await killSessionServerSide(page);

		await page
			.getByRole("button", { name: "Search chats, memory, documents and more" })
			.click();
		await expect(page.getByTestId("session-expired-notice")).toBeVisible({
			timeout: 15000,
		});

		// The band is actionable above the search it interrupted.
		await expect(page.getByTestId("toast-entry")).toHaveCount(0);
		await page.getByTestId("session-expired-sign-in").click();

		await expect(page).toHaveURL(/\/login\?session=expired&next=%2Fguide/);
		await expect(page.getByTestId("login-session-expired")).toContainText(
			"Your session ended",
		);
		await page.locator("#email").fill("admin@local");
		await page.locator("#password").fill("admin123");
		await page.getByRole("button", { name: "Sign in" }).click();
		await expect(page).toHaveURL("/guide");
	});

	test("explains itself on a page navigation made with a dead session", async ({
		page,
	}) => {
		await loginThroughForm(page);
		await killSessionServerSide(page);

		await page.goto("/", { waitUntil: "domcontentloaded" });

		await expect(page).toHaveURL(/\/login\?session=expired&next=%2F/);
		await expect(page.getByTestId("login-session-expired")).toBeVisible();
	});

	test("does not explain anything to a visitor who was never signed in", async ({
		page,
	}) => {
		await page.context().clearCookies();

		await page.goto("/", { waitUntil: "domcontentloaded" });

		await expect(page).toHaveURL(/\/login\?next=%2F$/);
		await expect(page.getByTestId("login-session-expired")).toBeHidden();
	});
});

test("an authenticated response held across expiry cannot clear the signed-out band", async ({
	page,
}) => {
	await loginThroughForm(page);
	await waitForHydration(page);

	let release!: () => void;
	const released = new Promise<void>((done) => {
		release = done;
	});
	let captured!: () => void;
	const held = new Promise<void>((done) => {
		captured = done;
	});
	await page.route(
		"**/api/conversations",
		async (route) => {
			const response = await route.fetch();
			expect(response.status()).toBe(200);
			captured();
			await released;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);

	try {
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await held;
		await killSessionServerSide(page);
		await page
			.getByRole("button", { name: "Search chats, memory, documents and more" })
			.click();
		const notice = page.getByTestId("session-expired-notice");
		await expect(notice).toBeVisible();
		await expect(page.getByTestId("toast-entry")).toHaveCount(0);

		const oldResponse = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === "/api/conversations" &&
				response.status() === 200,
		);
		release();
		await (await oldResponse).finished();
		// The response's fetch continuations and Svelte effects settle before
		// this frame. Then make another real API action with the dead cookie.
		await page.evaluate(
			() => new Promise<void>((done) => requestAnimationFrame(() => done())),
		);
		await expect(notice).toBeVisible();
		const refused = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === "/api/workspace-search" &&
				response.status() === 401,
		);
		await page
			.getByRole("searchbox", {
				name: "Search chats, memory, documents and more",
				exact: true,
			})
			.fill("still signed out");
		await (await refused).finished();
		await expect(notice).toBeVisible();
		await expect(page.getByTestId("toast-entry")).toHaveCount(0);
	} finally {
		release();
		await page.unrouteAll({ behavior: "wait" });
	}
});
