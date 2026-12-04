import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	artifacts,
	chatGeneratedFiles,
	messages,
	users,
} from "../../src/lib/server/db/schema";
import { storeGeneratedFile } from "../../src/lib/server/services/chat-files";
import { seedProducedFile } from "./artifact-tours-helpers";
import {
	createEmptyConversation,
	login,
	waitForStableBoundingBox,
	workspacePanel,
} from "./helpers";

// Surfaces 1-3 of the artifact-surfaces mockup: the chat header's quiet
// count button, the panel opening on its "what this chat made" list, and a
// File open through the panel.
//
// IMPORTANT — what this spec does NOT cover: there is no E2E fixture for a
// tool-call turn (`tests/e2e/helpers.ts`'s `buildAiSdkUiStreamBody` only
// scripts text deltas), so a produced file here is seeded directly through
// the storage service and `db`, the way `conversation-title-refresh.spec.ts` and
// `home-projects.spec.ts` already seed their own rows. This proves the
// panel/count-button surface renders correctly from the conversation detail
// payload; it does NOT exercise `produce_file` itself or the tool-call
// stream path that would normally create these rows. A future spec with a
// scriptable tool-call stream fixture would be the one to cover that.

async function testUserId(): Promise<string> {
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, "admin@local"))
		.limit(1);
	expect(user, "the e2e admin must exist").toBeTruthy();
	return user.id;
}

async function openChatAndReload(page: Page, conversationId: string) {
	// createEmptyConversation() sends the first message through the real composer
	// flow, which stores a "pending message" in sessionStorage for the chat
	// page to consume on mount and clears it once consumed. In this
	// environment the model backend is unreachable, so that first send
	// never completes — leaving the flag set. `+page.ts`'s load reads it
	// (hasPendingConversationMessage) to choose the cheap "bootstrap" view
	// over "full", so a reload while it is still set would silently see an
	// empty artifacts list forever. Clearing it directly is more reliable
	// than racing the client-side consume-on-mount logic.
	await page.evaluate((id) => {
		window.sessionStorage.removeItem(`pending-chat-message:${id}`);
	}, conversationId);
	// A real reload, not `page.goto` to the URL the page is already on: a
	// same-URL `goto` can be satisfied from SvelteKit's client-side router
	// cache instead of re-running `load`.
	await page.goto(`/chat/${conversationId}`);
	await page.reload({ waitUntil: "networkidle" });
}

test.describe("the chat header's artifact count button and panel", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	async function dragEdge(
		page: Page,
		handle: Locator,
		distances: number[],
		assertWidth: (step: number) => Promise<void>,
		beside?: Locator,
	) {
		await expect(handle).toBeVisible();
		await waitForStableBoundingBox(handle);
		const box = await handle.boundingBox();
		if (!box) throw new Error("Missing resize handle");
		const x = box.x + box.width / 2;
		const row = beside ? await beside.boundingBox() : box;
		if (!row) throw new Error("Missing row beside the resize handle");
		const y = row.y + row.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		try {
			for (const [step, distance] of distances.entries()) {
				await page.mouse.move(x + distance, y, { steps: 4 });
				await assertWidth(step);
			}
		} finally {
			await page.mouse.up();
		}
	}

	const widthOf = (element: Locator) =>
		element.evaluate((node) => Math.round(node.getBoundingClientRect().width));

	for (const width of [1440, 1024, 900, 768]) {
		test(`both resize handles follow the mouse at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await page.emulateMedia({ reducedMotion: "reduce" });
			const chat = await createEmptyConversation(
				page,
				"Resize both sides of a sample report",
			);
			await seedProducedFile(await testUserId(), chat);
			await page.evaluate(() => {
				localStorage.setItem("sidebarCollapsed", "false");
				localStorage.setItem("sidebarWidth", "300");
				localStorage.removeItem("document-workspace-width");
			});
			await openChatAndReload(page, chat);
			const sidebar = page.locator("#app-sidebar");
			const left = sidebar.locator(".sidebar-resize-handle");
			const tablet = width < 1024;
			if (tablet)
				await page.locator('[aria-controls="app-sidebar"]:visible').click();
			const draggableRow = sidebar
				.locator('.sb-chat-row[draggable="true"]')
				.first();
			await expect(draggableRow).toBeVisible();
			await draggableRow.scrollIntoViewIfNeeded();
			await dragEdge(
				page,
				left,
				[360, -34],
				async (step) => {
					await expect
						.poll(() => widthOf(sidebar))
						.toBe(step === 0 ? 480 : 266);
				},
				draggableRow,
			);
			await left.press("ArrowLeft");
			await expect.poll(() => widthOf(sidebar)).toBe(250);
			await left.press("ArrowRight");
			await expect.poll(() => widthOf(sidebar)).toBe(266);
			if (tablet)
				await sidebar.getByRole("button", { name: "Close sidebar" }).click();
			await page
				.locator(
					".artifact-count-button:visible,.artifact-counter-pill:visible button",
				)
				.first()
				.click();
			const list = page.getByTestId("artifact-panel-list");
			await expect(list).toBeVisible();
			if (!tablet) {
				const expand = sidebar.getByRole("button", { name: "Expand sidebar" });
				if (await expand.isVisible()) await expand.click();
				const start = await widthOf(sidebar);
				await dragEdge(page, left, [440, -15], async (step) => {
					if (step === 0) {
						await expect.poll(() => widthOf(sidebar)).toBeGreaterThan(start);
						await expect(left).toBeVisible();
						await expect
							.poll(() => widthOf(page.locator(".chat-main")))
							.toBeGreaterThanOrEqual(363);
					} else await expect.poll(() => widthOf(sidebar)).toBe(start - 15);
				});
			}
			const dock = page.locator(".workspace-shell-desktop:visible");
			const right = dock.getByTestId("resize-handle");
			await expect(right).toBeVisible();
			await expect(dock).toHaveClass(/workspace-fade-in/);
			await right.press("End");
			const max = Number(await right.getAttribute("aria-valuemax"));
			await expect.poll(() => widthOf(dock)).toBe(max);
			await expect(right).toBeFocused();
			await dragEdge(page, right, [-180, 34], async (step) => {
				await expect
					.poll(() => widthOf(dock))
					.toBe(step === 0 ? max : max - 34);
			});
			await list.getByTestId("artifact-row").click();
			await expect(dock.getByTestId("page-scroll-container")).toBeVisible();
			await dragEdge(page, right, [12], async () => {
				await expect.poll(() => widthOf(dock)).toBe(max - 46);
			});
			await page.reload();
			await expect(dock.getByTestId("page-scroll-container")).toBeVisible();
			await expect.poll(() => widthOf(dock)).toBe(max - 46);
			if (tablet) {
				await expect.poll(() => widthOf(sidebar)).toBe(266);
			} else {
				// The restored panel is the surface being read, so on a desktop its
				// open reload folds the list to its rail (owner, 2026-12). The
				// reader's own width is behind the fold, not overwritten: a press on
				// the rail brings it back at the width they left.
				await expect(sidebar).toHaveClass(/sidebar-collapsed/);
				await sidebar.getByRole("button", { name: "Expand sidebar" }).click();
				await expect(sidebar).not.toHaveClass(/sidebar-collapsed/);
				await expect.poll(() => widthOf(sidebar)).toBe(251);
			}
			await right.press("ArrowLeft");
			await expect.poll(() => widthOf(dock)).toBe(max - 26);
			await page.setViewportSize({ width: 390, height: 844 });
			await expect(right).toBeHidden();
			await expect(left).toBeHidden();
		});
	}

	test("renders no count button in a chat that has made nothing", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Just a plain question, nothing produced",
		);
		await openChatAndReload(page, conversationId);

		await expect(page.getByTestId("artifact-count-button")).toHaveCount(0);
		await expect(page.getByTestId("artifact-count-button-compact")).toHaveCount(
			0,
		);
	});

	test("shows the count and opens the panel on the list with the File row visible", {
		tag: "@smoke",
	}, async ({ page }) => {
		const conversationId = await createEmptyConversation(
			page,
			"Make me a trip summary",
		);
		await seedProducedFile(await testUserId(), conversationId);
		await openChatAndReload(page, conversationId);

		const countButton = page.getByTestId("artifact-count-button");
		await expect(countButton).toBeVisible();
		await expect(countButton).toContainText("1");
		// Item 10 of the client review: the button reflects the open panel.
		await expect(countButton).toHaveAttribute("aria-pressed", "false");

		await countButton.click();

		await expect(page.getByTestId("artifact-panel-list")).toBeVisible();
		await expect(
			page
				.getByTestId("artifact-panel-list")
				.getByText("Vienna trip summary.pdf"),
		).toBeVisible();
		await expect(countButton).toHaveAttribute("aria-pressed", "true");
	});

	// Wave 2.5 polish G1-B (owner: "the small button which opens the document
	// sidebar could be pushed a bit more to the right"): the mockup's `#madeBtn`
	// sits at the header's right end, 12px in — not 24px + its own padding in.
	// The title must not move for it.
	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 1280, height: 800 },
	]) {
		test(`sits at the chat header's right end without moving the title, at ${viewport.width}x${viewport.height}`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			const conversationId = await createEmptyConversation(
				page,
				"A trip summary and a long enough title to be worth centring",
			);
			await seedProducedFile(await testUserId(), conversationId);
			await openChatAndReload(page, conversationId);

			const header = page.locator(".chat-title-bar");
			const button = page.getByTestId("artifact-count-button");
			const title = header.getByRole("heading", { level: 1 });
			const measure = async () => {
				const h = await header.boundingBox();
				const b = await button.boundingBox();
				const t = await title.boundingBox();
				expect(
					h && b && t,
					"header, button and title must have boxes",
				).toBeTruthy();
				const headerBox = h as { x: number; width: number };
				const buttonBox = b as { x: number; width: number };
				const titleBox = t as { x: number; width: number };
				return {
					// From the button's right edge to the header's right edge.
					inset:
						headerBox.x + headerBox.width - (buttonBox.x + buttonBox.width),
					// How far the title's centre is from the header's centre.
					offCentre:
						titleBox.x +
						titleBox.width / 2 -
						(headerBox.x + headerBox.width / 2),
					buttonLeft: buttonBox.x,
					titleRight: titleBox.x + titleBox.width,
				};
			};

			const closed = await measure();
			// The mockup's 12px, give or take the button's own border.
			expect(closed.inset).toBeGreaterThanOrEqual(8);
			expect(closed.inset).toBeLessThanOrEqual(14);
			expect(Math.abs(closed.offCentre)).toBeLessThanOrEqual(1);
			expect(closed.titleRight).toBeLessThanOrEqual(closed.buttonLeft);

			// With the panel open the chat column narrows; the button stays at
			// its right end and the title stays centred.
			await button.click();
			await expect(page.getByTestId("artifact-panel-list")).toBeVisible();
			await page.waitForTimeout(400);
			const open = await measure();
			expect(open.inset).toBeGreaterThanOrEqual(8);
			expect(open.inset).toBeLessThanOrEqual(14);
			expect(Math.abs(open.offCentre)).toBeLessThanOrEqual(1);
			// Pressed, with its accessible name and count intact.
			await expect(button).toHaveAttribute("aria-pressed", "true");
			await expect(button).toContainText("1");
		});
	}

	// W6 — below the `lg` breakpoint the counter is no longer an in-flow row in
	// the header: it is a floating pill in the jump-to-latest controls' corner,
	// with a real touch target, above the composer. (The desktop title bar's
	// button, covered just above, is the counter above the breakpoint.)
	for (const viewport of [
		{ width: 900, height: 700 },
		{ width: 390, height: 844 },
	]) {
		test(`floats as a 44 px pill at the chat's right edge below the lg breakpoint (${viewport.width}x${viewport.height})`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			const conversationId = await createEmptyConversation(
				page,
				"Compact header",
			);
			await seedProducedFile(await testUserId(), conversationId);
			await openChatAndReload(page, conversationId);

			// The old in-flow compact row is gone; the pill is what is drawn.
			await expect(page.locator(".chat-title-bar-compact")).toHaveCount(0);
			await expect(page.locator(".chat-title-bar")).toBeHidden();
			const pill = page.getByTestId("artifact-count-button-compact");
			await expect(pill).toBeVisible();
			await expect(page.getByTestId("artifact-counter-pill")).toBeVisible();

			const box = await pill.boundingBox();
			expect(box, "the pill must have a box").toBeTruthy();
			const b = box as {
				x: number;
				y: number;
				width: number;
				height: number;
			};
			// A touch target, not a 32 px header chip.
			expect(b.width).toBeGreaterThanOrEqual(44);
			expect(b.height).toBeGreaterThanOrEqual(44);

			const chat = await page.locator(".chat-main").boundingBox();
			expect(chat, "the chat column must have a box").toBeTruthy();
			const c = chat as { x: number; width: number };
			// The same corner as the jump-to-latest controls: `--space-md` in
			// from the chat column's right edge (no safe-area inset here).
			const inset = c.x + c.width - (b.x + b.width);
			expect(inset).toBeGreaterThanOrEqual(12);
			expect(inset).toBeLessThanOrEqual(20);

			// Above the composer, never over it.
			const composer = await page.locator(".composer-shell").boundingBox();
			expect(composer, "the composer must have a box").toBeTruthy();
			expect(b.y + b.height).toBeLessThanOrEqual((composer as { y: number }).y);
		});
	}

	for (const width of [320, 390]) {
		test(`the tool-health notice and artifact count can each be tapped at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 700 });
			await page.route("**/api/system/capabilities", (route) =>
				route.fulfill({
					json: {
						degraded: [{ tool: "run_python", backend: "sandbox", since: "" }],
						checkedAt: "",
					},
				}),
			);
			const id = await createEmptyConversation(
				page,
				"Files during a tool outage",
			);
			await seedProducedFile(await testUserId(), id);
			await openChatAndReload(page, id);
			const notice = page.getByTestId("degraded-capabilities-banner");
			const count = page.getByTestId("artifact-count-button-compact");
			await expect(count).toBeVisible();
			await expect(notice).toBeVisible();
			const band = await notice.boundingBox();
			const pill = await count.boundingBox();
			if (!pill || !band)
				throw new Error("Missing file count or notice bounds");
			expect(pill.x).toBeGreaterThanOrEqual(band.x + band.width);
			const thread = await page
				.locator(".chat-messages .scroll-container")
				.boundingBox();
			if (!thread) throw new Error("Missing message scroll area");
			expect(
				thread.y,
				"the count leaves the thread's download links available",
			).toBeGreaterThanOrEqual(pill.y + pill.height);
			await notice.getByRole("button").click();
			await expect(notice).toBeHidden();
			await count.click();
			await expect(
				page.getByTestId("artifact-panel-list-mobile"),
			).toBeVisible();
		});
	}

	test("opens the File's preview from the list, and closing returns to the chat", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Make me a trip summary",
		);
		await seedProducedFile(await testUserId(), conversationId);
		await openChatAndReload(page, conversationId);

		await page.getByTestId("artifact-count-button").click();
		// Each row is an ArtifactCard (chrome="row", redesign §5.2/Wave 2.5 Step
		// 4): the whole row is the one clickable affordance, named after its own
		// title — never a separate "Open" button.
		await page
			.getByTestId("artifact-panel-list")
			.getByTestId("artifact-row")
			.click();

		const shell = workspacePanel(page);
		await expect(shell).toBeVisible();
		await expect(shell.getByTestId("page-scroll-container")).toBeVisible();

		await shell
			.getByRole("button", { name: "Close document workspace" })
			.click();

		await expect(shell).not.toBeVisible();
		// The chat surface — composer and message area — is untouched.
		await expect(page.getByTestId("message-input")).toBeVisible();
	});

	for (const width of [1440, 390]) {
		test(`compares and restores a generated file at ${width}px while preserving both originals`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
			const conversationId = await createEmptyConversation(
				page,
				"Make and revise notes",
			);
			const userId = await testUserId();
			const familyId = randomUUID();
			const assistantMessageId = randomUUID();
			await db.insert(messages).values({
				id: assistantMessageId,
				conversationId,
				role: "assistant",
				content: "Here are both takes.",
			});
			const originals = [
				{
					filename: "Notes v1.txt",
					text: "Earlier result with a long line that needs to wrap on the phone.\nUnchanged row.\nRemoved line.",
				},
				{
					filename: "Notes v2.txt",
					text: "Current result with a longer line that needs to wrap at a 390-pixel viewport.\nUnchanged row.\nAdded line.",
				},
			];
			for (const [index, original] of originals.entries()) {
				const file = await storeGeneratedFile(conversationId, userId, {
					filename: original.filename,
					mimeType: "text/plain",
					content: Buffer.from(original.text),
					assistantMessageId,
				});
				await db.insert(artifacts).values({
					id: randomUUID(),
					userId,
					conversationId,
					type: "generated_output",
					name: original.filename,
					mimeType: "text/plain",
					metadataJson: JSON.stringify({
						documentFamilyId: familyId,
						versionNumber: index + 1,
						sourceChatFileId: file.id,
						originalChatFileId: file.id,
					}),
				});
			}
			await openChatAndReload(page, conversationId);
			await page
				.getByTestId(
					width === 390
						? "artifact-count-button-compact"
						: "artifact-count-button",
				)
				.click();
			await page
				.getByTestId(
					width === 390 ? "artifact-panel-list-mobile" : "artifact-panel-list",
				)
				.getByTestId("artifact-row")
				.filter({ hasText: "Notes v2.txt" })
				.click();

			const shell =
				width === 390
					? page.getByTestId("document-workspace-mobile-shell")
					: workspacePanel(page);
			const historyButton = shell.getByRole("button", {
				name: "History",
				exact: true,
			});
			const history = shell.getByTestId("file-history");
			await historyButton.click();
			await expect(history).toBeVisible();
			await page.goBack();
			await expect(history).toBeHidden();
			await expect(shell).toBeVisible();
			await historyButton.click();
			await history.getByRole("button", { name: "Compare with now" }).click();
			await expect(history.getByText("Earlier result")).toBeVisible();
			await expect(history.getByText("Current result")).toBeVisible();
			const compare = history.getByRole("table", { name: "Compare with now" });
			await expect(
				compare
					.getByRole("row")
					.filter({ hasText: "Unchanged row." })
					.getByRole("cell"),
			).toHaveCount(2);
			expect(
				await compare.evaluate(
					(table) => table.scrollWidth <= table.clientWidth,
				),
			).toBe(true);
			if (width === 390) {
				const restoreButton = history.getByRole("button", {
					name: "Restore this version",
				});
				expect(
					(await restoreButton.boundingBox())?.height,
				).toBeGreaterThanOrEqual(44);
			}
			await history
				.getByRole("button", { name: "Restore this version" })
				.click();
			await expect(
				page.getByTestId("toast-entry").filter({
					hasText: "Restored version 1 as version 3. Nothing was lost.",
				}),
			).toBeVisible();
			await expect(
				history.getByText("Version 2", { exact: true }),
			).toBeVisible();
			await expect(
				history.getByText("Version 1", { exact: true }),
			).toBeVisible();
			await history
				.getByRole("button", { name: "Open current version" })
				.click();
			await expect(shell.getByText("Earlier result")).toBeVisible();

			const files = await db
				.select()
				.from(chatGeneratedFiles)
				.where(eq(chatGeneratedFiles.conversationId, conversationId));
			expect(files).toHaveLength(2);
			for (const file of files) {
				const response = await page.request.get(
					`/api/chat/files/${file.id}/preview`,
				);
				expect(response.ok()).toBe(true);
				expect(await response.text()).toBe(
					originals.find(({ filename }) => filename === file.filename)?.text,
				);
			}
		});
	}

	test("returns focus to the count button when the panel closes, not to the page body", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(
			page,
			"Make me a trip summary",
		);
		await seedProducedFile(await testUserId(), conversationId);
		await openChatAndReload(page, conversationId);

		const countButton = page.getByTestId("artifact-count-button");
		await countButton.click();
		await page
			.getByTestId("artifact-panel-list")
			.getByTestId("artifact-row")
			.click();
		// Scoped to the shell, not `page`: the mobile and desktop shells each
		// carry this testid at every viewport (CSS, not a conditional, decides
		// which is visible), so an unscoped page-wide query is ambiguous —
		// see the earlier test's own `shell`-scoped check above.
		const shell = workspacePanel(page);
		await expect(shell.getByTestId("page-scroll-container")).toBeVisible();

		await page
			.getByRole("button", { name: "Close document workspace" })
			.click();
		await expect(shell).not.toBeVisible();

		// A keyboard user who closes the panel from its own × must land
		// somewhere useful — the opener that is still on screen — rather than
		// falling back to <body>, which strands them at the top of the page.
		await expect(countButton).toBeFocused();
	});

	test("at 390x844 the button is reachable without scrolling and the panel opens with no horizontal overflow", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(
			page,
			"Make me a trip summary",
		);
		await seedProducedFile(await testUserId(), conversationId);
		await openChatAndReload(page, conversationId);

		const compactButton = page.getByTestId("artifact-count-button-compact");
		await expect(compactButton).toBeVisible();
		const box = await compactButton.boundingBox();
		expect(box).not.toBeNull();
		// Reachable without scrolling: within the viewport already, no page
		// scroll needed to bring it into view.
		expect(box?.y).toBeGreaterThanOrEqual(0);
		expect(box?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(844);

		await expect(compactButton).toHaveAttribute("aria-pressed", "false");
		await compactButton.click();
		// Below `md`, the mobile backdrop shell renders the list, not the
		// desktop aside (its own, distinct test id — see the count button's
		// own comment above for why the two shells need separate ids).
		await expect(page.getByTestId("artifact-panel-list-mobile")).toBeVisible();
		// Item 10 of the client review: the compact button reflects the open
		// panel too.
		await expect(compactButton).toHaveAttribute("aria-pressed", "true");

		const hasHorizontalOverflow = await page.evaluate(
			() =>
				document.documentElement.scrollWidth >
				document.documentElement.clientWidth,
		);
		expect(hasHorizontalOverflow).toBe(false);
	});

	// Regression test: this spec's own 390×844 test above never proceeded past
	// the list (see the file's header comment on scope). Opening a specific
	// item from the MOBILE list used to leave the workspace unreachable —
	// `DocumentWorkspace.svelte`'s mobile shell had no distinguishing test
	// hook at all, so nothing could ever confirm the transition landed, no
	// matter how correctly the underlying state changed. Fixed in
	// `DocumentWorkspace.svelte` by giving the mobile shell its own
	// `data-testid="document-workspace-mobile-shell"` (not the desktop
	// `<aside>`'s role="complementary", which stayed desktop-only — reusing it
	// on mobile broke dozens of desktop-only component tests in jsdom, which
	// does not filter accessibility queries by computed style); this proves
	// the full mobile list→document transition now works end to end, not just
	// the list.
	test("opens the File's preview from the MOBILE list, reaching the same workspace desktop reaches", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(
			page,
			"Make me a trip summary",
		);
		await seedProducedFile(await testUserId(), conversationId);
		await openChatAndReload(page, conversationId);

		await page.getByTestId("artifact-count-button-compact").click();
		await page
			.getByTestId("artifact-panel-list-mobile")
			.getByTestId("artifact-row")
			.click();

		const shell = page.getByTestId("document-workspace-mobile-shell");
		await expect(shell).toBeVisible();
		await expect(
			shell.getByTestId("page-scroll-container-mobile"),
		).toBeVisible();

		await shell
			.getByRole("button", { name: "Close document workspace" })
			.click();
		await expect(shell).not.toBeVisible();
	});
});
