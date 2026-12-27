# Components — Hierarchy and Contracts

Parent: [AGENTS.md](../../../AGENTS.md) holds the rules that apply everywhere. This file maps the **component hierarchy, store dependencies, and page-to-component usage**, and holds the component boundary rules and the visual system.

## Component Hierarchy

```
layout/
  Sidebar.svelte                    ← navigation shell, profile, new-chat button
    ├── search/SearchModal.svelte   ← global Workspace Search (Ctrl+K)
    └── sidebar/ConversationList.svelte  ← list with drag/drop, project folders, the multi-select state
          ├── sidebar/ProjectItem.svelte      ← folder row (event emitter only)
          ├── sidebar/ConversationItem.svelte  ← conversation row (event emitter only)
          └── sidebar/SidebarSelectionBar.svelte  ← bar of an open selection: count, Select all, Pin, Move, Delete (event emitter only)
  Header.svelte                     ← phone header, sidebar toggle, chat options

chat/
  MessageInput.svelte               ← composer UI, attachments, local draft, onUploadReady callback
    ├── chat/ContextUsageRing.svelte     ← context usage % ring
    ├── chat/ComposerToolsMenu.svelte    ← model selector, personality style picker, attach action
    └── chat/FileAttachment.svelte       ← attachment chip (viewable prop, onView callback)
  MessageArea.svelte                ← message list scroll container (OWNS scroll)
    ├── chat/FileProductionCard.svelte  ← generated-file preview, retry/cancel, and download actions
    ├── chat/DocumentWorkspace.svelte   ← route-driven working-document pane using shared preview
    └── chat/MessageBubble.svelte       ← individual message (attachment open handoff)
          ├── chat/WriteConfirmCard.svelte    ← permission card for a connector write; a settled one folds into a ToolActivityRow
          ├── chat/AskQuestionCard.svelte     ← the card Alfy's question waits on ("Ask me first"), then its folded line; emits the answer, the page sends it
          ├── chat/MarkdownRenderer.svelte    ← markdown + Shiki highlighting
          ├── chat/CodeBlock.svelte           ← fenced code block
          ├── chat/ThinkingBlock.svelte       ← <thinking> content
          ├── chat/FileAttachment.svelte      ← inline attachment display
          └── chat/MessageEvidenceDetails.svelte  ← evidence summary panel
  ComposerToolbar.svelte           ← composer chip row
  ErrorMessage.svelte               ← inline thread and Memory errors
  LogoMark.svelte                   ← animated brand logo (used by MessageBubble)

ui/
  AvatarCircle.svelte               ← user avatar display
  ProfilePictureEditor.svelte       ← avatar upload/crop
  ConfirmDialog.svelte              ← confirmation modal; focuses Cancel on destructive confirmations and Confirm on ordinary ones, unless initialFocus is explicitly set
  ConfirmHost.svelte                ← mounts app-wide confirmations from the confirm store
  DialogShell.svelte                ← shared dialog and sheet shell
  Menu.svelte                       ← shared menu, popover and sheet behavior
  SectionLayout.svelte              ← index rail and body column
  SectionIndex.svelte               ← scroll and switch navigation, with a sheet in narrow columns
  SegmentedControl.svelte           ← compact in-place choices
  Notice.svelte                     ← shared notice content and actions
  NoticeLayer.svelte                ← app-column notice stack
  FileTypeIcon.svelte               ← file type icon display
  TypewriterText.svelte             ← animated text display
```

## Store Dependencies by Component

| Component | Store | Imports Used |
|-----------|-------|-------------|
| `Sidebar.svelte` | `ui` | `sidebarOpen`, `sidebarCollapsed`, `currentConversationId` |
| `Sidebar.svelte` | `avatar` | `avatarState` |
| `Sidebar.svelte` | `spotlight` | `spotlightRequest`, `pendingSpotlight`: a subscription made at init (not an `$effect`) that opens the drawer below desktop, or expands a collapsed rail for Projects, when the guide's Show me asks for Search or Projects; the search pill and the Projects header carry the markers (`src/lib/components/guide/AGENTS.md`, "Show me") |
| `Sidebar.svelte` | `viewport` (`utils/viewport.svelte.ts`) | `viewportStore.tier` (drawer or desktop sidebar); `initViewportTracking()` on mount, since a page without a composer would never start it |
| `AvatarCircle.svelte` | props | `src` prop passed from parent; no store dependency |
| `Header.svelte` | `ui` | `sidebarOpen`, `currentConversationId`, `landingIncognitoArmVisible`, `landingIncognitoArmed` |
| `ConversationList.svelte` | `conversations` | `conversations`, CRUD actions |
| `ConversationList.svelte` | `projects` | `projects`, CRUD actions |
| `ConversationList.svelte` | `ui` | `currentConversationId`, `sidebarOpen` |
| `SidebarSelectionBar.svelte` | props | no store; the list passes the count, the pin action and the projects, and acts on the events |
| `MessageInput.svelte` | `ui` | `currentConversationId` (draft clear on switch), `onUploadReady` callback |
| `MessageBubble.svelte` | `theme` | `isDark` (markdown dark mode), attachment open handoff to the route-owned workspace |
| `MessageInput.svelte` | `settings` | `selectedModel`, `setSelectedModel` |
| `ComposerToolsMenu.svelte` | props | model guide callback, personality-profile props, attach callback |
| `SearchModal.svelte` | `workspace-search` API | server-backed workspace results through `client/api/workspace-search.ts` |
| `SearchModal.svelte` | `ui` | `currentConversationId`, `sidebarOpen` |

## Page-to-Component Usage

### Landing (`src/routes/(app)/+page.svelte`)
- `chat/MessageInput.svelte` — composer for first message

### Chat (`src/routes/(app)/chat/[conversationId]/+page.svelte`)
- `chat/MessageArea.svelte` — message list
- `document-workspace/DocumentWorkspace.svelte` — route-driven working-document workspace shell
- `chat/MessageInput.svelte` — composer with queued follow-up and file drop target
- `chat/ComposerToolbar.svelte` and `chat/ModelSelectionGuideModal.svelte` — chip row and provider-grouped model guide
- `chat/ContextUsageRing.svelte` — context indicator
- Route-local `_components/` — `ChatComposerPanel`, `ChatMessagePane` (page scaffolding)

### Knowledge (`src/routes/(app)/knowledge/+page.svelte`)
- `ui/SectionLayout.svelte` and `ui/SectionIndex.svelte` in switch mode — Documents and Memory, with hash navigation and the narrow-column sheet
- `ui/ConfirmDialog.svelte` — delete confirmations
- Route-local `_components/` — `DocumentsList`, `KnowledgeWorkspaceCoordinator`, `KnowledgeMemoryView` with its two layouts (`MemorySubjectIndex`, `MemoryList`) and their `Memory*` parts

### Settings (`src/routes/(app)/settings/+page.svelte`)
- `ui/SectionLayout.svelte` and `ui/SectionIndex.svelte` in scroll mode — one settings body, with an Administration link for admins
- `ui/ProfilePictureEditor.svelte` — avatar management
- `ui/ConfirmDialog.svelte` — account deletion
- Route-local `_components/` — `SettingsProfileTab`, `SettingsPersonalAnalytics` (Your activity), and account modals

### Administration (`src/routes/(app)/admin/+page.svelte`)
- `ui/SectionLayout.svelte` and `ui/SectionIndex.svelte` in switch mode — admin panes selected by hash
- Route-local `settings/_components/system/memory-health/` — the Memory page: overview, account list and account dialog
- `analytics/` — shared data pieces for system analytics

### Guide (`src/routes/(app)/guide/+page.svelte`)
- `guide/GuidePage.svelte` — the subtitle, the section chips, the six bands and the shortcuts box; the route draws only the frame and the serif title
- `guide/GuideSection.svelte`, `guide/GuideRow.svelte` — a band (name, intro, drawing, rows; it holds which spot is lit) and a row (name, NEW, line, Try it or Show me)
- `guide/drawings/SectionDrawing.svelte` — the section's drawing, built from the kit in `drawings/`
- `guide/GuideShortcuts.svelte` — the keys and the slash commands, read from `composer-commands.ts`

### Shell (`src/routes/(app)/+layout.svelte`)
- `layout/Sidebar.svelte` — navigation
- `layout/Header.svelte` — mobile header
- `ui/NoticeLayer.svelte`, `ui/ConfirmHost.svelte` and `ui/Toast.svelte` — shared mounts for notices, confirmations and toasts

## Key Component Boundaries (not in parent)

- `ConversationList.svelte` owns drag/drop state — `ConversationItem` and `ProjectItem` are **event emitters**, not persistence actors
- `ConversationList.svelte` owns the multi-select state (the selected ids, the range anchor, the busy flag, the delete dialog) and makes the bulk calls through the conversations store; `ConversationItem` and `SidebarSelectionBar` are event emitters too. The selection rules (the order of the rows on screen, toggle, range, prune, whether the pin button pins or unpins) are the pure functions in `sidebar/sidebar-selection.ts`: a new rule goes there, with a test, not into a component. While a bulk call runs the list ignores row picks, Esc and the bar's buttons itself (a disabled button's handler still fires in jsdom) and does not prune the selection: Move and Pin show their result before the server answers, so a chat they hide in a collapsed folder or section must still be selected if its answer is a failure. When a selection ends while the keyboard has the bar, the list moves the focus to a row (the anchor row while it is shown, else the first row shown), because the bar takes the focus with it. The bar says so through `holdsKeyboardFocus()`: one of its buttons is focused and `:focus-visible` matches (`src/lib/utils/focus-visible.ts`), asked when the person acts and not when the call ends, since a browser drops the focus of a button that is disabled and the bar's buttons are disabled while a bulk call runs. After a mouse press nothing moves: a mouse leaves the button focused without `:focus-visible`, and focusing a row scrolls the list to it (a 40-chat list scrolled to its bottom jumped to the top when the last two were deleted). Only a focus that fell to `<body>` is taken: one the person moved elsewhere meanwhile (the composer, during a slow call) is left alone. The row menu's "Select" follows the same rule. jsdom decides `:focus-visible` from its own idea of the last event, so unit tests set the answer and `tests/e2e/sidebar-multi-select.spec.ts` pins the real one.
- The sidebar menus use `ui/Menu.svelte` and the global menu styles in `src/lib/styles/kit/40-menus.css`. The open Move menu consumes Escape before the list can end selection. The bar is one Tab stop, as a toolbar is: its buttons carry a roving `tabindex` (the one that last had the focus, or the first that is on, holds it) and Left, Right, Home and End move between the enabled ones. That key handling is in the bar's window capture handler, because a `keydown` on the `role="toolbar"` div fails the build's accessibility check. The bar does not announce its count: `ConversationList` keeps a polite live region (`selection-live-region`, visually hidden, empty without a selection) in the page whether or not a selection is open, since a live region created together with its text is missed by most screen readers.
- A chat whose question waits ("Ask me first") carries `waitingForAnswer` (`ConversationListItem`, set in `listConversations`); `ConversationItem.svelte` draws `MessageCircleQuestionMark` in the fork and incognito marks' slot: the icon only, `role="img"` with the `aria-label` `sidebar.waitingForAnswer`, no `title`, nothing on the collapsed sidebar rail. The open chat sets the flag locally (`updateConversationWaitingForAnswerLocal`) at a pause and when an answer does not land, and clears it when the answer is accepted; the next snapshot that lists the chat replaces the row, so the server's flag has the last word, and a snapshot already in flight can undo the local flag until the next refresh. (`ConversationItem.test.ts`; `tests/e2e/ask-me-first.spec.ts`, "the sidebar marks the chat while its question waits, and drops the mark once it is answered".)
- A drag from a chat row carries the whole selection when the row is selected (`draggedChatIds` in `sidebar-selection.ts`), that row alone otherwise. A dropped selection runs the bar's own handlers (Move into a folder or out to Chats, Pin on Pinned, and the bar's Delete confirm on the bin), so a drop and a click cannot drift apart; one chat on the bin gets the row menu's confirm, rendered by the list. The bin is laid over the sidebar's foot from a zero-height sticky anchor, so the list never moves for it; it is no keyboard stop (the keyboard deletes through the bar and the row menu). The dragged selection's "3 chats" image is an off-screen element the list renders and passes to the rows as `dragImage`. Pinned reorder rows stay undraggable while selecting.
- Sidebar drag reordering should stay sidebar-specific for now. Reuse a shared whole-row sidebar reorder primitive for sidebar-pinned conversations and project folders, but keep persistence and cross-group rules in `ConversationList.svelte`.
- `MessageArea.svelte` is the **sole scroll owner** for conversation content — do not add `overflow-y: auto` elsewhere
- `MessageArea.svelte` must also keep newly appended file-production cards visible when the user remained near the bottom of the chat
- `MessageArea.svelte` also owns the quiet empty-conversation ready state for chat detail routes; do not reintroduce the landing-page hero copy inside the message pane
- `MessageInput.svelte` emits drafts and `onQueue` events — the **chat page** decides auto-send and restore behavior
- `MessageInput.svelte` must mirror a cleared `conversationId` prop back into its local `resolvedConversationId`; do not keep stale landing-page conversation ids alive inside the component after the parent resets them
- The chat page must treat route teardown/unmount as a local stream detach, not the same thing as the user pressing Stop. Only explicit stop UI should request `/api/chat/stream/stop`.
- The landing page may force a full document navigation after the first send so the browser cannot remain on the home-screen visual state while the new chat route is already executing on the server
- `MessageInput.svelte` accepts `onUploadReady` callback for external upload handling
- `FileAttachment.svelte` accepts `viewable` boolean and `onView` callback for document opening
- `SearchModal.svelte` queries server-backed Workspace Search through `client/api/workspace-search.ts` and hands document opens off to the knowledge-page workspace instead of owning a parallel preview modal
- `MessageInput.svelte` shows the composer drop target while its host handles OS file drags
- `FileProductionCard.svelte` owns the generated-file job card layout, grouped output rows, preview/download UI, retry/cancel controls, and queued/running/failed/succeeded states
- `FileProductionCard.svelte` may delegate preview opening upward to the chat route so the route owns active-document selection for the working-document workspace
- Generated-file preview should open through `document-workspace/DocumentWorkspace.svelte` and `DocumentPreviewRenderer.svelte` instead of maintaining a second lightweight preview modal.
- `DocumentWorkspace.svelte` is the shared shell for working documents. It should stay route-driven, default closed in Chat, expanded by default in Knowledge, and lazy-load `DocumentPreviewRenderer.svelte` rather than creating a second viewer
- `DocumentWorkspace.svelte` should also lazy-load the embedded preview component and markdown highlighter so opening chat or knowledge pages does not eagerly pull the full rich-preview stack
- `DocumentPreviewRenderer.svelte` is the embedded preview coordinator. Keep file-type loading/rendering internals in `document-workspace/preview-runtime/` adapters instead of adding PDF.js, Office, text/HTML, CSV, markdown, or image interaction logic back into the coordinator
- `DocumentWorkspace.svelte` now owns version-history tabs/strips, source-message jump affordances, text-document compare mode, and the shared historical-status badge for dormant generated-document families. Keep those behaviors inside the shared workspace instead of rebuilding them in chat rows, search, or knowledge-page components
- Workspace-open behavior tracking should stay in the route-owned open/select handlers, not inside `DocumentWorkspace.svelte` or row components. The shared workspace UI remains a pure callback consumer while document-open events flow through the existing browser API + `memory_events` rail.
- Historical document badges are informational, not disabling state. Components should still allow explicit open/jump/version navigation for historical families even though server-side ranking now soft-deprioritizes them on weak generic turns.
- Knowledge-memory UI should render server-derived persona classes and historical temporal phrasing as-is. Do not re-derive deadline freshness or topic lifecycle rules in Svelte components.
- `MarkdownRenderer.svelte` uses Shiki with 25+ language grammars — init is async; check `initHighlighter()`
- **A dialog taller than the window scrolls the layer it sits on, not itself.** `DialogShell`'s centred panel has no height of its own: it grows with what it holds, and the layer behind it scrolls (the shared `.layer` class), so a popup that paints past the panel's edge (the Nextcloud folder list, `InfoTooltip`) is never cut off, no footer sticks over the focus, and nothing scrolls sideways. A panel that scrolls inside itself did all four (the Plan 3 fix verification, D1–D4). `scrollPanel` is the opt-in for one that must, under a footer stuck to its foot (the voice editor); a popup inside it must not paint past its edge. A phone's sheet scrolls its own body. A dialog that is not a `DialogShell` follows the same rule (`KnowledgeMemoryView`'s two: the layer scrolls, the panel's auto margins centre it only while it fits). `tests/e2e/settings-connections.spec.ts` ("the detail dialog on a short screen") holds it at three short sizes, D1–D4 included.
- **A picture the server draws still hears its load or error.** The boxes enforce the CSP (no inline handlers), which refuses the inline `onload`/`onerror` Svelte writes to replay an early event, so a picture that finished before the page's code ran was never heard: the Knowledge list's pictures stayed invisible, a failed picture kept the broken glyph where its fallback belongs. An `<img>` (or another element Svelte replays) that the server can draw and that waits for its load or error carries `use:replayEarlyImageEvent` (`src/lib/utils/early-image-event.ts`), and its handler must not mind hearing the same outcome twice. `tests/integration/server-drawn-image-events.test.ts` holds it, with the elements only the browser draws listed by reason.
- `ContextUsageRing.svelte` (656 lines) is large because it contains SVG rendering logic, not business logic

## Route-Local Components Convention

Pages may have `_components/` directories for page-scoped UI:
- `src/routes/(app)/chat/[conversationId]/_components/` — `ChatComposerPanel`, `ChatMessagePane`
- `src/routes/(app)/knowledge/_components/` — `DocumentsList`, `KnowledgeWorkspaceCoordinator`, `KnowledgeMemoryView` with its two layouts (`MemorySubjectIndex`, `MemoryList`) and their `Memory*` parts
- `src/routes/(app)/settings/_components/` — settings tabs, admin panes, password field, and account/user modals

These are **page-internal** — do not import them from other pages. If logic becomes shared, move to `src/lib/components/` or `src/lib/client/api/`.

## Icon Policy

- **All UI icons must be sourced from Lucide** ([lucide.dev](https://lucide.dev)) via `@lucide/svelte`. Never write inline `<svg>` elements for icons.
- Import icons with PascalCase names: `import { FileText, Search, X } from "@lucide/svelte";`
- Always set `size`, `strokeWidth`, and `class` props to match the design system. Add `aria-hidden="true"` to decorative icons.
- **Exceptions**: `LogoMark.svelte` (brand logo), `ContextUsageRing.svelte` (data visualization), and icons with no verified Lucide equivalent.
- When replacing an inline icon, consult the migration mapping in the commit history for the exhaustive table.

Chat-route presentation rule:
- `ChatComposerPanel` and `ChatMessagePane` are part of the chat-detail layout, not the landing-page hero. Keep the composer bottom-docked on the chat route and keep the message surface visible even when a brand-new conversation has no persisted messages yet.
- The app shell must not infer "current conversation was deleted" purely from the sidebar list. Empty bootstrap chats may be real before they become list-visible.

## Component Boundaries

- Chat rendering components live under [`src/lib/components/chat/`](chat/).
- Layout/navigation components live under [`src/lib/components/layout/`](layout/).
- Sidebar-specific pieces live under [`src/lib/components/sidebar/`](sidebar/).


Important component boundaries:

- [`src/lib/components/layout/Sidebar.svelte`](layout/Sidebar.svelte)
  - navigation shell and store-driven sidebar state
- [`src/lib/components/layout/Header.svelte`](layout/Header.svelte)
  - top-level app shell interactions
- [`src/lib/components/sidebar/ConversationList.svelte`](sidebar/ConversationList.svelte)
  - owns sidebar drag/drop state and project-drop move orchestration through the existing conversations store path
  - owns the selection (`sidebar-selection.ts` holds its rules) and the bulk delete, move and pin calls
- [`src/lib/components/sidebar/SidebarSelectionBar.svelte`](sidebar/SidebarSelectionBar.svelte)
  - the bar of an open selection; emits events, owns no selection state


Do not:

- bury durable business logic inside a presentational component because it is "already open"
- duplicate chat state transitions in both page files and chat components
- move project-folder drag/drop persistence into `ConversationItem.svelte` or `ProjectItem.svelte`; those components stay event emitters
- move the selection state or a bulk call into `ConversationItem.svelte` or `SidebarSelectionBar.svelte`; `ConversationList.svelte` owns them
- use unused legacy-looking components as templates without checking whether they are actually live


## Visual System And Layout Guardrails

- Design tokens live in:
  - [`src/app.css`](../../app.css)
  - [`tailwind.config.ts`](../../../tailwind.config.ts)
- Token categories already defined:
  - semantic surface, text, icon, border, status, radius, spacing, duration, and shadow variables
- Font ownership:
  - only a page's own top title wears the serif (`Libre Baskerville`, `--font-serif`): the Home and project greeting, and the page titles of Settings, Knowledge, the Feature Guide, the login page and the error page. Everything else is sans (`Nimbus Sans L`, `--font-sans`): chat messages, the composer, Documents and the panel around them, Version previews, cards, fields and modal headings. The Apps the model writes are sans too, but through their contract and not the test below, which cannot read model output: `src/lib/server/services/artifacts/app/contract.ts` names the stack in full (the frame inherits no token) and the audit's `no-serif` note reports a serif in a generated App. `tests/integration/serif-conventions.test.ts` lists the files that may name the serif and fails on any other
  - chat text (the reply, the person's message, the composer) is 14px with a 1.6 line height on desktop, 15px on a phone (the composer stays 16px there, or iOS zooms on focus)
  - code uses the mono stack defined in `tailwind.config.ts`


The [UI refresh specification](../../../docs/design/ui-refresh-2026-12/SPEC.md) gives the motion recipes and edge cases in §4 and the shared rules in §5.

- **One source per piece.** Use the owner below. Feature components place kit pieces with margins, grid placement, order, self-alignment, flex sizing, positioning, layer tokens, visibility, `display: none` and documented parameters. Put variants for color, size, radius, padding, typography, borders and shadows in the owner. Delete the CSS and implementation a shared piece replaces in the same change.
- **Soft controls.** Use solid clay for primary actions and soft gray without an outline for secondary actions. Reserve solid red for a dialog's destructive confirm. Clay and red fills keep white text in both themes.
- **Section index.** Use the shared section index for pages with sections or panes. Scroll mode navigates a continuous body and switch mode selects a pane. Use the index's sheet in narrow columns. Keep segmented controls for compact choices within a section. An item can carry a `count` and, for what a count cannot say, a `mark`: a warning sign beside the count whose words a screen reader reads (Administration's Memory item when learning has stopped).
- **Browser dialogs.** Use the app's dialog, sheet or toast for user feedback and confirmation. Browser `alert()`, `confirm()` and `prompt()` are forbidden.
- **Notices and toasts.** Put system notices in the main-column notice layer. That layer sits above toasts and leaves Send available. Each message appears once.
- **Charts.** Use plain SVG through the shared data pieces and the clay-led chart palette. Reserve status colors for status.
- **Motion.** Apply the shared opening, closing and state-change recipe for the piece, using duration and easing tokens. Reduced motion keeps the same states with movement removed.
- **Edge cases.** Shared pieces and their tests cover long text, Hungarian, narrow columns and docked panels, 320px phones, 200% zoom, and long and empty lists. Keep phone hit targets at 44px and fields at 16px.
- **Existing surfaces.** Apply the same kit to surfaces that keep their existing layout and flow. Keep their hover-only details in the kit's styling.

| Piece | Owner |
| --- | --- |
| Tokens, layers and sizes | `src/app.css`, `tailwind.config.ts` |
| Buttons and links | `kit/20-buttons.css` |
| Fields, switches and segmented controls | `kit/30-fields.css`, `settings/_components/PasswordField.svelte`, `ui/Toggle.svelte`, `ui/SegmentedControl.svelte` |
| Menus, popovers, trays and sheets | `kit/40-menus.css`, `ui/Menu.svelte` |
| Dialogs and confirms | `kit/50-dialogs.css`, `ui/DialogShell.svelte`, `ui/ConfirmDialog.svelte`, `ui/ConfirmHost.svelte` |
| Chips, badges and tooltips | `kit/60-feedback.css`, `kit/40-menus.css`, `ui/InfoTooltip.svelte` |
| Toasts and notices | `kit/60-feedback.css`, `ui/Toast.svelte`, `stores/toast.ts`, `ui/Notice.svelte`, `ui/NoticeLayer.svelte` |
| Empty, loading and error states | `kit/70-states.css`, `ui/Spinner.svelte` |
| Lists, tables, tiles, toolbars, tab strips and inline edits | `kit/80-lists.css`, `analytics/DataTable.svelte` |
| Data pieces | `kit/82-data.css`, `analytics/` (`Stat`, `Meter`, `Legend`, `DataChart`, `DataTable`, `PeriodNav`) |
| Section index | `kit/85-section-index.css`, `ui/SectionIndex.svelte`, `ui/SectionLayout.svelte` |
| App chrome and model selection | `kit/90-chrome.css`, `layout/Sidebar.svelte`, `layout/Header.svelte`, the composer and side panel shells, `chat/ModelSelector.svelte`, `chat/ModelSelectionGuideModal.svelte` |
| Document editing and Board review | `kit/91-document.css`, `kit/92-board.css`, `artifacts/ReviewBar.svelte`, `artifacts/document/ChangePopover.svelte` and `NoteCard.svelte`, the quote chip, docked form and reply peek in `chat/MessageInput.svelte`, and the reply quote in `chat/MessageBubble.svelte` |
| Public frame | `kit/94-public.css`, `layout/PublicPage.svelte` |

`kit/` is `src/lib/styles/kit/`. Its families are imported in the components layer by `src/app.css`. The [implementation plan](../../../docs/plans/ui-refresh-2026-12/PLAN.md#1-the-kit-in-the-app) maps the owners in detail.

`tests/integration/ui-kit-conventions.test.ts` runs in `npm test` and the agent gates. It checks component style blocks and stylesheets for reserved kit classes, local restyles, hex literals and layer indices of 50 or higher, and browser code for native dialogs. Fix new findings in the owning piece and remove baseline entries as their findings disappear. Record the reason for any regeneration of `tests/integration/ui-kit-baseline.json`.

Other layout rules:

- use semantic color and layer tokens
- keep spacing on the existing 4px-derived scale exposed through the spacing tokens
- preserve the reading-first visual direction: quiet UI chrome, generous spacing, and message content as the focal surface
- if you change color, spacing, radius, or typography primitives, update both `src/app.css` and the Tailwind mapping when needed
- **Icon sourcing**: all UI icons MUST come from [Lucide](https://lucide.dev) via `@lucide/svelte`. Never write inline `<svg>` elements for icons — always import the equivalent Lucide component. The only exceptions are: (a) the custom brand logo (`LogoMark.svelte`), (b) data visualization SVGs that are charts/graphs not icons (`ContextUsageRing.svelte`), and (c) icons that have no Lucide equivalent (verify before concluding none exists). When adding a new icon, import it from `@lucide/svelte` with the correct PascalCase name, set `size` and `strokeWidth` to match the design system, and always include `aria-hidden="true"` on decorative icons.


Scroll ownership contract:

- `body` should not become the scrolling surface
- the authenticated app shell contains layout overflow
- the sidebar list owns sidebar scrolling
- [`src/lib/components/chat/MessageArea.svelte`](chat/MessageArea.svelte) owns conversation scrolling


Do not:

- reintroduce body scrolling to solve a local layout bug
- hardcode one-off colors in components when the token system can express the change
- change typography choices in chat surfaces casually; those are part of the product identity
- move scroll responsibility between body, page, and message list without testing desktop and mobile behavior together
