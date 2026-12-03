# Report: walker "chat" (S13 to S17 plus the composer in three places), AlfyAI 3.0 UI refresh, commit 24a6ffd79

Agent ID: ad596354ed247df80. Model: Sonnet 5.5 (claude-sonnet-5-5).
Slot: GROUP=chat. App 127.0.0.1:5850, fake provider 5851, control 5852. The servers are still running for re-checks.
R = ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/chat. Every evidence path below is R plus the path shown. Brace patterns like `{en,hu}` stand for each variant.
**FINDINGS.md was NOT written**, because the harness refuses subagents writing it. This message is the complete report.

Disclosures:
1. Earlier I ran one pattern kill on my own previous script run (`pkill -f "node s14.mjs carry"`). From then on I killed by PID only.
2. While building montages I wrote short-lived crop files to `/tmp/_*.png` (outside my slot folder) and deleted them at once.
3. I changed no tracked file in the verify worktree. I ran no build, test, gate or install there.
4. Setup in my own slot only:
   - I added providers and models, and set Review Model test metadata, through the admin API (the same calls Administration > Models & providers makes).
   - I edited the snapshot of the fixture `rv-room-92b` in my slot database.
   - I added one 40-character model for the chip-row test.
   - The `rv-chat-plain` model is restored to "Review Model Chat".

## Verdicts
- **S13 Model guide: PARTIAL.** It works. One major deviation on the phone, plus minors.
- **S14 Room used: PASS.** Minor deviations only. The carry-over success path ran on a prepared fixture (see "Not verified").
- **S15 Composer field: PARTIAL.** One major bug under reduced motion.
- **S16 Composer menus and queue: PARTIAL.** One major bug at 390.
- **S17 Errors and drop area: PASS for the owner's two items** (timeout fixture, drop). The offline variant passes. The cut-off variant "Keep what's there" is NOT VERIFIED.
- **Composer on Home, in a chat and in a project, at 1440 and 390: PASS** (notes).
- **Counts: blocker 0, major 3, minor 11, note 12.**

**Method.** The 8 cells are 1440x900 and 390x844 (touch, DSF 2) × EN/HU × light/dark. Language and theme were set through `PATCH /api/settings/preferences`. My harness runs with `prefers-reduced-motion: reduce`, like the mockups' "Reduced" mode. Where I say "all 8 cells", the result was identical in each. I read Hungarian at full size. A result I repeated and found unstable is called out as flaky.

## S13 Model guide: PARTIAL
**Passed (all 8 cells):**
- The chip in the chip row opens the guide directly. The + menu's Model row opens the same guide.
- Groups per provider carry the German or Dutch flag and the country name, a "Processing region" line, and the Privacy policy / Adatvédelem link. The link opens in a new tab and is 32px high at 1440, 44px at 390.
- Rows show the note, speed and cost. They match `model-facts.ts` and the numbers I typed:
  - Review Model Chat: "Steady · about 30 words a second · Free" (HU "Közepes · kb. 30 szó másodpercenként · Ingyenes").
  - Northwind Fast: "Fast · about 55 words a second · About $0.01 a reply".
  - Northwind Large: "Slower · about 20 words a second · About $0.04 a reply".
  - Meridian Reason: "Slow · about 12 words a second · About $0.06 a reply". HU cost reads "Kb. 0,01 $ válaszonként".
- Use closes the guide and the chip shows "Northwind Fast" (EN) or "Kiválasztott modell: Northwind Fast" (HU). Reopening shows "In use / Használatban" on it. Escape returns focus to the chip. The Use flow was walked in all 8 cells.
- Without test metadata ("raw"): the rows show the name and Use or In use only. No flag, link, speed or cost line, and never "$0".

**Cells that differ:** only the phone (the first finding below).

**Findings:**
- [major] Phone: the model description is clipped to one line with an ellipsis, so the rest of the sentence cannot be read.
  - Steps: 1) Sign in at http://127.0.0.1:5850/login (admin@local / admin123). 2) Open http://127.0.0.1:5850/. 3) Tap the model chip ("Review Model Chat") under the field. 4) Read the "Review Model Chat" row.
  - Where: 390, EN and HU, light and dark (identical). At 1440 the 600px dialog shows the whole note.
  - Expected: the approved phone sheet wraps the note to two lines ("Everyday questions, writing and Hungarian. / Your messages stay at home.").
  - Actual: "Everyday questions, writing and Hungarian. Y…" and HU "Mindennapi kérdések, írás és magyar nyelv. …".
  - Cause: `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` on `.model-note` in `src/lib/components/chat/ModelSelectionGuideModal.svelte`.
  - Evidence: R/shots/s13-full-guide-390-{en,hu}-{light,dark}.png, R/montage/s13-guide-390-vs-mock.png, R/mock/composer-guide-390-en-light.png.
- [minor] "In use / Használatban" is plain text that replaces the Use button.
  - Steps: sign in, open /, tap the chip, read the current model's row.
  - Where: all 8 cells.
  - Expected: the mock shows an accent "Current" pill next to the name and a disabled Use.
  - Cause: the markup has `<span class="pill pill--accent">` but the component has no `.pill` CSS.
  - Evidence: R/montage/s13-guide-1440-2x2.png, R/shots/s13-use-guide-after-use-1440-hu-light.png, R/mock/model-guide-open-1440-en-light.png, R/mock/composer-guide-390-en-light.png.
- [note] Every provider group repeats "Gets your memory and connected accounts when enabled" (HU "Hozzáfér a memóriádhoz és a fiókjaidhoz, ha engedélyezed"). The mock has no such line.
- [note] Speed and cost sit side by side or wrap, not stacked with icons as in the mock. "Free" reads "Free" where the mock says "Free (runs at home)".

## S14 Room used: PASS
**Passed (all 8 cells):**
- The card opens from the ring at 12, 64, 92, 100 and legacy fixtures. It stays inside the viewport (popover at 1440, sheet at 390). Escape returns focus to the ring.
- The split meter and legend are correct, and zero parts are dropped. The 92% card shows the yellow "Almost full" notice with "Start a new chat". 12% and 64% show none.
- HU is complete and unclipped: "A beszélgetés helyének 92%-a foglalt", "Üzeneteid / Alfy válaszai / Dokumentumok / Alfy fájljai / Memória", "6 korábbi üzenet összefoglalva · Összefoglaló", "Majdnem tele", "Új beszélgetés indítása", "Eddig kb. 4,80 $ · utolsó válasz kb. 0,22 $".
- Carry-over success on `/chat/rv-room-92b`: the route returns 201. The new chat's field holds the summary draft ("Goal: … Current State: …"). The old thread has no capacity notice.
- Carry-over failure on `/chat/rv-room-92`: the toast reads "Alfy couldn't carry over a summary. You're still in this chat." (HU "Alfy nem tudta átvinni az összefoglalót. Ebben a beszélgetésben maradtál."). The user stays in the source chat and loses nothing.

**Findings:**
- [minor] After a successful carry-over the Room card stays open over the new chat.
  - It reads "Room used is unavailable / So far Unavailable · last reply Unavailable". HU reads "Eddig Nem érhető el · utolsó válasz Nem érhető el", with a capitalised "Nem" mid-sentence.
  - Steps: 1) Sign in. 2) Open /chat/rv-room-92b. 3) Click the ring. 4) Click "Start a new chat".
  - Where: all 8 cells.
  - Expected: the card closes on navigation, or shows an empty state without capitalised words.
  - Evidence: R/shots/s14-carry-newchat-1440-en-light.png, R/shots/s14-carry-newchat-390-hu-dark.png.
- [minor] The EN line "6 earlier messages are summed up · See summary" wraps at the 360px card, so "See summary" drops to line 2. The mock keeps it on one line.
  - Evidence: R/montage/s14-92-1440-2x2.png, R/mock/context-92-1440-en-light.png.
- [minor] Cost line and legend typography differ from the mock.
  - The app reads "So far about $4.80 · last reply about $0.22" with no bold total. The mock reads "So far **$4.80** · last reply $0.22".
  - The app's legend percentages are bold. The mock's are muted.
  - Where: all 8 cells.
  - Evidence: R/shots/s14-92-card-1440-en-light.png, R/mock/context-92-1440-en-light.png.
- [note] The carried draft headings "Goal:" and "Current State:" stay English in HU.
  - Evidence: R/shots/s14-carry-newchat-390-hu-dark.png.

## S15 Composer field: PARTIAL
**Passed:**
- At rest the composer is about 86 to 92px: 48px field plus 38/44px row at 1440, 52px plus 50px at 390.
- It grows 1 line to 48px, 3 lines to 90px, and 12 lines to the cap with scroll (textarea 212px at 1440, 140px at 390).
- The focus ring shows on keyboard focus only (2px terracotta outline plus border on the field). A pointer click in the field or on a chip draws none. Chips ring on keyboard focus.
- Stop appears inside the field, replacing Send, while a reply streams. It is the same terracotta, 40px at 1440 and 44px at 390. All 8 cells.
- PLAN extra: with a 40-character model name ("Northwind Long Name Model For Chip Test!"), the chip row stays on ONE line at 390 and 320, in EN and HU, light and dark.
  - At 390 the model label ends in an ellipsis. The full name stays in `title` and `aria-label`. Connections folds to an icon.
  - At 320 Attach, the model chip and Connections fold to icons. The + button and the ring never hide.
  - Evidence: R/dumps/s15-longname-results.json, R/montage/s15-longname-390-bottom.png, R/montage/s15-longname-320-bottom.png.

**Cells that differ:** the reduced-motion bug below holds in all 8 cells. The focus ring after Send shows only at 1440, because the phone does not autofocus the field.

**Findings:**
- [major] With reduced motion, the field never shrinks after text is deleted.
  - Steps: 1) Sign in. 2) With `prefers-reduced-motion: reduce`, open /chat/rv-chat-plain. 3) Type about 12 lines. 4) Select all and delete.
  - Actual: the textarea stays at 212px at 1440 and 140px at 390. The surface stays at 220px and 192px. It also stays tall after typing one more character. With `no-preference` it shrinks to 48px and 52px.
  - Where: all 8 cells.
  - Expected: PLAN S15 "a slim soft field that grows with the text", about 90px at rest.
  - Cause: the global reduced-motion rule leaves a near-zero (not zero) transition on the textarea. `adjustHeight()` in `MessageInput.svelte` sets the height to min and then reads `scrollHeight` while the box is still tall, so it never measures smaller.
  - Evidence: R/dumps/s15-shrink-results.json (reduce), R/dumps/s15-shrink-results-no-preference.json, R/shots/s15-focus-3-model-chip-1440-en-light.png (shows the stuck tall field), R/scripts/shrink.mjs, R/scripts/shrinkwhy3.mjs.
- [minor] On Home the first keystroke makes the Room ring appear. The chip row grows from 38px to 44px, a 6px jump.
  - Steps: 1) Sign in. 2) Open /. 3) Type one character at 1440.
  - Evidence: R/dumps/s15-field-results.json.
- [minor] Icon-only chips are narrower than 44px on touch.
  - Connections is 36×44px at 390. Attach and Connections are 24×44px at 320.
  - At 320 about 100px of the row stays empty, though the labels fold.
  - Where: 390 and 320, EN and HU.
  - Expected: the 44px hit size used elsewhere (the error notice buttons use `--hit`).
  - Evidence: R/dumps/s15-longname-results.json, R/dumps/places-results.json.
- [note] On desktop the field autofocuses in a chat and on Home, so the terracotta ring shows from first paint. The mock draws the ring at rest on Home and in a project; the app does not.
- [note] On the phone, Send drops to its own row when the text wraps (the surface is 120px for 2 lines).

## S16 Composer menus and queue: PARTIAL
**Passed:**
- + menu: two columns at 1440 (352px), a one-column sheet at 390 with 44px rows. Thinking is a switch and is on in all 8 cells. HU is fully translated: "Ez az üzenet", "Fájl csatolása", "A Könyvtáradból", "Készségek", "Kapcsolók", "Gondolkodás", "Ez a beszélgetés", "Modell", "Stílus".
- Connections:
  - With nothing connected, the chip is `aria-disabled` and its label explains it.
  - With 4 or more ready accounts (mocked through the active-capabilities route) it is a two-column popover (480px) at 1440 and a bottom sheet at 390.
  - Header "Use my connections / 2 of 4 accounts enabled". Footer "Google needs attention · Manage". HU is translated.
- `/` tray: 7 rows. Inline hints show at 1440. At 390 the hints are hidden, except the Document row's "Search library documents". HU is translated ("Beviteli parancsok", "Modell", "Stílus", "Gondolkodás", "Fájl csatolása", "Dokumentum", "Készség").
- Queue: while a reply streams, typing a follow-up turns Stop into the "Send follow-up" arrow. The "Queued next" strip appears with Delete and Edit. Stop returns. Edit returns the text to the field. After release the follow-up is sent.

**Findings:**
- [major] At 390 the "Queued next" strip's Delete and Edit labels wrap inside words.
  - EN shows "Del/ete" and "Edi/t". HU shows "Tör/lés" and "Szer/kesz/tés". The HU strip grows to about 49px.
  - Steps:
    1. Sign in.
    2. At 390, open /chat/rv-chat-plain.
    3. POST http://127.0.0.1:5852/reset.
    4. Send "Fake turn completion contract: live-natural. Read completion-evidence.txt if a tool is needed, then report the result." The reply is held.
    5. While it streams, type a follow-up and tap the send arrow.
    6. Read the strip above the field.
  - Where: 390, EN and HU, light and dark. The strip is fine at 1440.
  - Expected: the mock phone keeps "Delete" and "Edit" on one line each.
  - Evidence: R/shots/s16-queued-next-390-{en,hu}-{light,dark}.png, R/montage/s16-queued-390-bottom.png, R/mock/composer-queued-390-en-light.png.
- [minor] The 1440 `/` tray is 704px wide inside a 780px composer, with bold labels and inline hints. The mock spans the composer width with right-aligned hints and regular labels. On the phone, thread text peeks out in the tray's 21px side gutters.
  - Steps: 1) Sign in. 2) Open /chat/rv-chat-plain. 3) Click the field and type `/`.
  - Evidence: R/shots/s16-tray-1440-en-light.png, R/mock/composer-tray-1440-en-light.png, R/montage/s16-tray-390-4x1.png.
- [note] The tray's last row is "Settings /settings". The mock's is "Clear /clear".
- [note] A "Press / to start typing" hint appears under the unfocused composer.
- [note] Connections then `/`:
  - At 1440, pressing `/` while focus is in the popover moves focus to the field without typing the character, and the popover stays open.
  - Clicking the field closes the popover, and typing `/` then opens the tray.
  - At 390 the sheet covers the field, so it must be dismissed first.
  - Evidence: R/dumps/s16-connslash-results.json, R/shots/s16-conn-then-slash-click-1440-en-light.png.

## S17 Errors and drop area: PASS (owner's items)
**Passed:**
- **Timeout fixture** (stream fulfilled with a `data-stream-error` timeout event), all 8 cells:
  - The inline error has `role="alert"`, sits in the thread above the composer, and is tinted. Text: "Alfy didn't answer in time. Try again, or pick a faster model." (HU "Alfy nem válaszolt időben. Próbáld újra, vagy válassz gyorsabb modellt."). Wording matches the mock.
  - Buttons: Try again, Edit message, Close. They are 32px high at 1440 and 44px at 390. HU buttons fit on one row without clipping.
  - Try again resends once, the reply lands, the notice goes, and the user message is not duplicated.
  - Edit message puts the text back in the composer and removes the failed turn and the notice.
- **Offline**, all 8 cells:
  - "You're offline. Your message is kept and will send when you're back." (HU "Nincs kapcsolat. Az üzeneted megmarad, és elküldjük, amint újra van kapcsolat."). The bubble shows "Waiting to send" (HU "Küldésre vár").
  - When the connection returns, the message is sent and the reply lands.
- **Drop**, all 8 cells on a chat, plus Home at 1440:
  - A text-only drag does nothing.
  - A file drag turns the composer field into a dashed drop area: 126px at 1440, 110px at 390 EN, 128px at 390 HU. The page behind dims lightly.
  - Text: "Drop to attach" / "PDF, Office files, images and text · up to 100 MB each" (HU "Engedd el a csatoláshoz" / "PDF, Office-fájl, kép és szöveg · fájlonként legfeljebb 100 MB"). It is unclipped.
  - Drag leave removes the area.
  - A drop adds exactly one chip above the field (file icon, name with the extension kept, ×). The Attach chip turns accent.
  - I confirmed one chip per drop from a clean state, with a uniquely named file each time.

**Findings:**
- [minor] Inline notice text uses `--text-secondary`, so contrast falls below AA. The mock uses primary ink.
  - Contrast on the tint is 4.26:1 light (#6b6b6b on #f3e2e0) and 4.06:1 dark (#8a8a8a on #3c2626) at 13.4px. Both are under 4.5:1.
  - The rule is `.notice-text` in `src/lib/styles/kit/60-feedback.css` line 333. The offline notice uses the same rule.
  - Steps: 1) Sign in. 2) Fulfil `**/api/chat/stream` with a timeout error event. 3) Send a message.
  - Evidence: R/montage/s17-timeout-1440-2x2.png, R/mock/error-timeout-1440-en-dark.png, R/dumps/s17-colors.json.
- [minor] The "Waiting to send" bubble differs from other user bubbles.
  - Its text is 16px (normal bubbles 14px) with radius 8px (normal 6px). The label has no clock icon, which the mock has.
  - Steps: 1) Sign in. 2) Go offline. 3) Send a message.
  - Evidence: R/shots/s17-offline-1440-en-light.png, R/mock/error-offline-1440-en-light.png.
- [minor] The cut-off wording differs from the mock. The app says "The reply stopped partway." (HU "A válasz félbeszakadt."). The mock says "The reply stopped before it was finished."
  - The e2e `tests/e2e/server-update.spec.ts` asserts the app's wording.
  - Evidence: R/shots/s17-cutoff-1440-en-light.png, R/mock/error-cutoff-1440-en-light.png.
- [note] While a message waits offline, the composer shows Stop. The mock shows an idle Send.
- [note] The HU drop hint wraps at 390 and leaves "100 MB" alone on line 2. That is why the HU area is 128px.
- [note] The chip's meta line (for example "29 tok") appeared in 1 of 12 clean drops and was absent in the others after "Reading…". I could not isolate why, so I treat it as flaky, not a finding. The mock shows a size ("4 KB"), not tokens.
- [note] A phone cannot drag files. The 390 drop cells used synthetic `DragEvent`s.

## Composer on Home, in a chat and in a project: PASS
- At 1440 and 390 there is a slim field plus one chip row everywhere, with no overflow. At 390 the Connections and Incognito labels fold to icons, and the model name ends in an ellipsis.
- Placeholders are correct in EN and HU.
- Evidence: R/montage/places-{home,chat,project}-{1440-2x2,390-4x1}.png.
- [minor, out of the S13 to S17 slice] The project page puts the Instructions and Files chips above the composer. The mock has quiet links below. At 390 in HU "Utasítások · Nincs beállítva" wraps with a leading "·".
  - Steps: 1) Sign in. 2) Open project "Q3 Revenue Program" (id 96194351-ec62-4a02-b9b1-27e0d4965e31). 3) Switch to HU at 390.
  - Evidence: R/shots/places-project-390-hu-light.png, R/montage/places-project-390-4x1.png.

## Hungarian at 390, read at full size
- I read the chip row ("Csatolás", Kapcsolatok folded to an icon, model name ellipsised), the + menu, the command rows, the room card, and the three inline errors (timeout, offline, cut-off).
- Nothing is clipped except the Queued next buttons (the S16 major) and the project Instructions chip wrap.
- English that remains in HU mode is fixture or by design:
  - message text I typed, and model and provider names;
  - slash commands (`/model` and the rest);
  - the tool ids `run_python` and `document_extraction` in the degraded-tools banner;
  - the style name "AlfyAI";
  - the carried-draft headings "Goal:" and "Current State:" (listed above).

## Not verified
- **"Keep what's there" (the cut-off variant).** I could not reach it.
  - A plain text-delta stream cut off shows "The reply stopped partway." with Try again and Edit message. The partial text is dropped.
  - A cut with the server's own wire frames shows a generic provider error and no Keep button.
  - The path needs a turn the server does not hold. `tests/e2e/server-update.spec.ts` covers only the wording, and the runtime unit test covers Keep itself.
  - The mock chat topic's phone capture also lacks the open model guide, so I used the composer mock's guide.
- **A real model-written carry-over summary.** The fake control model cannot summarise. The success path ran on `rv-room-92b`, whose snapshot I edited in my slot database to cover all 8 messages. The plain 92% fixture gives the failure toast above.
- **Cost, speed, flags and privacy links** show my test metadata, not real provider data.
- Not checked: real touch devices, the soft keyboard, 844×390 landscape, and a native-speaker Hungarian review.
- **Connections with real accounts.** The review account has none. I mocked the accounts route, and also checked the nothing-connected state without the mock.

## Differences that are fine (fixture or environment)
- The degraded-tools banner ("Some capabilities are degraded: file production, run_python, document_extraction") on every page.
- The Atlas tile disabled with "requires Parallel web search configuration".
- Placeholder letter icons for providers. Model names "Review Model Chat", "Model 1" and "Northwind …" where the mock says "Alfy 1".
- The raw "microsoft" provider label in my mocked Connections data.
- "Summarized 6 earlier messages, saved 0 tokens." in the summary view, and the title "New Conversation" while a carry-over is pending.
- Sample message text, timestamps (06:26 against 15:05), and the English fixture messages in HU runs.
- Fallback sans font in headless Chromium.
- Scripts, shots, mock shots, montages and dumps are all under R (`scripts/`, `shots/`, `mock/`, `montage/`, `dumps/`).
