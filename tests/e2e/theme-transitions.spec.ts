import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { createTourUser, markToursSeen } from "./artifact-tours-helpers";
import { ensureSidebarExpanded, login, waitForMotionToSettle } from "./helpers";

type Frame = {
	ms: number;
	colors: string[];
	transitions: string[];
	reveal: number | null;
};
async function observe(
	page: Page,
	name: string,
	change: () => Promise<unknown>,
) {
	await waitForMotionToSettle(page);
	const recording = page.evaluate(async () => {
		const root = document.documentElement;
		const wasDark = root.classList.contains("dark");
		return new Promise<Frame[]>((resolve) => {
			let first: number | undefined;
			const frames: Frame[] = [];
			const draw = (now: number) => {
				if (root.classList.contains("dark") !== wasDark) {
					first ??= now;
					const group = document.querySelector<HTMLElement>(
						'.seg[aria-label="Appearance"],.seg[aria-label="Megjelenés"]',
					);
					const get = (el: Element | null | undefined, pseudo?: string) => {
						if (!el) return "";
						const style = getComputedStyle(el, pseudo);
						return [
							style.color,
							style.backgroundColor,
							style.borderTopColor,
							!pseudo &&
							el.scrollHeight > el.clientHeight &&
							/auto|scroll/.test(style.overflowY)
								? style.scrollbarColor
								: "",
						].join("/");
					};
					const menu = document.querySelector('[role="menu"]');
					frames.push({
						ms: Math.round(now - first),
						reveal:
							document
								.getAnimations()
								.find(
									(animation) =>
										animation instanceof CSSAnimation &&
										animation.animationName === "theme-palette-reveal",
								)
								?.effect?.getComputedTiming().progress ?? null,
						colors: [
							get(root),
							get(document.body),
							get(document.querySelector('[data-testid="settings-scroller"]')),
							get(group),
							get(group, "::before"),
							get(group?.querySelector("button")),
							get(menu),
							get(menu?.querySelector("button")),
						],
						transitions: document
							.getAnimations()
							.filter(
								(a) =>
									a instanceof CSSTransition &&
									Number(a.effect?.getTiming().duration) >= 1 &&
									/color$|^(fill|stroke|box-shadow|text-shadow)$/.test(
										a.transitionProperty,
									),
							)
							.map((a) => (a as CSSTransition).transitionProperty),
					});
					if (now - first >= 250 && frames.length >= 2) {
						resolve(frames);
						return;
					}
				}
				requestAnimationFrame(draw);
			};
			requestAnimationFrame(draw);
		});
	});
	await change();
	const frames = await recording;
	const out = process.env.UI_SWITCHER_EVIDENCE;
	if (out) {
		await mkdir(out, { recursive: true });
		await writeFile(join(out, `${name}.json`), JSON.stringify(frames, null, 2));
	}
	expect
		.soft(
			frames
				.filter((f) => f.ms < 16 || f.reveal !== null)
				.flatMap((f) => f.transitions),
			`${name} palette should settle by the first paint`,
		)
		.toEqual([]);
	const moving = frames.filter(
		(f) => f.reveal !== null && f.reveal > 0 && f.reveal < 1,
	);
	if (name.startsWith("no-preference"))
		expect(moving.length, `${name} whole-page crossfade`).toBeGreaterThan(0);
	else expect(moving, `${name} immediate palette`).toHaveLength(0);
	const colors = frames.at(-1)?.colors;
	for (const f of frames)
		expect.soft(f.colors, `${name} at ${f.ms} ms`).toEqual(colors);
}
test.describe.configure({ mode: "parallel" });
for (const reduced of ["reduce", "no-preference"] as const) {
	test(`Appearance and System change all painted palettes together with ${reduced} motion`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1024, height: 900 });
		await page.emulateMedia({ reducedMotion: reduced, colorScheme: "light" });
		const admin = await createTourUser("en", "admin");
		await markToursSeen(admin);
		await login(page, admin.email, admin.password);
		await page.goto("/settings#preferences");
		const group = page.getByRole("group", { name: "Appearance" });
		const option = (name: string) =>
			group.getByRole("button", { name, exact: true });
		await option("Light").click();
		await observe(page, `${reduced}-light-to-dark`, () =>
			option("Dark").click(),
		);
		await observe(page, `${reduced}-dark-to-light`, () =>
			option("Light").click(),
		);
		await option("System").click();
		await ensureSidebarExpanded(page);
		await page
			.getByRole("button", { name: "Account menu", exact: true })
			.click();
		await expect(page.getByRole("menu")).toBeVisible();
		for (const to of ["dark", "light"] as const) {
			await observe(page, `${reduced}-system-${to}`, () =>
				page.emulateMedia({ colorScheme: to, reducedMotion: reduced }),
			);
			await expect(page.getByRole("menu")).toBeVisible();
		}
	});
}

test("rapid theme choices apply the last palette, including browsers without root transitions", async ({
	page,
}) => {
	const admin = await createTourUser("en", "admin");
	await markToursSeen(admin);
	await login(page, admin.email, admin.password);
	for (const fallback of [false, true]) {
		if (fallback)
			await page.addInitScript(() =>
				Object.defineProperty(document, "startViewTransition", {
					value: undefined,
				}),
			);
		await page.goto("/settings#preferences");
		const group = page.getByRole("group", { name: "Appearance" });
		await group.getByRole("button", { name: "Light", exact: true }).click();
		await group.evaluate((el) => {
			const buttons = Array.from(el.querySelectorAll("button"));
			buttons[2].click();
			buttons[1].click();
		});
		await expect(
			group.getByRole("button", { name: "Light", exact: true }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(page.locator("html")).not.toHaveClass(/dark/);
		await expect(page.locator("html")).not.toHaveAttribute(
			"data-theme-crossfade",
		);
		await group.getByRole("button", { name: "Dark", exact: true }).click();
		await expect(page.locator("html")).toHaveClass(/dark/);
	}
});
