// Makes one self-contained HTML file from a page: kit.css and every <style>/<script src> it links
// are inlined, and every local image the page names becomes a data URI: in markup (src, data-crop,
// data-full…), in a script's data ("img/…"), or in CSS (url(…)). Handy when a page has to be
// published as a single file. Nothing is changed in the sources.
//
//   node tools/bundle.mjs <page/index.html> <out.html>
//
// A path only counts when the file exists beside the page, so template strings such as
// src="${item.thumb}" and file names shown as text are left alone. Paths that look like local
// images but are missing are listed as a warning.
//
// An <iframe src="page.html"> (a page that embeds another page of its own, such as the maintenance
// screen) becomes <iframe srcdoc="...">: the embedded file is bundled the same way first (its
// assets are looked up beside IT), then escaped (& and ") into the attribute. A query string or a
// hash on the src is dropped: an srcdoc page has no URL of its own to read it from.
import fs from "node:fs";
import path from "node:path";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
	console.error("usage: node tools/bundle.mjs <page.html> <out.html>");
	process.exit(2);
}
const remote = /^(https?:)?\/\//;
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml" };
const missing = new Set();
const embedded = new Map(); // an embedded file bundled once, whatever number of iframes name it

// A local image path: relative, no spaces, quotes or template expressions, with an image extension.
const IMAGE_PATH = String.raw`(?:\.\.?\/)?[\w.\/-]+\.(?:png|jpe?g|webp|gif|svg)`;

function bundle(srcFile) {
const dir = path.dirname(path.resolve(srcFile));
const read = (rel) => fs.readFileSync(path.resolve(dir, rel));
let html = fs.readFileSync(srcFile, "utf8");
// An embedded page first (before the scripts are inlined, so a template string in a script is never touched):
// bundle it (its own assets, beside it), then put it in srcdoc.
html = html.replace(/<iframe\b([^>]*?)\ssrc="([^"#?]+\.html?)(?:[?#][^"]*)?"([^>]*)>/gi, (m, before, rel, after) => {
	if (remote.test(rel)) return m;
	const file = path.resolve(dir, rel);
	if (!fs.existsSync(file)) {
		missing.add(rel);
		return m;
	}
	if (!embedded.has(file)) embedded.set(file, bundle(file).replace(/&/g, "&amp;").replace(/"/g, "&quot;"));
	return `<iframe${before} srcdoc="${embedded.get(file)}"${after}>`;
});
html = html.replace(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*>/g, (m, href) => (remote.test(href) ? m : `<style>\n${read(href).toString("utf8").replace(/<\/style/gi, "<\\/style")}\n</style>`));
html = html.replace(/<script\s+src="([^"]+)"\s*><\/script>/g, (m, s) => (remote.test(s) ? m : `<script>\n${read(s).toString("utf8").replace(/<\/script/gi, "<\\/script")}\n</script>`));

const swap = (m, open, rel, close) => {
	if (remote.test(rel)) return m;
	const file = path.resolve(dir, rel);
	if (!fs.existsSync(file)) {
		missing.add(rel);
		return m;
	}
	const mime = MIME[path.extname(rel).toLowerCase()];
	return `${open}data:${mime};base64,${fs.readFileSync(file).toString("base64")}${close}`;
};
// Quoted paths: src="…", data-full="…", "img/…" in a script, url("…") in CSS.
html = html.replace(new RegExp(`(["'])(${IMAGE_PATH})(\\1)`, "gi"), swap);
// Unquoted CSS url(…).
html = html.replace(new RegExp(`(url\\()(${IMAGE_PATH})(\\))`, "gi"), swap);

return html;
}

const html = bundle(src);
fs.writeFileSync(out, html);
if (missing.size) console.warn(`not found beside the page, left as paths: ${[...missing].join(", ")}`);
console.log(`wrote ${out}: ${(html.length / 1024 / 1024).toFixed(2)} MB`);
