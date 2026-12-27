/* Administration > System > Memory (topic "memory", and the Memory pane of the topic "admin").

   This pane is in the app since 2026-12-27 and drawn after it: src/routes/(app)/settings/_components/system/memory-health/.
   Every word is the app's own English word (src/lib/i18n/settings.ts, admin.memoryHealth.*): change it there first.
   The accounts are the made-up people of prefs-data.js. The clock stands still, so the page always reads the same.

   One situation is shared by every frame (the State switch of the topic picks it); the actions change it as the app would.
   prefs.js asks for the pane, the layers and render(root), and passes clicks on [data-mem] to act(). */
window.PREFS_MEMORY = (function () {
	"use strict";
	const USERS = window.PREFS_DATA.USERS;
	const NOW = Date.UTC(2026, 11, 27, 14, 46);
	const MIN = 1, HOUR = 60, DAY = 24 * 60; // ages are minutes before NOW

	const $ = (s, r) => (r || document).querySelector(s);
	const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
	const ic = (name, size = 16, stroke = 2, cls = "") => `<i data-icon="${name}" data-size="${size}" data-stroke="${stroke}"${cls ? ` class="${cls}"` : ""}></i>`;
	const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;

	/* ---------------------------------------------------------------- the app's words */
	// in the order of the list, worst first; `attention` counts in the index, in the band and in the first tile
	const STATES = {
		needs: { label: "Needs a look", icon: "triangle-alert", tone: "danger", attention: true, explain: "This does not put itself right." },
		stuck: { label: "Stuck", icon: "hourglass", tone: "warning", attention: true, explain: "Something takes much longer than it should." },
		failed: { label: "Something failed", icon: "triangle-alert", tone: "warning", attention: true, explain: "Something could not be learned, changed or deleted. The list below says what." },
		leftOut: { label: "A message was left out", icon: "ban", tone: "neutral", explain: "A message could not be learned, so it was left out and the others went on. Nothing waits behind it." },
		repairing: { label: "Being repaired", icon: "wrench", tone: "neutral", explain: "Something did not work. The app tries it again by itself, and leaves a message out if it keeps failing, so the others can go on. There is nothing for you to do." },
		paused: { label: "Paused", icon: "circle-pause", tone: "neutral", explain: "An administrator paused this account. New messages and repairs wait until you resume it. What Alfy already remembers stays in use." },
		waiting: { label: "Waiting", icon: "clock", tone: "neutral", explain: "Messages are waiting their turn. The accounts take turns." },
		off: { label: "Memory is off", icon: "power", tone: "neutral", explain: "This person switched Memory off, so nothing is learned. Deletions still go through. Only they can switch it on again." },
		elsewhere: { label: "Not on Hindsight", icon: "cloud-off", tone: "neutral", explain: "This account does not use Hindsight, so nothing is learned there." },
		healthy: { label: "Up to date", icon: "circle-check", tone: "success", explain: "Nothing is waiting and nothing has failed." },
	};
	// why, where a state has more than one cause: said instead of the state's own words. `attention` where the state alone asks for none
	const REASONS = {
		hindsightAway: { text: "Hindsight has finished nothing for hours, so this person's messages are not learned. Usually Hindsight or its model is not working, and sometimes it is one message it cannot take. The app keeps trying and leaves nothing out for good because of it. Check Hindsight and its model first." },
		repeatedSetAsides: { text: "Three messages were left out within a day, so the app stopped repairing by itself. The cause is probably bigger than a single message." },
		bankClosed: { text: "A change or a deletion touched more of this person's Memory than the app can redo safely, so it closed that part. Alfy neither uses it nor adds to it. Nothing on this page can open it again." },
		moveUnfinished: { text: "This account's move to Hindsight was begun and never finished, so Alfy learns nothing new about this person. It does not go on by itself, and nothing on this page can finish it." },
		deletionWaiting: { text: "Something this person deleted has been waiting for hours to be taken out of Hindsight." },
		pausedTooLong: { attention: true, text: "This account is paused, and something has been waiting because of that for more than a day. Press Resume if the pause is no longer needed." },
		manySetAside: { attention: true, text: "Several of this person's messages could not be learned, so they were left out. Try them again. If they are left out once more, the cause is probably bigger than a single message." },
	};
	const needsLook = (a) => !!(STATES[a.state].attention || (a.reason && REASONS[a.reason].attention));
	const HINDSIGHT = {
		ok: { label: "Working", icon: "circle-check", tone: "success" },
		unreachable: { label: "Cannot be reached", icon: "unplug", tone: "danger" },
	};
	// asked first: Repair, Clear and Pause. What changes, then what does not
	const ACTIONS = {
		retry: { label: "Try again", text: (c) => `Tries ${n(c, "failed item", "failed items")} again.`, done: (c, later) => [
			`${n(c, "item", "items")} will be tried again. This can take a while.`,
			// how a retry goes: only one sent message of an account may be on its way at a time. No error
			later && later.follow ? `${later.follow} more ${later.follow === 1 ? "follows by itself after that" : "follow by themselves, one after the other"}.` : "",
			later && later.again ? `To try ${later.again} more as well, press Try again once more when the others are done.` : "",
		].filter(Boolean).join(" ") },
		repair: {
			label: "Repair…", text: (c) => `Leaves out ${n(c, "message", "messages")} that failed, so the others can go on.`,
			done: (c) => `The repair of ${n(c, "message", "messages")} has been asked for. It runs by itself.`,
			title: (who) => `Repair ${who}'s Memory?`,
			change: (c) => `What Hindsight kept from ${n(c, "failed message", "failed messages")} is taken out again. The messages waiting behind can then go on.`,
			keep: "The chats themselves stay as they are, and so does what Alfy learned from other messages. You can try the messages left out again later.",
			button: "Repair", danger: true,
		},
		clear: {
			label: "Clear…", text: (c) => `Removes ${n(c, "waiting message", "waiting messages")} deleted in the meantime.`,
			done: (c) => `${n(c, "message was", "messages were")} cleared away.`,
			title: () => "Clear what is left of deleted messages?",
			change: (c) => `${n(c, "deleted message", "deleted messages")} will no longer wait to be learned. Nothing of this ever reached Hindsight.`,
			keep: "Existing chats, memories and deletions under way are not touched.",
			button: "Clear", danger: true,
		},
		resume: { label: "Resume", text: () => "Learning goes on with what has been waiting.", done: () => "Resumed. The waiting messages take their turn." },
		pause: {
			label: "Pause…", text: () => "Stops learning for this account until you resume it.",
			done: () => "Paused. Nothing new is learned until you resume.",
			title: (who) => `Pause ${who}'s Memory?`,
			change: () => "Alfy stops learning from this person's messages until you resume. New messages wait. What is already running finishes.",
			keep: "The person's own Memory switch does not change, and Alfy still uses what it already remembers. Deletions still start, but one may have to wait behind a change that is on hold or a message already sent to Hindsight.",
			button: "Pause",
		},
	};

	/* ---------------------------------------------------------------- the situations */
	const quiet = () => ({
		admin: { state: "healthy", last: 2 * MIN },
		anna: { state: "healthy", last: 10 * MIN },
		bence: { state: "off", since: 9 * DAY },
		dora: { state: "healthy", last: 4 * HOUR },
		eszter: { state: "healthy", last: 7 * HOUR },
		gabor: { state: "healthy", last: 2 * DAY },
		lili: { state: "healthy", last: 5 * DAY },
		marton: { state: "healthy", last: 3 * DAY },
	});
	const SITUATIONS = {
		fine: () => ({ on: true, hindsight: "ok", accounts: quiet() }),
		blocked: () => {
			const accounts = quiet();
			accounts.gabor = { state: "paused", since: 5 * HOUR, pausedAt: 5 * HOUR, last: 2 * DAY };
			accounts.dora = {
				state: "needs", reason: "repeatedSetAsides", since: 3 * HOUR, last: 5 * HOUR, waiting: 35, oldest: 110 * MIN,
				retry: 3, repair: 1, clear: 2, made: 2 * HOUR,
				problems: [
					{ title: "Hindsight did not finish in time", what: "1 message", count: 1, status: "failed", since: 1 * HOUR, code: "native_operation_timeout", ids: ["job-0d41"] },
					{ title: "Waiting behind something else that failed", what: "2 messages", count: 2, status: "failed", since: 50 * MIN, behind: true, code: "memory_bank_unpublished_facts", ids: ["job-0d44", "job-0d45"] },
				],
			};
			// four sent messages of one account failed a moment ago: one at a time, by itself
			accounts.eszter = {
				state: "repairing", since: 4 * MIN, last: 20 * MIN, repairing: 4, made: 30 * MIN, retry: 1, repair: 1, later: { follow: 2, again: 1 },
				problems: [{ title: "This could not be learned", what: "4 messages", count: 4, status: "being tried again", since: 30 * MIN, code: "memory_candidate_unaccepted", ids: ["job-0d47", "job-0d48", "job-0d49", "job-0d4a"] }],
			};
			return { on: true, hindsight: "ok", accounts };
		},
		// nothing is wrong, but it is no success either: two people have Memory on and learn nothing
		paused: () => {
			const accounts = quiet();
			accounts.gabor = { state: "paused", since: 5 * HOUR, pausedAt: 5 * HOUR, last: 2 * DAY, waiting: 2, oldest: 4 * HOUR };
			accounts.lili = { state: "elsewhere" };
			return { on: true, hindsight: "ok", accounts };
		},
		// one account for each reason that is easy to overlook
		overlooked: () => {
			const accounts = quiet();
			accounts.lili = { state: "needs", reason: "moveUnfinished", since: 30 * DAY };
			accounts.dora = { state: "needs", reason: "bankClosed", last: 6 * DAY };
			// Hindsight still answers, but its model does nothing: its own tile says "Working"
			accounts.marton = {
				state: "needs", reason: "hindsightAway", since: 3 * HOUR, last: 5 * HOUR, waiting: 1, oldest: 2 * HOUR, repairing: 1, made: 4 * HOUR, retry: 1,
				problems: [{ title: "Hindsight did not finish in time", what: "1 message", count: 1, status: "being tried again", since: 3 * HOUR, code: "native_operation_timeout", ids: ["job-0d61"] }],
			};
			accounts.anna = { state: "stuck", reason: "deletionWaiting", since: 3 * HOUR, last: 10 * MIN, waiting: 1, oldest: 3 * HOUR };
			accounts.eszter = {
				state: "leftOut", reason: "manySetAside", since: 20 * DAY, last: 7 * HOUR, leftOut: 3, retry: 3, made: 20 * DAY,
				problems: [{ title: "This could not be learned", what: "3 messages", count: 3, status: "left out", since: 20 * DAY, code: "memory_candidate_unaccepted", ids: ["job-0c11", "job-0c52", "job-0ca7"] }],
			};
			accounts.gabor = { state: "paused", reason: "pausedTooLong", since: 3 * DAY, pausedAt: 3 * DAY, last: 3 * DAY, waiting: 13, oldest: 3 * DAY };
			return { on: true, hindsight: "ok", accounts };
		},
		off: () => {
			const accounts = quiet();
			accounts.anna = { state: "waiting", since: 2 * DAY, last: 2 * DAY, waiting: 6, oldest: 2 * DAY };
			accounts.dora = { state: "waiting", since: 1 * DAY, last: 2 * DAY, waiting: 3, oldest: 1 * DAY };
			accounts.eszter = { state: "waiting", since: 6 * HOUR, last: 2 * DAY, waiting: 3, oldest: 6 * HOUR };
			accounts.admin.last = 2 * DAY;
			return { on: false, hindsight: "ok", looked: 2 * DAY, accounts };
		},
		unreachable: () => {
			const accounts = quiet();
			accounts.anna = {
				state: "waiting", since: 25 * MIN, last: 40 * MIN, waiting: 4, oldest: 25 * MIN,
				problems: [{ title: "Hindsight or the local model could not be reached", what: "1 message", count: 1, status: "being tried again", since: 25 * MIN, nextTry: -5, code: "native_unavailable", ids: ["job-0d52"] }],
			};
			accounts.dora = { state: "waiting", since: 12 * MIN, last: 4 * HOUR, waiting: 2, oldest: 12 * MIN };
			return { on: true, hindsight: "unreachable", accounts };
		},
	};
	let S = SITUATIONS.blocked();
	let checked = "2:46 PM";

	const nameOf = (id) => USERS.find((u) => u.id === id) || { name: id, email: "" };
	const accounts = () => {
		const order = Object.keys(STATES);
		return USERS.filter((u) => S.accounts[u.id]).map((u) => ({ id: u.id, name: u.name, email: u.email, ...S.accounts[u.id] })).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
	};
	const sum = (key) => accounts().reduce((all, a) => all + (a[key] || 0), 0);
	const attention = () => accounts().filter(needsLook).length;
	const failedOf = (a) => (a.problems || []).filter((p) => p.status === "failed").reduce((all, p) => all + p.count, 0);

	/* ---------------------------------------------------------------- times */
	const length = (min) => (min < 1 ? "Under 1 min" : min < HOUR ? `${min} min` : min < DAY ? `${Math.floor(min / HOUR)} h` : n(Math.floor(min / DAY), "day", "days"));
	const ago = (min) => (min < 1 ? "just now" : `${length(min)} ago`);
	const lasting = (min) => (min < 1 ? "just now" : `for ${length(min)}`);
	const moment = (min) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(NOW - min * 60000));

	/* ---------------------------------------------------------------- the one sentence at the top: what stops everybody comes first */
	function headline() {
		if (!S.on) return { tone: "warning", icon: "power", everybody: true, setting: true, title: "Memory is not learning: it is switched off", text: "The setting “Hindsight background processing” is off. New messages wait, and so do deletions. They go on once it is switched on again." };
		if (S.hindsight === "unreachable") return { tone: "warning", icon: "unplug", everybody: true, title: "Memory is not learning: Hindsight cannot be reached", text: "Hindsight is the service that keeps people's memories. Check that it is running. New messages wait until then." };
		const need = attention();
		if (need) return { tone: "warning", icon: "triangle-alert", title: `${n(need, "account needs", "accounts need")} attention`, text: "Open an account below to see what is wrong and what you can do." };
		// somebody with Memory on goes without learning: named, never a success
		const paused = accounts().filter((a) => a.pausedAt !== undefined && a.state !== "off").length;
		if (paused) return { tone: "accent", icon: "circle-pause", title: `${n(paused, "account is", "accounts are")} paused`, text: `Alfy learns nothing new there until you open ${paused === 1 ? "the account" : "each account"} below and press Resume.` };
		const elsewhere = accounts().filter((a) => a.state === "elsewhere").length;
		if (elsewhere) return { tone: "accent", icon: "cloud-off", title: `${n(elsewhere, "account does", "accounts do")} not use Hindsight`, text: "Nothing is learned there, although Memory is on. The other accounts need nothing from you." };
		if (accounts().some((a) => a.state === "repairing")) return { tone: "success", icon: "circle-check", title: "Memory is working", text: "Something did not work, and the app is putting it right by itself. There is nothing for you to do." };
		const failed = sum("repairing") + accounts().reduce((all, a) => all + failedOf(a), 0);
		if (failed) return { tone: "success", icon: "circle-check", title: "Memory is working", text: "Some things could not be learned yet, but nothing needs your help." };
		if (sum("waiting")) return { tone: "success", icon: "circle-check", title: "Memory is working", text: "Some messages are waiting to be learned. That is normal." };
		return { tone: "success", icon: "circle-check", title: "Everybody's Memory is all right", text: "Nothing is waiting and nothing has failed." };
	}

	/* ---------------------------------------------------------------- the pane */
	const status = (w) => `<span class="pill pill--${w.tone}">${ic(w.icon, 12, 2)}${w.label}</span>`;
	const tile = (num, label, note = "") => `<div class="stat stat--tile"><span class="stat-num">${num}</span><span class="stat-label">${label}</span>${note ? `<span class="stat-note">${note}</span>` : ""}</div>`;
	const initials = (name) => name.split(/\s+/).map((w) => w.charAt(0)).join("").slice(0, 2).toUpperCase();
	const row = (a) => `<div class="list-row list-row--compact list-row--wrap"><button type="button" class="list-main" aria-haspopup="dialog" data-mem="open" data-user="${a.id}"><span class="avatar avatar--md" aria-hidden="true">${initials(a.name)}</span><span class="list-text"><span class="list-title">${a.name}</span><span class="list-meta"><span class="pf-mem-meta">${status(STATES[a.state])}${a.since !== undefined && a.state !== "healthy" ? `<span>${lasting(a.since)}</span>` : ""}<span>${a.last === undefined ? "Nothing learned yet" : `Last learned: ${ago(a.last)}`}</span></span></span></span>${ic("chevron-right", 16, 2, "icon--muted")}</button></div>`;
	const group = (title, rows) => `<div class="pf-mem-group">${title ? `<div class="section-head"><h4 class="section-title">${title}</h4><span class="section-count">${rows.length}</span></div>` : ""}<div class="list">${rows.map(row).join("")}</div></div>`;

	function paneHtml() {
		const h = headline(), all = accounts();
		const need = all.filter(needsLook), rest = all.filter((a) => !needsLook(a));
		const oldest = Math.max(-1, ...all.map((a) => (a.oldest === undefined ? -1 : a.oldest)));
		return `<div class="notice notice--band notice--full notice--${h.tone} pf-mem-band" role="status"><span class="notice-icon">${ic(h.icon, 18, 2)}</span><div class="notice-body"><h3 class="notice-title">${h.title}</h3><p class="notice-text">${h.text}</p></div>${h.setting ? `<button type="button" class="btn-secondary btn-sm" data-mem="setting">Open the setting</button>` : ""}</div>
			<div class="stat-row pf-mem-stats">${tile(need.length, "Need attention")}${tile(sum("waiting"), "Waiting")}${tile(all.reduce((x, a) => x + failedOf(a), 0), "Failed", [sum("leftOut") && `and ${sum("leftOut")} left out`, sum("repairing") && `and ${sum("repairing")} being repaired`].filter(Boolean).join(", "))}${tile(oldest < 0 ? "None" : length(oldest), "Longest wait")}</div>
			<div class="card"><div class="pf-mem-service"><div class="pf-mem-about"><h3 class="card-title">Hindsight</h3><p class="card-desc">The service that keeps people's memories. Checked ${checked}</p></div><div class="row">${status(HINDSIGHT[S.hindsight])}<button type="button" class="btn-secondary btn-sm" data-mem="recheck">${ic("refresh-cw", 12, 2)}<span>Re-check</span></button></div></div></div>
			<div class="card"><h3 class="card-title pf-mem-title">Accounts</h3>${need.length ? group("Need attention", need) : ""}${rest.length ? group(need.length ? "Everyone else" : "", rest) : ""}</div>`;
	}
	function pane(p) {
		return `<section data-section="memory" aria-label="Memory" hidden>
			<div class="pf-mem-search"><div class="search"><i data-icon="search" data-stroke="1.8"></i><input type="search" placeholder="Search system settings" aria-label="Search system settings"><button type="button" class="btn-icon-bare btn-sm search-clear" aria-label="Clear"><i data-icon="x" data-size="14" data-stroke="2"></i></button></div></div>
			<div class="stack" id="${p}-mem" data-mem-pane></div>
		</section>`;
	}

	/* ---------------------------------------------------------------- the account's dialog, and the question before Repair, Clear and Pause */
	function layers(p) {
		return `<div class="layer" id="${p}-mem-account" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
			<div class="dialog dialog--sheet" style="--dialog-w: 608px" role="dialog" aria-modal="true" aria-labelledby="${p}-mem-name" tabindex="-1">
				<button type="button" class="sheet-grabber" aria-label="Close"></button>
				<div class="dialog-main" data-mem-body></div>
				<div class="dialog-footer"><button type="button" class="btn-primary" data-close>Close</button></div>
			</div></div></div>
			<div class="layer" id="${p}-mem-ask" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
			<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}-mem-ask-t" aria-describedby="${p}-mem-ask-d" tabindex="-1">
				<h2 class="dialog-title" id="${p}-mem-ask-t"></h2><div id="${p}-mem-ask-d"><p class="dialog-desc" data-mem-change></p><p class="dialog-desc pf-mem-keep" data-mem-keep></p></div>
				<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" data-mem="yes"></button></div>
			</div></div></div>`;
	}
	const when = (label, min) => `<div><dt>${label}</dt><dd>${moment(min)} <span class="muted">· ${ago(min)}</span></dd></div>`;
	function accountHtml(p, a, result) {
		const h = headline(), problems = a.problems || [], elsewhere = a.state === "elsewhere" || a.reason === "moveUnfinished";
		const looked = S.looked === undefined ? 0 : S.looked;
		const offered = Object.keys(ACTIONS).filter((k) => (k === "pause" ? !elsewhere && a.pausedAt === undefined : k === "resume" ? a.pausedAt !== undefined : a[k] > 0));
		return `<div class="pf-mem-head"><span class="avatar avatar--lg" aria-hidden="true">${initials(a.name)}</span><div class="pf-mem-who"><h2 class="pf-mem-name" id="${p}-mem-name">${a.name}</h2><p class="pf-mem-mono">${a.email}</p>${status(STATES[a.state])}</div></div>
			${result ? `<div class="notice notice--success pf-mem-result" role="status" tabindex="-1" data-mem-result>${ic("check", 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">${result}</p></div></div>` : ""}
			<p class="pf-mem-explain">${a.reason ? REASONS[a.reason].text : STATES[a.state].explain}</p>
			${h.everybody ? `<div class="notice notice--warning">${ic("info", 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">${h.title}</p></div></div>` : ""}
			<dl class="pf-mem-facts">${a.since !== undefined && a.state !== "healthy" ? when("Since", a.since) : ""}${a.last === undefined ? `<div><dt>Last learned</dt><dd>Nothing learned yet</dd></div>` : when("Last learned", a.last)}${a.waiting ? `<div><dt>Waiting</dt><dd>${a.waiting}</dd></div>` : ""}${a.oldest === undefined ? "" : when("Waiting since", a.oldest)}${a.repairing ? `<div><dt>Puts itself right</dt><dd>${a.repairing}</dd></div>` : ""}${elsewhere ? "" : when("Last looked at", looked)}${a.pausedAt === undefined ? "" : when("Paused since", a.pausedAt)}</dl>
			${problems.length ? `<section class="pf-mem-part"><div class="section-head"><h3 class="section-title">Problems</h3><span class="section-count">${problems.reduce((x, q) => x + q.count, 0)}</span></div><ul class="pf-mem-list">${problems.map((q) => `<li><span class="pf-mem-problem">${q.title}</span><span class="pf-mem-small">${q.what} · ${q.status} · ${lasting(q.since)}</span>${q.nextTry === undefined ? "" : `<span class="pf-mem-small">The app tries again by itself: ${moment(q.nextTry)}</span>`}${q.behind && q.status === "failed" ? `<span class="pf-mem-small">It goes on once that is solved.</span>` : ""}</li>`).join("")}</ul></section>` : ""}
			${offered.length ? `<section class="pf-mem-part"><ul class="pf-mem-list">${offered.map((k) => `<li class="pf-mem-action"><span class="pf-mem-small" id="${p}-mem-${k}">${ACTIONS[k].text(a[k])}</span><button type="button" class="btn-secondary btn-sm" data-mem="do" data-action="${k}" aria-describedby="${p}-mem-${k}">${ACTIONS[k].label}</button></li>`).join("")}</ul></section>` : ""}
			${needsLook(a) && !offered.some((k) => k !== "pause") ? `<p class="pf-mem-part pf-mem-small">${a.waiting || a.repairing ? "There is no button for this right now. Look again once what is waiting has been done." : "No button on this page can solve this yet."}</p>` : ""}
			${elsewhere ? "" : `<section class="pf-mem-part"><button type="button" class="btn-ghost btn-sm" aria-expanded="false" aria-controls="${p}-mem-tech">${ic("chevron-right", 14, 2, "link-chevron")}<span>Technical details</span></button><div class="pf-mem-tech" id="${p}-mem-tech" hidden>${problems.map((q) => `<p>${q.code}<br><span class="muted">${q.ids.join("<br>")}</span></p>`).join("")}<p>Worker: <span class="muted">app-1</span><br>Release: <span class="muted">5c41972</span></p></div></section>`}`;
	}

	/* ---------------------------------------------------------------- state: every frame shows the same situation */
	function mark(root) {
		// the index: the number of accounts that need attention, and a sign when nobody learns while something waits
		const need = attention(), stopped = !S.on && sum("waiting") > 0;
		const link = $('.section-index-item[href="#memory"]', root);
		if (!link) return;
		$$(".section-index-mark, .section-index-count, .sr-only", link).forEach((el) => el.remove());
		const id = `${root.dataset.ctx}-mem-mark`;
		if (stopped) link.insertAdjacentHTML("beforeend", `<span class="section-index-mark" aria-hidden="true" title="Memory has stopped learning">${ic("triangle-alert", 16, 2)}</span><span class="sr-only" id="${id}">Memory has stopped learning</span>`);
		if (need) link.insertAdjacentHTML("beforeend", `<span class="section-index-count">${need}</span>`);
		if (stopped) link.setAttribute("aria-describedby", id);
		else link.removeAttribute("aria-describedby");
	}
	function render(root) {
		$("[data-mem-pane]", root).innerHTML = paneHtml();
		mark(root);
		window.kitIcons(root);
	}
	const roots = () => $$('.pf-root[data-page="admin"]');
	function fillAccount(root, result) {
		const a = accounts().find((x) => x.id === root._mem);
		const body = $("[data-mem-body]", root);
		body.innerHTML = accountHtml(root.dataset.ctx, a, result);
		window.kitIcons(body);
		if (result) $("[data-mem-result]", body).focus();
	}
	function setSituation(name) {
		S = SITUATIONS[name]();
		checked = "2:46 PM";
		roots().forEach(render);
	}

	// what the app does, in one step: here nothing has to be waited for. An account that needs a look keeps that state for the
	// day, whatever is pressed; a pause holds repairs too
	function run(action, a) {
		const facts = S.accounts[a.id];
		const settle = (state, since) => {
			if (facts.state === "needs") return;
			delete facts.reason;
			Object.assign(facts, facts.pausedAt === undefined ? { state, since } : { before: { state, since } });
		};
		if (action === "retry") {
			const left = facts.later ? facts.later.follow + facts.later.again : 0;
			Object.assign(facts, {
				waiting: (facts.waiting || 0) + facts.retry, oldest: Math.max(facts.oldest || 0, facts.made), retry: 0, repair: 0, repairing: left, leftOut: 0, later: undefined,
				problems: left ? [{ ...facts.problems[0], what: n(left, "message", "messages"), count: left, ids: facts.problems[0].ids.slice(-left) }] : [],
			});
			settle(left ? "repairing" : "waiting", left ? facts.since : facts.oldest);
		} else if (action === "repair") {
			const all = facts.problems.reduce((x, q) => x + q.count, 0);
			Object.assign(facts, { waiting: (facts.waiting || 0) + 1, oldest: facts.oldest || 0, repairing: all, repair: 0, retry: Math.max(1, facts.retry - 1), later: facts.later ? { follow: facts.later.follow - 1, again: facts.later.again + 1 } : { follow: 0, again: 1 }, problems: facts.problems.map((q) => ({ ...q, status: "being tried again", since: facts.made })) });
			settle("repairing", 0);
		} else if (action === "clear") facts.clear = 0;
		else if (action === "pause") {
			facts.pausedAt = 0;
			// Memory switched off by the person says more than a pause that holds nothing
			if (facts.state !== "needs" && facts.state !== "off") Object.assign(facts, { before: { state: facts.state, since: facts.since }, state: "paused", since: 0 });
		} else {
			delete facts.pausedAt;
			if (facts.reason === "pausedTooLong") delete facts.reason;
			if (facts.state === "paused") Object.assign(facts, facts.before || (facts.waiting ? { state: "waiting", since: facts.oldest } : { state: "healthy", since: undefined }));
		}
	}

	function act(name, el, root) {
		const p = root.dataset.ctx;
		if (name === "open") {
			root._mem = el.dataset.user;
			fillAccount(root);
			window.kitOpen(`${p}-mem-account`, el);
		} else if (name === "setting") {
			$('.section-index-item[href="#advanced"]', root).click();
			window.kitLog("Opens Advanced at the setting “Hindsight background processing”");
		} else if (name === "recheck") {
			const words = $("span", el);
			words.textContent = "Checking…";
			setTimeout(() => { checked = "2:47 PM"; roots().forEach(render); window.kitLog("Asked Hindsight again"); }, 900);
		} else if (name === "do" || name === "yes") {
			const action = name === "do" ? el.dataset.action : root._memAsk;
			const a = accounts().find((x) => x.id === root._mem), words = ACTIONS[action];
			if (name === "do" && words.title) {
				root._memAsk = action;
				const L = $(`#${p}-mem-ask`);
				$(`#${p}-mem-ask-t`).textContent = words.title(a.name);
				$("[data-mem-change]", L).textContent = words.change(a[action]);
				$("[data-mem-keep]", L).textContent = words.keep;
				const yes = $('[data-mem="yes"]', L);
				yes.textContent = words.button;
				yes.className = words.danger ? "btn-danger" : "btn-primary";
				window.kitOpen(`${p}-mem-ask`, el);
				return;
			}
			if (name === "yes") window.kitClose(`${p}-mem-ask`);
			const said = words.done(a[action], a.later);
			run(action, a);
			roots().forEach(render);
			fillAccount(root, said);
			window.kitLog(`${words.label.replace("…", "")}: ${nameOf(a.id).name}`);
		}
	}

	document.addEventListener("click", (e) => {
		const el = e.target.closest("[data-mem]");
		const root = el && el.closest(".pf-root");
		if (root) act(el.dataset.mem, el, root);
	});
	document.addEventListener("kit:change", (e) => {
		if (e.target.closest && e.target.closest("[data-mem-state]")) setSituation(e.target.dataset.value);
	});

	return { pane, layers, render };
})();
