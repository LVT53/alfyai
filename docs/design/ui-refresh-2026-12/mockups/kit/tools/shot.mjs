// Ad-hoc screenshot helper (Playwright from the repo's node_modules, Chromium already installed).
//
//   node tools/shot.mjs <page.html> <out.png> [--w 1440] [--h 900] [--dpr 1] [--theme dark] [--device phone]
//        [--lang hu] [--motion reduced] [--view both] [--topic id] [--full] [--eval "js"] [--wait 300]
//        [--click "selector"]...   (clicks run before --eval)
//
// Never runs `playwright install`.
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(decodeURIComponent(new URL("../../../../../../package.json", import.meta.url).pathname));
const { chromium } = require("playwright");

const argv = process.argv.slice(2);
const [page, out] = argv;
const opt = (name, def) => {
	const i = argv.indexOf(`--${name}`);
	return i < 0 ? def : argv[i + 1];
};
const all = (name) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1]] : []));
const has = (name) => argv.includes(`--${name}`);

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(here, "..", page);
const w = +opt("w", 1440);
const h = +opt("h", 900);
const q = new URLSearchParams();
for (const k of ["device", "theme", "lang", "motion", "view"]) if (opt(k)) q.set(k, opt(k));

const browser = await chromium.launch();
const ctx = await browser.newContext({
	viewport: { width: w, height: h },
	deviceScaleFactor: +opt("dpr", 1),
	colorScheme: opt("scheme", "light"),
	reducedMotion: opt("motion") === "reduced" ? "reduce" : "no-preference",
});
const pg = await ctx.newPage();
const errors = [];
pg.on("console", (m) => {
	if (m.type() === "error") errors.push(m.text());
});
pg.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
const url = `${pathToFileURL(file).href}${q.toString() ? `?${q}` : ""}${opt("topic") ? `#${opt("topic")}` : ""}`;
await pg.goto(url);
await pg.waitForFunction(() => document.documentElement.classList.contains("kit-ready"));
await pg.evaluate(() => document.fonts.ready);
for (const sel of all("click")) await pg.click(sel);
if (opt("eval")) await pg.evaluate(opt("eval"));
await pg.waitForTimeout(+opt("wait", 350));
await pg.screenshot({ path: path.resolve(out), fullPage: has("full") });
console.log(`saved ${out}${errors.length ? `\nconsole errors:\n- ${errors.join("\n- ")}` : ""}`);
await browser.close();
