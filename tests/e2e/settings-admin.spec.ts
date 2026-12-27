import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import JSZip from "jszip";

import { db } from "../../src/lib/server/db";
import {
	conversations,
	imageFiles,
	providerModels,
	providers,
	users,
} from "../../src/lib/server/db/schema";
import { normalizeSystemPromptReference } from "../../src/lib/server/prompts";
import {
	createEmptyConversation,
	login,
	openAdministration,
	selectAdministrationSection,
	TEST_PASSWORD,
	waitForStableBoundingBox,
} from "./helpers";
import {
	comfyRequests,
	type FakePictureServers,
	startPictureServersForSpec,
	stopPictureServersForSpec,
} from "./images-helpers";

type AdminConfigPayload = {
	currentValues: Record<string, string>;
	overrides: Record<string, string>;
	envDefaults: Record<string, string>;
};

async function fetchAdminConfig(page: Page): Promise<AdminConfigPayload> {
	const payload = await page.evaluate(async () => {
		const response = await fetch("/api/admin/config");
		return {
			ok: response.ok,
			status: response.status,
			body: (await response.json()) as AdminConfigPayload,
		};
	});

	expect(
		payload.ok,
		`admin config fetch failed with status ${payload.status}`,
	).toBe(true);
	return payload.body;
}

async function putAdminConfig(
	page: Page,
	values: Record<string, string>,
): Promise<{
	status: number;
	body: {
		invalid?: Record<string, { reason: string; limit?: number }>;
	};
}> {
	return page.evaluate(async (data) => {
		const response = await fetch("/api/admin/config", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data),
		});
		return {
			status: response.status,
			body: (await response.json()) as {
				invalid?: Record<string, { reason: string; limit?: number }>;
			},
		};
	}, values);
}

/** Runs Tool Health now (not the cached snapshot) and answers its report. */
async function runToolHealth(
	page: Page,
): Promise<{ tools: Array<{ id: string; status: string }> }> {
	const response = await page.request.post("/api/admin/tool-health");
	expect(response.ok(), `tool health -> ${response.status()}`).toBe(true);
	const { snapshot } = (await response.json()) as {
		snapshot: { tools: Array<{ id: string; status: string }> };
	};
	return snapshot;
}

async function setPromptOverrideViaApi(page: Page, value: string) {
	const result = await page.evaluate(
		async ({ nextValue }) => {
			const response = await fetch("/api/admin/config", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ SYSTEM_PROMPT: nextValue }),
			});

			return {
				ok: response.ok,
				status: response.status,
			};
		},
		{ nextValue: value },
	);

	expect(
		result.ok,
		`admin config save failed with status ${result.status}`,
	).toBe(true);
}

async function setAdminOverrideViaApi(page: Page, key: string, value: string) {
	const result = await page.evaluate(
		async ({ nextKey, nextValue }) => {
			const response = await fetch("/api/admin/config", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ [nextKey]: nextValue }),
			});

			return {
				ok: response.ok,
				status: response.status,
			};
		},
		{ nextKey: key, nextValue: value },
	);

	expect(
		result.ok,
		`admin config save failed with status ${result.status}`,
	).toBe(true);
}

async function savePromptFromUi(page: Page, value: string) {
	const field = page.locator("#SYSTEM_PROMPT");
	await field.scrollIntoViewIfNeeded();
	await field.fill(value);

	await Promise.all([
		page.waitForResponse(
			(response) =>
				response.url().includes("/api/admin/config") &&
				response.request().method() === "PUT" &&
				response.status() === 200,
		),
		// The bar names what it is about to write.
		page.getByTestId("system-save").click(),
	]);

	await expect(page.getByTestId("system-save-bar")).toHaveCount(0);
}

test.describe("Admin prompt settings", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await setPromptOverrideViaApi(page, "");
		await openAdministration(page, "aiTasks");
	});

	test.afterEach(async ({ page }) => {
		await setPromptOverrideViaApi(page, "");
	});

	test("saving the built-in prompt stores the canonical prompt reference", {
		tag: "@smoke",
	}, async ({ page }) => {
		const initialConfig = await fetchAdminConfig(page);
		const builtInPrompt = await page.locator("#SYSTEM_PROMPT").inputValue();
		const expectedReference =
			normalizeSystemPromptReference(initialConfig.envDefaults.SYSTEM_PROMPT) ??
			initialConfig.envDefaults.SYSTEM_PROMPT;

		// The save bar only writes what changed, so re-saving an untouched field
		// is a no-op now. Go via a custom prompt and back, which is the path an
		// admin actually takes to end up storing the built-in one.
		await savePromptFromUi(page, "A temporary prompt, so the field is dirty.");
		await savePromptFromUi(page, builtInPrompt);

		const savedConfig = await fetchAdminConfig(page);
		if (expectedReference) {
			expect(savedConfig.overrides.SYSTEM_PROMPT).toBe(expectedReference);
		} else {
			expect(savedConfig.overrides.SYSTEM_PROMPT).toBeUndefined();
		}

		await openAdministration(page, "aiTasks");
		await expect(page.locator("#SYSTEM_PROMPT")).toHaveValue(builtInPrompt);
	});

	test("saving a custom prompt keeps the custom text", async ({ page }) => {
		const customPrompt =
			"You are a custom assistant.\nAnswer with compact bullet points and no preamble.";

		await savePromptFromUi(page, customPrompt);

		const savedConfig = await fetchAdminConfig(page);
		expect(savedConfig.overrides.SYSTEM_PROMPT).toBe(customPrompt);

		await openAdministration(page, "aiTasks");
		await expect(page.locator("#SYSTEM_PROMPT")).toHaveValue(customPrompt);
	});

	test("clearing the prompt resets the UI back to the default prompt", async ({
		page,
	}) => {
		const builtInPrompt = await page.locator("#SYSTEM_PROMPT").inputValue();
		const customPrompt = "Temporary custom prompt for reset coverage.";

		await savePromptFromUi(page, customPrompt);
		await savePromptFromUi(page, "");

		const savedConfig = await fetchAdminConfig(page);
		expect(savedConfig.overrides.SYSTEM_PROMPT).toBeUndefined();

		await openAdministration(page, "aiTasks");
		await expect(page.locator("#SYSTEM_PROMPT")).toHaveValue(builtInPrompt);
	});
});

// Memory v2 removed the Honcho turn-path config (HONCHO_CONTEXT_WAIT_MS /
// HONCHO_PERSONA_CONTEXT_WAIT_MS) from the admin UI. This block preserves the
// original intent — a numeric admin-config latency override persists through
// the UI save + reload cycle — against the surviving model-timeout-failover
// latency budget field.
test.describe("Admin model routing settings", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await setAdminOverrideViaApi(page, "MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS", "");
		await openAdministration(page, "models");
	});

	test.afterEach(async ({ page }) => {
		await setAdminOverrideViaApi(page, "MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS", "");
	});

	test("saving the model-timeout failover override persists the latency budget", async ({
		page,
	}) => {
		const field = page.locator("#MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS");
		await field.fill("4500");

		await Promise.all([
			page.waitForResponse(
				(response) =>
					response.url().includes("/api/admin/config") &&
					response.request().method() === "PUT" &&
					response.status() === 200,
			),
			page.getByTestId("system-save").click(),
		]);

		const savedConfig = await fetchAdminConfig(page);
		expect(savedConfig.overrides.MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS).toBe(
			"4500",
		);
		// Only the edited key was written.
		expect(savedConfig.overrides.MAX_MESSAGE_LENGTH).toBeUndefined();

		await openAdministration(page, "models");
		await expect(
			page.locator("#MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS"),
		).toHaveValue("4500");
	});
});

// Regression guard for a redesigned-System-screen defect: `.sys-grow` (the
// flex-grow utility the provider row's label span leans on to push the
// model-count/toggle/menu controls to the row's right edge) was scoped as
// `.sys-card-head .sys-grow` — a selector the provider/model list rows never
// match, since they are not inside a `.sys-card-head`. The label span never
// grew, so the row's trailing controls packed against the label instead of
// reaching the row's own right edge, leaving a wide dead gap on wide
// viewports. Creating a provider through the real admin API would dial out to
// validate the connection, so this seeds the row directly, the same way other
// specs seed conversations/messages straight into SQLite.
test.describe("Admin provider table layout", () => {
	const providerId = randomUUID();

	test.beforeEach(async ({ page }) => {
		const now = new Date();
		await db.insert(providers).values({
			id: providerId,
			name: `layout_probe_${providerId.slice(0, 8)}`,
			displayName: "Layout Probe Provider",
			baseUrl: "https://layout-probe.example.com/v1",
			apiKeyEncrypted: "probe-encrypted",
			apiKeyIv: "probe-iv",
			sortOrder: 999,
			enabled: 1,
			createdAt: now,
			updatedAt: now,
		});
		await db.insert(providerModels).values([
			{
				id: randomUUID(),
				providerId,
				name: "layout-probe-1",
				displayName: "Layout Probe Model 1",
				enabled: 1,
				sortOrder: 0,
				createdAt: now,
				updatedAt: now,
			},
			{
				id: randomUUID(),
				providerId,
				name: "layout-probe-2",
				displayName: "Layout Probe Model 2",
				enabled: 1,
				sortOrder: 1,
				createdAt: now,
				updatedAt: now,
			},
		]);

		await login(page);
		await openAdministration(page, "models");
	});

	test.afterEach(async () => {
		await db.delete(providers).where(eq(providers.id, providerId));
	});

	test("provider row controls reach the row's own right edge", async ({
		page,
	}) => {
		// Wide enough that the old bug's dead gap (hundreds of px) is
		// unmistakable next to the tolerance below.
		await page.setViewportSize({ width: 1440, height: 1000 });

		const row = page.getByTestId(`provider-row-${providerId}`);
		await expect(row).toBeVisible();
		const menuButton = page.getByTestId(`provider-menu-${providerId}`);

		const rowBox = await row.boundingBox();
		const menuBox = await menuButton.boundingBox();
		if (!rowBox || !menuBox) throw new Error("Row or menu button not laid out");

		const rowInsets = await row.evaluate((el) => {
			const style = getComputedStyle(el);
			return {
				paddingRight: Number.parseFloat(style.paddingRight) || 0,
				borderRight: Number.parseFloat(style.borderRightWidth) || 0,
			};
		});

		// The row's own content-box right edge: where the last control should
		// land regardless of viewport width, since the label span (not the
		// controls) absorbs the extra space.
		const rowContentRight =
			rowBox.x + rowBox.width - rowInsets.paddingRight - rowInsets.borderRight;
		const menuRight = menuBox.x + menuBox.width;

		expect(Math.abs(menuRight - rowContentRight)).toBeLessThanOrEqual(1);
	});
});

// The model form is a modal dialog that other dialogs open above: choosing an
// icon file opens the crop dialog on top of it. Everything here is driven by
// real keys and real clicks, and the provider is seeded straight into SQLite
// for the reason the layout block above gives (creating one through the admin
// API would dial out to validate the connection).
const PIXEL_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);

test.describe("Admin model form dialog", () => {
	const providerId = randomUUID();
	const modelId = randomUUID();
	const modelName = "Form Probe Model";

	test.beforeEach(async ({ page }) => {
		const now = new Date();
		await db.insert(providers).values({
			id: providerId,
			name: `form_probe_${providerId.slice(0, 8)}`,
			displayName: "Form Probe Provider",
			baseUrl: "https://form-probe.example.com/v1",
			apiKeyEncrypted: "probe-encrypted",
			apiKeyIv: "probe-iv",
			sortOrder: 999,
			enabled: 1,
			createdAt: now,
			updatedAt: now,
		});
		await db.insert(providerModels).values({
			id: modelId,
			providerId,
			name: "form-probe-1",
			displayName: modelName,
			enabled: 1,
			sortOrder: 0,
			createdAt: now,
			updatedAt: now,
		});

		await login(page);
		await openAdministration(page, "models");
		await page.getByTestId(`provider-models-${providerId}`).click();
	});

	test.afterEach(async () => {
		await db.delete(providers).where(eq(providers.id, providerId));
	});

	// The width is a Tailwind class on the shell, and a name like `max-w-xl`
	// reads the project's own spacing token (32px) instead of 36rem: the editor
	// opened 50px wide with its fields squeezed out of sight. Only a measure in
	// a real browser can see that; visibility and focus pass either way.
	test("opens wide enough to use, with its fields at a readable width", async ({
		page,
	}) => {
		await page.getByRole("button", { name: `Edit ${modelName}` }).click();
		const form = page.getByRole("dialog", { name: "Edit Model" });
		await expect(form).toBeVisible();
		await waitForStableBoundingBox(form);

		const panel = await form.boundingBox();
		expect(panel?.width).toBeGreaterThanOrEqual(480);
		const field = await form.locator("#model-form-display-name").boundingBox();
		expect(field?.width).toBeGreaterThanOrEqual(200);
	});

	test("one Escape in the icon crop closes the crop and leaves the form and its unsaved edit", async ({
		page,
	}) => {
		await page.getByRole("button", { name: `Edit ${modelName}` }).click();
		const form = page.getByRole("dialog", { name: "Edit Model" });
		await expect(form).toBeVisible();

		const displayName = form.locator("#model-form-display-name");
		await displayName.fill("Renamed, not saved yet");

		// Picking an icon file opens the crop dialog above the form.
		const [chooser] = await Promise.all([
			page.waitForEvent("filechooser"),
			form.getByRole("button", { name: "Upload a file" }).click(),
		]);
		await chooser.setFiles({
			name: "icon.png",
			mimeType: "image/png",
			buffer: PIXEL_PNG,
		});
		const crop = page.getByRole("dialog", { name: "Crop model icon" });
		await expect(crop).toBeVisible();

		// The first Escape belongs to the crop, the dialog on top ...
		await page.keyboard.press("Escape");
		await expect(crop).toBeHidden();
		await expect(form).toBeVisible();
		await expect(displayName).toHaveValue("Renamed, not saved yet");

		// ... and only the next one reaches the form.
		await page.keyboard.press("Escape");
		await expect(form).toBeHidden();
	});

	test("takes focus, keeps Tab and Shift+Tab inside, and gives focus back to the button that opened it", async ({
		page,
	}) => {
		const edit = page.getByRole("button", { name: `Edit ${modelName}` });
		await edit.focus();
		await page.keyboard.press("Enter");
		const form = page.getByRole("dialog", { name: "Edit Model" });
		await expect(form).toBeVisible();
		await expect(form).toBeFocused();

		const close = form.getByRole("button", { name: "Close" });
		const save = form.getByRole("button", { name: "Save Changes" });

		// Shift+Tab from the dialog itself wraps to its last control, Tab from
		// the last wraps to the first, and Tab from there moves on inside.
		await page.keyboard.press("Shift+Tab");
		await expect(save).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(close).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await expect(save).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(close).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(form.locator(":focus")).toHaveCount(1);
		await expect(close).not.toBeFocused();

		await page.keyboard.press("Escape");
		await expect(form).toBeHidden();
		await expect(edit).toBeFocused();
	});
});

// Phone-width guard for the same `.sys-grow` fix. With `.sys-grow` a real
// utility, the save bar's detail span pushes Discard/Save to the bar's right
// edge. Below 900px the System shell stacks, and if the main column is sized
// to its content rather than to the screen, pages with wide card headers
// (Models, Diagnostics) make that column — and the save bar in it — wider
// than the phone. The pinned-right buttons then sit past the clipped edge
// where nobody can reach them.
test.describe("Admin system screen at phone width", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await login(page);
		await openAdministration(page);
	});

	for (const section of ["models", "memory", "diagnostics"]) {
		test(`keeps the save bar and its buttons on screen on ${section}`, async ({
			page,
		}) => {
			await selectAdministrationSection(page, "general");
			await page.getByLabel("App version override").fill("3.01");
			await selectAdministrationSection(page, section);
			const bar = page.getByTestId("system-save-bar");
			await expect(bar).toBeVisible();
			const viewportWidth = page.viewportSize()?.width ?? 390;

			const barBox = await bar.boundingBox();
			if (!barBox) throw new Error("Save bar not laid out");
			expect(barBox.x + barBox.width).toBeLessThanOrEqual(viewportWidth);

			// Discard and Save — the bar's only buttons.
			const buttons = bar.getByRole("button");
			await expect(buttons).toHaveCount(2);
			for (const button of await buttons.all()) {
				const box = await button.boundingBox();
				if (!box) throw new Error("Save bar button not laid out");
				expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
			}
		});
	}
});

test("keeps all five Analytics panes within the phone viewport", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
	await login(page);

	const userId = randomUUID();
	const longEmail = `e2e-analytics-${userId}-a-long-address-used-as-a-fallback-label@example.test`;
	await db
		.insert(users)
		.values({ id: userId, email: longEmail, passwordHash: "fixture" });
	try {
		const response = await page.request.get("/api/analytics?mock=1");
		expect(response.ok()).toBe(true);
		const body = await response.json();
		expect(body.system).toBeDefined();
		const model = {
			model: "model-with-a-long-provider-identifier",
			displayName: "A model with a long display name",
			providerDisplayName: "A provider with a long display name",
			msgCount: 123,
			totalTokens: 123456,
			totalCostUsd: 4.5,
			firstTokenP50Ms: 1200,
			firstTokenP90Ms: 5400,
			generationP50Ms: 22000,
			avgReasoningTokens: 12345,
		};
		const month = new Date().toISOString().slice(0, 7);
		await page.route("**/api/analytics*", (route) =>
			route.fulfill({
				json: {
					...body,
					system: {
						...body.system,
						byModel: [model],
						monthly: [{ month, totalCostUsd: 4.5 }],
						parallel: {
							monthly: [
								{ month, turboCalls: 9, extractCalls: 8, imageCalls: 7 },
							],
							monthRows: [
								{
									month,
									calls: 24,
									listMicros: 9000,
									freeMicros: 9000,
									billedMicros: 0,
								},
							],
						},
					},
					perUser: [
						{
							displayName: "Example user",
							email: "example@local",
							messageCount: 9,
							conversationCount: 2,
						},
					],
					latencyByPromptBucket: [
						{
							bucket: ">120k",
							n: 9,
							firstTokenP50Ms: 1800,
							firstTokenP90Ms: 2200,
						},
						{
							bucket: "<10k",
							n: 9,
							firstTokenP50Ms: 1300,
							firstTokenP90Ms: 1600,
						},
					],
				},
			}),
		);

		await openAdministration(page);
		const scroller = page.getByTestId("admin-scroller");
		for (const [section, pane] of [
			["overview", "overview"],
			["by-model", "bymodel"],
			["tools", "toolslatency"],
			["parallel", "parallel"],
			["by-user", "byuser"],
		]) {
			await selectAdministrationSection(page, section);
			const panel = page.locator(`#system-analytics-${pane}-panel`);
			await expect(
				panel.getByRole("img").and(panel.locator("svg[role=img]")),
			).toBeVisible();
			await expect(panel.getByRole("table").first()).toBeVisible();

			if (section === "by-model") {
				await page.setViewportSize({ width: 1440, height: 900 });
				const name = panel
					.getByRole("cell")
					.getByText(model.displayName, { exact: true });
				await expect(name).toBeVisible();
				expect(
					await name.evaluate((el) => el.scrollWidth - el.clientWidth),
				).toBeLessThanOrEqual(1);
				const brokenHeaderWords = await panel
					.locator("thead .table-sort span")
					.evaluateAll((labels) =>
						labels.flatMap((label) => {
							const text = label.firstChild;
							if (!text) return [];
							return [...(text.textContent || "").matchAll(/\S+/g)]
								.filter((word) => {
									const range = document.createRange();
									range.setStart(text, word.index);
									range.setEnd(text, word.index + word[0].length);
									return range.getClientRects().length > 1;
								})
								.map((word) => word[0]);
						}),
					);
				expect(brokenHeaderWords).toEqual([]);
				await page.setViewportSize({ width: 390, height: 844 });
			}

			await expect
				.poll(() =>
					panel.evaluate((node) =>
						Math.max(
							...[
								node,
								...node.querySelectorAll(".table-wrap, .chart-plot"),
							].map((element) => element.scrollWidth - element.clientWidth),
						),
					),
				)
				.toBe(0);
			await expect
				.poll(
					() =>
						scroller.evaluate((node) => node.scrollWidth - node.clientWidth),
					{ message: `${pane} widens the admin scroller` },
				)
				.toBe(0);
		}

		await selectAdministrationSection(page, "tools");
		const latencyTable = page.getByRole("table", {
			name: "Latency by prompt size",
		});
		const sizeHeader = latencyTable.getByRole("columnheader", {
			name: "Prompt size",
		});
		await expect(sizeHeader).toHaveAttribute("aria-sort", "ascending");
		await expect(latencyTable.getByRole("row").nth(1)).toContainText("<10k");
		await sizeHeader.getByRole("button").press("Enter");
		await expect(latencyTable.getByRole("row").nth(1)).toContainText(">120k");

		await selectAdministrationSection(page, "by-model");
		const modelTable = page.getByRole("table").first();
		await expect(modelTable.getByRole("columnheader")).toHaveCount(10);
		const cell = modelTable.getByRole("cell").filter({ hasText: "5,400 ms" });
		await expect(cell).toHaveAttribute("data-label", "First token p90");
		await expect(cell).toHaveCSS("display", "block");
	} finally {
		await db.delete(users).where(eq(users.id, userId));
	}
});

test.describe("Admin app version settings", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await setAdminOverrideViaApi(page, "APP_VERSION_OVERRIDE", "");
		await openAdministration(page);
	});

	test.afterEach(async ({ page }) => {
		await setAdminOverrideViaApi(page, "APP_VERSION_OVERRIDE", "");
	});

	test("refreshes the sidebar version badge after saving the app version override", async ({
		page,
	}) => {
		await page.locator("#APP_VERSION_OVERRIDE").fill("2026.05-admin");

		await Promise.all([
			page.waitForResponse(
				(response) =>
					response.url().includes("/api/admin/config") &&
					response.request().method() === "PUT" &&
					response.status() === 200,
			),
			page.getByTestId("system-save").click(),
		]);

		await page.getByRole("button", { name: "Expand sidebar" }).click();
		await expect(
			page.getByRole("button", { name: "App version v2026.05-admin" }),
		).toBeVisible();
	});
});

test("downloads a saved picture in the account archive", async ({ page }) => {
	await login(page);
	const conversationId = await createEmptyConversation(page);
	const chat = db
		.select()
		.from(conversations)
		.where(eq(conversations.id, conversationId))
		.get();
	if (!chat) throw Error("Expected an owned conversation");
	const id = randomUUID();
	const directory = join("data", "image-files", conversationId);
	const storagePath = join(directory, `${id}.png`);
	const picture = Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=",
		"base64",
	);
	try {
		await mkdir(directory, { recursive: true });
		await writeFile(storagePath, picture);
		db.insert(imageFiles)
			.values({
				id,
				conversationId,
				userId: chat.userId,
				role: "input",
				width: 1,
				height: 1,
				sizeBytes: picture.length,
				storagePath,
			})
			.run();
		const response = await page.request.post("/api/settings/account/archive", {
			data: { password: TEST_PASSWORD },
		});
		expect(response.ok()).toBe(true);
		const archive = await JSZip.loadAsync(await response.body());
		expect(
			await archive.file(`Media/Pictures/${id}.png`)?.async("nodebuffer"),
		).toEqual(picture);
	} finally {
		await page.request.delete(`/api/conversations/${conversationId}`);
	}
});

test.describe("Admin user management", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("creates, promotes, demotes, and deletes a user from the Users pane", {
		tag: "@smoke",
	}, async ({ page }) => {
		const uniqueEmail = `admin-users-${Date.now()}@local.test`;

		await openAdministration(page, "users");

		// The pane's description became the account summary line under the title
		// when the rail turned into a table; the width guard stays, so a squeezed
		// header column would still fail here.
		const usersIntroWidth = await page
			.getByText(/\d+ accounts · \d+ admins/)
			.evaluate((element) => element.getBoundingClientRect().width);
		expect(usersIntroWidth).toBeGreaterThan(220);
		await expect(page.getByText("1970")).not.toBeVisible();

		await page.getByRole("button", { name: "Add person" }).click();
		const modalIntroWidth = await page
			.getByText(
				"They can change their name, password and model afterwards. There is no invite email — hand them the password yourself.",
			)
			.evaluate((element) => element.getBoundingClientRect().width);
		expect(modalIntroWidth).toBeGreaterThan(220);
		await page.locator("#create-user-name").fill("Managed User");
		await page.locator("#create-user-email").fill(uniqueEmail);
		await page.locator("#create-user-password").fill("supersecret");

		await Promise.all([
			page.waitForResponse(
				(response) =>
					response.url().endsWith("/api/admin/users") &&
					response.request().method() === "POST" &&
					response.status() === 201,
			),
			page.getByRole("button", { name: "Add person" }).last().click(),
		]);

		const person = page
			.getByTestId("admin-user-row")
			.filter({ hasText: "Managed User" })
			.getByRole("button");
		await expect(person).toBeVisible();
		await person.click();
		const detail = page.getByTestId("admin-user-detail");
		const personSheet = page.getByRole("dialog", {
			name: "Managed User",
			exact: true,
		});
		const promoteDialog = page.getByRole("dialog", { name: /an admin\?$/ });
		const deleteDialog = page.getByRole("dialog", {
			name: "Remove Managed User?",
		});

		await expect(
			detail.getByRole("button", { name: "Promote to Admin" }),
		).toBeVisible();

		const recorderUser = detail.getByRole("textbox", {
			name: "OwnTracks user",
		});
		await recorderUser.fill("managed-recorder");
		await detail.getByRole("button", { name: "Save", exact: true }).click();
		await expect(detail.getByText("OwnTracks user saved.")).toBeVisible();
		await personSheet
			.getByRole("button", { name: "Close", exact: true })
			.click();
		await person.click();
		await expect(recorderUser).toHaveValue("managed-recorder");

		// Promotion is a privilege escalation, so it confirms first.
		await detail.getByRole("button", { name: "Promote to Admin" }).click();
		await expect(promoteDialog).toBeVisible();
		await Promise.all([
			page.waitForResponse(
				(response) =>
					/\/api\/admin\/users\/[^/]+$/.test(response.url()) &&
					response.request().method() === "PATCH" &&
					response.status() === 200,
			),
			promoteDialog.getByTestId("confirm-delete").click(),
		]);

		await expect(
			detail.getByRole("button", { name: "Demote to User" }),
		).toBeVisible();

		await Promise.all([
			page.waitForResponse(
				(response) =>
					/\/api\/admin\/users\/[^/]+$/.test(response.url()) &&
					response.request().method() === "PATCH" &&
					response.status() === 200,
			),
			detail.getByRole("button", { name: "Demote to User" }).click(),
		]);

		await expect(
			detail.getByRole("button", { name: "Promote to Admin" }),
		).toBeVisible();

		await personSheet.getByRole("button", { name: "Remove person" }).click();
		await deleteDialog.getByTestId("confirm-delete").click();
		await expect(person).toBeHidden();
		await expect(page.getByText("Person removed")).toBeVisible();
		await selectAdministrationSection(page, "general");
		await selectAdministrationSection(page, "users");
		await expect(person).toBeHidden();
		await page.getByRole("button", { name: "Undo", exact: true }).click();
		await expect(person).toBeVisible();

		await person.click();
		await personSheet.getByRole("button", { name: "Remove person" }).click();

		await Promise.all([
			page.waitForResponse(
				(response) =>
					/\/api\/admin\/users\/[^/]+$/.test(response.url()) &&
					response.request().method() === "DELETE" &&
					response.status() === 200,
			),
			deleteDialog.getByTestId("confirm-delete").click(),
		]);

		await expect(person).toBeHidden();
	});
});

// The live Admin "Picture model" switch (docs/plans/minimax-h3-image, Task 5):
// the Pictures section persists the model and both servers, the API refuses a
// model name it does not know, and Tool Health probes the SELECTED model's
// server (H3's `/system_stats` while H3 is on, Qwen's while Qwen is on).
test.describe("Admin picture model settings", () => {
	let servers: FakePictureServers | null = null;

	test.beforeEach(async ({ page }) => {
		await login(page);
		// Both servers are fakes, so the tool-health probes are local and fast.
		servers = await startPictureServersForSpec(page, "qwen");
	});

	test.afterEach(async ({ page }) => {
		await stopPictureServersForSpec(page, servers);
		servers = null;
	});

	test("persists the model and both servers, rejects a bad model, and Tool Health follows the switch", async ({
		page,
	}) => {
		const { qwen, h3 } = servers as FakePictureServers;
		await openAdministration(page, "integrations");

		// The Pictures section shows the switch and both server fields.
		const model = page.locator("#IMAGE_MODEL");
		await expect(model).toBeVisible();
		await expect(model).toHaveValue("qwen");
		await expect(page.locator("#COMFYUI_URL")).toHaveValue(qwen.baseUrl);
		await expect(page.locator("#COMFYUI_H3_URL")).toHaveValue(h3.baseUrl);

		// Choose H3 and save it through the screen's own bar.
		await model.selectOption("h3");
		await Promise.all([
			page.waitForResponse(
				(response) =>
					response.url().includes("/api/admin/config") &&
					response.request().method() === "PUT" &&
					response.status() === 200,
			),
			page.getByTestId("system-save").click(),
		]);
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);

		// The effective config is the stored one, and it survives a reload.
		const saved = await fetchAdminConfig(page);
		expect(saved.overrides.IMAGE_MODEL).toBe("h3");
		expect(saved.currentValues.IMAGE_MODEL).toBe("h3");
		expect(saved.overrides.COMFYUI_H3_URL).toBe(h3.baseUrl);
		expect(saved.currentValues.COMFYUI_H3_URL).toBe(h3.baseUrl);
		await openAdministration(page, "integrations");
		await expect(page.locator("#IMAGE_MODEL")).toHaveValue("h3");
		await expect(page.locator("#COMFYUI_H3_URL")).toHaveValue(h3.baseUrl);
		await expect(page.locator("#COMFYUI_URL")).toHaveValue(qwen.baseUrl);

		// A model name the registry does not know is refused, and the stored
		// value does not move.
		const badModel = await putAdminConfig(page, { IMAGE_MODEL: "h4" });
		expect(badModel.status, "an unknown model is rejected").toBe(400);
		expect(badModel.body.invalid?.IMAGE_MODEL?.reason).toBe("invalid-option");
		expect((await fetchAdminConfig(page)).currentValues.IMAGE_MODEL).toBe("h3");
		// So is a server address that is not an absolute URL.
		const badUrl = await putAdminConfig(page, { COMFYUI_H3_URL: "8189" });
		expect(badUrl.status, "a bare address is rejected").toBe(400);
		expect(badUrl.body.invalid?.COMFYUI_H3_URL?.reason).toBe("invalid-url");

		// With H3 selected, Tool Health probes H3's server and never Qwen's.
		const h3Health = await runToolHealth(page);
		expect(
			h3Health.tools.find((tool) => tool.id === "make_image")?.status,
		).toBe("healthy");
		expect(
			comfyRequests(h3, "GET", "/system_stats").length,
		).toBeGreaterThanOrEqual(1);
		expect(
			comfyRequests(qwen, "GET", "/system_stats"),
			"Qwen is not probed",
		).toHaveLength(0);

		// Switch to Qwen on the same screen; Tool Health follows the selection.
		await page.locator("#IMAGE_MODEL").selectOption("qwen");
		await Promise.all([
			page.waitForResponse(
				(response) =>
					response.url().includes("/api/admin/config") &&
					response.request().method() === "PUT" &&
					response.status() === 200,
			),
			page.getByTestId("system-save").click(),
		]);
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);
		expect((await fetchAdminConfig(page)).currentValues.IMAGE_MODEL).toBe(
			"qwen",
		);

		const h3StatsBefore = comfyRequests(h3, "GET", "/system_stats").length;
		const qwenHealth = await runToolHealth(page);
		expect(
			qwenHealth.tools.find((tool) => tool.id === "make_image")?.status,
		).toBe("healthy");
		expect(
			comfyRequests(qwen, "GET", "/system_stats").length,
			"Qwen's own server is probed now",
		).toBeGreaterThanOrEqual(1);
		expect(
			comfyRequests(h3, "GET", "/system_stats").length,
			"H3 is not probed while Qwen is selected",
		).toBe(h3StatsBefore);
	});
});
