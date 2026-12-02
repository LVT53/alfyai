import { expect, test } from "@playwright/test";
import { seedConversationWithContext } from "./context-ring-helpers";
import { login, waitForHydration, waitForMotionToSettle } from "./helpers";

for (const width of [1440, 390, 320]) {
	test(`Room used stays inside a ${width}px viewport`, async ({ page }) => {
		const height = width === 320 ? 640 : 844;
		await page.setViewportSize({ width, height });
		const id = `e2e-room-placement-${width}`;
		await seedConversationWithContext(id, "Room used placement", {
			percent: 92,
		});
		await login(page);
		await page.goto(`/chat/${id}`);
		await waitForHydration(page);
		const ring = page.getByTestId("context-usage-ring");
		await ring.click();
		const panel = page
			.locator(".popover--card")
			.filter({ has: page.getByTestId("context-usage-popover") });
		await expect(panel).toBeVisible();
		await waitForMotionToSettle(page);
		const box = await panel.boundingBox();
		expect(box).toBeTruthy();
		if (!box) return;
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.y).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
		expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
		if (width < 700) {
			await expect(
				page.getByRole("dialog", { name: "Room used" }),
			).toHaveAttribute("aria-modal", "true");
			expect(box.y + box.height).toBeCloseTo(height, 0);
		} else {
			const anchor = await ring.boundingBox();
			expect(box.y + box.height).toBeLessThanOrEqual(anchor?.y ?? 0);
		}
		await page.keyboard.press("Escape");
		await expect(panel).toBeHidden();
		await expect(ring).toBeFocused();
	});
}
