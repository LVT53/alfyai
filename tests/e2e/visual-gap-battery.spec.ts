import { type BrowserContext, expect, test } from "@playwright/test";
import { createFakeComfyUi } from "../../src/lib/server/services/images/comfyui/testing/fake-comfyui";
import * as chatFixtures from "../fixtures/ai/chat-turn-scenarios";
import * as cardFixtures from "../fixtures/ai/late-card-scenario";
import * as pictureFixtures from "../fixtures/ai/late-picture-scenario";
import * as baseFixtures from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import {
	createTemporaryFakeProviderModel,
	deleteTemporaryProvider,
} from "./artifact-live-edit.helpers";
import { e2eBaseUrl, e2eSlot } from "./e2e-env";
import { login, waitForMotionToSettle } from "./helpers";
import { cells, checkState } from "./visual-battery/check";
import { makeHelpers } from "./visual-battery/gap-helpers.mjs";
import { STATES } from "./visual-battery/gap-states.mjs";
import { strings } from "./visual-battery/language-pairs";
import { attachBattery } from "./visual-battery/probes.mjs";
import { fixturePassword, seedGapCell } from "./visual-battery/seed";

test.describe.configure({ mode: "parallel" });
const fixtures = {
	...baseFixtures,
	...chatFixtures,
	...pictureFixtures,
	...cardFixtures,
};
for (const c of cells) {
	const cell = {
		...c,
		lang: c.language,
		key: `${c.width}-${c.language}-${c.theme}`,
		mobile: c.width < 640,
	};
	const suffix = `${c.width}-${c.theme}-${c.language}`;
	const eligible = Object.entries(STATES).filter(
		([_, s]) =>
			(!s.only || (s.only === "phone") === cell.mobile) &&
			(!s.cells || s.cells.some((key) => cell.key.startsWith(key))),
	);
	const twoStep = new Set([
		"set-twostep-code",
		"set-backup-codes",
		"set-twostep-newcodes",
		"set-twostep-disable",
		"adm-user-reset",
	]);
	const groups: [string, typeof eligible][] = [];
	for (const [id, state] of eligible) {
		const group = twoStep.has(id) ? "two-step" : id.split("-")[0];
		let last = groups.findLast(([name]) => name.startsWith(`${group}/`));
		// Real chat turns can include a tool job, a held stream or a rendered map.
		const statesPerTest = group === "chat" ? 3 : 7;
		if (!last || last[1].length >= statesPerTest) {
			last = [`${group}/${groups.length + 1}`, []];
			groups.push(last);
		}
		last[1].push([id, state]);
	}
	for (const [name, states] of groups)
		test(`gap battery ${suffix} ${name}`, async ({ browser, page }) => {
			const base = e2eBaseUrl(e2eSlot());
			const seed = await seedGapCell(cell);
			const provider = createOpenAICompatibleProviderHarness();
			await provider.start();
			const comfy = await createFakeComfyUi();
			const contexts = new Map<string, BrowserContext>();
			let model:
				| Awaited<ReturnType<typeof createTemporaryFakeProviderModel>>
				| undefined;
			try {
				await login(page);
				model = await createTemporaryFakeProviderModel(page, provider.baseURL);
				const contextFor = async (role: string) => {
					const existing = contexts.get(role);
					if (existing) return existing;
					const context = await browser.newContext({
						baseURL: base,
						viewport: { width: c.width, height: c.height },
						colorScheme: c.theme,
						locale: c.language,
						reducedMotion: "reduce",
						hasTouch: cell.mobile,
						isMobile: cell.mobile,
					});
					contexts.set(role, context);
					await context.addCookies([
						{ name: "alfyai-ui-language", value: c.language, url: base },
					]);
					if (role !== "anon") {
						const user = seed[role === "out" ? "empty" : role];
						expect(
							(
								await context.request.post("/api/auth/login", {
									data: { email: user.email, password: fixturePassword },
								})
							).ok(),
						).toBe(true);
						expect(
							(
								await context.request.patch("/api/settings/preferences", {
									data: {
										uiLanguage: c.language,
										theme: c.theme,
										preferredModel: model.selectedModel,
									},
								})
							).ok(),
						).toBe(true);
					}
					return context;
				};
				for (const [stateId, def] of states)
					await test.step(stateId, async () => {
						const role = def.as ?? "full";
						const context = await contextFor(role);
						const target = await context.newPage();
						await attachBattery(target);
						let measured = 0;
						const shot = async (tag = "") => {
							await target.evaluate(() => document.fonts.ready);
							await waitForMotionToSettle(target);
							await checkState(
								target,
								tag ? `${stateId}~${tag}` : stateId,
								suffix,
							);
							measured++;
						};
						try {
							const h = makeHelpers({
								page: target,
								context,
								base,
								provider,
								comfyUrl: comfy.baseUrl,
								password: fixturePassword,
								strings,
								seedCell: seed,
								role,
								shot,
								fixtures,
								contextFor,
								cell,
							});
							const result = await def.run(h);
							if (result !== "done") await shot();
							expect(measured).toBeGreaterThan(0);
						} finally {
							await target.close();
						}
					});
			} finally {
				for (const context of contexts.values()) await context.close();
				if (model) await deleteTemporaryProvider(page, model.providerId);
				await comfy.close();
				await provider.stop();
			}
		});
}
