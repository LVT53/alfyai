/* Demo data for the "activity" mockup: Your activity (Anna Kovács) and Administration > Analytics.

   Everything here is invented: the seeded demo account, Anna Kovács, and seven made-up people. The shapes
   follow the app's AnalyticsResponse (messages, conversations, tokens, cost, byModel, byProvider, monthly),
   so the real components can take the same fields. The demo's "today" is Wednesday 16 December 2026.

   This file holds numbers and the small helpers that turn them into per-period rows (a month's rows are the
   all-time rows split by fixed shares). It draws nothing; activity.js does that. */
window.ACTIVITY_DATA = (function () {
	"use strict";

	/* ---------------------------------------------------------------- the demo's calendar */
	const TODAY = { year: 2026, month: "2026-12", weekStart: "2026-12-14" };
	// oldest first: the order MonthNav steps through. "all" is the period past the newest edge.
	const MONTHS = ["2026-09", "2026-10", "2026-11", "2026-12"];
	const CURRENT_MONTH = "2026-12";

	/* ---------------------------------------------------------------- helpers */
	// Split `total` over `weights` so the parts add up to the total exactly (largest remainder).
	// `step` is the unit of the parts: 1 for counts, 0.01 for dollars.
	function allocate(total, weights, step) {
		step = step || 1;
		const units = Math.round(total / step);
		const sum = weights.reduce((a, b) => a + b, 0);
		const raw = weights.map((w) => (units * w) / sum);
		const parts = raw.map(Math.floor);
		let left = units - parts.reduce((a, b) => a + b, 0);
		raw
			.map((r, i) => [r - Math.floor(r), i])
			.sort((a, b) => b[0] - a[0])
			.forEach((p) => {
				if (left > 0) {
					parts[p[1]] += 1;
					left -= 1;
				}
			});
		return parts.map((p) => Math.round(p * step * 100) / 100);
	}
	const sum = (list, key) => list.reduce((a, r) => a + (key ? r[key] : r), 0);

	/* ================================================================ YOUR ACTIVITY (Anna) */

	// What the Settings summary and the full view both read: one row per month.
	const PERSON_MONTHS = {
		"2026-09": { messages: 41, conversations: 5, cost: 0.38, tokens: 14200, output: 4300, reasoning: 900 },
		"2026-10": { messages: 118, conversations: 12, cost: 1.12, tokens: 41300, output: 12400, reasoning: 3400 },
		"2026-11": { messages: 209, conversations: 24, cost: 2.71, tokens: 88900, output: 27100, reasoning: 8100 },
		"2026-12": { messages: 286, conversations: 31, cost: 3.4, tokens: 131444, output: 40200, reasoning: 12600 },
	};

	// The models, with the provider that runs them. `status` is what the admin table shows.
	const MODELS = [
		{ id: "alfy", name: "Alfy", provider: "Alfy", status: "active", p50: 801, p90: 1188, gen: 3024, reasoning: 120 },
		{ id: "alfy-quick", name: "Alfy Quick", provider: "Alfy", status: "active", p50: 412, p90: 690, gen: 1480, reasoning: 0 },
		{ id: "nw-large", name: "Northwind Large", provider: "Northwind AI", status: "active", p50: 844, p90: 1231, gen: 3235, reasoning: 0 },
		{ id: "nw-fast", name: "Northwind Fast", provider: "Northwind AI", status: "active", p50: 758, p90: 1231, gen: 2766, reasoning: 0 },
		{ id: "meridian", name: "Meridian Reason", provider: "Meridian", status: "active", p50: 1620, p90: 2840, gen: 5410, reasoning: 640 },
		{ id: "orion", name: "Orion Mini", provider: "Orion", status: "disabled", p50: 520, p90: 910, gen: 2100, reasoning: 0 },
	];
	// Models no provider offers any more: shown only when "Show retired" is on.
	const RETIRED = [
		{ id: "nw-classic", name: "Northwind Classic", provider: "Northwind AI", status: "removed", calls: 62, tokens: 21840, cost: 0.19, p50: 910, p90: 1460, gen: 3880, reasoning: 0 },
		{ id: "meridian-lite", name: "Meridian Lite", provider: "Meridian", status: "removed", calls: 27, tokens: 9210, cost: 0.06, p50: 640, p90: 1120, gen: 2200, reasoning: 0 },
	];

	// How Anna's numbers split over the models (calls, tokens, cost), the same every month.
	const PERSON_SHARES = {
		calls: [0.46, 0.24, 0.09, 0.09, 0.1, 0.02],
		tokens: [0.52, 0.14, 0.15, 0.08, 0.09, 0.02],
		cost: [0.58, 0.06, 0.17, 0.05, 0.12, 0.02],
	};
	const CALLS_PER_MESSAGE = 1.17; // a message can start more than one model call

	// Anna's totals for a period key: a month ("2026-12") or "all".
	function personTotals(key) {
		const keys = key === "all" ? MONTHS : [key];
		const t = { messages: 0, conversations: 0, cost: 0, tokens: 0, output: 0, reasoning: 0, calls: 0 };
		keys.forEach((k) => {
			const m = PERSON_MONTHS[k];
			t.messages += m.messages;
			t.conversations += m.conversations;
			t.cost += m.cost;
			t.tokens += m.tokens;
			t.output += m.output;
			t.reasoning += m.reasoning;
			t.calls += Math.round(m.messages * CALLS_PER_MESSAGE);
		});
		t.cost = Math.round(t.cost * 100) / 100;
		return t;
	}

	// Anna's model rows for a period: the totals split by the shares, so the rows add up to the headline.
	function personModels(key) {
		const t = personTotals(key);
		const calls = allocate(t.calls, PERSON_SHARES.calls);
		const tokens = allocate(t.tokens, PERSON_SHARES.tokens);
		const cost = allocate(t.cost, PERSON_SHARES.cost, 0.01);
		return MODELS.map((m, i) => ({ id: m.id, name: m.name, provider: m.provider, calls: calls[i], tokens: tokens[i], cost: cost[i] }));
	}

	// The token charts: oldest first, the last point is the period still running.
	// 12 weeks (the weeks add up to the months below), 4 months, 1 year.
	const WEEK_TOKENS = [6200, 7900, 9100, 8600, 9500, 16800, 24100, 22700, 25300, 38100, 61800, 31544];
	const MONTH_TOKENS = MONTHS.map((k) => PERSON_MONTHS[k].tokens);
	const YEAR_TOKENS = [[2026, MONTHS.reduce((a, k) => a + PERSON_MONTHS[k].tokens, 0)]];

	/* ================================================================ ADMINISTRATION > ANALYTICS */

	// Every account on the server, all time. Anna's row comes from her months above, so the two views agree.
	const USERS = [
		{ id: "anna", name: "Anna Kovács", email: "anna.kovacs@example.com", messages: 654, conversations: 72, calls: 0, tokens: 275844, cost: 7.61 },
		{ id: "dora", name: "Dóra Kiss", email: "dora.kiss@example.com", messages: 412, conversations: 58, calls: 488, tokens: 201300, cost: 5.12 },
		{ id: "eszter", name: "Eszter Nagy", email: "eszter.nagy@example.com", messages: 301, conversations: 41, calls: 352, tokens: 143900, cost: 3.64 },
		{ id: "marton", name: "Márton Varga", email: "marton.varga@example.com", messages: 244, conversations: 33, calls: 281, tokens: 118700, cost: 2.97 },
		{ id: "gabor", name: "Gábor Tóth", email: "gabor.toth@example.com", messages: 163, conversations: 19, calls: 190, tokens: 91500, cost: 2.38 },
		{ id: "admin", name: "Admin User", email: "admin@local", messages: 92, conversations: 21, calls: 140, tokens: 64800, cost: 1.46 },
		{ id: "bence", name: "Bence Szabó", email: "bence.szabo@example.com", messages: 38, conversations: 7, calls: 44, tokens: 15200, cost: 0.31 },
		{ id: "lili", name: "Lili Horváth", email: "lili.horvath@example.com", messages: 14, conversations: 3, calls: 17, tokens: 5100, cost: 0.09 },
	];
	// How the other people's all-time numbers fall over the four months (the server grew).
	const MONTH_SHARE = [0.05, 0.15, 0.33, 0.47];
	// Lili has not used it this month.
	const INACTIVE_THIS_MONTH = ["lili"];

	// One row per person for a period key, the all-time numbers split over the months.
	function userRows(key) {
		return USERS.map((u) => {
			if (u.id === "anna") {
				const t = personTotals(key);
				return { id: u.id, name: u.name, email: u.email, messages: t.messages, conversations: t.conversations, calls: t.calls, tokens: t.tokens, cost: t.cost };
			}
			// someone who has not used it this month has no share of this month, so the months still add up
			const weights = INACTIVE_THIS_MONTH.indexOf(u.id) >= 0 ? MONTH_SHARE.map((w, i) => (MONTHS[i] === CURRENT_MONTH ? 0 : w)) : MONTH_SHARE;
			const pick = (total, step) => (key === "all" ? total : allocate(total, weights, step)[MONTHS.indexOf(key)]);
			return { id: u.id, name: u.name, email: u.email, messages: pick(u.messages), conversations: pick(u.conversations), calls: pick(u.calls), tokens: pick(u.tokens), cost: pick(u.cost, 0.01) };
		});
	}

	// How the system's numbers split over the models.
	const SYSTEM_SHARES = {
		calls: [0.38, 0.21, 0.13, 0.12, 0.13, 0.03],
		tokens: [0.44, 0.12, 0.18, 0.1, 0.13, 0.03],
		cost: [0.52, 0.05, 0.2, 0.07, 0.14, 0.02],
	};

	// The server's totals for a period: the people added up.
	function systemTotals(key) {
		const rows = userRows(key);
		const active = rows.filter((r) => r.messages > 0).length;
		return {
			messages: sum(rows, "messages"),
			conversations: sum(rows, "conversations"),
			calls: sum(rows, "calls"),
			tokens: sum(rows, "tokens"),
			cost: Math.round(sum(rows, "cost") * 100) / 100,
			activeUsers: active,
			accounts: USERS.length,
		};
	}

	// The server's model rows for a period (active and disabled; retired ones are kept apart).
	function systemModels(key) {
		const t = systemTotals(key);
		const calls = allocate(t.calls, SYSTEM_SHARES.calls);
		const tokens = allocate(t.tokens, SYSTEM_SHARES.tokens);
		const cost = allocate(t.cost, SYSTEM_SHARES.cost, 0.01);
		return MODELS.map((m, i) => ({
			id: m.id, name: m.name, provider: m.provider, status: m.status,
			calls: calls[i], tokens: tokens[i], cost: cost[i],
			p50: calls[i] ? m.p50 : null, p90: calls[i] ? m.p90 : null, gen: calls[i] ? m.gen : null, reasoning: m.reasoning,
		}));
	}
	function systemRetired(key) {
		const f = key === "all" ? 1 : MONTH_SHARE[MONTHS.indexOf(key)];
		return RETIRED.map((r) => Object.assign({}, r, { calls: Math.round(r.calls * f), tokens: Math.round(r.tokens * f), cost: Math.round(r.cost * f * 100) / 100 }));
	}

	// Cost by month, for the Overview chart. The months add up to the all-time cost.
	function monthlyCost() {
		return MONTHS.map((k) => ({ month: k, cost: systemTotals(k).cost }));
	}

	/* ---------------------------------------------------------------- Tools & latency */
	// All time. A month's rows are these split by MONTH_SHARE.
	const TOOLS = [
		{ name: "web_search", calls: 612, failed: 0.031, cached: 0.41, p50: 1420 },
		{ name: "memory_search", calls: 402, failed: 0.005, cached: 0.63, p50: 210 },
		{ name: "fetch_url", calls: 288, failed: 0.069, cached: 0.12, p50: 2310 },
		{ name: "read_document", calls: 244, failed: 0.012, cached: 0, p50: 640 },
		{ name: "run_code", calls: 133, failed: 0.09, cached: 0, p50: 3100 },
		{ name: "make_image", calls: 61, failed: 0.049, cached: 0, p50: 18400 },
		{ name: "ask_user", calls: 37, failed: 0, cached: 0, p50: 15200 },
		{ name: "save_document", calls: 29, failed: 0.034, cached: 0, p50: 880 },
	];
	const COMMANDS = [
		{ name: "research_web", kind: "click", uses: 46 },
		{ name: "Plan Critic", kind: "skill", uses: 38 },
		{ name: "/project", kind: "command", uses: 27 },
		{ name: "Weekly menu planner", kind: "skill", uses: 19 },
		{ name: "export_pdf", kind: "click", uses: 12 },
	];
	// Latency by how long the prompt was, smallest first (today's table sorts the labels as text).
	const LATENCY = [
		{ bucket: "<10k", turns: 1402, p50: 801, p90: 1188, reasoning: 0 },
		{ bucket: "10-30k", turns: 611, p50: 1180, p90: 2310, reasoning: 42 },
		{ bucket: "30-60k", turns: 204, p50: 2040, p90: 4260, reasoning: 118 },
		{ bucket: "60-120k", turns: 71, p50: 3900, p90: 8100, reasoning: 260 },
		{ bucket: ">120k", turns: 8, p50: 7300, p90: 14900, reasoning: 410 },
	];

	/* ---------------------------------------------------------------- Parallel API (web search) */
	const PARALLEL = {
		allowance: 5.0, // the monthly free credit, in dollars
		months: {
			"2026-09": { turbo: 18, extract: 8, images: 0, list: 0.18 },
			"2026-10": { turbo: 39, extract: 17, images: 4, list: 0.52 },
			"2026-11": { turbo: 74, extract: 33, images: 17, list: 1.21 },
			"2026-12": { turbo: 81, extract: 38, images: 20, list: 1.84 },
		},
		trackingSince: "2026-12-01", // picture-search tracking began here, so December is partly covered
		// Chat pictures for the current month
		pictures: { turns: 311, searched: 20, attempts: 20, extra: 4, empty: 3, failed: 1, candidates: 142, shown: 58, loaded: 51, loadFailed: 3, listMicros: 100000, extraListMicros: 20000, sharedListMicros: 1840000, extraMetered: 4, imageCalls: 20 },
	};

	/* ---------------------------------------------------------------- the chrome around the pages */
	const PERSON = { name: "Anna Kovács", email: "anna.kovacs@example.com" };
	// Settings' sections, in the order of the index (the Settings page owns their content)
	const SETTINGS_SECTIONS = [
		{ id: "account", icon: "user", name: "Account", lede: "Your photo, name and sign-in." },
		{ id: "preferences", icon: "sliders-horizontal", name: "Preferences", lede: "Applies to every new chat." },
		{ id: "readaloud", icon: "volume-2", name: "Read aloud", lede: "Voices and speed for replies read out loud." },
		{ id: "assistant", icon: "sparkles", name: "Assistant", lede: "What Alfy learns and follows." },
		{ id: "activity", icon: "chart-column", name: "Your activity", lede: "Your own usage. Nobody else's." },
		{ id: "connections", icon: "plug", name: "Connections", lede: "Apps and services Alfy can use for you." },
		{ id: "privacy", icon: "shield", name: "Data & privacy", lede: "Take your data out, or clear it." },
	];
	// The Administration index. Analytics is a group of five (its old tab strip), like System.
	const ADMIN_INDEX = [
		{
			group: "System",
			items: [
				{ id: "general", name: "General", lede: "The two settings that belong to the app itself." },
				{ id: "models", name: "Models & providers", lede: "Which models Alfy can use, and who runs them." },
				{ id: "ai-tasks", name: "AI tasks", lede: "The helper jobs behind titles, summaries and memory." },
				{ id: "integrations", name: "Integrations & keys", lede: "Search, reading documents and pictures, and the keys they use." },
				{ id: "limits", name: "Limits", lede: "How much each person can use." },
				{ id: "skills", name: "Skills", lede: "The built-in helpers everyone gets.", count: 7 },
				{ id: "advanced", name: "Advanced", lede: "Every other setting, for when you know what you are changing.", count: 92 },
				{ id: "diagnostics", name: "Diagnostics", lede: "What is running, what is not, and where requests go." },
			],
		},
		{ id: "users", icon: "users", name: "Users", lede: "Who can sign in, and what they can do.", count: 8 },
		{ id: "campaigns", icon: "megaphone", name: "Campaigns", lede: "Announcements and tours people see once." },
		{
			group: "Analytics",
			items: [
				{ id: "overview", name: "Overview", lede: "Every account on this server. Admin only." },
				{ id: "by-model", name: "Usage by model", lede: "Which models people use, what they cost and how fast they answer." },
				{ id: "tools", name: "Tools & latency", lede: "What Alfy's tools do, and how long a reply takes to start." },
				{ id: "parallel", name: "Parallel API", lede: "Web search and page reading, against the free monthly credit." },
				{ id: "by-user", name: "By user", lede: "Who uses Alfy, and how much." },
			],
		},
	];

	return {
		TODAY, MONTHS, CURRENT_MONTH, PERSON, SETTINGS_SECTIONS, ADMIN_INDEX,
		MODELS, RETIRED, PARALLEL, TOOLS, COMMANDS, LATENCY, USERS, MONTH_SHARE,
		WEEK_TOKENS, MONTH_TOKENS, YEAR_TOKENS,
		allocate, personTotals, personModels, userRows, systemTotals, systemModels, systemRetired, monthlyCost,
	};
})();
