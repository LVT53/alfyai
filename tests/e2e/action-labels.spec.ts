import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	providerModels,
	providers,
	users,
} from "../../src/lib/server/db/schema";
import { createTourUser } from "./artifact-tours-helpers";
import { expectSingleLineButtons } from "./button-label-lines";
import { createEmptyConversation, login } from "./helpers";

const providerId = randomUUID();
const modelRowId = randomUUID();
test.beforeAll(async () => {
	await db.insert(providers).values({
		id: providerId,
		name: `consent-${providerId}`,
		displayName: "Example",
		baseUrl: "https://example.invalid",
		apiKeyEncrypted: "unused",
		apiKeyIv: "unused",
	});
	await db.insert(providerModels).values({
		id: modelRowId,
		providerId,
		name: "consent-test",
		displayName: "Cloud Test Chat",
	});
});
test.afterAll(async () => {
	await db.delete(providerModels).where(eq(providerModels.id, modelRowId));
	await db.delete(providers).where(eq(providers.id, providerId));
});

for (const width of [390, 1440]) {
	test.describe(`action labels at ${width}px`, () => {
		test.use({
			viewport: { width, height: width === 390 ? 844 : 900 },
			hasTouch: width === 390,
			isMobile: width === 390,
		});
		for (const language of ["en", "hu"] as const) {
			for (const theme of ["light", "dark"] as const) {
				test(`cloud consent, tool health and skill actions in ${language}, ${theme}`, async ({
					page,
				}) => {
					const user = await createTourUser(language, "admin");
					await db
						.update(users)
						.set({
							theme,
							preferredModel: `provider:${providerId}:${modelRowId}`,
						})
						.where(eq(users.id, user.id));
					await page.route("**/api/system/capabilities", (route) =>
						route.fulfill({
							json: {
								degraded: [
									{ tool: "run_python", backend: "sandbox", since: "" },
									{
										tool: "document_extraction",
										backend: "sandbox",
										since: "",
									},
								],
								checkedAt: "",
							},
						}),
					);
					await page.route("**/api/connections/active-capabilities", (route) =>
						route.fulfill({
							json: {
								served: ["calendar"],
								defaultOn: ["calendar"],
								accounts: [],
								connections: [
									{
										id: "cal",
										label: "Calendar",
										provider: "google",
										accountIdentifier: "test@local",
										status: "connected",
										defaultOn: true,
										capabilities: ["calendar"],
									},
								],
							},
						}),
					);
					await page.route("**/api/connections/cloud-warning", (route) =>
						route.fulfill({ json: { shouldWarn: true } }),
					);
					await login(page, user.email, user.password);
					const notice = page.getByTestId("degraded-capabilities-banner");
					const action = notice.getByRole("link");
					const heading = notice.getByRole("heading");
					await expect(heading).toContainText(
						language === "en" ? "reading documents" : "dokumentumok olvasása",
					);
					if (width === 390) {
						await expect
							.poll(async () => {
								const a = await action.boundingBox();
								const h = await heading.boundingBox();
								return !!a && !!h && a.y >= h.y + h.height;
							})
							.toBe(true);
					}
					const conversation = await createEmptyConversation(page);
					await page.goto(`/chat/${conversation}`);
					await expect(heading).toBeVisible();
					await page.getByTestId("message-input").fill("Calendar?");
					const send = page.getByTestId("send-button");
					if (width === 390) await send.tap();
					else await send.click();
					const dialog = page.getByRole("dialog");
					await expect(dialog).toContainText(
						language === "en"
							? "in Settings › Connections"
							: "Beállítások › Kapcsolatok",
					);
					const footer = dialog.getByTestId("dialog-shell-footer");
					const buttons = footer.getByRole("button");
					await expect(buttons).toHaveCount(3);
					await expectSingleLineButtons(buttons);
					await expect
						.poll(() =>
							buttons.evaluateAll((items) => {
								const boxes = items.map((item) => item.getBoundingClientRect());
								return boxes
									.slice(1)
									.every((box, i) =>
										window.innerWidth < 640
											? box.top >= boxes[i].bottom &&
												Math.abs(box.width - boxes[i].width) < 1
											: Math.abs(box.top - boxes[i].top) < 1,
									);
							}),
						)
						.toBe(true);
					await page.goto("/admin#skills");
					const skills = page.getByTestId("system-page-skills");
					await expect(
						skills.locator('[data-testid^="skill-row-"]').first(),
					).toBeVisible();
					await expectSingleLineButtons(skills.getByRole("button"));
				});
			}
		}
	});
}
