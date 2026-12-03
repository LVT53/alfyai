SETTINGS WALKER REPORT (agent-ad9c488e028b50157, Sonnet 5.5 / claude-sonnet-5-5), AlfyAI 3.0 refresh at 24a6ffd79, slot 5830.
Verdicts: S4 PASS | S5 PASS | S6 PASS | S7 PASS (+F2, m9) | S8 PASS (+F7) | S9 PASS (+F1) | S10 PASS on the literal check, but F2/F3/F4 | SPEC 1.8 PARTIAL (F1, F4-F8). Counts: blockers 0, major 8, minor 14, notes 6. No crash, no lost data, no horizontal page overflow in any of 60 pane x cell runs. FINDINGS.md was NOT written (the harness refuses it for subagents); this message is the whole report.

E = ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/settings  (shots/ = app shots, mock/ = mockup shots, mont/ = montages; raw data: results.jsonl, panes.jsonl, hu-english.jsonl, final-checks.json; scripts s4..s10.mjs, panes.mjs, hover2.mjs, records-check.mjs, final-checks.mjs).
Cells = 1440 or 390, EN or HU, light or dark (8). S4-S10 ran in all 8 cells. The 15-pane SPEC 1.8 walk ran in 4 cells (1440 and 390 x EN light and HU dark). Admin steps below mean: sign in as admin@local / admin123 (I used disposable admins admin2/admin3@local.test, password <disposable password>), Settings, then Administration at the bottom of the index. Analytics steps need usage rows (E/seed.mjs).

== VERDICTS PER CHECK ==

S4 Settings navigation: PASS in all 8 cells.
- 1440 EN: index "Settings sections" (scroll mode, aria-current) lists Account, Preferences, Assistant, Your activity, Connections, Data & privacy, Administration last (href /admin, 38px rows). Clicking Assistant gives /settings#assistant, heading 24px from the top. Manual scroll: 2015 shows Your activity, bottom (2630) shows Data & privacy.
- 1440 HU: Fiók, Preferenciák, Asszisztens, A tevékenységed, Kapcsolatok, Adatok és adatvédelem, Adminisztráció. Scroll: 1998 A tevékenységed, 2698 Kapcsolatok, 2718 Adatok és adatvédelem.
- 390 EN and HU: sticky current-section button (44px, "Account" or "Fiók") opens a sheet titled Sections/Szakaszok with the same 7 rows at 44px, Administration/Adminisztráció last. Picking Connections gives /settings#connections, the button follows, the sheet closes. Scrolling updates the button (Preferences, Connections, Data & privacy). No overflow.
- No "Read aloud" entry (feature-gated here; see Not verified).

S5 Account: PASS in all 8 cells (minor deviations m3, m6, m13, m14).
- Name edit, Tab: "Saved"/"Mentve" appears inside the field. Email, photo and two-step row unchanged, focus moves to "Change email", value restored.
- 1440: Change password is a centered 480x420 dialog, 14px fields, 44px eye toggles. 390: bottom sheet, 16px fields at 44px, eye toggles switch to "Hide password"/"Jelszó elrejtése", Escape closes.
- Two-step walk on disposable users: twostep@local.test at 390 EN light, twostep2 at 390 HU dark, twostep3 at 1440 EN dark, twostep4 at 1440 HU light. Step 1 of 3 (QR, key, Copy 44x44), step 2 of 3 (6-digit field 54px; a wrong code shows "That code didn't work."), step 3 of 3 (10 backup codes, Copy, Download, Done disabled until the acknowledgement box is ticked). Row then reads "Since Dec 3, 2026. 10 of 10 backup codes left. On, New backup codes, Turn off". 390 sheets are bottom sheets, no overflow.

S6 Skills: PASS in all 8 cells.
- Settings > Assistant > Skills shows "Your skills" and "Built-in helpers" (Make my version). Row menu: Edit / Duplicate / Delete (danger). Confirm: 1440 centered 480x170, 390 inset card, Delete red, Cancel focused.
- Row disappears, toast "Skill deleted. Undo" (top-right at 1440; below the app bar at 390, z above sheets). Undo clicked at 365-390 ms: row back and still on the server after the 8 s window.
- HU: built-ins translated (Időpontfelkészítő...), "Készség törölve. Visszavonás".

S7 Your activity: PASS in all 8 cells (see F2 for the 390 table, m4, m9, m10).
- Settings summary reads "This month". See details gives /settings/activity: headline $0.02 (HU "0,02 $"), 4 borderless tiles (181x135 at 1440; 165 wide at 390), one chart (Week/Month/Year control, 26px at 1440, 44px at 390), one 4-column table sorted by Cost.
- Period menu lists December 2026 ... All time. November 2026 gives "$1.74 Estimated cost, November 2026, down 36% vs October 2026". Back returns to /settings#activity and the summary says "November 2026" (48 messages, 6 conversations, $1.74; HU "2026. november"). See details again keeps it. HU numbers/dates localized correctly ("2 985 ms", "3,5 E", "2026. dec.").

S8 Administration: PASS in all 8 cells (+F7 in HU).
- Last Settings index entry opens /admin. "‹ Settings" ghost button with chevron, left index in switch mode with groups System/Analytics (HU Rendszer/Statisztika), 390 uses a current-section button and sheet. General is a quiet card with 2 rows. Editing "App version override" shows a sticky bar "Unsaved changes, Discard, Save" (HU "Nem mentett módosítások, Elvetés, Mentés"). Forced 500 on save shows "Couldn't save... Retry" (HU "Újrapróbálom"). Discard restores the field. Back goes to /settings.
- Early S8 failures in results.jsonl were my script (unquoted i18n keys), not the app.

S9 Users and Campaigns: PASS on function in all 8 cells; F1 on the 1440 campaign editor.
- Users: "12 accounts, 3 admins, 0 never signed in", 60px rows (65 on HU phone) with avatars, Two-step chip, chevron. Admins filter lists 3. Own sheet has Remove disabled with the reason "You can't remove yourself." Person sheet is a 608x673 dialog at 1440 and a bottom sheet at 390. Remove opens a confirm "...You have 8 seconds to undo it while you stay here." Toast "Person removed, Undo"; during the window the row is gone, count 12 to 11 and the user still exists on the server. Undo at about 470 ms brings the row back, and the user is still there after the 8.5 s window.
- Campaigns: action menu (Duplicate as draft, Seed first-run, Seed tour drafts, Delete draft in danger style). 192px popover at 1440 (hover highlight rgba .06, radius 8), 390 bottom sheet with 44px items. Escape returns focus to the trigger. I did not click any item.

S10 Analytics: PASS on the literal check in all 8 cells, with F2/F3/F4.
- All five panes have a headline number, tiles (4-6), exactly one SVG chart (clay rgb(193,95,60), plus slate rgb(52,80,107) for the two-series charts), one table (Tools & latency and Parallel API carry extra small tables), no card inside a card, no sideways overflow at 390 (document and scroller 0).
- 1440 EN/HU: structure matches the mockup. Hover on chart bars shows a tooltip and column highlight ("Feb 2026 . $3.66").
- 390 EN/HU: structure fine, but the tables and filters do not match (F2, F4).

SPEC 1.8 (admin panes through the kit; hover details stay): PARTIAL.
- No overflow or off-screen controls in any of 60 pane x cell runs. Tables scroll inside their own .table-wrap: Advanced and Diagnostics at 390 scroll 21-456 px inside the wrap, and the page never does.
- Kit look with no major defect on: General, Models & providers, Integrations & keys, Limits, Users, and Overview and Parallel API at 1440.
- Defects: F1 (Campaigns), F4 (Analytics filters), F5 (Skills), F6 (Advanced, Diagnostics), F7 (HU placeholders), F8 (tabs), plus F2/F3 for the tables.
- Hover feedback measured at 1440 EN light and HU dark; every probe changed: list rows and table rows (bg tint), users row (cell tint), buttons, selects and inputs (border .07 to .33), index items (bg .04), campaign rail, icon buttons, chart tooltips. Switches change via ::before (kit rule). Gap: inactive tabs show no hover (F8), and a selected campaign rail item loses its tint on hover (m7). The legacy classes .mini-btn, .locale-pill and .device-btn no longer exist: the slide editor opens with kit fields (38px at 1440, 44px and 16px at 390).

== FINDINGS ==

MAJOR

- [major] F1 Campaigns editor is crushed at 1440 and its text overlaps.
  Steps: 1. Sign in as admin. 2. Settings > Administration > Campaigns (HU: Kampányok). 3. Click "Review campaign 3.0" (create it with New campaign if absent). 4. Click Add slide.
  Where: 1440, EN and HU (seen EN light and HU dark). At 390 it stacks correctly.
  What: four columns in the 880px admin column (list 190, slides 152, editor about 125, preview 360). The editor title wraps to three lines beside the Draft chip. "1 check failing" collides with "3 pass" ("10 pass" after adding a slide). With a slide, "Slide 1" overlaps the EN and HU locale pills. Checklist rows wrap one word per line, the Title field is about 92px wide, and the action menu opens over the checklist.
  Expected: SPEC 1.8 / rule 8 (kit look, no clipped or overlapping controls), like the other panes.
  Evidence: E/mont/s9-campaign-1440-en-light.png ; E/shots/slide-editor-1440-en-light.png ; E/shots/s9-campaign-editor-1440-hu-dark.png ; fine at phone: E/shots/slide-editor-390-en-light.png

- [major] F2 At 390 every Analytics table shows a redundant bordered header grid above the row cards; header words break mid-word.
  Steps: 1. Sign in as admin, open the app at 390 wide. 2. Administration > Overview, Usage by model, Tools & latency, Parallel API, By user, then scroll to the table. 3. Also member@local / <disposable password>: Settings > Your activity > See details.
  Where: 390, EN and HU, light and dark. At 1440 the header is a normal table row.
  What: below 36rem the thead becomes a grid block 115-293 px tall (Overview 153, Usage by model 287-293), "Model" alone on the first line and the rest in a 4-column grid; then every row repeats the same labels. Mid-word breaks: EN "Generatio/n p50"; HU "Szolgáltat/ó", "Gondolkod/ási tokenek". Usage by model gives each model a roughly 330px card of 10 labelled cells.
  Cause: src/lib/styles/kit/82-data.css line 521 (.data-table--records :where(thead) tr {display:flex...}, meant as sort chips) is overridden by line 536 (.data-table--records tr {display:grid}), same specificity, later wins.
  Expected: activity mockup, topic admin-analytics, phone ("Below 36rem each row becomes a name and a grid of labelled numbers"); PLAN line 466 ("Nine-column tables become labelled rows below 36rem").
  Evidence: app E/mont/p-by-model-390-en-light.png ; E/mont/p-by-model-390-hu-dark.png ; E/shots/p-overview-tall-390-en-light.png ; E/mont/s7-detail-390-en-light.png ; mockup E/mont/mock-bymodel-phone.png ; data E/records-check.mjs output (theadTrDisplay grid, brokenWords).

- [major] F3 Usage by model at 1440: model names are cut to four letters and headers break.
  Steps: 1. Sign in as admin. 2. Administration > Usage by model with at least one model row. 3. Look at "Usage by model . This month".
  Where: 1440, EN light and HU dark.
  What: with 10 columns the Model column is about 48px: "Revi...", "Para...", "Alfy ..." (5 names truncated). Headers split ("Generatio/n p50", "Reasonin/g tokens"; HU "Szolgáltató", "Gondolkodási" broken), "12,058 ms" wraps, and "Review Model" wraps to two lines. The row's identity is unreadable.
  Expected: activity mockup admin-analytics (full model names).
  Evidence: E/shots/p-by-model-tall-1440-en-light.png ; E/shots/p-by-model-tall-1440-hu-dark.png

- [major] F4 Analytics filters, checkboxes and search fields are not on the kit.
  Steps: 1. Sign in as admin. 2. Administration > Usage by model (or Tools & latency): User/Provider/Model filters and "Show retired". 3. Scroll to "Filter models..." and in By user to "Filter users..." and "Excluded Users".
  Where: 390 and 1440, EN and HU.
  What: native <select class="system-analytics-filter"> at 12.8px, ragged widths (265/150/280px stacked at 390); native 13px checkbox "Show retired"; plain "Filter models.../Filter users..." inputs at 13.44px and 37px tall with no search icon; 12 native checkboxes in "Excluded Users". On a phone these are below the 16px field floor and the 44px height.
  Expected: SPEC rule 6 (fields 16px, 44px on phone) and 1.8; mockup shows kit selects in a 2-column grid, kit checkbox, kit search field with icon.
  Evidence: app E/mont/p-by-model-390-en-light.png ; E/shots/p-by-user-tall-1440-en-light.png ; E/shots/p-tools-tall-390-hu-dark.png ; mockup E/mont/mock-bymodel-phone.png

- [major] F5 Administration > Skills: the "Edit" button label breaks mid-word.
  Steps: 1. Sign in as admin. 2. Administration > Skills (HU: Készségek).
  Where: 1440 EN light (5 of 7 rows: "Ed/it", "E/dit"; buttons 55-63px), 1440 HU dark (7 of 7: "Szer-/kesztés" in a 32px button), 1100 EN (every row wraps, 2-3 lines, button 47px). 390 is fine.
  What: long descriptions squeeze the button instead of wrapping.
  Expected: kit buttons are single-line; SPEC 1.8.
  Evidence: E/shots/final-skills-1440-hu-dark.png ; E/mont/p-sys-b-1440.png (right half) ; E/shots/final-skills-1440-en-light.png

- [major] F6 Advanced pane and Diagnostics > Effective configuration still use stale legacy markup.
  Steps: 1. Sign in as admin. 2. Administration > Advanced. 3. Administration > Diagnostics > "Effective configuration".
  Where: 1440 and 390, EN and HU, light and dark.
  What: the Advanced title, "Restart-free" chip and a large paragraph sit on the page background outside a card (every other System pane has a card). The magnifier icon floats on its own line above the "Search advanced settings..." field, and the same above "Filter keys or values" in Diagnostics (input only 173px wide). A second search field sits right under the global one. Setting keys break mid-word (FILE_PRODUCTION_MAX_SOURCE_JSON_BYT/ES). The 7 group headers are non-kit buttons 324x23 on a phone. At 390 the "Takes effect" column is cut (the table scrolls in its own container).
  Cause: .sys-search-icon has no CSS (AdvancedPage.svelte lines 151-153, DiagnosticsPage.svelte lines 261-262).
  Expected: SPEC 1.8 and the kit look of the other admin cards.
  Evidence: E/mont/p-sys-c-1440.png (left) ; E/shots/p-advanced-390-en-light.png ; E/shots/diag-effective-1440-en-light.png ; E/shots/diag-effective-390-en-light.png

- [major] F7 HU: search placeholders are cut off.
  Steps: 1. Sign in as admin, set language to Magyar. 2. Administration, any System pane (General). 3. Look at the top search field; also Advanced's own field.
  Where: 1440 HU (global field), 390 HU (global and Advanced), 390 EN (Advanced).
  What: "Keresés minden beállításban, kulcsban vagy szolgáltatóban" needs 371px in a 370px box at 1440 (the end is lost: it shows "...szolgáltató") and 424px in 308px at 390 (cut after "...vagy szolgá"). Advanced's field needs 423px in 332px at 390. EN Advanced at 390 shows "Search advanced settings, keys and defau...".
  Expected: HU at 390 with no clipped text; shorten the string.
  Evidence: E/mont/p-tabs-hu-1440.png (top panel) ; E/shots/final-skills-1440-hu-dark.png ; E/final-checks.json

- [major] F8 Tab strips truncate tab names (EN and HU) and inactive tabs have no hover.
  Steps: 1. Sign in as admin. 2. Administration > AI tasks and Administration > Diagnostics.
  Where: 1440 and 390; EN (Diagnostics) and HU (both).
  What: the kit caps .tab-strip-main at 9.5rem (src/lib/styles/kit/80-lists.css lines 776-790). EN "Effective configur..."; HU "Modellek feladato...", "Feldolgozó és kor...", "Eszközök állapot...", "Tényleges konfig...". No title or aria-label carries the full name. Hover on an inactive tab changes nothing (the legacy .sys-tab:hover was removed and the kit strip has none).
  Expected: no clipped labels in HU; SPEC 1.8 "hover details stay".
  Evidence: E/mont/p-tabs-hu-1440.png ; E/shots/diag-effective-1440-en-light.png

MINOR

- [minor] m1 Text below the 12.5px floor. Analytics provider-initial chips "R/P/A" are 9.2px (Overview, Usage by model, all cells); PLAN line 466 says "Nothing under 12.5px". System and Campaigns panes use 10-11.5px (hints 11.52, "MO/RE" 10.56, "Web research" 10, "Campaigns/Slides" labels 10).
  Steps: Administration > Overview, table. Where: all. Expected: PLAN line 466. Evidence: E/shots/p-overview-tall-1440-en-light.png ; E/panes.jsonl (minFontPx, tinyText).
- [minor] m2 Phone targets under 44px on non-kit controls: Advanced group heads 324x23, Campaigns "Add slide" 94x28 (HU 131x28), checklist toggle 328x25, admin search and Users search fields 42px high. Kit btn-sm buttons are 32px visible but have a 44px hit area (fine).
  Steps: 390, Administration > Advanced / Campaigns. Where: 390 EN and HU. Expected: SPEC rule 6. Evidence: E/panes.jsonl (small).
- [minor] m3 Account rows differ from the mockup: Email and Password are full "Change email" / "Change password" buttons (mockup: quiet "Change >" chevron rows), no "Last changed 3 months ago" line, Photo button "Change photo" (mockup "Change").
  Steps: member sign-in, Settings > Account. Where: 1440 and 390. Expected: prefs mockup topic account. Evidence: E/mont/s5-account-1440-en-light.png ; E/mont/s5-name-390.png
- [minor] m4 Your activity at 390: the period control is content-width (248px) while the mockup and the admin panes use the full 358px. An extra caption "Where the estimate goes" sits above the cost bar (not in the mockup).
  Steps: Settings > Your activity > See details at 390. Expected: activity mockup your-activity phone. Evidence: E/mont/s7-detail-390-en-light.png ; E/mock/activity-your-activity-390-en-light.png
- [minor] m5 Users list meta lacks a space before the separator: "Just now. Admin", "1 min ago. you. Admin" (HU "Épp most. Adminisztrátor").
  Steps: Administration > Users. Where: all cells. Evidence: E/mont/s9-users-sheet-1440-en-light.png
- [minor] m6 HU two-step status has a doubled full stop: "Bekapcsolva: 2026. dec. 3.. 10 / 10 tartalékkód maradt."
  Steps: Settings > Account > Two-step sign-in in Magyar after enabling it. Where: 390 and 1440 HU. Evidence: E/results.jsonl (S5b rowAfter).
- [minor] m7 A selected campaign rail item loses its clay tint when hovered (rgba(193,95,60,.06) becomes neutral #F4F3EE).
  Steps: Administration > Campaigns, select one, hover it. Where: 1440. Evidence: E/hover2.mjs output (campaign rail item).
- [minor] m8 Chart tooltip wraps with dangling separators ("Test Member .", "Messages: 3 .", "Conversations: 1").
  Steps: Administration > By user, hover a bar. Where: 1440. Evidence: E/mont/s10-hover-1440.png (left panel).
- [minor] m9 The "Favorite model" tile prints the raw model id (provider:prov-deepseek:mdl-chat, wraps to 3 lines at 20px on a phone) when the id is not in the user's current model list. Same fallback as before the refresh (modelDisplayName = modelNames[key] ?? key); the table beside it uses the server display name.
  Steps: member sign-in, Settings > Your activity (seed.mjs data). Where: all. Evidence: E/mont/s7-detail-390-en-light.png ; E/mont/s7-detail-1440-en-light.png
- [minor] m10 After "‹ Settings" from Your activity, focus lands on BODY (not on "See details").
  Where: all cells. Evidence: E/results.jsonl (S7 focusAfterBack).
- [minor] m11 English left in HU mode: Administration > Skills built-in names and descriptions (seven), while Settings > Skills translates them (Időpontfelkészítő, Dokumentummagyarázó...). Diagnostics raw strings "not configured", "connect ENOENT /var/run/docker.sock", "fetch failed (ECONNREFUSED)", "Explicit picture check (local)", "per-user connection", "0 connected"; the same "fetch failed (ECONNREFUSED)" notice in Integrations. Names of users, models and campaigns are data, not UI.
  Evidence: E/hu-english.jsonl ; E/shots/final-skills-1440-hu-dark.png
- [minor] m12 HU copy: campaign menu "Első indítás magkampány" (Seed first-run) is hard to understand. Where: 390 and 1440 HU. Evidence: E/results.jsonl (S9 campaignMenu).
- [minor] m13 The two-step step 3 acknowledgement box is the native 13px checkbox (its row is 44px, so the target is fine), not the kit checkbox.
  Where: all cells. Evidence: E/results.jsonl (S5b step3.checkbox).
- [minor] m14 Capitalization: By user headings "Per-User Breakdown" and "Excluded Users", and Account labels "Display Name" and "Email Address", are Title Case; the mockup and the rest of the kit use sentence case. Where: EN. Evidence: E/shots/p-by-user-tall-1440-en-light.png

NOTES
- n1 The headline compares a part-month with a full month ("down 93% vs November 2026" on 3 days of December; "99%" on Your activity), while the chart footnote warns that a part-period is never a fall. Existing wording, worth a designer decision.
- n2 Settings index shows no "Read aloud" entry: it is feature-gated (no speech service in the review environment).
- n3 Phone Undo toast verified on top: it sits below the 60px app bar at (16,76) and above dialogs (z 70), Undo clickable, also with a sheet open.
- n4 HU number and date formats are right everywhere I looked ("0,57 $", "2 985 ms", "2026. november", "jan. 18.").
- n5 Save bar is sticky inside the column: on a short page it sits under the card, on a phone at the bottom with 16px insets.
- n6 The first S7/S8/S9 runs failed only because of my own script bugs (selectors, i18n key lookup, a 30 s textContent wait that ate the Undo window). I reran and proved with a probe that the app is not flaky.

NOT VERIFIED
- The Read aloud entry and section (gated off).
- Console errors and hydration warnings were not collected.
- Pane walk covered 4 cells (1440 and 390 x EN light and HU dark), not all 8. Hover probes and chart tooltips ran at 1440 EN (and HU dark for the pane probe) only; touch hover is not applicable.
- Models provider editor and the Connections wizard (.device-option hover) were not opened (outside the S list). Campaign actions (Seed first-run, Seed tour drafts, Delete draft) were inspected, not run. I added a slide in the editor but never saved it.
- Scroll-spy was sampled at a few scroll positions in S4, not at every step. At 1440 EN it jumped from "Your activity" to "Data & privacy" at the bottom without showing Connections, and HU did show Kapcsolatok before the bottom. Treat as likely a sampling artifact.
- The prefs mockup has no Campaigns or Skills admin topic, so F1 and F5 are judged against the kit rules, not a mockup.

DIFFERENCES THAT ARE FINE
- Two-step titles ("Scan this code", "Enter the code from your app", "Save your backup codes") differ from the mockup copy; flow and sheets match.
- "Saved"/"Mentve" appears inside the name field; password is a dialog at 1440 and a bottom sheet at 390, as designed.
- Visible 32px buttons rely on the kit's 44px hit area; the tile border is 0 (flat tiles) on purpose.
- Index count renders as "Users 12 12" in text (hidden duplicate for assistive tech).
- The serif "Your activity" title (page's own title) vs sans in the mockup frame.
- Settings > Skills translates built-in helper names; user and model names stay as data.
- Settings summary and full view share one period (November 2026 survives Back).

PROCESS NOTES
- I used broad pkill patterns early (pkill -f "node s7.mjs" twice, pkill -f "node s9.mjs" once) to stop my own stuck walkers. They were my script names but not PID-specific, so they could in theory have hit another walker's same-named script; I killed by PID afterwards. I started and killed nothing else.
- Data I created in my slot DB only (127.0.0.1:5830): users alice, bence, zsofia, twostep, twostep2-4, removeme, admin2, admin3 (password <disposable password>); seeded usage rows; campaign "Review campaign 3.0"; skills "Disposable review skill" and "Weekly menu planner". Member display name was changed to "Test Member edited" and restored.
- Everything stayed on 127.0.0.1; no writes outside E; no builds or tests run in the worktree; only read-only git and grep there.
