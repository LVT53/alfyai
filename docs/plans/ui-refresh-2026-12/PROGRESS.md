# UI refresh progress

Local integration branch `codex/ui-refresh`. Slice acceptance and dependencies are in [PLAN.md](PLAN.md).

| Slice | State | Commits | Gate | Owner question |
| --- | --- | --- | --- | --- |
| K1. Tokens, layers and Soft buttons | done | fc41ee41d through e8f2da6c2; merged at 24c96603a | Post-merge gate passed in 4m24s: 11,373 unit tests passed, 5 skipped; 170 browser tests passed; typecheck 0/0, build clean, Fallow unchanged. Logs: /private/tmp/alfyai-ui-refresh-integration-k1/run-EGOjHx | — |
| K2. Fields | building | — | Pending | — |
| K3. Segmented control, switch, chips, count badge, tooltip | todo | — | Pending | — |
| K4. Menus, popovers, trays, sheets | todo | — | Pending | — |
| K5. Dialogs, sheets, confirms | todo | — | Pending | — |
| K6. Toasts | todo | — | Pending | — |
| K7. Lists, tables, tiles, toolbars, tab strip, inline edit; empty, loading, error states | todo | — | Pending | — |
| K8. Section index | todo | — | Pending | — |
| X1. No browser pop-ups | todo | — | Pending | — |
| X2. System notices | todo | — | Pending | — |
| S1. Sidebar | todo | — | Pending | — |
| S2. Phone header and drawer | todo | — | Pending | — |
| S3. Project page | todo | — | Pending | — |
| S4. Settings: one page | todo | — | Pending | — |
| S5. Settings: Account | todo | — | Pending | — |
| S6. Skills manager (Settings › Assistant › Skills) | todo | — | Pending | — |
| S7. Your activity (and the shared data pieces) | todo | — | Pending | — |
| S8. Administration: its own page | todo | — | Pending | — |
| S9. Administration: Users and Campaigns | todo | — | Pending | — |
| S10. Admin Analytics | todo | — | Pending | — |
| S11. Knowledge Base: the Documents toolbar | todo | — | Pending | — |
| S12. Knowledge Base: rows, selection, Table view | todo | — | Pending | — |
| S13. Model chip and model guide | todo | — | Pending | — |
| S14. Room used: the Meter card | todo | — | Pending | — |
| S15. Composer: field, chip row, Send and Stop | todo | — | Pending | — |
| S16. Composer menus, trays and follow-ups | todo | — | Pending | — |
| S17. Chat errors in the thread, and the drop area | todo | — | Pending | — |
| S18. File card in chat | todo | — | Pending | — |
| S19. File panel and viewer | todo | — | Pending | — |
| S20. Search palette | todo | — | Pending | — |
| S21. Welcome and release slides, and the picture lightbox | todo | — | Pending | — |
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
| H1. Less to cloud models: no email, helpers at home | todo | — | Pending | — |
| H2. Providers that keep no data | todo | — | Pending | — |
| H3. Private processing on by default | todo | — | Pending | — |
| H4. Disconnecting revokes access | todo | — | Pending | — |
| H5. OwnTracks: only your own devices | todo | — | Pending | — |
| H6. What is deleted is gone, and the words are true | todo | — | Pending | — |
| Z1. The rules, and the check | todo | — | Pending | — |
| Z2. Sweep and release gate | todo | — | Pending | — |

## Current handoff

- Integration checkout: `~/.codex/worktrees/ui-refresh/alfyai` on `codex/ui-refresh`. K1 worker: `~/.codex/worktrees/ui-refresh-k1/alfyai` on `codex/ui-refresh-k1`, gate port 4400. Both use Node 22 and `PLAYWRIGHT_SKIP_BROWSER_GC=1`.
- K1 gallery comparison baseline captured in 32 combinations. Temporary captures and the local-app comparison script are under `/private/tmp/alfyai-k1-visual`. Gallery captions describe older outline styles; SPEC §1 and the confirm-dialog example govern the buttons. The gallery button section itself overflows locally by 4px at its narrowest. Compare the real Settings Save and the conversation Delete dialog before marking done.
- K1 merged locally. Branch gate evidence: `/private/tmp/alfyai-k1-gates/run-yc9Jt5/summary.txt`. Independent app comparison passed 19 cases including 320px, Hungarian, 200% zoom and coarse pointer. Measurements at `/private/tmp/alfyai-k1-visual/app-final.jsonl`. Settings → Profile → Save; open a conversation menu → Delete, then use Escape.
- Visual differences from the gallery: light dialog red uses #c62828, compact row icons follow the 28px README size, labels use existing 12.48/15.2px typography, and hover fills preserve white-text contrast. Independent review confirmed the red difference and found no blocking discrepancies.
