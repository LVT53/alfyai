import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import {
	AI_SMOKE_API_KEY,
	AI_SMOKE_MODEL_ID,
} from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import { selectAdministrationSection, waitForHydration } from "./helpers";

// Smoke coverage for the redesigned admin System screen: every page in the
// navigator opens and shows the card that belongs to it, the save bar reports
// nothing pending on arrival, and the read-only Diagnostics page carries all
// three of its surfaces.

// The shared `login` helper waits for the chat composer to become enabled,
// which needs a reachable model. This screen has nothing to do with chat, so it
// signs in and goes straight to Settings.
async function signIn(page: Page) {
	await page.goto("/login", { waitUntil: "domcontentloaded" });
	const result = await page.evaluate(
		async (credentials) => {
			const response = await fetch("/api/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(credentials),
			});
			return { ok: response.ok, status: response.status };
		},
		{
			email: process.env.E2E_EMAIL ?? "admin@local",
			password: process.env.E2E_PASSWORD ?? "admin123",
		},
	);
	expect(result.ok, `Login failed with status ${result.status}`).toBe(true);
}

const PAGES = [
	{ id: "general", card: "system-page-general" },
	{ id: "models", card: "system-page-models" },
	{ id: "aiTasks", card: "system-page-ai-tasks" },
	{ id: "integrations", card: "system-page-integrations" },
	{ id: "limits", card: "system-page-limits" },
	{ id: "skills", card: "system-page-skills" },
	{ id: "advanced", card: "system-page-advanced" },
	{ id: "memory", card: "system-page-memory" },
] as const;

async function openSystemScreen(page: Page) {
	await page.goto("/admin");
	await waitForHydration(page);
	await expect(page.getByTestId("admin-system-screen")).toBeVisible();
}

test.describe("Admin System screen", () => {
	test.beforeEach(async ({ page }) => {
		await signIn(page);
		await openSystemScreen(page);
	});

	test("opens every configuration page from the navigator", async ({
		page,
	}) => {
		for (const entry of PAGES) {
			await selectAdministrationSection(page, entry.id);
			await expect(page.getByTestId(entry.card)).toBeVisible();
		}

		// Nothing was touched, so nothing is pending.
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);
	});

	test("opens hash links and steps through selected panes with browser history", async ({
		page,
	}) => {
		await page.goto("/settings?section=tool-health");
		await waitForHydration(page);
		const diagnostics = page.getByTestId("admin-section-diagnostics");
		await expect(page).toHaveURL(/\/admin#diagnostics$/);
		await expect(diagnostics).toHaveAttribute("aria-current", "true");
		await expect(page.getByTestId("tool-health-section")).toBeVisible();

		await diagnostics.focus();
		await page.keyboard.press("Home");
		const general = page.getByTestId("admin-section-general");
		await expect(general).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/\/admin#general$/);
		await expect(page.getByTestId("system-page-general")).toBeVisible();
		await page.goBack();
		await expect(diagnostics).toHaveAttribute("aria-current", "true");
		await expect(
			page.getByRole("link", { name: "Settings", exact: true }),
		).toBeVisible();
	});

	test("closes the narrow Administration index with Escape and returns focus", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const trigger = page
			.getByTestId("admin-scroller")
			.locator("nav[data-mode=switch]")
			.getByRole("button");
		await trigger.click();
		await expect(page.getByRole("dialog", { name: "Sections" })).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("dialog", { name: "Sections" })).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	test("shows the Advanced page's groups, defaults and effect badges", async ({
		page,
	}) => {
		await selectAdministrationSection(page, "advanced");
		await expect(page.getByTestId("advanced-group-limits")).toBeVisible();
		await expect(page.getByTestId("advanced-group-atlas")).toBeVisible();
		await expect(page.getByTestId("advanced-group-debug")).toBeVisible();

		const row = page.getByTestId("advanced-row-FILE_PRODUCTION_MAX_OUTPUTS");
		await expect(row).toBeVisible();
		await expect(row.getByText("live")).toBeVisible();

		// The keys that stay environment-only are named, not hidden.
		await expect(page.getByTestId("advanced-env-only")).toContainText(
			"SESSION_SECRET",
		);
	});

	test("saves the provider's Keeps no data declaration", async ({ page }) => {
		const fake = createOpenAICompatibleProviderHarness();
		let providerId: string | undefined;
		await fake.start();
		try {
			const created = await page.request.post("/api/admin/providers", {
				data: {
					name: `h2_local_${randomUUID()}`,
					displayName: "Privacy declaration fixture",
					baseUrl: fake.baseURL,
					apiKey: AI_SMOKE_API_KEY,
				},
			});
			expect(created.ok()).toBe(true);
			const { provider } = (await created.json()) as {
				provider: { id: string; keepsNoData: boolean };
			};
			providerId = provider.id;
			expect(provider.keepsNoData).toBe(false);

			await openSystemScreen(page);
			await selectAdministrationSection(page, "models");
			await page.getByTestId(`provider-menu-${providerId}`).click();
			await page.getByRole("menuitem", { name: "Edit provider" }).click();
			const field = page.getByRole("switch", { name: "Keeps no data" });
			await expect(field).toHaveAttribute("aria-checked", "false");
			await field.click();
			await page.getByRole("button", { name: "Save provider" }).click();
			await expect(field).toBeHidden();

			const loaded = await page.request.get("/api/admin/providers");
			expect(loaded.ok()).toBe(true);
			expect((await loaded.json()).providers).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ id: providerId, keepsNoData: true }),
				]),
			);
		} finally {
			await fake.stop();
			if (providerId) {
				const deleted = await page.request.delete(
					`/api/admin/providers/${providerId}`,
				);
				expect(deleted.ok()).toBe(true);
			}
		}
	});

	test("refuses a cloud title model and keeps the edit pending", async ({
		page,
	}) => {
		const fake = createOpenAICompatibleProviderHarness();
		let providerId: string | undefined;
		await fake.start();
		try {
			const created = await page.request.post("/api/admin/providers", {
				data: {
					name: `h1_cloud_${randomUUID()}`,
					displayName: "Synthetic cloud provider",
					baseUrl: fake.baseURL,
					apiKey: AI_SMOKE_API_KEY,
				},
			});
			expect(created.ok()).toBe(true);
			const { provider } = (await created.json()) as {
				provider: { id: string };
			};
			providerId = provider.id;
			const createdModels = await page.request.post(
				`/api/admin/providers/${providerId}/models/batch`,
				{
					data: {
						models: [
							{ name: AI_SMOKE_MODEL_ID, displayName: "Synthetic cloud model" },
						],
					},
				},
			);
			expect(createdModels.ok()).toBe(true);
			// Creation checks the local fake. Updating its address makes the stored
			// provider cloud-classified without contacting an outside service.
			const edited = await page.request.put(
				`/api/admin/providers/${providerId}`,
				{
					data: { baseUrl: "https://cloud.example.invalid/v1" },
				},
			);
			expect(edited.ok()).toBe(true);

			await openSystemScreen(page);
			await selectAdministrationSection(page, "aiTasks");
			const field = page.getByRole("combobox", {
				name: /^Title Generator Model/,
			});
			const previous = await field.inputValue();
			await field.selectOption(`provider:${providerId}`);
			await page.getByTestId("system-save").click();

			const bar = page.getByTestId("system-save-bar");
			const reason = "Choose an AlfyAI model for background processing.";
			await expect(bar.getByRole("alert")).toHaveText(reason);
			const inline = page
				.locator('[data-config-key="TITLE_GEN_MODEL"]')
				.getByRole("alert");
			await expect(inline).toHaveText(reason);
			await expect(bar).toHaveAttribute("data-pending", "1");
			await expect(field).toHaveValue(`provider:${providerId}`);
			await expect(page.getByTestId("system-save")).toBeEnabled();
			await bar.getByRole("button", { name: "Discard", exact: true }).click();
			await expect(field).toHaveValue(previous);
			await expect(inline).toHaveCount(0);
		} finally {
			await fake.stop();
			if (providerId) {
				const deleted = await page.request.delete(
					`/api/admin/providers/${providerId}`,
				);
				expect(deleted.ok()).toBe(true);
			}
		}
	});

	test("filters the Advanced page down to one group", async ({ page }) => {
		await selectAdministrationSection(page, "advanced");
		await page.getByTestId("advanced-filter").fill("TEI_");

		await expect(page.getByTestId("advanced-group-embeddings")).toBeVisible();
		await expect(page.getByTestId("advanced-group-limits")).toHaveCount(0);
	});

	test("opens all three read-only Diagnostics surfaces", async ({ page }) => {
		await selectAdministrationSection(page, "diagnostics");
		await expect(page.getByTestId("tool-health-section")).toBeVisible();
		await expect(page.getByTestId("tool-health-table")).toBeVisible();

		await page.getByRole("tab", { name: "Effective configuration" }).click();
		await expect(page.getByTestId("effective-config-table")).toBeVisible();

		await page.getByRole("tab", { name: "Routing coverage" }).click();
		await expect(page.getByTestId("routing-regions-section")).toBeVisible();
	});

	test("counts a pending edit, names its page, and discards it", async ({
		page,
	}) => {
		await selectAdministrationSection(page, "limits");
		const field = page.locator("#MAX_MESSAGE_LENGTH");
		const original = await field.inputValue();
		await field.fill("31000");

		const bar = page.getByTestId("system-save-bar");
		await expect(bar).toHaveAttribute("data-pending", "1");
		await expect(bar).toContainText("Unsaved changes");
		await expect(page.getByTestId("admin-section-limits")).toContainText("1");

		await page.getByRole("button", { name: "Discard" }).click();
		await expect(bar).toHaveCount(0);
		await expect(field).toHaveValue(original);
	});

	test("keeps a pending edit through a trip to another sub-tab", async ({
		page,
	}) => {
		// Opening Users hides the System pane. Its draft stays pending when the
		// admin returns to the edited section.
		await selectAdministrationSection(page, "limits");
		const field = page.locator("#MAX_MESSAGE_LENGTH");
		const original = await field.inputValue();
		await field.fill("31234");

		const bar = page.getByTestId("system-save-bar");
		await expect(bar).toHaveAttribute("data-pending", "1");

		await selectAdministrationSection(page, "users");
		await expect(page.getByTestId("admin-system-screen")).toBeHidden();
		await selectAdministrationSection(page, "limits");
		await expect(page.getByTestId("admin-system-screen")).toBeVisible();

		await expect(bar).toHaveAttribute("data-pending", "1");
		await expect(page.getByTestId("system-save")).toBeEnabled();

		await selectAdministrationSection(page, "limits");
		await expect(page.locator("#MAX_MESSAGE_LENGTH")).toHaveValue("31234");

		await page.getByRole("button", { name: "Discard" }).click();
		await expect(bar).toHaveCount(0);
		await expect(page.locator("#MAX_MESSAGE_LENGTH")).toHaveValue(original);
	});

	test("finds a setting from the screen-wide search", async ({ page }) => {
		const search = page.getByTestId("system-search");
		const clear = page.getByRole("button", {
			name: "Clear search",
			exact: true,
		});
		await search.fill("summarizer");
		await expect(search).toHaveAttribute("aria-expanded", "true");
		await page.keyboard.press("Tab");
		await expect(clear).toBeFocused();
		await expect(search).toHaveAttribute("aria-expanded", "false");
		await page.keyboard.press("Space");
		await expect(search).toBeFocused();
		await expect(search).toBeEmpty();

		await search.fill("summarizer");
		await page.getByRole("option").first().click();

		await expect(page.getByTestId("system-page-ai-tasks")).toBeVisible();
		await expect(page.locator("#CONTEXT_SUMMARIZER_MODEL")).toBeVisible();
	});

	test("edits the Parallel free allowance under the Parallel API key", async ({
		page,
	}) => {
		await selectAdministrationSection(page, "integrations");

		// The pane reads its config asynchronously, so nothing here is on screen
		// until that lands — and a field read before then is empty, not wrong.
		const row = page.locator('[data-config-key="PARALLEL_FREE_MONTHLY_USD"]');
		await expect(row).toBeVisible();

		// It is a billing setting for the same integration, so it reads in the
		// Web research group, directly under the key that enables Parallel.
		const keys = await page
			.locator("[data-config-key]")
			.evaluateAll((elements) =>
				elements.map((element) => element.getAttribute("data-config-key")),
			);
		expect(keys[keys.indexOf("PARALLEL_FREE_MONTHLY_USD") - 1]).toBe(
			"PARALLEL_API_KEY",
		);

		const field = page.locator("#PARALLEL_FREE_MONTHLY_USD");
		await expect(row.locator(".sys-unit")).toHaveText("$");
		await expect(field).toHaveValue(/\d/);
		const original = await field.inputValue();
		expect(original).toBe("5.00");

		await field.fill("0");
		await page.getByTestId("system-save").click();
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);

		// The allowance is a stored override, so it has to survive a reload.
		await page.reload();
		await openSystemScreen(page);
		await selectAdministrationSection(page, "integrations");
		await expect(page.locator("#PARALLEL_FREE_MONTHLY_USD")).toHaveValue(
			"0.00",
		);

		// Put the default back, so the run leaves no billing override behind.
		// A reset writes an empty override, which shows as an empty field until
		// the reload reads the environment default back in.
		await page
			.locator('[data-config-key="PARALLEL_FREE_MONTHLY_USD"]')
			.getByRole("button", { name: /reset/i })
			.click();
		await page.getByTestId("system-save").click();
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);

		await page.reload();
		await openSystemScreen(page);
		await selectAdministrationSection(page, "integrations");
		await expect(page.locator("#PARALLEL_FREE_MONTHLY_USD")).toHaveValue(
			original,
		);
	});

	// A saved whole-dollar allowance reads as "$ 5.00", but the field is still
	// one an admin types a number into, and the number typed has to be the
	// number stored. Real keystrokes, not `fill`: what this pins is the field's
	// treatment of each character as it arrives.
	test("types a fractional allowance without rewriting the digits", async ({
		page,
	}) => {
		await selectAdministrationSection(page, "integrations");
		const field = page.locator("#PARALLEL_FREE_MONTHLY_USD");
		await expect(field).toHaveValue(/\d/);

		await field.selectText();
		await page.keyboard.type("2.5");
		await expect(field).toHaveValue("2.5");

		// The typed number is the one the server ends up applying, and once it
		// is saved (not a draft) the money formatter takes over again.
		await page.getByTestId("system-save").click();
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);
		await page.reload();
		await openSystemScreen(page);
		await selectAdministrationSection(page, "integrations");
		await expect(page.locator("#PARALLEL_FREE_MONTHLY_USD")).toHaveValue(
			"2.50",
		);

		// Put the default back, so the run leaves no billing override behind.
		await page
			.locator('[data-config-key="PARALLEL_FREE_MONTHLY_USD"]')
			.getByRole("button", { name: /reset/i })
			.click();
		await page.getByTestId("system-save").click();
		await expect(page.getByTestId("system-save-bar")).toHaveCount(0);
	});
});

// Keep the real analytics response shape and supply a fixed allowance scenario.
const ALLOWANCE_PARALLEL = {
	monthly: [{ month: "2026-06", turboCalls: 70, extractCalls: 50, costUsd: 0 }],
	totalTurboCalls: 70,
	totalExtractCalls: 50,
	totalCostUsd: 0,
	allowance: {
		allowanceMicros: 5_000_000,
		monthListMicros: 120_000,
		monthBilledMicros: 0,
		month: "2026-06",
	},
	monthRows: [
		{
			month: "2026-06",
			calls: 120,
			listMicros: 120_000,
			freeMicros: 120_000,
			billedMicros: 0,
		},
	],
};

test.describe("Admin Parallel allowance meter", () => {
	test.beforeEach(async ({ page }) => {
		await signIn(page);
		// Read the base payload once. The initial and weekly reads from the pane
		// can then finish locally, even when the browser closes after the assertions.
		const response = await page.request.get("/api/analytics");
		expect(response.ok()).toBe(true);
		const body =
			(await response.json()) as import("../../src/lib/client/api/settings").AnalyticsResponse;
		expect(body.system).toBeDefined();
		await page.route("**/api/analytics*", (route) =>
			route.fulfill({
				json: {
					...body,
					system: {
						...body.system,
						parallel: ALLOWANCE_PARALLEL,
						history: {
							cost: body.system?.history?.cost ?? [],
							parallel: ALLOWANCE_PARALLEL,
						},
					},
				},
			}),
		);
		await openSystemScreen(page);
	});

	test("shows the allowance meter, the counted-cost tile and the month columns", async ({
		page,
	}) => {
		await selectAdministrationSection(page, "parallel");

		// The meter reads the month's list price against the allowance, and
		// names what users were charged beside it.
		const meter = page.getByTestId("parallel-allowance-meter");
		await expect(meter).toBeVisible();
		await expect(meter.getByText("$0.12", { exact: true })).toBeVisible();
		await expect(meter).toContainText("of $5.00 free allowance used");
		await expect(meter).toContainText("users are charged $0.00");

		await expect(page.getByText("Counted as cost")).toBeVisible();

		const table = page.getByRole("table", { name: "Monthly breakdown" });
		await expect(
			table.getByRole("columnheader", { name: "Free usage" }),
		).toBeVisible();
		await expect(
			table.getByRole("columnheader", { name: "Counted cost" }),
		).toBeVisible();
		// The month the allowance covers is drawn, so the columns are not just
		// headers: 120 calls, 120 free, none counted as cost.
		await expect(table.getByRole("row").nth(1)).toContainText("120");
	});
});

test("monthly picture searches, load reports and shared costs reach the admin in English and Hungarian", async ({
	page,
}) => {
	const { sqlite } = await import("../../src/lib/server/db");
	const admin = sqlite
		.prepare("SELECT id, ui_language AS language FROM users WHERE email=?")
		.get(process.env.E2E_EMAIL ?? "admin@local") as {
		id: string;
		language: string;
	};
	const chat = crypto.randomUUID();
	const reply = crypto.randomUUID();
	const month = new Date().toISOString().slice(0, 7);
	const attempts = [
		crypto.randomUUID(),
		crypto.randomUUID(),
		crypto.randomUUID(),
	];
	await signIn(page);
	const response = await page.evaluate(async () => {
		const snapshot = await fetch("/api/analytics");
		if (!snapshot.ok) throw new Error(`Analytics returned ${snapshot.status}`);
		return (await snapshot.json()) as import("../../src/lib/client/api/settings").AnalyticsResponse;
	});
	const before = response.system?.parallel?.pictureMonths?.find(
		(row) => row.month === month,
	);
	if (!before) throw new Error("Missing monthly admin picture analytics");
	try {
		sqlite.transaction(() => {
			sqlite
				.prepare("INSERT INTO conversations(id,user_id,title) VALUES(?,?,?)")
				.run(chat, admin.id, "Image analytics test");
			sqlite
				.prepare(
					"INSERT INTO messages(id,conversation_id,role,content) VALUES(?,?,'assistant','Picture reply')",
				)
				.run(reply, chat);
			const turn = sqlite.prepare(
				"INSERT INTO normal_chat_turns(segment_id,turn_id,conversation_id,owner_id) VALUES(?,?,?,?)",
			);
			for (const id of attempts.slice(0, 2)) turn.run(id, id, chat, admin.id);
			const search = sqlite.prepare(
				"INSERT INTO image_search_attempts(id,conversation_id,turn_id,is_extra,status,candidate_count) VALUES(?,?,?,?,'done',?)",
			);
			const usage = sqlite.prepare(
				"INSERT INTO usage_events(id,user_id,conversation_id,message_id,model_id,billing_month,parallel_image_extra) VALUES(?,?,?,?,'parallel:images-fast',?,?)",
			);
			for (const [index, id] of attempts.entries()) {
				const extra = Number(index === 2);
				search.run(id, chat, attempts[extra ? 0 : index], extra, index + 1);
				usage.run(id, admin.id, chat, `parallel:${id}`, month, extra);
			}
			const picture = sqlite.prepare(
				"INSERT INTO image_search_displays(message_id,image_key,month,outcome) VALUES(?,?,?,?)",
			);
			for (const outcome of ["loaded", "failed", null])
				picture.run(reply, crypto.randomUUID(), month, outcome);
		})();
		await page.setViewportSize({ width: 390, height: 844 });
		for (const language of ["en", "hu"] as const) {
			sqlite
				.prepare("UPDATE users SET ui_language=? WHERE id=?")
				.run(language, admin.id);
			const hu = language === "hu";
			await openSystemScreen(page);
			const heading = page.getByRole("heading", {
				name: hu ? "Adminisztráció" : "Administration",
				exact: true,
			});
			const headingLeft = await heading.evaluate(
				(element) => element.getBoundingClientRect().left,
			);
			expect(headingLeft).toBeGreaterThan(0);

			for (const [section, label] of [
				["tools", hu ? "Eszközök és késleltetés" : "Tools & latency"],
				["by-user", hu ? "Felhasználónként" : "By user"],
				["parallel", "Parallel API"],
			]) {
				await selectAdministrationSection(page, section);
				const trigger = page
					.getByTestId("admin-scroller")
					.locator("nav[data-mode=switch]")
					.getByRole("button");
				await expect(trigger).toHaveText(label);
				expect(
					await trigger.evaluate(
						(button) => button.scrollWidth <= button.clientWidth,
					),
				).toBe(true);
				expect(
					await heading.evaluate(
						(element) => element.getBoundingClientRect().left,
					),
				).toBe(headingLeft);
			}
			const panel = page.getByTestId("picture-search-analytics");
			for (const [label, value] of [
				[hu ? "Keresési kísérletek" : "Search attempts", before.attempts + 3],
				[
					hu
						? "További keresések ugyanabban a fordulóban"
						: "Additional searches in the same turn",
					before.extraAttempts + 1,
				],
				[hu ? "Válaszokba illesztve" : "Included in replies", before.shown + 3],
				[
					hu ? "Böngészőben betöltve" : "Loaded in a browser",
					before.loaded + 1,
				],
				[hu ? "Sikertelen betöltés" : "Failed to load", before.loadFailed + 1],
				[
					hu ? "Nincs betöltési adat" : "No load report",
					before.shown - before.loaded - before.loadFailed + 1,
				],
			] as const) {
				await expect(
					panel
						.getByText(label, { exact: true })
						.locator("xpath=following-sibling::dd[1]"),
				).toHaveText(value.toLocaleString(hu ? "hu-HU" : "en-GB"));
			}
			const money = new Intl.NumberFormat(hu ? "hu-HU" : "en-GB", {
				style: "currency",
				currency: "USD",
				currencyDisplay: "narrowSymbol",
				minimumFractionDigits: 2,
				maximumFractionDigits: 6,
			});
			const extra = panel.getByRole("row").filter({
				has: page.getByRole("rowheader", {
					name: hu ? "Ebből további keresések" : "Additional searches",
					exact: true,
				}),
			});
			await expect(extra.getByRole("cell").first()).toHaveText(
				money.format((before.extraListMicros + 1000) / 1_000_000),
			);
		}
	} finally {
		sqlite.transaction(() => {
			sqlite
				.prepare("UPDATE users SET ui_language=? WHERE id=?")
				.run(admin.language, admin.id);
			sqlite
				.prepare("DELETE FROM usage_events WHERE conversation_id=?")
				.run(chat);
			sqlite.prepare("DELETE FROM conversations WHERE id=?").run(chat);
		})();
	}
});
