import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { atlasJobs, users } from "../../src/lib/server/db/schema";
import { createConversation as createServerConversation } from "../../src/lib/server/services/conversations";
import { createMessage } from "../../src/lib/server/services/messages";
import { createTourUser } from "./artifact-tours-helpers";
import { ensureSidebarExpanded, login } from "./helpers";

// ADR 0043 — Slice 13: LogoMark placement on 5 surfaces (+ favicon link).
// These assertions guard that the EXISTING LogoMark (unchanged) now appears
// in the sidebar header, the collapsed sidebar rail, the empty conversation
// state, and the mobile header. Each mark is wrapped in a stable testid span.

test.describe("Brand LogoMark placement (Slice 13)", () => {
	test("sidebar header shows the LogoMark beside the wordmark", async ({
		page,
	}) => {
		await login(page);
		await ensureSidebarExpanded(page);
		const logo = page.getByTestId("sidebar-logo");
		await expect(logo).toBeVisible();
		// The mark renders an inline SVG.
		await expect(logo.locator("svg")).toBeVisible();
	});

	test("collapsed sidebar rail shows the LogoMark and names its actions on hover and focus", async ({
		page,
	}) => {
		await login(page);
		await ensureSidebarExpanded(page);
		const collapseButton = page.getByRole("button", {
			name: "Collapse sidebar",
		});
		await collapseButton.click();
		// Once collapsed, the mark should still render (as the rail icon).
		await expect(page.getByTestId("sidebar-logo")).toBeVisible();

		const newChat = page.getByTestId("new-conversation");
		const tip = page.getByRole("tooltip", { name: "New chat", exact: true });
		await newChat.hover();
		await expect(tip).toBeVisible();
		await expect(tip).toBeInViewport();
		await page.mouse.move(600, 400);
		await expect(tip).toBeHidden();
		await newChat.focus();
		await expect(tip).toBeVisible();
		await expect(tip).toBeInViewport();
	});

	test("collapsed rail dot is an unseen-activity cue, not an open-chat marker", async ({
		page,
	}) => {
		// The rail aggregates unseen reports across every chat owned by this user.
		const owner = await createTourUser();
		try {
			await login(page, owner.email, owner.password);
			const open = await createServerConversation(
				owner.id,
				"Rail dot open chat",
			);
			await createMessage(open.id, "user", "hello");
			await createMessage(open.id, "assistant", "hi");
			const finished = await createServerConversation(
				owner.id,
				"Rail dot finished",
			);
			await createMessage(finished.id, "user", "research");
			await createMessage(finished.id, "assistant", "done");
			const jobId = randomUUID();
			await page.goto(`/chat/${open.id}`, { waitUntil: "domcontentloaded" });
			await ensureSidebarExpanded(page);
			await page.getByRole("button", { name: "Collapse sidebar" }).click();
			const logo = page.getByTestId("sidebar-logo");
			await expect(logo).toBeVisible();

			// A chat is open and nothing is unseen: no dot.
			await expect(page.getByTestId("unseen-activity-indicator")).toHaveCount(
				0,
			);
			await expect(logo).toHaveAttribute("aria-label", "Expand sidebar");

			// Another chat finishes an Atlas report: dot appears after a reload.
			await db.insert(atlasJobs).values({
				id: jobId,
				userId: owner.id,
				conversationId: finished.id,
				action: "create",
				profile: "overview",
				normalizedQueryHash: `hash-${jobId}`,
				clientAtlasTurnId: randomUUID(),
				idempotencyKey: randomUUID(),
				title: "Rail dot report",
				status: "succeeded",
				stage: "render",
				progressPercent: 100,
				progressDetailsJson: "{}",
			});
			await page.reload({ waitUntil: "domcontentloaded" });
			await expect(page.getByTestId("unseen-activity-indicator")).toBeVisible();
			await expect(logo).toHaveAttribute(
				"aria-label",
				"Expand sidebar — new activity",
			);

			// Expanded: no dot. Viewing the row (opening that chat) clears it.
			await logo.click();
			await expect(page.getByTestId("unseen-activity-indicator")).toHaveCount(
				0,
			);
			await page.getByText("Rail dot finished").first().click();
			await page.getByRole("button", { name: "Collapse sidebar" }).click();
			await expect(page.getByTestId("unseen-activity-indicator")).toHaveCount(
				0,
			);
		} finally {
			await db.delete(users).where(eq(users.id, owner.id));
		}
	});

	test("empty conversation state shows a static LogoMark centerpiece", async ({
		page,
	}) => {
		await login(page);
		// The MessageArea empty state (`.conversation-empty-state`) renders on a
		// conversation view with zero messages, not on the "/" landing page. Create
		// an empty conversation via the API and open it.
		const response = await page.request.post("/api/conversations", {
			data: { title: "Slice 13 empty state" },
		});
		expect(response.ok(), "create empty conversation").toBe(true);
		const conversation = (await response.json()) as { id: string };
		await page.goto(`/chat/${conversation.id}`, {
			waitUntil: "domcontentloaded",
		});

		const emptyLogo = page.getByTestId("empty-state-logo");
		await expect(emptyLogo).toBeVisible();
		// Static (non-animated): the SVG must not contain the draw animation keyframes.
		const hasAnimation = await emptyLogo.locator("svg style").count();
		expect(hasAnimation).toBe(0);
	});
});

test("Home centers the mark in the header and keeps it in the drawer", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page);
	const header = page.locator("header.header-bar");
	await expect(header).toBeVisible();
	await expect(header.getByRole("button")).toHaveCount(2);
	await expect(
		header.getByTestId("mobile-home-mark").locator("svg"),
	).toBeVisible();
	const mark = await header.getByTestId("mobile-home-mark").boundingBox();
	expect((mark?.x ?? 0) + (mark?.width ?? 0) / 2).toBeCloseTo(195, 0);

	await header.getByRole("button", { name: "Toggle sidebar" }).click();
	await expect(page.getByTestId("sidebar-logo").locator("svg")).toBeVisible();
});
