/* AlfyAI mockup page "prefs": Settings, the Skills page and Administration. English only in this round.

   The navigation of both pages is the kit's Section index (kit/README.md, "Section index"): Settings uses it in
   scroll mode, Administration in switch mode. This file only fills it, and holds what each page does.
   Demo data is in prefs-data.js. The app chrome around the page (sidebar, phone header, drawer, account menu)
   is the kit's too: prefs-chrome.js builds it, and nothing in it is part of this page.

   One generator builds every frame. build(root) reads three attributes from the frame's root element:
     data-page  settings | admin       which page
     data-dev   desktop | phone        which shell around it
     data-view  main | skills          (settings only) which of its two pages is open
     data-pane  a pane's id            (admin only) the pane that is open first; General when it is missing
   Sections of this file: helpers, small HTML builders, Settings, Skills, Administration, sheets and menus,
   frames and state, forms, actions, listeners. */
(function () {
	"use strict";
	const { PERSON, INSTR, SECTIONS, ASK, SCOPE, MINE, HELPERS, CODES, ADMIN_INDEX, GENERAL, USERS } = window.PREFS_DATA;
	const CHROME = window.PREFS_CHROME;
	const MEMORY = window.PREFS_MEMORY; // Administration > Memory: prefs-memory.js

	/* ---------------------------------------------------------------- helpers */
	const $ = (s, r) => (r || document).querySelector(s);
	const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
	const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	const ic = (name, size = 16, stroke = 2, cls = "") => `<i data-icon="${name}" data-size="${size}" data-stroke="${stroke}"${cls ? ` class="${cls}"` : ""}></i>`;
	const log = (m) => { if (window.kitLog) window.kitLog(m); };
	const icons = (el) => { if (window.kitIcons) window.kitIcons(el); };
	const clone = (o) => JSON.parse(JSON.stringify(o));
	const initials = (name) => name.split(/\s+/).map((w) => w.charAt(0)).join("").slice(0, 2).toUpperCase();
	const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

	/* ---------------------------------------------------------------- small HTML builders */
	const setting = (label, help, control, o = {}) => `<div class="setting${o.stack ? " setting--stack" : ""}${o.cls ? " " + o.cls : ""}"><div class="setting-text"><div class="setting-label">${label}</div>${help ? `<div class="setting-help">${help}</div>` : ""}</div><div class="setting-control">${control}</div></div>`;
	const selectCtl = (id, label, options, sel) => `<div class="select"><select id="${id}" aria-label="${esc(label)}">${options.map((o) => `<option${o === sel ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;
	const segCtl = (pref, label, options, pressed) => `<div class="seg" role="group" aria-label="${esc(label)}" data-pref="${pref}">${options.map((o) => `<button type="button" class="seg-option" aria-pressed="${o === pressed}" data-value="${esc(o)}">${esc(o)}</button>`).join("")}</div>`;
	const switchCtl = (pref, label, on) => `<button type="button" class="switch" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-pref="${pref}"></button>`;
	// a row that opens something: the whole row is a button (kit setting--link). `o.clip` cuts a long help line to one line, `o.bind` names it for bind()
	const rowLink = (label, help, end, attrs, o = {}) => `<button type="button" class="setting setting--link${o.danger ? " is-danger" : ""}" ${attrs}><span class="setting-text"><span class="setting-label">${label}</span>${help ? `<span class="setting-help${o.clip ? " truncate" : ""}"${o.bind ? ` data-bind="${o.bind}"` : ""}>${help}</span>` : ""}</span><span class="setting-end">${end ? `<span class="setting-end-text">${end}</span>` : ""}${ic("chevron-right", 16, 2)}</span></button>`;
	const field = (id, label, control, help) => `<div class="field" data-field="${id}"><label class="field-label" for="${id}">${label}</label>${control}${help ? `<p class="field-help">${help}</p>` : ""}<p class="field-error" id="${id}-e" role="alert">${ic("circle-alert", 14, 2)}<span data-msg></span></p></div>`;
	const pwControl = (id, ph, enter) => `<div class="input-wrap"><input class="input" id="${id}" type="password" autocomplete="off" data-clear${ph ? ` placeholder="${ph}"` : ""} aria-describedby="${id}-e"${enter ? ` data-enter="${enter}"` : ""}><button type="button" class="btn-icon-bare input-trailing" aria-label="Show password" aria-pressed="false" data-act="eye" data-for="${id}">${ic("eye", 18, 2, "icon-on")}${ic("eye-off", 18, 2, "icon-off")}</button></div>`;

	function sheet(id, title, desc, body, footer, w) {
		return `<div class="layer" id="${id}" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
			<div class="dialog dialog--sheet"${w ? ` style="--dialog-w: ${w}px"` : ""} role="dialog" aria-modal="true" aria-labelledby="${id}-t" tabindex="-1">
				<button type="button" class="sheet-grabber" aria-label="Close"></button>
				<div class="dialog-main"><h2 class="dialog-title" id="${id}-t">${title}</h2>${desc ? `<p class="dialog-desc" data-desc>${desc}</p>` : ""}<div class="dialog-body stack">${body}</div></div>
				${footer}
			</div></div></div>`;
	}
	const cancelBtn = `<button type="button" class="btn-secondary" data-close>Cancel</button>`;
	const foot = (ok) => `<div class="dialog-footer">${cancelBtn}${ok}</div>`;
	// a confirm that asks nothing but "are you sure": the title, text and button are filled when it opens
	const confirmLayer = (id) => `<div class="layer" id="${id}" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
		<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${id}-t" aria-describedby="${id}-d" tabindex="-1">
			<h2 class="dialog-title" id="${id}-t" data-conf-title>Are you sure?</h2><p class="dialog-desc" id="${id}-d" data-conf-text></p>
			<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-danger" data-act="conf-ok" data-conf-ok>Confirm</button></div>
		</div></div></div>`;

	function qrSVG() {
		const n = 25, s = 6, size = n * s;
		let seed = 7;
		const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
		const inFinder = (x, y) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
		let r = "";
		for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inFinder(x, y) && rnd() > 0.52) r += `<rect x="${x * s}" y="${y * s}" width="${s}" height="${s}"/>`;
		const finder = (x, y) => `<rect x="${x * s}" y="${y * s}" width="${7 * s}" height="${7 * s}"/><rect x="${(x + 1) * s}" y="${(y + 1) * s}" width="${5 * s}" height="${5 * s}" style="fill:var(--surface-page)"/><rect x="${(x + 2) * s}" y="${(y + 2) * s}" width="${3 * s}" height="${3 * s}"/>`;
		return `<svg viewBox="0 0 ${size} ${size}" width="168" height="168" fill="currentColor" shape-rendering="crispEdges" role="img" aria-label="QR code (placeholder)">${r}${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}</svg>`;
	}

	/* ---------------------------------------------------------------- Settings: the sections of the one scrolling page */
	function secAccount(p) {
		return `<div class="card">
			<div class="setting setting--center"><div class="pf-photo-row"><span class="avatar avatar--lg" data-bind="initial">A</span><div class="setting-text"><div class="setting-label">Photo</div><div class="setting-help">Shown next to your name.</div></div></div><div class="setting-control"><button type="button" class="btn-secondary btn-sm" data-open="${p}-photo">Change</button></div></div>
			<div class="setting setting--stack"><div class="setting-text"><label class="setting-label" for="${p}-name">Name</label><div class="setting-help">How Alfy greets you.</div></div><div class="setting-control"><div class="input-wrap pf-name"><input class="input" id="${p}-name" value="${esc(PERSON.name)}" autocomplete="off" data-name-input data-enter="name-commit"><span class="input-status" data-saved aria-live="polite"></span></div></div></div>
			${rowLink("Email", `<span data-bind="email">${PERSON.email}</span>`, "Change", `data-open="${p}-email"`)}
			${rowLink("Password", "Last changed 3 months ago.", "Change password", `data-open="${p}-pass"`)}
			<div class="setting setting--center"><div class="setting-text"><div class="setting-label">Two-step sign-in</div><div class="setting-help">Ask for a code from your phone when you sign in.</div></div><div class="setting-control"><span class="pill pill--neutral" data-ts-pill>Off</span><button type="button" class="btn-secondary btn-sm" data-open="${p}-ts" data-act="ts-open" data-ts-btn>Turn on</button></div></div>
		</div>`;
	}
	function secPreferences(p) {
		return `<div class="card">
			${setting("Default model", "Used when you haven't picked one for a chat.", selectCtl(`${p}-model`, "Default model", ["System default: Alfy", "Alfy Quick", "Alfy Thorough"]), { stack: true })}
			${setting("Conversation style", "How Alfy answers by default.", selectCtl(`${p}-style`, "Conversation style", ["Alfy", "Concise", "Warm", "Formal"]), { stack: true })}
			${setting("Appearance", "Follows your device unless you pick one.", segCtl("appearance", "Appearance", ["System", "Light", "Dark"], "System"), { stack: true })}
			${setting("Interface language", "Menus and buttons. Chat titles have their own setting.", segCtl("lang", "Interface language", ["English", "Magyar"], "English"), { stack: true })}
			${setting("Title language", "The language new chat titles are written in.", segCtl("title-lang", "Title language", ["Automatic", "English", "Magyar"], "Automatic"), { stack: true })}
			${setting("Time zone", "Lets Alfy know your local date and time.", `<div class="select"><select id="${p}-tz" aria-label="Time zone"><optgroup label="This device"><option>Europe/Budapest (UTC+01:00)</option></optgroup><optgroup label="Other zones"><option>Europe/London (UTC+00:00)</option><option>Europe/Berlin (UTC+01:00)</option><option>America/New_York (UTC-05:00)</option></optgroup></select></div>`, { stack: true })}
			${setting("Send with Enter", "Enter sends your message. Shift+Enter starts a new line.", switchCtl("send-enter", "Send with Enter", false), { cls: "phone-hide" })}
		</div>`;
	}
	function secReadAloud(p) {
		return `<div class="card">
			${setting("English voice", "", selectCtl(`${p}-ven`, "English voice", ["Imogen · British woman", "Rupert · British man", "Savannah · American woman", "Wyatt · American man"]), { stack: true })}
			${setting("Hungarian voice", "", selectCtl(`${p}-vhu`, "Hungarian voice", ["Berta · Hungarian woman", "Imre · Hungarian man"]), { stack: true })}
			${setting("Default speed", "Every reading starts at this speed.", segCtl("speed", "Default speed", ["0.75×", "1×", "1.25×", "1.5×"], "1×"), { stack: true })}
			${setting("Your voices", "Tune a voice of your own.", `<button type="button" class="btn-secondary btn-sm" data-toast="Opens the new voice editor">New voice</button>`, { cls: "setting--center" })}
		</div>`;
	}
	function secAssistant(p) {
		return `<div class="card">
			<div class="setting setting--center"><div class="setting-text"><div class="setting-label">Learn from our chats</div><div class="setting-help">Alfy remembers things you tell it, like your tastes and plans.</div><button type="button" class="link link--sm" data-toast="Opens Memory in the Knowledge Base">See what Alfy remembers${ic("chevron-right", 14, 2)}</button></div><div class="setting-control">${switchCtl("memory", "Learn from our chats", true)}</div></div>
			${rowLink("Instructions", esc(INSTR), "", `data-open="${p}-instr"`, { clip: true, bind: "instr" })}
			${rowLink("Skills", `<span data-sum="skillsline">Your skills · 2 on</span>`, "", 'data-act="open-skills"')}
			${setting("Pictures and videos", "Alfy makes them when you ask. The ones you have stay.", switchCtl("media", "Pictures and videos", true), { cls: "setting--center" })}
		</div>`;
	}
	function secActivity() {
		return `<div class="card"><div class="card-head"><div><div class="card-title">This month</div></div></div>
			<div class="stat-row pf-stats"><div class="stat"><span class="stat-num">286</span><span class="stat-label">Messages</span></div><div class="stat"><span class="stat-num">31</span><span class="stat-label">Conversations</span></div><div class="stat"><span class="stat-num">$3.40</span><span class="stat-label">Cost</span></div></div>
			${rowLink("See details", "Models, trends and your full history.", "", 'data-toast="Opens the full Your activity view"')}
		</div>`;
	}
	function secConnections() {
		const row = (name, icon, meta, ok) => `<div class="list-row"><button type="button" class="list-main" data-toast="Opens ${name}"><span class="list-lead">${ic(icon, 18, 1.75)}</span><span class="list-text"><span class="list-title">${name}</span><span class="list-meta">${meta}</span></span></button><div class="list-trail"><span class="pill ${ok ? "pill--success" : "pill--neutral"}">${ok ? "Connected" : "Not connected"}</span></div></div>`;
		return `<div class="card card--flush"><div class="list">${row("Google", "mail", "Calendar and mail", true)}${row("Plex", "play", "Your home media server", true)}${row("Bosch bikes", "globe", "Rides and bike status", false)}</div></div>`;
	}
	function secPrivacy(p) {
		return `<div class="stack">
			<div class="card">
				${rowLink("Privacy policy", "What is stored, for how long, and who can see it.", "", 'data-toast="Opens the privacy policy"')}
				${rowLink("Import from ChatGPT", "Bring your old chats across and carry on.", "", 'data-toast="Opens the ChatGPT import"')}
				${rowLink("Download my data", "A ZIP of your chats, documents and memories.", "", `data-open="${p}-conf-download"`)}
			</div>
			<div class="card"><div class="card-head"><div><div class="card-title">Can't be undone</div><div class="card-desc">Each one asks for your password first.</div></div></div>
				${rowLink("Clear memory", "Alfy forgets what it remembered. Your chats stay.", "", `data-open="${p}-conf-memory"`)}
				${rowLink("Clear workspace", "Removes your chats, documents and files. You'll be signed out.", "", `data-open="${p}-conf-workspace"`)}
				${rowLink("Delete account", "Permanently deletes your account and everything in it.", "", `data-open="${p}-conf-delete"`, { danger: true })}
			</div>
		</div>`;
	}
	// the index: seven sections, then (for admins) a separator and a link that leaves the page. The kit leaves that link alone
	// and adds the phone's "current section" button itself.
	function settingsIndex() {
		const item = (s) => `<a class="section-index-item" href="#${s.id}">${ic(s.icon, 18, 1.9)}<span class="section-index-label">${s.name}</span></a>`;
		return `<nav class="section-index" data-section-index data-mode="scroll" aria-label="Settings sections">
			<div class="section-index-list">${SECTIONS.map(item).join("")}
				<div class="section-index-sep settings-admin-link" role="separator"></div>
				<a class="section-index-item settings-admin-link" href="#admin" data-goto-topic="admin">${ic("shield-check", 18, 1.9)}<span class="section-index-label">Administration</span>${ic("chevron-right", 16, 2, "section-index-go")}</a>
			</div></nav>`;
	}
	function settingsSections(p) {
		const body = { account: secAccount(p), preferences: secPreferences(p), readaloud: secReadAloud(p), assistant: secAssistant(p), activity: secActivity(), connections: secConnections(), privacy: secPrivacy(p) };
		return SECTIONS.map((s) => `<section data-section="${s.id}" aria-labelledby="${p}-h-${s.id}"><h2 class="section-heading" id="${p}-h-${s.id}">${s.name}</h2><p class="section-lede">${s.lede}</p>${body[s.id]}</section>`).join("");
	}
	const settingsPage = (p) => `<div class="page-shell page-shell--index" data-page-view="main"><h1 class="page-title">Settings</h1><div class="section-layout">${settingsIndex()}<div class="section-body">${settingsSections(p)}</div></div></div>`;

	/* ---------------------------------------------------------------- the Skills page (Settings, Assistant, Skills) */
	function skillsPage(p) {
		return `<div class="page-shell page-shell--sub" data-page-view="skills" hidden aria-labelledby="${p}-h-skills">
			<div class="page-back"><button type="button" class="btn-ghost" data-act="back">${ic("chevron-left", 18, 2)}<span>Settings</span></button></div>
			<div class="page-head"><div class="page-head-text"><h1 class="section-heading" id="${p}-h-skills">Skills</h1><p class="section-lede">Skills teach Alfy a way of working. Call one with $ or /skill in a chat.</p></div><button type="button" class="btn-primary" data-open="${p}-skill" data-act="skill-new">${ic("plus", 16, 2)}New skill</button></div>
			<div class="pf-block"><div class="section-head pf-block-title"><span class="section-title">Your skills</span><span class="section-count" data-count-mine>0</span></div><div class="card card--flush"><div class="list" data-list="mine"></div></div></div>
			<div class="pf-block"><div class="section-head pf-block-title"><span class="section-title">Built-in helpers</span><span class="section-count">${HELPERS.length}</span></div><div class="card card--flush"><div class="list" data-list="helpers"></div></div></div>
		</div>`;
	}
	function skillRow(p, s, kind) {
		const mine = kind === "mine";
		const inner = `<span class="list-lead">${ic(s.icon, 18, 1.75)}</span><span class="list-text"><span class="list-title">${esc(s.name)}</span><span class="list-meta">${esc(s.desc)}</span></span>`;
		const main = mine ? `<button type="button" class="list-main" data-open="${p}-skill" data-act="skill-edit" data-skill="${s.id}">${inner}</button>` : `<div class="list-main list-main--static">${inner}</div>`;
		return `<div class="list-row${s.on ? "" : " is-off"}">${main}<div class="list-trail"><button type="button" class="switch" role="switch" aria-checked="${s.on}" aria-label="${esc(s.name)}" data-skill-switch="${s.id}" data-kind="${kind}"></button><button type="button" class="btn-icon-bare btn-sm" data-menu="${p}-${mine ? "skill" : "helper"}-menu" data-skill="${s.id}" data-kind="${kind}" aria-haspopup="menu" aria-expanded="false" aria-label="Options for ${esc(s.name)}">${ic("ellipsis", 18, 2)}</button></div></div>`;
	}
	function renderSkills(root) {
		const sk = root._s.sk, p = root.dataset.ctx;
		const mine = $('[data-list="mine"]', root), helpers = $('[data-list="helpers"]', root);
		if (!mine) return;
		mine.innerHTML = sk.mine.length
			? sk.mine.map((s) => skillRow(p, s, "mine")).join("")
			: `<div class="empty empty--compact"><span class="empty-icon">${ic("wand-sparkles", 20, 1.75)}</span><p class="empty-title">No skills yet</p><p class="empty-text">A skill is a way of working you can call in any chat.</p><div class="empty-actions"><button type="button" class="btn-secondary btn-sm" data-open="${p}-skill" data-act="skill-new">New skill</button></div></div>`;
		helpers.innerHTML = sk.helpers.map((s) => skillRow(p, s, "helper")).join("");
		$("[data-count-mine]", root).textContent = String(sk.mine.length);
		icons(mine); icons(helpers);
		updateSummaries(root);
	}

	/* ---------------------------------------------------------------- Administration: the index, System > General, Users, Memory (prefs-memory.js), and a title and one line for the rest */
	// every pane in index order; the panes of a group that is drawn on another page carry that page's name (`drawn`)
	const adminPanes = () => ADMIN_INDEX.flatMap((e) => (e.group ? e.items.map((x) => ({ ...x, drawn: e.drawn })) : [e]));
	function adminIndex(p) {
		const first = adminPanes()[0].id;
		const count = (e) => (e.count ? `<span class="section-index-count" data-count-${e.id}>${window.kit.count(e.count)}</span>` : "");
		// sub-items of a group have no icon; the group heading is not a link
		const sub = (e) => `<a class="section-index-item" href="#${e.id}"${e.id === first ? ' aria-current="true"' : ""}><span class="section-index-label">${esc(e.name)}</span>${count(e)}</a>`;
		const top = (e) => `<a class="section-index-item" href="#${e.id}">${ic(e.icon, 18, 1.9)}<span class="section-index-label">${esc(e.name)}</span>${count(e)}</a>`;
		const parts = ADMIN_INDEX.map((e) => (e.group
			? `<div class="section-index-group" role="group" aria-labelledby="${p}-grp-${slug(e.group)}"><div class="section-index-group-label" id="${p}-grp-${slug(e.group)}">${e.group}</div>${e.items.map(sub).join("")}</div>`
			: top(e)));
		return `<nav class="section-index" data-section-index data-mode="switch" aria-label="Administration sections"><div class="section-index-list">${parts.join("")}</div></nav>`;
	}
	function adminGeneral(p, e) {
		return `<section data-section="general" aria-labelledby="${p}-h-general"><h2 class="section-heading" id="${p}-h-general">${e.name}</h2><p class="section-lede">${e.lede}</p>
			<div class="card">
				<div class="setting setting--center"><div class="setting-text"><div class="setting-label">Composer commands</div><div class="setting-help">Show the command list when someone types / in a chat.</div><code class="setting-key">${GENERAL.commands.key}</code></div><div class="setting-control">${switchCtl("admin-commands", "Composer commands", GENERAL.commands.on)}</div></div>
				<div class="setting setting--stack"><div class="setting-text"><label class="setting-label" for="${p}-version">App version badge</label><div class="setting-help">Leave empty to show the real version. A value replaces the badge without publishing an update.</div><code class="setting-key">${GENERAL.version.key}</code></div><div class="setting-control"><input class="input pf-version" id="${p}-version" value="${esc(GENERAL.version.value)}" placeholder="Real version" autocomplete="off" data-admin-version></div></div>
			</div>
			<div class="toolbar toolbar--dock" data-savebar role="status" hidden><span class="toolbar-count">Unsaved changes</span><button type="button" class="btn-secondary btn-sm" data-act="general-discard">Discard</button><button type="button" class="btn-primary btn-sm" data-act="general-save">Save</button></div>
		</section>`;
	}
	function adminUsers(p, e) {
		return `<section data-section="users" aria-labelledby="${p}-h-users" hidden>
			<div class="page-head"><div class="page-head-text"><h2 class="section-heading" id="${p}-h-users">${e.name}</h2><p class="section-lede" data-users-summary>${e.lede}</p></div><button type="button" class="btn-primary" data-open="${p}-user-new" data-act="user-new">${ic("plus", 16, 2)}Add person</button></div>
			<div class="list-tools pf-tools">
				<div class="search"><i data-icon="search" data-stroke="1.8"></i><input type="search" placeholder="Search by name or email" aria-label="Search people" data-users-search><button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div>
				<div class="seg" role="group" aria-label="Show" data-users-filter><button type="button" class="seg-option" aria-pressed="true" data-value="all">Everyone</button><button type="button" class="seg-option" aria-pressed="false" data-value="admins">Admins</button></div>
			</div>
			<div class="card card--flush"><div class="list" data-users-list></div></div>
		</section>`;
	}
	// the panes that are only a title and one line: the point of this round is the navigation
	function adminPlain(p, e) {
		const [icon, title, text] = e.drawn
			? ["chart-column", "Drawn on its own page", `All five Analytics panes are drawn in full on the ${e.drawn} page.`]
			: ["layout-list", "Same content as today", "This round redraws the navigation and two panes. The rest moves in unchanged."];
		return `<section data-section="${e.id}" aria-labelledby="${p}-h-${e.id}" hidden><h2 class="section-heading" id="${p}-h-${e.id}">${esc(e.name)}</h2><p class="section-lede">${e.lede}</p><div class="empty empty--compact"><span class="empty-icon">${ic(icon, 20, 1.75)}</span><p class="empty-title">${title}</p><p class="empty-text">${text}</p></div></section>`;
	}
	function adminPage(p) {
		const panes = adminPanes().map((e) => (e.id === "general" ? adminGeneral(p, e) : e.id === "users" ? adminUsers(p, e) : e.id === "memory" ? MEMORY.pane(p) : adminPlain(p, e))).join("");
		return `<div class="page-shell page-shell--index" data-page-view="main"><div class="page-back"><a class="btn-ghost" href="#structure" data-goto-topic="structure">${ic("chevron-left", 18, 2)}<span>Settings</span></a></div><h1 class="page-title">Administration</h1>
			<div class="section-layout">${adminIndex(p)}<div class="section-body">${panes}</div></div></div>`;
	}
	function userRow(u) {
		const two = u.twoStep ? `<span class="pill pill--success"><span class="pill-dot"></span>Two-step on</span>` : `<span class="pill pill--neutral">Two-step off</span>`;
		return `<div class="list-row"><button type="button" class="list-main" data-act="user-open" data-user="${u.id}"><span class="avatar avatar--md">${esc(initials(u.name))}</span><span class="list-text"><span class="list-title"><span class="pf-person">${esc(u.name)}${u.me ? ' <span class="pf-you">you</span>' : ""}${u.admin ? ' <span class="pill pill--accent">Admin</span>' : ""}</span></span><span class="list-meta">Last seen ${esc(u.seen)}</span></span></button><div class="list-trail">${two}</div></div>`;
	}
	function renderUsers(root) {
		const a = root._s.admin, list = $("[data-users-list]", root);
		if (!list) return;
		const q = a.q.trim().toLowerCase();
		const rows = a.users.filter((u) => (a.filter === "all" || u.admin) && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)));
		list.innerHTML = rows.length ? rows.map(userRow).join("") : `<div class="empty empty--compact"><span class="empty-icon">${ic("search", 20, 1.75)}</span><p class="empty-title">No one matches</p><p class="empty-text">Try another name, or show everyone.</p></div>`;
		icons(list);
		const admins = a.users.filter((u) => u.admin).length;
		$$("[data-users-summary]", root).forEach((n) => (n.textContent = a.users.length + " people · " + admins + (admins === 1 ? " admin" : " admins")));
		$$("[data-count-users]", root).forEach((n) => (n.textContent = String(a.users.length)));
	}
	// the person's sheet: filled each time it opens, and again after each change inside it
	function fillUser(root) {
		const a = root._s.admin, u = a.users.find((x) => x.id === a.openId), p = root.dataset.ctx, L = document.getElementById(p + "-user");
		if (!u) return;
		$("#" + p + "-user-t").textContent = u.name;
		$("[data-desc]", L).textContent = u.email;
		const me = u.me;
		$("[data-user-body]", L).innerHTML = `
			<div class="stat-row pf-stats"><div class="stat"><span class="stat-num">${u.messages}</span><span class="stat-label">Messages</span></div><div class="stat"><span class="stat-num">${u.chats}</span><span class="stat-label">Conversations</span></div><div class="stat"><span class="stat-num">${u.sessions}</span><span class="stat-label">Signed in on</span></div></div>
			<p class="secondary">Joined ${esc(u.joined)}. Last seen ${esc(u.seen)}. Uses ${esc(u.model)} the most.</p>
			<div>
				${setting("Role", me ? "This is your own account." : u.admin ? "Can read every chat's details, change models for everyone and delete accounts." : "Uses Alfy. Cannot change settings for others.", `<span class="pill ${u.admin ? "pill--accent" : "pill--neutral"}">${u.admin ? "Admin" : "Member"}</span><button type="button" class="btn-secondary btn-sm" data-open="${root.dataset.ctx}-conf" data-act="user-role"${me ? " disabled" : ""}>${u.admin ? "Make member" : "Make admin"}</button>`, { cls: "setting--center" })}
				${setting("Two-step sign-in", u.twoStep ? "Turning it off lets them sign in with a password alone." : "They have not turned it on.", u.twoStep ? `<span class="pill pill--success"><span class="pill-dot"></span>On</span><button type="button" class="btn-secondary btn-sm" data-act="user-twostep-off">Turn off</button>` : `<span class="pill pill--neutral">Off</span>`, { cls: "setting--center" })}
				${setting("Picture filter", "Blocks explicit pictures. Switch it off to exempt this person.", switchCtl("user-filter", "Picture filter", u.pictureFilter), { cls: "setting--center" })}
				${setting("Signed in on", "Signing out ends every session this person has.", `<span class="small muted">${u.sessions} ${u.sessions === 1 ? "device" : "devices"}</span><button type="button" class="btn-secondary btn-sm" data-act="user-signout"${u.sessions ? "" : " disabled"}>Sign out everywhere</button>`, { cls: "setting--center" })}
			</div>`;
		const rm = $("[data-user-remove]", L);
		rm.disabled = !!me;
		icons(L);
	}
	function adminLayers(p) {
		const user = sheet(`${p}-user`, "Person", "email", `<div data-user-body></div>`,
			`<div class="dialog-footer"><button type="button" class="btn-danger" data-open="${p}-conf" data-act="user-remove" data-user-remove>Remove person</button><button type="button" class="btn-primary" data-close>Done</button></div>`);
		const add = sheet(`${p}-user-new`, "Add a person", "They can change their name and password afterwards. There is no invite email: hand them the password yourself.",
			field(`${p}-un-name`, "Name", `<input class="input" id="${p}-un-name" autocomplete="off" data-clear placeholder="Optional">`) +
			field(`${p}-un-mail`, "Email address", `<input class="input" id="${p}-un-mail" type="email" autocomplete="off" data-clear placeholder="name@example.com" aria-describedby="${p}-un-mail-e">`) +
			field(`${p}-un-pw`, "Password", pwControl(`${p}-un-pw`, "At least 8 characters", "user-save")) +
			`<button type="button" class="btn-ghost btn-sm self-start" data-act="user-gen">${ic("wand-sparkles", 16, 2)}Make a password for me</button>` +
			`<div class="field"><span class="field-label">Role</span><div class="seg" role="group" aria-label="Role" data-pref="new-role"><button type="button" class="seg-option" aria-pressed="true" data-value="Member">Member</button><button type="button" class="seg-option" aria-pressed="false" data-value="Admin">Admin</button></div><p class="field-help">An admin can read every chat's details, change models for everyone and delete accounts.</p></div>`,
			foot(`<button type="button" class="btn-primary" data-act="user-save">Add person</button>`), 520);
		return user + add + confirmLayer(`${p}-conf`) + MEMORY.layers(p);
	}

	/* ---------------------------------------------------------------- Settings: sheets, confirms and menus */
	function settingsLayers(p) {
		const photo = sheet(`${p}-photo`, "Profile photo", "Zoom to fit. Only the circle is shown.",
			`<div class="pf-crop"><div class="pf-crop-ring"><span class="pf-crop-img" data-zoom-target data-bind="initial">A</span></div></div>
			<div class="field"><label class="field-label" for="${p}-zoom">Zoom</label><input class="range" id="${p}-zoom" type="range" min="100" max="220" value="120" data-zoom></div>
			<button type="button" class="btn-ghost btn-sm self-start" data-act="photo-remove">Remove photo</button>`,
			foot(`<button type="button" class="btn-primary" data-act="photo-save">Save</button>`));
		const email = sheet(`${p}-email`, "Change email", "We'll use the new address to sign you in.",
			field(`${p}-em-new`, "New email address", `<input class="input" id="${p}-em-new" type="email" autocomplete="off" data-clear placeholder="name@example.com" aria-describedby="${p}-em-new-e">`) +
			field(`${p}-em-pw`, "Password", pwControl(`${p}-em-pw`, "", "email-save"), "To confirm it's you."),
			foot(`<button type="button" class="btn-primary" data-act="email-save">Save email</button>`));
		const pass = sheet(`${p}-pass`, "Change password", "Use at least 8 characters.",
			field(`${p}-pw-cur`, "Current password", pwControl(`${p}-pw-cur`)) +
			field(`${p}-pw-new`, "New password", pwControl(`${p}-pw-new`, "At least 8 characters")) +
			field(`${p}-pw-rep`, "Repeat new password", pwControl(`${p}-pw-rep`, "", "pass-save")),
			foot(`<button type="button" class="btn-primary" data-act="pass-save">Change password</button>`));
		const ts = sheet(`${p}-ts`, "Turn on two-step sign-in", "",
			`<p class="small muted" data-ts-label>Step 1 of 3</p>
			<div class="stack" data-ts-step="1"><p class="secondary">Scan this code with an authenticator app, like Google Authenticator.</p><div class="pf-qr">${qrSVG()}</div>
				<div class="field"><span class="field-label">Can't scan it? Type this key instead</span><div class="row between"><code class="pf-key">JBSW Y3DP EHPK 3PXP</code><button type="button" class="btn-secondary btn-sm" data-toast="Key copied" data-toast-type="success">Copy</button></div></div></div>
			<div class="stack" data-ts-step="2" hidden><p class="secondary">Enter the 6-digit code your app shows now.</p>${field(`${p}-ts-code`, "6-digit code", `<input class="input input--code" id="${p}-ts-code" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="123456" data-enter="ts-verify" aria-describedby="${p}-ts-code-e">`)}</div>
			<div class="stack" data-ts-step="3" hidden><p class="secondary">Keep these somewhere safe. Each code works once if you lose your phone. We won't show them again.</p><div class="pf-codes" role="list" aria-label="Backup codes">${CODES.map((c) => `<span role="listitem">${c}</span>`).join("")}</div>
				<div class="row"><button type="button" class="btn-secondary btn-sm" data-toast="Codes copied" data-toast-type="success">${ic("copy", 16, 2)}Copy codes</button><button type="button" class="btn-secondary btn-sm" data-toast="Codes saved to your downloads" data-toast-type="success">${ic("download", 16, 2)}Download</button></div>
				<label class="check"><input type="checkbox" class="checkbox" data-ts-saved><span>I've saved these codes</span></label></div>`,
			`<div class="dialog-footer" data-ts-foot="1">${cancelBtn}<button type="button" class="btn-primary" data-act="ts-next">Next</button></div>
			<div class="dialog-footer" data-ts-foot="2" hidden><button type="button" class="btn-secondary" data-act="ts-back">Back</button><button type="button" class="btn-primary" data-act="ts-verify">Turn on</button></div>
			<div class="dialog-footer" data-ts-foot="3" hidden><button type="button" class="btn-primary" data-act="ts-done" disabled>Done</button></div>`);
		const instr = sheet(`${p}-instr`, "Instructions", "Alfy follows these in every chat. A project's own instructions come first inside that project.",
			`<div class="field"><label class="field-label" for="${p}-instr-t">Your instructions</label><textarea class="textarea" id="${p}-instr-t" rows="6" maxlength="1500">${esc(INSTR)}</textarea><div class="field-count"><span data-count>${INSTR.length}</span> / 1500</div></div>`,
			foot(`<button type="button" class="btn-primary" data-act="instr-save">Save</button>`));
		const conf = (kind, title, desc, btn, danger) => `<div class="layer" id="${p}-conf-${kind}" data-kind="${kind}" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
			<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}-conf-${kind}-t" aria-describedby="${p}-conf-${kind}-d" tabindex="-1">
				<h2 class="dialog-title" id="${p}-conf-${kind}-t">${title}</h2><p class="dialog-desc" id="${p}-conf-${kind}-d">${desc}</p>
				<div class="dialog-body">${field(`${p}-conf-${kind}-pw`, "Password", pwControl(`${p}-conf-${kind}-pw`, "", "priv-confirm"))}</div>
				<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="${danger ? "btn-danger" : "btn-primary"}" data-act="priv-confirm">${btn}</button></div>
			</div></div></div>`;
		const confs = conf("download", "Download my data", "We'll prepare a ZIP of your chats, documents, memories and files. Enter your password to start.", "Download", false) +
			conf("memory", "Clear memory", "Alfy forgets what it remembered about you, and your uploaded and generated documents are removed. Your chats stay. This can't be undone.", "Clear memory", true) +
			conf("workspace", "Clear workspace", "This removes your chats, documents, memory and files. You keep your login and profile, and you'll be signed out. This can't be undone.", "Clear workspace", true) +
			conf("delete", "Delete account", "This permanently deletes your account and everything in it. This can't be undone.", "Delete account", true);
		const skill = sheet(`${p}-skill`, "New skill", "Teach Alfy a way of working.",
			field(`${p}-sk-name`, "Name", `<input class="input" id="${p}-sk-name" maxlength="60" autocomplete="off" placeholder="Meeting critic" aria-describedby="${p}-sk-name-e">`) +
			field(`${p}-sk-desc`, "What it does", `<input class="input" id="${p}-sk-desc" maxlength="120" autocomplete="off" placeholder="A short reminder of its purpose">`) +
			field(`${p}-sk-instr`, "Instructions", `<textarea class="textarea" id="${p}-sk-instr" rows="4" maxlength="2000" placeholder="What should Alfy do?" aria-describedby="${p}-sk-instr-e"></textarea><div class="field-count"><span data-count>0</span> / 2000</div>`) +
			field(`${p}-sk-when`, "When should Alfy use it?", `<textarea class="textarea" id="${p}-sk-when" rows="2" placeholder="One example per line"></textarea>`) +
			`<button type="button" class="link link--muted self-start" aria-expanded="false" aria-controls="${p}-sk-more" data-more>${ic("chevron-right", 16, 2, "link-chevron")}<span>More options</span></button>
			<div class="cols-2" id="${p}-sk-more" hidden>
				${field(`${p}-sk-ask`, "Before acting", `<div class="select"><select id="${p}-sk-ask">${ASK.map((o) => `<option value="${o[0]}">${o[1]}</option>`).join("")}</select></div>`)}
				${field(`${p}-sk-scope`, "What it can read", `<div class="select"><select id="${p}-sk-scope">${SCOPE.map((o) => `<option value="${o[0]}">${o[1]}</option>`).join("")}</select></div>`)}
			</div>`,
			foot(`<button type="button" class="btn-primary" data-act="skill-save">Save skill</button>`), 560);
		const del = `<div class="layer" id="${p}-skill-del" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
			<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}-skill-del-t" aria-describedby="${p}-skill-del-d" tabindex="-1">
				<h2 class="dialog-title" id="${p}-skill-del-t">Delete skill</h2><p class="dialog-desc" id="${p}-skill-del-d" data-del-text>Delete this skill? Alfy will stop using it.</p>
				<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-danger" data-act="skill-del-confirm">Delete</button></div>
			</div></div></div>`;
		const menus = `<div class="menu menu--sheet menu--end" id="${p}-skill-menu" role="menu" aria-label="Skill options" hidden>
				<button type="button" class="menu-item" role="menuitem" data-open="${p}-skill" data-act="skill-menu-edit">${ic("pencil", 16, 2)}<span class="menu-text">Edit</span></button>
				<button type="button" class="menu-item" role="menuitem" data-act="skill-menu-dup">${ic("copy", 16, 2)}<span class="menu-text">Duplicate</span></button>
				<div class="menu-sep" role="separator"></div>
				<button type="button" class="menu-item menu-item--danger" role="menuitem" data-open="${p}-skill-del" data-act="skill-menu-del">${ic("trash-2", 16, 2)}<span class="menu-text">Delete</span></button>
			</div>
			<div class="menu menu--sheet menu--end" id="${p}-helper-menu" role="menu" aria-label="Helper options" hidden>
				<button type="button" class="menu-item" role="menuitem" data-open="${p}-skill" data-act="helper-make">${ic("copy", 16, 2)}<span class="menu-text">Make my version</span></button>
			</div>`;
		return photo + email + pass + ts + instr + confs + skill + del + menus;
	}

	/* ---------------------------------------------------------------- frames and state */
	function themeLabel() {
		const t = window.kit && window.kit.state ? window.kit.state.theme : "system";
		return t === "dark" ? "Dark" : t === "light" ? "Light" : "System";
	}
	function updateSummaries(root) {
		const n = root._s.sk.mine.filter((x) => x.on).length;
		$$('[data-sum="skillsline"]', root).forEach((el) => (el.textContent = "Your skills · " + n + " on"));
	}
	function syncAppearance() {
		const label = themeLabel();
		$$('.seg[data-pref="appearance"] .seg-option').forEach((o) => o.setAttribute("aria-pressed", String(o.dataset.value === label)));
	}
	function bind(root, key, val) { $$(`[data-bind="${key}"]`, root).forEach((el) => (el.textContent = val)); }
	const topicOf = (root) => { const t = root.closest("section[data-topic]"); return t ? t.dataset.topic : ""; };
	const currentSection = (root) => { const nav = $("[data-section-index]", root); const ix = nav && window.kitSectionIndex ? window.kitSectionIndex(nav) : null; return ix ? ix.current : ""; };
	// the address the real app would show: one per section, one for the Skills page, one per Administration pane
	function addrOf(root) {
		const s = root._s;
		if (s.page === "admin") return "/admin#" + currentSection(root);
		return s.view === "skills" ? "/settings/skills" : "/settings#" + currentSection(root);
	}
	function showAddr(root, logIt) {
		const a = addrOf(root);
		if (logIt) log("Address: " + a);
		$$(`.pf-addr[data-topic="${topicOf(root)}"]`).forEach((n) => (n.textContent = a));
	}
	function render(root) {
		const s = root._s;
		$$("[data-page-view]", root).forEach((el) => { el.hidden = el.dataset.pageView !== s.view; });
		updateSummaries(root);
	}
	// Settings has two pages: the long one, and Skills. Going into Skills keeps the scroll place for the way back.
	function go(root, view) {
		const s = root._s, sc = $(".main-scroll", root);
		if (view === "skills") s.scroll = sc.scrollTop;
		s.view = view;
		render(root);
		sc.scrollTop = view === "main" && s.scroll != null ? s.scroll : 0;
		showAddr(root, true);
	}
	// a topic about one pane starts on it: the index and the panes say so before the kit reads them
	function openPane(root, id) {
		$$(".section-index-item", root).forEach((a) => (a.getAttribute("href") === "#" + id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
		$$("[data-section]", root).forEach((pane) => (pane.hidden = pane.dataset.section !== id));
	}
	function build(root) {
		const p = root.dataset.ctx, dev = root.dataset.dev, page = root.dataset.page || "settings";
		root.classList.add("pf-root");
		root._s = {
			page, name: PERSON.name, email: PERSON.email, lang: "English", memory: true, instr: INSTR, ts: false, menu: null,
			view: root.dataset.view || "main", scroll: null,
			sk: { mine: clone(MINE), helpers: clone(HELPERS), editing: null, delId: null },
			admin: { users: clone(USERS), q: "", filter: "all", openId: null, pending: null, commands: GENERAL.commands.on, version: GENERAL.version.value, saved: { commands: GENERAL.commands.on, version: GENERAL.version.value } },
		};
		const body = page === "admin" ? adminPage(p) : settingsPage(p) + skillsPage(p);
		const layers = page === "admin" ? adminLayers(p) : settingsLayers(p);
		root.innerHTML = `${CHROME.before(p, dev, PERSON, page === "admin" ? "Administration" : "Settings")}<div class="main"><div class="main-scroll">${body}</div></div>${layers}${CHROME.after(p, dev, PERSON)}`;
		if (page === "admin") {
			renderUsers(root);
			MEMORY.render(root);
			if (root.dataset.pane) openPane(root, root.dataset.pane);
		} else renderSkills(root);
		render(root);
	}

	/* ---------------------------------------------------------------- forms */
	function setErr(fieldEl, msg) {
		if (!fieldEl) return;
		fieldEl.classList.toggle("is-invalid", !!msg);
		const m = $("[data-msg]", fieldEl);
		if (m) m.textContent = msg || "";
		$$(".input, .textarea, select", fieldEl).forEach((c) => c.setAttribute("aria-invalid", msg ? "true" : "false"));
	}
	const fieldOf = (L, id) => $(`[data-field="${id}"]`, L);
	function focusFirstInvalid(L) { const f = $(".field.is-invalid .input, .field.is-invalid .textarea, .field.is-invalid select", L); if (f) f.focus(); }
	function flash(tick, text, bad) {
		clearTimeout(tick._t);
		tick.innerHTML = (bad ? "" : ic("check", 14, 2.4)) + `<span>${esc(text)}</span>`;
		icons(tick);
		tick.classList.toggle("is-error", !!bad);
		tick.classList.add("is-shown");
		tick._t = setTimeout(() => tick.classList.remove("is-shown"), 2600);
	}
	function commitName(root, input) {
		if (!root) return;
		const s = root._s, v = input.value.trim(), tick = $("[data-saved]", input.parentElement);
		if (!v) { input.value = s.name; flash(tick, "Can't be empty", true); return; }
		if (v === s.name) return;
		s.name = v;
		bind(root, "name", v); bind(root, "initial", v.charAt(0).toUpperCase());
		input.value = v;
		flash(tick, "Saved", false);
		log("Name saved: " + v);
	}
	function tsShow(L, step) {
		$$("[data-ts-step]", L).forEach((n) => (n.hidden = Number(n.dataset.tsStep) !== step));
		$$("[data-ts-foot]", L).forEach((n) => (n.hidden = Number(n.dataset.tsFoot) !== step));
		$("[data-ts-label]", L).textContent = "Step " + step + " of 3";
		$("#" + L.id + "-t").textContent = ["Turn on two-step sign-in", "Enter the code", "Save your backup codes"][step - 1];
		if (step === 2) setTimeout(() => { const c = $(".input--code", L); if (c) c.focus(); }, 30);
	}
	function setTs(root) {
		const on = root._s.ts, pill = $("[data-ts-pill]", root), btn = $("[data-ts-btn]", root);
		pill.textContent = on ? "On" : "Off";
		pill.className = "pill " + (on ? "pill--success" : "pill--neutral");
		btn.textContent = on ? "Turn off" : "Turn on";
		if (on) { btn.removeAttribute("data-open"); btn.dataset.act = "ts-off"; } else { btn.dataset.open = root.dataset.ctx + "-ts"; btn.dataset.act = "ts-open"; }
	}
	function setMore(L, open) {
		const b = $("[data-more]", L), panel = document.getElementById(b.getAttribute("aria-controls"));
		b.setAttribute("aria-expanded", String(open));
		panel.hidden = !open;
	}
	function fillSkill(root, mode, src, base) {
		const p = root.dataset.ctx, L = document.getElementById(p + "-skill");
		const set = (k, v) => { $(`#${p}-sk-${k}`).value = v; };
		$("#" + p + "-skill-t").textContent = mode === "new" ? "New skill" : mode === "edit" ? "Edit skill" : "Make my version";
		$("[data-desc]", L).textContent = mode === "new" ? "Teach Alfy a way of working." : mode === "edit" ? "Changes apply the next time you use it." : "Starts from " + base + ". The original stays as it is.";
		set("name", src ? (mode === "make" ? "My " + src.name : src.name) : "");
		set("desc", src ? src.desc : ""); set("instr", src ? src.instr : ""); set("when", src ? src.when : "");
		set("ask", src ? src.ask : "none"); set("scope", src ? src.scope : "chat");
		$(`#${p}-sk-instr`).dispatchEvent(new Event("input", { bubbles: true }));
		$$(".field.is-invalid", L).forEach((f) => setErr(f, ""));
		setMore(L, !!src && (src.ask !== "none" || src.scope !== "chat"));
		root._s.sk.editing = mode === "edit" ? src.id : null;
	}
	function saveSkill(root, force) {
		const p = root.dataset.ctx, L = document.getElementById(p + "-skill"), sk = root._s.sk;
		const val = (k) => $(`#${p}-sk-${k}`).value.trim();
		const name = val("name"), instr = val("instr");
		const dup = sk.mine.some((x) => x.id !== sk.editing && x.name.toLowerCase() === name.toLowerCase());
		const e1 = !name ? "Give your skill a name." : dup ? "You already have a skill with this name." : "";
		const e2 = !instr ? "Tell Alfy what to do." : "";
		setErr(fieldOf(L, p + "-sk-name"), e1); setErr(fieldOf(L, p + "-sk-instr"), e2);
		if (e1 || e2) { focusFirstInvalid(L); return; }
		const fail = document.getElementById("simulate-skill-failure");
		if (!force && fail && fail.checked) {
			kitToast({ type: "error", text: "Couldn't save the skill. Check your connection and try again.", action: { label: "Retry", onClick: () => saveSkill(root, true) }, in: root });
			log("Save failed (simulated)");
			return;
		}
		const data = { name, desc: val("desc") || (instr.length > 90 ? instr.slice(0, 87) + "…" : instr), instr, when: $(`#${p}-sk-when`).value.trim(), ask: $(`#${p}-sk-ask`).value, scope: $(`#${p}-sk-scope`).value };
		if (sk.editing) Object.assign(sk.mine.find((x) => x.id === sk.editing), data);
		else sk.mine.unshift(Object.assign({ id: "u" + Date.now(), icon: "wand-sparkles", on: true }, data));
		kitClose(L);
		renderSkills(root);
		kitToast({ text: "Skill saved", type: "success", in: root });
		log("Skill saved: " + name);
	}

	/* Administration > General: the bar of unsaved changes appears with the first change and goes with Save or Discard */
	function markDirty(root) {
		const a = root._s.admin, bar = $("[data-savebar]", root);
		if (bar) bar.hidden = a.commands === a.saved.commands && a.version === a.saved.version;
	}
	function saveGeneral(root, force) {
		const a = root._s.admin, fail = document.getElementById("simulate-admin-failure");
		if (!force && fail && fail.checked) {
			kitToast({ type: "error", text: "Couldn't save the settings. Check your connection and try again.", action: { label: "Retry", onClick: () => saveGeneral(root, true) }, in: root });
			log("Save failed (simulated)");
			return;
		}
		a.saved = { commands: a.commands, version: a.version };
		markDirty(root);
		kitToast({ text: "General settings saved", type: "success", in: root });
		log("General saved");
	}
	function discardGeneral(root) {
		const a = root._s.admin;
		a.commands = a.saved.commands; a.version = a.saved.version;
		const sw = $('[data-pref="admin-commands"]', root);
		sw.setAttribute("aria-checked", String(a.commands));
		$("[data-admin-version]", root).value = a.version;
		markDirty(root);
		log("General: changes discarded");
	}
	const genPassword = () => { const c = "abcdefghjkmnpqrstuvwxyz23456789"; let s = ""; for (let i = 0; i < 12; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };

	/* ---------------------------------------------------------------- actions */
	function act(name, el, root) {
		const s = root._s, a = s.admin, p = root.dataset.ctx, L = el.closest(".layer");
		switch (name) {
			case "chrome": log("App chrome: not part of this page"); break;
			case "back": go(root, "main"); break;
			case "open-skills": go(root, "skills"); break;
			case "eye": {
				const inp = document.getElementById(el.dataset.for), show = inp.type === "password";
				inp.type = show ? "text" : "password";
				el.setAttribute("aria-pressed", String(show));
				el.setAttribute("aria-label", show ? "Hide password" : "Show password");
				break;
			}
			case "name-commit": commitName(root, el); break;
			case "photo-save": kitClose(L); kitToast({ text: "Photo saved", type: "success", in: root }); break;
			case "photo-remove": kitClose(L); kitToast({ text: "Photo removed", in: root }); break;
			case "email-save": {
				const v = $(`#${p}-em-new`).value.trim(), pw = $(`#${p}-em-pw`).value;
				const e1 = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "" : "Enter a full address, like name@example.com.";
				const e2 = pw ? "" : "Enter your password to confirm.";
				setErr(fieldOf(L, p + "-em-new"), e1); setErr(fieldOf(L, p + "-em-pw"), e2);
				if (e1 || e2) { focusFirstInvalid(L); break; }
				s.email = v; bind(root, "email", v);
				kitClose(L); kitToast({ text: "Email changed", type: "success", in: root }); log("Email changed");
				break;
			}
			case "pass-save": {
				const cur = $(`#${p}-pw-cur`).value, nw = $(`#${p}-pw-new`).value, rep = $(`#${p}-pw-rep`).value;
				const e1 = cur ? "" : "Enter your current password.";
				const e2 = nw.length >= 8 ? "" : "Use at least 8 characters.";
				const e3 = !rep ? "Repeat your new password." : rep !== nw ? "The passwords don't match." : "";
				setErr(fieldOf(L, p + "-pw-cur"), e1); setErr(fieldOf(L, p + "-pw-new"), e2); setErr(fieldOf(L, p + "-pw-rep"), e3);
				if (e1 || e2 || e3) { focusFirstInvalid(L); break; }
				kitClose(L); kitToast({ text: "Password changed", type: "success", in: root }); log("Password changed");
				break;
			}
			case "ts-open": {
				const T = document.getElementById(p + "-ts");
				tsShow(T, 1);
				$(".input--code", T).value = "";
				setErr(fieldOf(T, p + "-ts-code"), "");
				$("[data-ts-saved]", T).checked = false;
				$('[data-act="ts-done"]', T).disabled = true;
				break;
			}
			case "ts-next": tsShow(L, 2); break;
			case "ts-back": tsShow(L, 1); break;
			case "ts-verify": {
				const v = $(".input--code", L).value;
				const bad = v.length !== 6 ? "Enter all 6 digits." : v === "000000" ? "That code didn't work. Check the time on your phone and try again." : "";
				setErr(fieldOf(L, p + "-ts-code"), bad);
				if (bad) { $(".input--code", L).focus(); break; }
				tsShow(L, 3);
				break;
			}
			case "ts-done": s.ts = true; setTs(root); kitClose(L); kitToast({ text: "Two-step sign-in is on", type: "success", in: root }); break;
			case "ts-off": s.ts = false; setTs(root); kitToast({ text: "Two-step sign-in is off", in: root }); break;
			case "instr-save": {
				const v = $("textarea", L).value.trim();
				s.instr = v; bind(root, "instr", v || "Not set");
				kitClose(L); kitToast({ text: "Instructions saved", type: "success", in: root });
				break;
			}
			case "priv-confirm": {
				const inp = $("input[data-clear]", L), kind = L.dataset.kind;
				if (!inp.value) { setErr($(".field", L), "Enter your password to continue."); inp.focus(); break; }
				kitClose(L);
				kitToast({ text: { download: "Download started", memory: "Memory cleared", workspace: "Workspace cleared", delete: "Account deleted" }[kind], type: "success", in: root });
				log("Confirmed: " + kind);
				break;
			}
			case "skill-new": fillSkill(root, "new", null); break;
			case "skill-edit": fillSkill(root, "edit", s.sk.mine.find((x) => x.id === el.dataset.skill)); break;
			case "skill-menu-edit": { const x = s.menu && s.sk.mine.find((y) => y.id === s.menu.id); if (x) fillSkill(root, "edit", x); break; }
			case "helper-make": { const h = s.menu && s.sk.helpers.find((y) => y.id === s.menu.id); if (h) fillSkill(root, "make", h, h.name); break; }
			case "skill-menu-dup": {
				const i = s.sk.mine.findIndex((y) => s.menu && y.id === s.menu.id);
				if (i < 0) break;
				const copy = Object.assign(clone(s.sk.mine[i]), { id: "u" + Date.now(), name: s.sk.mine[i].name + " copy" });
				s.sk.mine.splice(i + 1, 0, copy); renderSkills(root);
				kitToast({ text: "Skill duplicated", type: "success", in: root });
				break;
			}
			case "skill-menu-del": {
				const x = s.menu && s.sk.mine.find((y) => y.id === s.menu.id);
				if (!x) break;
				s.sk.delId = x.id;
				$("[data-del-text]", document.getElementById(p + "-skill-del")).textContent = "Delete “" + x.name + "”? Alfy will stop using it.";
				break;
			}
			case "skill-del-confirm": {
				const i = s.sk.mine.findIndex((y) => y.id === s.sk.delId);
				if (i < 0) { kitClose(L); break; }
				const gone = s.sk.mine.splice(i, 1)[0];
				kitClose(L); renderSkills(root);
				kitToast({ text: "Skill deleted", type: "success", action: { label: "Undo", onClick: () => { s.sk.mine.splice(Math.min(i, s.sk.mine.length), 0, gone); renderSkills(root); log("Skill restored: " + gone.name); } }, in: root });
				break;
			}
			case "skill-save": saveSkill(root, false); break;

			/* Administration */
			case "general-save": saveGeneral(root, false); break;
			case "general-discard": discardGeneral(root); break;
			case "user-open": a.openId = el.dataset.user; fillUser(root); kitOpen(p + "-user", el); break;
			case "user-new": {
				const N = document.getElementById(p + "-user-new");
				$$("input[data-clear]", N).forEach((i) => { i.value = ""; });
				$$(".field.is-invalid", N).forEach((f) => setErr(f, ""));
				$$('[data-pref="new-role"] .seg-option', N).forEach((o) => o.setAttribute("aria-pressed", String(o.dataset.value === "Member")));
				break;
			}
			case "user-gen": {
				const inp = $(`#${p}-un-pw`), pw = genPassword();
				inp.value = pw; inp.type = "text";
				const eye = $('[data-act="eye"]', inp.parentElement);
				eye.setAttribute("aria-pressed", "true"); eye.setAttribute("aria-label", "Hide password");
				setErr(fieldOf(L, p + "-un-pw"), "");
				break;
			}
			case "user-save": {
				const name = $(`#${p}-un-name`).value.trim(), mail = $(`#${p}-un-mail`).value.trim(), pw = $(`#${p}-un-pw`).value;
				const e1 = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? (a.users.some((u) => u.email.toLowerCase() === mail.toLowerCase()) ? "Someone already has this address." : "") : "Enter a full address, like name@example.com.";
				const e2 = pw.length >= 8 ? "" : "Use at least 8 characters.";
				setErr(fieldOf(L, p + "-un-mail"), e1); setErr(fieldOf(L, p + "-un-pw"), e2);
				if (e1 || e2) { focusFirstInvalid(L); break; }
				const role = $('[data-pref="new-role"] .seg-option[aria-pressed="true"]', L).dataset.value;
				const shown = name || mail.split("@")[0].replace(/^./, (c) => c.toUpperCase());
				a.users.unshift({ id: "n" + Date.now(), name: shown, email: mail, admin: role === "Admin", seen: "never", twoStep: false, messages: 0, chats: 0, model: "Alfy", joined: "Dec 1, 2026", sessions: 0, pictureFilter: true });
				kitClose(L); renderUsers(root);
				kitToast({ text: shown + " can sign in now", type: "success", in: root });
				log("Person added: " + shown);
				break;
			}
			case "user-role": {
				const u = a.users.find((x) => x.id === a.openId), C = document.getElementById(p + "-conf");
				a.pending = { type: "role", id: u.id };
				$("[data-conf-title]", C).textContent = u.admin ? "Make " + u.name + " a member?" : "Make " + u.name + " an admin?";
				$("[data-conf-text]", C).textContent = u.admin ? "They will no longer be able to change settings for others." : "An admin can read every chat's details, change models for everyone and delete accounts.";
				const ok = $("[data-conf-ok]", C); ok.textContent = u.admin ? "Make member" : "Make admin"; ok.className = u.admin ? "btn-primary" : "btn-danger";
				break;
			}
			case "user-remove": {
				const u = a.users.find((x) => x.id === a.openId), C = document.getElementById(p + "-conf");
				a.pending = { type: "remove", id: u.id };
				$("[data-conf-title]", C).textContent = "Remove " + u.name + "?";
				$("[data-conf-text]", C).textContent = "They can no longer sign in, and their chats and files are deleted. This can't be undone.";
				const ok = $("[data-conf-ok]", C); ok.textContent = "Remove person"; ok.className = "btn-danger";
				break;
			}
			case "conf-ok": {
				const pend = a.pending, u = pend && a.users.find((x) => x.id === pend.id);
				if (!u) { kitClose(L); break; }
				kitClose(L);
				if (pend.type === "role") {
					u.admin = !u.admin;
					fillUser(root); renderUsers(root);
					kitToast({ text: u.name + (u.admin ? " is an admin now" : " is a member now"), type: "success", in: root });
				} else {
					const i = a.users.indexOf(u);
					a.users.splice(i, 1);
					kitClose(document.getElementById(p + "-user"));
					renderUsers(root);
					kitToast({ text: u.name + " removed", type: "success", action: { label: "Undo", onClick: () => { a.users.splice(Math.min(i, a.users.length), 0, u); renderUsers(root); log("Person restored: " + u.name); } }, in: root });
				}
				a.pending = null;
				break;
			}
			case "user-twostep-off": {
				const u = a.users.find((x) => x.id === a.openId);
				u.twoStep = false; fillUser(root); renderUsers(root);
				kitToast({ text: "Two-step sign-in is off for " + u.name, in: root });
				break;
			}
			case "user-signout": {
				const u = a.users.find((x) => x.id === a.openId);
				u.sessions = 0; fillUser(root);
				kitToast({ text: u.name + " is signed out everywhere", type: "success", in: root });
				break;
			}
		}
	}

	// "Show the Administration link" is a demo switch for admin and non-admin accounts
	function applyAdminToggle() {
		const t = $("[data-admin-toggle]");
		const on = !t || t.checked;
		$$(".settings-admin-link").forEach((n) => (n.hidden = !on));
	}

	/* ---------------------------------------------------------------- listeners */
	document.addEventListener("click", (e) => {
		// a link that leaves this page is a harness topic here: Settings > Administration, and the way back
		const jump = e.target.closest("[data-goto-topic]");
		if (jump) {
			e.preventDefault();
			const tab = $(`[data-topic-tab="${jump.dataset.gotoTopic}"]`);
			log("Opens " + (jump.dataset.gotoTopic === "admin" ? "Administration" : "Settings"));
			if (tab) tab.click();
			return;
		}
		const mb = e.target.closest("[data-menu][data-skill]");
		if (mb) { const r = mb.closest(".pf-root"); if (r) r._s.menu = { kind: mb.dataset.kind, id: mb.dataset.skill }; }
		const el = e.target.closest("[data-act]");
		if (!el) return;
		const root = el.closest(".pf-root");
		if (root) act(el.dataset.act, el, root);
	});
	document.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" || e.isComposing) return;
		const t = e.target;
		if (!t.matches || !t.matches("[data-enter]")) return;
		const root = t.closest(".pf-root");
		if (!root) return;
		e.preventDefault();
		act(t.dataset.enter, t, root);
	});
	document.addEventListener("change", (e) => {
		const t = e.target;
		if (t.matches("[data-name-input]")) commitName(t.closest(".pf-root"), t);
		else if (t.matches("[data-ts-saved]")) { const L = t.closest(".layer"); $('[data-act="ts-done"]', L).disabled = !t.checked; }
		else if (t.matches("[data-admin-toggle]")) applyAdminToggle();
	});
	// the name saves when you leave the field (Enter does it too); committing twice is harmless
	document.addEventListener("focusout", (e) => {
		if (e.target.matches && e.target.matches("[data-name-input]")) commitName(e.target.closest(".pf-root"), e.target);
	});
	document.addEventListener("input", (e) => {
		const t = e.target;
		const bad = t.closest && t.closest(".field.is-invalid");
		if (bad && t.matches("input, textarea, select")) setErr(bad, ""); // an error goes as soon as you fix the field
		if (t.matches("[data-zoom]")) $("[data-zoom-target]", t.closest(".layer")).style.transform = "scale(" + t.value / 100 + ")";
		else if (t.matches(".input--code")) t.value = t.value.replace(/\D/g, "").slice(0, 6);
		else if (t.matches("[data-admin-version]")) { const r = t.closest(".pf-root"); r._s.admin.version = t.value.trim(); markDirty(r); }
		else if (t.matches("[data-users-search]")) { const r = t.closest(".pf-root"); r._s.admin.q = t.value; renderUsers(r); }
		else if (t.matches("textarea") && t.parentElement.querySelector("[data-count]")) $("[data-count]", t.parentElement).textContent = String(t.value.length);
	});
	document.addEventListener("kit:change", (e) => {
		const t = e.target;
		if (!t.closest) return;
		const root = t.closest(".pf-root");
		if (!root) return;
		// a one-of-many filter is a segmented control, so it does not look like the chip row of the index above it on a phone
		if (t.closest("[data-users-filter]")) { root._s.admin.filter = (e.detail || {}).value || "all"; renderUsers(root); return; }
		const sw = t.closest("[data-skill-switch]");
		if (sw) {
			const list = sw.dataset.kind === "mine" ? root._s.sk.mine : root._s.sk.helpers;
			const x = list.find((y) => y.id === sw.dataset.skillSwitch);
			if (x) x.on = !!(e.detail && e.detail.checked);
			sw.closest(".list-row").classList.toggle("is-off", !x.on);
			updateSummaries(root);
			return;
		}
		const pref = t.closest("[data-pref]");
		if (!pref) return;
		const s = root._s, d = e.detail || {};
		if (pref.dataset.pref === "appearance") { if (window.kit) window.kit.set("theme", String(d.value).toLowerCase()); }
		else if (pref.dataset.pref === "lang") s.lang = d.value;
		else if (pref.dataset.pref === "admin-commands") { s.admin.commands = !!d.checked; markDirty(root); }
		else if (pref.dataset.pref === "user-filter") { const u = s.admin.users.find((x) => x.id === s.admin.openId); if (u) u.pictureFilter = !!d.checked; }
		else if (pref.dataset.pref === "memory") {
			s.memory = !!d.checked;
			if (!d.checked) {
				kitToast({ text: "Memory off. Alfy won't learn from new chats.", action: { label: "Undo", onClick: () => { pref.setAttribute("aria-checked", "true"); s.memory = true; log("Memory back on"); kitToast({ text: "Memory on", type: "success", in: root }); } }, in: root });
			} else kitToast({ text: "Memory on. Alfy will learn from new chats.", type: "success", in: root });
		}
	});
	// the address line under the options follows the section the index is on
	document.addEventListener("kit:section", (e) => { const r = e.target.closest && e.target.closest(".pf-root"); if (r) showAddr(r, !!(e.detail && e.detail.user)); });
	// a layer that closes forgets what was typed in it
	document.addEventListener("kit:close", (e) => {
		const L = e.target;
		if (!L.classList || !L.classList.contains("layer")) return;
		$$(".field.is-invalid", L).forEach((f) => setErr(f, ""));
		$$("input[data-clear]", L).forEach((i) => { i.value = ""; i.type = i.type === "text" && i.closest(".input-wrap") ? "password" : i.type; });
		$$('[data-act="eye"]', L).forEach((b) => { b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", "Show password"); });
		if (L.id.slice(-6) === "-instr") { const r = L.closest(".pf-root"); $("textarea", L).value = r._s.instr; $("[data-count]", L).textContent = String(r._s.instr.length); }
	});
	window.addEventListener("kit:state", syncAppearance);
	window.addEventListener("kit:ready", syncAppearance);

	$$("[data-build]").forEach(build);
	applyAdminToggle();
})();
