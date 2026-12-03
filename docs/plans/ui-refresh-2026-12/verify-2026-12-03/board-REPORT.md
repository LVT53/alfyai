# Walker "board": AlfyAI 3.0 (24a6ffd79), owner rows B1-B5 plus the Hungarian keyboard check

Agent ID: a906e0acf4b15da78 (taken from my transcript file name). Model: Sonnet 5.5 (claude-sonnet-5-5).
Slot: board, app http://127.0.0.1:5870. I changed nothing in the verify worktree (git status clean at 24a6ffd79).
FINDINGS.md was refused for subagents, so this message is the whole report.
Working notes: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/notes.txt. Scripts: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/scripts/ (run.mjs b1..b5, kb.mjs, refuse2.mjs, tidy5.mjs, show-probe.mjs, seed.mts). Re-run any cell with `node scripts/run.mjs <b1|b2|b3|b3legacy|b4|b5|b2refuse> --width=1440|390|320 --lang=en|hu --theme=light|dark`.

## Verdicts
- B1 Ask Alfy: PASS (2 minor)
- B2 Changes land: PARTIAL (everything works in every cell; on phones the ghost or the new block can sit under the Zoom chip or toolbar, and at 320 the bar title is clipped; 2 major)
- B3 Board notes: PASS
- B4 Board History: PASS (the row works in all 10 cells; 1 major on the phone preview's Restore button; the second Alfy change was written through the app's own service, see Not verified)
- B5 Keep your undo steps: PASS in all 10 cells
- Extra, Hungarian Board controls with the keyboard: PARTIAL (the geometry Codex claims is confirmed; controls fall under the composer when the visible height is about 364 px; 1 major)
- Counts: blocker 0, major 5, minor 10, note 8.
- Cells run: 1440 and 390, EN and HU, light and dark (all 8), plus 320 HU light and dark for every check, and 320 EN light for B2, the refusals and the keyboard control. I looked at 2x2 montages (EN light, EN dark, HU light, HU dark) at 390 for B1, B2, B3, B4, B5, and at 1440 for B2.
- Hungarian at 390 and 320: I read the toolbar, selection pill, mark popover, History rows, note pins, notices and toasts at full size. No real English is left in HU mode. What is English is fixture or model text (board title "Weekend board", scripted summaries such as "Tidied Saturday", the assistant reply "Changed the board.", the legacy thread text). My automatic "HU leak: Ask Alfy" hits at 390 and 320 are false positives: the match is my own test conversation title "B1 Ask Alfy" in the off-screen sidebar list (probe: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/scratch/probe-leak.mjs).

Common start used by every Steps list (CS): 1. Sign in at http://127.0.0.1:5870 as admin@local / admin123. 2. Set language and theme (PATCH /api/settings/preferences). 3. Start a new chat and seed the fixture board into it (scripts/seed.mts: saturday, photos, notes or sixnotes). 4. Open the chat, open the board in the side panel (artifact count button, then the board row). On a phone press the zoom chip's Fit button, because blocks at x >= 374 are off screen at 100%.
Scripted Alfy edits use the fake provider's board scenario: the message text "Fake model step: apply the scripted board change below. aid:<id>|board:<base64url {summary, ops}>".
Mock shots are in ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/ (rendered from mockups/board/index.html topics ask, landing, notes, history).

## B1 · Ask Alfy: PASS
CS (fixture photos: two Photo blocks, photo-selected and photo-other). Tap photo-selected, press Ask Alfy in the selection pill, send "make it smaller".
- 1440 EN light/dark, HU light/dark: pill "Ask Alfy | Note" (HU "Alfy megkérdezése | Jegyzet"), buttons 31.5 px high. Chip "Photo" (HU "Fénykép") sits above the composer (chip bottom 786 above input top 806). The stream request carries selection {artifactId, blockIds:["photo-selected"]}. The selected photo goes 340 to 240 board units, the other stays 340. The chip clears after send. Bar "Alfy changed 1 block / Made the photo smaller / 1 of 1 / Undo all / Done" (HU "Alfy 1 blokkot módosított ... Mind vissza, Kész").
- 390 EN/HU light/dark: pill buttons 44 px; the chip is a full-width 56 px bar above the 44 px input; same result.
- 320 HU light/dark: the labelled pill (263 px wide, 8 px from the edge) still fits; chip 296 px; same result.
- Findings: B1-a, B1-b below.

- [minor] After the Photo landing both photos carry the strong clay ring for about 3.2 s, although only one changed.
  Steps: CS with fixture photos; tap the left Photo block; press Ask Alfy; send "make it smaller"; watch the board for 4 s (node scripts/run.mjs b1 --width=1440 --lang=en --theme=light).
  Where: every cell, 1440, 390, 320, EN and HU, light and dark. The stored diff holds only photo-selected and the bar says "1 block"; after a reload only the changed photo rings. The log shows ringIds: [photo-selected, photo-other], pulsing 2.
  Expected: mockup ask, state "5 landed": one ringed block. Only a changed block carries a mark (SPEC 2.12).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b1/04-after-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-ask-5-landed-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b1-landed-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/b1-1440-en-light.jsonl
- [minor] At 1440 the "Photo" chip is a small content-wide box at the left of the composer; the mock draws a full-width bar (390 matches the mock).
  Steps: CS with fixture photos; tap a Photo block; Ask Alfy; look above the composer.
  Where: 1440, EN and HU, light and dark.
  Expected: mockup ask, state "2 chip".
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b1-chip-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-ask-2-chip-1440-en-light.png

## B2 · Changes land: PARTIAL
Two scripted tidies. (A) Four ops: move museum, edit dinner text, move lunch, remove the plan text. Result: 3 rings plus 1 ghost, bar "4 blocks changed". (B) The owner's literal wording, "four marked blocks and the ghost": move museum, edit dinner, move lunch, add a note "Brunch, 10:30", remove the plan text. Result: rings on note-lunch, note-museum, note-dinner and note-brunch (4) plus the ghost for text-plan, bar "Alfy changed 5 blocks / Tidied Saturday / 1 of 5" at 1440 and "5 blocks changed" on phones (HU "5 blokk módosítva").
- Mark popover (museum and ghost): the ghost popover reads "Tidied Saturday / Removed / Undo this change" (HU "Törölve / Módosítás visszavonása"). Undo on the ghost puts "Weekend plan" back (bar "3 blocks changed"). Phone shows it as a bottom card.
- I moved the museum myself, then pressed Undo all: lunch and dinner revert, the museum stays, and the bar says "Put back 2 blocks. Left 1 block you changed since." (HU "2 blokk visszaállítva, egy maradt, mert azóta módosítottad."). Same in all 10 cells.
- Done clears rings and ghost; the chat card reads "Changed 4 blocks of Weekend board / Show" (HU "4 blokk módosult").
- 1440 EN/HU light/dark: nothing covered; the ghost is dashed red with strikethrough like the mock.
- 390 EN: one-row toolbar; the new note (Brunch) sits partly under the Zoom chip. 390 HU: toolbar wraps to two rows, the ghost and the new note are under the toolbar or Zoom.
- 320 HU/EN: bar title clipped; ghost and new note under Zoom or toolbar.
- Refusals (mock states 6 and 7), verified in 1440 EN light, 1440 HU dark, 390 EN light, 390 HU light and dark, 320 HU dark:
  - An op naming a block that is not there gives the line "Left 1 block alone: nothing is at that position any more" with Show. Show gives "a new block: ...". HU "Egy blokk változatlan maradt: már nincs ott semmi" then "egy új blokk: ...". All ops refused gives "Left 2 blocks alone ..." with only Done, and no version is written.
  - An op on an existing block (kind mismatch) draws the dashed left ring on that block (board-ring--left, id note-museum). Show names it ("Museum, 14:00: a block cannot change type in place", HU "...a blokk típusa nem változhat meg helyben") and offers Ask again (HU "Újrakérdezés"). Pressing Ask again puts the block into the composer as the chip "Museum, 14:00". Done lets it go (dashed ring count 0). Buttons are 44 px on phones.
- Findings: B2-a to B2-e (major M2, M3, M5; minor m2, m3, m4, m9).

- [major] On a phone the floating Zoom chip or toolbar hides marks right after a landing; the new block and the ghost can be invisible (worst in Hungarian, where the toolbar wraps to two rows).
  Steps: CS with fixture saturday on a 390x844 touch phone; press Fit; send the five-op tidy (node scripts/tidy5.mjs --width=390 --lang=hu --theme=dark); wait until the bar says "5 blokk módosítva" and the rings rest; look at the lower board.
  Where: 390 HU dark (ghost under the Zoom level and Insert button, new note under the toolbar), 390 EN light (new note under the Zoom chip), 320 HU dark (ghost under the Zoom buttons, new note under the toolbar Redo). With the four-op tidy the ghost is fully hidden at 390 HU and 12 px clear at 390 EN. 1440 has nothing covered. The stepper pans to every mark, so only the first view is wrong.
  Expected: mockup landing, phone frames (marks and ghost visible above the one-row bar); owner row B2 "check ... the ghost for the removed one".
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b2tidy5-phone-390en-390hu-320hu.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/crops/b2-ghost-hu-vs-en-390-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-landing-1-landing-390-en-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/b2tidy5-390-hu-dark.jsonl (marks covered by floating controls)
- [major] At 320 the changes bar clips its title: "4 blokk ..." (HU) and "4 blocks ch..." (EN); the two-block landing in B5 reads "2 blokk ...". At 390 the same bar reads "4 blokk módosítva" in full.
  Steps: CS with fixture saturday on a 320x700 touch phone; Fit; send the four-op tidy (node scripts/run.mjs b2 --width=320 --lang=hu --theme=dark).
  Where: 320, HU (worse) and EN, light and dark. The two 44 px stepper buttons plus "Mind vissza" plus "Kész" leave about 90 px for the title.
  Expected: kit bar with a readable title, no HU text clipped (brief); mockup landing phone bar.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b2/03-landed-320-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b2/03-landed-320-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b5/03-landed-320-hu-dark.png ; compare ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b2/03-landed-390-hu-dark.png
- [major] At 320x700 the changes bar overlaps the docked chat card when the refusal notice wraps. In Hungarian the centre of the 44 px "Mutasd" (Show) button lands on the composer card, so a tap does nothing and "Újrakérdezés" (Ask again) is out of reach.
  Steps: CS with fixture saturday on a 320x700 touch phone; Fit; send ops "move note-lunch" plus "update_node note-museum data.kind=text" (node scripts/refuse2.mjs --width=320 --lang=hu --theme=dark); the bar shows the two-line notice; tap "Mutasd" at its centre. Probe: node scripts/show-probe.mjs --width=320 --lang=hu --theme=dark --variant=existing.
  Where: 320x700. The bar spans y 446.5 to 594.9 and the chat card y 573 to 630, a 22 px overlap. Probe at the Show button: 20% of its height hits the button, 50% hits div.composer-root, 80% hits div.composer-peek. EN 320: bar and card overlap by 19 px; the centre still works, the lower 11 px is covered. 390x844 is clear (bar bottom 709, card top 717).
  Expected: mockup landing, states 6 and 7: notice line with Show at the right and nothing under the bar.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b2refuse2-320-hu-dark-show-tap.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/showprobe-existing-320-hu-dark.jsonl ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/showprobe-existing-320-en-light.jsonl ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/showprobe-existing-390-hu-dark.jsonl ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/b2refuse2-320-hu-dark.jsonl
- [minor] The bar is built differently from the mock. The app draws two lines (regular title over a grey summary, stepper at the right); the mock draws one row with a bold title and an inline ellipsised summary and arrow icons. The refusal notice has no warning icon and no divider; "Show" sits next to the text instead of at the right edge; after Show the "Left 1 block alone:" prefix is replaced by the item text and the button still says "Show".
  Steps: CS with fixture saturday; send the two-op refusal tidy (node scripts/run.mjs b2refuse --width=1440 --lang=en --theme=light); press Show.
  Where: 1440 EN light (same structure in all cells).
  Expected: mockup landing, states 1, 6, 7; kit README bar.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/crops/b2-bar-compare-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/crops/b2refuse-bar-app-vs-mock-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b2refuse-1440-en-light-app-vs-mock.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-landing-6-a-refusal-1440-en-light.png
- [minor] After Undo all leaves one block, the app keeps the full review bar (1 block, stepper, Undo all, Done) and adds the "Put back 2 blocks. Left 1 block you changed since." line; the mock shows a single notice bar with Done.
  Steps: CS with fixture saturday; send the four-op tidy; drag the museum yourself; press Undo all.
  Where: all cells (1440 EN light compared).
  Expected: mockup landing, state "9 undo all left one".
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b2-undo-all-left-one-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-landing-9-undo-all-left-one-1440-en-light.png
- [minor] At 390 HU the board toolbar wraps to two rows with the Ask Alfy sparkle alone on row 2 (EN at 390 is one row; 320 EN also wraps). It also pushes the Zoom chip up over content (see the first major above).
  Steps: CS on a 390x844 touch phone, HU; open the board; look at the toolbar.
  Where: 390 and 320, HU.
  Expected: mockup landing, phone frame "2 tap a block": one floating toolbar row.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b2/03-landed-390-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-landing-2-tap-a-block-390-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b2-03-landed-390-2x2.png
- [minor] When every op is refused the bar's first row is empty except Done; the notice sits alone in the second row.
  Steps: CS with fixture saturday; send ops that move "ghost" and "phantom" (node scripts/run.mjs b2refuse).
  Where: 1440 and 390, EN and HU.
  Expected: a bar that says what happened without an empty row (no mock state for this case).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b2refuse/04-left-all-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b2refuse-390-320-hu-dark.png
- [minor] Hungarian docked chat card: "Beszélgetés megnyitása" takes so much width that the assistant preview is clipped at 320 ("Alfy: Changed t..."); EN "Open chat" fits.
  Steps: CS on a 320x700 touch phone, HU; land any change; look at the card under the bar.
  Where: 320 HU (390 HU wraps to two lines but fits).
  Expected: HU text not clipped (brief).
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b2/03-landed-320-hu-dark.png

## B3 · Board notes: PASS
CS with fixture notes (the Saturday board plus legacy comments). Select the museum note, press Note, type "Book it?", Save.
- 1440 EN/HU light/dark: the corner pin is 22 px with a 44 px hit area, centred on the block corner within 0.5 px; the header says "Notes 1" (HU "Jegyzetek 1"); the card has Edit and Delete (38 px with a pointer, 44 px on touch). Edit saves "Booked it."; Delete gives the toast "Note deleted. Undo" (HU "Jegyzet törölve. Visszavonás"), and Undo brings note and pin back.
- Legacy thread (resolved, with Alfy's reply): the card shows "Alfy, earlier: 14:00 is fine ..." (HU "Alfy korábban:"); header "Notes (4)"; the note on a missing block folds into "Notes on removed blocks (1)" (HU "Törölt blokkok jegyzetei (1)") with "The block this note was on is gone." (HU "A blokk, amelyhez ez a jegyzet tartozott, eltűnt.").
- 390 and 320 HU: the Notes sheet reads "Saját jegyzeteid ezen a táblán. Alfy nem olvassa őket." (hyphenates "ol-vassa" at 390, fine); Edit and Delete are 44 px; no clipping; pin label "Jegyzet a táblán: ...".
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b3-05-note-saved-390-2x2.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b3/05-note-saved-320-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b3legacy/03-legacy-card-320-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b3/07-note-deleted-toast-320-hu-dark.png
- Findings: only note-level items (n6 below).

## B4 · Board History: PASS (live first change, second change through the service)
CS with fixture history (= saturday). First change: museum moved (scripted tidy through chat). Second change: lunch moved and dinner text edited, written with the app's own service (applyArtifactOps), then reload. Open History (clock button).
- 1440 EN/HU light/dark: the History column shows "Alfy changed 4 blocks / Dinner at half past eight / 1 changed · 3 moved" (HU "Alfy 4 blokkot módosított ... 1 módosítva · 3 áthelyezve") as one folded moment with two steps; each step has "Undo this change" (HU "Módosítás visszavonása"). Undo on the older step ("Moved the museum later") put the museum back to (420,40) and left the newer change; a new top row reads "You undid Alfy's change “Moved the museum later” / Now / 2 moved". With blocks changed since, the row says "These blocks changed since. Use Restore." and does nothing.
- 390 EN/HU light/dark and 320 HU: same, in the phone sheet; History rows read in full in HU, no clipping; the rail's Undo buttons are 32 px tall (finding below).
- Findings: M4 (major), m5, m7, m8, n1.

- [major] Phone History preview: the footer's "Restore this version" is a narrow button beside the prev/next arrows. EN wraps to three lines at 390. HU wraps to four lines with hyphenation ("E válto-/zat/vissza-/állítása"), and at 320 breaks mid-word ("E vál-/tozat/vissz aállí-/tása").
  Steps: CS with fixture history on a touch phone; make two Alfy changes (node scripts/run.mjs b4 --width=390 --lang=hu --theme=dark); open History; tap the older "Alfy 2 blokkot módosított" row; look at the footer.
  Where: 390 and 320, HU (EN 390 also three lines), light and dark.
  Expected: kit button on one line or on whole words; SPEC 2.12 "Restore this version"; mockup history rows put "Preview" and "Restore this version" as text buttons.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b4/04-older-selected-390-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b4/04-older-selected-320-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b4-04-older-selected-390-2x2.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-history-2-undo-older-390-en-light.png
- [minor] Phone History rail "Undo this change" buttons are 32 px tall (121x32 EN, 160x32 HU at 390), below the 44 px touch size used elsewhere (bar buttons are 44).
  Steps: as above; measure the rail buttons.
  Where: 390 and 320, EN and HU.
  Expected: 44 px touch targets (SPEC, kit); the mock pills are also small, so this is a judgment call.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/b4-390-en-light.jsonl ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/b4-390-hu-dark.jsonl ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b4-03-history-390-2x2.png
- [minor] The Hungarian History help line (shared key artifacts.history.helpTouch, shown at 390 and 320) says "Alfy módosításánál a Visszavonom csak azt az egy módosítást vonja vissza", but no control on the Board says "Visszavonom" (the Document review's label); the Board's buttons read "Módosítás visszavonása" and "Mind vissza". EN says only "Undo", which matches.
  Steps: CS; open History in HU; read the footer note.
  Where: 390 and 320 HU (and 1440 HU).
  Expected: copy that names the controls the Board shows.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b4/03-history-390-hu-dark.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b4-03-history-390-2x2.png ; /Users/lvt53/.claude/worktrees/alfyai-verify-3-0/src/lib/i18n/artifacts.ts line 2011
- [minor] No success toast after History's "Undo this change". The mock shows a green "Undid Alfy's change" toast (board.js line 1209); the app only adds the new top row (HistoryMode.svelte calls showToast on no success path of the undo).
  Steps: CS; two Alfy changes; open History; press "Undo this change"; watch for a toast.
  Where: all cells.
  Expected: mockup history, states 1 and 2 (toast "Undid Alfy's change"); SPEC lists no toast, so this is a mock-versus-build difference.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b4-mock-undo-states-vs-app-390-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-history-1-undo-newest-390-en-light.png

## B5 · Keep your undo steps: PASS in all 10 cells
CS with fixture saturday. Drag the dinner note yourself (toolbar Undo becomes enabled), then send a scripted change that moves the museum and the plan text. Press the toolbar's Undo.
- Result in 1440 EN light/dark, HU light/dark, 390 EN/HU light/dark and 320 HU light/dark: after the landing the toolbar Undo stays enabled; after Undo the dinner note is back at (420,200) while the museum (470,80) and the plan (480,350) stay as Alfy left them; the bar still shows the two Alfy changes; Redo puts the dinner move back.
- Toolbar Undo is 36 px with a pointer and 44 px on touch.
- Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/b5-390-hu-dark.jsonl ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/b5-03-landed-390-2x2.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b5/04-after-undo-320-hu-dark.png

## Extra: narrow Hungarian Board controls with the on-screen keyboard: PARTIAL
Setup: fixture sixnotes (six notes plus a text block). Touch phone, HU, light and dark. Select Note 6 (and the text block), start editing (the touch double tap does not start editing in this emulation, so I used the pencil in the block's toolbar), then model the keyboard by shrinking the viewport height by 336 px (page.setViewportSize), and a second model with a fake window.visualViewport (height shrinks, layout viewport stays) plus a drawn keyboard slab. Scripts: node scripts/kb.mjs --width=390 --lang=hu --theme=dark --mode=android|ios --block=note-6|text-1 [--only=ask|note] [--keyboard=<px>].

Codex's VISUAL-REVIEW.md "Compact controls > Board keyboard" claims, checked with my own numbers (390x844 minus 336 = 508 visible; 320x700 minus 336 = 364 visible):
- "Edited note ended 16 px above Zoom at both widths": CONFIRMED. Node box bottom to Zoom top is exactly 16.0 px at 390 and at 320 (both keyboard models). The textarea itself is 39.2 px (390) and 31.6 px (320) above Zoom.
- "Camera x and zoom unchanged": CONFIRMED. 390: x 56.3873 and zoom 0.630058 before and after, only y moves (40 to -177.5). 320: x 67.1676 and zoom 0.421965 unchanged (y 40 to -72.7).
- "Labelled pill when it fits, else a 44 px trigger beside Zoom": CONFIRMED. Without the keyboard the pill is 263x52 with Ask Alfy 157x44 and Note 88x44; with the keyboard up it collapses to a 44x44 trigger at (8, 280.5), left of the Zoom chip. Every toolbar, Zoom and pill button is at least 44x44 ("smaller than 44: none").
- "Opens the shared menu with both localized actions": CONFIRMED where the trigger is tappable: items "Alfy megkérdezése" and "Jegyzet", 44 px tall.
- "Escape returns focus to the trigger": CONFIRMED at 390 and 320 (focus = button[canvas-selection-overflow] "Kijelölés").
- "Taps opened the note editor at 320 and attached the note to Ask Alfy at 390": CONFIRMED at 508 visible height (the editor opened, and Ask Alfy put the chip “Note 6” above the composer, at 390 and at 320).
- "Nothing covers the edited text": CONFIRMED. At small fit zoom (0.42 to 0.63) the node's connection or resize handle sits on top of the textarea's centre (elementFromPoint), see n5.
- What does not hold is the situation with a short visible height (major below).

- [major] With the keyboard up and about 364 px of visible height, the Board's own controls fall off or under the docked composer. The toolbar is off screen (its two rows span y 334.5 to 434.5, the visible bottom is 364), the Zoom chip is fully covered by the composer's textarea and send button, and the 44 px selection trigger's centre is covered by the composer (only its upper edge is tappable, so Ask Alfy and Note work only by hitting that edge). It depends on visible height, not width: 390x364 fails the same way as 320x364, while 390x508 and 320x508 pass every check above.
  Steps: CS with fixture sixnotes on a touch phone, HU; tap Note 6; press the pencil in its toolbar; shrink the viewport (320x700 to 320x364, or 390x844 to 390x364; node scripts/kb.mjs --width=320 --lang=hu --theme=dark --mode=android --block=note-6 --keyboard=336 or --width=390 --keyboard=480); try Zoom, the toolbar and the trigger.
  Where: 320 with 364 visible (HU dark and light, EN light control) and 390 with 364 visible (HU dark); both keyboard models. Real small phones (320x568, 375x667) with a keyboard leave about 310 to 370 px, so this is not exotic. 390x844 and 320x700-192 (508 visible) pass.
  Expected: the VISUAL-REVIEW claim "toolbar, pill or 44 px trigger, Zoom, Ask Alfy and Note stay reachable"; the mockup has no keyboard scene.
  Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/montages/kb-visible-height-pass390x508-pass320x508-fail320x364-fail390x364.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/kb-android-k336/03-keyboard-up-320-hu-dark.png (fails) ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/kb-android-k480/03-keyboard-up-390-hu-dark.png (fails) ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/kb-android-k192/03-keyboard-up-320-hu-dark.png (passes) ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/kb-android-k336/03-keyboard-up-390-hu-dark.png (passes) ; logs: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/kb-android-note-6-320-hu-dark-k336.jsonl , ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/kb-android-note-6-390-hu-dark-k480.jsonl , ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/kb-android-note-6-320-hu-dark-k192.jsonl , ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/kb-ios-note-6-320-hu-dark-k336.jsonl

## Differences that are fine
- Fixture content: "Weekend board" and the Saturday frame instead of the mock's Balaton board, photo and chart; empty Photo blocks ("No photos in this block."); scripted summaries in English; the fake model's English reply "Changed the board." in HU runs (the model chooses the reply language); the legacy comment text.
- The "Some capabilities are degraded" banner and the occasional console 503 come from the review server's tool-health probe, not from the Board; no page errors in any run.
- Mock chrome (topic tabs, Options, device frame, page shell) versus the real chat chrome ("This chat" or "Vissza" header, Notes, Download, Delete, "Svelte Flow" attribution).
- The stepper hides when only one block changed; stepper arrows are chevrons.
- The History keeps ruling 76's folded moments with steps (mock draws flat rows with per-row Preview and Restore links).
- The composer in the Board pages is the real one (SPEC 2.3/2.4), not the mock's stand-in.
- Dashed amber ring for a block Alfy left alone, dashed red ghost for a removed block.

## Not verified (with reasons)
- A second chat turn landing live on the same board. The fake provider uses constant tool-call ids and the app keys landings by call id (alfy-activity.ts:227, review-controller.svelte.ts), so a second turn on the same board is stored correctly but not shown live (reload shows it). B4's second Alfy change was therefore written with the app's own service (scripts/alfyops.mts); History and Undo are verified, the second live landing is not.
- The stale refusal ("you changed it after Alfy looked at the board", mock state 6 text) and "Kept your version of N blocks" (mock state 8). They need a reader save between the model's read and write, or unsaved typing in an open note at the landing. Racing a PATCH save against Send at 0, 80, 250 and 600 ms gave either no conflict or a save after Alfy's write; the fake provider's board scenario has no hold. Other refusal reasons (unknown block, kind mismatch) are verified above.
- The failed-Ask "Try again" line (mock note, comments path) and anything outside rows B1 to B5.
- Real touch behaviour: double tap to edit (the emulation does not turn two taps into a dblclick; the pencil path works), and a real on-screen keyboard (modelled only, as Codex notes).
- Motion: the "Alfy is arranging the board" state and the ring pulse timing under normal motion (all comparison shots use reduced motion; the pulse rest at about 3.2 s was observed).
- Many-block stepper (more than 5), long labels, 999+ counts.
- 320 EN dark and 320 EN light for B1, B3, B4, B5 (320 HU light and dark were run for every check, 320 EN light for B2, the refusals and the keyboard control).
- A tap on the textarea centre at small fit zoom, where a handle covers it (n5).

## Notes (counted)
- [note] n1. History folds two Alfy changes made seconds apart into one "Alfy changed 4 blocks" moment with two steps; the mock shows flat rows with per-row Preview and Restore. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/shots/b4/03-history-1440-en-light.png ; ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/mock-states/mock-history-0-initial-1440-en-light.png
- [note] n2. Harness: constant tool-call id in the fake provider (see Not verified). Code: tests/mocks/ai-provider/openai-compatible-provider.ts (CANVAS_EDIT_CALL_ID).
- [note] n3. The composer stays about 220 px tall and empty after sending the very long scripted marker message in B2; after the short message "make it smaller" in B1 it returns to one line (shots/b1/04-after-1440-en-light.png). Harness artifact, composer is outside my rows.
- [note] n4. Touch double tap does not start editing under isMobile emulation; the node toolbar's pencil does (44 px).
- [note] n5. At fit zoom 0.42 to 0.63 elementFromPoint at the centre of the editing textarea returns a node handle (svelte-flow__handle or resize control). I did not test a real tap; caret placement by tap may be affected. Evidence: ~/.claude/worktree-archive/verify-3-0-24a6ffd79-2026-12-03/visual/board/logs/kb-android-note-6-390-hu-dark-k336.jsonl (textareaTop).
- [note] n6. Note Edit and Delete are 38 px with a pointer at 1440, 44 px on touch; the toolbar Undo is 36 px with a pointer.
- [note] n7. Hungarian leak probe: no real English; the only hits were my own conversation title (see Verdicts).
- [note] n8. Codex's keyboard claims are confirmed at 508 visible height (table above); the short-height failure is the finding.

## Counts by severity
blocker 0 · major 5 (hidden marks on phones; 320 bar title clipped; 320 Show covered; phone Restore button wrap; short-height keyboard) · minor 10 (both photos ring; 1440 chip; bar layout and refusal notice; Undo-all-left-one bar; 390 HU toolbar wrap; empty first row when all refused; HU chat card label at 320; rail Undo 32 px; HU help text names Visszavonom; no Undo toast) · note 8.
