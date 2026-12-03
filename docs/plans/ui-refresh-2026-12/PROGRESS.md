# UI refresh progress

Local integration branch `codex/ui-refresh`. Slice acceptance and dependencies are in [PLAN.md](PLAN.md).

**Current working rules (owner, quota-saving mode).** At most two Sol workers. One isolated slice per worktree, small local commits with deletion inventories. Read only the slice and targeted source/rule ranges. Use typecheck, slice unit tests and focused checks of changed behavior; run only affected cases when a known failure needs verification. No more grouped gates. Run the full release gate once at the end, including pinned Fallow, and validate both dictionaries. One English/light visual comparison per surface group at desktop and phone; dark and Hungarian at Z2. Keep the final acceptance and difference list. Nothing ships.

**Final handoff requested by owner.** After all 54 slices, the full release gate and final mockup walk, post a note to Claude requesting independent full end-to-end verification of the exact local integration SHA. Include the gate evidence, visual differences, acceptance checklist and limits. Record delivery here.

**Current handoff.** 54/54 slices complete locally. Release and visual verification passed on 24a6ffd79106368cf857af4e4b840da5e08d1fbf. OWNER-REVIEW.md has all 54 acceptance checks, VISUAL-REVIEW.md records differences, and CLAUDE-HANDOFF.md requests an independent full end-to-end verification. Owner review remains open.

| Slice | State | Commits | Gate | Owner question |
| --- | --- | --- | --- | --- |
| K1. Tokens, layers and Soft buttons | done | fc41ee41d through e8f2da6c2; merged at 24c96603a | Post-merge gate passed in 4m24s: 11,373 unit tests passed, 5 skipped; 170 browser tests passed; typecheck 0/0, build clean, Fallow unchanged. Logs: /private/tmp/alfyai-ui-refresh-integration-k1/run-EGOjHx | — |
| K2. Fields | done | 6dbc5f50a; merged at ace915675 | Post-merge passed in 3m15s: 7,133 unit tests passed, 1 skipped; 132 browser tests passed; typecheck 0/0, build clean, Fallow unchanged. Logs: /private/tmp/alfyai-ui-refresh-integration-k2/run-TwUiRB | — |
| K3. Segmented control, switch, chips, count badge, tooltip | done | aff7e7421; merged at d6b9c8d55 | Post-merge passed in 7m40s: 30,998 unit tests passed, 10 skipped; 145 browser tests passed; typecheck 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-k3/run-aKPDeD | — |
| K4. Menus, popovers, trays, sheets | done | 5754a1a8d through d18189fb9; merged at 174aadf88 | Post-merge passed in 6m45s: 31,000 unit tests passed, 10 skipped; 134 browser tests passed (including streaming and dialog focus), typecheck 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-k4/run-vBRYNm | — |
| K5. Dialogs, sheets, confirms | done | f758faaf3; merged at 530852d41 | Post-merge passed in 3m02s: 7,840 unit tests passed, 1 skipped; 83 browser tests passed; typecheck 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-k5/run-PhNxOM | — |
| K6. Toasts | done | 9ce2e01f0; merged at b3dfe0480 | Post-merge passed in 3m36s: 11,394 unit tests passed, 1 skipped; 70 browser tests passed; typecheck 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-k6/run-m9ixPb | — |
| K7. Lists, tables, tiles, toolbars, tab strip, inline edit; empty, loading, error states | done | f9ce312b5; merged at c289ba360 | Post-merge passed in 2m14s: 5,608 unit tests passed, 1 skipped; 37 browser tests passed; typecheck 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-k7/run-uaRZLR | — |
| K8. Section index | done | 004922809; merged at fb42fbc4f | Post-merge passed in 7m41s: 31,019 unit tests passed, 10 skipped; 207 browser tests passed; typecheck 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-k8/run-JLs5s2 | — |
| X1. No browser pop-ups | done | b9674d659; merged at 110113fda | Post-merge passed in 5m28s: 12,231 unit tests passed (1 skipped), 254 browser tests passed, check 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-x1/run-p2bTZV | — |
| X2. System notices | done | d8d37fe42 + ebeed5c0f; merged at 4c3f1595e | Post-merge passed in 4m05s: 12,169 unit tests passed (1 skipped), 126 browser tests passed, check 0/0, clean build and Fallow. Logs: /private/tmp/alfyai-ui-refresh-integration-x2/run-xDbDAm | — |
| S1. Sidebar | done | 581a78ad5; merged at ce9e6d5de | Post-merge run-b0D3QV passed: 205 browser, 10,956 unit passed and one skipped, clean check/build, Fallow baseline | — |
| S2. Phone header and drawer | done | f659e294e; integrated 4a3a4dc64 | 257 focused units, check 0/0. Drawer keyboard and fresh-incognito draft preservation passed in run-XjfCX5. Both outstanding group assertions belong to S13. | — |
| S3. Project page | done | 264c603eb; integrated f33564458 | Check 0/0, 118 focused units; desktop and phone EN/light comparisons at /private/tmp/alfyai-s3-visual. Project acceptance specs passed; c9dc21279 retains ordinary delete API call, 74/74 store tests passed. | — |
| S4. Settings: one page | done | 3e172d338; integrated at 5478342b5 | Branch fixes passed 21 focused browser cases, both Analytics captures, 139 overlap unit tests and static checks. Post-merge run-W80iDF: all static gates passed, 11,259 unit passed/one skipped, 225 browser passed/three skipped/three failed. Both Analytics captures passed. Corrected at c2bc8da53, integrated at a3f5cbefe; three focused cases passed. Corrected post-merge run-b1QIgU: 228 browser passed/three skipped, no flaky; one unrelated deploy test exhausted its timeout across three shell fixtures. Separated those three fixture cases at 9ab8d9518, 116/116 focused passed. S4 coverage passed in run-XjfCX5. | — |
| S5. Settings: Account | done | 2db32c2ec; integrated caa617c42 | Check 0/0 and 176 targeted tests passed. Six corrected UI-kit viewport cases passed on the grouped build (85c290b7f); typecheck 0/0. | — |
| S6. Skills manager (Settings › Assistant › Skills) | done | ff2dd83a2; integrated f2fe366d5 | 173 focused tests, check 0/0. Release-wide checks pending. | — |
| S7. Your activity (and the shared data pieces) | done | d21f467df; merged 9e4bcb4ef | Check 0/0, 288 focused tests passed. Period retention browser test in release gate. | — |
| S8. Administration: its own page | done | af8ec0f6b, 376c61703; merged d8d8c21a8 | Check 0/0, 73 focused units passed. Fallow baseline restored. | — |
| S9. Administration: Users and Campaigns | done | a7e2623b4; merged 9711ec052 | Check 0/0, 148 focused units, 13 Chromium cases plus two final checks for Hungarian phone layout and cross-pane Undo. | — |
| S10. Admin Analytics | done | bd0a85049; merged 92abfc31b | Check 0/0, 138 focused units + 32-component rerun, three Chromium cases, Fallow baseline. English/light mockup compared desktop/phone. | — |
| S11. Knowledge Base: the Documents toolbar | done | 3551c456c, 754957f3a, c1bff4d26 | Corrected project facets, bounded Show more, Back and legacy page links. Verified against 425 items, including one-request restore bound on deep links. Full branch gate run-7Lzn8f passed 31,019 unit and 259 browser; ten skipped in each. Reconciliation cc333f909 passed all five affected captures/allowance cases. Integrated 5c29bc29a. S11 coverage passed in run-XjfCX5. | — |
| S12. Knowledge Base: rows, selection, Table view | done | c84dc98e2; integrated 327e6eaae | 291 focused units, check 0/0. Selection and server-backed sorting verified at 1440/390. Four delete cases fixed and three Documents/Pictures browser regressions passed on the integrated build. | — |
| S13. Model chip and model guide | done | a2af1b2f5; integrated 0b00f84fc | 601 focused tests and check 0/0. Grouped gate run-XjfCX5: spotlight count and keyboard sequence still expect the pre-S13 guide. Assertions corrected in 3ca70a2b4, integrated 6f05dbd2f. Four focused unit tests passed; corrected keyboard case passed in run-LFqhmW. | — |
| S14. Room used: the Meter card | done | 279347473, 4cee7339a; merged 948919c51 | Check 0/0, migration + build passed, 555 focused units and 27 Chromium cases. | — |
| S15. Composer: field, chip row, Send and Stop | done | 41e534f45, integrated bf3828d7e | Toolbar, keyboard and narrow-layout checks. Final integration also covers mobile 44px Send and Tools and deterministic keyboard focus return. Deletion inventory below. | — |
| S16. Composer menus, trays and follow-ups | done | fe390da3a; merged c89f0e5d3 | Check 0/0, 450 focused units, build, eight Chromium cases passed. | — |
| S17. Chat errors in the thread, and the drop area | done | c368b6e49, 739f685f6, 7b9e8ccf7; merged 6731fb5d0 | Inline error, offline send-once and drop passed focused units/browser. Phone group comparison found S16 portalled menu teardown removed sibling controls. Focused Chromium proves controls and focus survive Escape/touch dismissal after 7b9e8ccf7. Keep retains the partial in-session, without sending or claiming persistence. | — |
| S18. File card in chat | done | c19e9984d; merged 36fd9cd6c | Check 0/0; 11 affected suites passed across focused runs. Phone 44px targets covered by release spec. | — |
| S19. File panel and viewer | done | a2bfa1387, 7aede1d33; merged 6762d3d13; 2f2383d4d, c29a5b66f, bf656053a | Independent viewer work complete: 448 and 344 focused unit passes, 10 report and two PDF browser cases. Isolated script-free HTML uses outside controls; all other applicable surfaces support gestures. History: 219 focused tests, 91 final targeted cases, Chromium restore/Back/original bytes, clean check/build/chunks/Fallow. Deleted previous version chips, toggle, styles, keys and superseded assertions; grep clean. | Owner approved Restore for generated files only. Preserve every original and keep uploads single-version. |
| S20. Search palette | done | 56ae63b61; integrated 97ed63fb7 | Merge check 0/0, 305 focused tests. Corrected sheet and six Search browser regressions passed on integrated build; real Upload and Memory clicks verified. | — |
| S21. Welcome and release slides, and the picture lightbox | done | 0b874c5d1; merged 4806a3a2e | Check 0/0, 234 focused units, build/chunk check; 28 targeted browser cases and Guide smoke passed, 9 pre-existing reel skips. Desktop/phone EN light compared. | — |
| S22. Home | done | f7142b61e through b24e94d50; integrated 8f1b05149 | Check 0/0, build, 36 Home/project/incognito browser tests incl genuine 1440/390 comparison, glide/reduced motion and pre/post-first-send guards. Separate Room drawing registry fix a090c39fc. | — |
| D1. Ask Alfy through the composer | done | 24f4c35aa | 946 focused tests, 8 Chromium, 0/0 check, clean build/Fallow, i18n 100%. Removed Ask box, quick phrases/styles/seven keys and cross-page mailbox. Phone keyboard simulated. | Ask Alfy is source-chat only; title and passage travel in normal message text. Owner can overturn. Guide in D3. |
| D2. Notes | done | da136712b | 248 unit, 12 Chromium, check 0/0, clean build/Fallow and i18n. Removed Document model replies, inline @Alfy, filters, narrow drawer, unused strings and old assertions. R17 scoped edit/delete routes; resolved threads retain earlier text. | — |
| D3. Changes land: direction A | done | 44777e892 | 365 focused tests, EN/HU phone Chromium, check 0/0, clean build/Fallow. Retired review strip, replaced review actions/indicators and obsolete assertions. ad0534cf4 added 4 Chromium checks: held request, real 409, overlapping typing preserved, one rebased save, and card widths within 1 CSS px at 1440/390. Unsent timer covered by 16 autosave unit tests. Words, refusal, popover and acknowledgement verified. | — |
| D4. History: one phrase, and Undo this change | done | 3eb886a97 | 95 focused tests, five Chromium, check/build/Fallow/i18n passed. Removed Document-only review affordance, waiting dots and status badges; shared labels retained where used. Changed parts and legacy snapshots without stable IDs use Restore. No expiry on guarded Undo. | — |
| D5. Small fixes in the Document | done | 011e92630 | 261 focused tests, 11 Chromium, check/build/Fallow/i18n passed. Reproduced immediate reload loss then verified fix. Removed duplicate note heading, superseded selection/bar styles. Visual differences documented /tmp/alfyai-d5-visual/comparison.md. History Restore stays in preview; real shell, phone History modal and paged rail retained. | — |
| B1. Board: Ask Alfy through the composer, with the selection hint | done | bd0f89326 | 35 Chromium passed including 240px selected photo vs 340px peer and mobile composer. Clean check/build/chunks. 63 merged bilingual request tests passed (e76321374). Removed Ask comment-prefill, whole-board and scope state, old arranging CSS/strings and superseded tests. | — |
| B2. Board: a change lands (direction A) | done | b29a39c48 | 236 focused units, 37 final affected tests, typecheck 0/0 and chunks pass. Browser verified ghost/reload/close, ring tap, partial Undo all and reader-only merge. All affected cases passed across diagnosed reruns. Removed pill, Keep/Redo UI/strings, refusal/notice UI, old specs, review undo response and list badge. Card keeps actual changed-block count. | — |
| B3. Board: notes | done | c8a8a7b20 | 333 focused tests, 32 Chromium scenarios, final check 0/0, clean build/chunk guard and changed TS lint. Deleted old comment card/composer/thread and list styles, numbered pin helpers, reply/resolve APIs, obsolete keys and tests. Existing notes retain their anchors and earlier replies. | — |
| B4. Board: History | done | fc4791a9c | 141 focused units, 4 final Chromium, clean check/build/chunks. History derives old counts and guards every intervening version. Removed Review callback/link/key, waiting dot/status copy, duplicate ghost/ring styles and Document-only orchestration. | — |
| B5. Board: your undo steps survive a landing | done | 1b033efb6 | 104 focused tests, 26 Chromium, check/build/chunks pass. Removed whole-board snapshot storage and history reset; disjoint moves survive Undo/Redo, overlapping steps drop. Board group compared 1440/390 EN light; fixed mobile Notes Close and privacy text. Fixture/camera and existing History preview differences, phone emulated. Evidence /tmp/alfyai-b5-walk. | — |
| P1. The public family, and the language you chose | done | 19fdac86f; merged 0cec17da2 | Check 0/0, 183 focused units, build, real Magyar click retaining sign-in params and reload; fresh no-JS context English. | — |
| P2. Sign in | done | d06618186; merged d8db80ce2 | Check 0/0, 205 targeted units, 34/34 Chromium cases, warning-free build. | — |
| P3. Errors | done | dfa5aebea, ac418629b, 02fc7575d; merged 918a7a8e0 | Fixed SvelteKit streamed error status and phantom phone chat header. Home 200, missing app/chat/project 404 verified without redirects. 122 focused units, 5/5 browser, check 0/0. | — |
| P4. About and Privacy | done | f2db58a1c; merged 14752c1ff | Approved layout done: check 0/0, 158 focused units, build, 3 public-page and 11 sign-in browser tests. Current published text and date retained. R22 still separate. | New privacy wording awaits approval (R22). |
| H1. Less to cloud models: no email, helpers at home | done | 1c9124d64 + 8b666f3f1; merged at 00a182011 | Post-merge passed in 6m53s: 31,026 unit tests passed (10 skipped), 102 browser tests passed, check 0/0, build clean, Fallow unchanged. Logs: /private/tmp/alfyai-ui-refresh-integration-h1/run-UxaOtL | — |
| H2. Providers that keep no data | done | 3a3cf1e31, ed3e6e530, 24e4be441; merged a1734973b | 520 focused units, migration/build/check and 3 local browser cases. Generated-output replay corrected; 195 targeted tests incl actual marked/unmarked streaming wire requests passed, check 0/0. | — |
| H3. Private processing on by default | done | e3be9f0b0, e568eec12; partial integration 84e629068 | New accounts on, explicit off persists through reload and two db:prepare runs, 123 focused tests, check 0/0. Automatic approval review rejected migrations changing ambiguous existing off values. | Owner confirmed existing settings stay as saved, including the former default off. Only new accounts default to on. |
| H4. Disconnecting revokes access | done | 89ecf6b4c | 198 unit, 33 browser, check 0/0, clean build and Fallow. Removed generic disconnectConfirm.message EN/HU and pinnedGet name; grep clean. | Google verified with a stub. Immich keys with current scopes need manual removal. GitHub reports request accepted. |
| H5. OwnTracks: only your own devices | done | 98d039df2 | 231 unit tests, 3 Chromium cases, check 0/0, migrations/build/Fallow passed. Removed unfiltered recorder queries, ownership-only binding helpers, stale home overwrite and NUL separator. | Existing connections need assignment and reconnect; labels/home survive. Recorder stubbed. |
| H6. What is deleted is gone, and the words are true | done | 63e4226eb | 372 focused tests, 2 Chromium cases, 0/0 check, clean build/Fallow/migrations/db:prepare. Removed Sentry replay options/config, title snapshot writes, terminal expired payloads, stale dialog/archive claims and removed-memory journal/cache text. | New explicit removals redact their own records. Historical completed removals and ambiguous independent evidence remain. R22 draft awaits approval and production retention confirmation. |
| Z1. The rules, and the check | done | a91a62f47 | 50 focused tests, check 0/0, targeted Biome/TS passed. Added/stale baseline probes failed as expected. Baseline 721 across 69 files: 590 restyles, 92 reserved-class definitions, 39 hex, zero dialogs/layers. Folded duplicate X1 detector loop into full scan and replaced first-media-block assumption. | — |
| Z2. Sweep and release gate | done | 452403f2d, 33e41c733, d20282d0c and follow-ups through 24a6ffd79 | All release gates passed in 15m28s. 30,508 Vitest and 1,812 Chromium passed, zero browser failures or flaky cases; 10 and 77 skipped respectively. Final visual walk 528/528 app, 488/488 references. Baseline 721 to 187; Z2-SWEEP.md records remaining reasons and the cleanup inventory. | R22 retains published text pending separate approval and retention confirmation. |

## Home ownership until S22

Design commit `6298615cd` adds SPEC §2.15 and PLAN S22. Keep the greeting and weekly bars, project cards, running line, admin tool-health strip and incognito button in their current Home implementation until S22. S3 edits project mode only. S22 removes Home’s recent-chats row and “All conversations ›”, redesigns the cards with the kit and moves incognito into the composer chip row. Keep the phone header mask per PLAN. Home mockup and kit commits `d20ea2532`, `fe5468ed1` and `f1aebf9a5` are integrated. Build S22 against `mockups/home/` and kit README §§7.5–7.5a (home-stage, stage--incognito, week, project-card and running-line). Center the entire block on desktop and phone; ease back to center when a part appears or disappears, reposition immediately under reduced motion, and top-align and scroll when taller than the viewport. The design kit check includes 703 checks.

## Same-slice deletion check (owner hard rule)

Before every slice commit, inventory and remove everything that slice replaces: components, helpers, routes, props/exports, scoped and global styles, Tailwind exceptions, both translations, and tests covering only the retired implementation. Retain behavioral assertions for behavior that survives. Search retired identifiers, classes and keys in source, tests, scripts, and engineering rules (including dynamic key families). Resolve each remaining hit or record its live owner. Run `npx tsx scripts/validate-i18n.ts` and the pinned Fallow comparison at the batch gate. The translation validator checks language quality/parity; the reference search establishes usage. Record actual deletions and any deliberate live reference in each commit body and in this ledger. A slice that only adds records that explicitly.

### Retrospective for already-integrated kit commits

These entries describe the actual merged diffs and a follow-up source search; earlier commit messages have not been rewritten. Retired class names in approved mockups and historical design documents are reference material.

| Slice | Replaced material removed |
| --- | --- |
| K1 | Outline button rules, forced 48px phone override, old hover token and unconsumed button-size variants. Active button names now resolve to the kit. |
| K2 | Settings field and select globals and phone exceptions, System input chassis rules, old custom-checkbox selector, duplicate field styling in migrated consumers. |
| K3 | SystemToggle.svelte, .sys-toggle, Settings-specific segmented controls and their global styles; migrated useful behavior assertions. |
| K4 | conversation-menu.css, conversation/project option rules and per-consumer placement, dismissal, and keyboard implementations superseded by Menu. |
| K5 | DialogShell’s former scoped panel/scroller/sheet styles, ConfirmDialog’s superseded action styling and consumer overrides. Follow-up b460e41b1 removed four test-only class aliases (dialog-sheet__scrim, dialog-shell__footer, dialog-sheet, dialog-sheet--full); affected assertions now use the shared scrim, footer test ID or data-presentation. |
| K6 | Scoped toast-entry and action styles, separate layout-level sessionNoticeHeight binding, and duplicated toast placement styling. |
| K7 | Additive kit slice with no product component retired. Existing screens retain their live private controls. |
| K8 | DrawnSwitcher.svelte and its two consumers, Knowledge Base tab-switcher markup, superseded tab assertions and the bilingual knowledge.sections key. Follow-up b460e41b1 removed PageSwitcher’s unused spotlight prop and bindings, six obsolete tests, and stale handbook names. Its live Settings/Analytics navigation remains until its final consumer migrates. |

On the integrated K8 revision the validator reported 5,650 keys per language, 100% coverage, zero errors and 84 translation warnings. Report: `/private/tmp/alfyai-ui-refresh-k8-i18n-audit.log`. Pinned Fallow reported one baseline cycle and zero new findings. The cleanup merge 0547e501f includes b460e41b1. A source/test/script grep found no residual retired alias or drawing references. All 89 focused tests passed on the cleanup branch. Integrated cleanup gate passed: 7,776 unit tests, 1 skipped; 89 Playwright tests, zero flaky; typecheck 0/0, clean build and Fallow baseline. Logs: `/private/tmp/alfyai-ui-refresh-integration-kit-cleanup/run-9X0cfd/summary.txt`. X1 and H1 owners have the pre-commit instructions.

## Parallel delivery order (owner update)

Original three-agent limit superseded by lean mode. At most two active agents. Allocate slice owners separate worktrees, branches and gate port ranges. H1 is independent server work and starts alongside X1 now that K1–K8 have passed. After X1 and X2, fill lanes A, B and C first; then D, E, G and the rest of H as dependencies clear. Keep lane F last (D1–D5 then B1–B5). Merge and verify one finished slice at a time on `codex/ui-refresh`. S22 still waits for S2, S3, S15 and S16; Z1/Z2 remain the final sweep.

Completed parallel run based on `9346e4f49`:
- X1, `codex/ui-refresh-x1`, `~/.codex/worktrees/ui-refresh-x1/alfyai`, gate 4400. Undo/upload race under review; popup baseline evidence `/private/tmp/alfyai-x1-visual/baseline.jsonl`.
- H1, `codex/ui-refresh-h1`, `~/.codex/worktrees/ui-refresh-h1/alfyai`, gate 4700. No UI redesign; use synthetic accounts and providers for privacy verification.
- Integration gate port 4500. Visual reviewer used `codex/ui-refresh-visual` and ports 5400–5499; reassess capacity when the parallel surface lanes start.

## Checkpoint history

Entries below are chronological. The table above is authoritative for each slice’s current state.

- Integration checkout: `~/.codex/worktrees/ui-refresh/alfyai` on `codex/ui-refresh`. K1 worker: `~/.codex/worktrees/ui-refresh-k1/alfyai` on `codex/ui-refresh-k1`, gate port 4400. Both use Node 22 and `PLAYWRIGHT_SKIP_BROWSER_GC=1`.
- K1 gallery comparison baseline captured in 32 combinations. Temporary captures and the local-app comparison script are under `/private/tmp/alfyai-k1-visual`. Gallery captions describe older outline styles; SPEC §1 and the confirm-dialog example govern the buttons. The gallery button section itself overflows locally by 4px at its narrowest. Compare the real Settings Save and the conversation Delete dialog before marking done.
- K1 merged locally. Branch gate evidence: `/private/tmp/alfyai-k1-gates/run-yc9Jt5/summary.txt`. Independent app comparison passed 19 cases including 320px, Hungarian, 200% zoom and coarse pointer. Measurements at `/private/tmp/alfyai-k1-visual/app-final.jsonl`. Settings → Profile → Save; open a conversation menu → Delete, then use Escape.
- Visual differences from the gallery: light dialog red uses #c62828, compact row icons follow the 28px README size, labels use existing 12.48/15.2px typography, and hover fills preserve white-text contrast. Independent review confirmed the red difference and found no blocking discrepancies.

- K2: worker `~/.codex/worktrees/ui-refresh-k2/alfyai`, branch `codex/ui-refresh-k2`. Independent real-browser comparison passed 19 cases plus HU sign-in (evidence `/private/tmp/alfyai-k2-visual/app-5414.jsonl`). The radio audit fix passed focused verification (10/10); full post-merge gate passed. Settings → Profile → Current password → Tab to eye → Space. Focus border and Lucide select chevron differ slightly from the gallery; the 44px desktop eye follows explicit K2 acceptance.

- K3: worker `~/.codex/worktrees/ui-refresh-k3/alfyai`, branch `codex/ui-refresh-k3`, gate port 4400. Settings choice rows and switches, Knowledge Base chips and the Connections tooltip are implemented. First production browser matrix passed 19 cases (`/private/tmp/alfyai-k3-visual/app-5415.jsonl`). All fixes source-reviewed and rechecked across 19 real-app visual cases (`/private/tmp/alfyai-k3-visual/app-5416.jsonl`). Exact counts remain accessible; phone switch track 46px, chip face 32px, hit boxes 44px. Existing Settings top tabs clip before horizontal scroll at 320px; S4 replaces them. Worker full-unit and browser evidence: `/tmp/alfyai-gates-ui-refresh-k3-unit/run-hs2OZy` and `/tmp/alfyai-gates-ui-refresh-k3/run-8y2qsS`.

- K4 worker: `~/.codex/worktrees/ui-refresh-k4/alfyai` on `codex/ui-refresh-k4`, based on ed14e239d. Chat, project and bulk Move menus now share the candidate menu implementation. Gallery measurements: `/private/tmp/alfyai-k4-visual/gallery.jsonl`. Reviewing live desktop→phone resize, 200% zoom placement, Tab/focus return and touch screen-reader dismissal before gate and integration.
- K4 source review confirms breakpoint, zoom, focus-return, modal accessibility and measured motion fixes. Browser reviewer exercised chat/project ⋯ and bulk Move; intermediate evidence `/private/tmp/alfyai-k4-visual/app-5420.jsonl`. All five sidebar failures reproduced at the K3 base and are fixed. Final branch gate includes streaming: `/private/tmp/alfyai-k4-gates/run-ZfmJXQ/summary.txt`. Visual matrix passed 20 cases; final detail passes at `/private/tmp/alfyai-k4-visual/app-5422.jsonl` and `app-5423.jsonl`. Phone grabber inset is 9px to keep more rows visible over the keyboard. Desktop Tab closes and advances; phone sheet traps focus with an accessible Close action.

- K5 worker: `~/.codex/worktrees/ui-refresh-k5/alfyai` on `codex/ui-refresh-k5`, based on 9f693f08e. Source review corrected parent modal ownership, body scroll scope and centered-card fade. Real chat Delete and project Instructions passed 20 visual cases, plus four actual-component fixture cases for a portaled menu above a dialog (this combination has no current live product path). Measurements: `/private/tmp/alfyai-k5-visual/app-5424.jsonl`. Fixed long project scope truncation and textarea mirror reflow at 320px; kept gallery action spacing. Confirmation uses the K1 destructive red in both themes. Final worker static gate: `/private/tmp/alfyai-gates-ui-refresh-k5/run-1uaRB1`. Post-merge passed. Open sidebar chat ⋯ → Delete, or on phone open a project → Instructions.

- K6 worker: `~/.codex/worktrees/ui-refresh-k6/alfyai` on `codex/ui-refresh-k6`, based on 91920ddf1. Source review confirms three active rows even during eviction, viewport-limited scrolling for multiline messages, scoped toast styles and filtered observer updates. Gallery baseline: `/private/tmp/alfyai-k6-visual/gallery.jsonl`. All 20 final visual cases and actual retry + expiry in EN/HU passed. Approved Próbáld újra label leaves a 105-character Hungarian message on ten lines at 320px (gallery demo seven); fully readable. Visual evidence: `/private/tmp/alfyai-k6-visual/app-5429.jsonl`. Final branch gate: `/private/tmp/alfyai-k6-gate/run-ZeuZ0j/summary.txt`. Post-merge passed. In a failed Memory source load, press Try again to recover the older message.

- K7 worker: `~/.codex/worktrees/ui-refresh-k7/alfyai` on `codex/ui-refresh-k7`, based on 52ba2f03f. Independent 20-case production CSS comparison confirmed no product surface restyle: Settings/Knowledge/Guide snapshots identical; Home changes only its rotating greeting. Measured 6.41:1 dark avatar ink on the gallery warm fill (gallery white was 2.72:1). Motion, phone label sizes and focus verified. Evidence: `/private/tmp/alfyai-k7-visual/app-5434.jsonl`, `app-5435.jsonl`. Final worker gate passed at `/private/tmp/alfyai-k7-gates/run-3erYNV`. For keyboard-driven aria-activedescendant palettes in S12/S20, set `data-list-keyboard` on the list for keyboard input, clear on pointer input. Verified in 13 compiled-browser cases at `/private/tmp/alfyai-k7-visual/app-5438.jsonl`. Ambiguous root classes use per-piece `data-kit` ownership as documented in the CSS; keep private descendants independent.

- K8 worker: `~/.codex/worktrees/ui-refresh-k8/alfyai` on `codex/ui-refresh-k8`, based on 9f3ff943e. Implementing actual Knowledge Base desktop docking using the existing panel control so the narrow-column acceptance can be clicked; preserve the expanded default and phone behavior. Review requires efficient scoped counts and canonical ?tab= anchor URLs for copied/modified links. Gallery reference matrix: `/private/tmp/alfyai-k8-visual/gallery.jsonl`. All 20 live Knowledge and 20 scroll fixture cases passed; final real-dock and narrow-table checks at `/private/tmp/alfyai-k8-visual/app-5450.jsonl` and `app-5451.jsonl`. Gallery shows Memory first; PLAN requires Documents first. Omit an unavailable legacy memory count. Final worker report `/private/tmp/alfyai-k8-gates-candidate/run-8VLvoU/summary.txt`. Post-merge passed. Open Knowledge Base → Memory → Back, then open a file → Return to docked workspace → Sections.

- X1 deletion inventory before commit: all 23 native popup calls, separate immediate skill variant delete and deleting state, composer native-clear guard, obsolete optimistic-upload helpers and Document prompt link handler. Removed bilingual keys `composerCommands.clear.confirm`, `fork.regenerateWarning`, `fork.editWarning`, `skills.deleting`. Wire IDs with the same warning names remain for protocol compatibility only; no UI dictionary lookup. Validator: 5,658 EN and HU keys, 0 errors, 84 warnings. Final source gate pending.
- H1 deletion inventory before commit: account email model line and its dual-field scaffold, fail-open raw model ID fallback, duplicated provider lookup and parsing, unconditional chat-provider image caption route, and obsolete helper-positive fixtures. Internal email comparison remains to suppress email-as-display-name. Validator: 5,651 EN and HU keys, 0 errors, 84 warnings. Fallow baseline unchanged and 412 focused tests passed. Full gate queued.
- Parallel checkpoint: X1 terminal /clear and four other real flows passed the visual matrix. Branch gate isolated a retained-chat runtime issue on client-side navigation; worker is fixing and rerunning the lineage scenario. H1 worker commit `1c9124d64` is under further independent review; tightening local transport verification and local summarizer fallback before merging. Neither is counted done.
- H1 second commit removes the old text-only local-host check/default fetch path, duplicate summarizer resolution, Model 1-only import summary and foreground-only compression. Uses existing pinned Undici directly to send helper requests to a verified private destination and disables proxy interception and redirects. Native curation still requires its specific gateway. Old image descriptions lack verified provider provenance and were preserved. Synthetic local socket/DNS tests exercised this behavior; no live Docker or TLS validation. Branch gate: `/tmp/alfyai-gates-ui-refresh-h1-private/run-QW4IHj/summary.txt`; validator 0 errors, baseline 84 warnings. Post-merge passed. In Admin → System choose a cloud model for titles and try to save: the choice is refused with a local-model explanation.
- X1 final independent review closed the in-flight reservation, per-project draft scope, retry-after-navigation and pagehide findings. Terminal /clear preserves the whitespace preceding the command; canonical Retry and revocable skill removal follow PLAN. Branch gate passed; post-merge passed. Visual evidence: `/private/tmp/alfyai-x1-visual/app-5461.jsonl` and `app-5464.jsonl` through `app-5466.jsonl`.

- Current slice: X2, System notices, starting from integrated X1 and H1. Port 4400 in its own worktree. No open owner questions on X1 or H1.

- X2 worker: `~/.codex/worktrees/ui-refresh-x2/alfyai`, `codex/ui-refresh-x2`, base 4d86bf517, gate 4400. One NoticeLayer reserves space only for the signed-out band. The approved 200-character note wraps to four lines at 390px in both languages; the no-JavaScript maintenance page matches the mockup bytes. Independent QA caught the feature note covering Send at 320px with Update visible on Home. Fix and final gates pending. Evidence: `/private/tmp/alfyai-x2-visual/app-5469.jsonl`.

- X2 cleanup: removed old per-notice wrappers/scoped styles, feature-note slot/close selectors, duplicate expiry-toast effect/counter, and bilingual sessionExpired.alert. Retained alertCount only for the band’s pulse. Retired identifiers have no live hits across src/tests/deploy. Maintenance replaces the old page, byte-identical to approved no-JS mock. Validator output matches base, zero errors and 84 warnings. Source gate `/tmp/alfyai-x2-gate/run-D2aded`; 20 visual cases and final narrow-drawer recheck `/private/tmp/alfyai-x2-visual/app-5477.jsonl`. When scroll room is short, the stack scrolls above Send. Existing localized descriptions retained.

- Current lanes: A / S1 sidebar (`codex/ui-refresh-s1`, 4400), B / S4 Settings (`codex/ui-refresh-s4`, 4600), C / S11 Documents toolbar (`codex/ui-refresh-s11`, 4800). Separate worktrees at `~/.codex/worktrees/ui-refresh-<slice>/alfyai`. All based on the integrated X2. Integration gates serially use 4500.

- A/B/C checkpoint: all three workers are attached to their named branches from 98ba3cdc0. S1 owns sidebar order, recent-window behavior and its Guide drawing; project deletion stays with S3. S4’s /admin and /settings/skills use the existing protected surfaces until S8/S6, keeping legacy links. S11 retains legacy URLs while supporting the approved multi-kind Filter and project-only filtering using owned project/file relationships. S4 owns the Settings part of YourThingsDrawing; S11’s toolbar lives in DrawnDocuments.

- S1 before final gate: 16 visual combinations plus five viewport cases; 240–480px resize and actual 200% zoom verified, Recent 7→27→30 with stable scroll. Evidence `/tmp/alfyai-s1-visual`. S4: the HU narrow viewport found a closed-tooltip overflow; addressing in the shared owner and rerunning full gate. S11: cumulative Show more tested with 200 rows and reload, multi-kind/zero-count/project filters and retry verified in seven focused browser tests and 18 visual combinations. Removing DrawnChip and obsolete key references restored Fallow to baseline. All three are still pre-merge.
- S1 deletions: old glyph strip/standalone Logout and Guide icons, dashed empty-project card, duplicate Projects header/name-input branch, private row/reorder/count overlays, redundant drop predicate and five dead bilingual keys. No source refs remain. Fallow baseline unchanged, validator 5,661 keys/locale, zero errors and the same 84 baseline warnings. The existing brand mark is retained, Search shortcut hides at 240px and remaining count is written out.
- S4/S11 coordination: S4 owns the Administration analytics capture navigation after the tab removal. S11 owns the Documents screenshot cases in the same spec. Merge S4 before S11, keep both sets of assertions, and rerun S11’s full suite including both admin captures.

S11 cleanup at 3551c456c removed DrawnChip.svelte, the eyebrow and summary, fixed chip rows and tooltips, standalone sort controls, inline error banners, the pager and page-size controls, their obsolete tests and selectors, and 27 keys in each language. Translation validation found zero errors and the 84 baseline warnings. The static rerun passed Fallow. S11 remains open for review corrections.

S4 cleanup removed the Settings PageSwitcher use, tab state and highlight effect, phone jump controls, two-column profile styles, local Skills overlay, page-global card/row/label styles and consumer overrides, eight bilingual keys, and assertions specific to retired controls. The protected admin and Skills routes serve their current interfaces until S8 and S6. Historical campaign links and OAuth returns remain covered. S4 branch visual comparison passed 16 combinations and five edge layouts.

S2 removed the mobile user trigger and wordmark, header menu and its scoped styles, duplicated account actions, orphan popup-menu.ts and its unit test, and seven header keys in each language. Retired-name search clean; branch Fallow unchanged. The phone mask in an existing chat opens a fresh incognito chat and preserves the previous draft and privacy.

S13 removed the separate help trigger, duplicate picker/fetch and fallback, flyout and phone confirmation/footer, manual scrim, portal and keyboard handling, old badges/tooltips/labels, submenu-only props and styles, obsolete bilingual picker keys including speedExact/costExact, and tests for those controls. Group validation: 5,644 keys per language, zero errors and 84 baseline warnings. Grouped gate at /private/tmp/alfyai-ui-first-batch covers 59 spec files.

Lean batch 1 at 6ab814abe: typecheck 0/0, build and Biome clean, Fallow one baseline cycle. 30,985 unit and 609 browser passed, 10 and 25 skipped respectively. One unit and one browser failure, both in pre-S13 Guide expectations. Correct the spotlight registry count and keyboard sequence around the new model row, then verify both directly. This batch includes S2, S4, S11, S13, with all 59 named or changed specs.

S3 removed the quiet-line controls and label helpers, divider, counted-list heading, route cap of 20 chats, old confirmation strings and sidebar deletion flow. Group comparison led to title, search and row-spacing corrections. Kept localized relative times from the approved mockup. Undo and the default move-to-Recent behavior are shared by both project deletion entry points.

S20 removed the blurred modal layout, separate Recent headings, spinner-first loading panel, generic match/memory labels and four screenshot baselines for the replaced layout; the replacement spec asserts responsive geometry, focus and real Upload. Search, Home and Project Guide drawings reconciled at c74dbaea5.

S5 removed the combined AccountBaseline, save planner, dirty/timestamp helpers, Save/Discard handlers and props, inline optional password fields, identity styles, dead bilingual keys and combined-save assertions. The real photo picker/crop and backup-code regeneration remain; the example password-change date has no stored source. S12 follows the approved five-column Documents table: four sortable data headers and an actions column.

S12 removed the old responsive table markup and sticky-header observer, per-row action strip and disabled Eye placeholder, custom export/re-extraction menus, duplicate desktop/phone extraction controls, retired strings, styles and test selectors. English/light comparison in /tmp/alfy-s12-{desktop,phone,table,mock-desktop,mock-phone}.png. Live rows retain extraction verdicts and recovery actions, and the app uses Type/Date labels. Batch 2 at 327e6eaae covers 36 full spec files; i18n 5,679 keys each, zero errors and the same 84 warnings.

S6 removed inline Skills editor, type tabs, pack picker, duplicate controls, obsolete styles, translation keys and superseded tests. Preserved legacy Settings URL compatibility. S3 final corrected visual comparison /tmp/alfy-s20-visual/s3-comparison.png. S20 comparison /tmp/alfy-s20-visual/search-comparison.png: 640px desktop palette and phone header gap 30px; actual App icon, kind badges, new-tab hint and gray selected-row fill differ from mock.

S7 removed AnalyticsChassis, AnalyticsHero, ColumnChart, analytics.css, duplicate tabs/table, inline view state/styles and retired keys; renamed MonthNav/SortableTable/StatCard/StatGrid into their shared owners. Narrow sort controls stay visible, the historical chart remains independent of the selected month, cost compares against the previous calendar month. S18 removed the file-only tool activity adapter and state, unused ArtifactCard File props/branch, sweep/minibutton styles, obsolete Preview/Retry keys and tests. Progress is indeterminate because the worker supplies no percentage; the file list shows actual aggregate bytes.

S8 removed SettingsAdministrationTab, SystemNav, SettingsPageData and the old Settings admin branch, obsolete admin pane/save state, duplicate model labels and icons, retired nav/save keys, styles and selectors. An inadvertently started worker release run was stopped before the test suites; its five Fallow findings were corrected, with a separate S6 import-sort fix. Final Fallow matched the baseline. Family Guide rules exclude admin-only entries.

S9 removed UsersTable, table sorting and page-size controls and helper/keys, inline token hero, selection placeholder, replaced campaign OverflowMenu and retired custom button, locale toggle and status-pill styling. The person sheet uses fixed 25-person pages; remove offers eight seconds to undo across admin panes. S19 partial cleanup removed the Active document eyebrow, source/status labels, custom Atlas dropdown/outside-click handler, PDF-only gesture handlers, character zoom controls, and their dead strings/tests. Files visuals: /private/tmp/alfyai-s19-visual/files-comparison-{1440,390}.jpg.

S15 removed ModelSelector.svelte, Direction B face/count/send styles, queue strip styles, Thinking toolbar tooltip/keys, and attachment rail disclosure/fade/expansion keys. Replaced old UI assertions and capture step with toolbar, keyboard and narrow-layout checks. Home-specific controls remain for S22.

S10 removed AnalyticsCard, AnalyticsChart, Chart.js admin palette and motion adapter, PageSwitcher and their obsolete exports/tests, inline latency bars, duplicate retired-model cells, nested picture-budget CSS and superseded translations. Chart.js still serves chat charts. Admin Analytics keeps full chart labels accessible on focus/hover and uses live data in the existing shell.

S16 removed bespoke Style picker/styles, token-first command layout and dark background, drawing-only Thinking switch, duplicate Connections footer, obsolete Thinking tooltip keys, and stale phone pseudo-element assertions. The skill tray uses actual kind labels; trays open below when space above is insufficient.

S21 removed separate Skip/onSkip, numeric progress and its keys, empty-image box, two fallback branding PNGs and their preload, old modal chrome, segmented progress bars, shimmer, custom controls, stale early-load exception and obsolete fallback/Skip tests. Default setup has three rows; explicitly authored model controls remain. Phone uses labelled Close with no decorative grabber, and desktop dialog height follows content.

P1 removed the old public login wordmark/card/title wrappers and styles, obsolete 24px-title assertions, localStorage UI_LANGUAGE_KEY and duplicate mount-time locale initialization/validation; the root owns document language. S17 removed the composer error toast, full-page DropZoneOverlay and its styles/props/tests, and stale recovery selectors. Its follow-up fixes phone 44px actions and ensures the drop target replaces the field.

P2 removed superseded login notices/keys and styles, code input modifiers, custom Enter handler and refs, obsolete maxlength and bare-redirect expectations. Updated session expiry to the current Search role. Two-step alternatives retain native navigation (styled 44px links) and the password eye appears only when interactive.

S14 removed the former context tooltip/placement logic and controls, contextUsageRing translation namespace, dead contextDebug composer props and obsolete tests. Summary expands in the card; unavailable usage stays unavailable. Carry-over opens an unsent summary in the same project and leaves the original thread untouched.

P3 removed the root error card markup and utilities, oversized alert and visible status, obsolete generic EN/HU error text, chat/project redirect-home branches and superseded foreign-project redirect assertion. Missing/deleted/foreign resources share the same 404. The missing-project variant uses a folder icon.

P4 removed legacy About wrappers/controls, hardcoded words and styles, standalone Privacy shell and old line renderer, and obsolete tests. Desktop/phone comparison /private/tmp/alfyai-p4-visual/comparison.png. R22 requires H1–H6, owner approval of revised bilingual text and owner confirmation of 30-day server log retention before replacement. §2.13 discretionary calls: ask the admin about a forgotten password, specific missing chat/project messages, bilingual static fallback chooses browser language with JS.

S22 removed Home Recent and All conversations, Recent query/payload and row-only tests, old mask/tooltip/arming helper and strings, health-strip styles and guide artwork. Project mode retains its chat list. Real greeting, account data and health wording differ from mock fixtures. 19 incognito, nine Home compact and eight project-card browser cases passed.

H2 removed trusted-turn replay on an unmarked fallback and replaced the old whole-attempt refusal assertion with checks on actual outbound safe content. Safe replies now have server-owned provenance; older unlabelled replies/captures are withheld where necessary. H2 review distinguishes implicit generated-report carryover from the explicit user/project/KB exceptions.

H3 removed four unused locality keys, two unused cloud-warning actions, obsolete title assertions and stale fidelity-backfill instructions. The Settings → Connections switch now identifies AlfyAI’s own server and explains eligible summaries. Existing stored values and SQLite default remain untouched pending the owner decision.

S19 History visual check at 1440/390 EN light fixed clipped text, independent scroll panes, missing count/dividers and phone tap targets. Shared success toast replaced inline confirmation. Final 109 unit/i18n and both browser widths passed. App uses real metadata, Back crumb and hides Download in History per panel rules. Comparison sheets in /private/tmp/s19-history-visual predate the final toast correction.

Document verification follow-up bb70ec14c, integrated ca2dc6511: removed obsolete Keep/pill assertions across four browser specs. All 26 focused Chromium scenarios passed, including 15 keyboard cases, Hungarian narrow widths and the full version walk. Six combined phone tests and integration typecheck passed after merging B2. Owner and Claude can use the 54-row OWNER-REVIEW.md checklist.

Z2 release run c52a7824a: build, chunks, typecheck, migration and Python succeeded. Biome/Fallow failed; cleanup assigned. Full Vitest/Chromium still collecting. Early failures include native Memory migration replay and chat metadata expectations. Final visual walk found generated-file History 404 after Knowledge reclassified retained versions as archived duplicates. Repair with scoped family/owner checks and regression coverage before claiming readiness. Log directory /private/tmp/alfyai-ui-refresh-release-c52a7824/run-yljuux.

Z2 verification checkpoint: full-tree Biome/Fallow corrected (54d93caa5), Canvas count repaired (85d20aee3), generated-file History fixed (3b5b86795), Memory replay fixed (652eb2dee; 282 integration tests). Independent visual capture at 3b5b86795 recorded 504 of 520 states with no page overflow. Compare/Restore returned 200 in eight configurations; archived-fixture assertion and keyboard probe still need investigation. No release pass claimed. First release run includes 1,887 Chromium cases. Browser and unit failures are being diagnosed by group.

Visual checkpoint on 3b5b86795: all 24 generated-file History/Compare/Restore captures passed across 1440/390, EN/HU, light/dark in supplement-3b5b86795. Across the two runs 512/520 distinct checks passed. Eight keyboard/reduced-motion environment probes remain unresolved. The near-duplicate fixture did not consistently classify the selected anchor as archived; the SQLite regression separately covers that constraint. Evidence: /private/tmp/alfyai-z2-visual/{final-3b5b86795,supplement-3b5b86795}/app.jsonl.

First full release run finished at c52a7824a in 17m38s. Typecheck 0/0, migrations, Python, build and chunks passed. Vitest: 30,422 passed, 86 failed, 10 skipped. Chromium: 1,744 passed, 66 failed, 77 skipped. Biome/Fallow repairs verified subsequently; the 31 artifact browser failures passed in focused runs and are integrated through d36e21548 (Canvas pointer radius, 44px phone actions, updated regression contracts). Remaining 35 browser cases assigned to H6 worker and all 30 affected non-Memory unit files to Z2 worker. No final gate pass yet.

Release unit reconciliation through 3882284c6: all 30 affected non-Memory files passed together (1,549/1,549), typecheck 0 errors/warnings, full Biome passed on 3,976 files and Fallow 3.33.1 matched the single known cycle. Memory had passed its two integration suites separately (282 cases). The non-artifact browser repairs began with ed441abd5, covering Documentation typography, read-aloud Document, attachment errors, composer title, navigation, Memory warning and mobile controls.

Full rerun at cd7a2277e, logs /private/tmp/alfyai-ui-refresh-release-cd7a2277, port 4500. All 66 original failed browser cases passed targeted reruns (54 artifact/chat and 12 Settings/Guide/admin). Integrated 8ef1f16c9, 35566504c, abecf2a62 (phone search/chips, incognito hit width, stable Read Aloud slider); d879cf13f, 646486fe9, b4e6b7557, e57821536 (admin menus, Guide drawings and Show me, Settings anchoring and analytics legend). All 31 affected unit files had green follow-up evidence. Final visual matrix underway with the same application source (dae8a87b8; only an e2e test differs from cd7a2277e).

Second full gate cd7a2277e finished in 19m19s: 7 unit and 10 browser failures, static gates passed. Root causes included shared chip/setting styles, provider eligibility in a restricted fixture, image More button semantics, tied recency in the Room used guide fixture, an invalid leftover Knowledge fixture in archive tests, and an intrinsically wide Analytics select. Integrated verified fixes through 73b8460d8 and 9884b8cd2. Actual 320px Board toolbar clipping and internal Document block markers in Search snippets found by the visual walk were fixed with direct regression coverage. Baseline now 187 (534 removed). Full candidate 26bebe7f1df2b67b7d064686deb2371592013d73 under release and visual verification at /private/tmp/alfyai-ui-refresh-release-26bebe7f and /private/tmp/alfyai-z2-visual.

Candidate 26bebe7f1 visual matrix complete: 528/528 app states, 488/488 reference captures, no main/page overflow, 15/15 at 320 HU/dark and 9/9 each normal-motion desktop EN/light and phone HU/dark. VISUAL-REVIEW.md lists comparative differences and limits. Full browser gate separately exposed the 390px toolbar wrapping above note 6: a double tap hit Zoom In and could not open the editor. Geometry repair and keyboard/selection reruns underway. Z2 stays verifying.

26bebe7f1 full gate ended after 15m41s. Seven browser failures (six Board keyboard/selection, one archive fixture) and eight units (More naming in two suites; test environment missing ResizeObserver). Board repair 3a2a1618c and 320px regression d4d380bb3 verify true tap target, minimum pan, no zoom, normal/reduced motion and non-overlap; all six failed scenarios passed at 390 and 320. Offline test repair ea4d14c7a kept the rejected import and close behavior, and shared More naming assertions passed all 126 related cases. Integration 3c72cb220, final visual reconfirmation running. Archive failure traced to another synthetic metadata-only file in an earlier spec; fixture integrity audit underway.

8e9fc5a2bf27ee32a9f5028134a7114dff4655e3 is under full release verification (port 4500, /private/tmp/alfyai-ui-refresh-release-8e9fc5a2). Test producers now write real PDF/Markdown bytes; nine affected cases passed in one worker with the unchanged account archive check last. Application source matches visual revision 3c72cb220 exactly.

8e9fc5a2 follow-up: typecheck exposed eight Testing Library exact-option type errors in two repaired test files, corrected and verified 0/0 with 126/126 tests in 1560799c7. Separate 320/390 HU edge verification found the Admin Models action row extends 53px beyond the viewport at 320 and the Board zoom controls can cover an edited note above a phone keyboard. Evidence /private/tmp/alfyai-z2-visual/keyboard-proof-3c72cb220. Assigned visual worker to correct both and prove actual control reachability.

8e9fc5a2 aggregate: 30,506 Vitest passed, 10 skipped; 1,810 Chromium passed, 77 skipped and two failed. On combined 8c0a5427d05a4a23646909923bf4cc9b06e2386b, the focus race, Knowledge pagination fixture, eight test type errors and two narrow HU layout findings were repaired. Board action menu preserves both localized actions and 44px reach when the full pill cannot fit; focused note has 16px clearance from Zoom. Full verification and final visual matrix are running (/private/tmp/alfyai-ui-refresh-release-8c0a5427, port 4500).

8c0a5427d full gate: all static gates green, 30,508 units passed (10 skipped); 1,811 Chromium passed, 77 skipped and one failed. A keyboard-opened artifact row menu could measure a sliding panel before it reached its position and remain off-screen. Deterministic reproduction then verified fix (4 Chromium and 44 focused unit tests, clean check/chunks). Integrated as 24a6ffd79106368cf857af4e4b840da5e08d1fbf. Exact release gate /private/tmp/alfyai-ui-refresh-release-24a6ffd7 and final visual walk running.

Final verification: scripts/gates.sh release /private/tmp/alfyai-ui-refresh-release-24a6ffd7 --port 4500 exited 0 on 24a6ffd79. Evidence in run-CgFEBM. All nine steps passed, including typecheck (0/0), Biome (5 informational), migrations, 38 Python checks, full Vitest, production build, chunks, Fallow 3.33.1 (one baseline cycle) and Chromium. Final visual matrix and differences are in VISUAL-REVIEW.md. CLAUDE-HANDOFF.md is the owner-requested verification note, posted with the owner-facing checklist in this chat. Handoff and ledger commits after the tested SHA change documentation only. No push or deployment.

V1 and V5. Primary and solid destructive hover now use the theme's existing opaque hover fills, including History Restore after a tap. The new source-wide undefined custom-property check caught the broken hover and four other missing properties. Repaired those uses at their owners. All 51 UI kit conventions passed. Visual cells pending.

V3. Destructive confirmations open on Cancel. Ordinary confirmations and explicit focus overrides retain their behavior. The six ConfirmDialog unit tests passed, including the regression that failed on the old danger default. All nine reported callers use the shared danger variant. Browser verification pending.

V16. Project Delete, artifact Delete and the two-step reset now use the kit's solid danger variant. Each of three render tests failed first and passed after the repair. All 36 tests in the three suites passed. Browser verification pending.

V7. Collapsed sidebar action names appear on hover and focus. The visible tooltip and viewport checks passed against the production build in branding.spec.ts.

V4. The composer measures its natural height when text is deleted with reduced motion enabled. Both 1440 and 390 regression cases passed against the production build in chat.spec.ts.

V8. Home reads both seconds and milliseconds through the shared motion helper. Fourteen motion unit tests passed. The production regression captures effect.getTiming().duration and checks reduced motion after the board changes. The first test sampled too early. The revised test awaits the layout transition and needs its production rerun.

V2, V6, V14, V20 and V25. Shared button and band rules preserve whole labels. Cloud consent stacks three actions on phones and explains the Connections setting in both languages. History, the queued reply and Skills use the same label rule. Home and chat show localized tool names. action-labels.spec.ts passed in all eight cells, and ten notice unit tests passed. The Hungarian overflow audit measures painted text lines. History and queue interaction checks remain in the release suite. The V8 checkpoint passed three consecutive production runs.

V15. Records tables keep the sort strip above labelled rows on phones. The eight-cell browser probe measured flex headers on phones and table rows on desktop. settings-profile-redesign.spec.ts guards the geometry.

V13. Long model descriptions can occupy two lines on mobile. model-guide.spec.ts checks the rendered description. The production guide was exercised across all eight visual cells.

V17. The file panel uses kit menu rows for Rename, Add to project, extracted text and Delete. Verified row geometry across all eight visual cells. attachment-modal.spec.ts guards the row layout.

V10. Document change details compare visible words, show removed wording, and omit Before for pure insertions. Undo uses the primary action and phones use a handled sheet. Two component regressions passed. Updated the three browser checks for purely inserted text.

V11. Board waits until the review bar enters, then fits the changed blocks and removed ghost above the floating controls. The Hungarian phone toolbar occupies one row. The focused Hungarian landing regression checks all five marks. Initial walker measurements exposed an early measurement, corrected before this checkpoint. Repeat visual walk in progress.

V12. The Board can shrink below 320 px in height, and the selection trigger can move to a free position above the composer. The selection-placement unit suite passed 25 checks. artifact-canvas-keyboard.spec.ts covers the short viewport and hit targets. Eight short-keyboard visual cells are under verification.

V9. The terminal stream retains the personal-data decision on the live reply, including a saved reply after finalization failure. Three regression tests failed on the previous behavior. The three suites passed all 416 tests. The visual probe confirmed the note before and after reload across all eight cells.

V19. The V12 minimum-height repair also clears the refusal bar from the chat card. A separate 320 px Hungarian touch regression tests the centre of Show. The review bar and chat card were inspected at 1440, 390 and 320 in both languages and themes.

V21. Localized field errors pass through the admin config API and appear beside both the refused model and the save bar. Editing a rejected value clears the stale field reason. Twenty-two config API tests passed. A real cloud model was rejected in all eight local visual cells.

V22. The campaign editor uses the available middle column with its preview below. The campaign browser regression measures the editor and preview. The editor was opened with a slide in all eight local visual cells.

V23. The dense table uses intrinsic column widths and wraps model names. settings-admin.spec.ts measures the model cell. Inspected full names and table containment across all eight visual cells.

V24. Analytics uses kit selects, checkboxes and search fields. The owner selected full-width filters for narrow phones after the two-column Hungarian defaults clipped. Eight admin-control cells passed the first geometry check. The expanded check measures each default label and awaits the final build.

V26 and V27. Advanced and Diagnostics use shared cards, search fields and full-height group controls. Search placeholders are shorter in both languages and configuration keys stay legible. admin-control-layout.spec.ts checks field alignment, placeholders, target height and keys. Inspected both pages in all eight cells.

V28. Shared tab labels have their intrinsic width, and inactive tabs have a hover fill. admin-control-layout.spec.ts checks clipping, desktop hover and touch selection. All eight cells were inspected.

V12 follow-up. At 320 by 364 visible pixels the trigger previously missed its 44 px clearance by two pixels. The compact toolbar leaves room for the selection control. The placement suite passed all 26 tests. Rechecking actual centre taps on the production build.

Settings S5. Photo uses the compact Change action. Email and Password open their sheets from the full row and retain their accessible action names. Verified both sheets and the compact photo action in all eight cells. Settings and conventions suites passed 113 tests.

Hungarian chat terminology. Replaced csevegés in AlfyAI chat labels, including project singular and plural forms, dialogs, Guide and attachments. A dictionary regression detects the old forms. Privacy wording and third-party Teams terminology retain their original wording.

V11 and V19 verification. The landing test now samples after the reply peek and finite animations settle. The refusal fixture uses the same wrong-type operation as Claude’s 320 px evidence.

Files F9. All available scopes can be selected before typing, as requested. Search results retain their existing count-based behavior. Search unit and browser guards cover the change. The scope was selected by keyboard or touch across all eight visual cells.

Files F2. Regenerate and Try again show the elapsed time for the current attempt and use its heartbeat to judge stalled work. The server and file-card suites passed 114 tests. Verified the resumed card starts at zero in all eight cells.

Document D3-2. Selecting a change updates the stepper. artifact-document-keyboard.spec.ts opens the first mark after advancing to the second. The eight-cell walk selected the typo and checked its index.

Settings m6. Two-step sign-in formats the enabled date in the account language and separates it from the backup-code count without a doubled stop. Unit and eight-cell browser checks cover both languages.

Settings m9. The personal analytics tile can obtain a historical model's display name from usage rows. Verified in the analytics component suite and all eight visual cells.

Settings m10. Returning to Settings leaves keyboard focus on See details. The profile browser regression checks focus after the return. Verified all eight visual cells.

Chat S14. The Room card closes when a successful carry opens the draft in its new conversation. The context-usage-ring-popover regression and eight-cell walkthrough checked draft content and dismissal.

Chat S17. Inline notices use the kit's primary text color. The streaming regression and browser walkthrough checked contrast across all eight visual cells.

V12 verification. The keyboard regression taps Note at its actual centre and observes the note editor. Ask and Note worked independently across all eight short-keyboard cells at 320 and 390 widths in both languages and themes.

Hungarian chat follow-up. Updated the older composer refusal, project counts and mocked move failure expectations to beszélgetés. The composer and Home Projects suites passed 295 tests.

Files F4. Document list and table dates now use the app language. The date and DocumentsList suites passed 109 tests.

Kit F6. Instructions uses the shared Cancel label and Search uses the Memory feature name. The Instructions and Search suites cover these labels in Hungarian.

Document D4-4, D5-2 and Board History. History help draws the action names from the buttons' translations. Both Hungarian tab-deletion prompts use fül. Updated History, dictionary and browser regressions. Six related unit suites passed.

Verification cleanup. Applied the repo formatter to the focus and field-error changes. Moved the dense model-cell rule below the shared rule to keep the cascade order explicit.

Release preparation. Biome checked 3,981 files with zero errors and five existing informational suggestions. The targeted Board and admin production run passed 22 checks. Claude's original glide regression passed three consecutive production runs.

V1. The release found an old test coupled to the former kit recipe. The question card test follows the shared token and its browser test now measures the painted hover fill.

Document walker. The release found a second tab-deletion assertion still using the superseded Hungarian noun. Exercise the approved wording through the delete flow.

V11, V12 and V19. Load floating geometry with its existing owner, reuse rectangle overlap and retain lazy module views directly. Production CanvasEditor is 66,840 bytes gzip against the existing 67,048 byte limit. Guarded by floating geometry tests and the release chunk check.

Release verification. Seven context-relevance cases and the rename flow attempted to type during the old chat’s exit. The shared new-chat helper waits for the Home greeting and unique message field.

Release verification. The title test could return two rows for the same ID. Return the updated chat exactly once to match the server list contract.

V28. The release hover audit caught the tab background and text switching instantly. Both now follow the kit’s micro transition and settle immediately with reduced motion. All eleven hover convention tests passed.

V20. The health notice’s global exit retained interactive controls from the old page after navigation. Scope the outro to a real dismissal. The Home browser regression checks immediate single-composer ownership and dismissal motion. Restore the original strict context-relevance tests and navigation helper.

V2. The Instructions sheet’s nested Cancel and Save pair again shares available width. The four viewport cases in ui-kit.spec.ts:498 compare their widths and keyboard access. Direct three-action footers still stack on phones.

V28 verification. The eight admin browser cells now check that both tab colors transition in normal motion and the duration goes to zero with reduced motion.

Hungarian overflow audit. Per owner decision, check each Knowledge action label at one line, each file title at two and its metadata at one. Both phone Knowledge fixtures audit all three seeded file rows.

V28 verification. The dock shares its reduced-motion declaration with the tab strip. The conventions test now resolves each CSS selector in the list and still requires the dock’s transition to be none.

V28 verification. AlfyAI sets a global reduced-motion duration of 0.01 ms. Assert the tab has no transition property, so neither the text nor the background animates regardless of that global duration.

Claude re-check handoff. Candidate e8c4195256125ecf9f8fefc8c3385e3c2aba3eaf passed all affected checks: 6,354 unit passes and 1 skip, 334 browser passes and 4 skips. All 24 failures from the single full release run on b69491235 passed in this run. The twelve-cell Board re-check confirmed 60 clear marks, 36 refusal hits and independent Ask and Note in all eight short-keyboard cells. CLAUDE-HANDOFF.md records the revisions, each finding, local evidence and remaining work.

## Round 3

| Slice and acceptance | State | Local commits | Gate or evidence | Owner decision |
| --- | --- | --- | --- | --- |
| Merge Claude’s Board and walkthrough fixes | Merged | d52ac9beb, 361b120a5 | Fixed in f6b7073d1. Full release passed, 1,863 browser and 30,561 unit tests. V1–V28 and B1 all passed on the corrected baseline. | |
| R3-1 Administration on phones and narrow desktop panes (N2–N6) | Integrated | 418aa742c, 8a33d0a09 | Group at 5d70d6021 passed 11,300 unit and 109 browser tests. Zero new Fallow findings. | |
| R3-2 Connections dialog, list and details (17–21) | Integrated | d2304d3cb | Group at 5d70d6021 passed 11,300 unit and 109 browser tests. Zero new Fallow findings. | |
| R3-3 Settings and Administration minors, S8 wording and H2 guide explanation | Integrated | e8db8f946, 6aa338dfe, 409666c71, 5d70d6021 | Group at 5d70d6021 passed 11,300 unit and 109 browser tests. Zero new Fallow findings. | Built-in skills retain Make my version (N10) |
| R3-4 Tool-health and Incognito notices, reply actions with queue, chips and late growth (N1, N7, N8) | Integrated | 54b49bb43 | Group at 402533868 passed 6,463 unit and 159 browser tests. Zero new Fallow findings. | |
| R3-5 Five primary actions and library picker (N9, item 8) | Integrated | f6de198dc, 8cb205b25 | Group at 402533868 passed 6,463 unit and 159 browser tests. Zero new Fallow findings. | |
| R3-6 Centred project page with scrolling chat list (3) | Integrated | 3a4b27ef4 | Group at 402533868 passed 6,463 unit and 159 browser tests. Zero new Fallow findings. | |
| R3-7 Video player (15) | Integrated | ae13a2e42 | Group at 94777959c passed 11,026 unit and 88 browser tests, no browser flakes. | |
| R3-8 Picture and video History design, plan and implementation (16) | Integrated | a64810f4b, d1c40b6ab, 9d5a9907c | Group at 94777959c passed 11,026 unit and 88 browser tests, no browser flakes. | |
| R3-9 Other minors including Home, Search, target sizes, contrast and Document filenames | Integrated | 942a0ddb7, d165505e9, 94777959c | Group at 94777959c passed 11,026 unit and 88 browser tests, no browser flakes. | |
| R3-10 Permanent four-cell battery, calibrated baseline and rule reference | Pending | | | |
| R3-11 Seven gap states, five mistimed captures, Hungarian sign-in and demo fixtures | Pending | | | Live demo generation optional |
| Round 1 acceptance checks (19 partial rows) | 19 probe scopes passed. S8/H2 wording integrated in R3-3 | | | |
| Board keyboard at 168 px pane height (B1 handle, trigger, palette) | Pending | | | |
| Side-panel header and attachment opener at 390 and 320, both languages and themes (9) | Pending | | | |
| Menu exit test stub, caller audit, dead teardown and full unit suite | Dead teardown removed in f6b7073d1; stub and caller audit pending | | | |
| Reply Info bubble and action labels (12) | Scope confirmed | 361b120a5 | Walkthrough fix merged | Owner confirmed these tooltips |
| Artifact row’s hover chevron (14) | Integrated | d165505e9 | Owner screenshot identifies the row hint beneath the timestamp | Remove it. The whole row already changes colour on hover. |
| Static server error, read-aloud chat and Settings in the four battery cells | Pending | | | Retired Home memory notice excluded |
| Surface mockup comparisons, final release, probes and battery | Pending | | | |
| Seeded final walkthrough, real-device and live-service checks | Merged baseline available locally | 361b120a5 | Final-build verification pending | Staging decision follows final local review |

### First six slices — surface comparison

At `732b2c317` the local production build captured 31 Settings, Administration, Home, composer, chat and file-panel states in all eight combinations of 1440/390 px, English/Hungarian and light/dark. All 248 captures succeeded, with zero measured page-width overflow. The paired mockup sheets are in `/private/tmp/alfyai-lean-verify/harness/r3-first-groups/topic-sheets`.

In Settings the synthetic admin has no personal skills and uses the owner-approved “Make my version” action for built-in skills. In Activity the synthetic model usage produces different totals and charts from the example. The owner requested removal of the Activity subtitle. Some reference images retain English sample words in the Hungarian mockup. The app captures use the account language.
