import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";

import { db } from "../../src/lib/server/db";
import { providerModels, providers } from "../../src/lib/server/db/schema";
import { normalizeSystemPromptReference } from "../../src/lib/server/prompts";
import { login, waitForHydration } from "./helpers";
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

// The System screen opens on its General page; every other setting is one
// navigator click away.
async function openAdministrationTab(page: Page, section = "general") {
	await page.goto("/settings");
	await waitForHydration(page);
	const index = page.getByRole("navigation", { name: "Settings sections" });
	const trigger = index.getByRole("button");
	const administration = index.getByRole("link", { name: "Administration" });
	await expect(trigger.or(administration)).toBeVisible();
	if (await trigger.isVisible()) {
		await trigger.click();
		await page
			.getByRole("dialog", { name: "Sections" })
			.getByRole("link", { name: "Administration" })
			.click();
	} else {
		await administration.click();
	}
	await expect(page.getByTestId("admin-system-screen")).toBeVisible();
	if (section !== "general") {
		await page.getByTestId(`system-nav-${section}`).click();
	}
}

async function openAdministrationUsersPane(page: Page) {
	await page.goto("/settings");
	await page.waitForLoadState("networkidle");
	await page.getByRole("link", { name: "Administration" }).click();
	await expect(page.getByTestId("admin-system-screen")).toBeVisible();
	await page.getByRole("button", { name: "Users" }).click();
	await expect(page.getByRole("button", { name: "Create User" })).toBeVisible();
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

	await expect(page.getByText("Configuration saved.")).toBeVisible();
}

async function reloadAdministrationTab(page: Page, section = "general") {
	await page.reload();
	await page.waitForLoadState("networkidle");
	await expect(page.getByTestId("admin-system-screen")).toBeVisible();
	if (section !== "general") {
		await page.getByTestId(`system-nav-${section}`).click();
	}
}

test.describe("Admin prompt settings", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await setPromptOverrideViaApi(page, "");
		await openAdministrationTab(page, "aiTasks");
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

		await reloadAdministrationTab(page, "aiTasks");
		await expect(page.locator("#SYSTEM_PROMPT")).toHaveValue(builtInPrompt);
	});

	test("saving a custom prompt keeps the custom text", async ({ page }) => {
		const customPrompt =
			"You are a custom assistant.\nAnswer with compact bullet points and no preamble.";

		await savePromptFromUi(page, customPrompt);

		const savedConfig = await fetchAdminConfig(page);
		expect(savedConfig.overrides.SYSTEM_PROMPT).toBe(customPrompt);

		await reloadAdministrationTab(page, "aiTasks");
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

		await reloadAdministrationTab(page, "aiTasks");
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
		await openAdministrationTab(page, "models");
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

		await reloadAdministrationTab(page, "models");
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
		await openAdministrationTab(page, "models");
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
		await openAdministrationTab(page, "models");
		await page.getByTestId(`provider-models-${providerId}`).click();
	});

	test.afterEach(async () => {
		await db.delete(providers).where(eq(providers.id, providerId));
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
			form.locator("#model-form-icon").click(),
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
		const cancel = form.getByRole("button", { name: "Cancel" });

		// Shift+Tab from the dialog itself wraps to its last control, Tab from
		// the last wraps to the first, and Tab from there moves on inside.
		await page.keyboard.press("Shift+Tab");
		await expect(cancel).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(close).toBeFocused();
		await page.keyboard.press("Shift+Tab");
		await expect(cancel).toBeFocused();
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
		await openAdministrationTab(page);
	});

	for (const section of ["models", "diagnostics"]) {
		test(`keeps the save bar and its buttons on screen on ${section}`, async ({
			page,
		}) => {
			await page.getByTestId(`system-nav-${section}`).click();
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

test.describe("Admin app version settings", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
		await setAdminOverrideViaApi(page, "APP_VERSION_OVERRIDE", "");
		await openAdministrationTab(page);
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

test.describe("Admin user management", () => {
	test.beforeEach(async ({ page }) => {
		await login(page);
	});

	test("creates, promotes, demotes, and deletes a user from the Users pane", {
		tag: "@smoke",
	}, async ({ page }) => {
		const uniqueEmail = `admin-users-${Date.now()}@local.test`;

		await openAdministrationUsersPane(page);

		// The pane's description became the account summary line under the title
		// when the rail turned into a table; the width guard stays, so a squeezed
		// header column would still fail here.
		const usersIntroWidth = await page
			.getByText(/\d+ accounts · \d+ admins/)
			.evaluate((element) => element.getBoundingClientRect().width);
		expect(usersIntroWidth).toBeGreaterThan(220);
		await expect(page.getByText("1970")).not.toBeVisible();

		await page.getByRole("button", { name: "Create User" }).click();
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
			page.getByRole("button", { name: "Create User" }).last().click(),
		]);

		// The new account's address is on the screen in three places by the time the
		// list has reloaded (its table row, the detail panel, and the panel's
		// "Created …" notice), and which of them is there yet is a matter of timing:
		// the row is the one this step is about.
		await expect(page.getByRole("cell", { name: uniqueEmail })).toBeVisible();

		// A confirmation that has just been answered fades out while the next
		// one fades in, and the one leaving stays in the DOM (inert, so it takes no
		// click) for the length of its fade: two `confirm-delete` buttons, and two
		// "Promote to Admin" buttons, exist at once. So every control here is named
		// through the surface it belongs to, never by its test id or label alone.
		const detail = page.getByTestId("admin-user-detail");
		const promoteDialog = page.getByRole("dialog", { name: /an admin\?$/ });
		const deleteDialog = page.getByRole("dialog", { name: "Delete User" });

		await expect(
			detail.getByRole("button", { name: "Promote to Admin" }),
		).toBeVisible();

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

		await detail.getByRole("button", { name: "Delete User" }).click();

		await Promise.all([
			page.waitForResponse(
				(response) =>
					/\/api\/admin\/users\/[^/]+$/.test(response.url()) &&
					response.request().method() === "DELETE" &&
					response.status() === 200,
			),
			deleteDialog.getByTestId("confirm-delete").click(),
		]);

		// The address appears in both the table row and the detail panel while
		// the account exists, so assert on the count rather than one element.
		await expect(page.getByText(uniqueEmail)).toHaveCount(0);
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
		await openAdministrationTab(page, "integrations");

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
		await expect(page.getByText("Configuration saved.")).toBeVisible();

		// The effective config is the stored one, and it survives a reload.
		const saved = await fetchAdminConfig(page);
		expect(saved.overrides.IMAGE_MODEL).toBe("h3");
		expect(saved.currentValues.IMAGE_MODEL).toBe("h3");
		expect(saved.overrides.COMFYUI_H3_URL).toBe(h3.baseUrl);
		expect(saved.currentValues.COMFYUI_H3_URL).toBe(h3.baseUrl);
		await reloadAdministrationTab(page, "integrations");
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
		await expect(page.getByText("Configuration saved.")).toBeVisible();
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
