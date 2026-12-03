WALKER "privacy" REPORT (AlfyAI 3.0 UI refresh, commit 24a6ffd79). Agent ID a44f4eca0bbab7fc2, model Sonnet 5.5 (claude-sonnet-5-5). Slot: GROUP=privacy, app 127.0.0.1:5880, folder ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/privacy/. Walked 06:29 to 07:16 UTC. Everything local (127.0.0.1 only, no real accounts, nothing pushed, no tracked file changed).

VERDICTS
H1 Less sent to cloud models: PARTIAL. The email is not sent; the title-helper refusal does not say why (major).
H2 Providers that keep no data: PARTIAL. Memory is withheld/offered correctly and the guide lines are right; the "answers without your memory" note is missing live (major), and the guide says what, not why (minor).
H3 Private processing default: PARTIAL. Switch default/persist PASS; calendar routing PASS (own-model trace below); the one-time cloud-consent dialog is broken at 390 (major). The "recorded trace" the owner mentions could not be found in PROGRESS.md; I made my own from the request logs.
H4 Disconnect: PASS for the UI and the stubbed revoke call. Google's real "Third-party access" page NOT VERIFIED.
H5 OwnTracks: PASS against a local stub recorder. Live recorder NOT VERIFIED.
H6 Deletion and export: PASS.
Counts: blocker 0, major 4, minor 11, note 8.
FINDINGS.md: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/privacy/FINDINGS.md is a stale partial copy (H1, H2, cross-cutting only). THIS MESSAGE is the full report.

How I worked: Playwright (headless Chromium) scripts in the slot folder, 8 cells = {1440, 390 (isMobile, 390x844)} x {en, hu} x {light, dark}, mouse parked at (2,2) before every shot (hover artefact, see X-1). Evidence strongest for H1-H3 is the fake provider's recorded request bodies (control port 5882 GET /requests). To get a cloud-classified provider I added "Cloud Test" = the same fake reached at http://localhost.:5881/v1 (trailing dot is not treated as private by the app's host check; the app classifies 127.0.0.1 as "AlfyAI's own model"). All evidence paths below are under ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/privacy/ unless they start with /.

===== H1 Less sent to cloud models: PARTIAL =====
PASS part: member asks "What is my email?" on (a) the local model and (b) the cloud-classified, unmarked provider. Neither request body contains "member@local" or "@local" (local 33348 bytes, cloud 31260 bytes). The display name "Test Member" is still sent (account-level User Profile block). The Memory fact WALKERMEMORY-... appears only in the local request; the cloud request has no memory_context tool, the local one has it.
Evidence: h1-local-requests.json, h1-cloud-unmarked-requests.json, h1-summary.json.

- [major] H1-1 The title-helper refusal never states why, in any of the 8 cells.
  Steps: 1. Sign in as admin@local / admin123. 2. Administration > AI tasks (/admin#ai-tasks). 3. Set "Title generator model" (#TITLE_GEN_MODEL) to "Cloud Test". 4. Press Save in the bottom bar.
  Where: 1440 and 390, EN and HU, light and dark (same in all 8).
  Expected: refusal says why (OWNER-REVIEW H1, SPEC 2.14, PLAN H1). No mockup frame exists for this refusal.
  Observed: server answers 400 {"error":"Choose an AlfyAI model for background processing.","invalid":{"TITLE_GEN_MODEL":{"reason":"local-model-required"}}}. The screen shows only the bar "Unsaved changes - Couldn't save. Your changes are still here. [Discard] [Retry]" (HU "Nem mentett módosítások - Nem sikerült menteni. A módosítások megmaradtak. [Elvetés] [Újrapróbálom]"). A page-text search for the reason finds nothing anywhere on the page; the refused field sits far below the visible section, so the person cannot tell what failed or why. Fit is fine (390 HU wraps to two lines).
  Evidence: m-h1-title-refused-1440.png (EN light + HU dark), m-h1-title-refused-390.png, h1-admin-results.json, h1-put-response.json.

===== H2 Providers that keep no data: PARTIAL =====
PASS part (8 cells each): unmarked cloud provider: neither seeded Memory fact reaches the request and there is no memory_context tool. After marking the provider "Keeps no data" through Administration > Models & providers > provider form: both facts present, memory_context offered, no email. Guide lines correct in EN and HU (marked and unmarked): "Gets your memory and connected accounts when enabled" / HU "Hozzáfér a memóriádhoz és a fiókjaidhoz, ha engedélyezed"; "Doesn't get your memory or connected accounts" / HU "Nem fér hozzá a memóriádhoz és a fiókjaidhoz". The "Keeps no data" card in the provider form fits in all 8 cells (390 stacks the switch under the text).
Evidence: h2-marked-all.json, m-h2-guide-unmarked-1440.png, m-h2-guide-unmarked-390.png, m-h2-guide-vs-mockup-1440-light.png, m-h2-guide-vs-mockup-390.png, m-h2-form-1440.png, m-h2-form-390.png, m-h2-form-cards.png.

- [major] H2-1 The chat note "This model answers without your memory or connected accounts." (HU "Ez a modell a memóriád és a kapcsolt fiókjaid nélkül válaszol.") is not shown live.
  Steps: 1. Sign in as member@local / <disposable password> (seeded Memory facts). 2. In the composer pick "Cloud Test Chat" (unmarked cloud provider). 3. Send "What do you remember about me?". 4. Watch the reply stream and finish; wait 8 s. 5. Reload the conversation.
  Where: all 8 cells (shots at 1440 EN light and 390 HU light are the montages below).
  Expected: note appears beside the reply (strings chat.responseActivity.personalDataWithheld; OWNER-REVIEW H2, PLAN H2).
  Observed: absent while streaming (polled every 250 ms) and for 8 s after the reply; appears only after a reload. The server does persist personalDataWithheld:true (confirmed with GET /api/conversations/<id>), and MessageBubble.svelte (~line 1438) renders it from message.personalDataWithheld or a personal_data_withheld response activity, so the live message state evidently does not carry either.
  Evidence: m-h2-note-live-vs-reload-1440.png (left live, right after reload), m-h2-note-live-vs-reload-390-hu.png; raw shots shots/h2-chat-unmarked-* and shots/h2-chat-unmarked-reloaded-*.
- [minor] H2-2 The guide states what the model does not get but not why (OWNER-REVIEW says the guide explains why). Wording matches PLAN. Evidence: m-h2-guide-unmarked-1440.png.
- [minor] H2-3 Hungarian mode shows an English word: in the admin provider form the region caption beside the region field reads "Germany" (the guide says "Németország"). Steps: admin, language HU, Modellek és szolgáltatók, edit "Cloud Test". Evidence: crop-h2-hu-region.png, m-h2-form-cards.png.
- [note] H2-N1 Fixture models carry no notes/speed/cost, so the guide rows look sparse; the kit's guide mockup predates the personal-data line (H2 adds it).

===== H3 Private processing default: PARTIAL =====
Part 1 PASS (8 cells): new account (created via Administration, DB flag 1): Settings > Connections shows "Keep connected data on AlfyAI's own model" ON with badge On/Be, still on after reload. Existing account saved off (flag 0): switch OFF, badge Off/Ki, still off after reload. HU complete ("A csatolt adatokat az AlfyAI saját modellje kezelje"). The badge is hidden below 34rem by design. Code check: only Drizzle inserts create accounts (default true); the SQL column default stays false, as PROGRESS says.
Evidence: m-h3-new-1440.png, m-h3-new-390.png.

Part 2 PASS, routing trace (member asks "What is on my calendar today?", cloud model marked Keeps no data, calendar = Google connection answered by my local stub; the local summary step runs on a local test provider at 127.0.0.1:5884 that returns JSON, because the repo's fake returns plain text and the app then treats the summary as "unavailable"):
 S1 private processing ON (default), no dialog: the raw events (WALKERCAL-STANDUP-8821, WALKERCAL-DENTIST-5503) went only to the local summary call; the cloud request carries "Calendar (next 48h) (privately summarized for a cloud model)" with the summary and NO raw titles.
 S2 OFF, first time: consent dialog; "Send to Cloud Test Chat": raw titles reach the cloud request; ack saved (flag 0, ack 1).
 S3 OFF, first time: "Use private processing": the account setting turns ON (flag 1, ack 0) and the same turn is routed via the local model (summary to cloud, no raw titles).
 S4 OFF and acknowledged: no dialog; raw titles to cloud (the saved-off choice is honoured; matches the switch tooltip).
 S5 ON with a local model selected: raw events go to the local model directly, no summary step.
 Fail-safe seen as a by-product: with the repo's plain-text fake as summary model the cloud request got neither raw nor summary (section withheld), and the raw calendar text never reached the cloud.
Evidence: h3-calendar2.json (per scenario: requests, raw titles, marker, flags before/after), h3-s1-requests.json (the withheld case), shots/h3-cal2-S1..S5-*.png.

- [major] H3-1 The one-time "Share connected data with a cloud model?" dialog is crushed on a phone.
  Steps: 1. Admin: mark "Cloud Test" Keeps no data. 2. Sign in as member; Connections switch OFF (saved off), warning not yet acknowledged; Google calendar connected. 3. Pick "Cloud Test Chat". 4. Type "What is on my calendar today?" and send.
  Where: 390, EN and HU, light and dark (all four cells). At 1440 it renders (see H3-2).
  Expected: readable actions in the kit's phone sheet (kit gallery "Dialogs and sheets > Phone: the sheet": equal-width Cancel and one primary, ~44px high). The kit has no three-action dialog.
  Observed: "Use private processing" is 71x133 px and "Send to Cloud Test Chat" is 71x114 px; labels break letter by letter over 7-8 lines ("Use / pri- / vat / e / pro- / ces / sing", "Send / to / Clou / d / Test / Chat"; HU "Pri- / vát / fel- / dol- / go- / zás", "Kül- / dés / ide: / Clo- / ud"). Cancel takes half the 388 px footer, the pair gets 150 px. Cause: the phone-sheet rule .layer[data-presentation]:not([data-presentation="centered"]) .dialog-footer :is(button, .dialog-footer-end) {flex: 1 1 0} (src/lib/styles/kit/50-dialogs.css) plus overflow-wrap:anywhere and hyphens:auto on .dialog-footer button, plus .cloud-actions-right {flex: 1 1 0} below 640 px in CloudConnectorWarningModal.svelte. The only consent step before personal data goes to a cloud model is unreadable on a phone. Cancel path itself works (composer keeps the text, nothing sent).
  Evidence: m-h3-dialog-390.png (EN light, EN dark, HU light, HU dark), m-h3-dialog-vs-kit-sheet-390.png (app left, kit sheet right), h3-dialog.json (button boxes).
- [minor] H3-2 At 1440 (EN and HU) the footer wraps: Cancel sits alone on its own row above the two actions, not "Cancel left, positive right" on one row as in the kit's dialogs (confirm/danger pattern: mock/kit-dlg-danger-1440.png). Evidence: m-h3-dialog-1440.png, m-h3-dialog-1440-crops.png.
- [minor] H3-3 The dialog's head (icon tile, title, "Asked once per account.") is inset about 24 px from the body text and compare box (icon tile at x=545, body text at x=521 at 1440). The "mark + title + qualifier" head is called the approved chassis in the component, but dialog-head__mark appears nowhere in docs/design or the kit; the kit's .dialog-head is a kicker plus close button. Evidence: m-h3-dialog-1440-crops.png, m-h3-dialog-390.png.
- [minor] H3-4 The first comparison row is cut with an ellipsis, losing the privacy-relevant words: EN "AlfyAI's own model, on its..." at 390; HU "Az AlfyAI saját modellje a szerve..." at 1440 and 390. Evidence: h3-dialog.json (rows truncated:true), m-h3-dialog-1440-crops.png, m-h3-dialog-390.png.
- [minor] H3-5 Connections privacy card at 390 (EN and HU): the last summary line sits lower than the line spacing above it (the tooltip's info button forces extra height), so spacing is uneven. Evidence: m-h3-new-390.png.
- [note] H3-N1 "Use private processing" flips the account's switch for good, which the dialog does not say. "Asked once per account" is not strictly true afterwards: if the person later turns the switch off, the dialog returns (ack stays 0).
- [note] H3-N2 At 390 the initial focus lands on the sheet's grabber (button, aria-label "Close") and shows a focus ring in desktop-emulated runs; on a real touch phone the ring may not show.
- [note] H3-N3 No mockup or plan frame exists for the Connections card or this dialog; compared with the kit chassis only.

===== H4 Disconnect: PASS (UI + stubbed revoke) =====
Steps used: sign in as member; Settings > Connections; open the seeded Google connection (walker.test@example.test); Disconnect Google; confirm.
- Success toast in all 8 cells: "Disconnected. Google no longer lets AlfyAI in." / HU "Leválasztva. A(z) Google már nem engedi be az AlfyAI-t." Top right at 1440, top banner at 390; fits.
- Failed revoke (stub answers 400): "Disconnected here, but Google didn't confirm. You can remove AlfyAI's access there too." / HU "Itt leválasztva, de a(z) Google nem erősítette meg. Ott is eltávolíthatod az AlfyAI hozzáférését."; the connection is deleted anyway.
- Local evidence (net.log): the app POSTed token=stub-refresh-token to https://oauth2.googleapis.com/revoke; my preload hook answered locally (8 x revoke-200, 2 x revoke-400); nothing left the Mac.
- Apple and Microsoft (manual) confirm dialogs show the "removes only AlfyAI's saved access" text plus links (account.apple.com; account.live.com/consent/Manage and myapps.microsoft.com) and make no network call.
- NOT VERIFIED: that AlfyAI disappears from Google's real "Third-party access" (cannot be seen locally). Remaining for production: one real Google test connection, Disconnect, then check myaccount.google.com/connections (and that the revoke call returns 200 with the real token).
Evidence: m-h4-toast-1440.png, m-h4-toast-390.png, m-h4-manual-1440.png, m-h4-manual-390.png, net.log, h4-ok.json, h4-fail.json.
- [minor] H4-1 At 390 the manual-revoke dialog's link text ends about 8-10 px above the buttons (cramped). Where: 390 EN and HU, light and dark. Evidence: m-h4-manual-390.png.
- [note] H4-N1 The Google confirm text still says nothing is deleted from Google and does not say AlfyAI will also ask Google to revoke; only the toast after the fact says so. HU uses the generic "A(z) Google" article form.

===== H5 OwnTracks: PASS (stub recorder) =====
Stub recorder on 127.0.0.1:5883 with users walker-alice [phone-a, tablet-a], walker-bob [phone-b], walker-carol [watch-c]; Administration setting OWNTRACKS_RECORDER_URL points at it.
- Unassigned member: wizard shows "Which of these phones is yours? Alfy will only ever read that one." and "No device is assigned to you yet. Ask your admin." / HU "Még nincs hozzád rendelt eszköz. Szólj az adminnak."; no devices listed; the recorder was not called.
- After Administration > Users > person sheet > "OwnTracks user" = walker-alice (toast "OwnTracks user saved.") and reconnect: only phone-a and tablet-a (walker-alice) are listed with "Last seen N minutes ago" (HU "Utoljára látva: N perccel ezelőtt"); the app queried only ?user=walker-alice. After the member bound phone-a, a second account assigned the same user sees only tablet-a.
- Invalid names (a/b, .hidden) disable Save and swap the help text to "Enter a valid recorder username." (HU "Adj meg egy érvényes felhasználónevet a rekorderhez."); "bad name!" is a valid name by the rule (isOwnTracksName), which explains my earlier non-trigger.
Evidence: m-h5-unassigned-1440.png, m-h5-unassigned-390.png, m-h5-assigned-1440.png, m-h5-assigned-390.png, m-h5-admin-1440.png, m-h5-admin-390.png, m-h5-invalid-rows.png.
- [minor] H5-1 The Users sheet "OwnTracks user" row is laid out awkwardly at 1440 and 390 (EN and HU, light and dark): the input sits above the label, Save sits to the right of the label under the input, and the help text is right-aligned and wraps below. Evidence: m-h5-admin-1440.png, m-h5-admin-390.png.
- [minor] H5-2 An invalid name is signalled only by the help text swapping in the same muted style; the field has no aria-invalid and no error tone. Evidence: m-h5-invalid-rows.png.
- [note] H5-N1 In the empty state "Try again" is the primary (filled) button while the message says to ask the admin (m-h5-unassigned-*.png). No mockup exists for the wizard.
- NOT VERIFIED: a live OwnTracks recorder (only the stub). Remaining for production: one real recorder with an unassigned test member (empty state) and one assigned member (only that user's devices).

===== H6 Deletion and export: PASS =====
- Deletion by the sidebar UI (Conversation options > Delete > "Delete this conversation?" > Delete): before, 1 usage_events row carried the chat title (WALKERUIDEL-TITLE-5521); after, 0; analytics_conversations 0/0; conversations row gone. An earlier API-based run showed usage_events.conversation_title (2 rows) and analytics_conversations.title (1 row) set to NULL by the triggers. Administration > Analytics (overview, by model, tools, parallel, by user) never shows chat titles before or after, so the owner's visual check holds trivially and the DB is the meaningful check. The delete dialog matches the kit's danger confirm (shots/h6-ui-delete-dialog-1440-en-light.png).
- Export (Settings > Data & privacy > Download my data, password dialog), clean in 8 cells: the ZIP holds Media/Pictures/<2 PNG, 1248x832> (made through the real picture pipeline against a local fake ComfyUI), Media/Pictures and videos.html listing both, and Connections/Connections.html ("Passwords, keys and tokens are excluded.") listing Apple, Google, OneDrive and OwnTracks without secrets (stub tokens absent). Before any picture existed the page said "No saved pictures or videos."
- Delete-account dialog (8 cells): the old "Historical analytics remain" is gone; now "Only anonymous aggregate usage and cost totals may remain." / HU "Csak névtelenített összesített használati és költségadatok maradhatnak meg."; fits at 390.
Evidence: m-h6-export-modal-1440.png, m-h6-export-modal-390.png, m-h6-delete-account-1440.png, m-h6-delete-account-390.png, shots/h6-ui-delete-dialog-1440-en-light.png, shots/h6-picture-made-1.png, export/unz2/ (extracted archive), export/AlfyAI Data Archive 2026-12-03.zip.
- [minor] H6-1 The pictures page of the export shows raw ISO timestamps (for example 2026-12-03T07:01:...Z) instead of a readable date. Steps: make a picture, request the export, open Media/Pictures and videos.html. Evidence: export/unz2/Media/Pictures and videos.html.

===== CROSS-CUTTING =====
- [major] X-1 Primary buttons lose their background on hover (light theme): .btn-primary:hover:not(:disabled), .dialog-btn--positive and solid destructive hover use color-mix(in srgb, var(--accent-fill) 86%, var(--control-shade)), and --control-shade is not defined anywhere, so the whole value is invalid and the background becomes transparent; the white label vanishes on light. First noticed as an "invisible Retry" in the H1 save bar. Steps: 1. Sign in as admin. 2. Administration, make any change so the save bar shows. 3. Hover the filled button. Also seen on the OwnTracks empty state's "Try again". Where: 1440 and 390 (touch), light (dark not affected). Expected: kit hover/focus states (kit gallery "Buttons > Hover and focus"). Evidence: m-hover-save-1440-en.png, m-h1-bar-right.png, shots/hover-save-rest-1440-en-light.png vs shots/hover-save-hover-1440-en-light.png.
- [minor] X-2 Hungarian double period on the Connections list: "Csatlakoztatva ekkor: december 3.. Még nem volt használatban." (template appends "." to a date that already ends with one; connections.ts line ~1465). Where: HU, 1440 and 390. Evidence: crop-h4-hu-date.png, m-h4-toast-390.png.
- [note] X-N1 The sidebar header shows "v2.3.0" (shots/h6-ui-delete-dialog-1440-en-light.png); fine if the version bump is a release step.

===== NOT VERIFIED =====
- Google's real "Third-party access" page (only the stubbed revoke call is shown); real GitHub, Immich and Nextcloud revoke paths (not exercised).
- A live OwnTracks recorder (stub only).
- The owner's "recorded trace" for H3 (none found in PROGRESS.md; I used request logs from the fake provider and a local summary provider instead).
- Deletion via the Clear workspace and incognito paths.
- Hungarian reading of the guide with real provider notes (fixture models carry none).
- Mockup comparison for the title-helper refusal, the Connections card and dialog, and the OwnTracks wizard (the prefs mockup has no frame for them).

===== DIFFERENCES THAT ARE FINE =====
- Provider and model names (Model 1 / Model 2, Review Model, Cloud Test) and the sparse guide rows (no notes, speed or cost) are fixture data.
- The guide's "when enabled" wording (PLAN's personalYes string lacks it); the kit guide mockup predating H2's line.
- Badge hidden at phone width by design; stub recorder times and dates.
- The repo's fake model replies in plain text, so a local summary through it is "unavailable" and the section is withheld (fail-safe, by design).
- The email is not in any request; the display name is (by design).
- The Cloud Test provider is made cloud-classified by a trailing-dot host ("localhost."), a harness trick only.

===== STATE LEFT BEHIND (for the coordinator) =====
- My slot server was restarted at about 07:05 (pids 31622 fake provider and 31623 app, listed in privacy/pids) with NODE_OPTIONS=--require privacy/fetch-hook.cjs (no-network hook with Google stubs) and dummy GOOGLE_OAUTH_CLIENT_ID/GOOGLE_OAUTH_CLIENT_SECRET; the DB was kept. The first H3 calendar attempt only stalled because the consent dialog waited for a click (my script did not handle it); it was not an app hang.
- Admin config: MEMORY_CONSOLIDATION_MODEL points at a test provider on 127.0.0.1:5884 that I have stopped (so a summary call now fails safe); OWNTRACKS_RECORDER_URL, COMFYUI_URL and IMAGE_MODEL are set; "Cloud Test" is marked Keeps no data. Member flags: connection_local_distill=1, connection_cloud_ack=0.
- Helper processes I started are stopped by PID (stub recorder 22678, fake ComfyUI 27683 and child 27691, mini local model 32183).

SUMMARY COUNTS: blocker 0 | major 4 (H1-1, H2-1, H3-1, X-1) | minor 11 (H2-2, H2-3, H3-2, H3-3, H3-4, H3-5, H4-1, H5-1, H5-2, H6-1, X-2) | note 8 (H2-N1, H3-N1, H3-N2, H3-N3, H4-N1, H5-N1, X-N1, and the H1 display-name remark).
