/* AlfyAI mockup page "Navigation": the sidebar, the phone header and the project page.
 *
 * Every frame is drawn by script from one shared set of chats and projects (nav-data.js), so a
 * rename in one frame shows in the others. English only in this round.
 *
 * Contents
 *   1. helpers          5. the sidebar            9. menus and dialogs
 *   2. data access      6. the phone header      10. mounting and rendering
 *   3. state            7. home and chat pages   11. actions
 *   4. small pieces     8. the project page      12. events
 *
 * Markup is written as template literals, one element per line. Buttons and rows carry a
 * `data-act="name"`; the ACTIONS table in section 11 says what each name does.
 *
 * The chrome is the kit's (README 7.1 and 7.2): sidebarHtml, railHtml, renderHeader, accountMenuHtml and
 * logoutConfirmHtml draw the partials' markup with this page's chats and projects poured in. The project
 * page (section 8) arranges kit pieces only: list rows, inline edit, empty states, sheets.
 */
(function () {
	"use strict";

	/* ================================================================== 1. helpers */
	const $ = (selector, root) => (root || document).querySelector(selector);
	const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
	const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
	const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
	/* An icon placeholder; the kit turns every <i data-icon> into an SVG when upgradeIcons runs. */
	const icon = (name, size = 16, stroke = 2, cls) => `<i data-icon="${name}" data-size="${size}" data-stroke="${stroke}"${cls ? ` class="${cls}"` : ""}></i>`;
	const upgradeIcons = (root) => {
		if (typeof window.kitIcons === "function") window.kitIcons(root);
	};
	const log = (message) => {
		if (typeof window.kitLog === "function") window.kitLog(message);
	};
	const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

	const LOGO = `<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
		<path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/>
		<path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/>
		<line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/>
		<line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/>
		<line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/>
		<line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/>
		<line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/>
		<circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/>
	</svg>`;

	/* ================================================================== 2. data access */
	const DATA = window.NAV_DATA;
	const person = DATA.person;
	const projects = DATA.projects;
	const library = DATA.library;
	const kindIcons = DATA.kindIcons;
	const chats = DATA.chats;
	const projectPage = projects.find((project) => project.hasPage);

	/* Turns "hours ago" into the short time shown on a chat row: "14:30" today, "Yesterday", "Mon", "Oct 3". */
	const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
	function formatTime(hoursAgo) {
		const now = DATA.now;
		const then = new Date(now.getTime() - hoursAgo * 3600000);
		const daysAgo = Math.round((startOfDay(now) - startOfDay(then)) / 86400000);
		if (daysAgo === 0) return then.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
		if (daysAgo === 1) return "Yesterday";
		if (daysAgo <= 7) return then.toLocaleDateString("en", { weekday: "short" });
		return then.toLocaleDateString("en", { month: "short", day: "numeric" });
	}
	const byNewest = (a, b) => a.hoursAgo - b.hoursAgo;
	chats.forEach((chat) => {
		chat.time = formatTime(chat.hoursAgo);
	});
	chats.sort(byNewest);

	let createdChats = 0;
	function createChat(title, extra) {
		const chat = Object.assign({ id: `new${++createdChats}`, title, hoursAgo: 0.02, project: "", pinned: false, incognito: false }, extra);
		chat.time = formatTime(chat.hoursAgo);
		chats.push(chat);
		chats.sort(byNewest);
		return chat;
	}

	const chatById = (id) => chats.find((chat) => chat.id === id);
	const projectById = (id) => projects.find((project) => project.id === id);
	const projectName = (id) => (projectById(id) ? projectById(id).name : "");
	const liveProjects = () => projects.filter((project) => !project.deleted);
	const chatsOf = (projectId) => chats.filter((chat) => chat.project === projectId);
	const pinnedChats = () => chats.filter((chat) => chat.pinned);
	/* The sidebar's "Recent": chats that are neither pinned nor in a project, newest first. */
	const recentChats = () => chats.filter((chat) => !chat.project && !chat.pinned);
	const libraryFile = (id) => library.find((file) => file.id === id);
	const selectedIds = () => Object.keys(state.selected).filter((id) => state.selected[id]);
	const libraryPickedIds = () => Object.keys(state.librarySelected).filter((id) => state.librarySelected[id]);


	/* ================================================================== 3. state */
	const RECENT_FIRST = 7; // chats under Recent before anyone presses "Show more" (7 keeps the list and its button in a 900px-high sidebar)
	const RECENT_STEP = 20; // chats each press of "Show more" adds
	const PROJECT_CHATS_FIRST = 20; // chats on the project page before "Show all"

	const state = {
		simulateFailure: false, // the "Simulate a failure" switch
		recentShown: RECENT_FIRST,
		projectOpen: {}, // which projects are expanded in the sidebar
		edit: null, // an inline edit in progress: { kind, id, frame, where }
		selecting: false, // the sidebar's select mode
		selected: {},
		menuTarget: null, // the row, project or page the open menu belongs to
		confirm: null, // what the confirm dialog will do on "Delete"
		projectQuery: "",
		showAllProjectChats: false,
		libraryQuery: "",
		librarySelected: {},
		keepEditOnBlur: false, // true while a Save / Cancel press is in flight
		lastDeletedProject: null, // { project, chats, chatsDeleted } while the toast or the page still offers Undo
	};
	const frames = {}; // frame id -> frame (see mountFrame)
	const frameOf = (element) => {
		const root = element && element.closest ? element.closest("[data-frame]") : null;
		return root ? frames[root.getAttribute("data-frame")] : null;
	};

	const FAILURE_TEXT = {
		rename: "Couldn't rename the chat. Check your connection and try again.",
		delete: "Couldn't delete the chat. Check your connection and try again.",
		move: "Couldn't move the chat. Check your connection and try again.",
		pin: "Couldn't update the pin. Check your connection and try again.",
		newProject: "Couldn't create the project. Check your connection and try again.",
		renameProject: "Couldn't rename the project. Check your connection and try again.",
		deleteProject: "Couldn't delete the project. Check your connection and try again.",
		instructions: "Couldn't save the instructions. Check your connection and try again.",
		files: "Couldn't update the files. Check your connection and try again.",
	};
	function toast(frame, text, type, action) {
		window.kitToast({ text, type: type || "info", in: frame ? frame.app : undefined, action });
	}
	/* Runs a change. With "Simulate a failure" on it fails with a toast and Retry; Retry succeeds. */
	function attempt(frame, key, apply, done) {
		if (state.simulateFailure) {
			log(`Failed (simulated): ${key}`);
			window.kitToast({
				type: "error",
				text: FAILURE_TEXT[key],
				in: frame.app,
				action: {
					label: "Retry",
					onClick: () => {
						apply();
						renderAll();
						if (done) done();
					},
				},
			});
			renderAll();
			return false;
		}
		apply();
		renderAll();
		if (done) done();
		return true;
	}

	/* ================================================================== 4. small pieces */
	function menuItem(iconName, label, attributes, extraClass) {
		return `
			<button type="button" class="menu-item${extraClass ? ` ${extraClass}` : ""}" role="menuitem" ${attributes || ""}>
				${icon(iconName, 16, 2)}<span class="menu-text">${label}</span>
			</button>`;
	}

	function composerHtml(placeholder, inline) {
		return `
			<div class="composer-dock${inline ? " composer-dock--inline" : ""}">
				<div class="composer">
					<textarea class="composer-input" rows="1" placeholder="${esc(placeholder)}" aria-label="Message"></textarea>
					<div class="composer-bar">
						<div class="composer-tools">
							<button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu">${icon("plus", 20, 2.2)}</button>
							<button type="button" class="composer-face" aria-label="Attach file">${icon("paperclip", 18, 2.1)}</button>
							<button type="button" class="composer-face composer-face--muted" aria-label="Connections">${icon("plug", 18, 2.1)}</button>
							<button type="button" class="composer-face composer-face--on" aria-pressed="true" aria-label="Thinking">${icon("brain", 18, 2.1)}</button>
						</div>
						<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled>${icon("send", 18, 2)}</button>
					</div>
				</div>
			</div>`;
	}

	/* The parts of every inline edit (a sidebar row, the project title, the phone header): a name field, a Save
	 * button in the accent and a Cancel button. Enter saves and Escape cancels (section 12). */
	const editInputHtml = (className, value, label, placeholder) =>
		`<input class="${className}" type="text" value="${esc(value)}"${placeholder ? ` placeholder="${esc(placeholder)}"` : ""} aria-label="${esc(label)}" maxlength="80" autocomplete="off" spellcheck="false" data-edit-input>`;
	const editSaveHtml = (buttonClass, size) => `<button type="button" class="${buttonClass} is-on" data-act="edit-ok" aria-label="Save">${icon("check", size, 2.2)}</button>`;
	const editCancelHtml = (buttonClass, size) => `<button type="button" class="${buttonClass}" data-act="edit-cancel" aria-label="Cancel">${icon("x", size, 2)}</button>`;

	/* The row that renames a chat or a project and names a new project, in place: the kit's .inline-edit in a sidebar row. */
	function editRowHtml(frame, value, iconName, label, placeholder) {
		const buttonClass = frame.device === "phone" ? "btn-icon-bare" : "btn-icon-bare btn-sm";
		return `
			<div class="sb-row sb-row--edit" data-edit-row>
				${iconName ? icon(iconName, 16, 1.9, "sb-row-icon") : ""}
				<div class="inline-edit">
					${editInputHtml("input input-sm", value, label, placeholder)}
					${editSaveHtml(buttonClass, 16)}
					${editCancelHtml(buttonClass, 16)}
				</div>
			</div>`;
	}
	function isEditing(frame, kind, id, where) {
		const edit = state.edit;
		return Boolean(edit) && edit.kind === kind && edit.frame === frame.id && (id == null || edit.id === id) && (where == null || edit.where === where);
	}

	/* ================================================================== 5. the sidebar */
	function chatRow(frame, chat, options = {}) {
		if (isEditing(frame, "chat", chat.id, "sidebar")) return editRowHtml(frame, chat.title, null, "Chat name");
		const phone = frame.device === "phone";
		const current = frame.page === "chat" && frame.currentChatId === chat.id;
		const mask = chat.incognito ? icon("venetian-mask", 14, 1.8) : "";
		const subtitle = options.showProject && chat.project ? `<span class="sb-sub">${esc(projectName(chat.project))}</span>` : "";
		const checkbox = state.selecting
			? `<label class="sb-check"><input type="checkbox" class="checkbox" data-select="${chat.id}"${state.selected[chat.id] ? " checked" : ""} aria-label="Select ${esc(chat.title)}"></label>`
			: "";
		const dots = state.selecting
			? ""
			: `<button type="button" class="btn-icon-bare${phone ? "" : " btn-sm"} sb-more hover-show" data-menu="${frame.id}-row-menu"
								aria-haspopup="menu" aria-expanded="false" aria-label="Chat options">${icon("ellipsis-vertical", 16, 2)}</button>`;
		return `
			<div class="sb-row hover-host${current ? " is-current" : ""}${state.selecting ? " sb-row--sel" : ""}" data-chat="${chat.id}" data-where="sidebar">
				${checkbox}
				<button type="button" class="sb-main" data-act="open-chat" data-id="${chat.id}">${mask}<span class="sb-text"><span class="sb-title">${esc(chat.title)}</span>${subtitle}</span></button>
				${dots}
			</div>`;
	}

	function projectRow(frame, project) {
		if (isEditing(frame, "project", project.id)) return editRowHtml(frame, project.name, "folder", "Project name");
		const buttonClass = `btn-icon-bare${frame.device === "phone" ? "" : " btn-sm"}`;
		const kids = chatsOf(project.id);
		const open = Boolean(state.projectOpen[project.id]);
		const current = frame.page === "project" && frame.hasProject && project.id === projectPage.id;
		const children = open
			? `<div class="sb-kids">${kids.length ? kids.map((chat) => chatRow(frame, chat)).join("") : '<div class="sb-empty">No chats yet</div>'}</div>`
			: "";
		return `
			<div class="sb-row sb-row--project hover-host${current ? " is-current" : ""}" data-project="${project.id}">
				<button type="button" class="sb-main" data-act="toggle-project" data-id="${project.id}" aria-expanded="${open}">
					${icon(open ? "chevron-down" : "chevron-right", 14, 2.4)}${icon("folder", 16, 1.9)}
					<span class="sb-text"><span class="sb-title">${esc(project.name)}</span></span>
					${kids.length ? `<span class="sb-count">${window.kit.count(kids.length)}</span>` : ""}
				</button>
				<button type="button" class="${buttonClass} sb-more hover-show" data-act="new-chat-in-project" data-id="${project.id}"
					aria-label="New chat in this project">${icon("message-square-plus", 16, 2)}</button>
				<button type="button" class="${buttonClass} sb-more hover-show" data-menu="${frame.id}-project-menu"
					aria-haspopup="menu" aria-expanded="false" aria-label="Project options">${icon("ellipsis-vertical", 16, 2)}</button>
			</div>
			${children}`;
	}

	/* A section's heading is a disclosure button: the kit shows and hides the group it controls. Each frame keeps
	 * its own open sections (see mountFrame): Projects start collapsed in the phone drawer. */
	function sectionHead(frame, key, iconName, label) {
		return `
			<button type="button" class="sb-section-head" aria-expanded="${frame.sectionOpen[key]}" aria-controls="${frame.id}-group-${key}" data-section="${key}">
				<span class="sb-caret">${icon("chevron-down", 14, 2.4)}</span>${icon(iconName, 12, 2.4)}<span class="sb-label">${label}</span>
			</button>`;
	}
	const sectionGroup = (frame, key, html) => `<div class="sb-group" id="${frame.id}-group-${key}"${frame.sectionOpen[key] ? "" : " hidden"}>${html}</div>`;

	function pinnedSectionHtml(frame) {
		const pinned = pinnedChats();
		if (!pinned.length) return "";
		return sectionHead(frame, "pinned", "pin", "Pinned") + sectionGroup(frame, "pinned", pinned.map((chat) => chatRow(frame, chat, { showProject: true })).join(""));
	}

	function projectsSectionHtml(frame) {
		const rows = liveProjects().map((project) => projectRow(frame, project)).join("");
		const newProject = isEditing(frame, "newProject")
			? editRowHtml(frame, "", "folder-plus", "Project name", "Project name")
			: `<div class="sb-row sb-row--quiet sb-row--add">
					<button type="button" class="sb-main" data-act="new-project">${icon("folder-plus", 16, 1.9)}<span class="sb-text"><span class="sb-title">New project</span></span></button>
				</div>`;
		return sectionHead(frame, "projects", "folder", "Projects") + sectionGroup(frame, "projects", rows + newProject);
	}

	/* Recent: one plain list, no day labels. "Show more" sits at its foot, adds RECENT_STEP chats in place
	 * and goes away when the list has ended. The number is how many chats are still hidden. */
	function recentSectionHtml(frame) {
		const all = recentChats();
		const shown = all.slice(0, state.recentShown);
		const hidden = all.length - shown.length;
		let rows = shown.length ? shown.map((chat) => chatRow(frame, chat)).join("") : '<div class="sb-empty">No chats yet</div>';
		if (hidden > 0) {
			rows += `
				<div class="sb-row sb-row--quiet">
					<button type="button" class="sb-main" data-act="show-more">
						${icon("chevron-down", 14, 2.2)}<span class="sb-text"><span class="sb-title">Show more</span></span><span class="sb-hidden-count">${window.kit.count(hidden)}</span>
					</button>
				</div>`;
		}
		return sectionHead(frame, "recent", "clock", "Recent") + sectionGroup(frame, "recent", rows);
	}

	function sidebarHeadHtml(frame) {
		const endButton =
			frame.device === "phone"
				? `<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>${icon("x", 18, 2)}</button>`
				: `<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar" data-act="toggle-rail">${icon("chevron-left", 18, 2)}</button>`;
		return `
			<div class="sidebar-head">
				${LOGO}<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version 2.3.0">${person.version}</button>
				<span class="grow"></span>
				${endButton}
			</div>`;
	}

	/* New chat, Search, then Knowledge Base and Guide as two half-width buttons on one row, each with its icon.
	 * The pair is the kit's small button on desktop (half of the 300px sidebar is 133px) and the regular
	 * 44px button on a phone, where each half is 180px. */
	function sidebarActionsHtml(frame) {
		const pairButton = frame.device === "phone" ? "btn-secondary" : "btn-secondary btn-sm";
		return `
			<div class="sidebar-actions">
				<button type="button" class="btn-secondary btn-block" data-act="new-chat">${icon("message-square-plus", 18, 2, "icon--accent")}<span>New chat</span></button>
				<button type="button" class="search-pill" data-act="open-search" aria-label="Search">${icon("search", 15, 2.1)}<span>Search</span><kbd class="kbd">⌘K</kbd></button>
				<div class="sb-pair">
					<button type="button" class="${pairButton}" data-act="open-knowledge">${icon("book-open", 16, 1.9)}<span>Knowledge Base</span></button>
					<button type="button" class="${pairButton}" data-act="open-guide">${icon("circle-question-mark", 16, 1.9)}<span>Guide</span></button>
				</div>
			</div>`;
	}

	function selectionBarHtml() {
		if (!state.selecting) return "";
		const count = selectedIds().length;
		return `
			<div class="sb-selbar toolbar" role="toolbar" aria-label="Selected chats">
				<span class="toolbar-count">${count} selected</span>
				<button type="button" class="btn-danger btn-sm" data-act="delete-selected"${count ? "" : " disabled"}>${icon("trash-2", 14, 2)}Delete</button>
				<button type="button" class="btn-ghost btn-sm" data-act="done-selecting">Done</button>
			</div>`;
	}

	function sidebarFootHtml(frame) {
		return `
			<div class="sidebar-foot">
				<button type="button" class="profile-btn" data-menu="${frame.id}-account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu">
					<span class="avatar">${person.initial}</span>
					<span class="profile-text"><span class="profile-name">${esc(person.name)}</span><span class="profile-mail">${esc(person.email)}</span></span>
				</button>
				<button type="button" class="btn-icon-bare" data-act="open-settings" aria-label="Settings">${icon("settings", 18, 2)}</button>
			</div>`;
	}

	function sidebarHtml(frame) {
		return `
			<aside class="sidebar" aria-label="Sidebar">
				${sidebarHeadHtml(frame)}
				${sidebarActionsHtml(frame)}
				<div class="sidebar-scroll">
					${pinnedSectionHtml(frame)}
					${projectsSectionHtml(frame)}
					${recentSectionHtml(frame)}
				</div>
				${selectionBarHtml()}
				${sidebarFootHtml(frame)}
			</aside>`;
	}

	/* The collapsed desktop sidebar: the same order, as icons with tooltips. */
	function railHtml(frame) {
		/* `iconClass` goes on the icon, not on the button: .btn-icon sets its own colour, which wins over icon--accent. */
		const tip = (action, iconName, label, iconClass) => `
			<span class="tooltip tooltip--right">
				<button type="button" class="btn-icon" data-act="${action}" aria-label="${label}" aria-describedby="${frame.id}-tip-${action}">${icon(iconName, 18, 2, iconClass)}</button>
				<span class="tooltip-bubble" role="tooltip" id="${frame.id}-tip-${action}">${label}</span>
			</span>`;
		return `
			<nav class="sidebar sidebar--rail" aria-label="Sidebar">
				<div class="rail-head">${tip("toggle-rail", "chevron-right", "Expand sidebar")}</div>
				${tip("new-chat", "message-square-plus", "New chat", "icon--accent")}
				${tip("open-search", "search", "Search")}
				${tip("open-knowledge", "book-open", "Knowledge Base")}
				${tip("open-guide", "circle-question-mark", "Guide")}
				<span class="grow"></span>
				${tip("open-settings", "settings", "Settings")}
				<span class="tooltip tooltip--right">
					<button type="button" class="rail-avatar" data-menu="${frame.id}-account-menu" aria-haspopup="menu" aria-expanded="false"
						aria-label="Account menu" aria-describedby="${frame.id}-tip-account"><span class="avatar">${person.initial}</span></button>
					<span class="tooltip-bubble" role="tooltip" id="${frame.id}-tip-account">${esc(person.name)}</span>
				</span>
			</nav>`;
	}

	function renderSidebar(frame) {
		const scroller = $(".sidebar-scroll", frame.sidebarHost);
		const scrollTop = scroller ? scroller.scrollTop : 0;
		frame.sidebarHost.innerHTML = frame.device === "desktop" && frame.collapsed ? railHtml(frame) : sidebarHtml(frame);
		upgradeIcons(frame.sidebarHost);
		const scrollerAfter = $(".sidebar-scroll", frame.sidebarHost);
		if (scrollerAfter) scrollerAfter.scrollTop = scrollTop;
	}

	/* ================================================================== 6. the phone header */
	/* Menu button, the chat's title (with its project above it) as a button that opens the chat's menu,
	 * and the incognito button. There is no user button: the drawer's profile row has Settings and Log out. */
	function renderHeader(frame) {
		if (frame.device !== "phone") return;
		const header = frame.header;
		const chat = frame.page === "chat" ? chatById(frame.currentChatId) : null;
		if (chat && isEditing(frame, "header")) {
			/* Renaming in place: a plain field between Cancel and Save. */
			header.innerHTML = `
				<div class="ph-left">${editCancelHtml("btn-icon-bare", 22)}</div>
				<div class="ph-center">${editInputHtml("input", chat.title, "Chat name")}</div>
				<div class="ph-right">${editSaveHtml("btn-icon-bare", 22)}</div>`;
		} else {
			const center = chat
				? `<div class="ph-center">
						<button type="button" class="ph-titlebtn" data-menu="${frame.id}-chat-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chat options">
							${chat.project ? `<span class="ph-proj">${esc(projectName(chat.project))}</span>` : ""}
							<span class="ph-t"><span class="ph-t-text">${esc(chat.title)}</span>${icon("chevron-down", 14, 2.2, "ph-chevron")}</span>
						</button>
					</div>`
				: `<div class="ph-center">${LOGO}</div>`;
			header.innerHTML = `
				<div class="ph-left"><button type="button" class="btn-icon-bare" data-open="${frame.id}-drawer" aria-label="Open the menu">${icon("menu", 24, 2)}</button></div>
				${center}
				<div class="ph-right"><button type="button" class="btn-icon-bare" data-act="start-incognito" aria-label="Start an incognito chat">${icon("venetian-mask", 20, 1.8)}</button></div>`;
		}
		upgradeIcons(header);
	}

	/* ================================================================== 7. home and chat pages */
	function homeHtml() {
		return `
			<div class="home-stage">
				<div class="home-column">
					<div class="home-band"><h1 class="greeting"><span class="greeting-full">Midweek, Anna. What's moving?</span><span class="greeting-plain">Midweek. What's moving?</span></h1></div>
					${composerHtml("Type a message...", true)}
				</div>
			</div>`;
	}
	function threadHtml(chat) {
		if (chat.id === "c_dd") {
			return `
				<div class="msg"><div class="msg-assistant">
					<p>For Q4 we expect about $4.6M, with enterprise at roughly $3.1M. This is a forecast and depends on two renewals closing and on the holiday campaign for self-serve.</p>
					<p>The analytics add-on is attaching to about 40% of new deals, and we propose to keep investing in the mid-market sales motion.</p>
				</div></div>
				<div class="msg msg--user"><div class="msg-user">Make it two sentences shorter and keep the numbers.</div></div>
				<div class="msg"><div class="msg-assistant">
					<p>Done. I removed the line about the attached pack and merged the retention sentence into the first paragraph. The figures are unchanged, and the Q4 forecast is still marked as a forecast.</p>
				</div></div>`;
		}
		return `
			<div class="msg msg--user"><div class="msg-user">${esc(chat.title)}</div></div>
			<div class="msg"><div class="msg-assistant"><p>Here is a short first answer. Tell me what to change and I will adjust it.</p></div></div>`;
	}
	function chatPageHtml(frame) {
		const chat = chatById(frame.currentChatId);
		const breadcrumb =
			frame.device === "desktop"
				? `<div class="main-top">${chat.project ? `<span>${esc(projectName(chat.project))}</span><span>/</span>` : ""}<strong>${esc(chat.title)}</strong></div>`
				: "";
		return `${breadcrumb}<div class="thread"><div class="thread-inner">${threadHtml(chat)}</div></div>${composerHtml("Type a message...", false)}`;
	}

	/* ================================================================== 8. the project page */
	/* One column as wide as the chat column. From top to bottom:
	 *   title row (title, project options)  ·  meta line  ·  Instructions and Files buttons
	 *   composer  ·  Chats (search, one plain list, newest first, Show all)
	 */
	/* A file of the project in the Files sheet: a read-only list row with a remove button at its end. */
	function fileRowHtml(fileId) {
		const file = libraryFile(fileId);
		return `
			<div class="list-row" data-file="${fileId}">
				<div class="list-main list-main--static">
					<span class="list-lead">${icon(kindIcons[file.kind], 16, 1.75)}</span>
					<span class="list-text"><span class="list-title">${esc(file.name)}</span><span class="list-meta">${file.kind} · ${file.size}</span></span>
				</div>
				<div class="list-trail"><button type="button" class="btn-icon-bare is-danger" data-act="remove-file" data-id="${fileId}" aria-label="Remove ${esc(file.name)}">${icon("x", 16, 2)}</button></div>
			</div>`;
	}

	function projectChatRowHtml(chat) {
		return `
			<div class="list-row">
				<button type="button" class="list-main" data-act="open-chat" data-id="${chat.id}">
					<span class="list-text"><span class="list-title">${esc(chat.title)}</span></span><span class="list-time">${esc(chat.time)}</span>
				</button>
			</div>`;
	}
	/* One plain list, newest first: no date groups and no group labels. Each row keeps its own time. */
	function projectChatListHtml() {
		const all = chatsOf(projectPage.id);
		const query = state.projectQuery.trim().toLowerCase();
		const matches = query ? all.filter((chat) => chat.title.toLowerCase().includes(query)) : all;
		if (!matches.length) {
			return `
				<div class="empty empty--compact">
					<p class="empty-title">No chats match “${esc(state.projectQuery.trim())}”</p>
					<p class="empty-text">Try another word, or clear the search.</p>
					<div class="empty-actions"><button type="button" class="btn-secondary btn-sm" data-act="clear-project-search">Clear search</button></div>
				</div>`;
		}
		const shown = query || state.showAllProjectChats ? matches : matches.slice(0, PROJECT_CHATS_FIRST);
		const found = query ? `<p class="proj-found">${matches.length} of ${all.length} chats</p>` : "";
		const showAll =
			!query && matches.length > PROJECT_CHATS_FIRST
				? `<div class="list-more">
						<button type="button" class="btn-ghost btn-sm" data-act="toggle-all-project-chats">${state.showAllProjectChats ? "Show fewer" : `Show all ${matches.length}`}</button>
					</div>`
				: "";
		return `${found}<div class="list">${shown.map(projectChatRowHtml).join("")}</div>${showAll}`;
	}

	function projectTitleRowHtml(frame, project) {
		if (isEditing(frame, "projectTitle")) {
			return `
				<div class="inline-edit inline-edit--title">
					${editInputHtml("input", project.name, "Project name")}
					${editSaveHtml("btn-icon-bare", 18)}
					${editCancelHtml("btn-icon-bare", 18)}
				</div>`;
		}
		return `
			<h1 class="page-title clamp">${esc(project.name)}</h1>
			<span class="grow"></span>
			<button type="button" class="btn-icon-bare" data-menu="${frame.id}-page-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Project options">${icon("ellipsis", 18, 2)}</button>`;
	}

	/* Instructions and Files are two soft buttons under the title (half width each on a phone); each opens a sheet. */
	function projectButtonsHtml(frame, project) {
		const hasInstructions = project.instructions.trim() !== "";
		return `
			<div class="proj-buttons">
				<button type="button" class="btn-secondary" data-act="open-instructions" data-open="${frame.id}-instructions">
					Instructions <span class="muted">· ${hasInstructions ? "Set" : "Not set"}</span>
				</button>
				<button type="button" class="btn-secondary" data-act="open-files" data-open="${frame.id}-files">Files <span class="muted">· ${project.files.length}</span></button>
			</div>`;
	}


	function projectChatsHtml(project) {
		const search =
			chatsOf(project.id).length > 10
				? `
				<div class="list-tools proj-search">
					<div class="search">
						${icon("search", 16, 1.8)}
						<input type="search" placeholder="Search in this project" aria-label="Search in this project" value="${esc(state.projectQuery)}" data-project-query>
						<button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear">${icon("x", 14, 2)}</button>
					</div>
				</div>`
				: "";
		return `
			<section class="proj-chats" aria-label="Chats in this project">
				<h2 class="proj-chats-title">Chats</h2>
				${search}
				<div data-project-chats>${projectChatListHtml()}</div>
			</section>`;
	}

	/* What happened to a deleted project's chats, in words. */
	function deletedProjectNote(undo) {
		const count = undo ? undo.chats.length : 0;
		if (!count) return "It had no chats.";
		if (undo.chatsDeleted) return count === 1 ? "Its chat was deleted too." : `Its ${count} chats were deleted too.`;
		return count === 1 ? "Its chat moved to Recent." : `Its ${count} chats moved to Recent.`;
	}

	function projectPageHtml(frame) {
		const project = projectPage;
		if (project.deleted) {
			return `
				<div class="main-scroll"><div class="proj"><div class="page-shell">
					<div class="empty proj-gone">
						<span class="empty-icon">${icon("folder", 20, 1.75)}</span>
						<p class="empty-title">“${esc(project.name)}” was deleted</p>
						<p class="empty-text">${deletedProjectNote(state.lastDeletedProject)}</p>
						<div class="empty-actions"><button type="button" class="btn-secondary btn-sm" data-act="undo-delete-project">Undo</button></div>
					</div>
				</div></div></div>`;
		}
		const chatCount = chatsOf(project.id).length;
		return `
			<div class="main-scroll">
				<div class="proj"><div class="page-shell">
					<header class="proj-header">
						<div class="proj-titlerow">${projectTitleRowHtml(frame, project)}</div>
						<p class="proj-meta">${plural(chatCount, "chat", "chats")} · active 1 hour ago</p>
						${projectButtonsHtml(frame, project)}
					</header>
					<div class="proj-composer">${composerHtml(`Start a chat in ${project.name}…`, true)}</div>
					${projectChatsHtml(project)}
				</div></div>
			</div>`;
	}

	/* ---- the sheets that Instructions, Files and Add from library open ---- */
	function projectFilesListHtml() {
		return projectPage.files.length ? projectPage.files.map(fileRowHtml).join("") : '<p class="empty-line">No files yet. Add some from your library.</p>';
	}
	/* A row of the library picker: a row you tick (a label, so the whole row toggles). A file that is already in
	 * the project is a read-only row with its box ticked and disabled. */
	function libraryRowHtml(file) {
		const added = projectPage.files.includes(file.id);
		const picked = !added && Boolean(state.librarySelected[file.id]);
		/* "Already added" sits beside the kind on a phone and at the row's end on a wider sheet. */
		const addedPill = (where) => (added ? `<span class="pill pill--neutral ${where}">Already added</span>` : "");
		const content = `
			<span class="list-check"><input type="checkbox" class="checkbox" data-library="${file.id}"${added ? " checked disabled" : picked ? " checked" : ""} aria-label="${esc(file.name)}"></span>
			<span class="list-main${added ? " list-main--static" : ""}">
				<span class="list-lead">${icon(kindIcons[file.kind], 16, 1.75)}</span>
				<span class="list-text">
					<span class="list-title">${esc(file.name)}</span>
					<span class="row"><span class="list-meta">${file.kind} · ${file.size}</span>${addedPill("phone-only")}</span>
				</span>
				${addedPill("phone-hide")}
			</span>`;
		return added ? `<div class="list-row">${content}</div>` : `<label class="list-row list-row--pick${picked ? " is-selected" : ""}">${content}</label>`;
	}
	function libraryListHtml() {
		const query = state.libraryQuery.trim().toLowerCase();
		const files = library.filter((file) => !query || file.name.toLowerCase().includes(query));
		if (!files.length) return `<p class="empty-line">Nothing in your library matches “${esc(state.libraryQuery.trim())}”.</p>`;
		return files.map(libraryRowHtml).join("");
	}
	function syncLibraryButton(frame) {
		const count = libraryPickedIds().length;
		const button = $("[data-library-add]", frame.app);
		if (!button) return;
		button.disabled = !count;
		button.textContent = count ? `Add ${plural(count, "file", "files")}` : "Add files";
	}
	function renderDialogs(frame) {
		if (!frame.hasProject) return;
		const files = $("[data-files-list]", frame.app);
		if (files) {
			files.innerHTML = projectFilesListHtml();
			upgradeIcons(files);
		}
		const picker = $("[data-library-list]", frame.app);
		if (picker) {
			picker.innerHTML = libraryListHtml();
			upgradeIcons(picker);
		}
		syncLibraryButton(frame);
	}

	/* ================================================================== 9. menus and dialogs */
	function sheetHtml(id, title, description, body, footer, extraClass, width) {
		return `
			<div class="layer" id="${id}" hidden>
				<div class="layer-stage">
					<button type="button" class="scrim" aria-label="Close"></button>
					<div class="dialog dialog--sheet${extraClass ? ` ${extraClass}` : ""}" role="dialog" aria-modal="true" aria-labelledby="${id}-title" tabindex="-1"
						${width ? `style="--dialog-w:${width}"` : ""}>
						<button type="button" class="sheet-grabber" aria-label="Close"></button>
						<div class="dialog-main">
							<h2 class="dialog-title" id="${id}-title">${title}</h2>
							<p class="dialog-desc">${description}</p>
							<div class="dialog-body">${body}</div>
						</div>
						${footer}
					</div>
				</div>
			</div>`;
	}

	/* The profile row's menu (a sheet on a phone): the email, Settings, and Log out, which asks first. */
	function accountMenuHtml(id) {
		return `
			<div class="menu menu--sheet menu--up" id="${id}-account-menu" role="menu" aria-label="Account menu" hidden>
				<div class="menu-label">${esc(person.email)}</div>
				<button type="button" class="menu-item" role="menuitem" data-act="open-settings">${icon("settings", 18, 2.1)}<span class="menu-text">Settings</span></button>
				<div class="menu-sep" role="separator"></div>
				<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${id}-logout-confirm" aria-haspopup="dialog">${icon("log-out", 18, 2.1)}<span class="menu-text">Log out</span></button>
			</div>`;
	}
	function logoutConfirmHtml(id) {
		return `
			<div class="layer" id="${id}-logout-confirm" hidden>
				<div class="layer-stage">
					<button type="button" class="scrim" aria-label="Close"></button>
					<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${id}-logout-confirm-t" aria-describedby="${id}-logout-confirm-d" tabindex="-1">
						<h2 class="dialog-title" id="${id}-logout-confirm-t">Log out</h2>
						<p class="dialog-desc" id="${id}-logout-confirm-d">You will need to sign in again to use Alfy.</p>
						<div class="dialog-actions">
							<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>
							<button type="button" class="btn-primary" data-close data-toast="You would be signed out here">Log out</button>
						</div>
					</div>
				</div>
			</div>`;
	}

	/* The menus, the confirms and (on the project page) the three sheets of one frame.
	 * They sit at the end of the frame's .app so they cover that frame and nothing else. */
	function overlaysHtml(frame) {
		const id = frame.id;
		const moveSubmenuRow = `
			<button type="button" class="menu-item" role="menuitem" data-submenu="${id}-move-menu" aria-haspopup="menu">
				${icon("folder", 16, 2)}<span class="menu-text">Move to project</span><i class="menu-chevron" data-icon="chevron-right" data-size="15" data-stroke="2"></i>
			</button>`;
		let html = `
			<div class="menu menu--sheet" id="${id}-row-menu" role="menu" aria-label="Chat options" hidden>
				${menuItem("pin", "Pin to sidebar", 'data-act="pin"')}
				${menuItem("pencil", "Rename", 'data-act="rename"')}
				${moveSubmenuRow}
				${menuItem("square-check", "Select", 'data-act="select"')}
				<div class="menu-sep" role="separator"></div>
				${menuItem("trash-2", "Delete", `data-act="delete" data-open="${id}-confirm"`, "menu-item--danger")}
			</div>
			<div class="menu menu--sheet" id="${id}-move-menu" role="menu" aria-label="Move to project" hidden></div>
			<div class="menu menu--sheet" id="${id}-project-menu" role="menu" aria-label="Project options" hidden>
				${menuItem("pencil", "Rename", 'data-act="rename-project"')}
				<div class="menu-sep" role="separator"></div>
				${menuItem("trash-2", "Delete project", `data-act="delete-project" data-open="${id}-confirm"`, "menu-item--danger")}
			</div>
			${accountMenuHtml(id)}
			${logoutConfirmHtml(id)}
			<div class="layer" id="${id}-confirm" hidden>
				<div class="layer-stage">
					<button type="button" class="scrim" aria-label="Close"></button>
					<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${id}-confirm-title" aria-describedby="${id}-confirm-text" tabindex="-1">
						<h2 class="dialog-title" id="${id}-confirm-title">Delete chat</h2>
						<p class="dialog-desc" id="${id}-confirm-text"></p>
						<div class="dialog-body" data-confirm-option-row hidden>
							<label class="check"><input type="checkbox" class="checkbox" data-confirm-option><span data-confirm-option-label></span></label>
						</div>
						<div class="dialog-actions">
							<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>
							<button type="button" class="btn-danger" data-close data-act="confirm-yes" id="${id}-confirm-yes">Delete</button>
						</div>
					</div>
				</div>
			</div>`;
		if (frame.device === "phone") {
			/* The chat's own menu, opened from the header's title. */
			html += `
				<div class="menu menu--sheet" id="${id}-chat-menu" role="menu" aria-label="Chat options" hidden>
					<div class="menu-label" data-chat-label></div>
					${menuItem("pencil", "Rename", 'data-act="rename"')}
					${moveSubmenuRow}
					${menuItem("pin", "Pin to sidebar", 'data-act="pin"')}
					<div class="menu-sep" role="separator"></div>
					${menuItem("trash-2", "Delete", `data-act="delete" data-open="${id}-confirm"`, "menu-item--danger")}
				</div>`;
		}
		if (frame.hasProject) {
			html += `
				<div class="menu menu--sheet menu--end" id="${id}-page-menu" role="menu" aria-label="Project options" hidden>
					${menuItem("pencil", "Rename", 'data-act="rename-project-title"')}
					<div class="menu-sep" role="separator"></div>
					${menuItem("trash-2", "Delete project", `data-act="delete-project-from-page" data-open="${id}-confirm"`, "menu-item--danger")}
				</div>`;
			html += sheetHtml(
				`${id}-instructions`,
				"Project instructions",
				"They apply to every chat in this project.",
				`<div class="field">
					<label class="field-label sr-only" for="${id}-instructions-text">Instructions</label>
					<textarea class="textarea" id="${id}-instructions-text" rows="8" data-instructions-text></textarea>
				</div>`,
				`<div class="dialog-footer">
					<button type="button" class="btn-secondary" data-close>Cancel</button>
					<button type="button" class="btn-primary" data-close data-act="save-instructions">Save</button>
				</div>`
			);
			html += sheetHtml(
				`${id}-files`,
				"Files",
				"Alfy can read these in every chat in this project.",
				`<div class="list-tools proj-sheet-tools">
					<button type="button" class="btn-secondary" data-act="open-library" data-open="${id}-library">${icon("library", 16, 2)}Add from library</button>
					<button type="button" class="btn-secondary" data-act="upload">${icon("upload", 16, 2)}Upload</button>
				</div>
				<div class="proj-sheet-list"><div class="list" data-files-list></div></div>`,
				`<div class="dialog-footer"><button type="button" class="btn-primary" data-close>Done</button></div>`,
				"",
				"560px"
			);
			html += sheetHtml(
				`${id}-library`,
				"Add from library",
				"Pick what Alfy can use in this project.",
				`<div class="list-tools proj-sheet-tools">
					<div class="search">
						${icon("search", 16, 1.8)}
						<input type="search" placeholder="Search your library" aria-label="Search your library" data-library-query>
						<button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear">${icon("x", 14, 2)}</button>
					</div>
				</div>
				<div class="proj-sheet-list proj-lib-list"><div class="list" data-library-list></div></div>`,
				`<div class="dialog-footer">
					<button type="button" class="btn-secondary" data-close>Cancel</button>
					<button type="button" class="btn-primary" data-close data-act="add-library-files" data-library-add disabled>Add files</button>
				</div>`,
				"dialog--full",
				"600px"
			);
		}
		return html;
	}

	/* ---- menus say which row opened them (a capture-phase click, before the kit opens the menu) ---- */
	function pinMenuItemHtml(chat) {
		return `${icon(chat.pinned ? "pin-off" : "pin", 16, 2)}<span class="menu-text">${chat.pinned ? "Unpin from sidebar" : "Pin to sidebar"}</span>`;
	}
	function prepareMoveMenu(frame, chat) {
		const menu = $(`#${frame.id}-move-menu`);
		if (!menu) return;
		const projectRows = liveProjects()
			.map(
				(project) =>
					`<button type="button" class="menu-item" role="menuitemradio" aria-checked="${chat.project === project.id}" data-act="move" data-to="${project.id}">
						${icon("folder", 16, 2)}<span class="menu-text">${esc(project.name)}</span><i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i>
					</button>`
			)
			.join("");
		const removeRow = chat.project ? menuItem("x", "Remove from project", 'data-act="move" data-to=""') : "";
		menu.innerHTML = `${projectRows}<div class="menu-sep" role="separator"></div>${removeRow}${menuItem("folder-plus", "New project", 'data-act="move-to-new-project"')}`;
		upgradeIcons(menu);
	}
	function prepareChatMenu(frame, chat) {
		const pin = $(`#${frame.id}-row-menu [data-act=pin]`);
		if (pin) {
			pin.innerHTML = pinMenuItemHtml(chat);
			upgradeIcons(pin);
		}
		prepareMoveMenu(frame, chat);
	}

	/* ================================================================== 10. mounting and rendering */
	function mainHtml(frame) {
		if (frame.page === "chat" && chatById(frame.currentChatId)) return chatPageHtml(frame);
		if (frame.page === "project" && frame.hasProject) return projectPageHtml(frame);
		return homeHtml();
	}
	function renderMain(frame, force) {
		if (frame.page === "chat" && !chatById(frame.currentChatId)) {
			frame.page = "home";
			frame.currentChatId = null;
		}
		/* Home and chat pages only redraw when what they show changes, so text typed in their composer stays. */
		const chat = frame.page === "chat" ? chatById(frame.currentChatId) : null;
		const signature = chat ? `chat:${chat.id}:${chat.title}:${chat.project}` : frame.page === "home" ? "home" : "";
		if (!force && signature && frame.signature === signature) return;
		const scroller = $(".main-scroll, .thread", frame.main);
		const scrollTop = scroller && frame.renderedPage === frame.page ? scroller.scrollTop : 0;
		frame.main.innerHTML = mainHtml(frame);
		upgradeIcons(frame.main);
		const scrollerAfter = $(".main-scroll, .thread", frame.main);
		if (scrollerAfter) scrollerAfter.scrollTop = scrollTop;
		frame.signature = signature;
		frame.renderedPage = frame.page;
	}
	function renderFrame(frame) {
		renderSidebar(frame);
		renderHeader(frame);
		renderMain(frame);
		renderDialogs(frame);
	}
	function renderAll() {
		Object.keys(frames).forEach((id) => renderFrame(frames[id]));
	}
	function renderProjectChats() {
		Object.keys(frames).forEach((id) => {
			const frame = frames[id];
			const list = frame.hasProject && $("[data-project-chats]", frame.main);
			if (list) {
				list.innerHTML = projectChatListHtml();
				upgradeIcons(list);
			}
		});
	}

	/* A frame is one 1440x900 desktop or 390x844 phone screen. This runs before the kit wraps the frames
	 * (kit.js initialises them on DOMContentLoaded), so the .app is simply moved into each frame's screen. */
	function mountFrame(host) {
		const id = host.getAttribute("data-mount");
		const phone = host.classList.contains("frame-phone");
		const frame = {
			id,
			device: phone ? "phone" : "desktop",
			page: host.getAttribute("data-page") || "home", // home | chat | project
			currentChatId: host.getAttribute("data-cur") || null,
			collapsed: false, // desktop: the sidebar is collapsed to the rail
			hasProject: host.hasAttribute("data-project"), // this frame can show the project page
			/* Which sidebar sections are open. Projects start collapsed in the phone drawer (the owner's pick). */
			sectionOpen: { pinned: true, projects: !phone, recent: true },
		};
		frames[id] = frame;
		host.innerHTML = phone
			? `<div class="app app--col" data-frame="${id}">
					<header class="phone-header" data-region="header"></header>
					<div class="main" data-region="main"></div>
					<div class="nav-slot" data-region="overlays"></div>
					<div class="layer layer--drawer" id="${id}-drawer" data-region="sidebar" hidden></div>
				</div>`
			: `<div class="app" data-frame="${id}">
					<div class="nav-slot" data-region="sidebar"></div>
					<div class="main" data-region="main"></div>
					<div class="nav-slot" data-region="overlays"></div>
				</div>`;
		frame.app = $(".app", host);
		frame.sidebarHost = $("[data-region=sidebar]", host);
		frame.main = $("[data-region=main]", host);
		frame.header = $("[data-region=header]", host);
		const overlays = $("[data-region=overlays]", host);
		overlays.innerHTML = overlaysHtml(frame);
		upgradeIcons(overlays);
		renderFrame(frame);
	}
	$$("[data-mount]").forEach(mountFrame);

	/* ================================================================== 11. actions */
	const closeDrawer = (frame) => {
		if (frame.device === "phone") window.kitClose(`${frame.id}-drawer`);
	};

	function focusEditInput() {
		const input = $("[data-edit-input]");
		if (!input) return;
		try {
			input.focus({ preventScroll: false });
			input.select();
		} catch (error) {
			/* a hidden frame cannot take the focus; nothing to do */
		}
	}
	function startEdit(edit) {
		state.edit = edit;
		renderAll();
		setTimeout(focusEditInput, 30);
	}
	function cancelEdit() {
		state.edit = null;
		renderAll();
	}
	function commitEdit(value) {
		const edit = state.edit;
		if (!edit) return;
		state.edit = null;
		const frame = frames[edit.frame];
		const name = (value || "").trim();
		if (edit.kind === "chat" || edit.kind === "header") {
			const chat = chatById(edit.id);
			if (!chat || !name || name === chat.title) return renderAll();
			attempt(
				frame,
				"rename",
				() => {
					chat.title = name;
				},
				() => {
					log(`Renamed “${name}”`);
					toast(frame, "Chat renamed", "success");
				}
			);
		} else if (edit.kind === "newProject") {
			if (!name) return renderAll();
			attempt(
				frame,
				"newProject",
				() => {
					projects.push({ id: `p${Date.now()}`, name });
					frame.sectionOpen.projects = true;
				},
				() => {
					log(`New project “${name}”`);
					toast(frame, "Project created", "success");
				}
			);
		} else if (edit.kind === "project" || edit.kind === "projectTitle") {
			const project = projectById(edit.id || projectPage.id);
			if (!name || name === project.name) return renderAll();
			attempt(
				frame,
				"renameProject",
				() => {
					project.name = name;
				},
				() => {
					log(`Renamed project “${name}”`);
					toast(frame, "Project renamed", "success");
				}
			);
		}
	}

	function removeChats(list) {
		list.forEach((chat) => {
			const index = chats.indexOf(chat);
			if (index >= 0) chats.splice(index, 1);
		});
	}
	/* Fills the delete confirm; what "Delete" does is chosen in runConfirm. `confirm.option` adds one tick-box
	 * (the delete-project confirm offers to delete the project's chats too). */
	function setConfirm(frame, confirm) {
		state.confirm = Object.assign({ frame: frame.id, deleteChats: false }, confirm);
		$(`#${frame.id}-confirm-title`).textContent = confirm.title;
		$(`#${frame.id}-confirm-text`).textContent = confirm.text;
		const optionRow = $("[data-confirm-option-row]", $(`#${frame.id}-confirm`));
		optionRow.hidden = !confirm.option;
		$("[data-confirm-option]", optionRow).checked = false;
		$("[data-confirm-option-label]", optionRow).textContent = confirm.option ? confirm.option.label : "";
	}
	/* The delete-project confirm: the project's chats move to Recent, unless the person ticks "delete them too". */
	function projectDeleteConfirm(project) {
		const count = chatsOf(project.id).length;
		const confirm = { kind: "project", id: project.id, title: "Delete project", text: `Delete “${project.name}”? It has no chats.` };
		if (!count) return confirm;
		const chatWords = count === 1 ? "its chat" : `its ${count} chats`;
		confirm.text = `Delete “${project.name}”? ${count === 1 ? "Its chat moves" : `Its ${count} chats move`} to Recent.`;
		confirm.option = { label: `Delete ${chatWords} too`, textWhenTicked: `Delete “${project.name}” and ${chatWords}? This cannot be undone.` };
		return confirm;
	}
	/* Brings back the project that was just deleted, and its chats (back in the project, and back at all if they were deleted). */
	function undoDeleteProject() {
		const undo = state.lastDeletedProject;
		if (!undo) return;
		undo.project.deleted = false;
		undo.chats.forEach((chat) => {
			chat.project = undo.project.id;
			if (undo.chatsDeleted && !chats.includes(chat)) chats.push(chat);
		});
		chats.sort(byNewest);
		state.lastDeletedProject = null;
		renderAll();
		log(`Restored project “${undo.project.name}”`);
	}
	function runConfirm() {
		const confirm = state.confirm;
		if (!confirm) return;
		state.confirm = null;
		const frame = frames[confirm.frame];
		if (confirm.kind === "chats") {
			const gone = confirm.ids.map(chatById).filter(Boolean);
			/* Frames that were showing a deleted chat go back to Home; Undo brings them back. */
			const wasShowing = [];
			Object.keys(frames).forEach((id) => {
				const other = frames[id];
				if (gone.includes(chatById(other.currentChatId))) wasShowing.push({ frame: other, chatId: other.currentChatId, page: other.page });
			});
			attempt(
				frame,
				"delete",
				() => {
					removeChats(gone);
					state.selected = {};
					state.selecting = false;
				},
				() => {
					log(`Deleted ${plural(gone.length, "chat", "chats")}`);
					toast(frame, gone.length === 1 ? "Chat deleted" : `${gone.length} chats deleted`, "success", {
						label: "Undo",
						onClick: () => {
							gone.forEach((chat) => chats.push(chat));
							chats.sort(byNewest);
							wasShowing.forEach((was) => {
								was.frame.currentChatId = was.chatId;
								was.frame.page = was.page;
							});
							renderAll();
							log("Undid delete");
						},
					});
				}
			);
		} else if (confirm.kind === "project") {
			const project = projectById(confirm.id);
			const projectChats = chatsOf(project.id);
			const deleteChats = confirm.deleteChats;
			attempt(
				frame,
				"deleteProject",
				() => {
					/* The undo record is set here, not after the redraw: the "was deleted" page reads it. */
					state.lastDeletedProject = { project, chats: projectChats, chatsDeleted: deleteChats };
					project.deleted = true;
					if (deleteChats) removeChats(projectChats);
					else projectChats.forEach((chat) => { chat.project = ""; });
				},
				() => {
					const count = plural(projectChats.length, "chat", "chats");
					log(`Deleted project “${project.name}”${deleteChats ? " and its chats" : ""}`);
					toast(frame, deleteChats ? `Project and ${count} deleted` : `Project deleted. ${count} moved to Recent`, "success", { label: "Undo", onClick: undoDeleteProject });
				}
			);
		}
	}

	function setSelected(id, on) {
		if (on) state.selected[id] = true;
		else delete state.selected[id];
	}
	/* The row or project that opened a menu, by chat id. */
	const menuChat = () => state.menuTarget && chatById(state.menuTarget.id);

	const ACTIONS = {
		/* ---- going places (each only says where it would go) ---- */
		"new-chat": (frame) => {
			frame.page = "home";
			frame.currentChatId = null;
			closeDrawer(frame);
			renderAll();
			log("New chat");
		},
		"open-search": (frame) => {
			closeDrawer(frame);
			toast(frame, "Search opens here", "info");
		},
		"open-knowledge": (frame) => {
			closeDrawer(frame);
			toast(frame, "Knowledge Base opens here", "info");
		},
		"open-guide": (frame) => {
			closeDrawer(frame);
			toast(frame, "The Guide opens here", "info");
		},
		"open-settings": (frame) => {
			closeDrawer(frame);
			toast(frame, "Settings opens here", "info");
		},
		"start-incognito": (frame) => toast(frame, "An incognito chat starts here", "info"),
		upload: (frame) => toast(frame, "Upload opens your file picker", "info"),

		/* ---- the sidebar ---- */
		"toggle-rail": (frame) => {
			frame.collapsed = !frame.collapsed;
			renderSidebar(frame);
			log(frame.collapsed ? "Sidebar collapsed to the rail" : "Sidebar expanded");
		},
		"open-chat": (frame, element) => {
			const id = element.getAttribute("data-id");
			if (state.selecting) {
				setSelected(id, !state.selected[id]);
				renderAll();
				return;
			}
			frame.currentChatId = id;
			frame.page = "chat";
			closeDrawer(frame);
			renderAll();
			log(`Opened “${chatById(id).title}”`);
		},
		"toggle-project": (frame, element) => {
			const id = element.getAttribute("data-id");
			state.projectOpen[id] = !state.projectOpen[id];
			if (frame.hasProject && id === projectPage.id) {
				frame.page = "project";
				closeDrawer(frame);
				renderAll();
				return;
			}
			renderSidebar(frame);
		},
		"new-chat-in-project": (frame, element) => {
			closeDrawer(frame);
			toast(frame, `New chat in ${projectName(element.getAttribute("data-id"))}`, "info");
		},
		"new-project": (frame) => startEdit({ kind: "newProject", frame: frame.id }),
		/* "Show more": the same list grows in place by RECENT_STEP chats, and the focus moves to the first new row. */
		"show-more": (frame) => {
			const before = state.recentShown;
			state.recentShown += RECENT_STEP;
			Object.keys(frames).forEach((id) => renderSidebar(frames[id]));
			// the new rows fade in and nothing around them jumps (the kit's arrive)
			Object.keys(frames).forEach((id) => window.kit.enter($$("#" + frames[id].id + "-group-recent .sb-row:not(.sb-row--quiet)", frames[id].sidebarHost).slice(before)));
			const rows = $$("#" + frame.id + "-group-recent [data-act=open-chat]", frame.sidebarHost);
			if (rows[before]) rows[before].focus({ preventScroll: true });
			const total = recentChats().length;
			log(`Show more: ${Math.min(state.recentShown, total)} of ${total} chats`);
		},

		/* ---- a chat's menu ---- */
		pin: (frame) => {
			const chat = menuChat();
			if (!chat) return;
			const next = !chat.pinned;
			setTimeout(
				() =>
					attempt(
						frame,
						"pin",
						() => {
							chat.pinned = next;
						},
						() => toast(frame, next ? "Pinned to sidebar" : "Unpinned", "success")
					),
				0
			);
		},
		rename: (frame) => {
			const target = state.menuTarget;
			if (!target) return;
			setTimeout(() => startEdit({ kind: target.where === "header" ? "header" : "chat", id: target.id, frame: frame.id, where: target.where }), 0);
		},
		select: () => {
			const target = state.menuTarget;
			setTimeout(() => {
				state.selecting = true;
				state.selected = {};
				if (target) setSelected(target.id, true);
				renderAll();
				log("Select mode on");
			}, 0);
		},
		delete: (frame) => {
			const chat = menuChat();
			if (chat) setConfirm(frame, { kind: "chats", ids: [chat.id], title: "Delete chat", text: `Delete “${chat.title}”? This cannot be undone.` });
		},
		move: (frame, element) => {
			const chat = menuChat();
			if (!chat) return;
			const to = element.getAttribute("data-to") || "";
			setTimeout(
				() =>
					attempt(
						frame,
						"move",
						() => {
							chat.project = to;
						},
						() => toast(frame, to ? `Moved to ${projectName(to)}` : "Removed from the project", "success")
					),
				0
			);
		},
		"move-to-new-project": (frame) =>
			setTimeout(() => {
				if (frame.device === "phone") window.kitOpen(`${frame.id}-drawer`);
				frame.sectionOpen.projects = true; // the new project's name field lives in the Projects group
				startEdit({ kind: "newProject", frame: frame.id });
			}, 0),
		"delete-selected": (frame, element) => {
			const ids = selectedIds();
			if (!ids.length) return;
			setConfirm(frame, { kind: "chats", ids, title: `Delete ${plural(ids.length, "chat", "chats")}`, text: "Their messages and files go too. This cannot be undone." });
			window.kitOpen(`${frame.id}-confirm`, element);
		},
		"done-selecting": () => {
			state.selecting = false;
			state.selected = {};
			renderAll();
			log("Select mode off");
		},

		/* ---- a project's menu (sidebar row and project page) ---- */
		"rename-project": (frame) => {
			const target = state.menuTarget;
			setTimeout(() => startEdit({ kind: "project", id: target.id, frame: frame.id }), 0);
		},
		"delete-project": (frame) => setConfirm(frame, projectDeleteConfirm(projectById(state.menuTarget.id))),
		"rename-project-title": (frame) => setTimeout(() => startEdit({ kind: "projectTitle", id: projectPage.id, frame: frame.id }), 0),
		"delete-project-from-page": (frame) => setConfirm(frame, projectDeleteConfirm(projectPage)),
		"undo-delete-project": () => undoDeleteProject(),

		/* ---- dialogs ---- */
		"confirm-yes": () => setTimeout(runConfirm, 0),
		"edit-ok": (frame) => {
			const input = $("[data-edit-input]", frame.app);
			commitEdit(input ? input.value : "");
		},
		"edit-cancel": () => cancelEdit(),

		/* ---- the project page ---- */
		"open-instructions": (frame) => {
			const field = $("[data-instructions-text]", frame.app);
			if (field) field.value = projectPage.instructions;
		},
		"save-instructions": (frame) => {
			const field = $("[data-instructions-text]", frame.app);
			const text = field ? field.value.trim() : "";
			setTimeout(
				() =>
					attempt(
						frame,
						"instructions",
						() => {
							projectPage.instructions = text;
						},
						() => {
							log("Instructions saved");
							toast(frame, "Instructions saved", "success");
						}
					),
				0
			);
		},
		"open-files": (frame) => {
			const list = $("[data-files-list]", frame.app);
			if (list) {
				list.innerHTML = projectFilesListHtml();
				upgradeIcons(list);
			}
		},
		"open-library": (frame) => {
			state.librarySelected = {};
			state.libraryQuery = "";
			const query = $("[data-library-query]", frame.app);
			if (query) query.value = "";
			renderDialogs(frame);
		},
		"add-library-files": (frame) => {
			const ids = libraryPickedIds();
			state.librarySelected = {};
			if (!ids.length) return;
			setTimeout(
				() =>
					attempt(
						frame,
						"files",
						() => {
							ids.forEach((id) => {
								if (!projectPage.files.includes(id)) projectPage.files.push(id);
							});
						},
						() => {
							log(`Added ${plural(ids.length, "file", "files")}`);
							toast(frame, ids.length === 1 ? "File added" : `${ids.length} files added`, "success");
						}
					),
				0
			);
		},
		"remove-file": (frame, element) => {
			const id = element.getAttribute("data-id");
			attempt(
				frame,
				"files",
				() => {
					projectPage.files = projectPage.files.filter((fileId) => fileId !== id);
				},
				() => toast(frame, "Removed from the project", "success")
			);
		},
		"toggle-all-project-chats": () => {
			state.showAllProjectChats = !state.showAllProjectChats;
			renderProjectChats();
		},
		"clear-project-search": () => {
			state.projectQuery = "";
			renderAll();
			renderProjectChats();
		},
	};

	/* ================================================================== 12. events */
	/* A menu button was pressed: note what the menu is about before the kit opens it. */
	document.addEventListener(
		"click",
		(event) => {
			const trigger = event.target.closest && event.target.closest("[data-menu]");
			if (!trigger) return;
			const frame = frameOf(trigger);
			if (!frame) return;
			const menuId = trigger.getAttribute("data-menu");
			if (menuId.endsWith("-row-menu")) {
				const row = trigger.closest("[data-chat]");
				if (!row) return;
				state.menuTarget = { frame: frame.id, id: row.getAttribute("data-chat"), where: row.getAttribute("data-where") || "sidebar" };
				prepareChatMenu(frame, chatById(state.menuTarget.id));
			} else if (menuId.endsWith("-chat-menu")) {
				const chat = chatById(frame.currentChatId);
				state.menuTarget = { frame: frame.id, id: frame.currentChatId, where: "header" };
				if (!chat) return;
				const menu = $(`#${menuId}`);
				const label = $("[data-chat-label]", menu);
				if (label) label.textContent = chat.title;
				const pin = $("[data-act=pin]", menu);
				if (pin) {
					pin.innerHTML = pinMenuItemHtml(chat);
					upgradeIcons(pin);
				}
				prepareMoveMenu(frame, chat);
			} else if (menuId.endsWith("-project-menu")) {
				const row = trigger.closest("[data-project]");
				state.menuTarget = { frame: frame.id, id: row ? row.getAttribute("data-project") : projectPage.id };
			} else if (menuId.endsWith("-page-menu")) {
				state.menuTarget = { frame: frame.id, id: projectPage.id };
			}
		},
		true
	);

	document.addEventListener("click", (event) => {
		const sectionButton = event.target.closest && event.target.closest("[data-section]");
		if (sectionButton) {
			/* The kit shows and hides the group; remember the choice for the next redraw. */
			const frame = frameOf(sectionButton);
			setTimeout(() => {
				frame.sectionOpen[sectionButton.getAttribute("data-section")] = sectionButton.getAttribute("aria-expanded") === "true";
			}, 0);
			return;
		}
		const element = event.target.closest && event.target.closest("[data-act]");
		if (!element) return;
		const frame = frameOf(element);
		const action = ACTIONS[element.getAttribute("data-act")];
		if (frame && action) action(frame, element, event);
	});

	/* ---- inline edits: Enter saves, Escape cancels, leaving the field saves ---- */
	document.addEventListener(
		"pointerdown",
		(event) => {
			if (event.target.closest && event.target.closest('[data-act="edit-ok"], [data-act="edit-cancel"]')) {
				state.keepEditOnBlur = true;
				setTimeout(() => {
					state.keepEditOnBlur = false;
				}, 500);
			}
		},
		true
	);
	document.addEventListener("keydown", (event) => {
		const input = event.target.closest && event.target.closest("[data-edit-input]");
		if (!input) return;
		if (event.key === "Enter") {
			event.preventDefault();
			commitEdit(input.value);
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopImmediatePropagation();
			cancelEdit();
		}
	});
	document.addEventListener("focusout", (event) => {
		const input = event.target.closest && event.target.closest("[data-edit-input]");
		if (!input) return;
		setTimeout(() => {
			if (!state.edit || state.keepEditOnBlur || !document.contains(input) || document.activeElement === input) return;
			commitEdit(input.value);
		}, 0);
	});

	/* ---- typing in the project search and the library search ---- */
	document.addEventListener("input", (event) => {
		const field = event.target;
		if (!field.matches) return;
		if (field.matches("[data-project-query]")) {
			state.projectQuery = field.value;
			renderProjectChats();
		} else if (field.matches("[data-library-query]")) {
			state.libraryQuery = field.value;
			const list = $("[data-library-list]", frameOf(field).app);
			list.innerHTML = libraryListHtml();
			upgradeIcons(list);
		}
	});
	document.addEventListener("change", (event) => {
		const field = event.target;
		if (!field.matches) return;
		if (field.matches("[data-select]")) {
			setSelected(field.getAttribute("data-select"), field.checked);
			renderAll();
		} else if (field.matches("[data-library]")) {
			if (field.checked) state.librarySelected[field.getAttribute("data-library")] = true;
			else delete state.librarySelected[field.getAttribute("data-library")];
			field.closest(".list-row").classList.toggle("is-selected", field.checked);
			syncLibraryButton(frameOf(field));
		} else if (field.matches("[data-confirm-option]")) {
			/* The tick-box in the confirm dialog: ticking it changes what the dialog says it will do. */
			const confirm = state.confirm;
			if (!confirm || !confirm.option) return;
			confirm.deleteChats = field.checked;
			$(`#${confirm.frame}-confirm-text`).textContent = field.checked ? confirm.option.textWhenTicked : confirm.text;
		}
	});

	/* ---- the "Simulate a failure" switch ---- */
	document.addEventListener("kit:change", (event) => {
		const target = event.target;
		if (target.matches && target.matches("[data-simulate-failure]")) {
			state.simulateFailure = Boolean(event.detail.checked);
			$$("[data-simulate-failure]").forEach((toggle) => toggle.setAttribute("aria-checked", String(state.simulateFailure)));
			log(`Simulate a failure ${state.simulateFailure ? "on" : "off"}`);
		}
	});

	/* ---- the "Sidebar width" switch: the app's sidebar is resizable from 240 to 480px (the kit's --sidebar-w) ---- */
	document.addEventListener("kit:change", (event) => {
		const seg = event.target.closest && event.target.closest('[data-switches="nav-sbw"]');
		const on = seg && seg.querySelector('.seg-option[aria-pressed="true"]');
		if (!on) return;
		$$(".frame-desktop[data-mount]").forEach((host) => host.style.setProperty("--sidebar-w", `${on.getAttribute("data-value")}px`));
		log(`Sidebar width ${on.getAttribute("data-value")}px`);
	});

	/* ---- a message sent from the project page's composer starts a chat in the project ---- */
	document.addEventListener("kit:send", (event) => {
		const frame = frameOf(event.target);
		if (!frame || frame.page !== "project") return;
		const text = (event.detail && event.detail.text) || "";
		if (!text) return;
		createChat(text.length > 56 ? `${text.slice(0, 55)}…` : text, { project: projectPage.id });
		renderAll();
		toast(frame, `Chat started in ${projectPage.name}`, "success");
	});
})();
