import { expect, test } from "@playwright/test";
import { desc, eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { conversations } from "../../src/lib/server/db/schema";
import { seedConversationWithContext } from "./context-ring-helpers";
import { login, waitForHydration, waitForMotionToSettle } from "./helpers";

test.use({ viewport: { width: 1440, height: 900 } });

test.describe("on a phone", () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test("the Meter sheet gives its card the popover's padding", async ({
		page,
	}) => {
		const id = "e2e-room-meter-phone";
		await seedConversationWithContext(id, "Room used", { percent: 64 });
		await login(page);
		await page.goto(`/chat/${id}`);
		await waitForHydration(page);
		await page.getByTestId("context-usage-ring").click();
		const sheet = page.locator(".menu--sheet");
		const card = page.getByTestId("context-usage-popover");
		await expect(sheet).toBeVisible();
		await waitForMotionToSettle(page);
		const sheetBox = (await sheet.boundingBox()) as {
			x: number;
			y: number;
			width: number;
			height: number;
		};
		const cardBox = (await card.boundingBox()) as {
			x: number;
			y: number;
			width: number;
			height: number;
		};
		// 12px at the sides and the foot; the top has the sheet's grabber.
		expect(cardBox.x - sheetBox.x).toBeGreaterThanOrEqual(11);
		expect(
			sheetBox.x + sheetBox.width - (cardBox.x + cardBox.width),
		).toBeGreaterThanOrEqual(11);
		expect(
			sheetBox.y + sheetBox.height - (cardBox.y + cardBox.height),
		).toBeGreaterThanOrEqual(11);
	});
});

for (const percent of [12, 64, 92, 100]) {
	test(`Room used shows the live Meter card at ${percent}%`, async ({
		page,
	}) => {
		const id = `e2e-room-meter-${percent}`;
		await seedConversationWithContext(id, "Room used", { percent });
		await login(page);
		await page.goto(`/chat/${id}`);
		await waitForHydration(page);
		const ring = page.getByTestId("context-usage-ring");
		const card = page.getByTestId("context-usage-popover");
		await ring.hover();
		await expect(ring).toHaveAttribute(
			"title",
			`${percent}% of this chat's room used`,
		);
		await expect(card).toBeHidden();
		await ring.click();
		await expect(
			card.getByRole("heading", {
				name: `This chat has used ${percent}% of its room`,
			}),
		).toBeVisible();
		await expect(card.getByRole("listitem")).toHaveCount(5);
		await expect(card).toContainText(
			"So far about $0.42 · last reply about $0.42",
		);
		const warning = card.getByRole("status");
		if (percent >= 92) await expect(warning).toHaveText(/Almost full/);
		else await expect(warning).toHaveCount(0);
		await page.keyboard.press("Escape");
		await expect(card).toBeHidden();
		await expect(ring).toBeFocused();
	});
}

test("a failed carry-over leaves the source chat open", async ({ page }) => {
	const id = "e2e-room-carry-failed";
	await seedConversationWithContext(id, "Room used", { percent: 92 });
	await login(page);
	await page.goto(`/chat/${id}`);
	await waitForHydration(page);
	await page.route(`**/api/conversations/${id}/carry-over`, (route) =>
		route.fulfill({ status: 409, json: { error: "Summary unavailable" } }),
	);
	await page.getByTestId("context-usage-ring").click();
	await page.getByRole("button", { name: "Start a new chat" }).click();
	await expect(
		page.getByText(
			"Alfy couldn't carry over a summary. You're still in this chat.",
		),
	).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`/chat/${id}$`));
});

test("carries a valid summary to an unsent draft in the same project", async ({
	page,
}) => {
	const id = "e2e-room-carry-success";
	const summary = "Plan the next board meeting.";
	await login(page);
	const create = await page.request.post("/api/projects", {
		data: { name: "Carry-over test" },
	});
	expect(create.ok()).toBe(true);
	const project = await create.json();
	await seedConversationWithContext(id, "Room used", {
		percent: 100,
		summary,
		projectId: project.id,
	});
	try {
		await page.goto(`/chat/${id}`);
		await waitForHydration(page);
		const ring = page.getByTestId("context-usage-ring");
		await ring.click();
		const card = page.getByTestId("context-usage-popover");
		await expect(card).toContainText("2 earlier messages are summed up");
		await card.getByRole("button", { name: "See summary" }).click();
		await expect(card.getByText(summary, { exact: false })).toBeVisible();
		const response = page.waitForResponse(
			`**/api/conversations/${id}/carry-over`,
		);
		await card.getByRole("button", { name: "Start a new chat" }).click();
		const created = await response;
		expect(created.status()).toBe(201);
		const { conversation } = await created.json();
		expect(conversation.projectId).toBe(project.id);
		await expect(page).toHaveURL(new RegExp(`/chat/${conversation.id}$`));
		await expect(card).toBeHidden();
		await expect(page.getByTestId("message-input")).toHaveValue(
			new RegExp(summary),
		);
		await expect(page.getByTestId("assistant-message")).toHaveCount(0);
	} finally {
		await page.request.delete(`/api/projects/${project.id}`);
	}
});

test("Show me lights the recent chat’s Room used ring", async ({ page }) => {
	const id = "e2e-guide-room-used";
	const userId = await seedConversationWithContext(id, "Room used guide", {
		percent: 64,
	});
	const latest = await db
		.select({ updatedAt: conversations.updatedAt })
		.from(conversations)
		.where(eq(conversations.userId, userId))
		.orderBy(desc(conversations.updatedAt))
		.limit(1)
		.get();
	// The shared worker can have chats with the same second-resolution timestamp.
	if (!latest) throw new Error("Missing Room used fixture");
	await db
		.update(conversations)
		.set({ updatedAt: new Date(latest.updatedAt.getTime() + 1_000) })
		.where(eq(conversations.id, id));
	await login(page);
	await page.goto("/guide");
	await waitForHydration(page);
	const row = page.locator('[data-entry-id="roomUsed"]');
	await row.getByRole("button", { name: /Show me/ }).click();
	await expect(page).toHaveURL(new RegExp(`/chat/${id}$`));
	await expect(page.getByTestId("context-usage-ring")).toHaveClass(
		/spotlight-ring/,
	);
});
