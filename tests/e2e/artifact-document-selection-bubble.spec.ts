import { expect, type Locator, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import { conversations, users } from "../../src/lib/server/db/schema";
import {
	createComment,
	createDocumentArtifact,
} from "../../src/lib/server/services/artifacts";
import { createProject } from "../../src/lib/server/services/projects";
import { parseDocument } from "../../src/lib/shared/artifact-document/blocks";
import type { Anchor } from "../../src/lib/shared/artifacts/anchor";
import { panelShell } from "./artifact-tours-helpers";
import {
	createEmptyConversation,
	expectTopmost,
	login,
	openKnowledgeSection,
	waitForHydration,
	waitForStableBoundingBox,
	workspacePanel,
} from "./helpers";

// The Document editor's selection bubble ("Ask Alfy" / "Comment", T10.1) must
// land right next to the live text selection, inside the visible page —
// never off in space. Owner report: "the overlay ... is always off screen,
// not by the cursor."
//
// Two independent bugs in `DocumentBody.svelte`'s `updateSelectionBubble`
// conspired to cause this: (1) `context.rect.top - hostRect.top` (viewport
// coordinates minus the scroll container's own viewport offset) never added
// the container's OWN `scrollTop`/`scrollLeft` back in, so any selection made
// after scrolling `.document-content` landed exactly `scrollTop` px too high
// — the more you scroll, the further off; (2) there was no "flip below when
// there's no room above" logic, so a selection near the container's own
// visible top edge placed the bubble (anchored via
// `transform: translate(-50%, -100%)`, i.e. always ABOVE the point) above the
// container's own clipped top edge — invisible even at scrollTop 0.
//
// `document-editor.ts`'s own header comment notes `coordsAtPos` throws under
// jsdom (a zeroed rect is substituted), so no unit test can see either bug —
// this drives a REAL double-click selection in a REAL browser, both before
// and after scrolling a long document, at desktop and mobile widths, and
// checks the bubble's actual screen position against the browser's OWN
// `Selection.getRangeAt(0).getBoundingClientRect()` — never the component's
// own reported position, which would just test the bug against itself.

async function testUserId(): Promise<string> {
	const [user] = await db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, "admin@local"))
		.limit(1);
	expect(user, "the e2e admin must exist").toBeTruthy();
	return user.id;
}

// Deliberately short and single-line, even inside the mobile 390px editor
// column: a marker paragraph that wraps to two lines would put the paragraph
// locator's bounding-box CENTER (where a plain `.dblclick()` lands) in the
// gap between the two wrapped lines rather than on a glyph, which does not
// reliably produce a real word selection.
const TOP_TEXT = "Topmarker begins here.";
const BOTTOM_TEXT = "Bottommarker sits far below.";

/** A document long enough that `.document-content` must scroll at both 900px and 844px viewport heights, with a uniquely-worded paragraph near the top and one far down. */
async function seedScrollingDocument(
	conversationId: string,
	title = "Selection bubble regression",
): Promise<string> {
	const userId = await testUserId();
	const filler = Array.from(
		{ length: 40 },
		(_, i) =>
			`Filler paragraph number ${i} pads out the document with enough sentences of ordinary text that the editor's own scroll container has real height to scroll through before reaching the next marker.`,
	);
	const markdown = [TOP_TEXT, ...filler, BOTTOM_TEXT].join("\n\n");
	const artifact = await createDocumentArtifact({
		userId,
		conversationId,
		title,
		markdown,
		author: "user",
		summary: "Seeded for E2E",
	});
	return artifact.id;
}

async function openChatAndReload(page: Page, conversationId: string) {
	// Mirrors artifact-document.spec.ts's own helper: the model backend is
	// unreachable in this environment, so the first send never completes and
	// leaves the "pending message" flag set.
	await page.evaluate((id) => {
		window.sessionStorage.removeItem(`pending-chat-message:${id}`);
	}, conversationId);
	await page.goto(`/chat/${conversationId}`);
	await page.reload({ waitUntil: "networkidle" });
}

/** Mirrors artifact-document.spec.ts's own helper (file-local there, not exported). */
async function openDocumentFromPanel(page: Page): Promise<Locator> {
	const isMobile = (page.viewportSize()?.width ?? 1440) < 768;
	const countButton = page.getByTestId(
		isMobile ? "artifact-count-button-compact" : "artifact-count-button",
	);
	await countButton.click();
	const list = page.getByTestId(
		isMobile ? "artifact-panel-list-mobile" : "artifact-panel-list",
	);
	// chrome="row" now — the whole row is the button (artifacts-panel.spec.ts).
	await list.getByTestId("artifact-row").first().click({ timeout: 30_000 });
	const shell = isMobile
		? page.getByTestId("document-workspace-mobile-shell")
		: workspacePanel(page);
	await expect(shell).toBeVisible({ timeout: 30_000 });
	return shell;
}

interface ScreenRect {
	top: number;
	left: number;
	right: number;
	bottom: number;
}

type Box = { x: number; y: number; width: number; height: number };

/** The browser's OWN idea of where the live selection sits on screen — ground truth, independent of anything the component computed. */
async function liveSelectionRect(page: Page): Promise<ScreenRect> {
	const rect = await page.evaluate(() => {
		const sel = window.getSelection();
		const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
		if (!range) return null;
		const r = range.getBoundingClientRect();
		return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
	});
	expect(rect, "a live DOM selection must exist").not.toBeNull();
	return rect as ScreenRect;
}

/**
 * Asserts the bubble sits inside the browser viewport, inside the Document
 * scroll pane's own visible bounds (a selection bubble that is technically
 * within the browser viewport but above `.document-content`'s own clipped
 * top edge is still invisible to the user — `overflow-y: auto` hides it),
 * horizontally over the selection (or pinned to an edge), and within ~48px
 * above or below it vertically.
 */
function assertBubbleNearSelection(
	bubbleBox: Box,
	selectionRect: ScreenRect,
	viewport: { width: number; height: number },
	containerBox: Box,
) {
	// Inside the browser viewport.
	expect(bubbleBox.x).toBeGreaterThanOrEqual(0);
	expect(bubbleBox.y).toBeGreaterThanOrEqual(0);
	expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(viewport.width + 1);
	expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(
		viewport.height + 1,
	);

	// Inside the scroll pane's own visible box — not clipped by its overflow.
	expect(bubbleBox.y).toBeGreaterThanOrEqual(containerBox.y - 2);
	expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(
		containerBox.y + containerBox.height + 2,
	);
	expect(bubbleBox.x).toBeGreaterThanOrEqual(containerBox.x - 2);
	expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(
		containerBox.x + containerBox.width + 2,
	);

	// Horizontally over the selection, or pinned against a viewport edge.
	const overlapsHorizontally =
		bubbleBox.x <= selectionRect.right &&
		bubbleBox.x + bubbleBox.width >= selectionRect.left;
	const pinnedToEdge =
		bubbleBox.x <= 1 || bubbleBox.x + bubbleBox.width >= viewport.width - 1;
	expect(overlapsHorizontally || pinnedToEdge).toBe(true);

	// Within ~48px above or below the selection (0 if they visually overlap).
	let verticalGap = 0;
	if (bubbleBox.y + bubbleBox.height <= selectionRect.top) {
		verticalGap = selectionRect.top - (bubbleBox.y + bubbleBox.height);
	} else if (bubbleBox.y >= selectionRect.bottom) {
		verticalGap = bubbleBox.y - selectionRect.bottom;
	}
	expect(verticalGap).toBeLessThanOrEqual(48);
}

/**
 * Redesign §4.3's "Phone" row (Wave 2.5 Step 9): below the toolbar breakpoint
 * the selection affordance stops floating next to the selection at all — it
 * becomes a docked bar `position: sticky` to the BOTTOM of the scroll pane,
 * by design (so it never sits under a thumb or an on-screen keyboard). The
 * desktop-only "stays near the selection" contract above no longer applies
 * here; this checks the phone contract instead: docked within the scroll
 * pane's own box, pinned to its bottom edge, spanning (almost) its full
 * width, with both actions reachable.
 */
async function assertDockedBarAtBottom(
	page: Page,
	viewport: { width: number; height: number },
	containerBox: Box,
) {
	const bar = page.getByTestId("selection-bubble");
	await expect(bar).toBeVisible();
	const barBox = await bar.boundingBox();
	expect(barBox, "the docked bar must have a bounding box").not.toBeNull();
	const box = barBox as Box;

	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
	// Pinned to the scroll pane's own bottom edge, not floating mid-page.
	expect(box.y + box.height).toBeGreaterThanOrEqual(
		containerBox.y + containerBox.height - 2,
	);
	expect(box.y + box.height).toBeLessThanOrEqual(
		containerBox.y + containerBox.height + 2,
	);
	// Spans (almost) the full scroll pane width — a docked BAR, not a pill.
	expect(box.width).toBeGreaterThanOrEqual(containerBox.width - 16);

	await expect(bar.getByRole("button", { name: "Ask Alfy" })).toBeVisible();
	await expect(bar.getByRole("button", { name: "Comment" })).toBeVisible();
}

async function selectWordAndReadBubble(
	page: Page,
	shell: Locator,
	paragraphText: string,
	clearPreviousSelection = true,
): Promise<{ bubbleBox: Box; selectionRect: ScreenRect }> {
	// On a phone, the previous call's own docked bar (redesign §4.3, `fixed`
	// to the viewport bottom so it tracks correctly through a long scroll —
	// see `SelectionBubble.svelte`'s own doc comment) can still be showing
	// and physically overlap the NEXT paragraph if it happens to render near
	// the bottom of the viewport, intercepting the click below before it ever
	// reaches the text. Escape (dispatched at the window regardless of
	// focus) dismisses it first, exactly as a real user would before making
	// a new selection; a harmless no-op when nothing is open yet. The
	// `.click()` below still has its own normal actionability wait, so there
	// is nothing further to wait for here.
	if (clearPreviousSelection) await page.keyboard.press("Escape");
	const paragraph = shell
		.locator(".document-editor-host")
		.getByText(paragraphText, { exact: true });
	// Playwright's own actionability scrolls `.document-content` (the only
	// scrollable ancestor here — the app shell does not scroll the body) to
	// reach this paragraph before clicking it, exactly the "scroll down, then
	// select" step a real user performs. The click only needs to focus the
	// editor inside this paragraph; a native double-click's word-boundary
	// hit-testing (and, worse, this editor's own `Home`/`End` handling, which
	// turned out to jump to document start/end rather than line start/end)
	// are both unpredictable this close to a scroll pane's edge. A
	// programmatic Range over this exact paragraph's own text node, set right
	// after the click, gives a precise and deterministic non-empty selection
	// — real enough that ProseMirror's own `selectionchange` listener (it
	// must react to selections made outside its own mouse/keyboard handlers,
	// e.g. "Select All" or find-in-page) picks it up exactly as it would a
	// real drag-selection.
	await paragraph.click();
	await page.evaluate((text) => {
		const root = document.querySelector(".document-editor-host");
		if (!root) throw new Error("editor host not found");
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let node: Text | null = null;
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			if (n.textContent === text) {
				node = n as Text;
				break;
			}
		}
		if (!node) throw new Error(`paragraph text node not found: ${text}`);
		const range = document.createRange();
		range.setStart(node, 0);
		range.setEnd(node, Math.min(9, node.textContent?.length ?? 0));
		const sel = window.getSelection();
		sel?.removeAllRanges();
		sel?.addRange(range);
		document.dispatchEvent(new Event("selectionchange"));
	}, paragraphText);
	const bubble = page.getByTestId("selection-bubble");
	await expect(bubble).toBeVisible();
	const selectionRect = await liveSelectionRect(page);
	const bubbleBox = await bubble.boundingBox();
	expect(bubbleBox, "the bubble must have a bounding box").not.toBeNull();
	return { bubbleBox: bubbleBox as Box, selectionRect };
}

test.describe("the Document selection bubble follows the live selection", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	for (const viewport of [
		{ width: 1440, height: 900, label: "desktop, beside the chat" },
		{ width: 390, height: 844, label: "mobile, full-screen shell" },
	]) {
		test(`stays next to the selection before and after scrolling (${viewport.label})`, async ({
			page,
		}) => {
			await page.setViewportSize({
				width: viewport.width,
				height: viewport.height,
			});
			const conversationId = await createEmptyConversation(
				page,
				"Selection bubble regression",
			);
			await seedScrollingDocument(conversationId);
			await openChatAndReload(page, conversationId);
			const shell = await openDocumentFromPanel(page);

			// `.document-content` appears twice in the DOM — DocumentBody.svelte's
			// own scroll-container wrapper (a direct child of `.document-main`)
			// and, nested inside `.document-editor-host`, Tiptap's own
			// contenteditable root (also classed `.document-content` — see that
			// file's `.document-editor-host :global(.document-content)` rule). The
			// direct-child selector picks only the outer, actually-scrolling one.
			const documentContent = page.locator(
				".document-main > .document-content",
			);
			// The panel's own open/push entrance motion (1c1634d2, a46d8fd8) can
			// still be sliding the container when this runs right after
			// `openDocumentFromPanel` returns — unlike `.click()`, a plain
			// `.boundingBox()` read has no built-in wait for frame stability, so
			// it can capture a mid-slide rect the later selection/bubble
			// measurements won't agree with.
			await waitForStableBoundingBox(documentContent);
			const containerBox = await documentContent.boundingBox();
			expect(
				containerBox,
				"the document scroll pane must be visible",
			).not.toBeNull();

			const isPhone = viewport.width < 768;

			// Near the top, unscrolled.
			const top = await selectWordAndReadBubble(page, shell, TOP_TEXT);
			if (isPhone) {
				await assertDockedBarAtBottom(page, viewport, containerBox as Box);
			} else {
				assertBubbleNearSelection(
					top.bubbleBox,
					top.selectionRect,
					viewport,
					containerBox as Box,
				);
			}

			// Scrolled: reaching this paragraph forces a real scroll of
			// `.document-content` first.
			const bottom = await selectWordAndReadBubble(page, shell, BOTTOM_TEXT);
			if (isPhone) {
				await assertDockedBarAtBottom(page, viewport, containerBox as Box);
			} else {
				assertBubbleNearSelection(
					bottom.bubbleBox,
					bottom.selectionRect,
					viewport,
					containerBox as Box,
				);
			}
		});
	}
});

// Review 2.5 Critical finding (rd/review-2-5.md:27-37): on a phone, opening
// the composer from the docked bar's "Ask Alfy"/"Comment" button painted the
// `DialogShell` sheet BEHIND `DocumentWorkspace.svelte`'s mobile panel — the
// dialog passed every `toBeVisible()`/role query (it exists in the DOM with
// the right accessible name) while genuinely rendering under the panel's own
// `.workspace-mobile-backdrop` (z-index 95) because it had no `zIndexClass`
// and fell back to DialogShell's default `z-50`. `elementFromPoint` is the
// only way to catch this class of bug — same technique as
// `artifact-document-comments.spec.ts`'s own Comments-sheet regression test.
test.describe("Phone selection composer sheet is topmost (Wave 2.5 review fix)", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("Ask Alfy focuses the existing composer at the foot of the Document", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(
			page,
			"Phone Document Ask",
		);
		await seedScrollingDocument(conversationId);
		await openChatAndReload(page, conversationId);
		const field = page.getByTestId("message-input");
		await field.fill("Shorten this");
		const originalField = await field.elementHandle();
		const shell = await openDocumentFromPanel(page);

		await selectWordAndReadBubble(page, shell, TOP_TEXT);
		await page
			.getByTestId("selection-bubble")
			.getByRole("button", { name: "Ask Alfy" })
			.click();
		await expect(shell.getByTestId("message-input")).toBeFocused();
		await expect(field).toHaveValue("Shorten this");
		expect(
			await field.evaluate(
				(node, original) => node === original,
				originalField,
			),
		).toBe(true);
		await expect(shell.getByTestId("composer-passage-quote")).toHaveText(
			"“Topmarker”",
		);
		await expect(shell.locator(".sel-mark.is-quoted")).toHaveText("Topmarker");
		await shell
			.getByRole("button", { name: "Remove the quoted passage" })
			.click();
		await expect(shell.getByTestId("composer-passage-quote")).toHaveCount(0);
		await expect(shell.locator(".sel-mark.is-quoted")).toHaveCount(0);

		await page.setViewportSize({ width: 390, height: 508 });
		await expect(shell.getByTestId("message-input")).toBeInViewport();
		await expect(shell.getByTestId("send-button")).toBeInViewport();
	});

	test("Comment opens its composer sheet above the mobile panel, not behind it", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const conversationId = await createEmptyConversation(
			page,
			"Phone comment composer sheet",
		);
		await seedScrollingDocument(conversationId);
		await openChatAndReload(page, conversationId);
		const shell = await openDocumentFromPanel(page);

		await selectWordAndReadBubble(page, shell, TOP_TEXT);
		const dockedBar = page.getByTestId("selection-bubble");
		await dockedBar.getByRole("button", { name: "Comment" }).click();

		const sheet = page.getByRole("dialog", { name: /Comment on/ });
		await expect(sheet).toBeVisible();
		// The sheet's own entrance transition (DialogShell's sheet
		// slide-up) still has an in-flight `getBoundingClientRect()` for a few
		// frames after `toBeVisible()` resolves — that check only looks at
		// CSS visibility, not whether the element has finished animating into
		// place. Reading the rect mid-slide is exactly the trap this helper
		// exists for (see its own doc comment).
		await waitForStableBoundingBox(sheet);

		await expectTopmost(sheet, {
			message:
				"the composer sheet must be the topmost element, not painted under the mobile panel's own backdrop",
		});
	});
});

test("a Document outside its chat offers Comment without Ask Alfy", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await login(page);
	const conversationId = await createEmptyConversation(
		page,
		"Source for a Document",
	);
	const project = await createProject(
		await testUserId(),
		"Project with a Document",
	);
	await db
		.update(conversations)
		.set({ projectId: project.id })
		.where(eq(conversations.id, conversationId));
	const title = "Selection outside the source chat";
	await seedScrollingDocument(conversationId, title);

	await page.goto("/knowledge");
	await waitForHydration(page);
	await openKnowledgeSection(page, "documents");
	await page
		.locator(".document-row", { hasText: title })
		.locator(".document-open")
		.first()
		.click();
	await selectWordAndReadBubble(page, panelShell(page), TOP_TEXT, false);
	const bubble = page.getByTestId("selection-bubble");
	await expect(bubble.getByRole("button", { name: "Comment" })).toBeVisible();
	await expect(bubble.getByRole("button", { name: "Ask Alfy" })).toHaveCount(0);

	await page.goto(`/projects/${project.id}`);
	await waitForHydration(page);
	await page.getByTestId("project-files-button").click();
	const files = page.getByRole("dialog", { name: "Files" });
	await files
		.getByRole("button", { name: `Open ${title}`, exact: true })
		.click();
	await selectWordAndReadBubble(page, panelShell(page), TOP_TEXT, false);
	await expect(bubble.getByRole("button", { name: "Comment" })).toBeVisible();
	await expect(bubble.getByRole("button", { name: "Ask Alfy" })).toHaveCount(0);
});

// Review 2.5 Important finding (rd/review-2-5.md:198-207): with text
// selected, Tab moved focus to the editor's OWN next focusable DOM node (a
// comment highlight span) instead of into the selection pill — only the
// ⌘/Ctrl+Alt+M shortcut ever reached "Ask Alfy" by keyboard; there was no
// keyboard path into the pill's buttons at all.
test.describe("Keyboard access into the selection pill (Wave 2.5 review fix)", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("Tab from a selection moves focus into the pill, not the next comment highlight; arrows rove; Escape returns focus with the selection intact", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(
			page,
			"Selection pill keyboard access",
		);
		const userId = await testUserId();
		const markdown =
			"Topmarker begins here.\n\nA paragraph with a highlighted phrase inside it.";
		const artifact = await createDocumentArtifact({
			userId,
			conversationId,
			title: "Selection pill keyboard access",
			markdown,
			author: "user",
			summary: "Seeded for E2E",
		});
		const blocks = parseDocument(artifact.body ?? "", { mint: false }).blocks;
		const secondBlock = blocks[1];
		if (!secondBlock) throw new Error("the seed must produce two blocks");
		const quote = "highlighted phrase";
		const idx = secondBlock.markdown.indexOf(quote);
		expect(idx).toBeGreaterThanOrEqual(0);
		const anchor: Anchor = {
			kind: "text",
			blockId: secondBlock.id,
			quote,
			prefix: secondBlock.markdown.slice(0, idx),
			suffix: secondBlock.markdown.slice(idx + quote.length),
		};
		const created = await createComment({
			userId,
			artifactId: artifact.id,
			anchor,
			author: "user",
			body: "A highlight the old bug tabbed into instead of the pill",
		});
		if (!created) throw new Error("the seeded comment must be created");

		await openChatAndReload(page, conversationId);
		const shell = await openDocumentFromPanel(page);

		// A highlight exists, and it IS keyboard-focusable — the exact trap
		// the old bug fell into.
		const highlight = shell.locator(`[data-comment-anchor-id="${created.id}"]`);
		await expect(highlight).toBeVisible();

		await selectWordAndReadBubble(page, shell, "Topmarker begins here.");
		// Scoped to the pill itself — the panel header's own "Comments (N)"
		// button elsewhere on the page also matches an unscoped
		// `{ name: "Comment" }` substring query.
		const pill = page.getByTestId("selection-bubble");
		const askButton = pill.getByRole("button", { name: "Ask Alfy" });
		const commentButton = pill.getByRole("button", { name: "Comment" });

		await page.keyboard.press("Tab");
		await expect(askButton).toBeFocused();
		// Never the highlight — the bug this finding reports.
		await expect(highlight).not.toBeFocused();

		await page.keyboard.press("ArrowRight");
		await expect(commentButton).toBeFocused();
		await page.keyboard.press("ArrowLeft");
		await expect(askButton).toBeFocused();

		// Escape returns focus to the editor with the selection intact —
		// never collapsed, never stranded at <body> once the focused button
		// unmounts.
		await page.keyboard.press("Escape");
		await expect(page.getByTestId("selection-bubble")).toBeHidden();
		const stillSelected = await page.evaluate(() => {
			const sel = window.getSelection();
			return !!sel && !sel.isCollapsed && sel.toString().length > 0;
		});
		expect(stillSelected, "the text selection must survive Escape").toBe(true);
		const focusInEditor = await page.evaluate(
			() => document.activeElement?.closest(".document-editor-host") != null,
		);
		expect(focusInEditor, "focus must return to the editor").toBe(true);
	});
});
