import { expect, type Locator, type Page, test } from "@playwright/test";
import {
	createComment,
	readDocumentForAlfy,
} from "../../src/lib/server/services/artifacts";
import {
	AI_SMOKE_EDIT_DOCUMENT_SLOWLY_FINAL_TEXT,
	AI_SMOKE_EDIT_DOCUMENT_SLOWLY_MARKER,
	encodeEditDocumentSlowlyPayload,
} from "../fixtures/ai/openai-compatible-scenarios";
import { createOpenAICompatibleProviderHarness } from "../mocks/ai-provider/openai-compatible-provider";
import {
	box,
	openDocument,
	seedDocument,
	setUiLanguage,
	testUserId,
} from "./artifact-document-polish-helpers";
import {
	createTemporaryFakeProviderModel,
	deleteTemporaryProvider,
	snapshotUserModelPreference,
	updateUserModelPreference,
} from "./artifact-live-edit.helpers";
import {
	createEmptyConversation,
	login,
	sendMessage,
	waitForStableBoundingBox,
} from "./helpers";

// The friction build's Document findings (ruling 77, FB-6): F6 Alfy is visibly at
// work, F13 a one-row landing bar on a phone,
// F24/3.0 the Notes column takes no room until the reader opens it (even when
// the Document already has notes), F28 the add-tab button says what it does.
// Hungarian, the owner's language; every action is a real pointer, key or touch.

const MARKDOWN = [
	"# Bécsi hétvége",
	"",
	"Két nap a barátnőddel: szombat és vasárnap. A programok nagy része esőben is megy.",
	"",
	"## Szombat",
	"",
	"Schönbrunn és a Gloriette kilátása. Érdemes korán érkezni a tömeg elkerülése végett.",
	"",
	"Délben a Naschmarkt, utána a Karlsplatz.",
].join("\n");

test.beforeEach(async ({ page }) => {
	await setUiLanguage("hu");
	await login(page);
});

test.afterEach(async () => {
	await setUiLanguage("en");
});

/** Selects one word of the text with a real double click, where the browser draws it. */
async function selectWord(
	page: Page,
	shell: Locator,
	word: string,
): Promise<void> {
	const rect = await shell
		.locator(".document-editor-host .ProseMirror")
		.evaluate((root, target) => {
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const at = (node.textContent ?? "").indexOf(target);
				if (at === -1) continue;
				const range = document.createRange();
				range.setStart(node, at);
				range.setEnd(node, at + target.length);
				const r = range.getBoundingClientRect();
				return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
			}
			throw new Error(`"${target}" is not in the text`);
		}, word);
	await page.mouse.dblclick(rect.x, rect.y);
}

test("typing just before a reload keeps the new words", async ({ page }) => {
	const conversationId = await createEmptyConversation(page, "Reload draft");
	await seedDocument(conversationId, {
		markdown: "Original text.",
		title: "Reload draft",
	});
	const shell = await openDocument(page, conversationId);
	const text = shell.locator(".document-editor-host .ProseMirror");
	await text.getByText("Original text.", { exact: true }).click();
	await page.keyboard.press("End");
	await page.keyboard.insertText(" Saved at reload.");
	await page.reload({ waitUntil: "networkidle" });
	await expect(shell).toBeVisible();
	await expect(text).toContainText("Saved at reload.");
});

test("reload after a conflict copies the local draft and loads the other tab's text", async ({
	page,
	context,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const conversationId = await createEmptyConversation(
		page,
		"Conflicting drafts",
	);
	const id = await seedDocument(conversationId, {
		markdown: "Original text.",
		title: "Conflicting drafts",
	});
	const shell = await openDocument(page, conversationId);
	const text = shell.locator(".document-editor-host .ProseMirror");
	const other = await context.newPage();
	try {
		await other.goto(page.url());
		const saved = await other.evaluate(
			async ({ id, conversationId }) => {
				const response = await fetch(
					`/api/artifacts/${id}/body?conversationId=${conversationId}`,
					{
						method: "PATCH",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							body: "Words saved in another tab.",
							expectVersion: 1,
						}),
					},
				);
				return response.ok;
			},
			{ id, conversationId },
		);
		expect(saved).toBe(true);
	} finally {
		await other.close();
	}
	await page.bringToFront();
	await text.getByText("Original text.", { exact: true }).click();
	await page.keyboard.press("End");
	await page.keyboard.insertText(" My unsaved words.");
	const reload = shell.getByRole("button", { name: "Újratöltés" });
	await expect(reload).toHaveCSS("white-space", "nowrap");
	expect((await box(reload)).height).toBeGreaterThanOrEqual(44);
	await reload.click();
	await expect(
		page.getByText(/A nem mentett szöveged a vágólapon van/),
	).toBeVisible();
	await expect(text).toContainText("Words saved in another tab.");
	const copied = await page.evaluate(() => navigator.clipboard.readText());
	expect(copied).toBe("Original text. My unsaved words.");
});

test("deleting the second tab says its text joins the first tab", async ({
	page,
}) => {
	const conversationId = await createEmptyConversation(
		page,
		"Tab destinations",
	);
	await seedDocument(conversationId, {
		markdown: "<!--b:first-->\nDates.\n\n<!--b:second-->\nPrices.",
		title: "Tab destinations",
		tabs: [
			{ id: "dates", title: "Dates", startBlockId: "first" },
			{ id: "budget", title: "Budget", startBlockId: "second" },
		],
	});
	const shell = await openDocument(page, conversationId);
	await shell.getByRole("tab", { name: "Budget" }).click();
	await shell.getByRole("button", { name: "Fül beállításai" }).click();
	await page.getByRole("menuitem", { name: "Fül törlése" }).click();
	await expect(page.getByRole("dialog")).toContainText(
		"Törlöd a „Budget” nevű fület? A szövege az előző fülre kerül.",
	);
	await page.getByTestId("confirm-delete").click();
	await expect(shell.locator(".document-editor-host")).toContainText("Prices.");
});

test.describe("F28 the add-tab button says what it does", () => {
	test("the single-tab strip shows the button's words, not a bare plus", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "F28");
		await seedDocument(conversationId, {
			markdown: MARKDOWN,
			title: "Bécsi hétvége",
		});
		const shell = await openDocument(page, conversationId);
		const add = shell.getByRole("button", { name: "Fül hozzáadása" });
		await expect(add).toBeVisible();
		// The words are on the button itself (not only in its accessible name).
		await expect(add).toHaveText("Fül hozzáadása");
		// And it still adds one.
		await add.click();
		await expect(shell.getByRole("tab")).toHaveCount(2);
	});
});

test.describe("F24 the Notes column takes no room until the reader opens it", () => {
	test("a Document with no notes has no column, a quiet way to open one, and the text gets the room", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "F24");
		await seedDocument(conversationId, {
			markdown: MARKDOWN,
			title: "Bécsi hétvége",
		});
		const shell = await openDocument(page, conversationId);
		await expect(shell.locator(".document-content-rail")).toHaveCount(0);
		const content = await box(
			shell.locator(".document-main > .document-content"),
		);
		const text = await box(shell.locator(".document-content-text"));
		// Whatever stands beside the text is a quiet strip, not a 300 px column.
		expect(content.width - text.width).toBeLessThan(64);
		await expect(
			shell.getByTestId("document-comments-affordance"),
		).toBeVisible();
	});

	test("the first note brings the column, with the note in it", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "F24 first");
		await seedDocument(conversationId, {
			markdown: MARKDOWN,
			title: "Bécsi hétvége",
		});
		const shell = await openDocument(page, conversationId);
		await expect(shell.locator(".document-content-rail")).toHaveCount(0);
		await selectWord(page, shell, "Naschmarkt");
		await page
			.getByTestId("selection-bubble")
			.getByRole("button", { name: "Jegyzet", exact: true })
			.click();
		await page.getByRole("textbox").last().fill("Ide menjünk ebédelni.");
		await page
			.getByTestId("selection-bubble")
			.getByRole("button", { name: "Mentés", exact: true })
			.last()
			.click();
		const rail = shell.locator(".document-content-rail");
		await expect(rail).toBeVisible();
		await expect(rail.getByText("Ide menjünk ebédelni.")).toBeVisible();
		await expect(shell.getByTestId("document-comments-affordance")).toHaveCount(
			0,
		);
	});

	test("a Document that already has a note still opens with the column closed, and the header's Notes control opens it", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "F24 notes");
		const artifactId = await seedDocument(conversationId, {
			markdown: MARKDOWN,
			title: "Bécsi hétvége",
		});
		const userId = await testUserId();
		const read = await readDocumentForAlfy({
			userId,
			artifactId,
			conversationId,
		});
		const block = read.blocks.find((candidate) =>
			candidate.text.includes("Naschmarkt"),
		);
		if (!block) throw new Error("the seeded Document must hold Naschmarkt");
		const at = block.text.indexOf("Naschmarkt");
		await createComment({
			userId,
			artifactId,
			anchor: {
				kind: "text",
				blockId: block.blockId,
				quote: "Naschmarkt",
				prefix: block.text.slice(0, at),
				suffix: block.text.slice(at + "Naschmarkt".length),
			},
			author: "user",
			body: "Ide menjünk ebédelni.",
		});

		const shell = await openDocument(page, conversationId);
		// 3.0 (owner): the notes do not open the column by themselves.
		await expect(shell.locator(".document-content-rail")).toHaveCount(0);
		const toggle = shell.getByTestId("artifact-comments-button");
		await expect(toggle).toHaveAttribute("aria-pressed", "false");

		await toggle.click();
		const rail = shell.locator(".document-content-rail");
		await expect(rail).toBeVisible();
		await expect(rail.getByText("Ide menjünk ebédelni.")).toBeVisible();
		await expect(toggle).toHaveAttribute("aria-pressed", "true");
	});

	test("the quiet way opens the empty column, and the header's button closes it again", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "F24 toggle");
		await seedDocument(conversationId, {
			markdown: MARKDOWN,
			title: "Bécsi hétvége",
		});
		const shell = await openDocument(page, conversationId);
		await shell.getByTestId("document-comments-affordance").click();
		const rail = shell.locator(".document-content-rail");
		await expect(rail).toBeVisible();
		await expect(rail).toContainText("Még nincsenek jegyzetek.");
		const toggle = shell.getByTestId("artifact-comments-button");
		await expect(toggle).toHaveAttribute("aria-pressed", "true");
		await toggle.click();
		await expect(rail).toHaveCount(0);
		await expect(toggle).toHaveAttribute("aria-pressed", "false");
		await expect(
			shell.getByTestId("document-comments-affordance"),
		).toBeVisible();
	});
});

test.describe("F13 a pending change's review bar is one row on a phone", () => {
	test.use({ hasTouch: true });

	for (const [width, height, pendingOps] of [
		[390, 844, 2],
		[390, 844, 1],
		[360, 740, 2],
	] as const) {
		test(`count, the stepper where there is something to step through, Done and Undo all share one row of 44 px targets (${width}x${height}, ${pendingOps} pending)`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height });
			const conversationId = await createEmptyConversation(page, "F13");
			await seedDocument(conversationId, {
				markdown: MARKDOWN,
				title: "Bécsi hétvége",
				pendingOps,
			});
			const shell = await openDocument(page, conversationId);
			const bar = shell.getByRole("region", {
				name: /^Alfy \d+ részt módosított$/,
			});
			await expect(bar).toBeVisible({ timeout: 30_000 });
			await waitForStableBoundingBox(bar);

			const done = bar.getByRole("button", { name: "Kész" });
			const undo = bar.getByRole("button", { name: "Mind vissza" });
			const parts = [done, undo];
			if (pendingOps > 1) {
				await expect(bar.locator(".review-bar-pos")).toHaveText(
					`1 / ${pendingOps}`,
				);
				parts.push(
					bar.getByRole("button", { name: "Előző módosítás" }),
					bar.getByRole("button", { name: "Következő módosítás" }),
				);
			} else {
				await expect(
					bar.getByText("1 rész módosítva", { exact: true }),
				).toBeVisible();
			}

			// One row: the bar is one button tall, and every part is centred on that row.
			const barBox = await box(bar);
			expect(barBox.height, "the bar's height").toBeLessThanOrEqual(64);
			const centres: number[] = [];
			for (const part of parts) {
				const b = await box(part);
				centres.push(b.y + b.height / 2);
				expect(b.x, "inside the screen").toBeGreaterThanOrEqual(0);
				expect(b.x + b.width, "inside the screen").toBeLessThanOrEqual(width);
			}
			expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(
				2,
			);

			// 44 px targets, and a finger does the work.
			for (const control of parts.slice(0, pendingOps > 1 ? 4 : 2)) {
				const b = await box(control);
				expect(b.height).toBeGreaterThanOrEqual(43.5);
				expect(b.width).toBeGreaterThanOrEqual(43.5);
			}
			if (pendingOps > 1) {
				await bar.getByRole("button", { name: "Következő módosítás" }).tap();
				await expect(bar.locator(".review-bar-pos")).toHaveText(
					`2 / ${pendingOps}`,
				);
			}
			await done.tap();
			await expect(bar).toBeHidden();
		});
	}
});

test.describe("F6 the Document shows Alfy at work", () => {
	const fakeProvider = createOpenAICompatibleProviderHarness();

	test.beforeAll(async () => {
		await fakeProvider.start();
	});

	test.afterAll(async () => {
		await fakeProvider.stop();
	});

	test.beforeEach(async () => {
		await fakeProvider.reset();
	});

	/** The Document open in the panel, and a turn on it whose model reads it, takes `delayMs` to write its patch, then applies it. */
	async function askForSlowEdit(page: Page, delayMs: number) {
		const previousModelPreference = await snapshotUserModelPreference(page);
		const temporaryProvider = await createTemporaryFakeProviderModel(
			page,
			fakeProvider.baseURL,
		);
		await updateUserModelPreference(page, temporaryProvider.selectedModel);
		const conversationId = await createEmptyConversation(page, "F6");
		const artifactId = await seedDocument(conversationId, {
			markdown: MARKDOWN,
			title: "Bécsi hétvége",
		});
		const read = await readDocumentForAlfy({
			userId: await testUserId(),
			artifactId,
			conversationId,
		});
		const target = read.blocks.find((block) =>
			block.text.startsWith("Délben a Naschmarkt"),
		);
		expect(target, "the block Alfy will change").toBeTruthy();
		const shell = await openDocument(page, conversationId);
		/** One turn on the Document: its model reads it, waits `waitMs`, then writes its patch. */
		const ask = (waitMs: number) =>
			sendMessage(
				page,
				`${AI_SMOKE_EDIT_DOCUMENT_SLOWLY_MARKER} ${encodeEditDocumentSlowlyPayload(
					{
						artifactId,
						blockId: target?.blockId ?? "",
						baseHash: target?.hash ?? "",
						delayMs: waitMs,
						text: "Délben a Naschmarkt, utána a Karlsplatz és a Hundertwasserhaus.",
					},
				)}`,
			);
		await ask(delayMs);
		return {
			shell,
			ask,
			cleanup: async () => {
				await updateUserModelPreference(page, previousModelPreference);
				await deleteTemporaryProvider(page, temporaryProvider.providerId);
			},
		};
	}

	test("the panel says so from the model's first look at the Document until the change lands", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const { shell, cleanup } = await askForSlowEdit(page, 4_000);
		try {
			const working = shell.getByTestId("alfy-writing");
			// The model has the Document in hand and is writing its patch: nothing has
			// changed yet, and the panel already says Alfy is on it.
			await expect(working).toContainText("Alfy átnézi a dokumentumot", {
				timeout: 20_000,
			});
			await expect(shell.locator(".change-mark")).toHaveCount(0);
			await page.waitForTimeout(1_500);
			await expect(working).toBeVisible();

			// The change lands, and the state goes with it.
			await expect(shell.locator(".change-mark").first()).toBeVisible({
				timeout: 30_000,
			});
			await expect(working).toHaveCount(0);
			await expect(
				page.getByText(AI_SMOKE_EDIT_DOCUMENT_SLOWLY_FINAL_TEXT),
			).toBeVisible();
		} finally {
			await cleanup();
		}
	});

	test("a later turn that only reads the Document and is stopped does not leave it standing, with an earlier change behind it", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const { shell, cleanup, ask } = await askForSlowEdit(page, 1_500);
		try {
			// The first turn changes the Document and lands; the reader dismisses its marks.
			await expect(shell.locator(".change-mark").first()).toBeVisible({
				timeout: 30_000,
			});
			await shell.getByRole("button", { name: "Kész", exact: true }).click();
			await expect(shell.locator(".change-mark")).toHaveCount(0, {
				timeout: 10_000,
			});
			await expect(shell.getByTestId("alfy-writing")).toHaveCount(0);

			// The second turn reads it and takes its time; the reader stops it.
			await expect(page.getByTestId("stop-button")).toHaveCount(0, {
				timeout: 15_000,
			});
			await ask(30_000);
			const working = shell.getByTestId("alfy-writing");
			await expect(working).toContainText("Alfy átnézi a dokumentumot", {
				timeout: 20_000,
			});
			await page.getByTestId("stop-button").click();
			await expect(working).toHaveCount(0, { timeout: 10_000 });
			await expect(page.getByTestId("stop-button")).toHaveCount(0);
		} finally {
			await cleanup();
		}
	});

	test("a stopped turn does not leave it standing", async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const { shell, cleanup } = await askForSlowEdit(page, 30_000);
		try {
			const working = shell.getByTestId("alfy-writing");
			await expect(working).toContainText("Alfy átnézi a dokumentumot", {
				timeout: 20_000,
			});
			await page.getByTestId("stop-button").click();
			await expect(working).toHaveCount(0, { timeout: 10_000 });
			await expect(page.getByTestId("stop-button")).toHaveCount(0);
			// Nothing was changed, and nothing waits for review.
			await expect(shell.locator(".change-mark")).toHaveCount(0);
			await expect(
				shell.getByRole("region", { name: /^Alfy \d+ részt módosított$/ }),
			).toHaveCount(0);
		} finally {
			await cleanup();
		}
	});
});
