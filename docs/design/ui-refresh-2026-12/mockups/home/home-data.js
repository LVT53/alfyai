/* The Home page: every English word and every demo value (no behaviour). The strings that exist in the app today keep the
   app's own words (chat.ts, projects.ts, common.ts); the new ones are marked "new". English only in this first round. */
window.HM_DATA = {
	/* ---- the greeting band ---- */
	greeting: { full: "Midweek, Anna. What's moving?", plain: "Midweek. What's moving?" },
	greetingNew: "New day. What's on it?",
	/* the incognito greeting pool (the app's INCOGNITO_GREETINGS.en, 21 lines): one is picked each time it is armed */
	incognitoGreetings: [
		"Off the record.",
		"Nothing here sticks.",
		"Just between us.",
		"No notes taken.",
		"This one doesn't count.",
		"Unlisted.",
		"Not for the record.",
		"Nobody's counting.",
		"Blank slate.",
		"Not in the books.",
		"This room forgets.",
		"Off the books.",
		"Unremembered, by design.",
		"No lessons learned here.",
		"Nothing learned from this.",
		"Memory's off.",
		"Quiet room.",
		"Strictly unofficial.",
		"Fresh every time.",
		"Untracked.",
		"Nothing to remember.",
	],

	/* ---- the week's record: twelve ISO weeks, oldest first; the last is this week (week 49, 30 Nov to 6 Dec) ---- */
	weeks: [
		{ week: 38, count: 0 },
		{ week: 39, count: 0 },
		{ week: 40, count: 0 },
		{ week: 41, count: 0 },
		{ week: 42, count: 0 },
		{ week: 43, count: 0 },
		{ week: 44, count: 0 },
		{ week: 45, count: 0 },
		{ week: 46, count: 3 },
		{ week: 47, count: 1 },
		{ week: 48, count: 6 },
		{ week: 49, count: 11 },
	],
	weekLabel: "Messages per week, last 12 weeks",
	weekTitle: (week, count) => `Week ${week}: ${count}`,
	/* new: a real singular ("1 message this week"); today's line always says "messages" */
	weekCount: (n) => (n === 1 ? "1 message this week" : `${n} messages this week`),

	/* ---- the composer ---- */
	placeholder: "Type a message...",
	placeholderIncognito: "Incognito · not remembered",
	send: "Send message",
	tools: "Open composer tools",
	attach: "Attach",
	attachLabel: "Attach file",
	model: "Alfy 1",
	connections: "Connections",
	connectionsCount: 4,
	incognitoChip: "Incognito" /* new: chat.incognitoChip */,
	incognitoOffLabel: "Incognito, off. Start this chat in incognito",
	incognitoOnLabel: "Incognito, on. Press to turn it off before you send",
	incognitoHint: "Incognito is on. Nothing in this chat is remembered, and it stays that way once you send. You can still turn it off until then.",
	toastModel: "In the app this opens the model guide (the Composer page).",
	toastConnections: "In the app this opens the Connections popover (the Composer page).",
	toastMenuItem: "In the app this opens from the + menu (the Composer page).",
	attachSamples: ["notes-from-call.txt", "revenue-by-segment.csv", "floor-plan.pdf"],
	/* the hand-off into a new chat */
	startingLabel: "Starting conversation",
	opening: "Opening your new chat...",
	toastHandoff: "In the app the chat opens here, as a new conversation.",
	toastHandoffIncognito: "In the app the chat opens here, as an incognito conversation.",

	/* ---- what is running (the app's home.runningNow ...) ---- */
	running: { title: "Heat pump comparison", phase: "Reading sources", percent: 62, seconds: 252 },
	runningElapsed: (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`),
	runningLabel: (r, elapsed) => `${r.title}, ${r.phase}, ${r.percent}% done, ${elapsed}`,

	/* ---- the project cards (the app's projects.stats, projects.statsOne, projects.instructionsLabel, projects.filesLabel) ---- */
	projectsHeading: "Projects",
	projects: [
		{ name: "Q3 Revenue Program", chats: 1, when: "1 hour ago", instructions: true, files: 2, items: false },
		{ name: "Balatoni nyaralás", chats: 4, when: "20 hours ago", instructions: true, files: 7, items: true },
		{ name: "Lakásfelújítás", chats: 1, when: "5 days ago", instructions: false, files: 0, items: false },
	],
	/* the long-text sets of the Cards topic */
	projectsLong: [
		{ name: "Q3 Revenue Program for the whole European sales organisation", chats: 12, when: "2 hours ago", instructions: true, files: 14, items: false },
		{ name: "Balatoni nyaralás 2027: szállás, programok és a teljes költségvetés", chats: 4, when: "20 hours ago", instructions: true, files: 7, items: true },
		{ name: "Lakásfelújítás – konyha, fürdőszoba és a nappali új burkolata", chats: 1, when: "5 days ago", instructions: false, files: 0, items: false },
	],
	/* Hungarian-length lines: the app's own Hungarian words ("{count} csevegés · aktív: {relative}", "Utasítások", "{count} fájl", "{count} elem") */
	projectsHu: [
		{ name: "Q3 bevételi program", hu: true, chats: 12, when: "2 órája", instructions: true, files: 14, items: false },
		{ name: "Balatoni nyaralás", hu: true, chats: 4, when: "20 órája", instructions: true, files: 7, items: true },
		{ name: "Lakásfelújítás", hu: true, chats: 1, when: "5 napja", instructions: false, files: 0, items: false },
	],
	statsLine: (p) => {
		if (p.hu) return `${p.chats} csevegés · aktív: ${p.when}`;
		return `${p.chats === 1 ? "1 chat" : `${p.chats} chats`} · active ${p.when}`;
	},
	instructionsWord: (p) => (p.hu ? "Utasítások" : "Instructions"),
	filesWord: (p) => {
		if (p.hu) return p.items ? `${p.files} elem` : `${p.files} fájl`;
		if (p.items) return `${p.files} items`;
		return p.files === 1 ? "1 file" : `${p.files} files`;
	},
	openA11y: (p) => (p.hu ? `${p.name} megnyitása` : `Open ${p.name}`),

	/* ---- the admin's tool-health line (a kit notice) ---- */
	notice: {
		title: "Some tools aren't working",
		text: "Making files, running code and reading documents may fail until they recover.",
		action: "Open tool health",
		dismiss: "Dismiss",
	},

	/* ---- the admin's Memory line, under the tool-health one (in the app since 2026-12-27; every message is on the System notices page) ---- */
	memoryNotices: [
		{ title: "Memory has stopped learning", text: "Its background work is switched off. New messages, changes and deletions are waiting." },
		{ short: true, title: "Memory needs attention for 2 accounts", text: "Something could not be learned, changed or deleted." },
	],
	memoryAction: "Open Memory",

	/* ---- the "Where it went" table: today's piece, what happens to it, where it lives in 3.0 ---- */
	map: [
		{ piece: "The recent-chats row: three lines of “title · when · message count”", fate: "Removed", where: "Chats are found in the sidebar's Recent list, which grows in place. There is no All chats page. Nothing below the composer is a list of chats." },
		{ piece: "“All conversations ›” at the right end of the row", fate: "Removed", where: "Search (the sidebar's Search field, ⌘K) already opens every chat; the link only opened it." },
		{ piece: "The 40px mask button, top right on desktop", fate: "Removed", where: "The Incognito chip, the last pill in the composer's row. Same job: it arms incognito before the first message." },
		{ piece: "The phone header's mask button", fate: "Kept", where: "The phone header keeps its mask and shows the mark in the middle on Home. It and the chip are the same switch." },
		{ piece: "The armed incognito Home: grey stage, italic greeting, dashed field", fate: "Same", where: "Drawn with the kit's incognito stage. The record and everything below the composer go while it is on, as today." },
		{ piece: "The week's record: twelve bars and “11 messages this week”", fate: "Kept, restyled", where: "The kit's week piece in the greeting band. “1 message this week” reads right. On a phone it drops under the greeting." },
		{ piece: "The greeting, chosen per person, day, time and language", fate: "Same", where: "The serif greeting. A new account sees “New day. What's on it?” and the composer only." },
		{ piece: "The old composer: a bordered box with + paperclip plug brain", fate: "Changed", where: "The 3.0 composer (the Composer page): a slim field, pills under it, and the Incognito chip at the end of the row." },
		{ piece: "The project cards: bordered boxes, the second line running out of its card on a phone", fate: "Kept, redesigned", where: "Kit cards: the folder, the name, two lines that end in an ellipsis. At most three; they scroll sideways on a phone." },
		{ piece: "“Running now”: the fourth line under the chats", fate: "Moved", where: "Its own line directly under the composer, in one line: spinner, title, phase, progress, time. Only while something runs." },
		{ piece: "The tool-health strip: an amber dot and a muted line", fate: "Kept, restyled", where: "A kit notice, the last line, for admins only. It says the tools in plain words; today it also shows two raw ids. Memory has a band of its own under it, for admins too (2026-12-27)." },
		{ piece: "No projects, no chats (a new account)", fate: "Same", where: "The greeting and the composer, nothing else. No empty lists." },
		{ piece: "Typing, the landing draft, “Starting conversation”", fate: "Same", where: "The hand-off into a new chat works as today: the greeting steps aside, your message shows with “Starting conversation”." },
		{ piece: "The Feature Guide's Home entry: “Recent chats, projects and your week”", fate: "Changed", where: "“What's running, your projects and your week.” Its drawing drops the recent list and “All conversations”; Show me for incognito rings the chip." },
	],

	/* ---- Decided on 2 December ---- */
	decided: [
		{ who: "Owner", text: "The chats row and “All conversations ›” are removed. The sidebar's Recent list is where chats are found; there is no All chats page." },
		{ who: "Owner", text: "The project cards stay, redesigned with the kit: at most three, two lines that never overflow, sideways on a phone." },
		{ who: "Owner", text: "Incognito is incorporated in the composer. A chip replaces the desktop mask button; the phone header keeps its mask." },
		{ who: "Owner", text: "The Home block is centered vertically in the main column, on desktop and on a phone. Taller than the view, it starts at the top and scrolls; when the running line, the cards or the notice come or go, it glides to its new centre." },
		{ who: "Claude's call", text: "The Incognito chip sits last in the row, after Connections: the same place it has in a chat, so nothing moves when the first message is sent." },
		{ who: "Claude's call", text: "What is running sits directly under the composer, not at the bottom: it is live and about you, so it belongs next to what you are about to write." },
	],
};
