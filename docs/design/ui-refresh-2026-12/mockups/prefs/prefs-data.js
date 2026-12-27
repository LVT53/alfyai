/* Demo data for the "prefs" mockup (Settings, Skills, Administration). Behaviour lives in prefs.js.
   Everything here is invented: the seeded demo account, Anna Kovács, and five made-up people. */
window.PREFS_DATA = (function () {
	"use strict";

	const PERSON = { name: "Anna Kovács", email: "anna.kovacs@example.com" };
	const INSTR = "Keep answers short. I use metric units and Hungarian dates.";

	/* ---- Settings: the sections of the one scrolling page, in the order of the index ---- */
	const SECTIONS = [
		{ id: "account", icon: "user", name: "Account", lede: "Your photo, name and sign-in." },
		{ id: "preferences", icon: "sliders-horizontal", name: "Preferences", lede: "Applies to every new chat." },
		{ id: "readaloud", icon: "volume-2", name: "Read aloud", lede: "Voices and speed for replies read out loud." },
		{ id: "assistant", icon: "sparkles", name: "Assistant", lede: "What Alfy learns and follows." },
		{ id: "activity", icon: "chart-column", name: "Your activity", lede: "Your own usage. Nobody else's." },
		{ id: "connections", icon: "plug", name: "Connections", lede: "Apps and services Alfy can use for you." },
		{ id: "privacy", icon: "shield", name: "Data & privacy", lede: "Take your data out, or clear it." },
	];

	/* ---- Skills: today's real choices are question policy none / ask_when_needed and source scope current_conversation / selected_sources_only ---- */
	const ASK = [["none", "Don't ask"], ["ask", "Ask if unsure"]];
	const SCOPE = [["chat", "This chat"], ["sources", "Only sources I pick"]];
	const MINE = [
		{ id: "u1", name: "Weekly menu planner", icon: "scroll-text", on: true, desc: "Plans dinners for the week and a matching shopping list.", instr: "Ask how many people are eating and about any allergies. Plan seven dinners with what is already in the fridge, then write a shopping list grouped by aisle. Keep every recipe under 40 minutes.", when: "Plan our dinners for next week\nWhat should we cook this week?", ask: "ask", scope: "chat" },
		{ id: "u2", name: "Energy bill checker", icon: "coins", on: true, desc: "Checks a bill for odd charges and compares it with last month.", instr: "Read the bill and list every charge. Flag anything new or higher than last month, and say what to ask the provider.", when: "Is this energy bill normal?\nCompare these two bills", ask: "none", scope: "sources" },
	];
	const HELPERS = [
		{ id: "h-plan", name: "Plan Critic", icon: "list-checks", on: true, desc: "Finds the weak spots in a plan before you commit.", instr: "Read the plan and list what could go wrong, what is missing and what is unclear. Rank the three biggest risks and suggest one fix for each.", when: "Poke holes in this plan\nWhat am I missing?", ask: "none", scope: "chat" },
		{ id: "h-doc", name: "Document Explainer", icon: "file-text", on: true, desc: "Explains a document in plain words, section by section.", instr: "Go through the document one section at a time. Say what each part means in plain words and flag anything to check before signing or acting.", when: "Explain this contract\nWhat does this letter mean?", ask: "none", scope: "chat" },
		{ id: "h-study", name: "Study Coach", icon: "book-open", on: true, desc: "Turns what you are learning into questions and a plan.", instr: "Ask what I am studying and when the exam is. Write short practice questions, check my answers and plan the days that are left.", when: "Help me study for Friday\nQuiz me on this chapter", ask: "ask", scope: "chat" },
		{ id: "h-buy", name: "Purchase Helper", icon: "tag", on: false, desc: "Compares options and says which one fits you best.", instr: "Ask what matters most, then compare the options side by side and recommend one. Say what you are unsure about.", when: "Which washing machine should I buy?\nCompare these two laptops", ask: "ask", scope: "chat" },
		{ id: "h-trans", name: "Translate & Rewrite", icon: "languages", on: true, desc: "Translates or rewrites a text and keeps your tone.", instr: "Translate or rewrite the text I give you. Keep my tone and meaning, and keep names and numbers exactly as they are.", when: "Translate this into Hungarian\nMake this email more polite", ask: "none", scope: "chat" },
		{ id: "h-appt", name: "Appointment Prep", icon: "calendar", on: true, desc: "Gets your questions and papers ready for an appointment.", instr: "Ask what the appointment is for. List the questions to ask, the papers to bring and what to write down during it.", when: "Prepare me for the dentist\nI have a school meeting on Monday", ask: "ask", scope: "chat" },
		{ id: "h-sheet", name: "Spreadsheet Builder", icon: "table", on: true, desc: "Builds a spreadsheet from a description or messy data.", instr: "Work out the columns needed, then build the sheet with formulas where they help. Say how each column is calculated.", when: "Make a budget sheet\nTurn this list into a table", ask: "none", scope: "sources" },
	];
	const CODES = ["7K2F-9QXD", "M4PA-83LW", "Z9CT-1HVE", "B6NR-5YUJ", "Q2DS-X7GA", "H8WM-4EKP", "T3LV-6BZC", "R5YA-J2NF"];

	/* ---- Administration: the index. A group has `items`; the rest are single items. `count` is optional.
	   Analytics is a group of five, like System (its old tab strip); it is drawn on the activity page, so a group
	   with `drawn` names the page that holds its panes. Same ids and words as that page. ---- */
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
				{ id: "memory", name: "Memory", lede: "Whether everybody's Memory is all right." },
				{ id: "diagnostics", name: "Diagnostics", lede: "What is running, what is not, and where requests go." },
			],
		},
		{ id: "users", icon: "users", name: "Users", lede: "Who can sign in, and what they can do.", count: 8 },
		{ id: "campaigns", icon: "megaphone", name: "Campaigns", lede: "Announcements and tours people see once." },
		{
			group: "Analytics",
			drawn: "Your activity and Analytics",
			items: [
				{ id: "overview", name: "Overview", lede: "Every account on this server. Admin only." },
				{ id: "by-model", name: "Usage by model", lede: "Which models people use, what they cost and how fast they answer." },
				{ id: "tools", name: "Tools & latency", lede: "What Alfy's tools do, and how long a reply takes to start." },
				{ id: "parallel", name: "Parallel API", lede: "Web search and page reading, against the free monthly credit." },
				{ id: "by-user", name: "By user", lede: "Who uses Alfy, and how much." },
			],
		},
	];

	/* System > General: today's two real settings, with their setting names */
	const GENERAL = {
		commands: { on: true, key: "COMPOSER_COMMAND_REGISTRY_ENABLED" },
		version: { value: "", key: "APP_VERSION_OVERRIDE" },
	};

	/* Users: `seen` is the line under the name; `twoStep` is the chip; `me` marks the signed-in admin. Made-up people. */
	const USERS = [
		{ id: "admin", name: "Admin User", email: "admin@local", admin: true, me: true, seen: "Just now", twoStep: false, messages: 12, chats: 6, model: "Meridian Reason", joined: "Dec 1, 2026", sessions: 6, pictureFilter: true },
		{ id: "anna", name: "Anna Kovács", email: "anna.kovacs@example.com", admin: false, seen: "8 min ago", twoStep: true, messages: 286, chats: 31, model: "Alfy", joined: "Sep 3, 2026", sessions: 2, pictureFilter: true },
		{ id: "bence", name: "Bence Szabó", email: "bence.szabo@example.com", admin: false, seen: "25 min ago", twoStep: false, messages: 9, chats: 3, model: "Alfy Quick", joined: "Nov 25, 2026", sessions: 1, pictureFilter: true },
		{ id: "dora", name: "Dóra Kiss", email: "dora.kiss@example.com", admin: false, seen: "54 min ago", twoStep: true, messages: 43, chats: 22, model: "Northwind Large", joined: "Sep 10, 2026", sessions: 0, pictureFilter: true },
		{ id: "eszter", name: "Eszter Nagy", email: "eszter.nagy@example.com", admin: false, seen: "6 h ago", twoStep: false, messages: 30, chats: 12, model: "Alfy", joined: "Oct 2, 2026", sessions: 1, pictureFilter: false },
		{ id: "gabor", name: "Gábor Tóth", email: "gabor.toth@example.com", admin: true, seen: "2 days ago", twoStep: true, messages: 18, chats: 7, model: "Alfy Thorough", joined: "Sep 3, 2026", sessions: 0, pictureFilter: true },
		{ id: "lili", name: "Lili Horváth", email: "lili.horvath@example.com", admin: false, seen: "2 days ago", twoStep: false, messages: 6, chats: 2, model: "Alfy Quick", joined: "Nov 14, 2026", sessions: 0, pictureFilter: true },
		{ id: "marton", name: "Márton Varga", email: "marton.varga@example.com", admin: false, seen: "3 days ago", twoStep: false, messages: 27, chats: 9, model: "Alfy", joined: "Oct 19, 2026", sessions: 0, pictureFilter: true },
	];

	return { PERSON, INSTR, SECTIONS, ASK, SCOPE, MINE, HELPERS, CODES, ADMIN_INDEX, GENERAL, USERS };
})();
