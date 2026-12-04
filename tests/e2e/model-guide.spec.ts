import { expect, type Page, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import type {
	AvailableModelsResponse,
	ProviderModel,
} from "../../src/lib/client/api/models";
import { db } from "../../src/lib/server/db";
import { users } from "../../src/lib/server/db/schema";
import {
	login,
	openConversationComposer,
	waitForMotionToSettle,
} from "./helpers";

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const longName = "Long model name for the guide and the composer chip "
	.repeat(2)
	.trim();

function model(
	id: string,
	displayName: string,
	overrides: Partial<ProviderModel> = {},
): ProviderModel {
	return {
		id,
		displayName,
		iconUrl: null,
		guideNoteEn: null,
		guideNoteHu: null,
		guideBadge: null,
		guideNoCost: false,
		estimatedTokensPerSecond: null,
		maxModelContext: null,
		inputUsdMicrosPer1m: 0,
		outputUsdMicrosPer1m: 0,
		supportsReasoningControls: true,
		supportsImages: false,
		...overrides,
	};
}

function catalog(extra = 0): AvailableModelsResponse {
	return {
		modelAliases: {},
		providers: [
			{
				id: "local",
				name: "local",
				displayName: "Alfy",
				iconAssetId: null,
				iconUrl: null,
				processingRegionCode: null,
				privacyPolicyUrl: null,
				models: [
					model("model1", "Alfy 1", {
						guideNoteEn:
							"Everyday questions, writing and Hungarian. You can use this model to work on longer documents and follow up on earlier answers.",
						guideNoteHu:
							"Mindennapi kérdések, szövegírás és magyar nyelv. Ezzel a modellel hosszabb dokumentumokon is dolgozhatsz, és visszakérdezhetsz a korábbi válaszokra.",
						estimatedTokensPerSecond: 40,
						guideNoCost: true,
					}),
				],
			},
			{
				id: "cloud",
				name: "cloud",
				displayName: "Northwind AI",
				iconAssetId: null,
				iconUrl: null,
				processingRegionCode: "DE",
				privacyPolicyUrl: "https://example.com/privacy",
				allowsPersonalData: false,
				models: [
					model("provider:cloud:large", "Northwind Large", {
						guideNoteEn: "Long documents and detailed answers.",
						guideNoteHu: "Hosszú dokumentumok és részletes válaszok.",
						estimatedTokensPerSecond: 27,
						inputUsdMicrosPer1m: 10_000_000,
						outputUsdMicrosPer1m: 50_000_000,
					}),
					model("provider:cloud:fast", "Northwind Fast", {
						guideNoteEn: "Quick answers and short rewrites.",
						guideNoteHu: "Gyors válaszok és rövid átfogalmazások.",
						estimatedTokensPerSecond: 73,
						inputUsdMicrosPer1m: 10_000_000,
					}),
					...Array.from({ length: extra }, (_, index) =>
						model(
							`provider:cloud:${index}`,
							index === extra - 1 ? longName : `Model ${index}`,
						),
					),
				],
			},
			{
				id: "meridian",
				name: "meridian",
				displayName: "Meridian",
				iconAssetId: null,
				iconUrl: null,
				processingRegionCode: "NL",
				privacyPolicyUrl: "https://example.org/privacy",
				allowsPersonalData: true,
				models: [
					model("provider:meridian:reason", "Meridian Reason", {
						guideNoteEn: "Maths, code and step-by-step thinking.",
						guideNoteHu: "Matematika, programozás és lépésenkénti gondolkodás.",
						estimatedTokensPerSecond: 16,
						inputUsdMicrosPer1m: 60_000_000,
					}),
				],
			},
		],
	};
}

async function startChat(page: Page) {
	await page.goto("/", { waitUntil: "domcontentloaded" });
	await openConversationComposer(page);
	await expect(page.getByTestId("message-input")).toBeEditable();
}

async function openPicker(page: Page, mobile: boolean) {
	if (mobile) {
		await page.getByTestId("composer-tools-trigger").click();
		await page.getByTestId("model-selector-trigger").click();
	} else {
		await page.getByTestId("model-chip").click();
	}
	const guide = page.getByRole("dialog", {
		name: /Which model should I use|Melyik modellt használjam/,
	});
	await expect(guide).toBeVisible();
	return guide;
}

for (const mobile of [false, true]) {
	test.describe(mobile ? "Touch picker" : "Mouse picker", () => {
		test.use({ hasTouch: mobile });
		test(`compares provider facts and changes model on ${mobile ? "phone" : "desktop"}`, async ({
			page,
		}) => {
			await page.setViewportSize(mobile ? phone : desktop);
			await login(page);
			await page.route("**/api/models", (route) =>
				route.fulfill({ json: catalog() }),
			);
			await startChat(page);

			const guide = await openPicker(page, mobile);
			if (mobile) {
				const note = guide.getByText(
					/^Everyday questions, writing and Hungarian/,
				);
				await expect
					.poll(() =>
						note.evaluate(
							(el) =>
								el.getBoundingClientRect().height /
								Number.parseFloat(getComputedStyle(el).lineHeight),
						),
					)
					.toBeCloseTo(2, 1);
			}
			await expect(guide.getByText("Germany", { exact: true })).toBeVisible();
			for (const [name, detail] of [
				[
					"Northwind Fast",
					"Doesn't get your memory or connected accounts because the provider hasn't been marked as keeping no data.",
				],
				[
					"Meridian Reason",
					"Gets your memory and connected accounts when enabled",
				],
			]) {
				const model = guide.getByRole("article", { name });
				const info = model.getByRole("button", {
					name: `Personal data access for ${name}`,
				});
				await expect(info).toHaveAttribute("aria-expanded", "false");
				if (mobile) await info.tap();
				else await info.hover();
				await expect(model.getByRole("tooltip")).toHaveText(detail);
				await expect(model.getByRole("tooltip")).toBeInViewport({ ratio: 1 });
				if (mobile) await info.tap();
				else await page.keyboard.press("Escape");
				await expect(info).toHaveAttribute("aria-expanded", "false");
			}
			await expect(guide.getByText("Free", { exact: true })).toBeVisible();
			await expect(guide.getByText(/\$0\.04/)).toBeVisible();
			await expect(guide.getByText("In use")).toBeVisible();
			await expect(
				guide.locator("a[href='https://example.com/privacy']"),
			).toHaveAttribute("target", "_blank");
			await guide
				.getByRole("article", { name: "Northwind Fast" })
				.getByRole("button", { name: "Use Northwind Fast" })
				.click();
			await expect(guide).toBeHidden();
			if (mobile) await page.getByTestId("composer-tools-trigger").click();
			await expect(
				page.getByTestId(mobile ? "model-selector-trigger" : "model-chip"),
			).toContainText("Northwind Fast");
		});
	});
}

test("a short model name keeps its entire privacy bubble inside the scrollable picker", async ({
	page,
}) => {
	await page.setViewportSize(desktop);
	await login(page);
	const models = catalog();
	models.providers[0].models[0].displayName = "M";
	models.providers[0].models[0].allowsPersonalData = true;
	await page.route("**/api/models", (route) => route.fulfill({ json: models }));
	await startChat(page);
	const picker = await openPicker(page, false);
	const model = picker.getByRole("article", { name: "M", exact: true });
	await model
		.getByRole("button", { name: "Personal data access for M" })
		.hover();
	await expect(model.getByRole("tooltip")).toBeInViewport({ ratio: 1 });
});

test("a retired model stays visible and a large catalog keeps its title fixed", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await login(page);
	const many = catalog(200);
	many.providers.shift();
	await page.route("**/api/models", (route) => route.fulfill({ json: many }));
	await startChat(page);
	await page.getByTestId("composer-tools-trigger").click();
	const row = page.getByTestId("model-selector-trigger");
	await expect(row).toContainText("Model unavailable");
	await row.click();
	const guide = page.getByRole("dialog", { name: "Which model should I use?" });
	const header = guide.getByRole("heading", {
		name: "Which model should I use?",
	});
	await expect(guide.getByRole("article")).toHaveCount(203);
	await waitForMotionToSettle(page);
	const headingBefore = await header.boundingBox();
	const last = guide.getByRole("article", { name: longName, exact: true });
	await last.scrollIntoViewIfNeeded();
	await expect(
		last.getByRole("button", { name: `Use ${longName.trim()}` }),
	).toBeInViewport();
	expect((await header.boundingBox())?.y).toBeCloseTo(headingBefore?.y ?? 0, 0);
	await expect(last.locator("h4")).toHaveAttribute("title", longName);
	expect(
		await guide.evaluate((dialog) => dialog.scrollWidth),
	).toBeLessThanOrEqual(320);
});

test("an empty or failed catalog remains dismissible and can retry", async ({
	page,
}) => {
	await page.setViewportSize(desktop);
	await login(page);
	let shouldFail = true;
	await page.route("**/api/models", (route) =>
		shouldFail
			? route.fulfill({ status: 503 })
			: route.fulfill({ json: { providers: [] } }),
	);
	await startChat(page);
	const guide = await openPicker(page, false);
	await expect(
		guide.getByText("Couldn’t load models. Try again."),
	).toBeVisible();
	shouldFail = false;
	await guide.getByRole("button", { name: "Retry" }).click();
	await expect(
		guide.getByText("No models are available right now."),
	).toBeVisible();
	await guide.getByRole("button", { name: "Close" }).click();
	await expect(guide).toBeHidden();
	await expect(page.getByTestId("model-chip")).toBeFocused();
});

test("the Hungarian toolbar folds its long labels on 430, 390 and 320px phones", async ({
	page,
}) => {
	const name = "Hosszú modellnév a beszélgetés tetejéhez";
	await db
		.update(users)
		.set({ uiLanguage: "hu" })
		.where(eq(users.email, "admin@local"));
	try {
		await page.setViewportSize(phone);
		await login(page);
		const models = catalog();
		models.providers[0].models[0].displayName = name;
		await page.route("**/api/models", (route) =>
			route.fulfill({ json: models }),
		);
		await page.route("**/api/connections/active-capabilities", (route) =>
			route.fulfill({
				json: { served: ["calendar"], defaultOn: ["calendar"], accounts: [] },
			}),
		);
		await startChat(page);

		const toolbar = page.getByTestId("composer-toolbar");
		const attach = page.getByTestId("attach-toggle");
		const model = page.getByTestId("model-chip");
		const connections = page.getByTestId("connections-toggle");

		await expect(model).toHaveAttribute("title", name);
		await expect(connections.locator(".count-badge")).toHaveText("1");
		await expect(connections.locator(".chip-label")).toHaveText("Kapcsolatok");
		await expect(connections.locator(".chip-label")).toBeHidden();
		// The owner's 2026-12-04 rule: on a phone Attach is its icon alone too
		// (the label stays as its accessible name), so 390px already folds it.
		await expect(attach.locator(".chip-label")).toBeHidden();
		// A wider phone (430px) folds both too: the owner saw Attach's word there.
		await page.setViewportSize({ width: 430, height: 844 });
		await expect(connections.locator(".chip-label")).toBeHidden();
		await expect(attach.locator(".chip-label")).toBeHidden();

		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 844 });
			if (width === 320) {
				await expect(attach.locator(".chip-label")).toBeHidden();
				await expect(model.locator(".chip-label")).toBeHidden();
			}
			await expect
				.poll(() =>
					toolbar.evaluate((node) => {
						const buttons = [...node.querySelectorAll("button.chip")];
						const tops = buttons.map((button) =>
							Math.round(button.getBoundingClientRect().top),
						);
						return (
							new Set(tops).size === 1 && node.scrollWidth <= node.clientWidth
						);
					}),
				)
				.toBe(true);
		}
		await model.click();
		await expect(page.getByRole("dialog")).toBeVisible();
	} finally {
		await db
			.update(users)
			.set({ uiLanguage: "en" })
			.where(eq(users.email, "admin@local"));
	}
});
