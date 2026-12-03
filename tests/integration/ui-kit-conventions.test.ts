// @vitest-environment jsdom
// @always-run: guards shared UI contracts and scans source outside Vitest’s import graph.
import { readdirSync, readFileSync } from "node:fs";

import { type ChildNode, parse, type Rule } from "postcss";
import type { AST } from "svelte/compiler";
import { compile, parse as parseComponent, parseCss } from "svelte/compiler";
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
	it("defines every custom property used without a fallback", () => {
		const definitions = new Set<string>();
		const references = new Map<string, Set<string>>();
		for (const entry of readdirSync("src", {
			recursive: true,
			withFileTypes: true,
		})) {
			if (
				!entry.isFile() ||
				!/\.(?:css|svelte|ts|js|html)$/.test(entry.name) ||
				/\.(?:test|spec)\./.test(entry.name)
			)
				continue;
			const file = `${entry.parentPath}/${entry.name}`;
			const source = readFileSync(file, "utf8").replace(
				/\/\*[\s\S]*?\*\//g,
				"",
			);
			for (const pattern of [
				/(--[\w-]+)\s*:/g,
				/style:(--[\w-]+)\s*=/g,
				/\.setProperty\(\s*["'](--[\w-]+)["']/g,
			]) {
				for (const match of source.matchAll(pattern)) definitions.add(match[1]);
			}
			for (const [, token] of source.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
				const files = references.get(token) ?? new Set<string>();
				files.add(file);
				references.set(token, files);
			}
		}
		expect(
			[...references]
				.filter(([token]) => !definitions.has(token))
				.map(([token, files]) => `${token} in ${[...files].join(", ")}`),
		).toEqual([]);
	});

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
		let interrupts = false;
		sheet.walkAtRules("media", (rule) => {
			if (rule.params !== "(prefers-reduced-motion: reduce)") return;
			rule.walkRules((selector) => {
				if (!selector.selectors.includes(dock)) return;
				selector.walkDecls("transition", ({ value }) => {
					if (value === "none") interrupts = true;
				});
			});
		});
		expect(interrupts).toBe(true);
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
});

type Finding = {
	kind: "restyle" | "family" | "dialog" | "colour" | "layer";
	selector: string;
	detail: string;
};
type FindingsByFile = Record<string, Finding[]>;

const KIT_DIR = "src/lib/styles/kit";
const BASELINE_PATH = "tests/integration/ui-kit-baseline.json";

// Placement and kit parameters from mockups/kit/tools/check-pages.mjs.
const PARAMS = new Set([
	"--dialog-w",
	"--section-body-w",
	"--section-index-w",
	"--section-index-top",
	"--control-w",
	"--popover-w",
	"--layer-top",
	"--row-h",
	"--w",
	"--h",
	"--size",
	"--gap",
	"--col",
	"--cols",
	"--lines",
	"--panel-w",
	"--notice-w",
	"--stage-w",
	"--stage-h",
	"--app-top-row",
	"--icon-size",
	"--tone",
	"--value",
	"--list-more-indent",
	"--fw",
	"--grow-pad",
	"--sel-x",
	"--sel-y",
]);
const PLACEMENT = [
	/^margin(-|$)/,
	/^grid-(column|row|area)$/,
	/^order$/,
	/^(align|justify|place)-self$/,
	/^flex(-grow|-shrink|-basis)?$/,
	/^position$/,
	/^(top|right|bottom|left)$/,
	/^inset(-|$)/,
	/^z-index$/,
	/^visibility$/,
];
const RESERVED_FAMILY =
	/^(?:btn-|(?:input|textarea|select|seg|switch|chip|menu|popover|dialog|toast|notice|list|section-index|stat|meter|legend|chart|data-table|tooltip|field|card|tile|toolbar|table|tab-strip|inline-edit|empty|skeleton)(?:-|$))/;
const STATE_CLASS = /^(?:is-|has-|dark$)/;
const QUOTED_VALUE_OR_URL =
	/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\)/gi;
const HEX_COLOUR = /#[\da-f]{8}\b|#[\da-f]{6}\b|#[\da-f]{4}\b|#[\da-f]{3}\b/gi;

function isPlacement(property: string, value: string) {
	const prop = property.toLowerCase();
	if (prop.startsWith("--")) return PARAMS.has(property);
	if (prop === "display") return value.trim().toLowerCase() === "none";
	return PLACEMENT.some((pattern) => pattern.test(prop));
}

type SelectorShape = { classes: string[]; bare: boolean; ancestors: string[] };

function selectorShapes(selector: AST.CSS.ComplexSelector): SelectorShape[] {
	let shapes: SelectorShape[] = [{ classes: [], bare: false, ancestors: [] }];
	for (const compound of selector.children) {
		const combinator = compound.combinator?.name;
		const insidePrevious = combinator === ">" || combinator === " ";
		shapes = shapes.map(({ ancestors, classes }) => ({
			classes: [],
			bare: false,
			ancestors: insidePrevious ? [...ancestors, ...classes] : ancestors,
		}));
		for (const part of compound.selectors) {
			if (part.type === "ClassSelector") {
				shapes = shapes.map((shape) => ({
					...shape,
					classes: [...shape.classes, part.name],
				}));
			}
			if (part.type === "TypeSelector") {
				shapes = shapes.map((shape) => ({ ...shape, bare: true }));
			}
			if (
				part.type === "PseudoClassSelector" &&
				part.args &&
				["global", "is", "where"].includes(part.name)
			) {
				const options = part.args.children.flatMap(selectorShapes);
				shapes = shapes.flatMap((shape) =>
					options.map((option) => ({
						classes: [...shape.classes, ...option.classes],
						bare: shape.bare || option.bare,
						ancestors: [...shape.ancestors, ...option.ancestors],
					})),
				);
			}
		}
	}
	return shapes;
}

function parseSelectorList(selector: string) {
	const rule = parseCss(`${selector} {}`).children[0];
	if (rule.type !== "Rule")
		throw new Error(`Invalid CSS selector: ${selector}`);
	return rule.prelude.children;
}

type CSSAncestor = { type: string; parent?: CSSAncestor };

function isRule(node: CSSAncestor): node is Rule {
	return node.type === "rule";
}

function nearestRule(node: ChildNode): Rule | undefined {
	for (
		let parent: CSSAncestor | undefined = node.parent;
		parent;
		parent = parent.parent
	) {
		if (isRule(parent)) return parent;
	}
}

function nestingPositions(selector: AST.CSS.ComplexSelector): number[] {
	return selector.children.flatMap((compound) =>
		compound.selectors.flatMap((part) => {
			if (part.type === "NestingSelector") return [part.start];
			if (part.type === "PseudoClassSelector") {
				return part.args?.children.flatMap(nestingPositions) ?? [];
			}
			return [];
		}),
	);
}

function selectorsFor(rule: Rule): string[] {
	const arms = parseSelectorList(rule.selector);
	const parent = nearestRule(rule);
	if (!parent)
		return arms.map(({ start, end }) => rule.selector.slice(start, end).trim());
	return selectorsFor(parent).flatMap((outer) =>
		arms.map((arm) => {
			const inner = rule.selector.slice(arm.start, arm.end);
			const nesting = nestingPositions(arm);
			if (nesting.length === 0) return `${outer} ${inner.trim()}`;
			return nesting
				.reverse()
				.reduce((result, position) => {
					const offset = position - arm.start;
					return `${result.slice(0, offset)}${outer}${result.slice(offset + 1)}`;
				}, inner)
				.trim();
		}),
	);
}

function scanStyles(
	file: string,
	source: string,
	kitClasses: ReadonlySet<string>,
) {
	const findings: Finding[] = [];
	const style = file.endsWith(".svelte")
		? parseComponent(source, { filename: file, modern: true }).css?.content
				.styles
		: source;
	if (!style) return findings;
	const root = parse(style, { from: file });
	const kitClass = (name: string) =>
		kitClasses.has(name) || RESERVED_FAMILY.test(name);
	const shapes = new Map<Rule, Map<string, SelectorShape[]>>();

	root.walkRules((rule) => {
		if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name))
			return;
		const selectors = new Map<string, SelectorShape[]>();
		for (const selector of selectorsFor(rule)) {
			const variants = parseSelectorList(selector).flatMap(selectorShapes);
			selectors.set(selector, variants);
			for (const name of new Set(variants.flatMap(({ classes }) => classes))) {
				if (RESERVED_FAMILY.test(name) && !kitClasses.has(name)) {
					findings.push({ kind: "family", selector, detail: `.${name}` });
				}
			}
		}
		shapes.set(rule, selectors);
	});

	root.walkDecls(({ prop, value, parent }) => {
		if (!parent || parent.type === "root") return;
		const rule = parent.type === "rule" ? parent : nearestRule(parent);
		for (const [selector, variants] of (rule && shapes.get(rule)) ?? []) {
			const stylesKitPiece = variants.some(
				({ classes, bare, ancestors }) =>
					classes.some(kitClass) ||
					(bare && classes.length === 0 && ancestors.some(kitClass)),
			);
			if (stylesKitPiece && !isPlacement(prop, value)) {
				findings.push({ kind: "restyle", selector, detail: prop });
			}
		}
		const selector =
			rule?.selector ??
			(parent.type === "atrule"
				? `@${parent.name} ${parent.params}`.trim()
				: "<stylesheet>");
		for (const [colour] of value
			.replace(QUOTED_VALUE_OR_URL, "")
			.matchAll(HEX_COLOUR)) {
			findings.push({ kind: "colour", selector, detail: `${prop}: ${colour}` });
		}
		if (
			prop.toLowerCase() === "z-index" &&
			/^[+-]?\d+$/.test(value) &&
			Number(value) >= 50
		) {
			findings.push({ kind: "layer", selector, detail: `z-index: ${value}` });
		}
	});
	return findings;
}

function readKitClasses() {
	const classes = new Set<string>();
	for (const name of readdirSync(KIT_DIR).filter((file) =>
		file.endsWith(".css"),
	)) {
		const root = parse(readFileSync(`${KIT_DIR}/${name}`, "utf8"));
		root.walkRules((rule) => {
			if (
				rule.parent?.type === "atrule" &&
				/keyframes$/i.test(rule.parent.name)
			)
				return;
			for (const shape of parseSelectorList(rule.selector).flatMap(
				selectorShapes,
			)) {
				for (const name of shape.classes) {
					if (!STATE_CLASS.test(name)) classes.add(name);
				}
			}
		});
	}
	return classes;
}

function scanApp(): FindingsByFile {
	const kitClasses = readKitClasses();
	const findings: FindingsByFile = {};
	const entries = readdirSync("src", { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => `${entry.parentPath}/${entry.name}`)
		.sort();
	for (const file of entries) {
		const styles =
			/\.(css|svelte)$/.test(file) &&
			file !== "src/app.css" &&
			!file.startsWith(`${KIT_DIR}/`);
		const dialogs =
			/^src\/(?:lib\/(?:components|client|stores)\/|routes\/)/.test(file) &&
			/\.(js|ts|svelte)$/.test(file) &&
			!/\.(test|spec)\./.test(file);
		if (!styles && !dialogs) continue;
		const source = readFileSync(file, "utf8");
		const found =
			styles && (!file.endsWith(".svelte") || source.includes("<style"))
				? scanStyles(file, source, kitClasses)
				: [];
		if (dialogs && dialogCallCandidate.test(source)) {
			// Compiling preserves template calls and local bindings, including event-handler snippets.
			const script = file.endsWith(".svelte")
				? compile(source, { filename: file }).js.code
				: source;
			for (const name of findNativeDialogs(script)) {
				found.push({
					kind: "dialog",
					selector: `${name}()`,
					detail: "Use the app dialog, sheet, or toast",
				});
			}
		}
		if (found.length) findings[file] = found;
	}
	return findings;
}

function formatFindings(files: FindingsByFile) {
	return Object.entries(files).flatMap(([file, entries]) =>
		entries.map(
			({ kind, selector, detail }) =>
				`${file}: ${kind} ${selector} (${detail})`,
		),
	);
}

function excessFindings(observed: string[], allowed: string[]) {
	const counts = new Map<string, number>();
	for (const finding of allowed)
		counts.set(finding, (counts.get(finding) ?? 0) + 1);
	return observed.filter((finding) => {
		const remaining = counts.get(finding) ?? 0;
		if (remaining > 0) counts.set(finding, remaining - 1);
		return remaining === 0;
	});
}

function compareBaseline(baseline: FindingsByFile, observed: FindingsByFile) {
	const expected = formatFindings(baseline);
	const actual = formatFindings(observed);
	return {
		added: excessFindings(actual, expected),
		stale: excessFindings(expected, actual),
	};
}

it("keeps feature styles and browser dialogs within the UI kit rules", () => {
	const observed = scanApp();
	// Each row is [kind, selector, detail]. Keeping repetitions prevents a second
	// identical violation from disappearing into an existing baseline entry.
	const entries = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<
		string,
		Array<[Finding["kind"], string, string]>
	>;
	const baseline = Object.fromEntries(
		Object.entries(entries).map(([file, rows]) => [
			file,
			rows.map(([kind, selector, detail]) => ({ kind, selector, detail })),
		]),
	);
	expect(
		compareBaseline(baseline, observed),
		"Fix new findings in the kit owner and remove stale entries from ui-kit-baseline.json.",
	).toEqual({ added: [], stale: [] });
});

describe("feature CSS guardrails", () => {
	it("rejects local restyles, new family members, bare descendants and literals", () => {
		const source = `
			<!-- <style>.btn-primary { padding: 1px }</style> -->
			<style>
				.btn-primary { padding: 3px }
				:global(.menu > a:hover) { color: var(--text-primary) }
				@media (width < 400px) {
					.btn-invented { margin: 0 }
					.panel { color: var(--ink, #1234); z-index: +050 }
				}
			</style>`;
		const findings = scanStyles(
			"src/Example.svelte",
			source,
			new Set(["btn-primary", "menu"]),
		);
		expect(findings.map(({ kind, selector }) => [kind, selector])).toEqual([
			["family", ".btn-invented"],
			["restyle", ".btn-primary"],
			["restyle", ":global(.menu > a:hover)"],
			["colour", ".panel"],
			["layer", ".panel"],
		]);
	});

	it("allows placement, named descendants, token references and strings", () => {
		const source = `
			.btn-primary { margin-inline: 8px; grid-area: actions; --control-w: 40px; display: none }
			.menu > .custom { padding: 3px }
			.menu + a { padding: 3px }
			.custom:not(.btn-primary) { padding: 3px }
			.custom { content: "#abcd"; fill: url(#abcdef); color: var(--ink); z-index: 49 }
		`;
		expect(
			scanStyles("src/example.css", source, new Set(["btn-primary", "menu"])),
		).toEqual([]);
	});

	it("reads each selector arm and rejects nested restyles", () => {
		const source = `
			:is(.btn-primary, .custom), [title=".menu"] { padding: 1px }
			.menu { & > button { padding: 3px } }
			.menu > :is(a, .custom) { padding: 3px }
			.tile { @media (width < 400px) { &.selected { display: grid } } }
		`;
		expect(
			scanStyles(
				"src/example.css",
				source,
				new Set(["btn-primary", "menu", "tile"]),
			).map(({ selector }) => selector),
		).toEqual([
			":is(.btn-primary, .custom)",
			".menu > button",
			".menu > :is(a, .custom)",
			".tile.selected",
		]);
	});

	it("rejects both new and stale entries, including a duplicate occurrence", () => {
		const kind = "restyle" as const;
		const existing = { kind, selector: ".btn-primary", detail: "padding" };
		const retired = { kind, selector: ".menu", detail: "color" };
		const file = "src/example.css";
		expect(
			compareBaseline(
				{ [file]: [existing, retired] },
				{ [file]: [existing, existing] },
			),
		).toEqual({
			added: [`${file}: restyle .btn-primary (padding)`],
			stale: [`${file}: restyle .menu (color)`],
		});
	});
});
