# UI refresh progress

Local integration branch `codex/ui-refresh`. Slice acceptance and dependencies are in [PLAN.md](PLAN.md).

**Current working rules (owner, lean mode).** At most two workers, one slice and worktree each. Read only the current slice, the SPEC sections it names, and relevant line ranges in its files and applicable folder rules. Build with typecheck and slice unit tests. Keep precommit removal searches and deletion inventories. Merge serially; run one integration agent gate per 3–4 slices with the union of their named specs, pinned Fallow and a grouped i18n validation. Record which slices share each gate. Compare each surface group once at desktop and phone width in English/light; cover Hungarian and dark in Z2. Run one release gate at the end.

**Current batch.** Batch 2 covers S3, S20, S5 and S12, base 6ab814abe. Include the S13 Feature Guide keyboard regression. Check Search on the built app at 1440/390 in light English and click Upload.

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
| S3. Project page | verifying | 264c603eb; integrated f33564458 | Check 0/0, 118 focused units; desktop and phone EN/light comparisons at /private/tmp/alfyai-s3-visual. Await next batch. | — |
| S4. Settings: one page | done | 3e172d338; integrated at 5478342b5 | Branch fixes passed 21 focused browser cases, both Analytics captures, 139 overlap unit tests and static checks. Post-merge run-W80iDF: all static gates passed, 11,259 unit passed/one skipped, 225 browser passed/three skipped/three failed. Both Analytics captures passed. Corrected at c2bc8da53, integrated at a3f5cbefe; three focused cases passed. Corrected post-merge run-b1QIgU: 228 browser passed/three skipped, no flaky; one unrelated deploy test exhausted its timeout across three shell fixtures. Separated those three fixture cases at 9ab8d9518, 116/116 focused passed. S4 coverage passed in run-XjfCX5. | — |
| S5. Settings: Account | verifying | 2db32c2ec; integrated caa617c42 | Check 0/0 and 176 targeted tests passed. Batch 2 includes ui-kit, login, two-step-sign-in and settings-profile-redesign. | — |
| S6. Skills manager (Settings › Assistant › Skills) | building | — | Lane B after Account merge, from caa617c42, port 4600. | — |
| S7. Your activity (and the shared data pieces) | todo | — | Pending | — |
| S8. Administration: its own page | todo | — | Pending | — |
| S9. Administration: Users and Campaigns | todo | — | Pending | — |
| S10. Admin Analytics | todo | — | Pending | — |
| S11. Knowledge Base: the Documents toolbar | done | 3551c456c, 754957f3a, c1bff4d26 | Corrected project facets, bounded Show more, Back and legacy page links. Verified against 425 items, including one-request restore bound on deep links. Full branch gate run-7Lzn8f passed 31,019 unit and 259 browser; ten skipped in each. Reconciliation cc333f909 passed all five affected captures/allowance cases. Integrated 5c29bc29a. S11 coverage passed in run-XjfCX5. | — |
| S12. Knowledge Base: rows, selection, Table view | verifying | c84dc98e2; integrated 327e6eaae | 291 focused units, check 0/0. Selection and server-backed sorting verified at 1440/390. Group gate running. | — |
| S13. Model chip and model guide | verifying | a2af1b2f5; integrated 0b00f84fc | 601 focused tests and check 0/0. Grouped gate run-XjfCX5: spotlight count and keyboard sequence still expect the pre-S13 guide. Assertions corrected in 3ca70a2b4, integrated 6f05dbd2f. Four focused unit tests passed; keyboard case runs in batch 2. | — |
| S14. Room used: the Meter card | todo | — | Pending | — |
| S15. Composer: field, chip row, Send and Stop | todo | — | Pending | — |
| S16. Composer menus, trays and follow-ups | todo | — | Pending | — |
| S17. Chat errors in the thread, and the drop area | todo | — | Pending | — |
| S18. File card in chat | todo | — | Pending | — |
| S19. File panel and viewer | todo | — | Pending | — |
| S20. Search palette | verifying | 56ae63b61; integrated 97ed63fb7 | Merge check 0/0, 305 focused tests. Dev preview failed before Search; compare built app to /tmp/alfy-s20-visual in batch 2 and click Upload. | — |
| S21. Welcome and release slides, and the picture lightbox | todo | — | Pending | — |
| S22. Home | todo | — | Pending. Lane D after S2, S3, S15 and S16. Reference: [Home mockup](../../design/ui-refresh-2026-12/mockups/home/index.html) | — |
| D1. Ask Alfy through the composer | todo | — | Pending | — |
| D2. Notes | todo | — | Pending | — |
| D3. Changes land: direction A | todo | — | Pending | — |
| D4. History: one phrase, and Undo this change | todo | — | Pending | — |
| D5. Small fixes in the Document | todo | — | Pending | — |
| B1. Board: Ask Alfy through the composer, with the selection hint | todo | — | Pending | — |
| B2. Board: a change lands (direction A) | todo | — | Pending | — |
| B3. Board: notes | todo | — | Pending | — |
| B4. Board: History | todo | — | Pending | — |
| B5. Board: your undo steps survive a landing | todo | — | Pending | — |
| P1. The public family, and the language you chose | todo | — | Pending | — |
| P2. Sign in | todo | — | Pending | — |
| P3. Errors | todo | — | Pending | — |
| P4. About and Privacy | todo | — | Pending | New privacy wording awaits approval (R22). |
| H1. Less to cloud models: no email, helpers at home | done | 1c9124d64 + 8b666f3f1; merged at 00a182011 | Post-merge passed in 6m53s: 31,026 unit tests passed (10 skipped), 102 browser tests passed, check 0/0, build clean, Fallow unchanged. Logs: /private/tmp/alfyai-ui-refresh-integration-h1/run-UxaOtL | — |
| H2. Providers that keep no data | todo | — | Pending | — |
| H3. Private processing on by default | todo | — | Pending | — |
| H4. Disconnecting revokes access | todo | — | Pending | — |
| H5. OwnTracks: only your own devices | todo | — | Pending | — |
| H6. What is deleted is gone, and the words are true | todo | — | Pending | — |
| Z1. The rules, and the check | todo | — | Pending | — |
| Z2. Sweep and release gate | todo | — | Pending | — |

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

At most three active agents. Allocate slice owners separate worktrees, branches and gate port ranges. H1 is independent server work and starts alongside X1 now that K1–K8 have passed. After X1 and X2, fill lanes A, B and C first; then D, E, G and the rest of H as dependencies clear. Keep lane F last (D1–D5 then B1–B5). Merge and verify one finished slice at a time on `codex/ui-refresh`. S22 still waits for S2, S3, S15 and S16; Z1/Z2 remain the final sweep.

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
