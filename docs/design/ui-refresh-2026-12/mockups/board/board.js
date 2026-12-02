/* The Board mockup: behaviour.
   One Scene per frame builds the chat (desktop), the board in its panel, the composer (in the chat, or docked at the board's
   foot) and keeps their state. The kit owns every piece it draws (the ring, the ghost, the pin, the bar, the popover, the quote
   chip, the docked composer, the notes); this file only puts them together and moves them. Runs before kit.js, so the frames
   are filled before the harness wraps them.
   Layouts: "chat"     desktop: the chat, with the board docked beside it
            "board"    phone: the board fills the screen, the composer docked at its foot
            "expanded" desktop: the board across the page, a Notes column beside it, the composer docked
   Words and content: board-data.js. */
(function () {
	"use strict";
	const D = window.BD_DATA;
	const CHROME = window.BOARD_CHROME;
	const TITLE = D.TITLE;
	const W = D.WORLD;

	/* ------------------------------------------------------------ helpers */
	const $ = (s, r) => (r || document).querySelector(s);
	const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
	const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	const ic = (name, size, stroke, cls) => `<i${cls ? ` class="${cls}"` : ""} data-icon="${name}" data-size="${size || 16}" data-stroke="${stroke || 2}"></i>`;
	const log = (m) => window.kitLog && window.kitLog(m);
	const toast = (o) => window.kitToast && window.kitToast(o);
	const icons = (el) => window.kitIcons && window.kitIcons(el);
	const reduced = () => document.documentElement.classList.contains("reduce-motion") || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
	const clip = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
	const clone = (o) => JSON.parse(JSON.stringify(o));
	const count = (n) => (window.kit && window.kit.count ? String(window.kit.count(n)) : String(n));
	const blocksWord = (n) => (n === 1 ? "block" : "blocks");

	const shared = { state: "landing", sel: "note", failNext: false, since: false };
	const scenes = [];
	const TIMING = { work: 1800 };

	const BL = {};
	D.BLOCKS.forEach((b) => (BL[b.id] = b));
	const NOTE_PICKS = ["n1", "n3", "n5", "ch", "n2"];

	/* a drawn keyboard, only to see how much screen is left */
	const keyRow = (letters) => `<div class="kit-keys">${letters.split("").map(() => '<span class="kit-key"></span>').join("")}</div>`;
	const KEYBOARD =
		`<div class="kit-suggest"><span>I</span><span>The</span><span>I'm</span></div>` +
		keyRow("qwertyuiop") +
		keyRow("asdfghjkl") +
		`<div class="kit-keys"><span class="kit-key kit-key--wide"></span>${"zxcvbnm".split("").map(() => '<span class="kit-key"></span>').join("")}<span class="kit-key kit-key--wide"></span></div>` +
		`<div class="kit-keys"><span class="kit-key kit-key--wide"></span><span class="kit-key kit-key--space"></span><span class="kit-key kit-key--action"></span></div>`;

	/* a block's own words ("" when it has none: a photo, a chart, an arrow); `now` says what a note reads on the board now */
	const wordsOf = (b, now) => (b.kind === "note" ? (now ? now(b.id) : b.text) : b.kind === "frame" ? b.name : "");
	const nameOf = (id, now) => wordsOf(BL[id], now) || D.KIND_NAME[BL[id].kind];
	/* the chip is for the person: a block's own words, else its kind, "+2 more", or "The whole board" */
	const quoteName = (ids, now) => {
		if (!ids.length) return "The whole board";
		const first = BL[ids[0]];
		const w = wordsOf(first, now);
		const head = w ? `“${w}”` : D.KIND_NAME[first.kind];
		return ids.length > 1 ? `${head} +${ids.length - 1} more` : head;
	};
	/* what the sent message carries: the selected blocks' own words as a quote, and nothing for a selection without words
	   (a photo alone, the whole board): no app words in the person's message, Alfy learns the blocks from the request's ids */
	const sentQuote = (ids, now) => Array.from(new Set(ids.map((id) => wordsOf(BL[id], now)).filter(Boolean))).map((w) => `“${w}”`).join(", ");

	/* ------------------------------------------------------------ the scene */
	class Scene {
		constructor(root, o) {
			this.root = root;
			this.o = o;
			this.id = o.id;
			root.id = o.id;
			this.phone = o.device === "phone";
			this.layout = o.layout;
			this.timers = [];
			this.instant = false;
			this.now = (id) => this.view(id).text;
			this.resetState();
			this.build();
			this.bind();
			this.renderAll();
		}

		/* ---------------------------------------------------- state */
		resetState() {
			this.timers.forEach(clearTimeout);
			this.timers = [];
			this.s = {
				phase: "idle", // idle | working | landed
				run: -1, // the scripted run that landed
				status: { n3: "idle", n1: "idle", n6: "idle", n4: "idle", n2: "idle" }, // idle | pending | done | undone | mine
				since: {}, // blocks you changed after Alfy's change (Undo leaves them)
				cur: 0,
				sel: [], // the selected block ids
				quoted: null, // {ids, text}: what is in the composer
				askAgain: false,
				refusal: null, // {kind, handled}
				forceRefusal: null,
				forceKept: false,
				keptNote: false,
				afterNote: "",
				armed: false, // the Note tool is armed
				mode: "board", // board | history
				notes: clone(D.NOTES),
				composing: null, // {target}: a note being written
				editing: null,
				curNote: null,
				deleted: null,
				marginOpen: true,
				chat: clone(D.CHAT),
				peek: null,
				keyboard: false,
				moments: clone(D.MOMENTS),
				panelOpen: true,
				cardCount: 0,
				cardNote: "",
				failed: null,
			};
		}
		later(fn, ms) {
			const t = setTimeout(fn, ms);
			this.timers.push(t);
			return t;
		}
		run() {
			return D.RUNS[Math.max(0, this.s.run)];
		}
		pendingIds() {
			const order = this.s.run >= 0 ? D.RUNS[this.s.run].changes : [];
			return order.filter((id) => this.s.status[id] === "pending");
		}
		fadeMs() {
			return reduced() || this.instant ? 0 : 190;
		}
		visible() {
			return this.root.getClientRects().length > 0;
		}
		notify(o) {
			if (this.instant || !this.visible()) return;
			toast(Object.assign({ in: this.root }, o));
		}

		/* ---------------------------------------------------- skeleton (built once) */
		build() {
			const p = this.id;
			const panelCls = `side-panel${this.layout === "chat" ? "" : " side-panel--static"} is-open${this.layout === "expanded" ? " bd-expanded" : ""}`;
			const panel = `<aside class="${panelCls}" data-slot="panel" aria-label="${esc(TITLE)}"><div data-slot="head"></div><div class="bd-body" data-slot="body"></div><div data-slot="dock"></div></aside>`;
			let html;
			if (this.layout === "chat") {
				this.root.classList.add("has-panel");
				html =
					CHROME.sidebar(`${p}-`, { current: true }) +
					`<div class="main"><div class="main-top"><span>Balatoni nyaralás</span><span>/</span><strong>Long weekend at Balaton</strong></div><div class="thread" data-slot="thread"><div class="thread-inner" data-slot="chat"></div></div><div class="composer-dock" data-slot="composer"></div></div>` +
					panel;
			} else if (this.layout === "expanded") {
				html = CHROME.sidebar(`${p}-`, { current: true }) + panel;
			} else {
				html = panel + `<div class="kit-keyboard" data-slot="keyboard" hidden aria-hidden="true">${KEYBOARD}</div>`;
			}
			if (this.layout !== "board") html += CHROME.menus(`${p}-`, {});
			html += this.overlaysHTML();
			this.root.innerHTML = html;
			this.scan();
			if (this.slots.composer) this.slots.composer.innerHTML = this.composerHTML();
			if (this.slots.dock) this.slots.dock.innerHTML = this.dockHTML();
			this.scan();
			this.pop = $(`#${p}-pop`, this.root);
			icons(this.root);
		}
		scan() {
			this.slots = {};
			$$("[data-slot]", this.root).forEach((el) => {
				this.slots[el.getAttribute("data-slot")] = el;
			});
		}
		overlaysHTML() {
			const p = this.id;
			const notes = `<div class="layer" id="${p}-notes" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
				<div class="dialog dialog--sheet" role="dialog" aria-modal="true" aria-labelledby="${p}-notes-t" tabindex="-1"><button type="button" class="sheet-grabber" aria-label="Close"></button>
					<div class="dialog-main"><h2 class="dialog-title" id="${p}-notes-t">Notes</h2><p class="dialog-desc">Your own notes on this board. Alfy does not read them.</p><div class="dialog-body"><div class="note-list" data-slot="sheet-notes"></div></div></div>
					<div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Close</button></div></div></div></div>`;
			const restore = `<div class="layer" id="${p}-restore" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
				<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}-restore-t" aria-describedby="${p}-restore-d" tabindex="-1"><h2 class="dialog-title" id="${p}-restore-t">Restore this version</h2>
					<p class="dialog-desc" id="${p}-restore-d" data-slot="restore-text">Bring back this version? What you have now stays in History.</p>
					<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-bd="restore-yes">Restore</button></div></div></div></div>`;
			return `<div class="popover change-pop menu--sheet" id="${p}-pop" role="dialog" aria-label="Alfy's change" hidden></div>` + (this.layout === "expanded" ? "" : notes) + restore;
		}
		composerHTML() {
			return `<div class="composer-stack">
				<div class="field-surface"><div class="composer-line">
					<textarea class="input--bare input--grow" rows="1" placeholder="Ask about ${esc(TITLE)}" aria-label="Message" data-bd-field></textarea>
					<div class="composer-end"><button type="button" class="btn-primary composer-send" data-bd="send" aria-label="Send message" disabled><span class="composer-send-icon is-visible">${ic("send", 18, 2)}</span></button></div>
				</div></div>
				<div class="composer-toolbar">
					<div class="chips composer-toolchips" role="group" aria-label="Composer tools">
						<button type="button" class="chip" aria-haspopup="menu" aria-label="Open composer tools">${ic("plus", 16, 2.2)}</button>
						<button type="button" class="chip chip--fold-2" aria-label="Attach file">${ic("paperclip", 14, 2)}<span class="chip-label">Attach</span></button>
						<button type="button" class="chip model-chip" aria-haspopup="dialog" aria-label="Model: Alfy 1. Change model"><span class="model-icon"><span class="model-icon-fallback">A</span></span><span class="chip-label">Alfy 1</span>${ic("chevron-down", 14, 2)}</button>
						<button type="button" class="chip chip--fold-1" aria-haspopup="dialog">${ic("plug", 14, 2)}<span class="chip-label">Connections</span><span class="chip-count">4</span></button>
					</div>
					<button type="button" class="composer-face ctx-ring" data-level="mid" aria-haspopup="dialog" aria-label="64% of this chat's room used"><svg class="ring-svg" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="9"/><circle class="ring-arc" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="64 100"/></svg><span class="ring-tip" role="tooltip">64% of this chat's room used</span></button>
				</div></div>`;
		}
		dockHTML() {
			if (this.layout === "chat") return "";
			return `<div class="composer-docked">
				<div class="composer-peek" role="status" data-slot="peek" hidden></div>
				<div class="field-surface"><div class="composer-line composer-line--lead">
					<div class="composer-lead"><button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu" data-bd="plus">${ic("plus", 20, 2.2)}</button></div>
					<textarea class="input--bare input--grow" rows="1" placeholder="Ask Alfy about ${esc(TITLE)}…" aria-label="Message" data-bd-field></textarea>
					<div class="composer-end"><button type="button" class="btn-primary composer-send" data-bd="send" aria-label="Send message" disabled><span class="composer-send-icon is-visible">${ic("send", 18, 2)}</span></button></div>
				</div></div></div>`;
		}
		composerRoot() {
			return $(".composer-stack, .composer-docked", this.root);
		}
		field() {
			return $("[data-bd-field]", this.root);
		}

		/* ---------------------------------------------------- rendering */
		renderAll() {
			this.renderPanel();
			this.renderChat();
			this.renderPeek();
			this.syncKeyboard();
		}
		headHTML() {
			const hist = this.s.mode === "history";
			const btn = (act, label, icon, extra) => `<button type="button" class="btn-icon-bare${extra || ""}" data-bd="${act}" aria-label="${label}">${ic(icon, 18, 2)}</button>`;
			let lead = "";
			if (hist) lead = `<button type="button" class="btn-ghost btn-sm bd-crumb" data-bd="history" aria-label="Close history">${ic("chevron-left", 16, 2)}<span>${esc(TITLE)}</span></button>`;
			else if (this.phone) lead = `<button type="button" class="btn-ghost btn-sm bd-crumb" data-bd="back" aria-label="Back to the chat">${ic("chevron-left", 16, 2)}<span>Chat</span></button>`;
			let actions = "";
			if (!hist) {
				actions += `<button type="button" class="btn-ghost btn-sm" data-bd="notes" aria-label="Notes (${this.s.notes.length})">${ic("message-square", 16, 2)}<span>Notes</span><span class="count-badge count-badge--tint">${this.s.notes.length}</span></button>`;
				actions += btn("download", "Download", "download");
			}
			actions += btn("history", hist ? "Close history" : "History", "clock", hist ? " is-on" : "");
			if (!hist && !this.phone) {
				actions += btn("expand", this.layout === "expanded" ? "Shrink the board" : "Expand the board", this.layout === "expanded" ? "minimize-2" : "maximize-2");
				if (this.layout === "chat") actions += btn("close", "Close the board", "x");
			}
			const meta = hist ? `${this.s.moments.length} versions` : "Board · edited just now";
			return `<header class="side-panel-head"><div class="row">${lead}<div class="row end grow" style="--gap: 2px">${actions}</div></div><h2 class="side-panel-title">${hist ? "History" : esc(TITLE)}</h2><p class="side-panel-meta">${meta}</p></header>`;
		}
		toolsHTML() {
			const b = (act, label, icon, extra) => `<button type="button" class="btn-icon-bare btn-sm${extra || ""}" data-bd="${act}" aria-label="${label}"${extra && extra.includes("is-on") ? ' aria-pressed="true"' : ""}>${ic(icon, 16, 2)}</button>`;
			return `<div class="toolbar toolbar--pill toolbar--overlay" role="toolbar" aria-label="Board tools" data-slot="tools">${b("tool-select", "Select", "mouse-pointer", " is-on")}${b("tool-draw", "Draw", "pen-line")}<button type="button" class="btn-icon-bare btn-sm" data-bd="tool-note" aria-label="Note tool" aria-pressed="false">${ic("message-square-plus", 16, 2)}</button><span class="toolbar-sep" role="separator"></span><button type="button" class="btn-icon-bare btn-sm" data-bd="undo-step" aria-label="Undo your last step">${ic("undo-2", 16, 2)}</button><button type="button" class="btn-icon-bare btn-sm" data-bd="redo-step" aria-label="Redo" disabled>${ic("redo-2", 16, 2)}</button><span class="toolbar-sep" role="separator"></span><button type="button" class="btn-ghost btn-sm" data-bd="insert" aria-label="Insert">${ic("plus", 16, 2)}<span class="btn-label phone-hide">Insert</span></button><button type="button" class="btn-ghost btn-sm" data-bd="ask-tool" aria-label="Ask Alfy">${ic("sparkles", 16, 2)}<span class="btn-label phone-hide">Ask Alfy</span></button></div>`;
		}
		cornerHTML() {
			return `<div class="bd-corner"><div class="bd-overview" aria-hidden="true"><span></span><span></span><span></span></div><div class="toolbar toolbar--pill" role="group" aria-label="Zoom"><button type="button" class="btn-icon-bare btn-sm" data-bd="zoom" aria-label="Zoom out">${ic("minus", 16, 2)}</button><span class="toolbar-value">70%</span><button type="button" class="btn-icon-bare btn-sm" data-bd="zoom" aria-label="Zoom in">${ic("plus", 16, 2)}</button><button type="button" class="btn-icon-bare btn-sm" data-bd="zoom" aria-label="Fit the board">${ic("scan", 16, 2)}</button></div></div>`;
		}
		barHTML() {
			return `<div class="changes-bar" role="region" aria-label="Alfy's changes" hidden>
				<div class="changes-bar-row" data-bar="row">${ic("sparkles", 16, 2, "changes-bar-icon")}<p class="changes-bar-text"><strong class="changes-bar-title" data-bar="title"></strong><span class="changes-bar-summary" data-bar="summary"></span></p>
					<div class="changes-bar-step" role="group" aria-label="Go to a block"><button type="button" class="btn-icon-bare btn-sm" data-bd="step-prev" aria-label="Previous block">${ic("arrow-up", 16, 2)}</button><span class="changes-bar-count" data-bar="count" aria-live="polite"></span><button type="button" class="btn-icon-bare btn-sm" data-bd="step-next" aria-label="Next block">${ic("arrow-down", 16, 2)}</button></div>
					<div class="changes-bar-actions" data-bar="actions"><button type="button" class="btn-secondary btn-sm" data-bd="undo-all">Undo all</button><button type="button" class="btn-primary btn-sm" data-bd="done">Done</button></div></div>
				<div class="changes-bar-note" data-bar="note" hidden></div></div>`;
		}
		bodyHTML() {
			if (this.s.mode === "history") return this.historyHTML();
			const split = this.layout === "expanded";
			return (
				`<div class="bd-wrap${split ? " bd-split" : ""}"><div class="bd-main">` +
				`<div class="bd-canvas" data-slot="canvas"><div class="work-strip" role="status" hidden><span class="dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="work-strip-text">Alfy is arranging the board</span></div>` +
				`<div class="bd-world" data-slot="world"></div><div class="bd-over" data-slot="over"></div>` +
				`<div class="toolbar toolbar--pill sel-bubble" role="toolbar" aria-label="Selected blocks" hidden></div>` +
				this.cornerHTML() +
				this.toolsHTML() +
				`</div>` +
				this.barHTML() +
				`</div>` +
				(split ? `<aside class="bd-margin" aria-label="Notes"><div class="note-list" data-slot="margin-notes"></div></aside>` : "") +
				`</div>`
			);
		}
		renderPanel() {
			this.slots.head.innerHTML = this.headHTML();
			this.slots.body.innerHTML = this.bodyHTML();
			this.slots.body.classList.toggle("is-history", this.s.mode === "history");
			const dock = this.slots.dock;
			if (dock) dock.hidden = this.s.mode === "history";
			this.el = {
				canvas: $(".bd-canvas", this.slots.body),
				world: $(".bd-world", this.slots.body),
				over: $(".bd-over", this.slots.body),
				bar: $(".changes-bar", this.slots.body),
				pill: $(".sel-bubble", this.slots.body),
				strip: $(".work-strip", this.slots.body),
				tools: $('[data-slot="tools"]', this.slots.body),
				wrap: $(".bd-wrap", this.slots.body),
			};
			this.blockEls = {};
			this.ghostEls = {};
			if (this.s.mode === "board") {
				this.buildWorld();
				this.syncWorld(true);
				this.renderBar();
				this.renderNotes();
				this.syncStrip();
				this.syncMargin();
				if (window.ResizeObserver && this.el.canvas) {
					if (this.ro) this.ro.disconnect();
					this.ro = new ResizeObserver(() => this.fit());
					this.ro.observe(this.el.canvas);
				}
			}
			icons(this.slots.head);
			icons(this.slots.body);
			if (window.kit && window.kit.grow) window.kit.grow(this.slots.body);
			this.fit();
		}
		syncMargin() {
			const m = $(".bd-margin", this.slots.body);
			if (m) m.hidden = !this.s.marginOpen;
			if (this.el.wrap) this.el.wrap.classList.toggle("is-margin-closed", !this.s.marginOpen);
		}

		/* ---------------------------------------------------- the board (the stage) */
		buildWorld() {
			const world = this.el.world;
			world.style.width = W.w + "px";
			world.style.height = W.h + "px";
			let html = "";
			D.BLOCKS.forEach((b) => {
				if (b.kind === "arrow") return;
				html += `<div class="bd-block bd-${b.kind}${b.tint ? ` bd-tint-${b.tint}` : ""}" data-block="${b.id}" tabindex="0" role="button" aria-label="${esc(nameOf(b.id))}">${this.blockInner(b)}</div>`;
			});
			html += `<svg class="bd-arrows" width="${W.w}" height="${W.h}" viewBox="0 0 ${W.w} ${W.h}" aria-hidden="true"><defs><marker id="${this.id}-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="bd-arrowhead"/></marker></defs></svg>`;
			world.innerHTML = html;
			$$("[data-block]", world).forEach((el) => (this.blockEls[el.getAttribute("data-block")] = el));
		}
		blockInner(b) {
			if (b.kind === "frame") return `<span class="bd-frame-label">${esc(b.name)}</span>`;
			if (b.kind === "note") return `<span class="bd-note-text">${esc(b.text)}</span>`;
			if (b.kind === "photo")
				return `<svg viewBox="0 0 220 150" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="bd-ph-sky" width="220" height="150"/><circle class="bd-ph-sun" cx="168" cy="38" r="14"/><path class="bd-ph-far" d="M0 92 L48 62 L92 88 L138 58 L220 96 L220 150 L0 150 Z"/><rect class="bd-ph-lake" y="96" width="220" height="54"/><path class="bd-ph-near" d="M0 150 L0 124 L36 112 L74 128 L74 150 Z"/></svg>`;
			if (b.kind === "chart") {
				const bars = [[34, 64, "Stay"], [34 + 52, 46, "Food"], [34 + 104, 30, "Travel"], [34 + 156, 20, "Boat"]];
				return `<span class="bd-chart-title">${esc(b.title)}</span><svg viewBox="0 0 232 112" width="100%" height="112" aria-hidden="true"><line class="bd-axis" x1="20" y1="92" x2="224" y2="92"/>${bars.map(([x, h, l]) => `<rect class="bd-bar" x="${x}" y="${92 - h}" width="30" height="${h}" rx="3"/><text class="bd-axis-text" x="${x + 15}" y="106" text-anchor="middle">${l}</text>`).join("")}</svg>`;
			}
			return "";
		}
		/* what a block looks like now: its place, words, and whether it is there */
		view(id) {
			const b = BL[id];
			const c = D.CHANGES[id];
			const st = this.s.status[id];
			const applied = st === "pending" || st === "done";
			const v = { x: b.x, y: b.y, w: b.w, h: b.h, text: b.text, present: !b.absent, ring: false };
			if (!c) return v;
			if (c.kind === "moved" && applied) {
				v.x = c.to.x;
				v.y = c.to.y;
			} else if (c.kind === "moved" && st === "mine") {
				v.x = D.KEPT.yourPlace.x; // you moved it too, to a place of your own: yours stands
				v.y = D.KEPT.yourPlace.y;
			}
			if (c.kind === "words") {
				if (applied) v.text = c.after;
				else if (st === "mine") v.text = D.KEPT.yourWords;
			}
			if (c.kind === "added") v.present = applied;
			if (c.kind === "removed") v.present = !applied;
			v.ring = st === "pending" && c.kind !== "removed";
			return v;
		}
		syncWorld(first) {
			if (!this.el || !this.el.world) return;
			const world = this.el.world;
			world.classList.toggle("is-instant", !!first || this.instant);
			D.BLOCKS.forEach((b) => {
				if (b.kind === "arrow") return;
				const el = this.blockEls[b.id];
				if (!el) return;
				const v = this.view(b.id);
				el.style.left = v.x + "px";
				el.style.top = v.y + "px";
				el.style.width = v.w + "px";
				el.style.height = v.h + "px";
				if (b.kind === "note") {
					const t = $(".bd-note-text", el);
					if (t && t.textContent !== v.text) t.textContent = v.text;
					el.setAttribute("aria-label", v.text);
				}
				this.showBlock(el, v.present, first);
				const left = this.s.refusal && !this.s.refusal.handled && this.s.refusal.kind === "stale" && D.REFUSALS.stale.block === b.id;
				this.setRing(el, v.ring || !!left, !!left);
				el.classList.toggle("is-selected", this.s.sel.includes(b.id));
				el.classList.toggle("is-quoted", !!(this.s.quoted && this.s.quoted.ids.includes(b.id)));
			});
			this.syncGhosts();
			this.syncCurrent();
			this.drawArrows();
			this.renderOver();
			if (first || this.instant) this.later(() => world.classList.remove("is-instant"), 30);
			else world.classList.remove("is-instant");
		}
		showBlock(el, present, first) {
			if (present && el.hidden) {
				el.hidden = false;
				if (!first && !this.instant && !reduced()) {
					el.classList.add("is-entering");
					requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("is-entering")));
				}
			} else if (!present && !el.hidden) el.hidden = true;
		}
		/* a ring arrives with is-clearing and takes it off on the next frame; it leaves with is-clearing, and the class goes when that ends */
		setRing(el, on, left) {
			const has = el.classList.contains("board-ring");
			el.classList.toggle("board-ring--left", on && !!left);
			if (on && !has) {
				el.classList.add("board-ring", "is-clearing");
				void el.offsetWidth;
				if (this.instant || reduced()) el.classList.remove("is-clearing");
				else requestAnimationFrame(() => el.classList.remove("is-clearing"));
			} else if (on && has) el.classList.remove("is-clearing");
			else if (!on && has) {
				el.classList.add("is-clearing");
				const drop = () => el.classList.remove("board-ring", "board-ring--left", "is-clearing", "is-current");
				if (this.fadeMs()) this.later(drop, this.fadeMs());
				else drop();
			}
		}
		syncGhosts() {
			const world = this.el.world;
			const want = D.BLOCKS.filter((b) => D.CHANGES[b.id] && D.CHANGES[b.id].kind === "removed" && this.s.status[b.id] === "pending").map((b) => b.id);
			want.forEach((id) => {
				if (this.ghostEls[id]) return;
				const b = BL[id];
				const g = document.createElement("div");
				g.className = "board-ghost bd-ghost";
				g.setAttribute("data-ghost", id);
				g.setAttribute("tabindex", "0");
				g.setAttribute("role", "button");
				g.setAttribute("aria-haspopup", "dialog");
				g.setAttribute("aria-label", `Removed: ${b.text}`);
				g.style.left = b.x + "px";
				g.style.top = b.y + "px";
				g.style.width = b.w + "px";
				g.style.height = b.h + "px";
				g.innerHTML = `<span class="board-ghost-text">${esc(b.text)}</span>`;
				world.appendChild(g);
				this.ghostEls[id] = g;
			});
			Object.keys(this.ghostEls).forEach((id) => {
				if (want.includes(id)) return;
				const g = this.ghostEls[id];
				delete this.ghostEls[id];
				g.classList.add("is-clearing");
				if (this.fadeMs()) this.later(() => g.remove(), this.fadeMs());
				else g.remove();
			});
		}
		syncCurrent() {
			if (!this.el || !this.el.world) return;
			const id = this.pendingIds()[this.s.cur];
			D.BLOCKS.forEach((b) => {
				const el = this.blockEls[b.id];
				if (el) el.classList.toggle("is-current", b.id === id && el.classList.contains("board-ring"));
			});
			Object.keys(this.ghostEls).forEach((gid) => this.ghostEls[gid].classList.toggle("is-current", gid === id));
		}
		drawArrows() {
			const svg = $(".bd-arrows", this.el.world);
			if (!svg) return;
			$$("line", svg).forEach((l) => l.remove());
			D.BLOCKS.filter((b) => b.kind === "arrow").forEach((a) => {
				const f = this.view(a.from);
				const t = this.view(a.to);
				if (!f.present || !t.present) return;
				let x1, y1, x2, y2;
				if (t.x >= f.x + f.w - 4) {
					x1 = f.x + f.w;
					y1 = f.y + f.h / 2;
					x2 = t.x;
					y2 = t.y + t.h / 2;
				} else {
					x1 = f.x + f.w / 2;
					y1 = f.y + f.h;
					x2 = t.x + t.w / 2;
					y2 = t.y;
				}
				const sel = this.s.sel.includes(a.id) ? " is-selected" : "";
				svg.insertAdjacentHTML("beforeend", `<line class="bd-arrow-hit" data-block="${a.id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><line class="bd-arrow${sel}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#${this.id}-head)"/>`);
			});
		}
		/* the camera: the board fits its canvas (the whole board is always in view in this mockup) */
		fit() {
			const c = this.el && this.el.canvas;
			if (!c || !this.el.world) return;
			const cw = c.clientWidth;
			const ch = c.clientHeight;
			if (!cw || !ch) return;
			const padTop = this.typing ? 12 : 40;
			const padBottom = this.typing ? 16 : 116;
			const side = 12;
			const s = Math.max(0.3, Math.min(this.layout === "expanded" ? 1.25 : 1.1, (cw - side * 2) / W.w, (ch - padTop - padBottom) / W.h));
			const tx = Math.round((cw - W.w * s) / 2);
			const ty = this.phone ? padTop : Math.round(padTop + (ch - padTop - padBottom - W.h * s) / 2);
			this.cam = { s, tx, ty };
			this.el.world.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
			this.renderOver();
			this.placePill();
		}
		toScreen(x, y) {
			const k = this.cam || { s: 1, tx: 0, ty: 0 };
			return { x: k.tx + x * k.s, y: k.ty + y * k.s };
		}
		box(ids) {
			const rs = ids.filter((id) => BL[id].kind !== "arrow").map((id) => this.view(id));
			const arrows = ids.filter((id) => BL[id].kind === "arrow").map((id) => BL[id]);
			arrows.forEach((a) => {
				rs.push(this.view(a.from), this.view(a.to));
			});
			if (!rs.length) return null;
			const x1 = Math.min(...rs.map((r) => r.x));
			const y1 = Math.min(...rs.map((r) => r.y));
			const x2 = Math.max(...rs.map((r) => r.x + r.w));
			const y2 = Math.max(...rs.map((r) => r.y + r.h));
			return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
		}
		/* pins and the dashed working frame sit in a layer above the zoomed board, so they keep their size */
		renderOver() {
			const over = this.el && this.el.over;
			if (!over || !this.cam) return;
			let html = "";
			this.s.notes.forEach((n) => {
				const at = this.pinPoint(n.target);
				if (!at) return;
				const p = this.toScreen(at.x, at.y);
				html += `<button type="button" class="board-pin${this.s.curNote === n.id ? " is-current" : ""}" data-note="${n.id}" style="left: ${Math.round(p.x)}px; top: ${Math.round(p.y)}px" aria-label="Note on ${esc(this.targetName(n.target))}">${ic("message-square", 12, 2)}</button>`;
			});
			const draft = this.s.composing && this.pinPoint(this.s.composing.target);
			if (draft) {
				const p = this.toScreen(draft.x, draft.y);
				html += `<button type="button" class="board-pin is-draft" data-draft="1" style="left: ${Math.round(p.x)}px; top: ${Math.round(p.y)}px" aria-label="The note being written">${ic("message-square", 12, 2)}</button>`;
			}
			html += `<div class="board-work" ${this.s.phase === "working" ? "" : "hidden"} style="${this.workStyle()}"></div>`;
			over.innerHTML = html;
			icons(over);
		}
		workStyle() {
			if (this.s.phase !== "working") return "";
			const bx = this.box(this.run().named);
			if (!bx) return "";
			const a = this.toScreen(bx.x - 12, bx.y - 12);
			const k = this.cam.s;
			return `left: ${Math.round(a.x)}px; top: ${Math.round(a.y)}px; width: ${Math.round((bx.w + 24) * k)}px; height: ${Math.round((bx.h + 24) * k)}px`;
		}
		pinPoint(t) {
			if (t.block) {
				const v = this.view(t.block);
				return v.present ? { x: v.x + v.w, y: v.y } : null;
			}
			if (t.spot) return t.spot;
			return null;
		}
		targetName(t) {
			if (t.block) return nameOf(t.block, this.now);
			if (t.spot) return "a spot on the board";
			return t.gone || "a removed block";
		}
		syncStrip() {
			if (this.el && this.el.strip) this.el.strip.hidden = this.s.phase !== "working";
			this.renderOver();
		}

		/* the changes bar */
		renderBar() {
			const bar = this.el && this.el.bar;
			if (!bar) return;
			const ids = this.pendingIds();
			const n = ids.length;
			const q = (k) => $(`[data-bar="${k}"]`, bar);
			if (n > 0) {
				q("title").textContent = this.phone ? `${count(n)} ${blocksWord(n)} changed` : `Alfy changed ${count(n)} ${blocksWord(n)}`;
				q("summary").textContent = this.run().summary;
				this.renderBarCount();
			}
			q("row").hidden = n === 0;
			const note = q("note");
			const r = this.s.refusal && !this.s.refusal.handled ? D.REFUSALS[this.s.refusal.kind] : null;
			let html = "";
			let cls = "changes-bar-note";
			if (r) html = `${ic("triangle-alert", 14, 2)}<span>Left 1 block alone: ${esc(r.name === "a new block" ? r.name + ", because " + r.reason : r.reason)}</span><button type="button" class="btn-ghost btn-sm" data-bd="show-left">Show</button>`;
			else if (this.s.afterNote) {
				cls += " changes-bar-note--info";
				html = `${ic("info", 14, 2)}<span>${esc(this.s.afterNote)}</span><button type="button" class="btn-ghost btn-sm" data-bd="note-done">Done</button>`;
			} else if (this.s.keptNote) {
				cls += " changes-bar-note--info";
				html = `${ic("info", 14, 2)}<span>Kept your version of ${D.KEPT.ids.length} blocks</span>`;
			}
			note.className = cls;
			note.innerHTML = html;
			icons(note);
			note.hidden = !html;
			bar.hidden = !(n > 0 || html);
		}
		renderBarCount() {
			const ids = this.pendingIds();
			const c = $('[data-bar="count"]', this.el.bar);
			if (c) c.textContent = ids.length ? `${Math.min(this.s.cur, ids.length - 1) + 1}/${count(ids.length)}` : "";
		}

		/* the chat (desktop) */
		renderChat() {
			const host = this.slots.chat;
			if (!host) return;
			host.innerHTML = this.s.chat.map((m) => this.msgHTML(m)).join("");
			icons(host);
			const th = this.slots.thread;
			if (th) th.scrollTop = th.scrollHeight;
		}
		msgHTML(m) {
			if (m.role === "user") return `<div class="msg msg--user"><div class="msg-user">${m.quote ? `<p class="msg-quote">${esc(m.quote)}</p>` : ""}${esc(m.text)}</div></div>`;
			let parts = "";
			if (m.tool === "editing") parts += `<p class="msg-meta"><i class="spinner" data-icon="loader" data-size="14" data-stroke="2" role="status" aria-label="Working"></i>Editing ${esc(TITLE)}…</p>`;
			if (m.tool === "edited") parts += `<p class="msg-meta">${ic("check", 14, 2)}Edited ${esc(TITLE)}</p>`;
			if (m.text) parts += `<div class="msg-assistant"><p>${esc(m.text)}</p></div>`;
			if (m.card) parts += this.cardHTML(m.card);
			if (m.error) parts += `<div class="notice notice--error" role="alert">${ic("circle-alert", 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">${esc(m.error)}</p><div class="notice-actions"><button type="button" class="btn-secondary btn-sm" data-bd="try-again">Try again</button></div></div></div>`;
			return `<div class="msg msg--tight">${parts}</div>`;
		}
		cardHTML(card) {
			const changes = card.kind === "changes";
			const n = this.s.cardCount || 4;
			const title = changes ? `Changed ${n} ${blocksWord(n)} of ${TITLE}` : card.title;
			const meta = changes ? "Board · " + (this.s.cardNote || "just now") : card.meta;
			const btn = changes ? "Show" : "Open";
			return `<div class="card card--flush bd-card"><div class="list-row"><button type="button" class="list-main" data-bd="card-open"><span class="list-lead">${ic("layout-grid", 18, 1.75)}</span><span class="list-text"><span class="list-title">${esc(title)}</span><span class="list-meta">${esc(meta)}</span></span></button><div class="list-trail"><button type="button" class="btn-secondary btn-sm" data-bd="card-open">${btn}</button></div></div></div>`;
		}

		/* the reply peek (docked composer) */
		renderPeek() {
			const peek = this.slots.peek;
			if (!peek) return;
			const p = this.s.peek;
			if (!p) {
				peek.hidden = true;
				return;
			}
			peek.classList.toggle("is-error", !!p.error);
			peek.innerHTML = p.error
				? `${ic("circle-alert", 16, 2)}<p class="composer-peek-text">${esc(p.text)}</p><div class="composer-peek-actions"><button type="button" class="btn-ghost btn-sm" data-bd="try-again">Try again</button><button type="button" class="btn-icon-bare btn-sm" data-bd="peek-close" aria-label="Dismiss">${ic("x", 14, 2)}</button></div>`
				: `${ic("sparkles", 16, 2)}<p class="composer-peek-text"><strong>Alfy:</strong> ${esc(p.text)}</p><div class="composer-peek-actions"><button type="button" class="btn-ghost btn-sm" data-bd="peek-open">Open chat</button><button type="button" class="btn-icon-bare btn-sm" data-bd="peek-close" aria-label="Dismiss">${ic("x", 14, 2)}</button></div>`;
			icons(peek);
			peek.hidden = false;
		}
		syncKeyboard() {
			const kb = this.slots.keyboard;
			if (!kb) return;
			kb.hidden = !this.s.keyboard;
			const r = this.composerRoot();
			if (r) r.classList.toggle("has-keyboard", !!this.s.keyboard);
			// with the keyboard up the board gives its floating tools and its room back, so the blocks stay readable
			this.typing = this.phone && !!this.s.keyboard;
			if (this.el && this.el.tools) this.el.tools.hidden = this.typing || (this.phone && !!this.el.pill && !this.el.pill.hidden);
			const corner = this.el && this.el.canvas && $(".bd-corner", this.el.canvas);
			if (corner) corner.hidden = this.typing;
			this.later(() => this.fit(), 60);
		}

		/* ---------------------------------------------------- notes */
		noteOrder(n) {
			const t = n.target;
			if (t.block) return BL[t.block].y * 1000 + BL[t.block].x;
			if (t.spot) return t.spot.y * 1000 + t.spot.x;
			return 1e9;
		}
		noteQuote(n) {
			const t = this.targetName(n.target);
			return t.charAt(0).toUpperCase() + t.slice(1);
		}
		noteHTML(n, gone) {
			const quote = gone ? "The block is gone." : this.noteQuote(n);
			const cur = this.s.curNote === n.id ? " is-current" : "";
			if (this.s.editing === n.id)
				return `<article class="note-card" data-note-card="${n.id}"><p class="note-card-quote">${esc(quote)}</p><div class="note-card-edit"><textarea class="textarea" rows="2" aria-label="Edit the note" data-bd-note-field>${esc(n.text)}</textarea><div class="note-card-edit-actions"><button type="button" class="btn-secondary btn-sm" data-bd="note-cancel">Cancel</button><button type="button" class="btn-primary btn-sm" data-bd="note-save" data-id="${n.id}">Save</button></div></div></article>`;
			return `<article class="note-card${cur}" data-note-card="${n.id}"><p class="note-card-quote">${esc(gone ? `“${n.target.gone}”: ${quote}` : quote)}</p><p class="note-card-text">${esc(n.text)}</p>${n.reply ? `<p class="note-card-reply"><strong>Alfy, earlier:</strong> ${esc(n.reply)}</p>` : ""}<div class="note-card-foot"><span class="note-card-meta">Anna · ${esc(n.time)}</span><span class="note-card-actions"><button type="button" class="btn-icon-bare btn-sm" data-bd="note-edit" data-id="${n.id}" aria-label="Edit the note">${ic("pencil", 14, 2)}</button><button type="button" class="btn-icon-bare btn-sm is-danger" data-bd="note-delete" data-id="${n.id}" aria-label="Delete the note">${ic("trash-2", 14, 2)}</button></span></div></article>`;
		}
		composeHTML() {
			const q = this.targetName(this.s.composing.target);
			return `<article class="note-card" data-composing="1"><p class="note-card-quote">${esc(q)}</p><div class="note-card-edit"><textarea class="textarea" rows="2" placeholder="Write a note…" aria-label="Note" data-bd-note-field></textarea><div class="note-card-edit-actions"><button type="button" class="btn-secondary btn-sm" data-bd="note-cancel">Cancel</button><button type="button" class="btn-primary btn-sm" data-bd="note-add" disabled>Add note</button></div></div></article>`;
		}
		notesHTML() {
			const live = this.s.notes.filter((n) => !n.target.gone).sort((a, b) => this.noteOrder(a) - this.noteOrder(b));
			const gone = this.s.notes.filter((n) => n.target.gone);
			let html = this.s.composing ? this.composeHTML() : "";
			html += live.map((n) => this.noteHTML(n)).join("");
			if (gone.length) {
				const fid = `${this.id}-gone`;
				html += `<button type="button" class="btn-ghost btn-sm bd-fold" aria-expanded="false" aria-controls="${fid}">${ic("chevron-down", 14, 2)}<span>Notes on removed blocks (${gone.length})</span></button><div class="bd-gone-wrap" id="${fid}" hidden><div class="note-list">${gone.map((n) => this.noteHTML(n, true)).join("")}</div></div>`;
			}
			return html || `<div class="empty empty--compact"><p class="empty-title">No notes yet</p><p class="empty-text">Select a block and press Note.</p></div>`;
		}
		renderNotes(focus) {
			const html = this.notesHTML();
			[this.margin(), $(`[data-slot="sheet-notes"]`, this.root)].forEach((host) => {
				if (!host) return;
				host.innerHTML = html;
				icons(host);
			});
			const badge = $('[data-bd="notes"]', this.root);
			if (badge) {
				$(".count-badge", badge).textContent = this.s.notes.length;
				badge.setAttribute("aria-label", `Notes (${this.s.notes.length})`);
			}
			this.renderOver();
			if (focus) {
				const f = $("[data-bd-note-field]", this.visibleNotesHost());
				if (f) f.focus();
			}
		}
		margin() {
			return $('[data-slot="margin-notes"]', this.root);
		}
		visibleNotesHost() {
			return this.layout === "expanded" ? this.margin() : $(`[data-slot="sheet-notes"]`, this.root);
		}
		openNotes(focus) {
			if (this.layout === "expanded") {
				this.s.marginOpen = true;
				this.syncMargin();
				this.fit();
			} else if (this.visible()) window.kitOpen && window.kitOpen(`${this.id}-notes`);
			this.renderNotes(focus);
		}
		startNote(target) {
			this.s.sel = [];
			this.hideSel();
			this.s.armed = false;
			this.syncTool();
			this.s.composing = { target };
			this.syncWorld();
			this.openNotes(true);
			log("Note: writing about " + this.targetName(target));
		}
		addNote() {
			const f = $("[data-bd-note-field]", this.visibleNotesHost());
			const text = f ? f.value.trim() : "";
			if (!text || !this.s.composing) return;
			const n = { id: "k" + (Date.now() % 100000), target: this.s.composing.target, text, time: "Just now", reply: "" };
			this.s.notes.push(n);
			this.s.composing = null;
			this.s.curNote = n.id;
			this.renderNotes();
			log("Note added");
			this.notify({ text: "Note added", type: "success" });
		}
		saveNote(id) {
			const f = $("[data-bd-note-field]", this.visibleNotesHost());
			const text = f ? f.value.trim() : "";
			const n = this.s.notes.find((x) => x.id === id);
			if (!n || !text) return;
			n.text = text;
			this.s.editing = null;
			this.renderNotes();
			log("Note changed");
		}
		deleteNote(id) {
			const i = this.s.notes.findIndex((x) => x.id === id);
			if (i < 0) return;
			const n = this.s.notes[i];
			this.s.deleted = { n, i };
			const card = $(`[data-note-card="${id}"]`, this.visibleNotesHost());
			const done = () => {
				this.s.notes.splice(i, 1);
				if (this.s.curNote === id) this.s.curNote = null;
				this.renderNotes();
				log("Note deleted");
			};
			if (card && window.kit && !reduced() && !this.instant) window.kit.leave(card, done);
			else done();
			this.notify({
				text: "Note deleted",
				type: "info",
				action: {
					label: "Undo",
					onClick: () => {
						if (!this.s.deleted) return;
						this.s.notes.splice(Math.min(this.s.deleted.i, this.s.notes.length), 0, this.s.deleted.n);
						this.s.deleted = null;
						this.renderNotes();
						log("Note back");
					},
				},
			});
		}
		focusNote(id) {
			this.s.curNote = id;
			this.renderNotes();
			if (this.layout === "expanded") {
				this.openNotes();
				const card = $(`[data-note-card="${id}"]`, this.margin());
				if (card) card.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
			} else this.openNotes();
		}

		/* ---------------------------------------------------- selection and the pill */
		select(ids) {
			this.s.sel = ids.slice();
			this.syncWorld();
			this.showPill();
			log("Selected: " + quoteName(ids, this.now));
		}
		deselect() {
			if (!this.s.sel.length && !this.s.armed) return;
			this.s.sel = [];
			this.hideSel();
			this.syncWorld();
		}
		hideSel() {
			if (this.el && this.el.pill) this.el.pill.hidden = true;
			if (this.el && this.el.tools) this.el.tools.hidden = !!this.typing;
		}
		showPill() {
			const b = this.el.pill;
			if (!b || !this.s.sel.length) return this.hideSel();
			b.innerHTML = `<button type="button" class="btn-ghost${this.phone ? "" : " btn-sm"}" data-bd="ask-alfy">${ic("sparkles", 16, 2)}<span class="btn-label">Ask Alfy</span></button><button type="button" class="btn-ghost${this.phone ? "" : " btn-sm"}" data-bd="note">${ic("message-square", 16, 2)}<span class="btn-label">Note</span></button>`;
			icons(b);
			b.hidden = false;
			if (this.phone && this.el.tools) this.el.tools.hidden = true; // on a phone the pill takes the foot of the board until it goes
			this.placePill();
		}
		/* under the selected blocks (the kit centres the pill on --sel-x; on a phone it is docked at the foot of the board) */
		placePill() {
			const b = this.el && this.el.pill;
			if (!b || b.hidden || this.phone || !this.cam) return;
			const bx = this.box(this.s.sel);
			if (!bx) return;
			const c = this.el.canvas;
			const mid = this.toScreen(bx.x + bx.w / 2, bx.y + bx.h);
			const bw = b.offsetWidth;
			const bh = b.offsetHeight;
			const x = Math.max(bw / 2 + 8, Math.min(c.clientWidth - bw / 2 - 8, mid.x));
			const y = Math.max(6, Math.min(c.clientHeight - bh - 60, mid.y + 10));
			b.style.setProperty("--sel-x", Math.round(x) + "px");
			b.style.setProperty("--sel-y", Math.round(y) + "px");
			b.style.setProperty("--origin", "50% 0");
		}
		syncTool() {
			const t = $('[data-bd="tool-note"]', this.root);
			if (t) {
				t.setAttribute("aria-pressed", String(this.s.armed));
				t.classList.toggle("is-on", this.s.armed);
			}
			if (this.el && this.el.canvas) this.el.canvas.classList.toggle("is-armed", this.s.armed);
		}
		pickBlock() {
			const ids = shared.sel;
			if (this.o.topic === "notes") {
				const free = NOTE_PICKS.filter((id) => !this.s.notes.some((n) => n.target.block === id) && !(this.s.composing && this.s.composing.target.block === id));
				const next = free.find((id) => !this.s.sel.includes(id)) || free[0] || "n1";
				return [next];
			}
			return (D.SELECTIONS[ids] || D.SELECTIONS.note).slice();
		}

		/* ---------------------------------------------------- the quote and the composer */
		askAlfy() {
			const ids = this.s.sel.slice();
			this.s.sel = [];
			this.hideSel();
			this.setQuote(ids);
			log("Ask Alfy: " + quoteName(ids, this.now) + " is in the composer");
		}
		quoteHTML(q) {
			return `<div class="composer-quote" data-quote="1">${ic("quote", 14, 2)}<p class="composer-quote-text" title="${esc(q.text)}">${esc(q.text)}</p><button type="button" class="btn-icon-bare btn-sm composer-quote-remove" data-bd="quote-remove" aria-label="Remove the quoted blocks">${ic("x", 14, 2)}</button></div>`;
		}
		setQuote(ids, silent) {
			const root = this.composerRoot();
			this.s.quoted = { ids, text: quoteName(ids, this.now) };
			this.s.sel = [];
			const old = $(".composer-quote", root);
			if (old) old.remove();
			const holder = document.createElement("div");
			holder.innerHTML = this.quoteHTML(this.s.quoted);
			const chip = holder.firstElementChild;
			root.insertBefore(chip, $(".field-surface", root));
			icons(chip);
			if (window.kit && !silent) window.kit.enter(chip);
			this.syncWorld();
			if (!silent) {
				const f = this.field();
				if (f) f.focus();
				if (this.phone) {
					this.s.keyboard = true;
					this.syncKeyboard();
				}
			}
		}
		clearQuote(byUser) {
			const root = this.composerRoot();
			const chip = $(".composer-quote", root);
			if (chip) {
				if (window.kit && !reduced() && !this.instant) window.kit.leave(chip);
				else chip.remove();
			}
			this.s.quoted = null;
			if (byUser) this.s.askAgain = false;
			this.syncWorld();
		}
		autosize() {
			const f = this.field();
			if (!f || !window.kit) return;
			const size = window.kit.growField(f);
			const line = f.closest(".composer-line");
			if (this.phone && line) line.classList.toggle("is-grown", !!f.value && size.lines > 1);
		}
		syncSend() {
			const f = this.field();
			const btn = $(".composer-send", this.composerRoot());
			if (f && btn) btn.disabled = !f.value.trim();
		}
		fill(text) {
			const f = this.field();
			if (!f) return;
			f.value = text;
			this.syncSend();
			this.autosize();
			f.focus();
		}

		/* ---------------------------------------------------- sending, working, landing */
		send() {
			const f = this.field();
			const text = f ? f.value.trim() : "";
			if (!text) return;
			const quote = this.s.quoted;
			const again = this.s.askAgain;
			f.value = "";
			this.syncSend();
			this.autosize();
			if (this.phone) {
				this.s.keyboard = false;
				this.syncKeyboard();
			}
			this.s.peek = null;
			this.renderPeek();
			this.clearQuote(false);
			this.s.askAgain = false;
			this.s.chat.push({ role: "user", text, quote: quote ? sentQuote(quote.ids, this.now) : "" });
			log("Send: " + clip(text, 50));
			if (this.s.run < 0 || again || this.canRepeat()) this.runAlfy(again ? 1 : 0, { text, quote });
			else this.followUp();
		}
		canRepeat() {
			return this.s.run === 0 && this.run().changes.every((id) => ["undone"].includes(this.s.status[id]));
		}
		followUp() {
			this.moveOn("message");
			this.s.chat.push({ role: "alfy", text: "Noted. Tell me what to change and I will look at it." });
			this.renderChat();
			if (this.phone || this.layout === "expanded") {
				this.s.peek = { text: "Noted. Tell me what to change and I will look at it." };
				this.renderPeek();
			}
		}
		runAlfy(i, o) {
			o = o || {};
			if (this.pendingIds().length) this.moveOn("ask");
			this.s.phase = "working";
			this.s.run = i;
			this.s.chat.push({ role: "alfy", tool: "editing" });
			this.renderChat();
			this.syncStrip();
			log("Alfy is arranging the board");
			if (shared.failNext && !o.instant) {
				this.later(() => this.fail(o), 1200);
				return;
			}
			if (o.instant) this.land(i, o);
			else this.later(() => this.land(i, o), TIMING.work);
		}
		land(i, o) {
			o = o || {};
			const run = D.RUNS[i];
			run.changes.forEach((id) => (this.s.status[id] = "pending"));
			this.s.keptNote = false;
			if (i === 0 && this.s.forceKept) {
				D.KEPT.ids.forEach((id) => (this.s.status[id] = "mine"));
				this.s.keptNote = true;
			}
			this.s.cur = 0;
			this.s.phase = "landed";
			if (i === 0 && this.s.forceRefusal) this.s.refusal = { kind: this.s.forceRefusal, handled: false };
			const n = this.pendingIds().length;
			this.s.cardCount = n;
			this.s.cardNote = "";
			const idx = this.s.chat.map((m) => m.tool).lastIndexOf("editing");
			const done = { role: "alfy", tool: "edited", text: run.reply, card: { kind: "changes" } };
			if (idx >= 0) this.s.chat[idx] = done;
			else this.s.chat.push(done);
			this.s.peek = this.phone || this.layout === "expanded" ? { text: run.summary + "." } : null;
			this.syncStrip();
			this.syncWorld();
			this.renderBar();
			this.renderChat();
			this.renderPeek();
			log(`Alfy changed ${n} ${blocksWord(n)}`);
		}
		fail(o) {
			shared.failNext = false;
			$$('[data-bd-toggle="fail"]').forEach((t) => t.setAttribute("aria-checked", "false"));
			// the turn stays in the chat as a failed turn (as the app's do); Try again sends the same message again
			const lastUser = this.s.chat.map((m) => m.role).lastIndexOf("user");
			if (lastUser >= 0) this.s.chat.splice(lastUser + 1);
			this.s.failed = { text: o.text, quote: o.quote, run: this.s.run };
			this.s.phase = "idle";
			this.s.run = -1;
			const msg = "Alfy couldn't answer.";
			if (this.layout === "chat") this.s.chat.push({ role: "alfy", error: msg });
			else this.s.peek = { text: msg, error: true };
			this.syncStrip();
			this.renderChat();
			this.renderPeek();
			log("The ask failed");
		}
		tryAgain() {
			const f = this.s.failed;
			this.s.peek = null;
			this.renderPeek();
			if (this.layout === "chat") {
				this.s.chat = this.s.chat.filter((m) => !m.error);
				this.renderChat();
			}
			if (!f) return this.send();
			this.s.failed = null;
			log("Try again: the same message is sent again");
			this.runAlfy(f.run >= 0 ? f.run : 0, { text: f.text, quote: f.quote });
		}

		/* ---------------------------------------------------- deciding about the changes */
		moveOn() {
			const ids = this.pendingIds();
			if (ids.length) this.finish(ids, "done");
			this.s.afterNote = "";
			this.s.keptNote = false;
			this.renderBar();
		}
		/* set the new state at once (the bar follows), fade the marks, then the blocks take their final form */
		finish(ids, status) {
			if (!ids.length) return;
			ids.forEach((id) => (this.s.status[id] = status));
			this.s.cur = 0;
			this.renderBar();
			this.syncWorld();
			log(`${status[0].toUpperCase() + status.slice(1)}: ${ids.length} ${blocksWord(ids.length)}`);
		}
		done() {
			this.closePop();
			this.s.afterNote = "";
			this.s.keptNote = false;
			this.finish(this.pendingIds(), "done");
			this.renderBar();
		}
		undoAll() {
			this.closePop();
			const ids = this.pendingIds();
			const left = ids.filter((id) => this.s.since[id]);
			const put = ids.filter((id) => !this.s.since[id]);
			left.forEach((id) => (this.s.status[id] = "done"));
			this.s.keptNote = false;
			this.finish(put, "undone");
			this.s.cardNote = "you undid these changes";
			this.renderChat();
			const text = `Put back ${put.length} ${blocksWord(put.length)}.` + (left.length ? ` Left ${left.length} ${blocksWord(left.length)} you changed since.` : "");
			if (left.length) {
				this.s.afterNote = text;
				this.renderBar();
			} else this.notify({ text, type: "info" });
		}
		undoBlock(id) {
			if (this.s.since[id]) {
				this.showPop(id, null, true);
				return log("Undo this change: the block changed since");
			}
			this.closePop();
			this.finish([id], "undone");
		}
		step(delta) {
			const ids = this.pendingIds();
			if (!ids.length) return;
			this.s.cur = (this.s.cur + delta + ids.length) % ids.length;
			this.syncCurrent();
			this.renderBarCount();
		}
		popAnchor(id) {
			return this.ghostEls[id] || this.blockEls[id];
		}
		openPop(id, anchor) {
			if (!this.visible() || !anchor) return;
			const pop = this.pop;
			if (!pop.hidden && pop.__for === id && pop.__anchor === anchor) {
				window.kitClose(pop);
				return;
			}
			this.s.cur = Math.max(0, this.pendingIds().indexOf(id));
			this.syncCurrent();
			this.renderBarCount();
			this.showPop(id, anchor, false);
		}
		showPop(id, anchor, refused) {
			const pop = this.pop;
			const c = D.CHANGES[id];
			const a = anchor || pop.__anchor;
			let body = `<p class="change-pop-note">${esc(c.said)}</p>`;
			if (c.kind === "words") body = `<p class="change-pop-label">${esc(c.said)}</p><p class="change-pop-before">${esc(c.before)}</p>`;
			const extra = refused ? `<p class="change-pop-note">This block changed since. Use History.</p>` : "";
			const actions = refused ? `<button type="button" class="btn-secondary" data-bd="open-history">Open History</button>` : `<button type="button" class="btn-primary" data-bd="pop-undo" data-for="${id}">Undo this change</button>`;
			pop.innerHTML = `<p class="change-pop-summary">${ic("sparkles", 14, 2)}<span>${esc(this.run().summary)}</span></p>${body}${extra}<div class="change-pop-actions">${actions}</div>`;
			pop.setAttribute("aria-label", "Alfy's change: " + D.KIND_LABEL[c.kind]);
			pop.__for = id;
			pop.__anchor = a;
			icons(pop);
			if (pop.hidden) window.kitOpen(pop, a);
		}
		closePop() {
			if (this.pop && !this.pop.hidden) window.kitClose(this.pop);
		}
		showLeft() {
			const r = this.s.refusal;
			if (!r) return;
			const anchor = r.kind === "stale" ? this.blockEls[D.REFUSALS.stale.block] : $('[data-bd="show-left"]', this.el.bar);
			if (anchor) this.later(() => this.openLeft(anchor), this.instant || reduced() ? 0 : 120);
		}
		openLeft(anchor) {
			if (!this.visible()) return;
			const r = D.REFUSALS[this.s.refusal.kind];
			const pop = this.pop;
			pop.innerHTML = `<p class="change-pop-note">${r.block ? `Left alone: ${esc(r.reason)}.` : `A new block Alfy tried to add was left alone: ${esc(r.reason)}.`}</p><div class="change-pop-actions"><button type="button" class="btn-primary" data-bd="ask-again">Ask again</button></div>`;
			pop.setAttribute("aria-label", "A block Alfy left alone");
			pop.__for = "left";
			pop.__anchor = anchor;
			window.kitOpen(pop, anchor);
		}
		askAgain() {
			this.closePop();
			const r = this.s.refusal;
			if (!r) return;
			const info = D.REFUSALS[r.kind];
			r.handled = true;
			this.s.askAgain = true;
			this.renderBar();
			this.syncWorld();
			if (info.block) this.setQuote([info.block]);
			else {
				this.fill(D.REQUEST);
				this.field() && this.field().focus();
			}
			log("Ask again: " + (info.block ? nameOf(info.block) : "the request") + " is in the composer");
		}
		showFirst() {
			const ids = this.pendingIds();
			if (ids.length) {
				this.s.cur = 0;
				this.syncCurrent();
				this.renderBarCount();
			} else if (this.s.mode !== "history") this.toggleHistory();
		}
		closePanel() {
			if (this.layout !== "chat") {
				this.notify({ text: "In the app this closes the board and shows the chat.", type: "info" });
				return;
			}
			this.s.panelOpen = false;
			this.moveOn("close");
			this.slots.panel.classList.remove("is-open");
			this.root.classList.remove("has-panel");
			log("The board is closed");
		}

		/* ---------------------------------------------------- History */
		historyHTML() {
			const rows = this.s.moments
				.map((m) => {
					const alfy = m.who === "alfy";
					const lead = alfy ? "sparkles" : "user";
					const undo = alfy && m.undo && !m.undone ? `<button type="button" class="btn-secondary btn-sm" data-bd="undo-moment" data-id="${m.id}">Undo this change</button>` : "";
					const restore = `<button type="button" class="btn-ghost btn-sm" data-bd="restore" data-id="${m.id}">Restore this version</button>`;
					const preview = `<button type="button" class="btn-ghost btn-sm" data-bd="preview" data-id="${m.id}">Preview</button>`;
					const stale = m.stale ? `<div class="notice notice--warning" role="status">${ic("triangle-alert", 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">These blocks changed since. Use Restore.</p></div></div>` : "";
					const sub = m.undone ? "You undid this change" : m.sub;
					return `<li class="bd-moment" data-moment="${m.id}"><div class="list-row list-row--wrap"><div class="list-main list-main--static"><span class="list-lead">${ic(lead, 18, 1.75)}</span><span class="list-text"><span class="list-title">${esc(m.title)}</span><span class="list-meta">${esc(sub)}</span>${m.detail ? `<span class="list-meta">${esc(m.detail)}</span>` : ""}</span><span class="list-time">${esc(m.time)}</span></div></div><div class="bd-moment-actions">${undo}${preview}${restore}</div>${stale}</li>`;
				})
				.join("");
			return `<div class="side-panel-body"><ul class="bd-moments">${rows}</ul></div>`;
		}
		toggleHistory() {
			this.closePop();
			this.s.mode = this.s.mode === "history" ? "board" : "history";
			this.renderPanel();
			log(this.s.mode === "history" ? "History opened" : "History closed");
		}
		undoMoment(id) {
			const m = this.s.moments.find((x) => x.id === id);
			if (!m) return;
			if (m.undo === "stale") {
				m.stale = true;
				this.renderPanel();
				const li = $(`[data-moment="${id}"] .notice`, this.slots.body);
				if (li && window.kit) window.kit.enter(li, true);
				log("Undo this change: the blocks changed since");
				return;
			}
			m.undone = true;
			D.RUNS[0].changes.forEach((cid) => (this.s.status[cid] = "undone"));
			this.s.moments.unshift({ id: "mu" + this.s.moments.length, who: "you", title: "You undid Alfy's change", sub: m.sub, time: "Now" });
			this.renderPanel();
			this.notify({ text: "Undid Alfy's change", type: "success" });
			log("Undo this change: Alfy's 4 blocks are back as they were");
		}
		askRestore(id) {
			const m = this.s.moments.find((x) => x.id === id);
			this.s.restoring = m;
			const t = $('[data-slot="restore-text"]', this.root);
			if (t) t.textContent = `Bring back ${m.time}? What you have now stays in History.`;
			if (this.visible()) window.kitOpen(`${this.id}-restore`);
		}
		restore() {
			const m = this.s.restoring;
			if (!m) return;
			this.s.moments.unshift({ id: "mr" + this.s.moments.length, who: "you", title: `You restored ${m.time}`, sub: "From History", time: "Now" });
			this.renderPanel();
			this.notify({ text: `Restored ${m.time}`, type: "success", action: { label: "Undo" } });
		}

		/* ---------------------------------------------------- events */
		bind() {
			const root = this.root;
			root.addEventListener("click", (e) => {
				const t = e.target;
				// a tap anywhere but on the field puts the phone's keyboard away
				if (this.phone && this.s.keyboard && !t.closest("[data-bd-field], .composer-docked, .composer-quote")) {
					this.s.keyboard = false;
					this.syncKeyboard();
				}
				const act = t.closest("[data-bd]");
				if (act && root.contains(act) && !act.disabled) return this.act(act.getAttribute("data-bd"), act, e);
				const pin = t.closest("[data-note]");
				if (pin && root.contains(pin)) return this.focusNote(pin.getAttribute("data-note"));
				const ghost = t.closest("[data-ghost]");
				if (ghost && root.contains(ghost)) return this.openPop(ghost.getAttribute("data-ghost"), ghost);
				const blk = t.closest("[data-block]");
				if (blk && root.contains(blk) && this.el && this.el.world && this.el.world.contains(blk)) return this.clickBlock(blk.getAttribute("data-block"), blk, e);
				const canvas = t.closest(".bd-canvas");
				if (canvas && root.contains(canvas) && !t.closest(".sel-bubble, .toolbar, .bd-corner, .board-pin")) return this.clickEmpty(e);
				const card = t.closest("[data-note-card]");
				if (card && root.contains(card) && !t.closest("button, textarea")) {
					this.s.curNote = card.getAttribute("data-note-card");
					this.renderNotes();
				}
			});
			root.addEventListener("keydown", (e) => {
				const t = e.target;
				if (e.key === "Escape" && (this.s.sel.length || this.s.armed)) {
					this.s.armed = false;
					this.syncTool();
					this.deselect();
					return;
				}
				if ((e.key === "Enter" || e.key === " ") && t.matches && t.matches("[data-block], [data-ghost]")) {
					e.preventDefault();
					t.click();
					return;
				}
				if (e.key === "Enter" && !e.shiftKey && t.matches && t.matches("[data-bd-field]") && !this.phone) {
					e.preventDefault();
					this.send();
				}
			});
			root.addEventListener("input", (e) => {
				const t = e.target;
				if (t.matches("[data-bd-field]")) {
					this.syncSend();
					this.autosize();
				} else if (t.matches("[data-bd-note-field]")) {
					const add = $('[data-bd="note-add"]', t.closest(".note-card"));
					if (add) add.disabled = !t.value.trim();
				}
			});
			root.addEventListener("focusin", (e) => {
				if (this.phone && e.target.matches && e.target.matches("[data-bd-field]") && !this.s.keyboard) {
					this.s.keyboard = true;
					this.syncKeyboard();
				}
			});
		}
		clickBlock(id, el, e) {
			if (this.s.armed) return this.startNote({ block: id });
			const ghost = this.ghostEls[id];
			if (ghost) return this.openPop(id, ghost);
			const ringed = el.classList.contains("board-ring") && this.s.status[id] === "pending";
			if (ringed) return this.openPop(id, el);
			if (this.s.refusal && !this.s.refusal.handled && D.REFUSALS[this.s.refusal.kind].block === id) return this.openLeft(el);
			this.select(e && (e.shiftKey || e.metaKey) ? Array.from(new Set(this.s.sel.concat(id))) : [id]);
		}
		clickEmpty(e) {
			if (this.s.armed) {
				const r = this.el.world.getBoundingClientRect();
				const k = this.cam.s * (r.width / (this.el.world.offsetWidth * this.cam.s) || 1);
				const x = Math.max(8, Math.min(W.w - 8, Math.round((e.clientX - r.left) / k)));
				const y = Math.max(8, Math.min(W.h - 8, Math.round((e.clientY - r.top) / k)));
				return this.startNote({ spot: { x, y } });
			}
			this.deselect();
		}
		act(name, el) {
			switch (name) {
				case "send": return this.send();
				case "ask-alfy": return this.askAlfy();
				case "ask-tool":
					if (!this.s.sel.length) this.setQuote([]);
					else this.askAlfy();
					return;
				case "note": {
					const first = this.s.sel[0];
					const target = first && BL[first].kind !== "arrow" ? { block: first } : { block: BL[first].from };
					return this.startNote(target);
				}
				case "tool-note":
					this.s.armed = !this.s.armed;
					this.syncTool();
					if (this.s.armed) this.notify({ text: "Click the board or a block to place a note.", type: "info", duration: 6000 });
					return;
				case "tool-select":
				case "tool-draw":
				case "insert":
				case "zoom":
				case "redo-step":
					return this.notify({ text: name === "zoom" ? "In the app this zooms the board." : name === "insert" ? "In the app this opens the Insert menu: note, frame, picture, chart, list." : name === "tool-draw" ? "In the app this draws on the board." : "Nothing to redo.", type: "info" });
				case "undo-step":
					return this.notify({ text: "Undid your last step. Alfy's change stays.", type: "info" });
				case "quote-remove": return this.clearQuote(true);
				case "step-prev": return this.step(-1);
				case "step-next": return this.step(1);
				case "undo-all": return this.undoAll();
				case "done": return this.done();
				case "note-done":
					this.s.afterNote = "";
					return this.renderBar();
				case "pop-undo": return this.undoBlock(el.getAttribute("data-for"));
				case "open-history":
					this.closePop();
					return this.toggleHistory();
				case "show-left": return this.showLeft();
				case "ask-again": return this.askAgain();
				case "card-open": return this.showFirst();
				case "peek-close":
					this.s.peek = null;
					return this.renderPeek();
				case "peek-open": return this.notify({ text: "In the app this opens the chat with Alfy's reply.", type: "info" });
				case "try-again": return this.tryAgain();
				case "history": return this.toggleHistory();
				case "back": return this.notify({ text: "In the app this goes back to the chat.", type: "info" });
				case "notes":
					if (this.layout === "expanded") {
						this.s.marginOpen = !this.s.marginOpen;
						this.syncMargin();
						this.fit();
						return;
					}
					return this.openNotes();
				case "download": return this.notify({ text: `Downloading ${TITLE}.png`, type: "info", duration: 2600 });
				case "expand": return this.notify({ text: "In the app the board widens across the page and the composer docks at its foot. The Notes tab shows it.", type: "info" });
				case "close": return this.closePanel();
				case "plus": return this.notify({ text: "In the app this opens the + menu: Attach, Library, Skills, Thinking.", type: "info" });
				case "note-add": return this.addNote();
				case "note-cancel":
					this.s.composing = null;
					this.s.editing = null;
					this.syncWorld();
					return this.renderNotes();
				case "note-edit":
					this.s.editing = el.getAttribute("data-id");
					return this.renderNotes(true);
				case "note-save": return this.saveNote(el.getAttribute("data-id"));
				case "note-delete": return this.deleteNote(el.getAttribute("data-id"));
				case "undo-moment": return this.undoMoment(el.getAttribute("data-id"));
				case "preview": return this.notify({ text: "In the app this opens the read-only preview of that version, with Compare with now.", type: "info" });
				case "restore": return this.askRestore(el.getAttribute("data-id"));
				case "restore-yes": return this.restore();
			}
		}

		/* ---------------------------------------------------- controls from the page, and presets */
		control(what) {
			if (what === "select") this.select(this.pickBlock());
			else if (what === "type") this.fill(D.REQUEST);
			else if (what === "reset") this.o.topic === "history" ? this.initHistory() : this.reset();
			else if (what === "replay") this.preset(shared.state);
		}
		reset() {
			if (this.pop && !this.pop.hidden && window.kitClose) window.kitClose(this.pop);
			this.resetState();
			if (this.layout === "chat") {
				this.root.classList.add("has-panel");
				this.slots.panel.classList.add("is-open");
			}
			const f = this.field();
			if (f) {
				f.value = "";
				this.syncSend();
				this.autosize();
			}
			const q = $(".composer-quote", this.root);
			if (q) q.remove();
			this.renderAll();
		}
		/* the Changes land topic: the scene in one of its states */
		preset(name, instant) {
			shared.state = name;
			this.reset();
			this.instant = !!instant;
			this.s.forceRefusal = name === "refusal" ? "stale" : name === "refusal-new" ? "fresh" : null;
			this.s.forceKept = name === "kept";
			if (shared.since || name === "undo-all") this.s.since.n1 = true;
			this.s.chat.push({ role: "user", text: D.REQUEST, quote: "“Lunch at the harbour”" });
			const after = () => {
				if (name === "tap") this.later(() => this.openPop("n1", this.popAnchor("n1")), instant ? 0 : 80);
				else if (name === "undo-one") this.finish(["n1"], "undone");
				else if (name === "undo-all") this.undoAll();
				else if (name === "done") this.finish(this.pendingIds(), "done");
				this.instant = false;
			};
			this.s.run = -1;
			if (name === "landing" && !instant) this.runAlfy(0, {});
			else {
				this.runAlfy(0, { instant: true, quiet: true });
				after();
			}
		}
		initHistory() {
			this.reset();
			D.RUNS[0].changes.forEach((id) => (this.s.status[id] = "done"));
			this.s.run = 0;
			this.s.mode = "history";
			this.renderPanel();
		}
		initNotes() {
			this.reset();
		}
	}

	/* ------------------------------------------------------------ mounting */
	function mount() {
		$$("[data-bd-scene]").forEach((el) => {
			const [topic, device] = el.getAttribute("data-bd-scene").split(":");
			const layout = device === "phone" ? "board" : topic === "notes" ? "expanded" : "chat";
			scenes.push(new Scene(el, { id: `${topic}-${device === "phone" ? "m" : "d"}`, topic, device, layout }));
		});
	}

	/* ------------------------------------------------------------ the page's controls */
	function buildStateSeg() {
		$$("[data-bd-seg='state']").forEach((seg) => {
			seg.innerHTML = D.STATES.map(([v, l]) => `<button type="button" class="chip" aria-pressed="${v === shared.state}" data-value="${v}"><span class="chip-label">${l}</span></button>`).join("");
		});
	}
	document.addEventListener("kit:change", (e) => {
		const seg = e.target.closest && e.target.closest("[data-bd-seg]");
		if (seg && e.detail) {
			const group = seg.getAttribute("data-bd-seg");
			const opt = e.target.closest("[data-value]");
			const value = e.detail.value || (opt && opt.getAttribute("data-value"));
			if (group === "state") {
				shared.state = value;
				scenes.filter((s) => s.o.topic === "landing").forEach((s) => s.preset(shared.state));
			} else if (group === "sel") {
				shared.sel = value;
				$$("[data-bd-seg='sel'] .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.getAttribute("data-value") === value)));
				scenes.filter((s) => s.o.topic === "ask").forEach((s) => s.control("select"));
			}
			return;
		}
		const sw = e.target.closest && e.target.closest("[data-bd-toggle]");
		if (sw && e.detail) {
			const which = sw.getAttribute("data-bd-toggle");
			if (which === "fail") shared.failNext = !!e.detail.checked;
			else if (which === "since") {
				shared.since = !!e.detail.checked;
				scenes.filter((s) => s.o.topic === "landing").forEach((s) => s.preset(shared.state, true));
			}
		}
	});
	document.addEventListener("click", (e) => {
		const b = e.target.closest("[data-bd-ctl]");
		if (!b) return;
		const scope = b.getAttribute("data-bd-scope");
		const what = b.getAttribute("data-bd-ctl");
		scenes.filter((s) => s.o.topic === scope).forEach((s) => s.control(what));
		log("Control: " + b.textContent.trim());
	});

	/* ------------------------------------------------------------ Where it went, and the decisions */
	const KIND = { moved: ["Moved", "pill--neutral"], renamed: ["Renamed", "pill--neutral"], removed: ["Removed", "pill--danger"], new: ["New", "pill--accent"] };
	function renderMap() {
		const host = $("#bd-map");
		if (!host) return;
		const rows = D.MAP.map((r) => {
			const [label, cls] = KIND[r.kind];
			return { r, label, cls };
		});
		host.innerHTML =
			`<div class="table-wrap phone-hide"><table class="table bd-map"><thead><tr><th scope="col">Today</th><th scope="col">What it said or did</th><th scope="col">In 3.0</th><th scope="col">What happened</th></tr></thead><tbody>` +
			rows.map(({ r, label, cls }) => `<tr><td>${esc(r.today)}</td><td>${esc(r.words)}</td><td>${esc(r.where)}</td><td><span class="pill ${cls}">${label}</span></td></tr>`).join("") +
			`</tbody></table></div>` +
			`<div class="stack phone-only" style="--gap: 12px">` +
			rows.map(({ r, label, cls }) => `<article class="card"><div class="card-head"><div><div class="card-title">${esc(r.today)}</div><div class="card-desc">${esc(r.words)}</div></div><span class="pill ${cls}">${label}</span></div><p class="small">${esc(r.where)}</p></article>`).join("") +
			`</div>`;
	}
	function renderDecisions() {
		$$("[data-bd-decisions]").forEach((ul) => {
			const topic = ul.getAttribute("data-bd-decisions");
			ul.innerHTML = D.DECISIONS.filter((x) => topic === "all" || x.topic === topic).map((x) => `<li>${esc(x.q)}</li>`).join("");
		});
	}

	buildStateSeg();
	mount();
	renderMap();
	renderDecisions();
	scenes.filter((s) => s.o.topic === "landing").forEach((s) => s.preset("landing", true));
	scenes.filter((s) => s.o.topic === "history").forEach((s) => s.initHistory());
	window.BD = { scenes, shared };
})();
