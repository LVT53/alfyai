import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import sharp from "sharp";
import {
	createTourUser,
	markToursSeen,
	openItem,
	panelShell,
	seedItem,
} from "./artifact-tours-helpers";
import {
	createEmptyConversation,
	login,
	selectAdministrationSection,
	waitForMotionToSettle,
} from "./helpers";

test.describe.configure({ mode: "parallel" });
type RGB = [number, number, number];
function ratio(a: RGB, b: RGB) {
	const luminance = (rgb: RGB) =>
		rgb
			.map((value) => value / 255)
			.map((value) =>
				value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
			)
			.reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
	const [dark, light] = [luminance(a), luminance(b)].sort((a, b) => a - b);
	return (light + 0.05) / (dark + 0.05);
}
const appearance = (page: Page) =>
	page.getByRole("group", { name: /^Appearance$|^Megjelenés$/ });
const evidence = async (name: string, bytes: Buffer | string) => {
	const out = process.env.UI_SWITCHER_EVIDENCE;
	if (!out) return;
	await mkdir(out, { recursive: true });
	await writeFile(join(out, name), bytes);
};
async function painted(group: Locator, name: string, dark: boolean) {
	await group.scrollIntoViewIfNeeded();
	// The theme's 150 ms crossfade starts on the frame after the click that
	// changes it: waiting for motion in the same task can see no animation
	// yet and sample the blended mid-crossfade colours.
	await group
		.page()
		.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
	await waitForMotionToSettle(group.page());
	const button = group
		.locator("[aria-selected=true],[aria-pressed=true]")
		.first();
	const box = await group.boundingBox();
	const selected = await button.boundingBox();
	if (!box || !selected) throw new Error("Missing switcher");
	const png = await group.screenshot();
	const { data, info } = await sharp(png)
		.removeAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	const sample = (x: number, y: number): RGB => {
		const i = (Math.round(y) * info.width + Math.round(x)) * info.channels;
		return [data[i], data[i + 1], data[i + 2]];
	};
	const x = selected.x - box.x + selected.width / 2;
	const fill = sample(x, 8),
		track = sample(x, 2);
	const ink = await button.evaluate((el) => {
		const ctx = document.createElement("canvas").getContext("2d");
		if (!ctx) throw new Error("No canvas");
		ctx.fillStyle = getComputedStyle(el).color;
		ctx.fillRect(0, 0, 1, 1);
		return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3) as RGB;
	});
	await evidence(name + ".png", png);
	await evidence(
		name + ".json",
		JSON.stringify({
			fill,
			track,
			ink,
			selection: ratio(fill, track),
			label: ratio(ink, fill),
		}),
	);
	if (dark)
		expect
			.soft(ratio(fill, track), name + " painted selection")
			.toBeGreaterThanOrEqual(3);
	expect.soft(ratio(ink, fill), name + " label").toBeGreaterThanOrEqual(4.5);
}
for (const width of [390, 1440])
	for (const language of ["en", "hu"] as const) {
		const reduced = language === "hu" ? "reduce" : "no-preference";
		test(`selected switchers at ${width} in ${language}`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await page.emulateMedia({ reducedMotion: reduced });
			const user = await createTourUser(language, "admin");
			await markToursSeen(user);
			await login(page, user.email, user.password);
			for (const dark of [false, true]) {
				await page.goto("/settings#preferences");
				const group = appearance(page);
				const button = group.getByRole("button", {
					name: dark ? /^(Dark|Sötét)$/ : /^(Light|Világos)$/,
				});
				await button.click();
				await expect(button).toHaveAttribute("aria-pressed", "true");
				const name = [width, language, dark ? "dark" : "light"].join("-");
				await painted(group, name + "-appearance", dark);
				await page.goto("/admin");
				await selectAdministrationSection(page, "users");
				const roles = page
					.getByTestId("admin-users-pane")
					.getByRole("group")
					.first();
				const next = roles.getByRole("button").last();
				await roles.getByRole("button").first().focus();
				await page.keyboard.press("ArrowRight");
				await expect(next).toBeFocused();
				await expect(next).toHaveAttribute("aria-pressed", "true");
				await expect(next).toHaveCSS("outline-style", "solid");
				await roles.getByRole("button").first().hover();
				await painted(roles, name + "-admins", dark);
				const chatId = await createEmptyConversation(page, "Switcher sample");
				await seedItem(user, chatId, "app", { title: "Trip budget" });
				await page.goto(`/chat/${chatId}`);
				await openItem(page, "Trip budget");
				await panelShell(page).getByTestId("artifact-history-button").click();
				await page
					.getByTestId("history-option")
					.filter({ visible: true })
					.last()
					.click();
				const tabs = page
					.getByRole("tablist")
					.filter({ has: page.getByTestId("history-app-tab-code") });
				await tabs.getByTestId("history-app-tab-code").click();
				await painted(tabs, name + "-tabs", dark);
			}
		});
	}
