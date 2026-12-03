/**
 * The artifact family's surface (Feature 2 · Artifacts): the chat header's
 * count button, the panel's "Chat Artifacts" list, the shared card, and
 * the five type labels.
 *
 * "Artifact" is the engineering word and appears in no value, in either
 * language (ADR-0066), with one exception: the English name of the panel's
 * list, "Chat Artifacts", and the header and error strings that name it
 * (owner, 2026-11-18). The Hungarian says "A beszélgetés elemei". The UI names
 * each kind: Document / Dokumentum, App / Alkalmazás, Canvas / Tábla,
 * Slides / Diasor, File / Fájl.
 *
 * `artifacts.type.canvas` is **Canvas** in English and **Tábla** in Hungarian
 * on purpose (ruling 20): the English word is the product's own term, and
 * "Tábla" reads as the thing you draw on. Do not "fix" it to a literal
 * translation. `artifacts.type.*` is the feature's ONLY type-label family
 * (ruling 22); no later slice adds a second set of these five words.
 *
 * Slices 1–6 append their own blocks below; the audited prefix `artifacts.`
 * (src/lib/i18n.test-helpers.ts) makes the parity test watch every one of them.
 */
const artifactsDict = {
	en: {
		// The chat header's quiet count button (surface 1). Not drawn at all at
		// zero, so there is no "0" wording.
		"artifacts.header.buttonA11y": "Open Chat Artifacts ({count})",
		// The dot state (redesign §5.2/§5.3): a change is waiting while the
		// panel is closed. The dot itself is decorative (aria-hidden) — this is
		// how a screen reader user gets the same information.
		"artifacts.header.buttonA11yPending":
			"Open Chat Artifacts ({count}) — a change is waiting",
		// Redesign §9.2, Wave 2.5 Step 12: "composer placeholder names the open
		// item" — the chat page's own composer, while a document/app/etc. is
		// open in the panel. `src/routes/(app)/chat/[conversationId]/+page.svelte`.
		"artifacts.chat.composerPlaceholder": "Ask Alfy about {title}…",
		// Wave 2.5 Step 13: the App's own phrasing — "ask Alfy to CHANGE it",
		// matching the panel's own "Change this app…" button, rather than the
		// generic "ask about" every other kind uses.
		"artifacts.chat.composerPlaceholderApp": "Ask Alfy to change {title}…",
		// The panel's list state (surface 2).
		// The header's way back to the list: short, so it never wraps (FB-5, F28); the
		// Hungarian says "Back" and the name says where it goes.
		"artifacts.panel.crumb": "This chat",
		"artifacts.panel.title": "Chat Artifacts",
		"artifacts.panel.count":
			"{count} {count, plural, one {item} other {items}} · newest first",
		"artifacts.panel.list": "Show list",
		"artifacts.panel.back": "Back to the item",
		"artifacts.panel.fileBack": "Back",
		"artifacts.panel.empty": "Nothing made here yet.",
		// The panel landmark's own name while an item is open: what it shows, not
		// one generic name for every item (rd/review-2-5.md:276-279).
		"artifacts.panel.landmark": "{title}, {kind}",
		// The list row's / chat card's pending-review pill (redesign §5.2),
		// fed by the PERSISTED `pendingReviewCount` (Wave 2.5 review, F1).
		"artifacts.panel.pendingReview":
			"{count} {count, plural, one {change} other {changes}} to review",
		// The mockup's own `reviewed` string (§4.2 "the card reads ✓
		// Reviewed"): shown instead of `pendingReview` once
		// `pendingReviewCount` reads exactly 0 — a marker exists (this
		// artifact WAS edited by Alfy) and nothing is pending right now,
		// distinct from a document that was never touched at all (which
		// shows neither pill).
		"artifacts.panel.reviewed": "Reviewed",
		// The in-chat card's second pill (redesign §4.2 "The chat side", Wave 2.5
		// Step 11): the count of undismissed refusal notes, independent from
		// pendingReview above — `ToolActivityRow.svelte`'s own `artifactCardView`
		// feeds both from the SAME `alfyActivity`. Mirrors the mockup's own
		// `oneLeft`/`revLeft` copy family.
		"artifacts.panel.leftAlone":
			"{count} {count, plural, one {part} other {parts}} left alone",
		"artifacts.panel.backA11y": "Back to this chat's items",
		// First-open tours (Wave 4, TR-B/TR-C): the card's chrome, the panel list's
		// replay row and the empty states' link. The tour's own words (titles,
		// bodies, the summary line) are content — the code-owned copy or a
		// published campaign — and never live here; the dictionary holds only the
		// empty states' FALLBACK lines (`artifacts.*.emptyState`, below), which
		// `empty-state.test.ts` keeps identical to the shipped summaries. `region`
		// is also the replay row's label: one string, one meaning.
		"artifacts.tour.region": "How this kind works",
		"artifacts.tour.stepOf": "Step {n} of {m}",
		"artifacts.tour.dots": "{count} step{count, plural, one {} other {s}}",
		"artifacts.tour.next": "Next",
		"artifacts.tour.back": "Back",
		"artifacts.tour.done": "Got it",
		"artifacts.tour.skip": "Skip",
		"artifacts.tour.replayHint":
			"You'll see this once. You can replay it any time.",
		"artifacts.tour.replayOpened": "Replaying",
		"artifacts.tour.replay": "Show it again",
		// The shared card.
		"artifacts.card.open": "Open",
		"artifacts.card.openA11y": "Open {title}",
		// chrome="full"'s standalone in-chat card (Wave 2.5 Step 12): the head's
		// trailing affordance when the item is the one already open in the panel,
		// or when an Alfy edit is waiting for review — see ArtifactCardView's
		// `current`/`pendingReviewCount` doc comments.
		"artifacts.card.openInPanel": "Open in panel",
		"artifacts.card.review": "Review",
		"artifacts.card.madeBy": "made by Alfy {when}",
		// A checklist card's tickable body (slice 0 ships the seam; slice 1 is
		// the first caller) shows the first five items and this for the rest.
		"artifacts.card.moreItems": "+{count} more",
		// chrome="full" (Wave 2.5 Step 12/13): the create_artifact "creating"
		// skeleton state's subtitle, and the "failed" state's title — the
		// card's own reason text (`ArtifactCardView.failedReason`) is caller-
		// supplied already-resolved plain text and needs no key of its own.
		"artifacts.card.creatingSubtitle": "Alfy is writing…",
		"artifacts.card.failedTitle": "Alfy couldn't make this.",
		// The five kinds.
		// Delete (polish G2-A): the panel header's and the list row's Delete, and
		// its confirm. Every string names the KIND (ADR-0066) — never the
		// engineering word — and each kind is its own key because Hungarian
		// takes a different article and ending per noun.
		"artifacts.delete.button.document": "Delete document",
		"artifacts.delete.button.app": "Delete app",
		"artifacts.delete.button.canvas": "Delete canvas",
		"artifacts.delete.button.slides": "Delete slides",
		"artifacts.delete.button.file": "Delete file",
		"artifacts.delete.button.video": "Delete video",
		"artifacts.delete.button.image": "Delete picture",
		"artifacts.delete.title.document": "Delete this document?",
		"artifacts.delete.title.app": "Delete this app?",
		"artifacts.delete.title.canvas": "Delete this canvas?",
		"artifacts.delete.title.slides": "Delete these slides?",
		"artifacts.delete.title.file": "Delete this file?",
		"artifacts.delete.title.video": "Delete this video?",
		"artifacts.delete.title.image": "Delete this picture?",
		"artifacts.delete.body.document":
			"“{title}” and its versions and comments will be deleted. This can't be undone.",
		"artifacts.delete.body.app":
			"“{title}”, its versions and its saved data will be deleted. This can't be undone.",
		"artifacts.delete.body.canvas":
			"“{title}” and its versions and comments will be deleted. This can't be undone.",
		"artifacts.delete.body.slides":
			"“{title}” and its versions and comments will be deleted. This can't be undone.",
		"artifacts.delete.body.file":
			"“{title}” will be deleted. This can't be undone.",
		"artifacts.delete.body.video":
			"“{title}” will be deleted. This can't be undone.",
		"artifacts.delete.body.image":
			"“{title}” will be deleted. This can't be undone.",
		// The same confirm for an item the chat can make again (the security
		// review's L2): "can't be undone" is not true of it, so it says the way back.
		"artifacts.delete.bodyRegenerable.document":
			"“{title}” and its versions and comments will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.bodyRegenerable.app":
			"“{title}”, its versions and its saved data will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.bodyRegenerable.canvas":
			"“{title}” and its versions and comments will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.bodyRegenerable.slides":
			"“{title}” and its versions and comments will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.bodyRegenerable.file":
			"“{title}” will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.bodyRegenerable.video":
			"“{title}” will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.bodyRegenerable.image":
			"“{title}” will be deleted. You can regenerate it from the chat.",
		"artifacts.delete.busy": "Deleting…",
		"artifacts.delete.failed": "Couldn't delete this. Try again.",
		"artifacts.delete.done.document": "Document deleted",
		"artifacts.delete.done.app": "App deleted",
		"artifacts.delete.done.canvas": "Canvas deleted",
		"artifacts.delete.done.slides": "Slides deleted",
		"artifacts.delete.done.file": "File deleted",
		"artifacts.delete.done.video": "Video deleted",
		"artifacts.delete.done.image": "Picture deleted",
		"artifacts.delete.rowMenu": "More actions for {title}",
		// What a chat card or file row says once its item is gone (polish G2-A),
		// per kind, and its Regenerate.
		"artifacts.deleted.document": "This document was deleted",
		"artifacts.deleted.app": "This app was deleted",
		"artifacts.deleted.canvas": "This canvas was deleted",
		"artifacts.deleted.slides": "These slides were deleted",
		"artifacts.deleted.file": "The file has been deleted",
		"artifacts.deleted.image": "This picture was deleted",
		"artifacts.deleted.video": "This video was deleted",
		"artifacts.deleted.regenerate": "Regenerate",
		"artifacts.deleted.regenerateA11y": "Regenerate {title}",
		"artifacts.deleted.regenerating": "Regenerating…",
		"artifacts.deleted.unavailable":
			"It can't be regenerated: the original request wasn't kept.",
		"artifacts.deleted.regenerateFailed":
			"Couldn't regenerate this. Try again.",
		"artifacts.deleted.regenerated": "Regenerated “{title}”",
		// An item that exists but sits out of this chat's reach — the parent of a
		// forked incognito chat (the security review's M1): not deleted, so it is
		// never called that, and nothing offers to make it again.
		"artifacts.madeInOriginalChat": "Made in the original chat",
		"artifacts.type.file": "File",
		"artifacts.type.document": "Document",
		"artifacts.type.app": "App",
		"artifacts.type.canvas": "Canvas",
		"artifacts.type.slides": "Slides",
		"artifacts.type.image": "Image",
		"artifacts.type.video": "Video",
		// Failure states the panel and the later slices' writers report.
		"artifacts.error.load": "Could not open this item.",
		"artifacts.error.list": "Could not load Chat Artifacts.",
		"artifacts.error.gone": "This item was deleted.",
		"artifacts.error.tooLarge": "This item is too large to save.",
		"artifacts.action.retry": "Try again",
		"artifacts.action.dismiss": "Dismiss",

		// The App kind (Slice 2). "Alkalmazás"/"App" name the kind through
		// artifacts.type.app above; everything below is the App body's own
		// surface (AppFrame.svelte, AppBody.svelte).
		"artifacts.app.cardSubtitle": "App",
		"artifacts.app.tab.preview": "Preview",
		"artifacts.app.tab.code": "Code",
		// Wave 2.5 Step 13: the trigger button beside the segmented control —
		// was "Ask Alfy for a new version" (the old modal's own title); the
		// popover it now opens carries that fuller meaning instead (see
		// `regenerate.prompt`/`regenerate.effect` below).
		"artifacts.app.action.regenerate": "Change this app…",
		"artifacts.app.action.download": "Download as .html",
		"artifacts.app.regenerate.prompt": "What should change?",
		"artifacts.app.regenerate.cancel": "Cancel",
		// No version numbers in any of these (ruling 76, Q2): the version it builds on
		// and the one it builds are told apart by what happened, and the one before
		// stays in History.
		"artifacts.app.regenerate.rebuild": "Rebuild",
		"artifacts.app.regenerate.effect":
			"Alfy rebuilds it from your words and checks its facts. The previous version stays in History.",
		"artifacts.app.regenerate.building":
			"Alfy is rebuilding it · the current version stays until the new one is ready. Your saved data is kept.",
		"artifacts.app.regenerate.failed":
			"Alfy couldn't rebuild it. The current version is unchanged.",
		"artifacts.app.toast.rebuilt": "Alfy rebuilt it",
		"artifacts.app.generating": "Alfy is writing the app…",
		"artifacts.app.generating.hint": "This takes a few seconds.",
		"artifacts.app.emptyState":
			"Nothing here yet. Ask Alfy to build a small tool.",
		"artifacts.app.failed.emptyContent":
			"Alfy did not manage to write the app this time.",
		"artifacts.app.failed.noFence":
			"Alfy answered, but not with a runnable app.",
		"artifacts.app.failed.toolCall":
			"Alfy tried to look around instead of writing the app. Try again.",
		"artifacts.app.failed.tooLong":
			"The app grew past what can run here. Ask for something smaller.",
		"artifacts.app.failed.contractViolation":
			"Alfy's answer tried to leave the app's sandbox, so it was not shown. Try again, or ask for something simpler.",
		"artifacts.app.verify.checking": "Alfy is checking the facts in this app…",
		"artifacts.app.verify.clean": "Alfy checked the facts in this app.",
		"artifacts.app.verify.repaired":
			"Alfy checked the facts and fixed one thing.",
		"artifacts.app.verify.uncertain":
			"Alfy was not sure about one detail — see the note.",
		"artifacts.app.verify.unavailable":
			"Alfy could not check the facts in this app.",
		"artifacts.app.verify.noteTitle": "Alfy's note",
		"artifacts.app.verify.readNote": "Read Alfy's note",
		"artifacts.app.toast.undoFailed": "Couldn't undo this.",
		"artifacts.app.glitch.network":
			"This app tried to reach the network. Everything still works offline.",
		"artifacts.app.glitch.storage":
			"This app used browser storage instead of Alfy's. Your data may not be kept.",
		"artifacts.app.glitch.external":
			"This app was built to load something from outside. It runs, but parts may be missing.",
		"artifacts.app.storage.timedOut": "The app could not reach its saved data.",
		"artifacts.app.storage.tooLarge":
			"This app tried to save more than it can.",
		"artifacts.app.storage.tooManyKeys":
			"This app tried to save too many separate things.",
		"artifacts.app.storage.notSerialisable":
			"This app tried to save something that cannot be saved.",
		"artifacts.app.frame.title": "{title} — running app",
		"artifacts.app.frame.loading": "Loading the app…",
		"artifacts.app.frame.blocked": "Apps are not run in this context.",
		"artifacts.app.serve.failed": "This app could not be opened.",
		// Ruling 58's tripwire: the parent tears the frame down when it fires a
		// load the parent did not cause (the app navigated itself).
		"artifacts.app.frame.tripwire":
			"This app tried to leave its sandbox, so Alfy stopped it.",
		"artifacts.app.frame.reload": "Reload the app",
		// Ruling 58: served instead of a dead /login form when this route loads
		// with no session left inside the App's own sandboxed iframe
		// (hooks.server.ts, sandbox-response.ts's renderAppSessionExpiredResponse).
		"artifacts.app.session.expiredTitle": "Session ended",
		"artifacts.app.session.expiredMessage":
			"Your session ended. Reload AlfyAI to sign in again.",
		// ADR-0068: served in the App's frame instead of an App whose own markup
		// carries a frame of its own (sandbox-response.ts).
		"artifacts.app.notRunnable.title": "This app cannot run",
		"artifacts.app.notRunnable.message":
			"It has a frame inside it, and apps cannot have those. Its code is still on the Code tab.",
		"artifacts.app.tabs.a11y": "Preview and code",
		"artifacts.app.code.copy": "Copy code",
		"artifacts.app.code.copied": "Copied",
		"artifacts.app.download.unavailable":
			"This app is not in a chat, so it cannot be saved as a file.",
		// Ruling 58: every OTHER download refusal (a request that throws, a
		// missing/foreign artifact, any file-production intake error code)
		// shows this instead of the raw reason/code. conversation_required
		// reuses download.unavailable above, since that is the same case the
		// disabled button already explains proactively.
		"artifacts.app.download.failed": "Could not prepare this app for download.",
		// The App's Download is one press: its one file starts as the popover opens
		// (`DownloadSheet`, which shares the Document's title and notices).
		"artifacts.app.open.cta": "Make an app",
		// The old Versions sheet is gone (ruling 76: History replaces it); these three
		// keys outlived it. The two author names are the ones a comment and a margin
		// card print, and the conflict line is the Document's when a save was refused.
		"artifacts.document.versions.byUser": "You",
		"artifacts.document.versions.byAlfy": "Alfy",
		"artifacts.document.versions.conflict":
			"This document changed elsewhere. Reload to see the current text.",
		"artifacts.document.conflict.reload": "Reload",
		"artifacts.document.conflict.copied":
			"Your unsaved words are on the clipboard. Paste them where you want them.",
		"artifacts.document.conflict.copyFailed":
			"Could not copy your words. Your unsaved text is still in the document.",
		// The lazy editor's shell and toolbar (Slice 1, T7).
		"artifacts.document.editor.placeholder": "Write anything, or ask Alfy to.",
		"artifacts.document.emptyState":
			"Empty document. Start writing, or ask Alfy to draft it.",
		"artifacts.document.editor.failedToLoad": "The editor could not be loaded.",
		"artifacts.document.toolbar.bold": "Bold",
		"artifacts.document.toolbar.italic": "Italic",
		"artifacts.document.toolbar.strike": "Strikethrough",
		"artifacts.document.toolbar.heading": "Heading {n}",
		"artifacts.document.toolbar.bullets": "Bulleted list",
		"artifacts.document.toolbar.numbers": "Numbered list",
		"artifacts.document.toolbar.tasks": "Checklist",
		"artifacts.document.toolbar.quote": "Quote",
		"artifacts.document.toolbar.code": "Code",
		"artifacts.document.toolbar.table": "Table",
		"artifacts.document.toolbar.link": "Link",
		"artifacts.document.toolbar.linkAddress": "Link address",
		"artifacts.document.toolbar.addLink": "Add link",
		"artifacts.document.toolbar.removeLink": "Remove link",
		"artifacts.document.toolbar.linkInvalid": "Enter a valid link address.",
		"artifacts.document.toolbar.linkSelectionChanged":
			"The document changed. Close this and select the text again.",
		"artifacts.document.toolbar.undo": "Undo",
		"artifacts.document.toolbar.redo": "Redo",
		// The tooltip and accessible name of those two buttons: the label and the
		// keys that do the same ({shortcut} is ⌘Z, Ctrl+Y, … for the reader's platform).
		"artifacts.document.toolbar.undoWithShortcut": "Undo ({shortcut})",
		"artifacts.document.toolbar.redoWithShortcut": "Redo ({shortcut})",
		"artifacts.document.toolbar.more": "More",
		"artifacts.document.toolbar.download": "Download",
		"artifacts.document.toolbar.history": "History",
		"artifacts.document.toolbar.saveState.saving": "Saving…",
		"artifacts.document.toolbar.saveState.saved": "Saved",
		"artifacts.document.toolbar.saveState.offline": "Offline",
		"artifacts.document.toolbar.saveState.conflict": "Conflict",
		"artifacts.document.save.offline":
			"Not saved yet — you are offline. Your text is safe here.",
		"artifacts.document.save.tooLarge": "This document is too long to save.",
		"artifacts.document.deleted":
			"This document was deleted while it was open. Your text is still here.",
		"artifacts.document.deleted.saveCopy": "Save it as a new document",
		"artifacts.document.notFound": "This document is not available.",
		// The inline change pill (Slice 1, T8; redesigned Wave 2.5 Step 10 as a
		// ProseMirror widget decoration): "✦ Alfy · Keep · Undo", "Redo" after
		// Undo (redesign §7.2 #13/#14: "Kept"/"Undone · Redo").
		"artifacts.document.change.alfy": "Alfy",
		"artifacts.document.change.keep": "Keep",
		"artifacts.document.change.undo": "Undo",
		"artifacts.document.change.redo": "Redo",
		"artifacts.document.change.undoneNotice": "Undone",
		"artifacts.document.change.commentCountA11y":
			"{count} {count, plural, one {comment} other {comments}} on this change",
		// §4.4: the pill is `role="group"` named "Alfy's change: '…'"; its own
		// buttons keep short VISIBLE text (above) but a fuller accessible name.
		"artifacts.document.change.groupLabel": "Alfy's change: {quote}",
		"artifacts.document.change.keepA11y": "Keep Alfy's change",
		"artifacts.document.change.undoA11y": "Undo Alfy's change",
		"artifacts.document.change.redoA11y": "Redo Alfy's change",
		// The tooltips of the pill's Undo and Redo: the same wording and the chord
		// that does it from the keyboard ({shortcut}: ⌥⌘Z, Ctrl+Alt+Z, …).
		"artifacts.document.change.undoWithShortcut":
			"Undo Alfy's change ({shortcut})",
		"artifacts.document.change.redoWithShortcut":
			"Redo Alfy's change ({shortcut})",
		// The visible refusal (Slice 1, T8) — "your words win" is only a
		// feature if the user can see it happened.
		"artifacts.document.refused.notice":
			"{count, plural, one {Alfy left one part alone because you had changed it.} other {Alfy left some parts alone because you had changed them.}}",
		"artifacts.document.refused.changed":
			"you changed this after Alfy last read it",
		"artifacts.document.refused.unseen": "Alfy has not read this part yet",
		"artifacts.document.refused.missing": "this part no longer exists",
		"artifacts.document.refused.ambiguous":
			"the text Alfy wanted to replace is not unique here",
		"artifacts.document.refused.other": "Alfy could not apply this change",
		"artifacts.document.refused.seeChange": "See what Alfy did",
		// The pinned refusal card's own dismiss action (redesign §4.2's
		// "your words win" card, Wave 2.5 Step 11) — `askAgain` reuses the
		// comment family's existing key below rather than a second translation
		// of the same action, so the two "Ask again"s read as one family.
		"artifacts.document.refused.dismiss": "Dismiss",
		// The review bar's own "Left N alone." link (redesign §4.2 item 5, §8's
		// RefusalNotice row: "the one-line summary for ReviewBar") — exported for
		// a later Wave 2.5 agent's ReviewBar.svelte to read, so its own count
		// never drifts from this card's. Mirrors the mockup's `revLeft`.
		"artifacts.document.refused.reviewBarLeft": "Left {count} alone.",
		// The shared review bar (redesign §4.2 item 5/6, §8's `ReviewBar` row,
		// Wave 2.5 Step 10) — "Alfy changed N part(s).", the stepper, Keep all /
		// Undo all. `regionLabel` and `summary` together are also this
		// component's own polite landing announcement (§4.4: "Alfy changed 1
		// part and left 1 alone. Review it below the text.") — the region is
		// already populated with both sentences when it enters the DOM.
		"artifacts.document.review.regionLabel": "Changes from Alfy",
		// A `{count}` nested INSIDE a plural branch (the form this key used
		// before) never resolves: `index.ts`'s own plural regex captures each
		// branch as `[^{}]*` (no braces allowed inside), so a branch
		// containing its own `{count}` fails to match the plural pattern at
		// all, leaving the raw `{count, plural, ...}` template in the
		// rendered text (masked in this file's own tests, since
		// `toHaveTextContent`'s substring match still finds "Alfy changed 3
		// parts." INSIDE that unresolved template). `{count}` now sits
		// OUTSIDE the plural block instead, the same shape `panel.count`/
		// `panel.pendingReview` above already use correctly.
		"artifacts.document.review.summary":
			"Alfy changed {count} {count, plural, one {part} other {parts}}.",
		"artifacts.document.review.prev": "Previous change",
		"artifacts.document.review.next": "Next change",
		"artifacts.document.review.undoAll": "Undo all",
		// FB-6, F13 (ruling 77): what the two buttons say on a phone, where the bar is one
		// row; their accessible names stay "Keep all" and "Undo all".
		// The quiet "Alfy is at work" strip above the text: from Alfy's first look at the
		// open Document in a turn until its change has landed (Slice 1, T8; FB-6, F6,
		// ruling 77: the board's "arranging" strings are its model). Until the edit call
		// says what it is doing the line stands for a read as much as for an edit (a turn
		// that only reads shows it too), so it says Alfy is going through the document,
		// not that it is changing it (FX-2, the owner's call on F6).
		"artifacts.document.working": "Alfy is going through the document…",
		"artifacts.document.workingSummary":
			"Alfy is working on the document: {summary}",
		// Tabs (Slice 1, T9).
		"artifacts.document.cardSubtitle":
			"Document · {count} {count, plural, one {tab} other {tabs}}",
		"artifacts.document.tab.add": "Add a tab",
		"artifacts.document.tab.menu": "Tab options",
		"artifacts.document.tab.rename": "Rename",
		"artifacts.document.tab.delete": "Delete tab",
		"artifacts.document.tab.deleteConfirm":
			"Delete the tab “{name}”? Its text joins the tab before it.",
		"artifacts.document.tab.deleteConfirmFirst":
			"Delete the tab “{name}”? Its text joins the tab after it.",
		"artifacts.document.tab.renamePrompt": "Rename this tab",
		"artifacts.document.tab.newTabTitle": "New section",
		// The tab strip's own open-comment badge (rd/review-2-5.md:223-228):
		// the visible number is `aria-hidden`, this sr-only phrase is what a
		// screen reader hears instead of a bare "3". `{count}` sits OUTSIDE
		// the plural block on purpose — see `review.summary`'s own comment
		// above for why a `{count}` nested INSIDE a branch never resolves.
		// Tracker chips (Slice 1, T9) — stored values are canonical English
		// tokens; only the label is localised (Global Constraints, Review Focus 8).
		"artifacts.document.chip.status.Booked": "Booked",
		"artifacts.document.chip.status.ToBook": "To book",
		"artifacts.document.chip.status.Paid": "Paid",
		"artifacts.document.chip.status.Cancelled": "Cancelled",
		// The chip dropdown's own accessible name (rd/review-2-5.md:256-260):
		// the FIELD's name ("Status"), distinct from the value labels above.
		"artifacts.document.chip.statusFieldLabel": "Status",
		"artifacts.document.chip.dateFieldLabel": "Date",
		// The task checklist checkbox's own accessible name
		// (rd/review-2-5.md:256-260) — Tiptap's own default is English-only
		// ("Task item checkbox for …"); localized here via TaskItem's `a11y`
		// option.
		"artifacts.document.taskItem.checkboxLabel":
			"Task item checkbox for {text}",
		"artifacts.document.taskItem.emptyTaskItem": "empty task item",
		// The mobile toolbar's overflow sheet (Slice 1, T11). `toolbar.more`
		// already exists (T7) as the trigger button's own label.
		"artifacts.document.toolbar.moreSheetTitle": "More formatting",
		// Comments and @Alfy (Slice 1, T10). CommentCard reuses
		// artifacts.document.versions.byUser/byAlfy for the author name rather
		// than a second pair of the same two words.
		"artifacts.document.anchor.moved": "Moved",
		"artifacts.document.comment.ask": "Ask Alfy",
		"artifacts.document.comment.submit": "Post",
		"artifacts.document.comment.cancel": "Cancel",
		"artifacts.document.comment.reply": "Reply",
		"artifacts.document.comment.resolve": "Resolve",
		"artifacts.document.comment.reopen": "Reopen",
		"artifacts.document.comment.resolved": "Resolved",
		"artifacts.document.comment.askingAlfy": "Asking Alfy…",
		"artifacts.document.comment.alfyRefused":
			"I left the text as it is — this comment didn't lead to a change I could make safely.",
		"artifacts.document.comment.alfyDone": "Done.",
		"artifacts.document.comment.alfyPartialRefusal":
			"Part of this could not be applied safely.",
		"artifacts.document.comment.postError": "Could not post this comment.",
		// Comment card anatomy (redesign §3.2/§8, Wave 2.5 Step 6): the Guess
		// tag on Alfy's own judgement-call threads, the change chip embedded in
		// a reply that edited the text, and the refused-reply quick action.
		"artifacts.document.comment.guessTag": "Guess",
		"artifacts.document.comment.askAgain": "Ask again",
		"artifacts.document.comment.changeEdited": "Edited · waiting for you",
		"artifacts.document.comment.changeKept": "Kept",
		"artifacts.document.comment.changeUndone": "Undone",
		"artifacts.document.comment.seeChange": "See change",
		"artifacts.document.comment.alfyTyping": "Alfy is writing…",
		// FB-6, F14 (ruling 77): the thread's pending row from the moment a comment that
		// asked Alfy something is posted until its reply is in.
		"artifacts.document.comment.replyPlaceholder": "Reply, or ask @Alfy…",
		"artifacts.document.comment.askAlfyHint":
			"Alfy answers here and can edit the text. You keep or undo the change.",
		"artifacts.document.comment.peekThread": "Show the full thread",
		"artifacts.document.comment.quoteA11y": "Show “{quote}” in the text",
		// Fed into DocumentBody.svelte's one shared announcer
		// (rd/review-2-5.md:217-222) — Keep/Undo reuse the existing
		// change.keptNotice/undoneNotice keys above rather than duplicating
		// them here.
		"artifacts.document.announce.commentAdded": "Comment added.",
		"artifacts.document.announce.commentResolved": "Comment resolved.",
		"artifacts.document.announce.commentReopened": "Comment reopened.",
		"artifacts.document.announce.alfyReplied": "Alfy replied.",
		// The selection pill and composer (redesign §4.2 items 1–2, §9.2's
		// SelectionBubble.svelte row, Wave 2.5 Step 9). `comment.ask`/`comment.add`
		// above are reused for both the pill's own buttons AND the composer's
		// send button (Ask mode) — the mockup's own `askSend` is the identical
		// string as its `askAlfy` pill label, so this file does not duplicate it.
		"artifacts.document.changes.title": "Alfy changed {count} parts",
		"artifacts.document.changes.titleOne": "Alfy changed 1 part",
		"artifacts.document.changes.titleShort": "{count} parts changed",
		"artifacts.document.changes.titleShortOne": "1 part changed",
		"artifacts.document.changes.undoAll": "Undo all",
		"artifacts.document.changes.done": "Done",
		"artifacts.document.changes.undoThis": "Undo this change",
		"artifacts.document.changes.before": "Before",
		"artifacts.document.changes.leftAlone":
			"Left {count} parts alone: {reason}",
		"artifacts.document.changes.leftAloneOne": "Left 1 part alone: {reason}",
		"artifacts.document.changes.show": "Show",
		"artifacts.document.changes.typingKept":
			"Kept your typing in {count} parts",
		"artifacts.document.changes.typingKeptOne": "Kept your typing in 1 part",
		"artifacts.panel.backToChat": "Chat",
		"artifacts.card.changedPart": "Changed 1 part of {title}",
		"artifacts.card.changedParts": "Changed {count} parts of {title}",
		"artifacts.document.note.add": "Note",
		"artifacts.document.note.title": "Notes",
		"artifacts.document.note.count": "Notes ({count})",
		"artifacts.document.note.sheetDescription":
			"Your own notes on this Document. Alfy does not read them.",
		"artifacts.document.note.placeholder": "Write a note…",
		"artifacts.document.note.save": "Save",
		"artifacts.document.note.edit": "Edit",
		"artifacts.document.note.delete": "Delete",
		"artifacts.document.note.deleted": "Note deleted.",
		"artifacts.document.note.gone": "The text this note was on is gone.",
		"artifacts.document.note.editLabel": "Edit note",
		"artifacts.document.note.deleteLabel": "Delete note",
		"artifacts.document.note.alfyEarlier": "Alfy, earlier:",
		"artifacts.document.note.youEarlier": "You, earlier:",
		"artifacts.document.note.saveFailed": "Couldn't save the note. Try again.",
		"artifacts.document.note.deleteFailed":
			"Couldn't delete the note. Try again.",
		"artifacts.document.note.added": "Note added.",
		"artifacts.document.note.empty": "No notes yet.",
		"artifacts.document.note.hide": "Hide notes",
		"artifacts.document.note.show": "Show notes",
		"artifacts.document.note.onQuote": "Note on “{quote}”",
		"artifacts.document.comment.selectionToolbar": "Selection",
		// "Alfy is writing" in place on the target block (redesign §4.2 item 4,
		// Wave 2.5 Step 11) — the inline tag a ProseMirror widget decoration
		// renders at the end of the block; distinct from `planned.writing`
		// above, which names a block by its label for the T8-live case where no
		// specific block is known yet (see `alfy-writing-decoration.ts`).
		"artifacts.document.writing.tag": "Alfy is writing…",
		"artifacts.document.margin.title": "Comments",
		// Wave 2.5 Step 8: the header's Comments button, only while it has an
		// open count to report — the button falls back to the plain title
		// above at zero (`DocumentWorkspace.svelte`), matching
		// `artifacts.header.buttonA11y`'s own "never draw a bare 0" rule.
		"artifacts.document.margin.buttonA11y": "Comments ({count})",
		// Redesign §3.3: the rail is per-tab now, so the empty state also
		// carries "select text to start one" and coexists with the "in other
		// tabs" list rather than replacing it.
		// The orphaned-comment group (margin placement follow-up): threads whose
		// anchored text is gone have nowhere to sit beside, so they render in
		// their own labelled, foldable section below the position-synced ones.
		// Ruling 61: Open by default, with a quiet toggle to All — never the
		// mockup's own two-button "Open 4 | All 6" segmented filter.
		"artifacts.document.margin.resolvedToggle": "{count} resolved",
		"artifacts.document.margin.showOpenOnly": "Show open only",
		// "In other tabs" (redesign §3.2): one row per other tab, its own
		// title plus this counts suffix — never interpolated into one string,
		// since a tab's title is arbitrary user text.
		// One row's counts are joined from these two so a zero never shows
		// ("1 open", never "1 open · 0 resolved"); a tab's title is arbitrary
		// user text and is never interpolated into either.
		// The rail header's count (open threads on this tab) and its empty
		// states. A document with one section has no "tab" to name.
		"artifacts.document.margin.countA11y":
			"{count} {count, plural, one {open comment} other {open comments}}",
		"artifacts.document.margin.emptyAllResolved":
			"Every comment here is resolved.",
		// The header's Comments button is a toggle for the comment column
		// (the button's pressed state says which); its tooltip names the
		// action rather than the noun.
		"artifacts.document.margin.hide": "Hide comments",
		"artifacts.document.margin.show": "Show comments",
		// The download sheet (Slice 1, T12).
		"artifacts.document.export.title": "Download {title}",
		"artifacts.document.export.pdf": "PDF",
		"artifacts.document.export.docx": "Word",
		"artifacts.document.export.markdown": "Markdown",
		"artifacts.document.export.preparing": "Preparing your file…",
		"artifacts.document.export.failed": "Could not create this file.",
		// The file was still being made when the wait ran out (the job is stopped).
		"artifacts.document.export.timeout":
			"This is taking longer than expected. Try again in a moment.",
		"artifacts.document.export.tooLarge":
			"This document is too long to export.",
		"artifacts.document.export.noConversation":
			"This document isn't in a conversation yet, so it can't be exported.",
		"artifacts.document.export.tryAgain": "Try again",
		"artifacts.document.export.close": "Close",
		// Slice 3 (Canvas), the ops protocol's own strings: why a change to the
		// board was skipped (`board-ops.ts`'s `refusalLabelKey`), and the one line
		// for a change that could not be read at all. The board's own strings
		// (toolbar, blocks, pins) are the board agent's block.
		"artifacts.canvas.invalidDiff":
			"That change could not be read, so nothing moved.",
		"artifacts.canvas.refusal.unknown_id":
			"nothing is at that position any more",
		"artifacts.canvas.refusal.duplicate_id": "that id already exists",
		"artifacts.canvas.refusal.unknown_kind": "unknown block type",
		"artifacts.canvas.refusal.kind_mismatch":
			"a block cannot change type in place",
		"artifacts.canvas.refusal.missing_parent":
			"the frame it belongs to is missing",
		"artifacts.canvas.refusal.self_parent": "a frame cannot contain itself",
		"artifacts.canvas.refusal.cycle": "a frame cannot sit inside its own frame",
		"artifacts.canvas.refusal.invalid_data":
			"the block's content was not valid",
		"artifacts.canvas.refusal.limit_exceeded": "the board is at its limit",
		"artifacts.canvas.refusal.stale":
			"you changed it after Alfy looked at the board, so Alfy left it alone",
		// Slice 3 (Canvas), the board's own strings: toolbar, insert menu,
		// blocks, the states of the panel's content area, the save line.
		"artifacts.canvas.toolbar": "Canvas tools",
		"artifacts.canvas.tool.select": "Select",
		"artifacts.canvas.tool.pan": "Pan",
		// Ruling 16: these undo the reader's OWN steps; Alfy's changes and an
		// earlier session's are restored through History, and are named differently.
		"artifacts.canvas.undo": "Undo your last step",
		"artifacts.canvas.redo": "Redo your step",
		"artifacts.canvas.insert": "Insert",
		"artifacts.canvas.insert.block": "Insert block",
		"artifacts.canvas.insert.text": "Text",
		"artifacts.canvas.insert.sticky": "Sticky note",
		"artifacts.canvas.insert.frame": "Frame",
		"artifacts.canvas.insert.chart": "Chart",
		"artifacts.canvas.insert.checklist": "Checklist",
		"artifacts.canvas.blockCount":
			"{count} {count, plural, one {block} other {blocks}}",
		"artifacts.canvas.blockMissingKind":
			"This block's type is not supported any more.",
		"artifacts.canvas.blockDropped":
			"{count} block(s) could not be read and were left out.",
		"artifacts.canvas.dismiss": "Dismiss",
		"artifacts.canvas.deleteBlock": "Delete block",
		"artifacts.canvas.nodeDeleted": "Deleted from the board.",
		"artifacts.canvas.tone": "Note colour",
		"artifacts.canvas.tone.yellow": "Yellow",
		"artifacts.canvas.tone.mint": "Mint",
		"artifacts.canvas.tone.blue": "Blue",
		"artifacts.canvas.tone.plain": "Plain",
		"artifacts.canvas.stickyPlaceholder": "Write a note…",
		"artifacts.canvas.textPlaceholder": "Write something…",
		"artifacts.canvas.frameName": "Frame name",
		"artifacts.canvas.checklistReadOnlyNote":
			"Ticks here are saved with the board.",
		"artifacts.canvas.checklistPlaceholder": "New item",
		"artifacts.canvas.checklistAdd": "Add item",
		"artifacts.canvas.checklistRemove": "Remove item",
		"artifacts.canvas.checklistToggle": "{name}: toggle done",
		"artifacts.canvas.zoom": "Zoom",
		"artifacts.canvas.zoomIn": "Zoom in",
		"artifacts.canvas.zoomOut": "Zoom out",
		"artifacts.canvas.fitView": "Fit to view",
		"artifacts.canvas.minimap": "Board overview",
		"artifacts.canvas.emptyBoard": "Empty board. Insert a block or draw on it.",
		"artifacts.canvas.loading": "Opening the board…",
		"artifacts.canvas.loadFailed": "Could not open the board.",
		"artifacts.canvas.retry": "Retry",
		"artifacts.canvas.reload": "Reload",
		"artifacts.canvas.saved": "Saved",
		"artifacts.canvas.saving": "Saving…",
		"artifacts.canvas.saveFailed": "Could not save the board.",
		"artifacts.canvas.saveConflict":
			"Alfy or another window changed the board, so your last step was not saved. Reload to see the newest version.",
		"artifacts.canvas.offline":
			"You are offline. Your drawing is kept and will be saved when the connection is back.",
		"artifacts.canvas.tooLarge": "This board is too big to save.",
		"artifacts.canvas.deletedWhileOpen": "This board was deleted.",
		"artifacts.canvas.noAccess": "You do not have access to this board.",
		// What the flow library reads out for its own elements, in the reader's language.
		"artifacts.canvas.a11y.node":
			"Press Enter or Space to select a block. Press Delete to remove it and Escape to let go.",
		"artifacts.canvas.a11y.nodeKeyboard":
			"Press Enter or Space to select a block. You can then use the arrow keys to move it. Press Delete to remove it and Escape to let go.",
		"artifacts.canvas.a11y.moved":
			"Moved the selected block. New position, x: {x}, y: {y}",
		"artifacts.canvas.a11y.edge":
			"Press Enter or Space to select a connection. You can then press Delete to remove it or Escape to let go.",
		"artifacts.canvas.a11y.handle": "Connection point",
		// Comments on the board (S3-C): the tool that places one, the pin it leaves,
		// the line that says what it is on, and what a board's @Alfy reply reads.
		// The list's own words (Comments, resolved toggle, empty states) are the
		// Document's `artifacts.document.margin.*` and `.comment.*`: one comment
		// feature, one vocabulary.
		"artifacts.canvas.tool.comment": "Comment",
		"artifacts.canvas.comment.placeHint":
			"Click the board or a block to place a comment.",
		"artifacts.canvas.comment.pin": "Comment {n} on the board",
		"artifacts.canvas.comment.pinResolved":
			"Comment {n} on the board, resolved",
		"artifacts.canvas.comment.pinDraft": "New comment, not posted yet",
		"artifacts.canvas.comment.spot": "a spot on the board",
		"artifacts.canvas.comment.blockGone": "The block is gone.",
		"artifacts.canvas.comment.orphanedGroup":
			"{count} {count, plural, one {comment} other {comments}} on a block that was removed",
		"artifacts.canvas.comment.empty":
			"No comments yet. Choose Comment, then click a block or a spot on the board.",
		// A colon, not a suffix, joins the target: the target is a block's own words.
		"artifacts.canvas.comment.newOn": "New comment on: {target}",
		"artifacts.canvas.comment.placeholder":
			"Write a comment. Use @Alfy to ask for a change.",
		"artifacts.canvas.comment.alfyHint":
			"Alfy answers here and can change the board.",
		"artifacts.canvas.comment.replyPlaceholder":
			"Reply, or ask @Alfy to change the board…",
		"artifacts.canvas.comment.quoteA11y": "Show {target} on the board",
		"artifacts.canvas.comment.alfyRefused":
			"I left the board as it is — this comment didn't lead to a change I could make safely.",
		"artifacts.canvas.comment.skippedItem": "{target}: {reason}",
		"artifacts.canvas.comment.landed": "Alfy changed the board.",
		"artifacts.canvas.comment.placed":
			"Comment started. Write it in the comments list.",
		"artifacts.canvas.comment.alfyFailed":
			"Alfy could not answer just now. Your comment is posted.",
		"artifacts.canvas.comment.updateFailed": "Could not update this comment.",
		// Alfy's change on the board (S3-A, ruling 63): the arranging state, the
		// landing, and the one review of it (Keep or Undo for the whole change).
		"artifacts.canvas.arranging": "Alfy is arranging the board…",
		"artifacts.canvas.changes.title": "Alfy changed {count} blocks",
		"artifacts.canvas.changes.titleOne": "Alfy changed 1 block",
		"artifacts.canvas.changes.titleShort": "{count} blocks changed",
		"artifacts.canvas.changes.titleShortOne": "1 block changed",
		"artifacts.canvas.changes.moved": "Moved",
		"artifacts.canvas.changes.resized": "Resized",
		"artifacts.canvas.changes.wordsBefore": "Words changed. Before:",
		"artifacts.canvas.changes.added": "Added",
		"artifacts.canvas.changes.removed": "Removed",
		"artifacts.canvas.changes.changedSince":
			"This block changed since. Use History.",
		"artifacts.canvas.changes.undoAllLeft":
			"Put back {put} blocks. Left {left} blocks you changed since.",
		"artifacts.canvas.changes.undoAllLeftOne":
			"Put back {put} blocks. Left 1 block you changed since.",
		"artifacts.canvas.changes.undoAllOneEach":
			"Put back 1 block. Left 1 block you changed since.",
		"artifacts.canvas.changes.newBlock": "a new block",
		"artifacts.canvas.changes.keptYours": "Kept your version of {count} blocks",
		"artifacts.canvas.changes.keptYoursOne": "Kept your version of 1 block",
		"artifacts.canvas.changes.arrowAdded": "Arrow added",
		"artifacts.canvas.changes.arrowRemoved": "Arrow removed",
		"artifacts.canvas.changes.arrowChanged": "Arrow label changed",
		"artifacts.canvas.changes.updated": "Changed",
		"artifacts.canvas.changes.showBlock": "Show this block change",
		"artifacts.canvas.changes.block": "a block",
		"artifacts.canvas.changes.refusedGeneric": "Alfy could not change it.",
		"artifacts.canvas.changes.leftAlone": "Left {count} blocks alone: {reason}",
		"artifacts.canvas.changes.leftAloneOne": "Left 1 block alone: {reason}",
		"artifacts.card.changedBlocks": "Changed {count} blocks of {title}",
		"artifacts.card.changedBlock": "Changed 1 block of {title}",
		"artifacts.canvas.review.regionLabel": "Alfy's changes to the board",
		"artifacts.canvas.review.summary":
			"Alfy changed {count} {count, plural, one {block} other {blocks}}.",
		"artifacts.canvas.review.summaryRemoved":
			"Alfy removed {count} {count, plural, one {block} other {blocks}}.",
		"artifacts.canvas.review.summaryBoth":
			"Alfy changed {changed} {changed, plural, one {block} other {blocks}} and removed {removed}.",
		// What a phone's bar says instead: its sentence has about 126 px beside the two
		// buttons, and the long one took three lines there.
		"artifacts.canvas.review.summaryBothShort":
			"Alfy: {changed} changed, {removed} removed.",
		"artifacts.canvas.review.landed": "{summary} Review it below the board.",
		"artifacts.canvas.review.landedLeft":
			"{summary} Left {left} alone. Review it below the board.",
		"artifacts.canvas.review.refused":
			"Alfy skipped {count} {count, plural, one {change} other {changes}}.",
		"artifacts.canvas.review.undoRefused":
			"Alfy's change can't be undone here because the board has changed since. Open History to go back to an earlier one.",
		"artifacts.canvas.review.undoFailed":
			"Could not undo Alfy's change. Try again, or open History.",
		"artifacts.canvas.review.openHistory": "Open History",
		// Asking Alfy about blocks, or the board (S3-A): the toolbar's button, the pill a
		// selection raises, and what a request about several blocks says it is about.
		"artifacts.canvas.ask": "Ask Alfy",
		"artifacts.canvas.ask.wholeBoard": "The whole board",
		"artifacts.canvas.ask.photo": "Photo",
		"artifacts.canvas.ask.more": "+{count} more",
		"artifacts.canvas.selection.note": "Note",
		"artifacts.canvas.ask.busy":
			"Alfy is still arranging. Try again in a moment.",
		"artifacts.canvas.selection.label": "Selection",
		// Several blocks picked at once (OW-2): the box's toolbar, and what a long press says.
		"artifacts.canvas.group.label": "{count} blocks selected",
		"artifacts.canvas.group.delete": "Delete {count} blocks",
		"artifacts.canvas.group.touchHint":
			"Selection started. Tap blocks to add or remove them.",
		// Frames and reparenting (S3-F): what a screen reader hears when a block
		// joins or leaves a frame by a drag.
		"artifacts.canvas.movedIntoFrame": "Moved into the frame {frame}.",
		"artifacts.canvas.movedOutOfFrame": "Moved out of the frame {frame}.",
		// The blocks made from the chat (S3-R1): the three kinds' names (the
		// screen-reader name of a node reads them), the Insert menu's "From this
		// chat" section, and what each block says about itself.
		"artifacts.canvas.insert.map": "Map",
		"artifacts.canvas.insert.file": "File",
		"artifacts.canvas.insert.app": "App",
		"artifacts.canvas.chat.title": "From this chat",
		"artifacts.canvas.chat.files": "Files",
		"artifacts.canvas.chat.apps": "Apps",
		"artifacts.canvas.chat.maps": "Maps",
		"artifacts.canvas.chat.charts": "Charts",
		"artifacts.canvas.chat.loading": "Looking through this chat…",
		"artifacts.canvas.chat.empty": "Nothing from this chat to insert yet.",
		"artifacts.canvas.chat.failed": "Couldn't look through this chat.",
		"artifacts.canvas.chat.retry": "Try again",
		"artifacts.canvas.chat.chartType.bar": "Bar chart",
		"artifacts.canvas.chat.chartType.line": "Line chart",
		"artifacts.canvas.chat.chartType.pie": "Pie chart",
		"artifacts.canvas.chat.chartType.doughnut": "Doughnut chart",
		"artifacts.canvas.chat.chartType.radar": "Radar chart",
		"artifacts.canvas.chat.chartType.polarArea": "Polar area chart",
		"artifacts.canvas.chat.chartType.scatter": "Scatter chart",
		"artifacts.canvas.chat.chartType.bubble": "Bubble chart",
		"artifacts.canvas.chat.chartType.other": "Chart",
		// Diagrams (Mermaid, the chat's own ```mermaid fences): what "From this chat"
		// calls them, and what a block of one is called when its source has no title.
		"artifacts.canvas.insert.mermaid": "Diagram",
		"artifacts.canvas.chat.diagrams": "Diagrams",
		"artifacts.canvas.chat.diagramType.flowchart": "Flowchart",
		"artifacts.canvas.chat.diagramType.sequence": "Sequence diagram",
		"artifacts.canvas.chat.diagramType.class": "Class diagram",
		"artifacts.canvas.chat.diagramType.state": "State diagram",
		"artifacts.canvas.chat.diagramType.er": "ER diagram",
		"artifacts.canvas.chat.diagramType.gantt": "Gantt chart",
		"artifacts.canvas.chat.diagramType.pie": "Pie chart",
		"artifacts.canvas.chat.diagramType.other": "Diagram",
		"artifacts.canvas.file.open": "Open {name}",
		"artifacts.canvas.app.loading": "Opening the App…",
		"artifacts.canvas.app.gone": "This App is no longer available.",
		"artifacts.canvas.app.stillInHistory":
			"The App runs on the live board, not in History.",
		"artifacts.canvas.app.failed": "Couldn't open this App.",
		"artifacts.canvas.block.loadFailed": "This block could not load.",
		// Photos and live web (S3-R2): the two blocks with nothing to reuse from the
		// chat. The Insert menu names them beside the other kinds, "From this chat"
		// lists the photo and web searches the chat ran, and a live-web block says how
		// old its snapshot is and refreshes it.
		"artifacts.canvas.insert.photo": "Photos",
		"artifacts.canvas.insert.liveweb": "Live web",
		"artifacts.canvas.chat.photos": "Photos",
		"artifacts.canvas.chat.searches": "Web searches",
		"artifacts.canvas.chat.photoSearch": "Photo search",
		"artifacts.canvas.chat.photoCount":
			"{count} {count, plural, one {photo} other {photos}}",
		"artifacts.canvas.chat.sourceCount":
			"{count} {count, plural, one {source} other {sources}}",
		"artifacts.canvas.chat.webSearch.row": "Search the web…",
		"artifacts.canvas.chat.webSearch.label": "Search the web",
		"artifacts.canvas.chat.webSearch.placeholder":
			"What should the board look up?",
		"artifacts.canvas.chat.webSearch.submit": "Search",
		"artifacts.canvas.chat.webSearch.busy": "Searching the web…",
		"artifacts.canvas.chat.webSearch.failed":
			"The search did not work. Try again.",
		"artifacts.canvas.chat.webSearch.empty":
			"Nothing came back for that search.",
		"artifacts.canvas.chat.webSearch.tooOften":
			"That is a lot of searches at once. Wait a moment.",
		"artifacts.canvas.photo.alt": "Photo {number}",
		"artifacts.canvas.photo.open": "Open photo {number} of {total}",
		"artifacts.canvas.photo.unavailable": "Photo not available",
		"artifacts.canvas.photo.empty": "No photos in this block.",
		"artifacts.canvas.liveweb.updated": "Updated {when}",
		"artifacts.canvas.liveweb.more": "+{count} more",
		"artifacts.canvas.liveweb.none": "No sources in this block.",
		"artifacts.canvas.staleBadge": "Not live",
		"artifacts.canvas.refresh": "Refresh",
		"artifacts.canvas.refreshing": "Refreshing…",
		"artifacts.canvas.refreshFailed": "Could not refresh this block.",
		"artifacts.canvas.refreshNothing": "The search returned no results.",
		"artifacts.canvas.refreshTooOften":
			"Too many searches at once. Try again in a moment.",
		// The drawing layer (S3-F): tools, inks, and what the layer says about itself.
		"artifacts.canvas.tool.draw": "Draw",
		"artifacts.canvas.tool.pen": "Pen",
		"artifacts.canvas.tool.highlighter": "Highlighter",
		"artifacts.canvas.tool.line": "Line",
		"artifacts.canvas.tool.arrow": "Arrow",
		"artifacts.canvas.tool.rect": "Rectangle",
		"artifacts.canvas.tool.ellipse": "Ellipse",
		"artifacts.canvas.tool.text": "Text",
		"artifacts.canvas.tool.eraser": "Eraser",
		"artifacts.canvas.drawTools": "Drawing tools",
		"artifacts.canvas.ink.blue": "Blue ink",
		"artifacts.canvas.ink.red": "Red ink",
		"artifacts.canvas.ink.green": "Green ink",
		"artifacts.canvas.ink.graphite": "Graphite ink",
		"artifacts.canvas.drawingLayer": "Drawing layer",
		"artifacts.canvas.drawingLayer.marks":
			"{count} {count, plural, one {mark} other {marks}} drawn on the board.",
		"artifacts.canvas.textMark": "Text on the board",
		"artifacts.canvas.markDeleted": "Mark removed.",
		"artifacts.canvas.markErased": "Marks erased.",
		"artifacts.canvas.drawingLimit":
			"The board holds at most {count} marks. Erase one to draw more.",
		// A picture of the board (S3-X): the header's Download offers the board as a
		// PNG, and the blocks a picture cannot carry live (an App, a map, photos, a web
		// search) are drawn from a still image or, with none, as a card that says so.
		"artifacts.canvas.export.title": "Download “{title}”",
		"artifacts.canvas.export.close": "Close",
		"artifacts.canvas.export.png": "PNG image",
		"artifacts.canvas.export.pngHint": "The whole board as one picture.",
		"artifacts.canvas.export.preparing": "Drawing the board…",
		"artifacts.canvas.export.saved":
			"The picture is saved with this chat's files.",
		"artifacts.canvas.export.again": "Download again",
		"artifacts.canvas.export.failed": "Could not export the board.",
		"artifacts.canvas.export.tryAgain": "Try again",
		"artifacts.canvas.export.empty":
			"There is nothing on the board to export yet.",
		"artifacts.canvas.export.noConversation":
			"This board belongs to no chat, so it cannot be exported.",
		"artifacts.canvas.export.tooLarge":
			"The picture is too large to keep. Try a smaller board.",
		"artifacts.canvas.exportMissingPosters":
			"{count} {count, plural, one {block was} other {blocks were}} drawn as a card, without the live view: {names}",
		"artifacts.canvas.posterFailed":
			"Could not make a still image of this block.",
		"artifacts.canvas.mapNotLive": "Basemap not live",
		"artifacts.canvas.export.stillApp":
			"The live App is not part of this image.",
		"artifacts.canvas.export.stillMap":
			"The live map is not part of this image.",
		"artifacts.canvas.export.stillPhoto":
			"The photos are not part of this image.",
		"artifacts.canvas.export.stillWeb":
			"The live web results are not part of this image.",
		"artifacts.canvas.export.stillOther":
			"This block is not part of this image.",
		// After the Canvas review (RV-3, cluster B).
		"artifacts.canvas.block.drawFailed": "This block could not be drawn.",
		// Changing what was inserted (CV-B): the form of a chart and a diagram (its
		// data or source and its title) and the title of a checklist, a map, an App
		// and a photo block. Edit, Save and Cancel are the common words.
		"artifacts.canvas.edit.title": "Title",
		"artifacts.canvas.edit.chartSource": "Chart data (JSON)",
		"artifacts.canvas.edit.diagramSource": "Diagram source (Mermaid)",
		"artifacts.canvas.edit.error.empty": "This cannot be empty.",
		"artifacts.canvas.edit.error.tooLong":
			"This is longer than a board can keep.",
		"artifacts.canvas.edit.error.notChart":
			'This is not a chart yet: it needs a "type" and some "data".',
		// Opening what a block points at (CV-B2): a File block is picked by a click,
		// like every other block, and opened by a double-click, Enter or its Open button.
		"artifacts.canvas.file.hint": "Double-click to open",
		// A project's bundle (Slice 5b · T5): the Files dialog lists the
		// Documents, Apps and Canvases its chats made beside its files. A row
		// says which chat made it; its time is the Added column's, so it is not
		// said twice. Once any of them is not a file the counts read "items", and
		// the dialog's footer adds the note to that count.
		"artifacts.bundle.fromChat": "from “{title}”",
		"artifacts.bundle.items":
			"{count} {count, plural, one {item} other {items}}",
		"artifacts.bundle.footerNote": "removing one here keeps it in your library",
		// The message's Sources panel (Slice 5b · T4): what the turn made or
		// changed, under its own heading beside what it found. Each row is named
		// by its kind through artifacts.type.*, never by this string.
		"artifacts.evidence.madeInThisChat": "Made in this chat",
		// Ruling 76 (the versioning build): History is a mode of the panel and the
		// header says what happened last, not a number (versioning.md §5.1, §8).
		// The block grows with the History mode itself (the old Versions sheet and its
		// keys are gone). Every phrase is short on purpose: it sits beside the kind
		// in the header and, on a 390 px phone, shares its line with it.
		"artifacts.history.title": "History",
		"artifacts.history.buttonA11y": "History. Last change: {phrase}",
		"artifacts.history.phrase.youEdited": "Edited by you",
		"artifacts.history.phrase.alfyChanged": "Changed by Alfy",
		"artifacts.history.phrase.alfyWrote": "Written by Alfy",
		"artifacts.history.phrase.alfyBuilt": "Built by Alfy",
		"artifacts.history.phrase.youRestored": "Restored by you",
		"artifacts.history.phrase.alfyRebuilt": "Rebuilt by Alfy",
		"artifacts.history.phrase.youUndid": "Alfy's change undone",
		"artifacts.history.phrase.youBroughtBack": "Brought back by you",
		"artifacts.history.phrase.edited": "Edited",
		"artifacts.history.phrase.alfyMade": "Made by Alfy",
		"artifacts.history.phrase.yourPhoto": "Your photo",
		"artifacts.history.phrase.youPicked": "Picked by you",
		// The in-chat card's facts line, in place of the version number it used
		// to end with ("Document · 3 tabs · edited 2 min ago").
		"artifacts.card.edited": "edited {when}",
		"artifacts.history.regionA11y": "History of {title}",
		"artifacts.history.close": "Close history",
		"artifacts.history.listA11y": "Versions",
		"artifacts.history.filterAll": "All",
		"artifacts.history.filterNamed": "Named",
		"artifacts.history.filterA11y": "Show",
		"artifacts.history.today": "Today",
		"artifacts.history.yesterday": "Yesterday",
		"artifacts.history.now": "Now",
		"artifacts.history.sameAsNow": "Same as now",
		"artifacts.history.sameAs": "Same as {when}",
		"artifacts.history.restoredFromHere": "Restored from here · {when}",
		"artifacts.history.undoneLater": "Undone later · {when}",
		"artifacts.history.status.waiting": "Waiting for you",
		"artifacts.history.status.kept": "Kept",
		"artifacts.history.status.undone": "Undone",
		"artifacts.history.status.partly": "Partly kept",
		"artifacts.history.review": "Review",
		"artifacts.history.fromChat": "From the chat",
		"artifacts.history.older": "Show older",
		"artifacts.history.loadError": "Couldn't load the history.",
		"artifacts.history.oneVersion":
			"Changes you and Alfy make will appear here.",
		"artifacts.history.help":
			"{keys} undoes your last steps. Undo on Alfy's change undoes just that change. Restore brings back a whole version.",
		"artifacts.history.helpTouch":
			"Undo on Alfy's change undoes just that change. Restore brings back a whole version.",
		"artifacts.history.helpImage": "Restore brings back a whole version.",
		"artifacts.history.helpDismiss": "Got it",
		"artifacts.history.deleted.document": "This document was deleted.",
		"artifacts.history.deleted.app": "This app was deleted.",
		"artifacts.history.deleted.canvas": "This canvas was deleted.",
		"artifacts.history.deleted.slides": "These slides were deleted.",
		"artifacts.history.deleted.file": "This file was deleted.",
		"artifacts.history.deleted.image": "This picture was deleted.",
		"artifacts.history.back": "History",
		"artifacts.history.previewA11y": "{label}",
		"artifacts.history.moment.firstDraft": "Alfy wrote the first draft",
		"artifacts.history.moment.firstDraftBoard": "Alfy made the board",
		"artifacts.history.moment.appMade": "Alfy built the app",
		"artifacts.history.moment.keptFromChat":
			"You kept Alfy's reply as a document",
		"artifacts.history.moment.savedAsCopy": "You saved it as a new document",
		"artifacts.history.moment.madeAgain": "Alfy made it again",
		"artifacts.history.moment.userPhoto": "Your photo",
		"artifacts.history.moment.pickedTake": "You picked another take",
		"artifacts.history.moment.firstPicture": "Alfy made the picture",
		"artifacts.history.moment.alfyChangedPicture": "Alfy changed the picture",
		"artifacts.history.moment.youEdited": "You edited",
		"artifacts.history.moment.youChangedBoard": "You changed the board",
		"artifacts.history.moment.tick": "You ticked “{text}”",
		"artifacts.history.moment.untick": "You unticked “{text}”",
		"artifacts.history.moment.alfyEdit": "Alfy: {text}",
		"artifacts.history.moment.alfyEditFallback": "Alfy changed it",
		"artifacts.history.moment.alfyReplyEdit":
			"Alfy changed it, answering your comment",
		"artifacts.history.moment.appRebuilt": "Alfy rebuilt the app: “{text}”",
		"artifacts.history.moment.undidFolded": "You undid it",
		"artifacts.history.moment.undid": "You undid Alfy's change",
		"artifacts.history.moment.undidNamed": "You undid Alfy's change “{text}”",
		"artifacts.history.moment.redid": "You brought it back",
		"artifacts.history.moment.restored": "You restored {when}",
		"artifacts.history.moment.restoredNamed": "You restored “{name}”",
		"artifacts.history.moment.restoredEarlier":
			"You restored an earlier version",
		"artifacts.history.moment.undidRestore": "You undid the restore",
		"artifacts.history.moment.alfyTurn": "Alfy made {count} changes",
		"artifacts.history.detail.changed": "Changed “{label}”",
		"artifacts.history.detail.changedMore": "Changed “{label}” and {n} more",
		"artifacts.history.detail.changedPlain":
			"Changed {count} {count, plural, one {paragraph} other {paragraphs}}",
		"artifacts.history.detail.added": "New: “{label}”",
		"artifacts.history.detail.addedMore": "New: “{label}” and {n} more",
		"artifacts.history.detail.addedPlain":
			"New: {count} {count, plural, one {paragraph} other {paragraphs}}",
		"artifacts.history.detail.removed":
			"Removed: {count} {count, plural, one {paragraph} other {paragraphs}}",
		"artifacts.history.detail.inTab": "in {tab}",
		"artifacts.history.detail.fromPictures": "from {count} pictures",
		"artifacts.history.detail.canvasAdded": "{count} added",
		"artifacts.history.detail.canvasChanged": "{count} changed",
		"artifacts.history.detail.canvasMoved": "{count} moved",
		"artifacts.history.detail.canvasRemoved": "{count} removed",
		"artifacts.history.detail.lines":
			"{count} {count, plural, one {line} other {lines}} changed",
		"artifacts.history.detail.large": "Large change",
		"artifacts.history.compare.now": "Compare with now",
		"artifacts.history.change.prev": "Previous change",
		"artifacts.history.change.next": "Next change",
		"artifacts.history.change.count": "{i} / {n}",
		"artifacts.history.change.countA11y": "Change {i} of {n}",
		"artifacts.history.added": "Added: ",
		"artifacts.history.removedSr": "Removed: ",
		"artifacts.history.unchanged":
			"{count} unchanged {count, plural, one {paragraph} other {paragraphs}}",
		"artifacts.history.noChanges": "Nothing changed in this version",
		"artifacts.history.tooLarge":
			"Too large to compare; you can still restore it",
		"artifacts.history.versionFine": "Version {n}",
		"artifacts.history.live.selected": "{when}, {headline}.",
		"artifacts.history.live.changes":
			"{count} {count, plural, one {change} other {changes}}.",
		"artifacts.history.live.newMoment": "New: {headline}",
		"artifacts.history.momentPrev": "Previous version",
		"artifacts.history.momentNext": "Next version",
		"artifacts.history.previewError": "Couldn't load this version.",
		"artifacts.history.restore": "Restore",
		"artifacts.history.restoreVersion": "Restore this version",
		"artifacts.history.changedSince": "This part changed since. Use Restore.",
		"artifacts.history.undoChangeFailed": "Could not undo this change.",
		"artifacts.history.restoreQ":
			"Bring back {when}? What you have now stays in History.",
		"artifacts.history.restoreQNamed":
			"Bring back “{name}”? What you have now stays in History.",
		"artifacts.history.restoreTabs": "Tabs keep their current names.",
		"artifacts.history.restoreElsewhere":
			"It changes in “{chat}” too, where it was made.",
		"artifacts.history.restoreElsewhereGeneric":
			"It changes in the chat where it was made too.",
		"artifacts.history.restoreWaiting":
			"Alfy's change waiting for you goes with it.",
		"artifacts.history.restoreAppData": "Saved data stays as it is now.",
		"artifacts.history.restored": "Restored {when}",
		"artifacts.history.restoredA11y":
			"Restored {when}. The version before it is in History.",
		"artifacts.history.restoreMoved":
			"It changed while you were looking. Here's the latest.",
		"artifacts.history.restoreOffline": "You're offline",
		"artifacts.history.restoreNotRunnable":
			"It can't run any more, so it can't be restored.",
		"artifacts.history.restoreChecking": "Checking that it can still run…",
		"artifacts.history.restoreNotShown": "This version didn't open.",
		"artifacts.history.restoreFailed":
			"Couldn't restore this version. Try again.",
		"artifacts.history.undo": "Undo",
		"artifacts.history.name": "Name",
		"artifacts.history.rename": "Rename",
		"artifacts.history.removeName": "Remove name",
		"artifacts.history.nameField": "Name this version",
		"artifacts.history.namePlaceholder": "e.g. Before the client call",
		"artifacts.history.named": "Named “{name}”",
		"artifacts.history.nameFailed": "Couldn't save the name. Try again.",
		"artifacts.history.nextEditsNew": "Your next edits start a new version.",
		// The board's preview in History (ruling 76, versioning.md §5.4): the tags on
		// the blocks, and the list of changes a screen reader and the stepper walk.
		"artifacts.history.canvas.tagNew": "New",
		"artifacts.history.canvas.tagMoved": "Moved",
		"artifacts.history.canvas.tagRemoved": "Removed",
		"artifacts.history.canvas.changesLabel": "Changes on the board",
		"artifacts.history.canvas.change.added": "{label}, added",
		"artifacts.history.canvas.change.changed": "{label}, changed",
		"artifacts.history.canvas.change.moved": "{label}, moved",
		"artifacts.history.canvas.change.linked": "{label}, connection changed",
		"artifacts.history.canvas.change.removed": "{label}, removed",
		"artifacts.history.canvas.emptyBoard": "This version has no blocks.",
		// An App's preview in History (ruling 76, versioning.md §5.4, Q7).
		"artifacts.history.appRuns":
			"Runs with today's saved data; changes aren't saved.",
		"artifacts.history.app.codeOnly":
			"This version can't run any more, so only its code is shown.",
		"artifacts.history.app.codeLabel": "Source of this version",
		"artifacts.history.app.noSource": "This version has no source.",
		"artifacts.history.app.unchangedLines":
			"{count} unchanged {count, plural, one {line} other {lines}}",
		// What every picture or video card says, whichever it is about (the one
		// card shell, `components/artifacts/takes/`): its queue line and countdown,
		// its failures, and the buttons of its actions row and More menu. A kind's
		// own sentences ("Making the picture…") are its `artifacts.image.card.*`
		// and `artifacts.video.card.*`.
		"artifacts.take.nextUp": "Next up",
		"artifacts.take.ahead": "{count} ahead of this one",
		"artifacts.take.eta": "About {count} s left",
		"artifacts.take.etaMinutes": "About {count} min left",
		// The take has run past its estimate: in its last step, and before it.
		"artifacts.take.almostDone": "Almost done…",
		"artifacts.take.longer": "Taking a little longer…",
		"artifacts.take.failed": "Couldn't make this one.",
		"artifacts.take.nothingSaved": "Nothing was saved.",
		"artifacts.take.stopped": "Stopped.",
		"artifacts.take.stop": "Stop",
		"artifacts.take.tryAgain": "Try again",
		"artifacts.take.another": "Another",
		"artifacts.take.more": "More",
		"artifacts.take.download": "Download",
		"artifacts.take.history": "History",
		"artifacts.take.actionFailed": "That didn't work. Try again in a moment.",
		"artifacts.take.elsewhereDetail": "Open it from the chat it was made in.",
		// The picture card (a chat card for a made or changed picture).
		"artifacts.image.subtitle.photo": "Image · from your photo",
		"artifacts.image.subtitle.pictures": "Image · from {count} pictures",
		"artifacts.image.subtitle.takes": "Image · {count} takes",
		"artifacts.image.card.making": "Making the picture…",
		"artifacts.image.card.waiting": "Another picture is being made",
		"artifacts.image.card.starting": "Starting the picture maker…",
		"artifacts.image.card.startingDetail":
			"After a quiet spell the model loads first, so this one takes longer.",
		"artifacts.image.card.unavailable": "Pictures can't be made right now.",
		"artifacts.image.card.blocked": "This picture was blocked.",
		"artifacts.image.card.blockedDetail":
			"It looked explicit, so it wasn't shown or kept.",
		"artifacts.image.card.unchecked": "This picture couldn't be checked.",
		"artifacts.image.card.uncheckedDetail":
			"Pictures are checked before they're shown, so this one wasn't kept.",
		"artifacts.image.card.useThis": "Use this",
		"artifacts.image.card.inUse": "In use",
		"artifacts.image.card.attach": "Attach",
		"artifacts.image.history.attach": "Attach to chat",
		"artifacts.image.history.edit": "Edit this version",
		"artifacts.image.history.editStop": "Stop editing",
		"artifacts.image.attachNamed": "Attach: {name}",
		"artifacts.image.card.before": "Before",
		"artifacts.image.card.after": "After",
		"artifacts.image.card.madeFrom": "Made from",
		"artifacts.image.card.seeThrough": "See-through background",
		"artifacts.image.card.takeAlt": "{title}, take {number}",
		"artifacts.image.card.checkingAgain": "Alfy is trying once more…",
		"artifacts.image.card.goneDetail": "The picture is no longer kept.",
		"artifacts.image.panel.loadFailed": "Could not open the picture.",
		"artifacts.image.panel.compare":
			"Compare with the picture it was made from",
		"artifacts.image.panel.versions": "Earlier pictures",
		"artifacts.image.panel.mark": "Mark",
		"artifacts.image.enlarge": "Enlarge picture",
		"artifacts.image.panel.markHint": "Drag to draw a box",
		"artifacts.image.panel.markedPhone":
			"{letters} marked. Add more, or continue.",
		"artifacts.image.panel.markedDesktop":
			"{letters} marked. Say what to change below.",
		"artifacts.image.panel.markContinue": "Tell Alfy what to change",
		"artifacts.image.panel.marksMoved": "Marks moved to {name}",
		"artifacts.image.panel.marksMovedUndo": "Undo",
		"artifacts.image.panel.markA11y": "Mark {letter}, tap to remove",
		"artifacts.image.panel.tooManyMarks": "Up to 8 marks",
		"artifacts.image.history.wipe": "Drag to compare",
		"artifacts.image.history.prompt": "Prompt Alfy sent",
		"artifacts.image.history.marks": "With marks {letters}",
		"artifacts.image.history.then": "Then",

		// The Video kind (LTX video plan, slice 3): a short clip's card, player
		// and panel. It is the picture card's sibling — same states, same words
		// where the meaning is the same — with a clip's own things added: a
		// VIDEO badge on the stage, the clip's length, and a player.
		"artifacts.video.badge": "VIDEO",
		"artifacts.video.card.making": "Making the video…",
		"artifacts.video.card.starting": "Starting the video maker…",
		"artifacts.video.card.startingDetail":
			"After a pause the model loads first, so this takes longer.",
		"artifacts.video.card.unavailable": "Videos can't be made right now.",
		"artifacts.video.card.blocked": "This video was blocked.",
		"artifacts.video.card.blockedDetail":
			"It looked explicit, so it isn't shown and wasn't kept.",
		"artifacts.video.card.unchecked": "This video couldn't be checked.",
		"artifacts.video.card.uncheckedDetail":
			"Videos are checked before they appear, so it wasn't kept.",
		"artifacts.video.card.downloadGif": "Download as GIF",
		"artifacts.video.card.historyUnavailable":
			"History isn't shown for a clip yet.",
		"artifacts.video.card.lengthA11y": "{count} seconds long",
		"artifacts.video.card.goneDetail": "The video is no longer kept.",
		"artifacts.video.panel.loading": "Opening the video…",
		"artifacts.video.panel.loadFailed": "Couldn't open the video.",
		"artifacts.video.panel.downloadTitle": "Download {title}",
		"artifacts.video.panel.downloadMp4": "Download as MP4",
		"artifacts.video.panel.downloadGif": "Download as GIF",
		"artifacts.video.player.label": "{title} video player",
		"artifacts.video.player.loopOn": "Loop on",
		"artifacts.video.player.loopOff": "Loop off",
		"artifacts.video.player.muted": "Muted",
		"artifacts.video.player.unmuted": "Unmuted",
		"artifacts.video.player.play": "Play video",
		"artifacts.video.player.pause": "Pause video",
		"artifacts.video.player.fullscreen": "Enter fullscreen",
		"artifacts.video.player.exitFullscreen": "Exit fullscreen",
		"artifacts.video.player.position": "Position",
		"artifacts.video.player.loop": "Loop",
		"artifacts.video.player.mute": "Mute",
		"artifacts.video.player.positionAt": "{current} of {duration} seconds",
		"artifacts.video.player.keys":
			"Space plays or pauses. Left and right seek. Up and down change the volume. M mutes, L loops, F goes fullscreen.",
		"artifacts.video.row.making": "Making a video",
		"artifacts.video.row.made": "Made",
		"artifacts.video.row.stopped": "Stopped the video",
		"artifacts.video.row.stillMaking": "The video is still being made",
		"artifacts.video.row.failed": "Couldn't make the video",
		"artifacts.video.row.blocked": "The video was blocked",
	},
	hu: {
		"artifacts.header.buttonA11y": "Nyisd meg a beszélgetés elemeit ({count})",
		"artifacts.header.buttonA11yPending":
			"Nyisd meg a beszélgetés elemeit ({count}) — egy módosítás vár rád",
		// A kettőspont a "-ról/-ről" rag nélkül old meg egy tetszőleges,
		// felhasználó/AI adta címet — a magyar toldalék a cím végződésétől
		// függne, ami egy dinamikus értéknél nem garantálható.
		"artifacts.chat.composerPlaceholder": "Kérdezd Alfyt erről: {title}…",
		// Same colon trick as above, for the same reason.
		"artifacts.chat.composerPlaceholderApp": "Kérj módosítást: {title}",
		"artifacts.panel.crumb": "Vissza",
		"artifacts.panel.title": "A beszélgetés elemei",
		"artifacts.panel.count": "{count} elem · legújabb elöl",
		"artifacts.panel.list": "Lista megjelenítése",
		"artifacts.panel.back": "Vissza az elemhez",
		"artifacts.panel.fileBack": "Vissza",
		"artifacts.panel.empty": "Itt még nem készült semmi.",
		"artifacts.panel.landmark": "{title}, {kind}",
		"artifacts.panel.pendingReview": "{count} módosítás vár rád",
		"artifacts.panel.reviewed": "Átnézve",
		// No ICU plural here on purpose, matching cardSubtitle above: Hungarian
		// nouns after a numeral stay singular.
		"artifacts.panel.leftAlone": "{count} részt nem érintett",
		"artifacts.panel.backA11y": "Vissza a beszélgetés elemeihez",
		"artifacts.tour.region": "Így működik ez a típus",
		"artifacts.tour.stepOf": "{n}. lépés / {m}",
		// A számnév után a főnév egyes számban marad: nincs többes szám.
		"artifacts.tour.dots": "{count} lépés",
		"artifacts.tour.next": "Tovább",
		"artifacts.tour.back": "Vissza",
		"artifacts.tour.done": "Értem",
		"artifacts.tour.skip": "Kihagyás",
		"artifacts.tour.replayHint": "Egyszer látod. Bármikor újranézheted.",
		"artifacts.tour.replayOpened": "Újranézés",
		"artifacts.tour.replay": "Újra megnézem",
		"artifacts.card.open": "Megnyitás",
		"artifacts.card.openA11y": "{title} megnyitása",
		"artifacts.card.openInPanel": "Megnyitva a panelen",
		"artifacts.card.review": "Átnézés",
		"artifacts.card.madeBy": "Alfy készítette: {when}",
		"artifacts.card.moreItems": "+{count} további",
		"artifacts.card.creatingSubtitle": "Alfy éppen ír…",
		"artifacts.card.failedTitle": "Alfynak ezt nem sikerült elkészítenie.",
		"artifacts.delete.button.document": "Dokumentum törlése",
		"artifacts.delete.button.app": "Alkalmazás törlése",
		"artifacts.delete.button.canvas": "Tábla törlése",
		"artifacts.delete.button.slides": "Diasor törlése",
		"artifacts.delete.button.file": "Fájl törlése",
		"artifacts.delete.button.video": "Videó törlése",
		"artifacts.delete.button.image": "Kép törlése",
		"artifacts.delete.title.document": "Törlöd ezt a dokumentumot?",
		"artifacts.delete.title.app": "Törlöd ezt az alkalmazást?",
		"artifacts.delete.title.canvas": "Törlöd ezt a táblát?",
		"artifacts.delete.title.slides": "Törlöd ezt a diasort?",
		"artifacts.delete.title.file": "Törlöd ezt a fájlt?",
		"artifacts.delete.title.video": "Törlöd ezt a videót?",
		"artifacts.delete.title.image": "Törlöd ezt a képet?",
		"artifacts.delete.body.document":
			"„{title}” és az összes verziója és megjegyzése törlődik. Ez nem vonható vissza.",
		"artifacts.delete.body.app":
			"„{title}”, az összes verziója és a mentett adatai törlődnek. Ez nem vonható vissza.",
		"artifacts.delete.body.canvas":
			"„{title}” és az összes verziója és megjegyzése törlődik. Ez nem vonható vissza.",
		"artifacts.delete.body.slides":
			"„{title}” és az összes verziója és megjegyzése törlődik. Ez nem vonható vissza.",
		"artifacts.delete.body.file": "„{title}” törlődik. Ez nem vonható vissza.",
		"artifacts.delete.body.video": "„{title}” törlődik. Ez nem vonható vissza.",
		"artifacts.delete.body.image": "„{title}” törlődik. Ez nem vonható vissza.",
		"artifacts.delete.bodyRegenerable.document":
			"„{title}” és az összes verziója és megjegyzése törlődik. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.bodyRegenerable.app":
			"„{title}”, az összes verziója és a mentett adatai törlődnek. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.bodyRegenerable.canvas":
			"„{title}” és az összes verziója és megjegyzése törlődik. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.bodyRegenerable.slides":
			"„{title}” és az összes verziója és megjegyzése törlődik. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.bodyRegenerable.file":
			"„{title}” törlődik. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.bodyRegenerable.video":
			"„{title}” törlődik. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.bodyRegenerable.image":
			"„{title}” törlődik. A beszélgetésből újra létrehozhatod.",
		"artifacts.delete.busy": "Törlés…",
		"artifacts.delete.failed": "Nem sikerült törölni. Próbáld újra.",
		"artifacts.delete.done.document": "Dokumentum törölve",
		"artifacts.delete.done.app": "Alkalmazás törölve",
		"artifacts.delete.done.canvas": "Tábla törölve",
		"artifacts.delete.done.slides": "Diasor törölve",
		"artifacts.delete.done.file": "Fájl törölve",
		"artifacts.delete.done.video": "Videó törölve",
		"artifacts.delete.done.image": "Kép törölve",
		"artifacts.delete.rowMenu": "További műveletek: {title}",
		"artifacts.deleted.document": "Ez a dokumentum törölve lett",
		"artifacts.deleted.app": "Ez az alkalmazás törölve lett",
		"artifacts.deleted.canvas": "Ez a tábla törölve lett",
		"artifacts.deleted.slides": "Ez a diasor törölve lett",
		"artifacts.deleted.file": "A fájl törölve lett",
		"artifacts.deleted.image": "Ez a kép törölve lett",
		"artifacts.deleted.video": "Ez a videó törölve lett",
		"artifacts.deleted.regenerate": "Újragenerálás",
		"artifacts.deleted.regenerateA11y": "{title} újragenerálása",
		"artifacts.deleted.regenerating": "Újragenerálás…",
		"artifacts.deleted.unavailable":
			"Nem generálható újra: az eredeti kérés nem maradt meg.",
		"artifacts.deleted.regenerateFailed":
			"Nem sikerült újragenerálni. Próbáld újra.",
		"artifacts.deleted.regenerated": "„{title}” újragenerálva",
		"artifacts.madeInOriginalChat": "Az eredeti beszélgetésben készült",
		"artifacts.type.file": "Fájl",
		"artifacts.type.document": "Dokumentum",
		"artifacts.type.app": "Alkalmazás",
		"artifacts.type.canvas": "Tábla",
		"artifacts.type.slides": "Diasor",
		"artifacts.type.image": "Kép",
		"artifacts.type.video": "Videó",
		"artifacts.error.load": "Nem sikerült megnyitni ezt az elemet.",
		"artifacts.error.list": "Nem sikerült betölteni a beszélgetés elemeit.",
		"artifacts.error.gone": "Ezt az elemet törölték.",
		"artifacts.error.tooLarge": "Ez az elem túl nagy ahhoz, hogy elmentsük.",
		"artifacts.action.retry": "Újrapróbálom",
		"artifacts.action.dismiss": "Elvetés",

		"artifacts.app.cardSubtitle": "Alkalmazás",
		"artifacts.app.tab.preview": "Előnézet",
		"artifacts.app.tab.code": "Kód",
		// Ruling: "shortened on purpose so the row fits 390 px; the popover's
		// title carries the full meaning" (redesign §6.5's own HU allowance).
		"artifacts.app.action.regenerate": "Módosítás…",
		"artifacts.app.action.download": "Letöltés .html-ként",
		"artifacts.app.regenerate.prompt": "Min változtasson?",
		"artifacts.app.regenerate.cancel": "Mégse",
		"artifacts.app.regenerate.rebuild": "Újraépítés",
		"artifacts.app.regenerate.effect":
			"Alfy újraépíti a kérésed szerint és ellenőrzi a tényeit. Az előző változat megmarad az előzményekben.",
		"artifacts.app.regenerate.building":
			"Alfy újraépíti · a mostani változat megmarad, amíg az új el nem készül. A mentett adataid megmaradnak.",
		"artifacts.app.regenerate.failed":
			"Alfynak nem sikerült újraépítenie. A mostani változat változatlan.",
		"artifacts.app.toast.rebuilt": "Alfy újraépítette",
		"artifacts.app.generating": "Alfy írja az alkalmazást…",
		"artifacts.app.generating.hint": "Ez néhány másodpercet vesz igénybe.",
		"artifacts.app.emptyState":
			"Itt még nincs semmi. Kérd meg Alfyt, hogy építsen egy kis eszközt.",
		"artifacts.app.failed.emptyContent":
			"Alfynak most nem sikerült megírnia az alkalmazást.",
		"artifacts.app.failed.noFence":
			"Alfy válaszolt, de nem futtatható alkalmazással.",
		"artifacts.app.failed.toolCall":
			"Alfy írás helyett körülnézni próbált. Próbáld újra.",
		"artifacts.app.failed.tooLong":
			"Az alkalmazás nagyobb lett, mint ami itt futtatható. Kérj valami kisebbet.",
		"artifacts.app.failed.contractViolation":
			"Alfy válasza megpróbálta elhagyni az alkalmazás védett területét, ezért nem jelent meg. Próbáld újra, vagy kérj valami egyszerűbbet.",
		"artifacts.app.verify.checking": "Alfy ellenőrzi az alkalmazás adatait…",
		"artifacts.app.verify.clean": "Alfy ellenőrizte az alkalmazás adatait.",
		"artifacts.app.verify.repaired":
			"Alfy ellenőrizte az adatokat, és kijavított egy dolgot.",
		"artifacts.app.verify.uncertain":
			"Alfy egy részletben nem volt biztos — lásd a megjegyzést.",
		"artifacts.app.verify.unavailable":
			"Alfy nem tudta ellenőrizni az alkalmazás adatait.",
		"artifacts.app.verify.noteTitle": "Alfy megjegyzése",
		"artifacts.app.verify.readNote": "Alfy megjegyzésének elolvasása",
		"artifacts.app.toast.undoFailed": "Ezt nem sikerült visszavonni.",
		"artifacts.app.glitch.network":
			"Ez az alkalmazás hálózatot próbált elérni. Így is működik, offline.",
		"artifacts.app.glitch.storage":
			"Ez az alkalmazás a böngésző tárolóját használta Alfyé helyett. Lehet, hogy az adatok nem maradnak meg.",
		"artifacts.app.glitch.external":
			"Ez az alkalmazás kívülről töltene be valamit. Fut, de egyes részei hiányozhatnak.",
		"artifacts.app.storage.timedOut":
			"Az alkalmazás nem érte el a mentett adatait.",
		"artifacts.app.storage.tooLarge":
			"Ez az alkalmazás többet próbált elmenteni, mint amennyi lehet.",
		"artifacts.app.storage.tooManyKeys":
			"Ez az alkalmazás túl sok külön dolgot próbált elmenteni.",
		"artifacts.app.storage.notSerialisable":
			"Ez az alkalmazás olyat próbált elmenteni, ami nem menthető.",
		"artifacts.app.frame.title": "{title} — futó alkalmazás",
		"artifacts.app.frame.loading": "Az alkalmazás betöltése…",
		"artifacts.app.frame.blocked":
			"Ebben a környezetben az alkalmazások nem futnak.",
		"artifacts.app.serve.failed": "Ezt az alkalmazást nem sikerült megnyitni.",
		"artifacts.app.frame.tripwire":
			"Ez az alkalmazás megpróbálta elhagyni a homokozóját, ezért Alfy leállította.",
		"artifacts.app.frame.reload": "Alkalmazás újratöltése",
		"artifacts.app.session.expiredTitle": "Lejárt a munkamenet",
		"artifacts.app.session.expiredMessage":
			"Lejárt a munkameneted. Töltsd újra az AlfyAI-t, hogy újra bejelentkezhess.",
		"artifacts.app.notRunnable.title": "Ez az alkalmazás nem futtatható",
		"artifacts.app.notRunnable.message":
			"Beágyazott keret van benne, az alkalmazások pedig nem használhatnak ilyet. A kódja továbbra is a Kód fülön olvasható.",
		"artifacts.app.tabs.a11y": "Előnézet és kód",
		"artifacts.app.code.copy": "Kód másolása",
		"artifacts.app.code.copied": "Másolva",
		"artifacts.app.download.unavailable":
			"Ez az alkalmazás nincs beszélgetésben, ezért nem menthető fájlként.",
		"artifacts.app.download.failed":
			"Nem sikerült előkészíteni ezt az alkalmazást letöltésre.",
		"artifacts.app.open.cta": "Készíts alkalmazást",
		"artifacts.document.versions.byUser": "Te",
		"artifacts.document.versions.byAlfy": "Alfy",
		"artifacts.document.versions.conflict":
			"Ez a dokumentum máshol megváltozott. Töltsd újra a jelenlegi szövegért.",
		"artifacts.document.conflict.reload": "Újratöltés",
		"artifacts.document.conflict.copied":
			"A nem mentett szöveged a vágólapon van. Illeszd be, ahová szeretnéd.",
		"artifacts.document.conflict.copyFailed":
			"Nem sikerült a vágólapra másolni. A nem mentett szöveged még a dokumentumban van.",
		"artifacts.document.editor.placeholder": "Írj bármit, vagy kérd meg Alfyt.",
		"artifacts.document.emptyState":
			"Üres dokumentum. Kezdj el írni, vagy kérd meg Alfyt, hogy megírja.",
		"artifacts.document.editor.failedToLoad":
			"A szerkesztőt nem sikerült betölteni.",
		"artifacts.document.toolbar.bold": "Félkövér",
		"artifacts.document.toolbar.italic": "Dőlt",
		"artifacts.document.toolbar.strike": "Áthúzott",
		"artifacts.document.toolbar.heading": "Címsor {n}",
		"artifacts.document.toolbar.bullets": "Felsorolás",
		"artifacts.document.toolbar.numbers": "Számozott lista",
		"artifacts.document.toolbar.tasks": "Feladatlista",
		"artifacts.document.toolbar.quote": "Idézet",
		"artifacts.document.toolbar.code": "Kód",
		"artifacts.document.toolbar.table": "Táblázat",
		"artifacts.document.toolbar.link": "Hivatkozás",
		"artifacts.document.toolbar.linkAddress": "Hivatkozás címe",
		"artifacts.document.toolbar.addLink": "Hivatkozás hozzáadása",
		"artifacts.document.toolbar.removeLink": "Hivatkozás eltávolítása",
		"artifacts.document.toolbar.linkInvalid":
			"Adj meg egy érvényes hivatkozást.",
		"artifacts.document.toolbar.linkSelectionChanged":
			"A dokumentum megváltozott. Zárd be ezt az ablakot, és jelöld ki újra a szöveget.",
		"artifacts.document.toolbar.undo": "Visszavonás",
		"artifacts.document.toolbar.redo": "Újra",
		"artifacts.document.toolbar.undoWithShortcut": "Visszavonás ({shortcut})",
		"artifacts.document.toolbar.redoWithShortcut": "Újra ({shortcut})",
		"artifacts.document.toolbar.more": "Több",
		"artifacts.document.toolbar.download": "Letöltés",
		"artifacts.document.toolbar.history": "Előzmények",
		"artifacts.document.toolbar.saveState.saving": "Mentés…",
		"artifacts.document.toolbar.saveState.saved": "Mentve",
		"artifacts.document.toolbar.saveState.offline": "Nincs kapcsolat",
		"artifacts.document.toolbar.saveState.conflict": "Ütközés",
		"artifacts.document.save.offline":
			"Még nincs elmentve — nincs kapcsolat. A szöveged itt biztonságban van.",
		"artifacts.document.save.tooLarge":
			"Ez a dokumentum túl hosszú ahhoz, hogy elmentsük.",
		"artifacts.document.deleted":
			"Ezt a dokumentumot törölték, amíg nyitva volt. A szöveged még itt van.",
		"artifacts.document.deleted.saveCopy": "Mentés új dokumentumként",
		"artifacts.document.notFound": "Ez a dokumentum nem érhető el.",
		"artifacts.document.change.alfy": "Alfy",
		"artifacts.document.change.keep": "Megtartom",
		"artifacts.document.change.undo": "Visszavonom",
		"artifacts.document.change.redo": "Újra",
		"artifacts.document.change.undoneNotice": "Visszavonva",
		"artifacts.document.change.commentCountA11y":
			"{count} megjegyzés ehhez a módosításhoz",
		"artifacts.document.change.groupLabel": "Alfy módosítása: {quote}",
		// WCAG 2.5.3 Label in Name (rd/review-2-5.md:210-216): each accessible
		// name must literally CONTAIN its button's own visible text
		// ("Megtartom"/"Visszavonom"/"Újra" above) — the previous possessive
		// phrasing ("...megtartása"/"...visszavonása"/"...megismétlése") used a
		// different word form and did not.
		"artifacts.document.change.keepA11y": "Megtartom — Alfy módosítása",
		"artifacts.document.change.undoA11y": "Visszavonom — Alfy módosítása",
		"artifacts.document.change.redoA11y": "Újra — Alfy módosítása",
		"artifacts.document.change.undoWithShortcut":
			"Visszavonom — Alfy módosítása ({shortcut})",
		"artifacts.document.change.redoWithShortcut":
			"Újra — Alfy módosítása ({shortcut})",
		"artifacts.document.refused.notice":
			"{count, plural, one {Alfy egy részt nem érintett, mert megváltoztattad.} other {Alfy néhány részt nem érintett, mert megváltoztattad.}}",
		"artifacts.document.refused.changed":
			"ezt megváltoztattad, miután Alfy utoljára olvasta",
		"artifacts.document.refused.unseen": "Alfy még nem olvasta ezt a részt",
		"artifacts.document.refused.missing": "ez a rész már nincs meg",
		"artifacts.document.refused.ambiguous":
			"a szöveg, amit Alfy le akart cserélni, nem egyedi itt",
		"artifacts.document.refused.other":
			"Alfy nem tudta alkalmazni ezt a módosítást",
		"artifacts.document.refused.seeChange": "Nézd meg, mit csinált Alfy",
		"artifacts.document.refused.dismiss": "Elvetés",
		"artifacts.document.refused.reviewBarLeft": "{count} részt nem érintett.",
		"artifacts.document.review.regionLabel": "Alfy módosításai",
		// No ICU plural here either, for `cardSubtitle`'s own reason: Hungarian
		// nouns after a numeral stay singular ("1 részt", "3 részt").
		"artifacts.document.review.summary": "Alfy {count} részt módosított.",
		"artifacts.document.review.prev": "Előző módosítás",
		"artifacts.document.review.next": "Következő módosítás",
		"artifacts.document.review.undoAll": "Mindet visszavonom",
		// FB-6, F13 (ruling 77): a telefonon egy sor a sáv; a gombok neve ugyanaz marad.
		// FB-9: a „Megtart” / „Visszavon” csonka igetőnek hatott; a szavak a módosítás
		// jelvényének saját szavai („Megtartom”, „Visszavonom”).
		// A szöveg fölötti halk „Alfy dolgozik” sáv: attól, hogy Alfy először ránéz a
		// megnyitott dokumentumra egy körben, addig, amíg a módosítása meg nem érkezett
		// (FB-6, F6, 77. döntés: a tábla „dolgozik a táblán” szövegei a mintája). Amíg a
		// módosító hívás nem mondja meg, mit csinál, a sor olvasásra is igaz, nem csak
		// szerkesztésre (csak olvasó kör is ezt mutatja), ezért átnézésről szól, nem
		// munkáról (FX-2, a tulajdonos döntése az F6-ról).
		"artifacts.document.working": "Alfy átnézi a dokumentumot…",
		"artifacts.document.workingSummary":
			"Alfy dolgozik a dokumentumon: {summary}",
		// No ICU plural here on purpose: Hungarian nouns after a numeral stay
		// singular ("1 fül", "3 fül"), unlike the English "tab"/"tabs" split.
		"artifacts.document.cardSubtitle": "Dokumentum · {count} fül",
		"artifacts.document.tab.add": "Fül hozzáadása",
		"artifacts.document.tab.menu": "Fül beállításai",
		"artifacts.document.tab.rename": "Átnevezés",
		"artifacts.document.tab.delete": "Fül törlése",
		"artifacts.document.tab.deleteConfirm":
			"Törlöd ezt a lapot: „{name}”? A szövege az előző lapba kerül.",
		"artifacts.document.tab.deleteConfirmFirst":
			"Törlöd ezt a lapot: „{name}”? A szövege a következő lapba kerül.",
		"artifacts.document.tab.renamePrompt": "Nevezd át ezt a fület",
		"artifacts.document.tab.newTabTitle": "Új szakasz",
		// No ICU plural here either, same reasoning as cardSubtitle above.
		"artifacts.document.chip.status.Booked": "Lefoglalva",
		"artifacts.document.chip.status.ToBook": "Lefoglalandó",
		"artifacts.document.chip.status.Paid": "Kifizetve",
		"artifacts.document.chip.status.Cancelled": "Lemondva",
		"artifacts.document.chip.statusFieldLabel": "Állapot",
		"artifacts.document.chip.dateFieldLabel": "Dátum",
		"artifacts.document.taskItem.checkboxLabel":
			"Feladat jelölőnégyzete: {text}",
		"artifacts.document.taskItem.emptyTaskItem": "üres feladat",
		"artifacts.document.toolbar.moreSheetTitle": "További formázás",
		"artifacts.document.anchor.moved": "Elmozdult",
		"artifacts.document.comment.ask": "Alfy megkérdezése",
		"artifacts.document.comment.submit": "Küldés",
		"artifacts.document.comment.cancel": "Mégse",
		"artifacts.document.comment.reply": "Válasz",
		"artifacts.document.comment.resolve": "Lezárás",
		"artifacts.document.comment.reopen": "Újranyitás",
		"artifacts.document.comment.resolved": "Lezárva",
		"artifacts.document.comment.askingAlfy": "Alfy válaszol…",
		"artifacts.document.comment.alfyRefused":
			"A szöveget változatlanul hagytam — ez a megjegyzés nem vezetett biztonságosan végrehajtható módosításhoz.",
		"artifacts.document.comment.alfyDone": "Kész.",
		"artifacts.document.comment.alfyPartialRefusal":
			"Ennek egy részét nem tudtam biztonságosan végrehajtani.",
		"artifacts.document.comment.postError":
			"Nem sikerült elküldeni a megjegyzést.",
		"artifacts.document.comment.guessTag": "Tipp",
		"artifacts.document.comment.askAgain": "Újrakérdezés",
		"artifacts.document.comment.changeEdited": "Módosítva · rád vár",
		"artifacts.document.comment.changeKept": "Megtartva",
		"artifacts.document.comment.changeUndone": "Visszavonva",
		"artifacts.document.comment.seeChange": "Módosítás mutatása",
		"artifacts.document.comment.alfyTyping": "Alfy ír…",
		// FB-6, F14 (ruling 77): a szál függő sora attól, hogy a kérdező megjegyzés
		// elment, addig, amíg a válasz meg nem érkezik.
		"artifacts.document.comment.replyPlaceholder":
			"Válasz, vagy kérdezd: @Alfy…",
		"artifacts.document.comment.askAlfyHint":
			"Alfy itt válaszol, és szerkesztheti is a szöveget. A módosítást megtarthatod vagy visszavonhatod.",
		"artifacts.document.comment.peekThread": "Szál megnyitása",
		"artifacts.document.comment.quoteA11y": "„{quote}” megmutatása a szövegben",
		"artifacts.document.announce.commentAdded": "Megjegyzés hozzáadva.",
		"artifacts.document.announce.commentResolved": "Megjegyzés lezárva.",
		"artifacts.document.announce.commentReopened": "Megjegyzés újranyitva.",
		"artifacts.document.announce.alfyReplied": "Alfy válaszolt.",
		"artifacts.document.changes.title": "Alfy {count} részt módosított",
		"artifacts.document.changes.titleOne": "Alfy 1 részt módosított",
		"artifacts.document.changes.titleShort": "{count} rész módosítva",
		"artifacts.document.changes.titleShortOne": "1 rész módosítva",
		"artifacts.document.changes.undoAll": "Mind vissza",
		"artifacts.document.changes.done": "Kész",
		"artifacts.document.changes.undoThis": "Módosítás visszavonása",
		"artifacts.document.changes.before": "Előtte",
		"artifacts.document.changes.leftAlone":
			"{count} részhez nem nyúlt: {reason}",
		"artifacts.document.changes.leftAloneOne": "1 részhez nem nyúlt: {reason}",
		"artifacts.document.changes.show": "Mutasd",
		"artifacts.document.changes.typingKept":
			"{count} részben a te szöveged maradt",
		"artifacts.document.changes.typingKeptOne":
			"1 részben a te szöveged maradt",
		"artifacts.panel.backToChat": "Csevegés",
		"artifacts.card.changedPart": "1 rész módosult: {title}",
		"artifacts.card.changedParts": "{count} rész módosult: {title}",
		"artifacts.document.note.add": "Jegyzet",
		"artifacts.document.note.title": "Jegyzetek",
		"artifacts.document.note.count": "Jegyzetek ({count})",
		"artifacts.document.note.sheetDescription":
			"Saját jegyzeteid ehhez a dokumentumhoz. Alfy nem olvassa őket.",
		"artifacts.document.note.placeholder": "Írj egy jegyzetet…",
		"artifacts.document.note.save": "Mentés",
		"artifacts.document.note.edit": "Szerkesztés",
		"artifacts.document.note.delete": "Törlés",
		"artifacts.document.note.deleted": "Jegyzet törölve.",
		"artifacts.document.note.gone":
			"A szöveg, amelyhez a jegyzet tartozott, már nincs meg.",
		"artifacts.document.note.editLabel": "Jegyzet szerkesztése",
		"artifacts.document.note.deleteLabel": "Jegyzet törlése",
		"artifacts.document.note.alfyEarlier": "Alfy korábban:",
		"artifacts.document.note.youEarlier": "Te korábban:",
		"artifacts.document.note.saveFailed":
			"Nem sikerült menteni a jegyzetet. Próbáld újra.",
		"artifacts.document.note.deleteFailed":
			"Nem sikerült törölni a jegyzetet. Próbáld újra.",
		"artifacts.document.note.added": "Jegyzet hozzáadva.",
		"artifacts.document.note.empty": "Még nincsenek jegyzetek.",
		"artifacts.document.note.hide": "Jegyzetek elrejtése",
		"artifacts.document.note.show": "Jegyzetek megjelenítése",
		"artifacts.document.note.onQuote": "Jegyzet ehhez: „{quote}”",
		"artifacts.document.comment.selectionToolbar": "Kijelölés",
		"artifacts.document.writing.tag": "Alfy írja…",
		"artifacts.document.margin.title": "Megjegyzések",
		"artifacts.document.margin.buttonA11y": "Megjegyzések ({count})",
		// No ICU plural here on purpose, matching commentCountA11y above:
		// Hungarian nouns after a numeral stay singular.
		"artifacts.document.margin.resolvedToggle": "{count} lezárva",
		"artifacts.document.margin.showOpenOnly": "Csak a nyitottak",
		"artifacts.document.margin.countA11y": "{count} nyitott megjegyzés",
		"artifacts.document.margin.emptyAllResolved":
			"Itt minden megjegyzés le van zárva.",
		"artifacts.document.margin.hide": "Megjegyzések elrejtése",
		"artifacts.document.margin.show": "Megjegyzések megjelenítése",
		"artifacts.document.export.title": "{title} letöltése",
		"artifacts.document.export.pdf": "PDF",
		"artifacts.document.export.docx": "Word",
		"artifacts.document.export.markdown": "Markdown",
		"artifacts.document.export.preparing": "A fájl előkészítése…",
		"artifacts.document.export.failed": "Nem sikerült létrehozni ezt a fájlt.",
		"artifacts.document.export.timeout":
			"Ez a vártnál tovább tart. Próbáld újra egy kicsit később.",
		"artifacts.document.export.tooLarge":
			"Ez a dokumentum túl hosszú az exportáláshoz.",
		"artifacts.document.export.noConversation":
			"Ez a dokumentum még nincs beszélgetéshez rendelve, ezért nem exportálható.",
		"artifacts.document.export.tryAgain": "Újrapróbálom",
		"artifacts.document.export.close": "Bezárás",
		// Slice 3 (Canvas), a protokoll saját szövegei: miért maradt ki egy
		// módosítás a táblából, és az egy sor arra az esetre, ha egy módosítást
		// egyáltalán nem sikerült értelmezni.
		"artifacts.canvas.invalidDiff":
			"Ezt a módosítást nem sikerült értelmezni, ezért semmi sem mozdult el.",
		"artifacts.canvas.refusal.unknown_id": "már nincs ott semmi",
		"artifacts.canvas.refusal.duplicate_id": "ez az azonosító már létezik",
		"artifacts.canvas.refusal.unknown_kind": "ismeretlen blokktípus",
		"artifacts.canvas.refusal.kind_mismatch":
			"a blokk típusa nem változhat meg helyben",
		"artifacts.canvas.refusal.missing_parent":
			"hiányzik a keret, amihez tartozna",
		"artifacts.canvas.refusal.self_parent":
			"a keret nem tartalmazhatja önmagát",
		"artifacts.canvas.refusal.cycle": "a keret nem kerülhet a saját keretébe",
		"artifacts.canvas.refusal.invalid_data":
			"a blokk tartalma nem volt érvényes",
		"artifacts.canvas.refusal.limit_exceeded": "a tábla elérte a korlátját",
		"artifacts.canvas.refusal.stale":
			"a tábla megtekintése után módosítottad, ezért Alfy nem nyúlt hozzá",
		// Slice 3 (Canvas), a tábla saját szövegei: eszköztár, beszúrás menü,
		// blokkok, a panel tartalmi területének állapotai, a mentés sora.
		"artifacts.canvas.toolbar": "Tábla eszközök",
		"artifacts.canvas.tool.select": "Kijelölés",
		"artifacts.canvas.tool.pan": "Mozgatás",
		"artifacts.canvas.undo": "Saját lépés visszavonása",
		"artifacts.canvas.redo": "Saját lépés ismét",
		"artifacts.canvas.insert": "Beszúrás",
		"artifacts.canvas.insert.block": "Blokk beszúrása",
		"artifacts.canvas.insert.text": "Szöveg",
		"artifacts.canvas.insert.sticky": "Jegyzet",
		"artifacts.canvas.insert.frame": "Keret",
		"artifacts.canvas.insert.chart": "Diagram",
		"artifacts.canvas.insert.checklist": "Ellenőrzőlista",
		// Nincs ICU többesszám, a cardSubtitle okán: a magyar főnév számnév
		// után egyes számban marad.
		"artifacts.canvas.blockCount": "{count} blokk",
		"artifacts.canvas.blockMissingKind": "Ez a blokktípus már nem támogatott.",
		"artifacts.canvas.blockDropped":
			"{count} blokkot nem sikerült beolvasni, kimaradtak.",
		"artifacts.canvas.dismiss": "Elrejtés",
		"artifacts.canvas.deleteBlock": "Blokk törlése",
		"artifacts.canvas.nodeDeleted": "Törölve a tábláról.",
		"artifacts.canvas.tone": "Jegyzet színe",
		"artifacts.canvas.tone.yellow": "Sárga",
		"artifacts.canvas.tone.mint": "Menta",
		"artifacts.canvas.tone.blue": "Kék",
		"artifacts.canvas.tone.plain": "Sima",
		"artifacts.canvas.stickyPlaceholder": "Írj egy jegyzetet…",
		"artifacts.canvas.textPlaceholder": "Írj valamit…",
		"artifacts.canvas.frameName": "Keret neve",
		"artifacts.canvas.checklistReadOnlyNote":
			"Az itt kipipált elemeket a táblával együtt mentjük.",
		"artifacts.canvas.checklistPlaceholder": "Új elem",
		"artifacts.canvas.checklistAdd": "Elem hozzáadása",
		"artifacts.canvas.checklistRemove": "Elem törlése",
		"artifacts.canvas.checklistToggle": "{name}: kész állapot váltása",
		"artifacts.canvas.zoom": "Nagyítás mértéke",
		"artifacts.canvas.zoomIn": "Nagyítás",
		"artifacts.canvas.zoomOut": "Kicsinyítés",
		"artifacts.canvas.fitView": "Illesztés a nézetbe",
		"artifacts.canvas.minimap": "Tábla áttekintése",
		"artifacts.canvas.emptyBoard":
			"Üres tábla. Szúrj be egy blokkot, vagy rajzolj rá.",
		"artifacts.canvas.loading": "Tábla megnyitása…",
		"artifacts.canvas.loadFailed": "Nem sikerült megnyitni a táblát.",
		"artifacts.canvas.retry": "Újrapróbálom",
		"artifacts.canvas.reload": "Újratöltés",
		"artifacts.canvas.saved": "Mentve",
		"artifacts.canvas.saving": "Mentés…",
		"artifacts.canvas.saveFailed": "Nem sikerült menteni a táblát.",
		"artifacts.canvas.saveConflict":
			"A táblát Alfy vagy egy másik ablak módosította, ezért az utolsó lépésedet nem sikerült elmenteni. Töltsd újra a legfrissebb változathoz.",
		"artifacts.canvas.offline":
			"Nincs kapcsolat. A rajzod megmarad, a módosításaidat a kapcsolat helyreálltával mentjük.",
		"artifacts.canvas.tooLarge": "Ez a tábla túl nagy a mentéshez.",
		"artifacts.canvas.deletedWhileOpen": "Ezt a táblát törölték.",
		"artifacts.canvas.noAccess": "Nincs hozzáférésed ehhez a táblához.",
		// Amit a folyamatkezelő könyvtár felolvas a saját elemeiről, az olvasó nyelvén.
		"artifacts.canvas.a11y.node":
			"Az Enter vagy a szóköz kijelöli a blokkot. A Delete törli, az Escape elengedi.",
		"artifacts.canvas.a11y.nodeKeyboard":
			"Az Enter vagy a szóköz kijelöli a blokkot. Utána a nyílbillentyűkkel mozgathatod. A Delete törli, az Escape elengedi.",
		"artifacts.canvas.a11y.moved":
			"A kijelölt blokk elmozdult. Új helye: x: {x}, y: {y}",
		"artifacts.canvas.a11y.edge":
			"Az Enter vagy a szóköz kijelöli a kapcsolatot. Utána a Delete törli, az Escape elengedi.",
		"artifacts.canvas.a11y.handle": "Kapcsolódási pont",
		// Megjegyzések a táblán (S3-C): az eszköz, ami elhelyezi őket, a jelölő,
		// a sor, ami megmondja, mihez tartoznak, és amit egy @Alfy-válasz mond.
		// A lista saját szövegei a Dokumentum `artifacts.document.margin.*` és
		// `.comment.*` kulcsai: egy megjegyzés-funkció, egy szókincs.
		"artifacts.canvas.tool.comment": "Megjegyzés",
		"artifacts.canvas.comment.placeHint":
			"Kattints a táblára vagy egy blokkra a megjegyzés elhelyezéséhez.",
		"artifacts.canvas.comment.pin": "{n}. megjegyzés a táblán",
		"artifacts.canvas.comment.pinResolved": "{n}. megjegyzés a táblán, lezárva",
		"artifacts.canvas.comment.pinDraft": "Új megjegyzés, még nincs elküldve",
		"artifacts.canvas.comment.spot": "egy pont a táblán",
		"artifacts.canvas.comment.blockGone": "A blokk már nem létezik.",
		// Nincs ICU többesszám: a magyar főnév számnév után egyes számban marad.
		"artifacts.canvas.comment.orphanedGroup":
			"{count} megjegyzés egy törölt blokkon",
		"artifacts.canvas.comment.empty":
			"Még nincs megjegyzés. Válaszd a Megjegyzés eszközt, majd kattints egy blokkra vagy a tábla egy pontjára.",
		// Kettőspont köti a célhoz: a cél egy blokk saját szövege, toldalék nélkül.
		"artifacts.canvas.comment.newOn": "Új megjegyzés ehhez: {target}",
		"artifacts.canvas.comment.placeholder":
			"Írj megjegyzést. Az @Alfy megszólításával változtatást kérhetsz.",
		"artifacts.canvas.comment.alfyHint":
			"Alfy itt válaszol, és módosíthatja a táblát.",
		"artifacts.canvas.comment.replyPlaceholder":
			"Válasz, vagy kérd @Alfyt, hogy módosítsa a táblát…",
		"artifacts.canvas.comment.quoteA11y": "{target} megmutatása a táblán",
		"artifacts.canvas.comment.alfyRefused":
			"A táblát változatlanul hagytam — ez a megjegyzés nem vezetett biztonságosan végrehajtható módosításhoz.",
		"artifacts.canvas.comment.skippedItem": "{target}: {reason}",
		"artifacts.canvas.comment.landed": "Alfy módosította a táblát.",
		"artifacts.canvas.comment.placed":
			"Megjegyzés indítva — írd meg a listában.",
		"artifacts.canvas.comment.alfyFailed":
			"Alfy most nem tudott válaszolni. A megjegyzésed elküldve.",
		"artifacts.canvas.comment.updateFailed":
			"Nem sikerült frissíteni a megjegyzést.",
		// Alfy módosítása a táblán (S3-A): a rendezés, a beérkezés és az egyetlen áttekintés.
		"artifacts.canvas.arranging": "Alfy dolgozik a táblán…",
		"artifacts.canvas.changes.title": "Alfy {count} blokkot módosított",
		"artifacts.canvas.changes.titleOne": "Alfy 1 blokkot módosított",
		"artifacts.canvas.changes.titleShort": "{count} blokk módosítva",
		"artifacts.canvas.changes.titleShortOne": "1 blokk módosítva",
		"artifacts.canvas.changes.moved": "Áthelyezve",
		"artifacts.canvas.changes.resized": "Átméretezve",
		"artifacts.canvas.changes.wordsBefore": "Szöveg módosítva. Előtte:",
		"artifacts.canvas.changes.added": "Hozzáadva",
		"artifacts.canvas.changes.removed": "Törölve",
		"artifacts.canvas.changes.changedSince":
			"Ez a blokk azóta megváltozott. Használd az Előzményeket.",
		"artifacts.canvas.changes.undoAllLeft":
			"{put} blokk visszaállítva, {left} maradt, mert azóta módosítottad.",
		"artifacts.canvas.changes.undoAllLeftOne":
			"{put} blokk visszaállítva, egy maradt, mert azóta módosítottad.",
		"artifacts.canvas.changes.undoAllOneEach":
			"Egy blokk visszaállítva, egy maradt, mert azóta módosítottad.",
		"artifacts.canvas.changes.newBlock": "egy új blokk",
		"artifacts.canvas.changes.keptYours":
			"{count} blokknál a te változatod maradt",
		"artifacts.canvas.changes.keptYoursOne":
			"Egy blokknál a te változatod maradt",
		"artifacts.canvas.changes.arrowAdded": "Nyíl hozzáadva",
		"artifacts.canvas.changes.arrowRemoved": "Nyíl törölve",
		"artifacts.canvas.changes.arrowChanged": "Nyíl felirata módosítva",
		"artifacts.canvas.changes.updated": "Módosítva",
		"artifacts.canvas.changes.showBlock": "A blokk módosításának megjelenítése",
		"artifacts.canvas.changes.block": "egy blokk",
		"artifacts.canvas.changes.refusedGeneric": "Alfy nem tudta módosítani.",
		"artifacts.canvas.changes.leftAlone":
			"{count} blokk változatlan maradt: {reason}",
		"artifacts.canvas.changes.leftAloneOne":
			"Egy blokk változatlan maradt: {reason}",
		"artifacts.card.changedBlocks": "{count} blokk módosult: {title}",
		"artifacts.card.changedBlock": "1 blokk módosult: {title}",
		"artifacts.canvas.review.regionLabel": "Alfy módosításai a táblán",
		// Nincs ICU többesszám: a magyar főnév számnév után egyes számban marad.
		"artifacts.canvas.review.summary": "Alfy {count} blokkot módosított.",
		"artifacts.canvas.review.summaryRemoved":
			"Alfy {count} blokkot eltávolított.",
		"artifacts.canvas.review.summaryBoth":
			"Alfy {changed} blokkot módosított és {removed} blokkot eltávolított.",
		// A telefon sávjában a mondatnak ~126 px jut a két gomb mellett; a hosszú három sort kért.
		"artifacts.canvas.review.summaryBothShort":
			"Alfy: {changed} módosítva, {removed} eltávolítva.",
		"artifacts.canvas.review.landed": "{summary} Nézd át a tábla alatt.",
		"artifacts.canvas.review.landedLeft":
			"{summary} {left} módosítást kihagyott. Nézd át a tábla alatt.",
		"artifacts.canvas.review.refused": "Alfy {count} módosítást kihagyott.",
		"artifacts.canvas.review.undoRefused":
			"Alfy módosítása itt nem vonható vissza, mert azóta megváltozott a tábla. Az Előzmények megnyitásával visszatérhetsz egy korábbihoz.",
		"artifacts.canvas.review.undoFailed":
			"Nem sikerült visszavonni Alfy módosítását. Próbáld újra, vagy nyisd meg az Előzményeket.",
		"artifacts.canvas.review.openHistory": "Előzmények megnyitása",
		// Alfy megkérdezése blokkokról vagy a tábláról (S3-A).
		"artifacts.canvas.ask": "Alfy megkérdezése",
		"artifacts.canvas.ask.wholeBoard": "Az egész tábla",
		"artifacts.canvas.ask.photo": "Fénykép",
		"artifacts.canvas.ask.more": "+{count} további",
		"artifacts.canvas.selection.note": "Jegyzet",
		"artifacts.canvas.ask.busy":
			"Alfy még rendezi a táblát. Próbáld újra egy pillanat múlva.",
		"artifacts.canvas.selection.label": "Kijelölés",
		// Egyszerre kijelölt blokkok (OW-2): a keret eszköztára és amit a hosszú érintés mond.
		"artifacts.canvas.group.label": "{count} blokk kijelölve",
		"artifacts.canvas.group.delete": "{count} blokk törlése",
		"artifacts.canvas.group.touchHint":
			"A kijelölés elindult. Koppints a blokkokra a hozzáadáshoz vagy az elvételhez.",
		// Kettőspont köti a célhoz: a cél egy blokk saját szövege, toldalék nélkül.
		// A kettőspont a magyar rag nélkül old meg egy tetszőleges keretnevet.
		"artifacts.canvas.movedIntoFrame": "Átkerült a keretbe: {frame}.",
		"artifacts.canvas.movedOutOfFrame": "Kikerült a keretből: {frame}.",
		// A beszélgetésből származó blokkok (S3-R1): a három fajta neve (a csomópont
		// képernyőolvasós neve ezt olvassa), a Beszúrás menü „Ebből a beszélgetésből”
		// része, és amit az egyes blokkok magukról mondanak.
		"artifacts.canvas.insert.map": "Térkép",
		"artifacts.canvas.insert.file": "Fájl",
		"artifacts.canvas.insert.app": "Alkalmazás",
		"artifacts.canvas.chat.title": "Ebből a beszélgetésből",
		"artifacts.canvas.chat.files": "Fájlok",
		"artifacts.canvas.chat.apps": "Alkalmazások",
		"artifacts.canvas.chat.maps": "Térképek",
		"artifacts.canvas.chat.charts": "Diagramok",
		"artifacts.canvas.chat.loading": "A beszélgetés átnézése…",
		"artifacts.canvas.chat.empty":
			"Még nincs mit beszúrni ebből a beszélgetésből.",
		"artifacts.canvas.chat.failed": "Nem sikerült átnézni a beszélgetést.",
		"artifacts.canvas.chat.retry": "Újrapróbálom",
		"artifacts.canvas.chat.chartType.bar": "Oszlopdiagram",
		"artifacts.canvas.chat.chartType.line": "Vonaldiagram",
		"artifacts.canvas.chat.chartType.pie": "Kördiagram",
		"artifacts.canvas.chat.chartType.doughnut": "Fánkdiagram",
		"artifacts.canvas.chat.chartType.radar": "Radardiagram",
		"artifacts.canvas.chat.chartType.polarArea": "Poláris területdiagram",
		"artifacts.canvas.chat.chartType.scatter": "Pontdiagram",
		"artifacts.canvas.chat.chartType.bubble": "Buborékdiagram",
		"artifacts.canvas.chat.chartType.other": "Diagram",
		"artifacts.canvas.insert.mermaid": "Ábra",
		"artifacts.canvas.chat.diagrams": "Ábrák",
		"artifacts.canvas.chat.diagramType.flowchart": "Folyamatábra",
		"artifacts.canvas.chat.diagramType.sequence": "Szekvenciadiagram",
		"artifacts.canvas.chat.diagramType.class": "Osztálydiagram",
		"artifacts.canvas.chat.diagramType.state": "Állapotdiagram",
		"artifacts.canvas.chat.diagramType.er": "ER-diagram",
		"artifacts.canvas.chat.diagramType.gantt": "Gantt-diagram",
		"artifacts.canvas.chat.diagramType.pie": "Kördiagram",
		"artifacts.canvas.chat.diagramType.other": "Ábra",
		// A kettőspont-mentes forma: a fájlnév a felhasználó szava, ragozás nélkül áll elöl.
		"artifacts.canvas.file.open": "{name} megnyitása",
		"artifacts.canvas.app.loading": "Az alkalmazás megnyitása…",
		"artifacts.canvas.app.gone": "Ez az alkalmazás már nem érhető el.",
		"artifacts.canvas.app.stillInHistory":
			"Az alkalmazás az élő táblán fut, az Előzményekben nem.",
		"artifacts.canvas.app.failed": "Nem sikerült megnyitni az alkalmazást.",
		"artifacts.canvas.block.loadFailed":
			"Ezt a blokkot nem sikerült betölteni.",
		"artifacts.canvas.insert.photo": "Fényképek",
		"artifacts.canvas.insert.liveweb": "Élő web",
		"artifacts.canvas.chat.photos": "Fényképek",
		"artifacts.canvas.chat.searches": "Webes keresések",
		"artifacts.canvas.chat.photoSearch": "Fényképkeresés",
		// Nincs többes szám: a számnév után a főnév egyes számban marad.
		"artifacts.canvas.chat.photoCount": "{count} fénykép",
		"artifacts.canvas.chat.sourceCount": "{count} forrás",
		"artifacts.canvas.chat.webSearch.row": "Keresés a weben…",
		"artifacts.canvas.chat.webSearch.label": "Keresés a weben",
		"artifacts.canvas.chat.webSearch.placeholder": "Mit keressen a tábla?",
		"artifacts.canvas.chat.webSearch.submit": "Keresés",
		"artifacts.canvas.chat.webSearch.busy": "Keresés a weben…",
		"artifacts.canvas.chat.webSearch.failed":
			"A keresés nem sikerült. Próbáld újra.",
		"artifacts.canvas.chat.webSearch.empty":
			"Erre a keresésre nem jött találat.",
		"artifacts.canvas.chat.webSearch.tooOften":
			"Túl sok keresés egyszerre. Várj egy pillanatot.",
		"artifacts.canvas.photo.alt": "{number}. fénykép",
		"artifacts.canvas.photo.open":
			"{number}. fénykép megnyitása ({total} közül)",
		"artifacts.canvas.photo.unavailable": "A fénykép nem érhető el",
		"artifacts.canvas.photo.empty": "Nincs fénykép ebben a blokkban.",
		"artifacts.canvas.liveweb.updated": "Frissítve: {when}",
		"artifacts.canvas.liveweb.more": "+{count} további",
		"artifacts.canvas.liveweb.none": "Nincs forrás ebben a blokkban.",
		"artifacts.canvas.staleBadge": "Elavult",
		"artifacts.canvas.refresh": "Frissítés",
		"artifacts.canvas.refreshing": "Frissítés…",
		"artifacts.canvas.refreshFailed": "Nem sikerült frissíteni ezt a blokkot.",
		"artifacts.canvas.refreshNothing": "A keresés nem hozott találatot.",
		"artifacts.canvas.refreshTooOften":
			"Túl sok keresés egyszerre. Próbáld újra egy pillanat múlva.",
		"artifacts.canvas.tool.draw": "Rajzolás",
		"artifacts.canvas.tool.pen": "Toll",
		"artifacts.canvas.tool.highlighter": "Szövegkiemelő",
		"artifacts.canvas.tool.line": "Vonal",
		"artifacts.canvas.tool.arrow": "Nyíl",
		"artifacts.canvas.tool.rect": "Téglalap",
		"artifacts.canvas.tool.ellipse": "Ellipszis",
		"artifacts.canvas.tool.text": "Szöveg",
		"artifacts.canvas.tool.eraser": "Radír",
		"artifacts.canvas.drawTools": "Rajzeszközök",
		"artifacts.canvas.ink.blue": "Kék tinta",
		"artifacts.canvas.ink.red": "Piros tinta",
		"artifacts.canvas.ink.green": "Zöld tinta",
		"artifacts.canvas.ink.graphite": "Grafitszürke tinta",
		"artifacts.canvas.drawingLayer": "Rajzréteg",
		// Nincs többes szám: a számnév után a főnév egyes számban marad.
		"artifacts.canvas.drawingLayer.marks": "{count} rajzolt jel a táblán.",
		"artifacts.canvas.textMark": "Szöveg a táblán",
		"artifacts.canvas.markDeleted": "Jel törölve.",
		"artifacts.canvas.markErased": "Jelek radírozva.",
		"artifacts.canvas.drawingLimit":
			"A táblán legfeljebb {count} jel lehet. Radírozz le egyet, hogy továbbrajzolhass.",
		"artifacts.canvas.export.title": "„{title}” letöltése",
		"artifacts.canvas.export.close": "Bezárás",
		"artifacts.canvas.export.png": "PNG-kép",
		"artifacts.canvas.export.pngHint": "A teljes tábla egyetlen képként.",
		"artifacts.canvas.export.preparing": "A tábla lerajzolása…",
		"artifacts.canvas.export.saved": "A kép a beszélgetés fájljai között van.",
		"artifacts.canvas.export.again": "Letöltés újra",
		"artifacts.canvas.export.failed": "Nem sikerült exportálni a táblát.",
		"artifacts.canvas.export.tryAgain": "Újrapróbálom",
		"artifacts.canvas.export.empty": "A táblán még nincs mit exportálni.",
		"artifacts.canvas.export.noConversation":
			"Ez a tábla nem tartozik beszélgetéshez, ezért nem exportálható.",
		"artifacts.canvas.export.tooLarge":
			"A kép túl nagy a mentéshez. Próbálj kisebb táblát.",
		// Nincs többes szám: a számnév után a főnév egyes számban marad.
		"artifacts.canvas.exportMissingPosters":
			"{count} blokk kártyaként került a képbe, élő nézet nélkül: {names}",
		"artifacts.canvas.posterFailed":
			"Nem sikerült állóképet készíteni erről a blokkról.",
		"artifacts.canvas.mapNotLive": "Nem élő alaptérkép",
		"artifacts.canvas.export.stillApp": "Az élő alkalmazás nem része a képnek.",
		"artifacts.canvas.export.stillMap": "Az élő térkép nem része a képnek.",
		"artifacts.canvas.export.stillPhoto": "A fényképek nem részei a képnek.",
		"artifacts.canvas.export.stillWeb":
			"Az élő webes találatok nem részei a képnek.",
		"artifacts.canvas.export.stillOther": "Ez a blokk nem része a képnek.",
		// A Canvas-áttekintés után (RV-3, B csoport).
		"artifacts.canvas.block.drawFailed":
			"Ezt a blokkot nem sikerült megrajzolni.",
		// Ami már a táblán van, megváltoztatható (CV-B): a diagram és az ábra
		// űrlapja (adatai vagy forrása és címe), valamint az ellenőrzőlista, a
		// térkép, az alkalmazás és a fényképek blokkjának címe. A Szerkesztés, a
		// Mentés és a Mégse a közös szavak.
		"artifacts.canvas.edit.title": "Cím",
		"artifacts.canvas.edit.chartSource": "Diagram adatai (JSON)",
		"artifacts.canvas.edit.diagramSource": "Ábra forrása (Mermaid)",
		"artifacts.canvas.edit.error.empty": "Ez nem maradhat üresen.",
		"artifacts.canvas.edit.error.tooLong":
			"Ez hosszabb, mint amit egy tábla meg tud tartani.",
		"artifacts.canvas.edit.error.notChart":
			'Ez még nem diagram: kell hozzá egy "type" és némi "data".',
		// Amire egy blokk mutat, annak megnyitása (CV-B2): a fájlblokkot kattintás
		// jelöli ki, mint bármelyik másikat, dupla kattintás, Enter vagy a Megnyitás
		// gomb nyitja meg.
		"artifacts.canvas.file.hint": "Dupla kattintással megnyílik",
		// A projekt csomagja (5b szelet · T5): a Fájlok ablak a fájlok mellett
		// felsorolja azt is, amit a projekt beszélgetései készítettek. A sor
		// megmondja, melyik beszélgetés készítette; az idejét a „Hozzáadva”
		// oszlop mutatja, ezért nem szerepel kétszer. Amint van köztük nem fájl,
		// a számlálók „elem”-et mondanak, az ablak lábléce pedig ehhez fűzi a
		// megjegyzést.
		"artifacts.bundle.fromChat": "„{title}” beszélgetésből",
		"artifacts.bundle.items": "{count} elem",
		"artifacts.bundle.footerNote": "az eltávolítás nem törli a könyvtárból",
		// Az üzenet Források panelje (5b szelet · T4): amit a kör készített vagy
		// módosított, a talált források mellett, saját fejléc alatt. Minden sor a
		// saját fajtájának nevét viseli (artifacts.type.*), nem ezt a szöveget.
		"artifacts.evidence.madeInThisChat": "Ebben a beszélgetésben készült",
		// 76. döntés (a verziókezelés építése): az Előzmények a panel egy módja, a
		// fejléc pedig azt mondja el, mi történt utoljára, nem egy számot
		// (versioning.md §5.1, §8). A blokk az Előzmények móddal együtt bővül; a
		// régi Változatok-lap és a kulcsai megszűntek. Minden kifejezés rövid: a
		// fejlécben a fajta mellett áll, egy 390 px-es telefonon pedig egy sorban
		// vele.
		"artifacts.history.title": "Előzmények",
		"artifacts.history.buttonA11y": "Előzmények. Utolsó változás: {phrase}",
		"artifacts.history.phrase.youEdited": "Szerkesztetted",
		"artifacts.history.phrase.alfyChanged": "Alfy módosította",
		"artifacts.history.phrase.alfyWrote": "Alfy írta",
		"artifacts.history.phrase.alfyBuilt": "Alfy készítette",
		"artifacts.history.phrase.youRestored": "Visszaállítottad",
		"artifacts.history.phrase.alfyRebuilt": "Alfy újraépítette",
		"artifacts.history.phrase.youUndid": "Visszavontad Alfy módosítását",
		"artifacts.history.phrase.youBroughtBack": "Visszahoztad",
		"artifacts.history.phrase.edited": "Szerkesztve",
		"artifacts.history.phrase.alfyMade": "Alfy készítette",
		"artifacts.history.phrase.yourPhoto": "A fotód",
		"artifacts.history.phrase.youPicked": "Te választottad",
		// A csevegőkártya tényeinek sora, a korábban a végén álló verziószám
		// helyett ("Dokumentum · 3 lap · szerkesztve 2 perce").
		"artifacts.card.edited": "szerkesztve {when}",
		"artifacts.history.regionA11y": "{title} – előzmények",
		"artifacts.history.close": "Előzmények bezárása",
		"artifacts.history.listA11y": "Változatok",
		"artifacts.history.filterAll": "Mind",
		"artifacts.history.filterNamed": "Elnevezettek",
		"artifacts.history.filterA11y": "Mutatás",
		"artifacts.history.today": "Ma",
		"artifacts.history.yesterday": "Tegnap",
		"artifacts.history.now": "Most",
		"artifacts.history.sameAsNow": "Ugyanaz, mint most",
		"artifacts.history.sameAs": "Ugyanaz, mint {when}",
		"artifacts.history.restoredFromHere": "Ide állítottad vissza · {when}",
		"artifacts.history.undoneLater": "Később visszavonva · {when}",
		"artifacts.history.status.waiting": "Rád vár",
		"artifacts.history.status.kept": "Megtartva",
		"artifacts.history.status.undone": "Visszavonva",
		"artifacts.history.status.partly": "Részben megtartva",
		"artifacts.history.review": "Átnézés",
		"artifacts.history.fromChat": "A beszélgetésből",
		"artifacts.history.older": "Korábbiak",
		"artifacts.history.loadError": "Nem sikerült betölteni az előzményeket.",
		"artifacts.history.oneVersion":
			"Itt jelenik meg minden későbbi módosítás, akár te végzed, akár Alfy.",
		"artifacts.history.help":
			"{keys}: visszavonja a saját legutóbbi lépéseidet. Alfy módosításánál a Visszavonom csak azt az egy módosítást vonja vissza. A Visszaállítás egy teljes korábbi változatot hoz vissza.",
		"artifacts.history.helpTouch":
			"Alfy módosításánál a Visszavonom csak azt az egy módosítást vonja vissza. A Visszaállítás egy teljes korábbi változatot hoz vissza.",
		"artifacts.history.helpImage":
			"A Visszaállítás egy teljes korábbi változatot hoz vissza.",
		"artifacts.history.helpDismiss": "Értem",
		"artifacts.history.deleted.document": "Ezt a dokumentumot törölték.",
		"artifacts.history.deleted.app": "Ezt az alkalmazást törölték.",
		"artifacts.history.deleted.canvas": "Ezt a táblát törölték.",
		"artifacts.history.deleted.slides": "Ezt a diasort törölték.",
		"artifacts.history.deleted.file": "Ezt a fájlt törölték.",
		"artifacts.history.deleted.image": "Ezt a képet törölték.",
		"artifacts.history.back": "Előzmények",
		"artifacts.history.previewA11y": "{label}",
		"artifacts.history.moment.firstDraft": "Alfy megírta az első vázlatot",
		"artifacts.history.moment.firstDraftBoard": "Alfy elkészítette a táblát",
		"artifacts.history.moment.appMade": "Alfy elkészítette az alkalmazást",
		"artifacts.history.moment.keptFromChat":
			"Megtartottad Alfy válaszát dokumentumként",
		"artifacts.history.moment.savedAsCopy": "Új dokumentumként mentetted",
		"artifacts.history.moment.madeAgain": "Alfy újra elkészítette",
		"artifacts.history.moment.userPhoto": "A fotód",
		"artifacts.history.moment.pickedTake": "Másik változatot választottál",
		"artifacts.history.moment.firstPicture": "Alfy elkészítette a képet",
		"artifacts.history.moment.alfyChangedPicture": "Alfy módosította a képet",
		"artifacts.history.moment.youEdited": "Szerkesztetted",
		"artifacts.history.moment.youChangedBoard": "Módosítottad a táblát",
		"artifacts.history.moment.tick": "Kipipáltad: „{text}”",
		"artifacts.history.moment.untick": "Visszavontad a pipát: „{text}”",
		"artifacts.history.moment.alfyEdit": "Alfy: {text}",
		"artifacts.history.moment.alfyEditFallback": "Alfy módosította",
		"artifacts.history.moment.alfyReplyEdit":
			"Alfy módosította, válaszul a megjegyzésedre",
		"artifacts.history.moment.appRebuilt": "Alfy újraépítette: „{text}”",
		"artifacts.history.moment.undidFolded": "Visszavontad",
		"artifacts.history.moment.undid": "Visszavontad Alfy módosítását",
		"artifacts.history.moment.undidNamed":
			"Visszavontad Alfy módosítását: „{text}”",
		"artifacts.history.moment.redid": "Visszahoztad",
		"artifacts.history.moment.restored": "Visszaállítottad: {when}",
		"artifacts.history.moment.restoredNamed": "Visszaállítottad: „{name}”",
		"artifacts.history.moment.restoredEarlier":
			"Visszaállítottál egy korábbi változatot",
		"artifacts.history.moment.undidRestore": "Visszavontad a visszaállítást",
		"artifacts.history.moment.alfyTurn": "Alfy {count} módosítást végzett",
		"artifacts.history.detail.changed": "Módosult: „{label}”",
		"artifacts.history.detail.changedMore": "Módosult: „{label}” és még {n}",
		"artifacts.history.detail.changedPlain": "Módosult: {count} bekezdés",
		"artifacts.history.detail.added": "Új: „{label}”",
		"artifacts.history.detail.addedMore": "Új: „{label}” és még {n}",
		"artifacts.history.detail.addedPlain": "Új: {count} bekezdés",
		"artifacts.history.detail.removed": "Törölve: {count} bekezdés",
		"artifacts.history.detail.inTab": "lap: {tab}",
		"artifacts.history.detail.fromPictures": "{count} képből",
		"artifacts.history.detail.canvasAdded": "{count} hozzáadva",
		"artifacts.history.detail.canvasChanged": "{count} módosítva",
		"artifacts.history.detail.canvasMoved": "{count} áthelyezve",
		"artifacts.history.detail.canvasRemoved": "{count} törölve",
		"artifacts.history.detail.lines": "{count} sor módosult",
		"artifacts.history.detail.large": "Nagy változás",
		"artifacts.history.compare.now": "Összevetés a mostanival",
		"artifacts.history.change.prev": "Előző változás",
		"artifacts.history.change.next": "Következő változás",
		"artifacts.history.change.count": "{i} / {n}",
		"artifacts.history.change.countA11y": "{i}. változás, összesen {n}",
		"artifacts.history.added": "Hozzáadva: ",
		"artifacts.history.removedSr": "Törölve: ",
		"artifacts.history.unchanged": "{count} változatlan bekezdés",
		"artifacts.history.noChanges": "Ebben a változatban nem változott semmi",
		"artifacts.history.tooLarge":
			"Túl nagy az összehasonlításhoz, de még visszaállíthatod",
		"artifacts.history.versionFine": "{n}. változat",
		"artifacts.history.live.selected": "{when}, {headline}.",
		"artifacts.history.live.changes": "{count} változás.",
		"artifacts.history.live.newMoment": "Új: {headline}",
		"artifacts.history.momentPrev": "Előző változat",
		"artifacts.history.momentNext": "Következő változat",
		"artifacts.history.previewError":
			"Nem sikerült betölteni ezt a változatot.",
		"artifacts.history.restore": "Visszaállítás",
		"artifacts.history.restoreVersion": "E változat visszaállítása",
		"artifacts.history.changedSince":
			"Ez a rész azóta megváltozott. Állítsd vissza a változatot.",
		"artifacts.history.undoChangeFailed":
			"Nem sikerült visszavonni a módosítást.",
		"artifacts.history.restoreQ":
			"Visszaállítod ezt a változatot ({when})? A mostani megmarad az előzményekben.",
		"artifacts.history.restoreQNamed":
			"Visszaállítod ezt: „{name}”? A mostani megmarad az előzményekben.",
		"artifacts.history.restoreTabs": "A lapok neve a mostani marad.",
		"artifacts.history.restoreElsewhere":
			"A „{chat}” beszélgetésben is megváltozik, ahol készült.",
		"artifacts.history.restoreElsewhereGeneric":
			"Abban a beszélgetésben is megváltozik, ahol készült.",
		"artifacts.history.restoreWaiting":
			"Alfy rád váró módosítása is eltűnik vele.",
		"artifacts.history.restoreAppData":
			"A mentett adatok maradnak a mostaniak.",
		"artifacts.history.restored": "Visszaállítva: {when}",
		"artifacts.history.restoredA11y":
			"Visszaállítva: {when}. Az előző változat megmaradt az előzményekben.",
		"artifacts.history.restoreMoved": "Közben megváltozott. Itt a legfrissebb.",
		"artifacts.history.restoreOffline": "Nem vagy online",
		"artifacts.history.restoreNotRunnable":
			"Már nem futtatható, ezért nem állítható vissza.",
		"artifacts.history.restoreChecking": "Ellenőrzöm, hogy még futtatható-e…",
		"artifacts.history.restoreNotShown": "Ez a változat nem nyílt meg.",
		"artifacts.history.restoreFailed":
			"Nem sikerült visszaállítani ezt a változatot. Próbáld újra.",
		"artifacts.history.undo": "Visszavonás",
		"artifacts.history.name": "Elnevezés",
		"artifacts.history.rename": "Átnevezés",
		"artifacts.history.removeName": "Név törlése",
		"artifacts.history.nameField": "Változat elnevezése",
		"artifacts.history.namePlaceholder": "pl. Az ügyfélhívás előtt",
		"artifacts.history.named": "Elnevezve: „{name}”",
		"artifacts.history.nameFailed":
			"Nem sikerült elmenteni a nevet. Próbáld újra.",
		"artifacts.history.nextEditsNew":
			"A következő szerkesztéseid új változatba kerülnek.",
		// A tábla előnézete az Előzményekben: a blokkokon a jelölések, és a módosítások
		// listája, amit a képernyőolvasó és a léptető bejár.
		"artifacts.history.canvas.tagNew": "Új",
		"artifacts.history.canvas.tagMoved": "Áthelyezve",
		"artifacts.history.canvas.tagRemoved": "Törölve",
		"artifacts.history.canvas.changesLabel": "A tábla módosításai",
		"artifacts.history.canvas.change.added": "{label}, hozzáadva",
		"artifacts.history.canvas.change.changed": "{label}, módosítva",
		"artifacts.history.canvas.change.moved": "{label}, áthelyezve",
		"artifacts.history.canvas.change.linked":
			"{label}, a kapcsolatai módosultak",
		"artifacts.history.canvas.change.removed": "{label}, törölve",
		"artifacts.history.canvas.emptyBoard": "Ebben a változatban nincs blokk.",
		// Egy alkalmazás előnézete az Előzményekben.
		"artifacts.history.appRuns":
			"A mostani mentett adatokkal fut; a változtatások nem mentődnek.",
		"artifacts.history.app.codeOnly":
			"Ez a változat már nem futtatható, ezért csak a kódja látható.",
		"artifacts.history.app.codeLabel": "A változat forráskódja",
		"artifacts.history.app.noSource": "Ebben a változatban nincs forráskód.",
		"artifacts.history.app.unchangedLines": "{count} változatlan sor",
		// Amit minden kép- vagy videókártya mond, bármiről szól (a kártyák közös
		// héja, `components/artifacts/takes/`): a sorát és a visszaszámlálást, a
		// hibáit, a műveletsor és a Továbbiak menü gombjait. Egy fajta saját
		// mondatai („Készül a kép…”) az `artifacts.image.card.*` és az
		// `artifacts.video.card.*` alatt vannak.
		"artifacts.take.nextUp": "Következik",
		"artifacts.take.ahead": "{count} van előtte",
		"artifacts.take.eta": "Még kb. {count} mp",
		"artifacts.take.etaMinutes": "Még kb. {count} perc",
		// A kép vagy videó túlfutott a becslésén: az utolsó lépésben, és előtte.
		"artifacts.take.almostDone": "Mindjárt kész…",
		"artifacts.take.longer": "Kicsit tovább tart…",
		"artifacts.take.failed": "Ezt nem sikerült elkészíteni.",
		"artifacts.take.nothingSaved": "Nem lett elmentve semmi.",
		"artifacts.take.stopped": "Leállítva.",
		"artifacts.take.stop": "Leállítás",
		"artifacts.take.tryAgain": "Újrapróbálom",
		"artifacts.take.another": "Másik",
		"artifacts.take.more": "Továbbiak",
		"artifacts.take.download": "Letöltés",
		"artifacts.take.history": "Előzmények",
		"artifacts.take.actionFailed":
			"Ez most nem sikerült. Próbáld újra egy kicsit később.",
		"artifacts.take.elsewhereDetail":
			"Abban a beszélgetésben nyitható meg, ahol készült.",
		// A képkártya (a csevegésben egy elkészített vagy módosított kép kártyája).
		"artifacts.image.subtitle.photo": "Kép · a fotódból",
		"artifacts.image.subtitle.pictures": "Kép · {count} képből",
		"artifacts.image.subtitle.takes": "Kép · {count} változat",
		"artifacts.image.card.making": "Készül a kép…",
		"artifacts.image.card.waiting": "Egy másik kép készül",
		"artifacts.image.card.starting": "Indul a képkészítő…",
		"artifacts.image.card.startingDetail":
			"Szünet után előbb betöltődik a modell, ezért ez tovább tart.",
		"artifacts.image.card.unavailable": "Most nem lehet képet készíteni.",
		"artifacts.image.card.blocked": "Ezt a képet a szűrő visszatartotta.",
		"artifacts.image.card.blockedDetail":
			"Szexuális tartalmúnak tűnt, ezért nem jelenik meg, és nem maradt meg.",
		"artifacts.image.card.unchecked": "Ezt a képet nem sikerült ellenőrizni.",
		"artifacts.image.card.uncheckedDetail":
			"A képeket megjelenés előtt ellenőrizzük, ezért ez nem maradt meg.",
		"artifacts.image.card.useThis": "Ez legyen",
		"artifacts.image.card.inUse": "Használatban",
		"artifacts.image.card.attach": "Csatolás",
		"artifacts.image.history.attach": "Csatolás a beszélgetéshez",
		"artifacts.image.history.edit": "E változat szerkesztése",
		"artifacts.image.history.editStop": "Szerkesztés befejezése",
		"artifacts.image.attachNamed": "Csatolás: {name}",
		"artifacts.image.card.before": "Előtte",
		"artifacts.image.card.after": "Utána",
		"artifacts.image.card.madeFrom": "Ebből készült",
		"artifacts.image.card.seeThrough": "Átlátszó háttér",
		"artifacts.image.card.takeAlt": "{title}, {number}. változat",
		"artifacts.image.card.checkingAgain": "Alfy még egyszer próbálja…",
		"artifacts.image.card.goneDetail": "A kép már nincs meg.",
		"artifacts.image.panel.loadFailed": "Nem sikerült megnyitni a képet.",
		"artifacts.image.panel.compare": "Összevetés azzal, amiből készült",
		"artifacts.image.panel.versions": "Korábbi képek",
		"artifacts.image.panel.mark": "Jelölés",
		"artifacts.image.enlarge": "Kép nagyítása",
		"artifacts.image.panel.markHint": "Húzással rajzolj keretet",
		"artifacts.image.panel.markedPhone":
			"{letters} megjelölve. Jelölj még, vagy folytasd.",
		"artifacts.image.panel.markedDesktop":
			"{letters} megjelölve. Lent írd le, mi változzon.",
		"artifacts.image.panel.markContinue": "Mondd el Alfynak, mi változzon",
		"artifacts.image.panel.marksMoved": "A jelölések átkerültek ide: {name}",
		"artifacts.image.panel.marksMovedUndo": "Visszavonás",
		"artifacts.image.panel.markA11y": "{letter} jelölés, koppints a törléshez",
		"artifacts.image.panel.tooManyMarks": "Legfeljebb 8 jelölés",
		"artifacts.image.history.wipe": "Húzd az összevetéshez",
		"artifacts.image.history.prompt": "Alfy utasítása",
		"artifacts.image.history.marks": "{letters} jelöléssel",
		"artifacts.image.history.then": "Akkor",

		// A videó (LTX videó terv, 3. szelet): a képkártya testvére, a klip saját
		// dolgaival: VIDEO jelvény a színpadon, a klip hossza és egy lejátszó.
		"artifacts.video.badge": "VIDEÓ",
		"artifacts.video.card.making": "Készül a videó…",
		"artifacts.video.card.starting": "Indul a videókészítő…",
		"artifacts.video.card.startingDetail":
			"Szünet után előbb betöltődik a modell, ezért ez tovább tart.",
		"artifacts.video.card.unavailable": "Most nem lehet videót készíteni.",
		"artifacts.video.card.blocked": "Ezt a videót a szűrő visszatartotta.",
		"artifacts.video.card.blockedDetail":
			"Szexuális tartalmúnak tűnt, ezért nem jelenik meg, és nem maradt meg.",
		"artifacts.video.card.unchecked": "Ezt a videót nem sikerült ellenőrizni.",
		"artifacts.video.card.uncheckedDetail":
			"A videókat megjelenés előtt ellenőrizzük, ezért ez nem maradt meg.",
		"artifacts.video.card.downloadGif": "Letöltés GIF-ként",
		"artifacts.video.card.historyUnavailable":
			"A klip előzményei még nem jelennek meg.",
		"artifacts.video.card.lengthA11y": "{count} másodperc hosszú",
		"artifacts.video.card.goneDetail": "A videó már nincs meg.",
		"artifacts.video.panel.loading": "Videó megnyitása…",
		"artifacts.video.panel.loadFailed": "Nem sikerült megnyitni a videót.",
		"artifacts.video.panel.downloadTitle": "{title} letöltése",
		"artifacts.video.panel.downloadMp4": "Letöltés MP4-ként",
		"artifacts.video.panel.downloadGif": "Letöltés GIF-ként",
		"artifacts.video.player.label": "{title} videólejátszó",
		"artifacts.video.player.loopOn": "Ismétlés be",
		"artifacts.video.player.loopOff": "Ismétlés ki",
		"artifacts.video.player.muted": "Némítva",
		"artifacts.video.player.unmuted": "Némítás kikapcsolva",
		"artifacts.video.player.play": "Lejátszás",
		"artifacts.video.player.pause": "Szüneteltetés",
		"artifacts.video.player.fullscreen": "Belépés a teljes képernyőbe",
		"artifacts.video.player.exitFullscreen": "Kilépés a teljes képernyőből",
		"artifacts.video.player.position": "Pozíció",
		"artifacts.video.player.loop": "Ismétlés",
		"artifacts.video.player.mute": "Némítás",
		"artifacts.video.player.positionAt": "{current} / {duration} másodperc",
		"artifacts.video.player.keys":
			"Szóköz: lejátszás vagy szünet. Balra és jobbra: tekerés. Fel és le: hangerő. M: némítás, L: ismétlés, F: teljes képernyő.",
		"artifacts.video.row.making": "Videó készül",
		"artifacts.video.row.made": "Elkészült:",
		"artifacts.video.row.stopped": "Videó leállítva",
		"artifacts.video.row.stillMaking": "A videó még készül",
		"artifacts.video.row.failed": "Nem sikerült a videó",
		"artifacts.video.row.blocked": "A videót visszatartotta a szűrő",
	},
} as const;

export default artifactsDict;
