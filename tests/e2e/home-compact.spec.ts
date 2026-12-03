import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { GREETING_MAX_LINE_CHARS } from "../../src/lib/client/home/greeting";
import { db } from "../../src/lib/server/db";
import {
	atlasJobs,
	conversations,
	usageEvents,
	users,
} from "../../src/lib/server/db/schema";
import { createConversation as createServerConversation } from "../../src/lib/server/services/conversations";
import { createMessage } from "../../src/lib/server/services/messages";
import { login, TEST_EMAIL, waitForStableBoundingBox } from "./helpers";

/**
 * Home’s greeting, activity and running work.
 *
 * Every strip here is seeded directly into the database rather than produced by
 * a real turn — the point of these tests is what the home screen draws from the
 * summary, not how the rows got there.
 */

const SEEDED = {
	atlasConversation: "Atlas report on EU battery rules",
	plainConversation: "Nextcloud folder clean-up plan",
	runningJob: "Hungarian EV charging subsidies, 2024-2026",
};

async function adminUserId(): Promise<string> {
	const [row] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, TEST_EMAIL))
		.limit(1);
	if (!row) throw new Error(`Seeded user ${TEST_EMAIL} not found`);
	return row.id;
}

async function clearHomeFixtures(userId: string) {
	await db.delete(atlasJobs).where(eq(atlasJobs.userId, userId));
	await db.delete(usageEvents).where(eq(usageEvents.userId, userId));
	await db.delete(conversations).where(eq(conversations.userId, userId));
}

/** Two conversations with turns, one of which finished an Atlas report. */
async function seedRecent(userId: string): Promise<{
	atlasConversationId: string;
	plainConversationId: string;
}> {
	const plain = await createServerConversation(
		userId,
		SEEDED.plainConversation,
	);
	await createMessage(plain.id, "user", "Which folders can go?");
	await createMessage(plain.id, "assistant", "These three.");

	const atlas = await createServerConversation(
		userId,
		SEEDED.atlasConversation,
	);
	await createMessage(atlas.id, "user", "Research EU battery rules.");
	await createMessage(atlas.id, "assistant", "Here is the report.");
	await db.insert(atlasJobs).values({
		id: randomUUID(),
		userId,
		conversationId: atlas.id,
		action: "create",
		profile: "overview",
		normalizedQueryHash: "hash-eu-battery",
		clientAtlasTurnId: randomUUID(),
		idempotencyKey: randomUUID(),
		title: "EU battery rules",
		status: "succeeded",
		stage: "render",
		progressPercent: 100,
		progressDetailsJson: "{}",
	});

	return { atlasConversationId: atlas.id, plainConversationId: plain.id };
}

/**
 * `count` messages the USER sent this week, plus the assistant replies and a
 * pile of billing rows that must NOT be counted — the bars used to read
 * `usage_events`, which is one row per billed model call (the turn itself, the
 * thought-step classifier, the rail summary, memory maintenance, Atlas stages),
 * and that is how "249 this week" reached an owner who had sent far fewer.
 */
async function seedWeeklyTurns(userId: string, count: number) {
	const conversation = await createServerConversation(userId, "Weekly fixture");
	for (let index = 0; index < count; index += 1) {
		await createMessage(conversation.id, "user", `question ${index}`);
		await createMessage(conversation.id, "assistant", `answer ${index}`);
	}
	const now = new Date();
	const billingMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
	for (let index = 0; index < count * 4; index += 1) {
		await db.insert(usageEvents).values({
			id: randomUUID(),
			userId,
			conversationId: conversation.id,
			messageId: randomUUID(),
			modelId: "control:thought_step_classifier",
			billingMonth,
			createdAt: new Date(now.getTime() - index * 1_000),
		});
	}
	return conversation.id;
}

/** A v2-shaped Atlas job in flight, writing while `stage` still says curate. */
async function seedRunningJob(userId: string): Promise<string> {
	const conversation = await createServerConversation(
		userId,
		SEEDED.runningJob,
	);
	await createMessage(conversation.id, "user", "Research EV subsidies.");
	await db.insert(atlasJobs).values({
		id: randomUUID(),
		userId,
		conversationId: conversation.id,
		action: "create",
		profile: "in-depth",
		normalizedQueryHash: "hash-ev",
		clientAtlasTurnId: randomUUID(),
		idempotencyKey: randomUUID(),
		title: SEEDED.runningJob,
		status: "running",
		stage: "curate",
		progressPercent: 58,
		progressDetailsJson: JSON.stringify({ pipelineVersion: 2, phase: "write" }),
		startedAt: new Date(Date.now() - 6 * 60 * 1000),
	});
	return conversation.id;
}

async function gotoHome(page: Page) {
	await page.goto("/", { waitUntil: "domcontentloaded" });
	await expect(page.getByTestId("message-input")).toBeVisible({
		timeout: 15000,
	});
	// The board only renders once the summary has landed.
	await page.getByTestId("home-board").waitFor({ timeout: 15000 });
}

test.describe("Home", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("draws the greeting with the weekly bars on its line", async ({
		page,
	}) => {
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		await seedWeeklyTurns(userId, 7);
		await gotoHome(page);

		const greeting = page.getByTestId("home-greeting");
		await expect(greeting).toBeVisible();
		// The first name only. The seeded admin is "Admin User"; the greeting
		// calls him "Admin", because nobody is addressed by their surname here.
		await expect(greeting).toContainText("Admin");
		await expect(greeting).not.toContainText("Admin User");

		await expect(page.getByTestId("home-weekly-bars")).toBeVisible();
		// Twelve bars, always — an empty week is a 1px tick, not a gap.
		await expect(page.getByTestId("home-weekly-bar")).toHaveCount(12);
		// Slim lines, not blocks — 2px wide — and the heights are the real
		// distribution: the busiest week fills the 14px band, an empty one is
		// the 1px tick, and nothing is a fixed shape.
		const bars = await page
			.getByTestId("home-weekly-bar")
			.evaluateAll((nodes) =>
				nodes.map((node) => {
					const rect = node.getBoundingClientRect();
					return {
						count: Number(node.getAttribute("data-count")),
						width: rect.width,
						height: rect.height,
					};
				}),
			);
		const peak = Math.max(...bars.map((bar) => bar.count));
		expect(peak).toBe(7);
		for (const bar of bars) {
			expect(bar.width).toBe(2);
			const expected =
				bar.count === 0 ? 1 : Math.max(2, Math.round((bar.count / peak) * 14));
			expect(bar.height, `a week of ${bar.count}`).toBe(expected);
		}
		// The user sent seven messages. The fixture also wrote seven assistant
		// replies and twenty-eight billing rows; neither is the user talking.
		await expect(page.getByTestId("home-weekly-count")).toHaveText(
			"7 messages this week",
		);
	});

	test("keeps the same greeting across a reload", async ({ page }) => {
		// The greeting used to be re-rolled on every load, so it changed while
		// you were reading it. It is now drawn from a weighted pool keyed on
		// (user, day, time-of-day slot) — which means reloading has to give the
		// same line back, and this is the assertion that says so end to end.
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		await seedRecent(userId);
		await seedWeeklyTurns(userId, 7);
		await gotoHome(page);

		const greeting = page.getByTestId("home-greeting");
		await expect(greeting).toContainText("Admin");
		await expect(greeting).not.toContainText("Admin User");
		// The visible span only — the phone-width form is in the DOM too.
		const first = await page.locator(".home-greeting-full").textContent();
		expect(first?.trim()).not.toBe("");

		for (let attempt = 0; attempt < 3; attempt += 1) {
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.getByTestId("home-board").waitFor({ timeout: 15000 });
			await expect(page.locator(".home-greeting-full")).toHaveText(
				(first ?? "").trim(),
			);
		}

		// And whatever was picked, it is a finished sentence inside the length
		// cap the column was measured for. A recent conversation is seeded, and
		// its title must NOT turn up in the greeting: a model-written title
		// pasted into the line is what used to blow past the cap.
		expect(first).not.toContain("{");
		for (const title of [SEEDED.atlasConversation, SEEDED.plainConversation]) {
			expect(first).not.toContain(title.split(" ").slice(0, 2).join(" "));
		}
		expect((first ?? "").trim().length).toBeLessThanOrEqual(
			GREETING_MAX_LINE_CHARS,
		);
	});

	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 390, height: 844 },
	]) {
		test(`centers the full block at ${viewport.width}px and removes Recent`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			const userId = await adminUserId();
			await clearHomeFixtures(userId);
			await seedWeeklyTurns(userId, 1);
			await gotoHome(page);
			await expect(page.getByTestId("home-weekly-count")).toHaveText(
				"1 message this week",
			);
			await expect(page.getByTestId("home-recent")).toHaveCount(0);
			await expect(
				page.getByRole("button", { name: "All conversations" }),
			).toHaveCount(0);
			const stage = await page.locator(".chat-stage").boundingBox();
			const column = page.locator(".home-column");
			await waitForStableBoundingBox(column);
			const box = await column.boundingBox();
			if (!stage || !box) throw new Error("Missing Home layout");
			const headerNudge = viewport.width < 768 ? 30 : 0;
			expect(
				Math.abs(
					box.y + box.height / 2 - (stage.y + stage.height / 2 - headerNudge),
				),
			).toBeLessThan(2);
			await expect(page.getByTestId("message-input")).toBeInViewport();
		});
	}

	test("glides when the board collapses and skips the glide with reduced motion", async ({
		page,
	}) => {
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		await seedRunningJob(userId);
		await page.emulateMedia({ reducedMotion: "no-preference" });
		await gotoHome(page);
		const column = page.locator(".home-column");
		await waitForStableBoundingBox(column);
		const running = page.getByTestId("home-running-line");
		await expect(running).toBeVisible();
		const topBeforeCollapse = await column.evaluate((node) => node.offsetTop);
		const durations = await column.evaluateHandle((node) => {
			// Keep the real animation's timing, even if it finishes between test polls.
			const observed: number[] = [];
			const animate = node.animate.bind(node);
			node.animate = (...args) => {
				const animation = animate(...args);
				const effect = animation.effect as KeyframeEffect;
				if (
					effect
						.getKeyframes()
						.some((frame) => typeof frame.translate === "string")
				) {
					observed.push(Number(effect.getTiming().duration));
				}
				return animation;
			};
			return observed;
		});
		const chip = page.getByTestId("incognito-arm");
		await chip.click();
		await expect(running).toBeHidden();
		await expect
			.poll(() => durations.jsonValue())
			.toContainEqual(expect.closeTo(250, 0));
		await waitForStableBoundingBox(column);
		const normalCount = (await durations.jsonValue()).length;
		await page.emulateMedia({ reducedMotion: "reduce" });
		await chip.click();
		await expect(running).toBeVisible();
		await expect
			.poll(() => column.evaluate((node) => node.offsetTop))
			.toBe(topBeforeCollapse);
		await waitForStableBoundingBox(column);
		expect(await durations.jsonValue()).toHaveLength(normalCount);
		await durations.dispose();
	});

	test("shows the running line only while a job is in flight", async ({
		page,
	}) => {
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		await seedRecent(userId);
		await gotoHome(page);
		await expect(page.getByTestId("home-running-line")).toHaveCount(0);

		await seedRunningJob(userId);
		await page.reload({ waitUntil: "domcontentloaded" });
		await page.getByTestId("home-board").waitFor({ timeout: 15000 });

		const running = page.getByTestId("home-running-line");
		await expect(running).toBeVisible();
		await expect(running).toContainText(SEEDED.runningJob);
		// The stage comes from progress details ("write" -> Writing), NOT from
		// the raw stage column, which still says curate.
		await expect(page.getByTestId("home-running-stage")).toContainText(
			"Writing",
		);
		await expect(page.getByTestId("home-running-stage")).not.toContainText(
			"Curating",
		);
		await expect(running.getByRole("progressbar")).toHaveAttribute(
			"aria-valuenow",
			"58",
		);
		await expect(running).toContainText("min");
	});

	test("puts the admin tool-health notice below the running line", async ({
		page,
	}) => {
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		const chatId = await seedRunningJob(userId);
		await page.route("**/api/system/capabilities", (route) =>
			route.fulfill({
				json: {
					degraded: [
						{
							tool: "image_search",
							backend: "Parallel API",
							since: "2026-09-05T10:00:00.000Z",
						},
					],
					checkedAt: "",
				},
			}),
		);
		await gotoHome(page);
		const running = page.getByTestId("home-running-line");
		const notice = page.getByTestId("degraded-capabilities-banner");
		await expect(notice).toBeVisible();
		await expect(notice).toHaveClass(/notice--band/);
		await expect(
			notice.getByTestId("degraded-capabilities-admin-link"),
		).toBeVisible();
		await waitForStableBoundingBox(notice);
		const runningBox = await running.boundingBox();
		const noticeBox = await notice.boundingBox();
		expect(noticeBox?.y ?? 0).toBeGreaterThan(runningBox?.y ?? 0);

		await page.goto(`/chat/${chatId}`);
		await expect(notice).toBeVisible();
		const arrival = page.evaluate(
			() =>
				new Promise<number>((resolve) => {
					const observer = new MutationObserver(() => {
						if (!document.querySelector('[data-testid="home-greeting"]'))
							return;
						observer.disconnect();
						resolve(
							document.querySelectorAll('[data-testid="message-input"]').length,
						);
					});
					observer.observe(document.body, { childList: true, subtree: true });
				}),
		);
		await page.getByTestId("new-conversation").click();
		expect(await arrival, "Home owns the only composer on arrival").toBe(1);

		await expect(notice).toBeVisible();
		const dismissal = notice.evaluate(
			(node) =>
				new Promise<void>((resolve) => {
					node.addEventListener("outrostart", () => resolve(), { once: true });
				}),
		);
		await notice.getByRole("button").click();
		await dismissal;
		await expect(notice).toHaveCount(0);
	});

	test("degrades to a greeting and a composer when the summary is empty", async ({
		page,
	}) => {
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		await gotoHome(page);

		await expect(page.getByTestId("home-greeting")).toBeVisible();
		await expect(page.getByTestId("message-input")).toBeVisible();
		await expect(page.getByTestId("home-recent")).toHaveCount(0);
		await expect(page.getByTestId("home-weekly-mark")).toHaveCount(0);
	});

	test("starts a taller block at the top and scrolls the stage", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 245 });
		const userId = await adminUserId();
		await clearHomeFixtures(userId);
		await seedRunningJob(userId);
		await gotoHome(page);
		const stage = page.locator(".chat-stage");
		const running = page.getByTestId("home-running-line");
		await waitForStableBoundingBox(running);
		const stageBox = await stage.boundingBox();
		const greetingBox = await page.getByTestId("home-greeting").boundingBox();
		expect((greetingBox?.y ?? 0) - (stageBox?.y ?? 0)).toBeCloseTo(24, 0);
		expect(
			await stage.evaluate((node) => node.scrollHeight > node.clientHeight),
		).toBe(true);
		await running.scrollIntoViewIfNeeded();
		await expect(running).toBeInViewport();
	});
});
