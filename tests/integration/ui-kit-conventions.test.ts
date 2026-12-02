// @vitest-environment jsdom
// @always-run: guards the shared tokens and class contracts consumed by CSS and Tailwind.
import { readdirSync, readFileSync } from "node:fs";

import { parse } from "postcss";
import { compile } from "svelte/compiler";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app.css", "utf8");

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
			const sheet = parse(readFileSync(`src/${path}`, "utf8"));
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
			readFileSync("src/lib/styles/kit/80-lists.css", "utf8"),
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
			readFileSync("src/lib/styles/kit/80-lists.css", "utf8"),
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
		const sheet = readFileSync("src/lib/styles/kit/80-lists.css", "utf8");
		expect(sheet).toMatch(/\.list-snip mark\s*{/);
		expect(sheet).not.toMatch(/^mark\s*{/m);
	});
});

const dialogNames = new Set(["alert", "confirm", "prompt"]);
const dialogCallCandidate = /\b(?:alert|confirm|prompt)\s*(?:\?\.\s*)?\(/;

function findNativeDialogs(source: string): string[] {
	const options: ts.CompilerOptions = { noLib: true, noResolve: true };
	const filename = "dialog-scan.ts";
	const file = ts.createSourceFile(
		filename,
		source,
		ts.ScriptTarget.Latest,
		true,
	);
	const host = ts.createCompilerHost(options);
	host.getSourceFile = (name) => (name === filename ? file : undefined);
	const checker = ts.createProgram([filename], options, host).getTypeChecker();
	const calls: string[] = [];

	function visit(node: ts.Node) {
		if (ts.isCallExpression(node)) {
			const callee = node.expression;
			if (
				ts.isPropertyAccessExpression(callee) &&
				ts.isIdentifier(callee.expression) &&
				callee.expression.text === "window" &&
				dialogNames.has(callee.name.text)
			) {
				calls.push(callee.getText(file));
			}
			if (
				ts.isIdentifier(callee) &&
				dialogNames.has(callee.text) &&
				!checker.getSymbolAtLocation(callee)
			) {
				calls.push(callee.text);
			}
		}
		ts.forEachChild(node, visit);
	}
	visit(file);
	return calls;
}

describe("browser pop-ups", () => {
	it("reads real calls and respects local bindings", () => {
		expect(
			findNativeDialogs(`
			// alert("in a comment")
			const sample = "prompt('in a string')";
			window.confirm("global");
			{ const confirm = () => true; confirm(); }
			confirm("global");
			function ask(prompt: () => void) { prompt(); }
		`),
		).toEqual(["window.confirm", "confirm"]);
	});

	it("uses Alfy's own dialogs and toasts in browser code", () => {
		const violations: string[] = [];
		for (const root of [
			"src/lib/components",
			"src/routes",
			"src/lib/client",
			"src/lib/stores",
		]) {
			for (const entry of readdirSync(root, {
				recursive: true,
				withFileTypes: true,
			})) {
				if (
					!entry.isFile() ||
					!/\.(?:js|ts|svelte)$/.test(entry.name) ||
					/\.test\./.test(entry.name)
				)
					continue;
				const path = `${entry.parentPath}/${entry.name}`;
				const source = readFileSync(path, "utf8");
				if (!dialogCallCandidate.test(source)) continue;
				// The Svelte compiler preserves calls and local bindings from both
				// the script and the template, including event-handler snippets.
				const script = path.endsWith(".svelte")
					? compile(source, { filename: path }).js.code
					: source;
				for (const call of findNativeDialogs(script))
					violations.push(`${path}: ${call}()`);
			}
		}
		expect(violations).toEqual([]);
	});
});
