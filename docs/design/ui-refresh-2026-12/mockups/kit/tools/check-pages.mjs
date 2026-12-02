// check-pages: fails when a PAGE restyles a kit piece. The kit is the single source of every shared piece; a page
// may arrange kit pieces (place them) and style pieces of its own under its own class prefix, nothing else.
//
//   node tools/check-pages.mjs [page ...]        (default: every page folder next to kit/)
//   node tools/check-pages.mjs --list-classes    (print the kit's class set and stop)
//
// It reads, per page: the page's CSS files and the inline <style> of index.html (not a copy of a CSS file that a
// build script pasted into index.html), plus the markup the page builds (index.html, *.js, *.mjs: HTML in template
// strings counts). One line per finding (file:line, the rule, what), then a count per page. Exit 1 on any finding.
//
// A finding is
//  restyle   a rule whose subject (the rightmost compound) carries a kit class, or is a bare element inside a kit
//            piece, and declares anything beyond placement (below)
//  beside    a page class on the same element as a kit class (in the markup) whose rule declares restyling properties
//  inline    style="..." on a kit-class element, other than placement or a documented kit parameter
//  colour    a literal colour in page CSS
//  important !important in page CSS
//  motion    an @media (prefers-reduced-motion) block or a .reduce-motion selector (the kit already stops motion)
//  family    a class in a kit family (sb-, list-, toolbar-, ...) defined by the page that the kit does not have
//
// Placement (allowed on a kit piece): margin*, grid-column, grid-row, grid-area, order, align-self, justify-self,
// place-self, flex, flex-grow, flex-shrink, flex-basis, position, top, right, bottom, left, inset*, z-index,
// visibility, display: none, and the kit's documented custom-property parameters.
// A rule can be exempted on purpose with a comment just before it: /* check-pages: ok colour (why) */, ok restyle,
// ok important, ok motion, ok family.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(here, "..");
const MOCKUPS = path.resolve(KIT, "..");
const require = createRequire(decodeURIComponent(new URL("../../../../../../package.json", import.meta.url).pathname));
const postcss = require("postcss");

const PAGES = ["nav", "search", "chat", "files", "prefs", "slides", "composer", "notices", "activity", "document", "board", "public", "home"];
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const pages = args.length ? args : PAGES.filter((p) => fs.existsSync(path.join(MOCKUPS, p, "index.html")));

// ---------------------------------------------------------------- the kit's classes
const kitCss = fs.readFileSync(path.join(KIT, "kit.css"), "utf8").replace(/data:font\/woff2;base64,[A-Za-z0-9+/=]+/g, "");
const kitClasses = new Set([...kitCss.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
// harness classes (kit-*, frame-*, shot, compare...) belong to the mockup harness: a page may place and use them
const HARNESS = /^(kit-|frame-|g-|spec-|unified-|today|compare|show-hit|shot$|is-|has-|icon|data-)/;
const isKit = (c) => kitClasses.has(c) && !HARNESS.test(c);
if (process.argv.includes("--list-classes")) {
	console.log([...kitClasses].filter(isKit).sort().join("\n"));
	process.exit(0);
}
// families: the first segment of a kit class that has at least three members
const stemCount = new Map();
for (const c of kitClasses) {
	if (HARNESS.test(c)) continue;
	const stem = c.split("-")[0];
	stemCount.set(stem, (stemCount.get(stem) || 0) + 1);
}
const FAMILY_STEMS = new Set([...stemCount].filter(([, n]) => n >= 3).map(([s]) => s));
for (const s of ["a", "app", "b", "is", "no", "text", "icon"]) FAMILY_STEMS.delete(s);

// ---------------------------------------------------------------- what a page may do to a kit piece
const PARAMS = new Set(["--dialog-w", "--section-body-w", "--section-index-w", "--section-index-top", "--control-w", "--popover-w", "--layer-top", "--row-h", "--w", "--h", "--size", "--gap", "--col", "--cols", "--lines", "--panel-w", "--notice-w", "--stage-w", "--stage-h", "--app-top-row", "--icon-size", "--tone", "--value", "--list-more-indent", "--fw", "--grow-pad", "--sel-x", "--sel-y"]);
const PLACEMENT = [
	/^margin(-|$)/, /^grid-(column|row|area)$/, /^order$/, /^(align|justify|place)-self$/, /^flex(-grow|-shrink|-basis)?$/,
	/^position$/, /^(top|right|bottom|left)$/, /^inset(-|$)/, /^z-index$/, /^visibility$/,
];
function isPlacement(prop, value) {
	const p = prop.toLowerCase();
	if (p.startsWith("--")) return PARAMS.has(p);
	if (p === "display") return value.trim() === "none";
	return PLACEMENT.some((re) => re.test(p));
}
const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab)\(|(?:^|[\s,(])(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown|silver|gold)(?=[\s,);]|$)/i;

// ---------------------------------------------------------------- selector helpers
function splitTop(sel, sep) {
	const out = [];
	let depth = 0;
	let cur = "";
	for (const ch of sel) {
		if (ch === "(" || ch === "[") depth++;
		else if (ch === ")" || ch === "]") depth--;
		if (depth === 0 && sep.includes(ch)) {
			out.push(cur);
			cur = "";
		} else cur += ch;
	}
	out.push(cur);
	return out;
}
// the compounds of one selector, split on combinators outside brackets
function compounds(sel) {
	const parts = [];
	let depth = 0;
	let cur = "";
	for (let i = 0; i < sel.length; i++) {
		const ch = sel[i];
		if (ch === "(" || ch === "[") depth++;
		else if (ch === ")" || ch === "]") depth--;
		if (depth === 0 && /[\s>+~]/.test(ch)) {
			if (cur) parts.push(cur);
			cur = "";
		} else cur += ch;
	}
	if (cur) parts.push(cur);
	return parts;
}
const stripPseudoGroups = (c) => c.replace(/:(?:not|is|where|has)\((?:[^()]|\([^()]*\))*\)/g, "");
const classesOf = (c) => [...stripPseudoGroups(c).matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]);
const isBareElement = (c) => classesOf(c).length === 0 && !/\[data-device/.test(c) || /^(\*|[a-z][a-z0-9-]*)(::?[\w-]+)*$/i.test(c.replace(/\[[^\]]*\]/g, ""));

// ---------------------------------------------------------------- reading a page
const read = (f) => fs.readFileSync(f, "utf8");
function pageFiles(page) {
	const dir = path.join(MOCKUPS, page);
	const out = { css: [], markup: [] };
	const walk = (d, depth) => {
		for (const e of fs.readdirSync(d, { withFileTypes: true })) {
			if (e.name.startsWith(".") || ["img", "shots", "node_modules", "probe", "tools", "maintenance"].includes(e.name)) continue;
			const f = path.join(d, e.name);
			if (e.isDirectory()) {
				if (depth < 1) walk(f, depth + 1);
			} else if (e.name.endsWith(".css")) out.css.push(f);
			else if (/\.(html|js|mjs)$/.test(e.name) && !e.name.startsWith("_verify")) out.markup.push(f);
		}
	};
	walk(dir, 0);
	return out;
}
// CSS sources: the css files, then the inline <style> of every html file (skipping a pasted copy of a css file)
function cssSources(page, files) {
	const sources = [];
	const cssTexts = files.css.map((f) => read(f));
	for (const f of files.css) sources.push({ file: f, text: read(f), offset: 0 });
	for (const f of files.markup.filter((m) => m.endsWith(".html"))) {
		const html = read(f);
		const re = /<style[^>]*>([\s\S]*?)<\/style>/g;
		let m;
		while ((m = re.exec(html))) {
			const body = m[1];
			if (cssTexts.some((t) => body.includes(t.slice(0, 240).trim()))) continue; // a copy of page.css made by the page's build
			sources.push({ file: f, text: body, offset: html.slice(0, m.index + m[0].indexOf(body)).split("\n").length - 1 });
		}
	}
	return sources;
}

const rel = (f) => path.relative(MOCKUPS, f);
const findings = new Map(); // page -> [{where, kind, msg}]
const add = (page, file, line, kind, msg) => {
	if (!findings.has(page)) findings.set(page, []);
	findings.get(page).push({ file: rel(file), line, kind, msg });
};

for (const page of pages) {
	const files = pageFiles(page);
	const sources = cssSources(page, files);
	const rules = []; // {file, line, subjectClasses, subjectBare, ancestorKit, decls, selector}
	const localClasses = new Set();

	for (const src of sources) {
		let root;
		try {
			root = postcss.parse(src.text);
		} catch (e) {
			add(page, src.file, 1, "parse", `could not parse the CSS: ${e.message}`);
			continue;
		}
		root.walkAtRules((at) => {
			if (/^(keyframes|-webkit-keyframes|font-face)$/i.test(at.name)) return;
			if (at.name === "media" && /prefers-reduced-motion/.test(at.params) && !allowed(at, "motion"))
				add(page, src.file, at.source.start.line + src.offset, "motion", "@media (prefers-reduced-motion): the kit already stops animation and zeroes transitions");
		});
		root.walkRules((rule) => {
			if (rule.parent && rule.parent.type === "atrule" && /keyframes/i.test(rule.parent.name)) return;
			const line = rule.source.start.line + src.offset;
			const decls = [];
			rule.walkDecls((d) => decls.push({ prop: d.prop, value: d.value, important: d.important, line: d.source.start.line + src.offset }));
			for (const selector of splitTop(rule.selector, ",").map((s) => s.trim()).filter(Boolean)) {
				const comps = compounds(selector);
				const subject = comps[comps.length - 1] || "";
				const subjectClasses = classesOf(subject);
				for (const c of subjectClasses) if (!kitClasses.has(c)) localClasses.add(c);
				rules.push({ file: src.file, line, selector, subject, subjectClasses, comps, decls, rule });
				if (/\.reduce-motion\b/.test(selector) && !allowed(rule, "motion")) add(page, src.file, line, "motion", `${selector}: the kit already stops motion under .reduce-motion`);
			}
			for (const d of decls) {
				if (d.important && !allowed(rule, "important")) add(page, src.file, d.line, "important", `!important on ${d.prop} in ${rule.selector}`);
				if (!d.prop.startsWith("--") && LITERAL.test(d.value.replace(/var\([^)]*\)/g, "").replace(/url\([^)]*\)/g, "")) && !allowed(rule, "colour"))
					add(page, src.file, d.line, "colour", `literal colour in ${rule.selector}: ${d.prop}: ${d.value.slice(0, 50)}`);
			}
		});
	}

	// ---- restyle: subject carries a kit class (or a bare element sits inside a kit piece) and declares more than placement
	const seen = new Set();
	for (const r of rules) {
		const kitSubject = r.subjectClasses.filter(isKit);
		const kitAncestor = r.comps.slice(0, -1).some((c) => classesOf(c).some(isKit));
		const bareInKit = r.subjectClasses.length === 0 && kitAncestor && /^(\*|[a-z][a-z0-9-]*)/i.test(r.subject);
		if (!kitSubject.length && !bareInKit) continue;
		const bad = r.decls.filter((d) => !isPlacement(d.prop, d.value)).map((d) => d.prop);
		if (!bad.length || allowed(r.rule, "restyle")) continue;
		const key = `${r.file}:${r.line}:${r.selector}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const shown = [...new Set(bad)].slice(0, 5).join(", ") + (new Set(bad).size > 5 ? ", ..." : "");
		add(page, r.file, r.line, "restyle", `${r.selector}  (${shown})`);
	}

	// ---- family: a class in a kit family that the kit does not have
	for (const c of localClasses) {
		const stem = c.split("-")[0];
		if (FAMILY_STEMS.has(stem)) {
			const r = rules.find((x) => x.subjectClasses.includes(c));
			if (r && !allowed(r.rule, "family")) add(page, r.file, r.line, "family", `.${c} is in the kit's ${stem}- family but is not in the kit: promote it or give it the page's own prefix`);
		}
	}

	// ---- markup: beside + inline
	const markup = files.markup.map((f) => ({ file: f, text: read(f) }));
	const besideDone = new Set();
	for (const m of markup) {
		const lines = m.text.split("\n");
		lines.forEach((ln, i) => {
			for (const mm of ln.matchAll(/class=\\?"([^"\\]*)\\?"/g)) {
				const tokens = mm[1].split(/\s+/).filter((t) => t && !/[${}]/.test(t));
				const kit = tokens.filter(isKit);
				const local = tokens.filter((t) => !kitClasses.has(t) && localClasses.has(t));
				if (!kit.length || !local.length) continue;
				for (const lc of local) {
					for (const r of rules) {
						if (!r.subjectClasses.includes(lc) || r.comps.length > 2) continue;
						const bad = r.decls.filter((d) => !isPlacement(d.prop, d.value)).map((d) => d.prop);
						if (!bad.length || allowed(r.rule, "restyle")) continue;
						const key = `${r.file}:${r.line}:${lc}`;
						if (besideDone.has(key)) continue;
						besideDone.add(key);
						add(page, r.file, r.line, "beside", `.${lc} sits beside kit class .${kit[0]} (${rel(m.file)}:${i + 1}) and declares ${[...new Set(bad)].slice(0, 4).join(", ")}`);
					}
				}
			}
			// style="..." on an element that has a kit class
			for (const mm of ln.matchAll(/<[a-z][^<>]*?class=\\?"([^"\\]*)\\?"[^<>]*?style=\\?"([^"\\]*)\\?"|<[a-z][^<>]*?style=\\?"([^"\\]*)\\?"[^<>]*?class=\\?"([^"\\]*)\\?"/gi)) {
				const cls = (mm[1] ?? mm[4] ?? "").split(/\s+/).filter((t) => t && !/[${}]/.test(t));
				const style = mm[2] ?? mm[3] ?? "";
				if (!cls.some(isKit)) continue;
				const bad = style.split(";").map((x) => x.trim()).filter(Boolean).map((x) => x.split(/:(.+)/)).filter(([p, v]) => p && v && !/\$\{/.test(v) && !isPlacement(p.trim(), v.trim())).map(([p]) => p.trim());
				if (bad.length) add(page, m.file, i + 1, "inline", `style="${style.slice(0, 60)}" on .${cls.find(isKit)} (${bad.join(", ")})`);
			}
		});
	}
}

// does a comment just before the node say `check-pages: ok <kind>`?
function allowed(node, kind) {
	const prev = node.prev && node.prev();
	return !!prev && prev.type === "comment" && new RegExp(`check-pages:\\s*ok\\s+(?:[\\w, ]*\\b)?${kind}\\b`).test(prev.text);
}

// ---------------------------------------------------------------- report
let total = 0;
const lines = [];
const counts = [];
for (const page of pages) {
	const list = (findings.get(page) || []).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
	for (const f of list) lines.push(`${f.file}:${f.line}  ${f.kind.padEnd(9)} ${f.msg}`);
	counts.push({ page, n: list.length, byKind: list.reduce((o, f) => ((o[f.kind] = (o[f.kind] || 0) + 1), o), {}) });
	total += list.length;
}
console.log(lines.join("\n"));
console.log(`\ncheck-pages: ${total} finding${total === 1 ? "" : "s"}`);
for (const c of counts) console.log(`  ${c.page.padEnd(10)} ${String(c.n).padStart(3)}  ${Object.entries(c.byKind).map(([k, v]) => `${k} ${v}`).join(", ")}`);
process.exit(total ? 1 : 0);
