# Routes

Route organization for the SvelteKit app.

## Overview

Routes are thin adapters. Page routes render UI; API routes expose endpoints. Durable logic lives in services, stores, and client API modules.

## Structure

```
(app)/                 # Authenticated app group
  +layout.server.ts    # Preloads conversations, projects, models, user prefs
  +layout.svelte       # App shell with sidebar
  +page.svelte         # Landing page (draft prep, first-message handoff)
  chat/[conversationId]/
    +page.svelte       # Chat detail (stream lifecycle, draft restore)
  knowledge/
    +page.svelte       # Knowledge base (library, memory)
    _components/       # Page-local UI components
    _helpers.ts        # Page-only helpers
  settings/
    +page.svelte       # User settings
  admin/
    +page.svelte       # Administration

api/                   # API endpoints
  auth/                # Login, logout
  avatar/              # User avatar
  chat/                # Send, stream, retry, turn-check, stop, file production
  conversations/       # CRUD, title, draft, messages, evidence, context-status
  knowledge/           # Upload, search, documents, memory, actions
  admin/               # Config, users, sessions
  models/              # Available model list
  projects/            # Project CRUD
  settings/            # Account, profile, password, avatar
  analytics/           # Analytics ingestion
  health/              # Health check

login/                 # Login page
logout/                # Logout page
```

## Where to Look

| Route | Purpose |
|-------|---------|
| `(app)/+layout.server.ts` | Auth guard, data preload |
| `(app)/+page.svelte` | Landing draft prep, pending message storage |
| `chat/[conversationId]/+page.svelte` | Stream lifecycle, queued turns, workspace state |
| `api/chat/send/+server.ts` | Non-streaming chat endpoint |
| `api/chat/stream/+server.ts` | SSE streaming endpoint |
| `api/chat/stream/buffer/+server.ts` | Stream buffer replay for reconnection |
| `api/chat/stream/status/+server.ts` | Stream capacity/status check |
| `api/chat/retry/+server.ts` | Retry failed turns |
| `api/chat/turn-check/+server.ts` | Ask the turn's gate whether it would take a request, without starting a turn (an edit asks before it deletes its message); a refusal is the stream route's |
| `api/chat/stream/stop/+server.ts` | Explicit user stop |
| `api/chat/files/produce/+server.ts` | File-production intake |
| `api/chat/files/jobs/[id]/retry/+server.ts` | Retry file-production job |
| `api/chat/files/jobs/[id]/cancel/+server.ts` | Cancel file-production job |
| `api/chat/files/[id]/preview/+server.ts` | Generated file preview |
| `api/chat/files/[id]/download/+server.ts` | Generated file download |
| `api/conversations/[id]/+server.ts` | Conversation detail CRUD adapter; GET delegates to `conversation-detail/read-model` |
| `api/conversations/[id]/context-status/+server.ts` | Conversation context status |
| `api/conversations/[id]/questions/+server.ts` | List a chat's "Ask me first" questions (`AskQuestionDto`, never the capture the resume starts from) |
| `api/conversations/[id]/questions/[questionId]/answer/+server.ts` | Answer one: checks, claims, streams the resume; gives the claim back on every path until the orchestrator holds it (`chat-turn/AGENTS.md`) |
| `api/conversations/batch/+server.ts` | Sidebar multi-select: delete, move or pin up to 50 chats in one request, one result per id (contract in `$lib/shared/conversation-batch`; the services run the single-chat logic per id) |
| `api/knowledge/upload/+server.ts` | File upload handler |
| `api/knowledge/[id]/+server.ts` | Artifact CRUD |
| `api/knowledge/[id]/attach/+server.ts` | Attachment linking |
| `api/knowledge/[id]/download/+server.ts` | Artifact download |
| `api/knowledge/[id]/preview/+server.ts` | Artifact preview |
| `api/knowledge/actions/+server.ts` | Bulk knowledge actions |
| `api/knowledge/memory/+server.ts` | Memory profile data |
| `api/knowledge/memory/actions/+server.ts` | Memory actions |
| `api/knowledge/memory/overview/+server.ts` | Memory overview |
| `api/knowledge/memory/subjects/+server.ts` | The Memory page's subject index (layout C) |
| `api/knowledge/memory/subjects/[subject]/+server.ts` | A subject's current or Earlier entries (`all`: every Earlier entry), 100 a page |
| `api/knowledge/memory/scope-overview/+server.ts` | The Overview of a scope: GET the kept one, POST to write it (one local-model call) |
| `api/knowledge/documents/behavior/+server.ts` | Document behavior |
| `api/admin/config/+server.ts` | Runtime config overrides |
| `api/admin/users/+server.ts` | User management |
| `api/admin/memory-health/+server.ts` | Everybody's Memory at a glance (`?summary=1` leaves the accounts out); `[userId]` is one account, `[userId]/actions` Retry, Repair, Clear, Pause and Resume, `hindsight` whether Hindsight answers. Admins only; counts, times, ids and code words, never a text |
| `api/admin/memory-workers/+server.ts` | The Memory worker's lanes, for the deploy. Takes the signing key or an admin session (`hasServiceKey` in `auth/hooks.ts`, as `api/admin/drain` does), so both are public paths in `hooks.server.ts` and answer 401 and 403 themselves |
| `api/auth/login/+server.ts` | Login endpoint |
| `api/auth/logout/+server.ts` | Logout endpoint |
| `api/models/+server.ts` | Available models |
| `api/projects/+server.ts` | Project list |
| `api/projects/[id]/+server.ts` | Project CRUD |
| `api/avatar/[userId]/+server.ts` | Avatar endpoint |
| `api/analytics/+server.ts` | Analytics ingestion |
| `api/health/+server.ts` | Health check |
| `(app)/chat/+page.server.ts` | Chat page server data |

## Conventions

- **Layout loading**: `(app)/+layout.server.ts` preloads all sidebar data; child routes avoid refetching
- **Page-local components**: Use `_components/` and `_helpers.ts` for page-only UI logic
- **API organization**: Group by domain (`chat/`, `knowledge/`, `admin/`, `settings/`)
- **Route params**: Dynamic segments use `[param]`; access via `event.params`
- **Auth**: `hooks.server.ts` attaches user to `locals`; routes use `requireAuth()` or redirect
- **Thin routes**: Parse request, call service, return response; no business logic inline
- **Conversation detail**: Refreshable `/api/conversations/[id]` GET payload assembly belongs in `src/lib/server/services/conversation-detail/read-model.ts`, not in the route adapter
- **Knowledge Documents AI-facing view**: `(app)/knowledge/_components/DocumentsList.svelte` intentionally exposes a per-row, on-demand AI-facing version for source-plus-normalized documents. Keep normalized artifacts bundled under the source row, but do not remove the Bot toggle/panel or its `/api/knowledge/[promptArtifactId]` content fetch; this is document prompt visibility, not persona memory sync.

## Anti-Patterns

- Duplicating turn logic between `send` and `stream` routes
- Adding business logic directly in `+server.ts` files instead of services
- Rebuilding conversation detail hydration or active Skill Session serialization inside `api/conversations/[id]/+server.ts`
- Fetching layout data again in child pages
- Creating new `sessionStorage` keys outside `conversation-session.ts`
- Adding route-local AI SDK UI stream part shapes without updating the browser parser
- Putting raw `fetch` boilerplate in pages instead of `src/lib/client/api/`
- Removing the Knowledge Documents AI-facing version panel because normalized documents are hidden as standalone rows

## Other API Endpoints

- Other API endpoints:
  - [`src/routes/api/chat/stream/buffer/+server.ts`](api/chat/stream/buffer/+server.ts) — stream buffer replay for reconnection
  - [`src/routes/api/chat/stream/status/+server.ts`](api/chat/stream/status/+server.ts) — stream capacity/status check
  - `src/routes/api/favicon/+server.ts` — same-origin favicon proxy (ADR 0043). Unauthenticated-safe, source-site `/favicon.ico` first with a DuckDuckGo fallback, cached, fails gracefully to a generic icon. Replaces the direct third-party Google S2 call in `ThinkingBlock` so researched domains do not leak to Google and favicons work behind firewalls.

## Rules In Other Files

- `api/artifacts/` and `api/conversations/[id]/artifacts/`: `src/lib/server/services/artifacts/AGENTS.md`. `api/artifact-tours/`: `src/lib/components/artifacts/tour/AGENTS.md`. `api/chat/files/`: `src/lib/server/services/file-production/AGENTS.md`.
