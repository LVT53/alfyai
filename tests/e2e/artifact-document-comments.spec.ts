import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { artifactComments, users } from "../../src/lib/server/db/schema";
import {
	createComment,
	createDocumentArtifact,
} from "../../src/lib/server/services/artifacts";
import { parseDocument } from "../../src/lib/shared/artifact-document/blocks";
import type { Anchor } from "../../src/lib/shared/artifacts/anchor";
import { createEmptyConversation, login, workspacePanel } from "./helpers";

async function testUserId(): Promise<string> {
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, "admin@local"))
		.limit(1);
	expect(user, "the e2e admin must exist").toBeTruthy();
	return user.id;
}

/** A one-block Document, its real (minted) block id, and a valid text anchor onto it. */
async function seedDocumentWithBlock(conversationId: string, markdown: string) {
	const userId = await testUserId();
	const artifact = await createDocumentArtifact({
		userId,
		conversationId,
		title: "Trip notes",
		markdown,
		author: "user",
		summary: "Created",
	});
	const block = parseDocument(artifact.body ?? "", { mint: false }).blocks[0];
	if (!block) throw new Error("the seeded document must parse to a block");
	return { userId, artifact, block };
}

function anchorFor(blockId: string, markdown: string, quote: string): Anchor {
	const idx = markdown.indexOf(quote);
	expect(
		idx,
		`fixture quote "${quote}" must appear in "${markdown}"`,
	).toBeGreaterThanOrEqual(0);
	return {
		kind: "text",
		blockId,
		quote,
		prefix: markdown.slice(0, idx),
		suffix: markdown.slice(idx + quote.length),
	};
}

async function openChatAndReload(page: Page, conversationId: string) {
	await page.evaluate((id) => {
		window.sessionStorage.removeItem(`pending-chat-message:${id}`);
	}, conversationId);
	await page.goto(`/chat/${conversationId}`);
	await page.reload({ waitUntil: "networkidle" });
}

async function openNotesDocument(
	page: Page,
	conversationId: string,
): Promise<Locator> {
	await openChatAndReload(page, conversationId);
	const mobile = (page.viewportSize()?.width ?? 1440) < 768;
	await page
		.getByTestId(
			mobile ? "artifact-count-button-compact" : "artifact-count-button",
		)
		.click();
	const list = page.getByTestId(
		mobile ? "artifact-panel-list-mobile" : "artifact-panel-list",
	);
	await list.getByTestId("artifact-row").first().click();
	return mobile
		? page.getByTestId("document-workspace-mobile-shell")
		: workspacePanel(page);
}

test.beforeEach(({ page }) => login(page));

for (const viewport of [
	{ width: 1440, height: 900 },
	{ width: 390, height: 844 },
]) {
	test(`saves, edits, deletes, and undoes a Document note at ${viewport.width}`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		const conversationId = await createEmptyConversation(
			page,
			"Document Notes flow",
		);
		await seedDocumentWithBlock(conversationId, "Book the flight to Vienna.");
		const shell = await openNotesDocument(page, conversationId);
		const paragraph = shell
			.locator(".document-editor-host")
			.getByText("Book the flight to Vienna.", { exact: true });
		await paragraph.click();
		await paragraph.evaluate((paragraphNode) => {
			const range = document.createRange();
			range.selectNodeContents(paragraphNode);
			window.getSelection()?.removeAllRanges();
			window.getSelection()?.addRange(range);
			document.dispatchEvent(new Event("selectionchange"));
		});
		await page
			.getByTestId("selection-bubble")
			.getByRole("button", { name: "Note", exact: true })
			.click();
		await page.getByPlaceholder("Write a note…").fill("Wait until Friday.");
		await page.getByRole("button", { name: "Save", exact: true }).click();
		const card = page.getByTestId("document-note");
		await expect(card).toContainText("Wait until Friday.");
		if (viewport.width === 390)
			await expect(
				page.getByRole("dialog", { name: "Notes", exact: true }),
			).toBeVisible();
		await card.getByRole("button", { name: "Edit note" }).click();
		await card.getByRole("textbox").fill("Wait until Saturday.");
		await card.getByRole("button", { name: "Save", exact: true }).click();
		await expect(card).toContainText("Wait until Saturday.");
		await card.getByRole("button", { name: "Delete note" }).click();
		await expect(card).toHaveCount(0);
		const toast = page.getByText("Note deleted.", { exact: true });
		await expect(toast).toBeVisible();
		await page
			.getByRole("button", { name: "Undo", exact: true })
			.last()
			.click();
		await expect(card).toContainText("Wait until Saturday.");
	});
}

test("shows a resolved legacy thread and Alfy's earlier answer as a note", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	const conversationId = await createEmptyConversation(
		page,
		"Legacy resolved thread",
	);
	const { userId, artifact, block } = await seedDocumentWithBlock(
		conversationId,
		"Book the flight to Vienna.",
	);
	const note = await createComment({
		userId,
		artifactId: artifact.id,
		anchor: anchorFor(block.id, block.markdown, "flight"),
		author: "user",
		body: "Earlier note.",
	});
	if (!note) throw new Error("could not seed note");
	const reply = await createComment({
		userId,
		artifactId: artifact.id,
		anchor: null,
		parentId: note.id,
		author: "alfy",
		body: "[[alfy:done]]",
	});
	if (!reply) throw new Error("could not seed reply");
	db.update(artifactComments)
		.set({ status: "resolved" })
		.where(eq(artifactComments.id, note.id))
		.run();
	const shell = await openNotesDocument(page, conversationId);
	await expect(
		shell.getByRole("button", { name: "Notes (1)", exact: true }),
	).toBeVisible();
	// 3.0: a Document's notes no longer open the column by themselves; the
	// header's Notes control does.
	await shell.getByTestId("artifact-comments-button").click();
	await expect(shell.locator(".document-content-rail")).toBeVisible();
	const card = page.getByTestId("document-note");
	await expect(card).toContainText("Earlier note.");
	await expect(card).toContainText("Alfy, earlier:");
	await expect(card.getByText("Done.", { exact: true })).toBeVisible();
	await expect(card.getByRole("button", { name: "Edit note" })).toHaveCount(1);
	await expect(card.getByRole("button", { name: "Reply" })).toHaveCount(0);
	const response = await page.request.post(
		`/api/artifacts/${artifact.id}/comments/${note.id}/alfy`,
	);
	expect(response.status()).toBe(404);
});
