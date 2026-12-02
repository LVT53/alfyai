/* The Document editor mockup: demo content and the words. Synthetic only: Anna Kovács's Document "Balaton trip plan".
   Everything the page says in English is here, so a later Hungarian pass has one file to translate. */
window.DC_DATA = (function () {
	"use strict";

	/* ---- the Document: blocks, made of text and slots. A slot is a passage the page can mark:
	   {c: "c1"} a passage Alfy changes (its words before and after are in CHANGES),
	   {s: "s1", text} a passage you can select and put a note on. ---- */
	var TITLE = "Balaton trip plan";
	var BLOCKS = [
		{ id: "p1", type: "p", parts: ["We are planning a long weekend at Lake Balaton in the second half of June. ", { c: "c1" }, " This plan collects the route, the places to stay and the things we want to see."] },
		{ id: "h1", type: "h2", text: "Getting there" },
		{ id: "p2", type: "p", parts: [{ s: "s1", text: "The drive from Budapest takes about an hour and a half on the M7 motorway if we leave before four." }, " On Friday afternoon the traffic near Székesfehérvár is usually heavy, so we should expect closer to two hours. Parking in Tihany is ", { c: "c2" }, ", so we should arrive in the early evening at the latest."] },
		{ id: "h2", type: "h2", text: "Where to stay" },
		{ id: "p3", type: "p", parts: ["Anna found two guesthouses within ten minutes of the Tihany ferry. ", { s: "s2", text: "Both have a garden and parking for two cars." }, " ", { c: "c4" }] },
		{ id: "h3", type: "h2", text: "Things to see" },
		{ id: "l1", type: "ul", items: [[{ s: "s3", text: "Tihany Abbey and the lavender fields" }], ["A boat trip from Tihany to Balatonfüred"], ["Dinner at the harbour in Szigliget"]] },
		{ id: "h4", type: "h2", text: "Budget" },
		{ id: "p4", type: "p", parts: ["Petrol, two nights, food and the boat trip come to ", { c: "c3" }, " 130,000 HUF for four people, which is ", { s: "s4", text: "roughly 32,500 HUF each" }, "."] },
	];

	var CHANGES = {
		c1: { id: "c1", block: "p1", label: "Shortened the intro", before: "The idea is that we leave on Friday afternoon, spend two nights somewhere near Tihany, and then drive back on Sunday evening, so that nobody needs to take a day off from work.", after: "We leave on Friday afternoon, spend two nights near Tihany and drive back on Sunday evening, so nobody needs a day off." },
		c2: { id: "c2", block: "p2", label: "Fixed a typo", before: "limitted", after: "limited" },
		c3: { id: "c3", block: "p4", label: "Fixed a typo", before: "aproximately", after: "approximately" },
		c4: { id: "c4", block: "p3", label: "Tidied the prices", before: "The cheaper one, Vitorlás Vendégház, costs 38,000 HUF per night for four people; the other costs 46,000 HUF.", after: "The cheaper one, Vitorlás Vendégház, costs 38,000 HUF per night for four people, and the other costs 46,000 HUF." },
	};

	/* Alfy's two scripted runs: the first answers the request in the Ask flow; the second is what "Ask again" lands. */
	var RUNS = [
		{ changes: ["c1", "c2", "c3"], summary: "Shortened the intro and fixed two typos", reply: "Done. I shortened that sentence and fixed two typos.", lock: "p1" },
		{ changes: ["c4"], summary: "Tidied the prices", reply: "Done. I tidied the sentence about the prices.", lock: "p3" },
	];
	var REFUSAL = { block: "p3", change: "c4", reason: "you changed it after Alfy read it" };

	/* the passages the "Select a passage" button picks, in order (the notes page skips one that has a note) */
	var PASSAGES = ["c1", "s1", "s3", "s2", "s4"];

	var REQUEST = "Shorten this, and fix any typos you find.";
	var FOLLOW_UP = "Thanks. Can you also add a packing list?";

	/* the chat before the ask */
	var CHAT = [
		{ role: "user", time: "13:38", text: "Can you draft a plan for a long weekend at Lake Balaton? Four of us, driving from Budapest, second half of June." },
		{ role: "alfy", time: "13:40", text: "Here is a first plan. It has the route, two guesthouses near Tihany, things to see and a rough budget.", card: { title: TITLE, meta: "Document · edited 2 minutes ago" } },
	];

	/* margin notes (they were comment threads; an Alfy reply stays readable) */
	var NOTES = [
		{ id: "n1", slot: "s2", text: "Ask Dora if 46,000 includes breakfast.", time: "Yesterday", reply: "Neither guesthouse's page says anything about breakfast." },
		{ id: "n2", slot: "s4", text: "Is this with the boat trip?", time: "Today 11:20", reply: "" },
	];

	/* History: newest first */
	var MOMENTS = [
		{ id: "m1", who: "alfy", title: "Alfy changed 3 parts", sub: "Shortened the intro and fixed two typos", time: "14:20", undo: "ok" },
		{ id: "m2", who: "you", title: "You edited the document", sub: "Where to stay", time: "14:12" },
		{ id: "m3", who: "alfy", title: "Alfy changed 2 parts", sub: "Added a budget section and a parking note", time: "13:58", undo: "stale" },
		{ id: "m4", who: "alfy", title: "Alfy wrote the first version", sub: "From the chat", time: "13:40" },
	];

	/* the words of the three directions */
	var DIRS = {
		a: {
			name: "A",
			note: "Picked on 2 December. Applied, undo any time. The change is in the Document at once; the bar and the marks go on Done, on your next message or when you close the Document.",
			title: function (n, shown) { return "Alfy changed " + (shown || n) + (n === 1 ? " part" : " parts"); },
			titlePhone: function (n, shown) { return (shown || n) + (n === 1 ? " part changed" : " parts changed"); },
			card: function (n) { return "Changed " + n + (n === 1 ? " part" : " parts") + " of " + TITLE; },
			cardButton: "Show",
			actions: [{ id: "undo-all", label: "Undo all", kind: "secondary" }, { id: "done", label: "Done", kind: "primary" }],
			pop: [{ id: "undo", label: "Undo this change", kind: "primary" }],
			popLabel: "Before",
		},
		b: {
			name: "B",
			note: "Not picked (kept as the record of the choice). One check, kept when you move on. Tracked-change look; what you leave unanswered is kept when you send your next message or close the Document.",
			title: function (n, shown) { return "Alfy changed " + (shown || n) + (n === 1 ? " part" : " parts"); },
			titlePhone: function (n, shown) { return (shown || n) + (n === 1 ? " part changed" : " parts changed"); },
			card: function (n) { return "Alfy changed " + n + (n === 1 ? " part" : " parts"); },
			cardButton: "Review",
			actions: [{ id: "undo-all", label: "Undo all", kind: "secondary" }, { id: "keep-all", label: "Keep all", kind: "primary" }],
			pop: [{ id: "undo", label: "Undo", kind: "secondary" }, { id: "keep", label: "Keep", kind: "primary" }],
			popLabel: "Before",
		},
		c: {
			name: "C",
			note: "Not picked (kept as the record of the choice). Suggestions you accept first. The Document does not change until you accept; suggestions you ignore stay until the next ask. This needs server work.",
			title: function (n, shown) { return "Alfy suggests " + (shown || n) + (n === 1 ? " change" : " changes"); },
			titlePhone: function (n, shown) { return (shown || n) + (n === 1 ? " suggestion" : " suggestions"); },
			card: function (n) { return n + (n === 1 ? " suggestion" : " suggestions") + " for " + TITLE; },
			cardButton: "Review",
			actions: [{ id: "reject-all", label: "Reject all", kind: "secondary" }, { id: "accept-all", label: "Accept all", kind: "primary" }],
			pop: [{ id: "reject", label: "Reject", kind: "secondary" }, { id: "accept", label: "Accept", kind: "primary" }],
			popLabel: "Replaces",
		},
	};

	/* the State switch of the Changes land topic, per direction */
	var STATES = {
		a: [["landing", "Landing"], ["tap", "Tap a change"], ["undo-one", "Undo one"], ["done", "Done"], ["refusal", "A refusal"]],
		b: [["landing", "Landing"], ["tap", "Tap a change"], ["move-on", "Move on"], ["refusal", "A refusal"]],
		c: [["landing", "Landing"], ["tap", "Tap a suggestion"], ["accept-all", "Accept all"], ["refusal", "A refusal"]],
	};

	/* Where it went: today's piece -> its 3.0 home. kind: moved | renamed | removed | new */
	var MAP = [
		{ today: "The pill on each change: “✦ Alfy · Keep · Undo”", words: "Keep and Undo, one pair per change", where: "A mark on the new words. Tap it: the popover says what it was and offers “Undo this change” (A), “Keep” and “Undo” (B) or “Accept” and “Reject” (C).", kind: "moved" },
		{ today: "The review bar: “Alfy changed N parts.” with ↑ 1 / N ↓, Undo all, Keep all", words: "Keep all; “Undo” and “Keep” on a phone", where: "The changes bar: “Alfy changed N parts” with Alfy's own summary, ↑ 1/N ↓, “Undo all” and “Done” (A); “Keep all” (B); “Reject all” and “Accept all” (C).", kind: "renamed" },
		{ today: "Keep, as a step on its own", words: "Keep confirms text the server already saved", where: "Gone in A: the change is in the Document and there is nothing to confirm. In B it happens by itself when you move on.", kind: "removed" },
		{ today: "The refusal card in the comment column (“Left N alone.”)", words: "See what Alfy did, Ask again, Dismiss", where: "A line inside the same bar: “Left 1 part alone: you changed it after Alfy read it” with “Show”. Show scrolls to the dashed rule; “Ask again” puts the passage in the composer.", kind: "moved" },
		{ today: "A failed @Alfy reply (“Alfy is replying…” just disappears)", words: "No words at all", where: "The reply peek says so: “Alfy couldn't answer.” with “Try again”.", kind: "new" },
		{ today: "The @Alfy comment thread, and “Edited · waiting for you” on its card", words: "A second Alfy that sees one block", where: "Removed. There is one Alfy and one place to ask: the composer. Old threads show as notes and their Alfy replies stay readable.", kind: "removed" },
		{ today: "The selection bubble's “Ask Alfy” (comment path)", words: "Ask Alfy, Comment", where: "“Ask Alfy” puts the passage in the composer as a quote chip and Send goes to the chat Alfy. “Comment” is now “Note”.", kind: "moved" },
		{ today: "“N changes to review” on the chat card", words: "N changes to review · Review", where: "“Changed N parts of {title}” · Show (A), “Alfy changed N parts” · Review (B), “N suggestions for {title}” · Review (C).", kind: "renamed" },
		{ today: "The dot on the header's count button: “a change is waiting”", words: "A dot", where: "Removed. Nothing waits: A is applied, B is kept when you move on, C stays in the Document until the next ask.", kind: "removed" },
		{ today: "“Waiting for you” in History, and Kept / Undone / Partly kept", words: "Waiting for you · Review ›", where: "One phrase, “Alfy changed N parts”, and a button on each Alfy moment: “Undo this change”. “Restore” becomes “Restore this version”.", kind: "renamed" },
		{ today: "The comment drawer and the comment sheet", words: "Comments (n)", where: "Notes: a margin column on desktop and a sheet on a phone. A note is one text you can edit or delete; there are no replies and no @Alfy.", kind: "renamed" },
		{ today: "Undo, Redo and “Undone · Redo” (5 seconds)", words: "Four things called Undo", where: "The toolbar's Undo and Redo undo your own typing only. Alfy's changes: “Undo this change” and “Undo all”. No timed Redo.", kind: "renamed" },
		{ today: "The conflict banner (“This document changed elsewhere. Reload to see the current text.”)", words: "No button", where: "It gets “Reload”. Reload copies your unsaved words to the clipboard first, and says so.", kind: "new" },
		{ today: "“Delete tab” (“Delete “{name}” and its text?”)", words: "Promises more than it does", where: "Says what really happens: “Delete the tab “{name}”? Its text joins the tab before it.”", kind: "renamed" },
		{ today: "The Document beside a phone's composer", words: "The panel covers the chat", where: "The composer is docked at the Document's foot: one line, “Ask Alfy about {title}…”, + and Send, with a reply peek above it.", kind: "new" },
	];

	/* the owner's decisions of 2 December 2026 ("Yes, all of them": every recommendation taken).
	   "My call" marks the points the owner was not asked about, settled by Claude. */
	var DECISIONS = [
		{ topic: "landing", q: "Changes land as A: applied at once, with Undo any time and no Keep." },
		{ topic: "landing", q: "B and C are not built; C would have needed new back-end." },
		{ topic: "landing", q: "The part Alfy changes shows “Alfy is writing…” until the change has loaded, and typing you had not saved yet stays on top of it." },
		{ topic: "ask", q: "The composer is always within reach: beside the Document, or docked at its foot when the chat is hidden." },
		{ topic: "ask", q: "No extra hint in the chat request: the quote carries the Document's title in the message (my call)." },
		{ topic: "ask", q: "A failed Ask says so in the reply peek, with “Try again”, which sends the same message again." },
		{ topic: "ask", q: "Ask Alfy shows only where this chat's composer is: on the Knowledge page the bubble offers Note and Read from here (my call)." },
		{ topic: "notes", q: "Comments become Notes (yours only, with edit and delete), and the comment Alfy is retired." },
		{ topic: "notes", q: "Resolved comments show as notes too, so nothing is hidden (my call)." },
		{ topic: "history", q: "“Undo this change” stays on every Alfy moment, as long as those parts are unchanged since (my call)." },
		{ topic: "map", q: "The conflict banner gets “Reload”, which copies your unsaved words to the clipboard first." },
		{ topic: "map", q: "Typing just before a reload or a closed tab is saved on the way out (my call)." },
	];

	return { TITLE: TITLE, BLOCKS: BLOCKS, CHANGES: CHANGES, RUNS: RUNS, REFUSAL: REFUSAL, PASSAGES: PASSAGES, REQUEST: REQUEST, FOLLOW_UP: FOLLOW_UP, CHAT: CHAT, NOTES: NOTES, MOMENTS: MOMENTS, DIRS: DIRS, STATES: STATES, MAP: MAP, DECISIONS: DECISIONS };
})();
