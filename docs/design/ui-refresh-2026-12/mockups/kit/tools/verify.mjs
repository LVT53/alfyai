// Silent verification of the kit: static lints, then gallery.html and template.html rendered in
// Chromium (Playwright 1.59.1 from the repo's node_modules, the Chromium already installed:
// this never runs `playwright install`) at 1440x900 and 390x844, light and dark.
//
//   export PATH=/opt/homebrew/opt/node@22/bin:$PATH
//   node tools/verify.mjs [--quick]        (--quick: skip the per-topic screenshots)
//
// Exit code 1 when anything fails; every failure is printed once with what it is.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const KIT = path.resolve(here, "..");
const SHOTS = path.join(KIT, "shots");
const require = createRequire(decodeURIComponent(new URL("../../../../../../package.json", import.meta.url).pathname));
const { chromium } = require("playwright");
const QUICK = process.argv.includes("--quick");

const failures = [];
const notes = [];
let checks = 0;
function ok(cond, msg) {
	checks++;
	if (!cond) {
		failures.push(msg);
		console.log(`  ✗ ${msg}`);
	}
	return cond;
}
function note(msg) {
	notes.push(msg);
	console.log(`  · ${msg}`);
}
function section(title) {
	console.log(`\n== ${title}`);
}

fs.mkdirSync(SHOTS, { recursive: true });

/* ---------------------------------------------------------------- 1. static lints */
section("static checks");
try {
	execFileSync("node", [path.join(here, "lint-css.mjs")], { stdio: "pipe" });
	ok(true, "");
	console.log("  ✓ kit.css lint: no literal colours outside tokens, dark blocks identical, every var() defined");
} catch (e) {
	ok(false, `kit.css lint failed:\n${e.stdout?.toString() ?? e.message}`);
}

const css = fs.readFileSync(path.join(KIT, "kit.css"), "utf8");
const js = fs.readFileSync(path.join(KIT, "kit.js"), "utf8");
const iconsJs = fs.readFileSync(path.join(KIT, "icons.js"), "utf8");
const classesInCss = new Set([...css.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
// icons.js is a browser script that also sets module.exports; run it in a sandbox, because inside the repo
// (package.json "type": "module") require() would load it as ESM, where `module` does not exist.
const iconsSandbox = { module: { exports: {} } };
vm.runInNewContext(iconsJs, iconsSandbox);
const iconNames = new Set(iconsSandbox.module.exports.names);

ok(!/\b100d?vh\b/.test(js.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")), "100vh is used in kit.js");
ok(!/\b(alert|confirm|prompt)\s*\(/.test(js), "kit.js calls alert/confirm/prompt");
const externalCss = [...css.replace(/data:font\/woff2;base64,[A-Za-z0-9+/=]+/g, "").matchAll(/url\(\s*["']?(https?:)?\/\/[^)]+\)/g)];
ok(externalCss.length === 0, `kit.css loads an external URL: ${externalCss[0]?.[0]}`);
ok(!/https?:\/\//.test(js.replace(/\/\*[\s\S]*?\*\//g, "")), "kit.js mentions an external URL");
const fontFaces = [...css.matchAll(/@font-face\s*{[^}]*?font-family:\s*"([^"]+)";[^}]*?font-weight:\s*(\d+);[^}]*?data:font\/woff2;base64,/g)].map((m) => `${m[1]} ${m[2]}`);
ok(fontFaces.includes("Nimbus Sans L 400") && fontFaces.includes("Nimbus Sans L 700") && fontFaces.includes("Libre Baskerville 400"), `fonts embedded as data URIs: ${fontFaces.join(", ")}`);
ok(css.length < 600_000, `kit.css is ${(css.length / 1024).toFixed(0)} KB`);
ok(/@media \(prefers-color-scheme: dark\)\s*{\s*:root:not\(\[data-theme="light"\]\)/.test(css), "dark block under prefers-color-scheme is missing");
ok(/:root\[data-theme="dark"\]\s*{/.test(css), "[data-theme=dark] block is missing");
ok(/html\.reduce-motion/.test(css) && /prefers-reduced-motion: reduce/.test(css), "reduced-motion rules are missing");
ok(/@media \(hover: none\)\s*{\s*\.kbd/.test(css), ".kbd is not hidden under (hover: none)");

// classes and icons used by the pages and the README
function staticPage(name, html) {
	const inlineStyle = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
	const local = new Set([...inlineStyle.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
	const used = new Map();
	for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) if (!used.has(c)) used.set(c, 1);
	const unknown = [...used.keys()].filter((c) => !classesInCss.has(c) && !local.has(c) && !/^icon(-|$)/.test(c));
	ok(unknown.length === 0, `${name}: classes with no CSS: ${unknown.join(", ")}`);
	const badIcons = [...html.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]).filter((n) => n !== "name" && !iconNames.has(n));
	ok(badIcons.length === 0, `${name}: unknown icons: ${[...new Set(badIcons)].join(", ")}`);
	const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
	const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
	ok(dup.length === 0, `${name}: duplicate ids: ${[...new Set(dup)].join(", ")}`);
	const idset = new Set(ids);
	const refs = [];
	for (const m of html.matchAll(/\s(?:data-menu|data-open|data-submenu|data-target|aria-controls|aria-labelledby|aria-describedby|for)="([^"]+)"/g)) refs.push(...m[1].split(/\s+/));
	const missing = [...new Set(refs.filter((r) => r && !idset.has(r)))];
	ok(missing.length === 0, `${name}: references to ids that do not exist: ${missing.join(", ")}`);
	const reserved = [...html.matchAll(/data-topic="([^"]+)"/g)].map((m) => m[1]).filter((t) => /^(settings|sidebar|customize|upgrade|downloads|comment-.*)$/.test(t));
	ok(reserved.length === 0, `${name}: reserved topic ids: ${reserved.join(", ")}`);
	const ext = [...html.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
	ok(ext.length === 0, `${name}: external URLs: ${ext.join(", ")}`);
	const imgs = [...html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).filter((s) => !s.startsWith("data:"));
	const missingImgs = imgs.filter((s) => !fs.existsSync(path.join(KIT, s)));
	ok(missingImgs.length === 0, `${name}: images missing: ${missingImgs.join(", ")}`);
	console.log(`  ✓ ${name}: ${used.size} classes, ${ids.length} ids checked`);
}
const gallery = fs.readFileSync(path.join(KIT, "gallery.html"), "utf8");
const template = fs.readFileSync(path.join(KIT, "template.html"), "utf8");
staticPage("gallery.html", gallery);
staticPage("template.html", template);

const readme = fs.readFileSync(path.join(KIT, "README.md"), "utf8");
const blocks = [...readme.matchAll(/```html\n([\s\S]*?)```/g)].map((m) => m[1]);
ok(blocks.length > 20, `README has ${blocks.length} html snippets`);
{
	const used = new Set();
	for (const b of blocks) for (const m of b.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) used.add(c);
	const unknown = [...used].filter((c) => !classesInCss.has(c) && !/^icon(-|$)/.test(c) && !/^(my-|page-)/.test(c));
	ok(unknown.length === 0, `README snippets use classes with no CSS: ${unknown.join(", ")}`);
	const bad = [...new Set(blocks.flatMap((b) => [...b.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1])))].filter((n) => !iconNames.has(n));
	ok(bad.length === 0, `README snippets use unknown icons: ${bad.join(", ")}`);
	// every kit class the CSS defines for components should be documented somewhere in the README
	const mustDocument = ["btn-primary", "btn-secondary", "btn-ghost", "btn-danger", "btn-sm", "btn-md", "btn-icon", "btn-icon-bare", "input", "textarea", "select", "checkbox", "radio", "switch", "seg", "seg-option", "search", "field", "field-label", "field-help", "field-error", "menu", "menu-item", "menu-sep", "menu-label", "popover", "dialog", "dialog-title", "dialog-desc", "dialog-actions", "layer", "scrim", "toast", "notice", "inline-error", "chip", "pill", "badge", "spinner", "skeleton", "progress", "empty", "cant-open", "tooltip", "tooltip-bubble", "list-row", "list-main", "section-head", "tabs", "tab", "kbd", "frame-desktop", "frame-phone", "kit-pane", "app", "sidebar", "phone-header", "composer", "msg-user", "msg-assistant", "page-title", "hover-host", "hover-show", "kit-stage", "data-theme-scope"];
	const undocumented = mustDocument.filter((c) => !readme.includes(c));
	ok(undocumented.length === 0, `README never mentions: ${undocumented.join(", ")}`);
	// the pieces the consolidation pass promoted (K1-K66): each must be named in the README
	const promoted = ["clamp", "phone-hide", "phone-only", "self-start", "cols-2", "icon--accent", "icon--muted", "link--muted", "link-chevron", "btn-label", "is-danger", "field-surface", "input--bare", "select-btn", "input-trailing", "input-status", "field-count", "input--code", "range", "setting--center", "setting--link", "setting-end", "setting-key", "control-w", "popover-w", "popover--sm", "popover--card", "popover--cols", "popover--flush", "menu-cols", "menu-tile", "menu--tray", "menu-empty", "menu-token", "popover-head", "popover-foot", "dialog--flush", "dialog-head", "dialog-kicker", "dialog-close", "dialog-legend", "layer-top", "notice--card", "notice--float", "notice--band", "notice--note", "notice--accent", "notice-layer", "notice-head", "chips--fade", "count-badge", "dots", "ctx-ring", "ring-tip", "step-dots", "skeleton-lead", "progress--sm", "cant-open--card", "list-row--pick", "list-row--option", "list-row--lg", "list-row--child", "list-main--static", "list-snip", "list-time", "list-dur", "list-more", "list-tools", "section-head--inset", "toolbar--dock", "toolbar--pill", "toolbar--overlay", "toolbar--bar", "toolbar-sep", "toolbar-value", "inline-edit", "tab-strip", "table-wrap--framed", "table--fixed", "table--compact", "tile--danger", "tile--md", "avatar--md", "card--flush", "stat", "stat--tile", "stat--headline", "stat-row", "meter", "legend", "swatch", "chart", "data-table", "period-nav", "block-head", "tone-1", "ramp-1", "side-panel", "model-chip", "model-icon", "model-group", "model-row", "sidebar--rail", "sb-pair", "sidebar-actions", "page-head", "page-back", "page-shell--index", "composer-drop", "composer-chips", "msg--tight", "turn", "kit-figs", "kit-callout", "data-device-only", "input--grow", "composer-end", "composer-toolbar", "composer-toolchips", "chip--fold-1", "chip--fold-2", "chip-label--file", "chip-name", "chip-ext", "list-row--compact", "page-shell--sub", "side-panel-title", "side-panel-meta", "is-selected", "sidebar-w", "cols", "grow-pad", "section-index-maxh", "sel-mark", "note-mark", "sel-bubble", "sel-x", "sel-y", "composer-quote", "msg-quote", "composer-stack", "composer-line", "composer-line--lead", "composer-docked", "composer-peek", "work-strip", "block-lock", "change-mark", "change-mark--tracked", "change-mark--suggestion", "change-mark--removed", "change-rule", "change-pop", "changes-bar", "changes-bar-note", "changes-bar-step", "note-card", "note-list", "note-card-reply", "kit-keyboard", "is-quoted", "is-locked", "is-clearing"];
	const unpromoted = promoted.filter((c) => !readme.includes(c));
	ok(unpromoted.length === 0, `README never mentions the promoted pieces: ${unpromoted.join(", ")}`);
	const noCss = promoted.filter((c) => !["control-w", "popover-w", "layer-top", "data-device-only", "sidebar-w", "cols", "grow-pad", "section-index-maxh", "sel-x", "sel-y"].includes(c) && !classesInCss.has(c));
	ok(noCss.length === 0, `promoted classes with no CSS: ${noCss.join(", ")}`);
}

/* ---------------------------------------------------------------- 2. browser */
const browser = await chromium.launch();
const url = (file, query = "", hash = "") => `${pathToFileURL(path.join(KIT, file)).href}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;

async function open(file, { w, h, scheme = "light", reduced = false, query = "", hash = "", dpr = 1 }) {
	const ctx = await browser.newContext({
		viewport: { width: w, height: h },
		deviceScaleFactor: dpr,
		colorScheme: scheme,
		reducedMotion: reduced ? "reduce" : "no-preference",
		hasTouch: w < 700,
	});
	const page = await ctx.newPage();
	const errors = [];
	page.on("console", (m) => {
		if (m.type() === "error" || (m.type() === "warning" && /\[kit\]|Failed to load|Refused/.test(m.text()))) errors.push(`${m.type()}: ${m.text()}`);
	});
	page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
	page.on("requestfailed", (r) => errors.push(`request failed: ${r.url().slice(0, 100)}`));
	await page.goto(url(file, query, hash));
	await page.waitForFunction(() => document.documentElement.classList.contains("kit-ready"), null, { timeout: 8000 });
	await page.evaluate(() => document.fonts.ready);
	return { ctx, page, errors };
}

// elements that stick out of the viewport sideways without a clipping/scrolling box around them
const OVERFLOW_JS = () => {
	const vw = window.innerWidth;
	const out = [];
	const clips = (el) => {
		for (let p = el.parentElement; p && p !== document.documentElement && p !== document.body; p = p.parentElement) {
			const cs = getComputedStyle(p);
			if (/(hidden|clip|auto|scroll)/.test(cs.overflowX)) {
				const r = p.getBoundingClientRect();
				if (r.right <= vw + 1 && r.left >= -1) return true;
			}
		}
		return false;
	};
	for (const el of document.body.querySelectorAll("*")) {
		if (!el.getClientRects().length) continue;
		const cs = getComputedStyle(el);
		if (cs.visibility === "hidden" || cs.position === "fixed") continue;
		const r = el.getBoundingClientRect();
		if (r.width === 0 || r.height === 0) continue;
		if (r.right > vw + 1 || r.left < -1) {
			if (clips(el)) continue;
			out.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.className && typeof el.className === "string" ? `.${el.className.split(" ").slice(0, 2).join(".")}` : ""} [${Math.round(r.left)}..${Math.round(r.right)}]`);
			if (out.length >= 6) break;
		}
	}
	return out;
};

async function topicsOf(page) {
	return page.evaluate(() => [...document.querySelectorAll("section[data-topic]")].map((s) => s.getAttribute("data-topic")));
}
async function goTopic(page, id) {
	await page.evaluate((t) => {
		window.location.hash = t;
	}, id);
	await page.waitForFunction((t) => document.querySelector(`section[data-topic="${t}"]`)?.hidden === false, id);
	await page.evaluate(() => window.scrollTo(0, 0));
	await page.waitForTimeout(60);
}

const COMBOS = [
	{ name: "1440-light", w: 1440, h: 900, scheme: "light", dpr: 1 },
	{ name: "1440-dark", w: 1440, h: 900, scheme: "dark", dpr: 1 },
	{ name: "390-light", w: 390, h: 844, scheme: "light", dpr: 2 },
	{ name: "390-dark", w: 390, h: 844, scheme: "dark", dpr: 2 },
];

for (const file of ["gallery.html", "template.html"]) {
	for (const combo of COMBOS) {
		section(`${file} at ${combo.name}`);
		const { ctx, page, errors } = await open(file, combo);
		const topics = await topicsOf(page);
		const sc = await page.evaluate(() => ({ dark: getComputedStyle(document.documentElement).colorScheme, bg: getComputedStyle(document.body).backgroundColor, dev: document.querySelector(".kit-main").getAttribute("data-device") }));
		ok(sc.dark === (combo.scheme === "dark" ? "dark" : "light"), `${file} ${combo.name}: color-scheme is ${sc.dark}`);
		ok(sc.dev === (combo.w < 700 ? "phone" : "desktop"), `${file} ${combo.name}: default device is ${sc.dev}`);
		// fonts really load
		const fonts = await page.evaluate(async () => {
			const loaded = await Promise.all([document.fonts.load('400 16px "Nimbus Sans L"'), document.fonts.load('700 16px "Nimbus Sans L"'), document.fonts.load('400 16px "Libre Baskerville"')]);
			const faces = [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family.replace(/"/g, "")} ${f.weight}${f.style === "italic" ? "i" : ""}`);
			const w = (family) => {
				const s = document.createElement("span");
				s.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:400 40px ${family}`;
				s.textContent = "Árvíztűrő tükörfúrógép WwMm";
				document.body.appendChild(s);
				const r = s.getBoundingClientRect().width;
				s.remove();
				return r;
			};
			return {
				counts: loaded.map((l) => l.length),
				check: [document.fonts.check('16px "Nimbus Sans L"'), document.fonts.check('700 16px "Nimbus Sans L"'), document.fonts.check('16px "Libre Baskerville"')],
				faces,
				sansDiffers: Math.abs(w('"Nimbus Sans L", monospace') - w("monospace")) > 4,
				serifDiffers: Math.abs(w('"Libre Baskerville", monospace') - w("monospace")) > 4,
				used: getComputedStyle(document.body).fontFamily.slice(0, 40),
			};
		});
		ok(fonts.counts.every((c) => c > 0), `${file} ${combo.name}: font load results ${fonts.counts}`);
		ok(fonts.check.every(Boolean), `${file} ${combo.name}: document.fonts.check ${fonts.check}`);
		ok(fonts.sansDiffers && fonts.serifDiffers, `${file} ${combo.name}: text does not render in the embedded fonts`);
		if (combo.name === "1440-light" && file === "gallery.html") note(`fonts loaded: ${fonts.faces.join(", ")}`);

		for (const t of topics) {
			await goTopic(page, t);
			const over = await page.evaluate(OVERFLOW_JS);
			if (combo.w < 700) {
				ok(over.length === 0, `${file} #${t} at 390: sticks out sideways: ${over.join("; ")}`);
				const sideways = await page.evaluate(() => {
					window.scrollTo(80, 0);
					const x = window.scrollX;
					window.scrollTo(0, 0);
					return { x, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
				});
				let culprit = "";
				if (!(sideways.x === 0 && sideways.sw <= sideways.cw + 1)) {
					culprit = await page.evaluate(() => [...document.body.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && e.getClientRects().length).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]} right=${Math.round(e.getBoundingClientRect().right)}`).join("; "));
				}
				ok(sideways.x === 0 && sideways.sw <= sideways.cw + 1, `${file} #${t} at 390 scrolls sideways (scrollX ${sideways.x}, scrollWidth ${sideways.sw} > ${sideways.cw}): ${culprit}`);
			} else {
				ok(over.length === 0, `${file} #${t} at 1440: sticks out sideways: ${over.join("; ")}`);
			}
			if (!QUICK) await page.screenshot({ path: path.join(SHOTS, `${file.replace(".html", "")}-${t}-${combo.name}.png`), fullPage: true });
		}
		ok(errors.length === 0, `${file} ${combo.name}: console problems:\n      ${errors.join("\n      ")}`);
		await ctx.close();
	}
}

/* ---------------------------------------------------------------- 3. behaviour */
section("harness");
{
	const { ctx, page, errors } = await open("template.html", { w: 1440, h: 900 });
	// language
	const before = await page.evaluate(() => document.querySelector(".kit-tab").textContent);
	await page.click("[data-kit-set='lang:hu']");
	const hu = await page.evaluate(() => ({ tab: document.querySelector(".kit-tab").textContent, lang: document.documentElement.lang, ph: document.querySelector(".frame-desktop textarea").placeholder, en: document.querySelector("[data-en]")?.getAttribute("data-en") }));
	ok(before === "Row menu" && hu.tab === "Sor menüje" && hu.lang === "hu", `language swap: "${before}" -> "${hu.tab}" (${hu.lang})`);
	await page.click("[data-kit-set='lang:en']");
	ok((await page.evaluate(() => document.querySelector(".kit-tab").textContent)) === "Row menu", "language swap back to EN");
	// theme
	for (const th of ["dark", "light", "system"]) {
		await page.click(`[data-kit-set='theme:${th}']`);
		const got = await page.evaluate(() => ({ attr: document.documentElement.getAttribute("data-theme"), bg: getComputedStyle(document.body).backgroundColor, cs: getComputedStyle(document.documentElement).colorScheme }));
		ok((th === "system" ? got.attr === null : got.attr === th) && (th === "dark" ? got.bg === "rgb(26, 26, 26)" : got.bg === "rgb(250, 250, 248)"), `theme ${th}: data-theme=${got.attr}, body ${got.bg}`);
	}
	// motion
	await page.click("[data-kit-set='motion:reduced']");
	const mo = await page.evaluate(() => ({ cls: document.documentElement.classList.contains("reduce-motion"), d: getComputedStyle(document.documentElement).getPropertyValue("--duration-standard").trim() }));
	ok(mo.cls && /^0\.01ms$/.test(mo.d), `motion reduced: class ${mo.cls}, --duration-standard ${mo.d}`);
	await page.click("[data-kit-set='motion:normal']");
	ok(!(await page.evaluate(() => document.documentElement.classList.contains("reduce-motion"))), "motion normal removes html.reduce-motion");
	// device
	await page.click("[data-kit-set='device:phone']");
	const dev = await page.evaluate(() => ({ d: getComputedStyle(document.querySelector(".frame-desktop")).display, p: getComputedStyle(document.querySelector(".frame-phone")).display, w: document.querySelector(".frame-phone .frame-screen").getBoundingClientRect().width, scale: document.querySelector(".frame-phone").getAttribute("data-scale") }));
	ok(dev.d === "none" && dev.p !== "none" && dev.w > 300, `device phone: desktop frame ${dev.d}, phone frame ${dev.p}, screen ${Math.round(dev.w)}px, scale ${dev.scale}`);
	await page.click("[data-kit-set='device:desktop']");
	const desk = await page.evaluate(() => {
		const f = document.querySelector(".frame-desktop");
		const s = f.querySelector(".frame-screen");
		const clip = f.querySelector(".frame-clip");
		return { scale: +f.getAttribute("data-scale"), sw: s.offsetWidth, sh: s.offsetHeight, cw: clip.getBoundingClientRect().width, ch: clip.getBoundingClientRect().height, fh: f.getBoundingClientRect().height };
	});
	ok(desk.sw === 1440 && desk.sh === 900, `desktop frame lays out at ${desk.sw}x${desk.sh}`);
	ok(Math.abs(desk.ch - 900 * desk.scale) < 1.5 && desk.fh - desk.ch < 8, `desktop frame has no empty band (clip ${desk.ch.toFixed(0)}px of ${desk.fh.toFixed(0)}px at scale ${desk.scale})`);
	// view
	await page.click("[data-kit-set='view:before']");
	const v1 = await page.evaluate(() => ({ b: getComputedStyle(document.querySelector(".kit-pane[data-view=before]")).display, a: getComputedStyle(document.querySelector(".kit-pane[data-view=after]")).display }));
	ok(v1.b !== "none" && v1.a === "none", `view before: before ${v1.b}, after ${v1.a}`);
	await page.click("[data-kit-set='view:both']");
	const v2 = await page.evaluate(() => ({ b: getComputedStyle(document.querySelector(".kit-pane[data-view=before]")).display, a: getComputedStyle(document.querySelector(".kit-pane[data-view=after]")).display, cols: getComputedStyle(document.querySelector(".kit-panes")).gridTemplateColumns }));
	ok(v2.b !== "none" && v2.a !== "none" && v2.cols.split(" ").length === 2, `view side by side: two columns (${v2.cols})`);
	await page.screenshot({ path: path.join(SHOTS, "template-side-by-side-1440-light.png") });
	await page.click("[data-kit-set='view:after']");
	// hash routing and the reserved ids
	await page.evaluate(() => (location.hash = "#nope"));
	await page.waitForTimeout(100);
	ok(await page.evaluate(() => !document.querySelector("section[data-topic]").hidden), "an unknown hash falls back to the first topic");
	ok(errors.length === 0, `harness console problems: ${errors.join("; ")}`);
	await ctx.close();
}

{
	// an OS in dark mode: System follows it, Light overrides it, Dark keeps it
	const { ctx, page } = await open("template.html", { w: 1440, h: 900, scheme: "dark" });
	const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	ok((await bg()) === "rgb(26, 26, 26)", "OS dark + System: dark");
	await page.click("[data-kit-set='theme:light']");
	ok((await bg()) === "rgb(250, 250, 248)" && (await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)) === "light", "OS dark + Light: light, with a light colour-scheme");
	await page.click("[data-kit-set='theme:system']");
	ok((await bg()) === "rgb(26, 26, 26)", "OS dark + System again: dark");
	const keep = await page.evaluate(() => {
		const host = document.createElement("div");
		host.setAttribute("data-theme-scope", "light");
		document.body.appendChild(host);
		const v = getComputedStyle(host).getPropertyValue("--surface-page").trim();
		host.remove();
		return v;
	});
	ok(keep === "#fafaf8", `data-theme-scope=light inside an OS-dark page is light (${keep})`);
	await ctx.close();
}

section("interactions (gallery, 1440 and 390)");
for (const combo of [COMBOS[0], COMBOS[2]]) {
	const { ctx, page, errors } = await open("gallery.html", combo);
	const phone = combo.w < 700;
	const tag = `gallery ${combo.name}`;
	const visible = (sel) => page.evaluate((s) => {
		const el = document.querySelector(s);
		if (!el) return false;
		const r = el.getBoundingClientRect();
		const cs = getComputedStyle(el);
		return !el.hidden && cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0;
	}, sel);
	const inside = (inner, outer) => page.evaluate(([i, o]) => {
		const a = document.querySelector(i).getBoundingClientRect();
		const b = document.querySelector(o).getBoundingClientRect();
		return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
	}, [inner, outer]);

	// menus
	await goTopic(page, "menus");
	for (const [trigger, menu] of [["g-row-menu", "#g-row-menu"], ["g-tools-menu", "#g-tools-menu"], ["g-filter-pop", "#g-filter-pop"]]) {
		await page.locator(`[data-menu='${trigger}']`).scrollIntoViewIfNeeded();
		await page.click(`[data-menu='${trigger}']`);
		await page.waitForTimeout(phone ? 420 : 120);
		ok(await visible(menu), `${tag}: ${trigger} opens`);
		ok(await inside(menu, ".kit-stage"), `${tag}: ${trigger} stays inside its stage`);
		ok((await page.evaluate((t) => document.querySelector(`[data-menu='${t}']`).getAttribute("aria-expanded"), trigger)) === "true", `${tag}: ${trigger} sets aria-expanded`);
		await page.keyboard.press("Escape");
		await page.waitForTimeout(60);
		ok(!(await visible(menu)), `${tag}: Escape closes ${trigger}`);
		await page.click(`[data-menu='${trigger}']`);
		await page.mouse.click(combo.w - 12, 140);
		await page.waitForTimeout(60);
		ok(!(await visible(menu)), `${tag}: an outside click closes ${trigger}`);
	}
	// keyboard in the row menu, then a submenu
	await page.click("[data-menu='g-row-menu']", { position: { x: 20, y: 10 } });
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("ArrowDown");
	ok((await page.evaluate(() => document.activeElement.classList.contains("menu-item"))), `${tag}: arrow keys move to a menu row`);
	await page.evaluate(() => document.querySelector("[data-submenu='g-move-menu']").click());
	await page.waitForTimeout(100);
	ok(await visible("#g-move-menu"), `${tag}: the submenu opens`);
	await page.evaluate(() => document.querySelector("#g-move-menu [role=menuitemradio]:not([aria-checked=true])").click());
	await page.waitForTimeout(60);
	ok(!(await visible("#g-move-menu")) && !(await visible("#g-row-menu")), `${tag}: choosing a radio row closes both menus (open now: ${await page.evaluate(() => [...document.querySelectorAll(".menu:not([hidden]):not(.menu--static),.popover:not([hidden]):not(.popover--static)")].map((m) => m.id).join(",") || "none")})`);
	// the sheet in the phone stage
	await page.locator("[data-menu='g-sheet-menu']").scrollIntoViewIfNeeded();
	await page.click("[data-menu='g-sheet-menu']");
	await page.waitForTimeout(450);
	const sheet = await page.evaluate(() => {
		const m = document.querySelector("#g-sheet-menu");
		const st = m.closest(".kit-stage").getBoundingClientRect();
		const r = m.getBoundingClientRect();
		return { open: !m.hidden, bottomGap: Math.round(st.bottom - r.bottom), full: Math.abs(r.width - st.width) < 2, scrim: !!m.closest(".kit-stage").querySelector(".sheet-scrim"), radius: getComputedStyle(m).borderTopLeftRadius };
	});
	ok(sheet.open && sheet.full && sheet.bottomGap <= 1 && sheet.scrim && sheet.radius === "16px", `${tag}: menu sheet ${JSON.stringify(sheet)}`);
	if (!QUICK) await page.screenshot({ path: path.join(SHOTS, `gallery-menu-sheet-open-${combo.name}.png`) });
	await page.keyboard.press("Escape");
	await page.waitForTimeout(60);
	ok(await page.evaluate(() => !!document.querySelector(".sheet-scrim.is-leaving")), `${tag}: closing the sheet fades its scrim out first`);
	await page.waitForTimeout(260);
	ok(!(await page.evaluate(() => !!document.querySelector(".sheet-scrim"))), `${tag}: closing the sheet removes its scrim`);
	// tooltip
	await page.locator("#g-tip-1").evaluate((n) => n.parentElement.scrollIntoView({ block: "center" }));
	await page.click("#g-tip-1 >> xpath=../button");
	await page.waitForTimeout(250);
	const tip = await page.evaluate(() => {
		const b = document.querySelector("#g-tip-1");
		const cs = getComputedStyle(b);
		return { op: +cs.opacity, vis: cs.visibility };
	});
	ok(tip.op > 0.9 && tip.vis === "visible", `${tag}: a tap/click opens the tooltip ${JSON.stringify(tip)}`);

	// dialogs
	await goTopic(page, "dialogs");
	for (const [open, layer, stage] of [["g-dlg-form", "#g-dlg-form", ".kit-stage"], ["g-dlg-confirm", "#g-dlg-confirm", ".kit-stage"], ["g-dlg-danger", "#g-dlg-danger", ".kit-stage"], ["g-dlg-tall", "#g-dlg-tall", ".kit-stage"], ["g-sh-form", "#g-sh-form", "#g-sh-form"], ["g-sh-full", "#g-sh-full", "#g-sh-full"], ["g-sh-confirm", "#g-sh-confirm", "#g-sh-confirm"]]) {
		await page.locator(`[data-open='${open}']`).scrollIntoViewIfNeeded();
		await page.click(`[data-open='${open}']`);
		await page.waitForTimeout(420);
		const st = await page.evaluate((id) => {
			const l = document.getElementById(id);
			const d = l.querySelector(".dialog");
			const stg = l.closest(".kit-stage").getBoundingClientRect();
			const lr = l.getBoundingClientRect();
			const dr = d.getBoundingClientRect();
			return {
				open: !l.hidden && l.classList.contains("is-open"),
				layerFillsStage: Math.abs(lr.width - stg.width) < 2 && Math.abs(lr.height - stg.height) < 2,
				dialogW: Math.round(dr.width),
				stageW: Math.round(stg.width),
				overflowsX: dr.right > stg.right + 1 || dr.left < stg.left - 1,
				layerScrolls: l.scrollHeight > l.clientHeight + 1,
				panelScrolls: getComputedStyle(d).overflowY !== "visible" && d.scrollHeight > d.clientHeight + 1 && !d.classList.contains("dialog--sheet"),
				// a sheet dialog keeps its buttons in view: its body scrolls and it never grows past the stage
				bodyScrolls: !!d.querySelector(".dialog-main") && d.querySelector(".dialog-main").scrollHeight > d.querySelector(".dialog-main").clientHeight + 1,
				fitsStage: dr.top >= stg.top - 1 && dr.bottom <= stg.bottom + 1,
				focusInside: d.contains(document.activeElement),
				// since the Soft style every dialog has 16px corners; a bottom sheet is the one with square bottom corners
				sheet: d.classList.contains("dialog--sheet") && getComputedStyle(d).borderTopLeftRadius === "16px" && getComputedStyle(d).borderBottomLeftRadius === "0px",
				bottomGap: Math.round(stg.bottom - dr.bottom),
			};
		}, layer.slice(1));
		ok(st.open && st.layerFillsStage && !st.overflowsX && st.focusInside, `${tag}: ${open} ${JSON.stringify(st)}`);
		const isSheetDialog = ["g-dlg-form", "g-dlg-tall", "g-sh-form", "g-sh-full"].includes(open);
		if (open === "g-dlg-tall" && !phone) ok(!st.layerScrolls && !st.panelScrolls && st.bodyScrolls && st.fitsStage, `${tag}: a tall sheet dialog keeps its buttons in view: its body scrolls, the layer does not ${JSON.stringify({ layer: st.layerScrolls, panel: st.panelScrolls, body: st.bodyScrolls, fits: st.fitsStage })}`);
		if (isSheetDialog && (phone || open.startsWith("g-sh-"))) ok(st.sheet && st.bottomGap <= 1, `${tag}: ${open} is a bottom sheet ${JSON.stringify({ sheet: st.sheet, gap: st.bottomGap })}`);
		if (isSheetDialog && !phone && !open.startsWith("g-sh-")) ok(!st.sheet && (open === "g-dlg-tall" || st.bottomGap > 8), `${tag}: ${open} is a centred dialog on desktop ${JSON.stringify({ sheet: st.sheet, gap: st.bottomGap })}`);
		if (["g-sh-confirm", "g-dlg-confirm", "g-dlg-danger"].includes(open)) ok(!st.sheet && st.bottomGap > 20, `${tag}: ${open} stays a centred card`);
		if (!QUICK && ["g-dlg-form", "g-sh-form", "g-sh-full", "g-sh-confirm", "g-dlg-danger", "g-dlg-tall"].includes(open)) await page.screenshot({ path: path.join(SHOTS, `gallery-dialog-${open}-${combo.name}.png`) });
		// a tap on the scrim closes it, Escape closes it, and the focus returns to the opener
		await page.keyboard.press("Escape");
		await page.waitForTimeout(260);
		const closed = await page.evaluate(([id, op]) => ({ hidden: document.getElementById(id).hidden, focus: document.activeElement === document.querySelector(`[data-open='${op}']`) }), [layer.slice(1), open]);
		ok(closed.hidden && closed.focus, `${tag}: Escape closes ${open} and the focus goes back (${JSON.stringify(closed)})`);
	}
	// focus trap: Tab stays inside the dialog
	await page.click("[data-open='g-dlg-form']");
	await page.waitForTimeout(300);
	for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
	ok(await page.evaluate(() => document.querySelector("#g-dlg-form .dialog").contains(document.activeElement)), `${tag}: Tab stays inside an open dialog`);
	await page.evaluate(() => document.querySelector("#g-dlg-form .scrim").click());
	await page.waitForTimeout(260);
	ok(await page.evaluate(() => document.getElementById("g-dlg-form").hidden), `${tag}: a click on the scrim closes the dialog`);
	// a confirm button fires its toast inside the stage
	await page.click("[data-open='g-dlg-danger']");
	await page.waitForTimeout(300);
	await page.click("#g-dlg-danger .btn-danger");
	await page.waitForTimeout(400);
	const toastIn = await page.evaluate(() => {
		const t = document.querySelector("#g-dlg-danger").closest(".kit-stage").querySelector(".toast");
		return t ? { text: t.textContent.trim().slice(0, 40), action: !!t.querySelector(".toast-action") } : null;
	});
	ok(toastIn && toastIn.action, `${tag}: the delete confirm shows its toast with Undo in the stage ${JSON.stringify(toastIn)}`);

	// states: toasts, switcher
	await goTopic(page, "states");
	await page.locator("[data-demo-toast='retry']").scrollIntoViewIfNeeded();
	await page.click("[data-demo-toast='retry']");
	await page.waitForTimeout(450);
	const toast = await page.evaluate(() => {
		const t = document.querySelector("[data-demo-toast='retry']").closest(".kit-stage").querySelector(".toast--error");
		const st = t.closest(".kit-stage").getBoundingClientRect();
		const r = t.getBoundingClientRect();
		return { fits: r.left >= st.left + 1 && r.right <= st.right - 1, gutterR: Math.round(st.right - r.right), gutterL: Math.round(r.left - st.left), action: t.querySelector(".toast-action")?.textContent, role: t.getAttribute("role") };
	});
	ok(toast.fits && toast.action === "Retry" && toast.role === "alert", `${tag}: error toast with Retry ${JSON.stringify(toast)}`);
	await page.click("[data-demo-toast='retry'] >> xpath=ancestor::*[contains(@class,'kit-stage')]//div[contains(@class,'toast--error')]//button[contains(@class,'toast-action')]");
	await page.waitForTimeout(500);
	const after = await page.evaluate(() => {
		const stage = document.querySelector("[data-demo-toast='retry']").closest(".kit-stage");
		return { errors: stage.querySelectorAll(".toast--error").length, success: [...stage.querySelectorAll(".toast--success")].some((t) => /renamed/i.test(t.textContent)) };
	});
	ok(after.errors === 0 && after.success, `${tag}: Retry dismisses the error toast and runs its action ${JSON.stringify(after)}`);
	// the 360px stage shows the fixed toast fully inside
	const t360 = await page.evaluate(() => {
		const stage = document.querySelector(".kit-stage[style*='--stage-w: 360px']");
		const t = stage.querySelector(".toast");
		const s = stage.getBoundingClientRect();
		const r = t.getBoundingClientRect();
		return { left: Math.round(r.left - s.left), right: Math.round(s.right - r.right), w: Math.round(r.width) };
	});
	ok(t360.left >= 15 && t360.right >= 15, `${tag}: on a 360px screen the toast keeps a 16px gutter on both sides ${JSON.stringify(t360)}`);
	// K22, the toast axis: the icon, the text, the action and the X of EVERY toast in the topic centre on the
	// block within 1px (two-line toasts included); a one-line toast is not made taller by its 32px action and X;
	// the X is a 16px glyph in a 32px button
	const axis = await page.evaluate(() => {
		const out = [];
		for (const t of document.querySelectorAll("section[data-topic=states] .toast")) {
			const r = t.getBoundingClientRect();
			if (!r.width) continue;
			const mid = (el) => {
				const b = el.getBoundingClientRect();
				return b.top + b.height / 2;
			};
			const parts = [".toast-icon", ".toast-text", ".toast-action", ".toast-close"].map((q) => t.querySelector(q)).filter(Boolean);
			const dev = Math.max(...parts.map((el) => Math.abs(mid(el) - (r.top + r.height / 2))));
			const x = t.querySelector(".toast-close");
			const xr = x ? x.getBoundingClientRect() : null;
			const glyph = x ? x.querySelector("svg").getBoundingClientRect() : null;
			out.push({
				text: (t.querySelector(".toast-text")?.textContent || "").slice(0, 22),
				dev: Math.round(dev * 10) / 10,
				h: Math.round(r.height),
				oneLine: t.querySelector(".toast-text").getBoundingClientRect().height < 24,
				x: xr ? [Math.round(xr.width), Math.round(xr.height), Math.round(glyph.width)] : null,
			});
		}
		return out;
	});
	ok(axis.length >= 9 && axis.every((a) => a.dev <= 1), `${tag}: every toast keeps its icon, text, action and X on one axis ${JSON.stringify(axis.filter((a) => a.dev > 1))} (${axis.length} toasts)`);
	ok(axis.filter((a) => a.oneLine).every((a) => a.h <= 54), `${tag}: a one-line toast stays 52px tall ${JSON.stringify(axis.filter((a) => a.oneLine && a.h > 54))}`);
	ok(axis.filter((a) => a.x).every((a) => a.x[0] === 32 && a.x[1] === 32 && a.x[2] === 16), `${tag}: the toast X is a 16px glyph in a 32px button ${JSON.stringify(axis.filter((a) => a.x && !(a.x[0] === 32 && a.x[1] === 32 && a.x[2] === 16)))}`);
	// switch, chip, segmented, tabs, checkbox
	await goTopic(page, "fields");
	const sw = page.locator("section[data-topic=fields] button.switch").first();
	await sw.scrollIntoViewIfNeeded();
	const sw0 = await sw.getAttribute("aria-checked");
	await sw.click();
	ok((await sw.getAttribute("aria-checked")) !== sw0, `${tag}: a switch toggles aria-checked`);
	const seg = page.locator("section[data-topic=fields] .seg:not(.seg--sm) .seg-option").nth(0);
	await seg.scrollIntoViewIfNeeded();
	await seg.click();
	ok((await seg.getAttribute("aria-pressed")) === "true", `${tag}: a segmented option becomes pressed`);
	// the no-script option switch: B shows its own line and hides A's
	await page.locator("section[data-topic=fields] [data-switches=g-opt] [data-value=b]").scrollIntoViewIfNeeded();
	ok((await visible("section[data-topic=fields] [data-switch=g-opt][data-case=a]")) && !(await visible("section[data-topic=fields] [data-switch=g-opt][data-case=b]")), `${tag}: the option switch starts on A`);
	await page.click("section[data-topic=fields] [data-switches=g-opt] [data-value=b]");
	ok(!(await visible("section[data-topic=fields] [data-switch=g-opt][data-case=a]")) && (await visible("section[data-topic=fields] [data-switch=g-opt][data-case=b]")), `${tag}: choosing B shows B's line and hides A's`);
	await goTopic(page, "states");
	const chip = page.locator("section[data-topic=states] button.chip:not([disabled])").nth(1);
	await chip.scrollIntoViewIfNeeded();
	await chip.click();
	ok((await chip.getAttribute("aria-pressed")) === "true", `${tag}: a filter chip toggles`);
	await page.click("section[data-topic=states] [data-set-state='loading']");
	ok((await visible("#g-body [data-when=loading]")) && !(await visible("#g-body [data-when=error]")), `${tag}: the body shows loading`);
	await page.click("[data-set-state='ready'][data-target='g-body']");
	ok((await visible("#g-body [data-when=ready]")) && !(await visible("#g-body [data-when=loading]")), `${tag}: the body shows loaded`);
	await page.click("[data-set-state='error'][data-target='g-body']");
	await page.click("#g-body [data-when=error] .btn-secondary");
	await page.waitForTimeout(200);
	ok(await visible("#g-body [data-when=loading]"), `${tag}: Try again goes to loading`);
	await page.waitForTimeout(1500);
	ok(await visible("#g-body [data-when=ready]"), `${tag}: ... and then opens the body`);
	await goTopic(page, "lists");
	await page.click("section[data-topic=lists] #g-tab-2");
	ok((await visible("#g-panel-2")) && !(await visible("#g-panel-1")), `${tag}: tabs switch their panels`);
	// the page-level toast API from script
	await page.evaluate(() => kitToast({ text: "Hello from the page", action: "Retry", type: "info" }));
	await page.waitForTimeout(350);
	ok(await page.evaluate(() => !!document.querySelector("body > .toast-region .toast")), `${tag}: kitToast() with no frame lands in the page-level region`);
	const pageToast = await page.evaluate(() => {
		const r = document.querySelector("body > .toast-region .toast").getBoundingClientRect();
		return { left: Math.round(r.left), right: Math.round(window.innerWidth - r.right) };
	});
	ok(pageToast.left >= 15 && pageToast.right >= 15, `${tag}: the page-level toast keeps its gutters ${JSON.stringify(pageToast)}`);
	// log chip
	ok((await page.evaluate(() => document.querySelector(".kit-log-toggle")?.textContent)).includes("Log"), `${tag}: the event log chip appears with the first kitLog`);
	ok(errors.length === 0, `${tag}: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

section("Hungarian does not crowd the controls");
for (const combo of [COMBOS[0], COMBOS[2]]) {
	const { ctx, page, errors } = await open("gallery.html", { ...combo, query: "lang=hu" });
	const tag = `gallery HU ${combo.name}`;
	const swapped = await page.evaluate(() => document.querySelectorAll("[data-hu]").length);
	ok(swapped > 100 && (await page.evaluate(() => document.documentElement.lang)) === "hu", `${tag}: ${swapped} strings carry data-hu`);
	for (const t of await topicsOf(page)) {
		await goTopic(page, t);
		const clipped = await page.evaluate(() => {
			const out = [];
			const sel = "button, .chip, .tab, .seg-option, .btn-primary, .btn-secondary, .btn-ghost, .btn-danger, .pill, .badge, .field-label, .notice-action, .toast-action, .kit-tab, .menu-text, .list-title, .setting-label, .dialog-title, .empty-title, label.check";
			for (const el of document.querySelectorAll(`section[data-topic]:not([hidden]) :is(${sel})`)) {
				if (!el.getClientRects().length) continue;
				const cs = getComputedStyle(el);
				if (cs.textOverflow === "ellipsis") continue; // meant to shorten
				const kids = [...el.children];
				if (el.scrollWidth > el.clientWidth + 1 && /(hidden|clip)/.test(cs.overflowX)) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} "${el.textContent.trim().slice(0, 28)}" ${el.scrollWidth}>${el.clientWidth}`);
				else if (cs.whiteSpace === "nowrap" && el.getBoundingClientRect().right > el.parentElement.getBoundingClientRect().right + 1 && !/(auto|scroll|hidden|clip)/.test(getComputedStyle(el.parentElement).overflowX)) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} "${el.textContent.trim().slice(0, 28)}" sticks out of its parent`);
				void kids;
				if (out.length > 5) break;
			}
			return out;
		});
		ok(clipped.length === 0, `${tag} #${t}: HU text is clipped: ${clipped.join("; ")}`);
		const over = await page.evaluate(OVERFLOW_JS);
		ok(over.length === 0, `${tag} #${t}: sticks out sideways: ${over.join("; ")}`);
	}
	if (!QUICK && combo.w < 700) {
		await goTopic(page, "fields");
		await page.screenshot({ path: path.join(SHOTS, `gallery-fields-390-light-hu.png`), fullPage: true });
	}
	ok(errors.length === 0, `${tag}: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

section("spec details");
{
	const { ctx, page, errors } = await open("gallery.html", { w: 1440, h: 900 });
	// hit areas: a small control reaches 44px in a phone card; the same markup does not grow on desktop
	await goTopic(page, "buttons");
	const hits = await page.evaluate(() => {
		const card = document.querySelector("section[data-topic=buttons] .kit-card[data-device=phone]");
		const out = {};
		for (const [label, sel, pseudo] of [["btn-primary", ".btn-primary", "::after"], ["btn-sm", ".btn-secondary.btn-sm", "::after"], ["btn-icon-bare sm", ".btn-icon-bare.btn-sm", "::after"], ["chip", ".chip", "::after"], ["switch", ".switch", "::before"]]) {
			const el = card.querySelector(sel);
			const r = el.getBoundingClientRect();
			const p = getComputedStyle(el, pseudo);
			out[label] = { w: Math.max(r.width, parseFloat(p.width)), h: Math.max(r.height, parseFloat(p.height)), pseudoH: parseFloat(p.height), boxH: r.height };
		}
		return out;
	});
	for (const [k, v] of Object.entries(hits)) ok(v.w >= 43.5 && v.h >= 43.5, `${k} hit area on a phone is ${Math.round(v.w)}x${Math.round(v.h)} (box ${Math.round(v.boxH)}px, pseudo ${Math.round(v.pseudoH)}px)`);
	const small = await page.evaluate(() => {
		const el = document.querySelector("section[data-topic=buttons] .kit-card[data-device=desktop] .btn-secondary.btn-sm");
		return Math.round(el.getBoundingClientRect().height);
	});
	ok(small <= 32, `btn-sm stays small on desktop (${small}px)`);
	// field text: 14px desktop, 16px phone, 44px tall on a phone
	await goTopic(page, "fields");
	const f = await page.evaluate(() => {
		const sec = document.querySelector("section[data-topic=fields]");
		const phone = sec.querySelector("[data-device=phone] .input");
		const desk = sec.querySelector(".input");
		const sel = sec.querySelector("[data-device=phone] .search input") || null;
		return { phone: [parseFloat(getComputedStyle(phone).fontSize), phone.getBoundingClientRect().height], desk: [parseFloat(getComputedStyle(desk).fontSize), desk.getBoundingClientRect().height], search: sel ? parseFloat(getComputedStyle(sel).fontSize) : null };
	});
	ok(f.phone[0] === 16 && f.phone[1] >= 43.5 && f.desk[0] === 14 && f.desk[1] <= 38, `fields: phone ${f.phone.join("px, ")}px, desktop ${f.desk.join("px, ")}px`);
	ok(f.search === 16, `the search field is 16px on a phone (${f.search})`);
	// tooltip: hover and focus on desktop
	await goTopic(page, "menus");
	await page.locator("#g-tip-1").evaluate((n) => n.parentElement.scrollIntoView({ block: "center" }));
	await page.hover("#g-tip-1 >> xpath=../button");
	await page.waitForTimeout(250);
	ok((await page.evaluate(() => +getComputedStyle(document.querySelector("#g-tip-1")).opacity)) > 0.9, "a tooltip opens on hover");
	await page.mouse.move(5, 300);
	await page.waitForTimeout(250);
	ok((await page.evaluate(() => +getComputedStyle(document.querySelector("#g-tip-1")).opacity)) < 0.1, "a tooltip closes when the mouse leaves");
	await page.focus("#g-tip-1 >> xpath=../button");
	await page.waitForTimeout(250);
	ok((await page.evaluate(() => +getComputedStyle(document.querySelector("#g-tip-1")).opacity)) > 0.9, "a tooltip opens on focus");
	// a theme scope restates every colour below it, derived ones included
	const scope = await page.evaluate(() => {
		const host = document.createElement("div");
		host.setAttribute("data-theme-scope", "dark");
		host.innerHTML = '<span id="sc-a" style="background: var(--accent-tint); color: var(--accent)">x</span>';
		document.body.appendChild(host);
		const dark = { page: getComputedStyle(host).getPropertyValue("--surface-page").trim(), accent: getComputedStyle(host).getPropertyValue("--accent").trim(), bg: getComputedStyle(host).backgroundColor };
		const root = getComputedStyle(document.documentElement).getPropertyValue("--surface-page").trim();
		const tint = getComputedStyle(host.firstChild).backgroundColor;
		host.remove();
		return { dark, root, tint };
	});
	ok(scope.dark.page === "#1a1a1a" && scope.dark.accent === "#d4836b" && scope.root === "#fafaf8", `data-theme-scope=dark inside a light page: ${JSON.stringify(scope.dark)} (root ${scope.root})`);
	ok(/212, 131, 107|0\.83/.test(scope.tint), `a derived token follows the scope (--accent-tint is ${scope.tint})`);
	ok(errors.length === 0, `spec details: console problems: ${errors.join("; ")}`);
	await ctx.close();
}
{
	// a real touch screen: the root's hit area is 44px (the harness bar sits outside any data-device)
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
	const page = await ctx.newPage();
	await page.goto(url("gallery.html"));
	await page.waitForFunction(() => document.documentElement.classList.contains("kit-ready"));
	const t = await page.evaluate(() => ({ hit: getComputedStyle(document.documentElement).getPropertyValue("--hit").trim(), tab: document.querySelector(".kit-tab").getBoundingClientRect().height, coarse: matchMedia("(pointer: coarse)").matches, kbd: [...document.querySelectorAll(".kbd")].every((k) => getComputedStyle(k).display === "none"), device: document.querySelector(".kit-main").dataset.device }));
	ok(t.coarse && t.hit === "44px" && t.tab >= 43.5, `touch device: --hit ${t.hit}, topic tab ${Math.round(t.tab)}px`);
	ok(t.kbd && t.device === "phone", `touch device: every .kbd is hidden, device ${t.device}`);
	await ctx.close();
}

section("the bundle tool");
{
	const os = await import("node:os");
	const tmp = path.join(os.tmpdir(), `kit-bundle-${process.pid}.html`);
	execFileSync("node", [path.join(here, "bundle.mjs"), path.join(KIT, "gallery.html"), tmp], { stdio: "pipe" });
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	const errors = [];
	page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("requestfailed", (r) => errors.push(`request failed: ${r.url().slice(0, 80)}`));
	await page.goto(pathToFileURL(tmp).href);
	await page.waitForFunction(() => document.documentElement.classList.contains("kit-ready"), null, { timeout: 8000 });
	const b = await page.evaluate(async () => ({ fonts: (await document.fonts.load('700 16px "Nimbus Sans L"')).length, imgs: [...document.images].every((i) => i.src.startsWith("data:") && (i.naturalWidth > 0 || !i.offsetParent)), links: document.querySelectorAll('link[rel=stylesheet], script[src]').length }));
	ok(b.fonts > 0 && b.imgs && b.links === 0 && errors.length === 0, `a bundled page runs on its own from another folder ${JSON.stringify(b)} ${errors.join("; ")}`);
	await ctx.close();
	fs.unlinkSync(tmp);

	// K59: an <iframe src="inner.html"> becomes srcdoc, with the inner page's own image inlined and & and " escaped
	const dirIf = fs.mkdtempSync(path.join(os.tmpdir(), "kit-iframe-"));
	const px = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
	fs.writeFileSync(path.join(dirIf, "x.png"), px);
	fs.writeFileSync(path.join(dirIf, "inner.html"), '<!doctype html><html><body><p id="inner">Tom &amp; "Jerry"</p><img id="px" src="x.png"></body></html>');
	fs.writeFileSync(path.join(dirIf, "outer.html"), '<!doctype html><html><body><iframe id="f" src="inner.html?lang=en" title="inner"></iframe></body></html>');
	const outIf = path.join(dirIf, "bundled.html");
	execFileSync("node", [path.join(here, "bundle.mjs"), path.join(dirIf, "outer.html"), outIf], { stdio: "pipe" });
	const bundled = fs.readFileSync(outIf, "utf8");
	ok(/srcdoc="/.test(bundled) && !/src="inner\.html/.test(bundled), "bundle.mjs turns an iframe src into srcdoc");
	const ctx2 = await browser.newContext({ viewport: { width: 800, height: 600 } });
	const pg2 = await ctx2.newPage();
	await pg2.goto(pathToFileURL(outIf).href);
	const inner = await pg2.evaluate(() => {
		const d = document.getElementById("f").contentDocument;
		return { text: d.getElementById("inner")?.textContent, img: d.getElementById("px")?.getAttribute("src").slice(0, 22) };
	});
	ok(inner.text === 'Tom & "Jerry"' && inner.img === "data:image/png;base64,", `the embedded page keeps its text and its image is inlined ${JSON.stringify(inner)}`);
	await ctx2.close();
	fs.rmSync(dirIf, { recursive: true, force: true });
}

section("a 360px screen");
{
	const { ctx, page, errors } = await open("gallery.html", { w: 360, h: 740, dpr: 2 });
	await page.evaluate(() => kitToast({ text: "Couldn't rename the chat. Check your connection and try again.", action: "Retry", type: "error" }));
	await page.waitForTimeout(450);
	const r = await page.evaluate(() => {
		const b = document.querySelector("body > .toast-region .toast").getBoundingClientRect();
		return { left: Math.round(b.left), right: Math.round(360 - b.right), w: Math.round(b.width) };
	});
	ok(r.left >= 16 && r.right >= 16, `toast on a 360px viewport sits inside with 16px gutters ${JSON.stringify(r)}`);
	if (!QUICK) await page.screenshot({ path: path.join(SHOTS, "toast-360.png") });
	for (const t of await topicsOf(page)) {
		await goTopic(page, t);
		const over = await page.evaluate(OVERFLOW_JS);
		ok(over.length === 0, `gallery #${t} at 360: sticks out sideways: ${over.join("; ")}`);
	}
	ok(errors.length === 0, `360: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

section("template interactions");
for (const combo of [COMBOS[0], COMBOS[2]]) {
	const { ctx, page, errors } = await open("template.html", combo);
	const phone = combo.w < 700;
	const tag = `template ${combo.name}`;
	const screenSel = phone ? ".frame-phone .frame-screen" : ".frame-desktop .frame-screen";
	const P = phone ? "m-" : "d-";
	await page.locator(screenSel).scrollIntoViewIfNeeded();
	if (phone) {
		await page.click(`[data-open='${P}drawer']`);
		await page.waitForTimeout(500);
		ok(await page.evaluate((p) => document.getElementById(`${p}drawer`).classList.contains("is-open"), P), `${tag}: the drawer opens`);
		ok(await page.evaluate((s) => {
			const sb = document.querySelector(`${s} .layer--drawer .sidebar`).getBoundingClientRect();
			const sc = document.querySelector(s).getBoundingClientRect();
			return Math.abs(sb.width - sc.width) < 2;
		}, screenSel), `${tag}: the drawer is as wide as the screen`);
		await page.click(`#${P}drawer [data-menu='${P}row-menu'] >> nth=0`);
	} else {
		await page.click(`${screenSel} [data-menu='${P}row-menu'] >> nth=0`);
	}
	await page.waitForTimeout(500);
	const menu = await page.evaluate(([p, s]) => {
		const m = document.getElementById(`${p}row-menu`);
		const sc = document.querySelector(s).getBoundingClientRect();
		const r = m.getBoundingClientRect();
		const sheet = getComputedStyle(m).position === "fixed" && Math.abs(r.width - sc.width) < 2;
		return { open: !m.hidden, inside: r.left >= sc.left - 1 && r.right <= sc.right + 1 && r.top >= sc.top - 1 && r.bottom <= sc.bottom + 1, sheet, rowH: Math.round(m.querySelector(".menu-item").getBoundingClientRect().height / (r.width / m.offsetWidth)) };
	}, [P, screenSel]);
	ok(menu.open && menu.inside, `${tag}: the row menu opens inside the frame ${JSON.stringify(menu)}`);
	ok(phone ? menu.sheet && menu.rowH >= 44 : !menu.sheet && menu.rowH >= 34, `${tag}: ${phone ? "a bottom sheet with 44px rows" : "an anchored menu with 35px rows"} ${JSON.stringify(menu)}`);
	if (!QUICK) await page.screenshot({ path: path.join(SHOTS, `template-row-menu-open-${combo.name}.png`) });
	// delete -> confirm -> toast
	await page.click(`#${P}row-menu .menu-item--danger`);
	await page.waitForTimeout(400);
	const conf = await page.evaluate((p) => {
		const l = document.getElementById(`${p}confirm-delete`);
		return { open: l.classList.contains("is-open"), focus: document.activeElement?.textContent.trim(), centred: !l.querySelector(".dialog").classList.contains("dialog--sheet") };
	}, P);
	ok(conf.open && conf.focus === "Cancel", `${tag}: Delete opens the confirm with Cancel focused ${JSON.stringify(conf)}`);
	if (!QUICK) await page.screenshot({ path: path.join(SHOTS, `template-confirm-open-${combo.name}.png`) });
	await page.click(`#${P}confirm-delete .btn-danger`);
	await page.waitForTimeout(450);
	ok(await page.evaluate((s) => !!document.querySelector(`${s} .toast-region .toast .toast-action`), screenSel), `${tag}: the toast with Undo appears in the frame`);
	if (!QUICK) await page.screenshot({ path: path.join(SHOTS, `template-toast-${combo.name}.png`) });
	// the rename failure path
	await page.click("#simulate-failure");
	await page.evaluate(([s, p]) => document.querySelector(`${s} [data-action='rename']`).click(), [screenSel, P]);
	await page.waitForTimeout(100);
	// a menu must be open for the page script; the click handler above bypasses the menu, so call it directly
	await page.waitForTimeout(400);
	ok(await page.evaluate((s) => !!document.querySelector(`${s} .toast--error .toast-action`) || !!document.querySelector(".toast-region .toast--error"), screenSel), `${tag}: the page script's failure toast with Retry appears`);
	// composer: typing enables send, Enter sends on desktop
	if (phone) {
		await page.keyboard.press("Escape");
		await page.waitForTimeout(350);
		ok(await page.evaluate((p) => document.getElementById(`${p}drawer`).hidden, P), `${tag}: Escape closes the drawer`);
	}
	const input = page.locator(`${screenSel} .composer-input`);
	await input.scrollIntoViewIfNeeded();
	ok(await page.evaluate((s) => document.querySelector(`${s} .composer-send`).disabled, screenSel), `${tag}: send starts disabled`);
	await input.fill("Hello Alfy");
	ok(await page.evaluate((s) => !document.querySelector(`${s} .composer-send`).disabled, screenSel), `${tag}: typing enables send`);
	await page.click(`${screenSel} .composer-send`);
	ok((await input.inputValue()) === "", `${tag}: send clears the field`);
	// phone: field text is 16px, desktop 14px
	const fs16 = await page.evaluate((s) => parseFloat(getComputedStyle(document.querySelector(`${s} .composer-input`)).fontSize), screenSel);
	ok(fs16 === (phone ? 16 : 14), `${tag}: composer text is ${fs16}px`);
	ok(errors.length === 0, `${tag}: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

/* ---------------------------------------------------------------- chrome pieces (K8 composer click, K48 section gap) */
section("chrome pieces: the composer ring, the sidebar's section gaps");
for (const combo of [COMBOS[0], COMBOS[2]]) {
	const { ctx, page, errors } = await open("template.html", combo);
	const phone = combo.w < 700;
	const tag = `template ${combo.name}`;
	const screenSel = phone ? ".frame-phone .frame-screen" : ".frame-desktop .frame-screen";
	await page.locator(screenSel).scrollIntoViewIfNeeded();
	// K8 (owner bug): a mouse click on a toolbar button draws no clay outline on the composer; a click in the text does
	const ring = () =>
		page.evaluate((sel) => {
			const c = document.querySelector(`${sel} .composer`);
			const cs = getComputedStyle(c);
			return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
		}, screenSel);
	const face = page.locator(`${screenSel} .composer .composer-face:not(.composer-face--plus)`).first();
	await face.click();
	const afterFace = await ring();
	ok(afterFace.style === "none" || afterFace.width === 0, `${tag}: a click on a composer button draws no outline on the composer ${JSON.stringify(afterFace)}`);
	await page.locator(`${screenSel} .composer-input`).click();
	const afterText = await ring();
	ok(afterText.style === "solid" && afterText.width >= 2, `${tag}: a click in the composer text draws the ring ${JSON.stringify(afterText)}`);
	// K48: 12px above each sidebar section header (8px in the phone drawer), none for the first
	const gaps = await page.evaluate((sel) => {
		const heads = [...document.querySelectorAll(`${sel} .sidebar-scroll > .sb-section-head`)];
		return heads.map((h) => getComputedStyle(h).marginTop);
	}, phone ? ".frame-phone .frame-screen" : ".frame-desktop .frame-screen");
	ok(gaps.length >= 3 && gaps[0] === "0px" && gaps.slice(1).every((g) => g === (phone ? "8px" : "12px")), `${tag}: section headers have ${phone ? "8" : "12"}px above them, none for the first ${JSON.stringify(gaps)}`);
	ok(errors.length === 0, `${tag}: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

/* ---------------------------------------------------------------- 4. focus, reduced motion, contrast */
section("edge cases (the gallery's Edge cases topic at 320, 360 and 390px)");
for (const w of [320, 360, 390]) {
	const { ctx, page, errors } = await open("gallery.html", { w, h: 800, dpr: 2 });
	const tag = `edge cases at ${w}`;
	await goTopic(page, "edge-cases");
	await page.waitForTimeout(250);
	// no sideways overflow; no touch target under 44px in a phone scope
	const over = await page.evaluate(OVERFLOW_JS);
	ok(over.length === 0, `${tag}: sticks out sideways: ${over.join("; ")}`);
	const sideways = await page.evaluate(() => {
		window.scrollTo(80, 0);
		const x = window.scrollX;
		window.scrollTo(0, 0);
		return { x, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
	});
	ok(sideways.x === 0 && sideways.sw <= sideways.cw + 1, `${tag}: the page scrolls sideways (${JSON.stringify(sideways)})`);
	const small = await page.evaluate(() => {
		const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=switch], [role=tab], summary';
		const out = [];
		for (const el of document.querySelectorAll(`section[data-topic="edge-cases"] :is(${sel})`)) {
			if (!el.getClientRects().length || el.closest("[hidden]")) continue;
			const scope = el.closest("[data-device]");
			if (!scope || scope.getAttribute("data-device") !== "phone") continue;
			const r = el.getBoundingClientRect();
			let bw = r.width;
			let bh = r.height;
			for (const pseudo of ["::before", "::after"]) {
				const p = getComputedStyle(el, pseudo);
				if (p.content !== "none" && p.position === "absolute") {
					bw = Math.max(bw, parseFloat(p.width) || 0);
					bh = Math.max(bh, parseFloat(p.height) || 0);
				}
			}
			if (bw < 43.5 || bh < 43.5) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 2).join(".")} ${Math.round(bw)}x${Math.round(bh)} "${(el.getAttribute("aria-label") || el.textContent).trim().slice(0, 20)}"`);
		}
		return out;
	});
	ok(small.length === 0, `${tag}: touch targets under 44px: ${small.slice(0, 6).join("; ")}`);

	// the composer's chip row: ONE line, the + and the ring always there, the labels give up in order
	const rows = await page.evaluate(() =>
		[...document.querySelectorAll('section[data-topic="edge-cases"] .gx-phone .composer-toolbar')].map((tb) => {
			const chips = tb.querySelector(".composer-toolchips");
			const kids = [...chips.children].filter((c) => c.getClientRects().length);
			const tops = new Set(kids.map((c) => Math.round(c.getBoundingClientRect().top)));
			const folded = (el) => !el || el.getBoundingClientRect().width <= 2;
			const ring = tb.querySelector(".ctx-ring");
			const toolbarW = Math.round(tb.getBoundingClientRect().width);
			const nameEl = tb.querySelector(".model-chip .chip-label");
			return {
				toolbarW,
				oneLine: tops.size === 1,
				fits: chips.scrollWidth <= chips.clientWidth + 1,
				plus: kids[0] && kids[0].getBoundingClientRect().width > 30,
				ring: !!ring && ring.getBoundingClientRect().right <= tb.getBoundingClientRect().right + 1 && ring.getBoundingClientRect().width > 20,
				connFolded: folded(tb.querySelector(".chip--fold-1 .chip-label")),
				attachFolded: folded(tb.querySelector(".chip--fold-2 .chip-label")),
				nameFolded: folded(nameEl),
				nameCut: nameEl && !folded(nameEl) ? nameEl.scrollWidth > nameEl.clientWidth + 1 : null,
				nameW: nameEl ? Math.round(nameEl.getBoundingClientRect().width) : 0,
				count: !!tb.querySelector(".chip--fold-1 .chip-count") && tb.querySelector(".chip--fold-1 .chip-count").getBoundingClientRect().width > 4,
			};
		}),
	);
	ok(rows.length === 6, `${tag}: six composer demos (${rows.length})`);
	for (const r of rows.filter((x, i) => [320, 360, 390].indexOf(w) === Math.floor(i / 2))) {
		const want = { conn: r.toolbarW <= 448, attach: r.toolbarW <= 352, name: r.toolbarW <= 320 };
		ok(r.oneLine && r.fits, `${tag}: the chip row (${r.toolbarW}px) is one line and fits ${JSON.stringify({ oneLine: r.oneLine, fits: r.fits })}`);
		ok(r.plus && r.ring, `${tag}: the + and the ring stay (${r.toolbarW}px)`);
		ok(r.connFolded === want.conn && r.attachFolded === want.attach && r.nameFolded === want.name, `${tag}: labels fold in order at ${r.toolbarW}px: ${JSON.stringify({ r, want })}`);
		ok(r.count, `${tag}: Connections keeps its count (${r.toolbarW}px)`);
		if (!r.nameFolded) ok(r.nameCut === true && r.nameW >= 36, `${tag}: the 40-character model name ends in an ellipsis and keeps some room (${r.nameW}px, cut ${r.nameCut})`);
	}
	// attachments: two rows at most, then sideways; a file chip keeps its extension
	const att = await page.evaluate(() => {
		const box = document.querySelector('section[data-topic="edge-cases"] .gx-phone .composer-chips');
		const chip = box.querySelector(".chip");
		const ext = chip.querySelector(".chip-ext");
		const name = chip.querySelector(".chip-name");
		const rowTops = new Set([...box.children].filter((c) => c.getBoundingClientRect().left < box.getBoundingClientRect().left + 40).map((c) => Math.round(c.getBoundingClientRect().top)));
		return {
			h: Math.round(box.getBoundingClientRect().height),
			sideways: box.scrollWidth > box.clientWidth + 1,
			firstColumnRows: rowTops.size,
			extShown: ext.getBoundingClientRect().right <= chip.getBoundingClientRect().right + 1 && ext.textContent === ".md",
			nameCut: name.scrollWidth > name.clientWidth + 1,
		};
	});
	ok(att.h <= 78 && att.sideways && att.firstColumnRows === 2, `${tag}: attachments take two rows, then scroll sideways ${JSON.stringify(att)}`);
	ok(att.extShown && att.nameCut, `${tag}: a long file name is cut, its extension stays ${JSON.stringify(att)}`);

	// the phone header: both lines end in an ellipsis and the block stays centred
	const hdr = await page.evaluate(() =>
		[...document.querySelectorAll('section[data-topic="edge-cases"] .phone-header')].map((h) => {
			const proj = h.querySelector(".ph-proj");
			const t = h.querySelector(".ph-t-text");
			const btn = h.querySelector(".ph-titlebtn");
			const hr = h.getBoundingClientRect();
			const br = btn.getBoundingClientRect();
			return { projCut: proj.scrollWidth > proj.clientWidth + 1, titleCut: t.scrollWidth > t.clientWidth + 1, centred: Math.abs((br.left + br.right) / 2 - (hr.left + hr.right) / 2) <= 2, h: Math.round(hr.height) };
		}),
	);
	ok(hdr.length === 2 && hdr.every((x) => x.projCut && x.titleCut && x.centred && x.h === 60), `${tag}: the phone header's two lines are cut and centred ${JSON.stringify(hdr)}`);

	// counts: exact up to 999, then 999+
	const counts = await page.evaluate(() => ({
		texts: [...document.querySelectorAll('section[data-topic="edge-cases"] .count-badge')].map((e) => e.textContent),
		fn: [window.kit.count(999), window.kit.count(1000), window.kit.count(48213), window.kit.count(0)],
		sb: [...document.querySelectorAll('section[data-topic="edge-cases"] .sb-count, section[data-topic="edge-cases"] .sb-hidden-count, section[data-topic="edge-cases"] .section-index-count')].map((e) => e.textContent),
	}));
	ok(JSON.stringify(counts.texts) === JSON.stringify(["7", "999", "999+", "999+"]), `${tag}: badges ${JSON.stringify(counts.texts)}`);
	ok(JSON.stringify(counts.fn) === JSON.stringify(["999", "999+", "999+", "0"]), `${tag}: kit.count ${JSON.stringify(counts.fn)}`);
	ok(counts.sb.includes("999+") && counts.sb.every((s) => /^(\d{1,3}|999\+)$/.test(s)), `${tag}: sidebar and index counts ${JSON.stringify(counts.sb)}`);

	// a table: one-line cells end in an ellipsis, numbers never do
	const tbl = await page.evaluate(() => {
		const cells = [...document.querySelectorAll('section[data-topic="edge-cases"] td.truncate')];
		const nums = [...document.querySelectorAll('section[data-topic="edge-cases"] td.table-num')];
		return { cut: cells.filter((c) => c.scrollWidth > c.clientWidth + 1).length, cells: cells.length, numsCut: nums.filter((c) => c.scrollWidth > c.clientWidth + 1).length };
	});
	ok(tbl.cut >= 3 && tbl.numsCut === 0, `${tag}: table cells ${JSON.stringify(tbl)}`);

	// the section index: a long list scrolls inside its column; in a narrow column it is the button and a sheet
	const idx = await page.evaluate(() => {
		const stages = [...document.querySelectorAll('section[data-topic="edge-cases"] .section-index')];
		const wide = stages[0].querySelector(".section-index-list");
		const labels = [...wide.querySelectorAll(".section-index-label")];
		const narrow = stages[1];
		const cur = narrow.querySelector(".section-index-current");
		return {
			wideScrolls: wide.scrollHeight > wide.clientHeight + 4 && getComputedStyle(wide).overflowY === "auto",
			labelsCut: labels.filter((l) => l.scrollWidth > l.clientWidth + 1).length >= 5,
			narrowButton: !!cur && getComputedStyle(cur).display !== "none" && getComputedStyle(narrow.querySelector(".section-index-list")).display === "none",
		};
	});
	ok(idx.wideScrolls && idx.labelsCut && idx.narrowButton, `${tag}: section index ${JSON.stringify(idx)}`);
	await page.locator('section[data-topic="edge-cases"] .section-index-current').nth(1).click();
	await page.waitForTimeout(400);
	const sheet = await page.evaluate(() => {
		const narrow = document.querySelectorAll('section[data-topic="edge-cases"] .section-index')[1];
		const list = narrow.querySelector(".section-index-list");
		const stage = narrow.closest(".kit-stage").getBoundingClientRect();
		const lr = list.getBoundingClientRect();
		return { open: narrow.classList.contains("is-open"), items: list.querySelectorAll(".section-index-item").length, within: lr.top >= stage.top - 1 && lr.bottom <= stage.bottom + 1 && lr.height <= stage.height * 0.8 + 2, scrolls: list.scrollHeight > list.clientHeight + 4 };
	});
	ok(sheet.open && sheet.items === 20 && sheet.within && sheet.scrolls, `${tag}: the 20-item sheet opens inside its column and scrolls ${JSON.stringify(sheet)}`);
	await page.keyboard.press("Escape");
	await page.waitForTimeout(300);

	// toasts: a three-line one stays on one axis; a fourth sends the oldest out
	await page.evaluate(() => document.querySelector('[data-gx-toast="long"]').click());
	await page.waitForTimeout(450);
	const tl = await page.evaluate(() => {
		const el = document.querySelector("body > .toast-region .toast");
		const r = el.getBoundingClientRect();
		const mid = (r.top + r.bottom) / 2;
		const c = (n) => {
			const b = el.querySelector(n).getBoundingClientRect();
			return Math.abs((b.top + b.bottom) / 2 - mid);
		};
		const lines = Math.round(el.querySelector(".toast-text").getBoundingClientRect().height / 20);
		return { lines, off: [c(".toast-icon"), c(".toast-text"), c(".toast-action"), c(".toast-close")].map((n) => Math.round(n * 10) / 10), within: r.left >= 0 && r.right <= window.innerWidth };
	});
	ok(tl.lines >= 3 && tl.off.every((n) => n <= 1.5) && tl.within, `${tag}: a ${tl.lines}-line toast stays on one axis ${JSON.stringify(tl)}`);
	await page.evaluate(() => {
		document.querySelectorAll("body > .toast-region .toast").forEach((t) => t.__toast && t.__toast.dismiss());
	});
	await page.waitForTimeout(400);
	await page.evaluate(() => document.querySelector('[data-gx-toast="four"]').click());
	await page.waitForTimeout(500);
	const four = await page.evaluate(() => [...document.querySelectorAll("body > .toast-region .toast:not(.is-leaving)")].map((t) => t.textContent.trim().slice(0, 14)));
	ok(four.length === 3 && !four.some((t) => t.includes("number 1")) && four.some((t) => t.includes("number 4")), `${tag}: four toasts leave three, the oldest gone ${JSON.stringify(four)}`);
	await page.evaluate(() => {
		document.querySelectorAll("body > .toast-region .toast").forEach((t) => t.__toast && t.__toast.dismiss());
	});

	// wrapping text hyphenates; a button never grows past its container
	const wrap = await page.evaluate(() => {
		const set = document.createElement("div");
		set.style.cssText = "width:120px";
		set.innerHTML = '<span class="setting-label">x</span><button type="button" class="btn-secondary">Szolgáltatásfelhasználási feltételek elfogadása</button>';
		document.querySelector('section[data-topic="edge-cases"]').appendChild(set);
		const cs = getComputedStyle(set.firstChild);
		const b = set.lastChild.getBoundingClientRect();
		const out = { hyphens: cs.hyphens, wrap: cs.overflowWrap, btnW: Math.round(b.width) };
		set.remove();
		return out;
	});
	ok(wrap.hyphens === "auto" && wrap.wrap === "anywhere" && wrap.btnW <= 120, `${tag}: wrapping text hyphenates, a long button stays inside its box ${JSON.stringify(wrap)}`);
	ok(errors.length === 0, `${tag}: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

// the sidebar at 240, 300 and 480px (desktop)
{
	const { ctx, page, errors } = await open("gallery.html", { w: 1440, h: 900 });
	await goTopic(page, "edge-cases");
	for (const sbw of [240, 300, 480]) {
		await page.locator(`section[data-topic="edge-cases"] .seg-option[data-value="${sbw}"]`).click();
		await page.waitForTimeout(250);
		const sb = await page.evaluate(() => {
			const side = document.getElementById("gx-sb");
			const pair = document.getElementById("gx-pair");
			const halves = [...pair.children];
			const tops = new Set(halves.map((b) => Math.round(b.getBoundingClientRect().top)));
			const label = (b) => b.querySelector("span");
			return {
				w: Math.round(side.getBoundingClientRect().width),
				half: Math.round(halves[0].getBoundingClientRect().width),
				oneRow: tops.size === 1,
				icons: halves.map((b) => getComputedStyle(b.querySelector("svg")).display !== "none"),
				labelsWhole: halves.every((b) => label(b).scrollWidth <= label(b).clientWidth + 1),
				overflowsX: side.scrollWidth > side.clientWidth + 1,
				titles: [...side.querySelectorAll(".sb-title, .profile-name, .profile-mail")].every((t) => getComputedStyle(t).textOverflow === "ellipsis"),
				sbCountWhole: [...side.querySelectorAll(".sb-count, .sb-hidden-count")].every((c) => c.scrollWidth <= c.clientWidth + 1 && /^(\d{1,3}|999\+)$/.test(c.textContent)),
			};
		});
		ok(sb.w === sbw, `the sidebar is ${sbw}px wide (${sb.w})`);
		ok(sb.oneRow && !sb.overflowsX && sb.titles && sb.sbCountWhole, `sidebar ${sbw}: the pair stays on one row, nothing overflows, names are cut with an ellipsis, counts are whole ${JSON.stringify(sb)}`);
		ok(sb.icons.every((x) => x === (sb.half >= 120)), `sidebar ${sbw}: each half is ${sb.half}px, so ${sb.half >= 120 ? "icon and label" : "labels without icons"} ${JSON.stringify(sb.icons)}`);
		ok(sb.labelsWhole, `sidebar ${sbw}: the pair's labels are not cut`);
	}
	// a sub-page (page-shell--sub) has the left edge of an index page at any column width; the old narrow shell did not
	const edges = await page.evaluate(() => {
		const out = {};
		for (const w of [1100, 1500]) {
			const host = document.createElement("div");
			host.style.cssText = `width: ${w}px`;
			host.innerHTML = '<div class="page-shell page-shell--index"><h1 class="page-title" id="e-i">x</h1></div><div class="page-shell page-shell--sub"><h1 class="page-title" id="e-s">x</h1><div id="e-c">c</div></div><div class="page-shell page-shell--narrow"><h1 class="page-title" id="e-n">x</h1></div>';
			document.body.appendChild(host);
			const left = (id) => Math.round(host.querySelector("#" + id).getBoundingClientRect().left);
			out[w] = { index: left("e-i"), sub: left("e-s"), narrow: left("e-n"), column: Math.round(host.querySelector("#e-c").getBoundingClientRect().width) };
			host.remove();
		}
		return out;
	});
	ok(edges[1100].index === edges[1100].sub && edges[1500].index === edges[1500].sub, `a sub-page lines up with an index page at 1100 and 1500px ${JSON.stringify(edges)}`);
	ok(edges[1500].narrow !== edges[1500].sub, `(the old narrow shell would not) ${JSON.stringify(edges[1500])}`);
	ok(errors.length === 0, `sidebar widths: console problems: ${errors.join("; ")}`);
	await ctx.close();
}

section("document editing: edge cases at 320, 360 and 390px (the quote chip, the changes bar, the peek, a note)");
for (const w of [320, 360, 390]) {
	const { ctx, page, errors } = await open("gallery.html", { w, h: 800, dpr: 2 });
	const tag = `document edge cases at ${w}`;
	await goTopic(page, "edge-cases");
	await page.waitForTimeout(300);
	const r = await page.evaluate(() => {
		const out = {};
		const lines = (el) => {
			const cs = getComputedStyle(el);
			return { h: el.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight), clamp: String(cs.webkitLineClamp), cut: el.scrollHeight > el.clientHeight + 1 };
		};
		out.quote = lines(document.getElementById("gx-quote-long"));
		out.peek = lines(document.querySelector("#gx-doc-more .composer-peek-text"));
		out.bars = [...document.querySelectorAll("#gx-doc-bars .changes-bar")].map((bar) => {
			const br = bar.getBoundingClientRect();
			const row = bar.querySelector(".changes-bar-row");
			const btns = [...bar.querySelectorAll(".changes-bar-actions button, .changes-bar-step button")];
			const title = bar.querySelector(".changes-bar-title");
			const sum = bar.querySelector(".changes-bar-summary");
			const cs = title ? getComputedStyle(title) : null;
			return {
				rowH: Math.round(row.getBoundingClientRect().height),
				sticks: btns.filter((b) => { const q = b.getBoundingClientRect(); return q.right > br.right + 0.5 || q.left < br.left - 0.5; }).length,
				// a button's words sit whole inside its box (the hit area's pseudo-element is not its text)
				whole: btns.filter((b) => b.textContent.trim()).every((b) => {
					const rg = document.createRange();
					rg.selectNodeContents(b);
					const t = rg.getBoundingClientRect();
					const q = b.getBoundingClientRect();
					return t.left >= q.left - 0.5 && t.right <= q.right + 0.5;
				}),
				title: title ? title.textContent.trim() : "",
				titleEllipsis: cs ? cs.textOverflow === "ellipsis" && cs.whiteSpace === "nowrap" : false,
				summaryCut: sum ? sum.scrollWidth > sum.clientWidth + 1 : null,
				count: (bar.querySelector(".changes-bar-count") || {}).textContent || "",
				boxSticks: bar.scrollWidth > bar.clientWidth + 1,
			};
		});
		const nc = document.getElementById("gx-note-long");
		const nt = nc.querySelector(".note-card-text");
		const nq = nc.querySelector(".note-card-quote");
		out.note = { sticks: nc.scrollWidth > nc.clientWidth + 1, textSticks: nt.scrollWidth > nt.clientWidth + 1, quoteCut: nq.scrollWidth > nq.clientWidth + 1 };
		return out;
	});
	ok(r.quote.h <= r.quote.lh * 2 + 2 && r.quote.clamp === "2" && r.quote.cut, `${tag}: a long quote clamps to two lines (${Math.round(r.quote.h)}px, line ${r.quote.lh}, clamp ${r.quote.clamp}, cut ${r.quote.cut})`);
	ok(r.peek.h <= r.peek.lh * 2 + 2 && r.peek.cut, `${tag}: a long peek clamps to two lines (${Math.round(r.peek.h)}px)`);
	const [en, hu, huB, many] = r.bars;
	ok(en.rowH <= 52 && en.sticks === 0 && !en.boxSticks, `${tag}: the English bar is one row at 360 (${JSON.stringify(en)})`);
	ok(hu.rowH <= 52 && hu.sticks === 0 && hu.whole && !hu.boxSticks, `${tag}: the Hungarian bar is one row and fits (${JSON.stringify(hu)})`);
	ok(huB.sticks === 0 && huB.whole && !huB.boxSticks && huB.rowH > 52, `${tag}: long Hungarian labels take a second line and nothing sticks out (${JSON.stringify(huB)})`);
	ok(many.title === "999+ suggestions" && /999\+/.test(many.count) && many.sticks === 0 && !many.boxSticks, `${tag}: counts read 999+ (${many.title}, ${many.count})`);
	ok(!r.note.sticks && !r.note.textSticks && r.note.quoteCut, `${tag}: a note wraps a long word and cuts its quote (${JSON.stringify(r.note)})`);
	ok(errors.length === 0, `${tag}: console problems: ${errors.join("; ")}`);
	await ctx.close();
}
{
	// a phone's bar has no summary (the popover shows it); on desktop a long one ends in an ellipsis and the title stays whole
	const { ctx, page } = await open("gallery.html", { w: 1440, h: 900 });
	await goTopic(page, "edge-cases");
	await page.waitForTimeout(300);
	const long = await page.evaluate(() => {
		const bar = document.querySelectorAll("#gx-doc-bars .changes-bar")[4];
		const sum = bar.querySelector(".changes-bar-summary");
		const title = bar.querySelector(".changes-bar-title");
		const br = bar.getBoundingClientRect();
		return { cut: sum.scrollWidth > sum.clientWidth + 1, ellipsis: getComputedStyle(sum).textOverflow === "ellipsis", titleWhole: title.scrollWidth <= title.clientWidth + 1, rowH: Math.round(bar.querySelector(".changes-bar-row").getBoundingClientRect().height), sticks: [...bar.querySelectorAll("button")].filter((b) => { const q = b.getBoundingClientRect(); return q.right > br.right + 0.5; }).length };
	});
	ok(long.cut && long.ellipsis && long.titleWhole && long.rowH <= 52 && long.sticks === 0, `document edge cases at 1440: a long summary ends in an ellipsis, the title stays whole, one row (${JSON.stringify(long)})`);
	await ctx.close();
}

section("motion: every piece of the README table moves in normal motion and does not under reduced motion");
{
	// One probe, run in both contexts. Every row is [open or arrive, close or leave]: the longest transition or animation
	// (seconds) the piece carries in each state. A row with no close is null.
	const MOTION_PROBE = async () => {
		const secs = (v) => v.split(",").map((s) => (/ms$/.test(s.trim()) ? parseFloat(s) / 1000 : parseFloat(s)) || 0);
		const dur = (el, pseudo) => {
			const cs = getComputedStyle(el, pseudo || null);
			return Math.max(0, ...secs(cs.transitionDuration), ...secs(cs.animationDuration));
		};
		// leaving is a transition (an arriving animation keeps its duration in the closed state, so it is not counted there)
		const tdur = (el, pseudo) => Math.max(0, ...secs(getComputedStyle(el, pseudo || null).transitionDuration));
		const fixture = (html, device, style = "") => {
			const h = document.createElement("div");
			h.setAttribute("data-device", device);
			if (style) h.style.cssText = style;
			h.innerHTML = html;
			document.body.appendChild(h);
			return h;
		};
		const rows = {};
		// [hidden] pieces: shown, then hidden again
		const byHidden = (name, el) => {
			el.hidden = false;
			const open = dur(el);
			el.hidden = true;
			rows[name] = [open, tdur(el)];
		};
		// is-open pieces: a class on a layer or a panel
		const byClass = (name, host, el, cls = "is-open") => {
			host.classList.add(cls);
			const open = dur(el);
			host.classList.remove(cls);
			rows[name] = [open, tdur(el)];
		};
		const d = fixture(
			'<div class="menu" id="mx-menu" hidden></div><div class="popover" id="mx-pop" hidden></div>' +
				'<div class="notice notice--card" id="mx-notice" hidden></div><div class="notice notice--band" id="mx-band" hidden></div>' +
				'<div class="toolbar toolbar--dock" id="mx-save" hidden></div>' +
				'<div class="layer" id="mx-layer"><div class="layer-stage"><div class="dialog" id="mx-dialog"></div></div></div>' +
				'<div class="layer layer--drawer" id="mx-drawer"><aside class="sidebar" id="mx-drawer-sb"></aside></div>' +
				'<aside class="side-panel" id="mx-panel"></aside>' +
				'<span class="tooltip" id="mx-tip"><button type="button">x</button><span class="tooltip-bubble">tip</span></span>' +
				'<div class="toast" id="mx-toast"></div><div class="arrive" id="mx-arrive"></div>' +
				'<button type="button" class="switch" role="switch" aria-checked="false" id="mx-switch"></button>' +
				'<button type="button" class="chip" id="mx-chip">x</button><button type="button" class="btn-primary" id="mx-btn">x</button>' +
				'<button type="button" class="btn-icon" id="mx-icon">x</button><button type="button" class="menu-item" id="mx-item">x</button>' +
				'<div class="list-row"><button type="button" class="list-main" id="mx-list">x</button></div><div class="sb-row" id="mx-sbrow"></div><input class="input" id="mx-input">' +
				'<textarea class="input--bare input--grow" id="mx-grow"></textarea><div class="composer-send"><span class="composer-send-icon" id="mx-sendicon"></span></div>' +
				'<div class="seg" id="mx-seg"><button type="button" class="seg-option" aria-pressed="true">A</button><button type="button" class="seg-option" aria-pressed="false">B</button></div>' +
				'<div class="tabs" id="mx-tabs"><button type="button" class="tab" role="tab" aria-selected="true">A</button><button type="button" class="tab" role="tab" aria-selected="false">B</button></div>' +
				'<div class="changes-bar" id="mx-cbar" hidden></div><div class="composer-peek" id="mx-peek" hidden></div><div class="sel-bubble" id="mx-bubble" hidden></div><div class="work-strip" id="mx-strip" hidden></div><p class="block-lock" id="mx-lock"></p><span class="change-mark" id="mx-mark">x</span>' +
				'<svg><circle class="ring-arc" id="mx-ring" r="9"/></svg><div class="meter"><span class="meter-seg" id="mx-meter"></span></div><div class="progress"><span class="progress-bar" id="mx-progress"></span></div>',
			"desktop",
		);
		const el = (id) => d.querySelector("#" + id);
		byHidden("menu", el("mx-menu"));
		byHidden("popover", el("mx-pop"));
		byHidden("notice card", el("mx-notice"));
		byHidden("notice band", el("mx-band"));
		byHidden("save bar", el("mx-save"));
		byHidden("changes bar", el("mx-cbar"));
		byHidden("reply peek", el("mx-peek"));
		byHidden("selection bubble", el("mx-bubble"));
		byHidden("work strip", el("mx-strip"));
		byClass("locked block", el("mx-lock"), el("mx-lock"), "is-locked");
		rows["change mark"] = [dur(el("mx-mark")), null];
		byClass("dialog (the layer)", el("mx-layer"), el("mx-layer"));
		byClass("dialog (the panel)", el("mx-layer"), el("mx-dialog"));
		byClass("drawer", el("mx-drawer"), el("mx-drawer-sb"));
		byClass("side panel", el("mx-panel"), el("mx-panel"));
		byClass("tooltip", el("mx-tip"), el("mx-tip").querySelector(".tooltip-bubble"));
		const toast = el("mx-toast");
		const enter = dur(toast);
		toast.classList.add("is-leaving");
		rows["toast"] = [enter, tdur(toast)];
		const arrive = el("mx-arrive");
		const arrived = dur(arrive);
		arrive.classList.add("is-leaving");
		rows["arrive"] = [arrived, tdur(arrive)];
		rows["switch"] = [dur(el("mx-switch"), "::after"), null];
		rows["chip (colours)"] = [dur(el("mx-chip")), null];
		rows["ring arc"] = [dur(el("mx-ring")), null];
		rows["meter part"] = [dur(el("mx-meter")), null];
		rows["progress bar"] = [dur(el("mx-progress")), null];
		rows["composer field"] = [dur(el("mx-grow")), null];
		rows["send / stop icons"] = [dur(el("mx-sendicon")), null];
		for (const [name, id] of [["button", "mx-btn"], ["icon button", "mx-icon"], ["menu item", "mx-item"], ["list row", "mx-list"], ["sidebar row", "mx-sbrow"], ["field", "mx-input"]]) rows["hover: " + name] = [dur(el(id)), null];
		// the phone's pieces
		const p = fixture(
			'<div class="menu menu--sheet" id="mx-sheet" hidden></div><div class="layer" id="mx-slayer"><div class="layer-stage"><div class="dialog dialog--sheet" id="mx-sdialog"></div></div></div>',
			"phone",
		);
		byHidden("bottom sheet (menu)", p.querySelector("#mx-sheet"));
		byClass("bottom sheet (dialog)", p.querySelector("#mx-slayer"), p.querySelector("#mx-sdialog"));
		// the section index's sheet, in a column narrower than 640px
		const s = fixture(
			'<div class="section-layout"><nav class="section-index" id="mx-si"><button type="button" class="section-index-current">x</button><div class="section-index-list" id="mx-sil"><a class="section-index-item">x</a></div><button type="button" class="section-index-scrim" id="mx-sis"></button></nav></div>',
			"phone",
			"container: main / inline-size; width: 400px",
		);
		byClass("section index sheet", s.querySelector("#mx-si"), s.querySelector("#mx-sil"));
		byClass("section index scrim", s.querySelector("#mx-si"), s.querySelector("#mx-sis"));
		// a switch-mode pane, and the soft fill of a segmented control
		const pane = document.querySelector('.section-layout:has(> .section-index[data-mode="switch"]) > .section-body > [data-section]');
		rows["switch-mode pane"] = [pane ? dur(pane) : -1, null];
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
		const seg = d.querySelector("#mx-seg.has-pill");
		rows["segmented control fill"] = [seg ? dur(seg, "::before") : -1, null];
		const tabs = d.querySelector("#mx-tabs.has-pill");
		rows["tabs fill"] = [tabs ? dur(tabs, "::before") : -1, null];
		const sil = document.querySelector(".section-index-list.has-pill");
		rows["section index fill"] = [sil ? dur(sil, "::before") : -1, null];
		// Home's block glides to its new centre: the animation the column runs while it has .is-gliding
		const hs = fixture('<div class="home-stage"><div class="home-column is-gliding" id="mx-home"></div></div>', "desktop");
		rows["home block glide"] = [dur(hs.querySelector("#mx-home")), null];
		hs.remove();
		d.remove();
		p.remove();
		s.remove();
		return rows;
	};
	const QUICKER = new Set(["menu", "popover", "notice card", "notice band", "save bar", "dialog (the layer)", "dialog (the panel)", "drawer", "side panel", "tooltip", "toast", "arrive", "bottom sheet (menu)", "bottom sheet (dialog)", "section index sheet", "changes bar", "reply peek", "selection bubble", "work strip", "locked block"]);
	const normal = await open("gallery.html", { w: 1440, h: 900 });
	await goTopic(normal.page, "section-index");
	const n = await normal.page.evaluate(MOTION_PROBE);
	const reduced = await open("gallery.html", { w: 1440, h: 900, reduced: true });
	await goTopic(reduced.page, "section-index");
	const r = await reduced.page.evaluate(MOTION_PROBE);
	for (const [name, [open, close]] of Object.entries(n)) {
		const hover = name.startsWith("hover: ");
		ok(open > 0.05 || (hover && open > 0.05), `${name}: opens or arrives with a transition or an animation (${open}s)`);
		if (hover) ok(Math.abs(open - 0.1) < 0.005, `${name}: hover and press run at --duration-micro (${open}s)`);
		if (close !== null) ok(close > 0.05 && (!QUICKER.has(name) || close < open), `${name}: closes or leaves in a shorter time (${close}s < ${open}s)`);
		const [ro, rc] = r[name];
		ok(ro <= 0.001 && (rc === null || rc <= 0.001), `${name}: nothing moves under reduced motion (${ro}s, ${rc}s)`);
	}
	ok(Object.keys(n).length >= 30, `the motion table has ${Object.keys(n).length} rows checked`);
	await normal.ctx.close();
	await reduced.ctx.close();
}

section("home stage: the block is centred, starts at the top when it is taller, and glides to its new centre");
{
	const PROBE = async () => {
		const frames = (n) => new Promise((resolve) => { const step = (i) => (i ? requestAnimationFrame(() => step(i - 1)) : resolve()); step(n); });
		const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
		const host = document.createElement("div");
		host.setAttribute("data-device", "desktop");
		host.style.cssText = "position:fixed;left:0;top:0;width:900px;height:600px;display:flex;flex-direction:column;z-index:1";
		host.innerHTML = '<div class="home-stage" id="hs"><div class="home-column" id="hc"><div id="hb" style="height:200px"></div></div></div>';
		document.body.appendChild(host);
		const hs = host.querySelector("#hs");
		const hc = host.querySelector("#hc");
		const hb = host.querySelector("#hb");
		const centre = () => {
			const s = hs.getBoundingClientRect();
			const c = hc.getBoundingClientRect();
			return Math.round(((c.top + c.height / 2) - (s.top + s.height / 2)) * 10) / 10;
		};
		const topGap = () => Math.round((hc.getBoundingClientRect().top - hs.getBoundingClientRect().top) * 10) / 10;
		const out = {};
		await frames(3);
		out.centred = centre();
		out.justify = getComputedStyle(hs).justifyContent;
		// it grows by 100px: the centre moves 50px, and the block glides there
		hb.style.height = "300px";
		await frames(2);
		out.glideClass = hc.classList.contains("is-gliding");
		out.glideTransform = getComputedStyle(hc).transform;
		out.glideDuration = parseFloat(getComputedStyle(hc).animationDuration) || 0;
		await wait(500);
		out.afterGrow = centre();
		out.settled = getComputedStyle(hc).transform === "none" && !hc.classList.contains("is-gliding");
		// taller than the stage: it starts at the top (24px of padding) and the stage scrolls to the end of it
		hb.style.height = "900px";
		await frames(2);
		await wait(500);
		out.tallTop = topGap();
		out.scrolls = hs.scrollHeight > hs.clientHeight + 10;
		hs.scrollTop = hs.scrollHeight;
		await frames(2);
		out.tallBottomGap = Math.round((hs.getBoundingClientRect().bottom - hc.getBoundingClientRect().bottom) * 10) / 10;
		hs.scrollTop = 0;
		// back to a short block: centred again
		hb.style.height = "200px";
		await frames(2);
		await wait(500);
		out.back = centre();
		// the window resizes (the stage's own height): the block is centred at once, with no glide
		host.style.height = "500px";
		await frames(2);
		out.resizeGlide = hc.classList.contains("is-gliding");
		out.resized = centre();
		host.remove();
		return out;
	};
	for (const reduced of [false, true]) {
		const { ctx, page } = await open("gallery.html", { w: 1440, h: 900, reduced });
		const r = await page.evaluate(PROBE);
		const tag = reduced ? "under reduced motion" : "in normal motion";
		ok(Math.abs(r.centred) <= 1, `home stage ${tag}: the block is centred vertically (${r.centred}px off)`);
		ok(Math.abs(r.afterGrow) <= 1 && r.settled, `home stage ${tag}: after it grows it is centred again, with no glide left (${r.afterGrow}px)`);
		ok(Math.abs(r.tallTop - 24) <= 1 && r.scrolls, `home stage ${tag}: a block taller than the stage starts at the top and the stage scrolls (${r.tallTop}px from the top)`);
		ok(Math.abs(r.tallBottomGap - 24) <= 1, `home stage ${tag}: the end of a tall block is reachable by scrolling (${r.tallBottomGap}px of padding below it)`);
		ok(Math.abs(r.back) <= 1, `home stage ${tag}: back to a short block it is centred again (${r.back}px)`);
		ok(Math.abs(r.resized) <= 1 && !r.resizeGlide, `home stage ${tag}: a resized stage re-centres the block at once, with no glide (${r.resized}px)`);
		if (!reduced) ok(r.glideClass && r.glideTransform !== "none" && r.glideDuration > 0.05, `home stage ${tag}: the block glides to its new centre (${r.glideClass}, ${r.glideTransform}, ${r.glideDuration}s)`);
		else ok(!r.glideClass || r.glideDuration <= 0.001, `home stage ${tag}: nothing moves (${r.glideClass}, ${r.glideDuration}s)`);
		await ctx.close();
	}
}

section("focus, reduced motion, contrast");
{
	const { ctx, page } = await open("gallery.html", { w: 1440, h: 900 });
	await goTopic(page, "fields");
	await page.keyboard.press("Tab");
	const targets = ["button.btn-primary", "input.input", ".select select", "button.switch", "input.checkbox", "input.radio", ".seg-option", ".search input", "button.chip"];
	await goTopic(page, "buttons");
	const focus = {};
	for (const t of [".btn-primary", ".btn-secondary", ".btn-ghost", ".btn-danger", ".btn-icon", ".btn-icon-bare"]) {
		focus[t] = await page.evaluate((s) => {
			document.querySelector(".kit-tab").focus();
			const el = document.querySelector(`section[data-topic=buttons] ${s}`);
			el.focus();
			const cs = getComputedStyle(el);
			return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2;
		}, t);
	}
	await page.keyboard.press("Tab");
	await goTopic(page, "fields");
	for (const t of ["input.input", ".select select", "button.switch", "input.checkbox", "input.radio", ".seg-option", ".search input"]) {
		focus[t] = await page.evaluate((s) => {
			const el = document.querySelector(`section[data-topic=fields] ${s}`);
			el.focus();
			const cs = getComputedStyle(el);
			const host = s === ".search input" ? getComputedStyle(el.closest(".search")) : cs;
			return (host.outlineStyle !== "none" && parseFloat(host.outlineWidth) >= 1.5) || cs.boxShadow !== "none";
		}, t);
	}
	await goTopic(page, "states");
	focus["button.chip"] = await page.evaluate(() => {
		const el = document.querySelector("section[data-topic=states] button.chip");
		el.focus();
		const cs = getComputedStyle(el);
		return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2;
	});
	await goTopic(page, "menus");
	focus[".menu-item"] = await page.evaluate(() => {
		const el = document.querySelector("section[data-topic=menus] .menu--static .menu-item");
		el.focus();
		const cs = getComputedStyle(el);
		return cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2;
	});
	const lacking = Object.entries(focus).filter(([, v]) => !v).map(([k]) => k);
	ok(lacking.length === 0, `focus is not visible on: ${lacking.join(", ")}`);
	console.log(`  ✓ focus ring checked on ${Object.keys(focus).length} control kinds`);
	await ctx.close();
}
{
	const { ctx, page } = await open("gallery.html", { w: 1440, h: 900, reduced: true });
	const r = await page.evaluate(() => ({
		tok: getComputedStyle(document.documentElement).getPropertyValue("--duration-standard").trim(),
		spin: getComputedStyle(document.querySelector(".spinner")).animationDuration,
	}));
	ok(r.tok === "0.01ms" && /^(0\.01ms|1e-05s)$/.test(r.spin), `prefers-reduced-motion: tokens ${r.tok}, spinner animation ${r.spin}`);
	await goTopic(page, "states");
	const sk = await page.evaluate(() => getComputedStyle(document.querySelector(".skeleton"), "::after").display);
	ok(sk === "none", `skeleton is static under reduced motion (::after display ${sk})`);
	await ctx.close();
}
{
	// contrast of the text the kit draws, both themes
	const lum = ([r, g, b]) => {
		const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
		return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
	};
	const ratio = (a, b) => {
		const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
		return (x + 0.05) / (y + 0.05);
	};
	for (const scheme of ["light", "dark"]) {
		const { ctx, page } = await open("gallery.html", { w: 1440, h: 900, scheme });
		const pairs = [
			["body text", "section[data-topic=tokens] .chat-text"],
			["muted text", "section[data-topic=fields] .field-help"],
			["btn-primary", "section[data-topic=buttons] .btn-primary"],
			["btn-danger", "section[data-topic=buttons] .btn-danger"],
			["btn-secondary", "section[data-topic=buttons] .btn-secondary"],
			["menu item", "section[data-topic=menus] .menu--static .menu-item"],
			["menu danger row", "section[data-topic=menus] .menu--static .menu-item--danger .menu-text"],
			["menu hint", "section[data-topic=menus] .menu--static .menu-hint"],
			["notice text", "section[data-topic=states] .notice .notice-text"],
			["warning notice", "section[data-topic=states] .notice--warning .notice-text"],
			["error notice", "section[data-topic=states] .notice--error .notice-text"],
			["notice action", "section[data-topic=states] .notice-action"],
			["toast text", "section[data-topic=states] .toast .toast-text"],
			["toast action", "section[data-topic=states] .toast-action"],
			["pill accent", "section[data-topic=states] .pill--accent"],
			["pill success", "section[data-topic=states] .pill--success"],
			["pill warning", "section[data-topic=states] .pill--warning"],
			["pill danger", "section[data-topic=states] .pill--danger"],
			["pill neutral", "section[data-topic=states] .pill--neutral"],
			["badge", "section[data-topic=states] .badge"],
			["chip selected label", "section[data-topic=states] .chip[aria-pressed=true] .chip-label"],
			["chip label", "section[data-topic=states] .chip[aria-pressed=false]:not([disabled]) .chip-label"],
			["field error", "section[data-topic=fields] .field-error span"],
			["tab", "section[data-topic=lists] .tab[aria-selected=true]"],
			["tab (idle)", "section[data-topic=lists] .tab[aria-selected=false]"],
			["list meta", "section[data-topic=lists] .list-meta"],
			["empty text", "section[data-topic=states] .empty-text"],
			["cant-open line", "section[data-topic=states] .cant-open-line"],
			["dialog desc (static)", "section[data-topic=dialogs] .dialog-desc"],
		];
		const bad = [];
		for (const [label, sel] of pairs) {
			const topic = sel.match(/data-topic=(\w+)/)[1];
			await goTopic(page, topic);
			const res = await page.evaluate((s) => {
				const el = document.querySelector(s.replace("section[data-topic=", "section[data-topic=")) ;
				if (!el) return { missing: true };
				const parse = (c) => {
					const m = c.match(/rgba?\(([^)]+)\)/);
					if (m) {
						const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
						return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
					}
					const s2 = c.match(/color\(srgb ([^)]+)\)/);
					if (s2) {
						const p = s2[1].split(/[ /]+/).filter(Boolean).map(Number);
						return { c: p.slice(0, 3).map((v) => v * 255), a: p.length > 3 ? p[3] : 1 };
					}
					return { c: [0, 0, 0], a: 0 };
				};
				const over = (top, bottom) => ({ c: top.c.map((v, i) => v * top.a + bottom.c[i] * (1 - top.a)), a: 1 });
				// the background: composite every ancestor's background over the page's
				const chain = [];
				for (let n = el; n; n = n.parentElement) chain.push(parse(getComputedStyle(n).backgroundColor));
				let bg = { c: parse(getComputedStyle(document.body).backgroundColor).c, a: 1 };
				for (const layer of chain.reverse()) if (layer.a > 0) bg = over(layer, bg);
				const fg = parse(getComputedStyle(el).color);
				const text = fg.a < 1 ? over(fg, bg) : fg;
				return { fg: text.c, bg: bg.c, size: parseFloat(getComputedStyle(el).fontSize), disabled: el.disabled || el.matches("[disabled]") };
			}, sel);
			if (res.missing) {
				bad.push(`${label}: not found`);
				continue;
			}
			const r = ratio(res.fg, res.bg);
			if (r < 4.5) bad.push(`${label} ${r.toFixed(2)}:1 (${res.size}px)`);
		}
		if (bad.length) note(`contrast under 4.5:1 in ${scheme}: ${bad.join("; ")}`);
		else console.log(`  ✓ contrast: ${pairs.length} text pairs at 4.5:1 or better in ${scheme}`);
		ok(bad.filter((b) => /^(body|muted text|btn-|toast|menu item|notice text|field error|tab:)/.test(b)).length === 0 && !bad.some((b) => /not found/.test(b)), `${scheme}: key text pairs under 4.5:1: ${bad.join("; ")}`);
		await ctx.close();
	}
}

await browser.close();
console.log(`\n${failures.length ? `FAILED: ${failures.length} of ${checks} checks` : `PASSED: ${checks} checks`}${notes.length ? `, ${notes.length} notes` : ""}`);
process.exit(failures.length ? 1 : 0);
