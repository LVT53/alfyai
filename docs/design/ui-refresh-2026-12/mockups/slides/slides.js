/* The slides dialog and the picture lightbox: the behaviour of the `slides` mockup.
   Everything the real feature needs lives in two small classes: Deck (the dialog) and Lightbox (the viewer).
   Both measure in the frame's own CSS pixels, so they stay correct inside the harness's scaled frames.
   The slides' words and pictures are data.js; the app behind the dialog (sidebar or phone header, Home) is chrome.js. */
(function () {
	"use strict";

	var SLIDES = window.DECK_SLIDES || [];
	var N = SLIDES.length;
	var PICS = SLIDES.map(function (s, i) { return i; }).filter(function (i) { return !SLIDES[i].setup; });
	var LB_START = Math.max(0, SLIDES.findIndex(function (s) { return s.id === "03-asks-first"; })); // the slide the lightbox demo opens on
	var DIMS = { desktop: [1600, 1000], phone: [1080, 1920] }; // the full-resolution pictures
	var STYLES = [
		["AlfyAI", "The usual voice"],
		["Brief", "Answer first"],
		["Warm", "Patient, plain words"],
		["Thinking partner", "Asks, explores"],
		["Storyteller", "Vivid, flowing"],
		["Technical", "Exact, with code"],
	];
	var decks = [];

	function $(s, r) { return (r || document).querySelector(s); }
	function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
	function pic(path) { // the picture's src from the hidden store (a data URI once bundled), else its path
		var el = document.querySelector('#picture-store img[data-pic="' + path + '"]');
		return (el && el.getAttribute("src")) || path;
	}
	function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
	function ic(name, size, stroke) { return typeof window.icon === "function" ? window.icon(name, size || 16, stroke || 1.75) : ""; }
	function reduced() {
		return document.documentElement.classList.contains("reduce-motion") || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
	}
	function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
	function log(t) { if (typeof window.kitLog === "function") window.kitLog(t); }
	function focusables(root) {
		return $$("a[href], button, input, select, textarea, [tabindex]", root).filter(function (n) {
			return !n.disabled && !n.hidden && n.getAttribute("tabindex") !== "-1" && !n.closest("[inert]") && n.getClientRects().length > 0 && !n.classList.contains("scrim");
		});
	}
	function trapTab(e, root) {
		var list = focusables(root);
		if (!list.length) return;
		var first = list[0], last = list[list.length - 1], a = document.activeElement;
		if (e.shiftKey && (a === first || !root.contains(a) || !list.length || a.getAttribute("tabindex") === "-1")) { last.focus(); e.preventDefault(); }
		else if (!e.shiftKey && (a === last || !root.contains(a) || a.getAttribute("tabindex") === "-1")) { first.focus(); e.preventDefault(); }
	}

	/* ------------------------------------------------------------------ slide content */
	function bodyHTML(body) {
		return body.split("\n\n").map(function (blk) {
			var lines = blk.split("\n");
			if (lines.every(function (l) { return l.indexOf("• ") === 0; })) {
				return '<ul class="deck-list">' + lines.map(function (l) { return "<li>" + esc(l.slice(2)) + "</li>"; }).join("") + "</ul>";
			}
			var m = /^Where to find it:\s*([\s\S]*)$/.exec(blk);
			if (m) return '<p class="deck-find"><b>Where to find it:</b> ' + esc(m[1]) + "</p>";
			return "<p>" + esc(blk).replace(/\n/g, "<br>") + "</p>";
		}).join("");
	}
	function setupHTML(uid) {
		function seg(name, labelId, opts) {
			return '<div class="seg" role="group" aria-labelledby="' + labelId + '" data-setup="' + name + '">' + opts.map(function (o) {
				return '<button type="button" class="seg-option" aria-pressed="' + (o[2] ? "true" : "false") + '" data-value="' + o[0] + '">' + o[1] + "</button>";
			}).join("") + "</div>";
		}
		function row(id, label, help, control) {
			return '<div class="setting setting--center setting--stack"><div class="setting-text"><div class="setting-label" id="' + uid + "-" + id + '-l">' + label + '</div><div class="setting-help">' + help + '</div></div><div class="setting-control">' + control + "</div></div>";
		}
		var style = '<button type="button" class="input select-btn" data-menu="' + uid + '-style-menu" aria-haspopup="menu" aria-expanded="false" aria-labelledby="' + uid + "-style-l " + uid + '-style-v"><span class="btn-label" id="' + uid + '-style-v">AlfyAI</span></button>';
		return '<div class="deck-setup" role="group" aria-label="Preferences">' +
			row("lang", "Language", "The words in the app", seg("lang", uid + "-lang-l", [["en", "English", true], ["hu", "Magyar", false]])) +
			row("theme", "Appearance", "Follows your device unless you pick one", seg("theme", uid + "-theme-l", [["system", "System", true], ["light", "Light", false], ["dark", "Dark", false]])) +
			row("style", "Conversation style", "How Alfy sounds by default", style) + "</div>";
	}
	function menuHTML(uid) {
		return '<div class="menu menu--sheet menu--wide" id="' + uid + '-style-menu" role="menu" aria-label="Conversation style" hidden>' + STYLES.map(function (s, i) {
			return '<button type="button" class="menu-item" role="menuitemradio" aria-checked="' + (i === 0 ? "true" : "false") + '" data-style="' + esc(s[0]) + '"><span class="menu-text">' + esc(s[0]) + '</span><span class="menu-hint">' + esc(s[1]) + "</span>" + ic("check", 15, 2.2).replace("<svg", '<svg class="menu-check"') + "</button>";
		}).join("") + "</div>";
	}

	/* ------------------------------------------------------------------ the dialog */
	function Deck(host, o) {
		this.host = host;
		this.kind = o.kind;
		this.uid = o.uid;
		this.group = o.group;
		this.index = 0;
		this.anims = [];
		this.returnTo = null;
		this.build();
		this.wire();
		this.lb = new Lightbox(this);
		this.go(o.index || 0, { instant: true, force: true });
		this.open(null, { silent: true });
		decks.push(this);
	}
	Deck.prototype.build = function () {
		var uid = this.uid, phone = this.kind === "phone";
		var slides = SLIDES.map(function (s, i) {
			// a slide without a picture (the setup step) has no picture box: title, words, then its controls
			var media = s.setup ? ""
				: '<div class="deck-media" data-zoomable><img class="deck-img" data-pic="' + (phone ? s.mobile : s.desktop) + '" alt="' + esc(s.alt) + '" draggable="false" style="--pos:' + Math.round(s.posY * 100) + '%"><button type="button" class="deck-zoom" data-act="zoom" aria-label="Enlarge picture">' + ic("maximize-2", 18, 2) + "</button></div>";
			var action = s.action ? '<button type="button" class="btn-secondary btn-sm deck-action" data-act="action">' + esc(s.action.label) + "</button>" : "";
			var text;
			if (s.setup) {
				var blocks = s.body.split("\n\n"), find = blocks.filter(function (b) { return /^Where to find it:/.test(b); }), main = blocks.filter(function (b) { return !/^Where to find it:/.test(b); });
				text = '<div class="deck-text">' + bodyHTML(main.join("\n\n")) + "</div>" + setupHTML(uid) + '<div class="deck-text deck-text--after">' + bodyHTML(find.join("\n\n")) + "</div>";
			} else text = '<div class="deck-text">' + bodyHTML(s.body) + "</div>" + action;
			return '<article class="deck-slide"' + (s.setup ? " data-nopic" : "") + ' data-i="' + i + '" data-state="off" inert role="group" aria-roledescription="slide" aria-label="Slide ' + (i + 1) + " of " + N + '">' + media +
				'<div class="deck-copy"><h2 class="dialog-title" id="' + uid + "-t" + i + '">' + esc(s.title) + "</h2>" + text + "</div></article>";
		}).join("");
		var dots = SLIDES.map(function (s, i) {
			return '<button type="button" class="step-dot" data-act="dot" data-i="' + i + '" aria-label="Slide ' + (i + 1) + " of " + N + '"></button>';
		}).join("");
		this.host.innerHTML = window.SLIDES_CHROME.page(uid + "-", this.kind) +
			'<div class="layer deck-layer" id="' + uid + '-layer" hidden><div class="layer-stage"><button type="button" class="scrim" tabindex="-1" aria-label="Close" data-act="close"></button>' +
			'<div class="dialog dialog--sheet dialog--flush dialog--xl dialog--full" role="dialog" aria-modal="true" aria-labelledby="' + uid + '-t0" tabindex="-1">' +
			'<div class="dialog-head"><span class="dialog-kicker">What’s new in 2.4</span><button type="button" class="sheet-grabber" aria-label="Close" data-act="close"></button><button type="button" class="btn-icon dialog-close" aria-label="Close" data-act="close">' + ic("x", 18, 2) + "</button></div>" +
			'<div class="deck-pane"><div class="deck-slides">' + slides + "</div></div>" +
			'<div class="deck-foot"><button type="button" class="btn-ghost deck-back" data-act="back">Back</button><div class="step-dots" role="group" aria-label="Slides">' + dots + '</div><button type="button" class="btn-primary deck-next" data-act="next">Next</button></div>' +
			'<p class="sr-only" role="status" aria-live="polite" data-live></p></div></div></div>' + menuHTML(uid);
		if (typeof window.kitIcons === "function") window.kitIcons(this.host); // the chrome's icons are placeholders
		$$("img[data-pic]", this.host).forEach(function (im) { im.src = pic(im.getAttribute("data-pic")); });
	};
	Deck.prototype.wire = function () {
		var self = this, layer = this.layer = $(".deck-layer", this.host), dlg = this.dlg = $(".dialog", layer);
		this.pane = $(".deck-pane", layer);
		this.slidesEl = $(".deck-slides", layer);
		this.slides = $$(".deck-slide", layer);
		this.dots = $$(".step-dot", layer);
		this.next = $(".deck-next", layer);
		this.back = $(".deck-back", layer);
		this.live = $("[data-live]", layer);
		this.menu = document.getElementById(this.uid + "-style-menu");

		layer.addEventListener("click", function (e) {
			var b = e.target.closest("[data-act]");
			if (b && layer.contains(b)) {
				var act = b.getAttribute("data-act");
				if (act === "close") return self.close("close");
				if (act === "next") return self.index === N - 1 ? self.close("done") : self.go(self.index + 1);
				if (act === "back") return self.go(self.index - 1);
				if (act === "dot") return self.go(+b.getAttribute("data-i"));
				if (act === "zoom") return self.openPicture(b);
				if (act === "action") {
					self.close("action");
					if (window.kitToast) window.kitToast({ text: "Opening Settings › Profile › Read aloud", type: "info" });
					log("Open settings (not wired in the mockup)");
				}
				return;
			}
			var media = e.target.closest(".deck-media[data-zoomable]");
			if (media && !self.swallow) self.openPicture($(".deck-zoom", media));
		});

		dlg.addEventListener("keydown", function (e) {
			if (e.defaultPrevented) return;
			var menuOpen = self.menu && !self.menu.hidden;
			if (e.key === "Escape") {
				if (menuOpen) return;
				e.preventDefault();
				e.stopPropagation();
				return self.close("Esc");
			}
			if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
				if (menuOpen || (e.target.closest && e.target.closest("input, textarea, select, [role='menu'], [role='listbox']"))) return;
				e.preventDefault();
				self.go(self.index + (e.key === "ArrowRight" ? 1 : -1));
				return;
			}
			if (e.key === "Tab") trapTab(e, dlg);
		});

		// the setup slide
		layer.addEventListener("click", function (e) {
			var o = e.target.closest(".seg-option");
			if (!o) return;
			var seg = o.closest("[data-setup]");
			if (!seg) return;
			$$(".seg-option", seg).forEach(function (x) { x.setAttribute("aria-pressed", String(x === o)); });
			var v = o.getAttribute("data-value");
			if (seg.getAttribute("data-setup") === "theme") {
				if (window.kit && window.kit.set) window.kit.set("theme", v);
			} else {
				log("Setup: language = " + o.textContent + " (Hungarian text is skipped in this round)");
			}
		});
		this.menu.addEventListener("click", function (e) {
			var it = e.target.closest("[data-style]");
			if (!it) return;
			var name = it.getAttribute("data-style");
			$$("[data-style]", self.menu).forEach(function (x) { x.setAttribute("aria-checked", String(x === it)); });
			$("#" + self.uid + "-style-v").textContent = name;
			log("Setup: conversation style = " + name);
		});

		this.wireSwipe();
	};
	Deck.prototype.scale = function () {
		var r = this.layer.getBoundingClientRect();
		return r.width / (this.layer.offsetWidth || 1) || 1;
	};
	Deck.prototype.wireSwipe = function () {
		var self = this, pane = this.pane, st = null;
		pane.addEventListener("pointerdown", function (e) {
			if (self.kind !== "phone" || (e.pointerType === "mouse" && e.button !== 0) || !e.isPrimary) return;
			if (e.target.closest(".seg, .select-btn, .step-dots")) return;
			st = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: null, dx: 0, k: self.scale(), pts: [{ x: e.clientX, t: performance.now() }] };
		});
		pane.addEventListener("pointermove", function (e) {
			if (!st || e.pointerId !== st.id) return;
			var dx = (e.clientX - st.x) / st.k, dy = (e.clientY - st.y) / st.k;
			if (!st.mode) {
				if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.3) {
					st.mode = "x";
					try { pane.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
					self.finishAnim();
				} else if (Math.abs(dy) > 10) { st = null; return; }
				else return;
			}
			st.dx = dx;
			st.pts.push({ x: e.clientX, t: performance.now() });
			if (st.pts.length > 6) st.pts.shift();
			var edge = (dx < 0 && self.index === N - 1) || (dx > 0 && self.index === 0);
			var cur = self.slides[self.index], off = edge ? dx * 0.3 : dx;
			cur.style.transform = "translateX(" + off + "px)";
			cur.style.opacity = String(1 - Math.min(0.55, Math.abs(off) / 420));
			e.preventDefault();
		});
		function end(e) {
			if (!st || e.pointerId !== st.id) return;
			var s = st; st = null;
			if (s.mode !== "x") return;
			try { pane.releasePointerCapture(e.pointerId); } catch (_) { /* ok */ }
			self.swallow = true;
			setTimeout(function () { self.swallow = false; }, 60);
			var p0 = s.pts[0], p1 = s.pts[s.pts.length - 1];
			var v = (p1.x - p0.x) / Math.max(1, p1.t - p0.t) / s.k; // px per ms
			var dir = s.dx < 0 ? 1 : -1, to = self.index + dir;
			var commit = e.type === "pointerup" && to >= 0 && to < N && (Math.abs(s.dx) > 64 || (Math.abs(v) > 0.45 && Math.abs(s.dx) > 24));
			var cur = self.slides[self.index];
			if (commit) { self.go(to, { dir: dir, fromX: s.dx, fromOpacity: parseFloat(cur.style.opacity) || 1 }); }
			else {
				var rest = function () { cur.style.transform = ""; cur.style.opacity = ""; };
				if (reduced()) rest();
				else {
					var a = cur.animate([{ transform: cur.style.transform || "none", opacity: cur.style.opacity || 1 }, { transform: "none", opacity: 1 }], { duration: 160, easing: "cubic-bezier(0.2, 0, 0, 1)" });
					a.onfinish = a.oncancel = rest;
				}
			}
		}
		pane.addEventListener("pointerup", end);
		pane.addEventListener("pointercancel", end);
	};
	Deck.prototype.finishAnim = function () {
		this.anims.forEach(function (a) { try { a.finish(); } catch (_) { /* ok */ } });
		this.anims = [];
	};
	Deck.prototype.go = function (to, o) {
		o = o || {};
		to = clamp(to, 0, N - 1);
		if (to === this.index && !o.force) return;
		var self = this, from = this.index, a = this.slides[from], b = this.slides[to], box = this.slidesEl;
		// the dialog is as tall as its tallest picture slide; a slide without a picture is only as tall as it is, so the height eases between the two
		var modeChange = !!SLIDES[from].setup !== !!SLIDES[to].setup, h0 = modeChange && this.kind !== "phone" ? box.offsetHeight : 0;
		this.finishAnim();
		var dir = o.dir || (to >= from ? 1 : -1);
		this.index = to;
		var settle = function () {
			box.classList.toggle("is-nopic", !!SLIDES[self.index].setup);
			box.style.overflow = "";
			box.getAnimations().forEach(function (x) { x.cancel(); });
			self.slides.forEach(function (el, k) {
				var on = k === self.index;
				el.getAnimations().forEach(function (x) { x.cancel(); });
				el.dataset.state = on ? "on" : "off";
				el.inert = !on;
				el.style.transform = "";
				el.style.opacity = "";
				el.style.pointerEvents = "";
			});
		};
		if (o.instant || reduced() || a === b) {
			settle();
		} else {
			box.getAnimations().forEach(function (x) { x.cancel(); });
			box.classList.toggle("is-nopic", !!SLIDES[to].setup);
			b.dataset.state = "on";
			b.inert = false;
			a.dataset.state = "out"; // leaves the flow, so the box is the incoming slide's size
			a.inert = true;
			a.style.pointerEvents = "none";
			var fx = o.fromX || 0, opts = { duration: 200, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "both" };
			var outA = a.animate([{ transform: "translateX(" + fx + "px)", opacity: o.fromOpacity != null ? o.fromOpacity : 1 }, { transform: "translateX(" + (-dir * 28) + "px)", opacity: 0 }], opts);
			var inA = b.animate([{ transform: "translateX(" + (dir * 28) + "px)", opacity: 0 }, { transform: "none", opacity: 1 }], opts);
			this.anims = [outA, inA];
			var h1 = h0 ? box.offsetHeight : 0;
			if (h0 && h1 && h0 !== h1) {
				box.style.overflow = "hidden";
				this.anims.push(box.animate([{ height: h0 + "px" }, { height: h1 + "px" }], opts));
			}
			inA.onfinish = function () { if (self.anims[1] === inA) { self.anims = []; settle(); } };
		}
		this.sync();
		log("Slide " + (to + 1) + " of " + N + ": " + SLIDES[to].title);
	};
	Deck.prototype.sync = function () {
		var i = this.index, s = SLIDES[i], last = i === N - 1;
		this.dots.forEach(function (d, k) { if (k === i) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current"); });
		this.back.style.visibility = i === 0 ? "hidden" : "";
		this.next.textContent = last ? "Got it" : "Next";
		this.dlg.setAttribute("aria-labelledby", this.uid + "-t" + i);
		$(".dialog-kicker", this.layer).textContent = s.setup ? "Welcome" : "What’s new in 2.4";
		this.live.textContent = "Slide " + (i + 1) + " of " + N + ": " + s.title;
		this.pane.scrollTop = 0;
		this.layer.setAttribute("data-index", String(i));
	};
	Deck.prototype.setBackgroundInert = function (on) {
		$$(":scope > .sidebar, :scope > .main, :scope > .phone-header", this.host).forEach(function (n) { n.inert = on; });
	};
	Deck.prototype.open = function (opener, o) {
		o = o || {};
		this.returnTo = opener || null;
		this.closing = false;
		if (o.index != null) this.go(o.index, { instant: true, force: true });
		else if (!o.silent) this.go(0, { instant: true, force: true });
		var layer = this.layer;
		layer.hidden = false;
		void layer.offsetWidth;
		layer.classList.add("is-open");
		this.setBackgroundInert(true);
		if (!o.silent) {
			this.dlg.focus({ preventScroll: true });
			log("Slides opened");
		}
	};
	Deck.prototype.close = function (why) {
		if (this.layer.hidden || this.closing) return;
		this.closing = true;
		var self = this, layer = this.layer;
		layer.classList.remove("is-open");
		this.setBackgroundInert(false);
		var done = function () { if (!layer.classList.contains("is-open")) layer.hidden = true; self.closing = false; };
		if (reduced()) done(); else setTimeout(done, 260);
		var op = this.returnTo;
		if (op && document.contains(op) && op.getClientRects().length) op.focus({ preventScroll: true });
		log("Slides closed (" + why + ")");
	};
	Deck.prototype.openPicture = function (btn) {
		var s = SLIDES[this.index], img = $(".deck-img", this.slides[this.index]);
		if (!img) return;
		this.lb.open({ index: this.index, opener: btn, thumb: img, animate: true });
	};

	/* ------------------------------------------------------------------ the lightbox */
	function Lightbox(deck) {
		this.deck = deck;
		this.kind = deck.kind;
		this.host = deck.host;
		this.iw = DIMS[this.kind][0];
		this.ih = DIMS[this.kind][1];
		this.v = { s: 1, tx: 0, ty: 0 };
		this.fit = 1;
		this.max = 4;
		this.W = 0;
		this.H = 0;
		this.dragY = 0;
		this.idx = 0;
		this.step = false;
		this.isOpen = false;
		this.closing = false;
		this.ptrs = new Map();
		this.g = null;
		this.running = [];
		this.lastTap = null;
		this.build();
		this.wire();
	}
	Lightbox.prototype.build = function () {
		var el = this.el = document.createElement("div");
		el.className = "lb";
		el.hidden = true;
		el.setAttribute("data-theme-scope", "dark");
		el.setAttribute("role", "dialog");
		el.setAttribute("aria-modal", "true");
		el.setAttribute("aria-label", "Picture viewer");
		el.innerHTML = '<div class="lb-backdrop"></div>' +
			'<div class="lb-stage" tabindex="-1"><img class="lb-img" alt="" draggable="false"></div>' +
			'<div class="lb-cap toolbar toolbar--pill toolbar--overlay"><button type="button" class="btn-icon lb-step" data-act="prev" aria-label="Previous picture" hidden>' + ic("chevron-left", 18, 2) + '</button><span class="lb-title"></span><span class="lb-count" hidden></span><button type="button" class="btn-icon lb-step" data-act="next" aria-label="Next picture" hidden>' + ic("chevron-right", 18, 2) + "</button></div>" +
			'<div class="lb-bar toolbar toolbar--pill toolbar--overlay' + (this.kind === "phone" ? "" : " toolbar--top") + '" role="toolbar" aria-label="Picture controls">' +
			'<button type="button" class="btn-icon" data-act="out" aria-label="Zoom out">' + ic("minus", 18, 2) + "</button>" +
			'<button type="button" class="btn-ghost toolbar-value" data-act="actual" aria-label="Actual size">100%</button>' +
			'<button type="button" class="btn-icon" data-act="in" aria-label="Zoom in">' + ic("plus", 18, 2) + "</button>" +
			'<span class="toolbar-sep" aria-hidden="true"></span>' +
			'<button type="button" class="btn-ghost" data-act="fit">Fit</button>' +
			'<button type="button" class="btn-icon" data-act="close" aria-label="Close picture viewer">' + ic("x", 18, 2) + "</button></div>";
		this.host.appendChild(el);
		this.stage = $(".lb-stage", el);
		this.img = $(".lb-img", el);
		this.backdrop = $(".lb-backdrop", el);
		this.bar = $(".lb-bar", el);
		this.cap = $(".lb-cap", el);
		this.title = $(".lb-title", el);
		this.count = $(".lb-count", el);
		this.pct = $("[data-act=actual]", el);
		this.btn = { out: $("[data-act=out]", el), in: $("[data-act=in]", el), fit: $("[data-act=fit]", el), prev: $("[data-act=prev]", el), next: $("[data-act=next]", el) };
		this.img.style.width = this.iw + "px";
		this.img.style.height = this.ih + "px";
	};

	/* geometry: the fit box is the stage less room for the bar and the caption */
	Lightbox.prototype.insets = function () {
		return this.kind === "phone" ? { t: 16, r: 8, b: 136, l: 8 } : { t: 76, r: 56, b: 76, l: 56 };
	};
	Lightbox.prototype.measure = function () {
		var W = this.stage.clientWidth, H = this.stage.clientHeight;
		if (!W || !H) return false;
		var ins = (this.ins = this.insets());
		this.W = W;
		this.H = H;
		this.bw = Math.max(60, W - ins.l - ins.r);
		this.bh = Math.max(60, H - ins.t - ins.b);
		this.fit = Math.min(1, this.bw / this.iw, this.bh / this.ih);
		this.max = Math.max(4, this.fit);
		return true;
	};
	Lightbox.prototype.limit = function (s, tx, ty) {
		var ins = this.ins, w = this.iw * s, h = this.ih * s, x, y;
		if (w <= this.bw + 0.5) x = ins.l + (this.bw - w) / 2; else x = clamp(tx, ins.l + this.bw - w, ins.l);
		if (h <= this.bh + 0.5) y = ins.t + (this.bh - h) / 2; else y = clamp(ty, ins.t + this.bh - h, ins.t);
		if (Math.abs(s - 1) < 1e-6) { x = Math.round(x); y = Math.round(y); }
		return { s: s, tx: x, ty: y };
	};
	Lightbox.prototype.atFit = function () { return this.v.s <= this.fit + 0.002; };
	Lightbox.prototype.center = function () { return { x: this.ins.l + this.bw / 2, y: this.ins.t + this.bh / 2 }; };
	Lightbox.prototype.transform = function (v, dy) {
		return "translate3d(" + v.tx + "px," + (v.ty + (dy || 0)) + "px,0) scale(" + v.s + ")";
	};
	Lightbox.prototype.render = function (animate) {
		var img = this.img;
		if (animate && !reduced()) {
			img.classList.add("is-smooth");
			clearTimeout(this.smT);
			this.smT = setTimeout(function () { img.classList.remove("is-smooth"); }, 280);
		} else {
			clearTimeout(this.smT);
			img.classList.remove("is-smooth");
		}
		img.style.transform = this.transform(this.v, this.dragY);
		this.updateUI();
	};
	Lightbox.prototype.updateUI = function () {
		var v = this.v, z = Math.round(v.s * 100), fit = this.atFit(), maxed = v.s >= this.max - 0.002;
		this.pct.textContent = z + "%";
		this.pct.setAttribute("aria-label", "Zoom " + z + "%. Switch between actual size and fit");
		[[this.btn.out, fit], [this.btn.in, maxed], [this.btn.fit, fit]].forEach(function (p) {
			if (p[1]) p[0].setAttribute("aria-disabled", "true"); else p[0].removeAttribute("aria-disabled");
		});
		this.stage.classList.toggle("is-zoomed", !fit);
		var d = this.el.dataset;
		d.zoom = v.s.toFixed(4);
		d.fit = this.fit.toFixed(4);
		d.tx = v.tx.toFixed(1);
		d.ty = v.ty.toFixed(1);
		d.atFit = fit ? "1" : "0";
	};
	Lightbox.prototype.setView = function (s, tx, ty, animate) {
		s = clamp(s, this.fit, this.max);
		if (Math.abs(s - this.fit) < 0.002) s = this.fit;
		this.v = this.limit(s, tx, ty);
		this.render(animate);
	};
	Lightbox.prototype.zoomTo = function (s, px, py, animate) {
		var v = this.v;
		s = clamp(s, this.fit, this.max);
		var r = s / v.s;
		this.setView(s, px - (px - v.tx) * r, py - (py - v.ty) * r, animate);
	};
	Lightbox.prototype.toFit = function (animate) { this.setView(this.fit, 0, 0, animate); this.say(); };
	Lightbox.prototype.stepZoom = function (dir) {
		var f = this.fit, cur = this.v.s, c = this.center(), t = null, i;
		var L = [f, 0.5, 0.75, 1, 1.5, 2, 3, 4].filter(function (x, k) { return k === 0 || x > f + 0.03; });
		if (dir > 0) { for (i = 0; i < L.length; i++) if (L[i] > cur + 0.004) { t = L[i]; break; } if (t == null) t = this.max; }
		else { for (i = L.length - 1; i >= 0; i--) if (L[i] < cur - 0.004) { t = L[i]; break; } if (t == null) t = f; }
		this.zoomTo(t, c.x, c.y, true);
		this.say();
	};
	Lightbox.prototype.actualSize = function () {
		var c = this.center();
		if (Math.abs(this.v.s - 1) < 0.01) this.toFit(true); else { this.zoomTo(1, c.x, c.y, true); this.say(); }
	};
	Lightbox.prototype.doubleTap = function (p) {
		if (this.atFit()) this.zoomTo(this.fit < 0.999 ? 1 : 2, p.x, p.y, true); else this.setView(this.fit, 0, 0, true);
		this.say();
	};
	Lightbox.prototype.say = function () {
		var self = this;
		clearTimeout(this.sayT);
		this.sayT = setTimeout(function () { log("Picture zoom " + Math.round(self.v.s * 100) + "%" + (self.atFit() ? " (fit)" : "")); }, 350);
	};
	Lightbox.prototype.hit = function (p) {
		var v = this.v;
		return p.x >= v.tx && p.x <= v.tx + this.iw * v.s && p.y >= v.ty && p.y <= v.ty + this.ih * v.s;
	};
	Lightbox.prototype.local = function (e) {
		var r = this.stage.getBoundingClientRect(), k = r.width / (this.stage.offsetWidth || 1) || 1;
		return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
	};

	/* items: which deck picture is showing, and the optional step between them */
	Lightbox.prototype.setItem = function (idx) {
		var s = SLIDES[idx];
		this.idx = idx;
		this.img.src = pic(this.kind === "phone" ? s.mobile : s.desktop);
		this.img.alt = s.alt;
		this.title.textContent = s.title;
		this.updateStep();
	};
	Lightbox.prototype.setStep = function (on) {
		this.step = !!on;
		this.updateStep();
	};
	Lightbox.prototype.updateStep = function () {
		var pos = PICS.indexOf(this.idx);
		this.btn.prev.hidden = this.btn.next.hidden = this.count.hidden = !this.step;
		this.count.textContent = (pos + 1) + " / " + PICS.length;
		[[this.btn.prev, pos <= 0], [this.btn.next, pos >= PICS.length - 1]].forEach(function (p) {
			if (p[1]) p[0].setAttribute("aria-disabled", "true"); else p[0].removeAttribute("aria-disabled");
		});
	};
	Lightbox.prototype.stepItem = function (dir) {
		var pos = PICS.indexOf(this.idx), n = pos + dir;
		if (!this.step || n < 0 || n >= PICS.length) return;
		this.setItem(PICS[n]);
		this.deck.go(PICS[n], { instant: true, force: true });
		this.v = this.limit(this.fit, 0, 0);
		this.render(false);
		if (!reduced()) this.run(this.img, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "linear" });
		log("Picture " + (n + 1) + " of " + PICS.length + ": " + SLIDES[PICS[n]].title);
	};

	/* open and close, from and to the picture's place in the dialog */
	Lightbox.prototype.run = function (el, frames, opts) {
		// kept until cancelRuns(): a finished close animation (fill: forwards) would otherwise outlive the viewer
		var a = el.animate(frames, opts);
		this.running.push(a);
		return a;
	};
	Lightbox.prototype.cancelRuns = function () {
		this.running.slice().forEach(function (a) { try { a.cancel(); } catch (_) { /* ok */ } });
		this.running = [];
	};
	Lightbox.prototype.thumbState = function (thumb, posY) {
		var r = thumb.getBoundingClientRect(), sr = this.stage.getBoundingClientRect();
		if (!r.width || !sr.width) return null;
		var k = sr.width / (this.stage.offsetWidth || 1), x = (r.left - sr.left) / k, y = (r.top - sr.top) / k, w = r.width / k, h = r.height / k;
		var rad = parseFloat(getComputedStyle(thumb.parentElement).borderTopLeftRadius) || 8;
		var s0 = Math.max(w / this.iw, h / this.ih), ox = (this.iw * s0 - w) * 0.5, oy = (this.ih * s0 - h) * (posY || 0);
		var c = function (n) { return (Math.max(0, n) / s0).toFixed(2) + "px"; };
		return {
			transform: "translate3d(" + (x - ox) + "px," + (y - oy) + "px,0) scale(" + s0 + ")",
			clip: "inset(" + c(oy) + " " + c(this.iw * s0 - w - ox) + " " + c(this.ih * s0 - h - oy) + " " + c(ox) + " round " + (rad / s0).toFixed(2) + "px)",
		};
	};
	Lightbox.prototype.open = function (o) {
		if (this.isOpen) return;
		var self = this;
		this.cancelRuns();
		this.opener = o.opener || null;
		this.closing = false;
		this.dragY = 0;
		this.backdrop.style.opacity = "";
		this.setItem(o.index);
		this.el.hidden = false;
		this.isOpen = true;
		this.deck.layer.inert = true;
		this.pendingFit = !this.measure();
		if (!this.pendingFit) { this.v = this.limit(this.fit, 0, 0); this.render(false); }
		document.addEventListener("keydown", this.onKey, true);
		this.stage.focus({ preventScroll: true });
		var posY = SLIDES[o.index].posY;
		if (o.animate !== false && !reduced() && !this.pendingFit && o.thumb) {
			var st = this.thumbState(o.thumb, this.kind === "phone" ? posY : 0);
			if (st) {
				this.run(this.img, [{ transform: st.transform, clipPath: st.clip }, { transform: this.transform(this.v, 0), clipPath: "inset(0px 0px 0px 0px round 0px)" }], { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" });
				this.run(this.backdrop, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "linear" });
				[this.bar, this.cap].forEach(function (n) { self.run(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: 90, easing: "linear", fill: "backwards" }); });
			}
		}
		log("Picture viewer opened: " + SLIDES[o.index].title);
	};
	Lightbox.prototype.close = function (o) {
		if (!this.isOpen || this.closing) return;
		o = o || {};
		var self = this;
		this.closing = true;
		this.endGesture();
		document.removeEventListener("keydown", this.onKey, true);
		var finish = function () {
			self.cancelRuns();
			self.el.hidden = true;
			self.isOpen = false;
			self.closing = false;
			self.dragY = 0;
			self.backdrop.style.opacity = "";
			self.deck.layer.inert = false;
			// the enlarge button of the slide now showing (stepping may have moved on from the one that opened the viewer)
			var op = $(".deck-zoom", self.deck.slides[self.deck.index]) || self.opener;
			if (op && document.contains(op) && op.getClientRects().length) op.focus({ preventScroll: true });
		};
		var thumb = $(".deck-img", this.deck.slides[this.deck.index]);
		var st = !reduced() && this.W && thumb ? this.thumbState(thumb, this.kind === "phone" ? SLIDES[this.deck.index].posY : 0) : null;
		if (st) {
			var from = this.transform(this.v, this.dragY), bo = parseFloat(this.backdrop.style.opacity);
			this.run(this.img, [{ transform: from, clipPath: "inset(0px 0px 0px 0px round 0px)" }, { transform: st.transform, clipPath: st.clip }], { duration: 220, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" });
			this.run(this.backdrop, [{ opacity: isNaN(bo) ? 1 : bo }, { opacity: 0 }], { duration: 220, easing: "linear", fill: "forwards" });
			[this.bar, this.cap].forEach(function (n) { self.run(n, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "linear", fill: "forwards" }); });
			setTimeout(finish, 240);
		} else finish();
		log("Picture viewer closed" + (o.why ? " (" + o.why + ")" : ""));
	};

	/* input */
	Lightbox.prototype.endGesture = function () {
		this.g = null;
		this.ptrs.clear();
		this.stage.classList.remove("is-dragging");
	};
	Lightbox.prototype.startPinch = function () {
		var pts = Array.from(this.ptrs.values()), a = pts[0], b = pts[1], v = this.v;
		var m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
		this.g = { mode: "pinch", s0: v.s, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, ax: (m.x - v.tx) / v.s, ay: (m.y - v.ty) / v.s, multi: true, moved: 99 };
		this.stage.classList.add("is-dragging");
		if (this.dragY) { this.dragY = 0; this.backdrop.style.opacity = ""; this.render(false); }
	};
	Lightbox.prototype.movePinch = function () {
		var g = this.g, pts = Array.from(this.ptrs.values());
		if (pts.length < 2) return;
		var a = pts[0], b = pts[1], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
		var s = clamp(g.s0 * d / g.d0, this.fit, this.max);
		this.setView(s, m.x - g.ax * s, m.y - g.ay * s, false);
	};
	Lightbox.prototype.tap = function (p) {
		var now = performance.now(), lt = this.lastTap;
		if (lt && now - lt.t < 340 && Math.hypot(p.x - lt.x, p.y - lt.y) < 34) { this.lastTap = null; this.doubleTap(p); return; }
		this.lastTap = { t: now, x: p.x, y: p.y };
		if (!this.hit(p)) this.close({ why: "tapped outside the picture" });
	};
	Lightbox.prototype.wire = function () {
		var self = this, stage = this.stage, el = this.el;

		stage.addEventListener("pointerdown", function (e) {
			if (self.closing || (e.pointerType === "mouse" && e.button !== 0)) return;
			var p = self.local(e);
			self.ptrs.set(e.pointerId, { x: p.x, y: p.y });
			try { stage.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
			clearTimeout(self.smT);
			self.img.classList.remove("is-smooth");
			if (self.ptrs.size === 1) self.g = { mode: "pan", v0: Object.assign({}, self.v), x0: p.x, y0: p.y, moved: 0, multi: false, t0: performance.now(), lastY: p.y, lastT: performance.now(), vy: 0 };
			else if (self.ptrs.size === 2) self.startPinch();
			e.preventDefault();
		});
		stage.addEventListener("pointermove", function (e) {
			var q = self.ptrs.get(e.pointerId);
			if (!q) return;
			var p = self.local(e), g = self.g;
			q.x = p.x;
			q.y = p.y;
			if (!g) return;
			if (g.mode === "pinch") { self.movePinch(); return; }
			var dx = p.x - g.x0, dy = p.y - g.y0, now = performance.now();
			g.moved = Math.max(g.moved, Math.hypot(dx, dy));
			g.vy = (p.y - g.lastY) / Math.max(1, now - g.lastT);
			g.lastY = p.y;
			g.lastT = now;
			if (g.mode === "pan") {
				if (!self.atFit()) {
					stage.classList.add("is-dragging");
					self.setView(g.v0.s, g.v0.tx + dx, g.v0.ty + dy, false);
				} else if (self.kind === "phone" && dy > 12 && dy > Math.abs(dx) * 1.2) {
					g.mode = "dismiss";
					stage.classList.add("is-dragging");
				}
			}
			if (g.mode === "dismiss") {
				self.dragY = Math.max(0, dy - 12);
				self.render(false);
				self.backdrop.style.opacity = String(1 - clamp(self.dragY / 420, 0, 0.7));
			}
		});
		function end(e) {
			var q = self.ptrs.get(e.pointerId);
			if (!q) return;
			var g = self.g, p = self.local(e);
			self.ptrs.delete(e.pointerId);
			try { stage.releasePointerCapture(e.pointerId); } catch (_) { /* ok */ }
			if (!g) return;
			if (g.mode === "pinch") {
				if (self.ptrs.size === 1) {
					var rest = Array.from(self.ptrs.values())[0];
					self.g = { mode: "pan", v0: Object.assign({}, self.v), x0: rest.x, y0: rest.y, moved: 99, multi: true, t0: 0, lastY: rest.y, lastT: performance.now(), vy: 0 };
				} else if (self.ptrs.size === 0) { self.g = null; stage.classList.remove("is-dragging"); }
				return;
			}
			if (self.ptrs.size > 0) return;
			stage.classList.remove("is-dragging");
			self.g = null;
			if (g.mode === "dismiss") {
				if (e.type === "pointerup" && (self.dragY > 110 || g.vy > 0.7)) self.close({ why: "swiped down" });
				else {
					self.dragY = 0;
					self.backdrop.style.opacity = "";
					self.render(true);
				}
				return;
			}
			if (e.type === "pointerup" && !g.multi && g.mode === "pan" && g.moved < 8 && performance.now() - g.t0 < 500) self.tap(p);
		}
		stage.addEventListener("pointerup", end);
		stage.addEventListener("pointercancel", end);
		stage.addEventListener("dragstart", function (e) { e.preventDefault(); });

		el.addEventListener("wheel", function (e) {
			e.preventDefault();
			if (self.closing || !self.W) return;
			var dm = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? self.H : 1, dx = e.deltaX * dm, dy = e.deltaY * dm;
			if (e.ctrlKey || e.metaKey) {
				var p = self.local(e), notch = Math.abs(dy) >= 50, d = clamp(dy, -100, 100);
				self.zoomTo(self.v.s * Math.exp(-d * (notch ? 0.0026 : 0.01)), p.x, p.y, false);
				self.say();
			} else if (!self.atFit()) {
				self.setView(self.v.s, self.v.tx - dx, self.v.ty - dy, false);
			}
		}, { passive: false });

		if ("GestureEvent" in window) { // Safari: the trackpad pinch
			var gs = 1;
			el.addEventListener("gesturestart", function (e) { e.preventDefault(); gs = self.v.s; });
			el.addEventListener("gesturechange", function (e) { e.preventDefault(); var p = self.local(e); self.zoomTo(gs * e.scale, p.x, p.y, false); self.say(); });
			el.addEventListener("gestureend", function (e) { e.preventDefault(); });
		}

		el.addEventListener("click", function (e) {
			var b = e.target.closest("[data-act]");
			if (!b || !el.contains(b) || b.getAttribute("aria-disabled") === "true") return;
			var act = b.getAttribute("data-act");
			if (act === "out") self.stepZoom(-1);
			else if (act === "in") self.stepZoom(1);
			else if (act === "actual") self.actualSize();
			else if (act === "fit") self.toFit(true);
			else if (act === "close") self.close({ why: "button" });
			else if (act === "prev") self.stepItem(-1);
			else if (act === "next") self.stepItem(1);
		});

		this.onKey = function (e) {
			if (!self.isOpen || self.closing || !el.getClientRects().length || e.ctrlKey || e.metaKey || e.altKey) return;
			var k = e.key;
			if (k === "Escape") { e.preventDefault(); e.stopPropagation(); self.close({ why: "Esc" }); return; }
			if (k === "+" || k === "=") { e.preventDefault(); self.stepZoom(1); return; }
			if (k === "-" || k === "_") { e.preventDefault(); self.stepZoom(-1); return; }
			if (k === "0") { e.preventDefault(); self.toFit(true); return; }
			if (k === "1") { e.preventDefault(); self.actualSize(); return; }
			if (k.indexOf("Arrow") === 0) {
				if (!self.atFit()) {
					var st = 72, dx = k === "ArrowLeft" ? st : k === "ArrowRight" ? -st : 0, dy = k === "ArrowUp" ? st : k === "ArrowDown" ? -st : 0;
					e.preventDefault();
					self.setView(self.v.s, self.v.tx + dx, self.v.ty + dy, true);
				} else if (self.step && (k === "ArrowLeft" || k === "ArrowRight")) { e.preventDefault(); self.stepItem(k === "ArrowRight" ? 1 : -1); }
				return;
			}
			if (k === "Tab") trapTab(e, el);
		};

		if (typeof ResizeObserver === "function") {
			new ResizeObserver(function () {
				if (!self.isOpen) return;
				var wasFit = self.pendingFit || self.atFit();
				if (!self.measure()) return;
				self.pendingFit = false;
				self.v = wasFit ? self.limit(self.fit, 0, 0) : self.limit(clamp(self.v.s, self.fit, self.max), self.v.tx, self.v.ty);
				self.render(false);
			}).observe(stage);
		}
	};

	/* ------------------------------------------------------------------ the page */
	function syncTheme() {
		var t = window.kit && window.kit.state ? window.kit.state.theme : "system";
		$$("[data-setup=theme] .seg-option").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-value") === t)); });
	}
	function init() {
		$$("[data-deck-host]").forEach(function (host) {
			var kind = host.closest(".frame-phone") ? "phone" : "desktop";
			var group = host.getAttribute("data-deck-host");
			var uid = (group === "slides" ? "s" : "l") + "-" + (kind === "phone" ? "p" : "d");
			var d = new Deck(host, { kind: kind, uid: uid, group: group, index: group === "lightbox" ? LB_START : 0 });
			if (group === "lightbox") {
				var btn = $(".deck-zoom", d.slides[LB_START]);
				d.lb.open({ index: LB_START, opener: btn, thumb: $(".deck-img", d.slides[LB_START]), animate: false });
			}
		});
		document.addEventListener("click", function (e) {
			var b = e.target.closest("[data-replay]");
			if (!b) return;
			var group = b.getAttribute("data-replay");
			decks.forEach(function (d) {
				if (d.group !== group) return;
				if (d.lb.isOpen) { d.lb.close({ why: "replay" }); }
				if (group === "lightbox") {
					d.open(b, { index: LB_START, silent: true });
					var zb = $(".deck-zoom", d.slides[LB_START]);
					setTimeout(function () { d.lb.open({ index: LB_START, opener: zb, thumb: $(".deck-img", d.slides[LB_START]), animate: true }); }, d.lb.isOpen ? 260 : 0);
				} else d.open(b);
			});
		});
		var sw = $("#lb-step-switch");
		if (sw) {
			var apply = function () { var on = sw.getAttribute("aria-checked") === "true"; decks.forEach(function (d) { d.lb.setStep(on); }); log("Step between pictures: " + (on ? "on" : "off")); };
			sw.addEventListener("click", function () { setTimeout(apply, 0); });
		}
		window.addEventListener("kit:state", syncTheme);
		window.addEventListener("kit:ready", function () {
			syncTheme();
			// so ← → and the viewer's keys work at once: focus the open dialog or viewer that is on screen
			if (document.activeElement && document.activeElement !== document.body) return;
			for (var i = 0; i < decks.length; i++) {
				var d = decks[i];
				if (!d.dlg.getClientRects().length && !d.lb.stage.getClientRects().length) continue;
				if (d.lb.isOpen) d.lb.stage.focus({ preventScroll: true });
				else if (!d.layer.hidden) d.dlg.focus({ preventScroll: true });
				break;
			}
		});
		window.__deck = { decks: decks }; // handy for the verification script
	}
	init();
})();
