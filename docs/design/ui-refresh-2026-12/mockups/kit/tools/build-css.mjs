// Builds ../kit.css from tools/src/css/*.css (concatenated in file order).
//
//   node tools/build-css.mjs
//
// What it adds to the sources:
//  1. The dark tokens, written once in an `@kit-dark { ... }` block, become
//       @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }
//       :root[data-theme="dark"] { ... }
//     (identical declarations) plus [data-theme-scope="dark"|"light"], which restate every
//     colour token so one subtree (a frame) can be forced to a theme.
//  2. The four fonts as base64 data URIs in @font-face rules, appended at the END of the
//     file so the top of kit.css stays readable. Only Google Fonts may load from outside
//     when the pages are published, so nothing here points at a URL.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(here, "src", "css");
const OUT = path.resolve(here, "..", "kit.css");
const FONT_DIR =
	process.env.ALFY_FONTS ||
	decodeURIComponent(new URL("../../../../../../static/fonts", import.meta.url).pathname);

const FONTS = [
	{ family: "Nimbus Sans L", file: "NimbusSanL-Regular.woff2", weight: 400, style: "normal" },
	{ family: "Nimbus Sans L", file: "NimbusSanL-RegularItalic.woff2", weight: 400, style: "italic" },
	{ family: "Nimbus Sans L", file: "NimbusSanL-Bold.woff2", weight: 700, style: "normal" },
	{ family: "Libre Baskerville", file: "LibreBaskerville-Regular.woff2", weight: 400, style: "normal" },
];

// ---- tiny CSS helpers (no dependencies) ----
function matchBrace(s, open) {
	let depth = 0;
	let inStr = null;
	for (let i = open; i < s.length; i++) {
		const c = s[i];
		if (inStr) {
			if (c === "\\") i++;
			else if (c === inStr) inStr = null;
			continue;
		}
		if (c === "/" && s[i + 1] === "*") {
			const end = s.indexOf("*/", i + 2);
			i = end < 0 ? s.length : end + 1;
			continue;
		}
		if (c === '"' || c === "'") inStr = c;
		else if (c === "{") depth++;
		else if (c === "}") {
			depth--;
			if (depth === 0) return i;
		}
	}
	throw new Error("unbalanced braces");
}

function stripComments(s) {
	return s.replace(/\/\*[\s\S]*?\*\//g, "");
}

// Split a declaration list on `;` that are not inside () or quotes.
function declarations(body) {
	const out = [];
	let cur = "";
	let depth = 0;
	let inStr = null;
	const clean = stripComments(body);
	for (let i = 0; i < clean.length; i++) {
		const c = clean[i];
		if (inStr) {
			cur += c;
			if (c === "\\") cur += clean[++i];
			else if (c === inStr) inStr = null;
			continue;
		}
		if (c === '"' || c === "'") {
			inStr = c;
			cur += c;
		} else if (c === "(") {
			depth++;
			cur += c;
		} else if (c === ")") {
			depth--;
			cur += c;
		} else if (c === ";" && depth === 0) {
			if (cur.trim()) out.push(cur.trim());
			cur = "";
		} else cur += c;
	}
	if (cur.trim()) out.push(cur.trim());
	return out.map((d) => {
		const i = d.indexOf(":");
		return { prop: d.slice(0, i).trim(), value: d.slice(i + 1).trim().replace(/\s+/g, " ") };
	});
}

const isColourToken = (d) =>
	d.prop.startsWith("--") && /#[0-9a-f]{3,8}\b|rgba?\(|color-mix\(|var\(--/i.test(d.value);
const fmt = (ds, indent) => ds.map((d) => `${indent}${d.prop}: ${d.value};`).join("\n");

// ---- read and concatenate the sources ----
const files = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith(".css")).sort();
let css = files.map((f) => `/* ---- ${f} ---- */\n${fs.readFileSync(path.join(SRC_DIR, f), "utf8")}`).join("\n");

// ---- light tokens: the first :root block ----
const rootAt = css.indexOf(":root {");
const rootOpen = css.indexOf("{", rootAt);
const rootClose = matchBrace(css, rootOpen);
const light = declarations(css.slice(rootOpen + 1, rootClose));

// ---- dark tokens ----
const darkAt = css.indexOf("@kit-dark {");
if (darkAt < 0) throw new Error("no @kit-dark block");
const darkOpen = css.indexOf("{", darkAt);
const darkClose = matchBrace(css, darkOpen);
const dark = declarations(css.slice(darkOpen + 1, darkClose));
const darkMap = new Map(dark.map((d) => [d.prop, d.value]));

// the full dark set: every light token, with the dark values laid over it
const lightColourTokens = light.filter(isColourToken);
const fullLight = lightColourTokens;
const fullDark = lightColourTokens.map((d) => ({ prop: d.prop, value: darkMap.get(d.prop) ?? d.value }));
for (const d of dark) if (!fullDark.some((x) => x.prop === d.prop)) fullDark.push(d);

const unknown = dark.filter((d) => !light.some((l) => l.prop === d.prop)).map((d) => d.prop);
if (unknown.length) console.log(`note: dark-only tokens (no light twin): ${unknown.join(", ")}`);

const generated = `/* ---- generated: dark tokens (from @kit-dark) ---- */
@media (prefers-color-scheme: dark) {
	:root:not([data-theme="light"]) {
${fmt(dark, "\t\t")}
		color-scheme: dark;
	}
}
:root[data-theme="dark"] {
${fmt(dark, "\t")}
	color-scheme: dark;
}
/* Force one subtree (a frame) to a theme: <div class="frame-phone" data-theme-scope="dark"> */
[data-theme-scope="dark"] {
${fmt(fullDark, "\t")}
	color-scheme: dark;
	background-color: var(--bg-primary);
	color: var(--text-primary);
}
[data-theme-scope="light"] {
${fmt(fullLight, "\t")}
	color-scheme: light;
	background-color: var(--bg-primary);
	color: var(--text-primary);
}`;
css = css.slice(0, darkAt) + generated + css.slice(darkClose + 1);

// ---- fonts, last ----
const b64 = (f) => fs.readFileSync(path.join(FONT_DIR, f)).toString("base64");
const fontCss = FONTS.map(
	(f) =>
		`@font-face {\n\tfont-family: "${f.family}";\n\tfont-style: ${f.style};\n\tfont-weight: ${f.weight};\n\tfont-display: swap;\n\tsrc: url("data:font/woff2;base64,${b64(f.file)}") format("woff2");\n}`,
).join("\n");

const banner = `/* AlfyAI mockup kit: kit.css
 * GENERATED by tools/build-css.mjs from tools/src/css/*.css. Do not edit by hand.
 * Tokens ported from the app (src/app.css), same names. Light values on :root; dark under
 * prefers-color-scheme and :root[data-theme="dark"]. No component rule uses a literal colour.
 * The fonts (Nimbus Sans L regular, italic, bold; Libre Baskerville regular) are embedded as
 * data URIs in the last block of this file.
 */
`;
const out = `${banner}${css}\n\n/* ---- generated: fonts (base64, from static/fonts) ---- */\n${fontCss}\n`;
fs.writeFileSync(OUT, out);
console.log(`wrote ${OUT}: ${(out.length / 1024).toFixed(0)} KB (${files.length} source files, ${light.length} light tokens, ${dark.length} dark overrides)`);
