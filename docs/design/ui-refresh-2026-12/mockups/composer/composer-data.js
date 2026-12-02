/* The composer page: demo data only (no behaviour). Everything here is invented
   for the mockup; the real app reads the same things from its stores and routes. */
window.COMPOSER_DEMO = {
	placeholder: "Type a message...",
	placeholderIncognito: "Incognito · not remembered",

	/* Models, grouped by provider. The same shape as the Chat page's PROVIDERS (and as today's ModelProvider /
	   ProviderModel): `icon` is the provider's image (an admin upload in the app; a model without its own
	   uses its provider's), `region` the two-letter processing region the flag is built from, `policy` the
	   provider's privacy-policy link. `good`, `speed` and `cost` are plain-words notes. */
	providers: [
		{
			id: "alfy",
			name: "Alfy",
			icon: "img/model-alfy.svg",
			region: null,
			policy: null,
			models: [
				{
					name: "Alfy 1",
					good: "Everyday questions, writing and Hungarian. Your messages stay at home.",
					speed: "Steady · about 30 words a second",
					cost: "Free (runs at home)",
				},
			],
		},
		{
			id: "northwind",
			name: "Northwind AI",
			icon: "img/model-northwind.svg",
			region: "DE",
			policy: "#",
			models: [
				{
					name: "Northwind Large",
					good: "Long documents and careful, detailed answers.",
					speed: "Slower · about 20 words a second",
					cost: "About $0.04 a reply",
				},
				{
					name: "Northwind Fast",
					good: "Quick answers and short rewrites.",
					speed: "Fast · about 55 words a second",
					cost: "About $0.01 a reply",
				},
			],
		},
		{
			id: "meridian",
			name: "Meridian",
			icon: "img/model-meridian.svg",
			region: "NL",
			policy: "#",
			models: [
				{
					name: "Meridian Reason",
					good: "Maths, code and step-by-step thinking.",
					speed: "Slow · about 12 words a second",
					cost: "About $0.06 a reply",
				},
			],
		},
	],
	currentModel: "Alfy 1",

	/* "Style" is how replies sound in this conversation. */
	styles: [
		{ id: "default", name: "AlfyAI", note: "Warm and clear", isDefault: true },
		{ id: "concise", name: "Concise", note: "Short answers" },
		{ id: "creative", name: "Creative", note: "More playful" },
		{ id: "partner", name: "Thinking partner", note: "Works it out with you" },
		{ id: "storyteller", name: "Storyteller", note: "Explains with stories" },
	],

	skills: [
		{ id: "meeting-recap", name: "Meeting Recap", note: "Turn notes into actions" },
		{ id: "plan-critic", name: "Plan Critic", note: "Find the weak spots" },
		{ id: "study-coach", name: "Study Coach", note: "Learn step by step" },
		{ id: "email-polish", name: "Email Polish", note: "Tidy tone and wording" },
		{ id: "trip-planner", name: "Trip Planner", note: "Days, stops, costs" },
		{ id: "budget-check", name: "Budget Check", note: "Spot odd numbers" },
	],

	atlas: [
		{ id: "off", name: "Off" },
		{ id: "overview", name: "Overview", note: "about 2-5 min" },
		{ id: "in-depth", name: "In-Depth", note: "about 10-20 min" },
		{ id: "exhaustive", name: "Exhaustive", note: "30+ min" },
	],

	/* Connected accounts, as the Connections popover lists them. `defaultOn` is the account's own "use it
	   without asking" setting (the chat only flips it); `status` "connected" means ready, "needs_reauth"
	   needs attention and is left out of the list. Four or more ready accounts make the popover wide, in two
	   columns. The icons are Lucide stand-ins for the brand logos the app draws. */
	accounts: [
		{ id: "google", name: "Google", icon: "mail", account: "anna.kovacs@example.com", caps: "Calendar, Contacts, Email, Files, Tasks", defaultOn: true, status: "connected" },
		{ id: "plex", name: "Plex", icon: "play", account: "Anna's server", caps: "Media", defaultOn: true, status: "connected" },
		{ id: "bosch", name: "Bosch eBike Flow", icon: "gauge", account: null, caps: "Cycling", defaultOn: false, status: "connected" },
		{ id: "github", name: "GitHub", icon: "git-branch", account: "anna-kovacs", caps: "Repositories", defaultOn: true, status: "connected" },
		{ id: "owntracks", name: "OwnTracks", icon: "globe", account: null, caps: "Location", defaultOn: true, status: "connected" },
		{ id: "onedrive", name: "OneDrive", icon: "hard-drive", account: null, caps: "Files", defaultOn: true, status: "needs_reauth" },
	],

	/* The "/" tray. "icon" is the row's icon (the same as the + menu uses for it); "run" names what the row
	   does (see runTray in composer.js). The "$" tray builds its rows from `skills` above. */
	commands: [
		{ token: "/model", icon: "cpu", label: "Model", desc: "Open the model picker.", run: "model" },
		{ token: "/style", icon: "wand-sparkles", label: "Style", desc: "Open the style picker.", run: "style" },
		{ token: "/think", icon: "brain", label: "Thinking", desc: "Toggle thinking for this reply.", run: "thinking" },
		{ token: "/attach", icon: "paperclip", label: "Attach file", desc: "Open the file attachment flow.", run: "attach" },
		{ token: "/document", icon: "library", label: "Document", desc: "Add a file from your Library.", run: "library" },
		{ token: "/skill", icon: "sparkles", label: "Skill", desc: "Browse skills with $.", run: "skills" },
		{ token: "/clear", icon: "circle-x", label: "Clear", desc: "Clear this draft.", run: "clear" },
	],

	/* What "Attach file" adds, one after the other. */
	attachSamples: [
		{ name: "notes-from-call.txt", icon: "file-text", meta: "4 KB" },
		{ name: "revenue-by-segment.csv", icon: "file-spreadsheet", meta: "18 KB" },
		{ name: "floor-plan.pdf", icon: "file", meta: "1.2 MB" },
	],

	/* The Library picker. */
	library: [
		{ id: "lib-1", name: "revenue-by-segment.csv", meta: "CSV · 18 KB", icon: "file-spreadsheet" },
		{ id: "lib-2", name: "q3-board-summary.md", meta: "Markdown · 6 KB", icon: "file-text" },
		{ id: "lib-3", name: "balatoni-koltsegvetes.csv", meta: "CSV · 9 KB", icon: "file-spreadsheet" },
	],

	/* The room-used ring and its card: the same three states and numbers as the Chat page (its demo-data.mjs).
	   `parts` is each part's share of the whole room, in percent, and adds up to `pct` (a part with 0 leaves the
	   bar and the legend). `summed` is how many earlier messages are summed up (that line is left out at 0).
	   Part ids match the card's markup: data-room-seg / data-room-row / data-room-val in index.html. */
	rings: {
		12: { pct: 12, level: "low", cost: "$0.31", lastReply: "$0.09", summed: 0, parts: { you: 3, alfy: 4, docs: 3, files: 0, memory: 2 } },
		64: { pct: 64, level: "mid", cost: "$2.55", lastReply: "$0.18", summed: 6, parts: { you: 17, alfy: 24, docs: 14, files: 5, memory: 4 } },
		92: { pct: 92, level: "high", cost: "$4.80", lastReply: "$0.22", summed: 14, parts: { you: 22, alfy: 38, docs: 20, files: 8, memory: 4 } },
	},

	/* What the pretend model answers, in turn. */
	replies: [
		"Here is the short version. Enterprise is about $3.1M of the $4.6M Q4 forecast, and the forecast still depends on the two open renewals. Self-serve adds roughly $1.5M if the holiday campaign lands. I kept every figure from the earlier answer and left the forecast marked as a forecast.",
		"Compared with last year, Q3 revenue grew 18%, mostly from enterprise. Mid-market is the one to watch: it is up 9%, but its renewals are slower. I can split this by region if that helps.",
		"Done. I merged the two paragraphs, kept the numbers and cut the line about the attached pack. Say the word if you want it shorter still.",
	],

	/* The chat thread behind the composer. "long" adds a follow-up so that editing the
	   earlier message deletes one later reply (the red line). */
	thread: {
		base: [
			{ who: "alfy", html: "<p>For Q4 we expect about $4.6M, with enterprise at roughly $3.1M. This is a forecast and depends on two renewals closing and on the holiday campaign for self-serve.</p><p>The analytics add-on is attaching to about 40% of new deals, and we propose to keep investing in the mid-market sales motion.</p>" },
			{ who: "you", id: "u1", time: "15:04", text: "Make it two sentences shorter and keep the numbers." },
			{ who: "alfy", html: "<p>Done. I removed the line about the attached pack and merged the retention sentence into the first paragraph. The figures are unchanged, and the Q4 forecast is still marked as a forecast.</p>" },
		],
		long: [
			{ who: "you", id: "u2", time: "15:06", text: "Now translate it into Hungarian." },
			{ who: "alfy", html: "<p>Rendben, itt a magyar változat: a negyedik negyedévben körülbelül 4,6 millió dollárra számítunk, ebből a nagyvállalati ügyfelek hozzávetőleg 3,1 milliót adnak. Ez előrejelzés.</p>" },
		],
	},

	/* The states of the brief. Text is what the composer holds. Thinking is on in every one of them: it is on
	   by default and lives in the + menu. */
	presets: {
		empty: {},
		typing: { text: "Please compare enterprise and self-serve revenue for Q3.\nKeep it to a short table.\nAnd mention the two renewals that are still open." },
		files: {
			text: "Summarize these for Thursday's board meeting.",
			skill: "meeting-recap",
			// in this order the skill and the first file share a row on a phone, where the chips take two rows
			attachments: [
				{ name: "q3-board-summary.md", icon: "file-text", meta: "6 KB" },
				{ name: "revenue-by-segment.csv", icon: "file-spreadsheet", meta: "18 KB" },
			],
		},
		/* a reply is streaming and the follow-up is typed, not yet sent: the one button says "Send follow-up" */
		streaming: { text: "Also add last year's numbers for comparison.", user: "Can you split that by region too?" },
		/* the same, after the follow-up was sent: it waits above the field and the button is Stop again */
		queued: { queued: "Also add last year's numbers for comparison.", user: "Can you split that by region too?" },
		editing: { thread: "long", editId: "u1" },
		keyboard: { text: "Please compare enterprise and self-serve revenue for Q3.\nKeep it to a short table.\nAnd mention the two renewals that are still open.", keyboard: true },
	},

	/* Home and a project page, drawn only as context around the composer. */
	home: {
		greeting: "Midweek, Anna. What's moving?",
		greetingShort: "Midweek. What's moving?",
		projects: [
			{ name: "Q3 Revenue Program", meta: "1 chat · active 1 hour ago" },
			{ name: "Balatoni nyaralás", meta: "4 chats · active 20 hours ago" },
			{ name: "Lakásfelújítás", meta: "1 chat · active 5 days ago" },
		],
		recent: [
			{ title: "Surprise gift ideas", when: "53 minutes ago", count: 2 },
			{ title: "Q3 Revenue Deep-Dive", when: "1 hour ago", count: 16 },
			{ title: "Heti menü és bevásárlólista", when: "4 hours ago", count: 4 },
		],
	},
	project: {
		name: "Q3 Revenue Program",
		meta: "1 chat · active 1 hour ago",
		placeholder: "Start a chat in Q3 Revenue Program...",
		chats: [{ title: "Q3 Revenue Deep-Dive", when: "1 hour ago", count: 16 }],
	},
};
