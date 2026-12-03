REPORT: walker "files" — AlfyAI 3.0 UI refresh, commit 24a6ffd79106368cf857af4e4b840da5e08d1fbf (slot files, app port 5840)
Agent ID: a66203ca8e4f96269. Model: Sonnet 5.5 (claude-sonnet-5-5).
I did not write FINDINGS.md. The harness refused the write and the coordinator said to return the report in the final message. Nothing in the worktree was changed. Scripts and evidence are under ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/ (shots/ = app shots, mock/ = mockup shots, montage/ = side-by-side or cropped montages). Test data lives in the slot's own review DB. The campaigns I published were archived at the end of each run. Matrix runs used reduced motion except extra (b), which used normal motion. Languages: EN and HU. Themes: light and dark. Widths: 1440 and 390.

== VERDICTS ==
S11 Documents toolbar: PASS
S12 Document rows and selection: PASS (minor F3, F4, F5)
S18 File cards: PASS on seeded jobs (the live "ask the model for three files" step was not run, see Not verified). Minor F2, F6.
S19 File panel and viewer: FAIL. One major, F1: the File ⋯ options menu in the panel is unstyled. Everything else in S19 passes (Back, History clock, Compare with now, Restore, toast, Open current version, earlier versions kept, upload has no History, PDF floating zoom chip, broken file Try again and Download instead).
S20 Search: PASS (minor F9)
S21 Welcome and pictures: PASS (minor F7)
Extra (a) generated-file History after Knowledge reclassification: PASS
Extra (b) menu focus during panel motion, normal motion: PASS
Hungarian at 390: PARTIAL. One English-format leftover (F4) plus copy notes. Everything else read in HU.

== WHAT I CHECKED (evidence behind each verdict) ==
S11:
- 1440 toolbar: search 465x36, Filter 87x38, List/Table seg, Upload 100x38 with label.
- 390 toolbar: search 154x42, Filter 90x44, Upload icon-only 48x44.
- The first file row starts at y=302 of 844, which is 35.8% (rule: under 43%). PASS in EN and HU, light and dark.
- Search "revenue" gives 8 rows with a clear button; clearing restores 20 rows. The no-match state is "No matching documents / Try a different search or remove a filter" (HU "Nincs találat…").
- Filter is a 320x526 dialog popover at 1440 and a 390x540 bottom sheet at 390. It has Kind with counts, "Only items in a project", Sort (Newest, Oldest, Name A–Z/Z–A, Type A–Z/Z–A, Largest, Smallest) and Done. Badge 1, aria "Filter, 1 on", a removable chip. Done returns focus to the trigger. Clear filters works.
- Upload: the chooser accepts multiple files, and a real upload produced a row ("upload-probe-390.txt TXT 43 B").
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s11-toolbar-390.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s11-filter-open-390.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s11-filter-1440.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s11-search-390.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s11-results.json. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/files-documents-390-en-light.png.

S12:
- Time groups: "This week (26)", then month names, then "Month Year" for earlier years (HU: "Ezen a héten", "november", "2025. november"). The list pages 20 at a time ("Show more 42 left" … 62 rows). "Earlier this month" cannot occur on 3 Dec 2026, because the week began on 30 Nov.
- Select lives in each row's ⋯ menu (Open, Download, What Alfy read from it, Select, Delete). After Select, all 20 rows gain checkboxes. The action bar floats at the foot: 431x52 with a 16 px gap at 1440, 320x58 with a 12 px gap at 390, sticky while scrolling. It has Done selecting, "N selected", Select all (20) and Delete Selected. Done removes it.
- Table is desktop only, and phone has no toggle. Clicking Name, Type, Date or Size sets aria-sort and reorders; the Date default is descending.
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-1440-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-390-en.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s12-summary.txt, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s12-results.json.

S18:
- Three-file card: ONE card headed "3 files · 70.4 KB". Its rows are tile-icon rows: table icon for csv, file-text for pdf, image for png. Each row has an Open button (44 px high at 390) and a Download button (38x38 at 1440, 44x44 at 390). A one-file card renders the same way.
- In-progress card: "Generating files in the background. · 0:02", a Stop button and an orange progress bar. I produced it by arming a running attempt in the DB.
- Failed, retryable: "The document couldn't be turned into a file." plus Try again.
- Failed, final: "The document would run to too many pages. You can dismiss this and try again, or continue chatting." plus Dismiss.
- Stopped: "This request was cancelled…" plus Dismiss.
- Deleted: "The file has been deleted" plus Regenerate.
- All of these are localized in HU.
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s18-390-en-light-a.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s18-390-en-light-b.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s18-cards-1440.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s18-making-cards.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s18-summary.txt. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/mock-filecard-states-390-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/mock-filecard-states-1440-light.png.

S19:
- Header: Back, a History clock (only on generated-file families), Download, ONE ⋯ (File options), plus expand and close on desktop.
- History of 3 versions lists Version 3 "Now", then versions 2 and 1 each with "Compare with now" and "Restore".
- Compare with now (before any restore) shows a real two-column diff ("Changed 1 · Added 5 · Removed 4", HU "Módosult 1 · Hozzáadva 5 · Eltávolítva 4"). It offers "Restore this version" and "Back".
- Restore gives a success toast, "Restored version 1 as version 4. Nothing was lost." (HU "A(z) 1. változat visszaállítva 4. változatként. Minden korábbi változat megmaradt."). History then lists 4 versions: "Version 4 Now · Restored from version 1" with an "Open current version" button, and versions 3, 2, 1 each with Compare and Restore. A second restore gave 5 entries. The chat's earlier file cards and the Chat Artifacts rows stay.
- An upload (meeting-notes.md) has no History button. Its menu is Rename, Add to project, What Alfy read from it, Delete.
- PDF viewer: a floating bottom chip with Zoom out, "100%" (Reset zoom), Zoom in, Fit to width and a page field "‹ 1 of 3 ›". The chip buttons are 36 px on desktop and 44 px on phone. Zoom in goes to 125%. Pictures get the same chip with "Fit image".
- Broken pdf, png and docx show "Couldn't open this file." with Try again (a button) and Download instead (a link to /api/chat/files/<id>/download). HU: "Nem sikerült megnyitni a fájlt." with Újrapróbálom and Inkább letöltöm.
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s19-1440-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s19-390-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s19-390-hu-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s19c-pdf-1440-vs-mock.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s19c-viewer-390-vs-mock.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19-0-results.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19b-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19c-all.json.

S20:
- Control+K opens the palette at 1440: 640x663 at y=108, with the keyboard legend "↑↓ move, ↵ open, ⌘↵ open in a new tab, esc close". At 390 it is a sheet of 390x814 starting at y=30 with a grabber.
- Typing "revenue": "Top result" is a larger row (72 px, versus 56 px at 1440 and 57 px at 390 for the others) holding revenue-2026.csv. Scope chips: All 11, Chats 3, Documents 6, Pictures & videos 1, Apps 1. The chips are 32 px high on desktop and 44 px on phone.
- Every row shows who, when and where. The kind pill gives the who, for example "Uploaded" or "Generated". Then come "today" or "2 days ago" and the place: "Knowledge Base", "Made in “Q3 revenue planning”", a project name or "Chats". Chat hits show "You said · 9 days ago · Chats" plus a snippet.
- The scope chip filters to 6 rows, and Escape closes the palette. HU is fully localized (Legutóbbiak, Műveletek, Legjobb találat, További találatok, Feltöltött, Tábla, Kép, Alkalmazás, "2 napja", "Itt készült: „…”").
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s20-1440-query-mock-vs-app.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s20-390-mock-vs-app.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s20-results.json. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/search-palette-query-1440-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/search-palette-empty-390-light.png.

S21:
- Welcome deck: the first slide is the setup slide in all cells (EN/HU, 1440/390, light/dark). It has Language (HU UI: Angol/Magyar), Appearance and Conversation style. ArrowRight goes to slide 2, then slide 3 (Finish). ArrowLeft twice returns to the setup slide. At 390 the card fills the sheet (390x814) and the CTA is a full-width Next button.
- Release deck picture, "Enlarge picture", then the lightbox:
  - Fit is 78% at 1440 and 34% at 390. Zoom in goes 97%, then 122%. The percentage button jumps to 100% (Actual size).
  - Drag pans, clamped at the picture edge: −80/−50 at 1440, free −160/−100 at 390.
  - A plain wheel does nothing; Ctrl+wheel gives 150%; double-click returns to fit. That is by design for slides (`wheelRequiresModifier: isSlide`).
  - The controls are 44 px and are localized in HU.
- Picture from the chat (the Image panel's picture, same lightbox component):
  - Fit is 94% at 1440 and 29% at 390. A plain wheel zooms (141%) and Ctrl+wheel gives 211%.
  - After four zoom-ins (229% at 1440) a drag moved −200/−120. At 390 (72%) it moved −200/0, because the height already fits.
  - The "0" key resets to fit. Escape closes it and returns focus to the panel's Enlarge button.
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s21-1440-welcome-release.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s21-1440-lightbox.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s21-390-hu-welcome-release.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s21b-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s21c-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s21d-all.json. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/slides-slides-1440-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/slides-lightbox-1440-en-light.png.

Extra (a):
- I made two ≥2-version families and let Knowledge reclassify them. Reclassification is automatic (`archived_duplicate` marking on Knowledge page load). In both families the CURRENT version ended up archived.
- Opened from chat and from the Knowledge Base, History still lists every version.
- Compare with now and Restore work. Restore makes a new current version ("Restored from version N"), and the originals remain.
- The upload case stays single-version (no History button).
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19a-familyArchivedCurrent-0-results.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19b-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-0-1440-en-light-history.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-0-1440-en-light-restored.png.

Extra (b), real keyboard, normal motion:
- At 1440 the panel width animates from about 7 px to about 936 px over roughly 300 ms (running animations at press for delays up to 230 ms).
- I opened the menu with the keyboard (alternating Enter and Space) at 0, 40, 90, 150, 230 and 330 ms after the panel opened, for the Chat Artifacts row ⋯ ("Delete file"). I did the same at 0, 60, 150 and 300 ms for the viewer's File options ⋯.
- Cells run: 1440 EN, 1440 HU, 390 EN, 390 HU, several times each. That is 24 row-menu trials and 16 File-options trials, 40 in all. All passed.
- The menu landed fully on screen next to its trigger every time. The row popover was 320x103 at (1108,213), 8 px under the trigger, right edge held 12 px from the viewport edge. The File options popover was 236x50 at (1099,62), and 311x50 at (1024,62) in HU. On phone they are bottom sheets.
- The position was identical at 60, 400 and 1000 ms, with no drift. Focus was inside the menu on its first item at all three sample times.
- Escape closed only the menu, returned focus to the trigger, and left the panel open.
- At 390 the panel is a full-height sheet with no width animation (0 running animations at press).
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/b-1440-delay0-90.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/b-390-delay0.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/b2-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/b3-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/b4-en-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/b4-hu-all.json.

== FINDINGS ==
- [major] F1. The File ⋯ options menu in the file panel is unstyled (desktop popover and phone sheet, EN/HU, light/dark).
  Steps: open a chat that has a generated file, press Open on the file card (or a row in Chat Artifacts), then press ⋯ "File options" in the panel header (mouse, Enter or Space).
  Where: panel header menu. Cause: src/lib/components/artifacts/FilePanelMenu.svelte (about lines 107-126) uses the classes `menu-row`, `menu-row__icon` and `menu-row__label`. No stylesheet in src defines them (the kit's class is `menu-item`).
  Expected: a vertical menu with icon and label per row, padding, hover/focus fill, 44 px rows on phone, and the kit font, like the Documents row ⋯ menu.
  Observed: Rename, Add to project and Delete sit in one horizontal strip. Each icon is above its label, in the browser-default button font, with no padding or hover. The popover measures 236x50 (EN) or 311x50 (HU) at 1440; the phone sheet is 390x70 with the three items side by side. Keyboard behaviour is fine: focus goes to the first item and Escape returns to ⋯.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-0-1440-en-light-options-menu.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-1-390-en-light-options-menu.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-2-390-hu-light-options-menu.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-3-1440-hu-dark-options-menu.png. Crops: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/zoom-options-1440.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/zoom-options-sheet-390.png. Contrast (styled Documents row menu): ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s12-s12-1440-en-light-rowmenu.png. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/files-file-panel-1440-en-light.png. Measurements: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/b4-en-all.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/b4-hu-all.json.

- [minor] F2. Try again (and Regenerate) on a file card shows the stalled copy straight away.
  Steps: open "Quarterly sheet that failed" (a failed job older than 90 s) at 390 EN and press Try again.
  Observed: at 150 ms, 700 ms, 2.5 s and 6 s the card reads "Still working… or stalled. We'll know in a moment." in orange, with Stop and an orange bar, instead of a normal in-progress state.
  Cause (code): the retry re-queues the SAME job as a new attempt (`retryFileProductionJob`, `reopen` for Regenerate), so `created_at` is unchanged. The card computes staleness from it: FileProductionCard.svelte:191 `isStaleJob(item.createdAt, nowMs)`, threshold 90 s. The elapsed label at line 236 also counts from `createdAt` (code read; a fresh job showed 0:02, consistent).
  Expected: a retry starts a fresh in-progress state, and "stalled" appears only if the retried attempt itself goes quiet.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s18-retry-390.png. Normal in-progress state for comparison: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s18-making-cards.png.

- [minor] F3. HU at 390: the selection action bar wraps to two rows.
  Steps: HU, 390, Knowledge Base › Documents, row ⋯ › Kijelölés.
  Observed: "Összes kijelölése (20)" (181 px) pushes the Delete icon onto a second row, so the bar is 358x104. EN is a single row, 320x58. The bar covers noticeably more of the list.
  Expected: a single row as in EN (for example, shorten the label or drop it to an icon).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-hu-dock-wrap-390.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s12b-s12b-390-hu-light-select.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s12b-results.json.

- [minor] F4. Dates in the Documents list and Table ignore the app language.
  Steps: set the app to Hungarian (browser locale en-US), open Knowledge Base › Documents and read the row meta and the Table Date column.
  Observed: "Dec 3, 2026, 6:29 AM" in English format, while History in the same session shows "2026. dec. 3. 6:46". Per my earlier code read, `formatMediumDateTime` in src/lib/utils/time.ts uses the browser locale (`undefined`).
  Expected: Hungarian date format in HU.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/meta-390-hu.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-meta-390-en-hu.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-2-390-hu-light-history.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s12-s12-1440-hu-light-table.png.

- [minor] F5. Document row meta is clipped at 390 and says "when" twice.
  Steps: Knowledge Base › Documents at 390, search "revenue", read an artifact row.
  Observed: the full meta is "Document · Dec 3, 2026, 6:29 AM · Written by Alfy · 48 min ago" (scrollWidth 371 versus 240 visible). On a phone it ends as "Document · Dec 3, 2026, 6:29 AM · W…", so the who and the relative time are never visible. Built/Made by rows are cut the same way, in EN and HU. The mock reads "Document · changed by Alfy 4 h ago · in Q3 Revenue…", with relative time and project, and none of it hidden. Upload rows show only "TXT · 43 B · Dec 3, 2026, 6:3…" (cut mid-time) with no project.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-meta-390-en-hu.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-390-en.png. Mock: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/files-documents-390-en-light.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/files-documents-1440-en-light.png.

- [minor] F6. Small touch targets on the phone.
  Steps: 390, open a chat with a failed, stopped or deleted file card; then open any generated file in the panel.
  Observed: Try again 76x32, Dismiss 68x32 and Regenerate 89x32 (same height as on desktop). In the same card Open is 44 px high and Download 44x44. In the file panel header, Back is 63x28 (HU 72x28) while History, Download, ⋯ and Close are 44x44.
  Expected: 44 px targets on touch, like the rest of the redesign.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s18-summary.txt, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s18-s18-390-en-light-failedRetryable-card.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s19-1-390-en-light-panel-open.png, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19-1-results.json.

- [minor] F7. Closing a release-deck picture drops focus to <body>.
  Steps: open a release deck whose slide has a picture, press Enlarge picture, then Escape (or Close).
  Observed: the lightbox closes but document.activeElement is BODY while the campaign dialog is still open. This happened in 3 of 3 cells (EN 1440, EN 390, HU 390). The lightbox from the chat's Image panel correctly returns focus to its Enlarge button.
  Expected: focus returns to the card's "Enlarge picture" button, as the lightbox header comment promises.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s21c-all.json (`afterEscFocus` vs `chatAfterEscFocus`), ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s21c-0-1440-en-light-releasePic-fit.png.

- [minor] F9. Search, before typing: scope chips are disabled when their kind is absent from the Recent rows.
  Steps: open Search with nothing typed (390 or 1440).
  Observed: "Pictures & videos" and "Apps" are disabled/grey, because none of the 6 Recent rows is a picture or app, although the library has both. They become enabled only after typing. The mock's before-typing state shows every chip enabled. The mock itself raises zero-count chips as an open owner question.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s20-results.json (`empty.chips[].disabled`), ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s20-390-mock-vs-app.png (panels 1-2), ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/s20-390-en-light-open.png.

- [note] N1. The Documents pane has no "Documents" heading or lede ("Files you uploaded and files Alfy made."), which the mockup shows at 1440 and 390. The text is not in src. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/mock/files-documents-390-en-light.png versus ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/shots/meta-390-en.png.
- [note] N2. In Select mode at 390 the checkbox is vertically centred on the whole row, so on rows with a status line (Queued/Failed text plus Cancel/Retry) it sits beside the status, not the title. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s12-390-en.png.
- [note] N3. HU copy. The restore toast and History use the generic "a(z)" ("A(z) 3. változat visszaállítva 5. változatként", "Visszaállítva a(z) 1. változatból"). The same retry action reads "Próbáld újra" on the file card and "Újrapróbálom" in the viewer (EN says "Try again" in both). Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s19-2-results.json, ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/zoom-hu-tryagain.png.
- [note] N4. The Table "Type" sort orders by kind, then date, not alphabetically by the shown label. Ascending: app, canvas, document, generated…; descending starts with the uploads' extension labels (jpg, png, txt, docx) in date order. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/s12-results.json (`sortChecks`).
- [note] N5. At 1440 the campaign card height follows the slide (setup slide 418 px, text-only 210 px, picture slide 654 px), so the card re-centres and Back/Next jump when stepping. At 390 the sheet stays 814 px. Back is shown on slide 1. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s21-1440-welcome-release.png.
- [note] N6. On the setup slide the language buttons read "English / Hungarian" (HU UI: "Angol / Magyar"); the mock shows "English / Magyar". Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s21-390-hu-welcome-release.png.
- [note] N7. Search row wording differs from the mock. The mock uses "File · uploaded 3 days ago · Q3 Revenue Program" and "Canvas · edited 2 days ago · made in …"; the app uses a kind pill plus "today · Knowledge Base" / "Made in “…”". The top result is grey in the app and accent-tinted in the mock at 1440. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s20-1440-query-mock-vs-app.png.
- [note] N8. The viewer's panel header shows "File · AI" for generated files. The mock's upload header shows "PDF · 96 KB · uploaded 30 Nov · in 1 project". Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/files/montage/s19c-viewer-390-vs-mock.png.

Counts by severity: blocker 0, major 1 (F1), minor 7 (F2, F3, F4, F5, F6, F7, F9), note 8 (N1 to N8).

== NOT VERIFIED ==
- A live "ask for three files" chat turn. The harness has no file-making model, so S18 cards were checked on seeded jobs, and the in-progress card by arming a running attempt.
- An uploaded PDF opened from Knowledge. Its Open button is disabled because extraction is unavailable in the review environment, so the zoom chip and the broken-file state were checked on chat-generated PDFs, pictures and docx.
- Search "Memory" scope and rows (the mock has them; this build showed no Memory chip, probably because memory is not configured in the review environment). Also the Slides and Video kinds in Search.
- Touch gestures: swipe-down at fit to dismiss the slide lightbox on phone, and pinch zoom in the lightbox and the PDF viewer.
- The inline picture card in the message list (`image-card-enlarge`). I used the Image panel's lightbox, which is the same ImageLightbox component.
- Welcome setup controls changing the user's language or theme, other slide layouts and Skip.
- "Earlier this month" group header (it cannot appear on 3 Dec 2026).
- Reduced-motion behaviour of extra (b). Every other check ran with reduced motion; (b) ran with normal motion.
- WebKit and Firefox (Chromium headless only). Hungarian was proof-read by me only; I searched for English leftovers but had no native review.

== DIFFERENCES THAT ARE FINE ==
- Slide lightbox: a plain wheel does not zoom (Ctrl/Cmd needed), and actual size is capped at 4×. This is deliberate in code for slides. Chat pictures zoom with a plain wheel.
- Slide and chat lightboxes have different chrome (slides: − 78% + Fit × chip with 44 px buttons; chat picture: Close at top-left with 36 px buttons on desktop). Both work, and the dragged picture stays clamped at its edge.
- Zero-count scope chips are disabled while typing (the mock lists this as its own open question).
- The Table view and its sort headings are desktop only (no toggle on phone).
- The welcome/release card header shows the campaign's name (admin-authored) where the mock says "Welcome".
- The PDF page field reads "‹ 1 of 3 ›" (editable input) where the mock shows "3 / 12".
- The broken-file state is a centred message with two buttons rather than the mock's boxed card.
- Select is in the row ⋯ menu, with no toolbar "Select" button (the mock has none either).
- First Search result at 1440 is highlighted grey; on phone the sheet starts 30 px below the top (mock about 38 px).
- Search palette keyboard legend adds "⌘↵ open in a new tab" (mock omits it).
