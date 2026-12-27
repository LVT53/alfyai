# Client API Layer

## OVERVIEW

Browser-side API clients and session state management. Thin wrappers around `fetch` that centralize auth, error handling, and response parsing.

## STRUCTURE

```
api/
  _utils.ts        - Shared internal helpers (e.g., _unwrapList for list responses)
  admin.ts         - Admin user management CRUD (list/create/update/delete/revoke-sessions)
  admin-memory-health.ts - Administration's Memory page: the overview, one account, whether Hindsight answers, and the five actions
  auth.ts          - Login/logout calls
  http.ts          - Base fetch wrapper, error handling
  ask-questions.ts - Read a chat's "Ask me first" questions (the list the card and its folded line are drawn from); the answer is not here, it goes through `streamChat`'s `questionAnswer`
  chat-turn.ts     - Ask the turn's gate whether it would take a request (an edit asks before it deletes)
  health.ts        - Read /api/health: up, draining, the proxy answering for the app, or unreachable (an update in progress, or not)
  conversations.ts - Conversation detail, evidence, titles, drafts
  knowledge.ts     - Uploads, library, memory
  workspace-search.ts - Global shell Workspace Search
  models.ts        - Model list fetching
  projects.ts      - Project CRUD
  read-aloud.ts    - Read aloud's session routes: open a reading, cancel it, report the sentence playing, the two stream addresses
  settings.ts      - Settings, account, avatar, admin calls (re-exports from admin.ts)
conversation-session.ts - Landing draft IDs, pending message replay
repeated-read.ts - A read a page repeats on its own while it is open
degraded-capabilities.ts - The notice on Home and in chat: its dismissals and words
read-aloud/      - Read aloud in the browser: the speech script, the timeline, the reading machine and controller, the language detector (rules in its own AGENTS.md)
```

## WHERE TO LOOK

| Domain | File |
|--------|------|
| Auth flows | `api/auth.ts` |
| HTTP errors, base fetch | `api/http.ts` |
| Admin user management | `api/admin.ts` |
| Administration's Memory page | `api/admin-memory-health.ts` |
| A page that refreshes itself | `repeated-read.ts` |
| The turn's gate, asked without a turn | `api/chat-turn.ts` |
| A chat's "Ask me first" questions (read only) | `api/ask-questions.ts` |
| Whether the server is up, draining, away behind the proxy or unreachable (an update in progress, or not) | `api/health.ts` |
| Conversation detail, drafts | `api/conversations.ts` |
| Knowledge uploads, library, memory | `api/knowledge.ts` |
| Global shell Workspace Search | `api/workspace-search.ts` |
| Model list | `api/models.ts` |
| Projects | `api/projects.ts` |
| Read aloud's session routes (only the reading controller calls them) | `api/read-aloud.ts` |
| Read aloud in the browser | `read-aloud/` (its `AGENTS.md`) |
| Settings, account, avatar | `api/settings.ts` |
| Landing/chat handoff | `conversation-session.ts` |

## CONVENTIONS

- **Always use `api/http.ts` base wrapper** for consistent error handling and auth header injection
- **Return typed responses** - parse JSON and validate shape before returning
- **Throw on non-OK** - let callers handle with try/catch or propagate to UI error boundaries
- **Auth is automatic** - base wrapper reads session cookie; don't manually add headers
- **Draft cleanup** - `conversation-session.ts` owns prepared-conversation deletion transport

## ANTI-PATTERNS

- **Don't scatter raw `fetch` calls** in components or pages - use the API modules
- **Don't put HTTP logic in stores** - stores own state transitions, not network calls
- **Don't invent new `sessionStorage` keys** outside `conversation-session.ts`
- **Don't duplicate error handling** - let the base wrapper normalize HTTP errors
- **Don't bypass auth** - always route through the shared HTTP wrapper
- **Don't reimplement admin CRUD** in `settings.ts` - import from `api/admin.ts` and re-export for backward compat

## Client Boundaries

- `src/lib/client/conversation-session.ts` owns landing-to-chat handoff state. Do not scatter raw `sessionStorage` keys across pages or components.
- `src/lib/client/api/` owns reusable browser `fetch` logic. Stores should not become ad hoc HTTP clients.

## Browser API, Stores, And Session Handoff

- Shared browser API:
  - [`src/lib/client/api/_utils.ts`](api/_utils.ts) — shared list-unwrapping helper for API responses
  - [`src/lib/client/api/admin.ts`](api/admin.ts) — reusable admin-side user management browser calls
  - [`src/lib/client/api/auth.ts`](api/auth.ts)
  - [`src/lib/client/api/http.ts`](api/http.ts)
  - [`src/lib/client/api/chat-turn.ts`](api/chat-turn.ts)
  - [`src/lib/client/api/ask-questions.ts`](api/ask-questions.ts)
  - [`src/lib/client/api/health.ts`](api/health.ts)
  - [`src/lib/client/api/conversations.ts`](api/conversations.ts)
  - [`src/lib/client/api/knowledge.ts`](api/knowledge.ts)
  - [`src/lib/client/api/workspace-search.ts`](api/workspace-search.ts)
  - [`src/lib/client/api/models.ts`](api/models.ts)
  - [`src/lib/client/api/projects.ts`](api/projects.ts)
  - [`src/lib/client/api/settings.ts`](api/settings.ts)
- Session handoff:
  - [`src/lib/client/conversation-session.ts`](conversation-session.ts)


Rules:

- `client/api/` owns reusable request/response parsing and shared HTTP behavior.
- `src/lib/client/api/health.ts` owns the one read of `/api/health` (`fetchServerHealth`, four states: `up`; `draining`; `proxy_down`, a 502, 503 or 504 whose body is not the health JSON, which is the proxy's maintenance page during a restart; `unreachable`, a request that failed or timed out or any other answer, which a phone without signal gives and which is not an update). It is a plain `fetch` on purpose: the route is public, so a success says nothing of the session, and the wrapper in `http.ts` would read it as "the session works" and take down the shell's signed-out row. The shell's banner and watch and the chat runtime's wait for an update all read it from here (`src/lib/components/chat/AGENTS.md`, "An Update During A Turn"). `http.ts` also sets `ApiError.serverUnavailable` for the same proxy answer to any API call.
- `src/lib/client/api/auth.ts` owns reusable browser auth calls such as login and logout.
- `src/lib/client/api/conversations.ts` owns reusable browser conversation-detail, evidence, and title calls, and the sidebar's batch call (`runConversationBatch`: at most 50 chats per request, sent one request after another, one result per chat in id order; a pin sends its chunks last first, because the server stacks each request on top of Pinned, so the first chat ends on top; a request that fails marks its chats `unknown` and never throws).
- `src/lib/client/api/conversations.ts` also owns browser-side draft persistence and prepared-conversation deletion transport used by `conversation-session.ts`.
- `src/lib/client/api/knowledge.ts` owns reusable knowledge upload, library, and memory browser calls.
- `src/lib/client/api/workspace-search.ts` owns reusable browser calls for server-backed Workspace Search.
- `src/lib/client/api/models.ts` owns reusable model-list browser calls.
- `src/lib/client/api/settings.ts` owns reusable settings/account/avatar/admin/analytics browser calls.
- `src/lib/client/api/settings.ts` re-exports admin functions from `api/admin.ts` for backward compat; admin calls live in `api/admin.ts`
- `conversation-session.ts` owns landing draft IDs, pending first-message replay, previous-conversation markers, draft cleanup rules, the Feature Guide's Try it hand-off (`home-composer-seed`: the example Home puts in its message box, stored once, taken once and dropped at sign-out; `src/lib/components/guide/AGENTS.md`, "Try it"), and the hold on a chat's words that a failed save must not lose (`DraftKeeper`: one per chat, module-level; "The Draft" in `src/lib/components/chat/AGENTS.md`).

- `repeated-read.ts` (`createRepeatedRead`) is the one timer for a page that refreshes itself (the Memory page, Administration's Memory page). It plans the next read only after the last one ended, waits longer while nothing changes and plans nothing in a hidden tab. Such a read shows nothing while it runs: it never disables, dims or replaces what is on screen, and only what changed is redrawn (`tests/e2e/memory-refresh-still.spec.ts` measures it).
- `degraded-capabilities.ts` keeps what an administrator dismissed on the notice in the session: `alfyai:degraded-capabilities:dismissed` (the set of tools) and `…:memory` (per kind of trouble, the count it was dismissed at, so one more shows it again).


Do not:

- put raw `fetch` + `res.ok` + JSON parsing boilerplate into stores
- open-code reusable browser auth, model, conversation-detail, evidence, title, or knowledge fetches in pages/components when they can live in `src/lib/client/api/`
- open-code settings/admin/analytics browser fetches in `settings/+page.svelte` when they can live in `src/lib/client/api/settings.ts`
- invent new `sessionStorage` keys in components or pages when the conversation-session helper should own them
- move reusable HTTP error handling into page files

## Rules In Other Files

- `workspace-dock.ts`, `document-workspace-state.ts`, `panel-history.ts`: `src/lib/components/document-workspace/AGENTS.md`.
- `api/artifacts.ts`, `artifact-versions.ts`, `downloads.ts`: `src/lib/components/artifacts/AGENTS.md`. `api/artifact-tours.ts`: `src/lib/components/artifacts/tour/AGENTS.md`.
- `campaign-replay.ts` and `normal-chat-client-turn-runtime.ts`: `src/routes/(app)/AGENTS.md`.
- `read-aloud/` and `api/read-aloud.ts`: `read-aloud/AGENTS.md`.
