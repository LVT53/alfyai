/* Knowledge → Documents: the quiet list, Filter, Select mode, List and Table, Show more, empty state, toasts for errors. */
(function () {
	"use strict";
	var FL = window.FL;
	if (!FL) return;
	var $ = FL.$, $$ = FL.$$, esc = FL.esc, ic = FL.ic, log = FL.log, toast = FL.toast;

	/* ------------------------------------------------------------ data: files-docs-data.js (the demo "now" is Thu 10 Dec 2026, 14:30) */
	var D = FL.docsData;
	if (!D) return;
	var NOW = D.now, H = D.hour, ITEMS = D.items, KINDS = D.kinds, EMPTY = D.emptyStates, KIND_ICON = D.kindIcon, UPLOADS = D.uploads, SECTIONS = D.sections;
	var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
	var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

	function sizeLabel(b) {
		if (b < 1024) return b + " B";
		if (b < 1048576) return (b / 1024 < 10 ? (b / 1024).toFixed(1).replace(/\.0$/, "") : Math.round(b / 1024)) + " KB";
		return (b / 1048576).toFixed(1) + " MB";
	}
	function kindLabel(it) { return it.kind === "file" ? it.ext.toUpperCase() : ({ document: "Document", canvas: "Canvas", app: "App", image: "Picture", video: "Video" })[it.kind]; }
	function whenLabel(t) {
		var diff = NOW - t;
		if (diff < 60e3) return "just now";
		if (diff < 24 * H) return Math.max(1, Math.round(diff / H)) + " h ago";
		var d0 = new Date(NOW); d0.setHours(0, 0, 0, 0);
		if (t >= d0.getTime() - 24 * H) return "yesterday";
		var d = new Date(t); return d.getDate() + " " + MON[d.getMonth()];
	}
	function verbPhrase(it) { return it.verb === "uploaded" ? "uploaded " + whenLabel(it.t) : it.verb === "made" ? "made by Alfy " + whenLabel(it.t) : "changed by " + it.who + " " + whenLabel(it.t); }
	function metaText(it) {
		if (it.phase) return it.phase === "up" ? "Uploading…" : "Alfy is reading it…";
		var parts = [kindLabel(it)];
		if (it.kind === "file") parts.push(sizeLabel(it.bytes));
		else if (it.kind === "image") parts.push(sizeLabel(it.bytes));
		parts.push(verbPhrase(it));
		if (it.project) parts.push("in " + it.project);
		return parts.join(" · ");
	}
	function iconFor(it) { return it.kind === "file" ? FL.TYPES[it.ext].icon : KIND_ICON[it.kind]; }
	function groupOf(t) {
		var d0 = new Date(NOW); d0.setHours(0, 0, 0, 0);
		var monday = d0.getTime() - ((d0.getDay() + 6) % 7) * 24 * H;
		if (t >= monday) return "This week";
		var n = new Date(NOW), mstart = new Date(n.getFullYear(), n.getMonth(), 1).getTime();
		if (t >= mstart) return "Earlier this month";
		var d = new Date(t); return MONTHS[d.getMonth()] + (d.getFullYear() !== n.getFullYear() ? " " + d.getFullYear() : "");
	}

	/* ------------------------------------------------------------ one instance per frame */
	function mountDocs(app, device) {
		var phone = device === "phone", p = phone ? "dmm" : "dmd";
		var S = { items: ITEMS.map(function (x) { return Object.assign({}, x); }), q: "", kinds: {}, onlyProj: false, sortKey: "t", sortDir: "desc", view: "list", shown: 10, sel: {}, select: false, menuId: null, pending: null, nextId: 100, uploads: 0 };
		var failOn = function () { var c = document.getElementById("dm-fail"); return !!(c && c.checked); };
		var groupOn = function () { var c = document.getElementById("dm-group"); return !c || c.checked; };

		var bulkBtns = phone
			? '<button type="button" class="btn-icon-bare" data-dm="bulk-dl" aria-label="Download">' + ic("download", 18, 2) + '</button><button type="button" class="btn-icon-bare" data-menu="' + p + '-bulkadd" aria-haspopup="menu" aria-expanded="false" aria-label="Add to project">' + ic("folder-plus", 18, 2) + '</button><button type="button" class="btn-icon-bare is-danger" data-dm="bulk-del" data-open="' + p + '-confirm" aria-label="Delete">' + ic("trash-2", 18, 2) + "</button>"
			: '<button type="button" class="btn-ghost btn-sm" data-dm="bulk-dl" aria-label="Download">' + ic("download", 16, 2) + '<span class="fl-wide-only">Download</span></button><button type="button" class="btn-ghost btn-sm" data-menu="' + p + '-bulkadd" aria-haspopup="menu" aria-expanded="false" aria-label="Add to project">' + ic("folder-plus", 16, 2) + '<span class="fl-wide-only">Add to project</span></button><button type="button" class="btn-danger btn-sm" data-dm="bulk-del" data-open="' + p + '-confirm" aria-label="Delete">' + ic("trash-2", 16, 2) + '<span class="fl-wide-only">Delete</span></button>';
		var density = phone ? "" : '<div class="seg fl-wide-only" role="group" aria-label="Density"><button type="button" class="seg-option" aria-pressed="true" data-dv="list">' + ic("layout-list", 14, 2) + ' List</button><button type="button" class="seg-option" aria-pressed="false" data-dv="table">' + ic("table", 14, 2) + " Table</button></div>";
		/* the Documents pane's own parts: the toolbar (search, Filter, density, Upload) and the bulk bar for Select mode */
		var toolbar = '<div class="list-tools fl-tools"><div class="search">' + ic("search", 16, 1.8) + '<input type="search" id="' + p + '-q" placeholder="Search files" aria-label="Search files" autocomplete="off"><button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear">' + ic("x", 14, 2) + "</button></div>" +
			'<button type="button" class="btn-secondary" data-menu="' + p + '-filter" aria-haspopup="dialog" aria-expanded="false">' + ic("list-filter", 16, 2) + '<span>Filter</span><span class="count-badge count-badge--tint" id="' + p + '-fcount" hidden>0</span></button>' + density +
			'<button type="button" class="btn-primary" data-dm="upload" aria-label="Upload">' + ic("upload", 16, 2) + '<span class="fl-wide-only">Upload</span></button></div>';
		var bulkBar = '<div class="toolbar toolbar--dock" id="' + p + '-bulk" role="toolbar" aria-label="Selected items" hidden><button type="button" class="btn-icon-bare" data-dm="select-off" aria-label="Done selecting">' + ic("x", 18, 2) + '</button><span class="toolbar-count" id="' + p + '-bulkcount">0 selected</span>' + bulkBtns + "</div>";

		/* The two panes sit in the section body and the index shows one at a time (kit: Section index, switch mode).
		   Each pane starts with its title and one line. The default pane is the one the index marks current. */
		var section = {}; SECTIONS.forEach(function (s) { section[s.id] = s; });
		function pane(id, inner) {
			var s = section[id];
			return '<section data-section="' + id + '" aria-labelledby="' + p + "-h-" + id + '"' + (id === D.defaultSection ? "" : " hidden") + '><h2 class="section-heading" id="' + p + "-h-" + id + '">' + s.label + '</h2><p class="section-lede">' + s.lede + "</p>" + inner + "</section>";
		}
		var memoryPane = pane("memory", '<div class="empty empty--compact"><span class="empty-icon">' + ic("library", 20, 1.75) + '</span><p class="empty-title">' + D.memoryStub.title + '</p><p class="empty-text">' + D.memoryStub.text + "</p></div>");
		var documentsPane = pane("documents", toolbar + '<div class="chips fl-chiprow" id="' + p + '-chips"></div><div class="fl-results" id="' + p + '-results"></div>' + bulkBar);

		/* the section index: an icon, a label and a count per item (the Documents count is filled in by renderCounts) */
		var indexItems = SECTIONS.map(function (s) {
			return '<a class="section-index-item" href="#' + s.id + '"' + (s.id === D.defaultSection ? ' aria-current="true"' : "") + ">" + ic(s.icon, 18, 1.9) +
				'<span class="section-index-label">' + s.label + '</span><span class="section-index-count" data-count-' + s.id + ">" + (window.kitCount ? window.kitCount(s.count || 0) : s.count || 0) + "</span></a>";
		}).join("");
		/* Below 640px of column (a phone, or the page beside a docked panel) the kit turns the index into the "current section" button. */
		var page = '<div class="main-scroll" id="' + p + '-scroll"><div class="page-shell page-shell--index"><h1 class="page-title">Knowledge Base</h1>' +
			'<div class="section-layout"><nav class="section-index" data-section-index data-mode="switch" aria-label="Knowledge Base sections"><div class="section-index-list">' + indexItems + "</div></nav>" +
			'<div class="section-body">' + memoryPane + documentsPane + "</div></div></div></div>";
		var pop = '<div class="popover menu--sheet fl-pop" id="' + p + '-filter" role="dialog" aria-label="Filter" hidden><p class="popover-title">Filter</p><div class="menu-label">Kind</div><div class="fl-pop-grid">' +
			KINDS.map(function (k) { return '<label class="check"><input type="checkbox" class="checkbox" data-kind="' + k[0] + '"><span class="grow">' + k[1] + '</span><span class="muted tabular" data-count="' + k[0] + '">0</span></label>'; }).join("") + "</div>" +
			'<div class="divider"></div><label class="check"><input type="checkbox" class="checkbox" data-onlyproj><span>Only items in a project</span></label><div class="menu-label">Sort</div><div class="fl-pop-grid">' +
			[["newest", "Newest"], ["oldest", "Oldest"], ["name", "Name"], ["size", "Size"]].map(function (s, i) { return '<label class="check"><input type="radio" class="radio" name="' + p + '-sort" data-sort="' + s[0] + '"' + (i === 0 ? " checked" : "") + "><span>" + s[1] + "</span></label>"; }).join("") + "</div>" +
			'<div class="row end"><button type="button" class="btn-ghost btn-sm" data-dm="clear">Clear</button><button type="button" class="btn-primary btn-sm" data-close>Done</button></div></div>';
		function mitem(icn, label, extra, cls) { return '<button type="button" class="menu-item' + (cls || "") + '" role="menuitem" ' + extra + ">" + ic(icn, 16, 2) + '<span class="menu-text">' + label + "</span></button>"; }
		var sub = '<button type="button" class="menu-item" role="menuitem" data-submenu="' + p + '-addproj" aria-haspopup="menu">' + ic("folder-plus", 16, 2) + '<span class="menu-text">Add to project</span><i class="menu-chevron" data-icon="chevron-right" data-size="15" data-stroke="2"></i></button>';
		var projItems = function (act) { return ["Balatoni nyaralás", "Lakásfelújítás", "Q3 Revenue Program"].map(function (n) { return '<button type="button" class="menu-item" role="menuitem" data-dm="' + act + '" data-proj="' + n + '">' + ic("folder", 16, 2) + '<span class="menu-text">' + n + "</span></button>"; }).join(""); };
		function layer(id, inner) { return '<div class="layer" id="' + id + '" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>' + inner + "</div></div>"; }
		var menus = pop +
			'<div class="menu menu--sheet" id="' + p + '-mfile" role="menu" aria-label="File options" hidden>' + mitem("external-link", "Open", 'data-dm="open"') + mitem("download", "Download", 'data-dm="download"') + sub + mitem("pencil", "Rename", 'data-dm="rename" data-open="' + p + '-rename"') + mitem("eye", "What Alfy read from it", 'data-dm="read" data-open="' + p + '-read"') + mitem("refresh-cw", "Read it again", 'data-dm="reread"') + mitem("square-check", "Select", 'data-dm="select"') + '<div class="menu-sep" role="separator"></div>' + mitem("trash-2", "Delete", 'data-dm="delete" data-open="' + p + '-confirm"', " menu-item--danger") + "</div>" +
			'<div class="menu menu--sheet" id="' + p + '-mother" role="menu" aria-label="Item options" hidden>' + mitem("external-link", "Open", 'data-dm="open"') + mitem("download", "Download", 'data-dm="download"') + sub + mitem("pencil", "Rename", 'data-dm="rename" data-open="' + p + '-rename"') + mitem("square-check", "Select", 'data-dm="select"') + '<div class="menu-sep" role="separator"></div>' + mitem("trash-2", "Delete", 'data-dm="delete" data-open="' + p + '-confirm"', " menu-item--danger") + "</div>" +
			'<div class="menu menu--sheet" id="' + p + '-addproj" role="menu" aria-label="Add to project" hidden>' + projItems("addproj") + "</div>" +
			'<div class="menu menu--sheet menu--up" id="' + p + '-bulkadd" role="menu" aria-label="Add to project" hidden>' + projItems("bulkadd") + "</div>" +
			layer(p + "-confirm", '<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="' + p + '-confirm-t" aria-describedby="' + p + '-confirm-d" tabindex="-1"><h2 class="dialog-title" id="' + p + '-confirm-t">Delete</h2><p class="dialog-desc" id="' + p + '-confirm-d"></p><div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-danger" data-close data-dm="confirm-del">Delete</button></div></div>') +
			layer(p + "-rename", '<div class="dialog dialog--sheet" role="dialog" aria-modal="true" aria-labelledby="' + p + '-rename-t" tabindex="-1"><button type="button" class="sheet-grabber" aria-label="Close"></button><div class="dialog-main"><h2 class="dialog-title" id="' + p + '-rename-t">Rename</h2><div class="dialog-body"><div class="field"><label class="field-label" for="' + p + '-rename-in">Name</label><input class="input" id="' + p + '-rename-in" type="text" autocomplete="off"></div></div></div><div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Cancel</button><button type="button" class="btn-primary" data-close data-dm="rename-save">Save</button></div></div>') +
			layer(p + "-read", '<div class="dialog dialog--sheet" role="dialog" aria-modal="true" aria-labelledby="' + p + '-read-t" tabindex="-1"><button type="button" class="sheet-grabber" aria-label="Close"></button><div class="dialog-main"><h2 class="dialog-title" id="' + p + '-read-t">What Alfy read from this file</h2><p class="dialog-desc">Alfy reads this text instead of the original file.</p><div class="dialog-body"><pre class="fl-mono" id="' + p + '-read-text"></pre></div></div><div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Close</button></div></div>');

		app.innerHTML = phone ? FL.phoneHeader(p, "") + '<div class="main">' + page + "</div>" + FL.chromeLayers(p, true) : FL.sidebar(p, false) + '<div class="main">' + page + "</div>" + FL.chromeLayers(p, false);
		var menuHost = document.createElement("div"); menuHost.style.display = "contents"; menuHost.innerHTML = menus; app.appendChild(menuHost);

		var results = $("#" + p + "-results", app), chips = $("#" + p + "-chips", app), bulk = $("#" + p + "-bulk", app), popEl = $("#" + p + "-filter", app), input = $("#" + p + "-q", app);
		var scroller = $("#" + p + "-scroll", app), narrow = false;

		/* ---- a docked file panel narrows the page
		   With the 620px file panel docked the page column is about 520px. The kit's section index collapses to its
		   button by the width of the column (below 640px), and fl-wide-only hides what needs room (see files.css).
		   The one thing left to script is the Table view, which has no room below the same width: the list shows instead. */
		function syncNarrow() {
			var w = $(".main", app).clientWidth;
			if (!w || (w < 640) === narrow) return;
			narrow = w < 640;
			renderResults();
		}
		if (window.ResizeObserver) new ResizeObserver(syncNarrow).observe($(".main", app));

		/* ---- the file panel (Open) */
		function fileFor(it) {
			if (it._f) return it._f;
			var facts = it.kind === "file" ? kindLabel(it) + " · " + sizeLabel(it.bytes) : kindLabel(it) + (it.kind === "image" ? " · " + sizeLabel(it.bytes) : "");
			var base = it.name === "revenue-by-segment.csv" ? FL.FILES.seg : it.name === "balatoni-koltsegvetes.csv" ? FL.FILES.budget : null;
			var body = it.kind === "image" ? "image" : base ? "csv" : it.kind === "file" && /^(md|txt)$/.test(it.ext) ? "text" : "other";
			var f = { id: "i" + it.id, name: it.name, type: it.ext || it.kind, facts: facts, when: verbPhrase(it), projects: it.project ? [it.project] : [], body: body, rows: base && base.rows, src: it.src,
				text: body === "text" ? [["h", it.name.replace(/\.(md|txt)$/, "")], ["p", "Revenue grew 14% on the quarter. Enterprise carried most of it, and self-serve grew for the third time in a row."], ["ul", ["Two renewals still to close", "Holiday campaign starts in December"]]] : null,
				versions: [{ n: 2, when: "today, 09:12", what: it.verb === "made" ? "changed by Alfy" : "uploaded again" }, { n: 1, when: whenLabel(it.t) + ", 10:00", what: it.verb === "made" ? "made by Alfy" : "first upload" }], _item: it };
			it._f = f; return f;
		}
		var panel = new FL.FilePanel(app, p + "-p", {
			from: "kb",
			onChange: function (f) { f._item.name = f.name; f._item.project = f.projects[0] || null; renderResults(); },
			onDelete: function (f) { S.removed = { item: f._item, index: S.items.indexOf(f._item) }; S.items = S.items.filter(function (x) { return x !== f._item; }); renderResults(); },
			onRestore: function (f) { if (S.removed) { S.items.splice(S.removed.index, 0, S.removed.item); S.removed = null; renderResults(); } }
		});

		/* ---- the list */
		function visible() {
			var q = S.q.trim().toLowerCase(), ks = Object.keys(S.kinds).filter(function (k) { return S.kinds[k]; });
			var list = S.items.filter(function (it) {
				if (ks.length && ks.indexOf(it.kind) < 0) return false;
				if (S.onlyProj && !it.project) return false;
				if (q && (it.name + " " + kindLabel(it) + " " + (it.project || "")).toLowerCase().indexOf(q) < 0) return false;
				return true;
			});
			var dir = S.sortDir === "asc" ? 1 : -1, k = S.sortKey;
			list.sort(function (a, b) {
				var r = k === "name" ? a.name.localeCompare(b.name) : k === "size" ? (a.bytes || 0) - (b.bytes || 0) : k === "kind" ? kindLabel(a).localeCompare(kindLabel(b)) : a.t - b.t;
				return r * dir || a.id - b.id;
			});
			return list;
		}
		function lead(it) {
			if (it.phase) return '<span class="list-lead"><span class="spinner" role="status" aria-label="Working">' + ic("loader", 18, 2) + "</span></span>";
			return it.thumb ? FL.imgTag("list-thumb", it.thumb, "") : '<span class="list-lead">' + ic(iconFor(it), 18, 1.75) + "</span>";
		}
		function moreBtn(it) { return '<button type="button" class="btn-icon-bare" data-menu="' + p + (it.kind === "file" ? "-mfile" : "-mother") + '" data-dm="more" data-id="' + it.id + '" aria-haspopup="menu" aria-expanded="false" aria-label="More for ' + esc(it.name) + '">' + ic("ellipsis", 18, 2) + "</button>"; }
		function rowHTML(it) {
			var on = !!S.sel[it.id];
			return '<div class="list-row' + (S.select ? " list-row--pick" : "") + (on ? " is-selected" : "") + '" data-id="' + it.id + '">' +
				(S.select ? '<label class="list-check"><input type="checkbox" class="checkbox" data-sel="' + it.id + '" aria-label="Select ' + esc(it.name) + '"' + (on ? " checked" : "") + "></label>" : "") +
				'<button type="button" class="list-main" data-dm="row" data-id="' + it.id + '">' + lead(it) + '<span class="list-text"><span class="list-title clamp">' + esc(it.name) + '</span><span class="list-meta">' + esc(metaText(it)) + '</span></span></button><div class="list-trail">' + (it.phase ? "" : moreBtn(it)) + "</div></div>";
		}
		function tableHTML(list) {
			var cols = [["name", "Name"], ["kind", "Kind"], ["t", "Changed"], ["size", "Size"]];
			var widths = (S.select ? ["52px"] : []).concat(["", "130px", "150px", "90px", "64px"]);
			var colgroup = "<colgroup>" + widths.map(function (w) { return w ? '<col style="--w: ' + w + '">' : "<col>"; }).join("") + "</colgroup>";
			var head = (S.select ? '<th><span class="sr-only">Select</span></th>' : "") + cols.map(function (c) {
				var on = S.sortKey === c[0], ar = on ? (S.sortDir === "asc" ? "arrow-up" : "arrow-down") : "arrow-up-down";
				return '<th scope="col"' + (c[0] === "size" ? ' class="table-num"' : "") + ' aria-sort="' + (on ? (S.sortDir === "asc" ? "ascending" : "descending") : "none") + '"><button type="button" class="table-sort" data-dm="sort" data-key="' + c[0] + '">' + c[1] + ic(ar, 14, 2) + "</button></th>";
			}).join("") + '<th><span class="sr-only">Actions</span></th>';
			var rows = list.map(function (it) {
				var on = !!S.sel[it.id];
				return '<tr class="fl-trow' + (on ? " is-selected" : "") + '" data-id="' + it.id + '">' +
					(S.select ? '<td><label class="check"><input type="checkbox" class="checkbox" data-sel="' + it.id + '" aria-label="Select ' + esc(it.name) + '"' + (on ? " checked" : "") + "></label></td>" : "") +
					'<td><button type="button" class="fl-namecell" data-dm="row" data-id="' + it.id + '">' + (it.thumb ? FL.imgTag("list-thumb", it.thumb, "") : '<span class="tile">' + ic(iconFor(it), 18, 1.75) + "</span>") + '<span class="list-text"><span class="list-title clamp">' + esc(it.name) + "</span>" + (it.project ? '<span class="list-meta">in ' + esc(it.project) + "</span>" : "") + "</span></button></td>" +
					"<td>" + esc(kindLabel(it)) + '</td><td class="is-muted small">' + esc(whenLabel(it.t)) + '</td><td class="table-num is-muted small">' + (it.kind === "file" || it.kind === "image" ? sizeLabel(it.bytes) : "—") + "</td><td>" + (it.phase ? "" : moreBtn(it)) + "</td></tr>";
			}).join("");
			return '<div class="table-wrap table-wrap--framed"><table class="table table--fixed table--compact">' + colgroup + "<thead><tr>" + head + "</tr></thead><tbody>" + rows + "</tbody></table></div>";
		}
		function emptyHTML() {
			var ks = Object.keys(S.kinds).filter(function (k) { return S.kinds[k]; }), q = S.q.trim(), t, x, icn = "library", act = "";
			if (q) { t = "Nothing found"; x = "No files match “" + esc(q) + "”. Try another word."; icn = "search"; act = '<button type="button" class="btn-secondary btn-sm" data-dm="clear-search">Clear search</button>'; }
			else if (ks.length === 1 && !S.onlyProj) { t = EMPTY[ks[0]][0]; x = EMPTY[ks[0]][1]; icn = KIND_ICON[ks[0]] || "file-text"; act = '<button type="button" class="btn-secondary btn-sm" data-dm="clear">Show everything</button>'; }
			else { t = "Nothing matches"; x = "Try fewer filters."; act = '<button type="button" class="btn-secondary btn-sm" data-dm="clear">Clear filters</button>'; }
			return '<div class="empty"><span class="empty-icon">' + ic(icn, 20, 1.75) + '</span><p class="empty-title">' + t + '</p><p class="empty-text">' + x + '</p><div class="empty-actions">' + act + "</div></div>";
		}
		function renderResults() {
			var all = visible(), list = all.slice(0, S.shown), h = "";
			if (!all.length) h = emptyHTML();
			else if (S.view === "table" && !phone && !narrow) h = tableHTML(list);
			else if (groupOn() && S.sortKey === "t") {
				var groups = [], idx = {};
				list.forEach(function (it) { var g = groupOf(it.t); if (idx[g] === undefined) { idx[g] = groups.length; groups.push([g, []]); } groups[idx[g]][1].push(it); });
				h = groups.map(function (g) { return '<div class="fl-group"><div class="section-head section-head--inset"><span class="section-title">' + g[0] + '</span><span class="section-count">' + g[1].length + '</span></div><div class="list">' + g[1].map(rowHTML).join("") + "</div></div>"; }).join("");
			} else h = '<div class="list">' + list.map(rowHTML).join("") + "</div>";
			if (all.length > S.shown) h += '<div class="list-more"><button type="button" class="btn-ghost btn-sm" data-dm="show-more">Show more<span class="list-more-count">' + (all.length - S.shown) + " left</span></button></div>";
			results.innerHTML = h;
			renderChips(); renderCounts(); renderBulk();
		}
		function sortName() { return S.sortKey === "t" ? (S.sortDir === "desc" ? "newest" : "oldest") : S.sortKey; }
		function renderChips() {
			var h = "", n = 0;
			KINDS.forEach(function (k) { if (S.kinds[k[0]]) { n++; h += '<span class="chip chip--removable"><span class="chip-label">' + k[1] + '</span><button type="button" class="chip-remove" data-dm="rm-kind" data-kind="' + k[0] + '" aria-label="Remove ' + k[1] + ' filter">' + ic("x", 13, 2) + "</button></span>"; } });
			if (S.onlyProj) { n++; h += '<span class="chip chip--removable"><span class="chip-label">In a project</span><button type="button" class="chip-remove" data-dm="rm-proj" aria-label="Remove the project filter">' + ic("x", 13, 2) + "</button></span>"; }
			var sn = sortName();
			if (sn !== "newest") { n++; h += '<span class="chip chip--removable"><span class="chip-label">Sorted by ' + (sn === "oldest" ? "oldest first" : sn === "kind" ? "kind" : sn) + '</span><button type="button" class="chip-remove" data-dm="rm-sort" aria-label="Back to newest first">' + ic("x", 13, 2) + "</button></span>"; }
			if (n > 1) h += '<button type="button" class="btn-ghost btn-sm fl-clear" data-dm="clear">Clear all</button>';
			chips.innerHTML = h;
			var c = $("#" + p + "-fcount", app); c.hidden = !n; c.textContent = n;
		}
		function renderCounts() {
			$$("[data-count]", popEl).forEach(function (el) { var k = el.getAttribute("data-count"); el.textContent = S.items.filter(function (i) { return i.kind === k; }).length; });
			// the index's Documents count follows the library: uploads, deletes and Undo
			$("[data-count-documents]", app).textContent = S.items.length;
		}
		function renderBulk() {
			var n = Object.keys(S.sel).filter(function (k) { return S.sel[k]; }).length;
			bulk.hidden = !S.select; $("#" + p + "-bulkcount", app).textContent = n + " selected";
			$$("button", bulk).forEach(function (b) { if (b.getAttribute("data-dm") !== "select-off") b.disabled = n === 0; });
		}
		function syncPop() {
			$$("[data-kind]", popEl).forEach(function (c) { c.checked = !!S.kinds[c.getAttribute("data-kind")]; });
			$("[data-onlyproj]", popEl).checked = S.onlyProj;
			var sn = sortName(); $$("[data-sort]", popEl).forEach(function (r) { r.checked = r.getAttribute("data-sort") === sn; });
		}
		function reset() { S.shown = 10; renderResults(); }
		function selIds() { return Object.keys(S.sel).filter(function (k) { return S.sel[k]; }).map(Number); }
		function item(id) { return S.items.filter(function (x) { return x.id === +id; })[0]; }
		function enterSelect(id) { S.select = true; if (id) S.sel[id] = true; renderResults(); log("Select mode on"); }
		function exitSelect() { S.select = false; S.sel = {}; renderResults(); log("Select mode off"); }
		function doDownload(names) {
			var go = function () {
				if (failOn()) { toast({ type: "error", text: "Couldn't download " + (names.length === 1 ? "“" + names[0] + "”" : names.length + " files") + ". Check your connection and try again.", action: { label: "Retry", onClick: go }, duration: 8000 }); log("Download failed (simulated)"); }
				else { toast({ type: "info", text: "Downloading " + (names.length === 1 ? "“" + names[0] + "”" : names.length + " files"), duration: 2800 }); log("Download: " + names.join(", ")); }
			};
			go();
		}
		function removeItems(ids) {
			var go = function () {
				if (failOn()) { toast({ type: "error", text: "Couldn't delete " + (ids.length === 1 ? "that item" : "those items") + ". Check your connection and try again.", action: { label: "Retry", onClick: go }, duration: 8000 }); log("Delete failed (simulated)"); return; }
				var removed = S.items.map(function (x, i) { return [x, i]; }).filter(function (r) { return ids.indexOf(r[0].id) >= 0; });
				S.items = S.items.filter(function (x) { return ids.indexOf(x.id) < 0; });
				ids.forEach(function (i) { delete S.sel[i]; });
				renderResults();
				toast({ type: "success", text: ids.length === 1 ? "Deleted “" + removed[0][0].name + "”" : "Deleted " + ids.length + " items", action: { label: "Undo", onClick: function () { removed.forEach(function (r) { S.items.splice(r[1], 0, r[0]); }); renderResults(); toast({ type: "success", text: "Restored", duration: 2400 }); } }, duration: 8000 });
				log("Deleted " + ids.length + " item(s)");
			};
			go();
		}

		/* ---- events */
		input.addEventListener("input", function () { S.q = input.value; reset(); });
		popEl.addEventListener("change", function (e) {
			var t = e.target;
			if (t.hasAttribute("data-kind")) S.kinds[t.getAttribute("data-kind")] = t.checked;
			else if (t.hasAttribute("data-onlyproj")) S.onlyProj = t.checked;
			else if (t.hasAttribute("data-sort")) { var v = t.getAttribute("data-sort"); S.sortKey = v === "newest" || v === "oldest" ? "t" : v; S.sortDir = v === "newest" ? "desc" : v === "size" ? "desc" : "asc"; }
			reset();
		});
		results.addEventListener("change", function (e) {
			var id = e.target.getAttribute && e.target.getAttribute("data-sel"); if (!id) return;
			S.sel[id] = e.target.checked;
			var row = e.target.closest(".list-row, .fl-trow"); if (row) row.classList.toggle("is-selected", e.target.checked);
			renderBulk();
		});
		// a long press on a touch screen starts Select mode
		var press = null, suppress = false;
		results.addEventListener("pointerdown", function (e) {
			suppress = false;
			if (e.pointerType !== "touch") return; var row = e.target.closest('[data-dm="row"]'); if (!row || S.select) return;
			var x = e.clientX, y = e.clientY, id = row.getAttribute("data-id");
			press = { x: x, y: y, timer: setTimeout(function () { suppress = true; press = null; enterSelect(id); }, 520) };
		});
		results.addEventListener("pointermove", function (e) { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) { clearTimeout(press.timer); press = null; } });
		["pointerup", "pointercancel", "pointerleave"].forEach(function (n) { results.addEventListener(n, function () { if (press) { clearTimeout(press.timer); press = null; } }); });

		app.addEventListener("click", function (e) {
			var t = e.target.closest("[data-dm],[data-dv]"); if (!t || !app.contains(t)) return;
			if (t.hasAttribute("data-dv")) { S.view = t.getAttribute("data-dv"); S.shown = 10; renderResults(); log("View: " + S.view); return; }
			var a = t.getAttribute("data-dm"), id = t.getAttribute("data-id");
			if (a === "row") {
				if (suppress) { suppress = false; return; }
				if (S.select) { S.sel[id] = !S.sel[id]; renderResults(); return; }
				var it = item(id); if (it && !it.phase) panel.show(fileFor(it), "kb");
			} else if (a === "more") S.menuId = +id;
			else if (a === "open") { var o = item(S.menuId); if (o) panel.show(fileFor(o), "kb"); }
			else if (a === "download") { var d = item(S.menuId); if (d) doDownload([d.name]); }
			else if (a === "rename") { var r = item(S.menuId); $("#" + p + "-rename-in", app).value = r ? r.name : ""; }
			else if (a === "rename-save") {
				var rn = item(S.menuId), nv = $("#" + p + "-rename-in", app).value.trim(); if (!rn || !nv || nv === rn.name) return;
				var save = function () { if (failOn()) { toast({ type: "error", text: "Couldn't rename it. Check your connection and try again.", action: { label: "Retry", onClick: save }, duration: 8000 }); return; } rn.name = nv; if (rn._f) rn._f.name = nv; renderResults(); toast({ type: "success", text: "Renamed to “" + nv + "”", duration: 3000 }); log("Renamed to " + nv); };
				save();
			} else if (a === "read") { var rd = item(S.menuId); $("#" + p + "-read-text", app).textContent = rd ? FL.readText(fileFor(rd)) : ""; }
			else if (a === "reread") { var rr = item(S.menuId); if (rr) { toast({ type: "info", text: "Alfy is reading “" + rr.name + "” again…", duration: 1800 }); setTimeout(function () { toast({ type: "success", text: "Alfy read “" + rr.name + "” again", duration: 2600 }); }, 1500); log("Read again: " + rr.name); } }
			else if (a === "select") enterSelect(S.menuId);
			else if (a === "select-off") exitSelect();
			else if (a === "delete" || a === "bulk-del") {
				var ids = a === "delete" ? [S.menuId] : selIds(); S.pending = ids;
				var first = item(ids[0]);
				$("#" + p + "-confirm-t", app).textContent = ids.length > 1 ? "Delete " + ids.length + " items" : "Delete " + (first && first.kind === "file" ? "file" : first ? kindLabel(first).toLowerCase() : "item");
				$("#" + p + "-confirm-d", app).textContent = ids.length > 1 ? "Delete " + ids.length + " items? They will be removed from the Knowledge Base and from every project." : "Delete “" + (first ? first.name : "") + "”? It will be removed from the Knowledge Base and from every project.";
			} else if (a === "confirm-del") removeItems(S.pending || []);
			else if (a === "bulk-dl") doDownload(selIds().map(function (i) { return item(i).name; }));
			else if (a === "addproj" || a === "bulkadd") {
				var ids2 = a === "addproj" ? [S.menuId] : selIds(), pr = t.getAttribute("data-proj");
				ids2.forEach(function (i) { var x = item(i); if (x) { x.project = pr; if (x._f) x._f.projects = [pr]; } });
				renderResults(); toast({ type: "success", text: ids2.length === 1 ? "Added to " + pr : "Added " + ids2.length + " items to " + pr, duration: 3000 }); log("Added to " + pr);
			} else if (a === "show-more") { S.shown += 10; renderResults(); }
			else if (a === "sort") { var k = t.getAttribute("data-key"); if (S.sortKey === k) S.sortDir = S.sortDir === "asc" ? "desc" : "asc"; else { S.sortKey = k; S.sortDir = k === "t" || k === "size" ? "desc" : "asc"; } S.shown = 10; syncPop(); renderResults(); log("Sort: " + k + " " + S.sortDir); }
			else if (a === "rm-kind") { S.kinds[t.getAttribute("data-kind")] = false; syncPop(); reset(); }
			else if (a === "rm-proj") { S.onlyProj = false; syncPop(); reset(); }
			else if (a === "rm-sort") { S.sortKey = "t"; S.sortDir = "desc"; syncPop(); reset(); }
			else if (a === "clear") { S.kinds = {}; S.onlyProj = false; S.sortKey = "t"; S.sortDir = "desc"; S.q = ""; input.value = ""; syncPop(); reset(); log("Filters cleared"); }
			else if (a === "clear-search") { S.q = ""; input.value = ""; reset(); }
			else if (a === "upload") {
				var u = UPLOADS[S.uploads++ % UPLOADS.length], n = { id: S.nextId++, kind: "file", ext: u[1], name: u[0], bytes: u[2], t: NOW, verb: "uploaded", phase: "up" };
				S.items.unshift(n); renderResults(); log("Upload: " + n.name);
				setTimeout(function () { n.phase = "read"; renderResults(); }, 1300);
				setTimeout(function () { n.phase = null; renderResults(); toast({ type: "success", text: "Uploaded “" + n.name + "”", duration: 3000 }); }, 2600);
			}
		});
		document.addEventListener("change", function (e) { if (e.target && e.target.id === "dm-group") renderResults(); });
		syncPop(); renderResults();
	}

	var a = document.getElementById("dm-d"), b = document.getElementById("dm-m");
	if (a) mountDocs(a, "desktop");
	if (b) mountDocs(b, "phone");
})();
