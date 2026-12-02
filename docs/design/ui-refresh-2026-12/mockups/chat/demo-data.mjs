// Demo data for the "chat" mockup page: what the server would send, kept apart from markup and behaviour.
// build.mjs reads this file; it writes the model list into the markup and the room-used numbers into a
// JSON block that page.js reads. Change a number here, run `node build.mjs`, nothing else needs touching.

/* ------------------------------------------------------------------ room used (the ring beside the composer)
   The three states of the "How full" switch. `parts` is each part's share of the whole room, in percent, and
   adds up to `pct` (a part with 0 is left out of the bar and the legend). `summed` is how many earlier
   messages have been summed up so far (the line under the legend is left out when it is 0). */
export const ROOM_LEVELS = {
	12: {
		pct: 12,
		level: "low",
		cost: "$0.31",
		lastReply: "$0.09",
		parts: { you: 3, alfy: 4, docs: 3, files: 0, memory: 2 },
		summed: 0,
	},
	64: {
		pct: 64,
		level: "mid",
		cost: "$2.55",
		lastReply: "$0.18",
		parts: { you: 17, alfy: 24, docs: 14, files: 5, memory: 4 },
		summed: 6,
	},
	92: {
		pct: 92,
		level: "high",
		cost: "$4.80",
		lastReply: "$0.22",
		parts: { you: 22, alfy: 38, docs: 20, files: 8, memory: 4 },
		summed: 14,
	},
};

/* What fills the room, in the order the bar and the legend draw it. `ramp` is the kit's ramp colour
   (`ramp-1` ... `ramp-7`) the part takes in the bar and beside its legend row: two clays for the
   conversation, three greys for what was added to it. */
export const ROOM_PARTS = [
	{ id: "you", label: "Your messages", ramp: 1 },
	{ id: "alfy", label: "Alfy's replies", ramp: 2 },
	{ id: "docs", label: "Documents", ramp: 5 },
	{ id: "files", label: "Files Alfy made", ramp: 6 },
	{ id: "memory", label: "Memory", ramp: 7 },
];

/* ------------------------------------------------------------------ models (the guide and the composer's model trigger)
   Same shape as today's ModelProvider / ProviderModel (src/lib/client/api/models.ts), trimmed to what the
   mock shows:
     - `icon`     the provider's icon (an admin upload in the app: iconUrl). A model without its own icon uses
                  its provider's; with neither, the app draws the model's first letter in a bordered box.
     - `region`   two-letter processing-region code (processingRegionCode). The flag is built from it,
                  exactly as the app does (regionCodeToFlag in src/lib/services/processing-region.ts).
     - `policy`   the provider's privacy policy link (privacyPolicyUrl): the only link a provider has today.
     - `good`, `speed`, `cost`  plain-words notes the admin types (the guide's notes today). */
export const PROVIDERS = [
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
];

export const CURRENT_MODEL = "Alfy 1";

/* ------------------------------------------------------------------ the sidebar's lists (the same in every frame)
   `sub` is the project a pinned chat belongs to, `count` the number beside a project, `incognito` marks
   a chat that is not kept, `hidden` is how many more "Show more" would add. */
export const SIDEBAR = {
	pinned: [{ title: "Heti menü és bevásárlólista" }, { title: "Q3 Revenue Deep-Dive", sub: "Q3 Revenue Program", current: true }],
	projects: [
		{ title: "Balatoni nyaralás", count: 4 },
		{ title: "Lakásfelújítás", count: 1 },
		{ title: "Q3 Revenue Program" },
	],
	recent: [
		{ title: "Surprise gift ideas", incognito: true },
		{ title: "Explain gradient descent simply" },
		{ title: "Regex for Hungarian phone numbers" },
		{ title: "A mosógép hibakódja" },
		{ title: "Sourdough starter troubleshooting" },
		{ title: "Birthday party checklist" },
		{ title: "Energy bill comparison" },
		{ title: "Kids' book recommendations" },
	],
	hidden: 5,
};

/* The chat header: the project, then the chat (the desktop top line and the phone header's two-line title). */
export const CURRENT_CHAT = { project: "Q3 Revenue Program", title: "Q3 Revenue Deep-Dive" };
