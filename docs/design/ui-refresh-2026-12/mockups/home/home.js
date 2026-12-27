/* The Home page: behaviour only.
   - every word and demo value: home-data.js (window.HM_DATA)
   - the sidebar, the phone header and their menus: home-chrome.js (window.HOME_CHROME)
   - the looks: the kit (greeting band, composer-stack, chips, week, project cards, running line, notice) and home.css for what is only this page's
   One scene runs one frame (desktop or phone). The state every scene shares: Incognito, something running, the admin notice, a new account. */
(function () {
	"use strict";

	const D = window.HM_DATA;
	const CH = window.HOME_CHROME;

	/* ------------------------------------------------------------------ helpers */
	const $ = (selector, scope) => (scope || document).querySelector(selector);
	const $$ = (selector, scope) => Array.from((scope || document).querySelectorAll(selector));
	const log = (message) => {
		if (window.kitLog) window.kitLog(message);
	};
	const ico = (name, size, stroke, cls) => `<i${cls ? ` class="${cls}"` : ""} data-icon="${name}" data-size="${size}" data-stroke="${stroke}"></i>`;
	const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	const store = {
		get(key) {
			try {
				return localStorage.getItem(key);
			} catch (e) {
				return null;
			}
		},
		set(key, value) {
			try {
				if (value) localStorage.setItem(key, value);
				else localStorage.removeItem(key);
			} catch (e) {
				/* the draft is a convenience */
			}
		},
	};
	const toast = (text, type) => window.kitToast && window.kitToast({ text, type: type || "info" });

	/* What every scene shares. */
	const S = {
		incognito: false,
		running: false,
		admin: false,
		fresh: false,
		noticeOpen: true,
		memory: false,
		memoryDismissed: 0, // how many of Memory's messages were dismissed: the next one shows
		greet: 0, // the incognito greeting picked when it was armed
		run: { ...D.running },
	};
	const scenes = [];
	const closeup = { count: 3, names: "typical", width: 390 };

	/* ------------------------------------------------------------------ the greeting band */
	const weekHtml = () => {
		const peak = D.weeks.reduce((m, w) => Math.max(m, w.count), 0);
		const total = D.weeks[D.weeks.length - 1].count;
		const bars = D.weeks
			.map((w) => {
				const h = w.count === 0 || peak === 0 ? 1 : Math.max(2, Math.round((w.count / peak) * 14));
				return `<i class="week-bar${w.count === 0 ? " is-zero" : ""}" style="--h: ${h}px" title="${esc(D.weekTitle(w.week, w.count))}"></i>`;
			})
			.join("");
		return `<span class="week"><span class="week-bars" role="img" aria-label="${esc(D.weekLabel)}">${bars}</span><span class="week-count">${esc(D.weekCount(total))}</span></span>`;
	};
	const bandHtml = () => {
		if (S.incognito) return `<h1 class="greeting greeting--incognito">${esc(D.incognitoGreetings[S.greet])}</h1>`;
		if (S.fresh) return `<h1 class="greeting"><span class="greeting-full">${esc(D.greetingNew)}</span><span class="greeting-plain">${esc(D.greetingNew)}</span></h1>`;
		return `<h1 class="greeting"><span class="greeting-full">${esc(D.greeting.full)}</span><span class="greeting-plain">${esc(D.greeting.plain)}</span></h1>${weekHtml()}`;
	};

	/* ------------------------------------------------------------------ the pieces of the board */
	const cardHtml = (p) => {
		const line3 = p.instructions || p.files > 0;
		const parts = [];
		if (p.instructions) parts.push(`${ico("pencil", 12, 1.9)}<span>${esc(D.instructionsWord(p))}</span>`);
		if (p.instructions && p.files > 0) parts.push('<span class="project-card-sep" aria-hidden="true">·</span>');
		if (p.files > 0) parts.push(`${ico("paperclip", 12, 1.9)}<span>${esc(D.filesWord(p))}</span>`);
		return `<a class="card card--link project-card" href="#" data-toast="In the app this opens the project's page." aria-label="${esc(D.openA11y(p))}" title="${esc(p.name)}">
	<span class="project-card-name">${ico("folder", 16, 1.9, "icon--accent")}<span class="project-card-title">${esc(p.name)}</span></span>
	<span class="project-card-line"><span>${esc(D.statsLine(p))}</span></span>${line3 ? `\n\t<span class="project-card-line">${parts.join("")}</span>` : ""}
</a>`;
	};
	const cardsHtml = (list, withHeading) =>
		`${withHeading ? `<div class="section-head"><span class="section-title">${esc(D.projectsHeading)}</span></div>` : ""}<div class="project-cards" style="--cols: 3">${list.slice(0, 3).map(cardHtml).join("")}</div>`;
	const runningHtml = () => {
		const r = S.run;
		const el = D.runningElapsed(r.seconds);
		return `<a class="running-line" href="#" data-toast="In the app this opens the chat the job is running in." aria-label="${esc(D.runningLabel(r, el))}">${ico("loader", 16, 2, "spinner")}<span class="running-title">${esc(r.title)}</span><span class="running-phase">· ${esc(r.phase)}</span><div class="progress progress--sm" role="progressbar" aria-valuenow="${r.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="${r.percent}% done" style="--value: ${r.percent}%"><div class="progress-bar"></div></div><span class="running-time">${esc(el)}</span></a>`;
	};
	const noticeHtml = () => {
		const n = D.notice;
		return `<div class="notice notice--band notice--warning" role="status"><span class="notice-icon">${ico("triangle-alert", 18, 2)}</span><div class="notice-body"><p class="notice-title">${esc(n.title)}</p><p class="notice-text">${esc(n.text)}</p></div><button type="button" class="btn-secondary btn-sm" data-toast="In the app this opens Tool health in Administration.">${esc(n.action)}</button><button type="button" class="btn-icon-bare btn-sm notice-close" data-hm-act="dismiss-notice" aria-label="${esc(n.dismiss)}">${ico("x", 16, 2)}</button></div>`;
	};
	const memoryHtml = () => {
		const n = D.memoryNotices[S.memoryDismissed];
		return `<div class="notice notice--band notice--warning notice--full" role="status"><span class="notice-icon">${ico("brain", 18, 2)}</span><div class="notice-body"><p class="notice-title">${esc(n.title)}</p><p class="notice-text${n.short ? " phone-hide" : ""}">${esc(n.text)}</p></div><button type="button" class="btn-secondary btn-sm" data-toast="In the app this opens Administration, Memory.">${esc(D.memoryAction)}</button><button type="button" class="btn-icon-bare btn-sm notice-close" data-hm-act="dismiss-memory" aria-label="${esc(D.notice.dismiss)}">${ico("x", 16, 2)}</button></div>`;
	};
	const PARTS = {
		running: { html: runningHtml, tag: "div", want: () => S.running && !S.fresh && !S.incognito },
		projects: { html: () => cardsHtml(D.projects, true), tag: "section", want: () => !S.fresh && !S.incognito },
		notice: { html: noticeHtml, tag: "div", want: () => S.admin && S.noticeOpen && !S.incognito },
		memory: { html: memoryHtml, tag: "div", want: () => S.memory && S.memoryDismissed < D.memoryNotices.length && !S.incognito },
	};

	/* ------------------------------------------------------------------ the + menu (as the Composer page draws it; its rows only toast here) */
	const toolsMenu = (p) => `<div class="menu menu--sheet menu--cols" id="${p}tools" role="menu" aria-label="Composer menu" hidden>
	<div class="menu-label">This message</div>
	<div class="menu-cols" role="presentation">
		<button type="button" class="menu-item menu-tile" role="menuitem" data-hm-act="attach">${ico("paperclip", 16, 2, "menu-tile-lead")}<span class="menu-tile-label">Attach file</span><span class="menu-tile-value">max 100 MB</span></button>
		<button type="button" class="menu-item menu-tile" role="menuitem" data-toast="${esc(D.toastMenuItem)}">${ico("library", 16, 2, "menu-tile-lead")}<span class="menu-tile-label">From your Library</span></button>
		<button type="button" class="menu-item menu-tile" role="menuitem" data-toast="${esc(D.toastMenuItem)}">${ico("sparkles", 16, 2, "menu-tile-lead")}<span class="menu-tile-label">Skills</span>${ico("chevron-right", 15, 2, "menu-tile-end")}</button>
		<button type="button" class="menu-item menu-tile" role="menuitem" data-toast="${esc(D.toastMenuItem)}">${ico("orbit", 16, 2, "menu-tile-lead")}<span class="menu-tile-label">Atlas report</span>${ico("chevron-right", 15, 2, "menu-tile-end")}</button>
	</div>
	<div class="menu-label">Switches</div>
	<button type="button" class="menu-item" role="menuitemcheckbox" aria-checked="true" data-hm-act="thinking" data-keep-open>${ico("brain", 16, 2)}<span class="menu-text">Thinking</span><span class="switch switch--sm switch--face" aria-hidden="true"></span></button>
	<div class="menu-label">This conversation</div>
	<button type="button" class="menu-item" role="menuitem" data-toast="${esc(D.toastMenuItem)}">${ico("cpu", 16, 2)}<span class="menu-text">Model</span><span class="menu-hint">${esc(D.model)}</span>${ico("chevron-right", 15, 2, "menu-chevron")}</button>
	<button type="button" class="menu-item" role="menuitem" data-toast="${esc(D.toastMenuItem)}">${ico("wand-sparkles", 16, 2)}<span class="menu-text">Style</span><span class="menu-hint">AlfyAI</span>${ico("chevron-right", 15, 2, "menu-chevron")}</button>
</div>`;

	/* ------------------------------------------------------------------ the composer (the kit's composer-stack, as the Composer page builds it) */
	const composerHtml = (p) => `<div class="composer-dock composer-dock--inline">
	<div class="composer-stack" data-hm="stack">
		<div class="composer-chips" data-hm="rail" role="group" aria-label="Attached to this message" hidden></div>
		<div class="field-surface">
			<div class="composer-line" data-hm="line">
				<textarea class="input--bare input--grow" rows="1" placeholder="${esc(D.placeholder)}" aria-label="Message" data-hm="input"></textarea>
				<div class="composer-end"><button type="button" class="btn-primary composer-send" data-hm-act="send" data-hm="send" aria-label="${esc(D.send)}" disabled><span class="composer-send-icon is-visible">${ico("send", 18, 2)}</span></button></div>
			</div>
		</div>
		<div class="composer-toolbar">
			<div class="chips composer-toolchips" role="group" aria-label="Composer tools">
				<button type="button" class="chip" data-menu="${p}tools" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(D.tools)}">${ico("plus", 16, 2.2)}</button>
				<button type="button" class="chip chip--fold-2" data-hm-act="attach" aria-label="${esc(D.attachLabel)}">${ico("paperclip", 14, 2)}<span class="chip-label">${esc(D.attach)}</span></button>
				<button type="button" class="chip model-chip" data-toast="${esc(D.toastModel)}" aria-haspopup="dialog" aria-label="Model: ${esc(D.model)}. Change model"><span class="model-icon" aria-hidden="true"><span class="model-icon-fallback">A</span></span><span class="chip-label">${esc(D.model)}</span>${ico("chevron-down", 14, 2)}</button>
				<button type="button" class="chip chip--fold-1" data-toast="${esc(D.toastConnections)}" aria-haspopup="dialog" aria-label="Connections: ${D.connectionsCount} on">${ico("plug", 14, 2)}<span class="chip-label">${esc(D.connections)}</span><span class="chip-count">${D.connectionsCount}</span></button>
				<button type="button" class="chip chip--fold-1" data-hm-act="incognito" data-hm="incog" data-spotlight="home.incognito" aria-pressed="false" aria-describedby="${p}incog-hint" aria-label="${esc(D.incognitoOffLabel)}" title="${esc(D.incognitoOffLabel)}">${ico("venetian-mask", 14, 2)}<span class="chip-label">${esc(D.incognitoChip)}</span></button>
			</div>
		</div>
	</div>
</div>`;

	/* ------------------------------------------------------------------ one scene = one frame */
	class Scene {
		constructor(app) {
			this.app = app;
			this.phone = app.hasAttribute("data-hm-phone");
			this.p = (this.phone ? "ph" : "dh") + "-";
			this.text = store.get("hm-draft-" + (this.phone ? "phone" : "desktop")) || "";
			this.files = [];
			this.fileIndex = 0;
			this.starting = false;
			this.build();
			if (this.text) log("Draft restored after a reload (" + (this.phone ? "phone" : "desktop") + ")");
		}

		/* the whole frame: the sidebar or the phone header, the main column with Home's stage, the menus */
		build() {
			const p = this.p;
			const chrome = this.phone ? CH.phoneHeader(p, "home") : CH.sidebar(p, { fresh: S.fresh });
			this.app.innerHTML = `${chrome}<div class="main"><div class="home-stage hm-stage" data-hm="stage">
	<div class="home-column">
		<div class="hm-pending" role="status"><span class="hm-pending-label">${esc(D.startingLabel)}</span><p class="hm-pending-body" data-hm="pending-body"></p></div>
		<div class="home-band" data-hm="band" data-spotlight="home.home"></div>
		<div data-hm="composer">${composerHtml(p)}</div>
		<p class="hm-hint" id="${p}incog-hint" data-hm="hint" role="status" hidden>${esc(D.incognitoHint)}</p>
		<div class="hm-opening" role="status">${ico("loader", 16, 2, "spinner")}<span>${esc(D.opening)}</span></div>
		<div class="hm-board" data-hm="board"><div class="hm-slot hm-slot--running" data-hm-slot="running"></div><div class="hm-slot" data-hm-slot="projects"></div><div class="hm-slot" data-hm-slot="notice"></div><div class="hm-slot" data-hm-slot="memory"></div></div>
	</div>
</div></div>${CH.menus(p, { drawer: this.phone, current: false, fresh: S.fresh })}${toolsMenu(p)}`;
			this.q = {};
			$$("[data-hm]", this.app).forEach((node) => (this.q[node.getAttribute("data-hm")] = node));
			window.kitIcons(this.app);
			const input = this.q.input;
			input.value = this.text;
			input.addEventListener("input", () => this.onInput());
			input.addEventListener("keydown", (event) => this.onKeydown(event));
			this.renderBand(false);
			this.syncBoard(false);
			this.syncIncognito(false);
			this.syncSend();
			this.syncFiles();
			window.kitGrow && window.kitGrow(this.app);
			this.autosize();
		}

		/* ---------------------------------------------------------------- the band and the board */
		renderBand(animate) {
			this.q.band.innerHTML = bandHtml();
			if (animate && window.kit) window.kit.enter(Array.from(this.q.band.children));
		}

		/* the board's three parts arrive and leave one at a time (kit.enter / kit.leave), so nothing around them jumps */
		syncBoard(animate) {
			Object.keys(PARTS).forEach((key) => {
				const slot = $(`[data-hm-slot="${key}"]`, this.app);
				const part = PARTS[key];
				const has = slot.firstElementChild && !slot.firstElementChild.classList.contains("is-leaving");
				if (part.want() && !has) {
					slot.innerHTML = "";
					const el = document.createElement(part.tag);
					if (key === "projects") el.className = "stack";
					if (key === "projects") el.setAttribute("style", "--gap: 10px");
					if (key === "projects") el.setAttribute("aria-label", D.projectsHeading);
					el.setAttribute("data-hm-part", key);
					el.innerHTML = part.html();
					slot.appendChild(el);
					window.kitIcons(el);
					if (animate && window.kit) window.kit.enter(el, true);
				} else if (!part.want() && has) {
					const el = slot.firstElementChild;
					if (animate && window.kit) window.kit.leave(el);
					else el.remove();
				}
			});
		}

		refreshRunning() {
			const el = $('[data-hm-part="running"]', this.app);
			if (!el) return;
			const r = S.run;
			const time = D.runningElapsed(r.seconds);
			const link = $(".running-line", el);
			link.setAttribute("aria-label", D.runningLabel(r, time));
			const bar = $(".progress", el);
			bar.style.setProperty("--value", r.percent + "%");
			bar.setAttribute("aria-valuenow", String(r.percent));
			bar.setAttribute("aria-label", r.percent + "% done");
			$(".running-time", el).textContent = time;
		}

		/* ---------------------------------------------------------------- incognito: the chip, the phone header's mask, the grey stage, the greeting, the field */
		syncIncognito(animate) {
			const on = S.incognito;
			this.q.stage.classList.toggle("stage--incognito", on);
			const chip = this.q.incog;
			chip.setAttribute("aria-pressed", String(on));
			chip.setAttribute("aria-label", on ? D.incognitoOnLabel : D.incognitoOffLabel);
			chip.setAttribute("title", on ? D.incognitoOnLabel : D.incognitoOffLabel);
			const mask = $("[data-hm-act='incognito'].btn-icon-bare", this.app);
			if (mask) {
				mask.setAttribute("aria-pressed", String(on));
				mask.classList.toggle("is-on", on);
			}
			this.q.input.placeholder = on ? D.placeholderIncognito : D.placeholder;
			this.q.hint.hidden = !on;
			if (animate) {
				this.renderBand(true);
				this.syncBoard(true);
			}
		}

		/* ---------------------------------------------------------------- typing, files, Send */
		onInput() {
			this.text = this.q.input.value;
			store.set("hm-draft-" + (this.phone ? "phone" : "desktop"), this.text);
			this.autosize();
			this.syncSend();
		}
		autosize() {
			const field = this.q.input;
			if (!window.kit || !field.getClientRects().length) return;
			let size = window.kit.growField(field);
			if (this.phone) {
				const line = this.q.line;
				const wasGrown = line.classList.contains("is-grown");
				if (!this.text) line.classList.remove("is-grown");
				else if (!wasGrown && size.lines > 1) line.classList.add("is-grown");
				if (line.classList.contains("is-grown") !== wasGrown) size = window.kit.growField(field);
			}
			field.style.overflowY = size.capped ? "auto" : "hidden";
		}
		onKeydown(event) {
			if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
			if (this.phone) return; // a phone's Enter is a new line
			event.preventDefault();
			if (this.canSend()) this.send();
		}
		canSend() {
			return !this.starting && (this.text.trim().length > 0 || this.files.length > 0);
		}
		syncSend() {
			this.q.send.disabled = !this.canSend();
		}
		addFile() {
			const name = D.attachSamples[this.fileIndex++ % D.attachSamples.length];
			this.files.push(name);
			this.syncFiles();
			this.syncSend();
			log("Attached " + name);
		}
		syncFiles() {
			const rail = this.q.rail;
			rail.hidden = this.files.length === 0;
			rail.innerHTML = this.files
				.map((name, i) => {
					const dot = name.lastIndexOf(".");
					return `<span class="chip chip--removable">${ico("file-text", 14, 2)}<span class="chip-label chip-label--file"><span class="chip-name">${esc(name.slice(0, dot))}</span><span class="chip-ext">${esc(name.slice(dot))}</span></span><button type="button" class="chip-remove" data-hm-act="remove-file" data-i="${i}" aria-label="Remove ${esc(name)}">${ico("x", 13, 2)}</button></span>`;
				})
				.join("");
			window.kitIcons(rail);
		}

		/* the hand-off into a new chat: the greeting steps aside, the message shows with "Starting conversation", then the chat opens */
		send() {
			if (!this.canSend()) return;
			const text = this.text.trim() || this.files.join(", ");
			this.starting = true;
			this.q["pending-body"].textContent = text;
			this.q.stage.classList.add("is-starting");
			// the message moves up into the preview and the draft is gone from the field (and from the kept draft)
			this.text = "";
			store.set("hm-draft-" + (this.phone ? "phone" : "desktop"), "");
			this.q.input.value = "";
			this.q.input.disabled = true;
			this.autosize();
			this.files = [];
			this.syncFiles();
			this.syncSend();
			log("Send from Home: " + text + (S.incognito ? " (incognito)" : ""));
			clearTimeout(this.timer);
			this.timer = setTimeout(() => this.finishSend(), 1700);
		}
		finishSend() {
			const incognito = S.incognito;
			toast(incognito ? D.toastHandoffIncognito : D.toastHandoff, "success");
			this.starting = false;
			this.text = "";
			this.files = [];
			store.set("hm-draft-" + (this.phone ? "phone" : "desktop"), "");
			this.q.input.disabled = false;
			this.q.input.value = "";
			this.q.stage.classList.remove("is-starting");
			this.syncFiles();
			this.autosize();
			this.syncSend();
			// the landing page's flag does not outlive the chat it started: Home comes back as it was before
			if (incognito) setIncognito(false);
		}
	}

	/* ------------------------------------------------------------------ page-level state */
	function syncSwitches() {
		$$("[data-hm-toggle]").forEach((el) => el.setAttribute("aria-checked", String(Boolean(S[el.getAttribute("data-hm-toggle")]))));
	}
	function setIncognito(on) {
		if (S.incognito === on) return;
		S.incognito = on;
		if (on) S.greet = Math.floor(Math.random() * D.incognitoGreetings.length);
		syncSwitches();
		scenes.forEach((s) => s.syncIncognito(true));
		log(on ? "Incognito on: the stage is grey, the field is dashed" : "Incognito off");
	}
	function setRunning(on) {
		S.running = on;
		if (on) S.run = { ...D.running };
		syncSwitches();
		scenes.forEach((s) => s.syncBoard(true));
		log(on ? "Something is running: the line appears under the composer" : "Nothing is running");
	}
	function setAdmin(on) {
		S.admin = on;
		if (on) S.noticeOpen = true;
		syncSwitches();
		scenes.forEach((s) => s.syncBoard(true));
		log(on ? "Admin notice shown as Home's last line" : "Admin notice hidden");
	}
	function setMemory(on) {
		S.memory = on;
		S.memoryDismissed = 0;
		syncSwitches();
		scenes.forEach((s) => s.syncBoard(true));
		log(on ? "Memory's notice shown under the composer" : "Memory's notice hidden");
	}
	function setFresh(on) {
		S.fresh = on;
		syncSwitches();
		scenes.forEach((s) => {
			s.build();
		});
		log(on ? "A new account: the greeting and the composer only" : "An account with projects");
	}

	/* the running job moves on a little while it is shown, so the progress bar and the clock are seen to work */
	setInterval(() => {
		if (!S.running) return;
		S.run.seconds += 1;
		if (S.run.seconds % 3 === 0 && S.run.percent < 99) S.run.percent += 1;
		scenes.forEach((s) => s.refreshRunning());
	}, 1000);

	/* ------------------------------------------------------------------ the Cards topic */
	function renderCloseup() {
		const host = $("[data-hm-closeup]");
		if (!host) return;
		const set = { typical: D.projects, long: D.projectsLong, hu: D.projectsHu }[closeup.names];
		const list = set.slice(0, closeup.count);
		host.innerHTML = `<div class="hm-screen" style="--hm-w: ${closeup.width}px" data-hm-screen><div class="home-column">${cardsHtml(list, true).replace('<div class="section-head">', '<div class="section-head" style="margin-bottom: 10px">')}</div></div>`;
		window.kitIcons(host);
		const note = $("[data-hm-closeup-note]");
		if (note) note.textContent = `${list.length} ${list.length === 1 ? "project" : "projects"}, ${{ typical: "typical names", long: "long names", hu: "Hungarian-length lines" }[closeup.names]}.`;
	}

	/* ------------------------------------------------------------------ Where it went and the decisions */
	function renderMap() {
		const host = $("#hm-map");
		if (!host) return;
		const tone = (fate) => (/^Removed/.test(fate) ? "pill--danger" : /^(Same|Kept)$/.test(fate) ? "pill--neutral" : "pill--accent");
		host.innerHTML = `<div class="hm-map" role="table" aria-label="Where it went"><div class="hm-maphead" role="row"><span role="columnheader">Today</span><span role="columnheader">What happens</span><span role="columnheader">In 3.0</span></div>${D.map
			.map((r) => `<div class="hm-maprow" role="row"><span class="hm-mappiece" role="cell">${esc(r.piece)}</span><span class="pill ${tone(r.fate)}" role="cell">${esc(r.fate)}</span><p class="hm-mapwhere" role="cell">${esc(r.where)}</p></div>`)
			.join("")}</div>`;
	}
	function renderDecided() {
		$$("[data-hm-decided]").forEach((ul) => {
			ul.innerHTML = D.decided.map((d) => `<li><strong>${esc(d.who)}:</strong> ${esc(d.text)}</li>`).join("");
		});
	}

	/* ------------------------------------------------------------------ start */
	function init() {
		$$("[data-hm-scene]").forEach((app) => scenes.push(new Scene(app)));
		renderCloseup();
		renderMap();
		renderDecided();
		syncSwitches();

		// clicks on this page's own controls come first (they stop here), the kit's own (menus, chips, switches) follow
		document.addEventListener(
			"click",
			(event) => {
				const el = event.target.closest("[data-hm-act]");
				if (!el || el.disabled) return;
				const app = el.closest("[data-hm-scene]");
				const scene = app && scenes.find((s) => s.app === app);
				if (!scene) return;
				const act = el.getAttribute("data-hm-act");
				if (act === "incognito") {
					setIncognito(!S.incognito);
				} else if (act === "send") {
					scene.send();
				} else if (act === "attach") {
					const menu = el.closest(".menu");
					if (menu && window.kitClose) window.kitClose(menu.id);
					scene.addFile();
				} else if (act === "remove-file") {
					scene.files.splice(Number(el.getAttribute("data-i")), 1);
					scene.syncFiles();
					scene.syncSend();
					log("Removed an attachment");
				} else if (act === "thinking") {
					const on = el.getAttribute("aria-checked") !== "true";
					el.setAttribute("aria-checked", String(on));
					log("Thinking " + (on ? "on" : "off"));
				} else if (act === "dismiss-notice") {
					S.noticeOpen = false;
					scenes.forEach((s) => s.syncBoard(true));
					log("Admin notice dismissed (the switch brings it back)");
				} else if (act === "dismiss-memory") {
					S.memoryDismissed += 1;
					scenes.forEach((s) => {
						const part = $('[data-hm-part="memory"]', s.app);
						if (part && PARTS.memory.want()) {
							part.innerHTML = memoryHtml();
							window.kitIcons(part);
						}
						s.syncBoard(true);
					});
					log(PARTS.memory.want() ? "Dismissed: the next message shows" : "Memory's notice dismissed (the switch brings it back)");
				}
				event.stopPropagation();
			},
			true,
		);
		document.addEventListener("kit:change", (event) => {
			const el = event.target.closest && event.target.closest("[data-hm-toggle]");
			if (el) {
				const key = el.getAttribute("data-hm-toggle");
				const on = Boolean(event.detail && event.detail.checked);
				if (key === "incognito") setIncognito(on);
				else if (key === "running") setRunning(on);
				else if (key === "admin") setAdmin(on);
				else if (key === "memory") setMemory(on);
				else if (key === "fresh") setFresh(on);
				return;
			}
			const seg = event.target.closest && event.target.closest("[data-hm-seg]");
			if (seg && event.detail && event.detail.value) {
				const key = seg.getAttribute("data-hm-seg");
				const value = event.detail.value;
				if (key === "count") closeup.count = Number(value);
				if (key === "names") closeup.names = value;
				if (key === "width") closeup.width = Number(value);
				renderCloseup();
			}
		});
		// the harness switched device or language: a hidden frame measures its field again
		window.addEventListener("kit:state", () => setTimeout(() => scenes.forEach((s) => s.autosize()), 60));
	}

	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
	else init();
})();
