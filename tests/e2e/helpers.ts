import { expect, type Locator, type Page } from "@playwright/test";

export { login, loginThroughForm, TEST_EMAIL, TEST_PASSWORD } from "./sign-in";

/** The section is a link on desktop and lives inside a sheet in a narrow column. */
export async function openKnowledgeSection(
	page: Page,
	section: "documents" | "memory",
) {
	const nav = page.locator('[data-testid="knowledge-scroller"] .section-index');
	const trigger = nav.getByRole("button");
	const link = page.getByTestId(`knowledge-section-${section}`);
	await expect(link.or(trigger)).toBeVisible();
	if (await trigger.isVisible()) await trigger.click();
	await link.click();
}

/** Ordinary fake chat flows need room for the real prompt and complete tool catalogue.
 * Capacity-boundary specs configure their own models instead of using this helper. */
export async function configureFakeNormalChatCapacity(
	page: Page,
	selectedModel: string,
) {
	const [kind, providerId, modelId, extra] = selectedModel.split(":");
	if (kind !== "provider" || !providerId || !modelId || extra !== undefined)
		throw new Error("Expected a fake provider model identity");
	const response = await page.request.put(
		`/api/admin/providers/${providerId}/models/${modelId}`,
		{
			data: { maxModelContext: 131_072, maxTokens: 4_096 },
		},
	);
	expect(
		response.ok(),
		`fake model capacity save -> ${response.status()}`,
	).toBe(true);
	expect(await response.json()).toMatchObject({
		model: { id: modelId, maxModelContext: 131_072, maxTokens: 4_096 },
	});
}

/**
 * SvelteKit renders `#svelte-announcer` only once the root component has
 * mounted, so its arrival is the framework's own word that the page is
 * hydrated. Clicking before that lands on inert server markup: the button is
 * visible, enabled and unobstructed — every actionability check Playwright
 * makes passes — but no handler is attached yet and the click is silently
 * swallowed.
 */
export async function waitForHydration(page: Page) {
	await page.waitForSelector("#svelte-announcer", {
		state: "attached",
		timeout: 20_000,
	});
}

export async function openAdministration(
	page: Page,
	section = "general",
	labels = { settings: "Settings sections", administration: "Administration" },
) {
	await page.goto("/settings");
	await waitForHydration(page);
	const index = page.getByRole("navigation", { name: labels.settings });
	const trigger = index.getByRole("button");
	const link = index.getByRole("link", { name: labels.administration });
	await expect(trigger.or(link)).toBeVisible();
	if (await trigger.isVisible()) {
		await trigger.click();
		await page
			.getByRole("dialog")
			.getByRole("link", { name: labels.administration })
			.click();
	} else {
		await link.click();
	}
	await expect(page.getByTestId("admin-scroller")).toBeVisible();
	if (section !== "general") await selectAdministrationSection(page, section);
}

export async function selectAdministrationSection(page: Page, section: string) {
	const id = section === "aiTasks" ? "ai-tasks" : section;
	const scroller = page.getByTestId("admin-scroller");
	const trigger = scroller.locator("nav[data-mode=switch]").getByRole("button");
	const link = page.getByTestId(`admin-section-${id}`);
	await expect(
		trigger.or(link).filter({ visible: true }).first(),
	).toBeVisible();
	if (await trigger.isVisible()) await trigger.click();
	await link.click();
	await expect(page).toHaveURL(new RegExp(`/admin(?:\\?[^#]*)?#${id}$`));
}

export async function logout(page: Page) {
	const account = page.getByRole("button", { name: "Account menu" });
	if (await account.isVisible()) {
		await account.click();
		const logoutBtn = page.getByRole("menuitem", { name: "Log out" });
		await logoutBtn.click();
		// ADR-0043 Slice 16: logout now opens a ConfirmDialog before ending
		// the session. Confirm to proceed to /login.
		const confirmBtn = page.getByTestId("confirm-delete");
		if (await confirmBtn.isVisible().catch(() => false)) {
			await confirmBtn.click();
		}
		await page.waitForURL("/login", { timeout: 10000 });
	}
}

export async function openConversationComposer(
	page: Page,
	_options: { skipIfAlreadyOpen?: boolean } = {},
) {
	const composer = page.getByTestId("message-input");
	if (new URL(page.url()).pathname !== "/" || !(await composer.count())) {
		await page.click('[data-testid="new-conversation"]');
		await expect(page).toHaveURL("/", { timeout: 10000 });
	}
	// The outgoing chat can stay mounted during its notice's exit animation.
	// Wait for Home to arrive, then for it to own the only message field.
	await expect(page.getByTestId("home-greeting")).toBeAttached();
	await expect(composer).toHaveCount(1);
	await composer.waitFor({ state: "visible" });
	await expect(composer).toBeEnabled({ timeout: 15000 });
}

export async function ensureSidebarExpanded(page: Page) {
	const sidebar = page.locator("aside.transitions-enabled");
	await sidebar.waitFor({ state: "visible", timeout: 5000 });
	const expandButton = page.getByRole("button", { name: "Expand sidebar" });
	if (await expandButton.isVisible().catch(() => false)) {
		await expandButton.click();
	}
	await expect(
		page.getByRole("button", { name: "Collapse sidebar" }),
	).toBeVisible({ timeout: 5000 });
	// The button's label changes as the width transition starts. A steady
	// box alone cannot tell when its descendants have finished entering.
	await waitForMotionToSettle(page);
	await waitForStableBoundingBox(sidebar);
}

/**
 * Renames a project the way a user does: its sidebar row's options menu,
 * Rename, the new name and Enter. Returns once the row shows the new name,
 * which is after the server has saved it.
 */
export async function renameProjectInSidebar(
	page: Page,
	projectId: string,
	name: string,
) {
	await ensureSidebarExpanded(page);
	const row = page.locator(
		`[data-testid="project-drop-target"][data-project-id="${projectId}"]`,
	);
	await row.hover();
	await row.getByRole("button", { name: "Project options" }).click();
	await page
		.getByRole("menu", { name: "Project options" })
		.getByRole("menuitem", { name: "Rename", exact: true })
		.click();
	const input = row.locator("input");
	await input.fill(name);
	await input.press("Enter");
	await expect(row).toContainText(name);
}

function sidebarConversationRow(page: Page, conversationId: string): Locator {
	return page.locator(
		`[data-testid="conversation-item"][data-conversation-id="${conversationId}"]`,
	);
}

/**
 * Renames a chat the way a user does: its sidebar row's options menu, Rename,
 * the new title and Enter. Returns once the row shows the new title, which is
 * after the server has saved it.
 */
export async function renameConversationInSidebar(
	page: Page,
	conversationId: string,
	title: string,
) {
	await ensureSidebarExpanded(page);
	const row = sidebarConversationRow(page, conversationId);
	await row.hover();
	await row.getByRole("button", { name: "Conversation options" }).click();
	await page.getByTestId("rename-option").click();
	const input = page.getByTestId("title-input");
	await input.fill(title);
	await input.press("Enter");
	await expect(row).toContainText(title);
}

/**
 * Deletes a chat from its sidebar row, confirming the dialog. Returns once the
 * row is gone, which is after the server has deleted it. A chat inside a
 * project folder is only listed while its folder is open.
 */
export async function deleteConversationInSidebar(
	page: Page,
	conversationId: string,
) {
	await ensureSidebarExpanded(page);
	const row = sidebarConversationRow(page, conversationId);
	await row.hover();
	await row.getByRole("button", { name: "Conversation options" }).click();
	await page.getByTestId("delete-option").click();
	await page.getByTestId("confirm-delete").click();
	await expect(row).toHaveCount(0);
}

export async function createConversation(
	page: Page,
	firstMessage = "Create a test conversation",
): Promise<string> {
	await openConversationComposer(page);
	await sendMessage(page, firstMessage);
	await page.waitForURL(/\/chat\//, { timeout: 15000 });
	const url = page.url();
	const match = url.match(/\/chat\/([^/?#]+)/);
	return match ? match[1] : "";
}

export async function sendMessage(page: Page, text: string) {
	const input = page.getByTestId("message-input");
	await input.waitFor({ state: "visible" });
	await input.fill(text);
	const sendButton = page.getByTestId("send-button");
	await expect(sendButton).toBeEnabled({ timeout: 10000 });
	await sendButton.click();
}

/**
 * A conversation with no messages: what the landing page prepares as a draft
 * before the first send (`POST /api/conversations`), without the send. A spec
 * that only needs a conversation to put things in uses this, not
 * `createConversation`: that one's first message goes to whatever model the
 * server has (on the e2e servers an unreachable one) and the chat page sends it
 * when it mounts, a few hundred ms after the URL changes. That turn then races
 * everything the spec does next: it fails (so the chat remembers the model it
 * was sent with for this conversation, over the profile default the spec has
 * just changed), it shows the context ring, and a reload that lands in the
 * middle of it reattaches to a turn that never ends. A slow dev server hid all
 * of it; a production build, where the page mounts fast, does not.
 */
export async function createEmptyConversation(
	page: Page,
	title?: string,
): Promise<string> {
	return page.evaluate(async (name) => {
		const result = await fetch("/api/conversations", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(name === undefined ? {} : { title: name }),
		});
		if (!result.ok) throw new Error(`create conversation ${result.status}`);
		return ((await result.json()) as { id: string }).id;
	}, title);
}

/**
 * Puts admin overrides back to the env default (an empty value is the API's "back to
 * the default": it deletes the row and updates the server's cache). A worker keeps its
 * database, and its server, from one spec file to the next, so a spec that sets an
 * override clears it when it is done; the next file on the worker meets the default.
 */
export async function clearAdminConfig(page: Page, keys: string[]) {
	const response = await page.request.put("/api/admin/config", {
		data: Object.fromEntries(keys.map((key) => [key, ""])),
	});
	expect(response.ok(), `admin config reset -> ${response.status()}`).toBe(
		true,
	);
}

/** Removes the providers a spec added, found by the prefix of their name; the seeded one stays. */
export async function deleteProvidersWithPrefix(page: Page, prefix: string) {
	const listed = await page.request.get("/api/admin/providers");
	expect(listed.ok(), `provider list -> ${listed.status()}`).toBe(true);
	const { providers } = (await listed.json()) as {
		providers: Array<{ id: string; name: string }>;
	};
	for (const provider of providers.filter((entry) =>
		entry.name.startsWith(prefix),
	)) {
		const removed = await page.request.delete(
			`/api/admin/providers/${provider.id}`,
		);
		expect(removed.ok(), `provider delete -> ${removed.status()}`).toBe(true);
	}
}

/** What a message, or an answer, says while it waits for a server update to end (the bubble's own words). */
export const UPDATING_STATUS =
	"AlfyAI is being updated. Waiting for it to come back…";

/**
 * Turns the worker's server draining on or off, as a deploy does (`POST
 * /api/admin/drain`, with the test's admin session): a draining server turns a new turn
 * away, and the page waits for the update. The worker's server outlives a spec file, so
 * a spec that drains puts the drain back in its own cleanup, and a put-back that fails
 * fails that test (this asserts the answer).
 */
export async function setDraining(page: Page, draining: boolean) {
	const response = await page.request.post("/api/admin/drain", {
		data: { draining },
	});
	expect(response.ok(), `drain -> ${response.status()}`).toBe(true);
	expect(((await response.json()) as { draining: boolean }).draining).toBe(
		draining,
	);
}

export async function waitForAssistantResponse(page: Page, timeout = 30000) {
	await expect(
		page.getByTestId("assistant-message").filter({ hasText: /\S/ }).first(),
	).toBeVisible({ timeout });
}

export async function advancePastConversationRefreshDebounce(page: Page) {
	await page.evaluate(() => {
		const currentNow = Date.now();
		Date.now = () => currentNow + 2100;
	});
}

/**
 * Waits until `locator`'s bounding box reports the same rect across two
 * consecutive animation frames. A plain `.boundingBox()` call has no
 * actionability wait at all (unlike `.click()`, which Playwright itself
 * holds back until its target is frame-stable) — reading it right after
 * an action that starts a CSS/WAAPI transition, such as the Document
 * panel's open/push entrance motion (1c1634d2, a46d8fd8), can capture a
 * mid-slide rect instead of the settled one. Callers that snapshot a
 * container's box to assert something against it later should await this
 * first.
 */
export async function waitForStableBoundingBox(
	locator: Locator,
	options: { timeout?: number } = {},
): Promise<void> {
	const timeout = options.timeout ?? 5000;
	const deadline = Date.now() + timeout;
	const page = locator.page();
	let previous = await locator.boundingBox();
	while (Date.now() < deadline) {
		await page.evaluate(
			() =>
				new Promise<void>((resolve) => {
					requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
				}),
		);
		const current = await locator.boundingBox();
		if (
			previous &&
			current &&
			previous.x === current.x &&
			previous.y === current.y &&
			previous.width === current.width &&
			previous.height === current.height
		) {
			return;
		}
		previous = current;
	}
}

/**
 * Waits until no finite animation or transition is running anywhere on the page.
 * `waitForStableBoundingBox` only sees a rect that stopped changing across two
 * frames, so a sheet whose entrance has not started yet (the first frames on a
 * busy machine) reads as settled at its off-screen start position; asking
 * `elementFromPoint` there finds nothing at all. Looping covers an animation
 * that starts another (a backdrop, then the sheet).
 */
export async function waitForMotionToSettle(page: Page): Promise<void> {
	await page.evaluate(async () => {
		const nextFrames = () =>
			new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			);
		for (let round = 0; round < 6; round++) {
			await nextFrames();
			const running = document
				.getAnimations()
				.filter(
					(animation) =>
						animation.playState !== "finished" &&
						animation.effect?.getComputedTiming().iterations !== Infinity,
				);
			if (running.length === 0) return;
			await Promise.all(
				running.map((animation) => animation.finished.catch(() => undefined)),
			);
		}
	});
}

/**
 * Asserts an element paints on top at its probe point (10px below its top edge,
 * or its centre): the thing `toBeVisible()` cannot see, since it checks CSS and
 * not paint order (a sheet at the default z-index passes it while painting under
 * the phone panel). Waits for the entrance motion to settle, then retries the
 * probe until it answers, so it is a fact about the settled layout and not about
 * whichever frame the test happened to read.
 */
export async function expectTopmost(
	locator: Locator,
	options: { message: string; probe?: "top" | "center" },
): Promise<void> {
	await waitForMotionToSettle(locator.page());
	await expect
		.poll(
			() =>
				locator.evaluate((node, probe) => {
					const rect = node.getBoundingClientRect();
					const top = document.elementFromPoint(
						rect.x + rect.width / 2,
						probe === "top" ? rect.y + 10 : rect.y + rect.height / 2,
					);
					return !!top && node.contains(top);
				}, options.probe ?? "top"),
			{ message: options.message, timeout: 5000 },
		)
		.toBe(true);
}

export function buildAiSdkUiStreamBody(
	text: string,
	metadata: Record<string, unknown> = {},
): string {
	const words = text.split(" ");
	const chunks = [
		[
			"data: ",
			JSON.stringify({
				type: "text-start",
				id: "answer",
			}),
			"\n\n",
		].join(""),
	];
	chunks.push(
		...words.map((word, index) =>
			[
				"data: ",
				JSON.stringify({
					type: "text-delta",
					id: "answer",
					delta: word + (index < words.length - 1 ? " " : ""),
				}),
				"\n\n",
			].join(""),
		),
	);
	chunks.push(
		[
			"data: ",
			JSON.stringify({
				type: "text-end",
				id: "answer",
			}),
			"\n\n",
			"data: ",
			JSON.stringify({
				type: "data-stream-metadata",
				data: metadata,
				transient: true,
			}),
			"\n\n",
			"data: ",
			JSON.stringify({ type: "finish", finishReason: "stop" }),
			"\n\n",
			"data: [DONE]\n\n",
		].join(""),
	);
	return chunks.join("");
}

/**
 * The open workspace panel's landmark name is the item it shows ("Trip notes,
 * Document"; rd/review-2-5.md:276-279), so it is found by that shape and not by
 * one fixed name. Matches the kind at the end, in English.
 */
const WORKSPACE_PANEL_NAME = /, (Document|App|Canvas|Slides|File)$/;

export function workspacePanel(page: Page): Locator {
	return page.getByRole("complementary", { name: WORKSPACE_PANEL_NAME });
}
