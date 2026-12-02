/* The Board mockup: demo content and the words. Synthetic only: Anna Kovács's board "Balaton weekend" (in the chat
   "Long weekend at Balaton", project "Balatoni nyaralás", the same chat as the Document page's demo).
   Everything the page says in English is here, so a later Hungarian pass has one file to translate. */
window.BD_DATA = (function () {
	"use strict";

	var TITLE = "Balaton weekend";

	/* ---- the board: a world 500 x 490 units. kind: frame | note | photo | chart | arrow. colour: a kit tint ---- */
	var WORLD = { w: 500, h: 490 };
	var BLOCKS = [
		{ id: "fr", kind: "frame", name: "Saturday", x: 12, y: 12, w: 476, h: 206 },
		{ id: "n1", kind: "note", tint: "warning", text: "Trains at 9", x: 32, y: 56, w: 200, h: 56 },
		{ id: "n2", kind: "note", tint: "suggest", text: "Boat to Balatonfüred", x: 256, y: 56, w: 212, h: 56 },
		{ id: "n4", kind: "note", tint: "neutral", text: "Check the weather", x: 32, y: 142, w: 200, h: 56 },
		{ id: "n3", kind: "note", tint: "success", text: "Lunch at the harbour", x: 256, y: 238, w: 212, h: 56 },
		{ id: "ph", kind: "photo", x: 12, y: 238, w: 220, h: 150 },
		{ id: "ch", kind: "chart", title: "Costs, thousand HUF", x: 256, y: 314, w: 232, h: 148 },
		{ id: "n5", kind: "note", tint: "accent", text: "Sunday: home by six", x: 12, y: 408, w: 220, h: 56 },
		{ id: "n6", kind: "note", tint: "warning", text: "Ferry back 17:40", x: 256, y: 238, w: 212, h: 56, absent: true }, // added by Alfy
		{ id: "a1", kind: "arrow", from: "n1", to: "n2" },
		{ id: "a2", kind: "arrow", from: "ph", to: "n5" },
	];
	var KIND_NAME = { frame: "Frame", note: "Note", photo: "Photo", chart: "Chart", arrow: "Arrow" };

	/* ---- what Alfy did, per block (the change popover and the stepper read it) ----
	   kind: moved | words | added | removed. "run" says which scripted run the change belongs to. */
	var CHANGES = {
		n3: { id: "n3", run: 0, kind: "moved", to: { x: 256, y: 142 }, said: "Moved. It was below Saturday, under the boat." },
		n1: { id: "n1", run: 0, kind: "words", before: "Trains at 9", after: "Trains to Tihany at 9:12", said: "Words changed. Before:" },
		n6: { id: "n6", run: 0, kind: "added", said: "Added. This block was not on the board." },
		n4: { id: "n4", run: 0, kind: "removed", said: "Removed. “Check the weather” was here." },
		n2: { id: "n2", run: 1, kind: "words", before: "Boat to Balatonfüred", after: "Boat to Balatonfüred, 11:05", said: "Words changed. Before:" },
	};
	var KIND_LABEL = { moved: "Moved", words: "Words changed", added: "Added", removed: "Removed" };

	/* Alfy's two scripted runs: the first answers the request of the Ask flow, the second is what "Ask again" lands.
	   named = the existing blocks the call names (the dashed frame round them while Alfy works). */
	var RUNS = [
		{ changes: ["n3", "n1", "n6", "n4"], named: ["n3", "n1", "n4"], summary: "Put lunch next to the boat, added the ferry time", reply: "Done. I moved lunch up next to the boat, gave the train a time, added the ferry back and dropped the weather note." },
		{ changes: ["n2"], named: ["n2"], summary: "Added the boat time", reply: "Done. I added the boat time." },
	];
	/* the refusals: a block on the board, and a block that is not on it (today the card shows the model's raw id, "note-brunch") */
	var REFUSALS = {
		stale: { block: "n2", name: "Boat to Balatonfüred", reason: "you changed it after Alfy read it" },
		fresh: { block: null, name: "a new block", reason: "the place it pointed to is gone" },
	};
	/* "Your version kept": the blocks you had also changed while Alfy worked (Alfy's version of them is not applied) */
	var KEPT = { ids: ["n1", "n3"], yourWords: "Trains at 9:05", yourPlace: { x: 256, y: 152 } };

	var REQUEST = "Tidy Saturday: lunch next to the boat, a time on the train, the ferry back, and drop the weather note.";
	var FOLLOW_UP = "Thanks. Can you also add a packing list?";

	/* the selections the page can make (the Ask topic's switch) */
	var SELECTIONS = { note: ["n3"], photo: ["ph"], three: ["n3", "ph", "a2"], none: [] };

	/* the chat before the ask */
	var CHAT = [
		{ role: "user", time: "13:41", text: "Can you sketch our weekend plan as a board? Saturday, a photo of the harbour, a rough budget." },
		{ role: "alfy", time: "13:43", text: "Here is a first board: Saturday's plan, a photo of the harbour, the costs and Sunday's drive home.", card: { title: TITLE, meta: "Board · edited 2 minutes ago" } },
	];

	/* notes (they were comment threads; an Alfy reply stays readable, under the note). target: a block, or a spot of the board */
	var NOTES = [
		{ id: "k1", target: { block: "n2" }, text: "Check the boat timetable for Sunday.", time: "Yesterday", reply: "" },
		{ id: "k2", target: { block: "ph" }, text: "Is this the view from the harbour?", time: "Today 11:20", reply: "It looks like the harbour at Tihany, yes." },
		{ id: "k3", target: { spot: { x: 372, y: 480 } }, text: "Room here for the kids' ideas?", time: "Today 09:40", reply: "" },
		{ id: "k4", target: { gone: "Bring the umbrella" }, text: "Not needed any more?", time: "Yesterday", reply: "" },
	];

	/* History: newest first */
	var MOMENTS = [
		{ id: "m1", who: "alfy", title: "Alfy changed 4 blocks", sub: "Put lunch next to the boat, added the ferry time", detail: "1 added · 1 changed · 1 moved · 1 removed", time: "14:20", undo: "ok" },
		{ id: "m2", who: "you", title: "You edited the board", sub: "Moved 2 blocks", time: "14:12" },
		{ id: "m3", who: "alfy", title: "Alfy changed 2 blocks", sub: "Added the photo and the chart", detail: "2 added", time: "13:58", undo: "stale" },
		{ id: "m4", who: "alfy", title: "Alfy made the board", sub: "From the chat", time: "13:40" },
	];

	/* the State switch of the Changes land topic */
	var STATES = [["landing", "Landing"], ["tap", "Tap a block"], ["undo-one", "Undo one"], ["undo-all", "Undo all"], ["done", "Done"], ["refusal", "A refusal"], ["refusal-new", "Refused: a new block"], ["kept", "Your version kept"]];

	/* Where it went: today's piece -> its 3.0 home. kind: moved | renamed | removed | new */
	var MAP = [
		{ today: "The change pill on the board: “✦ Alfy · Keep · Undo”", words: "Keep and Undo, one pair for the whole change", where: "A soft ring on each block Alfy changed. Tap a ringed block (or a ghost): a small popover says what happened (“Moved”, “Words changed: before …”, “Added”, “Removed”) and offers “Undo this change” for that block only.", kind: "moved" },
		{ today: "Keep, as a step on its own (Keep all, Keep)", words: "Keep confirms a board the server already saved", where: "Gone. The change is on the board and nothing waits. “Done” in the bar only puts the marks away.", kind: "removed" },
		{ today: "The bar: “Alfy changed 3 blocks.” with ↑ 1 / 3 ↓, Undo all, Keep all; on a phone “Undo” and “Keep”", words: "Undo all, Keep all", where: "The Document's changes bar with the board's noun: “Alfy changed 3 blocks”, Alfy's own summary, ↑ 1/3 ↓ (it steps the camera), “Undo all”, “Done”. On a phone one row: “3 blocks changed”, ↑ ↓, Undo all, Done.", kind: "renamed" },
		{ today: "Undo all: refuses everything once any later version exists", words: "“Alfy's change can't be undone here because the board has changed since.”", where: "Puts back every block that is unchanged since, in one save, and says which it left: “Left 1 block you changed since”. “Undo this change” on one block does the same for that block, or says “This block changed since. Use History.”", kind: "renamed" },
		{ today: "Redo and “Undone · Redo” (five seconds)", words: "Redo for five seconds", where: "Gone. The toolbar's own Undo and Redo are yours; Alfy's change has its own Undo.", kind: "removed" },
		{ today: "The refusal card: “Alfy skipped 1 change.” with the block's name or its raw id (“note-brunch”), See what Alfy did, Dismiss", words: "“note-brunch: nothing is at that position any more”", where: "A line in the same bar: “Left 1 block alone: {reason}” with “Show”. A block that is not on the board is “a new block”. “Ask again” puts that block into the composer.", kind: "moved" },
		{ today: "The merge notice: “Alfy changed 2 blocks you had also changed. Your version was kept.” (Dismiss)", words: "A card over the board", where: "A line in the same bar: “Kept your version of 2 blocks”.", kind: "moved" },
		{ today: "Every landing empties “Undo your last step”", words: "The toolbar's Undo is disabled after a landing", where: "A landing keeps your own undo steps. They are kept per block instead of as whole-board snapshots (a medium change).", kind: "new" },
		{ today: "“Ask Alfy” on the pill and the toolbar (the comment Alfy: @Alfy)", words: "A second Alfy that sees the blocks you selected, and nothing else", where: "“Ask Alfy” puts the selection into the chat composer as a quote chip (a block's words, “Photo”, “Chart”, “+2 more”, “The whole board”) and Send goes to the chat Alfy, with the ids of the selected blocks in the request so it knows which one you mean. The chip's kind words are for you only: the sent message quotes just the blocks' own words, and a photo alone or the whole board adds no quote. On a phone the composer is docked at the board's foot.", kind: "moved" },
		{ today: "The comment box: “New comment on …”, “@Alfy ”, “Write a comment. Use @Alfy to ask for a change.”, Cancel, Ask Alfy", words: "Reply, @Alfy, “Alfy is writing…”, “Edited · waiting for you”, See change", where: "Removed with the comment Alfy (and its server route). A note is one text.", kind: "removed" },
		{ today: "Comments (n): numbered pins, threads with Reply and Resolve (on hover), a column, a drawer or a sheet", words: "Comments (n), Resolve, “{n} resolved”", where: "Notes (n): a round note pin on the block (not a number), one text per note with Edit and Delete always visible. Old threads keep their words; Alfy's answers stay under “Alfy, earlier:”; resolved ones show as notes; a note on a removed block folds at the end.", kind: "renamed" },
		{ today: "The Comment tool and the pill's “Comment” (“Click the board or a block to place a comment.”)", words: "Comment", where: "The Note tool and “Note”: “Click the board or a block to place a note.”", kind: "renamed" },
		{ today: "The header dot (“a change is waiting”) and “to review” in the panel's list", words: "A dot, “to review”", where: "Removed. The chat card says “Changed 3 blocks of {title}” with “Show”.", kind: "removed" },
		{ today: "History: “Alfy: {summary}”, “Waiting for you”, Review ›, Kept, Undone; “Restore”", words: "Status words and a button that only closes History", where: "“Alfy changed 3 blocks”, Alfy's summary, today's detail line, and “Undo this change” on each Alfy moment (“These blocks changed since. Use Restore.” when they did). “Restore” is “Restore this version”. The preview and “Compare with now” stay.", kind: "renamed" },
		{ today: "The board beside a phone's composer", words: "The panel covers the chat; the Ask sheet covers the board", where: "The composer is docked at the board's foot (“Ask Alfy about {title}…”, + and Send), with the reply peek above it. The board's own toolbar, overview and zoom sit above the docked composer and the bar.", kind: "new" },
	];

	/* the owner's decisions of 2 December 2026, one line each (the owner took all five recommendations, which were the "my call"s of the design) */
	var DECISIONS = [
		{ topic: "ask", q: "The chat request carries the ids of the selected blocks (one small server change), so Alfy knows which of two photos you mean." },
		{ topic: "landing", q: "The board says “blocks” (today's word), not “parts”." },
		{ topic: "landing", q: "Undo all puts back every block that is unchanged since and names the ones it left." },
		{ topic: "landing", q: "A landing keeps your own undo steps, kept per block instead of as whole-board snapshots (a medium change)." },
		{ topic: "landing", q: "Removed blocks stay as ghosts until Done." },
	];

	return { TITLE: TITLE, WORLD: WORLD, BLOCKS: BLOCKS, KIND_NAME: KIND_NAME, CHANGES: CHANGES, KIND_LABEL: KIND_LABEL, RUNS: RUNS, REFUSALS: REFUSALS, KEPT: KEPT, REQUEST: REQUEST, FOLLOW_UP: FOLLOW_UP, SELECTIONS: SELECTIONS, CHAT: CHAT, NOTES: NOTES, MOMENTS: MOMENTS, STATES: STATES, MAP: MAP, DECISIONS: DECISIONS };
})();
