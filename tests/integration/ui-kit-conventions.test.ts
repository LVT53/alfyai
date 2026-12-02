// @always-run: guards the shared tokens and class contracts consumed by CSS and Tailwind.
import { readFileSync } from "node:fs";
import { parse } from "postcss";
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
	"kit-avatar-bg",
	"kit-avatar-ink",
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

const kitFamilies = {
	"70-states.css": [
		"skeleton skeleton-line skeleton-line--title skeleton-block skeleton-circle skeleton-row skeleton-lead",
		"progress progress-bar progress--sm progress--warning progress--danger progress--indeterminate",
		"empty empty--compact empty-icon empty-title empty-text empty-actions empty-line",
		"cant-open cant-open--card cant-open-line cant-open-actions state-host",
		"dots step-dots step-dot",
	],
	"80-lists.css": [
		"list list-row list-main list-lead list-text list-title list-meta list-snip list-time list-trail",
		"list-row--pick list-row--option list-row--lg list-row--child list-row--compact list-row--wrap list-main--static",
		"list-thumb list-lead--thumb list-dur list-check hover-host hover-show",
		"list-more list-more--start list-more-count list-tools section-head section-head--inset section-title section-count section-action",
		"toolbar toolbar-count toolbar--floating toolbar--dock toolbar--pill toolbar--overlay toolbar--top toolbar--bar toolbar-sep toolbar-value",
		"inline-edit inline-edit--title tab-strip tab-strip-item tab-strip-main tab-strip-more",
		"table-wrap table-wrap--framed table table--fixed table--compact table-num table-sort",
		"tile tile--sm tile--md tile--lg tile--accent tile--danger tile--warning tile--success tile--ghost avatar avatar--md avatar--lg",
		"card card--elevated card--danger card--flush card-head card-title card-desc",
		"clamp phone-hide phone-only cols-2 icon--accent icon--muted arrive",
	],
};

describe("the shared UI kit lists and states", () => {
	it.each(Object.entries(kitFamilies))(
		"%s ships the documented classes",
		(file, groups) => {
			const path = `./lib/styles/kit/${file}`;
			expect(
				css.includes(`@import "${path}" layer(components);`),
				`missing app.css import for ${file}`,
			).toBe(true);
			const sheet = parse(
				readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8"),
			);
			const classes = new Set<string>();
			sheet.walkRules(({ selector }) => {
				for (const match of selector.matchAll(/\.([a-z][\w-]*)/g)) {
					classes.add(match[1]);
				}
			});
			expect(
				groups
					.flatMap((group) => group.split(" "))
					.filter((name) => !classes.has(name)),
			).toEqual([]);
		},
	);

	it("keeps the dock's entering transition interruptible by reduced motion", () => {
		const sheet = parse(
			readFileSync(
				new URL("../../src/lib/styles/kit/80-lists.css", import.meta.url),
				"utf8",
			),
		);
		const entering =
			".toolbar:where([data-kit]).toolbar--dock:where(:not([hidden]))";
		const dock = ".toolbar:where([data-kit]).toolbar--dock";
		expect(
			sheet.nodes.some(
				(node) => node.type === "rule" && node.selector === entering,
			),
		).toBe(true);
		const reduced = sheet.nodes.find(
			(node) =>
				node.type === "atrule" &&
				node.name === "media" &&
				node.params === "(prefers-reduced-motion: reduce)",
		);
		expect(reduced?.toString()).toContain(`${dock} {
		transition: none;`);
	});

	it("gives listboxes a keyboard cursor while focus stays on the combobox", () => {
		const sheet = parse(
			readFileSync(
				new URL("../../src/lib/styles/kit/80-lists.css", import.meta.url),
				"utf8",
			),
		);
		const keyboardOption =
			":where(.list[data-list-keyboard]) > .list-row--option.is-active";
		expect(
			sheet.nodes.some(
				(node) =>
					node.type === "rule" && node.selectors.includes(keyboardOption),
			),
		).toBe(true);
	});

	it("scopes highlighted text to result snippets", () => {
		const sheet = readFileSync(
			new URL("../../src/lib/styles/kit/80-lists.css", import.meta.url),
			"utf8",
		);
		expect(sheet).toMatch(/\.list-snip mark\s*{/);
		expect(sheet).not.toMatch(/^mark\s*{/m);
	});
});
