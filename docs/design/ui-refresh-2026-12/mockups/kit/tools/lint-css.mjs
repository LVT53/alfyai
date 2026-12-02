// Lints ../kit.css (needs postcss, read from the repo's node_modules; nothing is written there).
//
//   node tools/lint-css.mjs
//
//  - no literal colour in any rule outside the token blocks (hex, rgb(), hsl(), named colours, %23hex in data URIs)
//  - the two dark blocks carry the same declarations
//  - every var(--x) without a fallback is defined somewhere in the file
//  - nothing sizes a root with 100vh / 100dvh
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(decodeURIComponent(new URL("../../../../../../package.json", import.meta.url).pathname));
const postcss = require("postcss");

const file = path.resolve(here, "..", "kit.css");
const root = postcss.parse(fs.readFileSync(file, "utf8"));

const TOKEN_SELECTORS = [
	":root",
	':root:not([data-theme="light"])',
	':root[data-theme="dark"]',
	'[data-theme-scope="dark"]',
	'[data-theme-scope="light"]',
];
const LITERAL =
	/#[0-9a-f]{3,8}\b|%23[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|(?:^|[\s,(])(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown|silver|gold)(?=[\s,);]|$)/i;

let problems = 0;
const fail = (msg) => {
	problems++;
	console.log(`  ✗ ${msg}`);
};

const defined = new Set();
const used = new Map();
const darkBlocks = [];

root.walkRules((rule) => {
	const sel = rule.selector.replace(/\s+/g, " ").trim();
	const inFontFace = rule.parent?.type === "atrule" && rule.parent.name === "font-face";
	const isToken = TOKEN_SELECTORS.includes(sel);
	if (sel === ':root:not([data-theme="light"])' || sel === ':root[data-theme="dark"]') {
		darkBlocks.push(
			rule.nodes
				.filter((n) => n.type === "decl")
				.map((n) => `${n.prop}:${n.value}`)
				.sort()
				.join(";"),
		);
	}
	rule.walkDecls((decl) => {
		if (decl.prop.startsWith("--")) defined.add(decl.prop);
		for (const m of decl.value.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
			if (!m[2]) used.set(m[1], `${sel} { ${decl.prop} }`);
		}
		if (!isToken && !inFontFace && LITERAL.test(decl.value)) {
			fail(`literal colour in "${sel}": ${decl.prop}: ${decl.value.slice(0, 90)}`);
		}
		if (/\b100d?vh\b/.test(decl.value) && /^(?:height|min-height|max-height)$/.test(decl.prop)) {
			fail(`100vh in "${sel}": ${decl.prop}: ${decl.value}`);
		}
	});
});
root.walkAtRules("font-face", (at) => {
	if (/https?:|\/\//.test(at.toString().replace(/data:font\/woff2;base64,[A-Za-z0-9+/=]+/g, ""))) fail("@font-face points at a URL");
});

// Parameters a page sets on the element (style="--cols: 3"). The kit reads one with no fallback on purpose where an unset
// parameter must be invalid, so that the next fallback in the chain applies (stat-row: --cols-min).
const PARAMETERS = new Set(["--cols"]);
for (const [name, where] of used) {
	if (!defined.has(name) && !PARAMETERS.has(name)) fail(`var(${name}) is never defined (used in ${where})`);
}
if (darkBlocks.length !== 2) fail(`expected 2 dark blocks, found ${darkBlocks.length}`);
else if (darkBlocks[0] !== darkBlocks[1]) fail("the two dark blocks differ");

// bare :root must hold the light values
const rootRule = root.nodes.find((n) => n.type === "rule" && n.selector === ":root");
if (!rootRule) fail("no bare :root block");

const bodyBg = root.nodes.find((n) => n.type === "rule" && n.selector === "body");
if (!bodyBg?.nodes.some((n) => n.prop === "background-color" && /^var\(--/.test(n.value))) fail("body's background does not come from a token");

console.log(problems ? `\nlint-css: ${problems} problem(s)` : "lint-css: clean (no literal colours outside tokens, dark blocks identical, every var() defined)");
process.exit(problems ? 1 : 0);
