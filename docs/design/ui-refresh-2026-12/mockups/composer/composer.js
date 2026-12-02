/* The composer page: behaviour only.
   - demo content: composer-data.js (window.COMPOSER_DEMO)
   - markup of the composer, the ring and the menus: the <template>s in index.html
   - the sidebar, phone header and their menus: composer-chrome.js (window.COMPOSER_CHROME)
   - looks: the kit, and composer.css for what is only this page's
   One Composer object runs one frame (desktop or phone). It follows today's rules where the app has
   them: one follow-up may wait behind a running reply, goes out when the reply ends, and comes back
   to the field (after what is typed there) on Stop or Edit. */
(function () {
	"use strict";

	const DEMO = window.COMPOSER_DEMO;

	/* ------------------------------------------------------------------ helpers */
	const $ = (selector, scope) => (scope || document).querySelector(selector);
	const $$ = (selector, scope) => Array.from((scope || document).querySelectorAll(selector));
	const log = (message) => {
		if (window.kitLog) window.kitLog(message);
	};
	const ico = (name, size, stroke) => window.icon(name, size, stroke);
	const esc = (text) =>
		String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
	const clock = () => {
		const d = new Date();
		return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
	};
	// localStorage can be missing or throw (private windows, the viewer): never rely on it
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
	let uid = 0;

	/* What every Composer shares: the ring, incognito, Send with Enter, the update wait, the page shown. */
	const shared = { ring: 64, incognito: false, sendWithEnter: true, updateWait: false, place: "home" };
	const instances = [];

	const styleById = (id) => DEMO.styles.find((s) => s.id === id);
	const skillById = (id) => DEMO.skills.find((s) => s.id === id);
	const allModels = DEMO.providers.flatMap((p) => p.models.map((m) => ({ ...m, provider: p, icon: m.icon || p.icon })));
	const modelByName = (name) => allModels.find((m) => m.name === name);
	const readyAccounts = () => DEMO.accounts.filter((a) => a.status === "connected");
	const attentionAccounts = () => DEMO.accounts.filter((a) => a.status !== "connected");

	/* ------------------------------------------------------------------ the model selector (as the Chat page builds it) */
	/* A model's or provider's icon: its image if it has one, else its first letter in the same box. */
	const modelIcon = (name, src) =>
		`<span class="model-icon" aria-hidden="true">${
			src ? `<img src="${src}" alt="">` : `<span class="model-icon-fallback">${esc(name.trim()[0].toUpperCase())}</span>`
		}</span>`;
	/* The flag is the two region letters moved to the regional-indicator code points (regionCodeToFlag in the app). */
	const regionFlag = (code) => Array.from(code.toUpperCase()).map((c) => String.fromCodePoint(c.charCodeAt(0) + 127397)).join("");
	const regionName = (code) => new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase());

	/* One model: icon, name ("Current" on the one in use), what it is good at, speed and cost as text, Use. */
	const modelRowHtml = (m) => `<article class="model-row" data-model="${esc(m.name)}">
	${modelIcon(m.name, m.icon)}
	<div class="model-row-top"><span class="model-row-name">${esc(m.name)}</span><span class="pill pill--accent">Current</span></div>
	<button type="button" class="btn-secondary btn-sm" data-use data-cmp-action="use-model">Use</button>
	<p class="model-row-good">${esc(m.good)}</p>
	<p class="model-row-facts"><span>${ico("gauge", 14, 2)}${esc(m.speed)}</span><span>${ico("coins", 14, 2)}${esc(m.cost)}</span></p>
</article>`;

	/* A provider and its models. The flag comes from the provider's region code; the country's name stands
	   beside it (a hover tooltip can't be read on a phone). A provider with no region or no link shows neither. */
	const providerGroupHtml = (p) => `<section class="model-group" aria-label="${esc(p.name)}">
	<header class="model-group-head">
		${modelIcon(p.name, p.icon)}
		<div class="model-group-title">
			<span class="model-group-name">${esc(p.name)}</span>${
				p.region
					? `
			<span class="model-group-region"><span class="flag" aria-hidden="true">${regionFlag(p.region)}</span><span class="sr-only">Processed in </span>${esc(regionName(p.region))}</span>`
					: ""
			}
		</div>${
			p.policy
				? `
		<a class="btn-ghost btn-sm model-group-link" href="${p.policy}" data-toast="In the app this opens ${esc(p.name)}'s privacy policy in a new tab.">Privacy policy${ico("external-link", 14, 2)}</a>`
				: ""
		}
	</header>
	<div class="model-rows">
${p.models.map((m) => modelRowHtml({ ...m, icon: m.icon || p.icon })).join("\n")}
	</div>
</section>`;

	/* One chip: removable (a × that removes), accent (a kind), dashed (still working). */
	function chipHtml(o) {
		const cls = ["chip"];
		if (o.remove) cls.push("chip--removable");
		if (o.accent) cls.push("chip--accent");
		if (o.dashed) cls.push("chip--dashed");
		let lead = `<i data-icon="${o.icon}" data-size="14" data-stroke="2"></i>`;
		if (o.thumb) lead = `<img class="cmp-thumb" src="${o.thumb}" alt="">`;
		if (o.spinner) lead = `<i class="spinner" data-icon="loader" data-size="14" data-stroke="2" role="status" aria-label="${esc(o.spinner)}"></i>`;
		const label = `<span class="chip-label">${esc(o.label)}</span>`;
		// a file's size is dropped on a phone so that two chips fit on a row; "Reading…" stays
		const meta = o.meta ? `<span class="chip-meta${o.metaIsSize ? " phone-hide" : ""}">${esc(o.meta)}</span>` : "";
		const remove = o.remove
			? `<button type="button" class="chip-remove" data-cmp-action="${o.remove}" aria-label="${esc(o.removeLabel)}"><i data-icon="x" data-size="13" data-stroke="2"></i></button>`
			: "";
		return `<span class="${cls.join(" ")}">${lead}${label}${meta}${remove}</span>`;
	}

	/* One menu row. kind: item, radio, label, sep. */
	function rowHtml(o) {
		if (o.kind === "label") return `<div class="menu-label">${esc(o.text)}</div>`;
		if (o.kind === "sep") return '<div class="menu-sep" role="separator"></div>';
		const role = { item: "menuitem", radio: "menuitemradio" }[o.kind];
		const aria = o.kind === "item" ? "" : ` aria-checked="${o.checked ? "true" : "false"}"`;
		const lead = o.icon ? `<i data-icon="${o.icon}" data-size="16" data-stroke="2"></i>` : "";
		const hint = o.hint ? `<span class="menu-hint">${esc(o.hint)}</span>` : "";
		const tail = o.kind === "radio" ? '<i class="menu-check" data-icon="check" data-size="15" data-stroke="2.2"></i>' : "";
		return `<button type="button" class="menu-item" role="${role}"${aria} data-cmp-action="${o.action}">${lead}<span class="menu-text">${esc(o.text)}</span>${hint}${tail}</button>`;
	}

	/* ================================================================== Composer */
	class Composer {
		constructor(app) {
			this.app = app;
			this.prefix = app.getAttribute("data-cmp-prefix");
			this.phone = Boolean(app.closest(".frame-phone"));
			this.isPlace = app.hasAttribute("data-cmp-place");
			this.streamTimers = [];
			this.attachIndex = 0;
			this.replyIndex = 0;
			this.resetState();
			this.buildChrome();
			this.buildMenus();
		}

		resetState() {
			this.state = {
				text: "",
				attachments: [],
				skill: null,
				atlas: "off",
				thinking: true, // on by default; the switch is in the + menu
				model: DEMO.currentModel,
				style: "default",
				accounts: Object.fromEntries(DEMO.accounts.map((a) => [a.id, a.defaultOn])),
				streaming: false,
				queued: null, // { text, attachments, skill, atlas }: one follow-up waits behind a running reply
				sendWhenReady: false, // Enter pressed while a file is still being read: the message goes when it is done
				editing: null, // { msgEl, later }: the message the composer holds
				aside: "", // the draft put aside while a message is edited
			};
		}

		/* ---------------------------------------------------------------- mounting */
		mount() {
			const host = $("[data-slot=host]", this.app);
			if (!host) return;
			host.replaceChildren($("#tpl-composer").content.cloneNode(true));
			this.root = $(".cmp", host);
			$$("[data-slot=ring-host]", this.root).forEach((slot) => slot.replaceWith($("#tpl-ring").content.cloneNode(true)));
			this.parts = {};
			$$("[data-slot]", this.root).forEach((node) => {
				this.parts[node.getAttribute("data-slot")] = node;
			});
			window.kitIcons(this.root);

			// the kit opens a menu, a popover or a dialog from these attributes
			const menus = { tools: "tools", ring: "ring", incognito: "incog", conn: "conn" };
			Object.keys(menus).forEach((slot) => this.parts[slot].setAttribute("data-menu", this.prefix + "-" + menus[slot]));
			this.parts.model.setAttribute("data-open", this.prefix + "-guide");

			const input = this.parts.input;
			input.addEventListener("input", () => this.onInput());
			input.addEventListener("keydown", (event) => this.onKeydown(event));
			input.addEventListener("paste", (event) => this.onPaste(event));
			const surface = this.parts.surface;
			["dragenter", "dragover"].forEach((type) =>
				surface.addEventListener(type, (event) => {
					event.preventDefault();
					surface.classList.add("is-drop");
				}),
			);
			["dragleave", "drop"].forEach((type) =>
				surface.addEventListener(type, (event) => {
					event.preventDefault();
					surface.classList.remove("is-drop");
					if (type === "drop") this.onDrop(event);
				}),
			);
			this.sync();
		}

		/* ---------------------------------------------------------------- the app chrome around the composer */
		/* The sidebar (desktop) or the phone header, and their menus at the end of the frame (composer-chrome.js). */
		buildChrome() {
			const chrome = window.COMPOSER_CHROME;
			const p = this.prefix + "-";
			const chat = !this.isPlace;
			const slot = $(this.phone ? "[data-slot=phone-header]" : "[data-slot=sidebar]", this.app);
			if (slot) {
				const holder = document.createElement("div");
				holder.innerHTML = this.phone ? chrome.phoneHeader(p, chat ? "chat" : "home") : chrome.sidebar(p, { current: chat });
				slot.replaceWith(...holder.children);
			}
			const menus = document.createElement("div");
			menus.innerHTML = chrome.menus(p, { drawer: this.phone, current: chat });
			this.app.append(...menus.children);
			window.kitIcons(this.app);
		}

		/* ---------------------------------------------------------------- the menus of this frame */
		buildMenus() {
			const holder = document.createElement("div");
			holder.innerHTML = $("#tpl-menus").innerHTML.replace(/__P__/g, this.prefix);
			Array.from(holder.children).forEach((node) => this.app.appendChild(node));
			const fill = (name) => $(`[data-fill=${name}]`, this.app);

			fill("skills").innerHTML =
				rowHtml({ kind: "label", text: "Skills" }) +
				DEMO.skills.map((s) => rowHtml({ kind: "item", icon: "sparkles", text: s.name, hint: s.note, action: "skill:" + s.id })).join("") +
				rowHtml({ kind: "sep" }) +
				rowHtml({ kind: "item", icon: "settings", text: "Manage skills", action: "manage:skills" });
			fill("atlas").innerHTML =
				rowHtml({ kind: "label", text: "Choose an Atlas profile" }) +
				DEMO.atlas.map((a) => rowHtml({ kind: "radio", text: a.name, hint: a.note, action: "atlas:" + a.id })).join("");
			fill("style").innerHTML =
				rowHtml({ kind: "label", text: "How replies sound in this conversation" }) +
				DEMO.styles.map((s) => rowHtml({ kind: "radio", text: s.name, hint: s.note, action: "style:" + s.id })).join("");
			fill("library").innerHTML = DEMO.library
				.map(
					(f) => `<label class="list-row list-row--pick"><span class="list-check"><input type="checkbox" class="checkbox" value="${f.id}" aria-label="${esc(f.name)}"></span><span class="list-main"><span class="list-lead"><i data-icon="${f.icon}" data-size="18" data-stroke="1.75"></i></span><span class="list-text"><span class="list-title">${esc(f.name)}</span><span class="list-meta">${esc(f.meta)}</span></span></span></label>`,
				)
				.join("");
			fill("guide").innerHTML = DEMO.providers.map(providerGroupHtml).join("\n");
			window.kitIcons(this.app);
			this.syncMenus();
		}

		/* ---------------------------------------------------------------- connections, as today's popover */
		accountsOn() {
			return readyAccounts().filter((a) => this.state.accounts[a.id]);
		}

		/* The master reads on while any ready account is on; flipping it turns every account on, or all off. */
		masterOn() {
			return this.accountsOn().length > 0;
		}

		fillConnections() {
			const pop = $("[data-fill=conn]", this.app);
			// the list is drawn again after every change: the switch that had the focus gets it back
			const focused = document.activeElement && pop.contains(document.activeElement) ? document.activeElement.getAttribute("data-cmp-action") : null;
			const ready = readyAccounts();
			const attention = attentionAccounts();
			// two columns from four accounts up, one narrower column below (the kit's --popover-w and --cols)
			const wide = ready.length >= 4;
			pop.style.setProperty("--popover-w", wide ? "30rem" : "19rem");
			pop.style.setProperty("--cols", wide ? "2" : "1");
			const tiles = ready
				.map((a) => {
					const caps = a.account ? `${a.account} · ${a.caps}` : a.caps;
					const label = a.account ? `${a.name} · ${a.account}` : a.name;
					return `<div class="menu-tile menu-tile--soft" title="${esc(`${a.name} · ${caps}`)}"><span class="menu-tile-mark">${ico(a.icon, 14, 2)}</span><span class="menu-tile-label">${esc(a.name)}</span><span class="menu-tile-value">${esc(caps)}</span><span class="menu-tile-end"><button type="button" class="switch switch--sm" role="switch" aria-checked="${this.state.accounts[a.id]}" aria-label="${esc(label)}" data-cmp-action="conn:${a.id}"></button></span></div>`;
				})
				.join("");
			const foot = attention.length
				? `<i class="icon--warning" data-icon="triangle-alert" data-size="13" data-stroke="2"></i><p class="popover-text">${esc(attention[0].name)} needs attention</p>`
				: `<p class="popover-text">Connections</p>`;
			pop.innerHTML = `<div class="popover-head"><div class="grow"><p class="popover-title">Use my connections</p><p class="popover-text">${this.accountsOn().length} of ${DEMO.accounts.length} accounts enabled</p></div><button type="button" class="switch" role="switch" aria-checked="${this.masterOn()}" aria-label="Use my connections" data-cmp-action="conn:master"></button></div><div class="menu-cols">${tiles}</div><div class="popover-foot">${foot}<button type="button" class="btn-secondary btn-sm" data-cmp-action="manage:connections">Manage</button></div>`;
			window.kitIcons(pop);
			const again = focused && $(`[data-cmp-action="${focused}"]`, pop);
			if (again) again.focus({ preventScroll: true });
		}

		/* ---------------------------------------------------------------- one sync for everything */
		sync() {
			if (!this.parts) return;
			const st = this.state;
			const p = this.parts;
			if (p.input.value !== st.text) p.input.value = st.text;
			p.input.placeholder = this.placeholder();
			this.syncControls();
			this.syncChips();
			this.syncStrips();
			this.syncSend();
			this.syncRing();
			this.syncMenus();
			this.autosize();
		}

		placeholder() {
			if (shared.incognito) return DEMO.placeholderIncognito;
			if (this.isPlace && shared.place === "project") return DEMO.project.placeholder;
			return DEMO.placeholder;
		}

		/* The pills under the field. They are off while a sent message is edited (the model's too, as the + is). */
		syncControls() {
			const st = this.state;
			const p = this.parts;
			const editing = Boolean(st.editing);
			p.incognito.hidden = !shared.incognito;
			[p.tools, p.attach, p.model, p.conn].forEach((button) => {
				button.disabled = editing;
			});
			const on = this.accountsOn().length;
			p["conn-count"].textContent = on ? String(on) : "off";
			p.conn.setAttribute("aria-label", "Connections: " + (on ? on + " on" : "off"));
		}

		/* Chips above the field: the skill, Atlas, and the files. */
		syncChips() {
			const st = this.state;
			const rail = this.parts.rail;
			const chips = [];
			if (st.skill) {
				chips.push(chipHtml({ accent: true, icon: "sparkles", label: skillById(st.skill).name, remove: "remove-skill", removeLabel: "Remove skill " + skillById(st.skill).name }));
			}
			if (st.atlas !== "off") {
				const atlas = DEMO.atlas.find((a) => a.id === st.atlas);
				chips.push(chipHtml({ accent: true, icon: "orbit", label: "Atlas · " + atlas.name, remove: "remove-atlas", removeLabel: "Remove Atlas" }));
			}
			st.attachments.forEach((a) => {
				const common = { label: a.name, meta: a.busy ? "Reading…" : a.meta, metaIsSize: !a.busy, remove: "remove-att:" + a.id, removeLabel: "Remove " + a.name };
				if (a.busy) chips.push(chipHtml({ ...common, dashed: true, spinner: "Reading " + a.name }));
				else if (a.thumb) chips.push(chipHtml({ ...common, thumb: a.thumb }));
				else chips.push(chipHtml({ ...common, icon: a.icon }));
			});
			rail.innerHTML = chips.join("");
			rail.hidden = chips.length === 0 || Boolean(st.editing);
			window.kitIcons(rail);
		}

		/* The queued follow-up and the edit line are the first lines above the field. */
		syncStrips() {
			const st = this.state;
			const host = this.parts.strips;
			const want = {};
			if (st.editing) {
				const later = st.editing.later;
				const label = later > 0 ? `${later} later ${later === 1 ? "reply" : "replies"} will be deleted.` : "Editing message";
				want.edit = `${ico("pencil", 14, 2)}<span class="cmp-strip-label${later > 0 ? " is-warning" : ""}" role="status">${label}</span><button type="button" class="btn-ghost btn-sm" data-cmp-action="cancel-edit">Cancel</button>`;
			}
			if (st.queued) {
				want.queued = `${ico("clock", 14, 2)}<span class="cmp-strip-label">Queued next</span><span class="cmp-strip-preview">${esc(st.queued.text)}</span><button type="button" class="btn-ghost btn-sm" data-cmp-action="queue-delete">Delete</button><button type="button" class="btn-secondary btn-sm" data-cmp-action="queue-edit">Edit</button>`;
			}
			/* A strip that stays keeps its node (new words only); one that comes arrives and one that goes fades out: the kit's arrive and leave. */
			["edit", "queued"].forEach((kind) => {
				const cur = host.querySelector(`[data-strip="${kind}"]:not(.is-leaving)`);
				if (want[kind] === undefined) {
					if (cur) window.kit.leave(cur);
				} else if (cur) {
					cur.innerHTML = want[kind];
				} else {
					const el = document.createElement("div");
					el.className = `cmp-strip cmp-strip--${kind} arrive arrive--rise`;
					el.setAttribute("data-strip", kind);
					if (kind === "queued") el.setAttribute("role", "status");
					el.innerHTML = want[kind];
					host.appendChild(el);
				}
			});
		}

		canSend() {
			const st = this.state;
			return st.text.trim().length > 0 && !st.attachments.some((a) => a.busy);
		}

		/* One follow-up may wait, and not while a message is edited (today's canQueue). */
		canQueue() {
			const st = this.state;
			return st.streaming && this.canSend() && !st.queued && !st.editing;
		}

		/* The one button. Not streaming: Send. Streaming: Stop, which turns into Send follow-up
		   (the arrow) while words are typed and nothing waits; while an update is running Stop stays
		   as a second button beside it. */
		syncSend() {
			const st = this.state;
			const p = this.parts;
			const send = p.send;
			const canQueue = this.canQueue();
			const mode = !st.streaming ? "send" : canQueue ? "follow-up" : "stop";
			const label = { send: "Send message", "follow-up": "Send follow-up", stop: "Stop" }[mode];
			send.setAttribute("data-mode", mode);
			send.setAttribute("data-cmp-action", { send: "send", "follow-up": "queue", stop: "stop" }[mode]);
			send.setAttribute("aria-label", label);
			if (mode === "send") send.removeAttribute("title");
			else send.title = label;
			send.classList.toggle("is-stop", mode === "stop");
			p["icon-send"].classList.toggle("is-visible", mode !== "stop");
			p["icon-stop"].classList.toggle("is-visible", mode === "stop");
			// an edit that deletes later replies tints Send red
			const destructive = mode === "send" && Boolean(st.editing && st.editing.later > 0);
			send.classList.toggle("btn-primary", !destructive);
			send.classList.toggle("btn-danger", destructive);
			send.disabled = mode === "send" && !this.canSend();
			p.stop.hidden = !(canQueue && shared.updateWait);
			// a file still being read: the line under the field says so, and says the message will go by itself if Enter was pressed
			const busy = st.attachments.some((a) => a.busy);
			p.hint.hidden = !busy;
			p.hint.textContent = !busy ? "" : st.sendWhenReady ? "Message will send automatically when file processing finishes." : "Uploading file...";
		}

		/* The ring and the room-used card it opens follow the Room used switch. The card carries the Chat page's
		   hooks: [data-room] a number as text, [data-room-seg|row|val] the bar and its legend (a part with a share
		   of 0 leaves both), [data-room-summed] the "earlier messages are summed up" line (left out at 0) and
		   [data-show-at] what shows at some levels only (the Almost full notice at "high"). */
		syncRing() {
			const ring = this.parts.ring;
			const level = DEMO.rings[shared.ring];
			const line = level.pct + "% of this chat's room used";
			ring.setAttribute("data-level", level.level);
			ring.setAttribute("aria-label", line);
			$(".ring-arc", ring).setAttribute("stroke-dasharray", level.pct + " 100");
			$(".ring-tip", ring).textContent = line;

			const card = $("#" + this.prefix + "-ring", this.app);
			const text = { pct: level.pct + "%", cost: level.cost, "last-reply": level.lastReply, summed: level.summed };
			$$("[data-room]", card).forEach((el) => {
				el.textContent = String(text[el.getAttribute("data-room")]);
			});
			const share = (id) => level.parts[id] || 0;
			$$("[data-room-seg]", card).forEach((seg) => {
				seg.style.setProperty("--w", share(seg.getAttribute("data-room-seg")) + "%");
				seg.hidden = share(seg.getAttribute("data-room-seg")) === 0;
			});
			$$("[data-room-val]", card).forEach((val) => {
				val.textContent = share(val.getAttribute("data-room-val")) + "%";
			});
			$$("[data-room-row]", card).forEach((row) => {
				row.hidden = share(row.getAttribute("data-room-row")) === 0;
			});
			$$("[data-room-summed]", card).forEach((el) => {
				el.hidden = !level.summed;
			});
			$$("[data-show-at]", card).forEach((el) => {
				el.hidden = el.getAttribute("data-show-at").split(" ").indexOf(level.level) < 0;
			});
		}

		/* The values and ticks in the menus, the model's icon and the guide follow the state. */
		syncMenus() {
			const st = this.state;
			const app = this.app;
			const text = (name, value) => $$(`[data-fill=${name}]`, app).forEach((n) => (n.textContent = value));
			text("skills-value", st.skill ? skillById(st.skill).name : DEMO.skills.length + " available");
			text("atlas-value", st.atlas === "off" ? "Off" : DEMO.atlas.find((a) => a.id === st.atlas).name);
			text("style-value", styleById(st.style).name);
			$("[data-slot=skills-tile]", app).classList.toggle("is-selected", Boolean(st.skill));
			$("[data-slot=atlas-tile]", app).classList.toggle("is-selected", st.atlas !== "off");
			const tick = (action, on) => $$(`[data-cmp-action="${action}"]`, app).forEach((n) => n.setAttribute("aria-checked", String(on)));
			DEMO.atlas.forEach((a) => tick("atlas:" + a.id, a.id === st.atlas));
			DEMO.styles.forEach((s) => tick("style:" + s.id, s.id === st.style));
			$$('[data-cmp-action="thinking"]', app).forEach((n) => n.setAttribute("aria-checked", String(st.thinking)));
			this.syncModel();
			this.fillConnections();
		}

		/* The pill, the + menu's Model row and the guide show the chosen model (as the Chat page does). */
		syncModel() {
			const st = this.state;
			const model = modelByName(st.model);
			$$("[data-model-icon-slot]", this.app).forEach((slot) => {
				slot.innerHTML = modelIcon(model.name, model.icon);
			});
			$$("[data-model-hint]", this.app).forEach((n) => (n.textContent = model.name));
			if (this.parts) {
				this.parts["model-name"].textContent = model.name;
				this.parts.model.setAttribute("aria-label", "Model: " + model.name + ". Change model");
			}
			$$(".model-row", this.app).forEach((row) => {
				const name = row.getAttribute("data-model");
				const current = name === model.name;
				$(".pill", row).hidden = !current;
				const use = $("[data-use]", row);
				use.disabled = current;
				use.setAttribute("aria-label", current ? name + " is in use" : "Use " + name);
			});
		}

		/* The field grows with the text up to a few lines, then scrolls. On a phone the button drops
		   under the text once it needs a second line (and comes back when the field is empty). */
		autosize() {
			const field = this.parts && this.parts.input;
			if (!field || !field.getClientRects().length) return;
			const line = $(".cmp-line", this.root);
			// the kit sizes the field (eased, with its line cap and the is-capped padding) and says how many lines the text needs
			let size = window.kit.growField(field);
			if (this.phone) {
				const wasGrown = line.classList.contains("is-grown");
				if (!this.state.text) line.classList.remove("is-grown");
				else if (!wasGrown && size.lines > 1) line.classList.add("is-grown");
				if (line.classList.contains("is-grown") !== wasGrown) size = window.kit.growField(field);
			}
			field.style.overflowY = size.capped ? "auto" : "hidden";
			this.fitPlaceholder();
		}

		/* A placeholder too long for the one-line field is cut with an ellipsis (a textarea would wrap it and hide the rest). */
		fitPlaceholder() {
			const field = this.parts.input;
			const full = this.placeholder();
			const style = getComputedStyle(field);
			const room = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
			const context = (Composer.canvas = Composer.canvas || document.createElement("canvas")).getContext("2d");
			context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
			context.letterSpacing = style.letterSpacing; // the page's tracking is part of the text's width
			const fits = (text) => context.measureText(text).width <= room - 4;
			let text = full;
			while (text.length > 4 && !fits(text === full ? text : text.replace(/[\s.]+$/, "") + "…")) text = text.slice(0, -1);
			field.placeholder = text === full ? full : text.replace(/[\s.]+$/, "") + "…";
		}

		/* ---------------------------------------------------------------- typing */
		setText(text) {
			this.state.text = text;
			this.parts.input.value = text;
			this.autosize();
			this.updateTray();
			this.syncSend();
		}

		onInput() {
			this.state.text = this.parts.input.value;
			this.autosize();
			this.updateTray();
			this.syncSend();
			if (!this.isPlace && !this.state.editing) store.set("cmp-draft-" + (this.phone ? "phone" : "desktop"), this.state.text);
		}

		onKeydown(event) {
			if (event.isComposing || event.keyCode === 229) return;
			if (this.trayRows && this.trayRows.length) {
				if (event.key === "ArrowDown" || event.key === "ArrowUp") {
					event.preventDefault();
					const n = this.trayRows.length;
					this.trayIndex = (this.trayIndex + (event.key === "ArrowDown" ? 1 : n - 1)) % n;
					this.renderTray();
					return;
				}
				if (event.key === "Enter" || event.key === "Tab") {
					event.preventDefault();
					this.runTray(this.trayIndex);
					return;
				}
			}
			if (event.key === "Escape") {
				if (this.trayRows) this.closeTray();
				else if (this.state.editing) this.cancelEdit();
				return;
			}
			if (event.key !== "Enter") return;
			// Enter sends on desktop when Send with Enter is on; Cmd or Ctrl+Enter always sends;
			// a phone's Enter is a new line. While a reply streams the same keys send the follow-up.
			const mod = event.metaKey || event.ctrlKey;
			const sends = this.phone ? false : mod || (shared.sendWithEnter && !event.shiftKey && !event.altKey);
			if (!sends) return;
			event.preventDefault();
			this.submit();
		}

		/* ---------------------------------------------------------------- the "/" and "$" tray */
		updateTray() {
			const match = !this.state.editing && /^([/$])(\S*)$/.exec(this.state.text);
			if (!match) return this.closeTray();
			const key = match[2].toLowerCase();
			if (match[1] === "/") {
				this.trayRows = DEMO.commands.filter((c) => c.token.slice(1).startsWith(key));
			} else {
				this.trayRows = DEMO.skills
					.filter((s) => s.name.toLowerCase().replace(/\s+/g, "").includes(key))
					.map((s) => ({ token: "$" + s.name.toLowerCase().replace(/\s+/g, "-"), icon: "sparkles", label: s.name, desc: s.note, skill: s.id }));
			}
			this.trayKind = match[1] === "/" ? "commands" : "skills";
			this.trayIndex = 0;
			this.renderTray();
		}

		renderTray() {
			const tray = this.parts.tray;
			if (!this.trayRows.length) {
				tray.innerHTML = `<div class="menu-empty" role="status">No matching ${this.trayKind}.</div>`;
			} else {
				// the same row as the + menu's: [icon] label, then the hint; the typed token follows the label, quietly
				tray.innerHTML = this.trayRows
					.map(
						(row, i) =>
							`<button type="button" class="menu-item${i === this.trayIndex ? " is-hover" : ""}" role="option" aria-selected="${i === this.trayIndex}" data-cmp-action="tray:${i}"><i data-icon="${row.icon}" data-size="16" data-stroke="2"></i><span class="menu-text">${esc(row.label)} <span class="menu-token">${esc(row.token)}</span></span><span class="menu-hint">${esc(row.desc)}</span></button>`,
					)
					.join("");
				window.kitIcons(tray);
			}
			tray.hidden = false;
		}

		closeTray() {
			this.trayRows = null;
			if (this.parts && this.parts.tray) this.parts.tray.hidden = true;
		}

		runTray(index) {
			const row = this.trayRows && this.trayRows[index];
			if (!row) return;
			this.closeTray();
			this.setText("");
			if (row.skill) return this.setSkill(row.skill);
			log("Command " + row.token);
			if (row.run === "model") this.openGuide();
			else if (row.run === "style") this.openPicker("style");
			else if (row.run === "skills") this.openPicker("skills");
			else if (row.run === "thinking") this.toggleThinking();
			else if (row.run === "attach") this.attachFile();
			else if (row.run === "library") this.openLibrary();
			this.parts.input.focus({ preventScroll: true });
		}

		/* A menu, sheet or dialog opened from code. The anchor is the + pill. */
		openPicker(kind) {
			setTimeout(() => window.kitOpen(this.prefix + "-" + kind, this.parts.tools), 0);
		}

		openGuide() {
			setTimeout(() => window.kitOpen(this.prefix + "-guide", this.parts.model), 0);
		}

		openLibrary() {
			setTimeout(() => window.kitOpen(this.prefix + "-library", this.parts.tools), 0);
		}

		/* ---------------------------------------------------------------- attachments, skills, Atlas */
		attachFile() {
			if (this.phone) {
				// on a phone Attach is today's sheet of four choices
				setTimeout(() => window.kitOpen(this.prefix + "-attach", this.parts.tools), 0);
				return;
			}
			this.addAttachment({ ...DEMO.attachSamples[this.attachIndex++ % DEMO.attachSamples.length] });
		}

		addAttachment(item) {
			const attachment = { id: "att-" + ++uid, ...item, busy: true };
			this.state.attachments.push(attachment);
			log("Attached " + attachment.name);
			this.sync();
			// the file is "read" for a moment: Send waits, the chip shows a spinner
			this.later(() => {
				attachment.busy = false;
				this.sync();
				// a send that was waiting for the file goes now
				if (this.state.sendWhenReady && !this.state.attachments.some((a) => a.busy)) {
					this.state.sendWhenReady = false;
					this.submit();
				}
			}, 1100);
		}

		addFile(file) {
			const isPicture = file.type.indexOf("image/") === 0;
			this.addAttachment({
				name: file.name || "pasted-picture.png",
				icon: isPicture ? "image" : "file",
				meta: Math.max(1, Math.round(file.size / 1024)) + " KB",
				thumb: isPicture ? URL.createObjectURL(file) : null,
			});
		}

		onPaste(event) {
			const files = event.clipboardData && event.clipboardData.files;
			if (!files || !files.length) return;
			event.preventDefault();
			Array.from(files).forEach((file) => this.addFile(file));
		}

		onDrop(event) {
			const files = event.dataTransfer && event.dataTransfer.files;
			if (!files) return;
			Array.from(files).forEach((file) => this.addFile(file));
		}

		setSkill(id) {
			this.state.skill = id;
			log("Skill " + skillById(id).name);
			this.sync();
			this.parts.input.focus({ preventScroll: true });
		}

		toggleThinking() {
			this.state.thinking = !this.state.thinking;
			log("Thinking " + (this.state.thinking ? "on" : "off"));
			this.sync();
		}

		/* ---------------------------------------------------------------- every click that carries data-cmp-action */
		/* Returns true when the click is fully handled here, so the kit must not read it again. */
		act(action, el) {
			const st = this.state;
			const [name, arg] = action.split(":");
			switch (name) {
				case "send":
					this.submit();
					return true;
				case "stop":
					this.stop();
					return true;
				case "queue":
					this.queue();
					return true;
				case "thinking":
					this.toggleThinking();
					return true;
				case "attach":
					this.attachFile();
					return false;
				case "attach-pick": {
					const sample = DEMO.attachSamples[this.attachIndex++ % DEMO.attachSamples.length];
					this.addAttachment({ ...sample });
					return false;
				}
				case "library":
					this.openLibrary();
					return false;
				case "library-add": {
					$$(".list-row--pick input:checked", this.app).forEach((box) => {
						const file = DEMO.library.find((f) => f.id === box.value);
						this.addAttachment({ name: file.name, icon: file.icon, meta: "from your Library" });
						box.checked = false;
						box.closest(".list-row--pick").classList.remove("is-selected");
					});
					return false;
				}
				case "skill":
					this.setSkill(arg);
					return false;
				case "atlas":
					st.atlas = arg;
					log("Atlas report: " + arg);
					this.sync();
					return false;
				case "style":
					st.style = arg;
					log("Style: " + styleById(arg).name);
					this.sync();
					return false;
				case "use-model": {
					const model = el.closest(".model-row").getAttribute("data-model");
					st.model = model;
					this.sync();
					window.kitClose(this.prefix + "-guide");
					log("Model: " + model);
					window.kitToast({ text: "Using " + model + " for this chat", type: "info", duration: 3000 });
					return true;
				}
				case "conn":
					if (arg === "master") {
						// off when any account is on, on (every account) when none is
						const wantOn = !this.masterOn();
						readyAccounts().forEach((a) => (st.accounts[a.id] = wantOn));
					} else {
						st.accounts[arg] = !st.accounts[arg];
					}
					log("Connections: " + this.accountsOn().length + " of " + DEMO.accounts.length + " accounts enabled");
					this.sync();
					return true;
				case "manage":
					window.kitToast({ text: { skills: "Opens Settings › Skills", connections: "Opens Settings › Connections" }[arg] });
					return false;
				case "tray":
					this.runTray(Number(arg));
					return true;
				case "remove-skill":
					st.skill = null;
					this.sync();
					return true;
				case "remove-atlas":
					st.atlas = "off";
					this.sync();
					return true;
				case "remove-att":
					st.attachments = st.attachments.filter((a) => a.id !== arg);
					if (!st.attachments.some((a) => a.busy)) st.sendWhenReady = false; // nothing left to wait for
					this.sync();
					return true;
				case "queue-delete":
					st.queued = null;
					log("Queued follow-up deleted");
					this.sync();
					return true;
				case "queue-edit":
					this.restoreQueued();
					log("Queued follow-up back in the field");
					this.sync();
					this.parts.input.focus({ preventScroll: true });
					return true;
				case "edit-msg":
					this.startEdit(el.closest(".msg"));
					return true;
				case "cancel-edit":
					this.cancelEdit();
					return true;
				case "incognito-arm":
					setIncognito(true);
					return true;
				case "new-chat":
					setIncognito(false);
					window.kitToast({ text: "New chat. This one will be remembered.", type: "success" });
					return false;
				default:
					return false;
			}
		}

		/* ---------------------------------------------------------------- the pretend chat */
		later(fn, ms) {
			const id = setTimeout(fn, ms);
			this.streamTimers.push(id);
			return id;
		}

		clearStream() {
			this.streamTimers.forEach(clearTimeout);
			this.streamTimers = [];
		}

		buildThread(parts) {
			this.threadInner = $("[data-slot=thread-inner]", this.app);
			if (!this.threadInner) return;
			this.threadInner.innerHTML = "";
			parts.forEach((part) =>
				DEMO.thread[part].forEach((m) => (m.who === "you" ? this.addUserMessage(m.text, m.id, m.time) : this.addAssistantMessage(m.html))),
			);
			this.scrollThread();
		}

		addUserMessage(text, id, time) {
			const msg = document.createElement("div");
			msg.className = "msg msg--user";
			msg.setAttribute("data-id", id || "u" + ++uid);
			msg.innerHTML = `<div class="msg-user">${esc(text).replace(/\n/g, "<br>")}</div><div class="msg-actions"><span class="msg-time">${time || clock()}</span><button type="button" class="btn-icon-bare" data-cmp-action="edit-msg" aria-label="Edit message">${ico("pencil", 16, 2)}</button><button type="button" class="btn-icon-bare" aria-label="Copy">${ico("copy", 16, 2)}</button></div>`;
			this.threadInner.appendChild(msg);
			this.scrollThread();
			return msg;
		}

		addAssistantMessage(html) {
			const msg = document.createElement("div");
			msg.className = "msg";
			msg.innerHTML = `<div class="msg-assistant">${html}</div>`;
			this.threadInner.appendChild(msg);
			this.scrollThread();
			return msg;
		}

		scrollThread() {
			const thread = this.threadInner && this.threadInner.parentElement;
			if (thread) thread.scrollTop = thread.scrollHeight;
		}

		/* Send what the field holds. While a reply streams, Enter sends the follow-up. */
		submit() {
			const st = this.state;
			if (this.isPlace) return this.startFromPlace();
			if (st.streaming) return this.queue();
			if (!this.canSend()) {
				// words typed while a file is still being read: the message waits for the file (today's "send queued behind processing")
				if (st.text.trim() && !st.editing && st.attachments.some((a) => a.busy)) {
					st.sendWhenReady = true;
					this.syncSend();
				}
				return;
			}
			if (st.editing) return this.submitEdit();
			const text = st.text.trim();
			this.addUserMessage(text);
			log("Send: " + text);
			st.text = "";
			st.attachments = [];
			st.skill = null;
			st.atlas = "off";
			store.set("cmp-draft-" + (this.phone ? "phone" : "desktop"), "");
			this.closeTray();
			this.startReply();
		}

		/* Home and a project page: Send starts a new chat, which this mock does not open. */
		startFromPlace() {
			if (!this.canSend()) return;
			const where = shared.place === "project" ? "in " + DEMO.project.name : "";
			window.kitToast({ text: ("Starts a new chat " + where).trim() + ".", type: "success" });
			log("Send from " + shared.place + ": " + this.state.text.trim());
			this.state.text = "";
			this.state.attachments = [];
			this.state.skill = null;
			this.sync();
		}

		startReply(opts) {
			const st = this.state;
			const slow = Boolean(opts && opts.slow);
			st.streaming = true;
			const msg = this.addAssistantMessage('<span class="dots" role="status" aria-label="Alfy is replying"><span></span><span></span><span></span></span>');
			msg.classList.add("msg--tight"); // a status line sits close to the words
			const body = $(".msg-assistant", msg);
			this.reply = { msg, body };
			this.sync();
			const words = DEMO.replies[this.replyIndex++ % DEMO.replies.length].split(" ");
			const thought = st.thinking;
			let shown = 0;
			const step = () => {
				if (shown === 0) {
					if (thought) msg.insertAdjacentHTML("afterbegin", '<div class="msg-meta">Thought for 2s</div>');
					body.innerHTML = '<p class="cmp-caret"></p>';
					this.reply.paragraph = $("p.cmp-caret", body);
				}
				if (shown < words.length) {
					shown += 1;
					this.reply.paragraph.textContent = words.slice(0, shown).join(" ");
					this.reply.started = true;
					this.scrollThread();
					this.later(step, slow ? 170 : 65);
				} else {
					this.finishReply();
				}
			};
			this.later(step, thought ? 1800 : 700);
		}

		/* The reply ended by itself: a follow-up that waited goes out now, as a new turn. */
		finishReply() {
			const st = this.state;
			if (this.reply && this.reply.paragraph) this.reply.paragraph.classList.remove("cmp-caret");
			this.reply = null;
			st.streaming = false;
			this.sync();
			if (st.queued) this.later(() => this.sendQueued(), 500);
		}

		/* Stop ends the reply. A follow-up that waited does not go out: it comes back to the field. */
		stop() {
			const st = this.state;
			this.clearStream();
			if (this.reply) {
				// words that arrived stay; the line under them (or alone, before any word) says what happened
				if (this.reply.started) {
					this.reply.paragraph.classList.remove("cmp-caret");
				} else {
					this.reply.body.remove();
				}
				this.reply.msg.insertAdjacentHTML("beforeend", '<div class="msg-meta">You stopped the reply.</div>');
			}
			this.reply = null;
			st.streaming = false;
			log("Stop: the reply was stopped");
			if (st.queued) {
				this.restoreQueued();
				log("Queued follow-up back in the field");
			}
			this.sync();
		}

		/* Send follow-up: the typed message (with its files and skill) leaves the field and waits above it. */
		queue() {
			const st = this.state;
			if (!this.canQueue()) return;
			st.queued = { text: st.text.trim(), attachments: st.attachments, skill: st.skill, atlas: st.atlas };
			log("Queued: " + st.queued.text);
			st.text = "";
			st.attachments = [];
			st.skill = null;
			st.atlas = "off";
			store.set("cmp-draft-" + (this.phone ? "phone" : "desktop"), "");
			this.closeTray();
			this.sync();
		}

		/* What comes back joins what the field holds: the held words, a blank line, then the restored ones. */
		restoreQueued() {
			const st = this.state;
			const queued = st.queued;
			if (!queued) return;
			st.queued = null;
			st.text = st.text.trim() ? st.text.replace(/\s+$/, "") + "\n\n" + queued.text : queued.text;
			st.attachments = st.attachments.concat(queued.attachments);
			st.skill = st.skill || queued.skill;
			if (st.atlas === "off") st.atlas = queued.atlas;
		}

		sendQueued() {
			const st = this.state;
			if (!st.queued || st.streaming) return;
			const text = st.queued.text;
			st.queued = null;
			this.addUserMessage(text);
			log("Queued follow-up sent: " + text);
			this.startReply();
		}

		/* ---------------------------------------------------------------- editing a sent message (the 11-02 rule) */
		startEdit(msgEl) {
			const st = this.state;
			if (!msgEl || st.streaming || st.editing) return;
			const bubble = $(".msg-user", msgEl);
			// the assistant messages after this one, minus its own reply, will be deleted
			let replies = 0;
			for (let n = msgEl.nextElementSibling; n; n = n.nextElementSibling) if (!n.classList.contains("msg--user")) replies += 1;
			st.editing = { msgEl, later: Math.max(0, replies - 1) };
			st.aside = st.text; // the draft waits and comes back
			st.text = bubble.innerText.trim();
			bubble.classList.add("cmp-faded");
			$(".msg-actions", msgEl).hidden = true;
			log("Editing a sent message");
			this.sync();
			const input = this.parts.input;
			input.focus({ preventScroll: true });
			input.setSelectionRange(input.value.length, input.value.length);
		}

		endEdit() {
			const st = this.state;
			const msgEl = st.editing.msgEl;
			$(".msg-user", msgEl).classList.remove("cmp-faded");
			$(".msg-actions", msgEl).hidden = false;
			st.editing = null;
			st.text = st.aside;
			st.aside = "";
		}

		cancelEdit() {
			if (!this.state.editing) return;
			this.endEdit();
			log("Edit cancelled");
			this.sync();
		}

		submitEdit() {
			const st = this.state;
			const msgEl = st.editing.msgEl;
			const text = st.text.trim();
			// everything after the edited message goes, then it is sent again
			while (msgEl.nextElementSibling) msgEl.nextElementSibling.remove();
			$(".msg-user", msgEl).innerHTML = esc(text).replace(/\n/g, "<br>");
			this.endEdit();
			log("Edit sent: " + text);
			this.startReply();
		}

		/* ---------------------------------------------------------------- the phone's keyboard */
		setKeyboard(on) {
			if (!this.phone || this.isPlace) return;
			this.app.setAttribute("data-kb", on ? "on" : "off");
			const slot = $("[data-slot=keyboard]", this.app);
			if (on && !slot.children.length) slot.innerHTML = keyboardHtml();
			if (on) this.parts.input.focus({ preventScroll: true });
			setTimeout(() => {
				this.autosize();
				this.scrollThread();
			}, 30);
		}

		/* ---------------------------------------------------------------- presets (the states) */
		applyPreset(name) {
			const preset = DEMO.presets[name] || {};
			this.clearStream();
			this.closeTray();
			if (this.state.editing) this.endEdit();
			this.resetState();
			this.attachIndex = 0;
			this.reply = null;
			this.buildThread(preset.thread === "long" ? ["base", "long"] : ["base"]);
			const st = this.state;
			if (preset.text) st.text = preset.text;
			if (preset.skill) st.skill = preset.skill;
			if (preset.attachments) st.attachments = preset.attachments.map((a) => ({ id: "att-" + ++uid, ...a, busy: false }));
			if (preset.queued) st.queued = { text: preset.queued, attachments: [], skill: null, atlas: "off" };
			if (!this.parts) this.mount();
			this.setKeyboard(Boolean(preset.keyboard));
			this.sync();
			if (preset.user) {
				this.addUserMessage(preset.user);
				this.startReply({ slow: true });
			}
			if (name === "editing") this.startEdit($(`[data-id="${preset.editId}"]`, this.app));
		}

		/* ---------------------------------------------------------------- Home and project pages */
		renderPlace() {
			const slot = $("[data-slot=place]", this.app);
			if (!slot) return;
			slot.innerHTML = placeHtml(shared.place, this.phone);
			window.kitIcons(slot);
			this.closeTray();
			this.mount();
		}
	}

	/* ------------------------------------------------------------------ pages around the composer */
	function listRows(rows) {
		return rows
			.map(
				(r) =>
					`<div class="list-row"><button type="button" class="list-main"><span class="list-text"><span class="list-title">${esc(r.title)}</span><span class="list-meta">${esc(r.when)}</span></span></button><div class="list-trail"><span class="small muted">${r.count}</span></div></div>`,
			)
			.join("");
	}

	function placeHtml(kind, phone) {
		if (kind === "project") {
			const p = DEMO.project;
			return `<div class="home-column">
				<div class="cmp-place-head"><h1 class="page-title">${esc(p.name)}</h1><span class="cmp-spark">${esc(p.meta)}</span></div>
				<div class="composer-dock composer-dock--inline" data-slot="host"></div>
				<div class="cmp-project-actions"><button type="button" class="btn-ghost btn-sm">${ico("pencil", 14, 2)}Instructions</button><button type="button" class="btn-ghost btn-sm">${ico("paperclip", 14, 2)}2 files</button></div>
				<div class="cmp-below"><div class="section-head"><span class="section-title">1 chat in this project</span></div><div class="list">${listRows(p.chats)}</div></div>
			</div>`;
		}
		const h = DEMO.home;
		const cards = h.projects
			.map((c) => `<div class="card"><div class="cmp-pcard-name">${esc(c.name)}</div><div class="cmp-pcard-meta">${esc(c.meta)}</div></div>`)
			.join("");
		const incognito = phone ? "" : `<button type="button" class="btn-icon cmp-incog-arm" data-cmp-action="incognito-arm" aria-label="Start an incognito chat">${ico("venetian-mask", 20, 1.8)}</button>`;
		return `${incognito}<div class="home-column">
			<div class="home-band"><h1 class="greeting"><span class="greeting-full">${esc(h.greeting)}</span><span class="greeting-plain">${esc(h.greetingShort)}</span></h1><span class="cmp-spark">11 messages this week</span></div>
			<div class="composer-dock composer-dock--inline" data-slot="host"></div>
			<div class="cmp-below">
				<div class="section-head"><span class="section-title">Projects</span></div>
				<div class="cmp-pcards">${cards}</div>
				<div class="section-head"><span class="section-title">Recent</span></div>
				<div class="list">${listRows(h.recent)}</div>
			</div>
		</div>`;
	}

	/* A drawn keyboard: just enough to see how much screen is left. */
	function keyboardHtml() {
		const row = (letters) => `<div class="cmp-keys">${letters.split("").map(() => '<span class="cmp-key"></span>').join("")}</div>`;
		return (
			'<div class="cmp-suggest"><span>I</span><span>The</span><span>I\'m</span></div>' +
			row("qwertyuiop") +
			row("asdfghjkl") +
			'<div class="cmp-keys"><span class="cmp-key cmp-key--wide"></span>' +
			"zxcvbnm".split("").map(() => '<span class="cmp-key"></span>').join("") +
			'<span class="cmp-key cmp-key--wide"></span></div>' +
			'<div class="cmp-keys"><span class="cmp-key cmp-key--wide"></span><span class="cmp-key cmp-key--space"></span><span class="cmp-key cmp-key--action"></span></div>'
		);
	}

	/* ------------------------------------------------------------------ page-level state */
	function setIncognito(on) {
		shared.incognito = on;
		$$("[data-cmp-incognito]").forEach((box) => (box.checked = on));
		instances.forEach((i) => i.sync());
		log(on ? "Incognito on" : "Incognito off");
	}

	function setPlace(value) {
		shared.place = value;
		$$("[data-cmp-page-switch] .seg-option").forEach((o) => o.setAttribute("aria-pressed", String(o.getAttribute("data-value") === value)));
		instances.filter((i) => i.isPlace).forEach((i) => i.renderPlace());
	}

	function setRing(value) {
		shared.ring = Number(value);
		$$("[data-cmp-ring-switch] .seg-option").forEach((o) => o.setAttribute("aria-pressed", String(o.getAttribute("data-value") === String(value))));
		instances.forEach((i) => i.syncRing());
	}

	/* ------------------------------------------------------------------ start */
	function init() {
		$$("[data-cmp-app]").forEach((app) => {
			const composer = new Composer(app);
			app.__composer = composer;
			instances.push(composer);
		});
		instances.forEach((i) => {
			if (i.isPlace) return i.renderPlace();
			i.applyPreset("empty");
			const draft = store.get("cmp-draft-" + (i.phone ? "phone" : "desktop"));
			if (draft) {
				i.state.text = draft;
				i.sync();
				log("Draft restored after a reload");
			}
		});

		// the kit's own clicks (menus, chips, segmented options) have run or will run; ours come first
		document.addEventListener(
			"click",
			(event) => {
				const el = event.target.closest("[data-cmp-action]");
				if (!el || el.disabled) return;
				const app = el.closest("[data-cmp-app]");
				const composer = app && app.__composer;
				if (!composer) return;
				if (composer.act(el.getAttribute("data-cmp-action"), el)) event.stopPropagation();
			},
			true,
		);
		// a click outside the tray and the field closes the tray
		document.addEventListener("pointerdown", (event) => {
			instances.forEach((i) => {
				if (i.trayRows && !event.target.closest(".menu--tray, .cmp-input")) i.closeTray();
			});
		});
		document.addEventListener("kit:change", (event) => {
			const el = event.target;
			if (el.closest("[data-cmp-page-switch]") && event.detail && event.detail.value) setPlace(event.detail.value);
			else if (el.closest("[data-cmp-ring-switch]") && event.detail && event.detail.value) setRing(event.detail.value);
			else if (el.matches("[data-preset]")) instances.filter((i) => !i.isPlace).forEach((i) => i.applyPreset(el.getAttribute("data-preset")));
		});
		document.addEventListener("change", (event) => {
			if (event.target.matches("[data-cmp-incognito]")) setIncognito(event.target.checked);
			// a ticked Library row is filled (the kit's list-row--pick)
			if (event.target.matches(".list-row--pick .checkbox")) event.target.closest(".list-row--pick").classList.toggle("is-selected", event.target.checked);
			if (event.target.matches("[data-cmp-send-enter]")) shared.sendWithEnter = event.target.checked;
			if (event.target.matches("[data-cmp-update-wait]")) {
				shared.updateWait = event.target.checked;
				instances.forEach((i) => i.syncSend());
				log(shared.updateWait ? "An update is running" : "The update is over");
			}
		});
		// the harness switched device or language: frames that were hidden measure again
		window.addEventListener("kit:state", () =>
			setTimeout(() => {
				instances.forEach((i) => {
					i.autosize();
					i.scrollThread();
				});
			}, 60),
		);
	}

	if (document.documentElement.classList.contains("kit-ready")) init();
	else window.addEventListener("kit:ready", init, { once: true });
})();
