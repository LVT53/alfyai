import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const path = "/__maintenance-fixture";

for (const colorScheme of ["light", "dark"] as const) {
	test.describe(colorScheme, () => {
		test.use({ colorScheme, javaScriptEnabled: false });

		test("serves the maintenance message and retry in both languages with scripts disabled", async ({
			page,
		}) => {
			const body = await readFile("deploy/maintenance/index.html", "utf8");
			await page.setViewportSize({ width: 320, height: 700 });
			await page.route(`**${path}`, (route) =>
				route.fulfill({ status: 503, contentType: "text/html", body }),
			);
			await page.goto(path);

			await expect(page.locator(".copy[lang=en]")).toContainText(
				"AlfyAI is updating",
			);
			await expect(page.locator(".copy[lang=hu]")).toContainText(
				"Az AlfyAI frissül",
			);
			const retry = page.getByRole("link", { name: /Try again.*Újra/ });
			await expect(retry).toHaveAttribute("href", "/");
			await expect(retry).toBeInViewport();
			await expect(
				page.locator("noscript meta[http-equiv=refresh]"),
			).toHaveAttribute("content", "20;url=/");
		});
	});
}
