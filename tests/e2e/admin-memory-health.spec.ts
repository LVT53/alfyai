import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	memoryDeliveryJobs,
	memoryWorkerLanes,
	users,
} from "../../src/lib/server/db/schema";
import { createTourUser } from "./artifact-tours-helpers";
import {
	login,
	selectAdministrationSection,
	waitForHydration,
	waitForStableBoundingBox,
} from "./helpers";
import {
	type PlantedChat,
	type PlantedMemory,
	plantMemoryAccount,
	removeMemoryAccounts,
} from "./memory-helpers";

/**
 * Administration's Memory page over the real routes and real rows. The e2e
 * servers keep the Memory worker off, so nothing here moves by itself: what a
 * row says after a button is what that button did.
 */

const BEHIND = 35;
const made: string[] = [];

function plant(name: string, chats: PlantedChat[]): PlantedMemory {
	const account = plantMemoryAccount(name, chats);
	made.push(account.userId);
	return account;
}

/** An account whose first chat after a learned one holds up all the later ones. */
const plantBlocked = (name: string, behind = BEHIND) =>
	plant(name, [
		"learned",
		"blocking",
		...Array.from({ length: behind }, () => "waiting" as const),
	]);

async function signInAsAdmin(page: Page, language: "en" | "hu" = "en") {
	const admin = await createTourUser(language, "admin");
	made.push(admin.id);
	await login(page, admin.email, admin.password);
}

async function openMemoryPage(page: Page) {
	await page.goto("/admin#memory");
	await waitForHydration(page);
	await expect(page.getByTestId("memory-accounts")).toBeVisible();
}

const rowOf = (page: Page, { userId }: PlantedMemory) =>
	page.locator(`[data-testid="memory-account-row"][data-user-id="${userId}"]`);
const stateOf = (page: Page, account: PlantedMemory) =>
	rowOf(page, account).getByTestId("memory-account-state");

async function openAccount(page: Page, account: PlantedMemory) {
	await rowOf(page, account).getByRole("button").click();
	const detail = page.getByTestId("memory-account-detail");
	await expect(detail).toBeVisible();
	return detail;
}

const closeAccount = (page: Page) =>
	page.getByRole("button", { name: "Close", exact: true }).last().click();

/** Presses the button, answers the question, and waits for the route's own answer. */
async function act(
	page: Page,
	detail: Locator,
	action: "retry" | "repair" | "clear" | "pause" | "resume",
	confirm?: string,
) {
	const answered = page.waitForResponse(
		(response) =>
			response.url().endsWith("/actions") &&
			response.request().method() === "POST",
	);
	await detail.getByTestId(`memory-action-${action}`).click();
	if (confirm)
		await page.getByRole("button", { name: confirm, exact: true }).click();
	const response = await answered;
	expect(response.status()).toBe(200);
	expect(response.request().postDataJSON()).toEqual({ action });
}

const jobsOf = ({ userId }: PlantedMemory) =>
	db
		.select()
		.from(memoryDeliveryJobs)
		.where(eq(memoryDeliveryJobs.userId, userId))
		.orderBy(memoryDeliveryJobs.createdAt)
		.all();

test.afterEach(() => {
	removeMemoryAccounts(made.splice(0));
});

test("shows who is stuck and tries a failed message again @smoke", async ({
	page,
}) => {
	const blocked = plantBlocked("Blocked Reader");
	const fine = plant("Fine Reader", ["learned"]);
	await signInAsAdmin(page);
	await openMemoryPage(page);

	// Everybody first: the switch is off here, and that outranks any account.
	await expect(page.getByTestId("memory-headline")).toContainText(
		"Memory is not learning: it is switched off",
	);
	const attention = page.getByTestId("memory-accounts-attention");
	const others = page.getByTestId("memory-accounts-others");
	await expect(attention.locator(rowOf(page, blocked))).toBeVisible();
	await expect(stateOf(page, blocked)).toHaveText("Something failed");
	await expect(others.locator(rowOf(page, fine))).toBeVisible();
	await expect(stateOf(page, fine)).toHaveText("Up to date");

	const detail = await openAccount(page, blocked);
	await expect(detail.getByTestId("memory-account-explain")).toBeVisible();
	await expect(detail.getByTestId("memory-problem")).toHaveCount(1);
	await expect(detail.getByTestId("memory-problem")).toContainText(
		"This could not be learned",
	);
	await expect(detail.getByTestId("memory-problem")).toContainText(
		"1 message · failed",
	);
	await expect(
		detail.locator(".meta-row").filter({ hasText: "Waiting" }).first(),
	).toContainText(String(BEHIND));

	await act(page, detail, "retry");
	await expect(page.getByTestId("memory-action-result")).toContainText(
		"1 item will be tried again.",
	);
	await expect(detail.getByTestId("memory-account-dialog-state")).toHaveText(
		"Waiting",
	);
	await expect(detail.getByTestId("memory-problems")).toHaveCount(0);
	await expect(detail.getByTestId("memory-action-retry")).toHaveCount(0);
	await closeAccount(page);
	await expect(detail).toHaveCount(0);
	await expect(others.locator(rowOf(page, blocked))).toBeVisible();
	await expect(stateOf(page, blocked)).toHaveText("Waiting");
	// Only its own job was queued again, in its old place.
	expect(
		jobsOf(blocked).filter(({ status }) => status === "queued"),
	).toHaveLength(BEHIND + 1);
});

test("repairs, clears, pauses and resumes, each after its own question", async ({
	page,
}) => {
	const blocked = plantBlocked("Repair Reader", 2);
	const deleted = plant("Clear Reader", ["waiting", "withdrawn", "withdrawn"]);
	await signInAsAdmin(page);
	await openMemoryPage(page);

	await test.step("repair", async () => {
		const detail = await openAccount(page, blocked);
		await detail.getByTestId("memory-action-repair").click();
		await expect(
			page.getByRole("dialog", { name: "Repair Repair Reader's Memory?" }),
		).toContainText("What Hindsight kept from 1 failed message is taken out");
		// Asking is not doing.
		await page.getByRole("button", { name: "Cancel", exact: true }).click();
		expect(jobsOf(blocked).some(({ kind }) => kind === "bank_repair")).toBe(
			false,
		);
		await act(page, detail, "repair", "Repair");
		await expect(page.getByTestId("memory-action-result")).toContainText(
			"The repair of 1 message has been asked for. It runs by itself.",
		);
		await expect(detail.getByTestId("memory-action-repair")).toHaveCount(0);
		await closeAccount(page);
		// The worker is off, so the row does not claim that a repair is under way.
		await expect(stateOf(page, blocked)).toHaveText("Something failed");
		expect(
			jobsOf(blocked).filter(({ kind }) => kind === "bank_repair"),
		).toEqual([expect.objectContaining({ status: "queued" })]);
	});

	await test.step("clear", async () => {
		const detail = await openAccount(page, deleted);
		await act(page, detail, "clear", "Clear");
		await expect(page.getByTestId("memory-action-result")).toContainText(
			"2 messages were cleared away.",
		);
		await expect(detail.getByTestId("memory-action-clear")).toHaveCount(0);
		await expect(stateOf(page, deleted)).toHaveText("Waiting");
		expect(jobsOf(deleted).map(({ status }) => status)).toEqual([
			"queued",
			"cancelled",
			"cancelled",
		]);
	});

	await test.step("pause and resume", async () => {
		const detail = page.getByTestId("memory-account-detail");
		await act(page, detail, "pause", "Pause");
		await expect(page.getByTestId("memory-action-result")).toContainText(
			"Paused. Nothing new is learned until you resume.",
		);
		await expect(detail.getByTestId("memory-account-dialog-state")).toHaveText(
			"Paused",
		);
		await expect(detail.getByTestId("memory-action-pause")).toHaveCount(0);
		// The pressed button is gone: the focus is on what happened, not lost.
		await expect(page.getByTestId("memory-action-result")).toBeFocused();
		const lane = () =>
			db
				.select()
				.from(memoryWorkerLanes)
				.where(eq(memoryWorkerLanes.userId, deleted.userId))
				.get();
		expect(lane()?.pausedAt).toBeInstanceOf(Date);
		// The person's own switch is another thing.
		expect(
			db.select().from(users).where(eq(users.id, deleted.userId)).get()
				?.memoryEnabled,
		).toBe(true);
		await closeAccount(page);
		await expect(stateOf(page, deleted)).toHaveText("Paused");

		await act(page, await openAccount(page, deleted), "resume");
		await expect(page.getByTestId("memory-action-result")).toContainText(
			"Resumed. The waiting messages take their turn.",
		);
		await closeAccount(page);
		await expect(stateOf(page, deleted)).toHaveText("Waiting");
		expect(lane()?.pausedAt).toBeNull();
	});
});

test("works from the keyboard and gives the focus back to the row", async ({
	page,
}) => {
	const blocked = plantBlocked("Keyboard Reader", 1);
	await signInAsAdmin(page);
	await openMemoryPage(page);
	const row = rowOf(page, blocked).getByRole("button");
	await row.focus();
	await page.keyboard.press("Enter");
	const detail = page.getByTestId("memory-account-detail");
	const pause = detail.getByTestId("memory-action-pause");
	await expect(pause).toBeVisible();
	for (let tab = 0; tab < 12; tab++) {
		if (await pause.evaluate((button) => button === document.activeElement))
			break;
		await page.keyboard.press("Tab");
	}
	await expect(pause).toBeFocused();
	await page.keyboard.press("Enter");
	// The safe answer has the focus, and Escape closes the question alone.
	await expect(
		page.getByRole("button", { name: "Cancel", exact: true }),
	).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(pause).toBeFocused();
	await expect(detail).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(detail).toHaveCount(0);
	await expect(row).toBeFocused();
});

test("a Hindsight check that fails, or never answers, holds nothing up", async ({
	page,
}) => {
	const blocked = plantBlocked("Unreached Reader", 1);
	await signInAsAdmin(page);
	let failing = false;
	const release: Array<() => void> = [];
	await page.route("**/api/admin/memory-health/hindsight*", async (route) => {
		if (!failing) await new Promise<void>((done) => release.push(done));
		await route.abort();
	});
	await openMemoryPage(page);
	const status = page.getByTestId("memory-hindsight-status");
	await expect(status).toHaveText("Checking…");
	await expect(stateOf(page, blocked)).toHaveText("Something failed");
	failing = true;
	for (const done of release) done();
	await expect(status).toHaveText("Could not be checked");
	await act(page, await openAccount(page, blocked), "retry");
	await closeAccount(page);
	await expect(stateOf(page, blocked)).toHaveText("Waiting");

	// The real check: this server has no Hindsight at all.
	await page.unroute("**/api/admin/memory-health/hindsight*");
	await page
		.getByTestId("memory-hindsight")
		.getByRole("button", { name: "Re-check" })
		.click();
	await expect(status).toHaveText("Not set up");
});

test("refuses a member, on the page and on every route", async ({ page }) => {
	const target = plant("Private Reader", ["waiting"]);
	const member = await createTourUser("en", "user");
	made.push(member.id);
	await login(page, member.email, member.password);
	await page.goto("/admin#memory");
	await expect(page).not.toHaveURL(/\/admin/);
	await expect(page.getByTestId("system-page-memory")).toHaveCount(0);

	const base = "/api/admin/memory-health";
	for (const path of [
		base,
		`${base}?summary=1`,
		`${base}/${target.userId}`,
		`${base}/hindsight`,
		"/api/admin/memory-workers",
	]) {
		const response = await page.request.get(path);
		expect([401, 403], path).toContain(response.status());
		expect(await response.text(), path).not.toContain(target.name);
	}
	const refused = await page.request.post(`${base}/${target.userId}/actions`, {
		data: { action: "pause" },
	});
	expect(refused.status()).toBe(403);
	expect(
		db
			.select()
			.from(memoryWorkerLanes)
			.where(eq(memoryWorkerLanes.userId, target.userId))
			.all(),
	).toEqual([]);
});

for (const language of ["en", "hu"] as const) {
	test(`fits a phone, in ${language}`, async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const blocked = plantBlocked("Telefonos Olvasó");
		await signInAsAdmin(page, language);
		await page.goto("/admin");
		await waitForHydration(page);
		await selectAdministrationSection(page, "memory");
		await expect(page.getByTestId("memory-headline")).toContainText(
			language === "hu"
				? "Alfy most semmit sem jegyez meg: a memória ki van kapcsolva"
				: "Memory is not learning: it is switched off",
		);
		const noSideways = () =>
			page.evaluate(() => {
				const scroller = document.querySelector(
					'[data-testid="admin-scroller"]',
				) as HTMLElement;
				return scroller.scrollWidth <= scroller.clientWidth;
			});
		expect(await noSideways()).toBe(true);

		const detail = await openAccount(page, blocked);
		await expect(detail.getByTestId("memory-account-dialog-state")).toHaveText(
			language === "hu" ? "Valami nem sikerült" : "Something failed",
		);
		const retry = detail.getByTestId("memory-action-retry");
		await expect(retry).toBeVisible();
		await retry.scrollIntoViewIfNeeded();
		await waitForStableBoundingBox(retry);
		const box = await retry.boundingBox();
		if (!box) throw new Error("the button is not laid out");
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(390);
		// No word was left in the other language or as its key.
		expect(
			await page.getByTestId("system-page-memory").textContent(),
		).not.toMatch(/admin\.\w/);
		if (language === "hu")
			for (const text of [
				await detail.textContent(),
				await page.getByTestId("system-page-memory").textContent(),
			])
				expect(text).not.toMatch(
					/\b(message|waiting|failed|learned|account)\b/i,
				);
	});
}
