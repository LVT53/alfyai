/* App chrome for the "prefs" mockup. It is not part of the page: it is the kit's sidebar, phone header, drawer,
   account menu and Log out confirm (kit README 7.1 and 7.2), built by one function each so no frame is a paste.

   Its buttons only log (data-act="chrome", handled in prefs.js) apart from what the kit gives them for free:
   a section folds, the profile row opens the account menu, Log out opens its confirm and the phone's menu
   button opens the drawer. The profile row and the menu follow the name, email and initial typed in the
   Account section (data-bind, see prefs.js). */
window.PREFS_CHROME = (function () {
	"use strict";

	const ic = (name, size = 16, stroke = 2, cls = "") => `<i data-icon="${name}" data-size="${size}" data-stroke="${stroke}"${cls ? ` class="${cls}"` : ""}></i>`;
	const LOGO = `<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>`;
	const RECENT = ["Explain gradient descent simply", "Regex for Hungarian phone numbers", "A mosógép hibakódja", "Sourdough starter troubleshooting", "Birthday party checklist", "Energy bill comparison", "Kids' book recommendations"];
	const chrome = ' data-act="chrome"';

	// the sidebar (7.1). `ctx` is the frame's id prefix; `drawer` is the phone's copy: closed by an x, regular-size pair buttons
	function sidebar(ctx, who, drawer) {
		const gid = drawer ? ctx + "-dr" : ctx; // the drawer is a second sidebar in the same frame, so its group ids differ
		const more = (label) => `<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="${label}"${chrome}>${ic("ellipsis-vertical", 16, 2)}</button>`;
		const chat = (title, o = {}) => `<div class="sb-row hover-host"><button type="button" class="sb-main"${chrome}>${o.icon ? ic(o.icon, 14, 1.8) : ""}<span class="sb-text"><span class="sb-title">${title}</span>${o.sub ? `<span class="sb-sub">${o.sub}</span>` : ""}</span></button>${more("Chat options")}</div>`;
		const project = (title, count) => `<div class="sb-row sb-row--project hover-host"><button type="button" class="sb-main"${chrome}>${ic("chevron-right", 14, 2.4)}${ic("folder", 16, 1.9)}<span class="sb-text"><span class="sb-title">${title}</span></span>${count ? `<span class="sb-count">${count}</span>` : ""}</button><button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="New chat in this project"${chrome}>${ic("message-square-plus", 16, 2)}</button>${more("Project options")}</div>`;
		const quiet = (icon, size, stroke, title, end, cls) => `<div class="sb-row sb-row--quiet${cls}"><button type="button" class="sb-main"${chrome}>${ic(icon, size, stroke)}<span class="sb-text"><span class="sb-title">${title}</span></span>${end}</button></div>`;
		const head = (id, icon, label) => `<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="${gid}-sb-${id}"><span class="sb-caret">${ic("chevron-down", 14, 2.4)}</span>${ic(icon, 12, 2.4)}<span class="sb-label">${label}</span></button>`;
		const pair = drawer ? "btn-secondary" : "btn-secondary btn-sm";
		const endButton = drawer
			? `<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>${ic("x", 18, 2)}</button>`
			: `<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar"${chrome}>${ic("chevron-left", 18, 2)}</button>`;
		return `<aside class="sidebar" aria-label="Sidebar">
			<div class="sidebar-head">${LOGO}<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version 2.3.0"${chrome}>v2.3.0</button><span class="grow"></span>${endButton}</div>
			<div class="sidebar-actions">
				<button type="button" class="btn-secondary btn-block"${chrome}>${ic("message-square-plus", 18, 2, "icon--accent")}<span>New chat</span></button>
				<button type="button" class="search-pill" aria-label="Search"${chrome}>${ic("search", 15, 2.1)}<span>Search</span><kbd class="kbd">⌘K</kbd></button>
				<div class="sb-pair"><button type="button" class="${pair}"${chrome}>${ic("book-open", 16, 1.9)}<span>Knowledge Base</span></button><button type="button" class="${pair}"${chrome}>${ic("circle-question-mark", 16, 1.9)}<span>Guide</span></button></div>
			</div>
			<div class="sidebar-scroll">
				${head("pinned", "pin", "Pinned")}<div class="sb-group" id="${gid}-sb-pinned">${chat("Heti menü és bevásárlólista")}${chat("Q3 Revenue Deep-Dive", { sub: "Q3 Revenue Program" })}</div>
				${head("projects", "folder", "Projects")}<div class="sb-group" id="${gid}-sb-projects">${project("Balatoni nyaralás", 4)}${project("Lakásfelújítás", 1)}${project("Q3 Revenue Program")}${quiet("folder-plus", 16, 1.9, "New project", "", " sb-row--add")}</div>
				${head("recent", "clock", "Recent")}<div class="sb-group" id="${gid}-sb-recent">${chat("Surprise gift ideas", { icon: "venetian-mask" })}${RECENT.map((t) => chat(t)).join("")}${quiet("chevron-down", 14, 2.2, "Show more", '<span class="sb-hidden-count">5</span>', "")}</div>
			</div>
			<div class="sidebar-foot"><button type="button" class="profile-btn" data-menu="${ctx}-account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu"><span class="avatar" data-bind="initial">${who.name.charAt(0)}</span><span class="profile-text"><span class="profile-name" data-bind="name">${who.name}</span><span class="profile-mail" data-bind="email">${who.email}</span></span></button><button type="button" class="btn-icon-bare" aria-label="Settings"${chrome}>${ic("settings", 18, 2)}</button></div>
		</aside>`;
	}

	// the phone header (7.2): the menu button opens the drawer; on a page that is not a chat the centre is the mark and the page's name
	const phoneHeader = (ctx, title) => `<header class="phone-header"><div class="ph-left"><button type="button" class="btn-icon-bare" data-open="${ctx}-drawer" aria-label="Open the menu">${ic("menu", 24, 2)}</button></div><div class="ph-center">${LOGO}<span class="ph-title">${title}</span></div><div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat"${chrome}>${ic("venetian-mask", 20, 1.8)}</button></div></header>`;
	// the drawer, the account menu (a sheet on a phone) and the Log out confirm it opens (7.2)
	const drawer = (ctx, who) => `<div class="layer layer--drawer" id="${ctx}-drawer" hidden>${sidebar(ctx, who, true)}</div>`;
	const accountMenu = (ctx, who) => `<div class="menu menu--sheet menu--up" id="${ctx}-account-menu" role="menu" aria-label="Account menu" hidden><div class="menu-label" data-bind="email">${who.email}</div><button type="button" class="menu-item" role="menuitem"${chrome}>${ic("settings", 18, 2.1)}<span class="menu-text">Settings</span></button><div class="menu-sep" role="separator"></div><button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${ctx}-logout-confirm" aria-haspopup="dialog">${ic("log-out", 18, 2.1)}<span class="menu-text">Log out</span></button></div>`;
	const logoutConfirm = (ctx) => `<div class="layer" id="${ctx}-logout-confirm" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${ctx}-logout-confirm-t" aria-describedby="${ctx}-logout-confirm-d" tabindex="-1"><h2 class="dialog-title" id="${ctx}-logout-confirm-t">Log out</h2><p class="dialog-desc" id="${ctx}-logout-confirm-d">You will need to sign in again to use Alfy.</p><div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button></div></div></div></div>`;

	return {
		// everything before the page column of one frame: the sidebar (desktop) or the header (phone)
		before: (ctx, dev, who, title) => (dev === "phone" ? phoneHeader(ctx, title) : sidebar(ctx, who, false)),
		// everything after it: the drawer (phone), the account menu and the Log out confirm
		after: (ctx, dev, who) => (dev === "phone" ? drawer(ctx, who) : "") + accountMenu(ctx, who) + logoutConfirm(ctx),
	};
})();
