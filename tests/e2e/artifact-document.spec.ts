import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { artifacts, users } from "../../src/lib/server/db/schema";
import { createDocumentArtifact } from "../../src/lib/server/services/artifacts";
import { runReadArtifactTool } from "../../src/lib/server/services/normal-chat-tools/artifact-tools/read";
import { parseDocument } from "../../src/lib/shared/artifact-document/blocks";
import {
	AI_SMOKE_API_KEY,
	AI_SMOKE_EDIT_ARTIFACT_FINAL_TEXT,
	AI_SMOKE_EDIT_ARTIFACT_MARKER,
	AI_SMOKE_MODEL_ID,
	AI_SMOKE_REFUSE_SLOWLY_MARKER,
	encodeEditArtifactScenarioPayload,
} from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import {
	configureFakeNormalChatCapacity,
	createEmptyConversation,
	expectTopmost,
	login,
	sendMessage,
	waitForStableBoundingBox,
	workspacePanel,
} from "./helpers";

// Slice 1's T8/T9/T11 surfaces: change marks, Keep/Undo and the refusal
// notice are unit-tested directly against a real Tiptap editor in
// `src/lib/components/artifacts/document/marks.test.ts`, `ChangeBar.test.ts`,
// `AlfyWriting.test.ts`, `RefusalNotice.test.ts` and `DocumentBody.test.ts`
// (the last with a fake editor module, proving DocumentBody's OWN reaction to
// `alfyActivity` — the shimmer, the reload, the marks, the notice). They also
// fire only in response to a real chat turn while an already-open panel is
// live, so "T8 live"'s own end-to-end proof is the
// `AI_SMOKE_EDIT_ARTIFACT_MARKER` scenario below (`openai-compatible-provider.ts`)
// driving a REAL `edit_artifact` call through the real `/api/chat/stream`
// path — never a seeded/pre-applied `PatchResult`, which would prove nothing
// about the live wiring (a mark is a purely in-session annotation, never part
// of the stored Markdown). The "Ask Alfy" / "Comment" selection bubble is
// T10's surface, covered by `tests/e2e/artifact-document-comments.spec.ts`.
//
// FIXED, formerly CRITICAL finding (not introduced by T8/T9/T11, found while
// writing this file, root-caused and fixed in `document-editor.ts`): against
// a REAL browser, any edit that reached `DocumentBody.svelte`'s
// `currentCanonicalMarkdown()` — typing a character, clicking "Add a tab",
// choosing a chip option — eventually threw `RangeError: Maximum call stack
// size exceeded` inside ProseMirror's `Fragment.nodesBetween`, reached either
// through `readMarkdown` → `EditorView.dispatch` → `@tiptap/extension-table`'s
// `fixTables` `appendTransaction`, or later through a plain
// `editor.isActive(...)` call in `updateActiveActionIds`. Neither of those was
// the actual cause: `readMarkdown`'s two throwaway marker-insert/-delete
// transactions dispatched without Tiptap's `preventUpdate` meta flag, so each
// one fired `Editor`'s `update` event, which is wired to
// `DocumentBody.svelte`'s `handleUpdate` — which calls
// `currentCanonicalMarkdown()`, which calls `readMarkdown` again, whose two
// dispatches fired `update` again, unboundedly, synchronously, until the call
// stack overflowed; whichever tree-walk (`fixTables`, `isActive`) happened to
// be running when the limit was hit is what the stack trace showed, not the
// cause. `document-editor.test.ts`'s own round-trip test (T7.5) never caught
// this because it calls `createDocumentEditor`/`loadMarkdown`/`readMarkdown`
// without wiring an `onUpdate` callback at all, so Tiptap's `update` event had
// nothing to re-enter. Fixed by marking every internal, non-user-edit
// dispatch in `document-editor.ts`/`extensions.ts` (`readMarkdown`'s two
// transactions, `ensureBlockIds`, `loadMarkdown`'s `setContent`) with
// `preventUpdate: true` / `emitUpdate: false`. Regression coverage: "sustained
// edits — typing, a table cell, adding a tab, and a chip change — never crash
// the editor" below drives all four triggers back to back in one open editor
// and asserts no `pageerror` fired.

async function testUserId(): Promise<string> {
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, "admin@local"))
		.limit(1);
	expect(user, "the e2e admin must exist").toBeTruthy();
	return user.id;
}

/** Seeds a real Document artifact (through the real service, not a raw insert) so its body is genuinely canonical Markdown with real block ids. */
async function seedDocument(params: {
	conversationId: string;
	title: string;
	markdown: string;
	tabs?: { id: string; title: string; startBlockId: string }[];
}): Promise<string> {
	const userId = await testUserId();
	const record = await createDocumentArtifact({
		userId,
		conversationId: params.conversationId,
		title: params.title,
		markdown: params.markdown,
		author: "user",
		summary: "Seeded for E2E",
	});
	if (params.tabs) {
		await db
			.update(artifacts)
			.set({
				metadataJson: JSON.stringify({
					artifactType: "document",
					title: params.title,
					tabs: params.tabs,
				}),
			})
			.where(eq(artifacts.id, record.id));
	}
	return record.id;
}

/** The artifact's raw stored `content_text` — the ground truth an autosave/tab/chip write actually lands in. */
async function readStoredBody(artifactId: string): Promise<string> {
	const [row] = await db
		.select({ contentText: artifacts.contentText })
		.from(artifacts)
		.where(eq(artifacts.id, artifactId))
		.limit(1);
	return row?.contentText ?? "";
}

async function readStoredMetadata(artifactId: string): Promise<string> {
	const [row] = await db
		.select({ metadataJson: artifacts.metadataJson })
		.from(artifacts)
		.where(eq(artifacts.id, artifactId))
		.limit(1);
	return row?.metadataJson ?? "";
}

async function openChatAndReload(page: Page, conversationId: string) {
	// Mirrors artifacts-panel.spec.ts's own helper: the model backend is
	// unreachable in this environment, so the first send never completes and
	// leaves the "pending message" flag set; clearing it directly is more
	// reliable than racing the client-side consume-on-mount logic.
	await page.evaluate((id) => {
		window.sessionStorage.removeItem(`pending-chat-message:${id}`);
	}, conversationId);
	await page.goto(`/chat/${conversationId}`);
	await page.reload({ waitUntil: "networkidle" });
}

/**
 * Below `md` the mobile backdrop shell renders a compact count button and a
 * distinct list id (`artifact-panel-list-mobile`), not the desktop aside's
 * `artifact-count-button` / `artifact-panel-list` — mirroring
 * `artifacts-panel.spec.ts`'s own 390×844 test, which the mobile-toolbar
 * tests below need too since they run at that width.
 */
async function openDocumentFromPanel(page: Page) {
	const isMobile = (page.viewportSize()?.width ?? 1440) < 768;
	const countButton = page.getByTestId(
		isMobile ? "artifact-count-button-compact" : "artifact-count-button",
	);
	// The desktop shell is a real `<aside>` (role="complementary" for free);
	// the mobile shell is a `<section>` with its own dedicated testid instead
	// — NOT the same role/name pair, on purpose. Both shells are always real
	// DOM nodes at every viewport (CSS, not a conditional, decides which one
	// is visible), and jsdom's component tests do not filter `getByRole` by
	// computed style the way a real browser's accessibility tree does; giving
	// the mobile shell the identical role/name broke dozens of desktop-only
	// component tests that (correctly, for a real browser) assume that pair
	// is unique. Distinct identifiers side-step that entirely.
	const shell = isMobile
		? page.getByTestId("document-workspace-mobile-shell")
		: workspacePanel(page);
	const scrollContainer = shell.getByTestId(
		isMobile ? "page-scroll-container-mobile" : "page-scroll-container",
	);

	// The panel's open/showing state can persist across a reload
	// (sessionStorage) — a caller that reloads and calls this again (the T8
	// live test below) may already find a document open and showing. The
	// count button now toggles (Wave 2.5 Step 4: clicking it while the panel
	// is open closes it instead), so clicking it unconditionally here would
	// close an already-open panel rather than open one — skip straight
	// through when there is nothing left to do. A bounded `waitFor` (not a
	// synchronous `isVisible()`) gives the restore its own brief chance to
	// finish hydrating after `networkidle`, which only covers the network
	// leg and not the client-side re-selection that follows it; it still
	// resolves quickly in the common already-open case and falls through to
	// the click path below within 2s when the panel is genuinely closed.
	const alreadyShowing = await scrollContainer
		.waitFor({ state: "visible", timeout: 2_000 })
		.then(() => true)
		.catch(() => false);
	if (alreadyShowing) {
		return shell;
	}

	if ((await countButton.getAttribute("aria-pressed")) !== "true") {
		await countButton.click();
	}
	const list = page.getByTestId(
		isMobile ? "artifact-panel-list-mobile" : "artifact-panel-list",
	);
	// A generous timeout absorbs the dev server's one-time compile of the
	// Document editor's module graph (Tiptap and everything it pulls in) on
	// the very first Document ever opened in a test run — every later open in
	// the same run is instant because Vite has already transformed it. The
	// workspace becoming visible is the SAME one-time cost (it waits on the
	// same lazy import), so it gets the same generous budget.
	//
	// Redesign §5.2 (Wave 2.5 Step 4): each row is an ArtifactCard
	// chrome="row" now — the whole row is the button, named after its own
	// title, never a separate "Open" affordance — so this opens whichever row
	// is first (every caller here seeds exactly one document) by its shared
	// data-testid instead of a label that no longer exists.
	await list.getByTestId("artifact-row").first().click({ timeout: 30_000 });
	await expect(shell).toBeVisible({ timeout: 30_000 });
	await expect(scrollContainer).toBeVisible();
	return shell;
}

test.describe("the Document panel", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("opens a document from the panel and shows its content in the editor", {
		tag: "@smoke",
	}, async ({ page }) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Vienna trip plan",
			markdown: "# Vienna trip\n\nBook the hotel by Friday.",
		});
		await openChatAndReload(page, conversationId);

		const shell = await openDocumentFromPanel(page);

		// "Vienna trip plan" (the title) and "Vienna trip" (the body's own
		// heading) both recur several times across the page shell (the
		// workspace header, a hidden breadcrumb/tooltip duplicate, …) — a
		// plain text match is not unique or reliably the VISIBLE one, so this
		// scopes to the workspace and asserts the actual body heading by role.
		// `exact: true` also rules out ArtifactPanelHeader's own <h2> title
		// ("Vienna trip plan"), which a substring match would otherwise catch
		// too (redesign §8, Wave 2.5 Step 3).
		await expect(
			shell.getByRole("heading", { name: "Vienna trip", exact: true }),
		).toBeVisible();
		await expect(page.getByText("Book the hotel by Friday.")).toBeVisible();
	});

	test("editing text autosaves through the body route, and the change survives a reload", {
		tag: "@smoke",
	}, async ({ page }) => {
		const conversationId = await createEmptyConversation(page);
		const artifactId = await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "Original text.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const editor = page.locator(".document-editor-host .document-content");
		await editor.click();
		await editor.pressSequentially(" Added by the test.");

		// Polls the ACTUAL persisted row rather than racing a specific network
		// response: the 800ms autosave debounce means the PATCH lands some time
		// after the last keystroke, and the row is the real ground truth for
		// "did the save happen" regardless of exactly which request carried it.
		await expect
			.poll(() => readStoredBody(artifactId), { timeout: 15_000 })
			.toContain("Original text. Added by the test.");

		await page.reload({ waitUntil: "networkidle" });
		await expect(
			page.getByText("Original text. Added by the test."),
		).toBeVisible();
	});

	test("hides the tab strip for a single-tab document", async ({ page }) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "Just one section.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		await expect(page.getByRole("tab")).toHaveCount(0);
		// "Add a tab" stays reachable even with the strip hidden.
		await expect(page.getByRole("button", { name: "Add a tab" })).toBeVisible();
	});

	test("shows every tab from a multi-section document, first one active, and adding one persists", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		const artifactId = await seedDocument({
			conversationId,
			title: "Trip",
			markdown: "# Plan\n\nBook the hotel.\n\n# Budget\n\nEstimate: $500.",
			tabs: [
				{ id: "tab-plan", title: "Plan", startBlockId: "" },
				{ id: "tab-budget", title: "Budget", startBlockId: "" },
			],
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const tabs = page.getByRole("tab");
		await expect(tabs).toHaveCount(2);
		await expect(tabs.nth(0)).toHaveText("Plan");
		await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");

		await page.getByRole("button", { name: "Add a tab" }).click();
		await expect(page.getByRole("tab")).toHaveCount(3);
		await expect(page.getByRole("tab").nth(2)).toHaveText("New section");

		// Confirms the write actually reached the stored row before reloading —
		// a reload racing an in-flight save would otherwise show 2 tabs again
		// and the test would look like a UI bug that is really just a race.
		await expect
			.poll(() => readStoredMetadata(artifactId), { timeout: 15_000 })
			.toContain("New section");

		await page.reload({ waitUntil: "networkidle" });
		await expect(page.getByRole("tab")).toHaveCount(3);
	});

	test("renames a document tab in place and adds or removes a link to the selection", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		const artifactId = await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "<!--b:first-->\nRevenue sheet\n\n<!--b:second-->\nSummary",
			tabs: [
				{ id: "tab-revenue", title: "Plan", startBlockId: "first" },
				{ id: "tab-summary", title: "Summary", startBlockId: "second" },
			],
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		await page.getByRole("tab", { name: "Plan" }).dblclick();
		const title = page.getByRole("textbox", { name: "Rename this tab" });
		await expect(title).toBeFocused();
		await title.fill("Revenue");
		await title.press("Enter");
		await expect(page.getByRole("tab", { name: "Revenue" })).toBeFocused();
		await expect
			.poll(() => readStoredMetadata(artifactId))
			.toContain("Revenue");

		const paragraph = page
			.locator(".document-editor-host")
			.getByText("Revenue sheet", { exact: true });
		await paragraph.click();
		await page.keyboard.press("Home");
		await page.keyboard.press("Shift+End");
		const linkButton = page
			.getByRole("toolbar", { name: "Document" })
			.getByRole("button", { name: "Link", exact: true });
		await linkButton.click();
		const popup = page.getByRole("dialog", { name: "Link", exact: true });
		const address = popup.getByRole("textbox", { name: "Link address" });
		await expect(address).toBeFocused();
		await address.fill("https://example.com/revenue");
		await popup.getByRole("button", { name: "Add link" }).click();
		const link = page
			.locator(".document-editor-host")
			.getByRole("link", { name: "Revenue sheet" });
		await expect(link).toHaveAttribute("href", "https://example.com/revenue");

		await link.click();
		await linkButton.click();
		await expect(address).toHaveValue("https://example.com/revenue");
		await popup.getByRole("button", { name: "Remove link" }).click();
		await expect(link).toHaveCount(0);
		await expect(paragraph).toBeVisible();
	});

	// Review 2.5 Important finding (rd/review-2-5.md:183-190): the ⋯ menu was
	// `position: absolute` inside `.document-tabs`, whose own
	// `overflow-x: auto` (needed so a long tab strip scrolls sideways
	// instead of wrapping) coerces its unset `overflow-y` to `auto` too
	// (same CSS-spec quirk as the nested-scroller finding elsewhere in this
	// review) — clipping the menu the moment it dropped below the strip's
	// own row height. Only reachable through a real browser's geometry
	// (jsdom has no layout engine); keyboard/focus coverage lives in
	// Tabs.test.ts.
	test("the ⋯ menu on the active tab is not clipped by the strip's own overflow, and keyboard access works", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Trip",
			markdown: "# Plan\n\nBook the hotel.\n\n# Budget\n\nEstimate: $500.",
			tabs: [
				{ id: "tab-plan", title: "Plan", startBlockId: "" },
				{ id: "tab-budget", title: "Budget", startBlockId: "" },
			],
		});
		await openChatAndReload(page, conversationId);
		const shell = await openDocumentFromPanel(page);

		// The panel's own open/push entrance motion can still be sliding the
		// tab strip when this runs right after `openDocumentFromPanel`
		// returns (same trap `artifact-document-selection-bubble.spec.ts`'s
		// own comment documents) — reading the trigger's rect (for the click
		// below) or the menu's rect (for the geometry checks further down)
		// mid-slide would measure a moving target instead of the settled
		// layout this test actually cares about.
		const tabStrip = shell.getByTestId("document-tabs");
		await waitForStableBoundingBox(tabStrip);

		const trigger = page.getByRole("button", { name: "Tab options" });
		await trigger.click();
		const menu = page.getByRole("menu");
		await expect(menu).toBeVisible();
		const renameItem = menu.getByRole("menuitem", { name: "Rename" });
		const deleteItem = menu.getByRole("menuitem", { name: "Delete tab" });
		await expect(renameItem).toBeVisible();
		await waitForStableBoundingBox(menu);

		// `toBeVisible()` only checks CSS visibility, never actual paint
		// order — `elementFromPoint` is the only way to catch "clipped by an
		// ancestor's accidental overflow", exactly like the phone-sheet
		// z-index regressions elsewhere in this suite.
		const isOnTop = await menu.evaluate((node) => {
			const rect = node.getBoundingClientRect();
			const top = document.elementFromPoint(
				rect.x + rect.width / 2,
				rect.y + rect.height / 2,
			);
			return !!top && node.contains(top);
		});
		expect(
			isOnTop,
			"the tab menu must be topmost, not clipped by the strip's own overflow",
		).toBe(true);

		// Focus starts on Rename, ArrowDown/Up cycle to Delete and wrap back.
		await expect(renameItem).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(deleteItem).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(renameItem).toBeFocused();

		// Escape closes the menu and returns focus to its own trigger.
		await page.keyboard.press("Escape");
		await expect(menu).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	// Review 2.5 Important finding (rd/review-2-5.md:191-197, triage "fix
	// first"; ruling 61 "tabs show only their own section"): a brand-new tab
	// used to own no block at all, so `buildTabSectionDecorations`'s own
	// safety net ("active tab owns zero blocks -> show everything") always
	// fired — the new, supposedly empty section showed the WHOLE document.
	test("adding a tab shows only its own (empty) section, not the whole document — and that survives a reload", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		const title = "Trip";
		const userId = await testUserId();
		const record = await createDocumentArtifact({
			userId,
			conversationId,
			title,
			markdown: "# Plan\n\nBook the hotel.\n\n# Budget\n\nEstimate: $500.",
			author: "user",
			summary: "Seeded for E2E",
		});
		const artifactId = record.id;
		// Real startBlockIds, not "" — a real multi-tab document (built up
		// through `Tabs.svelte`'s own `addTab`, now that this finding is
		// fixed) never has two tabs sharing the empty-string placeholder;
		// seeding it that way would leave `buildTabSectionDecorations`'s own
		// ownership walk unable to tell the FIRST two tabs apart from each
		// other (neither block's real id ever matches "") and prove nothing
		// about the actual bug.
		// Four blocks: "# Plan" heading, "Book the hotel." paragraph, "# Budget"
		// heading, "Estimate: $500." paragraph — each tab anchors at its OWN
		// heading (index 0 and 2), so the paragraph right after it inherits
		// that ownership through the walk's own "carry the last matched tab
		// forward" rule, exactly like a real multi-section document.
		const blocks = parseDocument(record.body ?? "", { mint: false }).blocks;
		expect(blocks, "the seed must produce four real blocks").toHaveLength(4);
		const planBlockId = blocks[0]?.id;
		const budgetBlockId = blocks[2]?.id;
		expect(planBlockId, "the seed must produce four real blocks").toBeTruthy();
		expect(
			budgetBlockId,
			"the seed must produce four real blocks",
		).toBeTruthy();
		await db
			.update(artifacts)
			.set({
				metadataJson: JSON.stringify({
					artifactType: "document",
					title,
					tabs: [
						{ id: "tab-plan", title: "Plan", startBlockId: planBlockId },
						{ id: "tab-budget", title: "Budget", startBlockId: budgetBlockId },
					],
				}),
			})
			.where(eq(artifacts.id, artifactId));
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);
		await expect(page.getByText("Book the hotel.")).toBeVisible();

		await page.getByRole("button", { name: "Add a tab" }).click();
		const tabs = page.getByRole("tab");
		await expect(tabs).toHaveCount(3);
		await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");

		// The bug: every other section's blocks stayed visible too.
		await expect(page.getByText("Book the hotel.")).toBeHidden();
		await expect(page.getByText("Estimate: $500.")).toBeHidden();

		// Switching to an EXISTING tab still shows only its own content —
		// the new tab's anchor did not steal ownership of anything else.
		await tabs.nth(0).click();
		await expect(page.getByText("Book the hotel.")).toBeVisible();
		await expect(page.getByText("Estimate: $500.")).toBeHidden();

		// Persists: the new section's own anchor block, and the OTHER two
		// tabs' own content, all survive a reload (the new tab's empty
		// paragraph must round-trip through the stored Markdown, not just
		// exist for the current live session).
		await expect
			.poll(() => readStoredMetadata(artifactId), { timeout: 15_000 })
			.toContain("New section");
		await page.reload({ waitUntil: "networkidle" });
		const tabsAfterReload = page.getByRole("tab");
		await expect(tabsAfterReload).toHaveCount(3);
		// A generous timeout absorbs the dev server's one-time compile of the
		// Document editor's module graph if this reload happens to be the
		// first-ever load of it in a fresh test run.
		await expect(
			page.getByText("Book the hotel.", { exact: false }),
		).toBeAttached({ timeout: 30_000 });
		await tabsAfterReload.nth(2).click();
		// Wait for the click's own activation to register before reading
		// content visibility — `aria-selected` and the decoration it drives
		// both come from the same `handleTabActivate` call, but only the
		// former has a role/attribute Playwright can retry against.
		await expect(tabsAfterReload.nth(2)).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect(page.getByText("Book the hotel.")).toBeHidden();
		await expect(page.getByText("Estimate: $500.")).toBeHidden();
	});

	test("a status chip renders as a listbox with the localized label, and choosing another option writes the canonical token", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		const artifactId = await seedDocument({
			conversationId,
			title: "Trip",
			markdown: 'Hotel: [chip kind="status" value="Booked"]',
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const select = page.locator(".tracker-chip-select");
		await expect(select).toBeVisible();
		await expect(select).toHaveValue("Booked");

		await select.selectOption("To book");

		await expect
			.poll(() => readStoredBody(artifactId), { timeout: 15_000 })
			.toContain('value="To book"');
	});

	// Regression test for the header comment's crash: a sustained run of real
	// edits — several keystrokes, a table cell, "Add a tab", and a chip change
	// — each reaches `currentCanonicalMarkdown` → `readMarkdown`, which used to
	// re-enter `handleUpdate` through its own throwaway marker-insert/-delete
	// dispatches and recurse until the stack overflowed. No single assertion
	// above exercises all four triggers back to back in one still-open editor,
	// which is exactly the shape a real editing session has.
	test("sustained edits — typing, a table cell, adding a tab, and a chip change — never crash the editor", async ({
		page,
	}) => {
		const pageErrors: string[] = [];
		page.on("pageerror", (error) => pageErrors.push(error.message));

		const conversationId = await createEmptyConversation(page);
		const artifactId = await seedDocument({
			conversationId,
			title: "Trip",
			markdown: [
				"# Plan",
				"",
				"Some notes.",
				"",
				"| a | b |",
				"| - | - |",
				"| 1 | 2 |",
				"",
				'Hotel: [chip kind="status" value="Booked"]',
			].join("\n"),
			tabs: [{ id: "tab-plan", title: "Plan", startBlockId: "" }],
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const editor = page.locator(".document-editor-host .document-content");
		await editor.click();
		await editor.pressSequentially("Typed once. ");
		await editor.pressSequentially("Typed twice. ");
		await editor.pressSequentially("Typed a third time.");

		const cell = page.locator("table td").first();
		await cell.click();
		await page.keyboard.type("edited ");

		await page.getByRole("button", { name: "Add a tab" }).click();
		const tabs = page.getByRole("tab");
		await expect(tabs).toHaveCount(2);

		// Review 2.5 (rd/review-2-5.md:191-197): adding a tab now correctly
		// activates and shows ONLY the new (empty) section — the chip below
		// lives in the ORIGINAL "Plan" tab, so this switches back to it first.
		// Before that finding's fix, every block stayed visible regardless of
		// the active tab (the exact bug), which is the only reason this test's
		// sequence ever reached the chip without this step.
		await tabs.nth(0).click();

		const select = page.locator(".tracker-chip-select");
		await select.selectOption("To book");
		await expect(select).toHaveValue("To book");

		// The ground truth that every trigger above actually reached the
		// server, not just the live DOM — the same poll-the-row pattern the
		// tests above use, now for the LAST edit in the sequence.
		await expect
			.poll(() => readStoredBody(artifactId), { timeout: 15_000 })
			.toContain("Typed a third time.");
		await expect
			.poll(() => readStoredBody(artifactId), { timeout: 15_000 })
			.toContain("edited");

		expect(pageErrors).toEqual([]);
	});
});

// FIXED, formerly SECOND FINDING (independent of the readMarkdown recursion
// above): opening a Document from the MOBILE panel list
// (`artifact-panel-list-mobile`) did not reach a visible
// `role="complementary" name="Document workspace"` within 30s, even though
// the identical click sequence (`openDocumentFromPanel`) worked reliably at
// desktop width and `artifacts-panel.spec.ts`'s own 390×844 test confirmed
// the mobile LIST itself opened correctly. Root cause, found by running this
// suite's own helper against the real DOM: `DocumentWorkspace.svelte` renders
// TWO real shells for the "a document is open" state — a mobile `<section>`
// and a desktop `<aside>` — always both in the DOM at once, with CSS
// (`display: none` outside each one's own breakpoint) deciding which is
// actually shown. The desktop `<aside>` gets `role="complementary"` for free
// from its tag; the mobile `<section>` had only an `aria-label`, which gives
// it the "region" role, never "complementary" — so `getByRole("complementary",
// ...)` could never match it, no matter how correctly the state transition
// itself worked. Separately, the desktop shell's inner
// `data-testid="page-scroll-container"` div had no mobile counterpart at all.
// Fixed by giving the mobile shell its own dedicated identifiers instead —
// `data-testid="document-workspace-mobile-shell"` on the section itself and
// `data-testid="page-scroll-container-mobile"` on its content div — rather
// than reusing the desktop's role/name pair or testid. Reusing them was the
// first fix tried here; it broke dozens of desktop-only component tests
// across `DocumentWorkspace.test.ts` and its dependents, because jsdom does
// not filter `getByRole`/`querySelectorAll` by computed style the way a real
// browser's accessibility tree does, so BOTH shells matched every query those
// tests assumed was uniquely the desktop one. `openDocumentFromPanel` (and
// `artifacts-panel.spec.ts`'s equivalent) now picks the right pair of
// identifiers by viewport instead.
test.describe("the Document mobile toolbar", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("at 390x844 the toolbar stays within its budget and the editor keeps most of the viewport", async ({
		page,
	}) => {
		// RV-1B: this used to measure 53px, 5px over the 48px budget: the
		// global mobile stylesheet's "icon controls should meet the 44px
		// target" rule (`src/app.css`'s `@media (max-width: 767px)` block)
		// makes every `.btn-icon-bare` 44px, this toolbar's included, on top
		// of the row's own 2×4px padding. That was first answered by opting
		// the buttons out to 36px; review 233-238 asked for the 44px targets
		// back (redesign §5.4), so the buttons are 44px and the row has no
		// vertical padding: 1px border + 44px button = 45px, inside the same
		// budget (`artifact-document-touch-targets.spec.ts` asserts the 44px).
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "Some text to fill the editor.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const toolbar = page.getByRole("toolbar", { name: "Document" });
		const box = await toolbar.boundingBox();
		expect(box).not.toBeNull();
		// The prototype's own toolbar was 226px/27% (fixed: 137px) of an 844px
		// viewport (Review Focus 7) — this budget is deliberately below both.
		expect(box?.height ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(48);

		const editorHost = page.locator(".document-editor-host");
		const editorBox = await editorHost.boundingBox();
		expect(editorBox).not.toBeNull();
		expect((editorBox?.height ?? 0) / 844).toBeGreaterThanOrEqual(0.6);
	});

	test("six primary actions are on the row and the rest open in a More sheet", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "Some text.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const toolbar = page.getByRole("toolbar", { name: "Document" });
		// 6 primary actions + the "More" trigger.
		await expect(toolbar.getByRole("button")).toHaveCount(7);

		await toolbar.getByRole("button", { name: "More" }).click();
		const sheet = page.getByRole("dialog");
		await expect(sheet).toBeVisible();
		const table = sheet.getByRole("button", { name: "Table" });
		await expect(table).toBeVisible();
		// Painted above the mobile panel's own backdrop (z-index 95), not under it:
		// a sheet at DialogShell's default z-50 passed every check above while it
		// sat behind the panel, and only paint order tells (the sheet's layer is
		// MobileToolbar's `zIndexClass`).
		await waitForStableBoundingBox(sheet);
		await expectTopmost(table, {
			message: "the More sheet's actions are on top of the mobile panel",
			probe: "center",
		});
	});

	test("the More sheet opens without scrolling the document, and Escape returns focus to its trigger", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "Some text.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const editorHost = page.locator(".document-editor-host");
		const scrollBefore = await editorHost.evaluate((el) => el.scrollTop);

		const moreButton = page
			.getByRole("toolbar", { name: "Document" })
			.getByRole("button", {
				name: "More",
			});
		await moreButton.click();
		await expect(page.getByRole("dialog")).toBeVisible();

		const scrollAfter = await editorHost.evaluate((el) => el.scrollTop);
		expect(scrollAfter).toBe(scrollBefore);

		await page.keyboard.press("Escape");
		await expect(page.getByRole("dialog")).not.toBeVisible();
		await expect(moreButton).toBeFocused();
	});

	test("the toolbar is not pushed off-screen at 390x420, the viewport with a phone keyboard open", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 420 });
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Notes",
			markdown: "Some text.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const toolbar = page.getByRole("toolbar", { name: "Document" });
		await expect(toolbar).toBeVisible();
		const box = await toolbar.boundingBox();
		expect(box).not.toBeNull();
		expect(box?.y).toBeGreaterThanOrEqual(0);
		expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(420);
	});

	// RV-1B, hunt item 8: "no horizontal overflow at 390 px". Nothing tested
	// this for an OPEN document — `artifacts-panel.spec.ts`'s own 390x844
	// overflow check only covers the panel LIST, never a document with real
	// content (its own header comment says so explicitly). A wide table is
	// the one block kind actually likely to force this: verified this
	// currently holds because the text column's `overflow-y: auto`
	// (`.document-content-text`) computes `overflow-x` to `auto` too (the CSS
	// spec's "if one axis is visible and the other is not, visible becomes
	// auto" rule), giving a wide table its own horizontal scrollbar inside
	// the content area rather than leaking into the page — but that
	// protection is implicit and undocumented anywhere in the CSS, so a
	// future refactor of that one `overflow-y` declaration could silently
	// reintroduce page-level horizontal scroll with nothing to catch it. This
	// test is that catch.
	test("a wide table does not force horizontal page scroll at 390x844", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(page);
		// One cell carries a long, space-free token (an id-like string) that
		// cannot line-wrap the way ordinary prose does — with wrapping,
		// `table-layout: auto`'s default column sizing can shrink every
		// OTHER cell's text onto more lines and fit inside 390px without the
		// table itself ever needing to overflow, which would silently defeat
		// the table's own horizontal-scroll assertion below.
		const wideTable = [
			"| Column Alpha | Column Beta | Column Gamma | Column Delta | Column Epsilon |",
			"| --- | --- | --- | --- | --- |",
			"| A rather long cell value here | AnUnbreakableTokenThatCannotWrapAcrossLines1234567890 | Yet more text in this cell | And even more content | The last column's long text |",
		].join("\n");
		await seedDocument({
			conversationId,
			title: "Wide table",
			markdown: wideTable,
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);
		// The table itself, not just the shell, must be on screen before an
		// overflow reading means anything.
		await expect(page.locator(".document-editor-host table")).toBeVisible();

		const overflow = await page.evaluate(() => ({
			scrollWidth: document.documentElement.scrollWidth,
			clientWidth: document.documentElement.clientWidth,
		}));
		expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);

		// Review 2.5 (rd/review-2-5.md:87-97): the horizontal scroll for a
		// wide table moved from `.document-content-text` (which was also,
		// accidentally, a second VERTICAL scroller — fixed separately) onto
		// Tiptap's own `.tableWrapper` div (the live editor's real DOM
		// parent of every `<table>` — a bare `table` element cannot scroll
		// directly: `display: table` boxes compute `overflow` to `visible`
		// regardless of the specified value). The unbreakable token in
		// "Column Beta" above must still genuinely overflow that wrapper's
		// own box and remain reachable by scrolling THERE, not just silently
		// clipped — the page-level check above alone cannot tell "scrolls
		// locally" apart from "cut off".
		const tableOverflow = await page
			.locator(".document-editor-host .tableWrapper")
			.evaluate((el) => ({
				scrollWidth: el.scrollWidth,
				clientWidth: el.clientWidth,
			}));
		expect(tableOverflow.scrollWidth).toBeGreaterThan(
			tableOverflow.clientWidth,
		);
	});
});

// T9 steps 4/7, revised by the redesign (§5.1 problem 4/§5.2, Wave 2.5 Step
// 4): the panel list's own card preview still feeds the row's SUBTITLE
// (tab count) from the server's bounded preview
// (`ArtifactCardSummary.documentPreview`), never a full-body fetch — but the
// row itself never shows the checklist inline any more (chrome="row"):
// ticking a task is something the OPEN document does, not the list. This
// still never touches the Tiptap editor at all for the subtitle-only half,
// so it stays unaffected by this file's header-comment `readMarkdown`
// recursion bug.
test.describe("the Document card's preview (T9 steps 4/7, redesign §5.2)", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("the row shows the tab-count subtitle, never the checklist itself", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Packing list",
			markdown: "# Packing\n\n- [ ] Charger\n\n- [ ] Passport",
		});
		await openChatAndReload(page, conversationId);

		await page.getByTestId("artifact-count-button").click();
		const list = page.getByTestId("artifact-panel-list");
		// `artifacts.document.cardSubtitle` is ICU-plural-aware (Wave 2.5 Step
		// 12) — this is the literal rendered text for the one default tab
		// `createDocumentArtifact` gives a fresh document.
		await expect(
			list.getByText("Document · 1 tab", { exact: true }),
		).toBeVisible();
		await expect(list.getByText("Charger")).not.toBeVisible();
		await expect(list.getByText("Passport")).not.toBeVisible();
		await expect(list.getByRole("checkbox")).toHaveCount(0);
	});

	test("ticking a task in the OPEN document writes it through the same patch path, and the row still shows no checklist", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		const artifactId = await seedDocument({
			conversationId,
			title: "Packing list",
			markdown: "# Packing\n\n- [ ] Charger\n\n- [ ] Passport",
		});
		await openChatAndReload(page, conversationId);
		const shell = await openDocumentFromPanel(page);

		// The real Tiptap task item, inside the open editor — the one place
		// ticking a task lives now. Structural (not role-based): Tiptap's
		// TaskItem does not guarantee a label/input pairing that resolves to
		// an accessible name matching the task's own text.
		const chargerItem = shell.locator("li", { hasText: "Charger" }).first();
		const chargerCheckbox = chargerItem.locator('input[type="checkbox"]');
		await expect(chargerCheckbox).not.toBeChecked();
		await chargerCheckbox.click();

		// The real ground truth: the stored Markdown itself, not just the
		// in-memory optimistic flip — proves the write actually landed through
		// applyPatchSet + saveArtifactBody.
		await expect
			.poll(() => readStoredBody(artifactId), { timeout: 10_000 })
			.toContain("[x] Charger");
		// The sibling task is untouched.
		await expect
			.poll(() => readStoredBody(artifactId))
			.toContain("[ ] Passport");

		// The list row itself still never shows the checklist (redesign §5.2),
		// tick or no tick.
		await page
			.getByRole("button", { name: "Back to this chat's items" })
			.click();
		const list = page.getByTestId("artifact-panel-list");
		await expect(list.getByText("Charger")).not.toBeVisible();
		await expect(list.getByRole("checkbox")).toHaveCount(0);
	});
});

// Wave 2.5 Step 0: a defect left over from redesign agent 1's prose pass.
// Spec §1 problem 1 / §5's `.tasks`/`.task` put the checkbox on the SAME line
// as its label; agent 1's CSS in `DocumentBody.svelte` already encodes that
// (`li[data-type='taskItem'] { display: flex; ... }`) but never matches the
// real editing DOM, so every task still rendered stacked. Root cause: Tiptap's
// `TaskItem` node has a custom `addNodeView()`, and a NodeView's HTML
// attributes come only from `getRenderedAttributes()` (each attribute's own
// `renderHTML`, which for `TaskItem` is just `checked` → `data-checked`) —
// the literal `'data-type': this.name` baked into the node's schema-level
// `renderHTML()` is a separate code path used only when there is NO NodeView,
// so it never reaches the live `<li>`. `data-checked` (always rendered, as
// `"true"` or `"false"`) is the attribute that is actually always present.
test.describe("inline task items (Wave 2.5 Step 0)", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	async function checkboxAndLabelCenters(shell: Locator) {
		const item = shell.locator("li", { hasText: "Charger" }).first();
		const checkbox = item.locator('input[type="checkbox"]');
		const label = item.locator("div p").first();
		const [checkboxBox, labelBox] = await Promise.all([
			checkbox.boundingBox(),
			label.boundingBox(),
		]);
		expect(checkboxBox, "checkbox must be visible").not.toBeNull();
		expect(labelBox, "label text must be visible").not.toBeNull();
		return {
			checkboxCenter: (checkboxBox?.y ?? 0) + (checkboxBox?.height ?? 0) / 2,
			labelCenter: (labelBox?.y ?? 0) + (labelBox?.height ?? 0) / 2,
		};
	}

	test("the checkbox and its first text line share one line at desktop width", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Packing list",
			markdown: "# Packing\n\n- [ ] Charger\n\n- [ ] Passport",
		});
		await openChatAndReload(page, conversationId);
		const shell = await openDocumentFromPanel(page);

		const { checkboxCenter, labelCenter } =
			await checkboxAndLabelCenters(shell);
		expect(Math.abs(checkboxCenter - labelCenter)).toBeLessThanOrEqual(6);
	});

	test("the checkbox and its first text line share one line at phone width", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Packing list",
			markdown: "# Packing\n\n- [ ] Charger\n\n- [ ] Passport",
		});
		await openChatAndReload(page, conversationId);
		const shell = await openDocumentFromPanel(page);

		const { checkboxCenter, labelCenter } =
			await checkboxAndLabelCenters(shell);
		expect(Math.abs(checkboxCenter - labelCenter)).toBeLessThanOrEqual(6);
	});
});

// Redesign §9.2, Wave 2.5 Step 12: "composer placeholder names the open item".
test.describe("the composer placeholder names the open item (Wave 2.5 Step 12)", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("names the document once it is open, and reverts once the panel closes", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Packing list",
			markdown: "Some notes.",
		});
		await openChatAndReload(page, conversationId);

		await expect(page.getByPlaceholder("Type a message...")).toBeVisible();

		await openDocumentFromPanel(page);
		await expect(
			page.getByPlaceholder("Ask Alfy about Packing list…"),
		).toBeVisible();

		// Closing the whole panel (the count button toggles it shut, Wave 2.5
		// Step 4) drops the specific-item state, so the composer reverts —
		// even though the document tab itself stays open underneath for a
		// quick reopen (push-navigation's own "back is instant" state).
		await page.getByTestId("artifact-count-button").click();
		await expect(page.getByPlaceholder("Type a message...")).toBeVisible();
	});

	test("names nothing while the panel shows the list, only once an item is open", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Packing list",
			markdown: "Some notes.",
		});
		await openChatAndReload(page, conversationId);

		// The list view alone (before picking a row) has no single item to name.
		await page.getByTestId("artifact-count-button").click();
		await expect(page.getByTestId("artifact-panel-list")).toBeVisible();
		await expect(page.getByPlaceholder("Type a message...")).toBeVisible();
	});
});

// T8 live: a REAL edit_artifact call, driven through the real /api/chat/stream
// path by the fake OpenAI-compatible provider harness (the mechanism
// instruction-suggestion-live.spec.ts already established for suggest_instruction)
// — never a seeded/pre-applied PatchResult, which would prove nothing about the
// live wiring (marks.ts's own header comment: the mark is a purely in-session
// annotation, never part of the stored Markdown). Establishes the
// "your words win" snapshot the same way a live read_artifact call would
// (runReadArtifactTool, called directly in test setup — the tool's own
// snapshot-writing behavior is exercised for real, just not through a second
// scripted model round trip this test does not need).
async function quoteDocumentParagraph(page: Page, text: string) {
	const paragraph = page
		.locator(".document-editor-host")
		.getByText(text, { exact: true });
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
		.getByRole("button", { name: "Ask Alfy" })
		.click();
}

// Owner's 3.0 call (2026-12): the passage pill belongs to the composer in the
// chat beside the panel and to a phone's docked composer, where it is the only
// way to see and drop the quote. The expanded desktop panel asks for "only the
// composer… without any pills on top". It is one MessageInput either way: the
// same node, the same draft and the same pending quote across the shape change.
test.describe("the quote pill and the panel's docked composer", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await login(page);
	});

	test("expanding the panel keeps the pending passage and its composer, without the pill; docking brings it back", async ({
		page,
	}) => {
		const conversationId = await createEmptyConversation(page);
		await seedDocument({
			conversationId,
			title: "Trip plan",
			markdown: "Book the hotel.\n\nBook the flight.",
		});
		await openChatAndReload(page, conversationId);
		await openDocumentFromPanel(page);

		const field = page.getByTestId("message-input");
		await field.fill("Keep this");
		const composerNode = await field.elementHandle();
		await quoteDocumentParagraph(page, "Book the hotel.");
		await expect(page.getByTestId("composer-passage-quote")).toContainText(
			"Book the hotel.",
		);

		// Expand: the one composer moves into the panel's foot, with its draft and
		// its pending quote, and the pill leaves the field alone.
		await workspacePanel(page)
			.getByRole("button", { name: /expand/i })
			.click();
		const expanded = page.locator(".workspace-shell-expanded:visible");
		await expect(expanded).toHaveCount(1);
		await expect(expanded.getByTestId("message-input")).toHaveValue(
			"Keep this",
		);
		expect(
			await field.evaluate((node, original) => node === original, composerNode),
		).toBe(true);
		await expect(expanded.getByTestId("composer-quote-group")).toHaveCount(0);
		await expect(expanded.getByTestId("composer-passage-quote")).toHaveCount(0);

		// Docked again: the chat's own composer, and the quote is still pending.
		await expanded
			.getByRole("button", { name: /to the docked workspace/ })
			.click();
		await expect(page.locator(".workspace-shell-expanded")).toHaveCount(0);
		await expect(page.getByTestId("message-input")).toHaveValue("Keep this");
		await expect(page.getByTestId("composer-passage-quote")).toContainText(
			"Book the hotel.",
		);
		expect(
			await field.evaluate((node, original) => node === original, composerNode),
		).toBe(true);
	});
});

test.describe("T8 live — a real edit_artifact call reaches the open panel", () => {
	const fakeProvider = createOpenAICompatibleProviderHarness();

	test.beforeAll(async () => {
		await fakeProvider.start();
	});

	test.afterAll(async () => {
		await fakeProvider.stop();
	});

	test.beforeEach(async () => {
		await fakeProvider.reset();
	});

	test("phone Document Ask retries the same failed turn once from the peek", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await login(page);
		const previousModelPreference = await snapshotUserModelPreference(page);
		const provider = await createTemporaryFakeProviderModel(
			page,
			fakeProvider.baseURL,
		);
		try {
			await updateUserModelPreference(page, provider.selectedModel);
			const conversationId = await createEmptyConversation(page);
			await seedDocument({
				conversationId,
				title: "Trip plan",
				markdown: "Book the hotel.",
			});
			await openChatAndReload(page, conversationId);
			await openDocumentFromPanel(page);
			await quoteDocumentParagraph(page, "Book the hotel.");
			await sendMessage(page, AI_SMOKE_REFUSE_SLOWLY_MARKER);
			const peek = page.getByTestId("composer-reply-peek");
			await expect(peek).toContainText("Alfy couldn't answer.", {
				timeout: 30_000,
			});

			const retries: string[] = [];
			page.on("request", (request) => {
				if (
					request.method() === "POST" &&
					request.url().endsWith("/api/chat/retry")
				) {
					retries.push(request.postDataJSON().userMessage);
				}
			});
			await peek.getByRole("button", { name: "Try again" }).click();
			await expect
				.poll(() => retries)
				.toEqual([
					`Trip plan: “Book the hotel.”\n\n${AI_SMOKE_REFUSE_SLOWLY_MARKER}`,
				]);
			await expect(peek).toContainText("Alfy couldn't answer.", {
				timeout: 30_000,
			});
			await expect(page.getByTestId("message-input")).toHaveValue("");
			const response = await page.request.get(
				`/api/conversations/${conversationId}`,
			);
			expect(response.ok()).toBe(true);
			const detail = (await response.json()) as {
				messages: { role: string; content: string }[];
			};
			expect(
				detail.messages
					.filter((message) => message.role === "user")
					.map((message) => message.content),
			).toEqual(retries);
		} finally {
			await updateUserModelPreference(page, previousModelPreference);
			await page.request.delete(`/api/admin/providers/${provider.providerId}`);
		}
	});

	test("the held landing locks named parts and rebases an in-flight stale save", async ({
		page,
	}) => {
		await login(page);
		const previousModel = await snapshotUserModelPreference(page);
		const provider = await createTemporaryFakeProviderModel(
			page,
			fakeProvider.baseURL,
		);
		const releaseSave = Promise.withResolvers<void>();
		const releaseLanding = Promise.withResolvers<void>();
		try {
			await updateUserModelPreference(page, provider.selectedModel);
			const conversationId = await createEmptyConversation(page);
			const artifactId = await seedDocument({
				conversationId,
				title: "Held landing",
				markdown: "Book the hotel.\n\nBook the flight.",
			});
			const blocks = await runReadArtifactTool({
				userId: await testUserId(),
				conversationId,
				artifactId,
				detail: "blocks",
				abortSignal: new AbortController().signal,
			});
			expect(blocks.modelPayload.success).toBe(true);
			if (!blocks.modelPayload.success || !("blocks" in blocks.modelPayload)) {
				throw new Error("Missing Document snapshot");
			}
			const [hotel, flight] = blocks.modelPayload.blocks as Array<{
				blockId: string;
				hash: string;
			}>;
			expect(hotel).toBeDefined();
			expect(flight).toBeDefined();
			await openChatAndReload(page, conversationId);
			const shell = await openDocumentFromPanel(page);
			const editor = shell.locator(".document-editor-host .document-content");
			const firstSave = Promise.withResolvers<void>();
			const landing = Promise.withResolvers<string>();
			const saves: { expectVersion: number; body: string }[] = [];
			const isBody = (url: URL) =>
				url.pathname === `/api/artifacts/${artifactId}/body`;
			await page.route(isBody, async (route) => {
				if (route.request().method() !== "PATCH") return route.continue();
				saves.push(route.request().postDataJSON());
				if (saves.length !== 1) return route.continue();
				firstSave.resolve();
				await releaseSave.promise;
				return route.continue();
			});
			await page.route(
				(url) => url.pathname === `/api/artifacts/${artifactId}`,
				async (route) => {
					if (route.request().method() !== "GET") return route.continue();
					const response = await route.fetch();
					const result = await response.json();
					if (result.artifact?.body?.includes("Book the hotel by Friday.")) {
						landing.resolve(result.artifact.body);
						await releaseLanding.promise;
					}
					await route.fulfill({ response });
				},
			);

			const hotelText = editor.getByText("Book the hotel.", { exact: true });
			await hotelText.click();
			await page.keyboard.press("End");
			await page.keyboard.insertText(" My own plan.");
			await firstSave.promise;
			await sendMessage(
				page,
				`${AI_SMOKE_EDIT_ARTIFACT_MARKER} ${encodeEditArtifactScenarioPayload({
					artifactId,
					applyBlockId: hotel.blockId,
					applyBaseHash: hotel.hash,
					refuseBlockId: flight.blockId,
					secondBaseHash: flight.hash,
				})}`,
			);
			expect(await landing.promise).toContain("Book the flight on Monday.");
			const locked = editor
				.locator(".block-lock")
				.filter({ hasText: "Book the hotel. My own plan." });
			await expect(locked).toBeVisible();
			await locked.click();
			await page.keyboard.press("Home");
			await page.keyboard.insertText("Blocked input");
			await expect(locked).not.toContainText("Blocked input");

			const outdatedSave = page.waitForResponse(
				(response) =>
					response.request().method() === "PATCH" &&
					isBody(new URL(response.url())) &&
					response.status() === 409,
			);
			releaseSave.resolve();
			const stale = await outdatedSave;
			expect(["stale", "version_conflict"]).toContain(
				(await stale.json()).reason,
			);
			expect(saves).toHaveLength(1);
			await expect(shell.locator(".document-save-banner")).toHaveCount(0);

			releaseLanding.resolve();
			await expect(editor.locator(".block-lock")).toHaveCount(0);
			await expect(editor).toContainText("Book the hotel. My own plan.");
			await expect(editor).toContainText("Book the flight on Monday.");
			await expect(editor.locator(".change-mark")).toHaveText(/on Monday/);
			await expect(
				shell.getByRole("region", { name: "Alfy changed 2 parts" }),
			).toContainText("Kept your typing in 1 part");
			await expect
				.poll(() => readStoredBody(artifactId))
				.toContain("Book the hotel. My own plan.");
			expect(await readStoredBody(artifactId)).toContain(
				"Book the flight on Monday.",
			);
			expect(saves).toHaveLength(2);
			expect(saves[1].expectVersion).toBeGreaterThan(saves[0].expectVersion);
			await expect(shell.locator(".document-save-banner")).toHaveCount(0);
		} finally {
			releaseSave.resolve();
			releaseLanding.resolve();
			await page.unrouteAll({ behavior: "wait" });
			await updateUserModelPreference(page, previousModel);
			await deleteTemporaryProvider(page, provider.providerId);
		}
	});

	test("marks only new words, shows the refusal in the bar, and keeps the marks through reload until Done", async ({
		page,
	}) => {
		// RV-1B: the file header's RangeError (readMarkdown/fixTables
		// recursion) is fixed — this test now exercises the real live wiring.
		// The verified persisted tool_call segment carries exactly the right
		// metadata ({ok:true, appliedCount:1, refusedBlocksJson:[{blockId,
		// reason: "block_changed"}]}), proving landAlfyActivity's own
		// `loadMarkdownFn(editor, newBody)` call lands correctly for a REAL
		// edit_artifact call in a real browser. This is the regression
		// coverage for T8 live's marks/refusal-notice wiring.
		await login(page);
		const previousModelPreference = await snapshotUserModelPreference(page);
		let temporaryProvider: {
			providerId: string;
			selectedModel: string;
		} | null = null;

		try {
			const conversationId = await createEmptyConversation(page);
			const artifactId = await seedDocument({
				conversationId,
				title: "Trip plan",
				markdown: "Book the hotel.\n\nBook the flight.",
			});

			// The snapshot a live read_artifact call would have written — the
			// exact side effect `applyDocumentPatch`'s "your words win" guard
			// depends on (document-ops.ts's `readDocumentForAlfy`).
			const userId = await testUserId();
			const readResult = await runReadArtifactTool({
				userId,
				conversationId,
				artifactId,
				detail: "blocks",
				abortSignal: new AbortController().signal,
			});
			const blocks =
				readResult.modelPayload.success && "blocks" in readResult.modelPayload
					? (readResult.modelPayload.blocks as Array<{
							blockId: string;
							hash: string;
							text: string;
						}>)
					: [];
			const applyBlock = blocks.find((b) => b.text === "Book the hotel.");
			const refuseBlock = blocks.find((b) => b.text === "Book the flight.");
			expect(applyBlock, "the seeded 'Book the hotel.' block").toBeTruthy();
			expect(refuseBlock, "the seeded 'Book the flight.' block").toBeTruthy();

			temporaryProvider = await createTemporaryFakeProviderModel(
				page,
				fakeProvider.baseURL,
			);
			await updateUserModelPreference(page, temporaryProvider.selectedModel);

			await openChatAndReload(page, conversationId);
			await openDocumentFromPanel(page);

			const markerMessage = `${AI_SMOKE_EDIT_ARTIFACT_MARKER} ${encodeEditArtifactScenarioPayload(
				{
					artifactId,
					applyBlockId: applyBlock?.blockId ?? "",
					applyBaseHash: applyBlock?.hash ?? "",
					refuseBlockId: refuseBlock?.blockId ?? "",
				},
			)}`;
			await quoteDocumentParagraph(page, "Book the hotel.");
			await expect(page.getByTestId("message-input")).toBeFocused();
			await expect(page.getByTestId("composer-passage-quote")).toContainText(
				"Book the hotel.",
			);
			const request = page.waitForRequest(
				(request) =>
					request.method() === "POST" &&
					request.url().endsWith("/api/chat/stream"),
			);
			await sendMessage(page, markerMessage);
			expect((await request).postDataJSON().message).toBe(
				`Trip plan: “Book the hotel.”\n\n${markerMessage}`,
			);
			await expect(page.getByTestId("user-bubble-passage")).toHaveText(
				"“Book the hotel.”",
			);

			await expect(
				page.getByText(AI_SMOKE_EDIT_ARTIFACT_FINAL_TEXT),
			).toBeVisible({ timeout: 30_000 });

			const field = page.getByTestId("message-input");
			const composerNode = await field.elementHandle();
			await workspacePanel(page)
				.getByRole("button", { name: /expand/i })
				.click();
			const peek = page.getByTestId("composer-reply-peek");
			await expect(peek).toContainText(AI_SMOKE_EDIT_ARTIFACT_FINAL_TEXT);
			await expect(
				workspacePanel(page).getByTestId("message-input"),
			).toBeVisible();
			expect(
				await field.evaluate(
					(node, original) => node === original,
					composerNode,
				),
			).toBe(true);
			await peek.getByRole("button", { name: "Open chat" }).click();
			await expect(peek).toHaveCount(0);
			await expect(
				workspacePanel(page).getByTestId("message-input"),
			).toHaveCount(0);
			expect(
				await field.evaluate(
					(node, original) => node === original,
					composerNode,
				),
			).toBe(true);

			const editorContent = page.locator(
				".document-editor-host .document-content",
			);
			const change = editorContent.locator(".change-mark");
			const bar = page.getByRole("region", { name: "Alfy changed 1 part" });
			await expect(bar).toBeVisible();
			await expect(change).toHaveText(/by Friday/);
			await expect(bar).toContainText("Left 1 part alone");
			await bar.getByRole("button", { name: "Show", exact: true }).click();
			await expect(editorContent.locator(".change-rule")).toContainText(
				"Book the flight.",
			);
			await expect(page.getByTestId("refusal-notice")).toHaveCount(0);
			await expect(editorContent).not.toContainText("This should never land.");

			await change.click();
			await expect(page.getByText(/^Before/)).toHaveCount(0);
			await expect(
				page.getByRole("button", { name: "Undo this change" }),
			).toBeVisible();
			await page.keyboard.press("Escape");

			await page.reload({ waitUntil: "networkidle" });
			await openDocumentFromPanel(page);
			await expect(bar).toBeVisible();
			await expect(change).toHaveText(/by Friday/);
			const desktop = page.viewportSize();
			await page.setViewportSize({ width: 390, height: 844 });
			const mobile = page.getByTestId("document-workspace-mobile-shell");
			await mobile.getByRole("button", { name: "Chat", exact: true }).click();
			await expect(mobile).toBeHidden();
			await page.getByTestId("artifact-count-button-compact").click();
			await expect(
				mobile.getByRole("region", { name: "Alfy changed 1 part" }),
			).toContainText("1 part changed");
			await expect(mobile.locator(".change-mark")).toHaveText(/by Friday/);
			if (desktop) await page.setViewportSize(desktop);

			const acknowledge = page.waitForRequest(
				(request) =>
					request.method() === "POST" &&
					new URL(request.url()).pathname ===
						`/api/artifacts/${artifactId}/review`,
			);
			await bar.getByRole("button", { name: "Done" }).click();
			await acknowledge;
			await expect(change).toHaveCount(0);
			await expect(bar).toHaveCount(0);
			const storedBody = await readStoredBody(artifactId);
			expect(storedBody).toContain("Book the hotel by Friday.");
			expect(storedBody).toContain("Book the flight.");
		} finally {
			await updateUserModelPreference(page, previousModelPreference);
			if (temporaryProvider) {
				await deleteTemporaryProvider(page, temporaryProvider.providerId);
			}
		}
	});
});

async function snapshotUserModelPreference(page: Page): Promise<string | null> {
	return page.evaluate(async () => {
		const response = await fetch("/api/settings");
		if (!response.ok) {
			throw new Error(`Failed to snapshot user settings: ${response.status}`);
		}
		const data = (await response.json()) as {
			preferences?: { preferredModel?: string | null };
		};
		return data.preferences?.preferredModel ?? null;
	});
}

async function updateUserModelPreference(
	page: Page,
	preferredModel: string | null,
): Promise<void> {
	const result = await page.evaluate(async (nextPreferredModel) => {
		const response = await fetch("/api/settings/preferences", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ preferredModel: nextPreferredModel }),
		});
		return { ok: response.ok, status: response.status };
	}, preferredModel);
	expect(
		result.ok,
		`User model preference update failed with ${result.status}`,
	).toBe(true);
}

async function createTemporaryFakeProviderModel(
	page: Page,
	baseUrl: string,
): Promise<{ providerId: string; modelId: string; selectedModel: string }> {
	const result = await page.evaluate(
		async ({ apiKey, base, modelName }) => {
			const unique = Date.now();
			const providerResponse = await fetch("/api/admin/providers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					name: `fake_edit_artifact_provider_${unique}`,
					displayName: `Fake Edit Artifact Provider ${unique}`,
					baseUrl: base,
					apiKey,
				}),
			});
			const providerBody = (await providerResponse.json()) as {
				provider?: { id: string };
				error?: string;
			};
			if (!providerResponse.ok || !providerBody.provider?.id) {
				return {
					ok: false as const,
					status: providerResponse.status,
					error: providerBody.error ?? "Provider creation failed",
				};
			}
			const modelResponse = await fetch(
				`/api/admin/providers/${providerBody.provider.id}/models/batch`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						models: [
							{
								name: modelName,
								displayName: "Fake Edit Artifact Provider Model",
								contextLength: 131_072,
								supportsChat: true,
								supportsTools: true,
							},
						],
					}),
				},
			);
			const modelBody = (await modelResponse.json()) as {
				models?: Array<{ id: string }>;
				error?: string;
			};
			const modelId = modelBody.models?.[0]?.id;
			if (!modelResponse.ok || !modelId) {
				return {
					ok: false as const,
					status: modelResponse.status,
					error: modelBody.error ?? "Provider model creation failed",
					providerId: providerBody.provider.id,
				};
			}
			return {
				ok: true as const,
				providerId: providerBody.provider.id,
				modelId,
			};
		},
		{ apiKey: AI_SMOKE_API_KEY, base: baseUrl, modelName: AI_SMOKE_MODEL_ID },
	);

	expect(
		result.ok,
		`fake provider setup failed with ${
			"status" in result ? result.status : "unknown"
		}: ${"error" in result ? result.error : ""}`,
	).toBe(true);
	if (!("providerId" in result) || !("modelId" in result)) {
		throw new Error(
			"Fake provider setup did not return provider and model ids",
		);
	}
	await configureFakeNormalChatCapacity(
		page,
		`provider:${result.providerId}:${result.modelId}`,
	);
	return {
		providerId: result.providerId,
		modelId: result.modelId,
		selectedModel: `provider:${result.providerId}:${result.modelId}`,
	};
}

async function deleteTemporaryProvider(
	page: Page,
	providerId: string,
): Promise<void> {
	await page.evaluate(async (id) => {
		await fetch(`/api/admin/providers/${id}`, { method: "DELETE" });
	}, providerId);
}
