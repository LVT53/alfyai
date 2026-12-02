/* AlfyAI mockup kit: kit.js
 *
 * The harness (top bar, topics, frames, Before/After, theme, language, motion, event log) and the
 * small behaviours every component needs (menus, dialogs, sheets, toasts, tabs, segmented
 * controls, switches, chips, tooltips). Plain script, no modules, no network.
 *
 * Globals:  kitLog(msg)  kitToast({text, action, type})  kitOpen(id)  kitClose(id)
 *           kitSetState(id, name)  kitLang(root)  kitIcons(root)  icon(name, size, stroke)
 *           kitSectionIndex(navOrRoot)  (starts the section index; runs by itself at load)
 *           kitChipsFade(root)  (the edge fades of every .chips--fade row; runs at load and on scroll)
 *           kitGrow(root)  (sizes every .input--grow text control and marks it .is-capped at its line cap; runs at load and on input)
 *           kitEnter(el, rise) / kitLeave(el, done)  (a row or a line a page adds fades in; one it removes fades out first)
 *           kitHomeStage(root)  (a .home-stage's .home-column glides to its new centre when what it holds changes height; runs at load and for a stage added later)
 *           kitCount(n)  ("999+" above 999)  kitCounts(root)  (fills every [data-kit-count] element; runs at load)
 *           kit  { state, set(key, value), log, toast, open, close, setState, lang, frames(), grow, count, counts }
 * Events (on window): kit:ready, kit:state {device, theme, lang, motion, view}
 *         (on the element): kit:open, kit:close (layers), kit:change (switch, chip, seg, tab),
 *                           kit:section (a section index changed its current section)
 */
(function (global) {
	"use strict";
	var doc = document;
	var root = doc.documentElement;
	var RESERVED = /^(settings|sidebar|customize|upgrade|downloads|comment-.*)$/;
	var STORE = "alfy-kit-state";
	var KEYS = ["device", "theme", "lang", "motion", "view"];
	var state = { device: null, theme: "system", lang: "en", motion: "normal", view: "after" };
	var main = null;
	var bar = null;
	var sections = [];
	var frames = [];
	var frameObserver = null;
	var lastFrame = null;
	var openMenus = [];
	var layerStack = [];

	/* ---------------------------------------------------------------- helpers */
	function $(sel, ctx) {
		return (ctx || doc).querySelector(sel);
	}
	function $$(sel, ctx) {
		return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel));
	}
	function h(tag, attrs, kids) {
		var el = doc.createElement(tag);
		for (var k in attrs || {}) {
			var v = attrs[k];
			if (v == null || v === false) continue;
			if (k === "text") el.textContent = v;
			else if (k === "html") el.innerHTML = v;
			else el.setAttribute(k, v === true ? "" : v);
		}
		(kids || []).forEach(function (c) {
			if (c) el.appendChild(typeof c === "string" ? doc.createTextNode(c) : c);
		});
		return el;
	}
	function ic(name, size, stroke) {
		return typeof global.icon === "function" ? global.icon(name, size, stroke) : "";
	}
	function load() {
		try {
			return JSON.parse(global.localStorage.getItem(STORE) || "{}") || {};
		} catch (e) {
			return {};
		}
	}
	function save() {
		try {
			global.localStorage.setItem(STORE, JSON.stringify(state));
		} catch (e) {
			/* private window, blocked storage: the harness works without it */
		}
	}
	function params() {
		var out = {};
		try {
			var p = new URLSearchParams(global.location.search);
			KEYS.forEach(function (k) {
				if (p.get(k)) out[k] = p.get(k);
			});
		} catch (e) {
			/* no URLSearchParams: ignore */
		}
		return out;
	}
	function frameScreenOf(el) {
		// the screen a position:fixed layer is laid out in: a frame's screen, or a .kit-stage
		return el && el.closest ? el.closest(".frame-screen, .kit-stage") : null;
	}
	function deviceOf(el) {
		var d = el && el.closest ? el.closest("[data-device]") : null;
		return d ? d.getAttribute("data-device") : state.device || "desktop";
	}
	function ms(el) {
		// the longest transition on an element, in ms
		var cs = global.getComputedStyle(el);
		var d = cs.transitionDuration.split(",");
		var l = cs.transitionDelay.split(",");
		var max = 0;
		for (var i = 0; i < d.length; i++) {
			var t = parseFloat(d[i]) * (/ms/.test(d[i]) ? 1 : 1000) + (parseFloat(l[i % l.length]) || 0) * (/ms/.test(l[i % l.length]) ? 1 : 1000);
			if (t > max) max = t;
		}
		return max;
	}

	/* ---------------------------------------------------------------- event log */
	var logEntries = [];
	var logToggle = null;
	var logPanel = null;
	function ensureLog() {
		// The log lives in the bar: a chip that appears with the first entry, and a panel under the bar.
		if (logToggle || !bar) return;
		logToggle = h("button", { type: "button", class: "btn-secondary btn-sm kit-log-toggle", "aria-expanded": "false" });
		logPanel = h("div", { class: "kit-log-panel", hidden: true });
		logToggle.addEventListener("click", function () {
			var open = logPanel.hidden;
			logPanel.hidden = !open;
			logToggle.setAttribute("aria-expanded", String(open));
			renderLog();
		});
		$(".kit-bar-inner", bar).insertBefore(logToggle, $(".kit-ctls", bar));
		bar.appendChild(logPanel);
	}
	function renderLog() {
		if (!logToggle) return;
		logToggle.innerHTML = ic("list", 14, 2) + '<span><span class="kit-log-word">Log · </span>' + logEntries.length + "</span>";
		logToggle.setAttribute("aria-label", "Event log, " + logEntries.length + " entries");
		if (logPanel.hidden) return;
		logPanel.innerHTML = "";
		var ol = h("ol");
		logEntries.slice(-60).forEach(function (e) {
			ol.appendChild(h("li", {}, [h("time", { text: e.time }), h("span", { text: e.msg })]));
		});
		logPanel.appendChild(ol);
		var clear = h("button", { type: "button", class: "kit-log-clear", text: "Clear the log" });
		clear.addEventListener("click", function () {
			logEntries = [];
			renderLog();
		});
		logPanel.appendChild(clear);
		logPanel.scrollTop = logPanel.scrollHeight;
	}
	function kitLog(msg) {
		if (typeof msg !== "string") {
			try {
				msg = JSON.stringify(msg);
			} catch (e) {
				msg = String(msg);
			}
		}
		var d = new Date();
		var p = function (n) {
			return (n < 10 ? "0" : "") + n;
		};
		logEntries.push({ time: p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()), msg: msg });
		if (logEntries.length > 200) logEntries.shift();
		ensureLog();
		renderLog();
		if (global.console) console.log("[kit] " + msg);
	}

	/* ---------------------------------------------------------------- language */
	function textTarget(el) {
		// the first non-blank text node, so an icon child survives the swap
		for (var n = el.firstChild; n; n = n.nextSibling) {
			if (n.nodeType === 3 && n.data.trim()) return n;
		}
		return null;
	}
	function readText(el) {
		var t = textTarget(el);
		return t ? t.data.trim() : el.children.length ? "" : el.textContent.trim();
	}
	function writeText(el, text) {
		var t = textTarget(el);
		if (t) t.data = t.data.replace(t.data.trim(), text);
		else if (!el.children.length) el.textContent = text;
		else el.insertBefore(doc.createTextNode(text), el.firstChild);
	}
	var ATTRS = ["placeholder", "aria-label", "title", "alt", "value"];
	function kitLang(ctx, lang) {
		lang = lang || state.lang;
		$$("[data-hu]", ctx || doc).forEach(function (el) {
			if (el.getAttribute("data-en") == null) el.setAttribute("data-en", readText(el));
			writeText(el, lang === "hu" ? el.getAttribute("data-hu") : el.getAttribute("data-en"));
		});
		ATTRS.forEach(function (a) {
			$$("[data-hu-" + a + "]", ctx || doc).forEach(function (el) {
				var k = "data-en-" + a;
				if (!el.hasAttribute(k)) el.setAttribute(k, el.getAttribute(a) || "");
				el.setAttribute(a, lang === "hu" ? el.getAttribute("data-hu-" + a) : el.getAttribute(k));
			});
		});
	}

	/* ---------------------------------------------------------------- frames */
	function layoutFrame(f) {
		var d = f.__kit;
		var avail = f.clientWidth;
		if (!d || !avail) return;
		var cs = global.getComputedStyle(d.outline);
		var chrome = 2 * ((parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0));
		var scale = Math.min(1, (avail - chrome) / d.W);
		if (scale <= 0) return;
		d.clip.style.width = Math.round(d.W * scale * 100) / 100 + "px";
		d.clip.style.height = Math.round(d.H * scale * 100) / 100 + "px";
		d.screen.style.transform = "scale(" + scale + ")";
		f.style.setProperty("--frame-scale", String(scale));
		f.setAttribute("data-scale", scale.toFixed(3));
	}
	function initFrames(ctx) {
		$$(".frame-desktop, .frame-phone", ctx || doc).forEach(function (f) {
			if (f.__kit) return;
			var phone = f.classList.contains("frame-phone");
			var screen = h("div", { class: "frame-screen", "data-device": phone ? "phone" : "desktop" });
			while (f.firstChild) screen.appendChild(f.firstChild);
			var clip = h("div", { class: "frame-clip" }, [screen]);
			var outline = h("div", { class: "frame-outline" }, [clip]);
			f.appendChild(outline);
			f.__kit = { screen: screen, clip: clip, outline: outline, W: phone ? 390 : 1440, H: phone ? 844 : 900, phone: phone };
			frames.push(f);
			if (frameObserver) frameObserver.observe(f);
			layoutFrame(f);
			kitIcons(screen);
			kitLang(screen);
		});
	}
	function kitIcons(ctx) {
		if (typeof global.kitIcons === "function") global.kitIcons(ctx || doc);
	}

	/* ---------------------------------------------------------------- harness state */
	function effectiveView() {
		return state.view === "both" && global.innerWidth < 1100 ? "after" : state.view;
	}
	function apply(key) {
		if (key === "device") {
			main.setAttribute("data-device", state.device);
			closeAll();
			frames.forEach(layoutFrame);
		} else if (key === "theme") {
			if (state.theme === "system") root.removeAttribute("data-theme");
			else root.setAttribute("data-theme", state.theme);
		} else if (key === "lang") {
			root.setAttribute("lang", state.lang);
			kitLang(doc, state.lang);
		} else if (key === "motion") {
			root.classList.toggle("reduce-motion", state.motion === "reduced");
		} else if (key === "view") {
			main.setAttribute("data-view", effectiveView());
			ensureBefore();
			frames.forEach(layoutFrame);
		}
		if (bar) {
			$$("[data-kit-set^='" + key + ":']", bar).forEach(function (b) {
				b.setAttribute("aria-pressed", String(b.getAttribute("data-kit-set") === key + ":" + state[key]));
			});
		}
	}
	function set(key, value, quiet) {
		if (KEYS.indexOf(key) < 0) return;
		state[key] = value;
		apply(key);
		save();
		if (!quiet) {
			kitLog("Harness: " + key + " = " + value);
			global.dispatchEvent(new CustomEvent("kit:state", { detail: Object.assign({}, state) }));
		}
	}
	function ensureBefore() {
		// A topic with an After but no Before says so, instead of showing nothing.
		sections.forEach(function (s) {
			if (s.__noBefore || !$(".kit-pane[data-view='after']", s) || $(".kit-pane[data-view='before']", s)) return;
			var empty = h("div", { class: "kit-pane kit-pane--empty", "data-view": "before", text: "There is no \u201cBefore\u201d for this topic." });
			var panes = $(".kit-panes", s);
			if (panes) panes.insertBefore(empty, panes.firstChild);
			s.__noBefore = true;
		});
	}
	function wrapPanes() {
		// Panes become one grid, so "Side by side" can lay them out; each gets a small label.
		sections.forEach(function (s) {
			var panes = Array.prototype.filter.call(s.children, function (c) {
				return c.classList.contains("kit-pane");
			});
			if (!panes.length) return;
			panes.forEach(function (p) {
				if (!$(":scope > .kit-pane-label", p)) {
					var label = p.getAttribute("data-label") || (p.getAttribute("data-view") === "before" ? "Before" : "After");
					p.insertBefore(h("div", { class: "kit-pane-label", text: label }), p.firstChild);
				}
			});
			var wrap = h("div", { class: "kit-panes" });
			s.insertBefore(wrap, panes[0]);
			panes.forEach(function (p) {
				wrap.appendChild(p);
			});
		});
	}

	/* ---------------------------------------------------------------- the bar */
	var CONTROLS = [
		["device", "Device", [["desktop", "Desktop"], ["phone", "Phone"]]],
		["theme", "Theme", [["system", "System"], ["light", "Light"], ["dark", "Dark"]]],
		["lang", "Language", [["en", "EN"], ["hu", "HU"]]],
		["motion", "Motion", [["normal", "Normal"], ["reduced", "Reduced"]]],
		["view", "View", [["before", "Before"], ["after", "After"], ["both", "Side by side"]]],
	];
	function buildBar() {
		var name = root.getAttribute("data-kit-name") || doc.body.getAttribute("data-kit-name") || doc.title || "Mockup";
		var ctls = h("div", { class: "kit-ctls", id: "kit-ctls" });
		CONTROLS.forEach(function (c) {
			var seg = h("div", { class: "seg seg--sm seg--fit", role: "group", "aria-label": c[1] });
			c[2].forEach(function (o) {
				seg.appendChild(h("button", { type: "button", class: "seg-option", "data-kit-set": c[0] + ":" + o[0], "aria-pressed": "false", text: o[1] }));
			});
			ctls.appendChild(h("div", { class: "kit-ctl" }, [h("span", { class: "kit-ctl-label", text: c[1] }), seg]));
		});
		var toggle = h("button", { type: "button", class: "btn-secondary btn-sm kit-opts-toggle", "aria-expanded": "false", "aria-controls": "kit-ctls" });
		toggle.innerHTML = ic("sliders-horizontal", 14, 2) + "<span>Options</span>";
		toggle.addEventListener("click", function () {
			var open = !bar.classList.contains("is-open");
			bar.classList.toggle("is-open", open);
			toggle.setAttribute("aria-expanded", String(open));
		});
		var tabs = h("div", { class: "kit-tabs", role: "tablist", "aria-label": "Topics" });
		bar = h("header", { class: "kit-bar" }, [h("div", { class: "kit-bar-inner" }, [h("div", { class: "kit-name", text: name }), toggle, ctls, tabs])]);
		doc.body.insertBefore(bar, doc.body.firstChild);
		bar.addEventListener("click", function (e) {
			var b = e.target.closest("[data-kit-set]");
			if (!b) return;
			var kv = b.getAttribute("data-kit-set").split(":");
			set(kv[0], kv[1]);
		});
		return tabs;
	}
	function buildTabs(tabs) {
		sections = $$("section[data-topic]", main);
		sections.forEach(function (s) {
			var id = s.getAttribute("data-topic");
			if (RESERVED.test(id)) {
				if (global.console) console.warn('[kit] "' + id + '" is a reserved topic id; pick another.');
				kitLog('Reserved topic id "' + id + '"');
			}
			var title = s.getAttribute("data-title") || id;
			var tab = h("button", { type: "button", class: "kit-tab", role: "tab", "data-topic-tab": id, "aria-selected": "false", text: title });
			if (s.getAttribute("data-hu-title")) tab.setAttribute("data-hu", s.getAttribute("data-hu-title"));
			tabs.appendChild(tab);
		});
		if (sections.length < 2) tabs.hidden = true;
		tabs.addEventListener("click", function (e) {
			var t = e.target.closest("[data-topic-tab]");
			if (t) showTopic(t.getAttribute("data-topic-tab"), true);
		});
		tabs.addEventListener("keydown", function (e) {
			if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
			var list = $$(".kit-tab", tabs);
			var i = list.indexOf(doc.activeElement);
			if (i < 0) return;
			var n = list[(i + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length];
			n.focus();
			n.click();
			e.preventDefault();
		});
	}
	function showTopic(id, fromUser) {
		// "topic/section": the part after the slash belongs to a section index (see kitSectionIndex)
		id = String(id || "").split("/")[0];
		var found = sections.some(function (s) {
			return s.getAttribute("data-topic") === id;
		});
		if (!found) id = sections.length ? sections[0].getAttribute("data-topic") : "";
		closeAll();
		sections.forEach(function (s) {
			s.hidden = s.getAttribute("data-topic") !== id;
		});
		$$(".kit-tab", bar).forEach(function (t) {
			var on = t.getAttribute("data-topic-tab") === id;
			t.setAttribute("aria-selected", String(on));
			t.tabIndex = on ? 0 : -1;
		});
		if (id && fromUser) {
			try {
				global.history.replaceState(null, "", "#" + id);
			} catch (e) {
				global.location.hash = id;
			}
			global.scrollTo(0, 0);
			kitLog("Topic: " + id);
		}
		frames.forEach(layoutFrame);
	}

	/* ---------------------------------------------------------------- menus and popovers */
	function placeMenu(menu, trigger, side) {
		var host = frameScreenOf(trigger);
		var hr = host ? host.getBoundingClientRect() : { left: 0, top: 0, width: global.innerWidth, height: global.innerHeight };
		var s = host ? hr.width / host.offsetWidth : 1;
		var HW = host ? host.offsetWidth : global.innerWidth;
		var HH = host ? host.offsetHeight : global.innerHeight;
		var tr = trigger.getBoundingClientRect();
		var T = { l: (tr.left - hr.left) / s, t: (tr.top - hr.top) / s, r: (tr.right - hr.left) / s, b: (tr.bottom - hr.top) / s };
		var M = 8;
		var gap = 6;
		menu.style.position = "fixed";
		menu.style.right = "auto";
		menu.style.bottom = "auto";
		menu.style.top = "0px";
		menu.style.left = "0px";
		menu.style.maxHeight = "";
		menu.style.maxWidth = HW - 2 * M + "px";
		var w = menu.offsetWidth;
		var hgt = menu.offsetHeight;
		var left;
		var top;
		var up = false;
		if (side === "right") {
			left = T.r + 4;
			if (left + w > HW - M) left = T.l - w - 4;
			top = T.t - 6;
			var room = HH - M - Math.max(M, top);
			if (hgt > room) {
				menu.style.maxHeight = Math.max(120, room) + "px";
				hgt = menu.offsetHeight;
			}
			if (top + hgt > HH - M) top = HH - M - hgt;
		} else {
			var below = HH - T.b - gap - M;
			var above = T.t - gap - M;
			up = menu.classList.contains("menu--up") ? above >= hgt || above > below : below < hgt && above > below;
			var avail = up ? above : below;
			if (hgt > avail) {
				menu.style.maxHeight = Math.max(120, avail) + "px";
				hgt = menu.offsetHeight;
			}
			top = up ? T.t - gap - hgt : T.b + gap;
			left = menu.classList.contains("menu--end") ? T.r - w : T.l;
		}
		left = Math.max(M, Math.min(left, HW - M - w));
		top = Math.max(M, top);
		menu.style.left = Math.round(left) + "px";
		menu.style.top = Math.round(top) + "px";
		// it opens from its anchor (README "Motion"): the origin of the scale is the trigger's centre, on the edge it hangs from
		var ox = side === "right" ? (left > T.r ? 0 : w) : (T.l + (T.r - T.l) / 2) - left;
		var oy = side === "right" ? (T.t + T.b) / 2 - top : up ? hgt : 0;
		menu.style.setProperty("--origin", Math.round(Math.max(0, Math.min(w, ox))) + "px " + Math.round(Math.max(0, Math.min(hgt, oy))) + "px");
	}
	function replaceMenus(scrolled) {
		openMenus.forEach(function (m) {
			if (!m.__trigger || isSheetMenu(m) || (scrolled && m.contains(scrolled))) return;
			if (!scrolled || scrolled === doc || scrolled === doc.documentElement || (scrolled.contains && scrolled.contains(m.__trigger))) placeMenu(m, m.__trigger, m.__side);
		});
	}
	function isSheetMenu(menu) {
		return menu.classList.contains("menu--sheet") && deviceOf(menu) === "phone";
	}
	function openMenu(menu, trigger, opts) {
		opts = opts || {};
		if (!menu || !menu.hidden && openMenus.indexOf(menu) >= 0) return;
		// closing the others keeps a parent menu open when this one is its submenu
		closeMenus(opts.parent || null);
		menu.hidden = false;
		menu.__trigger = trigger || null;
		menu.__parent = opts.parent || null;
		menu.__side = opts.side || null;
		if (trigger) trigger.setAttribute("aria-expanded", "true");
		if (isSheetMenu(menu)) {
			["position", "top", "left", "right", "bottom", "maxHeight", "maxWidth"].forEach(function (p) {
				menu.style[p] = "";
			});
			var scrim = h("div", { class: "sheet-scrim" });
			var holder = frameScreenOf(menu) || doc.body;
			holder.appendChild(scrim);
			menu.__scrim = scrim;
		} else if (trigger) {
			placeMenu(menu, trigger, opts.side);
		}
		openMenus.push(menu);
		if (opts.focus) {
			var first = $(".menu-item:not([disabled]):not([aria-disabled='true']), input, button", menu);
			if (first) first.focus({ preventScroll: true });
		}
		kitLog("Opened " + (menu.classList.contains("popover") ? "popover" : "menu") + (menu.id ? " #" + menu.id : ""));
	}
	function closeMenu(menu, restoreFocus) {
		var i = openMenus.indexOf(menu);
		if (i < 0 && menu.hidden) return;
		// children first
		openMenus.slice().forEach(function (m) {
			if (m.__parent === menu) closeMenu(m);
		});
		menu.hidden = true;
		if (menu.__scrim) {
			var scrim = menu.__scrim;
			menu.__scrim = null;
			scrim.classList.add("is-leaving");
			var fade = ms(scrim);
			if (fade > 0.1) setTimeout(function () {
				scrim.remove();
			}, fade + 20);
			else scrim.remove();
		}
		if (menu.__trigger) {
			menu.__trigger.setAttribute("aria-expanded", "false");
			if (restoreFocus) menu.__trigger.focus({ preventScroll: true });
		}
		if (i >= 0) openMenus.splice(i, 1);
	}
	function closeMenus(keepAncestorOf) {
		var keep = [];
		for (var p = keepAncestorOf; p; p = p.__parent) keep.push(p);
		openMenus.slice().forEach(function (m) {
			if (keep.indexOf(m) < 0) closeMenu(m);
		});
	}
	function onMenuItem(item, e) {
		var menu = item.closest(".menu, .popover");
		var role = item.getAttribute("role");
		var label = (item.querySelector(".menu-text") || item).textContent.trim();
		if (item.getAttribute("data-submenu")) {
			openMenu(doc.getElementById(item.getAttribute("data-submenu")), item, { side: "right", parent: menu, focus: e.detail === 0 });
			return true;
		}
		if (role === "menuitemcheckbox") {
			item.setAttribute("aria-checked", String(item.getAttribute("aria-checked") !== "true"));
			kitLog("Menu: " + label + " " + (item.getAttribute("aria-checked") === "true" ? "on" : "off"));
			return true;
		}
		if (role === "menuitemradio") {
			$$("[role='menuitemradio']", item.parentNode).forEach(function (r) {
				r.setAttribute("aria-checked", String(r === item));
			});
		}
		kitLog("Menu: " + label);
		if (!item.hasAttribute("data-keep-open")) {
			var top = menu;
			while (top && top.__parent) top = top.__parent;
			closeMenu(top, true);
		}
	}

	/* ---------------------------------------------------------------- dialogs, sheets, drawers */
	function focusables(el) {
		return $$("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])", el).filter(function (n) {
			return !n.hidden && n.getClientRects().length > 0 && !n.classList.contains("scrim");
		});
	}
	function openLayer(layer, opener) {
		if (!layer) return;
		closeMenus();
		if (layerStack.indexOf(layer) >= 0) return;
		var op = opener || doc.activeElement;
		var fromMenu = op && op.closest ? op.closest(".menu, .popover") : null;
		layer.__opener = fromMenu && fromMenu.__trigger ? fromMenu.__trigger : op;
		layer.hidden = false;
		void layer.offsetWidth;
		layer.classList.add("is-open");
		layerStack.push(layer);
		var pick = $("[data-initial-focus]", layer);
		if (!pick) {
			var list = focusables(layer).filter(function (n) {
				return !n.classList.contains("sheet-grabber");
			});
			pick = list[0];
		}
		var dlg = $(".dialog", layer);
		if (pick) pick.focus({ preventScroll: true });
		else if (dlg) dlg.focus({ preventScroll: true });
		layer.dispatchEvent(new CustomEvent("kit:open", { bubbles: true }));
		kitLog("Opened " + (layer.classList.contains("layer--drawer") ? "drawer" : $(".dialog--sheet", layer) && deviceOf(layer) === "phone" ? "sheet" : "dialog") + (layer.id ? " #" + layer.id : ""));
	}
	function closeLayer(layer) {
		var i = layerStack.indexOf(layer);
		if (i < 0) return;
		layerStack.splice(i, 1);
		layer.classList.remove("is-open");
		var wait = ms(layer);
		$$(".dialog, .sidebar", layer).forEach(function (n) {
			wait = Math.max(wait, ms(n));
		});
		var done = function () {
			if (!layer.classList.contains("is-open")) layer.hidden = true;
		};
		if (wait <= 0.1) done();
		else setTimeout(done, wait + 30);
		var op = layer.__opener;
		if (op && op.focus && doc.contains(op)) op.focus({ preventScroll: true });
		layer.dispatchEvent(new CustomEvent("kit:close", { bubbles: true }));
		kitLog("Closed " + (layer.id ? "#" + layer.id : "layer"));
	}
	function kitOpen(id, opener) {
		var el = typeof id === "string" ? doc.getElementById(id) : id;
		if (!el) return;
		if (el.classList.contains("layer")) openLayer(el, opener);
		else if (el.classList.contains("menu") || el.classList.contains("popover")) openMenu(el, opener || $("[data-menu='" + el.id + "']"), {});
	}
	function kitClose(id) {
		var el = typeof id === "string" ? doc.getElementById(id) : id;
		if (!el) return;
		if (el.classList.contains("layer")) closeLayer(el);
		else closeMenu(el, true);
	}
	function closeAll() {
		closeMenus();
		layerStack.slice().forEach(function (l) {
			l.classList.remove("is-open");
			l.hidden = true;
			layerStack.splice(layerStack.indexOf(l), 1);
		});
	}

	/* ---------------------------------------------------------------- toasts */
	function toastRegion(scope) {
		var host = scope ? frameScreenOf(scope) || scope : lastFrame;
		var isScreen = host && host.classList && (host.classList.contains("frame-screen") || host.classList.contains("kit-stage"));
		var parent = isScreen && host.getClientRects().length ? host : doc.body;
		var region = $(":scope > .toast-region", parent);
		if (!region) {
			region = h("div", { class: "toast-region", "aria-live": "polite" });
			parent.appendChild(region);
		}
		return region;
	}
	// Toasts step down under whatever sits at the top of the screen: the phone header, a notice in the
	// notice layer, a side panel's head, anything marked data-toast-avoid. The region reads --app-top-row.
	var TOAST_AVOID = "[data-toast-avoid], .phone-header, .notice-layer > .notice, .side-panel-head";
	function toastTopRow(region) {
		var host = region.parentNode;
		var inBody = host === doc.body;
		var hostRect = inBody ? null : host.getBoundingClientRect();
		var top = inBody ? 0 : hostRect.top;
		// a frame may be drawn scaled (0.74): the rect is in screen pixels, --app-top-row in the frame's own pixels
		var scale = !inBody && host.offsetWidth ? hostRect.width / host.offsetWidth : 1;
		var bottom = 0;
		$$(TOAST_AVOID, host).forEach(function (el) {
			if (inBody && el.closest(".frame-screen, .kit-stage")) return; // another frame's header, not this page's
			if (!el.getClientRects().length || el.closest("[hidden]")) return;
			if (global.getComputedStyle(el).visibility === "hidden") return;
			var r = el.getBoundingClientRect();
			// only what sits at the top of the screen is in the way: a header drawn further down the page, or scrolled out of view, is not
			if ((r.top - top) / scale > 200 || r.bottom - top <= 0) return;
			var b = (r.bottom - top) / scale;
			if (b > bottom) bottom = b;
		});
		region.style.setProperty("--app-top-row", Math.max(0, Math.round(bottom)) + "px");
	}
	function kitToast(opts) {
		if (typeof opts === "string") opts = { text: opts };
		opts = opts || {};
		var type = opts.type || "info";
		var action = typeof opts.action === "string" ? { label: opts.action } : opts.action;
		var region = toastRegion(opts.in);
		var text = h("p", { class: "toast-text", text: opts.text || "" });
		if (opts.hu) {
			text.setAttribute("data-hu", opts.hu);
			text.setAttribute("data-en", opts.text || "");
		}
		var el = h("div", { class: "toast toast--" + type, role: type === "error" ? "alert" : "status", "data-testid": "toast" }, [
			h("span", { class: "toast-icon", html: ic(type === "success" ? "circle-check" : type === "error" ? "circle-alert" : "info", 18, 2) }),
			text,
		]);
		var timer = null;
		var api = {
			el: el,
			dismiss: function () {
				if (!el.parentNode) return;
				clearTimeout(timer);
				el.classList.add("is-leaving");
				var wait = ms(el);
				setTimeout(function () {
					el.remove();
					if (!region.children.length) region.remove();
				}, wait > 0.1 ? wait + 20 : 0);
			},
		};
		if (action) {
			var a = h("button", { type: "button", class: "toast-action", text: action.label });
			if (action.hu) {
				a.setAttribute("data-hu", action.hu);
				a.setAttribute("data-en", action.label);
			}
			a.addEventListener("click", function () {
				kitLog("Toast action: " + action.label);
				if (typeof action.onClick === "function") action.onClick();
				api.dismiss();
			});
			el.appendChild(a);
		}
		var close = h("button", { type: "button", class: "btn-icon-bare btn-sm toast-close", "aria-label": "Close", html: ic("x", 16, 2) });
		close.addEventListener("click", api.dismiss);
		el.appendChild(close);
		// at most three stack: when a fourth arrives the oldest leaves, the way a dismissed one does
		el.__toast = api;
		var live = $$(".toast:not(.is-leaving)", region);
		while (live.length >= 3) live.shift().__toast.dismiss();
		toastTopRow(region);
		region.appendChild(el);
		kitLang(el);
		var duration = opts.duration != null ? opts.duration : action ? 8000 : 5000;
		var arm = function () {
			clearTimeout(timer);
			if (duration > 0) timer = setTimeout(api.dismiss, duration);
		};
		el.addEventListener("mouseenter", function () {
			clearTimeout(timer);
		});
		el.addEventListener("mouseleave", arm);
		el.addEventListener("focusin", function () {
			clearTimeout(timer);
		});
		el.addEventListener("focusout", arm);
		arm();
		kitLog("Toast (" + type + "): " + (opts.text || ""));
		return api;
	}

	/* ---------------------------------------------------------------- state host: loading, error, ready */
	function kitSetState(id, name) {
		var host = typeof id === "string" ? doc.getElementById(id) : id;
		if (!host) return;
		host.setAttribute("data-state", name);
		$$(":scope > [data-when]", host).forEach(function (n) {
			n.hidden = n.getAttribute("data-when") !== name;
		});
		kitLog("State " + (host.id ? "#" + host.id + " " : "") + "→ " + name);
	}

	/* ---------------------------------------------------------------- option switches */
	// <div class="seg" data-switches="opt"> with options carrying data-value shows one element per
	// value: <div data-switch="opt" data-case="a">, <div data-switch="opt" data-case="b" hidden>.
	function applySwitches(seg) {
		var group = seg.getAttribute("data-switches");
		if (!group) return;
		var cur = seg.querySelector(".seg-option[aria-pressed='true'], .seg-option[aria-checked='true']");
		var value = cur ? cur.getAttribute("data-value") || cur.textContent.trim() : null;
		var cases = doc.querySelectorAll("[data-switch='" + group + "']");
		for (var i = 0; i < cases.length; i++) cases[i].hidden = cases[i].getAttribute("data-case") !== value;
	}

	/* ---------------------------------------------------------------- tooltips */
	function tipShift(tip) {
		var bubble = $(".tooltip-bubble", tip);
		if (!bubble) return;
		tip.style.setProperty("--tip-dx", "0px");
		var host = frameScreenOf(tip);
		var hr = host ? host.getBoundingClientRect() : { left: 0, right: global.innerWidth };
		var wasHidden = global.getComputedStyle(bubble).visibility === "hidden";
		if (wasHidden) {
			bubble.style.visibility = "visible";
			bubble.style.opacity = "0";
		}
		var r = bubble.getBoundingClientRect();
		var s = host ? hr.width / host.offsetWidth : 1;
		var dx = 0;
		if (r.left < hr.left + 8 * s) dx = (hr.left + 8 * s - r.left) / s;
		else if (r.right > hr.right - 8 * s) dx = -(r.right - (hr.right - 8 * s)) / s;
		tip.style.setProperty("--tip-dx", Math.round(dx) + "px");
		if (wasHidden) {
			bubble.style.visibility = "";
			bubble.style.opacity = "";
		}
	}

	/* ---------------------------------------------------------------- delegated behaviours */
	function wire() {
		doc.addEventListener("pointerdown", function (e) {
			lastFrame = frameScreenOf(e.target) || lastFrame;
			// click outside: menus close
			if (openMenus.length) {
				var inside = openMenus.some(function (m) {
					return m.contains(e.target) || (m.__trigger && m.__trigger.contains(e.target));
				});
				if (!inside) closeMenus();
			}
			// click outside: open tooltips close
			$$(".tooltip.is-open").forEach(function (t) {
				if (!t.contains(e.target)) t.classList.remove("is-open");
			});
		});
		doc.addEventListener("focusin", function (e) {
			lastFrame = frameScreenOf(e.target) || lastFrame;
			var tip = e.target.closest && e.target.closest(".tooltip");
			if (tip) tipShift(tip);
		});
		doc.addEventListener("mouseover", function (e) {
			var tip = e.target.closest && e.target.closest(".tooltip");
			if (tip && !(e.relatedTarget && tip.contains(e.relatedTarget))) tipShift(tip);
		});
		doc.addEventListener("scroll", function (e) {
			// A menu follows its trigger when the page, or a list that holds the trigger, scrolls.
			if (!openMenus.length) return;
			var tgt = e.target;
			if (tgt.nodeType === 1 && tgt.matches && tgt.matches(".kit-stage, .frame-screen, .frame-clip, .frame-outline")) return;
			replaceMenus(tgt);
		}, true);

		doc.addEventListener("click", function (e) {
			var t = e.target;
			if (!t.closest) return;
			var el;

			// a placeholder link must not touch the hash (it routes the topics)
			if ((el = t.closest("a[href='#'], a[href='']"))) e.preventDefault();

			if ((el = t.closest("[aria-controls][aria-expanded]:not(.kit-opts-toggle)")) && !el.hasAttribute("data-menu")) {
				// a disclosure: it shows and hides the element it controls
				var panel = doc.getElementById(el.getAttribute("aria-controls"));
				var expand = el.getAttribute("aria-expanded") !== "true";
				el.setAttribute("aria-expanded", String(expand));
				if (panel) panel.hidden = !expand;
				return;
			}
			if ((el = t.closest(".composer-send")) && !el.disabled && el.closest(".composer")) {
				// (a Send outside a .composer is the 3.0 composer's, composer-stack: the page owns its click)
				var box = el.closest(".composer");
				var field = $(".composer-input", box);
				var sent = field.value.trim();
				if (!sent) return;
				kitLog("Send: " + sent);
				field.dispatchEvent(new CustomEvent("kit:send", { bubbles: true, detail: { text: sent } }));
				field.value = "";
				el.disabled = true;
				field.focus();
				return;
			}
			if ((el = t.closest(".composer-face[aria-pressed]"))) {
				var onNow = el.getAttribute("aria-pressed") !== "true";
				el.setAttribute("aria-pressed", String(onNow));
				el.classList.toggle("composer-face--on", onNow);
				kitLog((el.getAttribute("aria-label") || "Composer button") + " " + (onNow ? "on" : "off"));
				return;
			}

			if ((el = t.closest("[data-menu]"))) {
				var menu = doc.getElementById(el.getAttribute("data-menu"));
				if (menu) {
					if (!menu.hidden && openMenus.indexOf(menu) >= 0) closeMenu(menu, true);
					else openMenu(menu, el, { focus: e.detail === 0 });
				}
				return;
			}
			if ((el = t.closest(".menu-item"))) {
				if (onMenuItem(el, e)) return;
			}
			if ((el = t.closest("[data-open]"))) {
				kitOpen(el.getAttribute("data-open"), el);
				return;
			}
			if ((el = t.closest(".layer .scrim, .layer .sheet-grabber, [data-close]"))) {
				var layer = t.closest(".layer");
				if (layer) closeLayer(layer);
				else {
					var pop = t.closest(".menu, .popover");
					if (pop) closeMenu(pop, true);
				}
				// a close button can also fire a toast, open another layer or set a state
				if (!el.closest("[data-toast], [data-open], [data-set-state]")) return;
			}
			if ((el = t.closest("[data-set-state]"))) {
				var target = el.getAttribute("data-target");
				var next = el.getAttribute("data-set-state");
				var then = el.getAttribute("data-then");
				kitSetState(target, next);
				if (then) setTimeout(function () { kitSetState(target, then); }, +el.getAttribute("data-delay") || 1200);
				if (!el.classList.contains("seg-option")) return;
			}
			if ((el = t.closest("[data-toast]"))) {
				var d = el.getAttribute("data-toast");
				kitToast({
					text: d,
					hu: el.getAttribute("data-toast-hu"),
					type: el.getAttribute("data-toast-type") || "info",
					action: el.getAttribute("data-toast-action") ? { label: el.getAttribute("data-toast-action"), hu: el.getAttribute("data-toast-action-hu") } : null,
					in: el,
				});
				return;
			}
			if ((el = t.closest("[role='switch']"))) {
				if (el.disabled || el.classList.contains("is-disabled")) return;
				var on = el.getAttribute("aria-checked") !== "true";
				el.setAttribute("aria-checked", String(on));
				el.dispatchEvent(new CustomEvent("kit:change", { bubbles: true, detail: { checked: on } }));
				kitLog("Switch " + (on ? "on" : "off") + ": " + (el.getAttribute("aria-label") || "switch"));
				return;
			}
			if ((el = t.closest(".chip[aria-pressed]"))) {
				if (el.disabled || el.classList.contains("is-disabled")) return;
				var group = el.closest(".chips[data-single]");
				var pressed = el.getAttribute("aria-pressed") !== "true";
				if (group) {
					$$(".chip[aria-pressed]", group).forEach(function (c) {
						c.setAttribute("aria-pressed", String(c === el));
					});
				} else el.setAttribute("aria-pressed", String(pressed));
				el.dispatchEvent(new CustomEvent("kit:change", { bubbles: true, detail: { pressed: el.getAttribute("aria-pressed") === "true" } }));
				kitLog("Chip " + (el.getAttribute("aria-pressed") === "true" ? "on" : "off") + ": " + (el.querySelector(".chip-label") || el).textContent.trim());
				return;
			}
			if ((el = t.closest(".seg-option")) && !el.closest(".kit-bar")) {
				var seg = el.closest(".seg");
				if (!seg || el.disabled) return;
				var attr = el.hasAttribute("aria-checked") ? "aria-checked" : "aria-pressed";
				if (seg.hasAttribute("data-multi")) el.setAttribute(attr, String(el.getAttribute(attr) !== "true"));
				else
					$$(".seg-option", seg).forEach(function (o) {
						o.setAttribute(attr, String(o === el));
					});
				applySwitches(seg);
				el.dispatchEvent(new CustomEvent("kit:change", { bubbles: true, detail: { value: el.getAttribute("data-value") || el.textContent.trim() } }));
				kitLog("Segmented: " + el.textContent.trim());
				return;
			}
			if ((el = t.closest("[role='tab']")) && !el.closest(".kit-bar")) {
				selectTab(el);
				return;
			}
			if ((el = t.closest(".search-clear"))) {
				var input = $("input", el.closest(".search"));
				if (input) {
					input.value = "";
					input.dispatchEvent(new Event("input", { bubbles: true }));
					input.focus();
				}
				return;
			}
			if ((el = t.closest(".tooltip")) && !t.closest(".tooltip-bubble")) {
				var open = !el.classList.contains("is-open");
				$$(".tooltip.is-open").forEach(function (o) {
					o.classList.remove("is-open");
				});
				if (open) {
					tipShift(el);
					el.classList.add("is-open");
				}
			}
		});

		doc.addEventListener("input", function (e) {
			var t = e.target;
			if (t.matches && t.matches(".composer-input")) {
				var send = $(".composer-send", t.closest(".composer"));
				if (send) send.disabled = !t.value.trim();
			}
		});

		doc.addEventListener("change", function (e) {
			var t = e.target;
			if (t.matches && t.matches(".checkbox, .radio")) {
				var lab = t.closest(".check");
				kitLog((t.type === "radio" ? "Radio" : "Checkbox") + " " + (t.checked ? "on" : "off") + ": " + (lab ? lab.textContent.trim() : t.name || ""));
			} else if (t.matches && t.matches(".select select")) {
				kitLog("Select: " + t.options[t.selectedIndex].text);
			}
		});

		doc.addEventListener("keydown", function (e) {
			var top;
			// Enter sends from the composer on desktop; a phone's Enter is a new line
			if (e.key === "Enter" && !e.shiftKey && e.target.matches && e.target.matches(".composer-input") && deviceOf(e.target) === "desktop") {
				e.preventDefault();
				var sendBtn = $(".composer-send", e.target.closest(".composer"));
				if (sendBtn && !sendBtn.disabled) sendBtn.click();
				return;
			}
			if (e.key === "Escape") {
				if (openMenus.length) {
					top = openMenus[openMenus.length - 1];
					closeMenu(top, true);
					e.preventDefault();
					return;
				}
				var tip = $(".tooltip.is-open");
				if (tip) {
					tip.classList.remove("is-open");
					return;
				}
				if (layerStack.length) {
					closeLayer(layerStack[layerStack.length - 1]);
					e.preventDefault();
				}
				return;
			}
			if (e.key === "Tab" && layerStack.length) {
				top = layerStack[layerStack.length - 1];
				var list = focusables(top);
				if (!list.length) return;
				var first = list[0];
				var last = list[list.length - 1];
				if (e.shiftKey && (doc.activeElement === first || !top.contains(doc.activeElement))) {
					last.focus();
					e.preventDefault();
				} else if (!e.shiftKey && (doc.activeElement === last || !top.contains(doc.activeElement))) {
					first.focus();
					e.preventDefault();
				}
				return;
			}
			var menu = openMenus[openMenus.length - 1];
			if (menu && menu.classList.contains("menu") && (menu.contains(doc.activeElement) || e.key.indexOf("Arrow") === 0)) {
				var items = $$(".menu-item:not([disabled]):not([aria-disabled='true'])", menu);
				var i = items.indexOf(doc.activeElement);
				if (e.key === "ArrowDown") {
					(items[(i + 1) % items.length] || items[0]).focus({ preventScroll: true });
					e.preventDefault();
				} else if (e.key === "ArrowUp") {
					(items[(i + items.length - 1) % items.length] || items[items.length - 1]).focus({ preventScroll: true });
					e.preventDefault();
				} else if (e.key === "Home") {
					items[0].focus({ preventScroll: true });
					e.preventDefault();
				} else if (e.key === "End") {
					items[items.length - 1].focus({ preventScroll: true });
					e.preventDefault();
				} else if (e.key === "ArrowRight" && doc.activeElement && doc.activeElement.getAttribute("data-submenu")) {
					doc.activeElement.click();
					e.preventDefault();
				} else if (e.key === "ArrowLeft" && menu.__parent) {
					closeMenu(menu, false);
					if (menu.__trigger) menu.__trigger.focus();
					e.preventDefault();
				} else if (e.key === "Tab") {
					closeMenus();
				}
				return;
			}
			var tab = e.target.closest && e.target.closest("[role='tab']");
			if (tab && !tab.closest(".kit-bar") && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
				var tabs = $$("[role='tab']", tab.parentNode);
				var j = tabs.indexOf(tab);
				var n = tabs[(j + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
				n.focus();
				selectTab(n);
				e.preventDefault();
			}
		});

		global.addEventListener("hashchange", function () {
			showTopic(global.location.hash.slice(1), false);
		});
		global.addEventListener("resize", function () {
			if (state.view === "both") main.setAttribute("data-view", effectiveView());
			replaceMenus(null);
		});
	}
	function selectTab(tab) {
		var list = tab.parentNode;
		$$("[role='tab']", list).forEach(function (t) {
			var on = t === tab;
			t.setAttribute("aria-selected", String(on));
			t.tabIndex = on ? 0 : -1;
			var pid = t.getAttribute("aria-controls");
			var panel = pid && doc.getElementById(pid);
			if (panel) panel.hidden = !on;
		});
		tab.dispatchEvent(new CustomEvent("kit:change", { bubbles: true, detail: { tab: tab.id || tab.textContent.trim() } }));
		kitLog("Tab: " + tab.textContent.trim());
	}

	/* ---------------------------------------------------------------- section index */
	// One navigation list for a long page or a set of panes (README "Section index").
	//   <nav class="section-index" data-section-index data-mode="scroll|switch"> items <a class="section-index-item" href="#name">
	//   next to a content column whose sections carry data-section="name".
	// scroll: an item scrolls to its section and the current item follows the scroll.
	// switch: an item shows its pane and hides the others.
	// Both: aria-current on the current item, the hash names the section, and on a phone the same list
	// opens as a bottom sheet from the sticky "current section" button (the only phone design).
	var sectionIndexes = [];
	var SECTION_CURRENT = "[aria-current='true'], [aria-current='page'], [aria-current='location']";
	function topicOf(el) {
		var s = el.closest ? el.closest("section[data-topic]") : null;
		return s ? s.getAttribute("data-topic") : "";
	}
	function reducedMotion() {
		return root.classList.contains("reduce-motion") || !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
	}
	function scrollerOf(el) {
		// the nearest ancestor that scrolls (a frame's .main-scroll, a stage's body), else the page
		for (var p = el.parentElement; p && p !== doc.body && p !== root; p = p.parentElement) {
			var oy = global.getComputedStyle(p).overflowY;
			if (oy === "auto" || oy === "scroll" || oy === "overlay") return p;
		}
		return null;
	}
	function geometry(inst) {
		// positions in the scroller's own CSS pixels, whatever scale the frame is drawn at
		var sc = inst.scroller;
		if (sc) {
			var r = sc.getBoundingClientRect();
			return { el: sc, top: r.top, k: (sc.offsetHeight ? r.height / sc.offsetHeight : 1) || 1, y: sc.scrollTop, view: sc.clientHeight, full: sc.scrollHeight };
		}
		var se = doc.scrollingElement || root;
		return { el: null, top: 0, k: 1, y: se.scrollTop, view: global.innerHeight, full: se.scrollHeight };
	}
	function contentTop(g, el) {
		return (el.getBoundingClientRect().top - g.top) / g.k + g.y;
	}
	function scrollScroller(g, y, smooth) {
		var opts = { top: Math.max(0, Math.round(y)), behavior: smooth ? "smooth" : "auto" };
		if (g.el) g.el.scrollTo(opts);
		else global.scrollTo(opts);
	}
	function sectionName(el) {
		var href = el.getAttribute("href") || "";
		return el.getAttribute("data-section-link") || (href.indexOf("#") >= 0 ? decodeURIComponent(href.slice(href.indexOf("#") + 1)) : "");
	}
	function sectionTargets(inst) {
		return $$("[data-section]", inst.scope).filter(function (t) {
			return !inst.root.contains(t);
		});
	}
	function isShown(el) {
		return el.getClientRects().length > 0;
	}
	function currentItem(inst) {
		return inst.items.filter(function (i) {
			return i.name === inst.current;
		})[0];
	}
	function sectionLabel(item) {
		var l = $(".section-index-label", item.el);
		return (l || item.el).textContent.trim();
	}
	function updateCurrentButton(inst) {
		var item = currentItem(inst);
		var label = inst.button ? $(".section-index-current-label", inst.button) : null;
		if (item && label) label.textContent = sectionLabel(item);
	}
	function hashSection(inst) {
		// "#name", or "#topic/name" inside a harness topic (the topic owns the first part of the hash)
		var h = "";
		try {
			h = decodeURIComponent(global.location.hash.slice(1));
		} catch (e) {
			h = global.location.hash.slice(1);
		}
		var t = topicOf(inst.root);
		if (!t) return h;
		return h.indexOf(t + "/") === 0 ? h.slice(t.length + 1) : "";
	}
	function writeSectionHash(inst, name) {
		var t = topicOf(inst.root);
		var h = (t ? t + "/" : "") + name;
		try {
			global.history.replaceState(null, "", "#" + h);
		} catch (e) {
			global.location.hash = h;
		}
	}
	function sectionOffset(inst) {
		// how far below the scroller's top a section should land: under the phone's sticky strip, or a little air on desktop
		return deviceOf(inst.root) === "phone" ? inst.root.offsetHeight + 12 : 24;
	}
	function goToSection(inst, name, smooth) {
		if (!isShown(inst.root)) {
			inst.dirty = true; // hidden (the other device's frame, another topic): do it when it is shown
			return;
		}
		var target = sectionTargets(inst).filter(function (t) {
			return t.getAttribute("data-section") === name;
		})[0];
		if (!target) return;
		var g = geometry(inst);
		var y = contentTop(g, target) - sectionOffset(inst);
		if (inst.mode === "switch") {
			// a new pane starts at its top, but a page that is already above it does not jump down
			if (g.y > y) scrollScroller(g, y, false);
			return;
		}
		inst.lock = performance.now() + (smooth ? 900 : 150); // the scroll follows the click, not the other way round
		scrollScroller(g, y, smooth);
	}
	function selectSection(inst, name, o) {
		o = o || {};
		var item = inst.items.filter(function (i) {
			return i.name === name;
		})[0];
		if (!item) return false;
		var changed = inst.current !== name;
		inst.current = name;
		inst.items.forEach(function (i) {
			if (i === item) i.el.setAttribute("aria-current", "true");
			else i.el.removeAttribute("aria-current");
		});
		updateCurrentButton(inst);
		if (inst.mode === "switch") {
			sectionTargets(inst).forEach(function (t) {
				t.hidden = t.getAttribute("data-section") !== name;
			});
		}
		if (o.scroll) goToSection(inst, name, !!o.smooth && !reducedMotion());
		if (o.user) {
			writeSectionHash(inst, name);
			kitLog("Section: " + sectionLabel(item) + " (" + inst.mode + ")");
			// the same page drawn twice (desktop and phone frames) follows the one the person used
			sectionIndexes.forEach(function (other) {
				if (other !== inst && topicOf(other.root) === topicOf(inst.root)) selectSection(other, name, { scroll: true });
			});
		}
		if (changed || o.user) {
			inst.root.dispatchEvent(new CustomEvent("kit:section", { bubbles: true, detail: { section: name, label: sectionLabel(item), mode: inst.mode, user: !!o.user } }));
		}
		return true;
	}
	function followScroll(inst) {
		if (inst.mode !== "scroll" || performance.now() < inst.lock || !isShown(inst.root)) return;
		var targets = sectionTargets(inst);
		if (!targets.length) return;
		var g = geometry(inst);
		if (!g.view) return;
		var pos = g.y + sectionOffset(inst) + 8;
		var cur = targets[0];
		targets.forEach(function (t) {
			if (contentTop(g, t) <= pos) cur = t;
		});
		if (g.y + g.view >= g.full - 2) cur = targets[targets.length - 1]; // the last section may be too short to reach the top
		selectSection(inst, cur.getAttribute("data-section"), {});
	}
	function setSectionSheet(inst, open, restoreFocus) {
		if (!!inst.open === open) return;
		inst.open = open;
		inst.root.classList.toggle("is-open", open);
		if (inst.button) inst.button.setAttribute("aria-expanded", String(open));
		if (open) {
			var cur = currentItem(inst) || inst.items[0];
			if (cur) cur.el.focus();
		} else if (restoreFocus && inst.button && isShown(inst.button)) inst.button.focus({ preventScroll: true });
	}
	function initSectionIndex(el) {
		if (el.__sectionIndex) return el.__sectionIndex;
		var inst = { root: el, mode: el.getAttribute("data-mode") === "switch" ? "switch" : "scroll", open: false, current: "", lock: 0, dirty: false, scroller: null };
		el.__sectionIndex = inst;
		inst.scope = el.closest("[data-section-scope]") || el.closest(".section-layout") || el.parentElement;
		// an item is part of the index when a section carries its name; any other link (Settings' "Administration") is left alone
		var names = sectionTargets(inst).map(function (t) {
			return t.getAttribute("data-section");
		});
		inst.items = $$(".section-index-item", el)
			.map(function (a) {
				return { el: a, name: sectionName(a) };
			})
			.filter(function (i) {
				return i.name && names.indexOf(i.name) >= 0;
			});
		// the phone's "current section" button and the sheet's scrim are added when the markup leaves them out
		inst.button = $(".section-index-current", el);
		if (!inst.button) {
			inst.button = h("button", { type: "button", class: "section-index-current", "aria-haspopup": "true", "aria-expanded": "false" }, [h("span", { class: "section-index-current-label" })]);
			inst.button.insertAdjacentHTML("beforeend", ic("chevron-down", 18, 2));
			el.insertBefore(inst.button, el.firstChild);
		}
		inst.scrim = $(".section-index-scrim", el);
		if (!inst.scrim) {
			inst.scrim = h("button", { type: "button", class: "section-index-scrim", "aria-label": "Close", tabindex: "-1" });
			el.appendChild(inst.scrim);
		}
		inst.scroller = scrollerOf(el);
		(inst.scroller || global).addEventListener(
			"scroll",
			function () {
				if (inst.raf) return;
				inst.raf = global.requestAnimationFrame(function () {
					inst.raf = 0;
					followScroll(inst);
				});
			},
			{ passive: true },
		);
		el.addEventListener("click", function (e) {
			var a = e.target.closest(".section-index-item");
			if (a && el.contains(a)) {
				var hit = inst.items.filter(function (i) {
					return i.el === a;
				})[0];
				if (!hit) {
					// a plain link to another page: the browser follows it, and an open sheet closes behind it
					if (inst.open) setSectionSheet(inst, false);
					return;
				}
				e.preventDefault(); // the hash is written by the script (a bare #name would also switch the harness topic)
				if (inst.open) setSectionSheet(inst, false, true);
				selectSection(inst, hit.name, { user: true, scroll: true, smooth: true });
				return;
			}
			if (e.target.closest(".section-index-current")) setSectionSheet(inst, !inst.open);
			else if (e.target.closest(".section-index-scrim")) setSectionSheet(inst, false, true);
		});
		el.addEventListener("keydown", function (e) {
			if (e.key === "Escape" && inst.open) {
				setSectionSheet(inst, false, true);
				e.stopPropagation();
				return;
			}
			var prev = "ArrowUp";
			var next = "ArrowDown";
			if ([prev, next, "Home", "End"].indexOf(e.key) < 0) return;
			var shown = inst.items.filter(function (i) {
				return isShown(i.el);
			});
			var at = shown.map(function (i) {
				return i.el;
			}).indexOf(doc.activeElement);
			if (at < 0 || !shown.length) return;
			var to = e.key === "Home" ? 0 : e.key === "End" ? shown.length - 1 : (at + (e.key === next ? 1 : shown.length - 1)) % shown.length;
			shown[to].el.focus();
			e.preventDefault();
		});
		el.addEventListener("focusout", function (e) {
			if (inst.open && !el.contains(e.relatedTarget)) setSectionSheet(inst, false);
		});
		if (typeof global.ResizeObserver === "function") {
			// a frame that was hidden (the other device, another topic) catches up with the section chosen meanwhile
			inst.seen = isShown(el);
			new global.ResizeObserver(function () {
				var now = isShown(el);
				if (now && !inst.seen && inst.dirty) {
					inst.dirty = false;
					goToSection(inst, inst.current, false);
				}
				inst.seen = now;
			}).observe(el);
		}
		inst.select = function (name) {
			return selectSection(inst, name, { scroll: true });
		};
		inst.close = function () {
			setSectionSheet(inst, false);
		};
		sectionIndexes.push(inst);
		var start = hashSection(inst);
		var fromHash = inst.items.some(function (i) {
			return i.name === start;
		});
		if (!fromHash) {
			var marked = inst.items.filter(function (i) {
				return i.el.matches(SECTION_CURRENT);
			})[0];
			start = marked ? marked.name : inst.items.length ? inst.items[0].name : "";
		}
		if (start) selectSection(inst, start, { scroll: fromHash });
		return inst;
	}
	function kitSectionIndex(scope) {
		// kitSectionIndex(nav) starts one index and returns it; kitSectionIndex(rootOrNothing) starts every one inside; call it after injecting markup
		if (scope && scope.nodeType === 1 && scope.matches && scope.matches("[data-section-index]")) return initSectionIndex(scope);
		$$("[data-section-index]", scope || doc).forEach(initSectionIndex);
		return null;
	}
	global.addEventListener("hashchange", function () {
		sectionIndexes.forEach(function (inst) {
			var name = hashSection(inst);
			if (name && name !== inst.current) selectSection(inst, name, { scroll: true });
		});
	});
	global.addEventListener("kit:state", function () {
		// a new language relabels the "current section" button; a new device or view closes an open sheet
		sectionIndexes.forEach(function (inst) {
			updateCurrentButton(inst);
			setSectionSheet(inst, false);
		});
	});

	/* ---------------------------------------------------------------- chips that fade at the edge */
	// A scrolling chip row with .chips--fade fades where more chips are hidden: --fl (left) and --fr (right)
	// are 28px on a side that has more to show, 0 otherwise.
	function updateChipsFade(el) {
		var max = el.scrollWidth - el.clientWidth;
		el.style.setProperty("--fl", el.scrollLeft > 2 ? "28px" : "0px");
		el.style.setProperty("--fr", max > 2 && el.scrollLeft < max - 2 ? "28px" : "0px");
	}
	function kitChipsFade(scope) {
		$$(".chips--fade", scope || doc).forEach(function (el) {
			if (!el.__chipsFade) {
				el.__chipsFade = true;
				el.addEventListener("scroll", function () {
					updateChipsFade(el);
				}, { passive: true });
				if (typeof global.ResizeObserver === "function") {
					new global.ResizeObserver(function () {
						updateChipsFade(el);
					}).observe(el);
				}
			}
			updateChipsFade(el);
		});
	}
	global.addEventListener("kit:state", function () {
		kitChipsFade(doc);
	});

	/* ---------------------------------------------------------------- counts */
	// A count in the index, the sidebar or a badge is exact up to 999, then "999+" (README 6.6). kit.count(n) formats one;
	// an element with data-kit-count="1204" (a count-badge, an sb-count, a section-index-count) is filled in with it at load.
	function formatCount(n) {
		n = Math.round(Number(n));
		if (!isFinite(n)) return "";
		return n > 999 ? "999+" : String(Math.max(0, n));
	}
	function kitCounts(scope) {
		$$("[data-kit-count]", scope || doc).forEach(function (el) {
			el.textContent = formatCount(el.getAttribute("data-kit-count"));
		});
	}

	/* ---------------------------------------------------------------- auto-growing text controls */
	// .input--grow (README 6.2): a browser with field-sizing: content grows the field by itself; one without it is sized
	// here from its scrollHeight. Both toggle .is-capped when the text reaches the field's --lines cap (the CSS then drops
	// the bottom padding, so the next line cannot peek through). Runs at load and on every input.
	var FIELD_SIZING = !!(global.CSS && global.CSS.supports && global.CSS.supports("field-sizing", "content"));
	// The height is always set here (px), so it eases from one size to the next (transition: height); it is measured with the
	// transition off and the old height put back first. Returns {need, max, capped, lines} so a page can lay out around it.
	function growField(el) {
		if (!el.getClientRects().length) return { need: 0, max: Infinity, capped: false, lines: 0 };
		el.classList.remove("is-capped");
		var cs = global.getComputedStyle(el);
		var max = parseFloat(cs.maxHeight);
		var prev = el.offsetHeight;
		el.style.transition = "none";
		el.style.height = "auto";
		var need = el.scrollHeight;
		el.style.height = prev + "px";
		void el.offsetHeight; // commit the old height without a transition
		el.style.transition = "";
		var capped = isFinite(max) && need > max + 1;
		var pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
		el.style.height = Math.min(need, isFinite(max) ? max : need) + "px";
		el.classList.toggle("is-capped", capped);
		return { need: need, max: max, capped: capped, lines: Math.round((need - pad) / (parseFloat(cs.fontSize) * 1.5)) };
	}
	function kitGrow(scope) {
		var list = $$(".input--grow", scope || doc);
		if (scope && scope.matches && scope.matches(".input--grow")) list.unshift(scope);
		var last;
		list.forEach(function (el) {
			if (!el.__grow) {
				el.__grow = true;
				el.addEventListener("input", function () {
					growField(el);
				});
			}
			last = growField(el);
		});
		return last;
	}

	/* ---------------------------------------------------------------- Home's block glides to its new centre */
	// .home-stage centres its .home-column vertically (CSS: auto margins, README 7.5). When what the column holds changes height
	// (a line, the cards or a notice arrives or leaves; the composer field grows) its centre moves. The move is measured here,
	// after layout and before paint, and the column glides from where it was shown to where it now is: --home-dy is the distance
	// and .is-gliding runs the animation (--duration-emphasis, --ease-out; reduced motion collapses the token). A glide still
	// running is continued from where the block is seen. A change of the stage's own height (a resized window, another
	// topic) is not a move of the block, so it is not eased.
	function kitHomeStage(scope) {
		if (typeof global.ResizeObserver !== "function") return;
		$$(".home-stage", scope || doc).forEach(function (stage) {
			var col = $(":scope > .home-column", stage);
			if (!col || stage.__homeCol === col) return; // none yet, or the one already watched
			if (stage.__homeObs) stage.__homeObs.disconnect(); // a page drew a new column in the same stage
			stage.__homeCol = col;
			var last = null;
			var lastH = 0;
			// the translateY of a glide in progress, in the column's own pixels
			function shown() {
				var t = global.getComputedStyle(col).transform;
				return t && t !== "none" ? new global.DOMMatrixReadOnly(t).m42 || 0 : 0;
			}
			// where the column's top is in the stage's scrolled content, in layout pixels (a frame is scaled to fit), without a glide in progress
			function place(ty) {
				var sr = stage.getBoundingClientRect();
				var scale = stage.offsetHeight ? sr.height / stage.offsetHeight : 1;
				return (col.getBoundingClientRect().top - sr.top) / scale + stage.scrollTop - ty;
			}
			stage.__homeObs = new global.ResizeObserver(function () {
				if (!stage.offsetHeight || !col.offsetHeight) {
					last = null; // hidden (another topic, another device): measure again when it is shown
					return;
				}
				var ty = shown();
				var now = place(ty);
				var h = stage.offsetHeight;
				if (last !== null && h === lastH && Math.abs(last - now) >= 1) {
					col.classList.remove("is-gliding");
					col.style.setProperty("--home-dy", last - now + ty + "px");
					void col.offsetWidth; // restart the animation
					col.classList.add("is-gliding");
				}
				last = now;
				lastH = h;
			});
			stage.__homeObs.observe(col);
			col.addEventListener("animationend", function (e) {
				if (e.target === col) col.classList.remove("is-gliding");
			});
		});
	}

	/* ---------------------------------------------------------------- the soft fill moves */
	// A segmented control, a tab row and a section index draw their chosen fill once, on the track, and ease it to the
	// next option (README "Motion"). It follows the chosen option whenever one changes, a track resizes or one appears.
	var PILLS = [
		[".seg", ".seg-option", '[aria-pressed="true"], [aria-checked="true"], .is-on'],
		[".tabs", ".tab", '[aria-selected="true"], .is-on'],
		[".section-index-list", ".section-index-item", '[aria-current="true"], [aria-current="page"], [aria-current="location"], .is-current'],
	];
	var pillSeen = typeof global.WeakSet === "function" ? new global.WeakSet() : null;
	var pillResize = null;
	var pillQueued = false;
	function placePill(root, itemSel, onSel) {
		var on = $$(itemSel, root).filter(function (n) {
			return n.matches(onSel) && n.getClientRects().length;
		})[0];
		if (!on || !root.getClientRects().length) {
			root.classList.remove("has-pill", "pill-init");
			return;
		}
		var rr = root.getBoundingClientRect();
		var scale = root.offsetWidth ? rr.width / root.offsetWidth : 1;
		var r = on.getBoundingClientRect();
		var cs = global.getComputedStyle(root);
		var x = (r.left - rr.left) / scale - (parseFloat(cs.borderLeftWidth) || 0) + root.scrollLeft;
		var y = (r.top - rr.top) / scale - (parseFloat(cs.borderTopWidth) || 0) + root.scrollTop;
		var first = !root.classList.contains("has-pill");
		if (first) root.classList.add("pill-init");
		root.style.setProperty("--pill-x", Math.round(x * 10) / 10 + "px");
		root.style.setProperty("--pill-y", Math.round(y * 10) / 10 + "px");
		root.style.setProperty("--pill-w", on.offsetWidth + "px");
		root.style.setProperty("--pill-h", on.offsetHeight + "px");
		if (first) {
			root.classList.add("has-pill");
			void root.offsetWidth;
			global.requestAnimationFrame(function () {
				global.requestAnimationFrame(function () {
					root.classList.remove("pill-init");
				});
			});
		}
	}
	function updatePills() {
		pillQueued = false;
		PILLS.forEach(function (p) {
			$$(p[0]).forEach(function (root) {
				placePill(root, p[1], p[2]);
				if (pillResize && pillSeen && !pillSeen.has(root)) {
					pillSeen.add(root);
					pillResize.observe(root);
				}
			});
		});
		kitHomeStage(doc); // a page that draws a Home stage after load gets its glide too (the document observer below sees it arrive)
	}
	function queuePills() {
		if (pillQueued) return;
		pillQueued = true;
		global.requestAnimationFrame(updatePills);
	}
	function initPills() {
		if (typeof global.ResizeObserver === "function") pillResize = new global.ResizeObserver(queuePills);
		if (typeof global.MutationObserver === "function") {
			new global.MutationObserver(queuePills).observe(doc.body, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: ["aria-pressed", "aria-selected", "aria-current", "aria-checked", "hidden", "class"],
			});
		}
		global.addEventListener("resize", queuePills);
		global.addEventListener("kit:state", queuePills);
		if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(queuePills);
		updatePills();
	}

	/* ---------------------------------------------------------------- arriving and leaving in place */
	// kit.enter(el or [els]) makes a row or a line that a page adds fade in (class .arrive; .arrive--rise lifts it too);
	// kit.leave(el) fades it out (quicker) and removes it, then calls done.
	function kitEnter(els, rise) {
		(els && els.length !== undefined ? Array.prototype.slice.call(els) : [els]).forEach(function (el) {
			if (!el || !el.classList) return;
			el.classList.add("arrive");
			if (rise) el.classList.add("arrive--rise");
		});
	}
	function kitLeave(el, done) {
		if (!el || !el.parentNode || el.classList.contains("is-leaving")) return;
		el.classList.add("arrive", "is-leaving");
		var wait = ms(el);
		setTimeout(function () {
			if (el.parentNode) el.parentNode.removeChild(el);
			if (typeof done === "function") done();
		}, wait > 0.1 ? wait + 20 : 0);
	}

	/* ---------------------------------------------------------------- start */
	function init() {
		main = $(".kit-main") || $("main") || doc.body;
		if (!main.classList.contains("kit-main")) main.classList.add("kit-main");
		var saved = load();
		var forced = params();
		KEYS.forEach(function (k) {
			if (saved[k]) state[k] = saved[k];
			if (forced[k]) state[k] = forced[k];
		});
		if (!state.device) state.device = global.innerWidth < 700 ? "phone" : "desktop";
		if (state.device !== "phone" && state.device !== "desktop") state.device = "desktop";
		if (["system", "light", "dark"].indexOf(state.theme) < 0) state.theme = "system";
		if (["en", "hu"].indexOf(state.lang) < 0) state.lang = "en";
		if (["normal", "reduced"].indexOf(state.motion) < 0) state.motion = "normal";
		if (["before", "after", "both"].indexOf(state.view) < 0) state.view = "after";

		if (typeof global.ResizeObserver === "function") {
			frameObserver = new global.ResizeObserver(function (entries) {
				entries.forEach(function (en) {
					layoutFrame(en.target);
				});
			});
		}
		var tabs = buildBar();
		if (logEntries.length) {
			ensureLog();
			renderLog();
		}
		sections = $$("section[data-topic]", main);
		buildTabs(tabs);
		wrapPanes();
		kitIcons(doc);
		initFrames(doc);
		KEYS.forEach(function (k) {
			apply(k);
		});
		kitLang(doc, state.lang);
		Array.prototype.forEach.call(doc.querySelectorAll(".seg[data-switches]"), applySwitches);
		ensureBefore();
		showTopic(global.location.hash.slice(1), false);
		kitSectionIndex(doc);
		kitChipsFade(doc);
		kitGrow(doc);
		kitCounts(doc);
		kitHomeStage(doc);
		wire();
		initPills();
		if (doc.fonts && doc.fonts.ready) {
			doc.fonts.ready.then(function () {
				frames.forEach(layoutFrame);
			});
		}
		root.classList.add("kit-ready");
		global.dispatchEvent(new CustomEvent("kit:ready", { detail: Object.assign({}, state) }));
	}

	global.kitLog = kitLog;
	global.kitToast = kitToast;
	global.kitOpen = kitOpen;
	global.kitClose = kitClose;
	global.kitSetState = kitSetState;
	global.kitLang = kitLang;
	global.kitSectionIndex = kitSectionIndex;
	global.kitChipsFade = kitChipsFade;
	global.kitGrow = kitGrow;
	global.kitEnter = kitEnter;
	global.kitLeave = kitLeave;
	global.kitHomeStage = kitHomeStage;
	global.kitCount = formatCount;
	global.kitCounts = kitCounts;
	global.kit = {
		get state() {
			return Object.assign({}, state);
		},
		set: set,
		log: kitLog,
		toast: kitToast,
		open: kitOpen,
		close: kitClose,
		setState: kitSetState,
		lang: kitLang,
		frames: function () {
			return frames.slice();
		},
		initFrames: initFrames,
		sectionIndex: kitSectionIndex,
		chipsFade: kitChipsFade,
		grow: kitGrow,
		growField: growField,
		enter: kitEnter,
		leave: kitLeave,
		homeStage: kitHomeStage,
		count: formatCount,
		counts: kitCounts,
	};
	if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
	else init();
})(window);
