/* The "Sign in and public pages" mockup: behaviour.
   One scene per frame builds one public page from the kit's pieces and keeps its state: the sign-in card and its eight states
   (a working prototype), the error page (inside the app with the sidebar around it, or the public family's frame), About and
   Privacy. The kit owns every piece (the public frame, fields, notices, the empty state, the section index, the chrome); this
   file only puts them together. It runs before kit.js, so the frames are filled before the harness wraps them.
   Words and content: public-data.js. The sidebar around an error: public-chrome.js. */
(function () {
	"use strict";
	const D = window.PB_DATA;
	const CH = window.PB_CHROME;
	const F = D.FAMILY;
	const S = D.SIGNIN;
	const E = D.ERRORS;
	const A = D.ABOUT;
	const P = D.PRIVACY;

	/* ------------------------------------------------------------ helpers */
	const $ = (s, r) => (r || document).querySelector(s);
	const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
	const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
	const ic = (name, size, stroke, cls) => `<i${cls ? ` class="${cls}"` : ""} data-icon="${name}" data-size="${size || 16}" data-stroke="${stroke || 2}"></i>`;
	const log = (m) => window.kitLog && window.kitLog(m);
	const toast = (o) => window.kitToast && window.kitToast(o);
	const icons = (el) => window.kitIcons && window.kitIcons(el);

	/* the gold mark: 20px in the bar, 44x50 above a title (the drawn "AlfyAI is updating" page's size) */
	const BRAND_LOGO = CH.LOGO;
	const MARK = CH.LOGO.replace('class="logo-mark"', 'class="logo-mark public-mark"').replace('width="20" height="20"', 'width="44" height="50"');
	const MARK_SM = CH.LOGO.replace('width="20" height="20"', 'width="18" height="18"');

	const scenes = [];
	const sceneOf = (el) => scenes.find((s) => el.closest && s.el === el.closest("[data-pb-scene]"));

	/* ------------------------------------------------------------ the family: the top bar and the foot */
	const bar = (o) => `<header class="public-bar"><div class="public-bar-inner">
	<a class="public-brand" href="#about">${BRAND_LOGO}<span class="wordmark">${esc(F.brand)}</span></a>
	<div class="public-bar-end">${o && o.signIn ? `<a class="btn-secondary btn-sm" href="#signin">${esc(F.signIn)}</a>` : ""}<div class="public-lang" role="group" aria-label="${esc(F.langLabel)}"><a class="public-lang-option" href="#" lang="en" hreflang="en" aria-current="true" data-pb-lang="en">${esc(F.english)}</a><a class="public-lang-option" href="#" lang="hu" hreflang="hu" data-pb-lang="hu">${esc(F.magyar)}</a></div></div>
</div></header>`;
	const foot = (current) => `<footer class="public-foot"><nav class="public-foot-inner" aria-label="${esc(F.footLabel)}"><a class="public-foot-link" href="#about"${current === "about" ? ' aria-current="page"' : ""}>${esc(F.about)}</a><a class="public-foot-link" href="#privacy"${current === "privacy" ? ' aria-current="page"' : ""}>${esc(F.privacy)}</a></nav></footer>`;

	/* ============================================================ SIGN IN */
	/* one state for both frames: the step (password, code, backup), the notice under the fields, what was typed */
	const si = { state: "empty", step: "password", notice: null, email: "", pw: "", remember: false, code: "", backup: "", busy: false, tries: S.tries, wait: 0, showPw: false, fromChat: false, focus: null };
	let timer = null;
	const stopTimer = () => {
		if (timer) clearInterval(timer);
		timer = null;
	};

	const NOTICE_ERR = ["wrong", "fill", "codeWrong", "codeFill", "backupFill"];
	function noticeHtml(p) {
		const n = si.notice;
		if (!n) return "";
		const N = S.notices;
		const text = n === "throttle" ? N.throttle(si.wait) : n === "codeWrong" ? N.codeWrong(si.tries) : N[n];
		const err = NOTICE_ERR.includes(n);
		const glyph = err ? "circle-alert" : n === "session" ? "clock" : n === "restart" ? "server" : "triangle-alert";
		return `<div class="notice ${err ? "notice--error" : "notice--warning"}" id="${p}notice" role="${err ? "alert" : "status"}" data-pb-notice="${n}">${ic(glyph, 14, 2, "notice-icon")}<div class="notice-body"><p class="notice-text">${esc(text)}</p></div></div>`;
	}
	const submitHtml = (label, busyLabel) => {
		const wait = si.wait > 0 && si.step === "password";
		return `<button type="submit" class="btn-primary btn-block"${si.busy ? ' aria-busy="true"' : ""}${si.busy || wait ? " disabled" : ""}>${si.busy ? `${ic("loader", 16, 2, "spinner")}${esc(busyLabel)}` : esc(label)}</button>`;
	};
	const head = (title, line) => `<div class="public-head">${MARK}<h1 class="public-title">${esc(title)}</h1><p class="public-line">${esc(line)}</p></div>`;

	function passwordStep(p) {
		const bad = si.notice === "wrong" || si.notice === "fill";
		const invalid = (on) => (bad && on ? ` aria-invalid="true" aria-describedby="${p}notice"` : "");
		const dis = si.busy ? " disabled" : "";
		return `${head(S.title, S.line)}
	<form class="public-body stack" data-pb-form="password" novalidate>
		<div class="field"><label class="field-label" for="${p}email">${esc(S.email)}</label><input class="input" id="${p}email" name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="${esc(S.emailPh)}" value="${esc(si.email)}" data-pb-field="email"${invalid(si.notice === "wrong" || !si.email.trim())}${dis}></div>
		<div class="field"><label class="field-label" for="${p}pw">${esc(S.password)}</label><div class="input-wrap"><input class="input" id="${p}pw" name="password" type="${si.showPw ? "text" : "password"}" autocomplete="current-password" placeholder="${esc(S.passwordPh)}" value="${esc(si.pw)}" data-pb-field="pw"${invalid(si.notice === "wrong" || !si.pw)}${dis}><button type="button" class="btn-icon-bare input-trailing" aria-pressed="${si.showPw}" aria-label="${esc(S.showPassword)}" data-pb-act="eye"${dis}><i class="icon-on" data-icon="eye" data-size="18" data-stroke="2"></i><i class="icon-off" data-icon="eye-off" data-size="18" data-stroke="2"></i></button></div></div>
		<label class="check"><input type="checkbox" class="checkbox" data-pb-field="remember"${si.remember ? " checked" : ""}${dis}><span>${esc(S.remember)}</span></label>
		${noticeHtml(p)}
		${submitHtml(S.submit, S.submitBusy)}
		<p class="public-fine">${esc(S.forgot)}</p>
	</form>`;
	}
	function codeStep(p) {
		const C = S.code;
		const bad = si.notice === "codeWrong" || si.notice === "codeFill";
		return `${head(C.title, C.line)}
	<form class="public-body stack" data-pb-form="code" novalidate>
		<div class="field"><label class="field-label" for="${p}code">${esc(C.label)}</label><input class="input input--code public-code" id="${p}code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="000000" value="${esc(si.code)}" data-pb-field="code"${bad ? ` aria-invalid="true" aria-describedby="${p}notice"` : ""}${si.busy ? " disabled" : ""}></div>
		${noticeHtml(p)}
		${submitHtml(C.verify, C.verifyBusy)}
		<div class="stack" style="--gap: 4px"><button type="button" class="btn-ghost btn-block" data-pb-act="use-backup">${esc(C.useBackup)}</button><button type="button" class="btn-ghost btn-block" data-pb-act="back">${esc(C.back)}</button></div>
	</form>`;
	}
	function backupStep(p) {
		const B = S.backup;
		const bad = si.notice === "codeWrong" || si.notice === "backupFill";
		return `${head(B.title, B.line)}
	<form class="public-body stack" data-pb-form="backup" novalidate>
		<div class="field"><label class="field-label" for="${p}backup">${esc(B.label)}</label><input class="input input--code public-code" id="${p}backup" name="backup" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${esc(B.ph)}" value="${esc(si.backup)}" data-pb-field="backup"${bad ? ` aria-invalid="true" aria-describedby="${p}notice"` : ""}${si.busy ? " disabled" : ""}></div>
		${noticeHtml(p)}
		${submitHtml(B.verify, S.code.verifyBusy)}
		<div class="stack" style="--gap: 4px"><button type="button" class="btn-ghost btn-block" data-pb-act="use-app">${esc(B.useApp)}</button><button type="button" class="btn-ghost btn-block" data-pb-act="back">${esc(B.back)}</button></div>
	</form>`;
	}
	function signinScene(s) {
		const step = si.step === "code" ? codeStep(s.p) : si.step === "backup" ? backupStep(s.p) : passwordStep(s.p);
		return `<div class="public-page">${bar()}<main class="public-main public-main--top"><div class="public-column">${step}</div></main>${foot()}</div>`;
	}

	/* ---- the sign-in flow ---- */
	function pressSeg(group, value) {
		$$(`[data-pb-seg="${group}"] .chip`).forEach((c) => c.setAttribute("aria-pressed", String(c.getAttribute("data-value") === value)));
	}
	function paintSignin() {
		scenes.filter((s) => s.topic === "signin").forEach(render);
		const want = si.focus;
		si.focus = null;
		if (!want) return;
		const sc = scenes.find((s) => s.topic === "signin" && s.el.offsetParent !== null) || scenes.find((s) => s.topic === "signin");
		const f = sc && $(`[data-pb-field="${want}"]`, sc.el);
		if (f && !f.disabled) {
			f.focus({ preventScroll: true });
			if (want === "pw" && si.notice === "wrong" && f.select) f.select();
		}
	}
	function setSignin(name, extra) {
		stopTimer();
		Object.assign(si, { state: name, step: "password", notice: null, code: "", backup: "", tries: S.tries, wait: 0, busy: false, focus: null });
		const filled = { email: S.demoEmail, pw: S.demoPassword };
		if (name === "empty" || name === "session") Object.assign(si, { email: "", pw: "" });
		else Object.assign(si, filled);
		if (name === "wrong") Object.assign(si, { pw: S.wrongPassword, notice: "wrong" });
		if (name === "session") si.notice = "session";
		if (name === "restart") si.notice = "restart";
		if (name === "throttle") {
			Object.assign(si, { notice: "throttle", wait: S.throttleSeconds });
			timer = setInterval(() => {
				si.wait -= 1;
				if (si.wait <= 0) {
					stopTimer();
					si.notice = null;
					si.wait = 0;
					si.state = "empty";
					paintSignin();
					pressSeg("signin-state", "");
					log("The wait is over: Sign in works again");
				} else $$('[data-pb-notice="throttle"] .notice-text').forEach((n) => (n.textContent = S.notices.throttle(si.wait)));
			}, 1000);
		}
		if (name === "code") si.step = "code";
		if (name === "code-wrong") Object.assign(si, { step: "code", tries: S.tries - 1, notice: "codeWrong" });
		if (name === "backup") si.step = "backup";
		Object.assign(si, extra || {});
		paintSignin();
		pressSeg("signin-state", name);
	}
	function readFields(s) {
		["email", "pw", "code", "backup"].forEach((k) => {
			const f = $(`[data-pb-field="${k}"]`, s.el);
			if (f) si[k] = f.value;
		});
		const r = $('[data-pb-field="remember"]', s.el);
		if (r) si.remember = r.checked;
	}
	function submitPassword(s) {
		if (si.busy || si.wait > 0) return;
		readFields(s);
		if (!si.email.trim() || !si.pw) {
			Object.assign(si, { notice: "fill", state: "fill", focus: si.email.trim() ? "pw" : "email" });
			paintSignin();
			pressSeg("signin-state", "");
			log("Sign in with a field empty: " + S.notices.fill);
			return;
		}
		si.notice = null;
		si.busy = true;
		paintSignin();
		setTimeout(() => {
			si.busy = false;
			if (si.pw.trim().toLowerCase() === S.wrongPassword) {
				Object.assign(si, { notice: "wrong", state: "wrong", focus: "pw" });
				log("Sign in: " + S.notices.wrong);
			} else {
				Object.assign(si, { step: "code", notice: null, state: "code", code: "", focus: "code" });
				log("Sign in: password accepted, the code step opens");
			}
			paintSignin();
			pressSeg("signin-state", si.state);
		}, 650);
	}
	function signedIn() {
		const where = si.fromChat ? S.whereChat : S.whereHome;
		toast({ type: "success", text: S.signedIn(where), duration: 3500 });
		log("Signed in: lands on " + where);
		setTimeout(() => setSignin("empty"), 1400);
	}
	function submitCode(s) {
		if (si.busy) return;
		readFields(s);
		const isCode = si.step === "code";
		const v = (isCode ? si.code : si.backup).trim();
		if (!v) {
			Object.assign(si, { notice: isCode ? "codeFill" : "backupFill", focus: si.step });
			paintSignin();
			pressSeg("signin-state", "");
			return;
		}
		si.notice = null;
		si.busy = true;
		paintSignin();
		setTimeout(() => {
			si.busy = false;
			const good = isCode ? v === S.goodCode : v.toUpperCase() === S.goodBackup;
			if (good) {
				paintSignin();
				signedIn();
				return;
			}
			si.tries -= 1;
			if (si.tries <= 0) {
				Object.assign(si, { step: "password", notice: "again", state: "again", code: "", backup: "", tries: S.tries, focus: "pw" });
				log("Fifth wrong code: back to the password step");
			} else {
				Object.assign(si, { notice: "codeWrong", state: isCode ? "code-wrong" : "backup-wrong", code: "", backup: "", focus: si.step });
				log("Wrong code: " + S.notices.codeWrong(si.tries));
			}
			paintSignin();
			pressSeg("signin-state", si.state);
		}, 600);
	}

	/* ============================================================ ERRORS */
	const err = { v: "notfound", sidebar: "closed" }; // the sidebar is closed by default; an error never opens or closes it
	const COMPOSER = (dock) => `<div class="composer-dock${dock || ""}"><div class="composer-stack"><div class="field-surface"><div class="composer-line"><textarea class="input--bare input--grow" rows="1" placeholder="${esc(E.composerPh)}" aria-label="Message"></textarea><div class="composer-end"><button type="button" class="btn-primary composer-send" aria-label="Send message" disabled><span class="composer-send-icon is-visible">${ic("send", 18, 2)}</span></button></div></div></div><div class="composer-toolbar"><div class="chips composer-toolchips" role="group" aria-label="Composer tools"><button type="button" class="chip" aria-haspopup="menu" aria-label="Open composer tools">${ic("plus", 16, 2.2)}</button><button type="button" class="chip chip--fold-2" aria-label="Attach file">${ic("paperclip", 14, 2)}<span class="chip-label">Attach</span></button><button type="button" class="chip model-chip" aria-haspopup="dialog" aria-label="Model: Alfy 1. Change model"><span class="model-icon"><span class="model-icon-fallback">A</span></span><span class="chip-label">Alfy 1</span>${ic("chevron-down", 14, 2)}</button><button type="button" class="chip chip--fold-1" aria-haspopup="dialog">${ic("plug", 14, 2)}<span class="chip-label">Connections</span><span class="chip-count">4</span></button></div></div></div></div>`;

	const actionsHtml = (o) => o.actions.map(([id, label, tone]) => `<button type="button" class="btn-${tone}" data-pb-act="${id}">${esc(label)}</button>`).join("");
	function emptyHtml(kind) {
		const o = E[kind];
		return `<div class="empty empty--page"><span class="empty-icon">${ic(o.icon, 22, 1.75)}</span><h1 class="empty-title">${esc(o.title)}</h1><p class="empty-text">${esc(o.text)}</p><div class="empty-actions">${actionsHtml(o)}</div></div>`;
	}
	const homeHtml = () => `<div class="home-stage"><div class="home-column"><div class="home-band"><h1 class="greeting"><span class="greeting-full">${esc(E.homeGreeting)}</span><span class="greeting-plain">Midweek. What's moving?</span></h1></div>${COMPOSER(" composer-dock--inline")}</div></div>`;
	function appShell(s, inner) {
		if (s.dev === "desktop") return `<div class="app">${err.sidebar === "open" ? CH.sidebar(s.p, { current: false }) : CH.rail(s.p)}<main class="main">${inner}</main>${CH.menus(s.p, {})}</div>`;
		return `<div class="app app--col">${CH.phoneHeader(s.p)}<main class="main">${inner}</main>${CH.menus(s.p, { drawer: true, current: false })}</div>`;
	}
	function errorsScene(s) {
		const v = err.v;
		if (v === "fallback") return ""; // the real file is a static iframe beside this view (index.html), so a bundle can inline it
		if (v === "signedout") {
			const o = E.failed;
			return `<div class="public-page">${bar()}<main class="public-main public-main--center"><div class="public-column"><div class="public-head">${MARK}<h1 class="public-title">${esc(o.title)}</h1><p class="public-line">${esc(o.text)}</p></div><div class="empty-actions">${actionsHtml(o)}</div></div></main>${foot()}</div>`;
		}
		if (v === "home") return appShell(s, homeHtml());
		return appShell(s, emptyHtml(v)); // an error has nothing to send: no composer under it (Home, below, owns its own)
	}
	function setErr(v) {
		err.v = v;
		scenes.filter((s) => s.topic === "errors").forEach(render);
		pressSeg("errors-state", v);
		const back = $("[data-pb-act='unhome']");
		if (back) back.hidden = v !== "home";
		log("Error page: " + (E.states.find((x) => x[0] === v) || [v, v])[1]);
	}

	/* The Sidebar switch (desktop): the error keeps the sidebar exactly as it was and never opens or closes it. Only a person does:
	   the switch, or the rail's expand button and the sidebar's collapse button. */
	function setSidebar(v, fromSeg) {
		err.sidebar = v;
		scenes.filter((s) => s.topic === "errors").forEach(render);
		if (!fromSeg) document.querySelectorAll("[data-pb-sidebar] .seg-option").forEach((o) => o.setAttribute("aria-pressed", String(o.getAttribute("data-value") === v)));
		log(v === "open" ? "Sidebar open: the error keeps it as it was" : "Sidebar closed: the error keeps it as it was");
	}

	/* ============================================================ ABOUT */
	function aboutScene() {
		const uses = A.uses.map((u) => `<article class="pu-use"><span class="tile tile--lg tile--accent">${ic(u.icon, 22, 1.6)}</span><div class="pu-use-text"><h2 class="section-heading">${esc(u.title)}</h2><p class="section-lede">${esc(u.text)}</p></div></article>`).join("");
		const rows = A.rows.map((r) => `<div class="list-row"><div class="list-main list-main--static"><span class="list-lead">${ic(r.icon, 20, 1.75)}</span><span class="list-text"><span class="list-title">${esc(r.title)}</span><span class="list-meta">${esc(r.text)}</span></span></div></div>`).join("");
		return `<div class="public-page public-page--wide">${bar({ signIn: true })}
<main class="public-main"><div class="public-column public-column--wide">
	<section class="pu-hero">
		<div class="public-head"><h1 class="public-title public-title--hero">${esc(A.title)}</h1><p class="public-line">${esc(A.intro)}</p><a class="btn-primary pu-open" href="#" data-pb-act="open">${esc(A.open)}${ic("arrow-right", 18, 2)}</a></div>
		<figure class="public-example" aria-label="${esc(A.exampleLabel)}">
			<figcaption class="public-example-cap">${MARK_SM}<span>${esc(A.example)}</span></figcaption>
			<div class="msg msg--user"><div class="msg-user">${esc(A.ask)}</div></div>
			<div class="msg"><div class="msg-assistant"><p>${esc(A.answer)}</p></div></div>
			<div class="card card--flush"><div class="list-row"><div class="list-main list-main--static"><span class="list-lead">${ic("file-text", 18, 1.75)}</span><span class="list-text"><span class="list-title">${esc(A.doc)}</span><span class="list-meta">${esc(A.stops.join(" · "))}</span></span></div></div></div>
		</figure>
	</section>
	<section class="pu-uses" aria-label="${esc(A.usesLabel)}">${uses}</section>
	<section class="pu-access">
		<div class="pu-access-text"><h2 class="section-heading">${esc(A.access)}</h2><p class="section-lede">${esc(A.accessNote)}</p><a class="btn-secondary btn-sm" href="#privacy">${esc(A.privacyLink)}${ic("arrow-right", 15, 2)}</a></div>
		<div class="list">${rows}</div>
	</section>
</div></main>${foot("about")}</div>`;
	}

	/* ============================================================ PRIVACY */
	/* The inline marks of the policy: an [OWNER: ...] blank (none is left in the current draft) is an amber wash with its words (a fact
	   only the owner can state); `code` is monospace. Everything else is the text as written. */
	function inline(t) {
		const re = /\[OWNER:[^\]]*\]|`[^`]+`/g;
		let out = "";
		let last = 0;
		let m;
		while ((m = re.exec(t))) {
			out += esc(t.slice(last, m.index));
			out += m[0].charAt(0) === "[" ? `<span class="pu-blank">${esc(m[0])}</span>` : `<code>${esc(m[0].slice(1, -1))}</code>`;
			last = m.index + m[0].length;
		}
		return out + esc(t.slice(last));
	}
	function blockHtml(b) {
		if (b.ul) return `<ul class="pu-list">${b.ul.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`;
		if (b.label) return `<p class="pu-label">${inline(b.label)}</p>`;
		return `<p>${inline(b.p)}</p>`;
	}
	function privacyScene() {
		const items = P.sections.map((x, i) => `<a class="section-index-item" href="#${x.id}"${i === 0 ? ' aria-current="true"' : ""}><span class="section-index-label">${esc(x.title)}</span></a>`).join("");
		const secs = P.sections.map((x) => `<section data-section="${x.id}"><h2 class="section-heading">${esc(x.title)}</h2><div class="pu-text">${x.blocks.map(blockHtml).join("")}</div></section>`).join("");
		const intro = P.intro.split("\n\n").map((t) => `<p class="pu-intro">${inline(t)}</p>`).join("");
		return `<div class="public-page public-page--read" style="--section-index-w: 19rem; --section-body-w: 42rem">${bar()}
<main class="public-main"><div class="public-column public-column--read">
	<div class="public-head public-head--start"><h1 class="public-title">${esc(P.title)}</h1><p class="public-line">${inline(P.updated)}</p></div>
	${intro}
	<div class="section-layout public-body">
		<nav class="section-index" data-section-index data-mode="scroll" aria-label="${esc(P.indexLabel)}"><div class="section-index-list">${items}</div></nav>
		<div class="section-body">${secs}</div>
	</div>
</div></main>${foot("privacy")}</div>`;
	}
	/* A long index (twenty-two items) scrolls inside its own list (desktop) or sheet (phone). The kit moves the fill but not the
	   list, so this keeps the current item in view (the list's own scroll only, never the page's). */
	function keepIndexInView() {
		$$("[data-section-index]").forEach((nav) => {
			const list = $(".section-index-list", nav);
			if (!list || list.getAttribute("data-pb-watch")) return;
			list.setAttribute("data-pb-watch", "1");
			const run = () => {
				const cur = $('.section-index-item[aria-current="true"]', list);
				if (!cur || !list.clientHeight) return;
				const top = cur.offsetTop;
				const bottom = top + cur.offsetHeight;
				if (top < list.scrollTop) list.scrollTop = Math.max(0, top - 8);
				else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 8;
			};
			new MutationObserver(run).observe(list, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
			new MutationObserver(run).observe(nav, { attributes: true, attributeFilter: ["class"] });
		});
	}

	/* ============================================================ scenes */
	const BUILD = { signin: signinScene, errors: errorsScene, about: aboutScene, privacy: privacyScene };
	function render(s) {
		s.el.innerHTML = BUILD[s.topic](s);
		if (s.topic === "errors") {
			// the static fallback is a real file in an iframe that sits beside the view
			const fr = s.el.parentElement.querySelector(".pb-frame");
			const fb = err.v === "fallback";
			s.el.hidden = fb;
			if (fr) fr.hidden = !fb;
		}
		icons(s.el);
		if (window.kit && window.kit.grow) $$(".input--grow", s.el).forEach((t) => window.kit.grow(t));
	}
	function mount() {
		$$("[data-pb-scene]").forEach((el) => {
			const [topic, dev] = el.getAttribute("data-pb-scene").split(":");
			const s = { el, topic, dev, p: `${topic.slice(0, 2)}-${dev.charAt(0)}-` };
			scenes.push(s);
			render(s);
		});
	}

	/* ------------------------------------------------------------ the State switches */
	function buildSegs() {
		$$("[data-pb-seg]").forEach((seg) => {
			const g = seg.getAttribute("data-pb-seg");
			const list = g === "signin-state" ? S.states : E.states;
			const now = g === "signin-state" ? si.state : err.v;
			seg.innerHTML = list.map(([v, l]) => `<button type="button" class="chip" aria-pressed="${v === now}" data-value="${v}"><span class="chip-label">${esc(l)}</span></button>`).join("");
		});
	}
	document.addEventListener("kit:change", (e) => {
		const seg = e.target.closest && e.target.closest("[data-pb-seg]");
		if (seg) {
			const g = seg.getAttribute("data-pb-seg");
			const chip = e.target.closest("[data-value]");
			const v = chip && chip.getAttribute("data-value");
			if (!v || !(e.detail && e.detail.pressed)) return;
			if (g === "signin-state") setSignin(v);
			else if (g === "errors-state") setErr(v);
			return;
		}
		const sb = e.target.closest && e.target.closest("[data-pb-sidebar]");
		if (sb && e.detail && e.detail.value) {
			setSidebar(e.detail.value, true);
			return;
		}
		const sw = e.target.closest && e.target.closest("[data-pb-toggle]");
		if (sw && e.detail && sw.getAttribute("data-pb-toggle") === "chatlink") {
			si.fromChat = !!e.detail.checked;
			log(si.fromChat ? "Came from a link to a chat: sign-in will open it" : "Came from no link: sign-in will open Home");
		}
	});

	/* ------------------------------------------------------------ clicks, typing, submit */
	document.addEventListener("click", (e) => {
		const t = e.target;
		const lang = t.closest && t.closest("[data-pb-lang]");
		if (lang) {
			e.preventDefault();
			if (lang.getAttribute("data-pb-lang") === "hu") {
				toast({ text: F.magyarToast, type: "info", duration: 6000 });
				log("Language switch: Magyar");
			}
			return;
		}
		const side = t.closest && t.closest("[data-pb-sidebar-set]");
		if (side) {
			setSidebar(side.getAttribute("data-pb-sidebar-set"), false);
			return;
		}
		const b = t.closest && t.closest("[data-pb-act]");
		if (!b) return;
		const act = b.getAttribute("data-pb-act");
		const s = sceneOf(b);
		e.preventDefault();
		if (act === "eye") {
			si.showPw = !si.showPw;
			$$('[data-pb-field="pw"]').forEach((i) => (i.type = si.showPw ? "text" : "password"));
			$$('[data-pb-act="eye"]').forEach((x) => x.setAttribute("aria-pressed", String(si.showPw)));
			log(si.showPw ? "Password shown" : "Password hidden");
		} else if (act === "use-backup" || act === "use-app") {
			if (s) readFields(s);
			Object.assign(si, { step: act === "use-backup" ? "backup" : "code", state: act === "use-backup" ? "backup" : "code", notice: null, code: "", backup: "", focus: act === "use-backup" ? "backup" : "code" });
			paintSignin();
			pressSeg("signin-state", si.state);
			log(act === "use-backup" ? "Use a backup code instead" : "Use your authenticator app instead");
		} else if (act === "back") {
			Object.assign(si, { step: "password", state: "empty", notice: null, code: "", backup: "", tries: S.tries, focus: "pw" });
			paintSignin();
			pressSeg("signin-state", "empty");
			log("Back to sign in");
		} else if (act === "open") {
			toast({ text: A.openToast, type: "info", duration: 6000 });
			log("Open AlfyAI");
		} else if (act === "reload") {
			b.setAttribute("aria-busy", "true");
			setTimeout(() => {
				b.removeAttribute("aria-busy");
				toast({ text: E.reloadToast, type: "info", duration: 6000 });
			}, 600);
			log("Reload");
		} else if (act === "home") {
			if (err.v === "signedout") {
				toast({ text: "Signed out, Go home leads to the sign-in page.", type: "info", duration: 4000 });
				log("Go home (signed out): the sign-in page");
				location.hash = "signin";
			} else {
				setErr("home");
				log("Go home");
			}
		} else if (act === "unhome") setErr("notfound");
	});
	document.addEventListener("input", (e) => {
		const f = e.target.closest && e.target.closest("[data-pb-field]");
		if (!f) return;
		const s = sceneOf(f);
		const k = f.getAttribute("data-pb-field");
		if (k === "remember") {
			si.remember = f.checked;
			return;
		}
		if (k === "code") {
			const v = f.value.replace(/\D/g, "").slice(0, 6);
			if (v !== f.value) f.value = v;
			si.code = v;
		} else si[k] = f.value;
		// typing clears an error line, as today
		if (NOTICE_ERR.includes(si.notice)) {
			si.notice = null;
			$$("[data-pb-notice]").forEach((n) => NOTICE_ERR.some((x) => n.getAttribute("data-pb-notice") === x) && n.remove());
			$$("[data-pb-field][aria-invalid]").forEach((x) => {
				x.removeAttribute("aria-invalid");
				x.removeAttribute("aria-describedby");
			});
			pressSeg("signin-state", "");
		}
		// the sixth digit sends itself; a pasted "123 456" is cut to its digits first
		if (k === "code" && si.code.length === 6 && s) submitCode(s);
	});
	document.addEventListener("submit", (e) => {
		const form = e.target.closest && e.target.closest("[data-pb-form]");
		if (!form) return;
		e.preventDefault();
		const s = sceneOf(form);
		if (!s) return;
		if (form.getAttribute("data-pb-form") === "password") submitPassword(s);
		else submitCode(s);
	});
	document.addEventListener("kit:send", () => {
		toast({ text: "In the app this starts a new chat from here.", type: "info", duration: 4000 });
	});

	/* ------------------------------------------------------------ Where it went, and the questions */
	const KIND = { changed: ["Changed", "pill--neutral"], moved: ["Moved", "pill--neutral"], removed: ["Removed", "pill--danger"], new: ["New", "pill--accent"] };
	function renderMap() {
		const host = $("#pb-map");
		if (!host) return;
		host.innerHTML =
			`<div class="table-wrap phone-hide"><table class="table pu-map"><thead><tr><th scope="col">Today</th><th scope="col">In 3.0</th><th scope="col">What happened</th></tr></thead><tbody>` +
			D.MAP.map((r) => `<tr><td>${esc(r.today)}</td><td>${esc(r.where)}</td><td><span class="pill ${KIND[r.kind][1]}">${KIND[r.kind][0]}</span></td></tr>`).join("") +
			`</tbody></table></div>` +
			`<div class="stack phone-only" style="--gap: 12px">` +
			D.MAP.map((r) => `<article class="card"><div class="card-head"><div><div class="card-title">${esc(r.today)}</div></div><span class="pill ${KIND[r.kind][1]}">${KIND[r.kind][0]}</span></div><p class="small">${esc(r.where)}</p></article>`).join("") +
			`</div>`;
		const srv = $("#pb-server");
		if (srv) srv.innerHTML = D.SERVER.map((x) => `<li>${esc(x)}</li>`).join("");
	}
	function renderDecisions() {
		$$("[data-pb-decisions]").forEach((ul) => {
			const topic = ul.getAttribute("data-pb-decisions");
			ul.innerHTML = D.DECISIONS.filter((x) => topic === "all" || x.topic === topic).map((x) => `<li>${esc(x.q)}</li>`).join("");
		});
	}
	function renderNotes() {
		$$("[data-pb-privacy-note]").forEach((n) => (n.textContent = P.note));
	}

	buildSegs();
	mount();
	renderMap();
	renderDecisions();
	keepIndexInView();
	renderNotes();
	window.PB = { scenes, si, err, setSignin, setErr, setSidebar };
})();
