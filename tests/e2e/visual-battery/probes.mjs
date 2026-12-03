// Browser probes from the December verification, kept together because Playwright
// serializes PAGE_LIB into Chromium. No application or user data leaves the worker.
import { languagePairs } from "./language-pairs";

const MAX_INFORMATIONAL_FLAGS = 10;
const R6_MAX_BUTTONS = 8;
const RULES = [
	"R1",
	"R2",
	"R3",
	"R4",
	"R5",
	"R6",
	"R7",
	"R8",
	"R9",
	"R10",
	"R11",
	"R12",
	"R13",
	"R14",
];

const contexts = new WeakMap();

function contextFor(page) {
	let c = contexts.get(page);
	if (c) return c;
	c = {
		events: [],
		anims: [],
		cdp: null,
		cdpTried: false,
		cdpError: null,
		attachedAt: Date.now(),
		calls: 0,
	};
	page.on("console", (msg) => {
		if (msg.type() !== "error") return;
		const loc = msg.location?.() ?? {};
		if (c.events.length < 200)
			c.events.push({
				kind: "console",
				text: msg.text().slice(0, 400),
				url: loc.url ?? "",
				line: loc.lineNumber ?? 0,
			});
	});
	page.on("pageerror", (err) => {
		if (c.events.length < 200)
			c.events.push({
				kind: "pageerror",
				text: String(err?.message ?? err).slice(0, 400),
				url: "",
				line: 0,
			});
	});
	contexts.set(page, c);
	return c;
}

async function cdpFor(page, c) {
	if (c.cdp || c.cdpTried) return c.cdp;
	c.cdpTried = true;
	try {
		const cdp = await page.context().newCDPSession(page);
		cdp.on("Animation.animationStarted", ({ animation }) => {
			if (c.anims.length > 4000) return;
			c.anims.push({
				type: animation.type,
				name: animation.name || animation.cssId || "",
				duration: animation.source?.duration,
				delay: animation.source?.delay,
				iterations: animation.source?.iterations,
			});
		});
		await cdp.send("Animation.enable");
		c.cdp = cdp;
	} catch (error) {
		c.cdpError = String(error).slice(0, 160);
	}
	return c.cdp;
}

/** Start listening (console, page errors, animations). Call once per page, early. */
export async function attachBattery(page) {
	const c = contextFor(page);
	await cdpFor(page, c);
	return c;
}

function parseCell(cell) {
	const out = { width: null, theme: null, language: null, touch: null };
	if (cell && typeof cell === "object") {
		out.width = Number(cell.width ?? cell.w ?? NaN);
		out.theme = cell.theme ?? cell.scheme ?? null;
		out.language = cell.language ?? cell.lang ?? cell.locale ?? null;
		out.touch = cell.touch ?? cell.mobile ?? null;
		if (!Number.isFinite(out.width)) out.width = null;
	} else if (typeof cell === "string") {
		const m = /(\d{3,4})\D+(light|dark)\D+(en|hu)/.exec(cell);
		if (m)
			Object.assign(out, { width: Number(m[1]), theme: m[2], language: m[3] });
	}
	if (out.touch === null && out.width !== null) out.touch = out.width < 500;
	return out;
}

// ---------------------------------------------------------------------------------------------
// Page side: installed once per document as window.__z2b
// ---------------------------------------------------------------------------------------------
function PAGE_LIB() {
	if (window.__z2b && window.__z2b.v === 8) return;

	// ---- constants
	const INTERACTIVE_SEL =
		'a[href],button,input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="option"],[role="switch"],[role="checkbox"],[role="radio"],[role="slider"],[role="combobox"],[role="searchbox"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
	const CONTROL_SEL =
		'button,[role="button"],[role="tab"],[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"],[role="option"],[role="switch"],summary,input[type="button"],input[type="submit"]';
	const CONTROL_CLASS =
		/(^|[-_])(chip|pill|tab|btn|button|tag|segment|segmented)([-_]|$)/;
	const BUTTONISH_SEL =
		'button,[role="button"],input[type="button"],input[type="submit"],a[class*="btn"],a[class*="button"]';
	const OVERLAY_SEL =
		'dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"],[role="menu"],[role="listbox"],[role="tooltip"],[popover],[class*="backdrop"],[class*="overlay"],[class*="scrim"],[class*="popover"],[class*="dropdown"],[class*="sheet"],[class*="drawer"],[class*="modal"],[class*="lightbox"],[class*="popup"]';
	const DESTRUCTIVE_LABEL =
		/\b(delete|remove|discard|erase|permanently|revoke|sign out|log out|logout|clear all|reset|deactivate|törl|töröl|eltávolít|elvet|végleg|kijelentkez|visszavon|alaphelyzet|megszüntet)/i;
	const DANGER_CLASS =
		/danger|destructive|critical|delete|remove|\bred\b|error/i;
	const SKIP_TEXT_TAGS = new Set([
		"SCRIPT",
		"STYLE",
		"NOSCRIPT",
		"TEXTAREA",
		"OPTION",
		"TITLE",
		"TEMPLATE",
		"CANVAS",
	]);

	// ---- colour maths (global caches are fine)
	const colorCache = new Map();
	let canvases = null;
	function viaCanvas(str) {
		try {
			canvases ??= [
				document.createElement("canvas"),
				document.createElement("canvas"),
			];
			const px = [];
			for (let k = 0; k < 2; k++) {
				const cv = canvases[k];
				cv.width = cv.height = 1;
				const g = cv.getContext("2d", { willReadFrequently: true });
				g.clearRect(0, 0, 1, 1);
				g.fillStyle = k === 0 ? "#000" : "#fff";
				g.fillRect(0, 0, 1, 1);
				g.fillStyle = str;
				g.fillRect(0, 0, 1, 1);
				px.push(g.getImageData(0, 0, 1, 1).data);
			}
			const [pb, pw] = px;
			const a =
				1 - (pw[0] - pb[0] + (pw[1] - pb[1]) + (pw[2] - pb[2])) / (3 * 255);
			if (a < 0.003) return [0, 0, 0, 0];
			return [pb[0] / a, pb[1] / a, pb[2] / a, Math.min(1, a)];
		} catch {
			return [0, 0, 0, 1];
		}
	}
	function parseColor(str) {
		let v = colorCache.get(str);
		if (v) return v;
		const m =
			/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(
				str,
			);
		const srgb =
			/^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/.exec(
				str,
			);
		if (m)
			v = [
				+m[1],
				+m[2],
				+m[3],
				m[4] === undefined ? 1 : m[5] ? +m[4] / 100 : +m[4],
			];
		else if (srgb)
			v = [
				+srgb[1] * 255,
				+srgb[2] * 255,
				+srgb[3] * 255,
				srgb[4] === undefined ? 1 : srgb[5] ? +srgb[4] / 100 : +srgb[4],
			];
		else if (str === "transparent" || str === "") v = [0, 0, 0, 0];
		else v = viaCanvas(str);
		colorCache.set(str, v);
		return v;
	}
	const lin = (channel) => {
		const c = channel / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	const lum = (c) =>
		0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
	const ratioOf = (a, b) => {
		const la = lum(a),
			lb = lum(b);
		return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
	};
	const over = (fg, a, bg) => [
		fg[0] * a + bg[0] * (1 - a),
		fg[1] * a + bg[1] * (1 - a),
		fg[2] * a + bg[2] * (1 - a),
	];
	const hex = (c) =>
		"#" +
		c
			.slice(0, 3)
			.map((x) =>
				Math.max(0, Math.min(255, Math.round(x)))
					.toString(16)
					.padStart(2, "0"),
			)
			.join("");
	const norm = (s) => (s || "").replace(/\s+/g, " ").trim();

	// ---- one environment per run: caches that must not outlive a measurement
	function createEnv() {
		const E = {};
		const styleCache = new WeakMap();
		const S = (el) => {
			let s = styleCache.get(el);
			if (!s) {
				s = getComputedStyle(el);
				styleCache.set(el, s);
			}
			return s;
		};
		const visCache = new WeakMap();
		const isVis = (el) => {
			let v = visCache.get(el);
			if (v === undefined) {
				try {
					v = el.checkVisibility({
						checkOpacity: true,
						checkVisibilityCSS: true,
						opacityProperty: true,
						visibilityProperty: true,
					});
				} catch {
					v = el.getClientRects().length > 0;
				}
				visCache.set(el, v);
			}
			return v;
		};
		const opCache = new WeakMap();
		const cumOp = (el) => {
			if (el?.nodeType !== 1) return 1;
			let v = opCache.get(el);
			if (v === undefined) {
				v = (parseFloat(S(el).opacity) || 0) * cumOp(el.parentElement);
				opCache.set(el, v);
			}
			return v;
		};
		const canvasDefault = () =>
			/dark/.test(S(document.documentElement).colorScheme) &&
			!/light/.test(S(document.documentElement).colorScheme)
				? [18, 18, 18]
				: [255, 255, 255];
		const bgCache = new WeakMap();
		function bgOf(el) {
			let v = bgCache.get(el);
			if (v) return v;
			const s = S(el);
			const own = parseColor(s.backgroundColor);
			const a = own[3] * cumOp(el);
			const hasImg = s.backgroundImage && s.backgroundImage !== "none";
			if (a >= 0.999) v = { rgb: [own[0], own[1], own[2]], unknown: !!hasImg };
			else {
				const below = el.parentElement
					? bgOf(el.parentElement)
					: { rgb: canvasDefault(), unknown: false };
				v = {
					rgb: a > 0 ? over(own, a, below.rgb) : below.rgb,
					unknown: below.unknown || !!hasImg,
				};
			}
			bgCache.set(el, v);
			return v;
		}
		function contrastOf(el) {
			const s = S(el);
			const bg = bgOf(el);
			if (bg.unknown) return null;
			const fill = parseColor(s.webkitTextFillColor || s.color);
			const c = parseColor(s.color);
			const col = fill[3] < 0.1 ? null : c;
			if (!col) return null;
			const a = col[3] * cumOp(el);
			const fg = over(col, a, bg.rgb);
			return { ratio: ratioOf(fg, bg.rgb), fg, bg: bg.rgb };
		}

		// clipping ancestors, linked list from the inside out
		const clipLink = new WeakMap();
		function clipsOf(el) {
			if (!el) return null;
			let v = clipLink.get(el);
			if (v !== undefined) return v;
			const s = S(el);
			const clips =
				el !== document.documentElement &&
				el !== document.body &&
				(s.overflowX !== "visible" || s.overflowY !== "visible");
			const up = clipsOf(el.parentElement);
			v = clips ? { a: el, next: up } : up;
			clipLink.set(el, v);
			return v;
		}
		const positioned = (e) => {
			const s = S(e);
			return (
				s.position !== "static" ||
				s.transform !== "none" ||
				s.filter !== "none" ||
				s.willChange === "transform"
			);
		};
		/** The part of `rect` (an element's, or a text range's) that is not cut off by an ancestor; null when none is left. */
		function visRect(el, rect) {
			let l = rect.left,
				t = rect.top,
				r = rect.right,
				b = rect.bottom;
			const pos = S(el).position;
			let scroll = false;
			if (pos === "fixed") return { l, t, r, b, scroll };
			let cb = null;
			if (pos === "absolute") {
				for (
					cb = el.parentElement;
					cb && cb !== document.documentElement && !positioned(cb);
					cb = cb.parentElement
				);
			}
			for (let n = clipsOf(el.parentElement); n; n = n.next) {
				const a = n.a;
				if (cb && a !== cb && cb.contains(a)) continue; // below the containing block: does not clip an absolute element
				const ar = a.getBoundingClientRect();
				const al = ar.left + a.clientLeft,
					at = ar.top + a.clientTop;
				const s = S(a);
				if (s.overflowX !== "visible") {
					l = Math.max(l, al);
					r = Math.min(r, al + a.clientWidth);
					if (
						(s.overflowX === "auto" || s.overflowX === "scroll") &&
						a.scrollWidth > a.clientWidth + 1
					)
						scroll = true;
				}
				if (s.overflowY !== "visible") {
					t = Math.max(t, at);
					b = Math.min(b, at + a.clientHeight);
				}
				if (l >= r || t >= b) return null;
			}
			return { l, t, r, b, scroll };
		}
		const cssPath = (el) => {
			const parts = [];
			for (
				let e = el, depth = 0;
				e && e.nodeType === 1 && depth < 5;
				e = e.parentElement, depth++
			) {
				let p = e.localName;
				const tid = e.getAttribute("data-testid");
				if (e.id && /^[A-Za-z][\w-]*$/.test(e.id) && !/\d{4,}/.test(e.id)) {
					parts.unshift(`${p}#${e.id}`);
					break;
				}
				if (tid) {
					parts.unshift(`${p}[data-testid="${tid}"]`);
					break;
				}
				const cls = [...e.classList]
					.filter((c) => !/^svelte-/.test(c))
					.slice(0, 2);
				if (cls.length) p += `.${cls.map((c) => CSS.escape(c)).join(".")}`;
				const par = e.parentElement;
				if (par) {
					const same = [...par.children].filter(
						(c) => c.localName === e.localName,
					);
					if (same.length > 1) p += `:nth-of-type(${same.indexOf(e) + 1})`;
				}
				parts.unshift(p);
			}
			return parts.join(" > ");
		};
		const text80 = (el) =>
			norm(el.textContent ?? el.textContent).slice(0, 80) ||
			norm(
				el.getAttribute("aria-label") ||
					el.getAttribute("title") ||
					el.getAttribute("alt") ||
					"",
			).slice(0, 80);
		Object.assign(E, {
			S,
			isVis,
			cumOp,
			bgOf,
			contrastOf,
			clipsOf,
			visRect,
			cssPath,
			text80,
		});
		return E;
	}

	const r1 = (n) => Math.round(n * 10) / 10;
	const r2 = (n) => Math.round(n * 100) / 100;

	// ---- the run: static rules in one pass over the DOM
	function run(opts) {
		const E = createEnv();
		const { S, isVis, cssPath, text80 } = E;
		const t00 = performance.now();
		const vw = document.documentElement.clientWidth;
		const vh = window.innerHeight;
		const cell = {
			width: opts.cell.width ?? window.innerWidth,
			language:
				opts.cell.language ??
				(document.documentElement.lang || "en").slice(0, 2),
			touch:
				opts.cell.touch ??
				(matchMedia("(pointer: coarse)").matches || window.innerWidth < 500),
		};
		const flags = {};
		const counts = {};
		const ms = {};
		const errors = [];
		const checked = {};
		for (const r of opts.rules) {
			flags[r] = [];
			counts[r] = 0;
		}
		const flag = (rule, selector, text, measure) => {
			counts[rule]++;
			if (
				!["R2", "R3", "R7", "R8", "R12"].includes(rule) ||
				flags[rule].length < opts.max
			)
				flags[rule].push({ rule, selector, text, measure });
		};
		const timed = (rule, fn) => {
			const t0 = performance.now();
			try {
				fn();
			} catch (e) {
				errors.push(
					rule +
						": " +
						String(
							e?.stack ? e.stack.split("\n").slice(0, 2).join(" | ") : e,
						).slice(0, 220),
				);
			}
			ms[rule] = r1(performance.now() - t0);
		};

		// pass: collect
		const all = [];
		const interactive = [];
		const controls = [];
		const clippers = [];
		const classed = [];
		const timedEls = [];
		for (const el of document.body.querySelectorAll("*")) {
			const tag = el.localName;
			if (
				tag === "script" ||
				tag === "style" ||
				tag === "noscript" ||
				tag === "template"
			)
				continue;
			if (el instanceof SVGElement && tag !== "svg") continue;
			if (!isVis(el)) continue;
			all.push(el);
			const s = S(el);
			if (
				s.overflowX === "hidden" ||
				s.overflowX === "clip" ||
				s.overflowY === "hidden" ||
				s.overflowY === "clip"
			)
				clippers.push(el);
			if (el.matches(INTERACTIVE_SEL)) interactive.push(el);
			if (
				el.matches(CONTROL_SEL) ||
				(el.classList.length &&
					[...el.classList].some((c) => CONTROL_CLASS.test(c)))
			)
				controls.push(el);
			if (el.classList.length) classed.push(el);
			if (
				s.transitionDuration !== "0s" ||
				(s.animationName !== "none" && s.animationDuration !== "0s")
			)
				timedEls.push(el);
		}
		// visible text nodes
		const texts = [];
		{
			const walker = document.createTreeWalker(
				document.body,
				NodeFilter.SHOW_TEXT,
			);
			while (walker.nextNode()) {
				const node = walker.currentNode;
				const v = node.nodeValue;
				if (!v || v.trim().length < 2) continue;
				const el = node.parentElement;
				if (!el || SKIP_TEXT_TAGS.has(el.tagName) || el instanceof SVGElement)
					continue;
				if (!isVis(el)) continue;
				texts.push({ node, el });
			}
		}
		checked.elements = all.length;
		checked.textNodes = texts.length;
		checked.interactive = interactive.length;
		ms.collect = r1(performance.now() - t00);

		// ---------------------------------------------------------------- R1
		timed("R1", () => {
			const range = document.createRange();
			const g = document.createElement("canvas").getContext("2d");
			const found = [];
			for (const { node, el } of texts) {
				range.selectNodeContents(node);
				if (range.getClientRects().length < 2) continue;
				const text = node.nodeValue;
				const re = /\S{4,}/g;
				for (const m of text.matchAll(re)) {
					const word = m[0];
					if (/[-­​‐-―/]/.test(word)) continue; // a break point sits inside the word
					range.setStart(node, m.index);
					range.setEnd(node, m.index + word.length);
					const wr = range.getClientRects();
					if (wr.length < 2) continue;
					const lines = new Set([...wr].map((q) => Math.round(q.top))).size;
					if (lines < 2) continue;
					const s = S(el);
					let wordPx = null,
						availPx = null;
					try {
						g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
						g.letterSpacing =
							s.letterSpacing === "normal" ? "0px" : s.letterSpacing;
						wordPx = g.measureText(word).width;
						let b = el;
						while (b.parentElement && S(b).display.startsWith("inline"))
							b = b.parentElement;
						const bs = S(b);
						availPx =
							b.clientWidth -
							parseFloat(bs.paddingLeft) -
							parseFloat(bs.paddingRight);
					} catch {}
					if (
						s.hyphens === "auto" &&
						wordPx != null &&
						availPx != null &&
						wordPx <= availPx + 0.5
					)
						continue; // hyphenated at the line end
					found.push({
						el,
						word,
						lines,
						wordPx,
						availPx,
						hy: s.hyphens,
						ow: s.overflowWrap,
						wb: s.wordBreak,
						fs: s.fontSize,
					});
				}
			}
			found.sort(
				(a, b) =>
					(a.wordPx <= a.availPx ? 0 : 1) - (b.wordPx <= b.availPx ? 0 : 1),
			); // avoidable ones first
			for (const f of found)
				flag("R1", cssPath(f.el), f.word, {
					lines: f.lines,
					wordPx: f.wordPx && r1(f.wordPx),
					availPx: f.availPx && r1(f.availPx),
					fits:
						f.wordPx != null && f.availPx != null
							? f.wordPx <= f.availPx + 0.5
							: null,
					hyphens: f.hy,
					overflowWrap: f.ow,
					wordBreak: f.wb,
					fontSize: f.fs,
				});
		});

		// ---------------------------------------------------------------- R2
		timed("R2", () => {
			const range = document.createRange();
			const found = [];
			for (const el of clippers) {
				const s = S(el);
				const cw = el.clientWidth,
					ch = el.clientHeight;
				if (cw < 2 || ch < 2) continue;
				const clipsX = s.overflowX === "hidden" || s.overflowX === "clip";
				const clipsY = s.overflowY === "hidden" || s.overflowY === "clip";
				const overX = clipsX && el.scrollWidth > cw + 1;
				const overY = clipsY && el.scrollHeight > ch + 1;
				if (!overX && !overY) continue;
				const box = el.getBoundingClientRect();
				const bl = box.left + el.clientLeft,
					bt = box.top + el.clientTop;
				const br = bl + cw,
					bb = bt + ch;
				const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
				let n = 0,
					beyond = null;
				while (walker.nextNode() && n++ < 400) {
					const node = walker.currentNode;
					if (!node.nodeValue?.trim()) continue;
					const pe = node.parentElement;
					if (!pe || !isVis(pe) || SKIP_TEXT_TAGS.has(pe.tagName)) continue;
					range.selectNodeContents(node);
					for (const q of range.getClientRects()) {
						if (q.width < 1) continue;
						if (
							(clipsX && (q.right > br + 1 || q.left < bl - 1)) ||
							(clipsY && (q.bottom > bb + 1 || q.top < bt - 1))
						) {
							beyond = {
								text: norm(node.nodeValue).slice(0, 60),
								by: r1(
									Math.max(
										q.right - br,
										bl - q.left,
										q.bottom - bb,
										bt - q.top,
									),
								),
							};
							break;
						}
					}
					if (beyond) break;
				}
				if (!beyond) continue;
				const clamp = s.webkitLineClamp && s.webkitLineClamp !== "none";
				const kind = clamp
					? "clamp"
					: s.textOverflow === "ellipsis"
						? "ellipsis"
						: "clip";
				found.push({
					el,
					kind,
					overX,
					overY,
					cw,
					ch,
					sw: el.scrollWidth,
					sh: el.scrollHeight,
					beyond,
				});
			}
			const gp = document.createElement("canvas").getContext("2d");
			for (const el of document.querySelectorAll("input[placeholder]")) {
				const ph = el.getAttribute("placeholder");
				if (!ph || el.value || !isVis(el)) continue;
				const s = S(el);
				gp.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
				const w = gp.measureText(ph).width;
				const avail =
					el.clientWidth -
					parseFloat(s.paddingLeft) -
					parseFloat(s.paddingRight);
				if (avail > 0 && w > avail + 1)
					found.push({
						el,
						kind: "placeholder",
						overX: true,
						overY: false,
						cw: Math.round(avail),
						ch: el.clientHeight,
						sw: Math.round(w),
						sh: el.clientHeight,
						beyond: { text: ph.slice(0, 60), by: r1(w - avail) },
					});
			}
			const order = { clip: 0, placeholder: 0, ellipsis: 1, clamp: 2 };
			found.sort((a, b) => order[a.kind] - order[b.kind]);
			for (const f of found)
				flag("R2", cssPath(f.el), f.beyond.text, {
					kind: f.kind,
					clientW: f.cw,
					scrollW: f.sw,
					clientH: f.ch,
					scrollH: f.sh,
					overX: f.overX,
					overY: f.overY,
					beyondPx: f.beyond.by,
				});
		});

		// ---------------------------------------------------------------- R3
		timed("R3", () => {
			const range = document.createRange();
			const seen = new Set();
			const found = [];
			for (const el of controls) {
				if (
					el.localName === "a" &&
					!el.matches(
						'[role="button"],[class*="btn"],[class*="button"],[class*="chip"],[class*="pill"]',
					)
				)
					continue;
				const rect = el.getBoundingClientRect();
				if (rect.width < 2 || rect.height < 2) continue;
				const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
				let first = null;
				while (walker.nextNode()) {
					const nd = walker.currentNode;
					if (
						nd.nodeValue &&
						nd.nodeValue.trim().length > 0 &&
						nd.parentElement &&
						isVis(nd.parentElement)
					) {
						first = nd;
						break;
					}
				}
				if (!first || seen.has(first)) continue;
				seen.add(first);
				range.selectNodeContents(first);
				const lines = new Set(
					[...range.getClientRects()]
						.filter((q) => q.width > 0.5)
						.map((q) => Math.round(q.top)),
				).size;
				if (lines < 2) continue;
				const label = norm(first.nodeValue);
				if (label.length > 80) continue;
				found.push({ el, label, lines, w: rect.width, h: rect.height });
			}
			found.sort((a, b) => a.label.length - b.label.length);
			for (const f of found)
				flag("R3", cssPath(f.el), f.label, {
					lines: f.lines,
					w: r1(f.w),
					h: r1(f.h),
					chars: f.label.length,
					tag: f.el.localName,
					role: f.el.getAttribute("role"),
				});
		});

		// ---------------------------------------------------------------- R4
		timed("R4", () => {
			const docEl = document.documentElement;
			const extra = docEl.scrollWidth - docEl.clientWidth;
			const cands = new Set();
			for (const el of all) {
				const q = el.getBoundingClientRect();
				if (q.width < 1 || q.height < 1) continue;
				if (q.right <= vw + 1 && q.left >= -1) continue;
				if (q.right <= 0 || q.left >= vw) {
					counts.R4_outside = (counts.R4_outside || 0) + 1;
					continue;
				}
				const v = E.visRect(el, q);
				if (!v || v.scroll) continue;
				if (v.r > vw + 1 || v.l < -1) cands.add(el);
			}
			const leaves = [...cands].filter(
				(el) => ![...cands].some((o) => o !== el && el.contains(o)),
			);
			if (extra > 1) {
				const top = leaves
					.map((el) => ({ el, right: el.getBoundingClientRect().right }))
					.sort((a, b) => b.right - a.right)[0];
				flag("R4", top ? cssPath(top.el) : "html", top ? text80(top.el) : "", {
					kind: "page-scroll",
					scrollWidth: docEl.scrollWidth,
					clientWidth: docEl.clientWidth,
					extra,
					offenderRight: top && r1(top.right),
				});
			}
			for (const sc of document.querySelectorAll(
				'main,[role="main"],[data-page-column],[data-testid$="scroller"]',
			)) {
				if (
					isVis(sc) &&
					sc.scrollWidth > sc.clientWidth + 1 &&
					["auto", "scroll"].includes(S(sc).overflowX)
				)
					flag("R4", cssPath(sc), "", {
						kind: "scroller-sideways",
						scrollWidth: sc.scrollWidth,
						clientWidth: sc.clientWidth,
						extra: sc.scrollWidth - sc.clientWidth,
					});
			}
			for (const el of leaves) {
				const q = el.getBoundingClientRect();
				flag("R4", cssPath(el), text80(el), {
					kind: "edge",
					left: r1(q.left),
					right: r1(q.right),
					width: r1(q.width),
					viewport: vw,
					cutRight: r1(Math.max(0, q.right - vw)),
					cutLeft: r1(Math.max(0, -q.left)),
				});
			}
		});

		// ---------------------------------------------------------------- R5 and R12
		const dialogsOpen = [
			...document.querySelectorAll(
				'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]',
			),
		].filter(isVis);
		timed("R5", () => {
			let n = 0;
			for (const el of interactive) {
				const s = S(el);
				if (
					s.pointerEvents === "none" ||
					el.closest("[inert]") ||
					el.matches(":disabled") ||
					el.getAttribute("aria-disabled") === "true"
				)
					continue;
				const q = el.getBoundingClientRect();
				if (q.width < 2 || q.height < 2) continue;
				const v = E.visRect(el, q);
				if (!v) {
					counts.R5_clipped = (counts.R5_clipped || 0) + 1;
					continue;
				}
				const l = Math.max(v.l, 0),
					r = Math.min(v.r, vw),
					t = Math.max(v.t, 0),
					b = Math.min(v.b, vh);
				if (r - l < 2 || b - t < 2) {
					counts.R5_offscreen = (counts.R5_offscreen || 0) + 1;
					continue;
				}
				const x = (l + r) / 2,
					y = (t + b) / 2;
				const hit = document.elementFromPoint(x, y);
				n++;
				if (!hit || hit === el || el.contains(hit)) continue;
				const lab = hit.closest("label");
				if (lab && el.labels && [...el.labels].includes(lab)) continue;
				const overlay = hit.closest(OVERLAY_SEL);
				if (overlay && !overlay.contains(el)) {
					// an overlay above unrelated content is meant to cover it; a cover inside the control's own overlay is not (v9: V19)
					counts.R5_overlay = (counts.R5_overlay || 0) + 1;
					continue;
				}
				const kind = hit.contains(el)
					? "under-ancestor"
					: hit.closest('[role="status"],[role="alert"],[data-testid*="toast"]')
						? "toast"
						: "other";
				// Guide illustrations and the section index stay pinned while their rows scroll.
				// Verify the individual covered control can be reached below the pinned surface.
				let reachableBelowSticky = false;
				const guideRow =
					/^guide-(?:scroll|account)(?:~s\d+)?$/.test(opts.stateKey) &&
					el.matches("[data-testid=guide-row] button");
				const settingsField =
					/^adm-scroll-(?:advanced|integrations)(?:~s\d+)?$/.test(
						opts.stateKey,
					) && el.matches("input[id^=adv-], input#MINERU_API_URL");
				const connectionCard =
					/^set-scroll(?:~s[56])?$/.test(opts.stateKey) &&
					el.matches(
						"[data-testid=connections-add-bosch], [data-testid=connections-add-imap], [data-testid=connections-add-plex], [data-testid=connections-add-immich], [data-testid=connections-add-onedrive]",
					);
				const priorSectionRow =
					(["set-activity-section", "set-activity-error"].includes(
						opts.stateKey,
					) &&
						el.matches('[data-testid="skills-summary-card"]')) ||
					(opts.stateKey === "set-privacy" &&
						el.matches('[data-testid="connections-add-caldav"]'));
				const pinned = guideRow
					? hit.closest(".guide-band__drawing")
					: settingsField || connectionCard || priorSectionRow
						? hit.closest(".section-index")
						: null;
				const scroller = pinned?.closest(
					'[data-testid="guide-scroller"], [data-testid="admin-scroller"], [data-testid="settings-scroller"]',
				);
				if (
					scroller?.scrollTop > 0 &&
					scroller.contains(el) &&
					getComputedStyle(pinned).position === "sticky" &&
					document.activeElement !== el
				) {
					const previousTop = scroller.scrollTop;
					const previousFocus = document.activeElement;
					try {
						const targetCenter = q.top + q.height / 2;
						const middle =
							scroller.getBoundingClientRect().top + scroller.clientHeight / 2;
						scroller.scrollTo({
							top: previousTop + targetCenter - middle,
							behavior: "instant",
						});
						el.focus({ preventScroll: true });
						const rect = el.getBoundingClientRect();
						const hitAtCenter = document.elementFromPoint(
							rect.x + rect.width / 2,
							rect.y + rect.height / 2,
						);
						reachableBelowSticky =
							scroller.scrollTop !== previousTop &&
							document.activeElement === el &&
							el.contains(hitAtCenter);
					} finally {
						el.blur();
						previousFocus?.focus?.({ preventScroll: true });
						scroller.scrollTo({ top: previousTop, behavior: "instant" });
					}
				}
				flag("R5", cssPath(el), text80(el), {
					kind,
					x: r1(x),
					y: r1(y),
					w: r1(q.width),
					h: r1(q.height),
					reachableBelowSticky,
					coveredBy: cssPath(hit),
					coverText: text80(hit).slice(0, 40),
				});
			}
			checked.R5 = n;
		});
		timed("R12", () => {
			if (!cell.touch) return;
			let n = 0;
			for (const el of interactive) {
				const s = S(el);
				if (
					s.pointerEvents === "none" ||
					el.matches(":disabled") ||
					el.getAttribute("aria-disabled") === "true"
				)
					continue;
				if (el.localName === "a" && s.display === "inline") continue; // inline text link
				let q = el.getBoundingClientRect();
				if (q.width < 2 || q.height < 2) continue;
				if (
					el instanceof HTMLInputElement &&
					(el.type === "checkbox" || el.type === "radio") &&
					el.labels?.[0]
				)
					q = el.labels[0].getBoundingClientRect();
				n++;
				if (q.width >= 43.5 && q.height >= 43.5) continue;
				// a pseudo-element can extend the hit area: probe the four corners of a 44px box
				const cx = q.left + q.width / 2,
					cy = q.top + q.height / 2;
				let ok = 0,
					probed = 0;
				for (const [dx, dy] of [
					[-21.5, -21.5],
					[21.5, -21.5],
					[-21.5, 21.5],
					[21.5, 21.5],
				]) {
					const px = cx + dx,
						py = cy + dy;
					if (px < 0 || py < 0 || px >= vw || py >= vh) continue;
					probed++;
					const hit = document.elementFromPoint(px, py);
					if (hit && (hit === el || el.contains(hit))) ok++;
				}
				if (probed >= 2 && ok === probed) continue;
				flag("R12", cssPath(el), text80(el), {
					w: r1(q.width),
					h: r1(q.height),
					tag: el.localName,
					role: el.getAttribute("role"),
				});
			}
			checked.R12 = n;
		});

		// ---------------------------------------------------------------- R7
		timed("R7", () => {
			const ae = document.activeElement;
			if (!ae || ae === document.body) return;
			for (const d of dialogsOpen) {
				if (d === ae || !d.contains(ae)) continue;
				const label = norm(
					ae.getAttribute("aria-label") ||
						ae.textContent ||
						ae.getAttribute("title") ||
						ae.value ||
						"",
				);
				const s = S(ae);
				const bg = parseColor(s.backgroundColor),
					fg = parseColor(s.color);
				const red = (c) => c[3] > 0.3 && c[0] > 150 && c[1] < 100 && c[2] < 100;
				const why = [];
				if (DESTRUCTIVE_LABEL.test(label)) why.push("label");
				const attrs =
					[...ae.classList].join(" ") +
					" " +
					(ae.getAttribute("data-variant") || "") +
					" " +
					(ae.getAttribute("data-tone") || "") +
					" " +
					(ae.getAttribute("data-intent") || "") +
					" " +
					(ae.getAttribute("data-testid") || "");
				if (DANGER_CLASS.test(attrs)) why.push("class");
				if (red(bg) || red(fg)) why.push("red");
				if (why.length)
					flag("R7", cssPath(ae), label.slice(0, 80), {
						why: why.join("+"),
						dialog: cssPath(d),
						dialogRole: d.getAttribute("role") || d.localName,
					});
			}
		});

		// ---------------------------------------------------------------- R8
		timed("R8", () => {
			const known = new Set();
			const collect = (rules) => {
				for (const rule of rules) {
					if (rule.selectorText)
						for (const m of rule.selectorText.matchAll(/\.((?:[\w-]|\\.)+)/g))
							known.add(m[1].replace(/\\(.)/g, "$1"));
					if (rule.cssRules) collect(rule.cssRules);
				}
			};
			const sheets = [
				...document.styleSheets,
				...(document.adoptedStyleSheets || []),
			];
			for (const sh of sheets) {
				try {
					collect(sh.cssRules);
				} catch {}
			}
			counts.R8_sheetTokens = known.size;
			const util =
				/[:[\]/!]|^-|^(sr-only|not-sr-only|container|flex|grid|block|inline|inline-block|inline-flex|inline-grid|hidden|contents|table|relative|absolute|fixed|sticky|static|truncate|italic|underline|uppercase|lowercase|capitalize|border|rounded|shadow|ring|outline|transition|transform|grow|shrink|visible|invisible|isolate|resize|antialiased)$|^(p|m|px|py|pt|pb|pl|pr|mx|my|mt|mb|ml|mr|w|h|min-w|max-w|min-h|max-h|size|gap|gap-x|gap-y|space-x|space-y|text|bg|border|rounded|shadow|opacity|z|top|left|right|bottom|inset|inset-x|inset-y|flex|grid|col|row|items|justify|content|self|place|order|font|leading|tracking|line-clamp|whitespace|break|overflow|cursor|pointer-events|select|duration|ease|delay|animate|translate|scale|rotate|origin|fill|stroke|object|aspect|ring|outline|divide|accent|caret|decoration|list|align|float|clear|basis|columns|backdrop|blur|brightness|filter|mix|snap|touch|will-change)-.+$/;
			const missing = new Map();
			for (const el of classed) {
				for (const tok of el.classList) {
					if (
						known.has(tok) ||
						/^svelte-/.test(tok) ||
						/^lucide/.test(tok) ||
						util.test(tok)
					)
						continue;
					const e = missing.get(tok);
					if (e) e.n++;
					else missing.set(tok, { n: 1, el });
				}
			}
			const list = [...missing.entries()].sort((a, b) => b[1].n - a[1].n);
			counts.R8_examples = list.slice(0, 8).map(([t]) => t);
			for (const [tok, e] of list)
				flag("R8", cssPath(e.el), tok, { elements: e.n });
		});

		// ---------------------------------------------------------------- R9
		timed("R9", () => {
			const t0 = performance.now();
			const root = S(document.documentElement);
			const defined = new Map();
			const isDefined = (name) => {
				let v = defined.get(name);
				if (v === undefined) {
					v = root.getPropertyValue(name).trim() !== "";
					defined.set(name, v);
				}
				return v;
			};
			const uses = new Map();
			const visit = (rules) => {
				for (const rule of rules) {
					if (rule.type === 1 && rule.style) {
						const css = rule.style.cssText;
						if (css.indexOf("var(") >= 0) {
							const re = /var\(\s*(--[\w-]+)\s*\)/g;
							for (const m of css.matchAll(re))
								if (!isDefined(m[1]))
									uses.set(`${m[1]}|${rule.selectorText}`, {
										name: m[1],
										selector: rule.selectorText,
									});
						}
					} else if (
						rule.type === 4 &&
						rule.media &&
						!matchMedia(rule.media.mediaText).matches
					)
						continue;
					else if (
						rule.type === 12 &&
						rule.conditionText &&
						!CSS.supports(rule.conditionText)
					)
						continue;
					if (rule.cssRules) visit(rule.cssRules);
				}
			};
			const sheets = [
				...document.styleSheets,
				...(document.adoptedStyleSheets || []),
			];
			for (const sh of sheets) {
				try {
					visit(sh.cssRules);
				} catch {}
			}
			counts.R9_candidates = uses.size;
			for (const { name, selector } of uses.values()) {
				if (performance.now() - t0 > 350) {
					counts.R9_timeout = true;
					break;
				}
				let els;
				try {
					els = document.querySelectorAll(
						selector
							.replace(
								/::?(before|after|marker|placeholder|selection|first-line|first-letter|backdrop|-webkit-[\w-]+|-moz-[\w-]+)/g,
								"",
							)
							.replace(
								/:(hover|active|focus-visible|focus-within|focus|target|visited)(?![\w-])/g,
								"",
							),
					);
				} catch {
					continue;
				}
				let n = 0;
				for (const el of els) {
					if (n++ >= 3) break;
					if (!isVis(el)) continue;
					if (S(el).getPropertyValue(name).trim() === "") {
						flag(
							"R9",
							cssPath(el),
							`var(${name}) in ${selector.slice(0, 80)}`,
							{ name },
						);
						break;
					}
				}
			}
		});

		// ---------------------------------------------------------------- R10 (static: now-running and computed)
		timed("R10", () => {
			const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
			const msOf = (v) => {
				v = v.trim();
				return v.endsWith("ms")
					? parseFloat(v)
					: v.endsWith("s")
						? parseFloat(v) * 1000
						: NaN;
			};
			for (const a of document.getAnimations()) {
				const tm = a.effect?.getTiming ? a.effect.getTiming() : null;
				const d = tm && typeof tm.duration === "number" ? tm.duration : NaN;
				if (d > 0 && d <= 16) {
					const target = a.effect.target;
					flag(
						"R10",
						target ? cssPath(target) : "",
						a.animationName || a.transitionProperty || a.id || "",
						{
							source: "running",
							type: a.constructor.name,
							durationMs: d,
							reduced,
						},
					);
				}
			}
			const seen = new Set();
			for (const el of timedEls) {
				const s = S(el);
				const lists = [
					["transition", s.transitionDuration, s.transitionProperty],
				];
				if (s.animationName !== "none")
					lists.push(["animation", s.animationDuration, s.animationName]);
				for (const [kind, durations, names] of lists) {
					const ds = durations.split(",").map(msOf);
					const ns = names.split(",").map((x) => x.trim());
					ds.forEach((d, i) => {
						if (!(d > 0 && d <= 16)) return;
						const key = kind + d + ns[i % ns.length];
						if (seen.has(key)) return;
						seen.add(key);
						flag("R10", cssPath(el), ns[i % ns.length], {
							source: "computed",
							type: kind,
							durationMs: d,
							reduced,
						});
					});
				}
			}
		});

		// ---------------------------------------------------------------- R11
		timed("R11", () => {
			const seen = new Set();
			const found = [];
			let unknown = 0,
				n = 0;
			for (const { node, el } of texts) {
				if (seen.has(el)) continue;
				seen.add(el);
				if (el.closest('svg,[disabled],[aria-disabled="true"],:disabled'))
					continue;
				const s = S(el);
				if (s.visibility !== "visible") continue;
				const q = el.getBoundingClientRect();
				if (q.width < 1 || q.height < 1) continue;
				if (!E.visRect(el, q)) continue;
				const c = E.contrastOf(el);
				if (!c) {
					unknown++;
					continue;
				}
				n++;
				const px = parseFloat(s.fontSize);
				const weight = parseInt(s.fontWeight, 10) || 400;
				const large = px >= 24 || (px >= 18.66 && weight >= 700);
				const need = large ? 3 : 4.5;
				if (c.ratio < need - 0.005)
					found.push({
						el,
						node,
						ratio: c.ratio,
						need,
						px,
						weight,
						fg: c.fg,
						bg: c.bg,
					});
			}
			counts.R11_unknown = unknown;
			checked.R11 = n;
			found.sort((a, b) => a.ratio - b.ratio);
			for (const f of found)
				flag("R11", cssPath(f.el), norm(f.node.nodeValue).slice(0, 60), {
					ratio: r2(f.ratio),
					need: f.need,
					fg: hex(f.fg),
					bg: hex(f.bg),
					fontPx: r1(f.px),
					weight: f.weight,
				});
		});

		// ---------------------------------------------------------------- R13
		timed("R13", () => {
			if (cell.language !== "hu" || !opts.i18n) return;
			const exact = new Set(opts.i18n.exact);
			const patterns = opts.i18n.patterns.map((p) => {
				const re = new RegExp(
					"^" +
						p.source
							.split(/\{[^}]+\}/)
							.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
							.join(".{1,60}?") +
						"$",
				);
				return { re, literal: p.literal };
			});
			const skip =
				'[contenteditable="true"],.ProseMirror,code,pre,[data-user-content],[data-testid="assistant-message"] .markdown-container .prose,textarea,[lang="en"],[translate="no"]';
			const found = [];
			for (const { node, el } of texts) {
				const raw = norm(node.nodeValue);
				if (raw.length < 3) continue;
				let hit = exact.has(raw);
				if (!hit && raw.length >= 8 && raw.length <= 160)
					for (const p of patterns)
						if (raw.includes(p.literal) && p.re.test(raw)) {
							hit = true;
							break;
						}
				if (!hit || el.closest(skip)) continue;
				found.push({ el, raw, kind: "text" });
			}
			for (const el of all) {
				for (const a of ["placeholder", "aria-label", "title", "alt"]) {
					const v = el.getAttribute(a);
					if (v && exact.has(norm(v)) && !el.closest(skip))
						found.push({ el, raw: norm(v), kind: `attr:${a}` });
				}
			}
			found.sort(
				(a, b) => (a.kind === "text" ? 0 : 1) - (b.kind === "text" ? 0 : 1),
			);
			for (const f of found)
				flag("R13", cssPath(f.el), f.raw.slice(0, 80), { kind: f.kind });
		});

		// ---------------------------------------------------------------- R6, part one: which buttons
		const r6 = [];
		if (opts.rules.includes("R6")) {
			const t0 = performance.now();
			try {
				const sigs = new Set();
				const cand = [];
				for (const el of interactive) {
					if (
						!el.matches(BUTTONISH_SEL) ||
						el.matches(":disabled") ||
						el.getAttribute("aria-disabled") === "true"
					)
						continue;
					const s = S(el);
					if (s.pointerEvents === "none") continue;
					const own = parseColor(s.backgroundColor);
					if (own[3] * E.cumOp(el) < 0.5) continue;
					const parentBg = el.parentElement
						? E.bgOf(el.parentElement).rgb
						: [255, 255, 255];
					if (
						Math.max(
							Math.abs(own[0] - parentBg[0]),
							Math.abs(own[1] - parentBg[1]),
							Math.abs(own[2] - parentBg[2]),
						) < 12
					)
						continue;
					const q = el.getBoundingClientRect();
					if (q.width < 4 || q.height < 4) continue;
					const sig =
						[...el.classList].filter((c) => !/^svelte-/.test(c)).join(".") +
						"|" +
						s.backgroundColor +
						"|" +
						s.color;
					if (sigs.has(sig)) continue;
					sigs.add(sig);
					const inView =
						q.bottom > 0 && q.top < vh && q.right > 0 && q.left < vw;
					cand.push({ el, inView });
				}
				cand.sort((a, b) => (b.inView ? 1 : 0) - (a.inView ? 1 : 0));
				window.__z2b.r6els = cand.slice(0, opts.r6max).map((c) => c.el);
				window.__z2b.r6els.forEach((el, i) => {
					el.setAttribute("data-z2-r6", String(i));
				});
				for (const [i, el] of window.__z2b.r6els.entries()) {
					const s = S(el);
					const c = E.contrastOf(el);
					r6.push({
						i,
						selector: cssPath(el),
						text: text80(el),
						baseBgA: r2(parseColor(s.backgroundColor)[3]),
						baseRatio: c ? r2(c.ratio) : null,
					});
				}
				if (r6.length) {
					const sh = new CSSStyleSheet();
					sh.replaceSync("*,*::before,*::after{transition:none!important}");
					window.__z2b.r6sheet = sh;
					document.adoptedStyleSheets = [...document.adoptedStyleSheets, sh];
				}
			} catch (e) {
				errors.push(`R6: ${String(e).slice(0, 200)}`);
			}
			ms.R6prep = r1(performance.now() - t0);
		}

		return {
			flags,
			counts,
			checked,
			errors,
			ms,
			r6,
			total: r1(performance.now() - t00),
			cell,
		};
	}

	// ---- R6 helpers (called after the node side forces a pseudo state)
	function r6read() {
		const E = createEnv();
		const out = [];
		for (const [i, el] of (window.__z2b.r6els || []).entries()) {
			const s = E.S(el);
			const bg = parseColor(s.backgroundColor);
			const c = E.contrastOf(el);
			out.push({
				i,
				bgA: r2(bg[3] * E.cumOp(el)),
				bg: hex(bg),
				color: hex(parseColor(s.color)),
				bgImage: !!(s.backgroundImage && s.backgroundImage !== "none"),
				ratio: c ? r2(c.ratio) : null,
				outline: `${s.outlineStyle} ${s.outlineWidth}`,
			});
		}
		return out;
	}
	function r6cleanup() {
		for (const el of window.__z2b.r6els || []) el.removeAttribute("data-z2-r6");
		if (window.__z2b.r6sheet)
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
				(s) => s !== window.__z2b.r6sheet,
			);
		window.__z2b.r6els = [];
		window.__z2b.r6sheet = null;
	}

	// ---- extras: probes that runExtras (node side) calls after real keyboard, mouse and touch input
	const _X_PRESS_LABEL =
		/\b(send|submit|publish|restore|sign in|log in|login|save|apply|confirm)\b|küld|bejelentkez|visszaáll|mentés|alkalmaz|megerősít/i;
	const _X_FOCUS_PROPS =
		/^(outline|box-shadow|border|background|color|text-decoration|filter|transform|opacity)/;
	window.__z2b = { v: 8, run, r6read, r6cleanup, r6els: [], r6sheet: null };
}

// ---------------------------------------------------------------------------------------------
// Node side: orchestration
// ---------------------------------------------------------------------------------------------
async function runR6(page, c, tagged) {
	const cdp = await cdpFor(page, c);
	if (!cdp) return { skipped: `no CDP: ${c.cdpError}`, flags: [] };
	const flags = [];
	let enabled = false;
	try {
		await cdp.send("DOM.enable");
		await cdp.send("CSS.enable");
		enabled = true;
		const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
		const nodeIds = [];
		for (const t of tagged) {
			const { nodeId } = await cdp.send("DOM.querySelector", {
				nodeId: root.nodeId,
				selector: `[data-z2-r6="${t.i}"]`,
			});
			nodeIds.push(nodeId);
		}
		for (const state of ["hover", "focus-visible", "active"]) {
			await Promise.all(
				nodeIds.map((nodeId) =>
					nodeId
						? cdp.send("CSS.forcePseudoState", {
								nodeId,
								forcedPseudoClasses: [state],
							})
						: null,
				),
			);
			const after = await page.evaluate(() => window.__z2b.r6read());
			for (const a of after) {
				const base = tagged[a.i];
				const lostFill = base.baseBgA >= 0.5 && a.bgA < 0.35 && !a.bgImage;
				const lowContrast = a.ratio !== null && a.ratio < 3;
				if (lostFill || lowContrast) {
					flags.push({
						rule: "R6",
						selector: base.selector,
						text: base.text,
						measure: {
							state,
							lostFill,
							baseBgA: base.baseBgA,
							bgA: a.bgA,
							baseRatio: base.baseRatio,
							ratio: a.ratio,
							bg: a.bg,
							color: a.color,
						},
					});
				}
			}
		}
		await Promise.all(
			nodeIds.map((nodeId) =>
				nodeId
					? cdp.send("CSS.forcePseudoState", {
							nodeId,
							forcedPseudoClasses: [],
						})
					: null,
			),
		);
	} catch (error) {
		return { skipped: String(error).slice(0, 200), flags };
	} finally {
		try {
			await page.evaluate(() => window.__z2b.r6cleanup());
			if (enabled) {
				await cdp.send("CSS.disable");
				await cdp.send("DOM.disable");
			}
		} catch {}
	}
	return { skipped: null, flags };
}

export async function runBattery(page, { stateKey = "", cell = "" } = {}) {
	const t0 = Date.now();
	const fresh = !contexts.has(page);
	const c = contextFor(page);
	await cdpFor(page, c);
	const events = c.events.splice(0);
	const anims = c.anims.splice(0);
	const info = parseCell(cell);
	const result = { stateKey, flags: [], counts: {} };
	for (const r of RULES) result.counts[r] = 0;
	const errors = [];

	let run = null;
	try {
		await page.evaluate(PAGE_LIB);
		const language = info.language ?? null;
		run = await page.evaluate((opts) => window.__z2b.run(opts), {
			stateKey,
			cell: { width: info.width, language, touch: info.touch },
			max: MAX_INFORMATIONAL_FLAGS,
			r6max: R6_MAX_BUTTONS,
			rules: RULES.filter((r) => r !== "R14"),
			i18n: language === "en" ? null : languagePairs,
		});
	} catch (error) {
		errors.push(`page: ${String(error).slice(0, 300)}`);
	}
	let r6Skipped = null;
	if (run) {
		for (const r of Object.keys(run.counts)) result.counts[r] = run.counts[r];
		for (const r of RULES) if (run.flags[r]) result.flags.push(...run.flags[r]);
		for (const k of Object.keys(run.counts))
			if (!RULES.includes(k)) result.counts[k] = run.counts[k];
		errors.push(...run.errors);
		result.counts.checked = run.checked;
		result.counts.ms = run.ms;
		result.cell = run.cell;
		if (run.r6.length) {
			const r6 = await runR6(page, c, run.r6);
			r6Skipped = r6.skipped;
			result.counts.R6 = r6.flags.length;
			result.flags.push(...r6.flags);
			result.counts.checked.R6 = run.r6.length;
		}
	}
	// R10, dynamic: every animation that started since the last call (CDP Animation domain)
	const quick = anims.filter(
		(a) => typeof a.duration === "number" && a.duration > 0 && a.duration <= 16,
	);
	const seenAnim = new Set();
	for (const a of quick) {
		const key = `${a.type}|${a.name}|${a.duration}`;
		if (seenAnim.has(key)) continue;
		seenAnim.add(key);
		result.counts.R10++;
		result.flags.push({
			rule: "R10",
			selector: "",
			text: a.name,
			measure: {
				source: "cdp",
				type: a.type,
				durationMs: a.duration,
				delay: a.delay,
				iterations: a.iterations,
			},
		});
	}
	const durations = anims
		.map((a) => a.duration)
		.filter((d) => typeof d === "number");
	result.counts.anim = {
		started: anims.length,
		min: durations.length ? Math.min(...durations) : null,
		max: durations.length ? Math.max(...durations) : null,
	};
	// R14: console and page errors since the previous call
	const byText = new Map();
	for (const e of events) {
		const k = `${e.kind}|${e.text}`;
		const prev = byText.get(k);
		if (prev) prev.count++;
		else byText.set(k, { ...e, count: 1 });
	}
	result.counts.R14 = byText.size;
	for (const e of byText.values())
		result.flags.push({
			rule: "R14",
			selector: e.url ? `${e.url}:${e.line}` : "",
			text: e.text,
			measure: { kind: e.kind, count: e.count },
		});

	if (r6Skipped) errors.push(`R6 skipped: ${r6Skipped}`);
	if (c.cdpError) errors.push(`cdp: ${c.cdpError}`);
	if (fresh) result.counts.attachedLate = true; // listeners were attached by this call: earlier errors and animations were missed
	result.counts.errors = errors;
	result.counts.battery_ms = Date.now() - t0;
	return result;
}

// ---------------------------------------------------------------------------------------------
