/* The Home page: the app chrome around Home (context only; copied from the composer page's chrome, which builds the kit's
   partials the same way). The markup is the kit's partials, built once per frame by these functions so the ids stay unique:
   README 7.1 the sidebar, 7.2 the phone header, the drawer, the account menu and the log-out confirm,
   7.3 the row menu and its delete confirm. `p` is the frame's id prefix, for example "d1-". */
(function () {
	"use strict";

	const icon = (name, size, stroke, cls) => `<i${cls ? ` class="${cls}"` : ""} data-icon="${name}" data-size="${size}" data-stroke="${stroke}"></i>`;

	const LOGO = `<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>`;

	/* The demo account's chats and projects (the same ones on every page). */
	const PINNED = [{ title: "Heti menü és bevásárlólista" }, { title: "Q3 Revenue Deep-Dive", sub: "Q3 Revenue Program", current: true }];
	const PROJECTS = [{ title: "Balatoni nyaralás", count: 4 }, { title: "Lakásfelújítás", count: 1 }, { title: "Q3 Revenue Program" }];
	const RECENT = [
		{ title: "Surprise gift ideas", incognito: true },
		{ title: "Explain gradient descent simply" },
		{ title: "Regex for Hungarian phone numbers" },
		{ title: "A mosógép hibakódja" },
		{ title: "Sourdough starter troubleshooting" },
		{ title: "Birthday party checklist" },
		{ title: "Energy bill comparison" },
		{ title: "Kids' book recommendations" },
	];

	const moreButton = (p, label, glyph) =>
		`<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" ${glyph ? "" : `data-menu="${p}row-menu" aria-haspopup="menu" aria-expanded="false" `}aria-label="${label}">${icon(glyph || "ellipsis-vertical", 16, 2)}</button>`;

	const chatRow = (p, row, current) =>
		`<div class="sb-row hover-host${row.current && current ? " is-current" : ""}"><button type="button" class="sb-main">${row.incognito ? icon("venetian-mask", 14, 1.8) : ""}<span class="sb-text"><span class="sb-title">${row.title}</span>${row.sub ? `<span class="sb-sub">${row.sub}</span>` : ""}</span></button>${moreButton(p, "Chat options")}</div>`;

	const projectRow = (p, row) =>
		`<div class="sb-row sb-row--project hover-host"><button type="button" class="sb-main">${icon("chevron-right", 14, 2.4)}${icon("folder", 16, 1.9)}<span class="sb-text"><span class="sb-title">${row.title}</span></span>${row.count ? `<span class="sb-count">${row.count}</span>` : ""}</button>${moreButton(p, "New chat in this project", "message-square-plus")}${moreButton(p, "Project options")}</div>`;

	const sectionHead = (p, id, glyph, label) =>
		`<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="${p}${id}"><span class="sb-caret">${icon("chevron-down", 14, 2.4)}</span>${icon(glyph, 12, 2.4)}<span class="sb-label">${label}</span></button>`;

	const quietRow = (cls, glyph, size, stroke, label, extra) =>
		`<div class="sb-row sb-row--quiet${cls}"><button type="button" class="sb-main">${icon(glyph, size, stroke)}<span class="sb-text"><span class="sb-title">${label}</span></span>${extra || ""}</button></div>`;

	/* The sidebar. o.drawer builds the phone drawer's copy (an x that closes it, regular pair buttons);
	   o.current marks the open chat. */
	function sidebar(p, o) {
		const drawer = Boolean(o && o.drawer);
		const current = Boolean(o && o.current);
		const fresh = Boolean(o && o.fresh);
		const end = drawer
			? `<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>${icon("x", 18, 2)}</button>`
			: `<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar">${icon("chevron-left", 18, 2)}</button>`;
		const pair = drawer ? "btn-secondary" : "btn-secondary btn-sm";
		return `<aside class="sidebar" aria-label="Sidebar">
	<div class="sidebar-head">${LOGO}<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version 2.3.0">v2.3.0</button><span class="grow"></span>${end}</div>
	<div class="sidebar-actions">
		<button type="button" class="btn-secondary btn-block">${icon("message-square-plus", 18, 2, "icon--accent")}<span>New chat</span></button>
		<button type="button" class="search-pill" aria-label="Search">${icon("search", 15, 2.1)}<span>Search</span><kbd class="kbd">⌘K</kbd></button>
		<div class="sb-pair"><button type="button" class="${pair}">${icon("book-open", 16, 1.9)}<span>Knowledge Base</span></button><button type="button" class="${pair}">${icon("circle-question-mark", 16, 1.9)}<span>Guide</span></button></div>
	</div>
	<div class="sidebar-scroll">${
		fresh
			? `
		${sectionHead(p, "sb-projects", "folder", "Projects")}
		<div class="sb-group" id="${p}sb-projects"><p class="sb-empty">No projects yet</p>${quietRow(" sb-row--add", "folder-plus", 16, 1.9, "New project")}</div>
		${sectionHead(p, "sb-recent", "clock", "Recent")}
		<div class="sb-group" id="${p}sb-recent"><p class="sb-empty">No chats yet</p></div>`
			: `
		${sectionHead(p, "sb-pinned", "pin", "Pinned")}
		<div class="sb-group" id="${p}sb-pinned">${PINNED.map((row) => chatRow(p, row, current)).join("")}</div>
		${sectionHead(p, "sb-projects", "folder", "Projects")}
		<div class="sb-group" id="${p}sb-projects">${PROJECTS.map((row) => projectRow(p, row)).join("")}${quietRow(" sb-row--add", "folder-plus", 16, 1.9, "New project")}</div>
		${sectionHead(p, "sb-recent", "clock", "Recent")}
		<div class="sb-group" id="${p}sb-recent">${RECENT.map((row) => chatRow(p, row, current)).join("")}${quietRow("", "chevron-down", 14, 2.2, "Show more", '<span class="sb-hidden-count">5</span>')}</div>`
	}
	</div>
	<div class="sidebar-foot">
		<button type="button" class="profile-btn" data-menu="${p}account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu"><span class="avatar">A</span><span class="profile-text"><span class="profile-name">Anna Kovács</span><span class="profile-mail">anna.kovacs@example.com</span></span></button>
		<button type="button" class="btn-icon-bare" aria-label="Settings">${icon("settings", 18, 2)}</button>
	</div>
</aside>`;
	}

	/* The phone header: the menu button, then the chat's title (with its project above it) as a button that
	   opens the chat's menu, or the mark on Home and a project page, then the incognito button. */
	function phoneHeader(p, kind) {
		const centre =
			kind === "chat"
				? `<button type="button" class="ph-titlebtn" data-menu="${p}row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><span class="ph-proj">Q3 Revenue Program</span><span class="ph-t"><span class="ph-t-text">Q3 Revenue Deep-Dive</span>${icon("chevron-down", 14, 2.2, "ph-chevron")}</span></button>`
				: LOGO;
		return `<header class="phone-header">
	<div class="ph-left"><button type="button" class="btn-icon-bare" data-open="${p}drawer" aria-label="Open the menu">${icon("menu", 24, 2)}</button></div>
	<div class="ph-center">${centre}</div>
	<div class="ph-right"><button type="button" class="btn-icon-bare" data-hm-act="incognito" aria-pressed="false" aria-label="Start an incognito chat">${icon("venetian-mask", 20, 1.8)}</button></div>
</header>`;
	}

	const menuRow = (glyph, label, attrs, extra) =>
		`<button type="button" class="menu-item" role="menuitem"${attrs || ""}>${icon(glyph, 16, 2)}<span class="menu-text">${label}</span>${extra || ""}</button>`;
	const radioRow = (label, checked) =>
		`<button type="button" class="menu-item" role="menuitemradio" aria-checked="${checked}">${icon("folder", 16, 2)}<span class="menu-text">${label}</span>${icon("check", 15, 2.2, "menu-check")}</button>`;

	/* The menus and layers that belong to the chrome, to be appended at the end of the frame. */
	function menus(p, o) {
		const drawer = o && o.drawer ? `<div class="layer layer--drawer" id="${p}drawer" hidden>${sidebar(p, { drawer: true, current: o.current, fresh: o.fresh })}</div>` : "";
		return `<div class="menu menu--sheet menu--up" id="${p}account-menu" role="menu" aria-label="Account menu" hidden>
	<div class="menu-label">anna.kovacs@example.com</div>
	<button type="button" class="menu-item" role="menuitem">${icon("settings", 18, 2.1)}<span class="menu-text">Settings</span></button>
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${p}logout-confirm" aria-haspopup="dialog">${icon("log-out", 18, 2.1)}<span class="menu-text">Log out</span></button>
</div>
<div class="layer" id="${p}logout-confirm" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
	<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}logout-confirm-t" aria-describedby="${p}logout-confirm-d" tabindex="-1">
		<h2 class="dialog-title" id="${p}logout-confirm-t">Log out</h2>
		<p class="dialog-desc" id="${p}logout-confirm-d">You will need to sign in again to use Alfy.</p>
		<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button></div>
	</div>
</div></div>
<div class="menu menu--sheet" id="${p}row-menu" role="menu" aria-label="Chat options" hidden>
	${menuRow("pin-off", "Unpin from sidebar")}
	${menuRow("pencil", "Rename")}
	${menuRow("folder", "Move to project", ` data-submenu="${p}move-menu" aria-haspopup="menu"`, icon("chevron-right", 15, 2, "menu-chevron"))}
	${menuRow("square-check", "Select")}
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${p}confirm-delete">${icon("trash-2", 16, 2)}<span class="menu-text">Delete</span></button>
</div>
<div class="menu menu--sheet" id="${p}move-menu" role="menu" aria-label="Move to project" hidden>
	${radioRow("Balatoni nyaralás", false)}${radioRow("Q3 Revenue Program", true)}${radioRow("Lakásfelújítás", false)}
	<div class="menu-sep" role="separator"></div>
	${menuRow("folder-plus", "New project")}
</div>
<div class="layer" id="${p}confirm-delete" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
	<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}confirm-delete-t" aria-describedby="${p}confirm-delete-d" tabindex="-1">
		<h2 class="dialog-title" id="${p}confirm-delete-t">Delete chat</h2>
		<p class="dialog-desc" id="${p}confirm-delete-d">Delete “Heti menü és bevásárlólista”? This cannot be undone.</p>
		<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-danger" data-close data-toast="Chat deleted" data-toast-action="Undo" data-toast-type="success">Delete</button></div>
	</div>
</div></div>${drawer}`;
	}

	window.HOME_CHROME = { sidebar, phoneHeader, menus };
})();
