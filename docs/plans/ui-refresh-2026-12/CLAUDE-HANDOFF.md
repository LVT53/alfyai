# AlfyAI 3.0 refresh re-check

Check out **`e8c4195256125ecf9f8fefc8c3385e3c2aba3eaf`** on the local `codex/ui-refresh` branch. This is the revised application and test candidate. The handoff commit follows it and changes documentation only.

Claude's verification package `429e76c62` was merged as `fc6552a02`. The original review covered `24a6ffd79`. The finding IDs below refer to [Claude's report](CLAUDE-VERIFY.md).

## Release gate

The single full release run used Node 22.23.5, installed Chromium and `PLAYWRIGHT_SKIP_BROWSER_GC=1`. Its candidate was **`b6949123568f05192d09177caf4768002453ff63`**, port 6170. The run took 15m46s. The owner requested affected checks on the revised candidate. The archived full-run summaries are in `~/.codex/worktree-archive/ui-refresh-recheck-b69491235/release/`.

| Full release step | Result on `b69491235` |
| --- | --- |
| Typecheck and Biome | 0 errors and 0 warnings across 10,764 checked files. Biome passed with five informational findings. |
| Migrations and Python | Migrations passed. All 38 Python tests passed. |
| Vitest | 30,526 passed, 10 skipped, 3 failed. Files: 1,598 passed, 5 skipped, 2 failed. Failures covered the Send hover recipe and inactive-tab transitions. |
| Production build and chunks | Build passed. CanvasEditor measured 67,139 B gzip against its 67,048 B limit. The chained image and video checks stopped at this failure. |
| Fallow | One known cycle, zero new findings. |
| Playwright | 1,810 passed, 77 skipped, 24 failed, 0 flaky (1,911 total). The original V8 production test passed. |

The affected run used **`e8c4195256125ecf9f8fefc8c3385e3c2aba3eaf`**, port 6310, with `scripts/gates.sh agent`, base `b69491235`, 20 named browser specs, related unit tests and the normal smoke coverage. The release failures map to these repairs:

- `fbb2a47c5` updates the Send hover guard and checks its painted fill. `6499c7b5c` and `05fa8154f` fix and exercise tab hover transitions with both motion preferences.
- `825a56308` keeps Board geometry in its existing lazy module and removes duplicate module-view reconstruction. Canvas, Image and Video checks run with the original budgets.
- `08099e0c8` scopes the kit notice outro to dismissal. A tool-health notice had kept the old route and its interactive composer mounted during navigation. This explains the context-relevance, incognito, project-navigation, rename and queued-draft failures. The new production test samples the first Home DOM update and observes a real dismissal. A separate traced run recorded the queued draft PUT 19 ms after navigating to Settings. The original strict navigation assertions remain.
- `1df19de16` makes the title-refresh fixture return one row per chat, matching the API. `3ae64ce61` updates the older tab-deletion expectation to the approved Hungarian wording.
- `c4f1688a2` restores equal widths inside grouped sheet footers. The Instructions layout checks passed at 320, 360, 390, landscape and 200% zoom in the focused run.
- `3ded76806` follows the owner's clarification on Knowledge. Every Hungarian action label gets one line. A clickable file row gets a separate audit for its two-line title and one-line metadata.

An intermediate affected run on `3ded768068a7d89eb821521dce06f2eb7d54f67e` caught two test assumptions about reduced motion. The conventions guard matched a whole selector string instead of the dock within a grouped rule. The browser guard expected a literal 0s while the application globally specifies 0.01ms. `d9329fcd4` checks each selector, and `e8c419525` checks that the tab has no transition property. These commits change tests and progress notes only. The application source is identical across these two affected runs.

**Final affected gate passed in 4m39s.** Vitest passed 6,354 tests and skipped one in 228 passing files. Playwright passed 334 tests, skipped four opt-in Board export screenshots, and reported zero failures and zero flaky tests. All 24 browser cases that failed the full run passed individually in this run. The three original failing unit cases also passed. The one unit skip is in the image classifier suite.

Typecheck reported 0 errors and 0 warnings across 10,764 files. Biome passed with five informational findings. Migrations, all 38 Python tests, production build and Canvas/Image/Video budgets passed. CanvasEditor measured **66,709 B gzip** against the unchanged 67,048 B limit. Fallow reported the one baseline cycle and zero new findings. See `~/.codex/worktree-archive/ui-refresh-recheck-b69491235/affected-e8c419525/` for the final counts and `affected-3ded76806/` for the intermediate run (6,353 unit passes, one skip, one failure and 326 browser passes, four skips, eight failures).

## Visual evidence

The standard eight cells combine **1440 and 390 px**, **English and Hungarian**, and **light and dark**. The four desktop cells and four phone cells each cover both languages and both themes. Phone walkers used installed Chromium with touch emulation. The four additional 320 px cells used a 700 px initial height. Keyboard checks reduced the visible height to 364 px. These were local production builds using disposable accounts. The evidence includes browser measurements during interactions, screenshots of the resulting states and contact sheets. The walks were made on integration builds as individual repairs landed. The full and affected gate revisions are identified separately above.

On this Mac the new evidence is in `~/.codex/worktree-archive/ui-refresh-recheck-b69491235/visual/`. The `motion/` directory holds measurements for the rail, composer, Home, guide, file menu, records tables and admin pages. `board-320-final.log` and `board-note-final.log` contain the narrow hit tests. `consent-final.log`, `v3.log`, `v5-v10.log`, `v9.log` and `history-final.log` record dialog, History and stream results.

The revised Board walk is in `~/.codex/worktree-archive/ui-refresh-recheck-b69491235/revised-board/`. It repeats landing and refusal hit tests across the twelve cells and exercises Ask and Note independently at 320 × 364 and 390 × 364 visible. See `walk-final.log`, the per-cell JSON logs, screenshots and contact sheets. The final affected run also exercises the actual refusal action and the no-pan desktop case.

## Findings

Test names below identify files in the repository. The cells column records what was exercised, including where a shared component was checked through a representative caller.

| ID | Repair and local commit | Regression guard | Cells and interactions checked |
| --- | --- | --- | --- |
| V1 | Use defined opaque hover fills for primary and solid destructive buttons. Correct other undefined references found by the same guard. `52a785cad`, `fbb2a47c5` | `ask-me-first.spec.ts` checks the painted Send hover. `ui-kit-conventions.test.ts` scans fallback-free CSS property references across application source. | All eight. Compared Upload at rest and on hover. The original build went transparent in both themes. |
| V2 | Stack three sheet actions on phones, keep the desktop actions together, wrap the model name and explain the persistent Connections setting. `ba0ce3995`, `c4f1688a2` | `ui-kit.spec.ts` checks grouped sheet actions. `action-labels.spec.ts` checks the localized sentence, painted label lines and button geometry. | All eight. Opened consent, measured buttons, inspected comparison rows and text. Phone actions were 44 px high. |
| V3 | Default danger confirmations to Cancel and preserve explicit overrides. `b83bba4f3` | `ConfirmDialog.test.ts` checks danger, ordinary and explicit focus targets. | All eight on Knowledge document deletion. Verified the nine reported callers use the shared danger variant. |
| V4 | Measure the composer's natural height without a reduced-motion height transition. `3c6552b01` | `chat.spec.ts` fills twelve lines and deletes them at both widths with reduced motion. | All eight with reduced motion. Desktop measured 40 → 212 → 40 px, phone 44 → 140 → 44 px. Also checked the settled wrapper. |
| V5 | History Restore inherits the repaired positive-button fill. `52a785cad` | `ui-kit-conventions.test.ts` catches the undefined token used by this exact hover state. | All eight on Document History. Hovered desktop confirmation and tapped through to phone confirmation. Measured the fill after the interaction. |
| V6 | Give Restore its intrinsic label width in the shared History footer. `ba0ce3995` | `artifact-history.spec.ts` measures rendered Restore text through `button-label-lines.ts`. | All eight plus four 320 px cells on the shared preview footer through Document History. One painted line in every cell. |
| V7 | Show the collapsed rail tooltip on hover and focus. `fbde38d9e` | `branding.spec.ts` checks visibility, disappearance and viewport placement on hover and focus. | Four desktop cells. The collapsed rail is a desktop surface. Phone cells used the drawer. |
| V8 | Read both seconds and milliseconds before starting the Home glide. `b976cee9a` | `motion.test.ts` and `home-compact.spec.ts:273` read the real animation's `effect.getTiming().duration` and check reduced motion. | All eight. Normal motion measured 250 ms, reduced motion skipped the glide. The production regression also passed three consecutive isolated runs. |
| V9 | Carry the saved personal-data decision through terminal stream metadata to the live message. `0e24bdba6` | `stream-completion.test.ts`, `streaming.test.ts` and chat route `_helpers.test.ts`. | All eight. Sent a real local fixture turn to the cloud-classified provider, saw the note on the live reply, then reloaded and compared. |
| V10 | Diff visible words, show only the replaced wording, use a phone sheet and primary Undo. `1b9ce7e60` | `ChangePopover.test.ts` and the Document, keyboard and panel-swap e2e specs cover replacements and pure insertions. | All eight. Selected the corrected typo and read “limitted” alone. Checked desktop popover and phone sheet, including taps. |
| V11 | Fit landed marks and the ghost into the clear Board area after the review bar enters. Keep the Hungarian toolbar on one row. `6225b84c4` | `artifact-canvas-review.spec.ts` checks all five marks after the reply and motion settle. Timing guard `7341c384c`. The production chunk check and `floating.test.ts` guard the Board cleanup in `825a56308`. | All eight plus four 320 px cells. Inspected ring and ghost bounds against the floating controls after a real landing. |
| V12 | Let the Board shrink above the docked composer and place its selection trigger where a centre tap reaches it. `ca81e839c`, `b5eabbbe8` | `selection-pill-placement.test.ts` and `artifact-canvas-keyboard.spec.ts`. Note-tap guard `fd89817a7`. Floating geometry and bundle checks in `825a56308`. | 390 × 364 and 320 × 364 visible in both languages and themes. Checked Zoom, toolbar, trigger, Ask, Note and Escape. Desktop no-pan regression also passed. |
| V13 | Allow two lines for a model's description on phones. `9520b4580` | `model-guide.spec.ts` measures the rendered note. | All eight on the model guide. |
| V14 | Keep queued Edit and Delete labels whole using the shared button rule. `ba0ce3995` | `streaming.spec.ts` measures rendered labels on an actual queued follow-up. | All eight. Held a reply open, queued another message, inspected its controls. |
| V15 | Scope the records grid to body and footer rows. Keep header sort controls in their strip. `239f1f4e3` | `settings-profile-redesign.spec.ts` compares rendered header positions. | All eight. Checked phone records layout and desktop tables. |
| V16 | Use solid danger actions for Project Delete, artifact Delete and the two-step reset. `ef43b0bc8` | `ProjectItem.test.ts`, `ArtifactDeletePopover.test.ts` and `ResetTwoStepDialog.test.ts`. | All eight on Project Delete. Measured its red fill and inspected the dialog or sheet. |
| V17 | Replace obsolete File options rows with kit menu items. `978ae4c69` | `attachment-modal.spec.ts` checks the rendered rows. | All eight. Checked desktop hover/focus and phone tap, row stacking and 44 px phone actions. The fixture file used its preview fallback. |
| V18 | **Deferred by owner.** The 320 px changes-bar title can truncate. | No repair or new guard for this finding. | The 320 px Board was exercised for V11, V12 and V19. |
| V19 | Keep the refusal bar clear of the docked chat card using the V12 minimum-height fix. `ca81e839c` | `artifact-canvas-review.spec.ts` checks the centre of Show on a 320 px Hungarian touch viewport. `5f4c13045`, `7341c384c`. | All eight plus four 320 px cells. Checked actual hit targets and opening the refusal explanation. |
| V20 | Put Home and chat tool health on the same kit notice. Place actions under the text on phones and translate tool names. Scope the outro to a dismissal to release the outgoing route. `ba0ce3995`, `08099e0c8` | `action-labels.spec.ts`, `DegradedCapabilitiesBanner.test.ts`, `degraded-capabilities.test.ts` and `home-compact.spec.ts:354` (dismissal and immediate Home navigation). | All eight. Opened the degraded Home and chat states. Measured the action below the heading on phones. |
| V21 | Show the localized model refusal at the save bar and the refused field. Clear the reason when the user corrects the draft. `df56193ea` | `config-put.test.ts` and `settings-admin-system.spec.ts` reject a cloud title model. | All eight with an actual server refusal. Checked the field and the bar. |
| V22 | At desktop width stack the Campaigns editor above its preview. `fde34ebbd` | `admin-users-campaigns.spec.ts` measures editor and preview bounds. | All eight. Opened the editor with a slide and inspected the layout. |
| V23 | Let dense tables size columns to their content and wrap full model names. `005b5b55e` | `settings-admin.spec.ts` checks the model cell. | All eight. Read the model names and headers, checked table containment. |
| V24 | Use kit Analytics selects, checkboxes and search fields. Use full-width filters on narrow phones, per owner decision. `8af2595a8` | `admin-control-layout.spec.ts` checks control geometry, label fit and interaction. | All eight. Rechecked complete Hungarian defaults after the first two-column measurement showed clipping. |
| V25 | Keep Skills Edit intact while long descriptions wrap. `ba0ce3995` | `action-labels.spec.ts` checks Skills buttons with the rendered-line audit. | All eight, including the Hungarian desktop rows that previously squeezed Edit. |
| V26 | Use kit cards, search and group controls in Advanced and Effective configuration. Keep keys legible. `3e5ee1827` | `admin-control-layout.spec.ts` checks icons, fields, group targets and key rendering. | All eight on Advanced and Diagnostics. |
| V27 | Shorten the global and Advanced placeholders in both languages. `3e5ee1827` | `admin-control-layout.spec.ts` measures each placeholder against available text width. | All eight. Checked the complete placeholder strings at both widths. |
| V28 | Remove the tab label width cap and give inactive tabs a hover state that respects reduced motion. `0dcb653b9`, `6499c7b5c` | `admin-control-layout.spec.ts` checks clipping, desktop hover and touch selection. `hover-affordances.regression.test.ts` checks both transitions. | All eight on AI tasks and Diagnostics. The final admin run checked both motion preferences in all eight. |

## Owner decisions and walker follow-ups

| Area | Completed | Evidence |
| --- | --- | --- |
| Account | Compact photo Change. Email and Password open their sheets from the whole row, with a chevron. No password-change date was available to show. `b27ed1b71` | `SettingsProfileTab.test.ts`; both rows opened in all eight cells. |
| Hungarian terminology | Use beszélgetés throughout AlfyAI chat labels, including project counts, the placeholder, Guide and attachments. `1ecb65d1a`, `93fbcd616` | `i18n.test.ts`, existing component tests and the project walk in all eight cells. Third-party Teams terminology retains its service-specific wording. |
| Search, Files F9 | Every available scope can be selected before typing. Query results still control availability after typing. `75e790228` | `SearchModal.test.ts` and `search-modal.spec.ts`; keyboard and touch walk, all eight cells. |
| Files F2, F4 | Retry freshness uses the current attempt and heartbeat. Knowledge list and table dates use the app language. `699f583f8`, `7bcf0f81a` | File-production read model and card tests, date helper and DocumentsList tests. Eight list/retry cells and four desktop table cells. |
| Document D3-2, D4-4, D5-2 and Board History hint | Opening a mark updates the stepper. History help uses the visible action names. Both Hungarian tab-deletion prompts use fül. `a059208da`, `80fda1e1e` | Document keyboard e2e, History component and artifact History e2e, dictionary guards. Eight cells. |
| Kit F6 | Instructions shares the common Cancel label. Hungarian Search uses the Memory feature name. `193656119` | Instructions and Search tests. Eight cells. |
| Settings m6, m9, m10 | Format the two-step date in the selected language. Use the historical display name for the favorite-model tile. Restore keyboard focus to See details after returning from Activity. `88bbf0f97`, `826fad69f`, `4f8bbf270` | TwoStepSettingsRow, SettingsPersonalAnalytics and settings-profile-redesign tests. Eight cells each. |
| Chat S14 and S17 | Close Room when a carried draft opens. Use primary text for inline errors. `9f2816610`, `9801e3f97` | Context-usage and streaming browser specs. Eight cells each, including populated draft and measured notice contrast. |
| Adjacent fixes | The V2 desktop consent footer and comparison text address privacy H3-2 and H3-4. V11 addresses the two-row Hungarian toolbar. V20 addresses the legacy chat notice and unmapped tool names. | Real local consent, Board and tool-health walks. |

## Remaining scope

The owner deferred V18 and the walker notes. The public Privacy page's name and wording await approval under R22. The admin majors were included. The remaining walker minors below were left for a later pass after the major repairs, the explicit owner decisions and their interaction checks. Their reproduction steps remain in the linked reports.

| Walker | Remaining minor items |
| --- | --- |
| [Kit](verify-2026-12-03/kit-REPORT.md) | F4 Connections chip width and F5 Hungarian selection dock. F3's Home banner close uses the kit control now; its independent hit size was not recorded. |
| [Shell](verify-2026-12-03/shell-REPORT.md) | Collapsed rail gear/expand arrangement, clipped long project composer placeholder, and the project-deleted toast overlapping the notice. |
| [Chat](verify-2026-12-03/chat-REPORT.md) | In-use model indicator, Room summary link wrapping and cost legend typography, first-keystroke toolbar jump, small icon-only chip targets, slash-tray layout, waiting-message styling and cut-off wording. |
| [Document](verify-2026-12-03/document-REPORT.md) | D4-3 folded History summary, remaining D3-3 mark/bar styling, D1-1 peek dismiss, D5-1 conflict banner and clipboard explanation, D2-1 Notes metadata/actions, D2-2 toast Undo target. |
| [Board](verify-2026-12-03/board-REPORT.md) | Strong rings on both photos, desktop photo-chip width, review-bar hierarchy and the one-block Undo state, empty row when all operations are refused, the 320 px assistant preview, History Undo hit area and success notification. |
| [Files](verify-2026-12-03/files-REPORT.md) | F3 selection dock, F5 duplicated/clipped row metadata, F6 small file actions/Back and F7 focus after closing a release-deck picture. |
| [Settings](verify-2026-12-03/settings-REPORT.md) | m1 typography floor, remaining m2 phone targets, m4 activity period/caption, m5 Users separator, m7 selected campaign hover, m8 chart tooltip separators, m11 untranslated admin content, m12 campaign seed wording, m13 two-step acknowledgement checkbox and remaining m14 capitalization. |
| [Privacy and Connections](verify-2026-12-03/privacy-REPORT.md) | H2-2 guide explanation, H2-3 region localization, H3-3 header alignment, H3-5 privacy card spacing, H4-1 revoke-dialog spacing, H5-1/H5-2 OwnTracks layout and validation, H6-1 export dates and X-2 Hungarian connection-date punctuation. |

An additional Board observation remains open. With the phone keyboard leaving 364 px visible, the selected sticky note’s own Edit/color/Delete toolbar can cover the centre of its focused text area. The earlier and revised walks both record this in `textareaTop` and `overlapWithText.nodeToolbar`. The Board toolbar, Zoom, selection trigger, Ask and Note tested for V12 remain reachable. The separate note-editing overlap is recorded for follow-up.

The browser evidence comes from local Chromium with touch and reduced-motion emulation. Real devices, live models, Google revoke and a production OwnTracks recorder remain outside this local re-check.
