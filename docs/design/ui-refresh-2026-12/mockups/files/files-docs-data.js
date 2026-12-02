/* Demo data for Knowledge → Documents. Data only: behaviour lives in files-docs.js.
   Loads after files.js (it needs FL.img) and before files-docs.js.
   The demo "now" is Thu 10 Dec 2026, 14:30; every `t` below is a timestamp counted from it. */
(function () {
	"use strict";
	var FL = window.FL;
	if (!FL) return;

	var HOUR = 3600e3;
	var NOW = new Date(2026, 11, 10, 14, 30).getTime();
	// a day in November or December 2026 at 10:00 (month is 0-based: 11 = December)
	function at(month, day) { return new Date(2026, month, day, 10, 0).getTime(); }
	// a name too long for one line, to prove it wraps to two lines and never squeezes the row
	var LONG_NAME = "q3-board-summary-with-appendix-and-regional-breakdown-final-v2-reviewed-by-finance.md";

	FL.docsData = {
		now: NOW,
		hour: HOUR,

		/* The Knowledge Base's sections, in the order of the index (today's tab order).
		   Memory's count is the sum of the subject cards on today's Memory tab (3+4+3+1+2+2+1).
		   Documents' count is not stored: it is the length of the library, and follows uploads and deletes. */
		sections: [
			{ id: "memory", label: "Memory", icon: "brain", count: 16, lede: "What Alfy remembers about you." },
			{ id: "documents", label: "Documents", icon: "file-text", lede: "Files you uploaded and files Alfy made." }
		],
		// the pane the page opens on (today's Documents tab is the default too)
		defaultSection: "documents",
		memoryStub: { title: "Memory stays as it is today", text: "This page only redesigns Documents." },

		/* kind: document | canvas | app | image | video | file. `verb` is what happened last; `who` says by whom (documents and canvases). */
		items: [
			{ id: 1, kind: "document", name: "Q3 revenue deep-dive: board summary", t: NOW - 4 * HOUR, verb: "changed", who: "Alfy", project: "Q3 Revenue Program" },
			{ id: 2, kind: "file", ext: "md", name: "q3-board-summary.md", bytes: 3277, t: at(11, 9), verb: "uploaded", project: "Q3 Revenue Program" },
			{ id: 3, kind: "file", ext: "md", name: LONG_NAME, bytes: 18432, t: at(11, 8), verb: "uploaded", project: "Q3 Revenue Program" },
			{ id: 4, kind: "image", ext: "jpg", name: "Balaton at sunrise", bytes: 1468006, t: at(11, 8), verb: "made", project: "Balatoni nyaralás", thumb: FL.img.thumbBalaton, src: FL.img.photo },
			{ id: 5, kind: "file", ext: "csv", name: "revenue-by-segment.csv", bytes: 12288, t: at(11, 7), verb: "uploaded", project: "Q3 Revenue Program" },
			{ id: 6, kind: "file", ext: "csv", name: "balatoni-koltsegvetes.csv", bytes: 176, t: at(11, 4), verb: "made", project: "Balatoni nyaralás" },
			{ id: 7, kind: "canvas", name: "Lakásfelújítás: room plan", t: at(11, 3), verb: "changed", who: "you", project: "Lakásfelújítás" },
			{ id: 8, kind: "app", name: "Balaton cost tracker", t: at(11, 2), verb: "made", project: "Balatoni nyaralás" },
			{ id: 9, kind: "file", ext: "pdf", name: "energy-bill-2026.pdf", bytes: 217088, t: at(11, 1), verb: "uploaded" },
			{ id: 10, kind: "document", name: "Heti menü és bevásárlólista", t: at(11, 1), verb: "changed", who: "you" },
			{ id: 11, kind: "file", ext: "pdf", name: "customer-survey-summary-q3.pdf", bytes: 98304, t: at(10, 30), verb: "uploaded", project: "Q3 Revenue Program" },
			{ id: 12, kind: "image", ext: "png", name: "Kitchen tile ideas", bytes: 901120, t: at(10, 24), verb: "made", project: "Lakásfelújítás", thumb: FL.img.thumbTiles, src: FL.img.photo },
			{ id: 13, kind: "file", ext: "pdf", name: "washing-machine-manual.pdf", bytes: 1887436, t: at(10, 12), verb: "uploaded" },
			{ id: 14, kind: "document", name: "Birthday party checklist", t: at(10, 9), verb: "changed", who: "Alfy" },
			{ id: 15, kind: "file", ext: "docx", name: "kids-book-list.docx", bytes: 34816, t: at(9, 21), verb: "uploaded" },
			{ id: 16, kind: "file", ext: "txt", name: "sourdough-notes.txt", bytes: 2048, t: at(9, 14), verb: "uploaded" },
			{ id: 17, kind: "file", ext: "xlsx", name: "sales-forecast-2026.xlsx", bytes: 90112, t: at(8, 29), verb: "uploaded", project: "Q3 Revenue Program" },
			{ id: 18, kind: "file", ext: "md", name: "regex-cheatsheet.md", bytes: 4096, t: at(8, 12), verb: "made" }
		],

		/* The Filter's kinds, as [id, label]; the labels follow the Guide. */
		kinds: [["document", "Documents"], ["canvas", "Canvases"], ["app", "Apps"], ["image", "Pictures"], ["video", "Videos"], ["file", "Files"]],

		/* The empty state of a list filtered to one kind: [title, one line]. */
		emptyStates: {
			document: ["No documents yet", "Documents Alfy writes with you will show here."],
			canvas: ["No canvases yet", "Canvases you and Alfy draw together will show here."],
			app: ["No apps yet", "Apps Alfy builds for you will show here."],
			image: ["No pictures yet", "Pictures Alfy makes in your chats will show here."],
			video: ["No videos yet", "Videos Alfy makes in your chats will show here."],
			file: ["No files yet", "Files you upload, and files Alfy makes, will show here."]
		},

		/* The tile icon of every kind that is not a file (a file's icon follows its type: FL.TYPES). */
		kindIcon: { document: "square-pen", canvas: "layout-grid", app: "app-window", image: "image", video: "video" },

		/* What Upload adds, one after the other: [name, type, bytes]. */
		uploads: [["invoice-november.pdf", "pdf", 151552], ["notes-from-the-call.txt", "txt", 3072], ["balaton-route.csv", "csv", 1024]]
	};
})();
