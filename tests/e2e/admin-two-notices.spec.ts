// An administrator can have both notices in a chat: tool health and Memory. Where
// there is room they stand one below the other, and never share a row with less
// than their own width. On a phone the two would take the whole thread, so Memory's
// comes when the first is dismissed.
import { expect, type Page, test } from "@playwright/test";
import { createTourUser } from "./artifact-tours-helpers";
import {
	createEmptyConversation,
	login,
	waitForHydration,
	waitForStableBoundingBox,
} from "./helpers";
import { plantMemoryAccount, removeMemoryAccounts } from "./memory-helpers";

const made: string[] = [];
test.afterEach(() => removeMemoryAccounts(made.splice(0)));

async function openChatWithBothNotices(page: Page) {
	made.push(plantMemoryAccount("Waiting Reader", ["waiting"]).userId);
	await page.route("**/api/system/capabilities", async (route) => {
		const answer = await route.fetch();
		const json = await answer.json();
		await route.fulfill({
			json: {
				...json,
				degraded: [{ tool: "produce_file", reason: "unavailable" }],
			},
		});
	});
	const admin = await createTourUser("en", "admin");
	made.push(admin.id);
	await login(page, admin.email, admin.password);
	const chat = await createEmptyConversation(page, "Two notices");
	const memoryKnown = page.waitForResponse((response) =>
		response.url().includes("/api/admin/memory-health?summary=1"),
	);
	await page.goto(`/chat/${chat}`);
	await waitForHydration(page);
	expect((await memoryKnown).ok()).toBe(true);
	await expect(page.getByTestId("degraded-capabilities-banner")).toBeVisible();
}
for (const [width, height] of [
	[800, 900],
	[1440, 900],
])
	test(`two notices in a chat stand one below the other at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await openChatWithBothNotices(page);
		await expect(page.getByTestId("memory-attention-band")).toBeVisible();
		const boxOf = async (testId: string) => {
			await waitForStableBoundingBox(page.getByTestId(testId));
			const box = await page.getByTestId(testId).boundingBox();
			if (!box) throw new Error(`${testId} is not on the page`);
			return box;
		};
		const tools = await boxOf("degraded-capabilities-banner");
		const memory = await boxOf("memory-attention-band");
		expect(memory.y).toBeGreaterThanOrEqual(tools.y + tools.height);
		for (const { width: own } of [tools, memory])
			expect(own).toBeGreaterThan(Math.min(width, 780) * 0.7);
	});

for (const [width, height] of [
	[390, 812],
	[390, 480],
	[844, 390],
])
	test(`a phone's chat shows one of two notices at a time at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await openChatWithBothNotices(page);
		const tools = page.getByTestId("degraded-capabilities-banner");
		const memory = page.getByTestId("memory-attention-band");
		await waitForStableBoundingBox(tools);
		await expect(memory).toHaveCount(0);
		await tools.getByRole("button", { name: "Dismiss" }).click();
		await expect(memory).toBeVisible();
		await expect(tools).toHaveCount(0);
	});
