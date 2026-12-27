import { expect, type Page, test } from "@playwright/test";
import { createTourUser } from "./artifact-tours-helpers";
import { createEmptyConversation, login, waitForHydration } from "./helpers";
import { plantMemoryAccount, removeMemoryAccounts } from "./memory-helpers";

/**
 * What an administrator is told about people's Memory without opening the page:
 * the band on Home and in a chat, and the mark and number in Administration's
 * menu. The e2e servers keep the worker off, so one waiting message is enough
 * for "stopped learning", and one refused message for an account in trouble.
 */

const made: string[] = [];
const plant = (
	name: string,
	...chats: Parameters<typeof plantMemoryAccount>[1]
) => made.push(plantMemoryAccount(name, chats).userId);

async function signInAs(page: Page, role: "admin" | "user") {
	const person = await createTourUser("en", role);
	made.push(person.id);
	await login(page, person.email, person.password);
}

/** How many accounts need attention now, a chat of another spec's included. */
async function accountsInTrouble(page: Page): Promise<number> {
	const response = await page.request.get("/api/admin/memory-health?summary=1");
	expect(response.ok()).toBe(true);
	return (await response.json()).overall.needsAttention;
}

const troubleTitle = (count: number) =>
	`Memory needs attention for ${count} ${count === 1 ? "account" : "accounts"}`;

async function openHome(page: Page) {
	await page.goto("/");
	await waitForHydration(page);
	await expect(page.getByTestId("home-board")).toBeVisible();
}

test.afterEach(() => removeMemoryAccounts(made.splice(0)));

test("tells an administrator on Home and in a chat, one thing at a time, until it is dismissed", async ({
	page,
}) => {
	plant("Waiting Reader", "blocking", "waiting");
	await signInAs(page, "admin");
	const count = await accountsInTrouble(page);
	const band = page.getByTestId("memory-attention-band");
	const dismiss = band.getByRole("button", { name: "Dismiss" });

	await openHome(page);
	await expect(band).toHaveCount(1);
	await expect(band).toContainText("Memory has stopped learning");
	const chat = await createEmptyConversation(page, "A chat with a notice");
	await page.goto(`/chat/${chat}`);
	await expect(band).toContainText("Memory has stopped learning");

	// Dismissing what stops everybody does not hide the accounts in trouble.
	await dismiss.click();
	await expect(band).toContainText(troubleTitle(count));
	await dismiss.click();
	await expect(band).toHaveCount(0);

	// It stays away through a reload and on Home …
	await openHome(page);
	await expect
		.poll(() =>
			page.evaluate(() =>
				sessionStorage.getItem("alfyai:degraded-capabilities:dismissed:memory"),
			),
		)
		.toBe(JSON.stringify({ off: 1, accounts: count }));
	await expect(band).toHaveCount(0);

	// … until one more account is in trouble.
	plant("Second Reader", "blocking");
	const asked = page.waitForResponse((response) =>
		response.url().includes("/api/admin/memory-health?summary=1"),
	);
	await openHome(page);
	expect((await asked).status()).toBe(200);
	await expect(band).toContainText(troubleTitle(count + 1));

	await page.getByTestId("memory-attention-link").click();
	await expect(page).toHaveURL(/\/admin#memory$/);
	await expect(page.getByTestId("system-page-memory")).toBeVisible();
});

test("marks Administration's Memory item with the trouble and the number of accounts", async ({
	page,
}) => {
	plant("Marked Reader", "blocking", "waiting");
	await signInAs(page, "admin");
	const count = await accountsInTrouble(page);
	await page.goto("/admin");
	const item = page.getByTestId("admin-section-memory");
	// Known without opening the page.
	await expect(item.locator(".section-index-count")).toHaveText(String(count));
	await expect(item.locator(".section-index-mark")).toBeVisible();
	await expect(item).toHaveAccessibleName("Memory");
	await expect(item).toHaveAccessibleDescription(
		`Memory has stopped learning ${count}`,
	);
});

test("asks and tells a member nothing", async ({ page }) => {
	plant("Hidden Reader", "blocking", "waiting");
	const asked: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("/api/admin/")) asked.push(request.url());
	});
	await signInAs(page, "user");
	await openHome(page);
	const chat = await createEmptyConversation(page, "A member's chat");
	await page.goto(`/chat/${chat}`);
	await expect(page.getByTestId("message-input")).toBeEnabled();
	await expect(page.getByTestId("memory-attention-band")).toHaveCount(0);
	expect(asked).toEqual([]);
});
