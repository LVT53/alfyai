// The app's chrome for every frame of the chat page: the sidebar, the phone header, the menus and the
// frame wrappers. It writes the markup of the kit's partials (kit/README.md 7.1 to 7.3), one builder
// per partial, so a change to the kit's chrome is made here once. The lists come from demo-data.mjs.
import { CURRENT_CHAT, SIDEBAR } from "./demo-data.mjs";

export const ico = (n, s = 16, w = 2, cls = "") => `<i${cls ? ` class="${cls}"` : ""} data-icon="${n}" data-size="${s}" data-stroke="${w}"></i>`;

const LOGO = `<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/><line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/><line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>`;

/* ------------------------------------------------------------------ the sidebar (partials/sidebar.html) */
const moreBtn = (label, menuId) =>
	`<button type="button" class="btn-icon-bare btn-sm sb-more hover-show" data-menu="${menuId}" aria-haspopup="menu" aria-expanded="false" aria-label="${label}">${ico("ellipsis-vertical", 16, 2)}</button>`;

const chatRow = (chat, menuId) =>
	`<div class="sb-row hover-host${chat.current ? " is-current" : ""}"><button type="button" class="sb-main">${chat.incognito ? ico("venetian-mask", 14, 1.8) : ""}<span class="sb-text"><span class="sb-title">${chat.title}</span>${chat.sub ? `<span class="sb-sub">${chat.sub}</span>` : ""}</span></button>${moreBtn("Chat options", menuId)}</div>`;

const projectRow = (project, menuId) =>
	`<div class="sb-row sb-row--project hover-host"><button type="button" class="sb-main">${ico("chevron-right", 14, 2.4)}${ico("folder", 16, 1.9)}<span class="sb-text"><span class="sb-title">${project.title}</span></span>${project.count ? `<span class="sb-count">${project.count}</span>` : ""}</button><button type="button" class="btn-icon-bare btn-sm sb-more hover-show" aria-label="New chat in this project">${ico("message-square-plus", 16, 2)}</button>${moreBtn("Project options", menuId)}</div>`;

const sectionHead = (id, icon, label) =>
	`<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="${id}"><span class="sb-caret">${ico("chevron-down", 14, 2.4)}</span>${ico(icon, 12, 2.4)}<span class="sb-label">${label}</span></button>`;

/** The sidebar. In the phone's drawer the end button of its head closes the drawer, and the pair is full size. */
export function sidebar(p, { drawer = false } = {}) {
	const menu = `${p}row-menu`;
	const endButton = drawer
		? `<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>${ico("x", 18, 2)}</button>`
		: `<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar">${ico("chevron-left", 18, 2)}</button>`;
	const pair = drawer ? "btn-secondary" : "btn-secondary btn-sm";
	return `<aside class="sidebar" aria-label="Sidebar">
<div class="sidebar-head">${LOGO}<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version 2.3.0">v2.3.0</button><span class="grow"></span>${endButton}</div>
<div class="sidebar-actions"><button type="button" class="btn-secondary btn-block">${ico("message-square-plus", 18, 2, "icon--accent")}<span>New chat</span></button><button type="button" class="search-pill" aria-label="Search">${ico("search", 15, 2.1)}<span>Search</span><kbd class="kbd">⌘K</kbd></button><div class="sb-pair"><button type="button" class="${pair}">${ico("book-open", 16, 1.9)}<span>Knowledge Base</span></button><button type="button" class="${pair}">${ico("circle-question-mark", 16, 1.9)}<span>Guide</span></button></div></div>
<div class="sidebar-scroll">
${sectionHead(`${p}sb-pinned`, "pin", "Pinned")}
<div class="sb-group" id="${p}sb-pinned">${SIDEBAR.pinned.map((c) => chatRow(c, menu)).join("")}</div>
${sectionHead(`${p}sb-projects`, "folder", "Projects")}
<div class="sb-group" id="${p}sb-projects">${SIDEBAR.projects.map((pr) => projectRow(pr, menu)).join("")}<div class="sb-row sb-row--quiet sb-row--add"><button type="button" class="sb-main">${ico("folder-plus", 16, 1.9)}<span class="sb-text"><span class="sb-title">New project</span></span></button></div></div>
${sectionHead(`${p}sb-recent`, "clock", "Recent")}
<div class="sb-group" id="${p}sb-recent">${SIDEBAR.recent.map((c) => chatRow(c, menu)).join("")}<div class="sb-row sb-row--quiet"><button type="button" class="sb-main">${ico("chevron-down", 14, 2.2)}<span class="sb-text"><span class="sb-title">Show more</span></span><span class="sb-hidden-count">${SIDEBAR.hidden}</span></button></div></div>
</div>
<div class="sidebar-foot"><button type="button" class="profile-btn" data-menu="${p}account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu"><span class="avatar">A</span><span class="profile-text"><span class="profile-name">Anna Kovács</span><span class="profile-mail">anna.kovacs@example.com</span></span></button><button type="button" class="btn-icon-bare" aria-label="Settings">${ico("settings", 18, 2)}</button></div>
</aside>`;
}

/* ------------------------------------------------------------------ the phone header (partials/phone-header.html) */
/** In a chat the title is a button: the project above it, the chat below, a menu behind it.
    On any other page it is the mark and the page's name. */
export function phoneHeader(p, page) {
	const center = page
		? `<div class="ph-center">${LOGO}<span class="ph-title">${page}</span></div>`
		: `<div class="ph-center"><button type="button" class="ph-titlebtn" data-menu="${p}row-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options"><span class="ph-proj">${CURRENT_CHAT.project}</span><span class="ph-t"><span class="ph-t-text">${CURRENT_CHAT.title}</span>${ico("chevron-down", 14, 2.2, "ph-chevron")}</span></button></div>`;
	return `<header class="phone-header"><div class="ph-left"><button type="button" class="btn-icon-bare" data-open="${p}drawer" aria-label="Open the menu">${ico("menu", 24, 2)}</button></div>${center}<div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat">${ico("venetian-mask", 20, 1.8)}</button></div></header>`;
}

/* ------------------------------------------------------------------ menus and confirms (partials/row-menu.html, account-menu.html, logout-confirm.html, confirm-delete.html) */
const confirmLayer = (id, title, text, actions) =>
	`<div class="layer" id="${id}" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${id}-t" aria-describedby="${id}-d" tabindex="-1"><h2 class="dialog-title" id="${id}-t">${title}</h2><p class="dialog-desc" id="${id}-d">${text}</p><div class="dialog-actions">${actions}</div></div></div></div>`;

/** One menu row: an icon, a label, and whatever sits at its end (a chevron, a check). `attrs` is a ready attribute string. */
const menuRow = (icon, label, { size = 16, stroke = 2, role = "menuitem", cls = "", attrs = "", end = "" } = {}) =>
	`<button type="button" class="menu-item${cls ? ` ${cls}` : ""}" role="${role}"${attrs}>${ico(icon, size, stroke)}<span class="menu-text">${label}</span>${end}</button>`;
const menuSep = `<div class="menu-sep" role="separator"></div>`;
const cancelButton = `<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>`;

/** The chat row's menu (Move to project opens the second one) and the delete confirm. */
const rowMenus = (p) => `<div class="menu menu--sheet" id="${p}row-menu" role="menu" aria-label="Chat options" hidden>
${menuRow("pin-off", "Unpin from sidebar")}
${menuRow("pencil", "Rename", { attrs: ' data-action="rename"' })}
${menuRow("folder", "Move to project", { attrs: ` data-submenu="${p}move-menu" aria-haspopup="menu"`, end: ico("chevron-right", 15, 2, "menu-chevron") })}
${menuRow("square-check", "Select")}
${menuSep}
${menuRow("trash-2", "Delete", { cls: "menu-item--danger", attrs: ` data-open="${p}confirm-delete"` })}
</div>
<div class="menu menu--sheet" id="${p}move-menu" role="menu" aria-label="Move to project" hidden>
${[["Balatoni nyaralás", false], ["Q3 Revenue Program", true], ["Lakásfelújítás", false]].map(([name, on]) => menuRow("folder", name, { role: "menuitemradio", attrs: ` aria-checked="${on}"`, end: ico("check", 15, 2.2, "menu-check") })).join("\n")}
${menuSep}
${menuRow("folder-plus", "New project")}
</div>
${confirmLayer(
	`${p}confirm-delete`,
	"Delete chat",
	"Delete “Heti menü és bevásárlólista”? This cannot be undone.",
	`${cancelButton}<button type="button" class="btn-danger" data-close data-toast="Chat deleted" data-toast-action="Undo" data-toast-type="success">Delete</button>`,
)}`;

/** The profile row's menu (a sheet on a phone) and the Log out confirm it opens. */
const accountMenus = (p) => `<div class="menu menu--sheet menu--up" id="${p}account-menu" role="menu" aria-label="Account menu" hidden>
<div class="menu-label">anna.kovacs@example.com</div>
${menuRow("settings", "Settings", { size: 18, stroke: 2.1 })}
${menuSep}
${menuRow("log-out", "Log out", { size: 18, stroke: 2.1, cls: "menu-item--danger", attrs: ` data-open="${p}logout-confirm" aria-haspopup="dialog"` })}
</div>
${confirmLayer(
	`${p}logout-confirm`,
	"Log out",
	"You will need to sign in again to use Alfy.",
	`${cancelButton}<button type="button" class="btn-primary" data-close data-toast="Logged out" data-toast-type="success">Log out</button>`,
)}`;

/* ------------------------------------------------------------------ the frames */
/** A desktop frame: the sidebar, then the main column. `attrs` go on .app (hooks for page.js). */
export const deskApp = (p, main, extra = "", attrs = "") =>
	`<div class="app"${attrs ? " " + attrs : ""}>${sidebar(p)}<div class="main">${main}</div>${rowMenus(p)}${accountMenus(p)}${extra}</div>`;

/** A phone frame: the header, then the main column; the sidebar is in the drawer. `page` names a page that is not a chat. */
export const phoneApp = (p, main, { page = "", extra = "", attrs = "" } = {}) =>
	`<div class="app app--col"${attrs ? " " + attrs : ""}>${phoneHeader(p, page)}<div class="main">${main}</div>${rowMenus(p)}${accountMenus(p)}${extra}<div class="layer layer--drawer" id="${p}drawer" hidden>${sidebar(p, { drawer: true })}</div></div>`;

/** The chat header line on desktop. */
export const topbar = `<div class="main-top"><span>${CURRENT_CHAT.project}</span><span>/</span><strong>${CURRENT_CHAT.title}</strong></div>`;
