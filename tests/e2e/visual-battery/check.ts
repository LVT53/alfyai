import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const baseline = JSON.parse(
	readFileSync(new URL("./baseline.json", import.meta.url), "utf8"),
);

import { waitForMotionToSettle } from "../helpers";
import { isNoise, newFindings } from "./calibration.mjs";
import { runBattery } from "./probes.mjs";

export const cells = [
	{ width: 1440, height: 900, language: "en", theme: "light" },
	{ width: 390, height: 844, language: "hu", theme: "dark" },
	{ width: 1024, height: 900, language: "hu", theme: "light" },
	{ width: 320, height: 844, language: "hu", theme: "dark" },
] as const;
export async function checkState(
	page: Page,
	state: string,
	cell: string,
	motion = false,
) {
	await page.evaluate(() => document.fonts.ready);
	await waitForMotionToSettle(page);
	const result = await runBattery(page, { stateKey: state, cell });
	const key = `${cell}/${state}`;
	const known = (baseline as Record<string, string[]>)[key] ?? [];
	const evaluated = motion
		? result.flags.filter((flag) => flag.rule === "R10")
		: result.flags;
	const findings = newFindings(known, state, evaluated, motion);
	const out = process.env.UI_BATTERY_EVIDENCE;
	if (out) {
		const dir = join(out, cell, motion ? "motion" : "reduced");
		await mkdir(dir, { recursive: true });
		const noise = result.flags.flatMap((flag, index) =>
			isNoise(state, flag, motion) ? [index] : [],
		);
		await writeFile(
			join(dir, `${state}.json`),
			JSON.stringify({ ...result, noise }),
		);
		await page.screenshot({
			path: join(dir, `${state}.png`),
			animations: "disabled",
		});
	}
	expect.soft(result.counts.errors, `${key} rule errors`).toEqual([]);
	expect
		.soft(
			result.counts.attachedLate,
			`${key} missing early console/motion observations`,
		)
		.toBeFalsy();
	if (findings.length)
		await test.info().attach(key, {
			body: JSON.stringify(findings, null, 2),
			contentType: "application/json",
		});
	expect.soft(findings, `${key} new calibrated findings`).toEqual([]);
}
