# Stores

Client state management using Svelte writable stores. Owns browser state, optimistic updates, and UI transitions.

## Structure

| File | Purpose |
|------|---------|
| `conversations.ts` | Conversation list with optimistic create/delete/rename/move. Reconciles server snapshots with local pending state. The sidebar's bulk actions (`deleteConversationsByIds`, `moveConversationsToProject`, `setConversationsSidebarPinned`) read the server's answer through one handler (`settleBulkResults`): a chat the server no longer has (`not_found`) leaves the list like a deleted one (row, workspace state and event), a `failed` chat is reported in `failedIds`, and a chat the server could not answer for (`unknown`, which includes an id the answer left out) is decided from a forced reload. Move and pin change the rows before the response, through the same per-chat helpers as the single move and pin, and put a failed chat back; delete removes rows only after the response, as `deleteConversationById` does. They resolve `{ failedIds }` and never throw for a per-chat failure. |
| `projects.ts` | Project folders for conversation organization. Simple CRUD updates. |
| `settings.ts` | Model selection, title language, and UI language. Syncs to localStorage and server preferences. Also `sendWithEnter`, the account's Send with Enter switch: no localStorage copy, the shell seeds it from its load data on mount and `setSendWithEnterAndSync` (Settings > Profile) is the one writer after that, putting it back when the save fails. Also `syncDetectedTimeZone`: the shell calls it on mount, and the browser tells the server its time zone without a prompt (the rule for when it replaces the stored one is `shouldSaveDetectedTimeZone` in `$lib/shared/time-zone.ts`; the zone this browser last saw is kept under the `detectedTimeZone` key). |
| `ui.ts` | Sidebar open/collapsed state, responsive breakpoint handling, current conversation tracking, and the per-device "hide the Document comment column" choice. |
| `spotlight.ts` | The feature guide's Show me, held in memory: `requestSpotlight(id)` keeps one request for 6 s (a newer one replaces it) and the control that carries the id takes it once (`takeSpotlight`), through the `spotlightTarget` action (`src/lib/actions/spotlight.ts`), which scrolls to it and rings it for 2 s (`.spotlight-ring` in `app.css`). Same shape as the open requests in `ui.ts`, with an expiry. Never in the URL or in storage, so a reload or Back rings nothing; set only in the browser, since the store is module state. |
| `avatar.ts` | Profile picture state with cache-busting timestamp for fresh fetches after upload. |
| `server-update.ts` | What the app has seen of a server update (a deploy): a counter that rises on each sign of one (`reportServerUpdateSign`: the shell watches the server when it moves) whether a message waits for it (`turnWaitingForUpdate`: the shell holds its Refresh notice) and how many chats hold words that have not reached the server (`pendingDraftSaves`: the same hold). State only; the chat runtime and the draft persistence report, the layout acts (`src/lib/components/chat/AGENTS.md`, "An Update During A Turn"). |
| `memory-attention.ts` | What an administrator should know about people's Memory: `memoryTroubles` (the number and mark on Administration's Memory item) and `memoryBand` (the first one not dismissed, for the notice on Home and in chat). Learning that is off counts only once something waits for it. An answer is good for five minutes (`checkMemoryAttention`); the Memory page's own reads feed it too (`noteMemoryHealth`), so what is put right there leaves the notice at once. Only administrators' surfaces ask. Dismissals are kept per kind of trouble with the count they were dismissed at, and the storage is `$lib/client/degraded-capabilities.ts`'s. |
| `theme.ts` | Light/dark/system theme with OS preference detection and localStorage persistence. |
| `read-aloud.ts` | Read aloud as the screen draws it: whether the feature is on (`readAloudAvailable`, seeded once by the app layout's `onMount`), the reading's view (`readAloudView`: what it reads, a reply or a Document, its state, sentence, progress, times, speed, failure, a long Document's heading notches and the ranges to mark), and whether the open Document panel draws the player for its Document's reading itself (`readAloudPlayerInPanel`: a phone, an expanded panel, a page with no chat; the composer's player then leaves that reading to it). State only: the reading controller (`src/lib/client/read-aloud/controller.ts`) is the one writer of the view, the Document panel (`DocumentWorkspace.svelte`) the one writer of `readAloudPlayerInPanel`, and the speakers, the marks and the players read them. |
| `thread-focus.ts` | A one-shot request for `MessageArea` to bring a place into view: read aloud's ⌖ (`"center"`) and a scrubber drag (`"reveal"`). Each request carries a `seq` and a rect function, read when the scroll is planned; `MessageArea` owns the scroll. |
| `_local-storage.ts` | Shared localStorage read/write utility (not a store). Used by `theme.ts` and `settings.ts`. |
## Where to Look

| Domain | Store | Components |
|--------|-------|------------|
| Conversation list | `conversations` | `ConversationList.svelte`, `Sidebar.svelte` |
| Project folders | `projects` | `ConversationList.svelte` (drag/drop) |
| Model selector | `settings.selectedModel` | `MessageInput.svelte` |
| Sidebar state | `ui.sidebarOpen`, `ui.sidebarCollapsed` | `Sidebar.svelte` controls both. `Header.svelte` toggles `sidebarOpen`. |
| Theme | `theme`, `isDark` | Root layout |
| Avatar | `avatarState` | `Sidebar.svelte` |

| Markdown dark mode | `theme` | `MessageBubble.svelte` |
| Draft/scroll state | `ui` | `MessageInput.svelte` |
| Workspace Search | `ui` for shell state only | `SearchModal.svelte` delegates search to the server-backed Workspace Search API |
## Conventions

- **Legacy writable pattern**: All stores use `writable()` from `svelte/store`. Not yet migrated to Svelte 5 runes.
- **Optimistic updates**: Mutate store immediately, then confirm with server. Track pending IDs in module-level Sets (see `conversations.ts`).
- **Persistence**: localStorage for theme, model, title language, and UI language. Server sync for account-level preferences.
- **Sidebar pinning**: Treat conversation and project-folder pin/unpin as durable resource updates through the existing client API/store boundaries. Bulk sidebar reorder can use a dedicated ordered-ID save path in the later drag-reorder slice.
- **API delegation**: Stores import from `$lib/client/api/`. Never inline fetch logic.
- **SSR guards**: Check `typeof window !== 'undefined'` or `browser` from `$app/environment` before accessing DOM APIs.
- **Derived stores**: Use `derived()` for computed state (theme dark mode, avatar cache-busting).

## Anti-Patterns

- **No fetch boilerplate**: Stores must not contain raw `fetch` + `res.ok` + JSON parsing. Use `client/api/` modules.
- **No cross-domain mutations**: A store should not directly mutate another store's state. Route through actions or page logic.
- **No HTTP client bloat**: Stores are not API clients. Keep HTTP logic in `client/api/`.
- **No server-side storage access**: Never access `localStorage` during SSR. Guard with environment checks.

## Stores And Browser API

- Stores:
  - [`src/lib/stores/conversations.ts`](conversations.ts)
  - [`src/lib/stores/projects.ts`](projects.ts)
  - [`src/lib/stores/settings.ts`](settings.ts)
  - [`src/lib/stores/avatar.ts`](avatar.ts)
  - [`src/lib/stores/theme.ts`](theme.ts)
  - [`src/lib/stores/ui.ts`](ui.ts)

Rules:

- stores own browser state, optimistic updates, and UI-facing transitions.

Do not:

- make stores mutate unrelated domains because it feels convenient

## Rules In Other Files

- `ui.ts`'s fold of the sidebar while the side panel needs room: `src/lib/components/document-workspace/AGENTS.md`.
