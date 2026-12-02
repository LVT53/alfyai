// @always-run: guards the shared tokens consumed by CSS and Tailwind.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../src/app.css", import.meta.url), "utf8");

const themeTokens = [
	"accent-fill",
	"on-accent",
	"on-danger",
	"danger-fill",
	"surface-raised",
	"surface-hover",
	"surface-selected",
	"shadow-pop",
	"composer-bg",
	"chart-1",
	"chart-2",
	"chart-3",
	"chart-4",
	"chart-5",
	"chart-grid",
	"ramp-1",
	"ramp-2",
	"ramp-3",
	"ramp-4",
	"ramp-5",
	"ramp-6",
	"ramp-7",
];
const sharedTokens = [
	"radius-control",
	"radius-control-sm",
	"control-h",
	"control-h-sm",
	"icon-btn",
	"hit",
	"field-font",
	"z-scrim",
	"z-drawer",
	"z-dialog",
	"z-panel",
	"z-menu",
	"z-tooltip",
	"z-toast",
	"z-notice",
];

function theme(selector: ":root" | ".dark") {
	const start = css.indexOf(`\n\t${selector} {`);
	expect(start).toBeGreaterThan(-1);
	return css.slice(start, css.indexOf("\n\t}", start));
}

describe("the shared UI kit tokens", () => {
	it.each(themeTokens)("--%s is defined in both themes", (token) => {
		for (const selector of [":root", ".dark"] as const) {
			expect(theme(selector)).toContain(`--${token}:`);
		}
	});

	it.each(sharedTokens)("--%s is inherited by both themes", (token) => {
		expect(theme(":root")).toContain(`--${token}:`);
	});
});
