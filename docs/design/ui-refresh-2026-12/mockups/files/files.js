/* Files and Documents mockup: shared pieces, the file card, the file panel and the viewer.
   Runs before kit.js, so the frames are filled before the harness wraps them. */
(function () {
	"use strict";
	var FL = (window.FL = {});
	var DATA = window.FL_DATA; // the demo files, the file types and the card's lines: files-data.js
	// images that only the script uses are declared as hidden <img> in the page, so the single-file bundler inlines them too
	function imgSrc(id, fb) { var el = document.getElementById(id); return (el && el.getAttribute("src")) || fb; }
	FL.img = { photo: imgSrc("fl-img-photo", "img/photo.jpg"), thumbBalaton: imgSrc("fl-img-thumb-balaton", "img/thumb-balaton.jpg"), thumbTiles: imgSrc("fl-img-thumb-tiles", "img/thumb-tiles.png") };

	/* ------------------------------------------------------------ helpers */
	function $(s, r) { return (r || document).querySelector(s); }
	function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
	function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
	// an icon as SVG; `cls` adds a class to it (icon--accent)
	function ic(n, s, w, cls) { var svg = window.icon(n, s || 16, w || 2); return cls ? svg.replace('class="icon ', 'class="icon ' + cls + ' ') : svg; }
	function log(m) { if (window.kitLog) window.kitLog(m); }
	function toast(o) { if (window.kitToast) window.kitToast(o); }
	function pressSeg(group, value) {
		$$('[data-fl-seg="' + group + '"] .seg-option').forEach(function (o) { o.setAttribute("aria-pressed", String(o.getAttribute("data-value") === value)); });
	}
	var segHandlers = {};
	function onSeg(group, fn) { (segHandlers[group] = segHandlers[group] || []).push(fn); }
	document.addEventListener("kit:change", function (e) {
		var seg = e.target.closest && e.target.closest("[data-fl-seg]");
		if (!seg) return;
		(segHandlers[seg.getAttribute("data-fl-seg")] || []).forEach(function (fn) { fn(e.detail.value); });
	});
	function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
	function imgTag(cls, url, alt, extra) { return "<im" + 'g class="' + cls + '" ' + "sr" + 'c="' + url + '" alt="' + esc(alt || "") + '"' + (extra || "") + ">"; }
	FL.imgTag = imgTag;
	FL.$ = $; FL.$$ = $$; FL.esc = esc; FL.ic = ic; FL.log = log; FL.toast = toast; FL.onSeg = onSeg; FL.pressSeg = pressSeg; FL.clamp = clamp;

	/* ------------------------------------------------------------ file types */
	var TYPES = DATA.types;
	FL.TYPES = TYPES;

	/* ------------------------------------------------------------ demo files (the data is in files-data.js) */
	var FILES = DATA.files;
	FL.FILES = FILES;
	function metaOf(f) {
		var n = f.projects.length;
		return [f.facts, f.when].concat(n ? ["in " + n + (n === 1 ? " project" : " projects")] : []).join(" · ");
	}
	FL.metaOf = metaOf;

	/* ------------------------------------------------------------ app chrome: the kit's partials (README 7.1 and 7.2), built here once for every frame
	   Sidebar, phone header, drawer, account menu and its log-out confirm. The sidebar's rows are a static backdrop on this page. */
	var LOGO = '<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>';
	function sbSection(id, icon, label, rows) {
		return '<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="' + id + '"><span class="sb-caret">' + ic("chevron-down", 14, 2.4) + "</span>" + ic(icon, 12, 2.4) + '<span class="sb-label">' + label + '</span></button><div class="sb-group" id="' + id + '">' + rows + "</div>";
	}
	function sbRow(title, sub, incognito) { return '<div class="sb-row"><button type="button" class="sb-main">' + (incognito ? ic("venetian-mask", 14, 1.8) : "") + '<span class="sb-text"><span class="sb-title">' + esc(title) + "</span>" + (sub ? '<span class="sb-sub">' + esc(sub) + "</span>" : "") + "</span></button></div>"; }
	function sbProj(title, count) { return '<div class="sb-row sb-row--project"><button type="button" class="sb-main">' + ic("chevron-right", 14, 2.4) + ic("folder", 16, 1.9) + '<span class="sb-text"><span class="sb-title">' + esc(title) + "</span></span>" + (count ? '<span class="sb-count">' + count + "</span>" : "") + "</button></div>"; }
	// a quiet row that reads as an action ("New project"; "Show more" with the number still hidden)
	function sbQuiet(cls, iconHtml, label, hidden) { return '<div class="sb-row sb-row--quiet' + cls + '"><button type="button" class="sb-main">' + iconHtml + '<span class="sb-text"><span class="sb-title">' + label + "</span></span>" + (hidden ? '<span class="sb-hidden-count">' + hidden + "</span>" : "") + "</button></div>"; }
	// p is the frame's prefix; a drawer (a phone's sidebar, with an x as its end button and a regular-size pair) gets ids of its own
	function sidebar(p, drawer) {
		var id = drawer ? p + "-dr" : p, pair = drawer ? "btn-secondary" : "btn-secondary btn-sm";
		var end = drawer ? '<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>' + ic("x", 18) + "</button>" : '<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar">' + ic("chevron-left", 18) + "</button>";
		return '<aside class="sidebar" aria-label="Sidebar"><div class="sidebar-head">' + LOGO + '<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version 2.3.0">v2.3.0</button><span class="grow"></span>' + end + "</div>" +
			'<div class="sidebar-actions"><button type="button" class="btn-secondary btn-block">' + ic("message-square-plus", 18, 2, "icon--accent") + '<span>New chat</span></button><button type="button" class="search-pill" aria-label="Search">' + ic("search", 15, 2.1) + '<span>Search</span><kbd class="kbd">⌘K</kbd></button>' +
			'<div class="sb-pair"><button type="button" class="' + pair + '">' + ic("book-open", 16, 1.9) + '<span>Knowledge Base</span></button><button type="button" class="' + pair + '">' + ic("circle-question-mark", 16, 1.9) + "<span>Guide</span></button></div></div>" +
			'<div class="sidebar-scroll">' +
			sbSection(id + "-sb-pin", "pin", "Pinned", sbRow("Heti menü és bevásárlólista") + sbRow("Q3 Revenue Deep-Dive", "Q3 Revenue Program")) +
			sbSection(id + "-sb-proj", "folder", "Projects", sbProj("Balatoni nyaralás", 4) + sbProj("Lakásfelújítás", 1) + sbProj("Q3 Revenue Program") + sbQuiet(" sb-row--add", ic("folder-plus", 16, 1.9), "New project")) +
			sbSection(id + "-sb-chat", "clock", "Recent", ["Surprise gift ideas", "Explain gradient descent simply", "Regex for Hungarian phone numbers", "A mosógép hibakódja", "Sourdough starter troubleshooting", "Birthday party checklist", "Energy bill comparison", "Kids' book recommendations"].map(function (t, i) { return sbRow(t, "", i === 0); }).join("") + sbQuiet("", ic("chevron-down", 14, 2.2), "Show more", 5)) +
			'</div><div class="sidebar-foot"><button type="button" class="profile-btn" data-menu="' + p + '-account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu"><span class="avatar">A</span><span class="profile-text"><span class="profile-name">Anna Kovács</span><span class="profile-mail">anna.kovacs@example.com</span></span></button><button type="button" class="btn-icon-bare" aria-label="Settings">' + ic("settings", 18) + "</button></div></aside>";
	}
	// a phone's header: the menu button, the mark (and the chat's title), the incognito button; no user button
	function phoneHeader(p, title) {
		return '<header class="phone-header"><div class="ph-left"><button type="button" class="btn-icon-bare" data-open="' + p + '-drawer" aria-label="Open the menu">' + ic("menu", 24) + '</button></div><div class="ph-center">' + LOGO + (title ? '<span class="ph-title">' + esc(title) + "</span>" : "") + '</div><div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat">' + ic("venetian-mask", 20, 1.8) + "</button></div></header>";
	}
	function mi(icn, label, extra, cls) { return '<button type="button" class="menu-item' + (cls || "") + '" role="menuitem"' + (extra || "") + ">" + ic(icn, 18, 2.1) + '<span class="menu-text">' + label + "</span></button>"; }
	// the layers of the chrome, at the end of the .app: the account menu, its log-out confirm, and on a phone the drawer
	function chromeLayers(p, phone) {
		return '<div class="menu menu--sheet menu--up" id="' + p + '-account-menu" role="menu" aria-label="Account menu" hidden><div class="menu-label">anna.kovacs@example.com</div>' + mi("settings", "Settings") + '<div class="menu-sep" role="separator"></div>' + mi("log-out", "Log out", ' data-open="' + p + '-logout-confirm" aria-haspopup="dialog"', " menu-item--danger") + "</div>" +
			'<div class="layer" id="' + p + '-logout-confirm" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="' + p + '-logout-confirm-t" aria-describedby="' + p + '-logout-confirm-d" tabindex="-1"><h2 class="dialog-title" id="' + p + '-logout-confirm-t">Log out</h2><p class="dialog-desc" id="' + p + '-logout-confirm-d">You will need to sign in again to use Alfy.</p><div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button></div></div></div></div>' +
			(phone ? '<div class="layer layer--drawer" id="' + p + '-drawer" hidden>' + sidebar(p, true) + "</div>" : "");
	}
	function composer() {
		function face(n, label, size, w, cls, extra) { return '<button type="button" class="composer-face ' + (cls || "") + '" aria-label="' + label + '"' + (extra || "") + ">" + ic(n, size, w) + "</button>"; }
		return '<div class="composer-dock"><div class="composer"><textarea class="composer-input" rows="1" placeholder="Type a message..." aria-label="Message"></textarea><div class="composer-bar"><div class="composer-tools">' +
			face("plus", "Open composer tools", 20, 2.2, "composer-face--plus", ' aria-haspopup="menu"') + face("paperclip", "Attach file", 18, 2.1) + face("plug", "Connections", 18, 2.1, "composer-face--muted") + face("brain", "Thinking", 18, 2.1, "composer-face--on", ' aria-pressed="true"') +
			'</div><button type="button" class="btn-primary composer-send" aria-label="Send message" disabled>' + ic("send", 18) + "</button></div></div></div>";
	}
	// the whole app: desktop = sidebar + main; phone = header + main (+ drawer); both end with the chrome's layers
	function shell(phone, p, mainHtml, title, crumbProject) {
		if (!phone) return sidebar(p, false) + '<div class="main"><div class="main-top"><span>' + esc(crumbProject) + "</span><span>/</span><strong>" + esc(title) + "</strong></div>" + mainHtml + "</div>" + chromeLayers(p, false);
		return phoneHeader(p, title) + '<div class="main">' + mainHtml + "</div>" + chromeLayers(p, true);
	}
	FL.sidebar = sidebar; FL.phoneHeader = phoneHeader; FL.chromeLayers = chromeLayers; FL.composer = composer; FL.LOGO = LOGO;

	/* ------------------------------------------------------------ the file panel */
	function bodyHTML(f) {
		var h;
		if (f.body === "csv") {
			h = '<div class="table-wrap table-wrap--framed"><table class="table table--compact"><thead><tr>' + f.rows[0].map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
				f.rows.slice(1).map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
		} else if (f.body === "text") {
			h = '<div class="fl-doc">' + f.text.map(function (b) {
				if (b[0] === "h") return "<h3>" + esc(b[1]) + "</h3>";
				if (b[0] === "ul") return "<ul>" + b[1].map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
				return "<p>" + esc(b[1]) + "</p>";
			}).join("") + "</div>";
		} else if (f.body === "image") {
			h = imgTag("fl-doc-pic", f.src || FL.img.photo, f.name);
		} else {
			h = '<div class="fl-placeholder" aria-label="Preview"><div class="fl-bar fl-bar--h" style="width:42%"></div><div class="fl-bars"><div class="fl-bar" style="width:96%"></div><div class="fl-bar" style="width:88%"></div><div class="fl-bar" style="width:93%"></div><div class="fl-bar" style="width:54%"></div></div><div class="fl-bars"><div class="fl-bar" style="width:91%"></div><div class="fl-bar" style="width:84%"></div><div class="fl-bar" style="width:40%"></div></div></div>';
		}
		return h;
	}
	function layersHTML(p) {
		function item(icn, label, extra, cls) { return '<button type="button" class="menu-item' + (cls || "") + '" role="menuitem" ' + extra + ">" + ic(icn, 16, 2) + '<span class="menu-text">' + label + "</span></button>"; }
		var dl = FILES.atlas.formats.map(function (x) { return '<button type="button" class="menu-item" role="menuitem" data-pa="dl-fmt" data-name="' + x[3] + '">' + ic(x[1], 16, 2) + '<span class="menu-text">' + x[0] + '</span><span class="menu-hint">' + x[2] + "</span></button>"; }).join("");
		var projects = ["Balatoni nyaralás", "Lakásfelújítás", "Q3 Revenue Program"].map(function (n) { return '<button type="button" class="menu-item" role="menuitem" data-pa="proj" data-proj="' + n + '">' + ic("folder", 16, 2) + '<span class="menu-text">' + n + "</span></button>"; }).join("");
		function layer(id, inner) { return '<div class="layer" id="' + id + '" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>' + inner + "</div></div>"; }
		return '<div class="menu menu--sheet" id="' + p + '-dl" role="menu" aria-label="Download" hidden>' + dl + "</div>" +
			'<div class="menu menu--sheet" id="' + p + '-more" role="menu" aria-label="File options" hidden>' +
			item("pencil", "Rename", 'data-pa="rename-open" data-open="' + p + '-rename"') +
			'<button type="button" class="menu-item" role="menuitem" data-submenu="' + p + '-proj" aria-haspopup="menu">' + ic("folder-plus", 16, 2) + '<span class="menu-text">Add to project</span><i class="menu-chevron" data-icon="chevron-right" data-size="15" data-stroke="2"></i></button>' +
			item("eye", "What Alfy read from it", 'data-pa="read-open" data-open="' + p + '-read"') +
			'<div class="menu-sep" role="separator"></div>' + item("trash-2", "Delete", 'data-pa="del-open" data-open="' + p + '-del"', " menu-item--danger") + "</div>" +
			'<div class="menu menu--sheet" id="' + p + '-proj" role="menu" aria-label="Add to project" hidden>' + projects + "</div>" +
			layer(p + "-rename", '<div class="dialog dialog--sheet" role="dialog" aria-modal="true" aria-labelledby="' + p + '-rename-t" tabindex="-1"><button type="button" class="sheet-grabber" aria-label="Close"></button><div class="dialog-main"><h2 class="dialog-title" id="' + p + '-rename-t">Rename</h2><div class="dialog-body"><div class="field"><label class="field-label" for="' + p + '-rename-in">Name</label><input class="input" id="' + p + '-rename-in" type="text" autocomplete="off"></div></div></div><div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Cancel</button><button type="button" class="btn-primary" data-close data-pa="rename-save">Save</button></div></div>') +
			layer(p + "-read", '<div class="dialog dialog--sheet" role="dialog" aria-modal="true" aria-labelledby="' + p + '-read-t" tabindex="-1"><button type="button" class="sheet-grabber" aria-label="Close"></button><div class="dialog-main"><h2 class="dialog-title" id="' + p + '-read-t">What Alfy read from this file</h2><p class="dialog-desc">Alfy reads this text instead of the original file.</p><div class="dialog-body"><pre class="fl-mono" id="' + p + '-read-text"></pre></div></div><div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Close</button></div></div>') +
			layer(p + "-del", '<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="' + p + '-del-t" aria-describedby="' + p + '-del-d" tabindex="-1"><h2 class="dialog-title" id="' + p + '-del-t">Delete file</h2><p class="dialog-desc" id="' + p + '-del-d"></p><div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-danger" data-close data-pa="delete">Delete</button></div></div>');
	}

	function FilePanel(app, p, o) {
		this.app = app; this.p = p; this.o = o || {};
		this.file = null; this.from = this.o.from || "chat"; this.mode = "body"; this.diffV = null; this.deleted = false;
		var el = (this.el = document.createElement("aside"));
		el.className = "side-panel" + (this.o.static ? " side-panel--static is-open" : "");
		el.setAttribute("aria-label", "File");
		app.appendChild(el);
		var host = (this.host = document.createElement("div"));
		host.style.display = "contents";
		host.innerHTML = layersHTML(p);
		app.appendChild(host);
		var self = this;
		el.addEventListener("click", function (e) { self.onPanel(e); });
		host.addEventListener("click", function (e) { self.onLayer(e); });
	}
	FilePanel.prototype.show = function (f, from) {
		this.file = f; if (from) this.from = from; this.mode = "body"; this.deleted = false; this.render();
		if (!this.o.static) { this.el.classList.add("is-open"); this.app.classList.add("has-panel"); }
		log("Opened " + f.name + " in the panel");
	};
	FilePanel.prototype.hide = function () {
		if (this.o.static) return;
		this.el.classList.remove("is-open"); this.app.classList.remove("has-panel");
		log("Closed the panel");
	};
	FilePanel.prototype.render = function () {
		var f = this.file, p = this.p;
		if (!f) { this.el.innerHTML = ""; return; }
		var inHist = this.mode !== "body";
		var crumb = this.from === "kb" ? "Knowledge Base" : "This chat";
		function ib(attrs, label, icn) { return '<button type="button" class="btn-icon-bare' + (attrs.on ? " is-on" : "") + '" ' + attrs.a + ' aria-label="' + label + '" title="' + label + '">' + ic(icn, 18, 2) + "</button>"; }
		var dl = f.formats ? ib({ a: 'data-menu="' + p + '-dl" aria-haspopup="menu" aria-expanded="false"' }, "Download", "download") : ib({ a: 'data-pa="download"' }, "Download", "download");
		var hist = ib({ a: 'data-pa="history" aria-pressed="' + inHist + '"', on: inHist }, inHist ? "Close history" : "History", "clock");
		var more = ib({ a: 'data-menu="' + p + '-more" aria-haspopup="menu" aria-expanded="false"' }, "More", "ellipsis");
		var close = this.o.static ? "" : ib({ a: 'data-pa="close"' }, "Close", "x");
		var head = '<header class="side-panel-head"><div class="row"><button type="button" class="btn-ghost btn-sm fl-crumb" data-pa="back" aria-label="Back to ' + crumb + '">' + ic("chevron-left", 16, 2) + "<span>" + crumb + '</span></button><div class="row end grow" style="--gap: 2px">' + dl + hist + more + close + '</div></div><h2 class="side-panel-title">' + esc(f.name) + '</h2><p class="side-panel-meta">' + esc(metaOf(f)) + "</p></header>";
		var body, viewer = false;
		if (this.deleted) body = '<div class="empty"><span class="empty-icon">' + ic("trash-2", 20, 1.75) + '</span><p class="empty-title">This file was deleted</p><p class="empty-text">It is gone from the Knowledge Base and from every project.</p></div>';
		else if (this.mode === "history") body = this.historyHTML();
		else if (this.mode === "diff") body = this.diffHTML();
		else if (this.o.body) { body = this.o.body(this); viewer = true; } else body = bodyHTML(f);
		this.el.innerHTML = head + '<div class="side-panel-body' + (viewer ? " side-panel-body--flush" : "") + '">' + body + "</div>";
		if (viewer && this.o.after) this.o.after(this);
	};
	FilePanel.prototype.historyHTML = function () {
		var f = this.file, v = f.versions || [{ n: 1, when: "today, 09:12", what: "first upload" }];
		return '<div class="section-head"><span class="section-title">History</span><span class="section-count">' + v.length + (v.length === 1 ? " version" : " versions") + '</span></div><div class="fl-hist">' +
			v.map(function (x, i) {
				return '<div class="fl-ver"><div class="fl-ver-head"><span class="fl-ver-title">Version ' + x.n + "</span>" + (i === 0 ? '<span class="pill pill--accent">Now</span>' : "") + '</div><div class="fl-ver-meta">' + esc(x.when) + " · " + esc(x.what) + "</div>" +
					(i === 0 ? "" : '<div class="fl-ver-actions"><button type="button" class="btn-secondary btn-sm" data-pa="compare" data-v="' + x.n + '">Compare with now</button><button type="button" class="btn-ghost btn-sm" data-pa="restore" data-v="' + x.n + '">Restore</button></div>') + "</div>";
			}).join("") + "</div>";
	};
	FilePanel.prototype.diffHTML = function () {
		var f = this.file, vn = this.diffV, ver = (f.versions || []).filter(function (x) { return x.n === vn; })[0] || { n: vn, when: "earlier" };
		var pairs = (f.diffs && f.diffs[vn]) || [[(f.name || "file"), (f.name || "file")], ["first line, older", "first line, newer"], [null, "a line that was added"]];
		var cells = "", ch = 0;
		pairs.forEach(function (pr) {
			var l = pr[0], r = pr[1], diff = l !== r;
			if (diff) ch++;
			cells += '<div class="fl-diff-c' + (l === null ? " is-gap" : diff ? " is-del" : "") + '">' + (l === null ? "" : esc(l)) + '</div><div class="fl-diff-c' + (r === null ? " is-gap" : diff ? " is-add" : "") + '">' + (r === null ? "" : esc(r)) + "</div>";
		});
		return '<div class="row"><button type="button" class="btn-ghost btn-sm page-back" data-pa="hist-back" aria-label="Back to History">' + ic("chevron-left", 16, 2) + "<span>History</span></button></div>" +
			'<div class="fl-diff" role="group" aria-label="Version ' + vn + ' compared with now"><div class="fl-diff-h">Version ' + vn + " · " + esc(ver.when) + '</div><div class="fl-diff-h">Now</div>' + cells + "</div>" +
			'<p class="fl-diff-sum">' + ch + (ch === 1 ? " line differs" : " lines differ") + '. Restoring makes version ' + vn + " the newest version. Nothing is lost.</p>" +
			'<div class="row"><button type="button" class="btn-primary btn-sm" data-pa="restore" data-v="' + vn + '">Restore this version</button><button type="button" class="btn-ghost btn-sm" data-pa="hist-back">Back</button></div>';
	};
	FilePanel.prototype.onPanel = function (e) {
		var t = e.target.closest("[data-pa]");
		if (!t) return;
		var a = t.getAttribute("data-pa"), f = this.file, self = this;
		if (a === "back") {
			if (this.o.static) toast({ text: "That takes you back to " + (this.from === "kb" ? "the Knowledge Base." : "the chat."), type: "info", duration: 2600 });
			else this.hide();
		} else if (a === "close") this.hide();
		else if (a === "download") { toast({ text: "Downloading " + f.name, type: "info", duration: 2600 }); log("Download: " + f.name); }
		else if (a === "history") { this.mode = this.mode === "body" ? "history" : "body"; this.render(); log(this.mode === "history" ? "History opened" : "History closed"); }
		else if (a === "compare") { this.mode = "diff"; this.diffV = +t.getAttribute("data-v"); this.render(); log("Compare version " + this.diffV + " with now"); }
		else if (a === "hist-back") { this.mode = "history"; this.render(); }
		else if (a === "restore") {
			var v = +t.getAttribute("data-v"), list = (f.versions = f.versions || []), top = list.length ? list[0].n : 0, d = new Date();
			list.unshift({ n: top + 1, when: "today, " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2), what: "restored from version " + v });
			this.mode = "history"; this.render();
			toast({ text: "Restored version " + v + " as version " + (top + 1) + ". Nothing was lost.", type: "success", duration: 3600 });
			log("Restored version " + v);
		}
		void self;
	};
	FilePanel.prototype.onLayer = function (e) {
		var t = e.target.closest("[data-pa]");
		if (!t) return;
		var a = t.getAttribute("data-pa"), f = this.file, p = this.p, self = this;
		if (a === "dl-fmt") { toast({ text: "Downloading " + t.getAttribute("data-name"), type: "info", duration: 2600 }); log("Download: " + t.getAttribute("data-name")); }
		else if (a === "rename-open") $("#" + p + "-rename-in").value = f.name;
		else if (a === "read-open") $("#" + p + "-read-text").textContent = f.read || FL.readText(f);
		else if (a === "del-open") $("#" + p + "-del-d").textContent = "Delete “" + f.name + "”? Alfy will stop using it, and it leaves every project.";
		else if (a === "rename-save") {
			var nv = $("#" + p + "-rename-in").value.trim();
			if (nv && nv !== f.name) { f.name = nv; this.render(); toast({ text: "Renamed to “" + nv + "”", type: "success", duration: 3000 }); log("Renamed to " + nv); if (this.o.onChange) this.o.onChange(f); }
		} else if (a === "proj") {
			var pr = t.getAttribute("data-proj");
			if (f.projects.indexOf(pr) < 0) f.projects.push(pr);
			this.render(); toast({ text: "Added to " + pr, type: "success", duration: 3000 }); log("Added to project " + pr);
			if (this.o.onChange) this.o.onChange(f);
		} else if (a === "delete") {
			var undo = { label: "Undo", onClick: function () { self.deleted = false; self.show(f, self.from); if (self.o.onRestore) self.o.onRestore(f); toast({ text: "File restored", type: "success" }); } };
			if (this.o.static) { this.deleted = true; this.render(); } else this.hide();
			if (this.o.onDelete) this.o.onDelete(f);
			toast({ text: "File deleted", type: "success", action: undo, duration: 6000 });
			log("Deleted " + f.name);
		}
	};
	FL.FilePanel = FilePanel;
	FL.readText = function (f) {
		var ext = (f.type || "").toLowerCase();
		if (f.body === "csv" && f.rows) return f.rows.map(function (r) { return r.join(","); }).join("\n");
		if (ext === "md") return "# " + f.name.replace(/\.md$/, "") + "\n\nRevenue grew 14% on the quarter. Enterprise carried most of it, and self-serve grew for the third time in a row.\n\n- Two renewals still to close\n- Holiday campaign starts in December";
		if (ext === "pdf" || ext === "docx") return "Page 1\n" + f.name + "\n\nRespondents: 120 customers across three segments.\nOverall satisfaction: 4.3 out of 5.\n\nTop requests\n1. Faster dashboards\n2. Scheduled exports\n3. Alerts and notifications";
		return "(Text Alfy read from " + f.name + " would show here.)";
	};

	/* ------------------------------------------------------------ the main area behind a docked panel */
	function behindChat() {
		return '<div class="thread"><div class="thread-inner"><div class="msg msg--user"><div class="msg-user">Which segment grew the most in Q3?</div></div><div class="msg"><div class="msg-assistant"><p>Enterprise, from 2.3 to 2.8. SMB stayed flat at 1.0, and self-serve edged up from 0.37 to 0.4. Partners is new this quarter.</p></div></div></div></div>' + composer();
	}
	function behindKb() {
		var rows = [["file-spreadsheet", "revenue-by-segment.csv", "CSV · 12 KB · uploaded 30 Nov"], ["file-text", "q3-board-summary.md", "MD · 3.2 KB · uploaded 29 Nov"], ["square-pen", "Weekly menu and shopping list", "Document · changed by you yesterday"], ["file-text", "customer-survey-summary-q3.pdf", "PDF · 96 KB · uploaded 30 Nov"]];
		return '<div class="main-scroll"><div class="page-shell"><h1 class="page-title">Knowledge Base</h1><div class="list" style="margin-top:20px">' + rows.map(function (r) { return '<div class="list-row"><button type="button" class="list-main"><span class="list-lead">' + ic(r[0], 18, 1.75) + '</span><span class="list-text"><span class="list-title">' + r[1] + '</span><span class="list-meta">' + r[2] + "</span></span></button></div>"; }).join("") + "</div></div></div>";
	}
	FL.behindChat = behindChat; FL.behindKb = behindKb;

	/* ------------------------------------------------------------ topic: file-card */
	var SAY = DATA.say;
	function tileFor(f, cls) { return '<span class="tile ' + (cls || "tile--accent") + '">' + ic(TYPES[f.type].icon, cls === "tile--sm tile--accent" ? 16 : 18, 1.75) + "</span>"; }
	function mountFileCard(app, device) {
		var phone = device === "phone", p = phone ? "fcm" : "fcd";
		var S = { state: "done", pct: 0, timer: null }, f = FILES.budget, multi = [FILES.budget, FILES.plan, FILES.pack];
		var main = '<div class="thread"><div class="thread-inner"><div class="msg msg--user"><div class="msg-user" id="' + p + '-ask"></div></div><div class="msg"><div class="msg-assistant"><p class="fl-chat-note" id="' + p + '-say"></p></div><div class="fl-slot" id="' + p + '-slot"></div></div></div></div>' + composer();
		app.innerHTML = shell(phone, p, main, "Balaton trip budget", "Balatoni nyaralás");
		var panel = new FilePanel(app, p + "-p", {
			from: "chat",
			onDelete: function (x) { if (x === f) { S.prev = S.state; S.state = "deleted"; pressSeg("fc-state", "deleted"); render(); } },
			onRestore: function (x) { if (x === f) { S.state = S.prev || "done"; pressSeg("fc-state", S.state); render(); } }
		});
		var slot = $("#" + p + "-slot"), say = $("#" + p + "-say"), ask = $("#" + p + "-ask");
		function head(inner, right, plain) { return '<div class="fl-card-head">' + inner + right + "</div>"; }
		function textBlock(meta) { return '<span class="fl-card-text"><span class="fl-card-title">' + esc(f.name) + '</span><span class="fl-card-meta">' + meta + "</span></span>"; }
		function cardHTML() {
			var st = S.state;
			if (st === "multi") {
				return '<div class="fl-card" data-state="multi"><div class="fl-card-head fl-card-head--plain"><span class="tile tile--accent">' + ic("files", 18, 1.75) + '</span><span class="fl-card-text"><span class="fl-card-title">3 files</span><span class="fl-card-meta">Made just now · 450 KB in all</span></span></div><div class="fl-card-rows">' +
					multi.map(function (x) { return '<div class="list-row list-row--compact"><button type="button" class="list-main" data-fc="open" data-file="' + x.id + '">' + tileFor(x, "tile--sm tile--accent") + '<span class="fl-card-text"><span class="list-title clamp">' + esc(x.name) + '</span><span class="fl-card-meta">' + esc(x.facts) + '</span></span><span class="fl-cta">Open ' + ic("chevron-right", 14, 2) + '</span></button><div class="list-trail"><button type="button" class="btn-icon-bare" data-fc="download" data-file="' + x.id + '" aria-label="Download ' + esc(x.name) + '">' + ic("download", 18, 2) + "</button></div></div>"; }).join("") + "</div></div>";
			}
			if (st === "making") {
				return '<div class="fl-card" data-state="making"><div class="fl-card-head"><div class="fl-card-open fl-card-static">' + tileFor(f) + textBlock("CSV · Writing the table…") + '</div><button type="button" class="btn-secondary btn-sm fl-card-act" data-fc="cancel">Cancel</button></div><div class="fl-card-body"><div class="progress progress--sm" role="progressbar" aria-label="Making the file" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(S.pct) + '" style="--value:' + S.pct + '%"><div class="progress-bar"></div></div></div></div>';
			}
			if (st === "failed" || st === "stopped") {
				return '<div class="fl-card" data-state="' + st + '"><div class="fl-card-head"><div class="fl-card-open fl-card-static">' + tileFor(f, "tile--danger") + textBlock("CSV · not made") + '</div><button type="button" class="btn-secondary btn-sm fl-card-act" data-fc="retry">Try again</button></div><div class="fl-card-body" role="alert"><p class="fl-card-fail">' + (st === "failed" ? "<strong>Couldn't make the file.</strong> It took longer than a minute." : "<strong>You stopped this file.</strong> Nothing was saved.") + "</p></div></div>";
			}
			if (st === "deleted") {
				return '<div class="fl-card" data-state="deleted"><div class="fl-card-head"><div class="fl-card-open fl-card-static">' + tileFor(f, "tile--ghost") + textBlock("This file was deleted") + "</div></div></div>";
			}
			return '<div class="fl-card" data-state="done"><div class="fl-card-head"><button type="button" class="fl-card-open" data-fc="open" data-file="budget">' + tileFor(f) + textBlock(esc(f.facts + " · " + f.when)) + '<span class="fl-cta">Open ' + ic("chevron-right", 14, 2) + '</span></button><button type="button" class="btn-icon-bare" data-fc="download" data-file="budget" aria-label="Download ' + esc(f.name) + '">' + ic("download", 18, 2) + "</button></div></div>";
		}
		function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }
		function startTimer() {
			stopTimer(); S.pct = 6;
			S.timer = setInterval(function () {
				S.pct = Math.min(100, S.pct + 3.5);
				var pr = $(".progress", slot);
				if (pr) { pr.style.setProperty("--value", S.pct + "%"); pr.setAttribute("aria-valuenow", Math.round(S.pct)); }
				if (S.pct >= 100) { stopTimer(); setState("done"); log("File made: " + f.name); }
			}, 200);
		}
		function render() {
			slot.innerHTML = cardHTML();
			say.textContent = SAY[S.state];
			ask.textContent = S.state === "multi" ? "Make the budget, a day-by-day plan and a packing list for the Balaton trip." : "Put our Balaton budget in a table I can open in Excel.";
			if (S.state === "making") { if (!S.timer) startTimer(); } else stopTimer();
		}
		function setState(s) { S.state = s; if (s !== "stopped") pressSeg("fc-state", s === "stopped" ? null : s); if (s === "making") S.pct = 6; panel.hide(); render(); }
		app.addEventListener("click", function (e) {
			var t = e.target.closest("[data-fc]");
			if (!t || !slot.contains(t)) return;
			var a = t.getAttribute("data-fc"), id = t.getAttribute("data-file");
			if (a === "open") panel.show(FILES[id], "chat");
			else if (a === "download") { toast({ text: "Downloading " + FILES[id].name, type: "info", duration: 2600 }); log("Download: " + FILES[id].name); }
			else if (a === "cancel") { stopTimer(); S.state = "stopped"; pressSeg("fc-state", null); render(); toast({ text: "Stopped. The file wasn't made.", type: "info", duration: 3200 }); log("Cancelled making the file"); }
			else if (a === "retry") { setState("making"); log("Try again"); }
		});
		onSeg("fc-state", function (v) { setState(v); });
		render();
	}

	/* ------------------------------------------------------------ topic: file-panel */
	function mountFilePanel(app, device) {
		var phone = device === "phone", p = phone ? "fpm" : "fpd", cur = { file: "seg", from: "chat" };
		app.innerHTML = phone ? "" : sidebar(p, false) + '<div class="main" id="' + p + '-behind"></div>';
		var panel = new FilePanel(app, p + "-p", { static: true, from: "chat" });
		function go() {
			panel.file = FILES[cur.file]; panel.from = cur.from; panel.mode = "body"; panel.deleted = false; panel.render();
			if (!phone) $("#" + p + "-behind").innerHTML = cur.from === "kb" ? behindKb() : behindChat();
		}
		onSeg("fp-file", function (v) { cur.file = v; go(); });
		onSeg("fp-from", function (v) { cur.from = v; go(); });
		go();
	}

	/* ------------------------------------------------------------ topic: viewer */
	function seeded(n) { var s = n * 2654435761 % 4294967296; return function () { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
	function pdfPage(n) {
		var r = seeded(n + 11), h = "";
		function bars(count) { var o = '<div class="fl-bars">'; for (var i = 0; i < count; i++) o += '<div class="fl-bar" style="width:' + (i === count - 1 ? 38 + Math.round(r() * 40) : 90 + Math.round(r() * 10)) + '%"></div>'; return o + "</div>"; }
		if (n === 1) {
			h += '<div class="fl-sheet-title">Customer survey summary - Q3</div><div class="fl-sheet-text">Respondents: 120 customers across three segments.<br>Overall satisfaction: 4.3 out of 5.</div><div class="fl-sheet-text">Top requests<br>1. Faster dashboards<br>2. Scheduled exports<br>3. Alerts and notifications</div><div class="fl-sheet-text">Method: online form, two weeks, anonymous answers.</div>' + bars(5) + bars(4);
		} else {
			h += '<div class="fl-bar fl-bar--h" style="width:' + (30 + Math.round(r() * 30)) + '%"></div>' + bars(6 + Math.round(r() * 2));
			if (n % 3 === 0) { var b = ""; for (var i = 0; i < 6; i++) b += '<span style="height:' + (30 + Math.round(r() * 60)) + '%"></span>'; h += '<div class="fl-figbox" aria-hidden="true">' + b + "</div>"; }
			else if (n % 3 === 2) { h += '<div class="fl-tbl" aria-hidden="true">'; for (var j = 0; j < 12; j++) h += '<div class="fl-bar" style="width:' + (50 + Math.round(r() * 50)) + '%"></div>'; h += "</div>"; }
			h += bars(5 + Math.round(r() * 2)) + bars(4);
		}
		return h;
	}
	var PRESETS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4, 5];
	function mountViewer(app, device) {
		var phone = device === "phone", p = phone ? "vwm" : "vwd", hid = p + "-vh";
		var V = { kind: "pdf", state: "ready", z: 1, fit: true, page: 3, pages: 12, ro: null };
		app.style.setProperty("--panel-w", "760px");
		app.innerHTML = phone ? "" : sidebar(p, false) + '<div class="main">' + behindKb() + "</div>";
		function btn(act, icn, label, dis) { return '<button type="button" class="btn-icon-bare" data-pv="' + act + '" aria-label="' + label + '" title="' + label + '"' + (dis ? " disabled" : "") + ">" + ic(icn, 16, 2) + "</button>"; }
		function when(name, inner) { return '<div data-when="' + name + '"' + (V.state === name ? "" : " hidden") + ">" + inner + "</div>"; }
		function body() {
			var pdf = V.kind === "pdf";
			var skel = '<div class="fl-vcenter"><div class="fl-skelpage" role="status" aria-label="Loading the page"><span class="skeleton skeleton-line skeleton-line--title" style="--w:55%"></span><span class="skeleton skeleton-line" style="--w:92%"></span><span class="skeleton skeleton-line" style="--w:96%"></span><span class="skeleton skeleton-line" style="--w:88%"></span><span class="skeleton skeleton-line" style="--w:40%"></span><span class="skeleton skeleton-block" style="--h:22%"></span><span class="skeleton skeleton-line" style="--w:94%"></span><span class="skeleton skeleton-line" style="--w:90%"></span><span class="skeleton skeleton-line" style="--w:60%"></span></div></div>';
			var err = '<div class="fl-vcenter"><div class="cant-open cant-open--card"><p class="cant-open-line">Couldn\'t open this file.</p><div class="cant-open-actions"><button type="button" class="btn-secondary btn-sm" data-pv="retry">Try again</button><button type="button" class="btn-ghost btn-sm" data-pv="dl">Download instead</button></div></div></div>';
			var stage = '<div class="fl-stage" tabindex="0" aria-label="' + (pdf ? "Page " + V.page + " of " + V.pages : "Picture") + '"><div class="fl-pagebox">' + (pdf ? '<div class="fl-sheet">' + pdfPage(V.page) + "</div>" : '' + imgTag("fl-pic", FL.img.photo, "Sunrise over Lake Balaton", ' width="1600" height="1067"') + '') + "</div></div>";
			var sep = '<span class="toolbar-sep" aria-hidden="true"></span>';
			var chip = '<div class="toolbar toolbar--pill toolbar--overlay" role="group" aria-label="Zoom' + (pdf ? " and pages" : "") + '">' + btn("zout", "minus", "Zoom out") + '<span class="toolbar-value" data-zoom="level">100%</span>' + btn("zin", "plus", "Zoom in") + sep + btn("fit", "scan", pdf ? "Fit to width" : "Fit to view") +
				(pdf ? sep + btn("prev", "chevron-left", "Previous page", V.page <= 1) + '<span class="toolbar-value" data-zoom="page">' + V.page + " / " + V.pages + "</span>" + btn("next", "chevron-right", "Next page", V.page >= V.pages) : "") + "</div>";
			return '<div class="fl-vhost"><div class="state-host" id="' + hid + '" data-state="' + V.state + '">' + when("loading", skel) + when("error", err) + when("ready", stage + chip) + "</div></div>";
		}
		var panel = new FilePanel(app, p + "-p", { static: true, from: "kb", body: body, after: after });
		function stage() { return $(".fl-stage", panel.el); }
		function apply() {
			var st = stage(); if (!st) return;
			var base = V.kind === "pdf" ? [794, 1123] : [1600, 1067], box = $(".fl-pagebox", st), el = $(".fl-sheet, .fl-pic", st);
			box.style.width = base[0] * V.z + "px"; box.style.height = base[1] * V.z + "px";
			el.style.setProperty("--z", V.z);
			$('[data-zoom="level"]', panel.el).textContent = Math.round(V.z * 100) + "%";
		}
		function fit() {
			var st = stage(); if (!st || !st.clientWidth) return;
			var cs = getComputedStyle(st), aw = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), ah = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
			V.z = V.kind === "pdf" ? aw / 794 : Math.min(aw / 1600, ah / 1067);
			V.fit = true; apply();
		}
		function setZoom(z) { V.fit = false; V.z = clamp(z, 0.1, 5); apply(); }
		function step(dir) {
			var i, z = V.z;
			if (dir > 0) { for (i = 0; i < PRESETS.length; i++) if (PRESETS[i] > z * 1.001) return setZoom(PRESETS[i]); setZoom(PRESETS[PRESETS.length - 1]); }
			else { for (i = PRESETS.length - 1; i >= 0; i--) if (PRESETS[i] < z / 1.001) return setZoom(PRESETS[i]); setZoom(PRESETS[0]); }
		}
		function gotoPage(n) {
			V.page = clamp(n, 1, V.pages);
			var st = stage(); if (!st) return;
			$(".fl-sheet", st).innerHTML = pdfPage(V.page); st.scrollTop = 0; st.setAttribute("aria-label", "Page " + V.page + " of " + V.pages);
			$('[data-zoom="page"]', panel.el).textContent = V.page + " / " + V.pages;
			$('[data-pv="prev"]', panel.el).disabled = V.page <= 1; $('[data-pv="next"]', panel.el).disabled = V.page >= V.pages;
		}
		function after() {
			var st = stage(); if (!st) return;
			if (V.ro) V.ro.disconnect();
			if (window.ResizeObserver) { V.ro = new ResizeObserver(function () { if (V.fit) fit(); else apply(); }); V.ro.observe(st); }
			if (V.fit) fit(); else apply();
			st.addEventListener("wheel", function (e) { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); setZoom(V.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
			var ptrs = {}, d0 = 0, z0 = 1;
			function dist() { var k = Object.keys(ptrs); return Math.hypot(ptrs[k[0]].x - ptrs[k[1]].x, ptrs[k[0]].y - ptrs[k[1]].y); }
			st.addEventListener("pointerdown", function (e) { if (e.pointerType !== "touch") return; ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; if (Object.keys(ptrs).length === 2) { d0 = dist(); z0 = V.z; } });
			st.addEventListener("pointermove", function (e) { if (!ptrs[e.pointerId]) return; ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; if (Object.keys(ptrs).length === 2 && d0 > 0) setZoom(z0 * dist() / d0); });
			["pointerup", "pointercancel", "pointerleave"].forEach(function (n) { st.addEventListener(n, function (e) { delete ptrs[e.pointerId]; d0 = 0; }); });
		}
		function setState(s) {
			V.state = s; pressSeg("vw-state", s);
			if (window.kitSetState && document.getElementById(hid)) window.kitSetState(hid, s);
			if (s === "ready") setTimeout(function () { if (V.fit) fit(); else apply(); }, 30);
		}
		panel.el.addEventListener("click", function (e) {
			var t = e.target.closest("[data-pv]"); if (!t || t.disabled) return;
			var a = t.getAttribute("data-pv");
			if (a === "zin") { step(1); log("Zoom in: " + Math.round(V.z * 100) + "%"); }
			else if (a === "zout") { step(-1); log("Zoom out: " + Math.round(V.z * 100) + "%"); }
			else if (a === "fit") { fit(); log("Fit: " + Math.round(V.z * 100) + "%"); }
			else if (a === "prev") { gotoPage(V.page - 1); log("Page " + V.page); }
			else if (a === "next") { gotoPage(V.page + 1); log("Page " + V.page); }
			else if (a === "retry") { setState("loading"); log("Try again"); setTimeout(function () { if (V.state === "loading") setState("ready"); }, 1300); }
			else if (a === "dl") toast({ text: "Downloading " + panel.file.name, type: "info", duration: 2600 });
		});
		function load() { panel.file = V.kind === "pdf" ? FILES.survey : FILES.photo; panel.mode = "body"; panel.deleted = false; V.fit = true; V.z = 1; panel.render(); }
		onSeg("vw-kind", function (v) { V.kind = v; load(); });
		onSeg("vw-state", function (v) { V.state = v; if (panel.mode !== "body") { panel.mode = "body"; panel.render(); } else if (window.kitSetState) window.kitSetState(hid, v); if (v === "ready") setTimeout(function () { if (V.fit) fit(); else apply(); }, 30); });
		FL["viewer_" + p] = { V: V, fit: fit, setZoom: setZoom, apply: apply };
		load();
	}

	/* ------------------------------------------------------------ mount (the DOM is parsed: this script sits at the end of <body>) */
	function mount(id, fn, device) { var el = document.getElementById(id); if (el) fn(el, device); }
	mount("fc-d", mountFileCard, "desktop"); mount("fc-m", mountFileCard, "phone");
	mount("fp-d", mountFilePanel, "desktop"); mount("fp-m", mountFilePanel, "phone");
	mount("vw-d", mountViewer, "desktop"); mount("vw-m", mountViewer, "phone");
})();
