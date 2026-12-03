import { expect, type Locator, test } from "@playwright/test";
import { AI_SMOKE_API_KEY } from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import { createTourUser } from "./artifact-tours-helpers";
import { login, selectAdministrationSection } from "./helpers";

for (const width of [320, 390, 1024]) {
	test(`Hungarian Administration fits the available pane at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.addInitScript(() => {
			localStorage.setItem("sidebarOpen", "true");
			localStorage.setItem("sidebarCollapsed", "false");
			localStorage.setItem("sidebarWidth", "320");
		});
		const admin = await createTourUser("hu", "admin");
		await login(page, admin.email, admin.password);
		await page.goto("/admin#advanced");
		const field = page
			.locator("tr[data-config-key] input:not([type=hidden]):visible")
			.first();
		await expect(field).toBeVisible();
		const room = await field.evaluate((input) => {
			const row = input.closest("tr");
			if (!row) throw new Error("Missing setting row");
			const box = input.getBoundingClientRect();
			const label = row.cells[0].getBoundingClientRect();
			const wrap = row.closest(".table-wrap")?.getBoundingClientRect();
			if (!wrap) throw new Error("Missing table container");
			return {
				below: box.top >= label.bottom,
				usable: box.width > wrap.width * 0.65,
				fits: box.right <= wrap.right + 1,
			};
		});
		expect(room).toEqual({ below: true, usable: true, fits: true });
		if (width === 1024) {
			await selectAdministrationSection(page, "campaigns");
			const editor = page.locator(".area-editor");
			await expect(editor).toBeVisible();
			expect((await editor.boundingBox())?.width).toBeGreaterThan(300);
			for (const section of ["integrations", "limits", "models", "skills"]) {
				await selectAdministrationSection(page, section);
				const body = page.locator(".section-body");
				expect(
					await body.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
				).toBe(true);
			}
		}
	});
}

/** Text can wrap between words. Every word must remain whole and within its column. */
async function expectReadable(label: Locator) {
	await expect(label).toBeVisible();
	const clipped = await label.evaluate((el) => {
		const column = el.parentElement?.getBoundingClientRect();
		if (!column) throw new Error("Missing label column");
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		const broken: string[] = [];
		while (walker.nextNode()) {
			const node = walker.currentNode;
			for (const match of (node.textContent ?? "").matchAll(/\S+/g)) {
				const range = document.createRange();
				range.setStart(node, match.index);
				range.setEnd(node, match.index + match[0].length);
				const rects = Array.from(range.getClientRects());
				if (
					rects.length !== 1 ||
					rects[0].right > column.right + 1 ||
					rects[0].left < column.left - 1
				)
					broken.push(match[0]);
			}
		}
		return broken;
	});
	expect(clipped).toEqual([]);
}

for (const [width, sidebar, zoom] of [
	[1024, 240, 1],
	[1024, 480, 1],
	[1440, 240, 2],
]) {
	test(`Model keys, campaign words and skill names fit with a ${sidebar}px sidebar at ${width}px and ${zoom}x zoom`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await page.addInitScript((w) => {
			localStorage.setItem("sidebarOpen", "true");
			localStorage.setItem("sidebarCollapsed", "false");
			localStorage.setItem("sidebarWidth", String(w));
		}, sidebar);
		const admin = await createTourUser("hu", "admin");
		await login(page, admin.email, admin.password);
		const fake = createOpenAICompatibleProviderHarness();
		await fake.start();
		const setup = await page.request.post("/api/admin/providers", {
			data: {
				name: `layout-${admin.id}`,
				displayName: "Próba",
				baseUrl: fake.baseURL,
				apiKey: AI_SMOKE_API_KEY,
			},
		});
		expect(setup.ok()).toBe(true);
		const { provider } = await setup.json();
		const skillName = "Utazási terv közös családi kiránduláshoz";
		await page.route("**/api/admin/skills", (route) =>
			route.fulfill({
				json: {
					skills: [
						{
							id: "layout-skill",
							displayName: skillName,
							description: "Próba",
							enabled: true,
							published: true,
						},
					],
				},
			}),
		);
		await page.route("**/api/admin/campaigns", (route) =>
			route.fulfill({ json: { campaigns: [] } }),
		);
		try {
			const seeded = await page.request.post(
				`/api/admin/providers/${provider.id}/models/batch`,
				{
					data: {
						models: [
							{
								name: "model1",
								displayName: "Próbamodell",
								contextLength: 8192,
								supportsChat: true,
							},
						],
					},
				},
			);
			expect(seeded.ok()).toBe(true);
			const { models } = await seeded.json();
			await page.goto("/admin#models");
			await page.evaluate((z) => {
				document.documentElement.style.zoom = String(z);
			}, zoom);
			await page.getByTestId(`provider-models-${provider.id}`).click();
			await expectReadable(
				page.getByTestId(`model-row-${models[0].id}`).locator(".setting-key"),
			);
			await selectAdministrationSection(page, "skills");
			await expectReadable(page.getByText(skillName, { exact: true }));
			await selectAdministrationSection(page, "campaigns");
			await expectReadable(page.locator(".area-editor .empty-title"));
		} finally {
			await page.request.delete(`/api/admin/providers/${provider.id}`);
			await fake.stop();
		}
	});
}
