import { expect, type Page, test } from "@playwright/test";
import { COMPOSER_COMMAND_VISIBLE_RESULT_LIMIT } from "../../src/lib/composer-commands";
import {
	buildAiSdkUiStreamBody,
	clearAdminConfig,
	login,
	openConversationComposer,
	waitForStableBoundingBox,
} from "./helpers";

test("dismissing the phone tools sheet keeps the composer toolbar working", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page);
	const conversationId = await createEmptyConversation(page);
	await page.goto(`/chat/${conversationId}`);
	const toolbar = page.getByTestId("composer-toolbar");
	const tools = toolbar.getByTestId("composer-tools-trigger");
	const model = toolbar.getByTestId("model-chip");
	const menu = page.getByTestId("composer-tools-menu");

	await tools.click();
	await expect(menu).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(menu).toHaveCount(0);
	await expect(tools).toBeFocused();
	await expect(toolbar.getByTestId("attach-toggle")).toBeVisible();
	await expect(toolbar.getByTestId("connections-toggle")).toBeVisible();
	await tools.click();
	await expect(menu).toBeVisible();
	await menu.getByTestId("composer-tools-menu-grabber").click();
	await expect(menu).toHaveCount(0);
	await expect(tools).toBeFocused();
	await model.click();
	await expect(
		page.getByRole("dialog", { name: "Which model should I use?" }),
	).toBeVisible();
});

async function setComposerCommandRegistry(page: Page, enabled: boolean) {
	const response = await page.evaluate(async (nextEnabled) => {
		const result = await fetch("/api/admin/config", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				COMPOSER_COMMAND_REGISTRY_ENABLED: String(nextEnabled),
			}),
		});
		return { ok: result.ok, status: result.status };
	}, enabled);
	expect(response.ok, `Failed to set composer flag: ${response.status}`).toBe(
		true,
	);
}

async function createEmptyConversation(page: Page): Promise<string> {
	const conversation = await page.evaluate(async () => {
		const result = await fetch("/api/conversations", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "Composer Command V1 E2E" }),
		});
		if (!result.ok) {
			throw new Error(`Failed to create conversation: ${result.status}`);
		}
		return (await result.json()) as { id: string };
	});
	return conversation.id;
}

/** Projects a test made, removed again after it (see the afterEach below). */
const createdProjectIds: string[] = [];

async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post("/api/projects", {
		data: { name },
	});
	expect(response.ok(), `create project -> ${response.status()}`).toBe(true);
	const { id } = (await response.json()) as { id: string };
	createdProjectIds.push(id);
	return id;
}

/** Enough skills that the tray grows to its cap and its rows scroll. */
async function mockManySkills(page: Page, count: number) {
	await page.route("**/api/skills/discovery**", async (route) => {
		await route.fulfill({
			status: 200,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				skills: Array.from({ length: count }, (_, index) => ({
					id: `skill-tray-${index + 1}`,
					ownership: "user",
					displayName: `Tray skill ${index + 1}`,
					description: "Draft something useful from what you give it.",
					activationExamples: [],
					enabled: true,
					durationPolicy: "session",
					questionPolicy: "ask_when_needed",
					notesPolicy: "none",
					sourceScope: "selected_sources_only",
					creationSource: "user_created",
					version: 1,
					createdAt: 1,
					updatedAt: 1,
				})),
			}),
		});
	});
}

async function typeComposerCommand(page: Page, command: string) {
	const input = page.getByTestId("message-input");
	await input.fill("");
	await input.click();
	await input.pressSequentially(command);
}

async function mockComposerCommandRoutes(
	page: Page,
	capture: { streamBody?: Record<string, unknown> },
) {
	await page.route("**/api/skills/discovery**", async (route) => {
		await route.fulfill({
			status: 200,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				skills: [
					{
						id: "skill-interview",
						ownership: "user",
						displayName: "Interview coach",
						description: "Practice interview answers.",
						activationExamples: ["interview me"],
						enabled: true,
						durationPolicy: "session",
						questionPolicy: "ask_when_needed",
						notesPolicy: "none",
						sourceScope: "selected_sources_only",
						creationSource: "user_created",
						version: 1,
						createdAt: 1,
						updatedAt: 1,
					},
				],
			}),
		});
	});

	await page.route("**/api/knowledge", async (route) => {
		if (route.request().method() !== "GET") {
			await route.continue();
			return;
		}
		await route.fulfill({
			status: 200,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				documents: [
					{
						id: "display-alpha",
						displayArtifactId: "display-alpha",
						promptArtifactId: "prompt-alpha",
						familyArtifactIds: ["display-alpha", "prompt-alpha"],
						name: "Alpha source.md",
						mimeType: "text/markdown",
						sizeBytes: 120,
						conversationId: null,
						summary: "Alpha source",
						normalizedAvailable: true,
						documentOrigin: "uploaded",
						createdAt: 1,
						updatedAt: 1,
					},
					{
						id: "display-beta",
						displayArtifactId: "display-beta",
						promptArtifactId: "prompt-beta",
						familyArtifactIds: ["display-beta", "prompt-beta"],
						name: "Beta source.pdf",
						mimeType: "application/pdf",
						sizeBytes: 240,
						conversationId: null,
						summary: "Beta source",
						normalizedAvailable: true,
						documentOrigin: "generated",
						createdAt: 2,
						updatedAt: 2,
					},
				],
				results: [],
				workflows: [],
			}),
		});
	});

	await page.route("**/api/knowledge/upload**", async (route) => {
		await route.fulfill({
			status: 200,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				artifact: {
					id: "artifact-uploaded",
					type: "source_document",
					retrievalClass: "durable",
					name: "brief.txt",
					mimeType: "text/plain",
					sizeBytes: 12,
					conversationId: "conv-e2e",
					summary: "Uploaded brief",
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "prompt-uploaded",
				readinessError: null,
			}),
		});
	});

	await page.route("**/api/chat/stream", async (route) => {
		capture.streamBody = JSON.parse(
			route.request().postData() ?? "{}",
		) as Record<string, unknown>;
		await route.fulfill({
			status: 200,
			headers: {
				"Content-Type": "text/event-stream",
				"Cache-Control": "no-cache",
			},
			body: buildAiSdkUiStreamBody("Mixed command response"),
		});
	});
}

async function mockVariantComposerRoutes(
	page: Page,
	capture: { streamBody?: Record<string, unknown> },
) {
	await page.route("**/api/skills/discovery**", async (route) => {
		await route.fulfill({
			status: 200,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				skills: [
					{
						id: "variant-research-concise",
						ownership: "user",
						skillKind: "skill_variant",
						baseSkillId: "system:research",
						baseSkillDisplayName: "Research Pack",
						displayName: "Research Pack, concise",
						description: "Use concise answers.",
						activationExamples: ["research concise"],
						enabled: true,
						durationPolicy: "session",
						questionPolicy: "ask_when_needed",
						notesPolicy: "none",
						sourceScope: "selected_sources_only",
						creationSource: "user_created",
						version: 2,
						createdAt: 1,
						updatedAt: 2,
					},
				],
			}),
		});
	});

	await page.route("**/api/chat/stream", async (route) => {
		capture.streamBody = JSON.parse(
			route.request().postData() ?? "{}",
		) as Record<string, unknown>;
		await route.fulfill({
			status: 200,
			headers: {
				"Content-Type": "text/event-stream",
				"Cache-Control": "no-cache",
			},
			body: buildAiSdkUiStreamBody("Variant command response"),
		});
	});
}

// The flag is an admin override, a row in this worker's database; the next spec file on the
// worker meets the default, not whatever the last test here left. So is a project a test made.
test.afterEach(async ({ page }) => {
	await clearAdminConfig(page, ["COMPOSER_COMMAND_REGISTRY_ENABLED"]);
	for (const projectId of createdProjectIds.splice(0)) {
		const removed = await page.request.delete(`/api/projects/${projectId}`);
		expect(removed.ok(), `project delete -> ${removed.status()}`).toBe(true);
	}
});

test.describe("Composer Command V1", () => {
	test("clears a draft and skill immediately and restores both from Undo", async ({
		page,
	}) => {
		await login(page);
		await setComposerCommandRegistry(page, true);
		await mockComposerCommandRoutes(page, {});
		const conversationId = await createEmptyConversation(page);
		await page.goto(`/chat/${conversationId}`);
		const input = page.getByTestId("message-input");
		await typeComposerCommand(page, "$interview");
		await page.getByRole("option", { name: /Interview coach/i }).click();
		const skill = page.getByTestId("composer-chip-skill");
		await expect(skill).toBeVisible();

		await typeComposerCommand(page, "Keep this draft /clear");
		const clear = page.getByRole("option", { name: /\/clear/i });
		await expect(clear).toBeVisible();
		await expect(input).toHaveValue("Keep this draft /clear");
		await input.press("Enter");
		await expect(input).toHaveValue("");
		await expect(skill).toBeHidden();
		const toast = page
			.getByTestId("toast-entry")
			.filter({ hasText: "Draft cleared" });
		await toast.getByRole("button", { name: "Undo" }).click();
		await expect(input).toHaveValue("Keep this draft ");
		await expect(skill).toBeVisible();
	});

	test("skill Undo survives an in-app navigation and pagehide commits a later deletion", async ({
		page,
	}) => {
		await login(page);
		await setComposerCommandRegistry(page, true);
		const name = "X1 Undo fixture";
		const created = await page.request.post("/api/skills", {
			data: { displayName: name, instructions: "Summarize the meeting." },
		});
		expect(created.ok()).toBe(true);
		const {
			skill: { id },
		} = await created.json();
		const row = page.getByRole("button", { name: `Options for ${name}` });
		async function openDelete() {
			await row.click();
			await page.getByRole("menuitem", { name: "Delete" }).click();
		}
		const dialog = page.getByRole("dialog", { name: `Delete ${name}?` });
		const toast = page
			.getByTestId("toast-entry")
			.filter({ hasText: "Skill deleted." });

		try {
			await page.goto("/settings#assistant");
			const skillsLink = page.getByTestId("skills-summary-card");
			await skillsLink.click();
			await expect(page).toHaveURL(/\/settings\/skills$/);
			await page
				.getByTestId("skills-fullview")
				.getByRole("link", { name: "Settings" })
				.click();
			await expect(page).toHaveURL(/\/settings#assistant$/);
			await expect(skillsLink).toBeInViewport();
			await skillsLink.click();

			await openDelete();
			await expect(
				dialog.getByRole("button", { name: "Cancel" }),
			).toBeFocused();
			await dialog.getByRole("button", { name: "Delete" }).click();
			await expect(row).toBeHidden();

			await page.getByRole("button", { name: "New chat", exact: true }).click();
			await expect(page).toHaveURL("/");
			await toast.getByRole("button", { name: "Undo" }).click();
			await expect(toast).toHaveCount(0);

			await page.goBack();
			await expect(row).toBeVisible();
			await openDelete();
			await dialog.getByRole("button", { name: "Delete" }).click();
			await expect(toast).toBeVisible();
			const deleted = page.waitForRequest(
				(request) =>
					request.method() === "DELETE" &&
					request.url().endsWith(`/api/skills/${id}`),
			);
			await page.reload({ waitUntil: "domcontentloaded" });
			await deleted;
			await expect
				.poll(async () => {
					const response = await page.request.get("/api/skills");
					return (await response.json()).skills.some(
						(skill: { id: string }) => skill.id === id,
					);
				})
				.toBe(false);
			await expect(row).toBeHidden();
		} finally {
			await page.request.delete(`/api/skills/${id}`);
		}
	});

	test("feature flag off hides the command tray and blocks skill discovery", async ({
		page,
	}) => {
		await login(page);
		await setComposerCommandRegistry(page, false);
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await openConversationComposer(page);

		await page.getByTestId("message-input").fill("/");
		await expect(
			page.getByRole("listbox", { name: "Composer commands" }),
		).toBeHidden();

		// The registry shell route is gone; skill discovery is the surface the
		// flag still gates (it is also what the tray calls).
		const discovery = await page.evaluate(async () => {
			const result = await fetch("/api/skills/discovery");
			return { status: result.status, body: await result.json() };
		});
		expect(discovery.status).toBe(404);
		expect(discovery.body).toMatchObject({
			errorKey: "composerCommandRegistry.disabled",
		});
	});

	test("landing command trigger opens the tray without creating a draft conversation", async ({
		page,
	}) => {
		await login(page);
		await setComposerCommandRegistry(page, true);
		let createConversationAttempts = 0;
		await page.route("**/api/conversations", async (route) => {
			if (route.request().method() === "POST") {
				createConversationAttempts += 1;
				await route.fulfill({
					status: 404,
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ error: "unexpected create conversation" }),
				});
				return;
			}
			await route.continue();
		});
		await page.goto("/", { waitUntil: "domcontentloaded" });
		await openConversationComposer(page);

		await typeComposerCommand(page, "/");
		await expect(
			page.getByRole("listbox", { name: "Composer commands" }),
		).toBeVisible();
		expect(createConversationAttempts).toBe(0);

		await typeComposerCommand(page, "$");
		await expect(
			page.getByRole("listbox", { name: "Composer commands" }),
		).toBeVisible();
		expect(createConversationAttempts).toBe(0);
	});

	test("mixes skill, linked sources, upload, and Reasoning depth in one normal chat turn", async ({
		page,
	}) => {
		const capture: { streamBody?: Record<string, unknown> } = {};

		await login(page);
		const themeResponse = await page.evaluate(async () => {
			const result = await fetch("/api/settings/preferences", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ theme: "dark" }),
			});
			return { ok: result.ok, status: result.status };
		});
		expect(
			themeResponse.ok,
			`Failed to switch test user to dark mode: ${themeResponse.status}`,
		).toBe(true);
		await setComposerCommandRegistry(page, true);
		await mockComposerCommandRoutes(page, capture);
		const conversationId = await createEmptyConversation(page);
		await page.goto(`/chat/${conversationId}`, {
			waitUntil: "domcontentloaded",
		});
		await page.waitForLoadState("networkidle");
		await expect
			.poll(() =>
				page
					.locator("html")
					.evaluate((element) => element.classList.contains("dark")),
			)
			.toBe(true);
		await expect(page.getByTestId("message-input")).toBeVisible();

		const input = page.getByTestId("message-input");

		await typeComposerCommand(page, "$interview");
		await page.getByRole("option", { name: /Interview coach/i }).click();
		await expect(
			page.getByRole("button", {
				name: "Remove pending skill Interview coach",
			}),
		).toBeVisible();
		// Chips redesign (owner-approved boards, 2026-09-15): the five
		// per-feature lists became ONE row, and kind is carried by the chip's
		// sparkle rather than by a "USER SKILL" eyebrow.
		const chipRow = page.getByRole("list", {
			name: "Attached to this message",
		});
		await expect(chipRow.getByTestId("composer-chip-skill")).toBeVisible();
		await expect(chipRow.getByTestId("composer-chip-linked")).toHaveCount(0);

		await typeComposerCommand(page, "/document");
		await page.getByRole("option", { name: /\/document/i }).click();
		const picker = page.getByRole("dialog", { name: "Add from your Library" });
		await expect(picker).toBeVisible();
		await expect
			.poll(() =>
				picker.evaluate((element) => getComputedStyle(element).backgroundColor),
			)
			.not.toBe("rgb(255, 255, 255)");
		await picker.getByRole("checkbox", { name: "Alpha source.md" }).check();
		await picker.getByRole("checkbox", { name: "Beta source.pdf" }).check();
		await page.getByRole("button", { name: "Add selected" }).click();
		await expect(picker).toBeHidden();
		const linked = page.getByTestId("composer-chip-linked");
		await expect(linked.filter({ hasText: "Alpha source.md" })).toBeVisible();
		await expect(linked.filter({ hasText: "Beta source.pdf" })).toBeVisible();

		// ADR-0061 collapsed the reasoning-depth ladder into one on/off
		// toggle. "/depth" survives only as a hidden alias for "/think", so it
		// no longer opens a picker to choose "Off" from — it flips thinking
		// directly, and the two remaining depths are "thorough" and "quick".
		// The menu switch reflects the command's state.
		await page.getByTestId("composer-tools-trigger").click();
		await expect(page.getByTestId("thinking-toggle")).toHaveAttribute(
			"aria-checked",
			"true",
		);
		await page.keyboard.press("Escape");
		await typeComposerCommand(page, "/depth");
		await page.getByRole("option", { name: /\/depth/i }).click();
		await page.getByTestId("composer-tools-trigger").click();
		await expect(page.getByTestId("thinking-toggle")).toHaveAttribute(
			"aria-checked",
			"false",
		);

		await page.keyboard.press("Escape");
		await typeComposerCommand(page, "/attach");
		await page.getByRole("option", { name: /\/attach/i }).click();
		await page.locator('input[type="file"]').setInputFiles({
			name: "brief.txt",
			mimeType: "text/plain",
			buffer: Buffer.from("brief text"),
		});
		await expect(page.getByText("brief.txt", { exact: true })).toBeVisible();

		await input.fill("Use every selected composer command in normal chat.");
		await page.getByTestId("send-button").click();

		await expect(page.getByTestId("assistant-message").first()).toContainText(
			"Mixed command response",
			{
				timeout: 15000,
			},
		);
		// On-demand skill loading has no durable session, so no Skill Session
		// Panel survives the send: the selected skill only rides this turn's
		// request (asserted on capture.streamBody below).

		await typeComposerCommand(page, "/");
		const activeTray = page.getByRole("listbox", { name: "Composer commands" });
		await expect(activeTray).toBeVisible();
		const firstOption = activeTray.getByRole("option").first();
		const firstOptionBox = await firstOption.boundingBox();
		if (!firstOptionBox) {
			throw new Error("Command tray option was not measurable.");
		}
		await expect
			.poll(() =>
				page.evaluate(
					({ x, y }) => {
						const element = document.elementFromPoint(x, y);
						return Boolean(element?.closest("#composer-command-tray"));
					},
					{
						x: firstOptionBox.x + firstOptionBox.width / 2,
						y: firstOptionBox.y + firstOptionBox.height / 2,
					},
				),
			)
			.toBe(true);
		await page.keyboard.press("Escape");

		await expect.poll(() => capture.streamBody).toBeTruthy();
		expect(capture.streamBody).toMatchObject({
			message: "Use every selected composer command in normal chat.",
			attachmentIds: ["artifact-uploaded"],
			// Thinking was flipped off above, and "off" is what "quick" is
			// called on the wire since the ladder collapsed.
			reasoningDepth: "quick",
			pendingSkill: {
				id: "skill-interview",
				ownership: "user",
				displayName: "Interview coach",
			},
		});
		expect(capture.streamBody?.linkedSources).toEqual([
			expect.objectContaining({
				displayArtifactId: "display-alpha",
				promptArtifactId: "prompt-alpha",
				name: "Alpha source.md",
			}),
			expect.objectContaining({
				displayArtifactId: "display-beta",
				promptArtifactId: "prompt-beta",
				name: "Beta source.pdf",
			}),
		]);
	});

	test("discovers a Skill Variant and sends its base-pack metadata", async ({
		page,
	}) => {
		const capture: { streamBody?: Record<string, unknown> } = {};

		await login(page);
		await setComposerCommandRegistry(page, true);
		await mockVariantComposerRoutes(page, capture);
		const conversationId = await createEmptyConversation(page);
		await page.goto(`/chat/${conversationId}`, {
			waitUntil: "domcontentloaded",
		});
		await expect(page.getByTestId("message-input")).toBeVisible();

		await typeComposerCommand(page, "$concise");
		await page.getByRole("option", { name: /Research Pack, concise/i }).click();
		await expect(
			page.getByRole("button", {
				name: "Remove pending skill Research Pack, concise",
			}),
		).toBeVisible();
		await expect(
			page.getByRole("list", { name: "Attached to this message" }),
		).toContainText("Research Pack, concise");

		await page
			.getByTestId("message-input")
			.fill("Summarize the attached ratio workbook.");
		await page.getByTestId("send-button").click();

		await expect(page.getByTestId("assistant-message").first()).toContainText(
			"Variant command response",
			{ timeout: 15000 },
		);
		await expect.poll(() => capture.streamBody).toBeTruthy();
		expect(capture.streamBody).toMatchObject({
			message: "Summarize the attached ratio workbook.",
			pendingSkill: {
				id: "variant-research-concise",
				ownership: "user",
				skillKind: "skill_variant",
				displayName: "Research Pack, concise",
				baseSkillId: "system:research",
				baseSkillDisplayName: "Research Pack",
			},
		});
	});

	// The tray was drawn for a composer at the bottom of a conversation. The
	// new-chat and project pages put the greeting band above the composer and
	// the board below it: on a desktop the tray ran off the top of the window,
	// its highlighted first row with it, and on a phone it lay over the
	// composer it was typed into. It now stands where there is room for it.
	for (const size of [
		{ name: "a short desktop window", viewport: { width: 1280, height: 720 } },
		{ name: "a phone", viewport: { width: 390, height: 844 } },
	]) {
		test(`the tray fits the room it has on the new-chat, project and chat pages on ${size.name}`, async ({
			page,
		}) => {
			await page.setViewportSize(size.viewport);
			await login(page);
			await setComposerCommandRegistry(page, true);
			await mockManySkills(page, 9);
			const projectId = await createProject(page, `Tray room ${size.name}`);
			const conversationId = await createEmptyConversation(page);

			for (const url of [
				"/",
				`/projects/${projectId}`,
				`/chat/${conversationId}`,
			]) {
				await page.goto(url, { waitUntil: "domcontentloaded" });
				await expect(page.getByTestId("message-input")).toBeEnabled({
					timeout: 15000,
				});

				await typeComposerCommand(page, "$");
				const tray = page.getByRole("listbox", { name: "Composer commands" });
				await expect(tray).toBeVisible();
				await expect(tray.getByRole("option")).toHaveCount(
					COMPOSER_COMMAND_VISIBLE_RESULT_LIMIT,
				);
				await waitForStableBoundingBox(tray);
				const trayBox = await tray.boundingBox();
				const composerBox = await page
					.locator(".message-composer")
					.boundingBox();
				if (!trayBox || !composerBox) {
					throw new Error("Command tray or composer box was not measurable.");
				}
				const where = `${url} at ${size.viewport.width}x${size.viewport.height}`;

				// Inside the window...
				expect(trayBox.y, `${where}: top`).toBeGreaterThanOrEqual(0);
				expect(
					trayBox.y + trayBox.height,
					`${where}: bottom`,
				).toBeLessThanOrEqual(size.viewport.height);
				expect(trayBox.x, `${where}: left`).toBeGreaterThanOrEqual(0);
				expect(
					trayBox.x + trayBox.width,
					`${where}: right`,
				).toBeLessThanOrEqual(size.viewport.width);
				// ...clear of the composer the command is being typed into...
				expect(
					trayBox.y + trayBox.height <= composerBox.y + 1 ||
						trayBox.y >= composerBox.y + composerBox.height - 1,
					`${where}: the tray covers the composer`,
				).toBe(true);
				// ...with the highlighted row on screen, and the last one a scroll
				// inside the tray away.
				const options = tray.getByRole("option");
				const first = options.first();
				await expect(first.locator(".command-icon")).toBeVisible();
				await expect(first.locator(".command-token")).toBeVisible();
				if (size.viewport.width < 640) {
					await expect(first.locator(".command-description")).toBeHidden();
				} else {
					await expect(first.locator(".command-description")).toBeVisible();
				}
				await expect(first).toHaveAttribute("aria-selected", "true");
				await expect(options.first()).toBeInViewport({ ratio: 1 });
				await options.last().scrollIntoViewIfNeeded();
				await expect(options.last()).toBeInViewport({ ratio: 1 });

				await page.keyboard.press("Escape");
				await expect(tray).toBeHidden();
			}
		});
	}

	test("mobile tray stays above the composer with reduced motion", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.emulateMedia({ reducedMotion: "reduce" });
		await login(page);
		await setComposerCommandRegistry(page, true);
		await page.route("**/api/chat/stream", async (route) => {
			await route.fulfill({
				status: 200,
				headers: {
					"Content-Type": "text/event-stream",
					"Cache-Control": "no-cache",
				},
				body: buildAiSdkUiStreamBody("Ready"),
			});
		});
		const conversationId = await createEmptyConversation(page);
		await page.goto(`/chat/${conversationId}`, {
			waitUntil: "domcontentloaded",
		});
		await expect(page.getByTestId("message-input")).toBeVisible();
		// There is no /api/composer-commands endpoint — the registry flag
		// reaches the composer as a prop from the page load, which already
		// happened above. This used to poll that URL for a 200 and so could
		// only ever time out on its 404. The tray becoming visible below is
		// the real readiness signal.
		const closeSidebar = page.getByRole("button", { name: "Close sidebar" });
		if (await closeSidebar.isVisible().catch(() => false)) {
			await closeSidebar.evaluate((element) => {
				(element as HTMLButtonElement).click();
			});
		}

		await typeComposerCommand(page, "/");
		await expect(page.getByTestId("message-input")).toHaveValue("/");
		const tray = page.getByRole("listbox", { name: "Composer commands" });
		await expect(tray).toBeVisible();

		const trayBox = await tray.boundingBox();
		const composerBox = await page.locator(".message-composer").boundingBox();
		if (!trayBox || !composerBox) {
			throw new Error("Command tray or composer box was not measurable.");
		}
		expect(trayBox.y + trayBox.height).toBeLessThanOrEqual(composerBox.y + 4);

		await page.keyboard.press("Escape");
		await expect(tray).toBeHidden();
	});
});
