import { randomBytes } from "node:crypto";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
	AI_SMOKE_API_KEY,
	AI_SMOKE_MODEL_ID,
	AI_SMOKE_STREAM_TEXT,
} from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import {
	type FakeHindsight,
	startFakeHindsight,
} from "../mocks/hindsight/fake-hindsight";
import {
	e2eBaseUrl,
	e2eDatabasePath,
	e2ePort,
	e2eServerMode,
	e2eSlot,
} from "./e2e-env";
import {
	isPortInUse,
	killServersOnExit,
	prepareFreshDatabase,
	type SlotServer,
	startSlotServer,
	stopSlotServers,
} from "./e2e-servers";
import {
	configureFakeNormalChatCapacity,
	loginThroughForm,
	sendMessage,
	waitForHydration,
} from "./helpers";

/**
 * Memory as a new installation has it: the app's own worker is on and nobody
 * prepares anything. The shared e2e servers keep that worker off, so this spec
 * starts a server and a database of its own, beside a fake Hindsight and the
 * fake chat model.
 */

const MEMBER = { email: "newcomer@local", password: "newcomer-password-1" };
const KAYAK = "I have a green kayak called Lili.";
const TEA = "I drink jasmine tea every morning.";

const provider = createOpenAICompatibleProviderHarness();
const started: SlotServer[] = [];
let hindsight: FakeHindsight;
let baseURL: string;
let admin: BrowserContext;

/** Past every worker's slot, and free. */
async function freeSlot(): Promise<number> {
	for (let slot = 40 + e2eSlot(); slot < 100; slot += 10)
		if (!(await isPortInUse(e2ePort(slot)))) return slot;
	throw new Error("no free port for this spec's own server");
}

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	await provider.start();
	// These two are remembered as they were said; nothing else is news.
	hindsight = await startFakeHindsight(
		(content) => [KAYAK, TEA].find((said) => content.includes(said)) ?? null,
	);
	const slot = await freeSlot();
	baseURL = e2eBaseUrl(slot);
	await prepareFreshDatabase(e2eDatabasePath(slot));
	killServersOnExit(started);
	started.push(
		await startSlotServer(slot, e2eServerMode(), {
			HINDSIGHT_URL: hindsight.url,
			HINDSIGHT_ALLOWED_URLS: hindsight.url,
			HINDSIGHT_TENANT_MASTER_KEYS: JSON.stringify({
				v1: randomBytes(32).toString("hex"),
			}),
			HINDSIGHT_TENANT_ACTIVE_KEY: "v1",
			HINDSIGHT_WORKER_ENABLED: "true",
		}),
	);
	admin = await browser.newContext({ baseURL });
	await loginThroughForm(await admin.newPage());
});

test.afterAll(async () => {
	await admin?.close();
	await stopSlotServers(started);
	await hindsight?.stop();
	await provider.stop();
});

async function fakeModel(page: Page): Promise<string> {
	const made = await page.request.post("/api/admin/providers", {
		data: {
			name: "fake_memory_chat",
			displayName: "Fake Memory Chat",
			baseUrl: provider.baseURL,
			apiKey: AI_SMOKE_API_KEY,
		},
	});
	expect(made.ok(), await made.text()).toBe(true);
	const { id } = (await made.json()).provider;
	const models = await page.request.post(
		`/api/admin/providers/${id}/models/batch`,
		{
			data: {
				models: [
					{
						name: AI_SMOKE_MODEL_ID,
						displayName: "Fake Chat Model",
						contextLength: 131_072,
						supportsChat: true,
						supportsTools: true,
					},
				],
			},
		},
	);
	expect(models.ok(), await models.text()).toBe(true);
	const selected = `provider:${id}:${(await models.json()).models[0].id}`;
	await configureFakeNormalChatCapacity(page, selected);
	return selected;
}

async function say(page: Page, text: string) {
	await page.goto("/");
	await waitForHydration(page);
	await sendMessage(page, text);
	await expect(page).toHaveURL(/\/chat\//, { timeout: 15_000 });
	await expect(page.getByTestId("assistant-message").first()).toContainText(
		AI_SMOKE_STREAM_TEXT,
		{ timeout: 30_000 },
	);
}

test("a new account learns from its first chat, and waits while it is paused", async ({
	browser,
}) => {
	test.setTimeout(150_000);
	const office = admin.pages()[0];
	const selected = await fakeModel(office);
	const created = await office.request.post("/api/admin/users", {
		data: { ...MEMBER, name: "New Comer" },
	});
	expect(created.status(), await created.text()).toBe(201);
	const userId = (await created.json()).user.id as string;

	const context = await browser.newContext({ baseURL });
	try {
		const page = await context.newPage();
		await loginThroughForm(page, MEMBER.email, MEMBER.password);
		const chosen = await page.request.patch("/api/settings/preferences", {
			data: { preferredModel: selected },
		});
		expect(chosen.ok(), await chosen.text()).toBe(true);
		await page.evaluate(
			(model) => localStorage.setItem("selectedModel", model),
			selected,
		);

		await say(page, KAYAK);
		const memory = page.getByTestId("memory-replacement");
		await page.goto("/knowledge?tab=memory");
		await expect(memory).toContainText(KAYAK, { timeout: 60_000 });
		expect(hindsight.retained()).toHaveLength(1);

		// Administration sees Hindsight answer, and the account up to date.
		await office.goto("/admin#memory");
		await expect(office.getByTestId("memory-hindsight-status")).toHaveText(
			"Working",
		);
		const row = office.locator(
			`[data-testid="memory-account-row"][data-user-id="${userId}"]`,
		);
		await expect(row.getByTestId("memory-account-state")).toHaveText(
			"Up to date",
		);
		await expect(office.getByTestId("memory-accounts-attention")).toHaveCount(
			0,
		);

		// Paused, the next chat waits and what is known stays; resumed, it is learned.
		const act = async (action: "pause" | "resume") => {
			const response = await office.request.post(
				`/api/admin/memory-health/${userId}/actions`,
				{ data: { action } },
			);
			expect(response.status(), await response.text()).toBe(200);
		};
		await act("pause");
		await say(page, TEA);
		await expect
			.poll(async () => {
				const response = await office.request.get(
					`/api/admin/memory-health/${userId}`,
				);
				const { account } = await response.json();
				return [account.state, account.counts.waiting];
			})
			.toEqual(["paused", 1]);
		await page.goto("/knowledge?tab=memory");
		await page.locator('[data-memory-subject="other"]').click();
		await expect(page.getByTestId("memory-subject-pane")).toContainText(KAYAK);
		expect(hindsight.retained()).toHaveLength(1);
		await act("resume");
		await expect(memory).toContainText(TEA, { timeout: 60_000 });
		await expect(memory).toContainText(KAYAK);
		expect(hindsight.retained()).toHaveLength(2);
	} finally {
		await context.close();
	}
});
