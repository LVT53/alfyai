/* Demo data for the "Navigation" mockup page: the person, the projects, the library files and
 * the chats. Nothing in this file runs; nav.js reads `window.NAV_DATA`. In the real app all of
 * this comes from the server.
 *
 * A chat is { id, title, hoursAgo, project, pinned, incognito }.
 *   - `hoursAgo` is how old the chat's last message is. nav.js turns it into "Today",
 *     "Yesterday", "Mon", "Oct 3" and the time groups of the project page.
 *   - `project` is a project id, or "" for a chat that belongs to no project.
 * "Recent" in the sidebar is every chat that is neither pinned nor in a project.
 */
(function () {
	"use strict";

	/* "Now" is Wednesday 18 November 2026, 15:30, so the time groups have something in every bucket. */
	const now = new Date(2026, 10, 18, 15, 30);

	/* ------------------------------------------------------------------ people and projects */
	const person = { name: "Anna Kovács", email: "anna.kovacs@example.com", initial: "A", version: "v2.3.0" };

	/* `files` are ids from `library`. Only the project with `hasPage: true` gets a project page. */
	const projects = [
		{ id: "balaton", name: "Balatoni nyaralás" },
		{ id: "renovation", name: "Lakásfelújítás" },
		{
			id: "q3",
			name: "Q3 Revenue Program",
			hasPage: true,
			instructions:
				"Answer as a finance analyst writing for the leadership team. Keep summaries to five bullet points and show every figure in USD.\n" +
				"Flag any number that is a forecast and not a result, and say which source it came from.",
			files: ["l-rev", "l-board"],
		},
	];

	/* ------------------------------------------------------------------ the library (Add from library) */
	const library = [
		{ id: "l-board", name: "q3-board-summary.md", kind: "Document", size: "12 KB" },
		{ id: "l-rev", name: "revenue-by-segment.csv", kind: "CSV", size: "48 KB" },
		{ id: "l-survey", name: "customer-survey-summary-q3.pdf", kind: "PDF", size: "2 pages" },
		{ id: "l-chart", name: "revenue-trend-chart.png", kind: "Picture", size: "96 KB" },
		{ id: "l-price", name: "pricing-notes.md", kind: "Document", size: "6 KB" },
		{ id: "l-onb", name: "onboarding-checklist.md", kind: "Document", size: "4 KB" },
		{ id: "l-house", name: "household-budget.csv", kind: "CSV", size: "9 KB" },
		{ id: "l-bal", name: "balatoni-koltsegvetes.csv", kind: "CSV", size: "14 KB" },
		{ id: "l-deck", name: "board-deck-draft.pdf", kind: "PDF", size: "1.4 MB" },
		{ id: "l-meet", name: "meeting-notes-2026-11-12.txt", kind: "Document", size: "3 KB" },
	];
	/* The Lucide icon for each kind of file. */
	const kindIcons = { Document: "file-text", CSV: "file-spreadsheet", PDF: "file", Picture: "image" };

	/* ------------------------------------------------------------------ chats */
	const chats = [];
	let nextId = 0;

	function addChat(title, hoursAgo, extra) {
		chats.push(Object.assign({ id: "c" + ++nextId, title: title, hoursAgo: hoursAgo, project: "", pinned: false, incognito: false }, extra));
	}
	/* Adds a batch of chats whose ages are spread evenly from `fromHours` to `toHours`. */
	function addSpread(titles, fromHours, toHours, extraFor) {
		titles.forEach(function (title, i) {
			const hoursAgo = titles.length === 1 ? fromHours : fromHours + ((toHours - fromHours) * i) / (titles.length - 1);
			addChat(title, hoursAgo, extraFor ? extraFor(title) : null);
		});
	}

	/* Loose chats: 59 of them, so "Show more" can be pressed twice and then once more to reach the end. */
	addSpread(
		["Surprise gift ideas", "Explain gradient descent simply", "Regex for Hungarian phone numbers"],
		1.2,
		9,
		function (title) {
			return title === "Surprise gift ideas" ? { incognito: true } : null;
		}
	);
	addSpread(["A mosógép hibakódja", "Sourdough starter troubleshooting", "Birthday party checklist", "Energy bill comparison"], 17, 36);
	addSpread(
		[
			"Kids' book recommendations",
			"Compare three laptops for photo editing",
			"Plan a three-day trip to Pécs",
			"Rewrite my cover letter for a UX role",
			"What does this error mean: ECONNRESET",
			"Hogyan főzzek rakott krumplit?",
			"Meal prep ideas for the week",
			"Explain compound interest with an example",
		],
		42,
		170
	);
	addSpread(
		[
			"Birthday message for Dóra",
			"Translate this email into Hungarian",
			"Names for a small bakery",
			"Stretching routine for desk work",
			"Summarise the new tenancy rules",
			"Houseplant keeps dropping leaves",
			"Draft a polite complaint to the landlord",
			"Quick Python script to rename files",
			"Gift budget for the holidays",
			"Szeptemberi iskolakezdés: tennivalók",
		],
		190,
		410
	);
	addSpread(
		[
			"Pasta sauce from pantry basics",
			"Help me understand my payslip",
			"How do vaccines train the immune system?",
			"Bike maintenance checklist",
			"Autumn wardrobe capsule",
			"Lecsó recept nagyival",
			"Compare phone plans",
			"Write a toast for a wedding",
			"SQL: top customers by month",
			"Kids' science experiments at home",
			"Plan a weekend in Vienna",
			"Fix a squeaky door hinge",
			"Mortgage overpayment calculator",
			"My cat won't use the litter box",
			"Reading list: economic history",
			"Template for weekly planning",
		],
		430,
		1150
	);
	addSpread(
		[
			"Back-to-school supply list",
			"How to start running again",
			"Rövid vers az évfordulóra",
			"Learn Hungarian verb tenses",
			"Fridge organisation tips",
			"Wi-Fi keeps dropping at night",
			"Slow cooker chili",
			"Tax deadline reminders",
			"Photo backup strategy",
			"Choosing a standing desk",
			"Tomato plants: yellow leaves",
			"Podcast ideas for beginners",
		],
		1180,
		1860
	);
	addSpread(
		["Summer salad ideas", "Sunscreen: what SPF do I need?", "Itinerary: Lake Balaton by bike", "Cold brew coffee ratio", "Fix a flat bike tire", "Camping checklist"],
		1900,
		2600
	);

	/* Pinned chats (the second one also belongs to the Q3 project, so its row shows the project name). */
	addChat("Heti menü és bevásárlólista", 2700, { id: "c_heti", pinned: true });
	addChat("Q3 Revenue Deep-Dive", 1.0, { id: "c_dd", project: "q3", pinned: true });

	/* Project chats. */
	[
		["Szállás a Balatonnál: összehasonlítás", 95],
		["Balatoni programok esőre", 330],
		["Utazás autóval vagy vonattal?", 520],
		["Csomaglista a nyaraláshoz", 700],
	].forEach(function (row) {
		addChat(row[0], row[1], { project: "balaton" });
	});
	addChat("Festék vagy tapéta a nappaliba?", 260, { project: "renovation" });
	[
		["Pricing page copy review", 22],
		["Churn cohort analysis", 28],
		["Board summary: first draft", 50],
		["Forecast assumptions for Q4", 70],
		["Segment revenue table cleanup", 96],
		["Renewals at risk: email draft", 120],
		["Sales ops questions", 140],
		["Customer survey summary", 160],
		["Enterprise pipeline review", 200],
		["Self-serve funnel drop-off", 230],
		["Discount policy options", 270],
		["Analytics add-on attach rate", 300],
		["Quarter-close checklist", 340],
		["Customer interview themes", 380],
		["Headcount plan vs revenue", 400],
		["Q3 kickoff notes", 445],
		["Revenue definitions glossary", 520],
		["Competitor pricing scan", 600],
		["Mid-market motion ideas", 700],
		["Churn reasons, coded", 800],
		["Renewal playbook outline", 900],
		["Q3 planning: targets", 1200],
		["Territory split proposal", 1300],
		["Forecast model v1", 1400],
	].forEach(function (row) {
		addChat(row[0], row[1], { project: "q3" });
	});

	window.NAV_DATA = { now: now, person: person, projects: projects, library: library, kindIcons: kindIcons, chats: chats };
})();
