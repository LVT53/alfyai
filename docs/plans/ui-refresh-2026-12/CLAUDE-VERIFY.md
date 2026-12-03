# Claude's independent verification of AlfyAI 3.0

- **Tested commit:** `24a6ffd79106368cf857af4e4b840da5e08d1fbf` ("Reposition artifact popovers when their panel enters"). This is the commit CLAUDE-HANDOFF.md names. The tip of `codex/ui-refresh` (`7b76e74b7`) only adds the hand-off documents on top of it.
- **Setup:**
  - a separate detached worktree (`~/.claude/worktrees/alfyai-verify-3-0`, clean after the run);
  - `npm ci`, Node 22.23.5;
  - Playwright 1.59.1 with the installed Chromium (`PLAYWRIGHT_SKIP_BROWSER_GC=1`, no `playwright install`).
- **Local only:** production builds served on 127.0.0.1, the repo's fake model provider, disposable seeded accounts, no network, nothing pushed.
- **When:** 2026-12-03, 06:11 to 07:40 GMT (07:11 to 08:40 CET).
- **Verdict: not ready to ship yet.**
  - No blockers.
  - 28 distinct majors:
    - 17 reach every person at 1440 or 390 px;
    - 2 appear only at 320 px;
    - 9 are on admin-only pages.
  - Every flow the 54 checks name works. The failures are in how things look, read and take focus.
  - Most failures come from a few shared pieces, so one Codex fix pass should clear them (section 7).
  - My release gate failed one end-to-end test, and the cause is a real defect (V8).
- **Checks:** 34 pass, 19 partly pass, 1 fails (Z2).
- **Minors and notes:** the eight walkers also logged about 70 minors and 60 notes. Their reports in `verify-2026-12-03/` give steps and evidence for each.

## 1. Release gate

`scripts/gates.sh release /private/tmp/alfyai-claude-verify-24a6ffd79 --port 5600` exited 1 after 15m26s. Codex's run of the same commit is beside it.

| Step | Claude (06:11 GMT) | Codex (05:51 GMT) |
| --- | --- | --- |
| check | 0 errors, 0 warnings in 10,762 files | same |
| biome | 5 infos | same |
| migrations | ok | ok |
| python | 38 tests ok | same |
| vitest | 30,508 passed, 10 skipped (files: 1,599 passed, 5 skipped) | same |
| build | ok, unused CSS 0, aria 0 | same |
| chunks | ok (editor closure 67.0 kB gzip) | same |
| fallow 3.33.1 | 1 finding (the known cycle), 0 new, 0 gone | same |
| playwright | **1,811 passed, 77 skipped, 1 failed**, 0 flaky, 5 workers | 1,812 passed, 77 skipped, 0 failed |

The failing test is `home-compact.spec.ts:273` ("Home › glides when the board collapses and skips the glide with reduced motion"). It is flaky, not load noise: run alone on an idle server it failed 1 time in 10. Its cause is V8, a real defect in the production build. It is the only difference from Codex's run.

The logs are durable in `GATE/` (see below): `summary.txt`, and `playwright.log` (lines 1106 and 1930 to 1955).

## 2. Findings, most severe first

Each finding has an ID (V1 to V28) for the fix pass. "Where" lists the cells (width, language, theme) that show it.

Evidence paths use two shorthands:
- `EV/` is `~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/`, a durable copy of `/private/tmp/alfyai-claude-verify-visual/`.
- `GATE/` is `~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/gate/run-oSHp9w/`.

The walker report named in each finding has the full detail; the reports are in `verify-2026-12-03/` beside this file. Claude re-checked every major (`verify-2026-12-03/claude-LEDGER.md`); `EV/claude/recheck/` holds the crops.

Any disposable account will do for the steps. The review servers used the README's seeded admin (`admin@local`), a member, and the fake provider registered as "Review Model". The tools are in `EV/tools/`; `review-server.sh <port> <dir> fresh` starts one.

| ID | Finding | Who sees it | Check |
| --- | --- | --- | --- |
| V1 | Primary and solid red buttons lose their fill on hover | everyone, app-wide | K1 |
| V2 | The cloud-consent dialog is unreadable on a phone | members with connections | H3 |
| V3 | Destructive confirmations open with the destructive button focused | everyone | K5 |
| V4 | With reduced motion, the composer never shrinks | everyone with Reduce motion on | S15 |
| V5 | Phone History confirm: Restore has no fill | everyone, phone | D4 |
| V6 | Phone History preview: Restore wraps to 3 or 4 lines (Document and Board) | everyone, phone | D4, B4 |
| V7 | The collapsed sidebar rail never shows names | everyone, desktop | S1 |
| V8 | The Home block jumps instead of gliding; its gate test is flaky | everyone | S22, Z2 |
| V9 | "Answers without your memory" note appears only after a reload | everyone using cloud models | H2 |
| V10 | Document change popover shows the whole old paragraph and floats over the text on a phone | everyone | D3 |
| V11 | Board on a phone: floating controls hide new marks and the ghost | everyone, phone | B2 |
| V12 | Board with the keyboard up and about 364 px visible: controls go under the composer | everyone, small phones | extra check |
| V13 | Phone model guide cuts each model's note to one line | everyone, phone | S13 |
| V14 | Phone "Queued next": Delete and Edit break inside the word | everyone, phone | S16 |
| V15 | Tables at 390 draw a header grid above the row cards | members (Your activity) and admin | S7, S10 |
| V16 | Project Delete confirm is a pale tint, not solid red | everyone | K5 |
| V17 | The file panel's ⋯ menu is unstyled | everyone | S19 |
| V18 | Board changes-bar title is cut | 320 px only | B2 |
| V19 | Board bar overlaps the chat card; HU Show cannot be tapped | 320 × 700 only | B2 |
| V20 | Home's tool-health notice breaks words at 390 | admin | S22 |
| V21 | The title-helper refusal never says why | admin | H1 |
| V22 | Campaigns editor is crushed into four columns at 1440 | admin | S9 |
| V23 | Usage by model cuts model names to four letters at 1440 | admin | S10 |
| V24 | Analytics filters, checkboxes and searches are not kit controls | admin | S10 |
| V25 | Administration › Skills: "Edit" breaks inside the word | admin | S8 |
| V26 | Advanced and Diagnostics keep the old markup | admin | S8 |
| V27 | Hungarian search placeholders are cut | admin | S8 |
| V28 | Tab strips cut tab names; inactive tabs have no hover | admin | S8 |

### V1. Primary and solid red buttons lose their fill on hover (app-wide)

- **Steps:**
  1. Sign in at 1440.
  2. Open Knowledge Base.
  3. Hover Upload.

  Another way in: Administration › change any value › hover Save in the save bar.
- **Where:** every `.btn-primary`, `.dialog-btn--positive` and solid destructive button; 1440 and 390; EN and HU.
  - Light theme: white label on the page colour, nearly invisible.
  - Dark theme: a flat white label with no button.
  - On touch screens, a button that appears under the finger after a tap keeps the hover look (V5).
- **Expected:** the kit's hover is a slightly deeper clay. The mockup's `kit.css:1120` mixes `var(--text-primary)`, and `app.css` already defines `--accent-fill-hover`.
- **Actual:**

  | State | Light | Dark |
  | --- | --- | --- |
  | Rest | rgb(174,86,48) | rgb(184,90,51) |
  | Hover | rgba(0,0,0,0) | rgba(0,0,0,0) |

  The text stays white in both themes.
- **Cause:**
  - `src/lib/styles/kit/20-buttons.css:73-79` and `:103-109` use `color-mix(in srgb, var(--accent-fill) 86%, var(--control-shade))`.
  - `--control-shade` is defined nowhere in `src`, so the declaration is invalid at computed-value time and the background falls back to transparent.
  - Introduced in `d755f3ab7`.
- **Evidence:**
  - `EV/claude/hover-primary.mjs` (re-run against any review server);
  - `EV/privacy/m-hover-save-1440-en.png`, `EV/privacy/m-h1-bar-right.png`.
- **Walker:** privacy X-1. The walker reported light only; Claude measured dark too.

### V2. Phone: the one-time "Share connected data with a cloud model?" dialog is unreadable

- **Steps:**
  1. As admin, mark the test cloud provider "Keeps no data".
  2. Sign in as a member with a (stub) calendar connected and Connections › "Keep connected data on AlfyAI's own model" saved off.
  3. At 390, pick the cloud chat model.
  4. Send "What is on my calendar today?".
- **Where:** 390; EN and HU; light and dark. At 1440 it reads, but Cancel sits on a row of its own (minor H3-2).
- **Expected:** the kit's phone sheet: readable, full-width actions about 44 px tall.
- **Actual:**
  - "Use private processing" is 71 × 133 px; "Send to Cloud Test Chat" is 71 × 114 px.
  - Labels break letter by letter over 7 or 8 lines: "Use / pri- / vat / e / pro- / ces / sing", HU "Pri- / vát / fel- / dol- / go- / zás".
  - Cancel takes half the footer.
- **Cause:** three rules combine (the kit has no three-action dialog):
  - the phone-sheet rule in `src/lib/styles/kit/50-dialogs.css` gives every footer button `flex: 1 1 0`;
  - `.dialog-footer button` has `overflow-wrap: anywhere` and `hyphens: auto`;
  - `src/lib/components/chat/CloudConnectorWarningModal.svelte` adds `.cloud-actions-right { flex: 1 1 0 }` below 640 px.
- **Why it ranks high:** it is the only consent step before personal data goes to a cloud model.
- **Evidence:**
  - `EV/privacy/m-h3-dialog-390.png` (all four cells);
  - `EV/privacy/m-h3-dialog-vs-kit-sheet-390.png`;
  - `EV/privacy/h3-dialog.json` (button boxes);
  - crop: `EV/claude/recheck/privacy-h3-dialog-390.png`.
- **Walker:** privacy H3-1.

### V3. Destructive confirmations open with the destructive button focused

- **Steps:**
  1. Open Knowledge Base at 1440.
  2. Open a document's ⋯ › Delete.
  3. The focused button is Delete, so Enter deletes.
- **Where:** all cells. Measured at 1440 EN light and dark, and 390 HU light.
- **Expected:** K5 and the kit's danger dialog open on Cancel. The chat Delete dialog does.
- **Cause:** `src/lib/components/ui/ConfirmDialog.svelte` defaults `initialFocus = "confirm"`. These destructive uses pass no `initialFocus="cancel"`:
  - `src/routes/(app)/knowledge/+page.svelte:1135` (Delete document) and `:1154` (bulk);
  - `src/lib/components/sidebar/ConversationList.svelte:1671` (dropping a chat on the bin);
  - `src/lib/components/layout/Sidebar.svelte:614` (Log out);
  - `src/lib/components/artifacts/document/Tabs.svelte:347`;
  - in `src/routes/(app)/settings/_components/`:
    - `SettingsAdminRoutingRegions.svelte:455`
    - `ModelList.svelte:278`
    - `SettingsAdminCampaignsPane.svelte:1414`
    - `SettingsAdminSystemPane.svelte:1219`

  `sidebar/ConversationItem.svelte:590` and `layout/Header.svelte:283` do pass it.
- **Evidence:**
  - `EV/kit/shots/kbdelete-document-delete-dialog-1440-en-light.png`;
  - `EV/kit/data/kbdelete-en-light-1440.jsonl` (the active element).
- **Walker:** kit F2. The other sites come from Claude's static scan; not every one was opened.

### V4. With reduced motion, the composer never shrinks after text is deleted

- **Steps:**
  1. Turn on the system's Reduce motion, or emulate `prefers-reduced-motion: reduce`.
  2. Open a chat.
  3. Type about 12 lines.
  4. Select all and delete.
- **Where:** all 8 cells. Home, chats and projects share the component; the document and board walkers met it too.
- **Expected:** PLAN S15, "a slim soft field that grows with the text". With normal motion it returns to 40 px.
- **Actual:** the field stays 212 px tall at 1440 and 140 px at 390, even after one more keystroke.
- **Cause:**
  - The global reduced-motion rule leaves a near-zero (not zero) transition on the textarea.
  - `adjustHeight()` in `src/lib/components/chat/MessageInput.svelte` sets the minimum height, then reads `scrollHeight` while the box is still tall, so it never measures smaller.
- **Evidence:**

  | Script | Reduced motion | Normal motion |
  | --- | --- | --- |
  | `EV/claude/shrink.mjs` | 40 → 212 → 212 | 40 → 212 → 40 |

  Also `EV/chat/dumps/s15-shrink-results.json` and `EV/chat/dumps/s15-shrink-results-no-preference.json`.
- **Walker:** chat S15.

### V5. Phone History: the confirm's "Restore this version" has no fill

- **Steps:**
  1. At 390, open a Document with two Alfy changes and your own edit.
  2. Open History (the version pill).
  3. Tap the older "Alfy changed 1 part" row.
  4. Tap "Restore this version".
- **Where:** 390; EN and HU.
  - Light: white label on pale pink, nearly invisible.
  - Dark: a flat text link.
  - At 1440 the button is solid.
- **Expected:** the mockup's restore confirm: Cancel plus a solid accent Restore.
- **Actual:** computed background rgba(0,0,0,0), white text, 153 × 44 px.
- **Cause:** almost certainly V1.
  - The confirm's Restore appears under the finger that tapped, so it starts in `:hover`.
  - It is a plain `btn-primary` (`src/lib/components/artifacts/history/HistoryMode.svelte:1255`).
  - Re-check after the V1 fix.
- **Evidence:**
  - `EV/document/montage/d4-restore-confirm-390-2x2.png`;
  - crop: `EV/claude/recheck/doc-d4-confirm-390.png`.
- **Walker:** document D4-1.

### V6. Phone History preview: "Restore this version" wraps to 3 or 4 lines (Document and Board)

- **Steps:**
  - Document: follow V5 steps 1 to 3, then look at the preview's bottom bar.
  - Board: make two Alfy changes, open History, tap the older row.
- **Where:** 390 and 320; light and dark.
  - EN: 3 lines.
  - HU: 4 hyphenated lines ("E válto- / zat / vissza- / állítása"), breaking mid-word at 320.
- **Expected:** one line or whole words. SPEC 2.11 and 2.12 lengthened the label, but the bar was not changed to fit it.
- **Cause:** the footer of the shared `src/lib/components/artifacts/history/HistoryMode.svelte` squeezes the button (about 104 px) between the previous and next arrows.
- **Evidence:**
  - `EV/document/montage/d4-preview-390-hu.png`;
  - `EV/document/montage/d4-preview-bar-390.png`;
  - `EV/board/montages/b4-04-older-selected-390-2x2.png`.
- **Walkers:** document D4-2, board M4 (one defect, two surfaces).

### V7. The collapsed sidebar rail never shows names

- **Steps:**
  1. At 1440, collapse the sidebar with the chevron.
  2. Hover New chat for over a second, or Tab to Guide.
- **Where:** 1440, all four cells (the CSS does not depend on language or theme). A new browser starts collapsed, so a first visit sees an unlabelled rail.
- **Expected:** the nav mockup ("The collapsed desktop rail keeps the order of the open sidebar, with tooltips") and PLAN S1.
- **Actual:**
  - All six `.sb-rail-tip` stay `display: none` (0 × 0) on hover and on keyboard focus, although their opacity becomes 1.
  - Knowledge Base and Guide also lose their `title` while collapsed, so a mouse user gets no name at all.
- **Cause:**
  - `src/lib/styles/kit/40-menus.css:12` sets `.tooltip-bubble { display: none }`.
  - The rail rule in `src/lib/styles/kit/90-chrome.css:246` sets only visibility and opacity.
  - `src/lib/components/layout/Sidebar.svelte:450` never adds `tooltip--open`.
- **Evidence:**
  - `EV/claude/rail-tip.mjs`;
  - `EV/shell/shots/s1-rail-tooltip-1440-en-light.png`;
  - `EV/shell/notes/probe-rail.json`.
- **Walker:** shell S1.

### V8. The Home block jumps instead of gliding (production build); its gate test is flaky

- **Steps:**
  1. At 1440, with motion allowed, open Home.
  2. Press the Incognito chip; the block jumps.
  3. Press it again; it jumps back.
- **Where:** every width (390 runs the same code), every language and theme.
- **Expected:** SPEC 2.15: the block "eases back to the middle when a part appears or goes". That glide lasts 250 ms, with none under reduced motion.
- **Actual:** every glide is created with `effect.getTiming().duration === 0.25`, meaning 0.25 ms. 14 of 14 toggles jumped.
- **Cause:**
  - `glideHomeColumn` in `src/lib/components/home/HomeSurface.svelte:569-580` sets `duration: Number.parseFloat(style.getPropertyValue("--duration-emphasis"))`, which assumes milliseconds.
  - The production CSS minifier rewrites `--duration-emphasis: 250ms` (`src/app.css:287`) as `.25s`.
  - It is the only script in `src` that reads a duration token.
- **Gate:**
  - `tests/e2e/home-compact.spec.ts:273` only checks that a translate animation exists two frames after the click. It passes when it happens to catch the 0.25 ms animation.
  - It failed in my release gate, and 1 time in 10 when run alone with:
    ```bash
    E2E_PORT=5700 E2E_WORKERS=1 npx playwright test tests/e2e/home-compact.spec.ts:273 --repeat-each=10 --workers=1
    ```
- **Evidence:**
  - `EV/claude/glide-duration.mjs`;
  - `EV/shell/notes/probe-glide3.json` (per-frame positions, the token ".25s");
  - `GATE/playwright.log`.
- **Walkers:** shell S22; Claude F1.

### V9. "This model answers without your memory or connected accounts" appears only after a reload

- **Steps:**
  1. Sign in as a member with seeded Memory.
  2. Pick the unmarked cloud chat model.
  3. Send "What do you remember about me?".
  4. Wait 8 s after the reply ends.
  5. Reload.
- **Where:** all 8 cells.
- **Expected:** the note beside the reply as it arrives (OWNER-REVIEW H2, PLAN H2).
- **Actual:** the note is missing while the reply streams and for 8 s after. It shows after a reload.
- **Cause:**
  - The server stores `personalDataWithheld: true`.
  - `src/lib/components/chat/MessageBubble.svelte` (about line 1438) draws the note from `message.personalDataWithheld` or a `personal_data_withheld` activity.
  - The live message carries neither.
- **Evidence:**
  - `EV/privacy/m-h2-note-live-vs-reload-1440.png` (live on the left, reloaded on the right);
  - `EV/privacy/m-h2-note-live-vs-reload-390-hu.png`.
- **Walker:** privacy H2-1.

### V10. Document: a change's popover shows the whole old paragraph and floats over the text on a phone

- **Steps:**
  1. Open a Document with an Alfy landing of three parts: the intro shortened and two typos fixed.
  2. Tap the first mark.
- **Where:** all cells, including HU ("Előtte"). Worst at 390, where a popover about 265 × 320 px covers the text and half the changes bar.
- **Expected:**
  - SPEC 2.11: "Before: “{old words}”".
  - Mockup topic landing, "Tap a change": a small popover at 1440, or a bottom sheet with a handle at 390.
  - It shows only the replaced words (for the typo, "limitted") and a solid accent "Undo this change".
- **Actual:**
  - It shows the whole previous block, about 70 struck words; a one-word typo fix is buried inside it.
  - "Undo this change" is a grey secondary button.
- **Cause:** `src/lib/components/artifacts/document/ChangePopover.svelte` builds `previous` from the whole previous block.
- **Evidence:**
  - `EV/document/montage/d3-popover-390-en-light.png`;
  - `EV/document/montage/d3-popover-1440-en-light.png`;
  - mockup: `EV/document/mock/mk-landing-1-tap-390-light.png`;
  - crop: `EV/claude/recheck/doc-d3-popover-390.png`.
- **Walker:** document D3-1.

### V11. Board on a phone: the Zoom chip and toolbar hide new marks and the ghost right after a landing

- **Steps:**
  1. Open a board with the Saturday fixture at 390 and press Fit.
  2. Ask Alfy for the five-change tidy.
  3. When the bar says "5 blocks changed", look at the lower board.
- **Where:**

  | Cell | What is covered |
  | --- | --- |
  | 390 HU dark | the ghost is under Zoom and Insert; the new note is under the toolbar, which wraps to two rows in Hungarian |
  | 390 EN light | the new note is under the Zoom chip |
  | 320 HU | the same as 390 HU |
  | 1440 | nothing |

  The stepper pans to each mark, so only the first view is wrong.
- **Expected:** the mockup's landing phone frames, with marks and the ghost visible above a one-row bar. B2 also asks to check "the ghost for the removed one".
- **Evidence:**
  - `EV/board/montages/b2tidy5-phone-390en-390hu-320hu.png`;
  - `EV/board/crops/b2-ghost-hu-vs-en-390-dark.png`;
  - `EV/board/logs/b2tidy5-390-hu-dark.jsonl`;
  - crop: `EV/claude/recheck/board-m1-hidden-marks.png`.
- **Walker:** board M1.

### V12. Board with the keyboard up and about 364 px visible: the controls go under the composer

- **Steps:**
  1. Open a board with the six-note fixture on a phone, in Hungarian.
  2. Tap Note 6 and press the pencil.
  3. With the keyboard up, try Zoom, the toolbar and the selection trigger. The keyboard was modelled as 320 × 700 minus 336 px, or 390 × 844 minus 480 px.
- **Where:** 364 px visible at 320 or 390 wide; HU light and dark, EN light. 508 px visible passes every check. Small phones with a keyboard (320 × 568, 375 × 667) leave about 310 to 370 px, so this case is realistic.
- **Expected:** Codex's VISUAL-REVIEW claim: "toolbar, pill or 44 px trigger, Zoom, Ask Alfy and Note stay reachable".
- **Actual:**
  - The toolbar is off screen: its rows span y 334 to 434, and the visible area ends at 364.
  - The composer covers Zoom.
  - The trigger's centre is under the composer; only its top edge responds.
- **Evidence:**
  - `EV/board/montages/kb-visible-height-pass390x508-pass320x508-fail320x364-fail390x364.png`;
  - `EV/board/logs/kb-android-note-6-320-hu-dark-k336.jsonl`;
  - `EV/board/logs/kb-android-note-6-390-hu-dark-k480.jsonl`;
  - crop: `EV/claude/recheck/board-m5-keyboard.png`.
- **Walker:** board M5. This is the hand-off's keyboard check (section 4).

### V13. Phone model guide: each model's note is cut to one line

- **Steps:** at 390, open Home, tap the model chip, and read a model's row.
- **Where:** 390; EN and HU; light and dark. 1440 shows the whole note.
- **Expected:** the approved phone sheet wraps the note to two lines.
- **Actual:** "Everyday questions, writing and Hungarian. Y…".
- **Cause:** `.model-note` in `src/lib/components/chat/ModelSelectionGuideModal.svelte:140-144` is `white-space: nowrap; text-overflow: ellipsis` at every width.
- **Evidence:** `EV/chat/montage/s13-guide-390-vs-mock.png`.
- **Walker:** chat S13.

### V14. Phone "Queued next": Delete and Edit break inside the word

- **Steps:**
  1. At 390, open a chat.
  2. Send a message and, while its reply streams, type a follow-up and tap Send.
  3. Read the strip above the field.
- **Where:** 390; EN ("Del/ete", "Edi/t") and HU ("Tör/lés", "Szer/kesz/tés"); light and dark. 1440 is fine.
- **Expected:** the mockup's phone strip keeps each label on one line.
- **Evidence:**
  - `EV/chat/montage/s16-queued-390-bottom.png`;
  - mockup: `EV/chat/mock/composer-queued-390-en-light.png`;
  - crop: `EV/claude/recheck/chat-s16-queued-390.png`.
- **Walker:** chat S16. Its steps hold the reply with the fake provider.

### V15. Tables at 390 draw a header grid above the row cards, with broken words (Your activity and Analytics)

- **Steps:** at 390, scroll to the table on either:
  - Settings › Your activity › See details (member);
  - Administration › Overview, Usage by model, Tools & latency, Parallel API or By user.
- **Where:** 390; EN and HU; light and dark.
- **Expected:**
  - The activity mockup's phone rows: "Below 36rem each row becomes a name and a grid of labelled numbers".
  - PLAN: "Nine-column tables become labelled rows below 36rem".
- **Actual:**
  - The header becomes a grid block 115 to 293 px tall: "Model" alone, then a four-column grid.
  - Every row then repeats the labels.
  - Words break: "Generatio/n p50", HU "Gondolkod/ási tokenek".
- **Cause:** in `src/lib/styles/kit/82-data.css`, the rule `.data-table--records :where(thead) tr { display: flex }` (about line 521) loses to `.data-table--records tr { display: grid }` (about line 536). They have the same specificity, so the later rule wins.
- **Evidence:**
  - `EV/settings/mont/p-by-model-390-hu-dark.png`;
  - `EV/settings/mont/s7-detail-390-en-light.png`;
  - mockup: `EV/settings/mont/mock-bymodel-phone.png`;
  - crop: `EV/claude/recheck/settings-f2-table390.png`.
- **Walker:** settings F2.

### V16. Project Delete confirm is a pale tint, not solid red

- **Steps:** in the sidebar, open a project's ⋯ › Delete.
- **Where:** all 8 cells.
- **Expected:** K1, K5 and the kit: a dialog's destructive confirm is solid red with white text, as the chat Delete dialog is.
- **Actual:** an 11 to 15 % red tint with red text.
- **Cause:**
  - `src/lib/components/sidebar/ProjectDeleteConfirm.svelte:21` uses plain `btn-danger`.
  - The kit fills red only for `.btn-danger.btn-solid` or `.dialog-btn--destructive` (`src/lib/styles/kit/20-buttons.css:95`).
  - Same pattern, not opened: `src/routes/(app)/settings/_components/users/ResetTwoStepDialog.svelte:113`.
- **Evidence:**
  - `EV/kit/montage/K5-project-delete-tint-1440.png`;
  - `EV/kit/shots/k5-project-delete-dialog-390-hu-light.png`;
  - mockup: `EV/kit/mock/M-dialog-danger-1440-light.png`.
- **Walker:** kit F1.

### V17. The file panel's ⋯ "File options" menu is unstyled

- **Steps:** open a generated file from its card (Open), then press ⋯ in the panel header.
- **Where:** the popover at 1440 and the sheet at 390; EN and HU; light and dark.
- **Expected:** kit menu rows with an icon and a label, a hover and focus fill, and 44 px rows on a phone, like the Documents row ⋯ menu.
- **Actual:**
  - Rename, Add to project and Delete sit side by side in one strip.
  - Each icon is above its label, in the browser's default button font, with no padding or hover.
  - Keyboard behaviour is fine.
- **Cause:** `src/lib/components/document-workspace/FilePanelMenu.svelte:107-126` uses the classes `menu-row`, `menu-row__icon` and `menu-row__label`. Nothing defines them; the kit's class is `menu-item`.
- **Evidence:**
  - `EV/files/montage/zoom-options-1440.png`;
  - `EV/files/montage/zoom-options-sheet-390.png`;
  - `EV/files/shots/s19-2-390-hu-light-options-menu.png`.
- **Walker:** files F1. The walker names the file under `artifacts/`; the real path is `document-workspace/`.

### V18. At 320 the board's changes-bar title is cut (320 only)

- **Actual:** "4 blokk …" and "4 blocks ch…". At 390 the title reads in full.
- **Steps:**
  1. Open the Saturday fixture at 320 × 700 and press Fit.
  2. Ask for the four-change tidy.
- **Evidence:**
  - `EV/board/shots/b2/03-landed-320-hu-dark.png`;
  - compare: `EV/board/shots/b2/03-landed-390-hu-dark.png`.
- **Walker:** board M2.

### V19. At 320 × 700 the board bar overlaps the docked chat card; HU "Mutasd" (Show) cannot be tapped at its centre

- **Steps:**
  1. Open the Saturday fixture at 320 × 700 in Hungarian and press Fit.
  2. Ask for a change that Alfy partly refuses, so the bar shows the two-line notice.
  3. Tap Show.
- **Actual:**
  - In HU the bar and the card overlap by 22 px. A tap at Show's centre lands on `div.composer-root`.
  - In EN they overlap by 19 px; the centre still works.
  - At 390 they are clear.
- **Evidence:**
  - `EV/board/montages/b2refuse2-320-hu-dark-show-tap.png`;
  - `EV/board/logs/showprobe-existing-320-hu-dark.jsonl`.
- **Walker:** board M3.

### V20. Home's tool-health notice breaks words at 390 (admin)

- **Steps:**
  1. Sign in as admin while a tool is degraded. Locally Docker is off; or stub `/api/system/capabilities` as `home-compact.spec.ts` does.
  2. Open Home at 390.
- **Where:** 390; EN and HU; light and dark. Worse at 320, one syllable per line.
- **Expected:**
  - SPEC section 4: a notice's long text wraps to two or three lines.
  - PLAN S22 makes this strip a kit notice.
- **Actual:**
  - The action and the close button stay beside the text, leaving a text column of 144 px (EN) or 92 px (HU).
  - Words break: "document_extractio|n", "korlátozotta|n működik".
- **Related minors:**
  - The chat column still draws the pre-3.0 Tailwind box for the same message (`src/lib/components/chat/DegradedCapabilitiesBanner.svelte:90-115`).
  - The strip's close lacks `btn-icon-bare`, so it is a 16 px button (kit F3).
- **Evidence:**
  - `EV/claude/montage/f2-strip-390.png`;
  - `EV/claude/shots/f2-strip-390-{en,hu}-{light,dark}.png`;
  - `EV/shell/montages/s22-phone-hu-dark.png`.
- **Walkers:** shell S22; Claude F2.

### V21. The title-helper refusal never says why (admin)

- **Steps:** Administration › AI tasks › set "Title generator model" to a cloud model › Save.
- **Where:** all 8 cells.
- **Expected:** OWNER-REVIEW H1: "check the refusal states why".
- **Actual:**
  - The bar says only "Couldn't save. Your changes are still here."
  - The server answered 400 with "Choose an AlfyAI model for background processing." (`reason: local-model-required`), but the page never shows it.
  - The refused field is far below the visible section.
- **Evidence:**
  - `EV/privacy/h1-put-response.json`;
  - `EV/privacy/m-h1-title-refused-1440.png`;
  - `EV/privacy/m-h1-title-refused-390.png`.
- **Walker:** privacy H1-1.

### V22. The Campaigns editor is crushed into four columns at 1440 (admin)

- **Steps:** Administration › Campaigns › open a campaign › Add slide.
- **Actual:**
  - The columns are list 190, slides 152, editor about 125 and preview 360 px.
  - The title wraps to three lines.
  - "1 check failing" collides with "3 pass".
  - "Slide 1" overlaps the locale pills.
  - The action menu opens over the checklist.
  - 390 stacks correctly.
- **Expected:** no mockup frame exists, so it was judged against the kit rules.
- **Evidence:**
  - `EV/settings/mont/s9-campaign-1440-en-light.png`;
  - crop: `EV/claude/recheck/settings-f1-campaign.png`.
- **Walker:** settings F1.

### V23. Usage by model at 1440 cuts model names to four letters (admin)

- **Actual:** names show as "Revi…" and "Para…"; headers split ("Generatio/n p50").
- **Evidence:**
  - `EV/settings/shots/p-by-model-tall-1440-en-light.png`;
  - crop: `EV/claude/recheck/settings-f3-bymodel.png`.
- **Walker:** settings F3.

### V24. Analytics filters, checkboxes and search fields are not kit controls (admin)

- **Actual:**
  - native 12.8 px selects of ragged widths;
  - native checkboxes ("Show retired", and 12 under "Excluded Users");
  - 13.4 px search inputs without the icon;
  - on phones, all of them fall below the 16 px field floor and the 44 px height.
- **Evidence:**
  - `EV/settings/mont/p-by-model-390-en-light.png`;
  - `EV/settings/shots/p-by-user-tall-1440-en-light.png`.
- **Walker:** settings F4.

### V25. Administration › Skills: "Edit" breaks inside the word (admin)

- **Actual:**
  - 1440 EN: "Ed/it" in 5 of 7 rows.
  - 1440 HU: "Szer-/kesztés" in all 7 rows, in a 32 px button.
  - Long descriptions squeeze the button.
- **Evidence:**
  - `EV/settings/shots/final-skills-1440-hu-dark.png`;
  - crop: `EV/claude/recheck/settings-f5-skills.png`.
- **Walker:** settings F5.

### V26. Advanced and Diagnostics › Effective configuration keep the old markup (admin)

- **Actual:**
  - no card;
  - the magnifier floats on its own line above the search field;
  - a second search sits under the global one;
  - keys break mid-word;
  - group heads are 324 × 23 px on phones.
- **Cause:** `.sys-search-icon` has no CSS anywhere. It is used in `src/routes/(app)/settings/_components/system/AdvancedPage.svelte:152` and `DiagnosticsPage.svelte:262`.
- **Evidence:**
  - `EV/settings/mont/p-sys-c-1440.png`;
  - `EV/settings/shots/p-advanced-390-en-light.png`.
- **Walker:** settings F6.

### V27. Hungarian search placeholders are cut (admin)

- **Actual:**
  - "Keresés minden beállításban, kulcsban vagy szolgáltatóban" needs 371 px in a 370 px box at 1440, and 424 px in 308 px at 390.
  - Advanced's own field is cut too, and so is EN Advanced at 390.
- **Fix direction:** shorten the strings.
- **Evidence:**
  - `EV/settings/mont/p-tabs-hu-1440.png`;
  - `EV/settings/final-checks.json`.
- **Walker:** settings F7.

### V28. Tab strips cut tab names, and inactive tabs have no hover (admin)

- **Cause:** `.tab-strip-main { max-width: 9.5rem; text-overflow: ellipsis }` in `src/lib/styles/kit/80-lists.css` (about lines 776 to 790).
- **Actual:**
  - Names are cut: "Effective configur…", HU "Modellek feladato…".
  - Nothing shows the full name on hover.
- **Evidence:** `EV/settings/mont/p-tabs-hu-1440.png`.
- **Walker:** settings F8.

### Why the recorded visual review missed these

`VISUAL-REVIEW.md` compared still frames, taken with reduced motion and a mouse that had not moved. Those frames cannot show any of these:
- hover states (V1);
- what a tap leaves behind on a touch screen (V5);
- reduced-motion behaviour over time (V4);
- an animation's real duration in the minified build (V8);
- dialogs and strips with long labels at 390 (V2, V14, V20);
- admin pages at 390 (V15, V24).

A test that reads computed values would have caught V1 and V8 (section 7).

## 3. The 54 acceptance checks

A check passes when every step works and nothing in it is a major. A confirmed major in a check's scope makes it a partial pass, even where the walker wrote PASS.

**Shared controls**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| K1 Buttons and focus | PASS (round 3 probes) | Rest colours, focus ring and 44 px phone targets pass; V1 | kit: PASS |
| K2 Fields | PASS | | kit |
| K3 Choice controls | PASS | | kit |
| K4 Menus and sheets | PASS | | kit |
| K5 Dialogs | PASS (round 3 probes) | The chat Delete dialog passes (Cancel focused, solid red, a centred card on a phone; form dialogs are sheets); V3, V16 | kit: PARTIAL |
| K6 Toasts | PASS | | kit |
| K7 Shared pieces (evidence) | PASS | The conventions test passes in the gate; the baseline holds 187 findings in 29 files (179 restyles, 8 family definitions), as Z2-SWEEP.md says | Claude |
| K8 Section index | PASS | Guide's "Voices that read to you" Show me not checkable (no speech service locally) | kit |

**App shell, Home and projects**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| X1 App confirmations | PASS | | kit |
| X2 System notices | PASS | At 390 the signed-out band covers the Search sheet's field (the band sits above modals by design) | kit |
| S1 Sidebar | PASS (round 3 probes) | V7 | shell |
| S2 Phone header | PASS | | shell |
| S3 Projects | PASS | Minor: Hungarian mixes "csevegés" and "beszélgetés" (section 8) | shell |
| S22 Home | PASS (round 3 probes) | V8, V20; the running line came from a seeded job | shell |

**Settings and Administration**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| S4 Settings navigation | PASS | | settings |
| S5 Account | PASS | Minor: the rows differ from the mockup (section 8) | settings |
| S6 Skills | PASS | | settings |
| S7 Your activity | PASS (round 3 probes) | V15 at 390 | settings: PASS |
| S8 Administration | PASS (round 3 probes, copy follow-up in R3-3) | V25 to V28; General keeps old technical wording (minor) | settings: PASS |
| S9 Users and Campaigns | PASS (round 3 probes) | V22 | settings: PASS |
| S10 Analytics | PASS (round 3 probes) | No sideways page overflow, so the literal check passes; V15, V23, V24 | settings: PASS |

**Knowledge Base, files, Search and welcome**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| S11 Documents toolbar | PASS | | files |
| S12 Document rows and selection | PASS | | files |
| S18 File cards | PASS | On seeded jobs; a live three-file turn needs a file-making model | files |
| S19 File panel and viewer | PASS (round 3 probes) | Every behaviour passes; V17 | files: FAIL |
| S20 Search | PASS | | files |
| S21 Welcome and pictures | PASS | Touch pinch and swipe not checked | files |

**Composer and chat**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| S13 Model guide | PASS (round 3 probes) | V13 | chat |
| S14 Room used | PASS | The carry-over success path ran on a prepared fixture (the fake model cannot summarise) | chat |
| S15 Composer field | PASS (round 3 probes) | V4 | chat |
| S16 Composer menus and queue | PASS (round 3 probes) | V14 | chat |
| S17 Errors and drop area | PASS | | chat |

**Documents**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| D1 Ask Alfy | PASS | Minor: the phone reply peek has no ✕ | document |
| D2 Notes | PASS | | document |
| D3 Changes land | PASS (round 3 probes) | Behaviour and the evidence review pass; V10 | document |
| D4 Document History | PASS (round 3 probes) | Undo this change and the "use Restore" path pass; V5, V6 | document |
| D5 Document fixes | PASS | | document |

**Boards**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| B1 Ask Alfy | PASS | | board |
| B2 Changes land | PASS (round 3 probes) | V11; V18 and V19 at 320 | board |
| B3 Board notes | PASS | | board |
| B4 Board History | PASS (round 3 probes) | The row and Undo pass; V6. The second Alfy change was written through the app's own service | board: PASS |
| B5 Keep your undo steps | PASS | | board |

**Public pages**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| P1 Public language | PASS | | shell |
| P2 Sign in | PASS | | shell |
| P3 Errors | PASS | | shell |
| P4 About and Privacy | PASS | The published wording stays (R22); the page has three names (section 8) | shell |

**Privacy and connections**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| H1 Less sent to cloud models | PASS (round 3 probes) | The email is not sent; V21 | privacy |
| H2 Providers that keep no data | PASS (round 3 probes, copy follow-up in R3-3) | Memory is withheld and offered correctly; V9. Minor: the guide says what, not why | privacy |
| H3 Private processing default | PASS (round 3 probes) | On for new accounts, and saved-off stays off. The calendar question goes through AlfyAI's own model (request logs). V2 | privacy |
| H4 Disconnect | PASS (local) | Stubbed revoke; Google's real page not verified | privacy |
| H5 OwnTracks | PASS (local) | Stub recorder; a live recorder not verified | privacy |
| H6 Deletion and export | PASS | The export ZIP holds the test pictures | privacy |

**Release evidence**

| Check | Result | Notes | Walker |
| --- | --- | --- | --- |
| Z1 Guardrails | PASS | All nine rules are in `src/lib/components/AGENTS.md`. A real probe file with `.btn-primary { padding: 3px }` failed the test, and the test passed once it was removed | Claude |
| Z2 Final sweep | FAIL | My release gate failed (V8). The baseline and its reasons check out, but VISUAL-REVIEW.md's difference list missed V1 to V28 | Claude |

## 4. The three extra checks in the hand-off

### Narrow Hungarian Board controls with the keyboard visible: PARTIAL

**At 508 px visible, all seven claims in Codex's VISUAL-REVIEW hold.** That height is 390 × 844 or 320 × 700 minus a 336 px keyboard.

| Claim | Measured |
| --- | --- |
| The edited note ends 16 px above Zoom | 16.0 px at both widths |
| Camera x and zoom are unchanged | only y moves |
| A labelled pill when it fits, otherwise a 44 px trigger beside Zoom | the pill collapses to a 44 × 44 trigger |
| The shared menu has both localised actions | "Alfy megkérdezése" and "Jegyzet", 44 px tall |
| Escape returns focus | focus returns to the trigger |
| Taps work | Taps opened the note editor and attached the note to Ask Alfy |
| Nothing covers the edited text | nothing covers it |

**At 364 px visible the controls fail (V12).** That height is 320 × 700 minus 336, or 390 × 844 minus 480. Real small phones with a keyboard leave about that much.

**How it was checked:**
- The keyboard was modelled two ways:
  - shrinking the viewport;
  - faking `window.visualViewport` and drawing a keyboard slab.
- A real on-screen keyboard was not used.
- Evidence: `EV/board/montages/kb-visible-height-pass390x508-pass320x508-fail320x364-fail390x364.png`.

### Menu focus during panel motion: PASS

**Trials:** 40 in all, opened with the keyboard (Enter and Space alternating), with normal motion.

| Menu | Trials | Opened after the panel started (ms) |
| --- | --- | --- |
| Chat Artifacts row ⋯ | 24 | 0, 40, 90, 150, 230 and 330 |
| Viewer's File options ⋯ | 16 | 0, 60, 150 and 300 |

The cells were 1440 and 390, in English and Hungarian.

**Results:**
- The menu always landed fully on screen beside its trigger.
- Its position did not drift between samples at 60, 400 and 1000 ms.
- Focus was on its first item at each sample.
- Escape closed only the menu, returned focus to the trigger, and left the panel open.
- At 390 the panel is a full-height sheet with no width animation.
- Not run under reduced motion.

**Evidence:**
- `EV/files/montage/b-1440-delay0-90.png`;
- `EV/files/b2-all.json`, `EV/files/b3-all.json`.

### Generated-file History after Knowledge reclassification: PASS

**Setup:** two generated-file families with two or more versions each. Knowledge's automatic `archived_duplicate` marking archived the current version in both families. That is the hardest case.

**Results:**
- History, opened from the chat and from the Knowledge Base, still lists every version.
- Compare with now works.
- Restore works: it makes a new current version ("Restored from version N") and keeps the originals.
- Uploads stay single-version, with no History button.

**Evidence:**
- `EV/files/s19a-familyArchivedCurrent-0-results.json`;
- `EV/files/shots/s19-0-1440-en-light-history.png`;
- `EV/files/shots/s19-0-1440-en-light-restored.png`.

## 5. Not verified

- **Devices and browsers.**
  - Only headless Chromium with touch emulation was used; taps arrive as mouse clicks.
  - Not tried: real phones (iOS Safari, Android Chrome), real touch gestures (pinch, swipe-to-dismiss, long-press selection, double-tap to edit), a real on-screen keyboard, iOS sticky hover.
  - WebKit and Firefox were not run.
- **Real models.** Everything used the fake provider, so these did not run for real:
  - a real shortening or tidy;
  - making files (S18's live turn);
  - a carry-over summary (S14);
  - starting a research task (S22's running line was seeded).
- **Outside services.**
  - Google's real "Third-party access" page (H4).
  - A live OwnTracks recorder (H5).
  - Real GitHub, Immich and Nextcloud revokes.
  - Connections with real accounts (mocked).

  These can only be checked on production with a test account (section 8).
- **Read aloud.** No speech service runs locally, so Settings › Read aloud and the Guide's "Voices that read to you" were not checked.
- **Memory.**
  - The Memory count on a legacy-authority account.
  - The Memory scope in Search (memory is not configured locally).
- **Chat:** the cut-off reply's "Keep what's there" variant could not be reached (S17).
- **Boards:**
  - a second live landing on the same board (the fake provider reuses tool-call ids);
  - the stale-refusal and "Kept your version" states;
  - steppers with more than five changes.
- **Documents:**
  - the keepalive save within 800 ms of a reload;
  - the orphan note;
  - a long quote against the length limit;
  - Ask Alfy's absence outside the source chat;
  - marks arriving at normal motion (still shots used reduced motion);
  - Ctrl+Alt+Z on Windows and Linux.
- **Error page:** `src/error.html`, the last-resort error template, was not rendered.
- **H3 trace:** the "recorded trace" for H3 was not found in PROGRESS.md. The walker used the fake provider's request logs instead.
- **Console and hydration warnings** were not collected on every walk.
- **Hungarian** was read by Claude only, with no native speaker.
- **A dev build** was not run to confirm the glide works when the CSS is not minified (V8 is inferred from the source and the built CSS).
- **Production:** not touched by design. No real accounts or data were used.

## 6. Differences that are fine

- **Fixture data:** names, counts, times and models ("Review Model", "Cloud Test") differ from the mockups' sample content. The sidebar's "v2.3.0" badge waits for the release's version bump.
- **Colour:** the light danger fill is #c62828, not the gallery's #b91c1c (recorded in PROGRESS.md:109).
- **Knowledge Base:**
  - Documents comes before Memory (PLAN K8 overrules the gallery's order).
  - The Memory count is omitted for legacy-memory accounts (PROGRESS.md:124).
- **Sizes:**
  - Phone segmented options are 44 px tall, by the owner's wording, against the gallery's 38 px.
  - Guide's Show me is drawn at 32 px with a 44 px touch zone.
  - The toast and notice ✕ is a 16 px icon in a 32 px button with a 44 px touch area (SPEC section 4).
- **Layering:** floating notices overlay the top of the chat by design. The signed-out band sits above modals by design.
- **Projects:** project rows show relative times. Phone titles over about 26 characters end in an ellipsis. The header nudges the phone Home block 30 px.
- **Account forms:**
  - Change password is a dialog at 1440 and a sheet at 390.
  - The two-step titles differ from the mockup's copy.
  - "Saved" sits inside the name field.
- **Settings:** the summary and the detail view share one period.
- **Slide viewer:**
  - Zooming needs Ctrl or Cmd with the wheel, and is capped at 4×.
  - Its chrome differs from the chat picture viewer's.
  - The PDF page field reads "‹ 1 of 3 ›".
  - The broken-file state is a centred message with two buttons.
- **Knowledge Base views:** the Table view is desktop only, and Select lives in the row ⋯ menu.
- **Search:** the legend adds "⌘↵ open in a new tab".
- **Privacy page:** the old wording and its date stay, by the owner's rule (R22).
- **Welcome:** the card header shows the campaign's name.
- **Home:**
  - The board and cards hide while Incognito is armed.
  - On a phone the Incognito chip folds to a 44 px mask.
  - A new browser starts with the sidebar collapsed (the default is unchanged).
  - Home shows no project card until one of the project's chats has a message.
- **The local tool-health notice** shows only because Docker is not running on this Mac.

## 7. Fix list for Codex

Fix the shared pieces first. Then re-run the release gate and hand the new SHA back, so Claude can re-check V1 to V28 and the 19 partial checks.

**Priority 1: shared pieces (each fixes several screens)**

1. **V1, V5:**
   - Replace `--control-shade` in `src/lib/styles/kit/20-buttons.css` with `--accent-fill-hover`, or with the mockup's mix.
   - Add a conventions test that fails when a `var(--name)` without a fallback names a property defined nowhere.
   - Re-check V5 after the fix.
2. **V3:**
   - Make `ConfirmDialog` default to Cancel when `confirmVariant="danger"`, with a unit test.
   - Check the nine sites listed in V3.
3. **V16:**
   - Make the project Delete solid: use `btn-danger btn-solid` or the dialog's destructive class.
   - Look at `ResetTwoStepDialog.svelte:113` and `ArtifactDeletePopover.svelte:182` at the same time.
4. **V7:**
   - Make the rail's hover and focus rule show the tip (it must set `display`), or add `tooltip--open`.
   - Add an end-to-end test that hovers a rail button and expects a visible tip.
5. **V4:**
   - Make `adjustHeight()` measure correctly under reduced motion: no height transition on the textarea, or measure from `height: auto`.
   - Add an end-to-end test under reduced motion.
6. **V8:**
   - Add one shared reader for duration tokens that understands `s` and `ms`.
   - Make the test assert the glide's `effect.getTiming().duration` is about 250 on the production build.
7. **V2, V6, V14, V20, V25 (words breaking inside buttons and strips):**
   - Button labels never break inside a word: remove `overflow-wrap: anywhere` and `hyphens: auto` from them.
   - At phone width, a dialog footer with three actions or long labels stacks them full-width.
   - A band notice moves its actions under the text when narrow.
   - Then put the chat variant of the tool-health notice on the kit, and show plain words for tool ids.
   - Extend the existing Hungarian overflow audit to flag buttons taller than one line.
8. **V15:** fix the records-table specificity in `src/lib/styles/kit/82-data.css`.
9. **V13:** replace `.model-note`'s `nowrap` with a two-line clamp.
10. **V17:** put `FilePanelMenu.svelte` on the kit's `menu-item` rows.

**Priority 2: surfaces**

11. **V10:**
    - The change popover shows only the replaced words.
    - It becomes a bottom sheet on phones.
    - "Undo this change" becomes the solid accent button.
12. **V11:**
    - After a landing on a phone, pan so the marks and the ghost clear the floating controls.
    - Keep the Hungarian toolbar to one row.
13. **V12:** at short visible heights, keep Zoom and the selection trigger above the docked composer, or fold the composer.
14. **V9:** carry `personalDataWithheld` on the live message (in the stream), so the note shows without a reload.
15. **V18, V19:** only if 320 px matters (section 8).

**Priority 3: admin pages (V20 to V28)**

16. These pages are the owner's daily tools; most fixes are CSS.
17. V22 needs a layout choice: at 1440, stack the editor over the preview.
18. V21 needs the server's reason shown next to the save bar and the field.

**Priority 4: minors**

19. Fix the minors in the walker reports. Each one has steps and evidence.

## 8. Open decisions for the owner

1. **Do the admin-only majors (V20 to V28) block 3.0?** Recommendation: fix them in the same pass. Only the Campaigns editor needs a layout choice.
2. **Does 320 px matter?** Recommendation: fix V19, where a tap lands on the wrong element, and let V18 wait.
3. **The consent dialog's "Use private processing" turns the Connections switch on for good, and the dialog does not say so.** If the person later turns the switch off, the dialog comes back (privacy H3-N1). Recommendation: say it in the dialog; keep the behaviour.
4. **Privacy page.** The published wording stays until you approve the replacement draft (R22); the 30-day log retention has been set since 2026-12-02. The page also has three Hungarian names ("Adatvédelmi irányelvek", "Adatvédelmi tájékoztató", "Adatvédelem") and three English spellings. Recommendation: "Adatvédelmi tájékoztató" and "Privacy policy" everywhere; the footer may keep the short "Adatvédelem" and "Privacy".
5. **Hungarian word for a chat.** Projects say "csevegés" in two places and "beszélgetés" everywhere else. Recommendation: "beszélgetés" everywhere.
6. **Settings › Account rows.** The build has a button per row ("Change photo", "Change email", "Change password"). The approved mockup has a compact "Change" for the photo and whole-row links with a chevron for Email and Password. Recommendation: build the mockup's rows; that also fixes the squeezed Hungarian text at 390.
7. **H4 and H5 on production.** A real Google revoke and a live OwnTracks recorder can only be checked on production with a test account. That needs your OK after deploy.

## 9. How this was checked

- **Servers:** nine review servers on the production build, at ports 5810 to 5890. Each had:
  - its own SQLite file;
  - the repo's fake OpenAI-compatible provider registered as "Review Model";
  - an admin and a member account;
  - seeded fixtures.
- **Walkers:** eight walkers (Claude Sonnet 5.5) each took a group of checks. Claude (Opus 5.5):
  - re-checked every major against its evidence or the code (`verify-2026-12-03/claude-LEDGER.md`);
  - ran its own whole-product pass at 1440 (EN light) and 390 (HU dark);
  - ran a 320 px Hungarian stress pass.
- **Cells:** each check was compared with the approved mockups at 1440 and 390 px, in English and Hungarian, light and dark. The phone cells used touch emulation and `isMobile`. The board walker also ran 320 px.
- **Files beside this one:**
  - `verify-2026-12-03/<group>-REPORT.md`: each walker's full report (findings with steps, minors, notes, not verified, fine differences);
  - `verify-2026-12-03/claude-FINDINGS.md`: Claude's own pass;
  - `verify-2026-12-03/claude-LEDGER.md`: the re-check table.

  The walkers' disposable passwords are replaced with `<disposable password>`. Their paths point at the durable `EV/` copy.
- **Evidence:** about 650 MB of screenshots, montages, measurements and scripts in `~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/`. The originals in `/private/tmp` will be cleared by the Mac.
