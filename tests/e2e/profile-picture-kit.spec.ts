import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { login } from "./helpers";

test("the profile photo chooser and crop sliders use the kit and work from the keyboard", async ({
	page,
}) => {
	await login(page);
	await page.goto("/settings");
	await page.getByRole("button", { name: "Change photo", exact: true }).click();
	const dialog = page.getByRole("dialog");
	const drop = dialog.getByRole("button", { name: "Upload photo drop zone" });
	expect(await drop.evaluate((el) => el.tagName)).toBe("BUTTON");
	const fileChooser = page.waitForEvent("filechooser");
	await drop.focus();
	await page.keyboard.press("Space");
	const image = await sharp({
		create: { width: 80, height: 80, channels: 3, background: "#57798c" },
	})
		.png()
		.toBuffer();
	await (await fileChooser).setFiles({
		name: "sample.png",
		mimeType: "image/png",
		buffer: image,
	});
	for (const name of ["Rotation", "Zoom"]) {
		const control = dialog.getByRole("slider", { name, exact: true });
		await expect(control).toHaveClass(/\brange\b/);
		const before = await control.inputValue();
		await control.focus();
		await page.keyboard.press("ArrowRight");
		await expect(control).not.toHaveValue(before);
	}
	await dialog.getByRole("button", { name: "Cancel" }).click();
	await expect(dialog).toHaveCount(0);
});
