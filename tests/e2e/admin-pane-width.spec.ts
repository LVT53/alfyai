import { expect, test } from "@playwright/test";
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
			const row = input.closest("tr")!;
			const box = input.getBoundingClientRect();
			const label = row.cells[0].getBoundingClientRect();
			const wrap = row.closest(".table-wrap")!.getBoundingClientRect();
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
			expect((await editor.boundingBox())!.width).toBeGreaterThan(300);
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
