// Builds index.html for the "chat" mockup page: node build.mjs
// Sources: build.mjs (the topics' markup), chrome.mjs (sidebar, phone header, menus, frames), page.css (page-local
// styles), page.js (behaviour), demo-data.mjs (demo content).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deskApp, ico, phoneApp, topbar } from "./chrome.mjs";
import { CURRENT_MODEL, PROVIDERS, ROOM_LEVELS, ROOM_PARTS } from "./demo-data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(here, "page.css"), "utf8");
const js = fs.readFileSync(path.join(here, "page.js"), "utf8");

/* ------------------------------------------------------------------ thread pieces */
const ib = (label, name, attr = "") => `<button type="button" class="btn-icon-bare" aria-label="${label}"${attr ? " " + attr : ""}>${ico(name, 16, 2)}</button>`;
const userMsg = (text, time = "15:04", editAttr = "") =>
	`<div class="msg msg--user"><div class="msg-user">${text}</div><div class="msg-actions"><span class="msg-time">${time}</span>${ib("Edit message", "pencil", editAttr)}${ib("Copy", "copy")}</div></div>`;
const asstMsg = (html, actions = "") => `<div class="msg"><div class="msg-assistant">${html}</div>${actions}</div>`;
const actsFull = (regenAttr = "") => `<div class="msg-actions">${ib("Message details", "info")}${ib("Regenerate", "refresh-cw", regenAttr)}${ib("Fork this chat", "git-branch")}${ib("Save as document", "file-text")}${ib("Copy", "copy")}${ib("Read aloud", "volume-2")}</div>`;
const actsLite = `<div class="msg-actions">${ib("Message details", "info")}${ib("Regenerate", "refresh-cw")}${ib("Copy", "copy")}</div>`;

const T_LONG =
	userMsg("Write the Q4 outlook paragraph for the board email.", "15:02") +
	asstMsg(
		`<p>For Q4 we expect about $4.6M, with enterprise at roughly $3.1M. This is a forecast and depends on two renewals closing and on the holiday campaign for self-serve.</p><p>The analytics add-on is attaching to about 40% of new deals, and we propose to keep investing in the mid-market sales motion. The full pack is attached for the meeting.</p><p>Best regards,<br>Anna</p>`,
		actsFull(),
	) +
	userMsg("Make it two sentences shorter and keep the numbers.") +
	asstMsg(`<p>Done. I removed the line about the attached pack and merged the retention sentence into the first paragraph. The figures are unchanged, and the Q4 forecast is still marked as a forecast.</p>`, actsFull());

const T_ERR =
	userMsg("What is our Q4 forecast, in two sentences?", "15:05") +
	asstMsg(`<p>We expect about $4.6M in Q4, with enterprise at roughly $3.1M. It is a forecast and depends on two renewals closing.</p>`, actsLite) +
	`<div class="turn" data-err-turn></div>`;

const T_POP =
	asstMsg(
		`<p>For Q4 we expect about $4.6M, with enterprise at roughly $3.1M. This is a forecast and depends on two renewals closing and on the holiday campaign for self-serve. The analytics add-on is attaching to about 40% of new deals.</p>`,
	) +
	userMsg("Make it two sentences shorter and keep the numbers.", "15:04", 'data-pop-regen="edit"') +
	asstMsg(`<p>Done. I removed the line about the attached pack and merged the retention sentence into the first paragraph. The figures are unchanged, and the Q4 forecast is still marked as a forecast.</p>`, actsFull('data-pop-regen="regenerate"'));

/* ------------------------------------------------------------------ the composer */
/* The small ring in the composer. A press opens the room-used card (a bottom sheet on a phone), so the ring
   points at it with data-menu. page.js sets data-level (low, mid, high) and the arc's length. */
const ringHTML = (popId) =>
	`<button type="button" class="composer-face ctx-ring" data-level="mid" data-menu="${popId}" aria-haspopup="dialog" aria-expanded="false" aria-label="64% of this chat's room used"><svg class="ring-svg" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="9"/><circle class="ring-arc" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="64 100"/></svg><span class="ring-tip ring-tip--centre" role="tooltip">64% of this chat's room used</span></button>`;

/* ---- models: icon, flag and names, built the way the app builds them ---- */
/** A model's or provider's icon: its image if it has one, else its first letter in the same box (ModelIcon.svelte). */
const modelIcon = (name, src) =>
	`<span class="model-icon" aria-hidden="true">${
		src ? `<img src="${src}" alt="">` : `<span class="model-icon-fallback">${name.trim()[0].toUpperCase()}</span>`
	}</span>`;
/** The flag is the two region letters moved to the regional-indicator code points (regionCodeToFlag in the app). */
const regionFlag = (code) => Array.from(code.toUpperCase()).map((c) => String.fromCodePoint(c.charCodeAt(0) + 127397)).join("");
const regionName = (code) => new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase());
const allModels = PROVIDERS.flatMap((p) => p.models.map((m) => ({ ...m, provider: p, icon: m.icon ?? p.icon })));
const currentModel = allModels.find((m) => m.name === CURRENT_MODEL);

/** The composer's model trigger: the model's icon and name. Desktop only; a phone opens the guide from the + menu. */
const modelTrigger = (p) =>
	`<button type="button" class="btn-secondary btn-sm model-chip" data-open="${p}guide" aria-haspopup="dialog" aria-label="Model: ${currentModel.name}. Change model"><span class="model-icon-slot" data-model-icon-slot>${modelIcon(currentModel.name, currentModel.icon)}</span><span class="btn-label">${currentModel.name}</span>${ico("chevron-down", 14, 2)}</button>`;
const dropArea = `<div class="composer-drop" role="group" aria-label="Drop to attach">${ico("upload", 24, 1.75)}<p class="composer-drop-title">Drop to attach</p><p class="composer-drop-note">PDF, Office files, images and text · up to 100 MB each</p></div>`;
/* The slash-command tray: a kit menu pinned above the composer. The typed word follows the label. */
const trayHTML = `<div class="menu menu--tray" role="listbox" aria-label="Commands" data-cmd-tray hidden><button type="button" class="menu-item" role="option" data-cmd="clear">${ico("circle-x", 16, 2)}<span class="menu-text">Clear the draft <span class="menu-token">/clear</span></span></button></div>`;

/** The composer. Options: `tray` (the slash-command tray), `chips` / `drop` (attachments, the drop area), `attach`
    (the paperclip adds a demo file), `tools` (the id of the + menu), `ring` (the id of the room card), `model`
    (the model chip beside Send; desktop only, a phone opens the guide from the + menu). */
function composer(p, o = {}) {
	const chips = o.drop || o.chips ? `<div class="composer-chips" hidden></div>` : "";
	const plus = `<button type="button" class="composer-face composer-face--plus" aria-label="Open composer tools" aria-haspopup="menu"${o.tools ? ` data-menu="${o.tools}" aria-expanded="false"` : ""}>${ico("plus", 20, 2.2)}</button>`;
	const attach = `<button type="button" class="composer-face" aria-label="Attach file"${o.attach ? " data-attach" : ""}>${ico("paperclip", 18, 2.1)}</button>`;
	const connections = `<button type="button" class="composer-face composer-face--muted" aria-label="Connections">${ico("plug", 18, 2.1)}</button>`;
	const thinking = `<button type="button" class="composer-face composer-face--on" aria-pressed="true" aria-label="Thinking">${ico("brain", 18, 2.1)}</button>`;
	const send = `<button type="button" class="btn-primary composer-send" aria-label="Send message" disabled>${ico("send", 18, 2)}</button>`;
	return `<div class="composer-dock">
${o.tray ? trayHTML : ""}
<div class="composer">
${chips}
<textarea class="composer-input" rows="1" placeholder="Type a message..." aria-label="Message"></textarea>
${o.drop ? dropArea : ""}
<div class="composer-bar">
<div class="composer-tools">${plus}${attach}${connections}${thinking}${o.ring ? ringHTML(o.ring) : ""}</div>
<div class="composer-end">${o.model && !/-m-$/.test(p) ? modelTrigger(p) : ""}${send}</div>
</div>
</div>
</div>`;
}
const thread = (inner) => `<div class="thread"><div class="thread-inner">${inner}</div></div>`;

/* ------------------------------------------------------------------ Before pieces */
const shot = (name, alt, full) =>
	`<img class="shot" data-only="desktop" src="img/${name}-before-desktop.png" data-crop="img/${name}-before-desktop.png" data-full="img/${full}-full-desktop.png" alt="${alt} (desktop)"><img class="shot" data-only="phone" src="img/${name}-before-phone.png" data-crop="img/${name}-before-phone.png" data-full="img/${full}-full-phone.png" alt="${alt} (phone)">`;
const toggleBtn = `<button type="button" class="btn-ghost btn-sm shot-more" data-shot-toggle aria-pressed="false">Show the full screenshot</button>`;

/* ================================================================== TOPIC: context
   The room-used ring: a press on it opens one card (a bottom sheet on a phone). The card is a bar split into
   what fills the room, a legend, and the cost, which everyone sees. It reads right at 12 / 64 / 92 %.
   The numbers come from demo-data.mjs; page.js fills every [data-room] hook when the "How full" switch
   moves. `data-show-at="high"` means "shown only at that level" (page.js toggles hidden). */

const ROOM_ALMOST_FULL =
	"After the next reply, Alfy will sum up the older messages so the chat can keep going. You can keep chatting, or start a new chat.";
/* "Start a new chat" carries a summary of this chat over. The prototype says so in a toast, not in a line of text. */
const NEW_CHAT_TOAST = "New chat started, with a summary of\u00A0this\u00A0one"; // non-breaking spaces: the toast wraps as "…a summary / of this one", not with "one" alone
const SUMMARY_TOAST = "In the app this scrolls to the summary line in the chat.";

/** At 92 %: what happens next, and what the person can do. */
const roomWarning = `<div class="notice notice--warning room-warning" role="status" data-show-at="high">
	${ico("triangle-alert", 16, 2, "notice-icon")}
	<div class="notice-body">
		<p class="notice-title">Almost full</p>
		<p class="notice-text">${ROOM_ALMOST_FULL}</p>
		<div class="notice-actions"><button type="button" class="btn-secondary btn-sm" data-close data-toast="${NEW_CHAT_TOAST}" data-toast-type="success">Start a new chat</button></div>
	</div>
</div>`;

/** The cost line. It shows for everyone, not only admins. */
const roomCost = `<p class="room-cost">So far <strong data-room="cost">$2.55</strong> · last reply <span data-room="last-reply">$0.18</span></p>`;

/** One bar split into what fills the room. Decorative: the legend below says the same in words. */
const roomMeter = `<div class="meter room-meter" aria-hidden="true">${ROOM_PARTS.map((part) => `<span class="meter-seg ramp-${part.ramp}" data-room-seg="${part.id}"></span>`).join("")}</div>`;
const roomLegend = `<ul class="legend room-legend">
${ROOM_PARTS.map(
	(part) =>
		`	<li class="ramp-${part.ramp}" data-room-row="${part.id}"><span class="swatch" aria-hidden="true"></span><span class="legend-name">${part.label}</span><span class="legend-val" data-room-val="${part.id}">0%</span></li>`,
).join("\n")}
</ul>`;
/** How many earlier messages are summed up (hidden when none are). */
const roomSummedLine = `<p class="room-summed" data-room-summed><span data-room="summed">6</span> earlier messages are summed up. <button type="button" class="link" data-toast="${SUMMARY_TOAST}">See summary</button></p>`;

/** The card: a popover on desktop, a bottom sheet on a phone. */
const roomCard = (id) => `<div class="popover popover--card menu--sheet menu--up" id="${id}" role="dialog" aria-label="Room used in this chat" hidden>
	<p class="room-head">This chat has used <span data-room="pct">64%</span> of its room</p>
	${roomMeter}
	${roomLegend}
	${roomSummedLine}
	${roomWarning}
	${roomCost}
</div>`;

const topicContext = `<section data-topic="context" data-title="Room used" data-hu-title="Felhasznált hely">
<p class="kit-intro">The ring beside the composer shows how full the chat is. Today it opens only on hover and speaks in engine words. Now a click or tap opens one card in plain words: a bar showing what fills the room, a legend, and the cost for everyone.</p>
<h2 class="kit-h2">What changes</h2>
<ul class="kit-changes">
<li>It opens on mouse hover, so a phone can't use it → a click or tap on the ring opens a card (a sheet on a phone); hover only shows a one-line tooltip.</li>
<li>"Context room", "Compaction: LLM fallback", "Capsule", "Working set" in 9px type → plain words at a normal size.</li>
<li>The cost was only in the hover popover → "So far $2.55 · last reply $0.18" is plain visible text, for everyone, not only admins.</li>
<li>"What AlfyAI remembers" was a count of recent turns → one bar split into what really fills the room (your messages, Alfy's replies, documents, files Alfy made, memory), with a legend.</li>
<li>Nothing said what happens when it fills up → at 92% a warning says Alfy will sum up older messages after the next reply, and that you can keep chatting or start a new chat, which carries a summary of this one over.</li>
</ul>
<div class="kit-controls"><span class="small muted">How full</span>
<div class="seg seg--sm" id="ctx-seg" role="group" aria-label="How full the chat is"><button type="button" class="seg-option" aria-pressed="false" data-value="12">12%</button><button type="button" class="seg-option" aria-pressed="true" data-value="64">64%</button><button type="button" class="seg-option" aria-pressed="false" data-value="92">92%</button></div></div>
<p class="kit-note">Click or tap the ring beside the composer. Hover shows the tooltip; Esc or a click outside closes the card.</p>
<div class="kit-pane" data-view="before"><div class="shot-wrap">${shot("context", "Today: the ring's hover popover", "context")}${toggleBtn}</div></div>
<div class="kit-pane" data-view="after">
<div class="frame-desktop">${deskApp("cx-d-", topbar + thread(T_LONG) + composer("cx-d-", { ring: "cx-d-pop" }), roomCard("cx-d-pop"))}</div>
<div class="frame-phone">${phoneApp("cx-m-", thread(T_LONG) + composer("cx-m-", { ring: "cx-m-pop" }), { extra: roomCard("cx-m-pop") })}</div>
</div>
</section>`;

/* ================================================================== TOPIC: error */
const topicError = `<section data-topic="error" data-title="When a reply fails" data-hu-title="Ha a válasz elakad">
<p class="kit-intro">A failed reply now sits in the thread where the answer would have been. It says what happened and offers the next step.</p>
<h2 class="kit-h2">What changes</h2>
<ul class="kit-changes">
<li>A red, shadowed banner slides in above the composer → a quiet notice in the message flow, where the reply would be.</li>
<li>One sentence for every cause ("The model stopped before writing its answer") → a plain sentence for each: timed out, offline, stopped partway.</li>
<li>28px Retry and close buttons with a hover lift → Try again and Edit message at 44px on touch, plus a dismiss.</li>
<li>Offline, a send could look lost → the message is kept, shows "Waiting to send", and goes by itself when the connection returns.</li>
<li>A half-written reply sits under a warning strip and a "Reply failed" chip → "Keep what's there" keeps the part that arrived.</li>
</ul>
<div class="kit-controls"><span class="small muted">What went wrong</span>
<div class="seg seg--sm" id="err-seg" role="group" aria-label="What went wrong"><button type="button" class="seg-option" aria-pressed="true" data-value="1">Timed out</button><button type="button" class="seg-option" aria-pressed="false" data-value="2">Offline</button><button type="button" class="seg-option" aria-pressed="false" data-value="3">Cut off</button></div>
<button type="button" class="btn-secondary btn-sm" id="err-net" hidden>Bring the network back</button></div>
<p class="kit-note">Switch the case, or type a message in the composer and send it: the reply thinks for a moment, then fails the way the switch says. Try again, Edit message and Keep what's there all work.</p>
<div class="kit-pane" data-view="before"><div class="shot-wrap">${shot("error", "Today: the red banner above the composer", "error")}${toggleBtn}</div></div>
<div class="kit-pane" data-view="after">
<div class="frame-desktop">${deskApp("er-d-", topbar + thread(T_ERR) + composer("er-d-", {}), "", "data-err-root")}</div>
<div class="frame-phone">${phoneApp("er-m-", thread(T_ERR) + composer("er-m-", {}), { attrs: "data-err-root" })}</div>
</div>
</section>`;

/* ================================================================== TOPIC: model-guide
   One dialog both compares and chooses (the combined picker the owner chose). Models stay grouped by
   provider as in today's guide: each provider keeps its icon, name, country flag and privacy-policy link,
   each model its icon. Data: demo-data.mjs (PROVIDERS). */

/** One model: icon, name ("Current" on the one in use), what it is good at, speed and cost as text, Use. */
const modelRow = (m) => `<article class="model-row" data-model="${m.name}">
	${modelIcon(m.name, m.icon)}
	<div class="model-row-top"><span class="model-row-name">${m.name}</span><span class="pill pill--accent">Current</span></div>
	<button type="button" class="btn-secondary btn-sm" data-use>Use</button>
	<p class="model-row-good">${m.good}</p>
	<p class="model-row-facts"><span>${ico("gauge", 14, 2)}${m.speed}</span><span>${ico("coins", 14, 2)}${m.cost}</span></p>
</article>`;

/** A provider and its models. The flag comes from the provider's region code; the country's name stands beside it
    (a hover tooltip can't be read on a phone), and "Processed in" is there for screen readers. A provider with
    no region or no link shows neither. */
const providerGroup = (p) => `<section class="model-group" aria-label="${p.name}">
	<header class="model-group-head">
		${modelIcon(p.name, p.icon)}
		<div class="model-group-title">
			<span class="model-group-name">${p.name}</span>${
				p.region
					? `
			<span class="model-group-region"><span class="flag" aria-hidden="true">${regionFlag(p.region)}</span><span class="sr-only">Processed in </span>${regionName(p.region)}</span>`
					: ""
			}
		</div>${
			p.policy
				? `
		<a class="btn-ghost btn-sm model-group-link" href="${p.policy}" data-toast="In the app this opens ${p.name}'s privacy policy in a new tab.">Privacy policy${ico("external-link", 14, 2)}</a>`
				: ""
		}
	</header>
	<div class="model-rows">
${p.models.map((m) => modelRow({ ...m, icon: m.icon ?? p.icon })).join("\n")}
	</div>
</section>`;

const guideDlg = (p) => `<div class="layer" id="${p}guide" hidden><div class="layer-stage"><button type="button" class="scrim" aria-label="Close"></button>
<div class="dialog dialog--sheet" style="--dialog-w: 600px" role="dialog" aria-modal="true" aria-labelledby="${p}guide-t" tabindex="-1">
	<button type="button" class="sheet-grabber" aria-label="Close"></button>
	<div class="dialog-main">
		<h2 class="dialog-title" id="${p}guide-t">Which model should I use?</h2>
		<p class="dialog-desc">Pick one for this chat. You can change it any time.</p>
		<div class="dialog-body"><div class="model-guide">
${PROVIDERS.map(providerGroup).join("\n")}
		</div></div>
	</div>
	<div class="dialog-actions"><button type="button" class="btn-secondary" data-close>Close</button></div>
</div></div></div>`;

/** The composer's + menu. Its Model row shows the current model's icon and name and opens the guide. */
const toolsMenu = (p) => `<div class="menu menu--sheet menu--up" id="${p}tools" role="menu" aria-label="Composer tools" hidden>
	<div class="menu-label">This message</div>
	<button type="button" class="menu-item" role="menuitem">${ico("paperclip", 16, 2)}<span class="menu-text">Attach file</span><span class="menu-hint">max 100 MB</span></button>
	<button type="button" class="menu-item" role="menuitem">${ico("library", 16, 2)}<span class="menu-text">From your Library</span></button>
	<button type="button" class="menu-item" role="menuitemcheckbox" aria-checked="true">${ico("brain", 16, 2)}<span class="menu-text">Thinking</span><span class="switch switch--sm switch--face" aria-hidden="true"></span></button>
	<div class="menu-sep" role="separator"></div>
	<div class="menu-label">This conversation</div>
	<button type="button" class="menu-item" role="menuitem" data-open="${p}guide">${ico("cpu", 16, 2)}<span class="menu-text">Model</span><span class="menu-hint model-hint"><span class="model-icon-slot" data-model-icon-slot>${modelIcon(currentModel.name, currentModel.icon)}</span><span data-model-hint>${currentModel.name}</span></span><i class="menu-chevron" data-icon="chevron-right" data-size="15" data-stroke="2"></i></button>
</div>`;

const topicModel = `<section data-topic="model-guide" data-title="Choosing a model" data-hu-title="Modell kiválasztása">
<p class="kit-intro">Today a model is chosen in a picker and compared in a separate guide. One dialog now does both: each model says what it is good at, how fast it is and what it costs, and the providers keep their icon, country flag and privacy-policy link.</p>
<h2 class="kit-h2">What changes</h2>
<ul class="kit-changes">
<li>The guide has its own scrim and layer → a kit dialog, a bottom sheet on a phone.</li>
<li>Exact figures appear only in a hover tooltip behind badges ("Fast", "Low cost") → two facts per model are plain text, speed and cost, typed in by the admin like the guide's notes today.</li>
<li>Every pill repeats a title, an aria-label and a tooltip → one line says what each model is good at.</li>
<li>The picker and the guide are two screens → each row has a Use button, so comparing and choosing happen together.</li>
<li>What the guide showed stays, grouped by provider as today: the provider's icon and name, its country flag, its privacy-policy link (the one link a provider has), and each model's icon. The flag now has its country's name beside it, because a tooltip can't be read on a phone.</li>
<li>The Model and Style triggers are 30px tall at 11.5px → on desktop the trigger beside Send is 32px and shows the model's icon and name; on a phone the + menu's Model row (44px, with the icon and name) opens the guide.</li>
</ul>
<p class="kit-note">Desktop: press the model name beside Send, or + then Model. Phone: + then Model (a phone has no room for the name beside Send). Pick another model with Use: the dialog closes and the trigger shows the new name and icon. The flags are the app's own (built from each provider's country code); the icons here are stand-ins for an admin's uploads.</p>
<div class="kit-pane" data-view="before"><div class="shot-wrap"><div class="shot-pair"><div><p class="kit-label">Today: the model guide</p>${shot("modelguide", "Today: the model guide", "modelguide")}</div><div><p class="kit-label">Today: the model picker</p>${shot("modelpicker", "Today: the model picker", "modelpicker")}</div></div>${toggleBtn}</div></div>
<div class="kit-pane" data-view="after">
<div class="frame-desktop">${deskApp("mg-d-", topbar + thread(T_LONG) + composer("mg-d-", { model: true, tools: "mg-d-tools" }), toolsMenu("mg-d-") + guideDlg("mg-d-"))}</div>
<div class="frame-phone">${phoneApp("mg-m-", thread(T_LONG) + composer("mg-m-", { model: true, tools: "mg-m-tools" }), { extra: toolsMenu("mg-m-") + guideDlg("mg-m-") })}</div>
</div>
</section>`;

/* ================================================================== TOPIC: drop */
const dropFrameMain = (p, phone) => (phone ? "" : topbar) + thread(T_LONG) + composer(p, { drop: true, attach: true }) + `<div class="drop-dim"></div>`;
const topicDrop = `<section data-topic="drop" data-title="Dropping files" data-hu-title="Fájlok ejtése">
<p class="kit-intro">Dragging files over the chat now points at the composer, where they will land. The rest of the page only dims a little.</p>
<h2 class="kit-h2">What changes</h2>
<ul class="kit-changes">
<li>A full-screen 3px dashed border, a blur and a 48px icon cover the chat → the composer grows a drop area; the page behind dims lightly.</li>
<li>"Drop files to attach (max 100MB per file)" → "Drop to attach", with the file types and the limit in muted type.</li>
<li>Any drag over the page could trigger the overlay → only a real file drag reacts; selected text and links do nothing.</li>
<li>After a drop nothing says where the file went → an attachment chip appears in the composer.</li>
</ul>
<div class="kit-controls"><button type="button" class="btn-secondary" id="drop-sim" aria-pressed="false">Simulate dragging a file</button><span class="small muted" id="drop-hint" hidden>Click the drop area to drop the file.</span><span class="small muted">You can also drag a real file from your computer onto the chat.</span></div>
<div class="kit-pane" data-view="before"><div class="shot-wrap"><img class="shot" data-only="desktop" src="img/drop-before-desktop.png" alt="Today, desktop: a dashed frame covers the whole chat while a file is dragged over it"><p class="kit-note" data-only="phone">Dragging a file is a desktop gesture, so today's phone has no drop overlay. On a phone the paperclip is the way to attach.</p></div></div>
<div class="kit-pane" data-view="after">
<div class="frame-desktop">${deskApp("dr-d-", dropFrameMain("dr-d-", false), "", "data-drop-root")}</div>
<div class="frame-phone">${phoneApp("dr-m-", dropFrameMain("dr-m-", true), { attrs: "data-drop-root" })}</div>
</div>
</section>`;

/* ================================================================== TOPIC: popups */
const nat = (n, cap, msg, o = {}) =>
	`<figure class="nat"><figcaption class="nat-cap"><b>${n}</b><span>${cap}</span></figcaption><div class="nat-stage"><div class="nat-page" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="nat-box" role="img" aria-label="Today: the browser's own box. ${msg}"><p class="nat-origin">ai.alfycomms.com says</p><p class="nat-msg">${msg}</p>${o.field !== undefined ? `<span class="nat-field">${o.field}</span>` : ""}<div class="nat-btns">${o.okOnly ? "" : `<span class="nat-btn">Cancel</span>`}<span class="nat-btn nat-btn--ok">OK</span></div></div></div><p class="nat-label">Today: the browser's own box</p></figure>`;
const popBefore = `<div class="nat-grid">
${nat(1, "Regenerate (or Edit) in a chat that has forks", "Regenerating this response will replace source history that already has forks. Existing forks stay unchanged. Continue?")}
${nat(2, "/clear in the composer", "Clear the current draft and pending composer selections?")}
${nat(3, "Deleting a skill or a skill variant (Settings)", "Delete Weekly summary?")}
${nat(4, "The Document editor's Link button", "Link", { field: "" })}
${nat(5, "Renaming a Document tab", "Rename this tab", { field: "Q3 board summary" })}
${nat(6, "Sidebar failures: 12 boxes like this (rename, delete, move, pin, reorder, new project)", "Failed to move conversation. Please try again.", { okOnly: true })}
</div>`;

/** A kit confirm: a title, a line, Cancel and the one action. `go` names what page.js does when it is pressed. */
const confirmDlg = (id, title, desc, goLabel, go) => `<div class="layer" id="${id}" hidden>
<div class="layer-stage">
<button type="button" class="scrim" aria-label="Close"></button>
<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${id}-t" aria-describedby="${id}-d" tabindex="-1">
<h2 class="dialog-title" id="${id}-t">${title}</h2>
<p class="dialog-desc" id="${id}-d">${desc}</p>
<div class="dialog-actions"><button type="button" class="btn-secondary" data-close>Cancel</button><button type="button" class="btn-primary" data-close data-initial-focus data-pop-go="${go}">${goLabel}</button></div>
</div>
</div>
</div>`;
const popChatDialogs = (p) =>
	confirmDlg(`${p}confirm-regen`, "Regenerate this reply?", "Chats you branched from here keep their copy. This chat gets the new reply.", "Regenerate", "regenerate") +
	confirmDlg(`${p}confirm-edit`, "Edit this message?", "Chats you branched from here keep their copy. This chat uses your edited message.", "Edit", "edit");
const popChatAttrs = (p) => `data-pop-chat data-pop-p="${p}"`;

/* group B: Settings > Skills. A skill is a read-only row; a variant is the indented child of its skill. */
const skillRow = (name, meta, o = {}) => `<div class="list-row${o.variant ? " list-row--child" : ""}" data-skill="${name}"${o.parent ? ` data-parent="${o.parent}"` : ""}>
<div class="list-main list-main--static">${o.variant ? "" : `<span class="list-lead">${ico("wand-sparkles", 18, 1.75)}</span>`}<span class="list-text"><span class="list-title">${name}</span><span class="list-meta">${meta}</span></span></div>
<div class="list-trail"><button type="button" class="btn-icon-bare btn-sm" aria-label="Delete ${name}" data-del-skill>${ico("trash-2", 16, 2)}</button></div>
</div>`;
const skillsMain = (p) => `<div class="main-scroll"><div class="page-shell page-shell--sub">
<h1 class="page-title">Settings</h1>
<div class="section-head"><span class="section-title">Skills</span><span class="section-count">2</span></div>
<div class="card">
<div class="card-head"><div><div class="card-title">Your skills</div><div class="card-desc">Saved ways of working that Alfy follows when you ask.</div></div></div>
<div class="list" data-skills-list="${p}">${skillRow("Weekly summary", "Used 6 times · 1 variant")}${skillRow("Short version", "Variant of Weekly summary", { variant: true, parent: "Weekly summary" })}${skillRow("Meeting notes", "Used 3 times")}</div>
</div>
</div></div>`;
const skillsDialog = (p) => `<div class="layer" id="${p}confirm-skill" hidden>
<div class="layer-stage">
<button type="button" class="scrim" aria-label="Close"></button>
<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="${p}confirm-skill-t" aria-describedby="${p}confirm-skill-d" tabindex="-1">
<h2 class="dialog-title" id="${p}confirm-skill-t" data-skill-title>Delete “Weekly summary”?</h2>
<p class="dialog-desc" id="${p}confirm-skill-d">This can't be undone.</p>
<div class="dialog-actions"><button type="button" class="btn-secondary" data-close data-initial-focus>Cancel</button><button type="button" class="btn-danger" data-close data-skill-confirm>Delete</button></div>
</div>
</div>
</div>`;

/* group C: a Document in the kit's side panel: a tab strip, a flat toolbar, then the sample text. */
const docTab = (key, label, current) => `<div class="tab-strip-item hover-host" data-tab="${key}" aria-current="${current}">
<button type="button" class="tab-strip-main">${label}</button>
<button type="button" class="btn-icon-bare btn-sm tab-strip-more hover-show" data-menu="__P__tab-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Tab options">${ico("ellipsis", 16, 2)}</button>
</div>`;
const toolbarButton = (label, icon, attrs = "") => `<button type="button" class="btn-icon-bare" aria-label="${label}"${attrs}>${ico(icon, 16, 2)}</button>`;
const docPanel = (p) => `<aside class="side-panel side-panel--static" style="--panel-w: 560px" aria-label="Document">
<div class="tab-strip">${docTab("q3", "Q3 board summary", true)}${docTab("notes", "Revenue notes", false)}${docTab("src", "Sources", false)}</div>
<div class="toolbar toolbar--bar" role="toolbar" aria-label="Formatting">${toolbarButton("Bold", "bold")}${toolbarButton("Italic", "italic")}${toolbarButton("Heading", "heading-2")}${toolbarButton("List", "list")}<span class="toolbar-sep" aria-hidden="true"></span>${toolbarButton("Link", "link", ` data-link-btn data-menu="${p}link-pop" aria-haspopup="dialog" aria-expanded="false"`)}</div>
<div class="side-panel-body side-panel-body--flush">
<div class="doc-body" data-tab="q3"><h2>Q3 board summary</h2><p>Revenue closed at $4.1M for the quarter, up 12% on Q2. The <a href="#" class="sel-phrase doc-link" data-href="https://example.com/revenue-by-segment">revenue sheet</a> shows enterprise leading, with mid-market flat.</p><p>Please read the <span class="sel-phrase is-selected">board summary</span> before <span class="sel-phrase">Thursday's call</span> and flag anything that is unclear.</p></div>
<div class="doc-body" data-tab="notes" hidden><h2>Revenue notes</h2><p>Enterprise renewals are the swing factor for Q4. Two accounts decide whether we land near $4.6M.</p></div>
<div class="doc-body" data-tab="src" hidden><h2>Sources</h2><p>revenue-by-segment.csv and the finance team's weekly export.</p></div>
</div>
</aside>`.replaceAll("__P__", p);
/** The tab's menu, and the Link button's popover: an address field, then Remove link (when the phrase has one) and Add link. */
const docExtras = (p) => `<div class="menu" id="${p}tab-menu" role="menu" aria-label="Tab options" hidden>
<button type="button" class="menu-item" role="menuitem" data-tab-act="rename">${ico("pencil", 16, 2)}<span class="menu-text">Rename</span></button>
<button type="button" class="menu-item" role="menuitem" data-tab-act="close">${ico("x", 16, 2)}<span class="menu-text">Close tab</span></button>
</div>
<div class="popover popover--md" id="${p}link-pop" data-link-pop role="dialog" aria-label="Add a link" hidden>
<div class="field"><label class="field-label" for="${p}link-input">Address</label><input class="input" id="${p}link-input" type="url" inputmode="url" value="" placeholder="https://" autocomplete="off" spellcheck="false"></div>
<div class="row"><button type="button" class="btn-ghost" data-remove-link hidden>Remove link</button><span class="grow"></span><button type="button" class="btn-primary" data-add-link>Add link</button></div>
</div>`;
const docChatCol = (p) => `<div class="chat-col">${thread(asstMsg(`<p>I've put the board summary in a Document beside this chat. Select a phrase and use the Link button to point it at a sheet.</p>`, actsLite))}${composer(p, {})}</div>`;

const topicPopups = `<section data-topic="popups" data-title="Browser pop-ups" data-hu-title="Böngészős ablakok">
<p class="kit-intro">23 calls in 7 files open the browser's own alert, confirm or prompt box. They look like the browser, not like AlfyAI. Each becomes the pattern that fits the moment.</p>
<h2 class="kit-h2">What changes</h2>
<ul class="kit-changes">
<li>Edit or Regenerate in a chat with forks asks in browser words ("source history", "forks") → a kit dialog: "Regenerate this reply?", Cancel and Regenerate.</li>
<li>/clear asks "Clear the current draft and pending composer selections?" → no question: it clears at once and a toast offers Undo. Undo beats asking, because it costs nothing when you meant it.</li>
<li>Deleting a skill or a variant uses a browser confirm → a red danger dialog: Delete “Weekly summary”? This can't be undone.</li>
<li>The Document Link button asks for the address in a browser prompt → a small popover under the button, with Add link and, when it applies, Remove link.</li>
<li>Renaming a Document tab uses a browser prompt → the tab label turns into a field in place, with a tick to save and a close to cancel.</li>
<li>Sidebar failures show 12 alert boxes with only OK → a toast that says what happened and offers Retry.</li>
</ul>
<div class="kit-controls"><span class="small muted">Case</span>
<div class="chips" id="pop-seg" data-single role="group" aria-label="Pop-up case"><button type="button" class="chip" aria-pressed="true" data-value="1"><span class="chip-label">1 Regenerate</span></button><button type="button" class="chip" aria-pressed="false" data-value="2"><span class="chip-label">2 /clear</span></button><button type="button" class="chip" aria-pressed="false" data-value="3"><span class="chip-label">3 Delete</span></button><button type="button" class="chip" aria-pressed="false" data-value="4"><span class="chip-label">4 Link</span></button><button type="button" class="chip" aria-pressed="false" data-value="5"><span class="chip-label">5 Rename tab</span></button><button type="button" class="chip" aria-pressed="false" data-value="6"><span class="chip-label">6 Move failed</span></button></div></div>
<div class="kit-controls" data-pop-case="1"><label class="check"><input type="checkbox" class="checkbox" id="pop-branches" checked><span>This chat has branches</span></label><span class="small muted">Press Regenerate under the reply, or the pencil on your message. Without branches there is nothing to ask, so it just runs.</span></div>
<div class="kit-controls" data-pop-case="2" hidden><button type="button" class="btn-secondary btn-sm" data-pop-reset="draft">Put the draft back</button><span class="small muted">Type /clear at the end of the draft and press Enter (a phone: Send), or pick the row that appears.</span></div>
<div class="kit-controls" data-pop-case="3" hidden><button type="button" class="btn-secondary btn-sm" data-pop-reset="skills">Put the skills back</button><span class="small muted">Press a trash can. Cancel has the focus.</span></div>
<div class="kit-controls" data-pop-case="4" hidden><span class="small muted">Click a phrase to select it, then press Link. “revenue sheet” already has a link, so it shows Remove link. Enter adds, Esc closes.</span></div>
<div class="kit-controls" data-pop-case="5" hidden><button type="button" class="btn-secondary btn-sm" data-pop-reset="tabs">Put the tab names back</button><span class="small muted">Double-click a tab, or use its ⋯ then Rename. Enter or the tick saves, Esc or the close cancels.</span></div>
<div class="kit-controls" data-pop-case="6" hidden><button type="button" class="btn-secondary btn-sm" id="pop-sim-move">Simulate a failed move</button><span class="small muted">Or use a chat's ⋯, then Move to project. The first try fails; Retry works.</span></div>
<div class="kit-pane" data-view="before">${popBefore}</div>
<div class="kit-pane" data-view="after">
<div data-pop-group="a">
<div class="frame-desktop">${deskApp("pa-d-", topbar + thread(T_POP) + composer("pa-d-", { tray: true, chips: true, attach: true }), popChatDialogs("pa-d-"), popChatAttrs("pa-d-"))}</div>
<div class="frame-phone">${phoneApp("pa-m-", thread(T_POP) + composer("pa-m-", { tray: true, chips: true, attach: true }), { extra: popChatDialogs("pa-m-"), attrs: popChatAttrs("pa-m-") })}</div>
</div>
<div data-pop-group="b" hidden>
<div class="frame-desktop">${deskApp("pb-d-", skillsMain("pb-d-"), skillsDialog("pb-d-"), "data-skills-root")}</div>
<div class="frame-phone">${phoneApp("pb-m-", skillsMain("pb-m-"), { page: "Settings", extra: skillsDialog("pb-m-"), attrs: "data-skills-root" })}</div>
</div>
<div data-pop-group="c" hidden>
<div class="frame-desktop">${deskApp("pc-d-", topbar + `<div class="chat-split">${docChatCol("pc-d-")}${docPanel("pc-d-")}</div>`, docExtras("pc-d-"), "data-doc-root")}</div>
<div class="frame-phone">${phoneApp("pc-m-", docPanel("pc-m-"), { page: "Q3 board summary", extra: docExtras("pc-m-"), attrs: "data-doc-root" })}</div>
</div>
</div>
</section>`;

/* ------------------------------------------------------------------ page */
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Chat pieces</title>
<link rel="stylesheet" href="../kit/kit.css">
<style>
${css}
</style>
</head>
<body data-kit-name="Chat pieces">
<main class="kit-main">
${topicContext}
${topicError}
${topicModel}
${topicDrop}
${topicPopups}
</main>
<script type="application/json" id="chat-demo-data">
${JSON.stringify({ room: { levels: ROOM_LEVELS, parts: ROOM_PARTS }, currentModel: CURRENT_MODEL }, null, "\t")}
</script>
<script src="../kit/icons.js"></script>
<script src="../kit/kit.js"></script>
<script>
${js}
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(here, "index.html"), html);
console.log("index.html", (html.length / 1024).toFixed(0) + " KB");
