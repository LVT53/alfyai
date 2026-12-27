# AlfyAI 3.0 UI refresh: design spec

The owner designed this refresh with Claude on 2026-12-01, over two rounds of clickable mockups, and approved it to ship as **AlfyAI 3.0**; the Document editor followed on 2026-12-02 (section 2.11), and the board's notes and review and the public pages the same day (sections 2.12 and 2.13). This file holds every decision the owner made, the rules the whole app follows from now on, and the product facts found on the way. Claude wrote it from the owner's own words; quotes are theirs.

- The mockups: `mockups/` in this folder (open `mockups/<page>/index.html` in Chrome). Each topic starts with a "What changes" list: that list is the detailed spec of that surface. The bar at the top switches Before / After, desktop / phone, theme, language and reduced motion; the event log shows what a click did.
- The kit: `mockups/kit/`. `README.md` is its API, `gallery.html` is the "Building blocks" page, the sources are `kit/tools/src/` (CSS in `css/`, chrome partials in `partials/`). `kit.css`, `README.md`, `gallery.html` and `template.html` are built from the sources.
- Pictures: `shots/`, one before / after set per surface.
- The plan Codex builds from: `docs/plans/ui-refresh-2026-12/PLAN.md`.

The mockups are in English and the light theme. The app needs both languages and both themes: every new string gets short, natural Hungarian (the repo's i18n rules), and the kit's tokens already carry the dark theme.

## 1. Rules for the whole app

1. **One kit, one source.** Every shared piece (buttons, fields, menus, dialogs, toasts, notices, chips, lists, tables, data pieces, the section index, the chrome) exists once. A page arranges kit pieces and never restyles them. The owner: "I don't want to maintain double the amount of design pieces. The whole point here is consistency." In the app the kit is `src/app.css` plus the shared Svelte components that own each piece (PLAN.md maps them).
2. **The Soft style.** Buttons: solid clay primary, soft grey secondary with no outline, 10px corners, 38px tall; solid red only as a dialog's destructive confirm. Fields: a soft fill with a faint line. Segmented controls and tabs: a soft track. Chips: soft. Menus: an inset grey hover. Notices: no border. Dialogs: 16px corners. Send and Stop in the composer are Soft too.
3. **Dark parity.** A filled control uses the same clay (and red) with WHITE text in both themes.
4. **No big tab switchers.** The full-width two- or three-part switcher is gone everywhere. One **section index** replaces it on Settings, Administration and the Knowledge Base (section 2.6).
5. **No browser pop-ups.** No `alert()`, `confirm()` or `prompt()`: the app's own dialogs, sheets and toasts instead (23 calls today).
6. **Quiet chrome, reading first.** The serif (Libre Baskerville) only for a page's own top title. Lucide icons only. Tokens only, nothing literal. Every control at least 44×44px on a phone. A redesigned surface shows what matters without hover, as its mockup draws it; hover-only details elsewhere stay, restyled (rule 8). No keyboard-shortcut chips on touch screens. Words from the person's side: never "context", "compaction", "capsule", "working set" or "token budget" in the UI, and "tokens" only on the usage screens (Your activity, Admin › Analytics), where it is the unit being counted; errors say what happened and what to do, without codes.
7. **One width for section-index pages.** Settings, Administration and the Knowledge Base share one 880px content column beside the index, so their left edges line up.
8. **Every surface gets the kit.** A surface this refresh does not redesign keeps its layout and flow, and is restyled with the kit's pieces: buttons, fields, menus, chips, lists, tables and states. That covers Administration's System pages, the Models & providers editor, the Campaign editor and every other such surface. Hover-only details stay where they are and are restyled with the kit; they are not removed. The owner: "Add back the admin changes. I wouldn't remove the hover only details, only restyle them with the new kit, and that goes for every single other surface too."

## 2. Surfaces

### 2.1 Sidebar, phone header, project page (`mockups/nav/`)
- **Sidebar = option B.** New chat (the soft grey button with a clay icon), Search, then **Knowledge Base | Guide in ONE row** of two half-width buttons with their icons (book-open, circle-help), above the chats. Then Pinned, Projects, Recent: about **12px** above each section header (8px in the phone drawer, 0 for the first). Recent is ONE plain list with no day labels; it **starts with 7** chats, and **"Show more" grows the same list in place, 20 at a time**, saying how many are left. No separate All chats page.
- The profile row at the bottom has no up/down arrow; Settings sits beside it.
- **Projects start collapsed in the phone drawer.**
- **Phone header:** no user button (the drawer has Settings and Log out). In a chat, the title block is centred between the left and right buttons with equal space: the project name above the chat title, smaller and muted; both lines end in an ellipsis; the header is tall enough that nothing feels squeezed (60px in the mockup).
- **Project page = option B:** one centred column. Instructions and Files are two soft buttons under the title, each opening a sheet. The composer, then the chats as ONE list ordered by recency, with no date groups and no labels.
- **Deleting a project** moves its chats to Recent; the confirm has an option to delete the chats too; the toast offers Undo.

### 2.2 Search (`mockups/search/`)
- **Option A, best first**: a ⌘K palette with one field, a top result, when and where on every row, plain-text snippets, and a full sheet on a phone. Approved in round 1 with no changes.

### 2.3 Chat details and pop-ups (`mockups/chat/`)
- **Room used = design A, the "Meter card"** ("I love A, I think it's genius"). The small ring stays in the composer. Clicking it opens a card: "This chat has used N% of its room", one bar split into what fills it (your messages, Alfy's replies, documents, files Alfy made, memory) with a legend, "N earlier messages are summed up · See summary", and the cost line ("So far $x · last reply $y") **for everyone**, not only admins. No line about what happens when it fills up ("it just fills the space for no reason"). At 92% the yellow **"Almost full"** notice says what happens next and offers **"Start a new chat", which carries a summary of this chat over**. A popover on desktop, a sheet on a phone.
- **Model guide:** the combined picker stays, with each model's speed and cost visible. It is grouped by provider again: the provider's icon, name, **flag and country**, and its **privacy-policy / data-retention link** (a page of the provider's own docs; nothing more goes into AlfyAI). Each model shows its icon. No footnote about the flag. **Speed and cost stay typed in by the admin**, as today. Flags are emoji from the region code (`regionCodeToFlag`); model icons are admin uploads with a first-letter fallback.
- Errors in the chat, dropping files on the composer, and the app's own dialogs instead of the browser's: as the page shows (round 1, approved).

### 2.4 Composer (`mockups/composer/`) = direction C, "Toolbar under"
Today's composer "feels bulky compared to the other elements". The new one:
- A slim soft field that grows with the text, with Send in it (Stop while a reply streams).
- Under the field, a row of soft chips that show their state: **+**, an **Attach** pill, the **model chip** (the model's icon and name, opening the model guide of 2.3), **Connections** with its count, and the room-used ring at the end.
- **The + menu** keeps today's multi-column layout: "This message" in two columns (Attach file, From your Library, Skills, Atlas report; one column on a phone), then a **Thinking switch, ON by default**, then "This conversation" (Model, Style).
- **Connections** keeps today's multi-column popover: the master switch, a switch per account, two columns from four accounts, and the "needs attention · Manage" foot. Both menus stay inside the viewport on desktop and are sheets on a phone.
- **Send follow-up, as it works today**: one button that is Stop while a reply streams and becomes the arrow once you type; the follow-up waits in a "Queued next" strip above the field (Delete, Edit) and goes out when the reply ends; Stop or Edit gives it back to the field.
- The `/` command tray and the `$` skill tray are Soft menu rows: icon, label, the token as a quiet label, the description as a hint (hidden on a phone).
- The ring opens the Meter card of 2.3.
- **Keep, restyled with the kit's Soft pieces (the mockup does not draw them, but they stay):** the Atlas notify bell, quote and linked-document chips, per-file Retry / Cancel and failure text, the over-length counter, long-press labels, and the privacy-check wait. Also keep: paste and drop of pictures and files, incognito, the draft that survives a reload, editing a sent message in the composer (the 11-02 rule), Send with Enter, the composer under the Home greeting and on a project page.

### 2.5 Files and the Knowledge Base (`mockups/files/`)
- The **file card in chat is full width**, as today (`FileProductionCard` width), in the Soft style with all its states.
- **The Document card in chat is full width too** (the owner, 2026-12-02): `ArtifactCard` fills the message column like the file card. It is one component for every kind, so Apps, Canvases and Slides follow; the picture and video cards keep the width their own shell (`artifacts/takes/`) gives them.
- A one-line file panel header, a floating zoom chip in the viewer: approved in round 1.
- **Knowledge Base:** the Memory | Documents switcher is replaced by the section index in switch mode (Memory and Documents with counts). Documents opens first, as today, and stays **grouped by time**.

### 2.6 Settings and Administration (`mockups/prefs/`) and the section index
- **The section index** (kit, README "Section index"): on desktop a sticky list on the left with icons, labels, optional counts and optional groups with indented sub-items; the current item has the soft fill. Two modes: `scroll` (one long page; the current item follows the scroll) and `switch` (one pane at a time). On a phone, and in any column narrower than about 640px: a sticky "current section" button that opens the whole index as a grouped sheet (the owner: "For phones I would go with B … I'd make that the default"). Hash-addressable (`#name`).
- **Settings** is ONE scrollable page with the index in scroll mode: Account, Preferences, Read aloud, Assistant, Your activity, Connections, Data & privacy. For admins the last item is **"Administration ›"**: the only way into Administration (not the profile menu).
- The Skills manager lives at Settings › Assistant › Skills, a sub-page whose "‹ Settings" returns you to your place.
- **Administration** is its own page with "‹ Settings", and ONE index replaces today's four stacked navigation levels (Settings tabs → admin tabs → the System list → page tabs), in switch mode: System (General, Models & providers, AI tasks, Integrations & keys, Limits, **Skills, Advanced, Diagnostics** — Skills and Diagnostics stay under System; **Memory** joined them on 2026-12-27, before Diagnostics, see below), Users, Campaigns, and **Analytics as a group of five** (Overview, Usage by model, Tools & latency, Parallel API, By user).
- System › General: a save bar that appears on change, with a failure and Retry.
- **Users:** a people list (avatar, name, last seen, a two-step chip) with search and a filter of **Everyone / Admins** (no "No two-step"); a tap opens the person's sheet; add; remove with Undo.
- **Memory (System › Memory, built 2026-12-27; topic `memory`).** Built in the app first; the owner saw the screens and approved them, and the mockup is drawn after the app. It answers one question: is everybody's Memory all right, and what do I press when it is not?
  - **The page:** one sentence (what stops learning for everybody comes before any single account; it is a success only when nobody with Memory on goes without learning and no deletion waits too long, so paused accounts and accounts not on Hindsight are named there with their number, without an alarm), four numbers (need attention, waiting, failed, longest wait), Hindsight's state with Re-check, then the accounts, the ones that need attention first. A tap opens the account: a dialog, a sheet on a phone. It refreshes itself quietly.
  - **What needs attention:** something failed or blocks what waits behind it; a deletion that did not finish; three messages left out within a day, or three of one person over any time; work that runs or stands still far too long; a deletion that has waited for over two hours, a deleted account's included; a part of a Memory that a change or a deletion closed, which nothing on the page can open again; a move to Hindsight that was begun and left; a pause that has held something up for more than a day; an account the app no longer looks at. **What does not:** what the app repairs by itself (it is counted apart from what failed, "and 4 being repaired", and its account says that nothing is needed), an account an administrator paused a short while ago, a person's own Memory switched off, and a message or two already left out, which hold nothing up (five or more over all accounts are named in the sentence at the top).
  - **The actions**, offered only when they would change something, each with its number. *Try again* runs what failed once more: messages, a deletion that did not finish (also while the person's Memory is off, since nothing is learned by it) and a change that stopped half way. Only one sent message of an account may be on its way at a time, so its answer also says how many follow by themselves and how many need another press; that is no error. *Repair* takes what Hindsight kept from the failed messages out again so the others go on; the chats stay, and so does everything learned from other messages. *Clear* drops waiting messages whose chat was deleted before they reached Hindsight; it touches no chat, memory or deletion. *Pause* and *Resume* stop and continue learning for one account; what is already running finishes, a deletion still starts but may have to wait, the person's own switch does not change, and what Alfy remembers stays in use. Repair, Clear and Pause ask first and say what changes and what does not.
  - **Privacy:** counts, times, states and codes only. Never a message, a memory or a title.
  - **The index item** carries the number of accounts that need attention, and a warning sign for what no number can say: nobody learns while something waits, or deletions of accounts that no longer exist are left (kit `section-index-mark`).

### 2.7 Your activity and Admin › Analytics (`mockups/activity/`)
Both are built from the SAME data pieces (kit `82-data.css`: stat, meter and legend, chart, data table).
- **Your activity** (Settings › Your activity › See details) is ONE flat view: one headline number (the estimated cost of the period, compared with the one before, split by provider), then the stat tiles, then ONE chart, then ONE model table (today it appears twice). No card inside a card.
- The chart's **Week / Month / Year** is a segmented control in words (today "W M Y" letters, English even in Hungarian).
- The **period control** (earlier, the period as a menu, later) has no dropdown chevron; it opens on "This month". **The chosen period stays when you go back to Settings**, and the Settings summary always names the same period as the full view (today "all time" follows the chosen month).
- **Numbers and dates in the reader's language everywhere** (today the tables use en-US and the tiles Hungarian).
- **Admin › Analytics**: its five-tab strip becomes the section index group of 2.6; each pane opens with a headline, tiles and one chart; one chart style everywhere (today hand-built columns plus Chart.js drawing in Arial); no card-in-card for the picture-search stats; readable type.
- **Charts** use the kit's chart palette, led by clay (`--chart-1..5`), never the success / warning / info colours. Single-series charts are clay, with the period still running solid and earlier ones softer.
- The owner: "Otherwise I love this, and have no more requests."

### 2.8 Welcome and release slides, picture lightbox (`mockups/slides/`)
- In the welcome deck the **setup step comes first**; a slide without a picture lays out without an empty picture box.
- Release slides: "absolutely amazing". Every slide picture opens the zoomable, draggable **lightbox**.

### 2.9 System notices (`mockups/notices/`, built by the first session)
- The full-page "Updating" screen, the in-app update and draining notices, and the feature-note rows, on one notice family (kit `.notice` with `notice--card`, `notice--float`, `notice--band`, `notice--note`).
- Notices sit in a **notice layer centred on the main column, above toasts, never over Send**; toasts step down under a visible notice.
- **No "Later" button** on "Update available".
- The **maintenance page** (`mockups/notices/maintenance/index.html`) replaces `deploy/maintenance/index.html`: self-contained, EN/HU, light/dark, works without JS, and carries Libre Baskerville (+58 KB).
- **Feature notes: the guide length goes from 120 to 200 characters** (four lines on a phone).
- **Memory's notice (built 2026-12-27; topic `memory`):** for administrators, on Home and in a chat, one band that leads to System › Memory. In this order: learning has stopped (switched off, or a restored backup is being checked) while something waits; accounts that need attention, with their number; deletions of accounts that no longer exist which did not finish. A fresh install with nothing waiting is not nagged, and a restart says nothing. Dismissing one message never hides another, and a dismissed one comes back when there is more of the same or when the trouble went away and returned.

### 2.10 Building blocks (`mockups/kit/gallery.html`)
Soft buttons, one kit of fields, one menu look, and shared notices, chips, empty, loading and error states, each replacing the many variants the app has today. **Toasts**: icon, text, action and X on one axis (two-line toasts centred too); the X is a 16px icon in a 32px button with a 44px hit area on touch. **The composer** shows its focus ring only while its text control has keyboard focus; clicking a toolbar button draws none.

### 2.11 The Document editor (`mockups/document/`), decided on 2026-12-02
The owner: "I also want the Document editor UI redesigned with the new design system, and to rethink the overall flow of document editing. Currently there's 2 places, either in chat or through comments. And the confirmation steps are also a bit if a headache there." Claude mapped every way a Document is edited today and every confirmation step (the page's "Where it went" topic lists each piece and where it went), and drew three ways a change from Alfy could land. On 2 December the owner took every recommendation ("Yes, all of them"): direction A and the calls below. "My call" marks the points the owner was not asked about; Claude settled them, and the owner can overturn any of them.

**Today's one fact.** An Alfy edit is saved on the server as a new version (author "alfy") before anyone presses anything. Keep only tells the server "reviewed" (`POST /api/artifacts/[id]/review`), and Undo is an ordinary save of the old text by the person. Direction A builds on that fact instead of hiding it.

**One Alfy, one place to ask**
- **The composer is the one place to ask Alfy.** Select text and the bubble offers **Ask Alfy** and **Note** (plus Read from here when read aloud is on). Ask Alfy puts the passage into the composer as a quote chip (the kit's `composer-quote`: the passage in quotes, two lines at most, ✕ to drop it) and focuses the field. Send goes to the chat Alfy, which has the whole Document, its tools and memory. The reply is an ordinary chat reply, and the change lands in the Document.
- **Ask Alfy needs this chat's composer (my call).** The bubble offers Ask Alfy only when the Document belongs to the open chat and that chat's composer is on the page. Elsewhere it offers Note and Read from here: on the Knowledge page (it opens Documents with no chat) and in a project's Files dialog (another chat's Document, which `edit_artifact` refuses to change). A quote is never left waiting for the next composer that appears. The Knowledge page loses today's comment Alfy; to ask about a Document there, open the chat it came from.
- **The quote uses the composer's existing quote path** (`stores/composer-quote.ts`, `pendingQuotes` and `expandQuotesIntoMessage` in `chat/MessageInput.svelte`). On send it expands into the message text above the typed request as `{Document title}: “{passage}”`, with the passage's paragraphs joined by single line breaks. The model learns which Document and which words. No app words are added (ruling 79), and the chat request does not change. **There is no extra hint field (my call):** the title in the quote does what the optional structured hint would have done. The passage counts toward the composer's length limit like typed text (today quote chips do not count).
- **The sent message draws the passage with the kit's `msg-quote`.** `splitUserMessageQuotes` (`chat/composer-chip-presentation.ts`) gets a second source beside the persisted outline entries: the titles of this conversation's Documents (MessageBubble already receives them as `conversationArtifacts`). A leading block is a quote when it starts with `{title}: “` for one of those titles; it runs to the last `”` before the first blank line (a passage never holds a blank line). This is weaker than the outline rule, which matches a whole persisted quote byte for byte: a paragraph someone types in exactly that shape is drawn as a quote too. That is accepted, because the quote still shows its words (two lines, the whole passage in its tooltip). After a Document is renamed or deleted, its quotes show as prose.
- **The composer is always within reach.** It sits beside the Document when the chat shows. When the chat doesn't (a phone, or the panel expanded on desktop), it is docked at the Document's foot (`composer-docked`). This is the same composer: one `MessageInput` with its draft, chips and quote, never a second copy and never a remount (the draft and `pendingQuotes` live in the component). The panel gives it a foot slot inside the panel's layer (`--z-panel`, so menus, toasts and notices stay above), the chat page moves the composer's one node into that slot while the chat is hidden and back when it shows, and the panel's text keeps room at its foot for the composer and the phone's safe area. Docked, it is one line: "Ask Alfy about {title}…", + and Send. That placeholder is the same wherever the composer sits while a Document is open.
- **The reply peek.** While the chat is hidden, a peek rises above the docked composer: "Alfy: {the reply's first line}" · Open chat (`composer-peek`). A failed Ask says so there ("Alfy couldn't answer.") with **Try again**, which is the chat's failed-turn Retry: the message stays in the chat as a failed turn and Try again sends it again. The field is not refilled, so nothing is sent twice.

**Changes land: direction A, "applied, undo any time"**
- **No Keep anywhere.** The change is in the Document at once, as the server already stores it. New words carry the kit's soft accent wash (`change-mark`); nothing is struck through in the text.
- **The bar.** A quiet bar sits at the text's foot (`changes-bar`): "Alfy changed 3 parts" · Alfy's one-line summary (the `summary` the edit tool already takes) · ↑ 1/3 ↓ · **Undo all** · **Done**. On a phone it is one row above the docked composer: "3 parts changed" · ↑ ↓ · Undo all · Done.
- **One change.** Tap or click a marked change and a popover opens from the mark (`change-pop`). It shows "Before: “{old words}”", struck through, and **Undo this change**.
- **One count.** A part is a block Alfy changed, so the count is the same live, after a reload and in History. After a reload the marks come from the word diff of each part against the version before Alfy's (History's diff), so the same words are marked every time.
- **When the marks leave.** The marks and the bar leave on **Done**, on your next message in this chat, or when you close the Document (the panel's ✕, another Document in the panel, or leaving the chat; on a phone, ‹ Chat and Open chat only switch views and do not count). Each of these calls today's review route for those parts. A reload keeps them, because the server's marker still holds them.
- **Undoing.** **Undo this change** saves that part's old text as your edit: its mark leaves, the count drops, and the last mark takes the bar with it. **Undo all** does the same for every part in one save. There is no timed Redo; History keeps both moments.
- **Refusals live in the bar, on every size.** The bar says "Left 1 part alone: {reason}" · Show. Show scrolls to the dashed rule (`change-rule`) and offers **Ask again**, which puts that passage into the composer. The reasons are today's five (`refusalReasonI18nKey` in `artifacts/document/marks.ts`), and the line names the real one; today's headline always says "because you had changed it". When nothing was applied, the bar holds only that line and Done.
- **While Alfy works.** The strip "Alfy is working on the document" stays (`work-strip`). The browser hears of an `edit_artifact` call only once the model has written all of it, and the server applies it within milliseconds (`artifacts/document/AGENTS.md`, FB-6), so the parts it names are known at once. They show "Alfy is writing…" and take no typing (`block-lock`) from that moment until the change has loaded. It is a short cue; the next rule is what keeps your words.
- **Your words win, saved or not.** Today the server protects only saved text: a save queued before a landing can overwrite Alfy's change (no test covers it), and a save already on its way when Alfy's edit is applied comes back stale and shows the conflict banner. In 3.0:
  - Nothing is saved first: a landing never flushes your typing.
  - When the change loads while you have unsaved typing, your typing is laid onto Alfy's version. In parts Alfy did not change it stays, and it is saved on top. In a part Alfy also changed, your words stay, and the bar adds a line, "Kept your typing in 1 part", with Show and Ask again.
  - A save that comes back stale while an edit for this Document runs or lands is laid onto the new version the same way and sent again. It never shows the conflict banner.
  - The count stays History's: Alfy's version did change that part, and History shows both moments (Alfy's, then yours).
- **The chat card** says "Changed 3 parts of {title}". It has **Show** while that landing's bar is up, which opens the panel at the first part; otherwise it has its ordinary Open. Its count is that edit's own (the parts it changed), not the pending count, so it stays after Done. The dot on the header's count button goes, and so do the panel list's "to review" and "Reviewed" badges on a Document's row.
- **One phrase everywhere:** "Alfy changed N parts". "N changes to review", "Waiting for you" and "Edited · waiting for you" go.
- **Undo words.** The toolbar's Undo and Redo (⌘Z, ⇧⌘Z) still undo only your own typing. Alfy's changes have **Undo this change** (⌘⌥Z / Ctrl+Alt+Z on the current part) and **Undo all**.
- **B and C are not built.** B ("one check, kept when you move on") and C ("suggestions you accept first") stay on the page as the record of the choice. Port only A's pieces: leave out `change-mark--tracked`, `--suggestion`, `--removed` and the `--suggest*` tokens.

**Notes replace the Document's comments**
- A note is yours: one text on a passage, with **Edit** and **Delete** always visible (44px on a phone). There are no replies, no Resolve and no @Alfy.
- On desktop the notes sit in a margin beside the text when the Document is wide; narrower panels and phones have one sheet, "Notes". The panel's "Comments (n)" button (`DocumentWorkspace.svelte`, shared with the board) says "Notes (n)" for a Document. Delete uses X1's Undo toast.
- **Existing threads keep their words.** The note is the thread's first message, and the later messages, Alfy's answers included, stay under it, read-only, under "Alfy, earlier:". Alfy's stored markers (`[[alfy:done]]`, `[[alfy:refused]]`, `[[alfy:partial-refusal]]`; `shared/artifact-document/alfy-reply.ts`) are shown as words. Resolved threads show as notes too (my call: one kind of thing, nothing hidden; delete what you no longer need). A note whose passage is gone shows at the end of the list with its quote, as orphaned comments do today.
- **The Document's comment Alfy is retired:** @Alfy, the bubble's Ask Alfy box with its four quick phrases, "Alfy is replying…" and "Edited · waiting for you" all go.
- **The board follows (owner, 2 December).** The board's comments and its Keep/Undo review move to this same flow. Their design is drawn on its own page and joins this package with slices of its own. Until those slices land, the board keeps the shared pieces it uses today (`CommentThread`, `CommentCard`, `CommentsSurface`, `CommentListHeader`, `CommentFoldedGroup`, `comment-list.css`, `comment-threads.ts`, `ReviewBar`, `RefusalNotice`, the `ChangeBar` pill), and `POST /comments/[id]/alfy` keeps its board branch (`runCanvasAlfyReply`). Only the Document branch of `runAlfyCommentReply` goes now, and the route refuses a Document with a plain error.

**History**
- An Alfy moment reads "Alfy changed 3 parts", with Alfy's summary under it. There is no status: "Waiting for you", "Kept", "Undone" and "Partly kept" go, because nothing waits.
- **Undo this change.** Each Alfy moment has it: one save, as your edit, that puts that moment's parts back as they were before it, when all of them are unchanged since. Otherwise it writes nothing and says "This part changed since. Use Restore." It stays for good (my call: the "unchanged since" check is the only limit, so there is no timer to explain). The preview, Compare with now and "From the chat" stay.
- "Restore" becomes "Restore this version"; its confirm and its Undo toast stay.
- Canvas and picture moments keep today's words.

**Small fixes**
- The conflict banner ("This document changed elsewhere…") gets **Reload**. It first copies your unsaved words to the clipboard, as plain text without the `<!--b:` block markers, and says so; then it loads the current text.
- Deleting a tab says what really happens: "Delete the tab “{name}”? Its text joins the tab before it." For the first tab it says the tab after it, which is what `shared/artifact-document/blocks.ts` does.
- **Typing just before a reload or tab close (my call).** The map found no unload save, so typing within 800 ms of either may be lost. Check this, and if it is so, send the unsaved text when the page is hidden: with `fetch(…, { keepalive: true })` when it fits keepalive's 64 KiB, and as an ordinary request on `visibilitychange` when it does not (a save sends the whole text, up to 2 MiB). The browser's leave warning is not used.

**Server changes, plainly** (the 3.0 deck says no new back-end)
- **Direction A needs none.** Done and "moving on" call today's review route; both kinds of Undo are today's user save.
- **Removed:** the Document branch of `runAlfyCommentReply`, and its Document-only helpers.
- **Added, small:** `PATCH` and `DELETE /api/artifacts/[id]/comments/[commentId]`, for a person's own note:
  - Delete uses the existing `deleteComment` service, which already has tests and no route.
  - Edit needs a new `updateComment` that changes only the owner's own text; Alfy's answers are read-only.
  - No table or column is added.

### 2.12 The board's notes and review (`mockups/board/`), decided on 2026-12-02
The owner added the board when asked what the redesign left out ("the board has its own [comments and Keep/Undo bar], so once Documents move to Notes and the new way a change lands, the board would be the one place still working the old way"): "Yes I would add the board". Then, on the page's five questions: "I'll go with your recommended answers there." The board's comments and its Keep/Undo review follow section 2.11; the rest of the board (insert, draw, frames, arrows, its toolbar, zoom, the overview, autosave) stays as it is.

**Ask Alfy**
- The selection pill under the selected blocks offers **Ask Alfy** and **Note**. The toolbar's Ask Alfy stays; with nothing selected it means the whole board. ⌘/Ctrl+Alt+A and +M stay on desktop.
- Ask Alfy puts the selection into the chat's composer as a quote chip named in the reader's words: a block's own words ("Trains to Tihany at 9:12"), else its kind ("Photo", "Chart", "Arrow"), "+2 more" for a larger selection, and "The whole board" with nothing selected. The kind words are for the person only: on send, the message carries the selected blocks' own words as a quote (`{board title}: “{words}”`) when they have some, and a selection without words adds nothing to the message (no app words in the person's message, ruling 79). Send goes to the chat Alfy; the change lands on the board. As on a Document, Ask Alfy shows only where the board's own chat composer is on the page; elsewhere the pill offers Note only.
- **The selection travels as a small hint (owner).** The chat request names the board and the selected block ids, and the chat turn adds one English line to the prompt (ruling 79). The chip's words are what the person sees; the ids are how Alfy knows which of two photos is meant. The server checks the ids against the board and writes them into the prompt as data.
- The docked composer and the reply peek work as on a Document. On a phone the board's floating toolbar, overview and zoom sit above the docked composer and the bar.
- While Alfy works: today's dashed frame round the blocks the call names stays, with the `work-strip` "Alfy is arranging the board".

**A change lands (direction A, as 2.11)**
- No Keep. Touched blocks wear a soft clay ring (`board-ring`). A removed block stays as a dashed ghost (`board-ghost`) until the change is done (owner).
- The bar is the Document's `changes-bar`: "Alfy changed 4 blocks" · Alfy's summary · ↑ 2/4 ↓ (it steps the camera) · **Undo all** · **Done**; on a phone, "4 blocks changed". The board says "blocks" (owner).
- Tap a ringed block or a ghost: the `change-pop` with Alfy's summary, what happened ("Moved", "Resized", "Words changed. Before: “Trains at 9”", "Added", "Removed") and **Undo this change**.
- **Undo this change** puts that block back as it was before Alfy's change, as your save, when the block is unchanged since; otherwise it says "This block changed since. Use History." Undoing an added block removes it; undoing a removed block puts it back with its arrows and its frame.
- **Arrows and frames.** A block whose only change is an arrow Alfy added, removed or relabelled is ringed too (the board's diff rings both ends); its popover says "Arrow added", "Arrow removed" or "Arrow label changed", and Undo this change undoes that arrow. A frame that grew only to make room for an added block is not ringed; it shrinks back when that block is undone, if the frame is unchanged since.
- **Undo all puts back what it can (owner).** It restores every block of the change that is unchanged since, in one save, and names what it left: "Put back 3 blocks. Left 1 block you changed since." Today's Undo all refuses everything once any later version exists.
- The marks, ghosts and bar leave on Done, on your next message, or when you close the board (the same definitions as 2.11).
- Refusals are a line in the bar: "Left 1 block alone: {reason}" · Show, and Ask again puts that block into the composer. The block it left alone wears a dashed ring (`board-ring--left`). A refused block that is not on the board is "a new block", never the model's raw id.
- Your edits win, as today: the board already merges your unsaved step with Alfy's change, block by block. Today's merge notice becomes a line in the same bar: "Kept your version of 2 blocks".
- **A landing keeps your own undo steps (owner).** Today every landing empties the toolbar's "Undo your last step" (`CanvasBoard.svelte` `land()` replaces the history, which is a stack of whole-board snapshots). In 3.0 your steps are kept per block and replayed through the board's merge, skipping the blocks Alfy touched.
- The chat card says "Changed 4 blocks of {title}" · Show, with that change's own count (the blocks its version touched), so it stays after Done; no header dot and no list badge, as for a Document.

**Notes**
- Comments become notes, as 2.11: one text on a block or a spot, **Edit** and **Delete** always visible, no replies, Resolve or @Alfy. A note's pin (`board-pin`, 22px with a 44px hit area) sits on the block's corner or at the spot, not a number. The Comment tool becomes the Note tool: "Click the board or a block to place a note."
- The list stays where it is today (a column beside the board when there is room, a drawer when narrower, a sheet on a phone), titled "Notes"; the header button says "Notes (n)". Old threads keep their words under "Alfy, earlier:"; resolved threads show as notes; notes on removed blocks fold at the end: "Notes on removed blocks (n)".
- The board's comment Alfy is retired. With the Document's gone too, the whole `/comments/[id]/alfy` route, `runAlfyCommentReply` and the resolve route go.

**History**
- A board's Alfy moment reads "Alfy changed 4 blocks", with Alfy's summary and today's detail line ("1 added, 1 changed, 1 moved, 1 removed"). No status and no "Review ›". **Undo this change** on each Alfy moment (when all its blocks are unchanged since; otherwise "These blocks changed since. Use Restore."). "Restore" becomes "Restore this version". The preview and Compare with now stay.

**Server changes, plainly**
1. Direction A: none. Done and moving on call today's review route; both Undos are ordinary saves of the board.
2. Notes: the same `PATCH`/`DELETE` note routes as the Document (R17).
3. Removed: the board's comment Alfy (`canvas-comments.ts`), the `/alfy` and resolve routes, `runAlfyCommentReply`.
4. Added (owner): the selection hint, an optional field on the chat request (send and stream) and one English prompt line in `chat-turn/` (R19).
5. Changed (owner): your undo steps survive a landing; in the browser only (R20).

### 2.13 Sign in, errors, About and Privacy (`mockups/public/`), decided on 2026-12-02
The owner added them when asked what the redesign left out: "Yes I would add ... the Error + public pages". They become one family with the drawn "AlfyAI is updating" page (2.9). The owner answered the page's four questions on 2 December; their words are quoted below.

**One family**
- No boxed card: the gold mark, a serif title (the page's own top title), one muted line, then the content, on the page ground, in a centred column, with Soft kit controls.
- One top bar on every public page (the mark and "AlfyAI", a link to About when signed out; "English | Magyar" at the right) and one foot (About · Privacy; underlined links, 44px tall on a phone). Each public page scrolls in its own full-height column (the app keeps the body's scroll locked for the chat), with safe-area padding for the notch and the home bar, a `<main>` on every page, and both themes. The frame is a kit piece (`public-page`, kit README 7.8).
- **Language (owner):** "No, English default is okay, local state can be remembered outside the account." English is the default before sign-in. The switch's choice is remembered on the device in a cookie the server reads, outside the account; the app's own language setting writes the same cookie, so a Hungarian reader whose session ends sees a Hungarian sign-in. No guess from the browser's language, except on the static fallback page, which has no server. The switch is a pair of links (`?lang=en`, `?lang=hu`): the server sets the cookie and keeps the rest of the address (`next`, `session`, `step`). The app refreshes the cookie from the account's language on every load, so existing Hungarian accounts get it without saving anything again.

**Sign in**
- Mark, serif "Sign in", "Welcome back.", Email, Password with a real 44px eye button in the tab order, "Remember me" (kit `check`), a full-width Soft "Sign in", and "Forgot your password? Ask your admin." under it (no reset flow exists; my call). Fields are 16px on a phone, so iOS does not zoom.
- Every message is a kit notice under the fields, with its own words in both languages: "Wrong email or password." (today it is English only), "Your session ended. Sign in again to pick up where you left off.", "Too many tries. Wait {n} seconds, then try again." (counting down from `Retry-After`), and "AlfyAI is restarting. Try again in a minute." instead of a proxy page's HTML.
- The code step: one large code field (kit `input--code`) that sends itself on the sixth digit and takes a pasted "123 456"; "Use a backup code instead" and "Back to sign in" as 44px text buttons; "That code didn't work. {n} tries left." The backup step the same way.
- **Back to where you were (owner: "Ideally, yes.").** A signed-out visit to an app address goes to sign-in with that address kept (`?next=`), and signing in returns there; so does the signed-out bar's "Sign in again". `next` is used only when it resolves to this site (`new URL(next, origin).origin` equals the site's own), which also turns away tricks such as `/\evil.com`.

**Errors**
- **Inside the app an error keeps the shell, and the sidebar keeps its state (owner):** "I'd say it would look better if the sidebar was closed, but if it was already open there's no point changing it's state." The error sits in the main column (the kit's `empty` state on the page) with the sidebar exactly as it was, and no composer (an error page has nothing to send). A mistyped address reaches it through a catch-all route in the app's group: on its own, SvelteKit draws an address that matches no route with the root layout only.
- Words, no codes on screen: "This page doesn't exist" / "It may have moved, or the address has a typo." · Go home; "Something went wrong" / "Reload the page. If it keeps happening, tell your admin." · Reload · Go home.
- An unknown chat or project says so instead of jumping Home without a word: "This chat doesn't exist" / "It may have been deleted." · Go home (my call).
- Signed out, an error uses the family frame; a signed-out visit to an unknown address still goes to sign-in, by design.
- The static fallback `src/error.html` (when SvelteKit itself fails) becomes one self-contained page in the family: the mark, "Something went wrong", Reload, English or Hungarian by the browser's language (my call).

**About**
- Its content and purpose stay: it is the public page Google's OAuth review reads, and `/about` stays public at that exact path. Restyled in the family: the top bar with "Sign in", the hero (serif title, one line, a Soft primary "Open AlfyAI", never black), the example chat drawn with the kit's chat pieces and named "Example conversation" for screen readers, the three uses, "Google access" with its two rows, the foot. Its words move into the i18n files (English and Hungarian, under the parity test).

**Privacy**
- **The section index, and a longer policy (owner):** "Sure, although we should then also revise, and make it much longer, filling in all of the blanks and expanding on other services for the index to make sense there design-wise."
- The page: the family's top bar and foot, a serif "Privacy policy" (the serif test's file list changes with it), "Last updated", the intro, the section index in scroll mode on desktop (a "current section" button and sheet on a phone), an anchor per section, and bullets drawn as real lists.
- The text: the revised, much longer policy names every service and kind of data the app really touches and fills every gap. The English draft is `privacy-policy-draft.md` in this folder (22 sections, with an evidence appendix and the owner's questions), waiting for the owner's review (section 6); once approved and its blanks filled, Claude writes its Hungarian, and both replace the policy in `src/lib/i18n/legal.ts`. `/privacy` stays public at that exact path, and the Google user data section keeps its Limited Use words.

**Server changes, plainly** (R21)
1. The language cookie: the root layout's server render reads it instead of resetting to English.
2. `?next=` on the way to sign-in, same-site paths only, and sign-in going there.
3. The sign-in error gets a code that the page turns into words.
4. The loaders show the not-found state for an unknown chat or project instead of redirecting Home, and a catch-all route in the app's group answers a mistyped address with that state.
5. A new static `src/error.html` (a file, no code).
6. The language mechanics: a root `+layout.server.ts`, the `?lang=` links handled on the server, the app refreshing the cookie from the account, and `<html lang>` set in the hooks.

### 2.14 Privacy: less of your data leaves AlfyAI (owner, 2026-12-02)
Writing the longer privacy policy (2.13) showed where the app sends or keeps more than people would expect. The owner: "Disconnecting an account should also revoke it at Google or Microsoft if possible. We should up the privacy, reduce data that goes out to cloud providers." On the draft's questions: "Just apply your recommendations straight away". So these are decided; "my call" marks Claude's recommendations, applied on that instruction. The evidence (file:line) is in `privacy-policy-draft.md`, Appendix A.

**Less goes to cloud models**
- **No email address in any model request.** Today every system prompt carries the person's display name and email (`normal-chat-context.ts` near lines 345-372). The display name stays (Alfy greets you by name); the email goes.
- **A provider either keeps no data or gets no personal context (my call).** The admin marks a provider "Keeps no data" when its API terms say it neither trains on nor keeps what it receives (beside the privacy link the model guide already shows). Memory, connected-account data (mail, files, calendar, contacts, tasks, photos, location) and Google user data go to a cloud model only when its provider is marked so. Otherwise that model answers without them, and the model guide and the chat say so once in plain words. The rule holds for every attempt of a turn, fallbacks included. Text from the Knowledge Base and projects is not gated; the policy says so. What the person types or attaches is theirs to send and is not held back.
- **Helper jobs run on AlfyAI's own models only (my call):** titles, summaries, memory, and the stored descriptions of pictures and videos. A cloud model that looked at a picture no longer writes its stored description.
- **Private processing is on by default and says where it runs (my call).** Today "Keep connected data on this device" is off by default and in fact runs on AlfyAI's server. It is renamed to say so ("Keep connected data on AlfyAI's own model") and turned on for every account; a person can still turn it off. The one-time warning about connected data and cloud models no longer appears for someone whose connected data stays with AlfyAI's own model.

**Leaving and forgetting**
- **Disconnecting revokes access where the provider allows it** (owner). Google's token is revoked at Google; a Nextcloud app password and an Immich key that AlfyAI created are deleted there; a GitHub token the person pasted is revoked through GitHub's credential revoke (GitHub then emails its owner; a custom GitHub server cannot be reached, so the confirm says where to delete it). Where no per-app revoke exists (Microsoft, Apple), the confirm says so and links to the place in that account where the person removes AlfyAI's access.
- **OwnTracks: only your own devices (my call).** Today anyone who connects sees every device on the shared recorder and can bind any of them. The admin assigns each person's OwnTracks user in their Users sheet; the picker shows only those devices, and a device binds to one account only.
- **What is deleted is gone (my call):** a removed memory keeps no text; Clear memory also removes the earlier memory system's reports; expired connection proposals are swept; deleting a chat (one by one, or by clearing the workspace) removes its title from the usage records; incognito chats leave no title in any cost record.
- **Error reports carry the account id only (my call):** no email or name, and no session replays.
- **The app's own words are true:** the Delete account dialog stops saying "Historical analytics remain"; "Download my data" includes your pictures and videos and the list of your connections (without their secrets).

**The owner's facts (filled on 2 December).** The owner: "AlfyAI is not incorporated in any form, it's just the name of the project, it's an independent project I decided to host online on our server, it's a 1 man team, just me." So the policy names no company: the one person who runs the project is the data controller (no name is published; the contact address stays), the server is in Hungary, the supervisory authority is NAIH, and the legal bases are the service, consent and security. The policy promises server logs for up to 30 days: setting the server's journald and web-server log rotation to match is an ops step for the owner, not Codex's. Facts nobody could confirm (other backups, disk encryption, the memory move, the Google verification scope) were left out rather than guessed.

**The policy describes 3.0 after these changes.** `privacy-policy-draft.md` (English) and `privacy-policy-draft.hu.md` (Hungarian) describe the app after H1-H6, with the owner's facts filled in (R22).

### 2.15 Home, the landing page (`mockups/home/`), decided on 2026-12-02
Home was not designed as a surface of its own, and a check of today's page against this package showed that several slices rewrite its files while nothing named its parts. The owner, after that check: "there is no reason for an "All chats" page to exist separately, my design decision here stands. I would actually even say that the chats row from the landing page can be removed. The chat cards could stay, getting upgraded with the new design UX and UI and direction. Not to mention the incognito button also needs to be incorporated."
- **Removed (owner):** the recent-chats row and its "All conversations ›" link. The sidebar's Recent list, which grows in place (2.1), is where chats are found; there is no All chats page.
- **The project cards stay, redesigned with the kit (owner; Claude reads "the chat cards" as Home's project cards):** at most three, each with the folder icon, the name, "{n} chats · active {when}", and Instructions · {n} files. Kit card pieces; two lines that never overflow on a phone (today the second line runs out of its card); hidden when there are no projects. On a phone they scroll sideways, as today.
- **Incognito is incorporated in the composer (owner; the shape is Claude's call):** on Home and in a new chat, before the first message, the composer's chip row shows an "Incognito" chip with the mask icon (quiet when off, accent when on: the composer page draws the on state), folding to its icon when space runs out (kit 6.11). It replaces the 40px mask at the top right on desktop; the phone header keeps its mask (2.1). Armed, everything else stays as today: the grey stage, the italic incognito greeting, the dashed field, one-way before the first message.
- **Kept, restyled with the kit only:** the greeting band (the serif greeting chosen per person, day, time and language, and the week's record: twelve small bars with a hover title each and "{count} messages this week", whose singular reads "1 message this week"); the composer and everything Home hosts today (the landing draft and its restore, the instruction and remember commands, photo marks, the guide's Try it, dropping files, the hand-off into a new chat with its "Starting conversation" moment); what is running (the line with its spinner, title, phase, progress and elapsed time, moved under the composer now that the chats row is gone: Claude's call, because it is not a chat list); the admin's tool-health strip as Home's last line, as a kit notice, with Memory's notice under it since 2026-12-27 (2.9); on a phone, the mark in the header's middle on Home.
- **The Home block is centered vertically in the main column (owner):** the greeting band, the composer, what is running, the cards and the admin notice sit as one block in the middle of the column, on desktop and on a phone; it eases back to the middle when a part appears or goes (none under reduced motion), and a block taller than the view starts at the top and scrolls (kit `home-stage`, README 7.5).
- **A new account** sees the greeting and the composer only, as today: no empty lists on Home.
- **The Feature Guide's Home entry** loses "Recent chats": "What's running, your projects and your week." / "Ami most fut, a projektjeid és a heted.", and its drawing drops the recent list and "All conversations".

## 3. Product facts and fixes that ride along

- **Signed out shows twice today.** The yellow "You have been signed out" row (`SessionExpiredNotice`) and an error toast with the same words appear together. The toast comes from `src/routes/(app)/+layout.svelte` (an `$effect` calls `showToast({ type: "error", message: $t("sessionExpired.alert") })` whenever `$sessionExpiry.alertCount` rises; lines 387-396 on 2026-12-01). The owner: "I'd like only the yellow bar to appear." Remove the toast; if a refused action needs a cue, the bar may pulse once.
- **Why the update notices get missed today** (all their classes are in the build; the cause is design plus placement): the notice's fill equals the page (`bg-surface-page`) with an 8% border and shadow, and its button is the old tinted outline (`app.css:723`); the update notices are fixed to the viewport outside `<main>` (`+layout.svelte:998,1000`; the signed-out row at line 958 sits in the normal flow above the whole shell), so "Updating" sits 150px left of the chat column with the sidebar open; "Update available" (bottom right) covers Send on desktop and phone; notices are `z-[140]` and toasts `z-[10100]`. The notice layer of 2.9 fixes all of it (measured on the 2026-12-01 build while the mockups were made).
- **Feature-note length:** `NOTE_BODY_GUIDE_LENGTH = 120` in `src/routes/(app)/settings/_components/campaigns/SlideEditor.svelte` only drives the "n / 120" counter (no maxlength, no server cap). Make it 200 and rewrite the hint `admin.campaigns.note.bodyHint` (EN and HU).

## 4. Edge cases: how every piece behaves under stress

The mockups show typical content at 1440 and 390. The owner asked what happens when content or space is not typical; these rules answer it, and every slice tests the ones it touches. The kit shows them live on its "Edge cases" page (`mockups/kit/gallery.html#edge-cases`: the sidebar at 240, 300 and 480px, the composer's chip row at 320 to 390px in English and Hungarian, a 20-item section index, three-line toasts, 999+ counts, long file names) and documents them in its README, section 6.11; the nav mockup has a "Sidebar width" switch on its side-nav topic.

**Space**
- **The sidebar is resizable** (240-480px today, drag or keys; `src/lib/stores/ui.ts`). The Knowledge Base | Guide pair keeps icon and label while each half is at least about 120px wide, and shows the labels without icons below that (a container query on the pair, never a wrap to two rows). Titles truncate with an ellipsis; counts and the "Show more" count never truncate. Collapsed (the rail), Knowledge Base and Guide are two icon buttons with their names as labels.
- **The main column narrows** with a wide sidebar, a docked side panel (the file panel is 620px), a small laptop (1280×720) or a tablet. Everything keys on the width of its own column, not on the device: the section index turns into its "current section" button below about 640px; the 880px content column shrinks with the space; tables become labelled rows below about 36rem; menus and the Meter card flip or shift to stay inside the viewport; the notice layer stays centred on the main column at any sidebar width.
- **The composer's chip row** (+, Attach, the model chip, Connections, the ring) stays ONE line at any width, including 320px phones and long Hungarian labels. When space runs out it gives up, in this order: Connections shows only its icon and count; Attach shows only its icon (the name stays as its accessible label); the model name truncates with an ellipsis, keeping the icon and the chevron, and below about 320px only the icon and the chevron remain. The + and the ring never hide. The attachment chips above the field take at most two rows on a phone, then scroll sideways; a file chip keeps the start of the name and its extension ("q3-board-summ….md"). The kit folds the row at fixed container widths (28, 22 and 20rem), tuned to today's English and Hungarian labels: re-tune them when a label changes length, or measure the row in script.
- **Phones:** with the keyboard up the field, the "Queued next" strip and Send stay in view (the visual viewport, not the layout viewport); sheets are at most about 90% of the visible height and scroll inside; sticky headers, sheets and the composer respect the safe areas (notch, home indicator); landscape (844×390) keeps every control reachable.
- **Zoom and large text:** at 200% browser zoom or with large system text, nothing is clipped and no control drops below 44px on touch; layouts reflow through the same column-width rules.

**Text**
- **Long names** (chats, projects, files, models, providers, people, emails) truncate with an ellipsis on one line wherever a row has one line: the sidebar, the phone header's two lines, the profile row, the account menu, the model chip, table cells. A title that wraps by design (a chat title in a list, a tile label) is clamped to two lines. The full name is always reachable (the open item, the sheet, or the accessible label).
- **Hungarian** runs about 20-40% longer and has long compound words: every label is checked at 360px in Hungarian; labels that may wrap use `hyphens: auto` with the page's `lang`, and `overflow-wrap: anywhere` as the last resort. A button never grows past its container.
- **Toasts and notices** with long text wrap to two or three lines; the icon, action and X stay centred on the block (rule 2.10). At most three toasts stack; the oldest goes first. Several system notices at once stack in the notice layer in order of importance (updating, then draining, then update available), and toasts step down under them.

**Numbers**
- Every number, date and amount goes through the reader's language: "$1,234.56" and "1 234,56 $", "131K" and "131 E", "14 Dec" and "dec. 14.".
- Large values are compact (131K, 1.2M); counts in the index and the sidebar are exact up to 999, then "999+".
- Zero and nothing are drawn, not left blank: a free (local) model's cost reads "Free"; a new person's Your activity shows the zero headline and an empty chart with one plain line ("No messages this month yet"); a period with no data says so.

**Volume and emptiness**
- Every list has its empty state (the kit's `empty`): no pinned chats hides the Pinned group; no projects leaves only "New project"; an empty Recent, Knowledge Base, Memory, Users list or search result each say what to do next.
- Many items: Recent grows 20 at a time (2.1); Connections switches to two columns from four accounts and then scrolls inside the viewport; long section indexes scroll inside their sticky column; the model guide scrolls inside its dialog with its header fixed.

**Behaviour**
- **Old links keep working:** today's Settings, Knowledge and admin URLs (tabs, `?tab=`, the section URLs added on 2026-12-01) redirect to the new section or pane.
- **History:** switch-mode panes (Administration, Knowledge Base) push a history entry, so Back steps between panes; scrolling Settings never writes history. The chosen analytics period stays for the visit: going back to Settings keeps it, and a new visit starts on "This month".
- **Send follow-up:** one follow-up at a time; it waits while you edit it; if it cannot be sent it behaves like any unsent message (2.3): offline, it waits and is sent once when the connection returns; any other failure puts it back in the field with a toast and Try again.
- **Thinking ON by default:** a model that cannot think shows the switch off and disabled, with one line saying why.
- **The chosen model is gone** (retired, provider off): the model chip shows it plainly and opens the guide to pick another.
- **Admin edge cases:** you can't remove yourself or the last admin (the control is disabled and says why); someone who loses admin rights mid-session lands back on Settings with a toast.
- **Delete project:** "Also delete its N chats" is unticked by default; Undo restores the project and its chats.
- **Room used at 100%** behaves like 92% (the notice and "Start a new chat"); if the summary for the new chat fails, the person stays in this chat and a toast says so.
- **Layers:** Escape closes only the top-most layer (a menu over a sheet over a dialog), and focus returns to whatever opened it. The signed-out bar sits above everything except the system notices.
- **Accessibility:** every chart and the meter have a text equivalent; the section index marks the current item; the + menu's two columns move with the arrow keys; system notices use `role="status"` (updates) or `role="alert"` (signed out); every new piece works with reduced motion and in the dark theme.

**The Document editor (2.11)**
- A long passage clamps to two lines in the quote chip and in the sent message. The model gets all of it, and it counts towards the message's length like typed text.
- A long summary ends in an ellipsis in the bar and shows whole in the change's popover and in History.
- The bar's count and "Notes (n)" read "999+" past 999. The phone bar stays one row at 360px in Hungarian.
- Many notes scroll with the text in the margin, and inside the sheet on a phone. A passage with two notes shows both.
- A change that lands in another tab: the stepper switches to that tab first, as today.
- Motion: the bar rises and sinks; the popover opens from its mark; marks fade when they clear; the work strip, the lock and the reply peek fade or rise in and out. Reduced motion keeps every state without the movement.

**The board (2.12)**
- Many changed blocks: the stepper walks them all and the count reads "999+" past 999. A block Alfy left alone wears a dashed warning ring (`board-ring--left`); a ghost sits under the blocks around it; a pin on a small block keeps its 44px hit area.
- The phone bar stays one row at 360px in Hungarian; the floating toolbar, the overview and zoom never cover the docked composer or the bar.
- Motion: rings and ghosts fade in and out, a moved block glides, an added one fades in, the popover opens from its block, pins fade in. Reduced motion keeps every state without the movement.

**Sign in, errors, About and Privacy (2.13)**
- A long email address, Hungarian labels at 360px, a 320px phone, landscape with the keyboard up (the field and the button stay in view), 200% zoom.
- A pasted code with a space or a dash; the throttle's countdown reaching zero gives the button back.
- Privacy's long sections: the index scrolls inside its sticky column, and a jump lands the section's title below the top bar.

**Motion: one feel everywhere**
The owner likes the mockups' feel and wants it on every new surface, with no piece that snaps where its siblings glide. The app and the kit already share the motion tokens (`--duration-micro` 100ms, `--duration-standard` 150ms, `--duration-emphasis` 250ms, `--duration-settle` 700ms, `--ease-out`, `--ease-emphasis`, `--ease-in`) and the reduced-motion rule (durations become near zero). The kit README's "Motion" section (6.12) is the table: one row per moving piece (what moves, which tokens, what reduced motion keeps), and the kit's own check asserts every row both ways. The kit does it in CSS (`@starting-style` and `transition-behavior: allow-discrete` on `[hidden]`, so closing animates too; Chromium 117+, Safari 17.4+, Firefox 129+); the app may use Svelte transitions instead, with the same tokens, as long as both directions run and reduced motion holds. In short:
- **Things that open and close** use one recipe per kind, both ways: menus and popovers (fade + a small scale from their anchor), sheets (slide up from the bottom, scrim fades), dialogs (fade + scale), the drawer (slide from the side), toasts (slide in, fade out), system notices (rise in), the section index's sheet (a sheet), the Meter card (a popover on desktop, a sheet on a phone). Closing is quicker than opening.
- **Things that change in place** ease instead of snapping: switches, segmented controls and the section index's current item (the soft fill moves), chips turning on or off, the ring's arc and the meter's parts when the value changes, the save bar appearing, "Show more" rows (fade in, without jumping the list), switch-mode panes (the new pane fades in and the old one leaves at once, so the column never jumps), the composer field growing with its text, the "Queued next" strip arriving and leaving, Send turning into Stop and back.
- **Hover and press** (desktop) use `--duration-micro`; nothing that matters appears only through motion.
- **Reduced motion:** the same states with no movement (instant, or a plain fade where a change would otherwise be missed). Scrolling to a section is instant then too.
- **Measuring:** an end-to-end check must never measure mid-animation (`waitForMotionToSettle`, `waitForStableBoundingBox` in `tests/e2e/helpers.ts`).

## 5. Rules to add to AGENTS.md

For `src/lib/components/AGENTS.md`, "Visual System And Layout Guardrails" (Codex words them to fit the file):
- **One source per piece.** Buttons, fields, segmented controls, chips, menus, dialogs and sheets, toasts, notices, list rows, tables, data pieces (stat, meter, chart, data table), the section index and the app chrome each have ONE owner (a class family in `src/app.css` and the component named in PLAN.md). A page or feature component arranges them (placement: margin, grid, order, flex sizing, position, display:none, documented parameters) and never restyles them (colour, size, radius, padding, type, border, shadow). A missing variant is added to the owner, never patched locally.
- **Soft controls.** Primary = solid clay; secondary = soft grey with no outline; destructive = solid red only as a dialog's confirm. Filled controls use the same clay and red with white text in light and dark.
- **Section index, not tab switchers.** A page with sections or panes uses the shared section index (scroll or switch mode); never a full-width two- or three-part tab switcher.
- **No browser dialogs.** Never `alert()`, `confirm()` or `prompt()`; use the app's dialog, sheet or toast.
- **Notices and toasts.** System notices live in the notice layer on the main column, above toasts and never over Send; the same message never shows as both a notice and a toast.
- **Charts.** One chart style (plain SVG on the shared data pieces) and the clay-led chart palette; status colours never encode data series.
- **Motion.** Every piece that opens, closes or changes state uses the shared motion recipe for its kind (SPEC section 4, "Motion") and the duration and easing tokens; a new piece without its transition is unfinished. Reduced motion keeps the states and drops the movement.
- **Edge cases.** A shared piece defines what it does with long text, Hungarian, a narrow column, many items and no items (SPEC section 4), and its tests cover them.
- **Every surface gets the kit.** A surface that is not redesigned keeps its layout and flow and uses the kit's pieces; its hover-only details stay, restyled with the kit, never removed (SPEC section 1, rule 8).

## 6. Open points
- **Knowledge Base, desktop:** with two items the index is a second narrow rail beside the 300px sidebar. The owner passed over the question; it is built as a rail. Alternative if it feels odd once built: a short index without groups (three items or fewer) collapses into the "current section" button on desktop too.
- **Project chat rows** still show a small time ("14:30", "Yesterday"); the owner hasn't said whether to drop them.
- **Search's zero-count chips** use the disabled look (not-allowed cursor); say if they should stay clickable and quiet.
- **The privacy policy's text** (2.13, 2.14): ready in English and Hungarian (`privacy-policy-draft.md`, `privacy-policy-draft.hu.md`), the owner's facts filled on 2 December. It lands after H1-H6, and after the owner sets the server's log retention to the 30 days it promises.
