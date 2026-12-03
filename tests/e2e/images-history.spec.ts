import { expect, type Page, test } from "@playwright/test";
import {
	createTourUser,
	IMAGE_ITEM_TITLE,
	markToursSeen,
	openItem,
	reopenChat,
	seedImageItem,
	startChatAs,
} from "./artifact-tours-helpers";
import { waitForMotionToSettle, waitForStableBoundingBox } from "./helpers";

/**
 * History for pictures (plan 2b T4): the panel's strip and History agree.
 *
 * F11: a strip frame opens History on the rail entry that holds its version.
 * Two changes of Alfy's written in a row fold into one History moment, so the
 * strip draws one frame per moment (the decision recorded in the T4 report): a
 * frame always opens History on a row the reader can see, with the same
 * picture. Restore brings an older picture back, and the panel shows it.
 *
 * Real input only: clicks on the desktop, taps on the phone. The pictures are
 * gradients made for the test.
 */

const MODES = [
	{ name: "1440 mouse", viewport: { width: 1440, height: 900 }, touch: false },
	{ name: "390 touch", viewport: { width: 390, height: 844 }, touch: true },
] as const;

/** A reader with one Image: Alfy's picture, two changes of Alfy's in a row (one moment), then a take they picked. */
async function readerWithPicture(
	page: Page,
	language: "en" | "hu" = "en",
	pickedIndex = 3,
) {
	const user = await createTourUser(language);
	await markToursSeen(user);
	const chatId = await startChatAs(page, user);
	const seeded = await seedImageItem(user, chatId, {
		versions: 4,
		authorOf: (index) => (index === pickedIndex ? "picked" : "alfy"),
		decorate: (index) =>
			index === 1
				? {
						prompt: "Make the sky warmer",
						marks: [{ letter: "A", x: 0.1, y: 0.2, w: 0.3, h: 0.3 }],
					}
				: {},
	});
	await reopenChat(page, chatId);
	await openItem(page, IMAGE_ITEM_TITLE);
	await expect(
		page
			.locator(
				'[data-testid="image-body-picture"] [data-testid="image-picture-after"].is-loaded',
			)
			.first(),
	).toBeVisible({ timeout: 20_000 });
	return seeded;
}

const frames = (page: Page) =>
	page.locator('[data-testid="image-version-frame"]:visible');

test.describe("History for pictures", () => {
	for (const mode of MODES) {
		test.describe(mode.name, () => {
			test.use({
				viewport: mode.viewport,
				hasTouch: mode.touch,
				isMobile: mode.touch,
			});

			test("a strip frame opens History on the rail entry that holds its version (F11)", async ({
				page,
			}) => {
				const { fileIds } = await readerWithPicture(page);
				// One frame per History moment: the first picture, Alfy's two changes
				// (one moment, its newer picture), the picked take.
				await expect(frames(page)).toHaveCount(3, { timeout: 15_000 });
				const attach = page.getByTestId("image-version-attach").first();
				if (mode.touch) {
					await expect(attach).toBeHidden();
				} else {
					await expect(attach).toBeVisible();
					const size = await attach.boundingBox();
					expect(
						size?.width,
						"compact Attach target width",
					).toBeGreaterThanOrEqual(24);
					expect(
						size?.height,
						"compact Attach target height",
					).toBeGreaterThanOrEqual(24);
				}
				const middle = frames(page).nth(1);
				const versionId = await middle.getAttribute("data-version-id");
				expect(versionId).toBeTruthy();
				await expect(middle).toHaveAccessibleName(/Alfy made 2 changes/);
				if (mode.touch) await middle.tap();
				else await middle.click();

				const history = page.getByTestId("artifact-history");
				await expect(history).toBeVisible();
				// The version's picture, wiped against the one before the moment.
				const preview = history.getByTestId("image-version-preview");
				await expect(preview).toHaveAttribute("data-status", "ready");
				await expect(preview.getByTestId("compare-wipe-after")).toHaveAttribute(
					"src",
					new RegExp(fileIds[2]),
				);
				await expect(
					preview.getByTestId("compare-wipe-before"),
				).toHaveAttribute("src", new RegExp(fileIds[0]));
				// No change stepper for a picture.
				await expect(history.getByTestId("history-next-change")).toHaveCount(0);

				if (mode.touch) {
					// The phone pushed the preview over the list; back to the list shows the row.
					await history
						.getByRole("button", { name: "History", exact: true })
						.tap();
				}
				const selected = history.locator(
					'[data-testid="history-option"][aria-selected="true"]',
				);
				await expect(selected).toHaveAttribute(
					"data-version-id",
					versionId ?? "",
				);
				await expect(selected).toHaveAttribute("data-key", /^m:/);
				await expect(selected.getByTestId("history-thumb")).toBeVisible();
				await expect(
					selected.getByTestId("history-thumb").locator("img"),
				).toHaveAttribute("src", new RegExp(`${fileIds[2]}.*variant=thumb`));
			});

			test("Edit this version sends boxes on that version's file, and a newer picture never drops them", async ({
				page,
			}) => {
				const { fileIds } = await readerWithPicture(page);
				await page
					.locator('[data-testid="artifact-history-button"]:visible')
					.first()
					.click();
				const history = page.getByTestId("artifact-history");
				const options = history.getByTestId("history-option");
				await expect(options.last()).toContainText("Alfy made the picture");
				if (mode.touch) await options.last().tap();
				else await options.last().click();
				const edit = history.getByTestId("image-version-edit");
				await expect(edit).toBeEnabled();
				await expect(
					history.getByTestId("image-version-preview-attach"),
				).toContainText("Attach to chat");
				if (mode.touch) await edit.tap();
				else await edit.click();
				await expect(history.getByTestId("compare-wipe")).toHaveCount(0);
				await expect(history.getByTestId("image-body-mark")).toHaveAttribute(
					"aria-pressed",
					"true",
				);

				if (!mode.touch) {
					const mark = history.getByTestId("image-body-mark");
					const expectedInk = await mark.evaluate((element) => {
						const probe = document.createElement("span");
						probe.style.color = "var(--accent-text)";
						element.append(probe);
						const color = getComputedStyle(probe).color;
						probe.remove();
						return color;
					});
					await expect(mark).toHaveCSS("color", expectedInk);
					const pressFill = await mark.evaluate(
						(el) => getComputedStyle(el).backgroundColor,
					);
					await mark.hover();
					await waitForMotionToSettle(page);
					await expect(mark).toHaveCSS("color", expectedInk);
					await expect(mark).not.toHaveCSS("background-color", pressFill);
				}

				// A real drag on the layer: a mouse on the desktop, a finger on the phone.
				const box = await history
					.getByTestId("image-version-picture")
					.boundingBox();
				if (!box) throw new Error("no picture");
				const from = {
					x: box.x + box.width * 0.2,
					y: box.y + box.height * 0.2,
				};
				const to = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 };
				if (mode.touch) {
					const client = await page.context().newCDPSession(page);
					const touch = (type: string, points: { x: number; y: number }[]) =>
						client.send("Input.dispatchTouchEvent", {
							type,
							touchPoints: points,
						} as never);
					await touch("touchStart", [from]);
					await touch("touchMove", [to]);
					await touch("touchEnd", []);
				} else {
					await page.mouse.move(from.x, from.y);
					await page.mouse.down();
					await page.mouse.move(to.x, to.y, { steps: 6 });
					await page.mouse.up();
				}

				const held = () =>
					page.evaluate(() => {
						for (let i = 0; i < sessionStorage.length; i += 1) {
							const key = sessionStorage.key(i);
							if (key?.includes("marks")) {
								return JSON.parse(sessionStorage.getItem(key) ?? "null");
							}
						}
						return null;
					});
				await expect
					.poll(async () => (await held())?.imageFileId)
					.toBe(fileIds[0]);
				expect((await held())?.version).toBeNull();

				if (mode.touch) {
					await history.getByTestId("mark-continue").tap();
				} else {
					await page
						.locator('[data-testid="artifact-history-button"]:visible')
						.first()
						.click();
				}
				await expect(history).toHaveCount(0);
				// The panel's newer picture, or a shut panel, leaves them held.
				expect((await held())?.imageFileId).toBe(fileIds[0]);
				await expect(page.getByTestId("composer-chip-marks")).toContainText(
					"Marks A",
				);
			});

			test("Restore brings an older picture back into the panel", async ({
				page,
			}) => {
				const { fileIds } = await readerWithPicture(page);
				await page
					.locator('[data-testid="artifact-history-button"]:visible')
					.first()
					.click();
				const history = page.getByTestId("artifact-history");
				const options = history.getByTestId("history-option");
				// The picked take, Alfy's two changes folded under one moment (its two steps), the first picture.
				await expect(options.last()).toContainText("Alfy made the picture");
				if (mode.touch) await options.last().tap();
				else await options.last().click();
				// The first picture has no step of its own to show: it is compared with now.
				await expect(
					history.getByTestId("image-version-preview"),
				).toHaveAttribute("data-status", "ready");
				await expect(
					history.getByTestId("compare-wipe-before"),
				).toHaveAttribute("src", new RegExp(fileIds[3]));
				await page
					.locator('[data-testid="history-restore"]:visible')
					.first()
					.click();
				await page
					.locator('[data-testid="history-restore-confirm"]:visible')
					.first()
					.click();
				await expect(page.getByTestId("history-toast")).toContainText(
					"Restored",
				);
				if (mode.touch) {
					// The phone's sheet peels the preview first, then itself.
					await page.keyboard.press("Escape");
					await page.keyboard.press("Escape");
				} else {
					await page
						.locator('[data-testid="artifact-history-button"]:visible')
						.first()
						.click();
				}
				await expect(history).toHaveCount(0);
				await expect(
					page
						.locator(
							'[data-testid="image-body-picture"] [data-testid="image-picture-after"]',
						)
						.last(),
				).toHaveAttribute("src", new RegExp(fileIds[0]));
			});
		});
	}

	test("a version made with marks shows them and its prompt in History", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await readerWithPicture(page);
		await page
			.locator('[data-testid="artifact-history-button"]:visible')
			.first()
			.click();
		const history = page.getByTestId("artifact-history");
		// Alfy's first change (the marked one) is a step under its moment.
		await history
			.locator('[data-testid="history-option"][data-key^="s:"]')
			.first()
			.click();
		const mark = history.getByTestId("image-version-mark");
		await expect(mark).toHaveCount(1);
		await expect(mark).toHaveCSS("border-top-color", "rgb(229, 57, 53)");
		await expect(history.getByText("With marks A")).toBeVisible();
		const prompt = history.getByRole("button", { name: "Prompt Alfy sent" });
		await prompt.click();
		const dialog = page.getByRole("dialog", { name: "Prompt Alfy sent" });
		await expect(dialog).toContainText("Make the sky warmer");
		// A fast Escape can arrive before the focus trap moves off the opener.
		await prompt.focus();
		await page.keyboard.press("Escape");
		await expect(dialog).toBeHidden();
		await expect(prompt).toBeFocused();
	});
});

for (const [width, language] of [
	[320, "en"],
	[320, "hu"],
	[1024, "en"],
] as const) {
	test(`picture History keeps all three actions in one row at ${width}px in ${language}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 740 });
		await readerWithPicture(page, language);
		const label = language === "en" ? "Prompt Alfy sent" : "Alfy utasítása";
		await page
			.locator('[data-testid="artifact-history-button"]:visible')
			.first()
			.click();
		const history = page.getByTestId("artifact-history");
		await history
			.locator('[data-testid="history-option"][data-key^="s:"]')
			.first()
			.click();
		const prompt = history.getByRole("button", { name: label });
		await expect(prompt).toBeVisible();
		const actions = history.locator(".ivp-actions button");
		await expect(actions).toHaveCount(3);
		const bounds = await actions.evaluateAll((buttons) =>
			buttons.map((button) => {
				const r = button.getBoundingClientRect();
				return { top: r.top, width: r.width, height: r.height };
			}),
		);
		for (const box of bounds) {
			expect(box.top).toBeCloseTo(bounds[0].top, 0);
			if (width === 320) {
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
			}
		}
		const title = history.getByTestId("history-title");
		const time = await title.locator(":scope > span").first().boundingBox();
		const description = await title
			.locator(":scope > span")
			.last()
			.boundingBox();
		const version = await history.getByTestId("history-fine").boundingBox();
		if (!time || !description || !version)
			throw new Error("Missing selected version details");
		expect(description.y - time.y - time.height).toBeGreaterThanOrEqual(3);
		expect(
			version.y - description.y - description.height,
		).toBeGreaterThanOrEqual(3);
		await prompt.click();
		const dialog = page.getByRole("dialog", { name: label });
		await expect(dialog).toContainText("Make the sky warmer");
		await dialog
			.getByRole("button", {
				name: language === "en" ? "Close" : "Bezárás",
				exact: true,
			})
			.last()
			.click();
		await expect(prompt).toBeFocused();
	});
}

for (const [width, language] of [
	[1024, "en"],
	[320, "hu"],
] as const) {
	test(`a chosen take is titled once and its edit actions match at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 820 });
		await page.emulateMedia({ reducedMotion: "reduce" });
		await readerWithPicture(page, language, 1);
		await page
			.locator('[data-testid="artifact-history-button"]:visible')
			.first()
			.click();
		const history = page.getByTestId("artifact-history");
		const choice =
			language === "en"
				? "You picked another take"
				: "Másik változatot választottál";
		const option = history.getByRole("option").filter({ hasText: choice });
		await option.click();
		const version = language === "en" ? "Version 2" : "2. változat";
		await expect(history.getByTestId("history-title")).toContainText(version);
		await expect(
			history
				.getByTestId("history-toolbar")
				.getByText(version, { exact: true }),
		).toHaveCount(1);
		await expect(history.getByTestId("history-title")).not.toContainText(
			choice,
		);
		const restore = page.locator('[data-testid="history-restore"]:visible');
		await expect(restore).toHaveClass(/btn-secondary/);
		if (width === 1024) {
			const controls = [
				history.getByTestId("history-compare-now"),
				history.getByTestId("history-name"),
				restore,
			];
			const [compare, name, action] = await Promise.all(
				controls.map((c) => c.boundingBox()),
			);
			if (!compare || !name || !action)
				throw new Error("Missing version controls");
			expect(name.x - compare.x - compare.width).toBeCloseTo(
				action.x - name.x - name.width,
				0,
			);
		}
		await history.getByTestId("image-version-edit").click();
		const buttons = history.locator(".ivp-actions button:visible");
		await expect(history.getByTestId("image-body-mark")).toBeVisible();
		const sizes = await buttons.evaluateAll((nodes) =>
			nodes.map((n) => ({
				w: n.getBoundingClientRect().width,
				h: n.getBoundingClientRect().height,
			})),
		);
		for (const { w, h } of sizes) {
			expect(h).toBe(sizes[0].h);
			if (width === 320) {
				expect(w).toBeGreaterThanOrEqual(44);
				expect(h).toBeGreaterThanOrEqual(44);
			}
		}
	});
}

test.describe("History's rows hold their shape", () => {
	test("Edit this version leaves a picture the height fits where it was", async ({
		page,
	}) => {
		// A window so short that the picture is sized by its height.
		await page.setViewportSize({ width: 1440, height: 520 });
		await readerWithPicture(page);
		await page
			.locator('[data-testid="artifact-history-button"]:visible')
			.first()
			.click();
		const history = page.getByTestId("artifact-history");
		await history.getByTestId("history-option").last().click();
		const edit = history.getByTestId("image-version-edit");
		await expect(edit).toBeEnabled();
		const frame = history.getByTestId("image-version-frame-box");
		await waitForStableBoundingBox(frame);
		const before = await frame.boundingBox();
		await edit.click();
		await expect(history.getByTestId("image-body-mark")).toBeVisible();
		await waitForStableBoundingBox(frame);
		expect(await frame.boundingBox()).toEqual(before);
	});
});

test.describe("a named version on a phone", () => {
	test.use({
		viewport: { width: 360, height: 780 },
		hasTouch: true,
		isMobile: true,
	});

	test("the longest name takes its own line, and the time keeps its width", async ({
		page,
	}) => {
		await readerWithPicture(page);
		await page
			.locator('[data-testid="artifact-history-button"]:visible')
			.first()
			.tap();
		const history = page.getByTestId("artifact-history");
		await history.getByTestId("history-option").nth(1).tap();
		const toolbar = history.getByTestId("history-toolbar");
		const back = await history.locator(".push-head").boundingBox();
		const heading = await toolbar.getByTestId("history-title").boundingBox();
		if (!back || !heading) throw new Error("Missing History heading");
		expect(heading.y - back.y - back.height).toBeGreaterThanOrEqual(12);
		await history.getByTestId("history-name").tap();
		await history.getByTestId("history-name-input").fill("n".repeat(60));
		await page.keyboard.press("Enter");
		await expect(history.getByTestId("history-remove-name")).toBeVisible();
		const title = await history.getByTestId("history-title").boundingBox();
		if (!title) throw new Error("no title on screen");
		// Two lines at most, at the toolbar's whole width: not one word to a line.
		expect(title.height).toBeLessThan(40);
	});
});

test.describe("the way back from the panel on a phone", () => {
	test.use({
		viewport: { width: 360, height: 780 },
		hasTouch: true,
		isMobile: true,
	});

	test("a changed picture's row holds Before / After, Mark and the longest button", async ({
		page,
	}) => {
		const user = await createTourUser("hu");
		await markToursSeen(user);
		const chatId = await startChatAs(page, user);
		await seedImageItem(user, chatId, { versions: 2 });
		await reopenChat(page, chatId);
		await openItem(page, IMAGE_ITEM_TITLE);
		await expect(
			page
				.locator(
					'[data-testid="image-body-picture"] [data-testid="image-picture-after"].is-loaded',
				)
				.first(),
		).toBeVisible({ timeout: 20_000 });

		await page.getByTestId("image-body-mark").tap();
		const box = await page.getByTestId("image-body-frame").boundingBox();
		if (!box) throw new Error("no picture frame on screen");
		await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, {
			steps: 8,
		});
		await page.mouse.up();

		for (const testId of ["mark-continue", "image-body-mark"]) {
			const control = await page.getByTestId(testId).boundingBox();
			if (!control) throw new Error(`${testId} is not on screen`);
			expect(control.x).toBeGreaterThanOrEqual(0);
			expect(control.x + control.width).toBeLessThanOrEqual(360);
		}
	});
});
