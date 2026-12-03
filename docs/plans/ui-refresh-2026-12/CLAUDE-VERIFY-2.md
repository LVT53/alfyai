# Claude's second check of AlfyAI 3.0

- **Tested commit:** `e8c4195256125ecf9f8fefc8c3385e3c2aba3eaf` ("Assert that reduced motion disables both tab transitions"),
  the commit Codex handed back. `0563e244e` adds only the hand-off document on top of it.
- **Fixes made in this round:** on the local branch `claude/ui-refresh-v18-b1`, based on `0563e244e` and not pushed:
  - `3912ea94b`: V18;
  - `f50e8bdff`: B1, a new Board finding;
  - the fixes for the owner's own walkthrough, recorded in section 5.
- **Setup:** detached worktrees, one per commit. Node 22.23.5. Playwright 1.59.1 with the installed Chromium, never `playwright install`.
- **Local only:** production builds on 127.0.0.1, the repo's fake model provider, disposable seeded accounts, synthetic text only, no network, nothing pushed.
- **When:** 2026-12-03, from 12:30 GMT (13:30 CET).
- **Evidence:** `AR/` stands for `~/.claude/worktree-archive/verify-3-0-e8c4195-2026-12-03/`. Each tool's folder there has a
  README with the exact rerun commands.
- **Verdict: not ready to ship yet. Close for family members.** e8c4195 passes the full release gate, 27 of the 28 round-1 majors are fixed, and this branch fixes V18 and a new Board problem (B1). Left: two majors everyone sees on phones (N8: the composer covers the last reply's actions; N9: five pale primary buttons), seven majors only an admin sees (N1–N7), and the owner's walkthrough items (section 5).

## 1. Release gate on e8c4195

`scripts/gates.sh release /private/tmp/alfyai-claude-verify-e8c41952 --port 5600` exited 0 in 15m36s (logs: `AR/gate/`).
This is the first full release gate on this commit. Codex's full gate ran on `b69491235` and failed; on e8c419525 it ran only
the gate for the specs it changed.

| Step | Result |
| --- | --- |
| check | 0 errors, 0 warnings in 10,764 files |
| biome | 5 infos (existing) |
| migrations, python | ok, 38 tests |
| vitest | 30,530 passed, 10 skipped (1,600 files) |
| build | ok, unused CSS 0, aria 0 |
| chunks | editor closure 66.7 kB gzip (b69491235 was over the limit) |
| fallow 3.33.1 | 1 finding (the known cycle), 0 new |
| playwright | **1,834 passed, 77 skipped, 0 failed, 0 flaky** (5 workers) |

The fix branch passed the agent gate with every `artifact-canvas*.spec.ts` file:
- vitest 30,550 passed;
- Playwright 444 passed, 0 failed;
- check 0/0, chunks 66.7 kB, Fallow 1 cycle.

## 2. The 28 round-1 majors

Each finding got one deterministic probe that takes the measurement that decides it (`AR/probes/`, `node summary.mjs --runs`).
Every probe FAILED on 24a6ffd79 first, which proves it sees its defect. On e8c4195 each one ran three times with the same result.

| V | e8c4195 | Measurement on e8c4195 (on 24a6ffd79) |
| --- | --- | --- |
| V1 | pass | primary button hover fill alpha 1 in light and dark (0) |
| V2 | pass | consent buttons on one line each, no broken words (7 lines) |
| V3 | pass | the delete dialog opens with focus on Cancel (Delete) |
| V4 | pass | composer 40 → 212 → 40 px after deleting the text, with reduced motion (stayed 212) |
| V5 | pass | History confirm fill alpha 1 after tap and hover (0) |
| V6 | pass | "Restore this version" on one line, 199×44 (3 lines) |
| V7 | pass | rail tooltips shown 3 of 3 (0 of 3) |
| V8 | pass | glide effect duration 250 ms, three times (0.25 ms) |
| V9 | pass | the memory note appears without a reload (only after one) |
| V10 | pass | the change popover's "before" is 1 word (54 words) |
| V11 | pass | 0 of 5 marks hidden, 390 HU dark and EN light (2 of 5, 1 of 5) |
| V12 | pass | Board toolbar bottom at 282 of 364 visible, Zoom and its trigger reachable (434.5) |
| V13 | pass | a long model note takes 2 lines and is not cut sideways (1 line, nowrap) |
| V14 | pass | Delete/Edit labels on one line each (2 lines, broken) |
| V15 | pass | 5 usage tables use flex header rows with no broken words (grid, "Generation" broken). The by-model header strip still has 9 sort buttons over 4 lines (268 px): see section 4 |
| V16 | pass | the confirm fill is rgb(198,40,40) alpha 1 with a white label (alpha 0.11) |
| V17 | pass | 3 rows stacked, 35 px each (side by side) |
| V18 | **fail → fixed** | the title ran 120 px past a 76 px clip. Fixed in `3912ea94b`: the probe passes, title whole |
| V19 | pass | the element at Show's centre is Show (the composer covered it) |
| V20 | pass | no broken words (OLD "document_extraction,"). One leftover: section 4 |
| V21 | pass | the save bar names the reason "Choose an AlfyAI model…" (generic text) |
| V22 | pass | editor column 506 px (130) |
| V23 | pass | names not cut, header words whole (cut and broken) |
| V24 | pass | field font 16 px, height 44, checkbox hit area 44 (13.44 / 37) |
| V25 | pass | 0 of 7 Edit labels broken, HU and EN (7/7, 5/7) |
| V26 | pass | the search icon is inside the field (outside) |
| V27 | pass at 1440 and 390 | no placeholder cut in 6 fields. Still cut at 1024 HU and 320 HU: section 4 |
| V28 | pass | tab names not cut, hover fill changes (4 names cut) |
| B1 | **new → fixed** | see section 3 |

## 3. Fixed in this round

**V18 (`3912ea94b`).**
- Cause: `ReviewBar.svelte` keeps the phone bar on one row (`flex-wrap: nowrap`) with a title of basis 0. At 320 px the title (108 px), the stepper (90) and the buttons (133) need 339 px of a 298 px row, and the title gave way.
- Fix: in a bar narrower than 21rem the row wraps. The title keeps its width with the stepper beside it, and the buttons take a second line (SPEC section 4, narrow columns).
- Test: `artifact-canvas-review.spec.ts`, "the changes bar's title at 320 px", HU and EN, light and dark, touch. It failed before by 44 px (HU) and 23 px (EN).

**B1 (`f50e8bdff`), new in e8c4195.**
- What: on a phone with the keyboard up (364 px visible), a selected note's own Edit/colour/Delete toolbar sat over the text the person was typing.
- Cause: `ca81e839c` let the Board pane keep its real height, about 168 px. There is no room above or below a note for its toolbar there, so `placeToolbar` holds it at the pane's top, and `revealPan` put the focused field in the same place.
- Fix: `revealPanClearOfToolbar` asks `placeToolbar` where the toolbar will hang after the pan and puts the field just under it, beside the zoom control if it must. The selection's docked overflow action keeps off the block being typed in (`keepClear`). Panes with room pan exactly as before.
- Tests: unit tests in `keyboard-reveal.test.ts` and `selection-pill-placement.test.ts`, and an e2e loop at 320 and 390 × 364 px visible in `artifact-canvas-keyboard.spec.ts`. They failed before at both widths.
- Limits left in a 168 px pane (minor):
  - the note's own top connection handle sits at the field's centre at 320 (old, not a floating layer);
  - the overflow trigger covers the field's left 44 px at 320, with the centre clear;
  - at 390 the note's last 8 px sit under the palette.

## 4. New findings on e8c4195

Nothing new blocks a family member. The majors left are in places only an admin sees: Administration, and the tool-health
notice (shown to admins when a tool is down). Most of them were already on 24a6ffd79, at widths round 1 did not test. I
(Claude Opus) confirmed each with a measurement and a picture. Pictures are under `AR/harness/`, in `run-new-4/app/` for
1440 and 390 and in `spot-new-1024-4/app/` for 1024.

| # | Where | Cells | What a person sees | Since |
| --- | --- | --- | --- | --- |
| N1 | Chat, the tool-health notice | 390, 320 | The artifact count chip ("6") is drawn over the notice's Dismiss (28×28 px). A tap opens the panel instead, so the notice cannot be closed on a phone (`files-file-card-390-light-en.png`). This is V20's leftover. | also 24a6ffd79 |
| N2 | Administration › Advanced | 390, 320 HU | The phone table shows only the Setting column. The value inputs are off screen or 30–41 px wide, so nothing can be read or edited (`admin-advanced-390-dark-hu.png`). | new at 390 |
| N3 | Administration › Models and providers, provider editor | 1024 HU | The providers pane collapses: the description runs one word per line, and the model key column is 0 px wide, so "model1" takes 6 lines (`admin-models-1024-light-hu.png`). | also old |
| N4 | Administration › Campaigns, campaign editor | 1024 HU | Panes are crushed to 14–16 px columns, with "Még nincsenek kampányok" one letter per line, and the page scrolls sideways by 21–100 px (`admin-campaigns-1024-light-hu.png`). V22 was fixed at 1440 only. | also old |
| N5 | Administration › Integrations and keys, Limits | 1024 HU | Content is 24–40 px wider than the pane, so the page scrolls sideways. | also old |
| N6 | Administration › Skills | 1024 HU | Five skill names are cut to 88 px with room beside them. | better than old |
| N7 | The tool-health notice's text, dark theme | every dark cell | `#8a8a8a` on `#322918` is 4.15:1, under WCAG AA's 4.5:1. `#929292` gives 4.6:1. | also old |

N3 to N6 probably share one cause. At 1024 with the app sidebar open, Administration keeps its section list beside the
content, and the content keeps its own list and detail columns side by side, all in about 320 px. Check first whether
switching the admin layout on the content's own width (a container query), not the viewport's, fixes all four.

Minors:
- V27's leftover: Hungarian placeholders are cut without an ellipsis at 1024 HU (user search, files, provider editor) and at 320 HU.
- Administration › Advanced at 1024 HU: six setting keys break inside the word in a 99 px column. This is new.
- V15's by-model header: on a phone, nine sort buttons take 4 lines (268 px). It is usable but heavy.
- Settings › Skills at 1440: the mockup's per-skill toggles are missing.
- Administration › AI tasks: the selects show a chevron only on phones.
- Integrations and Diagnostics in Hungarian still show English words ("unavailable", "location", a raw ECONNREFUSED). This was also on the old commit.
- Search: the "Vienna" highlight is 3.95:1.
- At 320 HU, "Automatikus" breaks inside its 69 px segment (Account, Structure, Connections).
- A Document's ask view at 1440 dark HU: file names are uneven in the narrow chat column (two wrap, one is ellipsised).

Checked and fine:
- The V1, V5, V11, V16, V19, V20 and V28 pictures look fixed.
- In the 7 phone states where a tap changes a primary button's fill, the fill returns after the tap away, so nothing sticks.
- Of the 30 flags found only on e8c4195, 9 are noise: links off screen, names fully visible, notes clipped off screen by design.

The second eyes pass looked at the 175 gap screens. No one had reviewed these before. Evidence is in `AR/eyes2/crops/`.

| # | Where | Cells | What a person sees | Since |
| --- | --- | --- | --- | --- |
| N1 | (as above) in 12 chats | 390, 320 | The same cover. At 320 the artifact pill also prints over the notice's title (`banner-phone.png`). | also old |
| N8 | Chat, the last reply | 390, 320 HU (and 1024 in one state) | The composer covers the last reply's action row (info, retry, branch, document, copy) and its Sources toggle: art-made-in-chat, chat-evidence, chat-streaming, chat-tool-rows-retry and comp-queued (`composer-overlap.png`). It shows in 5 states, against 8 on the old commit. **Everyone sees this.** | also old |
| N9 | Five hand-made primary buttons: photo mark, image marks, skill draft, library picker, instruction suggestion | dark 2.89:1, light 4.23:1 | They paint white on `--accent` instead of the kit's `--accent-fill`, so they are paler than kit primaries and under AA. **Everyone sees this.** | also old |
| N10 | Settings › Skills, the built-in helpers | all | They have only "Make my version". The mockup gives each a switch and a menu, which may need a back end. **The owner decides.** | also old |

More minors:
- Settings deep links at 390 HU land in the wrong place: #preferences about 450 px past its heading, #assistant 130 px short.
- The tool-health notice is 190–210 px tall on a phone (a quarter of the screen). The mockup hides its body text there.
- Near-miss contrasts:
  - Settings segmented labels 4.38/4.35;
  - light chips 4.13;
  - overlay text 4.16;
  - the active "Guide" 3.39;
  - success chips 3.86;
  - the Incognito notice in light 4.05.
- Home's Hungarian project line "1 beszélgetés · aktív: 16 perccel ezelőtt" is cut, because "beszélgetés" is longer than the old "csevegés".
- Administration search: result titles are cut to about 8 characters, and tag chips are clipped.
- The skill dialog's warning note is developer-speak (`settings.ts:1431`).
- "per-user connection" is in English in Hungarian Diagnostics.
- A sheet's grab handle shows a full-width orange focus box (chat-write-confirm, phone).
- Hand-made small buttons are 24–40 px tall with no kit hit area: thinking header, Sources toggle, jump to latest, panel crumb, 320 composer chips. Also old.
- "Add from your library" sits off centre, and the dialog behind it peeks out (also the owner's item 8).
- The Privacy page matches its mockup in layout, but the text is the older policy. The rewrite is still uncommitted in the owner's main checkout (R22).

Fine:
- R7's two hits are false positives. "Undo this change" and "Change password" are kit primaries, and nothing destructive has focus.
- The Guide's Show me and Try it rows scroll under the pinned drawing by design.
- `info-button` is styled by `.action-icon-btn`. Its looks are a separate question; see the owner's item 12.
- The public pages match their mockups.
- Knowledge Base Memory (9 states, no mockup) is consistent with the kit.

Harness gaps, not product defects, to rerun:
- pub-500, pub-login-restarting, pub-404-public, kb-drop and comp-attach at 1440 did not capture their state.
- The signed-out pages ignore the account language, so the Hungarian sign-in words were never seen.

## 5. The owner's own walkthrough

The owner used a seeded local server on e8c4195 and reported these items at 14:15 GMT.

The owner signed in as the seeded admin (`AR/owner/seed-owner.mjs`, `seed-media.mjs`). "Fixed" means fixed on the local branch
`claude/ui-refresh-owner-fixes`: 7 commits from `2e76115cb` to `15592fec5`, agent gate green (208 browser tests, all
30,541 unit tests, 0 check warnings). The gate also caught a bug the menu fix had made: a popover reopened during its exit
came back hidden from assistive technology and deaf to Escape. `2e76115cb` fixes that too.

| # | The owner's words, shortened | Status |
| --- | --- | --- |
| 1 | The sign-in page was dark, then the app turned light after logging in | Not a bug. The seed script had saved Light as the admin's theme, and the sign-in page follows the device |
| 2 | The plus menu has no open animation | Fixed: the plus menu, and every kit menu, opens and closes with the menu motion |
| 3 | The project page should stay centred like the landing page, with the chat list scrolling inside so it can't go out of bounds | For Codex |
| 4 | Deleting a chat from the sidebar, or changing Your Activity's time switcher, flashes the open menu at the top-left (0,0). It shows when a submenu closes, maybe on open too. Probably systemic | Fixed: a closing menu fades where it stood. Its teardown had cleared the placement first, so the exit played at 0,0 |
| 5 | The Guide's nav pills, and the same in the profile, don't smooth-scroll to the section | Fixed: the Guide's pills and the Settings index glide with the kit's motion (instant under reduced motion) |
| 6 | Your Activity's subtitle "Your own usage. Nobody else can see this page." carries no information | Fixed: the subtitle is gone, in English and Hungarian |
| 7 | The plus menu's skills box has an empty line between its two lines (it stretches to the Atlas card's height) | Fixed: a card's two lines pack in its middle |
| 8 | "Add from your library" looks unstyled next to the new kit. It also sits off centre with the dialog behind peeking out (eyes pass) | For Codex |
| 9 | In a Document opened in the side pane, the Back button is awkward where it is, and the ⋯ menu doesn't animate like the kit | Fixed: Back starts the first row and the actions end it, the title is under them; the ⋯ menu moves like the kit's. Checked at 1440 only |
| 10 | Pictures, video and their History can't be seen in the demo | Demo seeded (`seed-media.mjs`). Live generation in the demo needs the fake ComfyUI: for Codex |
| 11 | The outline around the focused composer is too thick for the visual style | Fixed: one 2 px line of the focus colour |
| 12 | The info tooltips haven't had the new kit's design | Fixed: the Info bubble and the action labels draw the kit's bubble |
| 13 | The composer and its buttons are see-through when content scrolls behind them: give the whole row a background | Fixed: while the composer floats over the thread, its row has a page-coloured backdrop edge to edge |
| 14 | The arrow of the Chat Artifacts pane's ⋯ popover points to the wrong place | Not fixed: no arrow was found on that popover. Needs the owner's screenshot: for Codex |
| 15 | The video player needs a refresh to match the kit | For Codex |
| 16 | The picture/video History pane doesn't match the kit. It was missed from the plan | For Codex: add it as a slice |
| 17 | Settings › Connections, the new-connection dialog: a focused field's outline is cut on its left and right, probably clipped by its container's overflow | For Codex |
| 18 | Once a connection is added, the divider under "Your connections" is unstyled in both themes | For Codex |
| 19 | The connection's detail view has a divider on every line, which is too many | For Codex |
| 20 | Its two buttons still have the old styling | For Codex |
| 21 | The "Your connections" rows are still the old design | For Codex: items 17–21 together make one "Connections in the kit" slice |

## 6. Coverage of the whole UI

- **Inventory:** 249 parts of the UI were read from the e8c4195 source: pages, panes, dialogs, sheets, menus, popovers, toasts, artifact views, and empty, loading and error states. Codex's capture harness covers 62 of them.
- **Captured here:** the other 175, on both commits, in six cells (1440 EN light, 1440 HU dark, 390 EN light, 390 HU dark, 1024 HU light, 320 HU dark), with the battery run after each picture. Codex's 66 harness states ran the same way in eight cells, plus 1024 and 320. List: `AR/gaps/coverage.md`.
- **The battery:** `AR/battery/battery.mjs`, 14 rules, about 44 ms per screen:
  - R1 broken words;
  - R2 clipped text;
  - R3 wrapped labels;
  - R4 sideways overflow;
  - R5 covered controls;
  - R6 fill lost under forced hover, focus and active;
  - R7 a destructive control focused in a dialog;
  - R8 a class with no CSS;
  - R9 an unresolved `var()`;
  - R10 animations of 0 to 16 ms;
  - R11 contrast;
  - R12 touch targets under 44 px;
  - R13 English in Hungarian;
  - R14 console errors.

  On 24a6ffd79 it caught 12 of the 28 majors by itself. The rest have probes (section 2).
- **Not captured (7), each with the way in written in `AR/gaps/README.md`:**
  - campaign slide 2, import and picture crop: they need a campaign with slides, and campaigns are global;
  - the Atlas job view: it needs `atlas_jobs` rows;
  - the video card and panel: they need the fake ComfyUI and ffmpeg;
  - the knowledge-extraction view: it needs extraction job rows.
- **Not reachable on a local server (4):**
  - the server-side render error page;
  - read aloud in chat and in Settings: the speech service is faked only inside specs;
  - the retired Home memory notice.

  Slides are shelved (ruling 69).

## 7. Not verified

- Real phones and tablets: phone cells are Chromium with touch emulation and `isMobile`.
- Live models, real picture and video generation, Google revoke, the OwnTracks recorder, the read-aloud speech service.
- The eyes pass looked at two cells per screen (1440 EN light and 390 HU dark), with the mockup and the old commit beside each. The other cells were measured by the battery only.

## 8. For Codex: what is left

Claude's plan ends on 2026-12-04, so this list has to stand on its own. Every tool named here is in `AR/`, and each folder's
README gives its rerun commands.

1. **Merge the two local branches, then run the full release gate.** Merge `claude/ui-refresh-v18-b1` (V18, B1 and this
   report) and `claude/ui-refresh-owner-fixes` (the owner's walkthrough fixes, tip `15592fec5`) into `codex/ui-refresh`. Both are based on
   `0563e244e`. Then run `scripts/gates.sh release`.
2. **Fix the majors in section 4:**
   - N1: keep the artifact pill off the notice, or move the notice's Dismiss on phones;
   - N2: Advanced settings on phones need a stacked row with a full-width value field;
   - N3–N6: Administration at 1024 with the sidebar open; check a container query first;
   - N7: lift the dark notice text to `#929292` or lighter, then check the light Incognito notice (4.05:1);
   - N8: not reproduced at the live edge after the owner fixes (the e2e "the last reply's actions end above the composer"
     passes). Rerun `AR/probes` after the merge and close it if it holds;
   - N9: move the five hand-made primaries onto the kit's primary button.

   Ask the owner about N10.
3. **The owner's items marked "For Codex" in section 5,** plus whatever `AR/owner-fixes/NOTES-FOR-CODEX.md` lists. Item 16
   needs its own slice in PLAN.md: the picture and video History pane.
4. **The minors in section 4.**
5. **Make the battery a permanent check.**
   - Turn `AR/battery/battery.mjs` into a Playwright spec that runs over the capture states in 1440 EN light, 390 HU dark,
     1024 HU light and 320 HU dark.
   - Fail on new R1, R4, R5, R6, R9, R10, R11, R13 and R14 findings.
   - Start from its baseline of today's flags, the way Fallow keeps one, and keep `calibrate.py`'s noise filters.
   - The README explains every rule and its known noise.
6. **Widen the capture coverage.**
   - Script the 7 gap states that were not captured (section 6) and the 5 harness states that missed their moment (section 4).
   - Show the sign-in pages in Hungarian.
   - Turn the demo seeds (`AR/owner/seed-owner.mjs`, `seed-media.mjs`) into e2e fixtures.
7. **Rerun the probes after the merge.** `AR/probes/`: `node probes.mjs --base <server> --label new`. All of V1–V28 and B1
   should pass.

## 9. How this was checked

- A machine layer first, at no model cost:
  - the full release gate;
  - a probe per round-1 major;
  - the battery over every captured screen of both commits;
  - a pixel diff against 24a6ffd79 (457 of 660 harness screens and 142 of 175 gap screens changed).
- Then eyes. Two Claude Sonnet passes read the contact sheets: each screen next to its approved mockup and its 24a6ffd79 picture, with the battery's flags written on it. They checked every flag only on e8c4195 against the picture.
- Claude Opus confirmed each major with one measurement and one picture, and reviewed every fix before committing it.
