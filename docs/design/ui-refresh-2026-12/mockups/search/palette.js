/* The Search palette mock: the palette itself and its behaviour, in both frames.
 * Data and ranking live in data.js; the app around the palette is chrome.js. Everything visible uses the kit's classes and tokens. */
(function () {
	"use strict";
	var SD = window.SearchData;
	var esc = SD.esc;
	var KIND_SCOPE = SD.KIND_SCOPE;
	var SCOPE_LABEL = {};
	SD.SCOPES.forEach(function (s) { SCOPE_LABEL[s[0]] = s[1]; });
	var instances = {};

	function ic(n, s, w) { return window.icon(n, s || 16, w || 1.75); }
	// the thumbnails are <img data-thumb> in index.html, so a bundled single file carries them as data URIs
	function thumbSrc(key) {
		var el = document.querySelector('[data-thumb="' + key + '"]');
		return el ? el.getAttribute("src") : "";
	}
	function slowNetwork() {
		var s = document.getElementById("srch-slow");
		return !!s && s.getAttribute("aria-checked") === "true";
	}

	/* ------------------------------------------------------------------ the palette's markup */
	var ENTER = '<span class="list-trail"><kbd class="kbd pal-enter" aria-hidden="true">↵</kbd></span>';
	var SKEL_ROW = '<div class="skeleton-row"><span class="skeleton skeleton-lead"></span><div><span class="skeleton skeleton-line skeleton-line--title" style="--w: 52%"></span><span class="skeleton skeleton-line" style="--w: 78%"></span></div></div>';

	function paletteHTML(p) {
		var chips = SD.SCOPES.map(function (s) {
			return '<button type="button" class="chip" aria-pressed="' + (s[0] === "all") + '" data-scope="' + s[0] + '"><span class="chip-label">' + s[1] + '</span><span class="chip-count" hidden></span></button>';
		}).join("");
		return '<div class="layer" id="' + p + '-pal" hidden><div class="layer-stage layer-stage--top">' +
			'<button type="button" class="scrim" aria-label="Close search"></button>' +
			'<div class="dialog dialog--sheet dialog--flush dialog--lg dialog--full" role="dialog" aria-modal="true" aria-label="Search" tabindex="-1">' +
			'<button type="button" class="sheet-grabber" aria-label="Close search"></button>' +
			'<div class="pal-top"><div class="pal-field">' + ic("search", 18, 2) +
			'<input class="input--bare input--lg pal-input" id="' + p + '-in" type="text" role="combobox" aria-expanded="true" aria-controls="' + p + '-list" aria-autocomplete="list" aria-haspopup="listbox" aria-label="Search chats, files and memory" placeholder="Search chats, files and memory" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" data-initial-focus>' +
			'<button type="button" class="btn-icon-bare btn-sm pal-clear" aria-label="Clear" hidden>' + ic("x", 16, 2) + '</button><kbd class="kbd">Esc</kbd></div>' +
			'<button type="button" class="btn-icon-bare dialog-close phone-only pal-close" data-close aria-label="Close search">' + ic("x", 18, 2) + "</button></div>" +
			'<div class="pal-chiprow"><div class="chips chips--scroll chips--fade pal-chips" role="group" aria-label="Search in" data-single>' + chips + "</div></div>" +
			'<div class="pal-body"><div class="pal-list" id="' + p + '-list" role="listbox" aria-label="Results"></div>' +
			'<div class="pal-skel" aria-hidden="true" hidden>' + SKEL_ROW + SKEL_ROW + SKEL_ROW + "</div><div class=\"pal-state\" hidden></div></div>" +
			'<div class="dialog-legend phone-hide" aria-hidden="true"><span><kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd>move</span><span><kbd class="kbd">↵</kbd>open</span><span><kbd class="kbd">esc</kbd>close</span></div>' +
			'<div class="sr-only" role="status" aria-live="polite"></div>' +
			"</div></div></div>";
	}

	/* ------------------------------------------------------------------ one palette */
	var ACTIONS = [["chat", "New chat", "message-square-plus", "Starting a new chat"], ["kb", "Open Knowledge Base", "book-open", "Opening the Knowledge Base"], ["upload", "Upload a file", "upload", "Choose a file to upload"]];

	function Palette(app, p) {
		app.insertAdjacentHTML("beforeend", paletteHTML(p));
		var layer = document.getElementById(p + "-pal");
		var input = layer.querySelector(".pal-input");
		var clearBtn = layer.querySelector(".pal-clear");
		var chipsEl = layer.querySelector(".pal-chips");
		var chips = Array.prototype.slice.call(chipsEl.querySelectorAll(".chip"));
		var body = layer.querySelector(".pal-body");
		var list = layer.querySelector(".pal-list");
		var skel = layer.querySelector(".pal-skel");
		var stateEl = layer.querySelector(".pal-state");
		var live = layer.querySelector('[role="status"]');
		var st = { q: "", scope: "all", res: null, loading: false, active: -1, opts: [], timer: 0, pending: null };
		var uid = 0;
		var liveTimer = 0;

		function nid() { return p + "-o" + uid++; }
		function announce(msg) {
			clearTimeout(liveTimer);
			live.textContent = "";
			liveTimer = setTimeout(function () { live.textContent = msg; }, 40);
		}

		/* ---- markup for rows and sections */
		function sec(label, count) {
			return '<div class="section-head section-head--inset" role="presentation"><span class="section-title">' + label + "</span>" + (count != null ? '<span class="section-count">' + count + "</span>" : "") + "</div>";
		}
		function lead(it, top) {
			if (it.thumb) return '<span class="list-lead list-lead--thumb"><' + 'img src="' + thumbSrc(it.thumb) + '" alt="">' + (it.dur ? '<span class="list-dur">' + it.dur + "</span>" : "") + "</span>";
			return '<span class="list-lead">' + ic(SD.iconFor(it), top ? 22 : 18, 1.75) + "</span>";
		}
		function row(h, o) {
			o = o || {};
			var it = h.item, toks = h.toks || [], top = !!o.top, mid = "", tail = "";
			if (top) {
				if (it.kind === "app") mid = '<span class="list-snip clamp">' + SD.highlight(it.text, toks) + "</span>";
				else if (it.kind === "doc") mid = SD.previewLines(it).map(function (l) { return '<span class="list-snip">' + SD.highlight(l, toks) + "</span>"; }).join("");
				else if (h.bodyHit) { var s1 = SD.snippet(it, toks); if (s1) mid = '<span class="list-snip">' + s1 + "</span>"; }
			} else if (o.opened == null && h.bodyHit) {
				var s2 = SD.snippet(it, toks);
				if (s2) tail = '<span class="list-snip">' + s2 + "</span>";
			}
			var meta = SD.metaLine(it, { msg: h.bodyHit, opened: o.opened });
			return '<div class="list-row list-row--option' + (top ? " list-row--lg" : "") + '" role="option" id="' + nid() + '" aria-selected="false" data-id="' + it.id + '">' + lead(it, top) +
				'<span class="list-text"><span class="list-title">' + SD.highlight(it.title, toks) + "</span>" + mid + '<span class="list-meta">' + esc(meta) + "</span>" + tail + "</span>" + ENTER + "</div>";
		}
		function actions() {
			return ACTIONS.map(function (a) {
				return '<div class="list-row list-row--option" role="option" id="' + nid() + '" aria-selected="false" data-act="' + a[0] + '"><span class="list-lead">' + ic(a[2], 18, 1.75) + '</span><span class="list-text"><span class="list-title">' + a[1] + "</span></span>" + ENTER + "</div>";
			}).join("");
		}
		function emptyState(title, text, all) {
			return '<div class="empty empty--compact"><span class="empty-icon">' + ic("search", 20, 1.75) + '</span><p class="empty-title">' + title + '</p><p class="empty-text">' + text + "</p>" +
				(all ? '<div class="empty-actions"><button type="button" class="btn-secondary btn-sm" data-all>Search everything</button></div>' : "") + "</div>";
		}

		/* ---- what to show */
		function scopeHits() {
			var all = st.res.hits;
			return st.scope === "all" ? all : all.filter(function (h) { return KIND_SCOPE[h.item.kind] === st.scope; });
		}
		function pickTop(hits) {
			if (hits.length < 2) return null;
			return hits[0].score >= 36 && hits[0].score - hits[1].score >= 8 ? hits[0] : null;
		}
		function resultsHTML(hits) {
			var top = pickTop(hits);
			var rest = top ? hits.slice(1) : hits.slice();
			var html = "";
			if (top) html += sec("Top result") + row(top, { top: true });
			if (rest.length) {
				html += (top ? sec("More results") : "") + rest.map(function (h) { return row(h); }).join("");
			}
			return html;
		}
		function recentHTML() {
			var rows = SD.recent().filter(function (r) { return st.scope === "all" || KIND_SCOPE[r.item.kind] === st.scope; }).slice(0, 5);
			var html = "";
			if (rows.length) html += sec("Recent") + rows.map(function (r) { return row(r, { opened: r.opened }); }).join("");
			if (st.scope === "all") html += sec("Actions") + actions();
			return html;
		}
		function updateChips(counts) {
			var total = counts ? counts.chats + counts.memory + counts.documents + counts.media + counts.apps : 0;
			chips.forEach(function (c) {
				var k = c.getAttribute("data-scope");
				var n = counts ? (k === "all" ? total : counts[k]) : 0;
				var el = c.querySelector(".chip-count");
				el.hidden = !counts;
				if (counts) el.textContent = n;
				// a scope with nothing in it is dimmed and cannot be picked, unless it is the one already chosen
				var none = !!counts && k !== "all" && n === 0 && k !== st.scope;
				c.classList.toggle("is-disabled", none);
				if (none) c.setAttribute("aria-disabled", "true");
				else c.removeAttribute("aria-disabled");
				c.setAttribute("aria-pressed", String(k === st.scope));
			});
		}

		function render(keep) {
			var hasQuery = !!st.q.trim();
			uid = 0;
			body.setAttribute("aria-busy", String(st.loading));
			chipsEl.classList.toggle("is-busy", st.loading);
			chips.forEach(function (c) { c.setAttribute("aria-pressed", String(c.getAttribute("data-scope") === st.scope)); });
			if (st.loading) {
				list.hidden = true;
				list.innerHTML = "";
				stateEl.hidden = true;
				skel.hidden = false;
				st.opts = [];
				st.active = -1;
				input.removeAttribute("aria-activedescendant");
				if (!st.res) updateChips(null); // no counts from an earlier search while the first results load
				return;
			}
			skel.hidden = true;
			if (hasQuery && !st.res) st.res = SD.search(st.q);
			updateChips(hasQuery ? st.res.counts : null);
			var html = "";
			var empty = "";
			var n = 0;
			if (!hasQuery) {
				html = recentHTML();
				if (!html) empty = emptyState("Nothing opened here yet.", "Items you open will show up here.", false);
			} else {
				var hits = scopeHits();
				n = hits.length;
				if (!n) {
					var qs = esc(SD.shortTitle(st.q.trim(), 30));
					empty = st.scope === "all"
						? emptyState("Nothing matches “" + qs + "”.", "Check the spelling or try fewer words.", false)
						: emptyState("Nothing matches “" + qs + "”.", "Only " + SCOPE_LABEL[st.scope].toLowerCase() + " were searched.", true);
				} else html = resultsHTML(hits);
			}
			list.innerHTML = html;
			list.hidden = !html;
			stateEl.innerHTML = empty;
			stateEl.hidden = !empty;
			st.opts = Array.prototype.slice.call(list.querySelectorAll('[role="option"]'));
			st.active = -1;
			input.removeAttribute("aria-activedescendant");
			if (st.opts.length) setActive(keep != null ? Math.min(keep, st.opts.length - 1) : 0, false);
			if (hasQuery && keep == null) {
				announce(n === 0 ? "No results" : n + (n === 1 ? " result" : " results"));
				kitLog("Search “" + st.q.trim() + "” in " + SCOPE_LABEL[st.scope] + ": " + n + (n === 1 ? " result" : " results"));
			}
			requestAnimationFrame(fade);
		}

		/* ---- the highlight (aria-activedescendant follows it) */
		function reveal(el) {
			var pad = 8;
			var top = el.offsetTop;
			var bottom = top + el.offsetHeight;
			var prev = el.previousElementSibling;
			if (st.opts.indexOf(el) === 0) { body.scrollTop = 0; return; }
			if (prev && prev.classList.contains("section-head")) top = prev.offsetTop;
			if (top < body.scrollTop + pad) body.scrollTop = Math.max(0, top - pad);
			else if (bottom > body.scrollTop + body.clientHeight - pad) body.scrollTop = bottom - body.clientHeight + pad;
		}
		function setActive(i, scroll) {
			if (!st.opts.length) return;
			i = (i + st.opts.length) % st.opts.length;
			var old = st.opts[st.active];
			if (old) { old.classList.remove("is-active"); old.setAttribute("aria-selected", "false"); }
			st.active = i;
			var el = st.opts[i];
			el.classList.add("is-active");
			el.setAttribute("aria-selected", "true");
			input.setAttribute("aria-activedescendant", el.id);
			if (scroll) reveal(el);
		}

		/* ---- acting on a row */
		function close() { kitClose(layer); }
		function openItem(it) {
			var what = it.kind === "memory" ? "this entry in Memory" : "“" + SD.shortTitle(it.title, 36) + "”";
			kitLog("Open: " + it.kind + " “" + it.title + "”");
			close();
			kitToast({ text: "Opening " + what, type: "info", duration: 2600 });
		}
		function activate(i) {
			var el = st.opts[i];
			if (!el) return;
			if (el.hasAttribute("data-act")) {
				var a = ACTIONS.filter(function (x) { return x[0] === el.getAttribute("data-act"); })[0];
				kitLog("Quick action: " + a[1]);
				close();
				kitToast({ text: a[3], type: "info", duration: 2600 });
				return;
			}
			openItem(SD.BY_ID[el.getAttribute("data-id")]);
		}

		/* ---- typing: skeleton rows for about 400 ms (longer on a slow network), then the results */
		function query() {
			clearTimeout(st.timer);
			clearBtn.hidden = !st.q;
			if (!st.q.trim()) {
				st.loading = false;
				st.res = null;
				render();
				return;
			}
			st.loading = true;
			render();
			st.timer = setTimeout(function () {
				st.res = SD.search(st.q);
				st.loading = false;
				render();
			}, slowNetwork() ? 1800 : 400);
		}
		function setScope(s) {
			st.scope = s;
			render();
		}

		/* ---- the chip row scrolls inside itself, with a fade where more is hidden (the kit sets --fl and --fr) */
		function fade() { if (typeof window.kitChipsFade === "function") window.kitChipsFade(layer); }

		/* ---- wiring */
		input.addEventListener("click", function (e) { e.stopPropagation(); }); // the harness treats aria-controls + aria-expanded as a disclosure
		input.addEventListener("input", function () { st.q = input.value; query(); });
		input.addEventListener("keydown", function (e) {
			if (e.isComposing) return;
			if (e.key === "ArrowDown") { e.preventDefault(); setActive(st.active + 1, true); }
			else if (e.key === "ArrowUp") { e.preventDefault(); setActive(st.active - 1, true); }
			else if (e.key === "Enter") { e.preventDefault(); if (!st.loading) activate(st.active); }
		});
		clearBtn.addEventListener("click", function () {
			input.value = "";
			st.q = "";
			query();
			input.focus({ preventScroll: true });
		});
		list.addEventListener("mousedown", function (e) { e.preventDefault(); });
		list.addEventListener("click", function (e) {
			var el = e.target.closest('[role="option"]');
			if (el) activate(st.opts.indexOf(el));
		});
		list.addEventListener("mousemove", function (e) {
			var el = e.target.closest('[role="option"]');
			var i = el ? st.opts.indexOf(el) : -1;
			if (i >= 0 && i !== st.active) setActive(i, false);
		});
		stateEl.addEventListener("click", function (e) {
			if (!e.target.closest("[data-all]")) return;
			kitLog("Search everything");
			setScope("all");
			input.focus({ preventScroll: true });
		});
		chipsEl.addEventListener("kit:change", function (e) {
			var c = e.target.closest(".chip");
			if (!c) return;
			setScope(c.getAttribute("data-scope"));
			input.focus({ preventScroll: true });
		});
		layer.addEventListener("kit:open", function () {
			clearTimeout(st.timer);
			var pre = st.pending;
			st.pending = null;
			st.q = pre ? pre.q : "";
			st.scope = pre ? pre.scope : "all";
			st.res = null;
			st.loading = false;
			input.value = st.q;
			chipsEl.scrollLeft = 0;
			body.scrollTop = 0;
			query();
			requestAnimationFrame(fade);
		});
		layer.addEventListener("kit:close", function () { clearTimeout(st.timer); });
		app.addEventListener("keydown", function (e) {
			if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K")) {
				e.preventDefault();
				kitLog("Shortcut: " + (e.metaKey ? "⌘K" : "Ctrl K"));
				if (layer.classList.contains("is-open")) kitClose(layer);
				else kitOpen(layer, document.activeElement);
			}
		});

		return {
			layer: layer,
			isOpen: function () { return layer.classList.contains("is-open"); },
			rerender: function () { if (layer.classList.contains("is-open") && st.q.trim() && st.res) { render(); } },
			openWith: function (q, scope, opener) {
				if (layer.classList.contains("is-open")) {
					st.q = q;
					st.scope = scope || "all";
					input.value = q;
					query();
				} else {
					st.pending = { q: q || "", scope: scope || "all" };
					kitOpen(layer, opener);
				}
			},
		};
	}

	/* ------------------------------------------------------------------ build both frames */
	function build() {
		var d = document.getElementById("d-app");
		var m = document.getElementById("m-app");
		if (!d || !m || d.__built) return;
		d.__built = true;
		d.innerHTML = window.SEARCH_CHROME.page("d", "desktop");
		m.innerHTML = window.SEARCH_CHROME.page("m", "phone");
		instances.d = Palette(d, "d");
		instances.m = Palette(m, "m");
		// on the phone the search pill sits in the drawer: close the drawer, then open the sheet
		var pill = m.querySelector("#m-drawer .search-pill");
		pill.addEventListener("click", function () {
			kitClose("m-drawer");
			kitOpen(instances.m.layer, pill);
		});
		if (typeof window.kitIcons === "function") window.kitIcons(document);
	}

	document.addEventListener("click", function (e) {
		var b = e.target.closest ? e.target.closest("[data-try]") : null;
		if (!b) return;
		var inst = instances[window.kit && window.kit.state.device === "phone" ? "m" : "d"];
		if (inst) inst.openWith(b.getAttribute("data-try"), b.getAttribute("data-scope"), b);
	});

	if (document.documentElement.classList.contains("kit-ready")) build();
	else window.addEventListener("kit:ready", build, { once: true });
	window.SearchMock = { instances: instances };
})();
