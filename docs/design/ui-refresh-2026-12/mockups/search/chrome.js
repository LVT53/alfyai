/* The app around the Search palette, for the `search` mockup: Home with the kit's sidebar (desktop) or phone header
   and drawer (phone), plus the account menu and the Log out confirm (kit README 7.1, 7.2 and 7.5).
   Each piece is built by one function, so no frame holds a pasted copy. The window is only the backdrop the palette
   opens over: its buttons do nothing beyond what the kit gives them (a section folds, the profile row opens the
   account menu, the menu button opens the drawer), except Search, which palette.js wires. Icons are placeholders;
   palette.js upgrades them with kitIcons(). */
window.SEARCH_CHROME = (function () {
	"use strict";

	var VERSION = "2.3.0";
	var PERSON = { name: "Anna Kovács", email: "anna.kovacs@example.com", initial: "A" };
	var PINNED = [{ title: "Heti menü és bevásárlólista" }, { title: "Q3 Revenue Deep-Dive", sub: "Q3 Revenue Program" }];
	var PROJECTS = [{ title: "Balatoni nyaralás", count: 4 }, { title: "Lakásfelújítás", count: 1 }, { title: "Q3 Revenue Program" }];
	var RECENT = ["Explain gradient descent simply", "Regex for Hungarian phone numbers", "A mosógép hibakódja", "Sourdough starter troubleshooting", "Birthday party checklist", "Energy bill comparison", "Kids' book recommendations"];

	function ic(name, size, stroke, cls) {
		return '<i data-icon="' + name + '" data-size="' + size + '" data-stroke="' + stroke + '"' + (cls ? ' class="' + cls + '"' : "") + "></i>";
	}
	var LOGO = '<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>';

	/* ---------------------------------------------------------------- the sidebar (7.1)
	   p is the frame's id prefix. `drawer` is the phone's copy: an x closes it and its pair buttons are regular size.
	   `searchLayer` is the id the Search pill opens (the drawer's pill is wired by palette.js instead). */
	function sidebar(p, drawer, searchLayer) {
		function more(label) {
			return '<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="' + label + '">' + ic("ellipsis-vertical", 16, 2) + "</button>";
		}
		function chat(c) {
			var lead = c.icon ? ic(c.icon, 14, 1.8) : "";
			var sub = c.sub ? '<span class="sb-sub">' + c.sub + "</span>" : "";
			return '<div class="sb-row hover-host"><button type="button" class="sb-main">' + lead + '<span class="sb-text"><span class="sb-title">' + c.title + "</span>" + sub + "</span></button>" + more("Chat options") + "</div>";
		}
		function project(c) {
			var count = c.count ? '<span class="sb-count">' + c.count + "</span>" : "";
			return '<div class="sb-row sb-row--project hover-host"><button type="button" class="sb-main">' + ic("chevron-right", 14, 2.4) + ic("folder", 16, 1.9) + '<span class="sb-text"><span class="sb-title">' + c.title + "</span></span>" + count + "</button>" +
				'<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="New chat in this project">' + ic("message-square-plus", 16, 2) + "</button>" + more("Project options") + "</div>";
		}
		function quiet(icon, size, stroke, title, end, cls) {
			return '<div class="sb-row sb-row--quiet' + (cls || "") + '"><button type="button" class="sb-main">' + ic(icon, size, stroke) + '<span class="sb-text"><span class="sb-title">' + title + "</span></span>" + (end || "") + "</button></div>";
		}
		function section(id, icon, label, rows) {
			return '<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="' + p + "-sb-" + id + '"><span class="sb-caret">' + ic("chevron-down", 14, 2.4) + "</span>" + ic(icon, 12, 2.4) + '<span class="sb-label">' + label + '</span></button><div class="sb-group" id="' + p + "-sb-" + id + '">' + rows + "</div>";
		}
		var pair = drawer ? "btn-secondary" : "btn-secondary btn-sm";
		var end = drawer
			? '<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>' + ic("x", 18, 2) + "</button>"
			: '<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar">' + ic("chevron-left", 18, 2) + "</button>";
		return '<aside class="sidebar" aria-label="Sidebar">' +
			'<div class="sidebar-head">' + LOGO + '<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version ' + VERSION + '">v' + VERSION + '</button><span class="grow"></span>' + end + "</div>" +
			'<div class="sidebar-actions"><button type="button" class="btn-secondary btn-block">' + ic("message-square-plus", 18, 2, "icon--accent") + "<span>New chat</span></button>" +
			'<button type="button" class="search-pill" aria-label="Search"' + (searchLayer ? ' data-open="' + searchLayer + '"' : "") + ">" + ic("search", 15, 2.1) + '<span>Search</span><kbd class="kbd">⌘K</kbd></button>' +
			'<div class="sb-pair"><button type="button" class="' + pair + '">' + ic("book-open", 16, 1.9) + "<span>Knowledge Base</span></button>" +
			'<button type="button" class="' + pair + '">' + ic("circle-question-mark", 16, 1.9) + "<span>Guide</span></button></div></div>" +
			'<div class="sidebar-scroll">' +
			section("pinned", "pin", "Pinned", PINNED.map(chat).join("")) +
			section("projects", "folder", "Projects", PROJECTS.map(project).join("") + quiet("folder-plus", 16, 1.9, "New project", "", " sb-row--add")) +
			section("recent", "clock", "Recent", chat({ title: "Surprise gift ideas", icon: "venetian-mask" }) + RECENT.map(function (t) { return chat({ title: t }); }).join("") + quiet("chevron-down", 14, 2.2, "Show more", '<span class="sb-hidden-count">5</span>')) +
			"</div>" +
			'<div class="sidebar-foot"><button type="button" class="profile-btn" data-menu="' + p + '-account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu"><span class="avatar">' + PERSON.initial + '</span><span class="profile-text"><span class="profile-name">' + PERSON.name + '</span><span class="profile-mail">' + PERSON.email + "</span></span></button>" +
			'<button type="button" class="btn-icon-bare" aria-label="Settings">' + ic("settings", 18, 2) + "</button></div></aside>";
	}

	/* ---------------------------------------------------------------- the phone header (7.2): on Home the centre is the mark */
	function phoneHeader(p) {
		return '<header class="phone-header"><div class="ph-left"><button type="button" class="btn-icon-bare" data-open="' + p + '-drawer" aria-label="Open the menu">' + ic("menu", 24, 2) + "</button></div>" +
			'<div class="ph-center">' + LOGO + '</div><div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat">' + ic("venetian-mask", 20, 1.8) + "</button></div></header>";
	}
	function drawer(p) {
		return '<div class="layer layer--drawer" id="' + p + '-drawer" hidden>' + sidebar(p, true) + "</div>";
	}

	/* ---------------------------------------------------------------- the account menu and the Log out confirm (7.2) */
	function accountMenu(p) {
		return '<div class="menu menu--sheet menu--up" id="' + p + '-account-menu" role="menu" aria-label="Account menu" hidden><div class="menu-label">' + PERSON.email + "</div>" +
			'<button type="button" class="menu-item" role="menuitem">' + ic("settings", 18, 2.1) + '<span class="menu-text">Settings</span></button><div class="menu-sep" role="separator"></div>' +
			'<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="' + p + '-logout-confirm" aria-haspopup="dialog">' + ic("log-out", 18, 2.1) + '<span class="menu-text">Log out</span></button></div>';
	}
	function logoutConfirm(p) {
		return '<div class="layer" id="' + p + '-logout-confirm" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>' +
			'<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="' + p + '-logout-confirm-t" aria-describedby="' + p + '-logout-confirm-d" tabindex="-1">' +
			'<h2 class="dialog-title" id="' + p + '-logout-confirm-t">Log out</h2><p class="dialog-desc" id="' + p + '-logout-confirm-d">You will need to sign in again to use Alfy.</p>' +
			'<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button></div></div></div></div>';
	}

	/* ---------------------------------------------------------------- Home (7.5): the greeting and the composer */
	function home() {
		return '<div class="main"><div class="home-stage"><div class="home-column"><div class="home-band"><h1 class="greeting"><span class="greeting-full">Midweek, Anna. What’s moving?</span><span class="greeting-plain">Midweek. What’s moving?</span></h1></div>' +
			'<div class="composer-dock composer-dock--inline"><div class="composer"><textarea class="composer-input" rows="1" placeholder="Type a message..." aria-label="Message"></textarea><div class="composer-bar"><div class="composer-tools">' +
			'<button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu">' + ic("plus", 20, 2.2) + "</button>" +
			'<button type="button" class="composer-face" aria-label="Attach file">' + ic("paperclip", 18, 2.1) + "</button>" +
			'<button type="button" class="composer-face composer-face--muted" aria-label="Connections">' + ic("plug", 18, 2.1) + "</button>" +
			'<button type="button" class="composer-face composer-face--on" aria-pressed="true" aria-label="Thinking">' + ic("brain", 18, 2.1) + "</button></div>" +
			'<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled>' + ic("send", 18, 2) + "</button></div></div></div></div></div></div>";
	}

	return {
		// everything one frame holds besides the palette: the sidebar (desktop) or the header (phone), Home, then the layers.
		// p is the frame's id prefix ("d" or "m"); on desktop the sidebar's Search pill opens the layer p + "-pal".
		page: function (p, kind) {
			var phone = kind === "phone";
			return (phone ? phoneHeader(p) : sidebar(p, false, p + "-pal")) + home() + (phone ? drawer(p) : "") + accountMenu(p) + logoutConfirm(p);
		},
	};
})();
