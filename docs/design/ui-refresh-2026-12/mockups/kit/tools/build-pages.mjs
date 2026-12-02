// Builds ../template.html, ../gallery.html and ../README.md from tools/src.
//
//   node tools/build-pages.mjs
//
// One source of truth: the chrome partials in tools/src/partials/*.html are used by the
// template, by the gallery and (as code blocks) by the README, so what the README tells a page
// agent to copy is exactly what the gallery renders and the verifier tests.
//
// Directives in the .src files:
//   <!--@partial name key="value" ...-->   the partial, with {{key}} replaced (defaults in the
//                                          partial's first line: <!--defaults key="value" ...-->)
//   <!--@include path-->                   a file under tools/src, expanded in place
//   {{partial:name}}  (README only)        the partial as a fenced html block, defaults applied
//   {{icons}}         (README only)        the icon names icons.js knows
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, "src");
const OUT = path.resolve(here, "..");

function parseArgs(str) {
	const out = {};
	for (const m of (str || "").matchAll(/([\w-]+)="([^"]*)"/g)) out[m[1]] = m[2];
	return out;
}

let README_MODE = false;

function readPartial(name, args = {}) {
	const file = path.join(SRC, "partials", `${name}.html`);
	if (!fs.existsSync(file)) throw new Error(`no partial "${name}"`);
	let text = fs.readFileSync(file, "utf8");
	let defaults = {};
	text = text.replace(/^<!--defaults\s+([\s\S]*?)-->\s*\n/, (_, a) => {
		defaults = parseArgs(a);
		return "";
	});
	// Lines between <!--readme-skip--> and <!--/readme-skip--> are repeated rows: the README shows a comment instead.
	// On a page the rows stay (only the markers go); in the README they become one comment.
	text = text.replace(/^([ \t]*)<!--readme-skip-->\n([\s\S]*?)^[ \t]*<!--\/readme-skip-->\n?/gm, (_, indent, inner) =>
		README_MODE ? `${indent}<!-- ... more rows like the ones above ... -->\n` : inner,
	);
	const all = { ...defaults, ...args };
	text = text.replace(/\{\{([\w-]+)\}\}/g, (_, k) => (k in all ? all[k] : ""));
	return expand(text.replace(/\s+$/, ""), 0);
}

function indentBlock(text, indent) {
	return text
		.split("\n")
		.map((l) => (l.length ? indent + l : l))
		.join("\n");
}

function expand(text, depth) {
	if (depth > 6) throw new Error("directives nested too deep");
	text = text.replace(/^([ \t]*)<!--@partial\s+([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*-->/gm, (_, indent, name, a) => {
		const args = parseArgs(a);
		// in the README a nested partial that is printed elsewhere becomes a one-line comment
		if (README_MODE && args.readme) return `${indent}<!-- ${args.readme} -->`;
		return indentBlock(readPartial(name, args), indent);
	});
	text = text.replace(/^([ \t]*)<!--@include\s+([\w./-]+)\s*-->/gm, (_, indent, rel) => {
		const f = path.join(SRC, rel);
		if (!fs.existsSync(f)) throw new Error(`no include "${rel}"`);
		return indentBlock(expand(fs.readFileSync(f, "utf8").replace(/\s+$/, ""), depth + 1), indent);
	});
	return text;
}

// ---- HTML pages ----
for (const [src, out] of [
	["template.src.html", "template.html"],
	["gallery.src.html", "gallery.html"],
]) {
	const text = expand(fs.readFileSync(path.join(SRC, src), "utf8"), 0);
	const left = text.match(/<!--@[^>]*-->/g);
	if (left) throw new Error(`${out}: directive not expanded (it must start its own line): ${left[0]}`);
	if (/\{\{[\w-]+\}\}/.test(text)) throw new Error(`${out}: an unreplaced {{placeholder}} is left`);
	fs.writeFileSync(path.join(OUT, out), text);
	console.log(`wrote ${out}: ${(text.length / 1024).toFixed(0)} KB, ${text.split("\n").length} lines`);
}

// ---- README ----
let readme = fs.readFileSync(path.join(SRC, "README.src.md"), "utf8");
README_MODE = true;
readme = readme.replace(/\{\{partial:([\w-]+)\}\}/g, (_, name) => `\`\`\`html\n${readPartial(name)}\n\`\`\``);
README_MODE = false;
const iconNames = fs.existsSync(path.join(here, "icon-names.txt"))
	? fs.readFileSync(path.join(here, "icon-names.txt"), "utf8").trim().split("\n")
	: [];
readme = readme.replace("{{icons}}", iconNames.map((n) => `\`${n}\``).join(" "));
fs.writeFileSync(path.join(OUT, "README.md"), readme);
console.log(`wrote README.md: ${(readme.length / 1024).toFixed(0)} KB, ${readme.split("\n").length} lines`);
