# Database Layer

SQLite persistence with Drizzle ORM. Schema definitions and connection bootstrap only.

## Structure

| File | Purpose |
|------|---------|
| `schema.ts` | Table definitions: users, sessions, conversations, messages, artifacts, chunks, projects, task states, memory events, semantic embeddings |
| `index.ts` | Connection bootstrap - exports `db` instance |
| `write-lock.ts` | Connection policy: every transaction takes SQLite's write lock at BEGIN, so a read-then-write transaction waits for a second writer of the file (a script, a backup) instead of failing `database is locked`. Applied once in `index.ts`; a service passes no `behavior` |
| `compat.ts` | Narrow compatibility helpers for bounded DB repair/cleanup cases |

## Schema Overview

**Core Tables:**
- `users` - Accounts
- `sessions` - Cookie session storage
- `conversations` - Chat threads with optional project linking and durable sidebar pin/order state
- `messages` - Chat turns with thinking/tool call metadata
- `normal_chat_turns` / `normal_chat_attempts` - Content-free completion and actual-attempt accounting audit, owned by `services/chat-turn/turn-ledger.ts`. Ownership derives from the conversation FK (and its user FK); both cascade with chat/account erasure. Terminal message references survive assistant-row deletion. Incognito stays untracked. Analytics owns pricing and `usage_events` billing. Pass `turnSegmentId` to message analytics; association, terminal writes and late usage reconcile in either order inside the modules.
- `normal_chat_run_log` - Anonymous, content-free record of one Normal Chat model run (outcome, each attempt's model, tokens and time, finalize's timing), written by `services/chat-turn/run-log.ts`. No foreign keys and no user, conversation or message id, so it survives deleting any of them and covers incognito runs (their row has no segment or attempt ids). `settled_at` null means the run never reported an end.
- `ask_questions` - The questions a reply asked, its captured continuation, cascades with the chat and the asking row
- `read_aloud_voices` - A person's own read-aloud voices (a built-in voice, five knob values and a name), written by `services/read-aloud/personal-voices.ts`. Private to its maker: every query filters by `user_id`, and the rows cascade with the person. The person's voice choice and Default speed are columns on `users` (`read_aloud_en_voice`, `read_aloud_hu_voice`, `read_aloud_speed`), not rows here

**Knowledge Tables:**
- `artifacts` - Files, generated outputs, work capsules with retrieval class
- `artifact_chunks` - Text chunks for semantic search
- `image_descriptions` - What a picture shows, in a few words, written once for the turns after the one that sent its pixels (`services/vision/`); keyed by artifact, removed with it
- `image_files` - Picture PNGs Alfy keeps per chat (input, take, marked), files under `data/image-files/<conversationId>/` (`services/images/files.ts`); rows cascade with the chat and the person
- `semantic_embeddings` - TEI embeddings for artifacts, task states, and legacy persona-cluster rows during migration cleanup

**Memory Tables:**
- `task_states` - Project continuity, checkpoints, evidence links
- `memory_events` - State change log (deadlines, preferences, supersession)
- `memory_worker_lanes` - One row per account the Memory worker serves (which worker, its release, when last seen) and an administrator's pause; ids, times and booleans only. Migration `1777140000152`. One writer: `services/memory-profile/worker-lanes.ts`. Goes with the account; Clear Memory and Clear Workspace keep it
- `memory_projects` / `memory_project_task_links` - Continuity buckets and task associations
- `projects` - Project folders with durable sidebar order state; use direct project fields rather than a separate sidebar preferences table for first-party sidebar organization

**Config Tables:**
- `runtime_config` - Admin UI overrides for env vars
- Account-level settings are columns on `users` (theme, language, time zone, the read-aloud voice choice and speed, the Pictures and videos switch `pictures_and_videos_enabled`, the Send with Enter switch `send_with_enter`); there is no `user_preferences` table

**Full-text indexes (Workspace Search):**
- `messages_fts` and `artifacts_fts` - trigram FTS5 indexes (`content=''`, `contentless_delete=1`, `remove_diacritics 1`) over message text and the text bodies of documents and files, keyed by the base row's rowid. Made by hand in migration `1777140000145`: `schema.ts` cannot describe a virtual table, and `drizzle.config.ts`'s `tablesFilter` keeps `push` and `pull` off them and their shadow tables (`push` would drop them). Six triggers keep them in step with every write, with one condition per table; `scripts/prepare-db.ts` counts them against their tables at every prepare and refills one out of step, and `npm run search:index` does the same by hand (`-- --rebuild` refills); the SQL of both is `services/workspace-search/search-index-sql.ts`. Never write a shadow table (`*_fts_data`, `_idx`, `_docsize`, `_config`) directly: empty an index through itself
- Never `INSERT OR REPLACE` into `messages` or `artifacts`: REPLACE deletes the old row without firing its delete trigger, so the index would keep it. A migration that rebuilds either table (a new table renamed into its place) gives its rows new rowids and drops its triggers, so the same migration empties the index (`'delete-all'`), refills it and creates the triggers again. `workspace-search-index-migration.test.ts` fails on either
- No `VACUUM`: it may renumber the rowids of a table without an `INTEGER PRIMARY KEY`, which the indexes are keyed by. Backups use SQLite's online backup API, which keeps them

## Conventions

- **Primary keys**: `text('id')` with UUIDs
- **Timestamps**: `integer('...', { mode: 'timestamp' })` with unixepoch defaults
- **Foreign keys**: Always use `onDelete: 'cascade'` for user-owned data
- **JSON columns**: `text('metadata_json')` for flexible metadata
- **Indexes**: Define in table callback for query patterns
- **Soft deletes**: Use `retrieval_class` ('durable' | 'superseded' | 'historical') not boolean flags

## Anti-Patterns

- Do NOT add runtime schema mutation here - use `scripts/prepare-db.ts`
- Do NOT create mini repository wrappers - use services + schema directly.
  (Exception, [ADR-0059](../../../../docs/adr/0059-db-execution-seam.md): ONE query-*execution*
  seam is permitted and is being introduced. Services still compose their own queries against
  the schema; only how a query runs is owned centrally. Per-table wrappers remain forbidden.)
- Do NOT read `DATABASE_PATH` directly - use `getDatabasePath()` from `env.ts`
- Do NOT bypass foreign keys - pragma is enabled

## Connection Bootstrap

- `src/lib/server/db/index.ts` is connection/bootstrap only. Do not reintroduce runtime schema mutation there.

## Database And Persistence

- DB bootstrap and Drizzle binding:
  - [`src/lib/server/db/index.ts`](index.ts)
- Schema:
  - [`src/lib/server/db/schema.ts`](schema.ts)
- Shared semantic embedding store:
  - [`src/lib/server/services/semantic-embeddings.ts`](../services/semantic-embeddings.ts)
- Explicit DB prep:
  - [`scripts/prepare-db.ts`](../../../../scripts/prepare-db.ts)


Legacy/avoidance notes:

`src/lib/server/db/compat.ts` is a narrow compatibility shim. Do not add new DB wrapper modules unless there is a verified compatibility need; new persistence logic should normally live in the relevant service and use `db` plus `schema.ts` directly.


Do not:

- put schema mutation back into `db/index.ts`
- create new mini repository layers for each table without a strong reason
- spread one feature's persistence logic across route handlers, DB wrapper modules, and service files at the same time
- add a table to `schema.ts` without a corresponding migration in `drizzle/` — every new `sqliteTable()` MUST have a matching `CREATE TABLE` migration file and a `_journal.json` entry. Run `npm run check:migrations` to verify this before committing.
