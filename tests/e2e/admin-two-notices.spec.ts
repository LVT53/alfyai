// An administrator can have both notices in a chat: tool health and Memory. They
// stand one below the other on every window, and never share a row with less than
// their own width.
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
	await page.goto(`/chat/${chat}`);
	await waitForHydration(page);
	await expect(page.getByTestId("memory-attention-band")).toBeVisible();
	await expect(page.getByTestId("degraded-capabilities-banner")).toBeVisible();
}
for (const [width, height] of [
	[390, 812],
	[390, 480],
	[800, 900],
	[1440, 900],
])
	test(`two notices in a chat stand one below the other at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await openChatWithBothNotices(page);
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
