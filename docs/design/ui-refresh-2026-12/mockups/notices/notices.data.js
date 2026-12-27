/* notices.data.js: the demo content of the System notices mockup. Words only, no behaviour.
   English only in this round. The strings marked "today" are the app's own keys
   (src/lib/i18n/common.ts, chat.ts, settings.ts); the others are new wording for this redesign. */
window.NOTICES_DATA = {
	person: { name: "Anna Kovács", email: "anna.kovacs@example.com", initial: "A" },
	version: "v2.3.0",

	// The open chat: the header's title (and its project above it on a phone), and the sidebar's current row.
	chat: { title: "Q3 Revenue Deep-Dive", project: "Q3 Revenue Program" },

	// The sidebar's rows (the navigation page's: Pinned, Projects, a short Recent list).
	sidebar: {
		pinned: [
			{ title: "Heti menü és bevásárlólista" },
			{ title: "Q3 Revenue Deep-Dive", project: "Q3 Revenue Program", current: true },
		],
		projects: [
			{ title: "Balatoni nyaralás", count: 4 },
			{ title: "Lakásfelújítás", count: 6 },
			{ title: "Q3 Revenue Program", count: 3 },
		],
		recent: [
			{ title: "Surprise gift ideas", incognito: true },
			{ title: "Explain gradient descent simply" },
			{ title: "Regex for Hungarian phone numbers" },
			{ title: "A mosógép hibakódja" },
			{ title: "Sourdough starter troubleshooting" },
			{ title: "Birthday party checklist" },
		],
		hidden: 5, // the count on "Show more"
	},

	// The open chat behind the popups.
	thread: [
		{
			role: "assistant",
			html:
				"<p>For Q4 we expect about $4.6M, with enterprise at roughly $3.1M. This is a forecast and depends on two renewals closing and on the holiday campaign for self-serve.</p>" +
				"<p>The analytics add-on is attaching to about 40% of new deals, and we propose to keep investing in the mid-market sales motion.</p>",
		},
		{ role: "user", text: "Make it two sentences shorter and keep the numbers." },
		{
			role: "assistant",
			html: "<p>Done. I merged the retention sentence into the first paragraph. The figures are unchanged, and the Q4 forecast is still marked as a forecast.</p>",
		},
	],

	// The three in-app notices.
	notices: {
		update: {
			icon: "refresh-cw",
			tone: "accent",
			title: "Update available", // today: serverUpdate.title
			text: "Refresh when you're ready for the latest version.", // today: "The server was updated. Refresh when you're ready to load the latest version."
			action: "Refresh", // today: serverUpdate.refresh
		},
		draining: {
			icon: "loader",
			tone: "neutral",
			title: "AlfyAI is updating", // today: the title is screen-reader only ("Update in progress")
			text: "A reply that's running finishes first. New messages wait, then send when it's done.", // today: serverDraining.description, shortened
		},
		expired: {
			icon: "shield-alert",
			tone: "warning",
			title: "You have been signed out", // today: sessionExpired.title
			text: "Your session has expired. Sign in again to continue.", // today: sessionExpired.alert
			action: "Sign in again", // today: sessionExpired.action
		},
	},

	// Memory, for administrators (in the app since 2026-12-27: src/lib/i18n/chat.ts, chat.memoryBand.*). One band, the first of
	// these that is true and not dismissed; "hold" is the third way to say the first.
	memory: {
		off: { title: "Memory has stopped learning", text: "Its background work is switched off. New messages, changes and deletions are waiting." },
		accounts: { short: true, title: "Memory needs attention for 2 accounts", text: "Something could not be learned, changed or deleted." },
		deletions: { title: "1 deletion has not finished", text: "Memories of accounts that no longer exist may still be in Hindsight." },
		action: "Open Memory",
		dismiss: "Dismiss",
	},

	// The feature note an admin writes in Settings > Administration > Campaigns.
	// "short" is today's guide length (120), "long" is the new limit the owner set (200).
	featureNote: {
		title: "Read aloud is here",
		tag: "New",
		action: "Open Settings",
		short:
			"Alfy can now read any reply aloud in a natural voice. Tap the speaker under a reply, and pick your voice in Settings.",
		long:
			"Alfy can now read replies, Documents and reports aloud in a natural voice. Tap the speaker under a reply to start it, pause it or skip ahead, and pick the voice you like in Settings, under Read aloud.",
		guideToday: 120,
		guideLimit: 200,
	},
};
