/* Demo index and the pure search logic for the Search palette mock (no DOM).
 * The index is the seeded demo account's content: chats, memory, documents (documents, canvases,
 * slides, files, reports), pictures and videos, and apps. Ages are in minutes.
 * Ranking: a title match beats a body match; a title that starts with the query beats one that has the
 * word later; a title equal to the query wins outright. A title match on an App counts for more than
 * the same match on a file or a chat (there are few Apps, and a person who types one's name wants it).
 */
(function (global) {
	"use strict";
	var H = 60;
	var D = 1440;

	var SCOPES = [
		["all", "All"],
		["chats", "Chats"],
		["memory", "Memory"],
		["documents", "Documents"],
		["media", "Pictures & videos"],
		["apps", "Apps"],
	];
	var KIND_SCOPE = { chat: "chats", memory: "memory", doc: "documents", media: "media", app: "apps" };
	var KIND_W = { app: 10, chat: 2, doc: 0, media: 0, memory: -2 };
	var SUB_LABEL = { document: "Document", canvas: "Canvas", slides: "Slides", file: "File", report: "Report", picture: "Picture", video: "Video" };

	var ITEMS = [
		// ---- chats (text is the message the match would come from; role is who said it)
		{ id: "c-q3", kind: "chat", title: "Q3 Revenue Deep-Dive", project: "Q3 Revenue Program", age: 2 * D, role: "user",
			text: "Can you walk me through the Q3 revenue numbers by segment before the board meeting? I want enterprise first." },
		{ id: "c-fc", kind: "chat", title: "Q3 forecast sanity check", project: "Q3 Revenue Program", age: 6 * D, role: "assistant",
			text: "Revenue for Q3 closed at $4.2M, up 14% on last year. The Q4 forecast of $4.6M depends on two renewals closing." },
		{ id: "c-menu", kind: "chat", title: "Heti menü és bevásárlólista", age: 4 * H, role: "assistant",
			text: "Here is the weekly menu: Monday lentil soup, Tuesday chicken paprikash with nokedli. The shopping list is grouped by shop." },
		{ id: "c-balaton", kind: "chat", title: "Balatoni útiterv", project: "Balatoni nyaralás", age: 3 * D, role: "assistant",
			text: "Here is a Balaton sunset picture for the cover, and the trip budget split for four people." },
		{ id: "c-gift", kind: "chat", title: "Surprise gift ideas", age: 5 * D, role: "assistant",
			text: "A handmade photo book, a cooking class voucher or a day pass to the thermal spa would all make a lovely surprise." },
		{ id: "c-grad", kind: "chat", title: "Explain gradient descent simply", age: 9 * D, role: "assistant",
			text: "Imagine standing on a foggy hill and feeling the slope under your feet. Gradient descent takes a small step downhill, again and again." },
		{ id: "c-regex", kind: "chat", title: "Regex for Hungarian phone numbers", age: 15 * D, role: "assistant",
			text: "Use `^(?:\\+36|06)[ -]?(?:20|30|31|50|70)\\d{7}$` to match mobile numbers like +36 30 123 4567." },
		{ id: "c-wash", kind: "chat", title: "A mosógép hibakódja", age: 21 * D, role: "user",
			text: "A mosógép kijelzőjén E18 jelenik meg. Mit jelent ez, és mit tegyek?" },
		{ id: "c-sour", kind: "chat", title: "Sourdough starter troubleshooting", age: 30 * D, role: "assistant",
			text: "If your starter smells like nail polish remover, it is hungry. Feed it twice a day for a few days and keep it warm." },
		{ id: "c-bday", kind: "chat", title: "Birthday party checklist", age: 12 * D, role: "assistant",
			text: "Checklist: invitations, cake order, balloons, party bags, a playlist and a rainy-day plan indoors." },
		{ id: "c-energy", kind: "chat", title: "Energy bill comparison", age: 26 * D, role: "user",
			text: "Can you compare the two energy offers for the winter months? One has a fixed price for 24 months." },
		{ id: "c-books", kind: "chat", title: "Kids' book recommendations", age: 40 * D, role: "assistant",
			text: "For a six-year-old: The Gruffalo, Frog and Toad, and a Hungarian classic, Vuk." },

		// ---- documents (Document, Canvas, Slides, File, Report all sit under the Documents chip)
		{ id: "d-menu", kind: "doc", sub: "document", title: "Weekly menu", age: 4 * H, madeIn: "Heti menü és bevásárlólista",
			text: "# Weekly menu\n\n**Monday** lentil soup with fresh bread\n**Tuesday** chicken paprikash with nokedli\n**Wednesday** baked fish, boiled potatoes\n\n## Shopping list\n- onions, sweet paprika\n- flour, eggs" },
		{ id: "d-q3md", kind: "doc", sub: "file", title: "q3-board-summary.md", age: 3 * D, project: "Q3 Revenue Program", uploaded: true,
			text: "# Q3 board summary\n\nRevenue: $4.2M (+14% YoY)\n\n## Segments\n- Enterprise: $2.8M\n- SMB: $1.0M\n- Self-serve: $0.4M\n\n## Risks\nTwo large renewals are still open." },
		{ id: "d-revcsv", kind: "doc", sub: "file", title: "revenue-by-segment.csv", age: 3 * D, project: "Q3 Revenue Program", uploaded: true,
			text: "segment,amount_m\nEnterprise,2.8\nSMB,1.0\nSelf-serve,0.4" },
		{ id: "d-bridge", kind: "doc", sub: "canvas", title: "Q2 to Q3 revenue bridge", age: 2 * D, madeIn: "Q3 Revenue Deep-Dive",
			text: "Q2 revenue $3.7M, new logos +$0.4M, expansion +$0.3M, churn -$0.2M, Q3 revenue $4.2M" },
		{ id: "d-board", kind: "doc", sub: "slides", title: "Q3 board update", age: 1 * D, madeIn: "Q3 Revenue Deep-Dive",
			text: "Revenue $4.2M, up 14% year over year\nEnterprise leads growth, self-serve is flat\nTwo large renewals are still open" },
		{ id: "d-risk", kind: "doc", sub: "document", title: "Q3 risk register", age: 5 * D, madeIn: "Q3 Revenue Deep-Dive",
			text: "Two large renewals are still open and carry about $0.6M of Q4 revenue. A pricing change is planned for November." },
		{ id: "d-okr", kind: "doc", sub: "document", title: "Q3 targets and OKRs", age: 14 * D, project: "Q3 Revenue Program",
			text: "Grow the enterprise pipeline by 20%. Keep churn under 2%. Launch the analytics add-on in two regions." },
		{ id: "d-fc", kind: "doc", sub: "file", title: "q3-forecast.csv", age: 7 * D, project: "Q3 Revenue Program", uploaded: true,
			text: "month,forecast_m\nOct,1.4\nNov,1.5\nDec,1.7" },
		{ id: "d-int", kind: "doc", sub: "document", title: "Q3 customer interviews", age: 20 * D, madeIn: "Q3 forecast sanity check",
			text: "Customers like the analytics add-on. Two asked for a cheaper starter plan." },
		{ id: "d-balcsv", kind: "doc", sub: "file", title: "balatoni-koltsegvetes.csv", age: 8 * D, project: "Balatoni nyaralás", uploaded: true,
			text: "tétel,összeg\nszállás,210000\nétkezés,120000\nprogramok,60000" },
		{ id: "d-reno", kind: "doc", sub: "document", title: "Lakásfelújítás ütemterv", age: 10 * D, project: "Lakásfelújítás",
			text: "A konyha bontása május első hetében, a burkolás a második héten." },
		{ id: "d-energy", kind: "doc", sub: "report", title: "Energy bill comparison report", age: 27 * D, madeIn: "Energy bill comparison",
			text: "Provider A is 8% cheaper in winter. Provider B fixes the price for 24 months." },

		// ---- pictures and videos (thumb names a hidden <img data-thumb> in index.html: local placeholders)
		{ id: "m-rev", kind: "media", sub: "picture", title: "Revenue by segment chart", age: 2 * D, madeIn: "Q3 Revenue Deep-Dive", thumb: "revenue-chart" },
		{ id: "m-bal", kind: "media", sub: "picture", title: "Balaton sunset", age: 4 * D, madeIn: "Balatoni útiterv", thumb: "balaton-sunset" },
		{ id: "m-bday", kind: "media", sub: "picture", title: "Birthday party invitation", age: 11 * D, madeIn: "Birthday party checklist", thumb: "birthday-invite" },
		{ id: "m-walk", kind: "media", sub: "video", title: "Q3 revenue walkthrough", age: 1 * D, madeIn: "Q3 Revenue Deep-Dive", thumb: "q3-walkthrough", dur: "0:42" },
		{ id: "m-sour", kind: "media", sub: "video", title: "Sourdough rise timelapse", age: 29 * D, madeIn: "Sourdough starter troubleshooting", thumb: "sourdough-timelapse", dur: "0:10" },

		// ---- apps (text is the one-line description)
		{ id: "a-rev", kind: "app", title: "Revenue explorer", age: 7 * D, madeIn: "Q3 Revenue Deep-Dive", icon: "chart-column",
			text: "Filter Q3 revenue by segment and region." },
		{ id: "a-budget", kind: "app", title: "Budget splitter", age: 8 * D, madeIn: "Balatoni útiterv", icon: "coins",
			text: "Split the Balaton trip costs between four people." },
		{ id: "a-phone", kind: "app", title: "Phone number checker", age: 15 * D, madeIn: "Regex for Hungarian phone numbers", icon: "smartphone",
			text: "Check whether a Hungarian phone number is valid." },

		// ---- memory (the entry's own words are its title)
		{ id: "mem-1", kind: "memory", title: "Leading the Q3 revenue deep-dive for the board.", age: 2 * D },
		{ id: "mem-2", kind: "memory", title: "Prefers short answers with the numbers first.", age: 14 * D },
		{ id: "mem-3", kind: "memory", title: "Planning a Balaton trip in July with two kids.", age: 21 * D },
		{ id: "mem-4", kind: "memory", title: "Allergic to walnuts; keep them out of menus and recipes.", age: 35 * D },
	];

	// The last items opened, newest first: [id, minutes since it was opened].
	var RECENT = [["c-q3", 12], ["d-menu", 70], ["d-q3md", 1 * D], ["m-bal", 2 * D], ["a-rev", 3 * D],
		["c-balaton", 4 * D], ["m-walk", 5 * D], ["mem-1", 6 * D], ["d-bridge", 7 * D], ["a-budget", 8 * D]];

	/* ------------------------------------------------------------------ text helpers */
	function foldChar(ch) {
		var f = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
		return f.length ? f.charAt(0) : ch;
	}
	function fold(s) {
		var out = "";
		s = String(s);
		for (var i = 0; i < s.length; i++) out += foldChar(s.charAt(i));
		return out;
	}
	function esc(s) {
		return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	}
	function stripMd(s) {
		return String(s)
			.replace(/```[\s\S]*?```/g, " ")
			.replace(/`([^`]*)`/g, "$1")
			.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
			.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
			.replace(/^[ \t]{0,3}>[ \t]?/gm, "")
			.replace(/^[ \t]*[-*+][ \t]+/gm, "")
			.replace(/^[ \t]*\d+[.)][ \t]+/gm, "")
			.replace(/(\*\*|__)(.+?)\1/g, "$2")
			.replace(/\*([^*\n]+)\*/g, "$1")
			.replace(/\s+/g, " ")
			.trim();
	}
	function norm(s) {
		return fold(s).replace(/[^a-z0-9]/g, "");
	}
	function tokensOf(q) {
		return fold(q).split(/\s+/).filter(Boolean);
	}
	function ago(m) {
		if (m < 2) return "just now";
		if (m < 60) return m + " min ago";
		if (m < D) return Math.round(m / 60) + " h ago";
		var d = Math.round(m / D);
		if (d === 1) return "yesterday";
		if (d < 14) return d + " days ago";
		if (d < 60) return Math.round(d / 7) + " weeks ago";
		return Math.round(d / 30) + " months ago";
	}
	var STOP = /(^|\s)(és|and|the|of|a|az|to|in|for|with|by)\s*$/i;
	function shortTitle(t, max) {
		if (t.length <= max) return t;
		var cut = t.slice(0, max);
		var sp = cut.lastIndexOf(" ");
		if (sp > 6) cut = cut.slice(0, sp);
		cut = cut.replace(/[\s,;:·-]+$/, "").replace(STOP, "").replace(/[\s,;:·-]+$/, "");
		return cut + "…";
	}

	/* ------------------------------------------------------------------ the index */
	var BY_ID = {};
	ITEMS.forEach(function (it) {
		BY_ID[it.id] = it;
		it._t = fold(it.title);
		it._b = it.kind === "memory" ? "" : fold(stripMd(it.text || ""));
	});

	function titleScore(t, tok) {
		var i = t.indexOf(tok);
		if (i < 0) return 0;
		if (i === 0) return 48;
		return /[^a-z0-9]/.test(t.charAt(i - 1)) ? 36 : 22;
	}
	// -1: not a match (every word of the query must be somewhere in the title or the text)
	function score(it, toks, fq) {
		var s = 0;
		var titled = false;
		for (var k = 0; k < toks.length; k++) {
			var ts = titleScore(it._t, toks[k]);
			if (ts) titled = true;
			else if (it._b.indexOf(toks[k]) >= 0) ts = 10;
			else return -1;
			s += ts;
		}
		s = s / toks.length;
		if (it._t === fq) s += 40;
		else if (it._t.indexOf(fq) === 0) s += 12;
		if (titled) s += KIND_W[it.kind];
		s += Math.max(0, 6 - Math.log(1 + it.age / 60) / Math.LN2);
		return s;
	}
	function bodyHit(it, toks) {
		if (!it._b) return false;
		return toks.some(function (t) { return it._b.indexOf(t) >= 0; });
	}

	function search(q) {
		var toks = tokensOf(q);
		var fq = fold(q.trim().replace(/\s+/g, " "));
		var hits = [];
		var counts = { chats: 0, memory: 0, documents: 0, media: 0, apps: 0 };
		ITEMS.forEach(function (it) {
			var r = score(it, toks, fq);
			if (r < 0) return;
			hits.push({ item: it, score: r, toks: toks, bodyHit: bodyHit(it, toks) });
			counts[KIND_SCOPE[it.kind]]++;
		});
		hits.sort(function (a, b) {
			return b.score - a.score || a.item.age - b.item.age || (a.item.title < b.item.title ? -1 : 1);
		});
		return { q: q, toks: toks, hits: hits, counts: counts, total: hits.length };
	}

	/* ------------------------------------------------------------------ display helpers */
	// The text with the matches in <mark>; safe HTML. Matching ignores case and accents.
	function highlight(text, toks) {
		text = String(text);
		if (!toks || !toks.length) return esc(text);
		var f = fold(text);
		var ranges = [];
		toks.forEach(function (t) {
			if (!t) return;
			var i = 0;
			while ((i = f.indexOf(t, i)) >= 0) {
				ranges.push([i, i + t.length]);
				i += t.length;
			}
		});
		if (!ranges.length) return esc(text);
		ranges.sort(function (a, b) { return a[0] - b[0]; });
		var merged = [ranges[0]];
		for (var k = 1; k < ranges.length; k++) {
			var last = merged[merged.length - 1];
			if (ranges[k][0] <= last[1]) last[1] = Math.max(last[1], ranges[k][1]);
			else merged.push(ranges[k]);
		}
		var out = "";
		var pos = 0;
		merged.forEach(function (r) {
			out += esc(text.slice(pos, r[0])) + "<mark>" + esc(text.slice(r[0], r[1])) + "</mark>";
			pos = r[1];
		});
		return out + esc(text.slice(pos));
	}
	// One line of plain text around the first match, never Markdown syntax.
	function snippet(it, toks) {
		if (!it._b || !toks || !toks.length) return null;
		var plain = stripMd(it.text);
		var f = fold(plain);
		var first = -1;
		toks.forEach(function (t) {
			var i = f.indexOf(t);
			if (i >= 0 && (first < 0 || i < first)) first = i;
		});
		if (first < 0) return null;
		var start = Math.max(0, first - 24);
		if (start > 0) {
			var sp = plain.indexOf(" ", start);
			if (sp > -1 && sp < first) start = sp + 1;
		}
		var out = plain.slice(start, start + 150);
		return (start > 0 ? "…" : "") + highlight(out, toks) + (start + 150 < plain.length ? "…" : "");
	}
	// The first two lines of a document as plain text (a heading that repeats the title is skipped).
	function previewLines(it) {
		var tn = norm(it.title).replace(/md$/, "");
		return String(it.text || "")
			.split(/\n+/)
			.map(stripMd)
			.filter(function (l) { return l && norm(l) !== tn; })
			.slice(0, 2);
	}
	function iconFor(it) {
		if (it.kind === "chat") return "message-square";
		if (it.kind === "memory") return "brain";
		if (it.kind === "app") return it.icon || "app-window";
		if (it.kind === "media") return it.sub === "video" ? "video" : "image";
		if (it.sub === "canvas") return "square-pen";
		if (it.sub === "slides") return "presentation";
		if (it.sub === "report") return "scroll-text";
		if (it.sub === "file" && /\.csv$/.test(it.title)) return "file-spreadsheet";
		return "file-text";
	}
	// The one meta line: who, when, where. o.msg: the match was in a message; o.opened: minutes since opened.
	function metaLine(it, o) {
		o = o || {};
		var where = it.madeIn ? "made in " + shortTitle(it.madeIn, 16) : it.project || "";
		var parts;
		if (it.kind === "chat") {
			if (o.opened != null) parts = ["Chat", ago(o.opened), it.project];
			else if (o.msg) parts = [(it.role === "user" ? "You" : "Alfy") + " said", ago(it.age), it.project];
			else parts = ["Chat", ago(it.age), it.project];
		} else if (it.kind === "memory") {
			parts = ["Memory", o.opened != null ? ago(o.opened) : "said " + ago(it.age)];
		} else if (it.kind === "doc") {
			var verb = o.opened != null ? ago(o.opened) : (it.uploaded ? "uploaded " : "edited ") + ago(it.age);
			parts = [SUB_LABEL[it.sub], verb, where];
		} else if (it.kind === "media") {
			parts = [SUB_LABEL[it.sub], o.opened != null ? ago(o.opened) : ago(it.age), where];
		} else {
			parts = ["App", o.opened != null ? ago(o.opened) : ago(it.age), where];
		}
		return parts.filter(Boolean).join(" · ");
	}
	function recent() {
		return RECENT.map(function (r) { return { item: BY_ID[r[0]], opened: r[1], toks: [] }; });
	}

	global.SearchData = {
		SCOPES: SCOPES, KIND_SCOPE: KIND_SCOPE, ITEMS: ITEMS, BY_ID: BY_ID,
		search: search, highlight: highlight, snippet: snippet, previewLines: previewLines,
		metaLine: metaLine, iconFor: iconFor, recent: recent, esc: esc, shortTitle: shortTitle, fold: fold,
	};
})(window);
