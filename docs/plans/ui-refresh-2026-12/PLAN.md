# AlfyAI 3.0 UI refresh: the build plan

Written by Claude Code (Sonnet 5.5) for Codex, 2026-12-01; the Document editor's slices (D1 to D5), the board's (B1 to B5), the public pages' (P1 to P4) and the owner's answers in section 4 were added on 2026-12-02. It builds `docs/design/ui-refresh-2026-12/SPEC.md` (the owner's decisions) from the approved mockups in `docs/design/ui-refresh-2026-12/mockups/` (written `mockups/` below).

- Every app path was checked with `git ls-files` on `20592ab5b` (origin/main when this branch was cut). "new" marks a file to create.
- Short paths: a name starting with `ui/`, `chat/`, `sidebar/`, `layout/`, `analytics/`, `guide/`, `drawings/`, `search/`, `campaigns/`, `home/`, `instructions/`, `artifacts/` or `document-workspace/` is under `src/lib/components/`; `settings/…`, `knowledge/…`, `projects/…`, `admin/…` and `_components/…` are under `src/routes/(app)/` (a route under `chat/[conversationId]/` is always written in full); `stores/`, `client/`, `utils/`, `actions/`, `i18n/` are under `src/lib/`; a `*.spec.ts` is under `tests/e2e/`. A bare file name continues the folder of the path before it in the same bullet; `system/…` and `users/…` continue `settings/_components/`, `preview-runtime/…` continues `document-workspace/`.
- Where this plan and SPEC.md disagree, SPEC.md wins; where a mockup and SPEC.md disagree, SPEC.md wins.

## 0. Start here

Codex starts from `docs/plans/ui-refresh-2026-12/CODEX-PROMPT.md`, the one prompt to paste. It sets up a worktree of its own from the branch that holds this package (`claude/ui-refresh-design`), so the package must be committed on that branch first.

Words you will meet:
- **Alfy** is the assistant. **Atlas** is the deep-research job. **ai.dev** is the staging site.
- **The kit** is the shared set of pieces (buttons, fields, menus, dialogs, toasts, notices, lists, data pieces, the section index) the mockups were built on. **Soft** is its look.
- **Room used** is the chat's context usage (the ring in the composer). **Connections** are the person's linked accounts.

**How the owner works**
- Short, plain answers, the point first. The owner reads English and Hungarian.
- Every label, error, empty state and aria string ships in both, in short natural Hungarian that fits a row at 360 and 390 px (no repeated words between a heading and its title, no keyboard chords on touch screens). The Hungarian below is proposed; the owner checks it at the end of each surface.
- "I don't want to maintain double the amount of design pieces. The whole point here is consistency." One kit, one source.
- Words from the person's side: never "context", "compaction", "capsule" or "working set" on a screen for people, and "tokens" only on the usage screens (Your activity, Admin › Analytics; R14). Errors say what happened and what to do, without codes.
- The owner reviews by clicking, so each slice's Acceptance says what to click. The Mac is shared: run the gate once per slice, at the end.

**Gates** (AGENTS.md, "Mandatory Verification", is binding)
- At the end of each slice: `scripts/gates.sh agent <out-dir> --port <base> <the e2e specs the slice names>` (about 4 minutes).
- While iterating: `npm run check`, `npm test`, `npm run build`, `npx biome check src scripts tests`. Never run `check` or `test` while a build runs. Node 22: `export PATH=/opt/homebrew/opt/node@22/bin:$PATH`.
- A fresh worktree has no `node_modules`: run `npm ci` first. Set `PLAYWRIGHT_SKIP_BROWSER_GC=1` and never run `playwright install` (it deletes the browsers the other checkouts use).
- `npm run check` stays at 0 errors and 0 warnings; the build stays warning-free.
- Fallow's baseline holds 0 unused files, exports and component props, so **a new Svelte component or exported symbol needs a consumer in the same slice**. A kit component lands together with its first consumer, never alone.
- The release gate (`scripts/gates.sh release <out-dir> --port <base>`) runs once, after the last slice, before you tell the owner it is done.
- Docs check before Svelte 5, SvelteKit, Tailwind 4, Vitest or Playwright code (Context7 or the Svelte MCP; say what you read). Verify in particular `@import "…" layer(components)` in Tailwind 4, Svelte 5 snippets and attachments, and `ResizeObserver` use in components.
- Nothing ships until the last slice. The owner may look at a build on ai.dev: push an explicit SHA only when the owner asks (`git push origin <sha>:refs/heads/dev`).

**Rules for every slice**
1. **Port, do not paste.**
   - The kit's sources in `mockups/kit/tools/src/css/*.css` are the reference for tokens, sizes and states.
   - `mockups/kit/kit.js` is the mockup's harness (menus, toasts, section index): do not port it. Rebuild each behaviour in Svelte with the app's own utilities (`chat/anchored-popup.ts`, `utils/focus-trap.ts`, `utils/portal.ts`, the `DialogShell` dialog stack, `actions/spotlight.ts`).
   - Conversions: `[data-device="phone"] X` becomes `@media (max-width: 639px) { X }` (the app's phone threshold is `PHONE_MAX_WIDTH = 640` in `utils/viewport.svelte.ts`); the kit's `--hit` is 44px on phones and under `(pointer: coarse)`; the kit's dark values go under the app's `.dark` class; `.kit-*`, `.is-hover/.is-focus` and `95-harness.css` are not ported.
2. **One owner per piece** (the map in section 1). A feature component arranges kit pieces (margin, grid, order, flex sizing, position, `display: none`, documented parameters such as `--dialog-w`) and never restyles them (colour, size, radius, padding, type, border, shadow). A missing variant goes into the owner.
3. **Delete the old thing in the slice that replaces it**: scoped `<style>` rules, `:global(...)` rules, Tailwind one-offs, dead i18n keys, dead tests. Svelte's scoped styles are unlayered and beat the kit's `@layer components` rules, so a leftover local rule silently wins.
4. **Keep every `data-testid`, role and accessible name** the specs use, or change the spec in the same slice and say so in the commit message.
5. **Words in both languages**, in the right file of `src/lib/i18n/`: `common.ts` (shell, sidebar, header, notices, `settingsConnections`), `chat.ts` (chat, composer, model guide, ring), `settings.ts` (settings, admin, analytics, campaigns), `knowledge.ts`, `projects.ts`, `skills.ts`, `guide.ts`. Reuse a key that exists. Keys below are suggestions.
6. **Feature Guide** (root AGENTS.md): a moved or renamed control updates its entry (`guide/guide-content.ts`, `i18n/guide.ts`) and its drawing (`drawings/`, `guide/drawings/`, `guide/drawings/section-drawing-spots.ts`), and keeps its `spotlightTarget` marker so Show me still finds it. `guide/drawings/drawings.test.ts` and the `SHOW_ME` table in `tests/e2e/feature-guide.spec.ts` stay green.
7. Svelte 5 runes only; Lucide icons only; tokens only (no literal colour, shadow, radius or `z-index`); sentence case, never uppercase labels; the serif only for a page's own top title.
8. Phone: every control has a 44px hit area and fields are 16px. What a slice redesigns shows what matters without hover, as its mockup draws it (a row's own actions may show on hover and focus on desktop if touch always shows them, as the sidebar does). Hover-only details on surfaces no slice redesigns stay, restyled with the kit (SPEC §1.8, Z2).
9. Check light and dark, English and Hungarian, 1440 and 390 px against the mockup page: open `mockups/<page>/index.html`. Its bar switches Before and After, desktop and phone, theme, language and reduced motion; its "What changes" list is the spec of the surface; its `<page>.css` shows the arrangement the owner approved.
10. End each slice with a three-line note to the owner: what changed, what to click (the Acceptance), what is left.
11. **Edge cases and motion are part of done** (SPEC §4). Every piece a slice builds or touches handles long text and Hungarian, a narrow column (the resizable sidebar is 240-480px; a docked panel; 1280×720; a 320px phone), many items and no items, 200% zoom, and opens, closes and changes state with the motion recipe for its kind (reduced motion: the states without the movement). Section 2b says which slice owns which case; its tests cover them.

**A slice reads:** Goal · Owner decisions (SPEC section) · Mockup · Files · Delete · Strings · Guide · Tests · Acceptance · Depends on. A field is left out when it is empty.

**Not in this package:** "Answer now" (the owner removed it), the 3.0 release deck (made in Claude), a version bump or CHANGELOG entry, any deploy.

**The e2e sets AGENTS.md names, used below**
- `[shell]` = `tests/e2e/login.test.ts tests/e2e/search-modal.spec.ts`
- `[chat]` = `tests/e2e/chat.spec.ts tests/e2e/streaming.spec.ts tests/e2e/conversation.spec.ts`
- `[composer]` = `chat.spec.ts conversation.spec.ts` plus `composer-chips.spec.ts composer-command-v1.spec.ts composer-outline-popover.spec.ts file-drag-drop.spec.ts send-with-enter.spec.ts`
- `[settings]` = `tests/e2e/settings-admin.spec.ts tests/e2e/login.test.ts` plus `settings-profile-redesign.spec.ts settings-connections.spec.ts settings-admin-system.spec.ts admin-users-campaigns.spec.ts admin-last-active.spec.ts two-step-sign-in.spec.ts`
- `[knowledge]` = `tests/e2e/knowledge.spec.ts tests/e2e/memory-subjects.spec.ts`
- `[guide]` = `tests/e2e/feature-guide.spec.ts`
- `[artifact]` = the `artifact*.spec.ts` files of the kind
- `[document]` = `tests/e2e/artifact-document.spec.ts` plus `artifact-document-comments.spec.ts artifact-document-friction.spec.ts artifact-document-keyboard.spec.ts artifact-document-prose.spec.ts artifact-document-review-bar.spec.ts artifact-document-selection-bubble.spec.ts artifact-document-touch-targets.spec.ts document-type.spec.ts read-aloud-document.spec.ts`
- `[history]` = `artifact-history.spec.ts artifact-history-live.spec.ts artifact-history-presses.spec.ts artifact-versions.spec.ts artifact-panel-history.spec.ts images-history.spec.ts`
- `[canvas-review]` = `artifact-canvas-review.spec.ts artifact-canvas-pill.spec.ts artifact-canvas-pill-phone.spec.ts artifact-canvas-comments.spec.ts artifact-canvas-alfy-blocks.spec.ts artifact-canvas-floating.spec.ts artifact-canvas-friction-board.spec.ts artifact-canvas-phone-board.spec.ts artifact-canvas-rail.spec.ts artifact-canvas-selection.spec.ts artifact-canvas-unsaved-step.spec.ts`: the board shares the Document's review pieces (R18), so these stay green with unchanged expectations until the board's slices (B1-B5) change them on purpose
- `[public]` = `tests/e2e/login.test.ts tests/e2e/auth.spec.ts tests/e2e/session-expiry.spec.ts tests/e2e/two-step-sign-in.spec.ts` plus the specs P1-P4 add
- The gate also runs the `@smoke` tests of every other file.

## 1. The kit in the app

**Where it lives.**
- `src/app.css` keeps the tokens (`:root`, `.dark`), the base rules and the incognito stage rules, and imports the kit's families from a new folder `src/lib/styles/kit/` that mirrors `mockups/kit/tools/src/css/` file by file (`10-base`, `20-buttons`, `30-fields`, `40-menus`, `50-dialogs`, `60-feedback`, `70-states`, `80-lists`, `82-data`, `85-section-index`, `90-chrome`, and `91-document` with direction A's pieces only, ported by the D slices). A reviewer can diff the app against the kit.
- Each file is imported into `@layer components` (`@import "./lib/styles/kit/20-buttons.css" layer(components);`; keep the new `@import` lines together with the first one, above `@config` and `@source`: an `@import` after other rules is dropped). Tailwind utilities still win over kit classes: that is how placement works.
- `93-soft.css` is not a file: fold each of its rules into the piece it restyles.
- SPEC says "a class family in `src/app.css`": this is that, split by family.

**The map: one owner per piece.** "Today" is what each owner replaces.

| Piece (kit README section) | Owner in the app | Today |
| --- | --- | --- |
| Tokens, layers, sizes (§5) | `src/app.css`, `tailwind.config.ts` | literal values; `z-[9999]`, `z-[150]`, `z-[140]` in 40 files |
| Buttons, links (§6.1, §6.9) | `kit/20-buttons.css` (`.btn-*`), no component | outline `.btn-*`; `.composer-send`, `.error-retry`, `.toast-entry-action`, `.session-expired__action` |
| Fields (§6.2) | `kit/30-fields.css`; `settings/_components/PasswordField.svelte` | page-global `.settings-input` and `.settings-select` in `settings/+page.svelte`; Tailwind one-offs |
| Segmented control, switch (§6.2) | `ui/SegmentedControl.svelte` (new), `ui/Toggle.svelte` | `.settings-seg*`, `PageSwitcher`, `.pref-pill`, `.timeline-toggle-btn`, `system/SystemToggle.svelte` |
| Chips, count badge, tooltip (§6.3, §6.6) | `kit/60-feedback.css`, `kit/40-menus.css`; `ui/InfoTooltip.svelte` | per-surface chips |
| Menus, popovers, trays, sheets (§6.3) | `ui/Menu.svelte` (new) | `sidebar/conversation-menu.css`, `.header-menu`, composer submenus; 24 files with `role="menu"` |
| Dialogs, sheets, confirms (§6.4) | `ui/DialogShell.svelte`, `ui/ConfirmDialog.svelte`, `ui/ConfirmHost.svelte` (new) | `window.confirm`; hand-made modals |
| Toasts (§6.5) | `ui/Toast.svelte`, `stores/toast.ts` | Tailwind plus scoped style; 14px X |
| Notices (§6.5) | `ui/Notice.svelte`, `ui/NoticeLayer.svelte` (new) | `ServerUpdateNotice`, `ServerDrainingNotice`, `SessionExpiredNotice`, `FeatureNoteStrip`, `ErrorMessage` |
| Lists, tables, tiles, toolbars, tab strip, inline edit (§6.8) | `kit/80-lists.css`; `analytics/DataTable.svelte` | six private row anatomies |
| Empty, loading, error states (§6.7) | `kit/70-states.css`; `ui/Spinner.svelte` | per-surface skeletons and spinners |
| Section index (§Section index) | `ui/SectionIndex.svelte`, `ui/SectionLayout.svelte` (new) | `PageSwitcher`, `SystemNav`, `SystemTabs`, the phone jump chips |
| Data pieces (§6.10) | `analytics/` (`Stat`, `Meter`, `Legend`, `DataChart`, `DataTable`, `PeriodNav`) | `StatCard`, hand-built columns, Chart.js in `AnalyticsChart` |
| App chrome (§7) | `layout/Sidebar.svelte`, `layout/Header.svelte`, the composer shell, the side panel | per-page copies |
| Model chip and guide (§7.7) | `chat/ModelSelector.svelte`, `chat/ModelSelectionGuideModal.svelte` | picker plus guide modal |
| Document editing (§6.13) | `kit/91-document.css`; `artifacts/ReviewBar.svelte` (the changes bar, shared with the Canvas), `artifacts/document/ChangePopover.svelte` and `artifacts/document/NoteCard.svelte` (new); the quote chip, the docked form and the reply peek of `chat/MessageInput.svelte`; `msg-quote` in `chat/MessageBubble.svelte` | the `ChangeBar` pill, `ReviewBar`, `RefusalNotice` in the margin, `CommentThread` and `CommentCard` (all kept for the Canvas, R18) |
| Board review and notes (§6.14) | `kit/92-board.css` (`board-ring`, `board-ghost`, `board-pin`, `board-work`); the Document's bar, popover and note card | `AlfyChangeLayer`'s pill, `CanvasReviewBar`'s Keep, `CanvasReviewNotices`, numbered comment pins, `HistoryDiffLayer`'s own `.ghost` and `.ring` |
| The public frame (§7.8) | `kit/94-public.css` (`public-page` and its parts, `empty--page`); `PublicPage.svelte` (new) | four hand-made pages: the login and error card, about's and privacy's own headers and footers |

## 2. Order and lanes

One thread builds in this order, which is also the numbering: **K1 to K8** (the kit), **X1, X2** (pop-ups, notices), **S1 to S22** (surfaces), **D1 to D5** (the Document editor), **B1 to B5** (the board's notes and review), **P1 to P4** (sign in, errors, About, Privacy), **H1 to H6** (privacy: less data leaves AlfyAI), **Z1, Z2** (rules and sweep).

For parallel worktrees:
- K1 first, then K2 to K8 (they may overlap once K1 is in), then **X1 and X2, one after the other**: X1 touches the chat page, the sidebar, the document tabs and the skills surface, X2 `src/routes/(app)/+layout.svelte`, and later lanes build on both. Then the lanes, each slice only once the slices it "Depends on" are merged:
  - **A:** S1 → S2 → S3. **B:** S4 → S5 → S6 → S7 → S8 → S9 → S10. **C:** S11 → S12; S18 → S19.
  - **D:** S13 → S15 → S16 → S17 → S22 (Home, after S2 and S3 too), with S15 only after S3 (both change `home/HomeSurface.svelte`); S14 after S7 and S16 (both change `chat/MessageInput.svelte`). **E:** S20, S21.
  - **F:** D1 → D2 → D3 → D4 → D5 → B1 → B2 → B3 → B4 → B5, one after another, starting once S14, S16, S17 and S19 are merged (D1 changes the composer, which S14 and S16 also change, and the side panel).
  - **G:** P1 → P2 → P3 → P4, once K8 and S2 are merged (P2 also waits for S5, P3 for S1 and S3; P4's text waits for the owner's approval, R22).
  - **H:** H1 → H2 → H3 → H4 → H5 → H6, server-side work that can start after K1 (H2 waits for S13, H3 for S4, H5 for S9, H6 for S5).
  - Z1 and Z2 come last, in one thread.
- **Shared files.** The i18n files, `guide/guide-content.ts`, `i18n/guide.ts`, the `drawings/` files, `src/app.css` and `tests/e2e/helpers.ts` are touched by many slices. A lane edits them only for its own keys, entries and helpers, and the orchestrator merges one lane's slice at a time into the integration branch, resolving these files by keeping both sides, then re-runs that slice's gate. Two lanes never edit the same component at the same time.
- **Ports.** Each lane runs its gates with its own `--port` base (for example 4400, 4500, 4600, 4700, 4800, 4900, 5000, 5100), so their servers never meet.

## 2b. Edge cases and motion: who owns what

SPEC §4 is binding. Each line names the slice that builds the rule and the test that holds it; `ui-kit.spec.ts` is the new spec K2 starts, run at 1440×900, 1280×720, 390×844 and 320×640.

| Rule (SPEC §4) | Slice | Test |
| --- | --- | --- |
| Motion recipe per kind (menus and popovers, sheets, dialogs, the drawer, toasts, notices), closing quicker than opening, reduced motion keeps the states | K4, K5, K6, X2 | `ui-kit.spec.ts`: each opens and closes with a transition in normal motion and none under `prefers-reduced-motion`; extend `reduced-motion-transitions.regression.test.ts` to `src/lib/styles/kit/` |
| In-place changes ease (switch, segmented, section index fill, chips, save bar, Show more rows, switch-mode panes fading in, ring arc and meter, composer growth, Queued strip, Send ↔ Stop) | K3, K7, K8, S1, S8, S14, S15, S16 | unit tests assert the transition classes; e2e measures only after `waitForMotionToSettle` |
| Sidebar 240-480px: Knowledge Base \| Guide keeps icon + label while each half is ≥ 120px, labels only below (container query, never two rows); titles truncate, counts never; the rail shows both as icon buttons | S1 | `ui-kit.spec.ts`: the pair at sidebar widths 240, 300 and 480 (set `sidebarWidth`), no overflow, no wrap |
| Everything keys on its own column width: the index's button below ~640px, the 880px column shrinks, tables become labelled rows below ~36rem, menus and the Meter card stay in the viewport, the notice layer centres on the main column at any sidebar width | K8, S7, S10, S14, X2 | `ui-kit.spec.ts` at 1280×720 with a 480px sidebar and with the file panel docked |
| Composer chip row stays one line; shrink order: Connections → icon + count, Attach → icon, model name ellipsis, then icon + chevron below ~320px; + and the ring never hide; attachment chips: two rows then sideways scroll; a file chip keeps its extension | S15, S16 | `ui-kit.spec.ts` at 320 and 390 in Hungarian with a 40-character model name |
| Phones: keyboard up keeps the field, Queued strip and Send in view; sheets ≤ ~90% of the visible height and scroll inside; safe areas; landscape | K4, K5, S15, S16 | e2e at 390×844 and 844×390 (the visual viewport) |
| Long names truncate on one-line rows (sidebar, phone header, profile row, account menu, model chip, table cells); wrapping titles clamp to two lines; the full name stays reachable | K7, S1, S2, S12, S13 | e2e with 80-character names |
| Hungarian at 360px; `hyphens: auto` with `lang`; `overflow-wrap: anywhere` last; no button grows past its container | every slice | each slice's e2e in Hungarian at 360 |
| Toasts wrap to two or three lines, centred; at most three stack, oldest first out; system notices stack updating → draining → update available, toasts step down | K6, X2 | `ui-kit.spec.ts` |
| Numbers in the reader's language; compact large values; counts exact to 999 then "999+"; zero and empty are drawn ("Free", the zero headline, "No messages this month yet") | S1, S7, S10, S13, S14 | unit tests on the formatters; e2e in Hungarian |
| Empty states for every list; Recent 20 at a time; Connections two columns from four accounts then scroll; long indexes scroll in their sticky column; the guide scrolls with a fixed header | K8, S1, S3, S11, S13, S16 | e2e with zero and with 200 items |
| Old links redirect; switch-mode panes push history; Settings scrolling never writes it; the analytics period stays for the visit | S4, S6, S7, S8, K8 | S4's redirect tests; Back steps between panes |
| A follow-up that cannot be sent behaves like any unsent message (S17, R7); Thinking off and disabled for a model that cannot think; a gone model shows plainly; you can't remove yourself or the last admin; losing admin rights mid-visit lands on Settings; "Also delete its chats" unticked; Room used at 100% = 92%; a failed carry-over keeps you in the chat | S16, S17, S13, S9, S8, S3, S14 | unit tests per rule |
| Layers: Escape closes the top-most only, focus returns; the signed-out bar is above everything but the system notices | K4, K5, X2 | `dialog-focus-trap.spec.ts`, `ui-kit.spec.ts` |
| Zoom and large text: at 200% nothing is clipped, no touch control drops below 44px, layouts reflow through the column-width rules | every slice; K1 to K8 for the kit pieces | `ui-kit.spec.ts` at 200% (a 720×450 viewport with `deviceScaleFactor: 2`, and the page's own zoom) on every kit piece; each surface slice opens its page once at 200% in its e2e |
| Accessibility: every chart and the meter have a text equivalent; the section index marks the current item; the + menu's columns move with the arrow keys; system notices use `role="status"` (updates) or `role="alert"` (signed out); every new piece works with reduced motion and in dark | S7, S10, S14 (text equivalents); K8 (`aria-current`); S16 (arrows); X2 (roles); every slice (reduced motion, dark) | unit tests per component (`<desc>` and the meter's label, `aria-current`, arrow keys, roles); `ui-kit.spec.ts` runs each piece under `prefers-reduced-motion` and in dark |
| The Document editor: a two-line quote, the summary's ellipsis, 999+, the phone bar on one row at 360px in Hungarian, many notes, a landing in another tab (SPEC §4, "The Document editor") | D1, D2, D3 | their e2e in Hungarian at 360px, with 30 changes and with 40 notes |
| Document motion: the bar rises and sinks, the popover opens from its mark, marks fade when they clear, the work strip, the lock and the reply peek fade or rise; reduced motion keeps the states | D1, D3 | unit tests on the transition classes; e2e measures only after `waitForMotionToSettle` |
| The board: many changed blocks (stepper, 999+), a dashed ring on a block left alone, ghosts under nearby blocks, a pin's 44px hit on a small block, the phone bar on one row at 360px in Hungarian with the floating tools above the docked composer; rings, ghosts and pins fade, a moved block glides, the popover opens from its block, reduced motion keeps the states (SPEC §4) | B1, B2, B3 | their e2e at 1440 and 390, in Hungarian at 360px, with reduced motion |
| Public pages: a long email, Hungarian at 360px, a 320px phone, landscape with the keyboard up, 200% zoom, a pasted code with a space or a dash, the throttle countdown, Privacy's index scrolling in its column and a jump landing below the top bar (SPEC §4) | P1, P2, P4 | `[public]` and P4's new spec at those sizes |

## 3. Slices

### K1. Tokens, layers and Soft buttons
- **Goal:** the token set, one phone and touch rule, the layer tokens, and Soft buttons and links in light and dark. The kit's CSS home exists.
- **Owner decisions:** SPEC §1.2, §1.3, §1.6, §2.10.
- **Mockup:** `mockups/kit/gallery.html` (Tokens, Buttons), kit README §5 and §6.1, sources `00-tokens.css`, `10-base.css`, `20-buttons.css`, `93-soft.css`.
- **Files:**
  - `src/app.css`: add the kit tokens to `:root` and `.dark`: `--danger-fill`, `--radius-control` (10px), `--radius-control-sm` (8px), `--surface-raised`, `--surface-hover`, `--surface-selected`, `--control-h` (38px), `--control-h-sm` (32px), `--icon-btn`, `--hit`, `--field-font`, the layers (`--z-scrim` 50, `--z-drawer` 55, `--z-dialog` 60, `--z-panel` 62, `--z-menu` 65, `--z-tooltip` 67, `--z-toast` 70, `--z-notice` 75), `--chart-1..5`, `--chart-grid`, `--ramp-1..7`, `--shadow-pop`, `--composer-bg`.
  - **The side panel's layer.** Today the panel sits at `z-index` 95 and 115 (`document-workspace/DocumentWorkspace.svelte`) and opens above a project's Files dialog (`project-panel-over-dialog.spec.ts`); the kit drew it at 30. `--z-panel` keeps it above a dialog it opens from and below menus, toasts and notices; a dialog the panel itself opens stacks above it through the `DialogShell` stack.
  - **Convert every `z-index` literal of 50 or more to the layer tokens in this slice** (`grep -rnE "z-\[[0-9]+\]|z-index:\s*[0-9]{2,}" src`: about 40 files), keeping today's relative order. Otherwise K6's toasts (70) would sit under the panel and under Search (100) until Z2.
  - Dark parity: `--accent-fill` `#b85a33`; `--on-accent` and `--on-danger` white in both themes (white on `#b85a33` is 4.62:1, on the light `#ae5630` 5.03:1, on `#c62828` 5.62:1).
  - Replace the `.btn-*` block (about lines 689 to 850) and the phone block that forces 48px with `!important` (about 930 to 975) with token sizes: 44px on a phone, as the kit.
  - `tailwind.config.ts`: `danger.fill`, `on-danger`, `surface.raised`, `radius.control`, `zIndex` from the layer tokens.
  - New `src/lib/styles/kit/10-base.css` and `20-buttons.css`.
- **Dark sweep.** Every `var(--on-accent)` or `text-on-accent` must sit on `--accent-fill`, not `--accent` (white on `#d4836b` is 2.89:1). Paths are relative to `src/lib/components/` unless they start with `src/`:
  - `document-workspace/DocumentWorkspace.svelte`, `guide/GuideRow.svelte`, `guide/drawings/MakeDrawing.svelte`, `sidebar/ConversationItem.svelte`
  - `artifacts/document/CommentThread.svelte`, `artifacts/document/ChangeBar.svelte`, `artifacts/image/ImageCardBody.svelte`, `artifacts/takes/take-card.css`
  - `artifacts/canvas/HistoryDiffLayer.svelte`, `artifacts/canvas/CommentPins.svelte`, `artifacts/canvas/nodes/BlockEditForm.svelte`
  - `chat/MessageInput.svelte` (`.composer-stop-accent`, rebuilt in S15), `chat/ErrorMessage.svelte` (`--on-danger`)
  - Find the rest with `grep -rn "on-accent\|on-danger" src`.
- **Delete:** the outline `.btn-primary/-secondary/-danger`, `--on-accent-hover`, the 48px `!important` block, `.btn-lg` and `.btn-icon-sm/-lg` if nothing uses them.
- **Strings:** none. **Guide:** `drawings/DrawnButton.svelte` and the parts that draw buttons take the Soft look (tokens only).
- **Tests:**
  - Update `src/lib/components/artifact-color-contrast.test.ts` (the "filled control contrast in dark mode" pairs become `on-accent` on `accent-fill` and `on-danger` on `danger-fill`, both themes, 4.5:1), and in the same folder `checkbox-tick-contrast.test.ts`, `gold-tint-tokens.regression.test.ts`, `reduced-motion-transitions.regression.test.ts`.
  - `src/lib/components/hover-affordances.regression.test.ts`: add `src/lib/styles/kit/*.css` to its scope, so the kit is held to the same radius and transition rule.
  - New `tests/integration/ui-kit-conventions.test.ts` v0 (`// @always-run:`): every token above exists in `:root` and in `.dark`.
  - e2e `[shell]`, `[settings]`, `project-panel-over-dialog.spec.ts`, `search-modal.spec.ts`, `server-update.spec.ts` (the layer order).
- **Acceptance:** In the old layouts every primary button is solid clay with white text, every secondary a soft grey with no outline, and Delete in a dialog solid red, in light and dark. Tab shows the clay focus ring. On a phone buttons are 44px.
- **Depends on:** nothing.

### K2. Fields
- **Goal:** one field family. The settings page's private field vocabulary leaves `settings/+page.svelte`.
- **Owner decisions:** SPEC §1.2, §1.6. **Mockup:** gallery Fields, README §6.2, `30-fields.css`.
- **Files:**
  - New `src/lib/styles/kit/30-fields.css`: `.field`, `.input`, `.textarea`, `.select` (a wrapper), `.search`, `.check/.checkbox/.radio` (replaces `.custom-checkbox` in `app.css`; keep its data-URI tick), `.range`, `.field-surface` with `.input--bare` (its focus ring shows only while the text control inside has keyboard focus, `:has(textarea:focus-visible, input:focus-visible)`, so a click on a button inside draws none; the composer uses it in S15), `.input-wrap/.input-trailing/.input-status/.field-count/.input--code`.
  - `settings/+page.svelte`: delete `:global(.settings-input)`, `:global(.settings-select)` and their phone rules.
  - Rename the class in its 13 users under `settings/_components/`: `SettingsProfileTab`, `ConnectionDetailModal`, `ConnectWizardModal`, `PasswordField`, `UserSkillsSettingsSurface`, `ModelForm`, `CreateUserModal`, `SettingsAdminUsersPane`, `connections/BoschHostedSetup`, `connections/BoschBikeNames`, `users/ResetTwoStepDialog`, `campaigns/SlideEditor`, `campaigns/CampaignDialog`.
  - Also `src/lib/components/read-aloud/voices/ReadAloudSettingsCard.svelte` (two `settings-select` uses), the admin fields `system/ValueField.svelte`, `system/SecretField.svelte`, `system/SystemSearch.svelte` and the login page fields (`src/routes/login/+page.svelte`).
  - `PasswordField.svelte`: the eye is a real 44px `input-trailing` button the keyboard reaches, with `aria-pressed`.
- **Strings:** reuse `settings_showPassword` and `settings_hidePassword` (they exist).
- **Guide:** `drawings/DrawnSelect.svelte` takes the soft fill.
- **Tests:** new `settings/_components/PasswordField.test.ts` (Tab reaches the eye, `aria-pressed`); `src/lib/components/checkbox-tick-contrast.test.ts`; `src/routes/login/login-page.test.ts`; e2e `[settings]`; new `tests/e2e/ui-kit.spec.ts` (fields are 16px and 44px high at 390).
- **Acceptance:** A Settings field has a soft fill and a faint line and fills with the page colour on focus; on a phone it is 16px (no zoom); the password eye can be tabbed to.
- **Depends on:** K1.

### K3. Segmented control, switch, chips, count badge, tooltip
- **Goal:** the Soft track `.seg` as one component, one switch, soft chips.
- **Owner decisions:** SPEC §1.2. **Mockup:** gallery Fields (segmented, switch) and Chips, README §6.2, §6.3 (tooltip), §6.6, `30-fields.css`, `60-feedback.css`, `93-soft.css` §2 and §3.
- **Files:**
  - New `ui/SegmentedControl.svelte` (props `items {id,label}`, `value` bindable, `ariaLabel`, `size`; full width with 44px options on a phone). First consumer: the three `.settings-seg` rows in `settings/_components/SettingsProfileTab.svelte`; then delete `:global(.settings-seg*)` in `settings/+page.svelte`.
  - `ui/Toggle.svelte` becomes the kit `.switch` (44×24, a clearer off track, props unchanged).
  - Delete `settings/_components/system/SystemToggle.svelte` and `.sys-toggle` in `system/system.css`; its users take `Toggle`.
  - New `src/lib/styles/kit/60-feedback.css` (chips, `count-badge`) and the tooltip rules in `40-menus.css`; `ui/InfoTooltip.svelte` follows the kit tooltip (a tap on touch, Escape dismisses).
- **Strings:** none. **Guide:** `drawings/DrawnSegmented.svelte`, `DrawnSwitch.svelte`, `DrawnChip.svelte` take the soft look.
- **Tests:** `ui/Toggle.test.ts`, `settings/_components/toggle-track-token.regression.test.ts` (the new off-track token), new `ui/SegmentedControl.test.ts` (arrow keys, `aria-pressed`), `ui/InfoTooltip.test.ts`; e2e `settings-profile-redesign.spec.ts`.
- **Acceptance:** Appearance and the other choice rows are a soft track with a raised chosen part; every switch has a visible off track; on a phone the track is full width with 44px options.
- **Depends on:** K1, K2.

### K4. Menus, popovers, trays, sheets
- **Goal:** one menu look, and one owner for placement, keyboard and the phone sheet.
- **Owner decisions:** SPEC §1.2, §1.6, §2.10. **Mockup:** gallery Menus, README §6.3, `40-menus.css`, `93-soft.css` §4.
- **Files:**
  - New `src/lib/styles/kit/40-menus.css`: `.menu`, `.menu-item`, `.menu-label`, `.menu-sep`, `.popover(--sm|--md|--card|--cols|--flush)`, `.menu--tray`, `.menu-cols`, `.menu-tile`, `.menu--sheet`, `.sheet-grabber`, on `--z-menu`.
  - New `ui/Menu.svelte`, the owner of placement (it wraps `chat/anchored-popup.ts` `followAnchor`, `utils/focus-trap.ts`, `utils/portal.ts`), Escape and outside click, arrow keys, focus return, and, below 640px, a bottom sheet with scrim, grabber and 44px rows (`isPhoneViewport`).
  - First consumers, which share `sidebar/conversation-menu.css` today: `sidebar/ConversationItem.svelte`, `sidebar/ProjectItem.svelte`, `sidebar/SidebarSelectionBar.svelte` (its Move menu).
  - Other menus move when their surface is touched; Z2 closes the rest (`grep -rln 'role="menu"' src`: 24 files on `20592ab5b`).
- **Delete:** `sidebar/conversation-menu.css` and the `.conversation-option`, `.project-option` rules.
- **Tests:** new `ui/Menu.test.ts` (Escape, outside click, arrows, focus return, a sheet at phone width, stays inside the viewport); update `sidebar/ConversationItem.test.ts`, `ProjectItem.test.ts`, `SidebarSelectionBar.test.ts`, `ConversationList.test.ts`; e2e `sidebar-multi-select.spec.ts`, `[chat]`; fix `renameConversationInSidebar` and `deleteConversationInSidebar` in `tests/e2e/helpers.ts` if the DOM changes.
- **Acceptance:** The chat ⋯ menu, the project ⋯ menu and the bulk Move menu look the same, with a grey inset hover. On a phone they are bottom sheets with 44px rows. Escape closes and puts the focus back.
- **Depends on:** K1, K3.

### K5. Dialogs, sheets, confirms
- **Goal:** 16px dialogs, a confirm in the Soft style, a phone sheet that scrolls its body under its buttons, and menus that open above dialogs.
- **Owner decisions:** SPEC §1.2, §2.10. **Mockup:** gallery Dialogs, README §6.4, `50-dialogs.css`.
- **Files:**
  - New `src/lib/styles/kit/50-dialogs.css`: `.layer`, `.scrim`, `.dialog`, `dialog--sheet`, `dialog--flush`, `dialog-head`, `dialog-main`, `dialog-actions`, `dialog-footer`.
  - `ui/DialogShell.svelte`: `centered|sheet|fullSheet` stays; `zIndexClass` defaults move to `--z-dialog`; no new props without a consumer.
  - `ui/ConfirmDialog.svelte`: a destructive confirm is solid red, Cancel is soft, `initialFocus` stays.
  - Dialogs that are not `DialogShell` but join its stack are restyled in their own slices: `campaigns/CampaignModal.svelte` (S21), `chat/ModelSelectionGuideModal.svelte` (S13), `settings/_components/ModelForm.svelte` (S9), `chat/PhotoMarkDialog.svelte`, `chat/ImageLightbox.svelte` (S21).
- **Tests:** `ui/DialogShell.test.ts`, `ui/ConfirmDialog.test.ts`, `tests/e2e/dialog-focus-trap.spec.ts`; new in `ui-kit.spec.ts`: a menu opened inside a dialog is above it.
- **Acceptance:** Delete a chat: a 16px card with a solid red Delete and Cancel focused, as today. On a phone a form dialog is a sheet.
- **Depends on:** K1, K4.

### K6. Toasts
- **Goal:** icon, text, action and X on one axis. The X is a 16px icon in a 32px button (44px hit area on touch). Toasts step down under a visible notice or header.
- **Owner decisions:** SPEC §2.10. **Mockup:** gallery Notices+states (toasts), README §6.5, `60-feedback.css`, `kit.js` (`--app-top-row`).
- **Files:**
  - `ui/Toast.svelte`: the `.toast` family replaces the Tailwind classes and the scoped style. Keep `data-testid` `toast-region`, `toast-entry`, `data-toast-type` and `ui/toast-motion.ts`. Top right, never wider than the screen less a 16px gutter each side.
  - `stores/toast.ts`: the action stays `actionLabel` and `onAction`.
  - New `utils/toast-offset.ts`: sets `--app-top-row-height` from the bottom edge of any visible `[data-toast-avoid]` element, `.phone-header`, `.notice-layer > .notice` or `.side-panel-head` (ResizeObserver and MutationObserver). Its consumer is `Toast.svelte`; it replaces the `sessionNoticeHeight` binding in `src/routes/(app)/+layout.svelte`.
- **Strings:** `common.tryAgain` "Try again" / "Próbáld újra"; `common.undo` "Undo" / "Visszavonás".
- **Tests:** `ui/Toast.test.ts`, `ui/toast-motion.test.ts`, `stores/toast.test.ts`; new in `ui-kit.spec.ts`: icon, text, action and X centres within 1px (also a two-line toast), and a toast sits under a notice.
- **Acceptance:** A toast with Try again reads straight across: the X is easy to hit and the action sits level with the text.
- **Depends on:** K1.

### K7. Lists, tables, tiles, toolbars, tab strip, inline edit; empty, loading, error states
- **Goal:** the shared CSS families the surfaces use. Nothing visible changes yet.
- **Owner decisions:** SPEC §1.1, §2.10. **Mockup:** gallery Lists+tabs and Notices+states, README §6.6 to §6.9, `70-states.css`, `80-lists.css`.
- **Files:** new `src/lib/styles/kit/70-states.css` and `80-lists.css`:
  - `list-row` with `list-main`, `list-lead`, `list-text`, `list-title`, `list-meta`, `list-snip`, `list-time`, `list-trail`, and `--pick`, `--option`, `--lg`, `--child`; `list-more`, `list-tools`, `section-head(--inset)`
  - `toolbar(--dock|--pill|--overlay|--bar)`, `tab-strip`, `inline-edit(--title)`, `table-wrap--framed`, `table--fixed`, `table--compact`, `tile--*`, `avatar--md`, `card--flush`
  - `clamp`, `phone-hide`, `phone-only` (as media-query classes), `skeleton*`, `progress--sm`, `cant-open--card`, `empty--compact`, `empty-line`, `dots`, `step-dots`, `mark`
  - S1 onwards use them.
- **Tests:** extend `tests/integration/ui-kit-conventions.test.ts`: the classes the README promises are defined under `src/lib/styles/kit/`.
- **Acceptance:** Nothing visible; the conventions test passes.
- **Depends on:** K1.

### K8. Section index
- **Goal:** one component for Settings, Administration and the Knowledge Base: scroll and switch modes, the phone "current section" sheet, collapse by column width, hash. Its first consumer is the Knowledge Base page.
- **Owner decisions:** SPEC §1.4, §1.7, §2.5, §2.6. **Mockup:** gallery Section index, README "Section index", `85-section-index.css`, `90-chrome.css` (`page-shell--index`); behaviour reference `kitSectionIndex` in `kit.js`.
- **Files:**
  - New `ui/SectionIndex.svelte`, `ui/SectionLayout.svelte` (the grid: index, 32px gap, `section-body` 880px through `--section-body-w`; one width for all three pages) and `ui/section-index.ts` (pure helpers).
  - API: `items: Array<{ id; label; icon?; count?; group?; href?; spotlight?; testId? }>` (an item with an `href` that matches no section leaves the page, like Settings' "Administration ›"); `mode: "scroll" | "switch"`; `current` bindable; `ariaLabel`; `hash: "replace" | "push" | "none"`; `scrollRoot?`; `onSelect?`.
  - Items are `<a href="#id">` with exactly one `aria-current="true"`. Up, Down, Home and End move the focus. Each item takes `spotlightTarget`.
  - Scroll mode follows the scroll: the last section is current at the bottom; smooth scrolling unless `prefersReducedMotion()`. Switch mode shows one pane. In a long index the current item stays in view, in the sticky list and in the sheet (Privacy has 22 sections).
  - **It collapses by the width of its page column (below about 640px), not the viewport.** Measure the column with a `ResizeObserver` (`[data-page-column]` or a `columnEl` prop) and place the sheet with fixed coordinates from the column's rect. Do not put `container-type` on `<main>`: its containment would capture the fixed overlays inside it.
  - The narrow form is a sticky 44px soft button (the current name, a chevron) that opens a grouped bottom sheet (grabber, scrim, 44px rows, counts, `--z-menu`). Escape, the scrim or a choice closes it and returns the focus.
  - Hash: `#id` selects on load and on `hashchange`. Choosing writes `replaceState` (scroll mode) or `pushState` (switch mode, so Back steps between panes). Scrolling never writes it.
- **First consumer:** `knowledge/+page.svelte` swaps `PageSwitcher` for the index in switch mode (Memory and Documents, with counts; Documents first, as today).
  - Keep `?tab=` as the source of truth (`current` follows `activeTab`, `onSelect` calls `handlePageSwitcherChange`), because Workspace Search links use `?tab=memory&memoryScope=…`.
  - Keep the markers `knowledge.library` and `knowledge.memory`; the panels lose `role="tabpanel"`. Built as a rail on desktop (SPEC §6).
- **Strings:** `sectionIndex.sheetTitle` "Sections" / "Szakaszok"; `sectionIndex.knowledge` "Knowledge Base sections" / "Tudásbázis szakaszai".
- **Guide:** new `drawings/DrawnIndex.svelte` replaces `drawings/DrawnSwitcher.svelte` in `guide/drawings/KnowsYouDrawing.svelte` and `YourThingsDrawing.svelte` (the words stay the real control keys); update `drawings/AGENTS.md` and `drawings.test.ts`.
- **Delete:** `drawings/DrawnSwitcher.svelte`, whose last two uses go here (Fallow's baseline allows no unused file).
- **Tests:**
  - New `ui/SectionIndex.test.ts` (modes, hash, keyboard, link item, sheet, collapse by column width with a mocked `ResizeObserver`) and `ui/section-index.test.ts`; update `knowledge/page-spotlight.test.ts`.
  - e2e: a new `openKnowledgeSection(page, "documents" | "memory")` in `tests/e2e/helpers.ts` replaces the `getByRole("tab", …)` clicks in `knowledge.spec.ts`, `responsive-verification.spec.ts`, `artifact-library-delete.spec.ts`, `artifact-panel-popover-press.spec.ts`, `images-composer.spec.ts`.
  - New in `ui-kit.spec.ts`: a rail at 1440; a button when the document panel is docked (the column is about 520px); a sheet at 390; Back steps between panes.
  - Also run `project-files.spec.ts`, `artifact-history.spec.ts` and `artifact-delete.spec.ts`, which reach the Knowledge Base through its tabs.
- **Acceptance:** The Knowledge Base has a left list (Memory and Documents with counts). With a file open beside it, or on a phone, the list is one button that names the section and opens a sheet. Show me for Memory and Documents still rings the item.
- **Depends on:** K1, K3, K7.

### X1. No browser pop-ups
- **Goal:** the 23 `alert()`, `confirm()` and `prompt()` calls become the app's own dialogs, sheets and toasts.
- **The calls today:**
  - 12 `alert` in `sidebar/ConversationList.svelte`; 1 in `layout/Header.svelte`
  - 1 `window.confirm` in `chat/MessageInput.svelte` (`/clear`)
  - 5 `window.confirm` in `src/routes/(app)/chat/[conversationId]/+page.svelte` (regenerate and edit)
  - 2 `confirm` in `settings/_components/UserSkillsSettingsSurface.svelte`
  - 2 `window.prompt` (`artifacts/document/Tabs.svelte`, `artifacts/document/DocumentBody.svelte`)
- **Owner decisions:** SPEC §1.5. **Mockup:** `mockups/chat/index.html` topic `popups`; `mockups/nav/index.html` topic `side-nav`.
- **Files:**
  - The 13 failure alerts: `showToast({ type: "error", message, actionLabel: $t("common.tryAgain"), onAction })` that runs the failed action again. Update the comment above `header.failedCreateConversation` in `i18n/common.ts`.
  - New `client/confirm-dialog.ts` (a store and `confirmAction({ title, message, confirmText, danger })` that returns a promise) and `ui/ConfirmHost.svelte`, mounted once in `src/routes/(app)/+layout.svelte` over `ConfirmDialog`. Consumers: the 5 chat-page confirms ("Regenerate this reply?", "Edit this message?", in plain words, no "source history" or "forks") and the 2 skill deletes.
  - `/clear`: no question. It clears at once and a toast offers Undo (restores the draft, chips and picks).
  - New `client/undoable.ts`: `runUndoable({ message, delayMs = 8000, commit, onUndo })` shows a toast with Undo and sends the real call when it ends, or on `pagehide` (keepalive) when the tab goes away. An in-app navigation does NOT send it: the toast lives in the app shell and stays, so Undo still works after deleting a project from its own page moves you elsewhere. Consumer here: skill delete. Later: project delete (S3), person remove (S9).
  - Document tab rename (`prompt`): the tab label becomes an `inline-edit` field in place (tick saves, X cancels). Document Link (`prompt`): a small `popover--md` under the toolbar button (address field, Add link, Remove link when on a link).
- **Strings:**
  - `fork.regenerateTitle` "Regenerate this reply?" / "Újragenerálod ezt a választ?"; `fork.regenerateBody` "Chats you branched from here keep their copy; this chat gets a new reply." / "Az innen elágaztatott beszélgetések megtartják a saját másolatukat; ez a beszélgetés új választ kap."
  - `fork.editTitle` "Edit this message?" / "Szerkeszted ezt az üzenetet?"; `fork.editBody` "Chats you branched from here keep their copy; this chat continues from your edit." / "Az innen elágaztatott beszélgetések megtartják a saját másolatukat; ez a beszélgetés a módosításodtól folytatódik."
  - `composerCommands.clear.undo` "Draft cleared" / "Piszkozat törölve"; `skills.deleted` exists.
- **Delete:** the 23 calls, `fork.regenerateWarning`, `fork.editWarning`, `composerCommands.clear.confirm`, and any "cannot be undone" wording on the skill delete (R5).
- **Tests:**
  - Conventions check in `ui-kit-conventions.test.ts`: no browser dialog call in `src/lib/components`, `src/routes`, `src/lib/client`, `src/lib/stores` (comments and strings skipped): any `window.alert(`, `window.confirm(` or `window.prompt(`, and a bare `alert(`, `confirm(` or `prompt(` only where no local function of that name shadows it (`artifacts/ArtifactDeletePopover.svelte`, `chat/SkillsPicker.svelte`, `settings/_components/campaigns/CampaignDialog.svelte` and `projects/[projectId]/_components/AddFromLibraryDialog.svelte` define their own `confirm()`; tests are out of scope).
  - New `client/undoable.test.ts` and `client/confirm-dialog.test.ts`; update `sidebar/ConversationList.test.ts`, `layout/Header.test.ts`, `chat/MessageInput.test.ts`, `settings/_components/UserSkillsSettingsSurface.test.ts`, and the tests of `artifacts/document/Tabs.svelte`.
  - e2e `[chat]`, `chat-edit.spec.ts`, `conversation-forks.spec.ts`, `composer-command-v1.spec.ts`, the `artifact-document*.spec.ts` files (the tab rename and the link popover), and every spec that uses `page.on("dialog")` (grep it).
- **Acceptance:** Edit or Regenerate in a chat with branches shows a dialog in plain words; `/clear` clears with an Undo toast; a failed rename shows a toast with Try again; no browser box appears anywhere.
- **Depends on:** K4, K5, K6.

### X2. System notices
- **Goal:** the notice family and layer; the three system notices and the feature note on it; the duplicate signed-out toast removed; the new maintenance page.
- **Owner decisions:** SPEC §2.9 and §3 (signed out twice; why the notices get missed; the note length). **Mockup:** `mockups/notices/index.html` topics `updating`, `popups`, `feature-notes`; `mockups/notices/maintenance/index.html`; README §6.5 (`notice*`).
- **Files:**
  - `kit/60-feedback.css` notice part: `notice--card|float|band|note`, the tones, `notice-icon` (a 32px tile), `notice-layer`, `--notice-w` 520px.
  - New `ui/Notice.svelte` and `ui/NoticeLayer.svelte` (absolute inside `<main>`, centred on the main column, click-through except the notice, on `--z-notice`, carries `data-toast-avoid`).
  - Consumers: `_components/ServerUpdateNotice.svelte` (a solid Refresh, no "Later", hidden while `held`), `ServerDrainingNotice.svelte` (a spinner tile), `SessionExpiredNotice.svelte` (a soft band inside the main column; "Sign in again" is the one solid button; it may pulse once when a refused action happens, from `alertCount` in `stores/session.ts`), `campaigns/FeatureNoteStrip.svelte` (a title row with a "New" pill, the text at full width, the action under it, a close that is 44px on touch).
  - `src/routes/(app)/+layout.svelte`: move the three notices and `feature-note-slot` into `NoticeLayer` inside `<main>` (the signed-out row leaves the top of the shell column). **Delete the `$effect` that calls `showToast({ type: "error", message: $t("sessionExpired.alert") })`** (lines 387 to 396 on 2026-12-01), with `announcedSessionAlertCount` and the `sessionNoticeHeight` binding.
- **Feature note:** `NOTE_BODY_GUIDE_LENGTH` 120 → 200 in `settings/_components/campaigns/SlideEditor.svelte`. Reword `admin.campaigns.note.bodyHint` (`i18n/settings.ts`, English and Hungarian): the note no longer "appears on one line beside the action".
- **Maintenance page:** replace `deploy/maintenance/index.html` (4 KB) with `mockups/notices/maintenance/index.html` (self-contained, English and Hungarian, light and dark, works without JavaScript, carries Libre Baskerville, about 70 KB). `scripts/deploy.sh` and `scripts/deploy-dev.sh` copy it as it is; leave `deploy/apache-site.conf` alone.
- **Strings:** delete `sessionExpired.alert` (English and Hungarian); add `featureNote.new` "New" / "Új"; the other notice words exist (`serverUpdate.*`, `serverDraining.*`, `sessionExpired.*`).
- **Tests:** new `ui/Notice.test.ts`; `campaigns/FeatureNoteStrip.test.ts`; e2e:
  - `server-update.spec.ts`: the notice is centred on the main column and never over Send at 1440 and 390; toasts step down.
  - `session-expiry.spec.ts`: rewrite (no toast; the bar only). Its toast lines are near 51 to 72, 121 and 190.
  - `feature-note.spec.ts`: a 200-character note is four lines at 390.
- **Acceptance:** "Update available" is a card at the top of the chat column with a solid Refresh button, never over Send. "Updating" sits on the chat column. Signed out shows the yellow bar only, with no toast.
- **Depends on:** K1, K5, K6, K7.

### S1. Sidebar
- **Goal:** option B.
  - New chat is a soft grey button with a clay icon, then Search, then **Knowledge Base | Guide** in one row of two half-width buttons with icons, above the chats.
  - Pinned, Projects, Recent are about 12px apart (8px in the phone drawer, 0 for the first). Recent is one plain list that starts with 7 chats; Show more grows it in place, 20 at a time, and says how many are left.
  - The profile row has no up and down arrow; Settings sits beside it, and the row opens a small menu (Settings, Log out).
  - The collapsed rail keeps the order and has tooltips. New project is the last row of Projects, always visible, and opens a name field in the list. Projects start collapsed in the phone drawer.
- **Owner decisions:** SPEC §2.1. **Mockup:** `mockups/nav/index.html` topic `side-nav`; README §7.1; partials `sidebar.html`, `sidebar-rail.html`, `account-menu.html`, `logout-confirm.html` (in `mockups/kit/tools/src/partials/`); `mockups/nav/nav.css` for the arrangement.
- **Files:**
  - `layout/Sidebar.svelte` (head, actions, pair, foot, rail, the profile row, the logout confirm), `layout/AppVersionBadge.svelte` (44px hit on touch).
  - `sidebar/ConversationList.svelte`: the Chats section becomes Recent, a sentence-case 13px label with no `tracking-wider`, the section gaps, Show more.
  - `sidebar/ConversationItem.svelte`, `sidebar/ProjectItem.svelte`, `sidebar/SidebarSelectionBar.svelte` (a Soft bar), `sidebar/SidebarReorderRow.svelte`.
  - New `sidebar/recent-window.ts` (pure: the shown count is 7 plus 20 per press; the "left" count). The whole list is already client-side (`stores/conversations.ts`), so Show more slices it: no API change.
  - Phone drawer: 44px rows; the Projects section starts collapsed there. Its open state is `sidebarProjectsExpanded` (`stores/ui.ts`), which is saved to the server: the phone's collapsed start is a view default and must not write it (`projectFolderExpanded` is each project's own folder state, not the section's). The ⌘K hint beside Search (`search-shortcut-hint`) is hidden on touch screens (SPEC §1.6).
- **Delete:** the glyph row (search pill, pen, bare book, "?"), the `.profile-btn` and `.logout-btn` rules, the icon-only logout, the dashed "no projects" card if the kit's `sb-empty` replaces it.
- **Strings:** `sidebar.recent` "Recent" / "Legutóbbiak"; `sidebar.showMore` "Show more" / "Továbbiak"; `sidebar.showMoreLeft` "{count} left" / "még {count}"; `sidebar.guide` "Guide" / "Útmutató"; `sidebar.accountMenu` "Account menu" / "Fiókmenü"; the profile row says "Settings" / "Beállítások" (`sidebar.settings` reads "Profile & Settings" today); `sidebar.newProject` exists.
- **Guide:** `drawings/DrawnSidebar.svelte` and `guide/drawings/OrganizedDrawing.svelte` follow the order (New chat, Search, KB | Guide, Pinned, Projects, Recent); `section-drawing-spots.ts`; entries `tidySidebar`, `projects`, `search`, `knowledgeBase`. Keep the markers `sidebar.search` and `sidebar.projects` and the subscribe-at-init opener (`layout/Sidebar.test.ts` pins it).
- **Tests:** `layout/Sidebar.test.ts`, `Sidebar.viewport.test.ts`, the four sidebar tests, new `sidebar/recent-window.test.ts`; e2e `[shell]`, `sidebar-multi-select.spec.ts`, `sidebar-expand-helper.spec.ts`, `knowledge-sidebar-clipping.spec.ts`, `conversation.spec.ts`, `responsive.spec.ts`, `phone-polish.spec.ts`, `[guide]`; new: Show more adds 20 and shows what is left.
- **Acceptance:** The top of the sidebar is New chat, Search, then Knowledge Base and Guide side by side. Recent starts with 7 and Show more says how many are left. The profile row opens Settings and Log out. The collapsed rail keeps the order.
- **Depends on:** K1, K3, K4, K7, X1.

### S2. Phone header and drawer
- **Goal:** a 60px header (44 | 1fr | 44) with no user button. In a chat the title block is centred between the buttons with equal space: the project name above, 11px and muted; the chat title at 15px; both end in an ellipsis. Tapping the title opens the chat's menu as a bottom sheet (Rename, Move to project, Pin, Delete). The drawer has Settings and Log out.
- **Owner decisions:** SPEC §2.1. **Mockup:** `mockups/nav/index.html` topic `phone-header`, README §7.2.
- **Files:**
  - `layout/Header.svelte`: remove `mobile-user-trigger`, `header-menu` and the `utils/popup-menu` imports; new props `conversationId`, `projectName`, `pinned`. The logo (`mobile-header-logo`) leaves the phone header, as in the mockup: the middle shows the chat's title block, or nothing outside a chat.
  - `src/routes/(app)/+layout.svelte` passes them from `shellConversations` and `shellProjects`.
  - The chat menu is `ui/Menu.svelte` using the store calls `ConversationList` uses (rename, pin, move, delete); extract shared handlers into `stores/conversations.ts` if they would otherwise be copied.
- **Strings:** `header.chatMenu` "Chat options" / "Beszélgetés beállításai"; remove `header.openUserMenu` and its menu rows if unused.
- **Tests:** rewrite `layout/Header.test.ts`; e2e `phone-polish.spec.ts`, `mobile-design.spec.ts`, `[chat]`, and `branding.spec.ts` and `incognito-indicator.spec.ts` (both look for `mobile-header-logo`: change them in this slice); new: at 390 the header is 60px, the title is centred within 1px, there is no user button and no logo.
- **Acceptance:** On a phone the header shows the menu button, a centred two-line title and the incognito button; tapping the title opens the chat's own menu as a sheet.
- **Depends on:** S1, K4.

### S3. Project page
- **Goal:** option B.
  - One centred column: the title (its ⋯ offers Rename in place and Delete project); Instructions and Files as two soft buttons under it (half width each on a phone) that open sheets; the composer; then the chats as ONE list by recency, no date groups, no labels.
  - "Show all N" replaces the silent cap of 20, and a search field appears once there are more than 10 chats.
  - Deleting a project moves its chats to Recent. The confirm has a tick box to delete them too, and the toast offers Undo.
  - Add from library rows carry kind icons and "Already added" is a quiet pill. Saves and failures are toasts.
- **Owner decisions:** SPEC §2.1 (open point: small times on project chat rows). **Mockup:** `mockups/nav/index.html` topic `project`.
- **Home stays as it is here:** `home/HomeSurface.svelte` and `home/HomeRecent.svelte` also draw Home (mode `home`); this slice changes the project page's mode only, and S22 redesigns Home (SPEC §2.15).
- **Files:**
  - `home/HomeSurface.svelte` (project mode: the title and the two buttons near `onOpenInstructions` and `onOpenFiles`), `home/HomeRecent.svelte`.
  - `projects/[projectId]/+page.svelte` and `+page.server.ts` (`PROJECT_PAGE_CHAT_LIMIT = 20`: list from `stores/conversations.ts`, which holds every chat, or raise the limit; the heading count is already the true count).
  - `projects/[projectId]/_components/ProjectFilesDialog.svelte`, `AddFromLibraryDialog.svelte`; `instructions/InstructionsDialog.svelte` (a sheet on a phone).
  - New `sidebar/ProjectDeleteConfirm.svelte` (the tick box "Also delete its N chats"), used by `ProjectItem.svelte` and the title menu. Undo is `runUndoable` (X1): the sidebar and the page show the result at once and Undo puts it back, because the real call waits 8 seconds. "Also delete" calls `POST /api/conversations/batch` with `action: "delete"` (through `runConversationBatch` in `client/api/conversations.ts`, in chunks of `CONVERSATION_BATCH_MAX_IDS`, 50) and then `DELETE /api/projects/[id]`; moving chats to Recent is what the server does today (`deleteProject` detaches them).
- **Strings:** `projects.deleteTitle` "Delete this project?" / "Törlöd a projektet?"; `projects.deleteMoves` "Its {count} chats move to Recent." / "A projekt {count} beszélgetése a Legutóbbiak közé kerül."; `projects.deleteAlso` "Also delete its {count} chats" / "A {count} beszélgetést is törlöm"; `projects.deleted` "Project deleted" / "Projekt törölve"; `projects.showAll` "Show all ({count})" / "Összes megjelenítése ({count})".
- **Guide:** entry `projects`.
- **Tests:** `projects/[projectId]/_components/AddFromLibraryDialog.test.ts`, `ProjectFilesDialog.test.ts` (same folder), `sidebar/ProjectItem.test.ts`, `home/HomeSurface.test.ts`, `home/HomeRecent.test.ts`; e2e `project-page.spec.ts`, `home-projects.spec.ts`, `project-files.spec.ts`, `project-panel-over-dialog.spec.ts`; new: delete moves the chats to Recent, Undo inside 8 seconds keeps the project, the tick box deletes the chats.
- **Acceptance:** Open a project: one column, two soft buttons, the composer, the chats newest first with no date labels. Delete it: its chats are in Recent and an Undo toast shows.
- **Depends on:** S1, X1, K5, K7.

### S4. Settings: one page
- **Goal:** Settings is ONE scrollable page with the section index in scroll mode: Account, Preferences, Read aloud (while on), Assistant, Your activity, Connections, Data & privacy. For admins the last item is "Administration ›": the only way in, not the profile menu. Each section has a title and one line. On a phone: the sticky "current section" button and its sheet.
- **Owner decisions:** SPEC §2.6. **Mockup:** `mockups/prefs/index.html` topic `structure`, README "Section index"; `mockups/prefs/prefs.css`.
- **Files:**
  - `settings/+page.svelte` (1.9k lines): remove `PageSwitcher`, `settingsTabs` and `activeTab`; wrap the sections in `SectionLayout` and `SectionIndex` (`mode="scroll"`, `hash="replace"`).
  - Keep the OAuth return handling for `?section=connections&connected=…` and `error=…` (it strips the one-use params with `replaceState`). Delete the Connections opener in `onMount`: every section is mounted, so Show me needs none.
  - Move the page's global `<style>` vocabulary (`.settings-card`, `.settings-row`, `.settings-label`…) to the kit's `card` and `setting` rows. Rename in `SettingsProfileTab.svelte`, `SettingsConnectionsTab.svelte` and the modals; delete the `:global` rules.
  - `settings/_components/SettingsProfileTab.svelte` (1.7k lines): the sections get the index ids, a `section-heading` and a `section-lede`; remove the phone jump chips (`profile-jump*`, `jumpTargets`); the danger card becomes the second card of Data & privacy, "Can't be undone" (Clear memory, Clear workspace, Delete account; each asks for the password first, as today through `settings/_components/PrivacyActionModal.svelte`).
  - Preferences: one memory row "Learn from our chats" with "See what Alfy remembers" under it (the mockup says two rows are both called Memory today); Send with Enter shows on desktop only.
  - `SettingsConnectionsTab.svelte` becomes a section. Its loads (`loadConnections`, `loadLocality`) run when the page mounts, on idle; measure, and fall back to an `IntersectionObserver` on the section.
  - `src/lib/components/read-aloud/voices/ReadAloudSettingsCard.svelte`: restyle only.
- **Addresses.** New: `/settings#account`, `#preferences`, `#readaloud`, `#assistant`, `#activity`, `#connections`, `#privacy`. Old links keep working forever:
  - `?section=connections` (with `connected` or `error`) selects Connections. The three server callbacks `src/routes/api/oauth/google/callback/+server.ts`, `src/routes/api/oauth/onedrive/callback/+server.ts` and `src/routes/api/connections/bosch/hosted/callback/+server.ts` redirect there and must not change.
  - `?section=memory` → `#assistant`; `?section=skills[&skill=id]` → `/settings/skills[?skill=id]` (S6); `?section=administration|integrations|tool-health` → `/admin`, `/admin#integrations`, `/admin#diagnostics` (S8).
  - `/settings/profile` → `/settings`; `/settings/admin` → `/admin`. Published campaigns store these two, so the values in `src/lib/app-places.ts` do not change; the redirects live in `settings/[tab]/+page.server.ts`.
- **Strings:** the section names exist (`settings_sectionAccount`, `settings_sectionPreferences`, `settings_sectionAssistant`, `settings_sectionDataPrivacy`, `settings_sectionYourActivity`, `settingsConnections`, `settingsAdministration`). New: `profileTab.learnFromChats` "Learn from our chats" / "Tanulás a beszélgetéseinkből"; `profileTab.seeRemembers` "See what Alfy remembers" / "Mit jegyzett meg Alfy"; `settings.sectionNavLabel` "Settings sections" / "Beállítások szakaszai".
  - Fix two existing ones: `settings_sectionYourActivity` reads "Your Activity" today: make it "Your activity"; and Preferences must not reuse the page's own title "Beállítások" in Hungarian: "Preferenciák" (proposed; the owner checks the Hungarian).
- **Guide:** `guide/drawings/AccountDrawing.svelte` (`DrawnSettingsCard` and `DrawnSettingsRow`: rows without a card in a card), the Settings Profile | Connections switch in `YourThingsDrawing.svelte`, entries `languageAndLook`, `sendWithEnter` ("on a computer"), `twoStep`, `yourData`, `yourActivity`, `connectedAccounts`. Every `settings.*` marker stays.
- **Tests:** rewrite `settings/page-analytics-tabs.test.ts`; update `page-oauth-return.test.ts`, `page-spotlight.test.ts`, `page-privacy-*.test.ts`, `page-pictures-and-videos.test.ts`, `_components/SettingsProfileTab.test.ts`, `SettingsConnectionsTab.test.ts`; e2e `[settings]`, `[guide]`, `read-aloud-voices.spec.ts` (Settings › Read aloud moves); new: scroll follows the index, a hash opens its section, `?section=connections&connected=google` still shows the notice and strips the params.
- **Acceptance:** `/settings` is one page with a list on the left. Picking an item scrolls to its section and scrolling moves the highlight. On a phone one button opens the list as a sheet. An admin's list ends in "Administration ›".
- **Depends on:** K1 to K8, X1.

### S5. Settings: Account
- **Goal:** each thing is its own row and changes only itself.
  - Photo (a sheet with the crop editor); Name (saves when you leave the field, with a quiet "Saved"); Email (a sheet; asks for the password only when it must).
  - Password ("Change password" opens a sheet: current, new, repeat, each with a 44px eye).
  - Two-step sign-in (a status row, Off or On, opening a three-step sheet: scan the code, enter 6 digits, save the backup codes).
- **Owner decisions:** SPEC §2.6 (Account). **Mockup:** `mockups/prefs/index.html` topic `account`.
- **Files:** `settings/_components/SettingsProfileTab.svelte` (the identity card, about lines 505 to 670); `settings/+page.svelte` (the `accountBaseline` and the save handlers: there is no single Save any more); `settings/_components/account-form.ts` (dirty logic per field); `PasswordField.svelte`, `TwoStepSettingsRow.svelte`, `TwoStepSetupDialog.svelte`, `BackupCodesPanel.svelte`; `ui/ProfilePictureEditor.svelte` (a sheet on a phone; the crop pieces stay local).
- **Strings:** `account.saved` "Saved" / "Mentve"; `account.changePassword` "Change password" / "Jelszó módosítása"; `account.changeEmail` "Change email" / "E-mail módosítása"; `account.twoStepOff` "Off" / "Ki"; `account.twoStepOn` "On" / "Be".
- **Tests:** `settings/_components/account-form.test.ts`, `TwoStepSettingsRow.test.ts`, `TwoStepSetupDialog.test.ts` (same folder), `settings/page-profile-password-feedback.test.ts`; e2e `two-step-sign-in.spec.ts`, `settings-profile-redesign.spec.ts`, `login.test.ts`.
- **Acceptance:** Change the name and tab away: "Saved" appears and nothing else changed. Change password opens a sheet. The two-step row walks three steps.
- **Depends on:** S4, K2, K5.

### S6. Skills manager (Settings › Assistant › Skills)
- **Goal:** a sub-page at `/settings/skills` with "‹ Settings" back (it returns you to the place you left).
  - The list comes first; New skill and Edit open a dialog; each row has a switch and a ⋯ menu (Edit, Duplicate, Delete).
  - The built-in helpers have a list of their own with "Make my version" (R6).
  - Plain words: "Your skills", "Built-in helpers", "Make my version", "Before acting", "What it can read". Plain errors with Try again. Delete is a confirm, then a toast with Undo.
- **Owner decisions:** SPEC §2.6. **Mockup:** `mockups/prefs/index.html` topic `skills`.
- **Files:**
  - New `src/routes/(app)/settings/skills/+page.svelte` and `+page.server.ts` (auth; takes `?skill=`).
  - `settings/_components/UserSkillsSettingsSurface.svelte` (713 lines) restructured; `client/api/skills.ts` unchanged.
  - `SettingsProfileTab.svelte` loses `skillsManagerOpen` and the `?section=skills` effect; the Skills row links to the page and keeps the marker `settings.skills`.
  - Links: `chat/SkillDraftCard.svelte` (`/settings?section=skills&skill=` → `/settings/skills?skill=`) and `chat/MessageInput.svelte` (`goto('/settings?section=skills')`).
- **Strings:** `skills.yourSkills` "Your skills" / "Saját készségeid"; `skills.builtIn` "Built-in helpers" / "Beépített segítők"; `skills.makeMine` "Make my version" / "Saját változat készítése"; `skills.beforeActing` "Before acting" / "Mielőtt cselekszik"; `skills.canRead` "What it can read" / "Mit olvashat".
- **Guide:** entry `skills`.
- **Tests:** `settings/_components/UserSkillsSettingsSurface.test.ts`, `chat/SkillDraftCard.test.ts`, `settings/_components/SettingsProfileTab.test.ts`; e2e `skill-draft-live.spec.ts`, `composer-command-v1.spec.ts`, `[settings]`.
- **Acceptance:** Settings › Assistant › Skills opens a page of its own. Deleting a skill asks, then offers Undo for 8 seconds.
- **Depends on:** S4, X1, K5.

### S7. Your activity (and the shared data pieces)
- **Goal:** build the data pieces and make Your activity ONE flat view: one headline number (the estimated cost of the period, compared with the one before, split by provider), four soft tiles, ONE chart, ONE model table. Week | Month | Year in words. Numbers and dates in the reader's language. The chosen period stays when you go back, and the Settings summary always names the same period.
- **Owner decisions:** SPEC §2.7. **Mockup:** `mockups/activity/index.html` topic `your-activity`, README §6.10, `82-data.css`, `mockups/activity/activity.css`.
- **Files:**
  - New `src/lib/styles/kit/82-data.css`.
  - In `analytics/`: `StatCard.svelte` and `StatGrid.svelte` become `Stat.svelte` and `StatRow.svelte` (`stat`, `--tile`, `--headline`); new `Meter.svelte` and `Legend.svelte`; new `DataChart.svelte` (plain SVG with a `<desc>`, a tooltip, the running period solid and earlier ones softer, ticks thinned and always ending on the latest period, colours from `--chart-1..5`).
  - `SortableTable.svelte` becomes `DataTable.svelte`: its `Intl` uses `intlLocale($uiLanguage)` from `utils/locale.ts`, not `en-US`; `aria-sort`; below 36rem each row is a name and a grid of labelled numbers.
  - `MonthNav.svelte` becomes `PeriodNav.svelte` (a soft track: earlier, the period as a menu with no chevron, later; "All time" is a menu entry). `chart-palette.ts` reads the `--chart-N` tokens. Delete `analytics.css` and `AnalyticsCard.svelte` if unused.
  - `settings/_components/SettingsPersonalAnalytics.svelte` (374 lines) is rebuilt on them. Delete `settings/_components/analytics/AnalyticsChassis.svelte`, `AnalyticsHero.svelte`, `AnalyticsColumnChart.svelte`; keep the pure `chassis-math.ts`. The Week | Month | Year control is `SegmentedControl`; chart labels read "14 Dec", not "2026-W49"; there is one model table (today it shows twice).
  - The period: new `stores/analytics-period.ts` (in memory; starts on "This month"); `settings/+page.svelte`'s `analyticsMonth` moves into it. The Your Activity summary in `SettingsProfileTab.svelte` titles itself with the period ("This month", "November 2026", "All time").
  - The full view is `/settings/activity` (new `src/routes/(app)/settings/activity/+page.svelte`, "‹ Settings"); "See details" links to it.
- **Strings:** `analytics.period.thisMonth` "This month" / "Ebben a hónapban"; `analytics.period.allTime` "All time" / "Összes idő"; `analytics.week`, `analytics.month`, `analytics.year` "Week", "Month", "Year" / "Hét", "Hónap", "Év"; `analytics.estimatedCost` "Estimated cost" / "Becsült költség"; `analytics.whereItGoes` "Where the estimate goes" / "Hová megy a becsült összeg".
- **Guide:** entry `yourActivity` (its line says "Messages, tokens and estimated cost over time": keep, it is a usage screen); `DrawnSettingsCard` for the summary.
- **Tests:** `settings/_components/SettingsPersonalAnalytics.test.ts`, `settings/_components/analytics/chassis-math.test.ts`; in `analytics/`: `chart-palette.test.ts`, `SortableTable.test.ts` (renamed with the component), `month-nav-logic.test.ts`, `table-sort.test.ts`; new `analytics/DataChart.test.ts`, `analytics/Meter.test.ts`, `stores/analytics-period.test.ts`; e2e `[settings]`; new: in Hungarian numbers read `1 234` and `3,40 $`, and the period survives a trip to Settings and back.
- **Acceptance:** Settings › Your activity › See details: one number, four tiles, one chart, one table, no box in a box. Pick November, go back: the summary says "November 2026".
- **Depends on:** S4, K3, K7, K8.

### S8. Administration: its own page
- **Goal:** Administration is a page of its own with "‹ Settings" and ONE index in switch mode, replacing four stacked levels.
  - System: General, Models & providers, AI tasks, Integrations & keys, Limits, Skills, Advanced, Diagnostics. Then Users (with a count), Campaigns, and Analytics as a group of five (Overview, Usage by model, Tools & latency, Parallel API, By user).
  - General has a save bar that appears only on change ("Unsaved changes", Discard, Save; a failure with Retry).
- **Owner decisions:** SPEC §2.6. **Mockup:** `mockups/prefs/index.html` topic `admin`, README "Section index".
- **Files:**
  - New `src/routes/(app)/admin/+page.svelte` and `+page.server.ts`: non-admins go to `/settings`; the admin half of `settings/+page.server.ts` moves here (`adminConfigKeys`, `currentConfigValues`, `configOverrides`, `envDefaults`); the user half stays. Address `/admin#general`, the mockup's own.
  - Retire `settings/_components/SettingsAdministrationTab.svelte` (the four `tab-btn`s) and `system/SystemNav.svelte`. Keep `system/SystemTabs.svelte`, restyled as the kit's `tab-strip`: `system/DiagnosticsPage.svelte` and `system/AiTasksPage.svelte` use it, and those panes keep their content as today.
  - `SettingsAdminSystemPane.svelte` (1.3k lines) takes the index's `current` instead of its own `activePage`; `system/pages.ts` supplies the labels.
  - `system/SystemSaveBar.svelte` becomes a `toolbar--dock`. `system/SettingRow.svelte` shows the setting's name (`COMPOSER_COMMAND_REGISTRY_ENABLED`) in small type under a plain label (`setting-key`). `system/system.css` shrinks into kit classes.
  - Redirects as in S4.
- **Strings:** `admin.unsaved` "Unsaved changes" / "Nem mentett módosítások"; `admin.discard` "Discard" / "Elvetés"; `admin.saveFailed` "Couldn't save. Your changes are still here." / "Nem sikerült menteni. A módosítások megmaradtak."; `common.backToSettings` "Settings" / "Beállítások".
- **Tests:** the five `settings/_components/SettingsAdminSystemPane.*.test.ts`, `settings/_components/system/AdvancedPage.unwired.test.ts`, `settings/_components/system/IntegrationsPage.pictures.test.ts`. e2e: a new `openAdministration(page)` in `tests/e2e/helpers.ts` replaces `getByRole("tab", { name: "Administration" })` in `settings-admin.spec.ts`, `admin-last-active.spec.ts`, `feature-note.spec.ts`, `integration-big-patch.spec.ts`, `core-user-flows-smoke.spec.ts`; also `settings-admin-system.spec.ts`, `admin-system-screenshots.spec.ts`, and the specs that reach Administration through its tab today: `two-step-sign-in.spec.ts`, `admin-users-campaigns.spec.ts`, `vision.spec.ts`, `everyday-redesign-screens.spec.ts`, `artifact-tours-admin.spec.ts`.
- **Acceptance:** As an admin, the last item of the Settings list opens `/admin`: one list on the left, "‹ Settings" above it, and General shows no bar until you change something.
- **Depends on:** S4, K8.

### S9. Administration: Users and Campaigns
- **Goal:** Users is a people list (avatar, name, last seen, a two-step chip) with search and a filter Everyone | Admins (no "No two-step"). A tap opens the person's sheet (numbers and actions). Add person is a sheet. Remove shows Undo. Campaigns and Models & providers keep their content, restyled through the kit only.
- **Owner decisions:** SPEC §2.6. **Mockup:** `mockups/prefs/index.html` topic `admin`.
- **Files:**
  - `settings/_components/SettingsAdminUsersPane.svelte` (529 lines); `users/UsersTable.svelte` becomes the list (`list-row`); `users/UserDetailPanel.svelte` becomes the sheet; `users/users-table.ts` (the data exists: `lastActiveAt`, `twoStepEnabled`; drop the "no two-step" filter); `CreateUserModal.svelte`; `users/ResetTwoStepDialog.svelte`. Remove uses `runUndoable` (R5).
  - `SettingsAdminCampaignsPane.svelte` and `campaigns/*`: `OverflowMenu.svelte` becomes `Menu`; chips, buttons and the `.pref-pill` toggles use the kit. `ModelForm.svelte`, `ProviderForm.svelte`, `ModelList.svelte`, `ProviderList.svelte` lose their local button and chip styles.
- **Strings:** `admin.users.filterEveryone` "Everyone" / "Mindenki"; `admin.users.filterAdmins` "Admins" / "Adminok"; `admin.users.removed` "Person removed" / "Személy eltávolítva"; the disabled Remove says why (SPEC §4): `admin.users.cantRemoveSelf` "You can't remove yourself." / "Saját magadat nem távolíthatod el."; `admin.users.cantRemoveLastAdmin` "There must be at least one admin." / "Legalább egy adminnak maradnia kell."
- **Tests:** in `settings/_components/`: `SettingsAdminUsersPane.test.ts`, `CreateUserModal.test.ts`, `SettingsAdminCampaignsPane.test.ts`, `users/users-table.test.ts`, `users/ResetTwoStepDialog.test.ts`; e2e `admin-users-campaigns.spec.ts`, `admin-last-active.spec.ts`.
- **Acceptance:** Users shows people, not a table. Admins filters. Remove shows Undo for 8 seconds.
- **Depends on:** S8, X1, K3, K7.

### S10. Admin Analytics
- **Goal:** the five panes on the same pieces as Your activity. Each pane opens with a headline, tiles and one chart. One chart style (plain SVG). No card in a card for the picture-search stats. Nothing under 12.5px. Two new charts (cost by model; first-token time by prompt size, sorted by size: today "<10k, >120k, 10-30k" sorts as text). Nine-column tables become labelled rows below 36rem.
- **Owner decisions:** SPEC §2.7. **Mockup:** `mockups/activity/index.html` topic `admin-analytics`.
- **Files:** `settings/_components/SettingsSystemAnalytics.svelte` (1.4k lines); `settings/_components/analytics/PictureSearchAnalytics.svelte`; delete `analytics/AnalyticsChart.svelte` and `settings/_components/chart-reduced-motion.ts` (Chart.js lives here only; `chart.js` stays a dependency for `chat/Chart.svelte`). The five-tab `PageSwitcher` goes (S8 made the group).
- **Delete:** `ui/PageSwitcher.svelte`, its test and its export in `analytics/index.ts`: this slice removes its last consumer (K8, S4 and S7 removed the others). Fallow's baseline allows no unused file.
- **Strings:** the two new charts' titles, `admin.analytics.costByModel` "Cost by model" / "Költség modellenként" and `admin.analytics.firstTokenBySize` "First token by prompt size" / "Első token a kérés mérete szerint" (an admin usage screen, where "token" is allowed, R14); reuse the existing pane and column words.
- **Tests:** `settings/_components/SettingsSystemAnalytics.test.ts`; e2e `settings-admin.spec.ts`; new: at 390 no pane scrolls sideways.
- **Acceptance:** Administration › Analytics, each pane: a headline, tiles, one chart in clay and slate, one table. Nothing scrolls sideways on a phone.
- **Depends on:** S7, S8.

### S11. Knowledge Base: the Documents toolbar
- **Goal:** the seven layers before the first file (eyebrow, summary line, seven chips, tinted toolbar, nine-column table, bulk bar, pager) become a search field, one Filter button and Upload, then the list. Kind chips and "Sort by" move into Filter (it shows how many are active; active filters are removable chips). "Show more" replaces the pager. Failures are toasts with Try again, not a banner.
- **Owner decisions:** SPEC §2.5. **Mockup:** `mockups/files/index.html` topic `documents`; `mockups/files/files.css`.
- **Files:** `knowledge/_components/DocumentsList.svelte` (4.2k lines: restyle through the kit, no new logic); `knowledge/+page.svelte` (the `documents-eyebrow` and the summary line); `knowledge/_components/documents-table.ts`. The Filter popover is `Menu` (`popover--md`, `check` rows with counts). A kind with no items stays selectable in Filter, as the mockup draws "Videos 0".
- **Strings:** `knowledge.filter` "Filter" / "Szűrő"; `knowledge.filterActive` "{count} on" / "{count} aktív"; `knowledge.showMore` "Show more" / "Továbbiak".
- **Guide:** `drawings/DrawnDocuments.svelte` draws today's chip row: it draws the new toolbar (search, Filter, Upload) instead; keep its spots and the `knowledge.*` markers; `section-drawing-spots.ts`; entry `knowledgeBase`.
- **Tests:** `knowledge/_components/DocumentsList.test.ts`, `knowledge/_components/documents-table.test.ts`, `knowledge/page-type-filter.test.ts`, `knowledge/page-delete-confirmations.test.ts`; e2e `[knowledge]`, `everyday-redesign-screens.spec.ts`, `artifact-library-delete.spec.ts`, `tests/e2e/images*.spec.ts` (the Knowledge Base's Images chip moves into Filter), `[guide]`.
- **Acceptance:** Documents opens with a search field, Filter and Upload. On a phone the first file starts well above 43% down the screen.
- **Depends on:** K8, K4, K7, X1.

### S12. Knowledge Base: rows, selection, Table view
- **Goal:** quiet rows (a tile or thumbnail, a title that wraps to two lines and never squeezes, one line of facts, ⋯), **grouped by time** as today. One ⋯ menu per row (names follow the Guide: Canvases, Pictures, "What Alfy read from it"). Select mode with checkboxes and a floating bulk bar (`toolbar--dock`). A desktop-only Table view of five sortable columns with sentence-case headers.
- **Owner decisions:** SPEC §2.5. **Mockup:** `mockups/files/index.html` topic `documents`.
- **Files:** `knowledge/_components/DocumentsList.svelte` (rows, group heads, bulk bar, table); `ui/ListGridToggle.svelte`; `ui/FileTypeIcon.svelte` (the tile follows the type); `knowledge/_components/KnowledgeMemoryView.svelte` and the `Memory*` pieces for kit classes only (chips, menus).
  - **The Images gallery stays.** Today the Images chip offers the grid gallery (`artifacts/ItemGrid.svelte`, `ui/ListGridToggle.svelte`, `knowledgeDocumentsView`; `artifacts/image/AGENTS.md` "Galleries"). When Filter is Pictures only, the list | grid toggle shows and the grid works as today, restyled through the kit.
- **Strings:** `knowledge.select` "Select" / "Kijelölés"; `knowledge.selectedCount` "{count} selected" / "{count} kijelölve"; `knowledge.tableView` "Table" / "Táblázat" (the view toggle's name); reuse the existing sort and column words.
- **Tests:** as S11; e2e `[knowledge]`, `memory-replacement.spec.ts`, `images-viewer.spec.ts` and the other `images*.spec.ts` (the gallery).
- **Acceptance:** The list reads as quiet rows in time groups. Select shows checkboxes and a bar that floats at the bottom. Table view (desktop) sorts by a header.
- **Depends on:** S11, K7.

### S13. Model chip and model guide
- **Goal:** the combined picker stays. The model chip (its icon and name) opens one guide, grouped by provider: icon, name, **flag and country name**, and the provider's privacy-policy or data-retention link. Each model shows its icon, one line of what it is good at, **speed and cost as plain text**, and a Use button. A dialog sheet; no footnote about the flag. The + menu's Model row opens the same guide.
- **Owner decisions:** SPEC §2.3. **Mockup:** `mockups/chat/index.html` topic `model-guide`; README §7.7; `mockups/chat/demo-data.mjs` for the facts.
- **Files:**
  - `chat/ModelSelector.svelte` (663 lines: the trigger becomes the chip) and `chat/ModelSelectionGuideModal.svelte` (the guide; it already has icons, `regionCodeToFlag` and `regionDisplayName` from `src/lib/services/processing-region.ts`, and `privacyPolicyUrl`).
  - `chat/ComposerToolsMenu.svelte` (the Model row); `ui/ModelIcon.svelte`.
  - New pure `chat/model-facts.ts`: speed and cost words from the numbers the admin types today (`estimatedTokensPerSecond`, `inputUsdMicrosPer1m`, `outputUsdMicrosPer1m`, `guideNoCost`; R3). "About N words a second" is tokens per second times 0.75; cost is "about $x a reply" from a typical reply of 1,000 tokens in and 600 out. The speed word follows the mockup's four examples: **Fast** from 45 words a second (60 tokens), **Steady** from 25 (33), **Slower** from 15 (20), **Slow** below. A model with `guideNoCost` reads "Free"; a model with no speed number shows no speed line, and one with no price and no `guideNoCost` shows no cost line (never "$0"). The constants and thresholds live in one place, and the word "tokens" never shows. No schema change. The line of what a model is good at stays the admin's typed note (`guideNoteEn`, `guideNoteHu`).
- **Strings:** `modelSelector.use` "Use" / "Használom"; `modelSelector.inUse` "In use" / "Használatban"; speed "Fast" / "Gyors", "Steady" / "Közepes", "Slower" / "Lassabb", "Slow" / "Lassú" with "about {n} words a second" / "kb. {n} szó másodpercenként"; cost "Free" / "Ingyenes" or "about {amount} a reply" / "kb. {amount} válaszonként". Delete `modelSelector.speedExact` and `costExact` (they say "tokens").
- **Tests:** `chat/ModelSelectionGuideModal.test.ts`, `ComposerToolsMenu.test.ts`, new `chat/model-facts.test.ts`; e2e `[composer]`, `vision.spec.ts`, `settings-profile-model-layout.spec.ts`.
- **Acceptance:** Click the model chip: providers with their flag and link, models with an icon, a line, speed and cost, and Use. Choosing closes it and the chip updates.
- **Depends on:** K3, K4, K5.

### S14. Room used: the Meter card
- **Goal:** the small ring stays in the composer. A click or tap opens a card (a popover on desktop, a sheet on a phone):
  - "This chat has used N% of its room"; one bar split into what fills it (your messages, Alfy's replies, documents, files Alfy made, memory) with a legend; "N earlier messages are summed up · See summary"; and "So far $x · last reply $y" **for everyone**.
  - Hover shows only a one-line tooltip. No line about what happens when it fills.
  - At 92% and at 100% the card shows a yellow **"Almost full"** notice (`notice--warning`) above the cost line: it says what happens next and offers **"Start a new chat"**, which carries a summary of this chat over. The thread is unchanged: no notice in it (the approved design A, `mockups/chat` › Room used › 92%).
- **Owner decisions:** SPEC §2.3. **Mockup:** `mockups/chat/index.html` topic `context` (states 12, 64, 92%).
- **Files (UI):**
  - `chat/ContextUsageRing.svelte` (766 lines): replace the popover content; drop the "Context room", "LLM fallback", "Capsule" and "Working set" lines and their `contextUsageRing.layer.*` and `.compaction.*` keys. Placement moves to `ui/Menu.svelte` as a `popover--card`. The cost already shows for everyone: keep it.
  - `chat/MessageInput.svelte` passes the new props. The "Almost full" notice is a `Notice` (`notice--warning`) inside the card, between the summed-up line and the cost line, from 92% of the room.
- **Files (data, new):**
  - The app has only `promptTokens` and `maxContextTokens` (`ConversationContextStatus` in `src/lib/server/services/knowledge/context-types.ts`), no breakdown.
  - Add `parts: Array<{ id: "you" | "alfy" | "docs" | "files" | "memory"; share }>` and `summedMessageCount`. Measure the sections at prompt assembly (`src/lib/server/services/normal-chat-context.ts`; read `src/lib/server/services/chat-turn/AGENTS.md` and `src/lib/server/services/knowledge/AGENTS.md` first) with `estimateTokenCount`, scaled to the provider-reported prompt size so the parts add up to the ring's percentage.
  - Store them as an additive nullable column on `conversation_context_status` (`src/lib/server/db/schema.ts`, a Drizzle migration, `npm run check:migrations`, `npm run db:prepare`), written next to `promptTokens` (`src/lib/server/services/knowledge/context.ts`, `recordConversationPromptUsage`). An old row has no parts: the card then shows the percentage and the cost only.
  - `summedMessageCount` and "See summary" come from `getLatestValidContextCompressionSnapshot` (`src/lib/server/services/context-compression.ts`) and `status.summary`.
  - **"Start a new chat"**: the logic lives in an existing service, beside the code that already creates a conversation from another (`src/lib/server/services/conversation-forks.ts` or `conversations.ts`; no new top-level service file): it ensures a valid summary (`runContextCompression`), creates a conversation in the same project and saves the summary as that chat's unsent draft through `upsertConversationDraft` (`src/lib/server/services/conversation-drafts.ts`), so the person reads and edits what is carried (R4). A new route `src/routes/api/conversations/[id]/carry-over/+server.ts` only adapts it (routes are adapters, root AGENTS.md).
- **Strings:**
  - `contextRoom.title` "This chat has used {percent}% of its room" / "A beszélgetés helyének {percent}%-a foglalt"
  - `contextRoom.you` "Your messages" / "Üzeneteid"; `.alfy` "Alfy's replies" / "Alfy válaszai"; `.docs` "Documents" / "Dokumentumok"; `.files` "Files Alfy made" / "Alfy fájljai"; `.memory` "Memory" / "Memória"
  - `contextRoom.summed` "{count} earlier messages are summed up" / "{count} korábbi üzenet összefoglalva"; `.seeSummary` "See summary" / "Összefoglaló"; `.cost` "So far {total} · last reply {last}" / "Eddig {total} · utolsó válasz {last}"
  - `contextRoom.almostFull` "Almost full" / "Majdnem tele"; `.almostFullBody` (the approved mockup's words) "After the next reply, Alfy will sum up the older messages so the chat can keep going. You can keep chatting, or start a new chat." / "A következő válasz után Alfy összefoglalja a régebbi üzeneteket, hogy a beszélgetés folytatódhasson. Folytathatod, vagy új beszélgetést indíthatsz."; `.newChat` "Start a new chat" / "Új beszélgetés indítása"
- **Tests:** `chat/ContextUsageRing.cost.test.ts`, `chat/ContextUsageRing.placement.test.ts`, `src/lib/server/services/chat-turn/context-usage.test.ts`, `src/routes/api/conversations/[id]/context-status/context-status.test.ts`; new tests for the parts and the carry-over route; e2e `context-usage-ring-popover.spec.ts`, `context-usage-ring-placement.spec.ts`, `chat-header-room.spec.ts`, seeding the status row for 12, 64 and 92%.
- **Acceptance:** Click the ring: a card with a split bar, a legend and the cost. At 92% the card shows a yellow "Almost full" notice above the cost line; its "Start a new chat" opens a new chat with a summary in its box. The thread shows no notice.
- **Depends on:** K4, X2, S7 (Meter, Legend).

### S15. Composer: field, chip row, Send and Stop
- **Goal:** direction C, "Toolbar under". A slim soft field that grows with the text, with Send in it (Stop while a reply streams). Under it a row of soft chips that show their state: **+**, an **Attach** pill, the **model chip**, **Connections** with its count, Incognito (only while on), and the ring at the end. The focus ring shows only while the text control has keyboard focus: a click on a toolbar chip draws none.
- **Owner decisions:** SPEC §2.4 and its KEEP list. **Mockup:** `mockups/composer/index.html` topics `composer`, `places`, `map`; `mockups/composer/composer.css`; kit `90-chrome.css` composer part.
- **Files:**
  - `chat/MessageInput.svelte` (5.7k lines; the bar near `composer-actions`, the `<style>` from about line 4919). Extract the chip row into new `chat/ComposerToolbar.svelte` (presentational; its consumer is `MessageInput`) so the file does not grow.
  - The box becomes `field-surface` with `input--bare`. Delete `.composer-face*`, `.composer-queued-strip*`, `.composer-connections-count`, `.composer-send*` and `.composer-stop-accent` from the component's `<style>`. Send and Stop are Soft icon buttons on `--accent-fill`; the red Send of an edit with later replies is the kit's solid `btn-danger`. Keep the test ids `stop-button`, `queue-button` and the send button's.
  - Re-point `.stage--incognito .message-composer { border-style: dashed }` in `src/app.css` to the new field (the stage tint and the pill carry the incognito signal).
  - The Home composer and the project composer are the same component (placement only, in `home/HomeSurface.svelte`).
- **KEEP, restyled with kit pieces:**
  - The Atlas notify bell, the quote and linked-document chips, per-file Retry and Cancel with the failure text (`chat/ComposerChip.svelte`, `ComposerChipRow.svelte`, `ComposerChipFailureDetails.svelte`), the over-length counter (`field-count`), long-press labels, the privacy-check wait.
  - Paste and drop of pictures and files, incognito, the draft that survives a reload, Send with Enter, the queued strip (S16).
  - Editing a sent message in the composer ("Editing message · Cancel", or "N later replies will be deleted" with a red Send; + and the pills off).
- **Strings:** `chat.attachPill` "Attach" / "Csatolás"; `chat.connectionsPill` "Connections" / "Kapcsolatok" (look for existing keys first).
- **Guide:** `drawings/DrawnComposer.svelte` and `guide/drawings/AskDrawing.svelte` (a field plus a chip row); the marker `composer.attach` moves to the Attach pill.
- **Tests:** `chat/MessageInput.test.ts` (toolbar queries), `composer-bar.test.ts`, `ComposerChip.test.ts`, `home/HomeSurface.test.ts`, `src/routes/(app)/chat/[conversationId]/_components/ChatComposerPanel.test.ts`; e2e `[composer]`, `ask-me-first.spec.ts`, `vision.spec.ts`, `images-composer.spec.ts`, `chat-edit.spec.ts`, `[guide]`; new: no ring after clicking a chip and a ring on keyboard focus; at rest the composer is about 90px (a 48px field and a 32px row, against about 150px today); the chip row stays ONE line at 320 and 390 in Hungarian with a 40-character model name, folding in SPEC §4's order; attachment chips above the field take two rows, then scroll sideways.
- **Acceptance:** The composer is a slim field with a row of pills under it. Typing grows it. Clicking a pill draws no heavy outline. Stop appears inside the field while a reply streams.
- **Depends on:** S13, K3, K4, K7.

### S16. Composer menus, trays and follow-ups
- **Goal:**
  - The + menu keeps today's two columns for "This message" (Attach file, From your Library, Skills, Atlas report; one column on a phone), then a **Thinking switch, on by default**, then "This conversation" (Model, Style).
  - Connections keeps its popover: a master switch, a switch per account, two columns from four accounts, "needs attention · Manage" at the foot. Both menus stay inside the viewport on desktop and are sheets on a phone.
  - The `/` and `$` trays are Soft menu rows: icon, label, the token as a quiet label, the description as a hint hidden on a phone.
  - Send follow-up works as today: one button that is Stop while a reply streams and becomes the arrow once you type; a "Queued next" strip with Delete and Edit; Stop stays beside it while an update runs.
- **Owner decisions:** SPEC §2.4. **Mockup:** `mockups/composer/index.html` (the + and Connections states); kit `menu--cols`, `popover--cols`, `menu--tray`, `menu-token`.
- **Files:**
  - `chat/ComposerToolsMenu.svelte` (1.2k lines), `ComposerSubmenu.svelte`, `ComposerSubmenuOption.svelte`, `ConnectionsPopover.svelte`, the tray in `MessageInput.svelte` (`menu--tray`), `chat/composer-bar.ts`.
  - **Thinking is already on by default** (`stores/settings.ts`: `selectedReasoningDepth` starts at `"thorough"`, ADR-0061); a person who turned it off keeps that choice in the browser. So only the control moves: remove the bar button `thinking-bar-toggle`; the switch row lives in the + menu.
  - **`composer.thinking` now needs an opener:** add it to `COMPOSER_MENU_SPOTLIGHTS` in `composer-bar.ts` so Show me opens the menu (`guide/AGENTS.md` and `chat/AGENTS.md` "Show Me In The Composer" change with it).
  - Rename the test id `thinking-bar-toggle` to `thinking-toggle` (the switch row in the + menu) and update its users: `tests/e2e/feature-guide.spec.ts` (`SHOW_ME`), `composer-command-v1.spec.ts`, `zz-capture-composer.spec.ts`, `home/HomeSurface.test.ts`, `chat/MessageInput.test.ts`.
- **Strings:** reuse existing keys where they exist (look first); otherwise `composer.menu.thisMessage` "This message" / "Ez az üzenet"; `composer.menu.thisConversation` "This conversation" / "Ez a beszélgetés"; `composer.queuedNext` "Queued next" / "Következő a sorban"; `connections.needsAttention` "needs attention" / "figyelmet igényel" with "Manage" / "Kezelés".
- **Guide:** the `askAnything` line becomes "Pick a model and a style under the box. Thinking is on; switch it off in the + menu." / "Válassz modellt és stílust a mező alatt. A Gondolkodás be van kapcsolva; a + menüben kikapcsolhatod."; `drawings/DrawnMenu.svelte`, `DrawnConnections.svelte`; the spot `thinking`; `drawings.test.ts` ("the + menu's rows against `buildComposerMenuRows`").
- **Tests:** `chat/ComposerToolsMenu.test.ts`, `ConnectionsPopover.test.ts`, `MessageInput.test.ts` ("MessageInput and the guide's Show me"); e2e `composer-outline-popover.spec.ts`, `composer-command-v1.spec.ts`, `composer-chips.spec.ts`, `settings-connections.spec.ts`, `[guide]`; new: both menus stay inside the viewport at 1440×700 and at 390, and a fresh account has Thinking on.
- **Acceptance:** + opens two columns and a Thinking switch that is on. Connections opens its popover. Typing `/` shows soft rows. While a reply streams, typing a follow-up turns Stop into the arrow and a "Queued next" strip appears.
- **Depends on:** S15, S13, K4.

### S17. Chat errors in the thread, and the drop area
- **Goal:**
  - A failed reply sits in the thread where the answer would have been: a quiet notice, not a red banner. One plain sentence per cause (timed out, offline, stopped partway); "Try again" and "Edit message" at 44px on touch; a dismiss; "Keep what's there" for a half-written reply.
  - Dropping files: the composer grows a drop area and the page dims lightly; "Drop to attach" with the types and the limit in muted type; only a real file drag reacts; an attachment chip appears after the drop.
- **Owner decisions:** SPEC §2.3. **Mockup:** `mockups/chat/index.html` topics `error`, `drop`.
- **Files:**
  - `chat/ErrorMessage.svelte` (also used by `ui/MemoryCleanupStatus.svelte` and `knowledge/_components/KnowledgeMemoryView.svelte`, which take the kit's inline error).
  - `src/routes/(app)/chat/[conversationId]/_components/ChatComposerPanel.svelte` and `ChatMessagePane.svelte` (the notice moves into the message flow).
  - `chat/DropZoneOverlay.svelte` (26 lines; used by `home/HomeSurface.svelte` and the chat page) becomes the composer's drop area (`composer-drop`, `.is-drop`); delete `.drop-zone-*` in `src/app.css`.
  - New pure `chat/chat-error-kind.ts` maps the runtime's failures (`src/lib/client/normal-chat-client-turn-runtime.ts`) to `timeout | offline | interrupted | other`. "Waiting to send": see R7.
- **Strings** (the approved mockup's words where it has them): `chat.error.timeout` "Alfy didn't answer in time. Try again, or pick a faster model." / "Alfy nem válaszolt időben. Próbáld újra, vagy válassz gyorsabb modellt."; `chat.error.offline` "You're offline. Your message is kept and will send when you're back." / "Nincs kapcsolat. Az üzeneted megmarad, és elküldjük, amint újra van kapcsolat."; `chat.error.interrupted` "The reply stopped partway." / "A válasz félbeszakadt."; `chat.tryAgain` "Try again" / "Próbáld újra"; `chat.editMessage` "Edit message" / "Üzenet szerkesztése"; `chat.keepWhatsThere` "Keep what's there" / "Megtartom, ami megvan"; `chat.waitingToSend` "Waiting to send" / "Küldésre vár"; `chat.dropToAttach` "Drop to attach" / "Engedd el a csatoláshoz".
- **Tests:** `chat/ErrorMessage.test.ts`, the `ChatComposerPanel.test.ts` next to its component, new `chat/chat-error-kind.test.ts`; e2e `[chat]`, `stream-reconnect-failure.spec.ts`, `retry-cleanup.spec.ts`, `turn-completion-contract.spec.ts`, `file-drag-drop.spec.ts`.
- **Acceptance:** Make the fake provider time out: the sentence sits where the reply would be, with Try again and Edit message. Drag a file over the page: the composer shows a drop area and a chip appears after the drop.
- **Depends on:** K1, X2, S15.

### S18. File card in chat
- **Goal:** the file card is full width as today (`FileProductionCard`), in the Soft style with all its states (queued, running, failed, succeeded, stopped, deleted). The tile follows the type (spreadsheet, text, picture, other). "Open ›" and Download, both 44px on a phone. A turn that makes three files is one card, "3 files", with a row per file. "Try again" everywhere (not "Retry"), and a failure says what happened in plain words.
- **Owner decisions:** SPEC §2.5. **Mockup:** `mockups/files/index.html` topic `file-card`.
- **Files:** `chat/FileProductionCard.svelte` (448 lines), `chat/file-production-helpers.ts`, `ui/FileTypeIcon.svelte`; progress is `progress--sm`; the `fileProduction.*` words in `i18n/chat.ts`.
- **Strings:** reuse `fileProduction.*` where it fits; new `fileProduction.fileCount` "{count} files" / "{count} fájl" and `fileProduction.open` "Open" / "Megnyitás"; "Try again" is `common.tryAgain` (K6), replacing "Retry".
- **Guide:** `guide/drawings/MakeDrawing.svelte` (the `download` spot), `drawings/DrawnChatCard.svelte`; entry `files`.
- **Tests:** `chat/FileProductionCard.test.ts`; e2e `chat-turn-files.spec.ts`, `files-strip.spec.ts`, `[chat]`.
- **Acceptance:** Ask for three files: one card with three rows, each with a type tile, Open and Download. A failed one says why and offers Try again.
- **Depends on:** K1, K7.

### S19. File panel and viewer
- **Goal:**
  - A one-line panel header (back crumb, the name, one meta line) replaces the uppercase "ACTIVE DOCUMENT", the source pill, the status badge and the round compare toggle. One ⋯ menu (Rename, Add to project, What Alfy read, Delete).
  - The Atlas report's Download becomes the kit menu (arrows, Escape, a sheet on a phone). One History (the clock) with "Compare with now" and "Restore" replaces the "Version History" chips plus Compare.
  - The viewer's zoom is one floating chip (Lucide icons, 36px on desktop and 44px on touch). Loading is a page-shaped skeleton. Empty, unsupported and error are one "Couldn't open this file." body with Try again and Download instead. ⌘/Ctrl + wheel and a two-finger pinch zoom every kind the same way.
- **Owner decisions:** SPEC §2.5. **Mockup:** `mockups/files/index.html` topics `file-panel`, `viewer`.
- **Files:**
  - `document-workspace/DocumentWorkspace.svelte` (4.6k lines): the two `workspace-eyebrow` blocks and the `text-transform: uppercase` rules; restyle through the kit, no new logic.
  - `document-workspace/DocumentPreviewToolbar.svelte` (the "-" and "+" text buttons), `OpenDocumentsRail.svelte`, `MobileDocumentsSheet.svelte`, `document-workspace/preview-runtime/pdf/PdfPreview.svelte`, `preview-runtime/image/ImagePreview.svelte` (reuse `artifacts/image/pinch-zoom.ts`), `artifacts/ArtifactPanelHeader.svelte`.
  - Read `document-workspace/AGENTS.md` first: the panel's history entries and dock width are binding.
- **Strings:** the crumb says "Back" / "Vissza" (the owner's 2026-10-12 rule); `filePreview.couldntOpen` "Couldn't open this file." / "Nem sikerült megnyitni a fájlt."; `filePreview.downloadInstead` "Download instead" / "Inkább letöltöm"; remove `documentWorkspace.workingDocument`.
- **Guide:** `drawings/DrawnPanel.svelte`; entry `history`.
- **Tests:** the `document-workspace/DocumentWorkspace*.test.ts` files, `DocumentPreviewRenderer.test.ts`, `OpenDocumentsRail.test.ts`, `preview-runtime/pdf/PdfPreview.test.ts`, `preview-runtime/image/ImagePreview.test.ts`; e2e `[artifact]` (`artifact-panel-*.spec.ts`, `artifacts-panel.spec.ts`), `atlas-report-preview.spec.ts`, `pdf-preview-size.spec.ts`, `read-aloud-document.spec.ts`, `read-aloud-report.spec.ts`.
- **Acceptance:** Open a file: a one-line header, a floating zoom chip, one ⋯ menu and one History. A broken file says "Couldn't open this file." with two buttons.
- **Depends on:** S18, K4, K7.

### S20. Search palette
- **Goal:** option A, best first. A ⌘K palette with one field and a **Top result** (an App's icon and description, a Document's first two lines, or a 64px picture). When and where on every row ("You said · 2 days ago · Q3 Revenue Program"). Plain-text snippets. Scope chips with counts that scroll inside themselves. Skeleton rows while loading. Recent items and three quick actions (New chat, Open Knowledge Base, Upload a file) before you type. A full sheet on a phone with a grab handle and a 44px Close. Named just "Search".
- **Owner decisions:** SPEC §2.2 (open point: zero-count chips use the disabled look). **Mockup:** `mockups/search/index.html`; `mockups/search/palette.js`.
- **Files:**
  - `search/SearchModal.svelte` (1.6k lines) on `dialog--flush` with `layer-stage--top`, `input--bare input--lg`, `list-row--option`, `chips--scroll`; `search/search-scopes.ts`.
  - New pure `search/best-first.ts`. The server returns per-kind lists with no cross-kind score, so order by match type (title or name above body or content), then recency; the Top result only on "All".
  - Plain snippets through `src/lib/shared/workspace-search-text.ts` (strip Markdown if it does not yet). The meta line comes from `match.messageRole`, `updatedAt` and `projectName`, already in `src/lib/server/services/workspace-search/types.ts`. The empty state is the kit's `empty--compact`.
  - "Upload a file" opens Knowledge › Documents with the Upload button focused (a file picker cannot open after a navigation).
  - The key legend under the palette (`dialog-legend`) never shows on a touch screen.
- **Strings:** `search.topResult` "Top result" / "Legjobb találat"; `search.actions` "Actions" / "Műveletek"; `search.youSaid` "You said" / "Te mondtad"; `search.alfySaid` "Alfy said" / "Alfy mondta"; `search.uploadFile` "Upload a file" / "Fájl feltöltése"; the dialog title "Search" / "Keresés".
- **Tests:** `search/SearchModal.test.ts`, `search-scopes.test.ts`, new `search/best-first.test.ts`; e2e `[shell]`; new: at 390 the palette is a sheet and the chip row scrolls inside itself.
- **Acceptance:** ⌘K: type a word and the best match is the large top row; each row says who, when and where. On a phone it is a full sheet.
- **Depends on:** K4, K5, K7.

### S21. Welcome and release slides, and the picture lightbox
- **Goal:**
  - One dialog (760px) with a real close button, the app's buttons, and step dots that are 44px buttons labelled "Slide 2 of 7". On a phone a nearly full-height sheet with swipe and one full-width Next. No "Skip" and no "1 of 3". The setup step is three tappable rows (Language, Appearance, Conversation style) that fit without scrolling. A slide without a picture lays out without an empty picture box. ← and → step, Esc closes.
  - Every slide picture (712px wide) has a quiet enlarge button, and a click opens the zoomable, draggable **lightbox**: − and + zoom, Fit, the percentage as a button for actual size, ⌘/Ctrl + wheel, pinch, double-click or double-tap toggles Fit and 100%, limit 400%, drag to move, keys + − 0 arrows Esc.
  - The lightbox opens from and closes into the picture's place (scale and fade; none under reduced motion). On a phone its buttons sit at the bottom and a swipe down at Fit closes it.
- **Owner decisions:** SPEC §2.8. **Mockup:** `mockups/slides/index.html` topics `slides`, `lightbox`; `mockups/slides/slides.css`.
- **Files:**
  - `campaigns/CampaignModal.svelte` (1.1k lines) on `dialog--flush`. It is also used by the admin previews `settings/_components/campaigns/TourPreview.svelte`, `NotePreview.svelte` and `SlideEditor.svelte`: keep `preview` working.
  - The lightbox **reuses** `chat/ImageLightbox.svelte` and its zoom arithmetic `chat/image-lightbox-zoom.ts` (fit, 100%, wheel, pinch and double-tap are already there), with the kit's `toolbar--pill toolbar--overlay` bar and a caption. Load it through `chat/image-lightbox-loader.ts` and keep `npm run check:image-viewer-chunks` green.
  - The welcome deck's order is data (R11): the template already puts the setup slide first (`src/lib/server/services/announcement-campaigns.ts`, `sortOrder: 1`).
- **Strings:** `campaignModal.progressSlide` ("Slide {current} of {total}") and `imageLightbox.zoomIn`, `.zoomOut`, `.fit` exist; new `campaignModal.enlarge` "Enlarge picture" / "Kép nagyítása" and `imageLightbox.actualSize` "Actual size" / "Eredeti méret"; delete `campaignModal.skip` and `campaignModal.slideCount`.
- **Tests:** `campaigns/CampaignModal.test.ts`, `chat/ImageLightbox.test.ts`, `chat/image-lightbox-zoom.test.ts`; e2e `campaign-audience.spec.ts`, `admin-users-campaigns.spec.ts`, `images-viewer.spec.ts` (the chat picture viewer must not change); new: a slide picture opens the lightbox and Esc returns the focus to the enlarge button.
- **Acceptance:** The welcome deck opens on setup. ← and → move. A picture opens full size and zooms and drags; the release deck's pictures do the same.
- **Depends on:** K4, K5, K7.

### D1. Ask Alfy through the composer
- **Goal:** one Alfy and one place to ask. The selection bubble's Ask Alfy puts the passage into the composer as a quote chip, and Send goes to the chat Alfy. The composer stays within reach of the Document: beside it, or docked at its foot on a phone and with the panel expanded, with a reply peek above it.
- **Owner decisions:** SPEC §2.11, "One Alfy, one place to ask". **Mockup:** `mockups/document/index.html` topic `ask`; kit README §6.13 (`sel-bubble`, `sel-mark`, `composer-quote`, `msg-quote`, `composer-docked`, `composer-peek`).
- **Files:**
  - New `src/lib/styles/kit/91-document.css`, from `mockups/kit/tools/src/css/91-document.css` with direction A's pieces only (SPEC §2.11 lists what stays out), imported like the other kit files. Each D slice ports the classes it uses.
  - `artifacts/document/SelectionBubble.svelte`: Ask Alfy calls `requestComposerQuote` and focuses the composer, and shows only when the Document belongs to the open chat and that chat's composer is on the page (the Knowledge page mounts the panel with no chat: `knowledge/_components/KnowledgeWorkspaceCoordinator.svelte`; a project's Files dialog can show another chat's Document, which `edit_artifact` refuses near line 847 of `normal-chat-tools/artifact-tools/edit.ts`). Elsewhere: Note and Read from here only. Delete the Ask Alfy box (its field, the four quick phrases, "Alfy replies in the margin…"); Comment stays until D2.
  - `stores/composer-quote.ts`: the request carries the Document's title, a passage kind and the conversation it is for; only that chat's composer takes it, and it is dropped when that composer is not on the page (today any `MessageInput` that mounts takes a pending request, `MessageInput.svelte` near lines 905-912). `chat/MessageInput.svelte`: a passage chip is the kit's `composer-quote` (two lines, ✕); `expandQuotesIntoMessage` writes `{title}: “{passage}”`, the passage's paragraphs joined by single line breaks; a passage counts toward `maxLength` (today `isOverMaxLength` near line 737 and `canSubmitMessageText` near line 2162 count the typed text only).
  - `chat/composer-chip-presentation.ts`: `splitUserMessageQuotes` also takes the titles of this conversation's Documents (`MessageArea.svelte` near line 1606 already passes `conversationArtifacts` to `MessageBubble`): a leading block that starts with `{title}: “` runs to the last `”` before the first blank line. Update its doc comment: this second source matches the title and the shape, not a whole persisted quote, and says why that is accepted (SPEC §2.11). `chat/MessageBubble.svelte` draws it with `msg-quote`.
  - The docked composer: `chat/MessageInput.svelte` gets a docked form (one line, + and Send; the chip row folds into +). `document-workspace/DocumentWorkspace.svelte` exposes a foot slot at the panel's bottom, inside its `--z-panel` layer, and keeps bottom room for it plus `env(safe-area-inset-bottom)` (on a phone the panel is `position: fixed; inset: 0`, near line 3596). `src/routes/(app)/chat/[conversationId]/+page.svelte` (the composer's `ChatComposerPanel` near line 5763, the panel near line 5834) moves the composer's ONE DOM node into the slot while the chat is hidden and back when it shows, with an action: never a remount, because the draft and `pendingQuotes` live in the component (`utils/portal.ts` only moves to `body`). Check that Svelte 5's delegated events still reach the moved node (they are delegated at the app's root, so a move inside the app keeps them). Reword `artifacts.chat.composerPlaceholder` ("Ask about {title}", used by the board too) to "Ask Alfy about {title}…", beside the panel too (the desktop mockup still shows today's words there).
  - New `chat/ComposerReplyPeek.svelte` (presentational; its consumer is `MessageInput`): the latest reply's first line and Open chat while the chat is hidden. A failed Ask shows "Alfy couldn't answer." and Try again, which is the chat's failed-turn Retry (`handleRetry` near line 4823 of `+page.svelte`): the failed turn stays in the thread (S17) and is sent again; the field is not refilled.
- **Delete:** the bubble's Ask box and the keys only it used (`scripts/validate-i18n.ts` lists dead keys). Nothing of the Canvas's.
- **Strings:** reword `artifacts.chat.composerPlaceholder` "Ask Alfy about {title}…" / "Kérdezd Alfyt erről: {title}…" (no new key); `chat.composer.removeQuote` "Remove the quoted passage" / "Az idézett rész eltávolítása"; `chat.replyPeek.openChat` "Open chat" / "Beszélgetés megnyitása"; `chat.replyPeek.failed` "Alfy couldn't answer." / "Alfy nem tudott válaszolni."; Try again exists (`common.tryAgain`).
- **Guide:** no entry changes yet; the `documents` line changes in D3, when Keep is gone.
- **Tests:** `artifacts/document/SelectionBubble.test.ts`, `stores/composer-quote.test.ts`, `chat/composer-chip-presentation.test.ts` (a Document's quote is drawn; a typed "Summary: “…”" with no such Document stays prose; a renamed Document's quote stays prose), `chat/MessageInput.test.ts`, `chat/MessageBubble.test.ts`, `document-workspace/DocumentWorkspace*.test.ts`; e2e `artifact-document-selection-bubble.spec.ts`, `[composer]`. New e2e with the fake model: select a passage, Ask Alfy and send: the message starts with `{title}: “{passage}”`, the sent message shows the quote and the change lands. At 390×844 the Document and the docked composer share the screen and the field stays above the keyboard. A failed Ask shows in the peek, and Try again sends once. Also: Ask Alfy is absent on the Knowledge page and for another chat's Document in a project's Files dialog, and a quote asked where no composer is mounted never shows up in a later one; a long passage counts toward the length limit.
- **Acceptance:** In a chat with a Document open, select a sentence and press Ask Alfy: the sentence sits above the composer as a quote. Type "Shorten this" and send: the chat shows your message with the quote, Alfy's reply follows, and the Document changes. On a phone the same works with the composer under the Document, and Alfy's first line shows above it.
- **Depends on:** X1, S14, S15, S16, S17, S19.

### D2. Notes
- **Goal:** the Document's comments become Notes: your own text on a passage, with Edit and Delete. The Document's comment Alfy is retired; the Canvas keeps its comments (R18).
- **Owner decisions:** SPEC §2.11, "Notes replace the Document's comments". **Mockup:** topic `notes` (`note-mark`, `note-card`, `note-list`).
- **Files:**
  - `artifacts/document/SelectionBubble.svelte`: Comment becomes Note (⌘/Ctrl+Alt+M stays).
  - New `artifacts/document/NoteCard.svelte` (the kit's `note-card`: the quote, the text, the time, Edit and Delete; an old thread's later messages under it, read-only).
  - `artifacts/document/MarginPanel.svelte` and `CommentsSheet.svelte` list notes (rename them `NotesMargin.svelte` and `NotesSheet.svelte` if it helps; one owner each). `artifacts/document/comment-threads.ts` (shared with the board: keep the board's behaviour): grouping, and notes whose passage is gone at the end.
  - `artifacts/document/DocumentBody.svelte`, the comment wiring (about lines 753-959): drop @Alfy, "Alfy is replying…", the reply's in-place tag and "Edited · waiting for you". `document-workspace/DocumentWorkspace.svelte` (near line 2832, the `artifact-comments-button`, shared with the board through `toggleComments`): "Notes (n)" for a Document; the board's label changes in its own slices.
  - `client/api/artifacts.ts`: `updateNote` and `deleteNote`; Delete runs through `client/undoable.ts` (X1).
  - New `src/routes/api/artifacts/[id]/comments/[commentId]/+server.ts` with `PATCH` and `DELETE`, adapters only (R17). `src/lib/server/services/artifacts/comments.ts`: a new `updateComment` that changes only the person's own text and refuses an Alfy answer; `deleteComment` exists.
  - Drop the Document branch of `runAlfyCommentReply`; its board branch (`runCanvasAlfyReply`) stays until the board's slices. `src/routes/api/artifacts/[id]/comments/[commentId]/alfy/+server.ts` refuses a Document with a plain error. `src/lib/shared/artifact-document/alfy-reply.ts` stays: the note turns its markers (`[[alfy:done]]`, `[[alfy:refused]]`, `[[alfy:partial-refusal]]`) into words.
  - Kept for the board, with unchanged behaviour: `artifacts/document/CommentThread.svelte`, `artifacts/CommentCard.svelte`, `artifacts/CommentsSurface.svelte`, `CommentListHeader`, `CommentFoldedGroup`, `comment-list.css`, and the `resolve` and `alfy` routes.
- **Delete:** the Document-only `artifacts.document.comment.*` keys no longer used (keep the Canvas's), the Document's @Alfy hint, quick phrases and waiting words.
- **Strings:** `artifacts.document.note.add` "Note" / "Jegyzet"; `.title` "Notes" / "Jegyzetek"; `.count` "Notes ({count})" / "Jegyzetek ({count})"; `.placeholder` "Write a note…" / "Írj egy jegyzetet…"; `.save` "Save" / "Mentés"; `.edit` "Edit" / "Szerkesztés"; `.delete` "Delete" / "Törlés"; `.deleted` "Note deleted." / "Jegyzet törölve."; `.gone` "The text this note was on is gone." / "A szöveg, amelyhez a jegyzet tartozott, már nincs meg."; the buttons' labels `.editLabel` "Edit note" / "Jegyzet szerkesztése" and `.deleteLabel` "Delete note" / "Jegyzet törlése". Old Alfy answers: `.alfyEarlier` "Alfy, earlier:" / "Alfy korábban:", and the marker words `CommentCard.svelte` shows today (reuse those keys); `.saveFailed` "Couldn't save the note. Try again." / "Nem sikerült menteni a jegyzetet. Próbáld újra."
- **Guide:** none: no guide entry names comments (check `i18n/guide.ts`).
- **Tests:** `artifacts/document/MarginPanel.test.ts`, `CommentsSheet.test.ts`, `comment-threads.test.ts`, `SelectionBubble.test.ts`, the comment sections of `DocumentBody.test.ts`; `src/lib/server/services/artifacts/comments.test.ts` (`updateComment`: own note only, an Alfy answer refused); new route tests for `PATCH` and `DELETE` (someone else's note answers 404); `alfy/alfy.test.ts` (a Document is refused, the Canvas unchanged). E2e: rewrite `artifact-document-comments.spec.ts` for notes (add, edit, delete and Undo; an old thread with an Alfy answer shows read-only; a resolved thread shows as a note); `[canvas-review]` unchanged.
- **Acceptance:** Select text, press Note, write and save: the note sits in the margin (a sheet on a phone) with Edit and Delete. Delete it, then Undo: it is back. An old comment with Alfy's answer shows as a note with the answer under it.
- **Depends on:** D1 (both change `SelectionBubble.svelte` and `DocumentBody.svelte`).

### D3. Changes land: direction A
- **Goal:** an Alfy change is in the Document at once, marked, with Undo always at hand and no Keep. Refusals are in the bar, and your typing never loses to a landing.
- **Owner decisions:** SPEC §2.11, "Changes land". **Mockup:** topic `landing` with Direction A (`change-mark`, `change-pop`, `changes-bar`, `change-rule`, `work-strip`, `block-lock`).
- **Files:**
  - `artifacts/ReviewBar.svelte` becomes the kit's `changes-bar`, with its actions and its refusal line as props. The Document passes Undo all and Done; `canvas/CanvasReviewBar.svelte` passes today's Keep all and Undo all (same behaviour, new look; R18).
  - New `artifacts/document/ChangePopover.svelte` (`change-pop`: Alfy's summary, "Before: “…”" struck through, Undo this change), opened from a mark. Delete `artifacts/document/change-pill-decoration.ts` and `change-pill-removal.ts` (their last user is the Document's pill); `ChangeBar.svelte` stays for `canvas/AlfyChangeLayer.svelte` until B2.
  - `artifacts/document/marks.ts`: marks on the new words. After a reload they come from the word diff against the version before Alfy's (`artifacts/history/` already diffs versions). A part is a block.
  - `artifacts/document/alfy-activity.ts`: the parts an `edit_artifact` call names. The browser sees the call only once it is written, whole input included (`artifacts/document/AGENTS.md`, FB-6), so the parts are known at once. `artifacts/document/AlfyWriting.svelte` (`work-strip`) and `alfy-writing-decoration.ts` (`block-lock`: the parts are read-only with "Alfy is writing…" from then until the change has loaded).
  - `artifacts/document/DocumentBody.svelte`, the landing (about lines 1111-1182):
    - Your words win: no flush before a landing. Unsaved typing is laid onto Alfy's version: kept and saved in parts Alfy did not change; in a part both changed your words stay and the bar says "Kept your typing in 1 part". A save that comes back `stale` or `version_conflict` (near lines 1854-1856 today it sets the conflict banner) while an edit for this Document runs or lands is laid onto the new version and sent again, never the banner. The count stays History's.
    - Done, the next message and closing the Document call the review route. The next message has its own panel action (for example `finishLanding`): the body's `flush` also runs when History opens (`DocumentWorkspace.svelte` near line 550) and for read aloud, so it must not clear the marks. "Close" is the panel's ✕, another Document in the panel, or leaving the chat; on a phone ‹ Chat and Open chat do not count.
    - ⌘/Ctrl+Alt+Z undoes the current part.
    - Refusals go to the bar, not the margin.
  - `artifacts/document/document-autosave.ts`: a save built before a landing is dropped, never sent after it.
  - `artifacts/ArtifactCard.svelte` (about lines 648-688): "Changed {n} parts of {title}", with Show while the landing's bar is up. The count is that edit's own (the parts it changed, from the edit call's `appliedCount` metadata or the moment's diff), never `pendingReviewCount`, which drops to 0 after Done. The card fills the message column, like `chat/FileProductionCard.svelte` (SPEC §2.5; the picture and video cards keep their own shell's width). `src/routes/(app)/chat/[conversationId]/+page.svelte`: the header dot goes (about line 1556); sending a message tells the open Document to finish its landing (the same call as Done).
  - `artifacts/RefusalNotice.svelte` stays for `canvas/CanvasReviewNotices.svelte`; the Document stops using it. The reasons' words come from `refusalReasonI18nKey` in `artifacts/document/marks.ts` (near line 659), and the line names the real reason.
  - `document-workspace/DocumentWorkspace.svelte` near line 1651: the list row's badge (`artifacts.panel.pendingReview`, "to review" / "Reviewed", shared with the board) no longer shows for a Document.
  - Leave the edit tool's model-facing words as they are ("shown next to Keep/Undo", near line 133 of `normal-chat-tools/artifact-tools/edit.ts`): they are in the catalogue snapshot, and the summary is still shown.
- **Delete:** the Document's pill, Keep, "Kept", "Undone · Redo", "N changes to review", "Changes from Alfy" and the dot's label, with their keys where only the Document used them (`artifacts.document.change.*`, `artifacts.document.review.*`: check the Canvas's users first).
- **Strings:** `artifacts.document.changes.title` "Alfy changed {count} parts" / "Alfy {count} részt módosított" (one: "Alfy changed 1 part" / "Alfy 1 részt módosított"); `.titleShort` "{count} parts changed" / "{count} rész módosítva"; `.undoAll` "Undo all" / "Mind vissza"; `.done` "Done" / "Kész" (the kit measured these three on one row at 360px; "Összes visszavonása" wraps); `.undoThis` "Undo this change" / "Módosítás visszavonása" (one key, History reuses it); `.before` "Before" / "Előtte"; `.leftAlone` "Left {count} part alone: {reason}" / "{count} részhez nem nyúlt: {reason}"; `.show` "Show" / "Mutasd"; `.typingKept` "Kept your typing in {count} part" / "{count} részben a te szöveged maradt"; "Alfy is writing…" exists; `artifacts.card.changedParts` "Changed {count} parts of {title}" / "{count} rész módosult: {title}". Plurals follow the i18n file's own pattern.
- **Guide:**
  - Entry `documents`: `guide.entry.documents.line` "Write and edit together. Select text to ask Alfy, and undo any change it makes." / "Közös szerkesztés: jelölj ki szöveget, kérdezd Alfyt, és bármelyik módosítását visszavonhatod."
  - The Make section's drawing (`guide/drawings/MakeDrawing.svelte`) shows the pill's Keep and Undo: redraw it as a marked change and the bar's Undo all and Done, from the bar's own keys (its doc comment names the keys it borrows); `guide/drawings/drawings.test.ts`.
- **Tests:** `artifacts/ReviewBar.test.ts`, `RefusalNotice.test.ts`, `ArtifactCard.test.ts`; the landing, Keep and Undo sections of `artifacts/document/DocumentBody.test.ts` (about lines 2889-4660), `marks.test.ts`, `alfy-activity.test.ts`, `alfy-writing-decoration.test.ts`, `document-autosave.test.ts`; the Canvas's review tests stay green. E2e `[document]`, `artifact-chat-card.spec.ts`, `artifact-panel-swap.spec.ts`, `artifact-panel-names.spec.ts`, `artifact-panel-rows.spec.ts` and `phone-polish.spec.ts` (they assert the Document's Keep, "to review" and pill today), `[canvas-review]` unchanged. New:
  1. Typing in a part within 800 ms of a landing that changes the same part keeps your words and the bar says so, while Alfy's other parts land; the count matches History's.
  2. No save built before a landing reaches the server after it (watch the `PATCH /body` requests).
  3. A locked part takes no typing until the change has loaded (delay the landing's body GET in the test to see the lock at all).
  4. Done, the next message and closing the panel each clear the marks; a reload before any of them shows the same words marked, with the same count.
  5. In one message column, the Document card is as wide as a file card (1440 and 390).
  6. A save already in flight when Alfy's edit is applied (hold its response in the test) comes back stale and is laid onto the new version: no conflict banner.
- **Acceptance:** Ask Alfy to shorten a paragraph: the new words are marked and the bar says "Alfy changed 1 part" with Alfy's summary. Tap the mark: Before and Undo this change. Done clears the marks. Ask again, then send another message: the marks clear too. Reload before Done: the same words are marked.
- **Depends on:** D2.

### D4. History: one phrase, and Undo this change
- **Goal:** an Alfy moment reads "Alfy changed N parts" with its summary and no status, and offers Undo this change. Restore becomes "Restore this version".
- **Owner decisions:** SPEC §2.11, "History". **Mockup:** topic `history`.
- **Files:**
  - `artifacts/history/moment-text.ts` (the phrase and the statuses), `MomentRail.svelte` (near line 310: "Review ›"), `HistoryMode.svelte` (about lines 362-384 and 746-868); `history-parts.ts` is only the lazy entry. `src/lib/server/services/artifacts/moments/derive.ts` only if the phrase, the count or the status is built there (about lines 409-480; no schema change). Board and picture moments keep today's words (`canvas/history-parts.ts`) until the board's slices.
  - Amend `artifacts/history/AGENTS.md` ("Restore exists only in the preview"; no second Keep/Undo): Undo this change on a Document's Alfy moment is the one exception. The preview, Compare with now and "From the chat" stay.
  - `client/api/artifacts.ts`: Undo this change is a `PATCH /body` as the person, with `expectVersion`, putting back only that moment's parts and keeping `summaryKind`/`summaryVersion` naming the Alfy version it undoes; leaving History reloads the body (`artifacts/AGENTS.md`).
- **Delete:** "Waiting for you", "Kept", "Undone", "Partly kept" and "Review ›" on Document moments, with their keys where only Documents used them.
- **Strings:** the moment reuses `artifacts.document.changes.title`, and Undo this change reuses `artifacts.document.changes.undoThis`; `artifacts.history.changedSince` "This part changed since. Use Restore." / "Ez a rész azóta megváltozott. Állítsd vissza a változatot."; `.restoreVersion` "Restore this version" / "E változat visszaállítása".
- **Guide:** entry `history`: `guide.entry.history.line` "Every version is kept. Compare, restore, or undo one of Alfy's changes." / "Minden változat megmarad. Vesd össze, állítsd vissza, vagy vond vissza Alfy egy módosítását."
- **Tests:** `artifacts/history/HistoryMode.test.ts`, `src/lib/server/services/artifacts/moments/derive.test.ts`; e2e `[history]`. New: Undo this change on an untouched moment puts back just those parts and keeps your later edit elsewhere; on a touched moment it says so and writes nothing.
- **Acceptance:** After two Alfy changes and one edit of yours, open History and undo the older Alfy change: your edit stays. Undo one whose parts you changed: it says to use Restore.
- **Depends on:** D3.

### D5. Small fixes in the Document
- **Goal:** the conflict banner gets Reload, deleting a tab says where its text goes, and typing just before a reload is not lost.
- **Owner decisions:** SPEC §2.11, "Small fixes". **Mockup:** topic `map`, "Small fixes".
- **Files:**
  - `artifacts/document/DocumentBody.svelte`, the banners (the logic near lines 1832-1861, the markup near line 2933): Reload copies the unsaved text as plain text without the `<!--b:` block markers (`navigator.clipboard.writeText`), says so in a toast, then loads the current text.
  - `artifacts/document/Tabs.svelte` (about line 384): the confirm names the tab the text joins, as `src/lib/shared/artifact-document/blocks.ts` folds it.
  - `artifacts/document/document-autosave.ts`: first check whether typing within 800 ms of a reload is lost. If it is, send it when the page is hidden: `fetch(…, { keepalive: true })` when the body fits keepalive's 64 KiB cap, otherwise an ordinary request on `visibilitychange` (a save sends the whole Markdown, up to 2 MiB). No leave warning.
- **Strings:** `artifacts.document.conflict.reload` "Reload" / "Újratöltés"; `.copied` "Your unsaved words are on the clipboard. Paste them where you want them." / "A nem mentett szöveged a vágólapon van. Illeszd be, ahová szeretnéd."; reword `artifacts.document.tab.deleteConfirm` "Delete the tab “{name}”? Its text joins the tab before it." / "Törlöd ezt a lapot: „{name}”? A szövege az előző lapba kerül." and add `artifacts.document.tab.deleteConfirmFirst` "Delete the tab “{name}”? Its text joins the tab after it." / "Törlöd ezt a lapot: „{name}”? A szövege a következő lapba kerül."
- **Tests:** the conflict cases of `artifacts/document/DocumentBody.test.ts` (about lines 432-702), `Tabs.test.ts` (about line 465), `document-autosave.test.ts`; e2e `artifact-document-friction.spec.ts` (grant clipboard permissions in the test's context).
- **Acceptance:** Change the Document in another tab, then type here: the banner offers Reload. Press it: a toast says your words are on the clipboard, and the current text loads. Delete the second tab: the confirm says its text joins the first.
- **Depends on:** D4.

### B1. Board: Ask Alfy through the composer, with the selection hint
- **Goal:** on a board, Ask Alfy puts the selected blocks into the chat's composer and the chat Alfy answers; the request names the selected blocks, so Alfy knows which block is meant.
- **Owner decisions:** SPEC §2.12, "Ask Alfy". **Mockup:** `mockups/board/index.html` topic `ask`; kit README §6.14.
- **Files:**
  - New `src/lib/styles/kit/92-board.css` from `mockups/kit/tools/src/css/92-board.css`, imported like the other kit files; each B slice ports the classes it uses.
  - `artifacts/canvas/CanvasSelectionPill.svelte` (Ask Alfy and Note), `canvas/CanvasToolbar.svelte` (Ask with nothing selected = the whole board), `canvas/CanvasEditor.svelte` (`askAlfy` near line 851): Ask Alfy calls `requestComposerQuote` with the chip's words, the board's title and the selected block ids, only where the board's own chat composer is on the page (D1's rule).
  - `stores/composer-quote.ts` and `chat/MessageInput.svelte`: a board kind of chip. Its kind words ("Fénykép", "The whole board", "+2 more") are display only. On send, the selected blocks' own words go into the message as `{board title}: “{words}”` (D1's shape and recognition) when there are any; a selection without words adds nothing to the message (ruling 79: no UI-language words in the person's message). The block ids go into the request's new optional field.
  - The chat request: an optional `selection: { artifactId, blockIds }` on both send and stream. This is the multi-file contract of root `AGENTS.md`, "Known Traps": the server route, `src/lib/server/services/chat-turn/`, the browser stream consumer and their tests. The prompt line goes in `buildTurnGuidance` (`src/lib/server/services/normal-chat-context.ts` near line 455): English, only when that board belongs to this conversation (the same check as `edit_artifact`'s), the ids checked against the board (the model mints them, `canvas-blocks.ts` `idSchema`) and written as data. Carry `selection` through Retry (the peek's Try again), ask-resume and a queued follow-up, the way `activeDocumentArtifactId` is carried (`chat-turn/retry.ts`, `ask-resume.ts`, `preflight.ts`). Read `chat-turn/AGENTS.md` first (ruling 79 and its five invariants) and add a case to `english-request-purity.test.ts`.
  - The docked composer at the board's foot reuses D1's foot slot; the board's floating stack (`canvas/_lib/floating.ts`) sits above it and the bar.
  - `canvas/canvas-alfy-activity.ts`: the `work-strip` "Alfy is arranging the board" beside today's dashed frame.
- **Delete:** the pill's and the toolbar's comment-path Ask (the "@Alfy " draft and its hint), and the keys only they used.
- **Strings:** `artifacts.canvas.ask.wholeBoard` "The whole board" / "Az egész tábla"; `.more` "+{count} more" / "+{count} további"; the kinds from the board's existing words ("Photo" / "Fénykép", and its chart and arrow words); reword the existing `artifacts.canvas.arranging` to "Alfy is arranging the board…" (Hungarian stays "Alfy dolgozik a táblán…"). Amend `artifacts/canvas/AGENTS.md` where it says every board Ask goes to the comment Alfy.
- **Guide:** none: the `canvases` entry ("A board of notes, charts, maps and photos.") names no comments or Keep.
- **Tests:** `canvas/CanvasSelectionPill.test.ts`, `stores/composer-quote.test.ts`, the chat-turn tests for the new line (English only, present only with a matching board), the send and stream contract tests; e2e `[canvas-review]` (the selection spec now asks through the composer), `[chat]`. New e2e with the fake model: select a photo, Ask Alfy, send: the request carries the block id, and the change lands on that photo.
- **Acceptance:** Select the photo on a board and press Ask Alfy: "Photo" sits in the composer. Send "make it smaller": Alfy changes that photo.
- **Depends on:** D5 (lane F; it builds on D1's composer path and foot slot).

### B2. Board: a change lands (direction A)
- **Goal:** a change from Alfy is on the board at once, ringed, with Undo this change per block, Undo all that puts back what it can, and Done; no Keep anywhere in the app after this slice.
- **Owner decisions:** SPEC §2.12, "A change lands". **Mockup:** topic `landing` (`board-ring`, `board-ring--left`, `board-ghost`, the Document's `changes-bar` and `change-pop`).
- **Files:**
  - `canvas/AlfyChangeLayer.svelte`: rings and ghosts instead of the pill. `canvas/CanvasReviewBar.svelte`: the shared changes bar with Undo all and Done; `artifacts/ReviewBar.svelte` loses its Keep path (no kind uses Keep any more). `canvas/CanvasReviewNotices.svelte` becomes the bar's lines: refusals (a block not on the board is "a new block", never its raw id, today near line 350 of `canvas/_lib/review-controller.svelte.ts`) and "Kept your version of {n} blocks".
  - `canvas/_lib/review-controller.svelte.ts`: Undo this change per block and Undo all, decided in the browser per block ("unchanged since": the block now equals the block in Alfy's version), each an ordinary `PATCH /body` save of the board as the person with `baseHash`; Done, the next message and closing the board call the review route (D3's panel action); refresh after the reader's own edits. The board before Alfy's change (for Undo, for ghosts after a reload and for "unchanged since") comes from the versions (`fetchArtifactVersions` in `client/api/artifacts.ts`), because today's only path to it, the review state's `undo.toVersionId`, goes with `undo`. Remove `undo` from `GET /review` and its tests in this slice once the board no longer reads it (Fallow does not flag an unused response field).
  - Arrows and frames (SPEC §2.12): a block ringed only for an arrow Alfy added, removed or relabelled (`shared/artifacts/board-diff.ts` rings both ends) gets the popover's arrow words, and Undo this change undoes the arrow; a frame that grew only for an added block shrinks back when that block is undone, if it is unchanged since.
  - Amend `artifacts/canvas/AGENTS.md` (ruling 63, "no per-block Keep or Undo") and `src/lib/server/services/artifacts/AGENTS.md` (a board's Undo restores the whole run): per-block Undo and Undo all as SPEC §2.12, by the owner's decision of 2026-12-02.
  - D3's `artifacts/document/ChangePopover.svelte` from a block, with the board's words; `artifacts/ArtifactCard.svelte` and `document-workspace/DocumentWorkspace.svelte` (the card's words, no list badge) for boards. The card's count is that change's own (`diffBoards` of Alfy's version against its parent), never `pendingReviewCount` (touched blocks only, 0 after Done; `shared/artifacts/canvas-review.ts` near lines 192-194).
- **Delete:** `artifacts/document/ChangeBar.svelte` and `artifacts/RefusalNotice.svelte` (no users left), the board's "Undone · Redo", and their keys.
- **Strings:** `artifacts.canvas.changes.title` "Alfy changed {count} blocks" / "Alfy {count} blokkot módosított"; `.titleShort` "{count} blocks changed" / "{count} blokk módosítva"; `.moved` "Moved" / "Áthelyezve"; `.resized` "Resized" / "Átméretezve"; `.wordsBefore` "Words changed. Before:" / "Szöveg módosítva. Előtte:"; `.added` "Added" / "Hozzáadva"; `.removed` "Removed" / "Törölve"; `.changedSince` "This block changed since. Use History." / "Ez a blokk azóta megváltozott. Használd az Előzményeket."; `.undoAllLeft` "Put back {put} blocks. Left {left} blocks you changed since." / "{put} blokk visszaállítva, {left} maradt, mert azóta módosítottad."; `.newBlock` "a new block" / "egy új blokk"; `.keptYours` "Kept your version of {count} blocks" / "{count} blokknál a te változatod maradt"; `artifacts.card.changedBlocks` "Changed {count} blocks of {title}" / "{count} blokk módosult: {title}". Undo all, Done and Undo this change reuse D3's keys.
- **Tests:** `canvas/_lib/review-controller.test.ts`, `canvas/CanvasReviewSurface.test.ts`, the `AlfyChangeLayer` tests, `artifacts/ReviewBar.test.ts`; e2e `[canvas-review]` rewritten for direction A (no Keep), `artifact-chat-card.spec.ts`, `phone-polish.spec.ts` (the board's pill). New: move one of the changed blocks yourself, then Undo all puts back the others and names the one it left.
- **Acceptance:** Ask Alfy to tidy Saturday: four blocks are ringed and the removed one is a ghost. Tap one: what changed, and Undo this change. Move one of them yourself, then press Undo all: it puts back the others and says it left one.
- **Depends on:** B1, D3.

### B3. Board: notes
- **Goal:** the board's comments become notes (pins, Edit, Delete); the comment Alfy is gone everywhere.
- **Owner decisions:** SPEC §2.12, "Notes". **Mockup:** topic `notes` (`board-pin`, the Document's `note-card` and `note-list`).
- **Files:**
  - `canvas/CanvasComments.svelte` lists notes with D2's `NoteCard`; `canvas/CommentPins.svelte` draws `board-pin`; `canvas/CommentCatcher.svelte` is the Note tool; `canvas/_lib/comments-controller.svelte.ts` drops @Alfy, replies and Resolve, and edits and deletes through R17's routes (Delete through X1's `client/undoable.ts`). `artifacts/CommentsSurface.svelte` stays as the list's surface for both kinds, titled "Notes". "Notes on removed blocks (n)" folds at the end. `document-workspace/DocumentWorkspace.svelte`: "Notes (n)" for a board.
  - Server: delete `src/lib/server/services/artifacts/canvas-comments.ts` and its tests, `runAlfyCommentReply` and `resolveComment` in `comments.ts`, and the routes `src/routes/api/artifacts/[id]/comments/[commentId]/alfy/` and `…/resolve/` with their tests.
- **Delete:** whatever has no user left after this slice (Fallow says): `artifacts/document/CommentThread.svelte`, `artifacts/CommentCard.svelte`, `artifacts/CommentComposer.svelte`, `CommentListHeader.svelte`, `CommentFoldedGroup.svelte`, `comment-list.css`, and the `artifacts.document.comment.*` and `artifacts.canvas.comment.*` keys nobody uses. If both kinds now share D2's `artifacts.document.note.*` keys, move them to `artifacts.note.*`.
- **Strings:** `artifacts.canvas.note.tool` "Click the board or a block to place a note." / "Kattints a táblára vagy egy blokkra a jegyzet elhelyezéséhez."; `.removedFold` "Notes on removed blocks ({count})" / "Törölt blokkok jegyzetei ({count})".
- **Tests:** `canvas/CanvasComments.test.ts`, `CommentPins.test.ts`, `CommentCatcher.test.ts`, `canvas/_lib/comments-controller.test.ts`, the server tests of what remains of `comments.ts`; the two @always-run tests that know the comment Alfy (`english-request-purity.test.ts` near lines 755-758, `incognito-artifact-containment.test.ts`, which calls `runAlfyCommentReply`); e2e `artifact-canvas-comments.spec.ts` rewritten for notes, `artifact-canvas-rail.spec.ts`, and the "Comment" assertions in `artifact-canvas.spec.ts` (near lines 1511-1557) and `artifact-canvas-edit-polish.spec.ts` (near line 410). Amend `artifacts/canvas/AGENTS.md`'s comment-Alfy rule.
- **Acceptance:** Select a block, press Note, write and save: a pin sits on the block's corner and the note is in the list with Edit and Delete. An old comment with Alfy's answer shows as a note with "Alfy, earlier:".
- **Depends on:** B2, D2.

### B4. Board: History
- **Goal:** a board's Alfy moment reads like the Document's, with Undo this change, and History draws its changes with the kit's pieces.
- **Owner decisions:** SPEC §2.12, "History". **Mockup:** topic `history`.
- **Files:** `canvas/history-parts.ts` and `artifacts/history/moment-text.ts`: board moments say "Alfy changed {n} blocks" with today's detail line, no status, no "Review ›"; Undo this change on each Alfy moment (a save of the board putting those blocks back when all are unchanged since). `canvas/HistoryDiffLayer.svelte` (its own `.ghost` and `.ring` near lines 239 and 264) uses the kit's `board-ghost` and `board-ring`. Extend D4's exception in `artifacts/history/AGENTS.md` to boards.
- **Strings:** board moments reuse B2's title; `artifacts.history.changedSinceBlocks` "These blocks changed since. Use Restore." / "Ezek a blokkok azóta megváltoztak. Állítsd vissza a változatot."
- **Tests:** the history tests (`artifacts/history/HistoryMode.test.ts`, `moment-text.test.ts`, `canvas/_lib/history-view.test.ts`); e2e `[history]`.
- **Acceptance:** After Alfy changed a board twice, open History: each change reads "Alfy changed N blocks" with its detail line; undo the older one when its blocks are untouched.
- **Depends on:** B3, D4.

### B5. Board: your undo steps survive a landing
- **Goal:** after Alfy's change lands, the toolbar's Undo still undoes your own earlier steps.
- **Owner decisions:** SPEC §2.12, "A landing keeps your own undo steps"; R20.
- **Files:** `canvas/CanvasBoard.svelte` `land()` (near line 451) no longer replaces the history with `createBoardHistory()`. The reader's steps are kept per block (`canvas/_lib/board-history.ts`, today a stack of whole-board snapshots) and replayed after a landing, dropping every step on a block Alfy touched. Note: `canvas/rebase-board.ts`'s `pick` lets the reader win ties, the opposite of this rule, so do not reuse it as it is. Amend `artifacts/canvas/AGENTS.md`'s board-history rule.
- **Tests:** `canvas/_lib/board-history.test.ts` (steps survive a landing; a step on a block Alfy touched is dropped), `canvas/rebase-board.test.ts`; e2e `artifact-canvas-undo.spec.ts`, `artifact-canvas-review.spec.ts` (the toolbar's Undo stays enabled after a landing).
- **Acceptance:** Move a note, let Alfy change two other blocks, then press the toolbar's Undo: your move is undone, and Alfy's change stays.
- **Depends on:** B4.

### P1. The public family, and the language you chose
- **Goal:** sign in, the error page, About and Privacy share one frame (the updating page's family), and they speak the language last chosen on this device.
- **Owner decisions:** SPEC §2.13, "One family". **Mockup:** `mockups/public/index.html` (every topic), kit README §7.8.
- **Files:**
  - New `src/lib/styles/kit/94-public.css` from `mockups/kit/tools/src/css/94-public.css`. New `src/lib/components/layout/PublicPage.svelte` (the top bar with the mark, the wordmark and the English | Magyar switch; the page column with its safe-area padding; the foot with About · Privacy); its consumers arrive in this slice and P2-P4 (Fallow: it lands with its first consumer, the root error page or the login page).
  - The language: a new `src/routes/+layout.server.ts` reads the cookie (English by default) and `src/routes/+layout.svelte` (today it resets the language to English on every server render, line 15) sets `uiLanguage` from it before hydration (today only `(app)/+layout.svelte` near line 865 runs `initSettings`, so a Hungarian server render would flip back to English). The switch is `?lang=en|hu` links: the server sets the cookie and redirects to the same address without `lang`, keeping `next`, `session` and `step`. The app shell refreshes the cookie from the account's language on every load (`(app)/+layout.svelte` near lines 110 and 357), so existing Hungarian accounts get it without saving again. `<html lang>` is set with `transformPageChunk` in `src/hooks.server.ts`.
  - Scrolling: `PublicPage` is the page's own full-height scroll column; the body stays locked (`app.css` near line 454). Privacy's section index takes that column as its `scrollRoot` and measures it with K8's `ResizeObserver`. Do NOT port `.public-page`'s `container: main / inline-size` from `94-public.css`: K8 forbids `container-type` on a page root that holds fixed overlays (the phone sheet would land at the page's foot).
  - The serif file list (`tests/integration/serif-conventions.test.ts`) changes here and in P2-P4: the kit file gains the serif, `src/error.html` has its own `@font-face`, and login, about and the error page lose theirs.
- **Strings:** `public.language.en` "English", `public.language.hu` "Magyar" (each in its own language); `public.foot.about` "About" / "Rólunk"; `public.foot.privacy` "Privacy" / "Adatvédelem".
- **Tests:** unit tests for the cookie (English by default, Hungarian from the cookie, anything else English); e2e `[public]`; new: choose Magyar on the sign-in page, reload: still Hungarian.
- **Acceptance:** On the sign-in page press Magyar: the page turns Hungarian; reload: still Hungarian; in a fresh browser: English.
- **Depends on:** K8 and S2 (both change `(app)/+layout.svelte`; lane G).

### P2. Sign in
- **Goal:** the sign-in page in the family, every message in words, and back to where you were.
- **Owner decisions:** SPEC §2.13, "Sign in"; R21. **Mockup:** topic `signin` and its State switch.
- **Files:**
  - `src/routes/login/+page.svelte` on `PublicPage`: kit `field`s (16px on a phone), the eye as a 44px focusable `input-trailing` button (one piece, shared with `settings/_components/PasswordField.svelte`'s twin), `check`, Soft primary, every message a kit `notice` under the fields; the code and backup steps on `input--code` (a pasted "123 456" keeps all six digits: filter before `maxlength`); the throttle line counts down from `Retry-After` (`src/lib/client/api/http.ts`, `src/lib/client/api/auth.ts`); `ApiError.serverUnavailable` shows the restart line; "Forgot your password? Ask your admin.".
  - `src/routes/api/auth/login/+server.ts`: a code for a wrong email or password (near lines 109 and 164 it returns English text today), which the page turns into words.
  - `src/hooks.server.ts`: the gate's 303 to `/login` (near lines 380-466) adds `?next=` with the requested path (never for `/api/`). `next` is used only when `new URL(next, origin).origin` equals the site's own origin, checked on the server and again in the browser: a "starts with one /" rule is not enough (`/\evil.com` and `/\t/evil.com` resolve to evil.com). The signed-out bar's "Sign in again" (`window.location.assign("/login?session=expired")`, `(app)/+layout.svelte` near lines 534-537) adds `next` too.
- **Delete:** the hand-made card and its classes, the old eye toggle.
- **Strings:** reword the existing `login.welcomeBack` to "Welcome back." / "Üdv újra!"; `login.wrongCredentials` "Wrong email or password." / "Hibás e-mail-cím vagy jelszó."; `login.waitSeconds` "Too many tries. Wait {seconds} seconds, then try again." / "Túl sok próbálkozás. Várj {seconds} másodpercet, aztán próbáld újra."; `login.restarting` "AlfyAI is restarting. Try again in a minute." / "Az AlfyAI újraindul. Próbáld újra egy perc múlva."; `login.forgot` "Forgot your password? Ask your admin." / "Elfelejtetted a jelszavad? Szólj az adminisztrátornak."; reword `sessionExpired.*`'s sign-in line to "Your session ended. Sign in again to pick up where you left off." / "Lejárt a bejelentkezésed. Jelentkezz be újra, és ott folytathatod, ahol abbahagytad."
- **Tests:** `src/routes/login/login-page.test.ts`, the two-step tests; e2e `[public]` (keep `#email`, `#password`, the `login-*` test ids and the labels they use; the serif h1 pin in `auth.spec.ts` stays). New: a signed-out deep link returns there after sign-in, and so does "Sign in again"; `?next=https://example.org`, `?next=//x`, `?next=/\evil.com` and `?next=/\t/evil.com` are ignored; the 429 line counts down; a pasted spaced code works.
- **Acceptance:** Sign out, open a chat's address: sign in brings you back to that chat. Type a wrong password: "Wrong email or password." under the fields.
- **Depends on:** P1, S5 (it shares the eye button with `PasswordField`).

### P3. Errors
- **Goal:** errors inside the app keep the shell and the sidebar's state, say what happened in words, and an unknown chat or project says so.
- **Owner decisions:** SPEC §2.13, "Errors". **Mockup:** topic `errors` (its Sidebar switch shows both states).
- **Files:**
  - New `src/routes/(app)/+error.svelte`: the kit's `empty--page` in the main column; the sidebar is not touched (open stays open, closed stays closed); no composer. New `src/routes/(app)/[...rest]/+page.server.ts` that throws `error(404)` (not for `/api/`): SvelteKit draws an address that matches no route with the root layout and the root error page only, so without it a mistyped address never reaches the app's error page. `src/routes/+error.svelte`: the public family's frame, for signed-out and public pages. No status code on screen (it may stay in `<title>` and the log).
  - `src/routes/(app)/chat/[conversationId]/+page.ts` (near lines 95-99) and `src/routes/(app)/projects/[projectId]/+page.server.ts` (near line 36): an unknown chat or project is a 404 with its own words instead of a redirect Home.
  - New `src/error.html`: one self-contained page in the family (inline styles, the mark, "Something went wrong", Reload), English or Hungarian by the browser's language (it has no server).
- **Strings:** reword `errorPage.*` (`i18n/common.ts`): "This page doesn't exist" / "Ez az oldal nem létezik"; "It may have moved, or the address has a typo." / "Lehet, hogy áthelyezték, vagy elírás van a címben."; "Something went wrong" / "Hiba történt"; "Reload the page. If it keeps happening, tell your admin." / "Töltsd újra az oldalt. Ha továbbra is előfordul, szólj az adminnak." (the same words as the static fallback); new "This chat doesn't exist" / "Ez a beszélgetés nem létezik", "This project doesn't exist" / "Ez a projekt nem létezik", "It may have been deleted." / "Lehet, hogy törölték.", "Reload" / "Újratöltés"; "Go home" exists.
- **Tests:** unit tests for both error pages; `project-page.spec.ts` (near line 655 it asserts the redirect this slice removes); new e2e `errors.spec.ts`: a wrong address signed in keeps the sidebar closed, and keeps it open; an unknown chat shows its words; a signed-out wrong address still goes to sign-in.
- **Acceptance:** With the sidebar closed, open a wrong address: the error shows and the sidebar stays closed. Open the sidebar and try again: it stays open.
- **Depends on:** P1, S1, S3 (both change `projects/[projectId]/+page.server.ts`).

### P4. About and Privacy
- **Goal:** About and Privacy in the family; Privacy with the section index and the revised, much longer policy.
- **Owner decisions:** SPEC §2.13, "About" and "Privacy"; R22. **Mockup:** topics `about` and `privacy`.
- **Files:**
  - `src/routes/about/+page.svelte` on `PublicPage`: its words move into a new `about.*` group in `src/lib/i18n/` (English and Hungarian, under the parity test); the example chat drawn with the kit's chat pieces in a figure named "Example conversation" for screen readers; a Soft primary "Open AlfyAI".
  - `src/routes/privacy/+page.svelte` and `src/lib/components/legal/PrivacyPolicy.svelte` on `PublicPage`: the section index in scroll mode (K8) with an anchor per section; "• " lines drawn as real lists; a serif title (update the file list in `tests/integration/serif-conventions.test.ts`).
  - `src/lib/i18n/legal.ts`: the revised policy from `docs/design/ui-refresh-2026-12/privacy-policy-draft.md` and `privacy-policy-draft.hu.md` (the owner's facts are filled; the legal tests reject the word "placeholder", and none is left), after H1-H6, in English and Hungarian; `PRIVACY_POLICY_SECTIONS` follows its sections; "Last updated" is the day it ships.
- **Keep:** both paths public and exact (`src/hooks.server.ts` near lines 55-77; ADR 0044 §5); the Google user data section's Limited Use words.
- **Tests:** `src/routes/privacy/page-privacy.test.ts`, `src/lib/components/legal/PrivacyPolicy.test.ts`, `src/lib/i18n/legal.test.ts` (parity), `src/routes/(app)/settings/page-privacy-policy.test.ts`, the public-path cases of the hooks test; new e2e: Privacy's index jumps to a section; About in Hungarian.
- **Acceptance:** Open /privacy: the index lists every section and a click jumps there; on a phone the current-section button opens the sheet. Open /about?lang=hu: Hungarian.
- **Depends on:** P1, K8, and the owner's approval of the policy text (R22).

### H1. Less to cloud models: no email, helpers at home
- **Goal:** no model request carries the email address; helper jobs never leave AlfyAI's own models.
- **Owner decisions:** SPEC §2.14, "Less goes to cloud models". **Mockup:** none (no screen changes).
- **Files:** `src/lib/server/services/normal-chat-context.ts` (near lines 345-372: drop the email, keep the display name; read `chat-turn/AGENTS.md` first, ruling 79, and update the prompt snapshot tests); the helper-model settings in `src/lib/server/env.ts` (near lines 705, 718-719, 799-805) and `config-store.ts`: titles, summaries, memory and picture and video descriptions accept only a local provider, refusing a cloud one with a plain admin message; `src/lib/server/services/vision/describe.ts` (a cloud model that saw a picture writes no stored description; AlfyAI's own model writes it).
- **Tests:** the system-prompt tests (no email anywhere in any request), `english-request-purity.test.ts`, the helper-model config tests, `vision/describe` tests.
- **Acceptance:** Ask a cloud model "what is my email?": it does not know. In Admin, pointing the title model at a cloud provider is refused with a plain reason.
- **Depends on:** nothing in this package; lane H.

### H2. Providers that keep no data
- **Goal:** memory and connected-account data reach a cloud model only when its provider keeps no data.
- **Owner decisions:** SPEC §2.14; R23. **Mockup:** the model guide (`mockups/chat/` topic `model-guide`) gains one line per provider.
- **Files:** the rule is checked for every attempt of a turn, fallbacks included (`normal-chat-model/failover.ts`): memory and tool results are prepared once per turn, so a fallback from a marked provider to an unmarked one must drop them. `src/lib/server/db/schema.ts` (providers, near lines 1617-1648): an additive boolean "keeps no data", default false, with a Drizzle migration; the admin's provider form (`settings/_components/ProviderForm.svelte`) gets the switch with one line of help; `chat-turn/context-selection.ts` (near lines 407-453: memory recall only for such providers or a local one), the connection tools and `chat-turn/proactive-connector-context.ts` (connected data likewise), `connections/locality.ts` (Google user data never to a provider without it: Limited Use); `chat/ModelSelectionGuideModal.svelte` shows "Gets your memory and connected accounts" or "Doesn't get your memory or connected accounts"; the chat says it once when a turn ran without them.
- **Strings:** `models.keepsNoData` "Keeps no data" / "Nem tárol adatot"; `.keepsNoDataHelp` "Its terms say it neither trains on nor keeps what it receives." / "A feltételei szerint nem tanít rajta, és nem őrzi meg, amit kap."; `chat.modelGuide.personalYes` "Gets your memory and connected accounts" / "Hozzáfér a memóriádhoz és a fiókjaidhoz"; `.personalNo` "Doesn't get your memory or connected accounts" / "Nem fér hozzá a memóriádhoz és a fiókjaidhoz".
- **Tests:** context-selection tests (memory present only for local or marked providers), connection-tool tests, locality tests (Google data refused), the provider form tests, the migration check; e2e `settings-admin-system.spec.ts`, the model guide spec.
- **Acceptance:** With a cloud provider not marked, ask "what do you remember about me?": it answers without memory and the guide says why; mark the provider and ask again: memory is there.
- **Depends on:** H1, S13 (the model guide).

### H3. Private processing on by default
- **Goal:** connected data is handled by AlfyAI's own model unless the person turns it off, and the setting says where it runs.
- **Owner decisions:** SPEC §2.14. **Mockup:** none; the Connections settings row's words change.
- **Files:** `schema.ts` (near lines 87-99: the default becomes on, and a migration turns it on for existing accounts: it only adds privacy), `connections/locality.ts` (also near lines 41-58: the one-time warning skips a person whose connected data stays with AlfyAI's own model), `src/lib/i18n/connections.ts` (near lines 658-662 and 876-881: "Keep connected data on AlfyAI's own model" / "A csatolt adatokat az AlfyAI saját modellje kezelje", and its help line saying it runs on AlfyAI's server).
- **Tests:** locality tests, the settings tests; e2e `settings-connections.spec.ts`.
- **Acceptance:** A new account's Connections settings show the switch on; a connected-calendar question on a cloud model is answered through AlfyAI's own model.
- **Depends on:** H2, S4.

### H4. Disconnecting revokes access
- **Goal:** disconnecting an account revokes AlfyAI's access at the provider where the provider allows it, and says where to remove it where it does not.
- **Owner decisions:** SPEC §2.14 (the owner's own ask).
- **Files:** `src/routes/api/connections/[id]/+server.ts` (near lines 291-305) and `connections/store.ts` (near lines 499-505): before deleting the stored tokens, call the provider's revoke where one exists: Google (`https://oauth2.googleapis.com/revoke`); a Nextcloud app password AlfyAI created; the "AlfyAI" Immich API key AlfyAI created (`providers/immich.ts` near lines 236-260 and 429); a GitHub token the person pasted (`providers/github.ts` near lines 1-5) through GitHub's `POST /credentials/revoke` on github.com only (GitHub emails the token's owner; a custom GitHub server, near lines 81-95, is not reached, so the confirm says where to delete it). A failed revoke still deletes our copy and says so. Microsoft and Apple have no per-app revoke: the disconnect confirm says so and links to where the person removes AlfyAI's access (the Microsoft account's app permissions page; Apple ID's app-specific passwords). Check each provider's current docs (say which you read).
- **Strings:** `connections.disconnect.revoked` "Disconnected. {provider} no longer lets AlfyAI in." / "Leválasztva. A(z) {provider} már nem engedi be az AlfyAI-t."; `.revokeFailed` "Disconnected here, but {provider} didn't confirm. You can remove AlfyAI's access there too." / "Itt leválasztva, de a(z) {provider} nem erősítette meg. Ott is eltávolíthatod az AlfyAI hozzáférését."; `.removeThere` "To remove AlfyAI's access completely, open your {provider} account's app permissions." / "Az AlfyAI hozzáférésének teljes eltávolításához nyisd meg a(z) {provider} fiókod alkalmazásengedélyeit."
- **Tests:** the connection route tests with the provider calls stubbed (revoke called once; a failure still deletes); e2e `settings-connections.spec.ts`.
- **Acceptance:** Disconnect Google: the toast says Google no longer lets AlfyAI in, and Google's own "Third-party access" page no longer lists AlfyAI.
- **Depends on:** H3.

### H5. OwnTracks: only your own devices
- **Goal:** a person can see and bind only the OwnTracks devices the admin assigned to them, and a device binds to one account only.
- **Owner decisions:** SPEC §2.14; R23.
- **Files:** `src/lib/server/services/connections/providers/owntracks.ts` (near lines 139-236: the listing filters to the person's assigned OwnTracks user; binding refuses a device bound to another account); a nullable OwnTracks user per account (`schema.ts`, a migration) set in Admin › Users › the person's sheet (`users/UserDetailPanel.svelte`, S9); `src/routes/api/connections/[id]/owntracks-home/+server.ts`.
- **Strings:** `admin.users.owntracksUser` "OwnTracks user" / "OwnTracks-felhasználó"; `connections.owntracks.noneAssigned` "No device is assigned to you yet. Ask your admin." / "Még nincs hozzád rendelt eszköz. Szólj az adminnak."
- **Tests:** `owntracks.test.ts` (another person's device is neither listed nor bindable), the owntracks-home route test, the admin users tests.
- **Acceptance:** As a member with no OwnTracks user assigned, connect OwnTracks: no device is listed and the line says to ask the admin.
- **Depends on:** H4, S9.

### H6. What is deleted is gone, and the words are true
- **Goal:** the tidy-ups the privacy draft found, each small.
- **Owner decisions:** SPEC §2.14, "What is deleted is gone" and the last two bullets.
- **Files:** `src/hooks.server.ts` (near lines 157-185) and `src/hooks.client.ts` (near lines 21-43), `src/lib/sentry-config.ts`: the account id only, no replays; `analytics.ts` (near lines 2784-2800 and 2867-2928): incognito rows carry no title; `cleanup/conversation-cleanup.ts`, Clear workspace's own path (`account-lifecycle/index.ts` near lines 165-216) and the usage tables (`schema.ts` near lines 1909-1990): deleting a chat, either way, clears its title there; `connections/pending-writes.ts` (near lines 77, 155-165): expired proposals are swept; `memory-profile/curation-runner.ts` (near lines 564-568): a removed memory keeps no text; `account-lifecycle/index.ts` (near lines 108-147): Clear memory also removes the earlier system's reports; `src/lib/i18n/settings.ts` (near lines 889-905): the Delete account dialog's words; `account-data-archive/index.ts`: pictures, videos and the connections list (no secrets) join "Download my data".
- **Strings:** the Delete account dialog's line without "Historical analytics remain", in both languages; the archive's README lines for pictures and connections.
- **Tests:** each touched module's tests; the account-lifecycle and archive tests; `english-request-purity.test.ts` is unaffected.
- **Acceptance:** Delete a chat, then look at Admin › Analytics: its title is gone. Download everything: your pictures are in it.
- **Depends on:** H5, S5 (the Delete account dialog).

### S22. Home
- **Goal:** Home in 3.0: the greeting band, the composer with the Incognito chip, the project cards redesigned with the kit, what is running, the admin strip; no recent-chats row.
- **Owner decisions:** SPEC §2.15. **Mockup:** the composer page's `places` topic (Home as the composer's context) and kit README 7.5 (`home-stage`); the cards and the Incognito chip follow the kit's card and chip pieces. The Home page itself: `mockups/home/` (topics `home`, `cards`, `map`; kit README 7.5a: `stage--incognito`, `week`, `project-card`, `running-line`).
- **Files:**
  - `home/HomeSurface.svelte` (Home mode only; the project page's mode is S3's): remove the Home branch of `home/HomeRecent.svelte` and the "All conversations ›" link (`home-all-conversations`), keeping the running line, now placed under the composer; keep the weekly record (`home/HomeWeeklyBars.svelte`: twelve bars, the hover titles, the count line with a real singular, `chat.ts` near line 1251); `home/HomeProjects.svelte` on kit card pieces (two lines that never overflow on a phone); the tool-health strip (`DegradedCapabilitiesBanner.svelte`) as a kit notice, last.
  - Incognito: the composer's chip row gets the Incognito chip on Home and in a new chat before the first message (it arms and disarms; the composer page draws the armed chip); remove the desktop mask button (`HomeSurface.svelte` near lines 1297-1332); keep `home.incognito`'s spotlight marker by moving it onto the chip, and keep the phone header's mask (`layout/Header.svelte` near lines 231-243, S2).
  - Phone: the header's middle shows the mark on Home (only a chat shows the title block, S2); re-derive Home's half-header nudge (near lines 1870-1875) from the 60px header.
- **Delete:** the Home branch of `HomeRecent.svelte` (the project page's list is S3's), `home.allConversations` and the keys only the row used; the dead `home.memoryReview.*` keys with their pin in `home-sources-removal.test.ts` (near lines 210-211).
- **Strings:** `chat.homeWeekCount` with a singular, "{count} message this week" / "{count} üzenet a héten" (Hungarian needs no plural form); `chat.incognitoChip` "Incognito" / "Inkognitó"; the guide's `guide.entry.home.line` "What's running, your projects and your week." / "Ami most fut, a projektjeid és a heted."
- **Guide:** entry `home` (the line above; its drawing drops the recent list and "All conversations": `guide/drawings/drawings.test.ts` near lines 183-191 pins `home.projectsHeading`, `home.allConversations`, `home.runningNow`); entry `incognito` (Show me now rings the chip).
- **Tests:** `home/HomeSurface.test.ts`, `HomeProjects.test.ts`, `HomeRecent.test.ts`, `greeting.test.ts`, `landing-incognito.test.ts`, `layout/Header.test.ts`; e2e `home-compact.spec.ts` (it pins the recent rows, their hover and rename or delete following: rewrite those for the removed row, keep the rest), `home-projects.spec.ts`, `incognito-indicator.spec.ts` (near line 621 it uses the account menu S2 removes), `[guide]`, `branding.spec.ts` (the mark on `/`). These specs also key on `.home-band`, `.home-greeting-full`, `.home-column`, `.chat-stage`, `.stage--incognito`, `.message-composer`: keep those classes or change the specs in this slice.
- **Acceptance:** Open Home: the greeting and the week's bars, the composer with an Incognito chip, your projects as cards, nothing below but what is running. Turn Incognito on: the chip turns accent and the field turns dashed. On a phone the cards scroll sideways and every line fits.
- **Depends on:** S2, S3, S15, S16.

### Z1. The rules, and the check
- **Goal:** SPEC §5 becomes AGENTS.md law, and a check keeps feature components from restyling kit pieces (the app's version of `mockups/kit/tools/check-pages.mjs`).
- **Words (AGENTS.md files):**
  - `src/lib/components/AGENTS.md`, "Visual System And Layout Guardrails": the eight rules of SPEC §5 (one source per piece with the map of section 1 of this plan; Soft controls; section index, not tab switchers; no browser dialogs; notices and toasts; charts; motion; edge cases). Update its component hierarchy (new `ui/Menu`, `SectionIndex`, `SectionLayout`, `Notice`, `NoticeLayer`, `SegmentedControl`, `ConfirmHost`; `PageSwitcher` gone) and its page-to-component usage (Settings, `/admin`, Knowledge).
  - Root `AGENTS.md` Core Rules: one line pointing to it.
  - Also `src/routes/(app)/AGENTS.md` (Settings, Administration, Knowledge, notices), `src/lib/components/chat/AGENTS.md` ("Show Me In The Composer": Thinking), `src/lib/components/guide/AGENTS.md` (the Connections opener is gone), `src/lib/components/drawings/AGENTS.md` (`DrawnIndex`), `tests/AGENTS.md` (the helpers `openAdministration` and `openKnowledgeSection`, the `ui-kit.spec.ts` spec).
- **The check:** `tests/integration/ui-kit-conventions.test.ts`, with `// @always-run:` like `tests/integration/serif-conventions.test.ts` so the agent gates always run it. It reads every `.svelte` `<style>` block and `.css` file outside `src/lib/styles/kit/` and `src/app.css` with `postcss` (a devDependency), and fails on:
  1. A rule whose subject carries a kit class (`btn-*`, `input`, `textarea`, `select`, `seg*`, `switch`, `chip`, `menu*`, `popover*`, `dialog*`, `toast*`, `notice*`, `list-*`, `section-index*`, `stat*`, `meter*`, `legend*`, `chart*`, `data-table*`, `tooltip*`, `field*`, `card`, `tile*`, `toolbar*`, `table*`, `tab-strip*`, `inline-edit`, `empty*`, `skeleton*`) and sets anything but placement; or a bare element inside a kit piece. Placement means margin, grid, order, `align-self`, `justify-self`, `place-self`, flex sizing, position and offsets, `z-index`, `visibility`, `display: none`, and the documented parameters `--dialog-w --section-body-w --section-index-w --control-w --popover-w --layer-top --row-h --w --h --size --gap --col --lines --panel-w --notice-w --icon-size --tone`. Copy the property lists from `mockups/kit/tools/check-pages.mjs` rather than retyping them.
  2. A kit class defined outside the kit.
  3. A browser dialog call, matched as in X1: `window.alert|confirm|prompt(`, and a bare call only where no local function of that name shadows it.
  4. A literal hex colour, or a `z-index` of 50 or more, outside the tokens.
- **Baseline:** `tests/integration/ui-kit-baseline.json`, the way `.fallow/baseline.json` works: known findings by file, selector and kind. A new finding fails, and so does a baseline entry that no longer exists, so it only shrinks. It is made again only with a recorded reason. A markup pass (a page class beside a kit class that restyles it) is a second step once the first is quiet.
- **Tests:** the check's own self-tests (a sample file that must fail). Hook: `npm test` runs it; no `scripts/gates.mjs` change is needed.
- **Acceptance:** a new local `.btn-primary { padding: 3px }` in a component fails `npm test`.
- **Depends on:** all.

### Z2. Sweep and release gate
- **Goal:** retire what is left, shrink the baseline, run the release gate.
- **Do:**
  - Check that `ui/PageSwitcher.svelte` (S10) and `drawings/DrawnSwitcher.svelte` (K8) are gone.
  - Convert the remaining menus to `ui/Menu.svelte` (`grep -rln 'role="menu"' src`).
  - Check that no layer literal of 50 or more is left (K1 converted them: `grep -rnE "z-\[[0-9]+\]|z-index:\s*[0-9]{2,}" src`).
  - Remove uppercase labels (`grep -rn "text-transform: uppercase" src`).
  - Restyle every surface no slice redesigns through the kit, keeping its layout and flow (SPEC §1.8): Administration's System pages (General, Models & providers, AI tasks, Integrations & keys, Limits, Skills, Advanced, Diagnostics), the Models & providers editor, the Campaign editor, and any other. Hover-only details (`grep -rn "group-hover:opacity-100" src`) stay: restyle them with the kit's pieces and tokens, never remove them.
  - Check that `ChangeBar`, `RefusalNotice`, `CommentThread`, `CommentCard` and the comment Alfy are gone, and that no string says Keep (B2, B3).
  - Remove the local button, chip and field styles the baseline lists, starting with the biggest; delete dead i18n keys (`scripts/validate-i18n.ts`).
  - Run `scripts/gates.sh release <out-dir> --port <base>`. Walk the mockup pages once more at 1440 and 390, light and dark, English and Hungarian, and list what differs.
- **Acceptance:** the release gate is green; the baseline is smaller than at Z1 and each remaining entry has a reason; the owner can click every Acceptance line above.
- **Depends on:** Z1.

#### Round 3 verification of Z2

The selected-version Restore button survived the first sweep because it had a feature-specific class. Inspect the rendered markup and local styles of every production Svelte surface, including nested views, dialogs, mobile actions and controls created by editors. Check differently named controls, bare HTML elements, ARIA controls, utility classes and local classes added to kit elements. Use kit components or shared kit styles for each ordinary control. Keep the geometry of editable Board content, and explain each specialized control the source guard permits.

Record the inventory, replacements and exceptions in [the Round 3 kit audit](ROUND-3-KIT-AUDIT.md). Run the permanent source guard, browser checks, visual battery, full release gate and eight-cell mockup walk on the integrated result.

## 4. Risks and owner calls

Where today's code differs from what the mockups assume, and what the owner decided. **Every owner call is decided.** On 2026-12-02 the owner took every recommendation ("Yes, all of them"): R4, R5, R6, R11 and R13 below, and the Document editor (SPEC §2.11). Build what each entry says. Ask the owner only about something new that neither SPEC nor this plan settles: one question per message, with your recommendation first.

- **R1. Thinking's default (S16): no change needed.** It is already on (`selectedReasoningDepth` starts at `"thorough"`, ADR-0061). The browser keeps a person's own choice, so someone who switched it off stays off. Only the control moves, and `composer.thinking` needs an opener for Show me.
- **R2. How the chosen period persists (S7): decided.** An in-memory store that starts on "This month" and survives Settings ↔ Your activity trips for the visit, not a reload (SPEC §2.7 and §4: "stays when you go back to Settings").
- **R3. Model guide data (S13).**
   - The mockup shows typed phrases ("about 30 words a second", "about $0.04 a reply"). The app stores numbers (tokens per second, dollars per million tokens, a no-cost flag), and today's guide prints "tokens", which SPEC bans.
   - The owner decided that speed and cost stay "typed in by the admin, as today": the admin keeps typing the numbers they type today. **The plan's reading** of that: derive the words from those numbers with two documented constants (0.75 words per token; a typical reply of 1,000 tokens in and 600 out) and the speed thresholds in S13, with no schema change. The mockup's demo data calls them typed phrases; the owner's "as today" wins over it. If the owner reads it differently, only `chat/model-facts.ts` changes.
   - A provider has one link today (`privacyPolicyUrl`, entered in `settings/_components/ProviderForm.svelte`, `admin.providerPrivacyPolicy`); the owner points it at the provider's privacy or data-retention page, and nothing else is added.
- **R4. Room used needs new data (S14): decided.** No per-part breakdown exists: an additive nullable column and a Drizzle migration. "Start a new chat that carries a summary" is a new route. The owner's answer: the summary lands as the new chat's unsent draft, so the person reads and edits what is carried.
- **R5. Undo for deletes (X1, S3, S6, S9): decided.**
   - The server hard-deletes projects (`deleteProject` also retires the project's memory), skills and people; nothing can be restored.
   - The owner's answer: Undo is a delay. The call is sent after 8 seconds or when you leave the page; there is no soft-delete. The cost is accepted: for 8 seconds a "deleted" person can still sign in.
   - The mockup pages disagree about skills (the chat page's dialog says "cannot be undone", the skills page gives an Undo toast): the plan follows the skills page.
- **R6. Built-in helpers' switch (S6): decided.** There is no per-person on or off for system skills (`SystemSkillSummary.enabled` is global). The owner's answer: list them with "Make my version" only, with no switch.
- **R7. Offline send and "Keep what's there" (S17): decided.** The owner approved the chat's errors topic, where an offline message waits and sends by itself when the connection returns. It is new behaviour, not a restyle, and it must never double-send, so its scope is the rule: only a message that never reached the server; sent once on `online`; never a reply an update cut (that stays "asked about, never sent again by itself", `chat/AGENTS.md`).
- **R8. Notice placement (X2).** All three system notices are viewport-fixed outside `<main>` at `z-[140]` while toasts are `z-[10100]`, and the signed-out row sits above the whole shell. They move into a layer inside `<main>`. Check that nothing else in `<main>` is `position: fixed` and relies on the old stacking.
- **R9. Addresses (S4, S6, S7, S8).** The mockup's own: `/settings#account…`, `/settings/skills`, `/admin#general`. `/settings/activity` is this plan's choice for the full Your activity view. Every old link keeps working (S4 lists them); the OAuth callbacks must not change.
- **R10. One long Settings page (S4).** All sections mount at once (Connections loads, the analytics summary). Load on idle and measure; fall back to an `IntersectionObserver` on the section.
- **R11. Welcome deck order (S21): decided.** "The setup step comes first" is data: the template already has it first (`sortOrder: 1`), but the published campaign decides. The owner's answer: they reorder the published welcome once in the Campaigns editor; `CampaignModal` does not force an order.
- **R12. Search (S20).** "Best first" needs a cross-kind order the server does not give; recommended a client-side rule (match type, then recency). "Upload a file" cannot open the file picker after a navigation, so it opens Documents with Upload focused.
- **R13. Phone breakpoints (K1): decided.** Today `app.css` uses 767px for its 48px touch rule, while `utils/viewport.svelte.ts` says phone is below 640px. The kit uses one phone rule (639px) and 44px. The owner's answer: 44px everywhere, under `(pointer: coarse)` too (the kit's one rule); tablets between 640 and 767px do not get 48px.
- **R14. Words: decided.** "Tokens" is the unit on the usage screens only (Your activity, Admin › Analytics), where the owner approved "Tokens used"; everywhere else SPEC §1.6 holds (the model guide speaks in words a second and cost a reply). The Hungarian here is proposed; the owner checks it per surface.
- **R15. Open points from SPEC §6:** the Knowledge Base index is built as a rail (collapse it if it feels odd); project chat rows keep their small time until the owner says; zero-count search chips use the disabled look.
- **R16. Mapped by command, not by name.** The remaining ~24 menus, ~40 `z-index` sites, local button, chip and field styles, and the content of the admin panes (Models & providers, AI tasks, Integrations, Limits, Advanced, Diagnostics, Campaigns) are found with the greps in Z2 and restyled through the kit; they are not listed screen by screen. No area of the SPEC is left unmapped. The owner confirmed on 2026-12-02 that the admin pages, the Models & providers editor and the Campaign editor are not redesigned but are restyled with the kit like every other surface, and that hover-only details stay, restyled (SPEC §1.8).
- **R17. The two note routes (D2): my call, inside the owner's "all of them".** The approved Notes have Edit and Delete, and no route exists for either: `deleteComment` exists in the service, with tests, and editing needs a new `updateComment`. Build `PATCH` and `DELETE /api/artifacts/[id]/comments/[commentId]` as SPEC §2.11 says; no table or column changes. If the owner says no new routes, a note gets today's Resolve instead (it folds the note away), and no Edit.
- **R18. The board shares the Document's review pieces (D2, D3, B1-B5).** `ReviewBar`, `RefusalNotice`, the `ChangeBar` pill, `CommentThread`, `CommentCard`, `CommentsSurface`, `CommentListHeader`, `CommentFoldedGroup`, `comment-list.css` and `comment-threads.ts` are the board's too (`canvas/CanvasReviewBar.svelte`, `CanvasReviewNotices.svelte`, `AlfyChangeLayer.svelte`, `CanvasComments.svelte`), and `runAlfyCommentReply` hands a board to `runCanvasAlfyReply`. Between D2 and B3 the board keeps them and how it behaves, restyled through the kit only, and `[canvas-review]` stays green with unchanged expectations. B1-B5 then move the board to the same flow (SPEC §2.12) and delete what no longer has a user.
- **R19. The board's selection hint (B1): decided by the owner.** An optional `selection: { artifactId, blockIds }` on the chat request, send and stream, and one English line in the chat turn's prompt. It is the multi-file send/stream contract of root `AGENTS.md`; read `chat-turn/AGENTS.md` (ruling 79) before touching the prompt.
- **R20. The board's undo steps survive a landing (B5): decided by the owner, a medium change.** The history becomes per-block steps, replayed after a landing without the steps on blocks Alfy touched (not `rebaseBoard`'s `pick`, which lets the reader win ties). B5 stands alone so History (B4) never waits on it: if it proves unsafe to land (steps lost or wrong after a merge), stop B5, record why in PROGRESS.md, and ask the owner; do not ship a half version.
- **R21. The public pages' server changes (P1-P3): decided by the owner.** The language cookie: a root `+layout.server.ts` that reads it (English by default), the `?lang=` links handled on the server, the app refreshing it from the account, `<html lang>` through `transformPageChunk`. `?next=`, accepted only when it resolves to this site's origin, and sign-in going there. A code for the sign-in error. The not-found state for an unknown chat or project, and the `(app)/[...rest]` catch-all for a mistyped address. A static `src/error.html`. No table or column changes.
- **R23. Privacy hardening (H1-H6): decided.** The owner asked for revocation on disconnect and less data to cloud providers, and told Claude to apply its recommendations without waiting; SPEC §2.14 lists them. Two schema changes, both additive with Drizzle migrations: a provider's "keeps no data" flag (H2) and a person's OwnTracks user (H5); H3 also flips one default and turns it on for existing accounts. Read `chat-turn/AGENTS.md` before H1 and H2 touch the prompt or context.
- **R22. The privacy policy's text (P4): ready, lands after H1-H6.** The revised policy is `docs/design/ui-refresh-2026-12/privacy-policy-draft.md` (English) and `privacy-policy-draft.hu.md` (Hungarian), describing 3.0 after H1-H6. The owner's facts are filled in (2 December), so the text is ready; it describes 3.0 after H1-H6, so it lands in `legal.ts` (English and Hungarian, parity test, `PRIVACY_POLICY_SECTIONS` following its sections) only after H1-H6 are merged, and after the owner has set the server's log retention to the 30 days it promises (an ops step). Build P4's layout first with today's text, and change the text last.

## Round 3 addition — R3-8 Picture and video History

- **Files.** Extend the lazy History preview registry in `artifacts/history/`, refresh `image/ImageVersionPreview.svelte`, and add a read-only preview in `artifacts/video/`. Connect the video card’s History action to the chat workspace.
- **Words and guide.** Reuse the shared History labels and provide English and Hungarian words for media-specific controls. Update the video Feature Guide and its drawing where pictured.
- **Checks.** Cover opening a saved picture or video moment, viewing the stored media, comparing an older moment and returning to the editor. Exercise the desktop rail and the phone sheet.
- **Acceptance.** Both media kinds use the Document History rail, toolbar and Restore flow. Selecting a video shows that moment’s clip. Comparing moments makes the two clips identifiable. Missing or unreadable media has an accessible state. The picture keeps its edit, attach and wipe controls.

## 5. Done when

The release gate is green; the baseline of the check is smaller than at Z1; no `alert`, `confirm` or `prompt` is left; every Acceptance line above has been clicked in light and dark, English and Hungarian, at 1440 and 390 px; the Feature Guide's Show me rings every control it did before; and the owner has walked the mockup pages and the app side by side.
