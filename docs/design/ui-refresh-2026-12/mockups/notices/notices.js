/* notices.js: behaviour of the System notices mockup. The words live in notices.data.js.
   It runs before the kit's harness initialises (the kit starts on DOMContentLoaded), so the frames
   it builds are wrapped, iconised and switch-wired by the kit like hand-written markup.

   Parts:
   1. Builders: the app shell the notices sit in (the kit's sidebar, rail, phone header and menus, the chat, Home).
      Scaffolding only: the markup is the kit's partials (README 7.1 to 7.4), one builder per partial.
   2. The notices: markup for the three system notices and the feature note. This is the part to copy.
   3. Behaviour: the notice switch, the sidebar switch, the held message, toasts, the feature note.
*/
(function () {
	"use strict";
	const D = window.NOTICES_DATA;

	const $ = (sel, root) => (root || document).querySelector(sel);
	const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
	const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	const ico = (name, size = 16, stroke = 2, cls = "") =>
		`<i${cls ? ` class="${cls}"` : ""} data-icon="${name}" data-size="${size}" data-stroke="${stroke}"></i>`;

	/* ======================================================================
	   1. Builders (the shell around the notices)
	   ====================================================================== */
	const LOGO =
		'<svg class="logo-mark" width="20" height="20" viewBox="0 0 100 112" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">' +
		'<path d="M50 19 C46 40 36 64 24 88" stroke-width="4.2"/><path d="M50 19 C54 40 64 64 76 88" stroke-width="4.2"/>' +
		'<line x1="27" y1="57" x2="73" y2="57" stroke-width="2.2"/><line x1="27" y1="52" x2="27" y2="62" stroke-width="1.8" opacity="0.75"/>' +
		'<line x1="73" y1="52" x2="73" y2="62" stroke-width="1.8" opacity="0.75"/><line x1="14" y1="90" x2="36" y2="90" stroke-width="3.2"/>' +
		'<line x1="64" y1="90" x2="86" y2="90" stroke-width="3.2"/><circle cx="50" cy="19" r="3.5" fill="currentColor" stroke="none"/></svg>';

	/* The sidebar (README 7.1), in a frame or, on a phone, inside the drawer. `p` keeps the ids of one frame apart.
	   Its row buttons do nothing here: the row menus belong to the navigation page. */
	function sidebarHtml(p, phone) {
		const s = D.sidebar;
		const gid = (key) => `${p}${phone ? "drawer-" : ""}sb-${key}`;
		const small = phone ? "" : " btn-sm"; // a phone's row buttons are the regular 44px ones
		const more = (label) => `<button type="button" class="btn-icon-bare${small} sb-more hover-show" aria-label="${label}">${ico("ellipsis-vertical", 16)}</button>`;
		const head = (key, icon, label) => `
			<button type="button" class="sb-section-head" aria-expanded="true" aria-controls="${gid(key)}">
				<span class="sb-caret">${ico("chevron-down", 14, 2.4)}</span>${ico(icon, 12, 2.4)}<span class="sb-label">${label}</span>
			</button>`;
		const chatRow = (c) => `
			<div class="sb-row hover-host${c.current ? " is-current" : ""}">
				<button type="button" class="sb-main">${c.incognito ? ico("venetian-mask", 14, 1.8) : ""}<span class="sb-text"><span class="sb-title">${esc(c.title)}</span>${c.project ? `<span class="sb-sub">${esc(c.project)}</span>` : ""}</span></button>
				${more("Chat options")}
			</div>`;
		const projectRow = (c) => `
			<div class="sb-row sb-row--project hover-host">
				<button type="button" class="sb-main">${ico("chevron-right", 14, 2.4)}${ico("folder", 16, 1.9)}<span class="sb-text"><span class="sb-title">${esc(c.title)}</span></span><span class="sb-count">${c.count}</span></button>
				<button type="button" class="btn-icon-bare${small} sb-more hover-show" aria-label="New chat in this project">${ico("message-square-plus", 16)}</button>
				${more("Project options")}
			</div>`;
		const end = phone
			? `<button type="button" class="btn-icon-bare" aria-label="Close the menu" data-close data-initial-focus>${ico("x", 18)}</button>`
			: `<button type="button" class="btn-icon-bare" aria-label="Collapse sidebar" data-sidebar-set="rail">${ico("chevron-left", 18)}</button>`;
		const pair = phone ? "btn-secondary" : "btn-secondary btn-sm"; // Knowledge Base | Guide: half the sidebar each
		return `
			<aside class="sidebar" aria-label="Sidebar">
				<div class="sidebar-head">
					${LOGO}<span class="wordmark">AlfyAI</span><button type="button" class="ver-badge" aria-label="Version ${D.version.slice(1)}">${D.version}</button>
					<span class="grow"></span>
					${end}
				</div>
				<div class="sidebar-actions">
					<button type="button" class="btn-secondary btn-block">${ico("message-square-plus", 18, 2, "icon--accent")}<span>New chat</span></button>
					<button type="button" class="search-pill" aria-label="Search">${ico("search", 15, 2.1)}<span>Search</span><kbd class="kbd">⌘K</kbd></button>
					<div class="sb-pair">
						<button type="button" class="${pair}">${ico("book-open", 16, 1.9)}<span>Knowledge Base</span></button>
						<button type="button" class="${pair}">${ico("circle-question-mark", 16, 1.9)}<span>Guide</span></button>
					</div>
				</div>
				<div class="sidebar-scroll">
					${head("pinned", "pin", "Pinned")}
					<div class="sb-group" id="${gid("pinned")}">${s.pinned.map(chatRow).join("")}</div>
					${head("projects", "folder", "Projects")}
					<div class="sb-group" id="${gid("projects")}">
						${s.projects.map(projectRow).join("")}
						<div class="sb-row sb-row--quiet sb-row--add">
							<button type="button" class="sb-main">${ico("folder-plus", 16, 1.9)}<span class="sb-text"><span class="sb-title">New project</span></span></button>
						</div>
					</div>
					${head("recent", "clock", "Recent")}
					<div class="sb-group" id="${gid("recent")}">
						${s.recent.map(chatRow).join("")}
						<div class="sb-row sb-row--quiet">
							<button type="button" class="sb-main">${ico("chevron-down", 14, 2.2)}<span class="sb-text"><span class="sb-title">Show more</span></span><span class="sb-hidden-count">${s.hidden}</span></button>
						</div>
					</div>
				</div>
				<div class="sidebar-foot">
					<button type="button" class="profile-btn" data-menu="${p}account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu">
						<span class="avatar">${D.person.initial}</span>
						<span class="profile-text"><span class="profile-name">${esc(D.person.name)}</span><span class="profile-mail">${esc(D.person.email)}</span></span>
					</button>
					<button type="button" class="btn-icon-bare" aria-label="Settings">${ico("settings", 18)}</button>
				</div>
			</aside>`;
	}

	/* The collapsed sidebar (README 7.1): a 64px rail, the same order as icons with tooltips. The icon's accent goes on
	   the icon, not on the button: .btn-icon sets its own colour. Hidden until the Sidebar switch collapses it. */
	function railHtml(p) {
		const tip = (key, name, label, attrs = "", cls = "") => `
			<span class="tooltip tooltip--right">
				<button type="button" class="btn-icon" ${attrs} aria-label="${label}" aria-describedby="${p}rail-tip-${key}">${ico(name, 18, 2, cls)}</button>
				<span class="tooltip-bubble" role="tooltip" id="${p}rail-tip-${key}">${label}</span>
			</span>`;
		return `
			<nav class="sidebar sidebar--rail" aria-label="Sidebar" hidden>
				<div class="rail-head">${tip("expand", "chevron-right", "Expand sidebar", 'data-sidebar-set="open"')}</div>
				${tip("new", "message-square-plus", "New chat", "", "icon--accent")}
				${tip("search", "search", "Search")}
				${tip("knowledge", "book-open", "Knowledge Base")}
				${tip("guide", "circle-question-mark", "Guide")}
				<span class="grow"></span>
				${tip("settings", "settings", "Settings")}
				<span class="tooltip tooltip--right">
					<button type="button" class="rail-avatar" data-menu="${p}account-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu" aria-describedby="${p}rail-tip-account"><span class="avatar">${D.person.initial}</span></button>
					<span class="tooltip-bubble" role="tooltip" id="${p}rail-tip-account">${esc(D.person.name)}</span>
				</span>
			</nav>`;
	}

	/* The phone header (README 7.2): the menu button, the mark on Home or the chat's title (its project above it),
	   incognito. No user button: the drawer's profile row has the account menu. */
	function phoneHeaderHtml(p, chat) {
		const centre = chat
			? `<div class="ph-center">
					<button type="button" class="ph-titlebtn" aria-label="Chat options">
						${chat.project ? `<span class="ph-proj">${esc(chat.project)}</span>` : ""}
						<span class="ph-t"><span class="ph-t-text">${esc(chat.title)}</span>${ico("chevron-down", 14, 2.2, "ph-chevron")}</span>
					</button>
				</div>`
			: `<div class="ph-center">${LOGO}</div>`;
		return `
			<header class="phone-header">
				<div class="ph-left"><button type="button" class="btn-icon-bare" data-open="${p}drawer" aria-label="Open the menu">${ico("menu", 24)}</button></div>
				${centre}
				<div class="ph-right"><button type="button" class="btn-icon-bare" aria-label="Start an incognito chat">${ico("venetian-mask", 20, 1.8)}</button></div>
			</header>`;
	}

	/* The profile row's menu and its Log out confirm (README 7.2), and the phone's drawer. At the end of the frame's
	   .app, so they cover that frame and nothing else. */
	function overlaysHtml(p, phone) {
		const drawer = phone ? `<div class="layer layer--drawer" id="${p}drawer" hidden>${sidebarHtml(p, true)}</div>` : "";
		return `
			${drawer}
			<div class="menu menu--sheet menu--up" id="${p}account-menu" role="menu" aria-label="Account menu" hidden>
				<div class="menu-label">${esc(D.person.email)}</div>
				<button type="button" class="menu-item" role="menuitem">${ico("settings", 18, 2.1)}<span class="menu-text">Settings</span></button>
				<div class="menu-sep" role="separator"></div>
				<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${p}logout-confirm" aria-haspopup="dialog">${ico("log-out", 18, 2.1)}<span class="menu-text">Log out</span></button>
			</div>
			<div class="layer" id="${p}logout-confirm" hidden>
				<div class="layer-stage">
					<button type="button" class="scrim" aria-label="Close"></button>
					<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}logout-confirm-t" aria-describedby="${p}logout-confirm-d" tabindex="-1">
						<h2 class="dialog-title" id="${p}logout-confirm-t">Log out</h2>
						<p class="dialog-desc" id="${p}logout-confirm-d">You will need to sign in again to use Alfy.</p>
						<div class="dialog-actions">
							<button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button>
							<button type="button" class="btn-primary" data-close data-toast="You would be logged out here">Log out</button>
						</div>
					</div>
				</div>
			</div>`;
	}

	function composerHtml(inline) {
		return `
			<div class="composer-dock${inline ? " composer-dock--inline" : ""}">
				<div class="composer">
					<textarea class="composer-input" rows="1" placeholder="Type a message..." aria-label="Message"></textarea>
					<div class="composer-bar">
						<div class="composer-tools">
							<button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu">${ico("plus", 20, 2.2)}</button>
							<button type="button" class="composer-face" aria-label="Attach file">${ico("paperclip", 18, 2.1)}</button>
							<button type="button" class="composer-face composer-face--muted" aria-label="Connections">${ico("plug", 18, 2.1)}</button>
							<button type="button" class="composer-face composer-face--on" aria-pressed="true" aria-label="Thinking">${ico("brain", 18, 2.1)}</button>
						</div>
						<button type="button" class="btn-primary composer-send" aria-label="Send message" data-testid="send-button" disabled>${ico("send", 18)}</button>
					</div>
				</div>
			</div>`;
	}

	function threadHtml() {
		const msgs = D.thread.map((m) =>
			m.role === "user"
				? `<div class="msg msg--user"><div class="msg-user">${esc(m.text)}</div></div>`
				: `<div class="msg"><div class="msg-assistant">${m.html}</div></div>`
		);
		return `<div class="thread"><div class="thread-inner">${msgs.join("")}</div></div>`;
	}

	function homeHtml(last = "") {
		return `
			<div class="home-stage">
				<div class="home-column">
					<div class="home-band"><h1 class="greeting"><span class="greeting-full">Midweek, Anna. What's moving?</span><span class="greeting-plain">Midweek. What's moving?</span></h1></div>
					${composerHtml(true)}
					${last}
				</div>
			</div>`;
	}

	// Demo only: dashed lines that mark the screen's centre and the main column's centre, to prove the centring.
	const guidesHtml = () =>
		'<span class="guide-line guide-line--screen"><span class="guide-tag">screen centre</span></span><span class="guide-line guide-line--main"><span class="guide-tag">column centre</span></span>';

	/* ======================================================================
	   2. The notices (markup to copy)
	   The kit's notice family (README 6.5): .notice, a shape, a tone. A floating notice sits in a .notice-layer,
	   which centres it on the MAIN column. In the app these are Svelte components inside <main class="relative ...">
	   instead of `fixed` against the viewport.
	   ====================================================================== */
	// A floating notice ("Update available", "AlfyAI is updating"): a card centred on the main column.
	function floatingNotice(key) {
		const n = D.notices[key];
		const role = key === "update" ? 'role="dialog" aria-modal="false"' : 'role="status"';
		const tone = n.tone && n.tone !== "neutral" ? ` notice--${n.tone}` : "";
		const icon = n.icon === "loader" ? '<i class="spinner" data-icon="loader" data-size="18" data-stroke="2" aria-hidden="true"></i>' : ico(n.icon, 18);
		const action = n.action ? `<button type="button" class="btn-primary btn-sm" data-notice-action="${key}">${esc(n.action)}</button>` : "";
		return `
			<section class="notice notice--card notice--float${tone}" ${role} aria-live="polite" aria-label="${esc(n.title)}" data-notice="${key}" data-switch="notice" data-case="${key}" hidden>
				<span class="notice-icon">${icon}</span>
				<div class="notice-body"><h2 class="notice-title">${esc(n.title)}</h2><p class="notice-text">${esc(n.text)}</p></div>
				${action}
			</section>`;
	}

	// The signed-out notice: a band, in flow at the top of the main column. It is the whole signed-out state:
	// no toast says it again. data-toast-avoid keeps a toast from landing on it.
	function bandNotice() {
		const n = D.notices.expired;
		return `
			<section class="notice notice--band notice--${n.tone}" role="status" aria-live="polite" aria-label="${esc(n.title)}" data-notice="expired" data-switch="notice" data-case="expired" data-toast-avoid hidden>
				<span class="notice-icon">${ico(n.icon, 18)}</span>
				<div class="notice-body"><h2 class="notice-title">${esc(n.title)}</h2><p class="notice-text">${esc(n.text)}</p></div>
				<button type="button" class="btn-primary btn-sm" data-notice-action="expired">${esc(n.action)}</button>
			</section>`;
	}

	// Memory, for administrators: a band under the composer, on Home and in a chat. On a phone the action goes under the words, and a `short` one drops its text.
	// The slot shows one message at a time (showMemory below).
	const memoryNotice = (key) => {
		const n = D.memory[key];
		return `
			<section class="notice notice--band notice--warning notice--full nt-memory" role="status" aria-label="${esc(n.title)}">
				<span class="notice-icon">${ico("brain", 18)}</span>
				<div class="notice-body"><h2 class="notice-title">${esc(n.title)}</h2><p class="notice-text${n.short ? " phone-hide" : ""}">${esc(n.text)}</p></div>
				<button type="button" class="btn-secondary btn-sm" data-toast="In the app this opens Administration, Memory.">${esc(D.memory.action)}</button>
				<button type="button" class="btn-icon-bare btn-sm notice-close" data-memory-dismiss aria-label="${esc(D.memory.dismiss)}">${ico("x", 16)}</button>
			</section>`;
	};

	// The feature note: a note card floating at the top of the main column. --notice-w is the kit's width knob for it.
	function noteLayerHtml(text) {
		const f = D.featureNote;
		return `
			<div class="notice-layer">
				<section class="notice notice--card notice--note notice--float notice--accent" style="--notice-w: 640px" role="region" aria-label="New feature" data-testid="feature-note">
					<span class="notice-icon">${ico("sparkles", 20, 1.9)}</span>
					<div class="notice-body">
						<div class="notice-head"><h2 class="notice-title">${esc(f.title)}</h2><span class="pill pill--accent">${esc(f.tag)}</span></div>
						<p class="notice-text" data-note-text>${esc(text)}</p>
						<div class="notice-actions"><button type="button" class="btn-secondary btn-sm" data-note-action>${esc(f.action)}${ico("arrow-right", 14, 2.2)}</button></div>
					</div>
					<button type="button" class="btn-icon-bare btn-sm notice-close" data-note-dismiss aria-label="Dismiss" title="Dismiss">${ico("x", 16)}</button>
				</section>
			</div>`;
	}

	/* ======================================================================
	   Assemble the frames
	   ====================================================================== */
	$$(".app[data-build]").forEach((app, i) => {
		const [kind, device] = app.getAttribute("data-build").split("-"); // chat, home or memory (Home with the Memory notice); desktop or phone
		const phone = device === "phone";
		const p = `nt${i + 1}-`;
		let main;
		if (kind === "chat") {
			const top = phone ? "" : `<div class="main-top"><span>${esc(D.chat.project)}</span><span>/</span><strong>${esc(D.chat.title)}</strong></div>`;
			// the signed-out band is in flow, the first child of the main column; the floating notices sit in the layer
			main = `<div class="main">${bandNotice()}${top}${threadHtml()}${composerHtml(false)}<div class="notice-layer">${floatingNotice("update")}${floatingNotice("draining")}</div></div>`;
		} else if (kind === "memory") {
			main = `<div class="main">${homeHtml('<div class="nt-memory-slot" data-memory-slot></div>')}</div>`;
		} else {
			main = `<div class="main">${homeHtml()}${noteLayerHtml(D.featureNote.long)}</div>`;
		}
		if (phone) {
			app.innerHTML = phoneHeaderHtml(p, kind === "chat" ? D.chat : null) + main + overlaysHtml(p, true);
		} else {
			app.setAttribute("data-sidebar", "open");
			app.innerHTML = sidebarHtml(p, false) + railHtml(p) + main + guidesHtml() + overlaysHtml(p, false);
		}
	});

	/* ======================================================================
	   3. Behaviour
	   ====================================================================== */
	const visibleApps = (selector) => $$(selector).filter((a) => a.getClientRects().length > 0);
	function pressed(group) {
		const el = $(`[data-switches="${group}"] [aria-pressed="true"]`);
		return el ? el.getAttribute("data-value") : null;
	}

	// ---- The centre guides: where the main column's middle is.
	function syncGuides() {
		$$('.app[data-build$="desktop"]').forEach((app) => {
			const main = $(".main", app);
			$(".guide-line--main", app).style.left = `${main.offsetLeft + main.offsetWidth / 2}px`;
			$(".guide-line--screen", app).style.left = `${app.offsetWidth / 2}px`;
		});
	}

	// ---- The sidebar switch (desktop frames): open, or the collapsed rail.
	function setSidebar(value, fromSeg) {
		$$(".app[data-sidebar]").forEach((app) => {
			app.setAttribute("data-sidebar", value);
			$(".sidebar:not(.sidebar--rail)", app).hidden = value === "rail";
			$(".sidebar--rail", app).hidden = value !== "rail";
		});
		if (!fromSeg) {
			$$('[data-switches="sidebar"] .seg-option').forEach((o) => o.setAttribute("aria-pressed", String(o.getAttribute("data-value") === value)));
		}
		syncGuides();
		window.kitLog(`Sidebar ${value === "rail" ? "collapsed: the notice stays centred on the column" : "open"}`);
	}

	document.addEventListener("click", (e) => {
		const set = e.target.closest("[data-sidebar-set]");
		if (set) setSidebar(set.getAttribute("data-sidebar-set"), false);
	});

	// ---- The harness switches: the notice, the sidebar, the note length.
	document.addEventListener(
		"kit:change",
		(e) => {
			const seg = e.target.closest && e.target.closest("[data-switches]");
			if (!seg) return;
			setTimeout(() => {
				const group = seg.getAttribute("data-switches");
				if (group === "sidebar") setSidebar(pressed("sidebar"), true);
				if (group === "notice") window.kitLog(`Showing the ${pressed("notice")} notice`);
				if (group === "note-len") setNoteLength(pressed("note-len"));
			}, 0);
		},
		true
	);

	// ---- A held message keeps the update notice down (today's `held` prop: a reload would lose the message).
	const held = $("#held-switch");
	if (held) {
		held.addEventListener("change", () => {
			$$('[data-notice="update"]').forEach((el) => el.classList.toggle("nt-held", held.checked));
			window.kitLog(held.checked ? "A message is waiting: the update notice stays hidden" : "Message sent: the update notice shows");
		});
	}

	// A toast lands in the visible chat frame. The kit steps it down under a notice by itself.
	function toast(opts) {
		const app = visibleApps('.app[data-build^="chat"]')[0];
		if (app) opts.in = app;
		window.kitToast(opts);
	}

	// ---- The notices' own buttons.
	document.addEventListener("click", (e) => {
		const btn = e.target.closest("[data-notice-action]");
		if (!btn) return;
		const key = btn.getAttribute("data-notice-action");
		if (key === "update") {
			$$('[data-notice="update"]').forEach((el) => (el.hidden = true));
			toast({ text: "Reloading to the latest version…" });
			window.kitLog("Refresh: the page reloads (simulated); the notice goes");
		} else if (key === "expired") {
			toast({ text: "Opening the sign-in page…" });
			window.kitLog("Sign in again: opens /login?session=expired (simulated); the band stays until then");
		}
	});

	const fire = $("#fire-toast");
	if (fire) {
		fire.addEventListener("click", () => {
			toast({ type: "success", text: "Chat moved to “Balatoni nyaralás”", action: { label: "Undo", onClick() {} } });
			window.kitLog("A toast: it steps down under the notice and the notice stays on top");
		});
	}
	const finish = $("#finish-update");
	if (finish) {
		finish.addEventListener("click", () => {
			$$('[data-notice="draining"]').forEach((el) => (el.hidden = true));
			window.kitLog("The update finished: the notice clears itself");
		});
	}
	// The "Centre guides" checkboxes (one in each desktop topic) drive the same lines in every desktop frame.
	$$("[data-guides-toggle]").forEach((box) => {
		box.addEventListener("change", () => {
			$$("[data-guides-toggle]").forEach((other) => (other.checked = box.checked));
			$$(".app[data-sidebar]").forEach((app) => app.setAttribute("data-guides", box.checked ? "on" : "off"));
			syncGuides();
			window.kitLog(`Centre guides ${box.checked ? "on" : "off"}`);
		});
	});

	// ---- The feature note: length, dismiss, action, counter.
	function setNoteLength(value) {
		const text = value === "short" ? D.featureNote.short : D.featureNote.long;
		const guide = value === "short" ? D.featureNote.guideToday : D.featureNote.guideLimit;
		$$("[data-note-text]").forEach((el) => (el.textContent = text));
		const count = $("#note-count");
		if (count) count.textContent = `${text.length} / ${guide}`;
		window.kitLog(`Note text: ${text.length} characters`);
	}
	const count = $("#note-count");
	if (count) count.textContent = `${D.featureNote.long.length} / ${D.featureNote.guideLimit}`;

	const hideNotes = (hidden) => $$(".notice--note").forEach((el) => (el.hidden = hidden));
	function homeToast(opts) {
		const app = visibleApps('.app[data-build^="home"]')[0];
		if (app) opts.in = app;
		window.kitToast(opts);
	}
	document.addEventListener("click", (e) => {
		if (e.target.closest("[data-note-dismiss]")) {
			hideNotes(true);
			homeToast({ text: "Note dismissed", action: { label: "Undo", onClick: () => hideNotes(false) } });
			window.kitLog("Dismiss: the note is gone for this visit");
		}
		if (e.target.closest("[data-note-action]")) {
			homeToast({ text: "Opening Settings…" });
			hideNotes(true);
			window.kitLog("Open Settings: the note ends and the app navigates");
		}
	});
	const again = $("#note-again");
	if (again) {
		again.addEventListener("click", () => {
			hideNotes(false);
			window.kitLog("The note shows again");
		});
	}

	// ---- Memory: what is true (the switch), and what was dismissed. The first message not dismissed shows, so dismissing one
	// never hides another; picking a situation again starts over, as trouble that went away and came back does.
	const MEMORY_TRUE = { off: ["off"], accounts: ["accounts"], deletions: ["deletions"], all: ["off", "accounts", "deletions"], fine: [] };
	let memoryLeft = MEMORY_TRUE.accounts;
	function showMemory() {
		$$("[data-memory-slot]").forEach((slot) => {
			slot.innerHTML = memoryLeft.length ? memoryNotice(memoryLeft[0]) : "";
			window.kitIcons(slot);
		});
	}
	document.addEventListener("kit:change", (e) => {
		if (!(e.target.closest && e.target.closest("[data-memory-state]")) || !(e.detail && e.detail.value)) return;
		memoryLeft = MEMORY_TRUE[e.detail.value];
		showMemory();
	});
	document.addEventListener("click", (e) => {
		if (!e.target.closest("[data-memory-dismiss]")) return;
		memoryLeft = memoryLeft.slice(1);
		showMemory();
		window.kitLog(memoryLeft.length ? "Dismissed: the next message shows" : "Dismissed for this visit");
	});
	showMemory();

	// ---- The full-page "AlfyAI is updating" screen: the language the browser asks for.
	// Beside the page the file is an iframe with a src, and "?lang=" forces the language. In the single published
	// file, bundle.mjs inlines it as an srcdoc, which has no address to read "?lang=" from, so the switch writes the
	// language the way a browser reports it (navigator.languages) into the file's <head>, replacing an earlier hint.
	const LANGUAGE_HINT = /<script data-language-hint>[^<]*<\/script>/;
	function setMaintenanceLang(value) {
		$$(".maintenance-frame").forEach((frame) => {
			if (frame.hasAttribute("srcdoc")) {
				const hint = `<script data-language-hint>Object.defineProperty(navigator, "languages", { get: () => ["${value}"] })<\/script>`;
				frame.srcdoc = frame.getAttribute("srcdoc").replace(LANGUAGE_HINT, "").replace("<head>", `<head>${hint}`);
			} else {
				frame.src = `maintenance/index.html?lang=${value}`;
			}
		});
	}
	$$('[data-switches="mt-lang"]').forEach((seg) => {
		seg.addEventListener("click", (e) => {
			const opt = e.target.closest(".seg-option");
			if (!opt) return;
			setTimeout(() => {
				setMaintenanceLang(opt.getAttribute("data-value"));
				window.kitLog(`The browser asks for ${opt.getAttribute("data-value") === "hu" ? "Hungarian" : "English"}`);
			}, 0);
		});
	});
	// A published srcdoc starts in the visitor's own language: start it in the one the switch shows.
	if ($(".maintenance-frame[srcdoc]")) setMaintenanceLang(pressed("mt-lang") || "en");

	// ---- First paint, once the kit has built its frames.
	window.addEventListener("kit:ready", () => {
		syncGuides();
		window.addEventListener("kit:state", () => setTimeout(syncGuides, 60));
		window.addEventListener("resize", syncGuides);
	});
})();
