import { expect, type Locator, type Page, test } from "@playwright/test";
import {
	openDocument,
	seedDocument,
	setUiLanguage,
} from "./artifact-document-polish-helpers";
import { createEmptyConversation, login } from "./helpers";

// G3, keyboard undo and redo in the Document. Everything here is a real
// browser: the keys, the focus and the browser's own undo are what is under
// test. Playwright's Desktop Chrome reports a Windows platform, so the two key
// mappings are forced through `navigator.platform` before the page loads: the
// editor reads it live (⌘ on a Mac, Ctrl elsewhere).

type Keys = {
	platform: string;
	undo: string;
	redo: string;
	redoAlt: string;
	undoName: string;
	redoName: string;
};

const WINDOWS_LINUX: Keys = {
	platform: "Linux x86_64",
	undo: "Control+z",
	redo: "Control+Shift+z",
	redoAlt: "Control+y",
	undoName: "Undo (Ctrl+Z)",
	redoName: "Redo (Ctrl+Y)",
};

const MAC: Keys = {
	platform: "MacIntel",
	undo: "Meta+z",
	redo: "Meta+Shift+z",
	redoAlt: "Meta+y",
	undoName: "Undo (⌘Z)",
	redoName: "Redo (⇧⌘Z)",
};

async function forcePlatform(page: Page, platform: string): Promise<void> {
	await page.addInitScript((value) => {
		// Both sources a page can ask: the old `navigator.platform` and the newer
		// client hint, which Chrome fills from the (Windows) device it emulates.
		Object.defineProperty(Navigator.prototype, "platform", {
			get: () => value,
		});
		Object.defineProperty(Navigator.prototype, "userAgentData", {
			get: () => ({ platform: value === "MacIntel" ? "macOS" : "Linux" }),
		});
	}, platform);
}

/** Records, at the document (after the editor has had its say), whether each keydown was claimed. */
async function probeKeys(page: Page): Promise<void> {
	await page.evaluate(() => {
		const probe: { key: string; prevented: boolean }[] = [];
		(window as unknown as { __keys: typeof probe }).__keys = probe;
		document.addEventListener("keydown", (event) => {
			probe.push({ key: event.key, prevented: event.defaultPrevented });
		});
	});
}

async function lastKeyWasClaimed(page: Page): Promise<boolean | undefined> {
	return page.evaluate(() => {
		const probe = (
			window as unknown as { __keys: { key: string; prevented: boolean }[] }
		).__keys;
		return probe.at(-1)?.prevented;
	});
}

async function text(pm: Locator): Promise<string> {
	return pm.evaluate((el) =>
		// biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text, as a person sees it; textContent would count hidden text too.
		(el as HTMLElement).innerText
			.replace(/​/g, "")
			.replace(/\s*\n+\s*/g, " | ")
			.trim(),
	);
}

/** Two typing bursts, more than the history's 500ms grouping apart: two undo steps. */
async function typeTwice(page: Page, pm: Locator): Promise<void> {
	await pm.getByText("Alpha.").click();
	await page.keyboard.press("End");
	await page.keyboard.type(" one");
	await page.waitForTimeout(700);
	await page.keyboard.type(" two");
}

const isEditorFocused = (page: Page) =>
	page.evaluate(
		() =>
			!!document.activeElement?.closest(".document-editor-host .ProseMirror"),
	);

for (const [name, keys] of [
	["Windows and Linux keys", WINDOWS_LINUX],
	["Mac keys", MAC],
] as const) {
	test.describe(`Keyboard undo and redo (${name})`, () => {
		test.beforeEach(async ({ page }) => {
			await forcePlatform(page, keys.platform);
			await login(page);
		});

		test("undo, redo and the second redo binding work in the text, and each key is claimed", async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const conversationId = await createEmptyConversation(
				page,
				"Keys in text",
			);
			await seedDocument(conversationId, {
				markdown: "Alpha.\n\nBeta.\n\nGamma.",
			});
			const shell = await openDocument(page, conversationId);
			const pm = shell.locator(".document-editor-host .ProseMirror");
			await probeKeys(page);
			await typeTwice(page, pm);
			expect(await text(pm)).toBe("Alpha. one two | Beta. | Gamma.");

			await page.keyboard.press(keys.undo);
			expect(await text(pm)).toBe("Alpha. one | Beta. | Gamma.");
			expect(await lastKeyWasClaimed(page)).toBe(true);
			await page.keyboard.press(keys.undo);
			expect(await text(pm)).toBe("Alpha. | Beta. | Gamma.");

			await page.keyboard.press(keys.redo);
			expect(await text(pm)).toBe("Alpha. one | Beta. | Gamma.");
			expect(await lastKeyWasClaimed(page)).toBe(true);
			await page.keyboard.press(keys.redoAlt);
			expect(await text(pm)).toBe("Alpha. one two | Beta. | Gamma.");

			// Nothing left to redo, and then nothing left to undo: the key is still
			// claimed, so the browser's own undo never rewrites the text under the
			// editor.
			await page.keyboard.press(keys.redo);
			expect(await lastKeyWasClaimed(page)).toBe(true);
			expect(await text(pm)).toBe("Alpha. one two | Beta. | Gamma.");
			await page.keyboard.press(keys.undo);
			await page.keyboard.press(keys.undo);
			await page.keyboard.press(keys.undo);
			expect(await lastKeyWasClaimed(page)).toBe(true);
			expect(await text(pm)).toBe("Alpha. | Beta. | Gamma.");
		});

		test("the toolbar's Undo and Redo hand the focus back to the text, so the keys keep working", async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const conversationId = await createEmptyConversation(
				page,
				"Keys after toolbar",
			);
			await seedDocument(conversationId, {
				markdown: "Alpha.\n\nBeta.\n\nGamma.",
			});
			const shell = await openDocument(page, conversationId);
			const pm = shell.locator(".document-editor-host .ProseMirror");
			await typeTwice(page, pm);

			await shell.getByRole("button", { name: keys.undoName }).click();
			await expect.poll(() => isEditorFocused(page)).toBe(true);
			expect(await text(pm)).toBe("Alpha. one | Beta. | Gamma.");

			// The focus is in the text again: the keys act on it right away.
			await page.keyboard.press(keys.undo);
			expect(await text(pm)).toBe("Alpha. | Beta. | Gamma.");
			await shell.getByRole("button", { name: keys.redoName }).click();
			await expect.poll(() => isEditorFocused(page)).toBe(true);
			expect(await text(pm)).toBe("Alpha. one | Beta. | Gamma.");
			await page.keyboard.press(keys.redo);
			expect(await text(pm)).toBe("Alpha. one two | Beta. | Gamma.");
		});

		test("the keys work with the focus on a toolbar button too, and bring the focus back to the text", async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const conversationId = await createEmptyConversation(
				page,
				"Keys from toolbar",
			);
			await seedDocument(conversationId, {
				markdown: "Alpha.\n\nBeta.\n\nGamma.",
			});
			const shell = await openDocument(page, conversationId);
			const pm = shell.locator(".document-editor-host .ProseMirror");
			await typeTwice(page, pm);

			// A keyboard-only reader moves to the toolbar with the arrow keys / Tab
			// and presses the undo key there.
			await shell.getByRole("button", { name: /^Bold/ }).focus();
			expect(await isEditorFocused(page)).toBe(false);
			await page.keyboard.press(keys.undo);
			expect(await text(pm)).toBe("Alpha. one | Beta. | Gamma.");
			await expect.poll(() => isEditorFocused(page)).toBe(true);

			await shell.getByRole("button", { name: /^Bold/ }).focus();
			await page.keyboard.press(keys.redo);
			expect(await text(pm)).toBe("Alpha. one two | Beta. | Gamma.");
		});

		test("Undo and Redo say their keys in the tooltip and the accessible name", async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const conversationId = await createEmptyConversation(
				page,
				"Tooltip keys",
			);
			await seedDocument(conversationId, { markdown: "Some text." });
			const shell = await openDocument(page, conversationId);
			const undo = shell.getByRole("button", { name: keys.undoName });
			const redo = shell.getByRole("button", { name: keys.redoName });
			await expect(undo).toHaveAttribute("title", keys.undoName);
			await expect(redo).toHaveAttribute("title", keys.redoName);
			await expect(undo).toHaveAttribute("aria-keyshortcuts", /.+/);
		});
	});
}

test.describe("Keyboard undo and redo: what must keep its own", () => {
	test.beforeEach(async ({ page }) => {
		await forcePlatform(page, WINDOWS_LINUX.platform);
		await login(page);
	});

	test("Ctrl+Z in the note box stays with the note and leaves the document alone", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "Keys in note");
		await seedDocument(conversationId, {
			markdown: "Alpha and beta.\n\nBeta.\n\nGamma.",
		});
		const shell = await openDocument(page, conversationId);
		const pm = shell.locator(".document-editor-host .ProseMirror");
		await pm.getByText("Beta.", { exact: true }).click();
		await page.keyboard.press("End");
		await page.keyboard.type(" mine");
		await page.waitForTimeout(700);
		expect(await text(pm)).toBe("Alpha and beta. | Beta. mine | Gamma.");

		// Select a word and open the note composer, then type into its box.
		await pm
			.getByText("Alpha and beta.")
			.dblclick({ position: { x: 12, y: 8 } });
		await page
			.getByTestId("selection-bubble")
			.getByRole("button", { name: "Note", exact: true })
			.click();
		const box = page.getByPlaceholder("Write a note…");
		await expect(box).toBeFocused();
		await page.keyboard.type("A note about it");
		await expect(box).toHaveValue("A note about it");
		await probeKeys(page);
		await box.press("Control+z");
		expect(await lastKeyWasClaimed(page)).toBe(false);

		// The document is untouched: the key was the note box's own.
		expect(await text(pm)).toBe("Alpha and beta. | Beta. mine | Gamma.");
		await expect(box).toBeFocused();
	});
});

test.describe("Keyboard: Alfy's change stays apart from the text history", () => {
	test.beforeEach(async ({ page }) => {
		await forcePlatform(page, WINDOWS_LINUX.platform);
		await login(page);
	});

	async function seedTwoChanges(page: Page): Promise<{
		shell: Locator;
		pm: Locator;
	}> {
		await page.setViewportSize({ width: 1440, height: 900 });
		const conversationId = await createEmptyConversation(page, "Alfy chords");
		await seedDocument(conversationId, {
			markdown: "Alpha.\n\nBeta.\n\nGamma.",
			pendingOps: 2,
		});
		const shell = await openDocument(page, conversationId);
		const pm = shell.locator(".document-editor-host .ProseMirror");
		await expect(pm.locator(".change-mark")).toHaveCount(2, {
			timeout: 30_000,
		});
		return { shell, pm };
	}

	test("the reader's undo preserves Alfy's changes and their marks", async ({
		page,
	}) => {
		const { pm } = await seedTwoChanges(page);
		await pm.getByText("Gamma.").click();
		await page.keyboard.press("End");
		await page.keyboard.type(" mine");
		expect(await text(pm)).toContain("Gamma. mine");

		await page.keyboard.press("Control+z");
		expect(await text(pm)).not.toContain("mine");
		// A second, third and fourth undo have nothing of the reader's to take
		// back: Alfy's text and both marks stay.
		for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
		const after = await text(pm);
		expect(after).toContain("Alpha. (Alfy edit 0)");
		expect(after).toContain("Beta. (Alfy edit 1)");
		await expect(pm.locator(".change-mark")).toHaveCount(2);
	});

	test("Ctrl+Alt+Z undoes Alfy's change in the caret's block and keeps the editor focused", async ({
		page,
	}) => {
		const { shell, pm } = await seedTwoChanges(page);
		await pm
			.locator("p")
			.nth(1)
			.click({ position: { x: 4, y: 8 } });
		await probeKeys(page);
		await page.keyboard.press("Control+Alt+z");
		expect(await lastKeyWasClaimed(page)).toBe(true);
		await expect
			.poll(() => text(pm))
			.toBe("Alpha. (Alfy edit 0) | Beta. | Gamma.");
		expect(await isEditorFocused(page)).toBe(true);
		await expect(
			shell.getByRole("region", { name: "Alfy changed 1 part" }),
		).toBeVisible();
		await expect(pm.locator(".change-mark")).toHaveCount(1);

		await page.keyboard.press("Control+z");
		await expect
			.poll(() => text(pm))
			.toBe("Alpha. (Alfy edit 0) | Beta. | Gamma.");
	});

	test("Tab reaches a changed part, Enter and Space open its popover, and Escape restores focus", async ({
		page,
	}) => {
		const { pm, shell } = await seedTwoChanges(page);
		const position = shell.locator(".review-bar-pos");
		await shell.getByRole("button", { name: "Next change" }).click();
		await expect(position).toHaveText("2 / 2");
		const mark = pm.getByRole("button", { name: /Alfy edit 0/ });
		const undo = page.getByRole("button", { name: "Undo this change" });
		await pm.getByText("Gamma.").click();
		await page.keyboard.press("Tab");
		await expect(mark).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(undo).toBeFocused();
		await expect(position).toHaveText("1 / 2");
		await expect(page.getByText(/^Before/)).toHaveCount(0);
		await page.keyboard.press("Escape");
		await expect(undo).toBeHidden();
		await expect(mark).toBeFocused();
		await page.keyboard.press("Space");
		await expect(undo).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(undo).toBeHidden();
		await expect
			.poll(() => text(pm))
			.toBe("Alpha. | Beta. (Alfy edit 1) | Gamma.");
		await expect(pm.locator(":scope > p")).toHaveCount(3);
		await expect(pm.locator(".change-mark")).toHaveCount(1);
	});

	test("Ctrl+Z with the focus on the review bar undoes the reader's own typing, not Alfy's change", async ({
		page,
	}) => {
		const { shell, pm } = await seedTwoChanges(page);
		await pm.getByText("Gamma.").click();
		await page.keyboard.press("End");
		await page.keyboard.type(" mine");
		expect(await text(pm)).toContain("Gamma. mine");
		await shell.getByRole("button", { name: "Undo all" }).first().focus();
		await page.keyboard.press("Control+z");
		expect(await text(pm)).not.toContain("mine");
		await expect(pm.locator(".change-mark")).toHaveCount(2);
		expect(await text(pm)).toContain("Alpha. (Alfy edit 0)");
	});

	test("Done leaves the editor mounted and preserves the reader's undo history", async ({
		page,
	}) => {
		const { shell, pm } = await seedTwoChanges(page);
		await pm.getByText("Gamma.").click();
		await page.keyboard.press("End");
		await page.keyboard.type(" mine");
		expect(await text(pm)).toContain("Gamma. mine");
		await pm.evaluate((el) => {
			(el as HTMLElement & { __originalEditor?: boolean }).__originalEditor =
				true;
		});

		await shell.getByRole("button", { name: "Done" }).press("Space");
		await expect(pm.locator(".change-mark")).toHaveCount(0);
		expect(
			await pm.evaluate(
				(el) =>
					(el as HTMLElement & { __originalEditor?: boolean })
						.__originalEditor === true,
			),
		).toBe(true);

		await pm.getByText("Gamma. mine").click();
		await page.keyboard.press("Control+z");
		expect(await text(pm)).not.toContain("mine");
	});

	test("the popover action and the editor shortcut are labeled in Hungarian", async ({
		page,
	}) => {
		await setUiLanguage("hu");
		try {
			const { shell, pm } = await seedTwoChanges(page);
			await pm.getByRole("button", { name: /Alfy edit 0/ }).press("Enter");
			await expect(
				page.getByRole("button", { name: "Módosítás visszavonása" }),
			).toBeFocused();
			await page.keyboard.press("Escape");
			await expect(
				shell.getByRole("button", { name: "Visszavonás (Ctrl+Z)" }),
			).toBeVisible();
		} finally {
			await setUiLanguage("en");
		}
	});
});
