/* The Document editor mockup: behaviour.
   One Scene per frame builds the chat (desktop), the Document, the composer (in the chat, or docked at the Document's
   foot) and keeps their state. The kit owns every piece it draws (change marks, the bar, the popover, the quote chip, the
   docked composer, notes); this file only puts them together and moves them. Runs before kit.js, so the frames are
   filled before the harness wraps them.
   Layouts: "chat"     desktop: the chat, with the Document docked beside it
            "doc"      phone: the Document fills the screen, the composer docked at its foot
            "expanded" desktop: the Document across the page, margin notes beside the text, the composer docked
   Words and content: document-data.js. */
(function () {
	"use strict";
	const D = window.DC_DATA;
	const CHROME = window.DOC_CHROME;
	const DIRS = D.DIRS;
	const TITLE = D.TITLE;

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

	/* the page's own switches: the direction, the state, the two toggles */
	const shared = { dir: "a", state: "landing", read: false, failNext: false };
	const scenes = [];
	const TIMING = { work: 1800 };

	/* every passage the page can mark, in document order: {id, block, kind, text} */
	const SLOTS = {};
	const ORDER = [];
	D.BLOCKS.forEach((b) => {
		const lists = b.type === "p" ? [b.parts] : b.type === "ul" ? b.items : [];
		lists.forEach((parts) =>
			parts.forEach((p) => {
				if (typeof p === "string") return;
				const id = p.c || p.s;
				SLOTS[id] = { id, block: b.id, kind: p.c ? "c" : "s", text: p.c ? D.CHANGES[p.c].before : p.text };
				ORDER.push(id);
			}),
		);
	});
	const CHANGE_ORDER = ORDER.filter((id) => SLOTS[id].kind === "c");

	/* a drawn keyboard, only to see how much screen is left */
	const keyRow = (letters) => `<div class="kit-keys">${letters.split("").map(() => '<span class="kit-key"></span>').join("")}</div>`;
	const KEYBOARD =
		`<div class="kit-suggest"><span>I</span><span>The</span><span>I'm</span></div>` +
		keyRow("qwertyuiop") +
		keyRow("asdfghjkl") +
		`<div class="kit-keys"><span class="kit-key kit-key--wide"></span>${"zxcvbnm".split("").map(() => '<span class="kit-key"></span>').join("")}<span class="kit-key kit-key--wide"></span></div>` +
		`<div class="kit-keys"><span class="kit-key kit-key--wide"></span><span class="kit-key kit-key--space"></span><span class="kit-key kit-key--action"></span></div>`;

	const FORMAT = [["bold", "Bold"], ["italic", "Italic"], ["heading-2", "Heading"], ["list", "Bulleted list"], ["list-ordered", "Numbered list"], ["quote", "Quote"], ["link", "Link"]];

	/* ------------------------------------------------------------ the scene */
	class Scene {
		constructor(root, o) {
			this.root = root;
			this.o = o;
			this.id = o.id;
			root.id = o.id; // the frame's app is the scene: #ask-d, #ask-m ...
			this.phone = o.device === "phone";
			this.layout = o.layout;
			this.timers = [];
			this.instant = false;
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
				run: -1, // the scripted run that landed (D.RUNS index)
				status: { c1: "idle", c2: "idle", c3: "idle", c4: "idle" }, // idle | pending | done | kept | accepted | undone | rejected
				cur: 0, // the stepper's position among the pending changes
				sel: null, // the passage that is selected
				quoted: null, // the passage that is in the composer
				askAgain: false,
				refusal: null, // {block, handled}
				forceRefusal: false,
				mode: "body", // body | history
				notes: clone(D.NOTES),
				composing: null, // {slot}: a note being written
				editing: null, // the note being changed
				curNote: null,
				deleted: null,
				chat: clone(D.CHAT),
				peek: null, // {text, error, retry}
				keyboard: false,
				lock: null, // the block Alfy is writing
				cardNote: "",
				moments: clone(D.MOMENTS),
				panelOpen: true,
				failed: null,
			};
		}
		later(fn, ms) {
			const t = setTimeout(fn, ms);
			this.timers.push(t);
			return t;
		}
		pendingIds() {
			return CHANGE_ORDER.filter((id) => this.s.status[id] === "pending");
		}
		run() {
			return D.RUNS[Math.max(0, this.s.run)];
		}
		fadeMs() {
			return reduced() || this.instant ? 0 : 190;
		}
		/* the other device's frame (and a topic that is not showing) is not on screen: it takes no popover, sheet or toast, which are the kit's one-at-a-time layers */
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
			const panelCls = `side-panel${this.layout === "chat" ? "" : " side-panel--static"} is-open${this.layout === "expanded" ? " dc-expanded" : ""}`;
			const panel = `<aside class="${panelCls}" data-slot="panel" aria-label="${esc(TITLE)}"><div data-slot="head"></div><div class="dc-body" data-slot="body"></div><div data-slot="dock"></div></aside>`;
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
			if (this.layout !== "doc") html += CHROME.menus(`${p}-`, {});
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
					<div class="dialog-main"><h2 class="dialog-title" id="${p}-notes-t">Notes</h2><p class="dialog-desc">Your own notes on this Document. Alfy does not read them.</p><div class="dialog-body"><div class="note-list" data-slot="sheet-notes"></div></div></div>
					<div class="dialog-footer"><button type="button" class="btn-secondary" data-close>Close</button></div></div></div></div>`;
			const restore = `<div class="layer" id="${p}-restore" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
				<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}-restore-t" aria-describedby="${p}-restore-d" tabindex="-1"><h2 class="dialog-title" id="${p}-restore-t">Restore this version</h2>
					<p class="dialog-desc" id="${p}-restore-d" data-slot="restore-text">Bring back this version? What you have now stays in History.</p>
					<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-primary" data-close data-dc="restore-yes">Restore</button></div></div></div></div>`;
			return `<div class="popover change-pop menu--sheet" id="${p}-pop" role="dialog" aria-label="Alfy's change" hidden></div>` + (this.layout === "expanded" ? "" : notes) + restore;
		}

		composerHTML() {
			return `<div class="composer-stack">
				<div class="field-surface"><div class="composer-line">
					<textarea class="input--bare input--grow" rows="1" placeholder="Ask about ${esc(TITLE)}" aria-label="Message" data-dc-field></textarea>
					<div class="composer-end"><button type="button" class="btn-primary composer-send" data-dc="send" aria-label="Send message" disabled><span class="composer-send-icon is-visible">${ic("send", 18, 2)}</span></button></div>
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
					<div class="composer-lead"><button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu" data-dc="plus">${ic("plus", 20, 2.2)}</button></div>
					<textarea class="input--bare input--grow" rows="1" placeholder="Ask Alfy about ${esc(TITLE)}…" aria-label="Message" data-dc-field></textarea>
					<div class="composer-end"><button type="button" class="btn-primary composer-send" data-dc="send" aria-label="Send message" disabled><span class="composer-send-icon is-visible">${ic("send", 18, 2)}</span></button></div>
				</div></div></div>`;
		}

		composerRoot() {
			return $(".composer-stack, .composer-docked", this.root);
		}
		field() {
			return $("[data-dc-field]", this.root);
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
			const btn = (act, label, icon, extra) => `<button type="button" class="btn-icon-bare${extra || ""}" data-dc="${act}" aria-label="${label}">${ic(icon, 18, 2)}</button>`;
			let lead = "";
			if (hist) lead = `<button type="button" class="btn-ghost btn-sm dc-crumb" data-dc="history" aria-label="Close history">${ic("chevron-left", 16, 2)}<span>${esc(TITLE)}</span></button>`;
			else if (this.phone) lead = `<button type="button" class="btn-ghost btn-sm dc-crumb" data-dc="back" aria-label="Back to the chat">${ic("chevron-left", 16, 2)}<span>Chat</span></button>`;
			let actions = "";
			if (!hist) {
				if (this.layout !== "expanded") actions += `<button type="button" class="btn-ghost btn-sm" data-dc="notes" aria-label="Notes (${this.s.notes.length})">${ic("message-square", 16, 2)}<span>Notes</span><span class="count-badge count-badge--tint">${this.s.notes.length}</span></button>`;
				actions += btn("download", "Download", "download");
			}
			actions += btn("history", hist ? "Close history" : "History", "clock", hist ? " is-on" : "");
			if (!hist && !this.phone) {
				actions += btn("expand", this.layout === "expanded" ? "Shrink the Document" : "Expand the Document", this.layout === "expanded" ? "minimize-2" : "maximize-2");
				if (this.layout === "chat") actions += btn("close", "Close the Document", "x");
			}
			const meta = hist ? `${this.s.moments.length} versions` : "Document · edited just now";
			return `<header class="side-panel-head"><div class="row">${lead}<div class="row end grow" style="--gap: 2px">${actions}</div></div><h2 class="side-panel-title">${hist ? "History" : esc(TITLE)}</h2><p class="side-panel-meta">${meta}</p></header>`;
		}

		toolbarHTML() {
			const b = FORMAT.map(([i, l]) => `<button type="button" class="btn-icon-bare btn-sm" aria-label="${l}">${ic(i, 16, 2)}</button>`).join("");
			return `<div class="toolbar toolbar--bar" role="toolbar" aria-label="Formatting">${b}<span class="toolbar-sep" role="separator"></span><button type="button" class="btn-icon-bare btn-sm" data-dc="undo-typing" aria-label="Undo typing">${ic("undo-2", 16, 2)}</button><button type="button" class="btn-icon-bare btn-sm" data-dc="undo-typing" aria-label="Redo typing">${ic("redo-2", 16, 2)}</button></div>`;
		}

		barHTML() {
			return `<div class="changes-bar" role="region" aria-label="Alfy's changes" hidden>
				<div class="changes-bar-row" data-bar="row">${ic("sparkles", 16, 2, "changes-bar-icon")}<p class="changes-bar-text"><strong class="changes-bar-title" data-bar="title"></strong><span class="changes-bar-summary" data-bar="summary"></span></p>
					<div class="changes-bar-step" role="group" aria-label="Go to a change"><button type="button" class="btn-icon-bare btn-sm" data-dc="step-prev" aria-label="Previous change">${ic("arrow-up", 16, 2)}</button><span class="changes-bar-count" data-bar="count" aria-live="polite"></span><button type="button" class="btn-icon-bare btn-sm" data-dc="step-next" aria-label="Next change">${ic("arrow-down", 16, 2)}</button></div>
					<div class="changes-bar-actions" data-bar="actions"></div></div>
				<div class="changes-bar-note" data-bar="note" hidden>${ic("triangle-alert", 14, 2)}<span data-bar="note-text"></span><button type="button" class="btn-ghost btn-sm" data-dc="show-left">Show</button></div></div>`;
		}

		bubbleHTML() {
			const sm = this.phone ? "" : " btn-sm";
			return `<div class="toolbar toolbar--pill sel-bubble" role="toolbar" aria-label="Selected text" hidden></div><template data-slot="bubble-buttons"><button type="button" class="btn-ghost${sm}" data-dc="ask-alfy">${ic("sparkles", 16, 2)}<span class="btn-label">Ask Alfy</span></button><button type="button" class="btn-ghost${sm}" data-dc="note">${ic("message-square", 16, 2)}<span class="btn-label">Note</span></button>__READ__</template>`;
		}

		bodyHTML() {
			if (this.s.mode === "history") return this.historyHTML();
			const split = this.layout === "expanded";
			return (
				this.toolbarHTML() +
				`<div class="dc-wrap"><div class="dc-scroll">` +
				`<div class="work-strip" role="status" hidden><span class="dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="work-strip-text">Alfy is working on the document</span></div>` +
				(split ? `<div class="dc-split"><article class="dc-doc" aria-label="${esc(TITLE)}"></article><aside class="dc-margin" aria-label="Notes"><div class="note-list" data-slot="margin-notes"></div></aside></div>` : `<article class="dc-doc" aria-label="${esc(TITLE)}"></article>`) +
				this.barHTML() +
				`</div>` +
				this.bubbleHTML() +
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
				wrap: $(".dc-wrap", this.slots.body),
				scroll: $(".dc-scroll", this.slots.body),
				doc: $(".dc-doc", this.slots.body),
				bar: $(".changes-bar", this.slots.body),
				bubble: $(".sel-bubble", this.slots.body),
				strip: $(".work-strip", this.slots.body),
			};
			if (this.s.mode === "body") {
				this.renderDoc();
				this.renderBar();
				this.renderNotes();
				this.syncStrip();
				if (this.el.scroll) this.el.scroll.addEventListener("scroll", () => this.placeBubble());
			}
			icons(this.slots.head);
			icons(this.slots.body);
			if (window.kit && window.kit.grow) window.kit.grow(this.slots.body);
		}

		/* the Document's text */
		renderDoc() {
			const doc = this.el && this.el.doc;
			if (!doc) return;
			doc.innerHTML = D.BLOCKS.map((b) => this.blockHTML(b)).join("");
			this.syncLock();
			this.syncCurrent();
		}
		blockHTML(b) {
			const id = `data-block="${b.id}"`;
			if (b.type === "h2") return `<h2 ${id}>${esc(b.text)}</h2>`;
			if (b.type === "ul") return `<ul ${id}>${b.items.map((parts) => `<li>${this.partsHTML(parts)}</li>`).join("")}</ul>`;
			const left = this.s.refusal && this.s.refusal.block === b.id && !this.s.refusal.handled;
			const attrs = left ? ' tabindex="0" role="button" aria-haspopup="dialog" data-left="1"' : "";
			return `<p class="block-lock${left ? " change-rule" : ""}" ${id}${attrs}>${this.partsHTML(b.parts)}<span class="block-lock-tag" aria-hidden="true"><span class="dots"><span></span><span></span><span></span></span>Alfy is writing…</span></p>`;
		}
		partsHTML(parts) {
			return parts.map((p) => (typeof p === "string" ? esc(p) : p.c ? this.changeHTML(p.c) : this.slotHTML(p.s, p.text))).join("");
		}
		/* a passage with no change: plain, or selected, quoted, or carrying a note */
		slotHTML(id, text) {
			const note = this.s.notes.find((n) => n.slot === id);
			let html = esc(text);
			if (this.s.sel === id || this.s.quoted === id) html = `<span class="sel-mark${this.s.quoted === id ? " is-quoted" : ""}" data-slot="${id}">${html}</span>`;
			if (note) html = `<span class="note-mark${this.s.curNote === note.id ? " is-current" : ""}" data-note="${note.id}" tabindex="0" role="button">${html}</span>`;
			return html;
		}
		changeHTML(id) {
			const c = D.CHANGES[id];
			const st = this.s.status[id];
			if (st === "idle" || st === "undone" || st === "rejected") return this.slotHTML(id, c.before);
			if (st === "kept" || st === "done" || st === "accepted") return esc(c.after);
			const cur = this.pendingIds().indexOf(id) === this.s.cur ? " is-current" : "";
			const data = `data-change="${id}" tabindex="0" role="button" aria-haspopup="dialog"`;
			if (shared.dir === "a") return `<span class="change-mark${cur}" ${data}>${esc(c.after)}</span>`;
			const mod = shared.dir === "b" ? "change-mark--tracked" : "change-mark--suggestion";
			return `<del class="change-mark ${mod} change-mark--removed${cur}" ${data}>${esc(c.before)}</del> <ins class="change-mark ${mod}${cur}" ${data}>${esc(c.after)}</ins>`;
		}
		syncLock() {
			if (!this.el || !this.el.doc) return;
			$$("[data-block]", this.el.doc).forEach((b) => b.classList.toggle("is-locked", b.getAttribute("data-block") === this.s.lock));
		}
		syncStrip() {
			if (this.el && this.el.strip) this.el.strip.hidden = this.s.phase !== "working";
		}
		syncCurrent() {
			if (!this.el || !this.el.doc) return;
			const id = this.pendingIds()[this.s.cur];
			$$("[data-change]", this.el.doc).forEach((m) => m.classList.toggle("is-current", m.getAttribute("data-change") === id));
		}

		/* the changes bar */
		renderBar() {
			const bar = this.el && this.el.bar;
			if (!bar) return;
			const ids = this.pendingIds();
			const n = ids.length;
			const d = DIRS[shared.dir];
			const left = this.s.refusal && !this.s.refusal.handled;
			const q = (k) => $(`[data-bar="${k}"]`, bar);
			if (n > 0) {
				q("title").textContent = (this.phone ? d.titlePhone : d.title)(n, count(n));
				q("summary").textContent = this.run().summary;
				q("actions").innerHTML = d.actions.map((a) => `<button type="button" class="btn-${a.kind} btn-sm" data-dc="${a.id}">${a.label}</button>`).join("");
				this.renderBarCount();
			}
			q("row").hidden = n === 0;
			q("note").hidden = !left;
			if (left) q("note-text").textContent = `Left 1 part alone: ${D.REFUSAL.reason}`;
			bar.hidden = !(n > 0 || left);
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
			if (m.role === "user") return `<div class="msg msg--user"><div class="msg-user">${m.quote ? `<p class="msg-quote">“${esc(m.quote)}”</p>` : ""}${esc(m.text)}</div></div>`;
			let parts = "";
			if (m.tool === "editing") parts += `<p class="msg-meta"><i class="spinner" data-icon="loader" data-size="14" data-stroke="2" role="status" aria-label="Working"></i>Editing ${esc(TITLE)}…</p>`;
			if (m.tool === "edited") parts += `<p class="msg-meta">${ic("check", 14, 2)}Edited ${esc(TITLE)}</p>`;
			if (m.text) parts += `<div class="msg-assistant"><p>${esc(m.text)}</p></div>`;
			if (m.card) parts += this.cardHTML(m.card);
			if (m.error) parts += `<div class="notice notice--error" role="alert">${ic("circle-alert", 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">${esc(m.error)}</p><div class="notice-actions"><button type="button" class="btn-secondary btn-sm" data-dc="try-again">Try again</button></div></div></div>`;
			return `<div class="msg msg--tight">${parts}</div>`;
		}
		cardHTML(card) {
			const d = DIRS[shared.dir];
			const changes = card.kind === "changes";
			const title = changes ? d.card(this.s.cardCount || 3) : card.title;
			const meta = changes ? "Document · " + (this.s.cardNote || "just now") : card.meta;
			const btn = changes ? d.cardButton : "Open";
			return `<div class="card card--flush dc-card"><div class="list-row"><button type="button" class="list-main" data-dc="card-open"><span class="list-lead">${ic("file-text", 18, 1.75)}</span><span class="list-text"><span class="list-title">${esc(title)}</span><span class="list-meta">${esc(meta)}</span></span></button><div class="list-trail"><button type="button" class="btn-secondary btn-sm" data-dc="card-open">${btn}</button></div></div></div>`;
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
				? `${ic("circle-alert", 16, 2)}<p class="composer-peek-text">${esc(p.text)}</p><div class="composer-peek-actions"><button type="button" class="btn-ghost btn-sm" data-dc="try-again">Try again</button><button type="button" class="btn-icon-bare btn-sm" data-dc="peek-close" aria-label="Dismiss">${ic("x", 14, 2)}</button></div>`
				: `${ic("sparkles", 16, 2)}<p class="composer-peek-text"><strong>Alfy:</strong> ${esc(p.text)}</p><div class="composer-peek-actions"><button type="button" class="btn-ghost btn-sm" data-dc="peek-open">Open chat</button><button type="button" class="btn-icon-bare btn-sm" data-dc="peek-close" aria-label="Dismiss">${ic("x", 14, 2)}</button></div>`;
			icons(peek);
			peek.hidden = false;
		}
		syncKeyboard() {
			const kb = this.slots.keyboard;
			if (!kb) return;
			kb.hidden = !this.s.keyboard;
			const r = this.composerRoot();
			if (r) r.classList.toggle("has-keyboard", !!this.s.keyboard);
		}

		/* ---------------------------------------------------- notes */
		sortedNotes() {
			return this.s.notes.slice().sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot));
		}
		noteHTML(n) {
			if (this.s.editing === n.id)
				return `<article class="note-card" data-note-card="${n.id}"><p class="note-card-quote">“${esc(clip(SLOTS[n.slot].text, 80))}”</p><div class="note-card-edit"><textarea class="textarea" rows="2" aria-label="Edit the note" data-dc-note-field>${esc(n.text)}</textarea><div class="note-card-edit-actions"><button type="button" class="btn-secondary btn-sm" data-dc="note-cancel">Cancel</button><button type="button" class="btn-primary btn-sm" data-dc="note-save" data-id="${n.id}">Save</button></div></div></article>`;
			return `<article class="note-card${this.s.curNote === n.id ? " is-current" : ""}" data-note-card="${n.id}"><p class="note-card-quote">“${esc(clip(SLOTS[n.slot].text, 80))}”</p><p class="note-card-text">${esc(n.text)}</p>${n.reply ? `<p class="note-card-reply"><strong>Alfy, earlier:</strong> ${esc(n.reply)}</p>` : ""}<div class="note-card-foot"><span class="note-card-meta">Anna · ${esc(n.time)}</span><span class="note-card-actions"><button type="button" class="btn-icon-bare btn-sm" data-dc="note-edit" data-id="${n.id}" aria-label="Edit the note">${ic("pencil", 14, 2)}</button><button type="button" class="btn-icon-bare btn-sm is-danger" data-dc="note-delete" data-id="${n.id}" aria-label="Delete the note">${ic("trash-2", 14, 2)}</button></span></div></article>`;
		}
		composeHTML() {
			const q = SLOTS[this.s.composing.slot].text;
			return `<article class="note-card" data-composing="1"><p class="note-card-quote">“${esc(clip(q, 80))}”</p><div class="note-card-edit"><textarea class="textarea" rows="2" placeholder="Write a note…" aria-label="Note" data-dc-note-field></textarea><div class="note-card-edit-actions"><button type="button" class="btn-secondary btn-sm" data-dc="note-cancel">Cancel</button><button type="button" class="btn-primary btn-sm" data-dc="note-add" disabled>Add note</button></div></div></article>`;
		}
		renderNotes(focus) {
			const html = (this.s.composing ? this.composeHTML() : "") + this.sortedNotes().map((n) => this.noteHTML(n)).join("") || `<div class="empty empty--compact"><p class="empty-title">No notes yet</p><p class="empty-text">Select a passage and press Note.</p></div>`;
			[this.margin(), $(`[data-slot="sheet-notes"]`, this.root)].forEach((host) => {
				if (!host) return;
				host.innerHTML = html;
				icons(host);
			});
			const badge = $('[data-dc="notes"]', this.root);
			if (badge) {
				$(".count-badge", badge).textContent = this.s.notes.length;
				badge.setAttribute("aria-label", `Notes (${this.s.notes.length})`);
			}
			if (focus) {
				const f = $("[data-dc-note-field]", this.visibleNotesHost());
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
			if (this.layout !== "expanded" && this.visible()) window.kitOpen && window.kitOpen(`${this.id}-notes`);
			this.renderNotes(focus);
		}
		startNote() {
			const id = this.s.sel;
			if (!id) return;
			this.s.sel = null;
			this.hideBubble();
			this.s.composing = { slot: id };
			this.renderDoc();
			this.openNotes(true);
			log("Note: writing about “" + clip(SLOTS[id].text, 40) + "”");
		}
		addNote() {
			const f = $("[data-dc-note-field]", this.visibleNotesHost());
			const text = f ? f.value.trim() : "";
			if (!text || !this.s.composing) return;
			const n = { id: "n" + Date.now() % 100000, slot: this.s.composing.slot, text, time: "Just now", reply: "" };
			this.s.notes.push(n);
			this.s.composing = null;
			this.s.curNote = n.id;
			this.renderDoc();
			this.renderNotes();
			this.syncHeadCount();
			log("Note added");
			this.notify({ text: "Note added", type: "success" });
		}
		syncHeadCount() {
			const badge = $('[data-dc="notes"]', this.root);
			if (badge) $(".count-badge", badge).textContent = this.s.notes.length;
		}
		saveNote(id) {
			const f = $("[data-dc-note-field]", this.visibleNotesHost());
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
				this.renderDoc();
				this.renderNotes();
				log("Note deleted");
			};
			if (card && window.kit && !reduced() && !this.instant) {
				window.kit.leave(card, done);
			} else done();
			this.notify({
				text: "Note deleted",
				type: "info",
				action: {
					label: "Undo",
					onClick: () => {
						if (!this.s.deleted) return;
						this.s.notes.splice(Math.min(this.s.deleted.i, this.s.notes.length), 0, this.s.deleted.n);
						this.s.deleted = null;
						this.renderDoc();
						this.renderNotes();
						log("Note back");
					},
				},
			});
		}
		focusNote(id) {
			this.s.curNote = id;
			this.renderDoc();
			this.renderNotes();
			if (this.layout === "expanded") {
				const card = $(`[data-note-card="${id}"]`, this.margin());
				if (card) this.scrollToEl(card);
			} else this.openNotes();
		}

		/* ---------------------------------------------------- selection and the bubble */
		pickPassage() {
			const ok = (id) => (SLOTS[id].kind === "s" || ["idle", "undone", "rejected"].includes(this.s.status[id])) && !this.s.notes.some((n) => n.slot === id) && !(this.s.composing && this.s.composing.slot === id);
			const free = D.PASSAGES.filter(ok);
			// the Ask and Changes land topics always select the sentence Alfy shortens (c1) while it is free; Notes goes round the passages
			if (this.o.topic !== "notes") return free[0] || "c1";
			return free.find((id) => id !== this.s.sel) || free[0] || "c1";
		}
		select(id) {
			if (SLOTS[id].kind === "c" && !["idle", "undone", "rejected"].includes(this.s.status[id])) return;
			this.s.sel = id;
			this.renderDoc();
			const mark = $(".sel-mark", this.el.doc);
			if (mark) this.scrollToEl(mark, true);
			this.showBubble();
			log("Selected: " + clip(SLOTS[id].text, 40));
		}
		deselect() {
			if (!this.s.sel) return;
			this.s.sel = null;
			this.hideBubble();
			this.renderDoc();
		}
		showBubble() {
			const b = this.el.bubble;
			if (!b || !$(".sel-mark", this.el.doc)) return;
			const tpl = $('[data-slot="bubble-buttons"]', this.slots.body);
			const read = shared.read ? `<button type="button" class="btn-ghost${this.phone ? "" : " btn-sm"}" data-dc="read">${ic("volume-2", 16, 2)}<span class="btn-label">Read from here</span></button>` : "";
			b.innerHTML = tpl.innerHTML.replace("__READ__", read);
			icons(b);
			b.hidden = false;
			this.placeBubble();
		}
		hideBubble() {
			if (this.el && this.el.bubble) this.el.bubble.hidden = true;
		}
		placeBubble() {
			const b = this.el && this.el.bubble;
			const mark = this.el && this.el.doc && $(".sel-mark", this.el.doc);
			if (!b || b.hidden || !mark || this.phone) return;
			const wrap = this.el.wrap;
			const wr = wrap.getBoundingClientRect();
			const sc = wr.width / wrap.offsetWidth || 1;
			const rects = mark.getClientRects();
			if (!rects.length) return;
			const first = rects[0];
			const last = rects[rects.length - 1];
			const bw = b.offsetWidth;
			const bh = b.offsetHeight;
			let x = (first.left + first.width / 2 - wr.left) / sc;
			let y = (first.top - wr.top) / sc - bh - 8;
			let below = false;
			if (y < 6) {
				y = (last.bottom - wr.top) / sc + 8;
				x = (last.left + last.width / 2 - wr.left) / sc;
				below = true;
			}
			x = Math.max(bw / 2 + 8, Math.min(wrap.offsetWidth - bw / 2 - 8, x));
			y = Math.max(6, Math.min(wrap.offsetHeight - bh - 6, y));
			b.style.setProperty("--sel-x", Math.round(x) + "px");
			b.style.setProperty("--sel-y", Math.round(y) + "px");
			b.style.setProperty("--origin", `50% ${below ? "0" : "100%"}`);
		}
		scrollToEl(el, ifNeeded) {
			const sc = this.el && this.el.scroll;
			if (!el || !sc) return;
			const scale = sc.getBoundingClientRect().width / sc.offsetWidth || 1;
			const r = el.getBoundingClientRect();
			const s = sc.getBoundingClientRect();
			const top = (r.top - s.top) / scale;
			const bottom = (r.bottom - s.top) / scale;
			if (ifNeeded && top > 56 && bottom < sc.clientHeight - 56) return;
			const to = sc.scrollTop + top - sc.clientHeight / 2 + (bottom - top) / 2;
			sc.scrollTo({ top: Math.max(0, to), behavior: reduced() || this.instant ? "auto" : "smooth" });
		}

		/* ---------------------------------------------------- the quote and the composer */
		askAlfy() {
			const id = this.s.sel;
			if (!id) return;
			this.s.sel = null;
			this.hideBubble();
			this.setQuote(id);
			log("Ask Alfy: the passage is in the composer");
		}
		quoteHTML(id) {
			const t = SLOTS[id].text;
			return `<div class="composer-quote" data-quote="${id}">${ic("quote", 14, 2)}<p class="composer-quote-text" title="${esc(t)}">“${esc(t)}”</p><button type="button" class="btn-icon-bare btn-sm composer-quote-remove" data-dc="quote-remove" aria-label="Remove the quoted passage">${ic("x", 14, 2)}</button></div>`;
		}
		setQuote(id, silent) {
			const root = this.composerRoot();
			this.s.quoted = id;
			this.s.sel = null;
			const old = $(".composer-quote", root);
			if (old) old.remove();
			const holder = document.createElement("div");
			holder.innerHTML = this.quoteHTML(id);
			const chip = holder.firstElementChild;
			root.insertBefore(chip, $(".field-surface", root));
			icons(chip);
			if (window.kit && !silent) window.kit.enter(chip);
			this.renderDoc();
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
			this.renderDoc();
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
			const quoteId = this.s.quoted;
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
			this.s.chat.push({ role: "user", text, quote: quoteId ? SLOTS[quoteId].text : "" });
			log("Send: " + clip(text, 50));
			if (this.s.run < 0 || again || this.canRepeat()) this.runAlfy(again ? 1 : 0, { text, quoteId });
			else this.followUp();
		}
		/* everything Alfy changed was undone or rejected: the same ask lands again */
		canRepeat() {
			return this.s.run === 0 && ["c1", "c2", "c3"].every((id) => ["undone", "rejected"].includes(this.s.status[id]));
		}
		/* a message that does not ask for an edit: Alfy answers, and what was waiting is dealt with by the direction's rule */
		followUp() {
			const had = this.pendingIds().length > 0;
			this.moveOn("message");
			this.s.chat.push({ role: "alfy", text: "Noted. Tell me what to change and I will look at it." });
			this.renderChat();
			if (this.phone || this.layout === "expanded") {
				this.s.peek = { text: "Noted. Tell me what to change and I will look at it." };
				this.renderPeek();
			}
			return had;
		}
		runAlfy(i, o) {
			o = o || {};
			const run = D.RUNS[i];
			// what was waiting from an earlier run is dealt with first (the next ask replaces suggestions)
			if (this.pendingIds().length) this.moveOn("ask");
			this.s.phase = "working";
			this.s.run = i;
			this.s.lock = run.lock;
			this.s.chat.push({ role: "alfy", tool: "editing" });
			this.renderChat();
			this.syncStrip();
			this.syncLock();
			log("Alfy is working on the document");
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
			this.s.cur = 0;
			this.s.phase = "landed";
			this.s.lock = null;
			this.s.cardCount = run.changes.length;
			this.s.cardNote = "";
			if (i === 0 && this.s.forceRefusal) this.s.refusal = { block: D.REFUSAL.block, handled: false };
			// the chat: the "Editing" row becomes "Edited", with Alfy's words and the card
			const idx = this.s.chat.map((m) => m.tool).lastIndexOf("editing");
			const done = { role: "alfy", tool: "edited", text: run.reply, card: { kind: "changes" } };
			if (idx >= 0) this.s.chat[idx] = done;
			else this.s.chat.push(done);
			this.s.peek = this.phone || this.layout === "expanded" ? { text: run.summary + "." } : null;
			this.renderDoc();
			this.renderBar();
			this.syncStrip();
			this.renderChat();
			this.renderPeek();
			log("Alfy changed " + run.changes.length + (run.changes.length === 1 ? " part" : " parts"));
			const first = this.el.doc && $("[data-change]", this.el.doc);
			if (first && !o.quiet) this.scrollToEl(first, true);
		}
		fail(o) {
			shared.failNext = false;
			$$('[data-dc-toggle="fail"]').forEach((t) => t.setAttribute("aria-checked", "false"));
			// the turn stays in the chat as a failed turn (as the app's do); Try again sends the same message again
			const lastUser = this.s.chat.map((m) => m.role).lastIndexOf("user");
			if (lastUser >= 0) this.s.chat.splice(lastUser + 1);
			this.s.failed = { text: o.text, quoteId: o.quoteId, run: this.s.run };
			this.s.phase = "idle";
			this.s.run = -1;
			this.s.lock = null;
			const msg = "Alfy couldn't answer.";
			if (this.layout === "chat") this.s.chat.push({ role: "alfy", error: msg });
			else this.s.peek = { text: msg, error: true };
			this.syncStrip();
			this.syncLock();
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
			this.runAlfy(f.run >= 0 ? f.run : 0, { text: f.text, quoteId: f.quoteId });
		}

		/* ---------------------------------------------------- deciding about the changes */
		moveOn(why) {
			const ids = this.pendingIds();
			if (!ids.length) return;
			if (shared.dir === "a") this.finish(ids, "done");
			else if (shared.dir === "b") {
				this.finish(ids, "kept");
				this.notify({ text: `Kept Alfy's ${ids.length} ${ids.length === 1 ? "change" : "changes"}.`, type: "info" });
			} else if (shared.dir === "c" && why === "ask") this.finish(ids, "rejected");
		}
		/* set the new state at once (the bar follows), fade the marks, then the text takes its final form */
		finish(ids, status) {
			if (!ids.length) return;
			if (this.el.doc) ids.forEach((id) => $$(`[data-change="${id}"]`, this.el.doc).forEach((el) => el.classList.add("is-clearing")));
			ids.forEach((id) => (this.s.status[id] = status));
			this.s.cur = 0;
			this.renderBar();
			const apply = () => {
				this.renderDoc();
				this.renderChat();
			};
			const wait = this.fadeMs();
			if (wait) this.later(apply, wait);
			else apply();
			log(`${status[0].toUpperCase() + status.slice(1)}: ${ids.length} ${ids.length === 1 ? "change" : "changes"}`);
		}
		finishAll(status) {
			const ids = this.pendingIds();
			this.closePop();
			this.finish(ids, status);
			if (status === "undone") {
				this.s.cardNote = "you undid these changes";
				this.notify({ text: `Undid Alfy's ${ids.length} ${ids.length === 1 ? "change" : "changes"}`, type: "info" });
			}
		}
		decide(id, status) {
			this.closePop();
			this.finish([id], status);
		}
		step(delta) {
			const ids = this.pendingIds();
			if (!ids.length) return;
			this.s.cur = (this.s.cur + delta + ids.length) % ids.length;
			this.syncCurrent();
			this.renderBarCount();
			const m = $(`[data-change="${ids[this.s.cur]}"]`, this.el.doc);
			this.scrollToEl(m);
		}
		openPop(id, anchor) {
			if (!this.visible() || !anchor) return;
			const pop = this.pop;
			if (!pop.hidden && pop.__for === id && pop.__anchor === anchor) {
				window.kitClose(pop);
				return;
			}
			const c = D.CHANGES[id];
			const d = DIRS[shared.dir];
			this.s.cur = Math.max(0, this.pendingIds().indexOf(id));
			this.syncCurrent();
			this.renderBarCount();
			pop.innerHTML = `<p class="change-pop-summary">${ic("sparkles", 14, 2)}<span>${esc(this.run().summary)}</span></p><p class="change-pop-label">${d.popLabel}</p><p class="change-pop-before">${esc(c.before)}</p><div class="change-pop-actions">${d.pop.map((a) => `<button type="button" class="btn-${a.kind}" data-dc="pop-${a.id}" data-for="${id}">${a.label}</button>`).join("")}</div>`;
			pop.setAttribute("aria-label", "Alfy's change: " + c.label);
			pop.__for = id;
			pop.__anchor = anchor;
			icons(pop);
			window.kitOpen(pop, anchor);
		}
		closePop() {
			if (this.pop && !this.pop.hidden) window.kitClose(this.pop);
		}
		showLeft() {
			const block = $(`[data-block="${D.REFUSAL.block}"]`, this.el.doc);
			if (!block) return;
			this.scrollToEl(block);
			block.classList.add("is-current");
			this.later(() => this.openLeft(block), this.instant || reduced() ? 0 : 320);
		}
		openLeft(anchor) {
			if (!this.visible()) return;
			const pop = this.pop;
			pop.innerHTML = `<p class="change-pop-note">Left alone: you changed this part after Alfy read it.</p><div class="change-pop-actions"><button type="button" class="btn-primary" data-dc="ask-again">Ask again</button></div>`;
			pop.setAttribute("aria-label", "A part Alfy left alone");
			pop.__for = "left";
			pop.__anchor = anchor;
			window.kitOpen(pop, anchor);
		}
		askAgain() {
			this.closePop();
			const r = this.s.refusal;
			if (r) r.handled = true;
			const rule = $("[data-left]", this.el.doc);
			if (rule) rule.classList.add("is-clearing");
			this.renderBar();
			this.later(() => {
				this.renderDoc();
			}, this.fadeMs());
			this.s.askAgain = true;
			this.setQuote(D.REFUSAL.change);
			log("Ask again: the passage is in the composer");
		}
		showFirst() {
			if (this.layout === "chat" && !this.s.panelOpen) this.openPanel();
			const ids = this.pendingIds();
			const first = ids.length ? $(`[data-change="${ids[0]}"]`, this.el.doc) : null;
			if (first) {
				this.s.cur = 0;
				this.syncCurrent();
				this.renderBarCount();
				this.scrollToEl(first);
			} else if (this.s.mode !== "history") this.toggleHistory(); // nothing is marked any more: History keeps the moment, with Undo this change
		}
		closePanel() {
			if (this.layout !== "chat") {
				this.notify({ text: "In the app this closes the Document and shows the chat.", type: "info" });
				return;
			}
			this.s.panelOpen = false;
			this.moveOn("close");
			this.slots.panel.classList.remove("is-open");
			this.root.classList.remove("has-panel");
			log("The Document is closed");
		}
		openPanel() {
			this.s.panelOpen = true;
			this.slots.panel.classList.add("is-open");
			this.root.classList.add("has-panel");
			log("The Document is open");
		}

		/* ---------------------------------------------------- History */
		historyHTML() {
			const rows = this.s.moments
				.map((m) => {
					const alfy = m.who === "alfy";
					const lead = alfy ? "sparkles" : "user";
					const undo = alfy && m.undo && !m.undone ? `<button type="button" class="btn-secondary btn-sm" data-dc="undo-moment" data-id="${m.id}">Undo this change</button>` : "";
					const restore = `<button type="button" class="btn-ghost btn-sm" data-dc="restore" data-id="${m.id}">Restore this version</button>`;
					const stale = m.stale ? `<div class="notice notice--warning" role="status">${ic("triangle-alert", 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">This part changed since. Use Restore.</p></div></div>` : "";
					const sub = m.undone ? "You undid this change" : m.sub;
					return `<li class="dc-moment" data-moment="${m.id}"><div><div class="list-row"><div class="list-main list-main--static"><span class="list-lead">${ic(lead, 18, 1.75)}</span><span class="list-text"><span class="list-title">${esc(m.title)}</span><span class="list-meta">${esc(sub)}</span></span><span class="list-time">${esc(m.time)}</span></div></div></div><div class="dc-moment-actions">${undo}${restore}</div>${stale}</li>`;
				})
				.join("");
			return `<div class="side-panel-body"><ul class="dc-moments">${rows}</ul></div>`;
		}
		toggleHistory() {
			this.closePop();
			this.s.mode = this.s.mode === "history" ? "body" : "history";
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
				log("Undo this change: the part changed since");
				return;
			}
			m.undone = true;
			["c1", "c2", "c3"].forEach((cid) => (this.s.status[cid] = "undone"));
			this.s.moments.unshift({ id: "mu" + this.s.moments.length, who: "you", title: "You undid Alfy's change", sub: m.sub, time: "Now" });
			this.renderPanel();
			this.notify({ text: "Undid Alfy's change", type: "success" });
			log("Undo this change: Alfy's 3 changes are undone");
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
				const act = t.closest("[data-dc]");
				if (act && root.contains(act) && !act.disabled) return this.act(act.getAttribute("data-dc"), act, e);
				const mark = t.closest("[data-change]");
				if (mark && root.contains(mark)) return this.openPop(mark.getAttribute("data-change"), mark);
				const left = t.closest("[data-left]");
				if (left && root.contains(left)) return this.openLeft(left);
				const nm = t.closest("[data-note]");
				if (nm && root.contains(nm)) return this.focusNote(nm.getAttribute("data-note"));
				const card = t.closest("[data-note-card]");
				if (card && root.contains(card) && !t.closest("button, textarea")) {
					this.s.curNote = card.getAttribute("data-note-card");
					this.renderDoc();
					this.renderNotes();
				}
			});
			root.addEventListener("pointerdown", (e) => {
				// a press anywhere but on the bubble puts the selection away
				if (this.s.sel && !e.target.closest(".sel-bubble") && !e.target.closest(".sel-mark")) this.deselect();
			});
			root.addEventListener("keydown", (e) => {
				const t = e.target;
				if (e.key === "Escape" && this.s.sel) {
					this.deselect();
					return;
				}
				if ((e.key === "Enter" || e.key === " ") && t.matches && t.matches("[role=button][data-change], [role=button][data-left], [role=button][data-note]")) {
					e.preventDefault();
					t.click();
					return;
				}
				if (e.key === "Enter" && !e.shiftKey && t.matches && t.matches("[data-dc-field]") && !this.phone) {
					e.preventDefault();
					this.send();
				}
			});
			root.addEventListener("input", (e) => {
				const t = e.target;
				if (t.matches("[data-dc-field]")) {
					this.syncSend();
					this.autosize();
				} else if (t.matches("[data-dc-note-field]")) {
					const add = $('[data-dc="note-add"]', t.closest(".note-card"));
					if (add) add.disabled = !t.value.trim();
				}
			});
			root.addEventListener("focusin", (e) => {
				if (this.phone && e.target.matches && e.target.matches("[data-dc-field]") && !this.s.keyboard) {
					this.s.keyboard = true;
					this.syncKeyboard();
				}
			});
		}

		act(name, el, e) {
			switch (name) {
				case "send": return this.send();
				case "ask-alfy": return this.askAlfy();
				case "note": return this.startNote();
				case "read":
					this.deselect();
					return this.notify({ text: "In the app Alfy reads the Document aloud from here.", type: "info" });
				case "quote-remove": return this.clearQuote(true);
				case "step-prev": return this.step(-1);
				case "step-next": return this.step(1);
				case "undo-all": return this.finishAll("undone");
				case "done": return this.finishAll("done");
				case "keep-all": return this.finishAll("kept");
				case "reject-all": return this.finishAll("rejected");
				case "accept-all": return this.finishAll("accepted");
				case "pop-undo": return this.decide(el.getAttribute("data-for"), "undone");
				case "pop-keep": return this.decide(el.getAttribute("data-for"), "kept");
				case "pop-reject": return this.decide(el.getAttribute("data-for"), "rejected");
				case "pop-accept": return this.decide(el.getAttribute("data-for"), "accepted");
				case "show-left": return this.showLeft();
				case "ask-again": return this.askAgain();
				case "card-open": return this.showFirst();
				case "peek-close": this.s.peek = null; return this.renderPeek();
				case "peek-open": return this.notify({ text: "In the app this opens the chat with Alfy's reply.", type: "info" });
				case "try-again": return this.tryAgain();
				case "history": return this.toggleHistory();
				case "back": return this.notify({ text: "In the app this goes back to the chat.", type: "info" });
				case "notes": return this.openNotes();
				case "download": return this.notify({ text: `Downloading ${TITLE}.md`, type: "info", duration: 2600 });
				case "expand": return this.notify({ text: "In the app the Document widens across the page and the composer docks at its foot. The Notes tab shows it.", type: "info" });
				case "close": return this.closePanel();
				case "plus": return this.notify({ text: "In the app this opens the + menu: Attach, Library, Skills, Thinking.", type: "info" });
				case "undo-typing": return this.notify({ text: "Undo and Redo only undo your own typing. Alfy's changes have their own buttons.", type: "info" });
				case "note-add": return this.addNote();
				case "note-cancel":
					this.s.composing = null;
					this.s.editing = null;
					this.renderDoc();
					return this.renderNotes();
				case "note-edit":
					this.s.editing = el.getAttribute("data-id");
					this.renderNotes(true);
					return;
				case "note-save": return this.saveNote(el.getAttribute("data-id"));
				case "note-delete": return this.deleteNote(el.getAttribute("data-id"));
				case "undo-moment": return this.undoMoment(el.getAttribute("data-id"));
				case "restore": return this.askRestore(el.getAttribute("data-id"));
				case "restore-yes": return this.restore();
			}
		}

		/* ---------------------------------------------------- controls from the page, and presets */
		control(what) {
			if (what === "select") this.select(this.pickPassage());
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
			this.s.forceRefusal = name === "refusal";
			this.s.chat.push({ role: "user", text: D.REQUEST, quote: SLOTS.c1.text });
			this.s.run = 0;
			const after = () => {
				const ids = D.RUNS[0].changes;
				if (name === "tap") this.later(() => this.openPop(ids[1], $(`[data-change="${ids[1]}"]`, this.el.doc)), instant ? 0 : 80);
				else if (name === "undo-one") this.finish([ids[1]], "undone");
				else if (name === "done") this.finish(this.pendingIds(), "done");
				else if (name === "accept-all") this.finish(this.pendingIds(), "accepted");
				else if (name === "move-on") {
					this.s.chat.push({ role: "user", text: D.FOLLOW_UP });
					this.followUp();
				}
				this.instant = false;
			};
			if (name === "landing" && !instant) {
				this.s.run = -1;
				this.runAlfy(0, {});
			} else {
				this.s.run = -1;
				this.runAlfy(0, { instant: true, quiet: true });
				after();
			}
		}
		/* the History topic's start: Alfy's three changes are in the Document, and History is open */
		initHistory() {
			this.reset();
			["c1", "c2", "c3"].forEach((id) => (this.s.status[id] = "done"));
			this.s.run = 0;
			this.s.mode = "history";
			this.renderPanel();
		}
		onDirection() {
			if (this.o.topic === "landing") this.preset(shared.state, true);
			else if (this.o.topic === "history") this.initHistory();
			else this.reset();
		}
	}

	/* ------------------------------------------------------------ mounting */
	function mount() {
		$$("[data-dc-scene]").forEach((el) => {
			const [topic, device] = el.getAttribute("data-dc-scene").split(":");
			const layout = device === "phone" ? "doc" : topic === "notes" ? "expanded" : "chat";
			scenes.push(new Scene(el, { id: `${topic}-${device === "phone" ? "m" : "d"}`, topic, device, layout }));
		});
	}

	/* ------------------------------------------------------------ the page's controls */
	function pressSeg(group, value) {
		$$(`[data-dc-seg="${group}"] .seg-option`).forEach((o) => o.setAttribute("aria-pressed", String(o.getAttribute("data-value") === value)));
	}
	function buildStateSeg() {
		const list = D.STATES[shared.dir];
		if (!list.some(([v]) => v === shared.state)) shared.state = "landing";
		$$("[data-dc-seg='state']").forEach((seg) => {
			seg.innerHTML = list.map(([v, l]) => `<button type="button" class="chip" aria-pressed="${v === shared.state}" data-value="${v}"><span class="chip-label">${l}</span></button>`).join("");
		});
	}
	function setDirection(v) {
		shared.dir = v;
		pressSeg("direction", v);
		$$("[data-dc-dirnote]").forEach((n) => (n.textContent = DIRS[v].note));
		buildStateSeg();
		scenes.forEach((s) => s.onDirection());
		log("Direction " + DIRS[v].name);
	}
	document.addEventListener("kit:change", (e) => {
		const seg = e.target.closest && e.target.closest("[data-dc-seg]");
		if (seg && e.detail) {
			const group = seg.getAttribute("data-dc-seg");
			const opt = e.target.closest("[data-value]"); // a segmented option carries its value in the event, a chip in its attribute
			const value = e.detail.value || (opt && opt.getAttribute("data-value"));
			if (group === "direction" && value !== shared.dir) setDirection(value);
			else if (group === "state") {
				shared.state = value;
				scenes.filter((s) => s.o.topic === "landing").forEach((s) => s.preset(shared.state));
			}
			return;
		}
		const sw = e.target.closest && e.target.closest("[data-dc-toggle]");
		if (sw && e.detail) {
			const which = sw.getAttribute("data-dc-toggle");
			if (which === "read") {
				shared.read = !!e.detail.checked;
				scenes.forEach((s) => s.s.sel && s.showBubble());
			} else if (which === "fail") shared.failNext = !!e.detail.checked;
		}
	});
	document.addEventListener("click", (e) => {
		if (e.target.closest("[data-dc-reload]")) {
			toast({ text: "Your unsaved words are on the clipboard. Here is the current text.", type: "success", in: $("#dc-conflict") });
			log("Reload: unsaved words copied first");
			return;
		}
		const b = e.target.closest("[data-dc-ctl]");
		if (!b) return;
		const scope = b.getAttribute("data-dc-scope");
		const what = b.getAttribute("data-dc-ctl");
		scenes.filter((s) => s.o.topic === scope).forEach((s) => s.control(what));
		if (window.kitLog) log("Control: " + b.textContent.trim());
	});

	/* ------------------------------------------------------------ Where it went, and the questions */
	const KIND = { moved: ["Moved", "pill--neutral"], renamed: ["Renamed", "pill--neutral"], removed: ["Removed", "pill--danger"], new: ["New", "pill--accent"] };
	function renderMap() {
		const host = $("#dc-map");
		if (!host) return;
		const rows = D.MAP.map((r) => {
			const [label, cls] = KIND[r.kind];
			return { r, label, cls };
		});
		host.innerHTML =
			`<div class="table-wrap phone-hide"><table class="table dc-map"><thead><tr><th scope="col">Today</th><th scope="col">What it said or did</th><th scope="col">In 3.0</th><th scope="col">What happened</th></tr></thead><tbody>` +
			rows.map(({ r, label, cls }) => `<tr><td>${esc(r.today)}</td><td>${esc(r.words)}</td><td>${esc(r.where)}</td><td><span class="pill ${cls}">${label}</span></td></tr>`).join("") +
			`</tbody></table></div>` +
			`<div class="stack phone-only dc-map-cards" style="--gap: 12px">` +
			rows.map(({ r, label, cls }) => `<article class="card"><div class="card-head"><div><div class="card-title">${esc(r.today)}</div><div class="card-desc">${esc(r.words)}</div></div><span class="pill ${cls}">${label}</span></div><p class="small">${esc(r.where)}</p></article>`).join("") +
			`</div>`;
	}
	function renderDecisions() {
		$$("[data-dc-decisions]").forEach((ul) => {
			const topic = ul.getAttribute("data-dc-decisions");
			const list = D.DECISIONS.filter((q) => topic === "all" || q.topic === topic);
			ul.innerHTML = list.map((q) => `<li>${esc(q.q)}</li>`).join("");
		});
	}

	buildStateSeg();
	mount();
	renderMap();
	renderDecisions();
	// the Changes land topic starts in its landed state (the State switch replays it)
	scenes.filter((s) => s.o.topic === "landing").forEach((s) => s.preset("landing", true));
	scenes.filter((s) => s.o.topic === "history").forEach((s) => s.initHistory());
	$$("[data-dc-dirnote]").forEach((n) => (n.textContent = DIRS[shared.dir].note));
	window.DC = { scenes, shared };
})();
