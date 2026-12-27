# AGENTS.md

This file is the canonical engineering map for AlfyAI: the rules that hold everywhere, and which folder AGENTS.md holds the rest (Folder Rules). Read it before changing code. Public setup, deployment, and environment documentation live in [README.md](./README.md). Product and design notes in other docs are supplemental, not the source of truth for code placement.

## Mandatory Docs Check

- Before touching code, check current documentation for the relevant framework or library surface: through Context7 and the Svelte/SvelteKit MCP docs tools when the session has them, otherwise the official docs on the web.
- This is especially required for Svelte, SvelteKit, Tailwind, Vitest, Playwright, Drizzle, and any fast-moving integration used by this app.
- Do not write framework code purely from memory when an MCP-backed docs check can confirm the current API or recommended pattern.
- The goal is to avoid stale code, deprecated patterns, and implementations that drift away from the real versions used in this repo.
- Say which docs you checked when the MCP docs tools were not available.

## Fallow Audit Gate

- Fallow is pinned in `package.json` to one exact release (`fallow`, 3.33.1 today), and the gate runs that release whether or not `node_modules` has it: `npx -y fallow@<that version>`. A bare `npx fallow` runs whatever is installed, or the latest release where nothing is, and releases report differently. Bumping the pin and making the baseline again (below) are one change: `scripts/gates.test.ts` fails when the baseline was made by another release.
- Before calling a patch finished, run the Fallow step against the current worktree. It is one of the steps of `scripts/gates.sh agent <out-dir> ...` (see Mandatory Verification), and it runs alone with `scripts/gates.sh agent "$TMPDIR/alfyai-gates" --skip check,biome,migrations,python,vitest,build,chunks,playwright` (`build` stays in that list: the build is a step of its own, and it runs unless it is skipped). The raw report: `npx -y fallow@3.33.1 --no-cache --format json --quiet --score > "$TMPDIR/alfyai-fallow.json"`. The report is stdout: Fallow 3 refuses `--output-file` anywhere but inside the project root or the system temp dir, so never hand it a path of the caller's.
- The step compares the report's `check` section with the baseline committed in `.fallow/baseline.json`. A finding is its kind, path and name: its position, `finding_id`, `actions`, `effective_severity` and `reachability_caveats` are not part of it, so a finding that only moved is not new. A finding the baseline lacks fails the step, and so does a fifth circular dependency. The health score, duplication and lines of code on the step's summary line are information only; nothing reads them back.
- The baseline holds known architectural debt and nothing else (today: one circular dependency, `chat-files.ts` -> `knowledge.ts` -> `memory-maintenance.ts`; the other three were gone by 2026-11-24, when the baseline was made again and `fallowCircular` in `scripts/gates.mjs` lowered to 1). Make it again only with a recorded reason, from a report made as above: `node -e 'const [f]=process.argv.slice(1),r=JSON.parse(require("fs").readFileSync(f));delete r.check.elapsed_ms;require("fs").writeFileSync(".fallow/baseline.json",JSON.stringify({check:r.check},null,"\t")+"\n")' "$TMPDIR/alfyai-fallow.json"`. `.fallow/` also holds Fallow's cache when it runs without `--no-cache`; Fallow ignores that with a `.gitignore` of its own, and the baseline is the one tracked file there.
- Treat new Fallow findings as regressions unless they are intentional public API, dynamic entry points, or known architectural debt documented in `.fallowrc.json`.
- Do not add broad `ignoreExports`, `ignorePatterns`, or rule suppressions just to make the report green. Every new ignore must describe a real public boundary, dynamic loader, standalone script, or false positive.
- If a change intentionally affects the remaining circular-dependency debt, rerun Fallow and report whether the known cycle finding changed.

## Typecheck Gate

- Before calling a patch finished, run `npm run check` and keep it fully clean: 0 errors and 0 warnings.
- Treat new `svelte-check` diagnostics as regressions. Fix them in the same patch unless the user explicitly asks to defer them.
- If `npm run check` fails because of pre-existing diagnostics unrelated to the patch, report the exact current count and files, and do not introduce any new diagnostics.

## Svelte 5

- Write runes-mode Svelte 5: callback props for component-to-parent communication, `$props()` (typed `PageProps` / `LayoutProps` in route components), event attributes such as `onclick` and `onsubmit`, `{@render children()}` and snippets for composition, and an effect or an action where older code used `afterUpdate` / `beforeUpdate`. The migration is finished: `src` has no `createEventDispatcher`, `on:` directive, `<slot>`, `afterUpdate` or `beforeUpdate` left.
- In rune components, declare `bind:this` refs with `$state(...)` when the ref is later read by effects or handlers.
- Touch event attributes are passive by default in Svelte 5. If a handler truly needs `preventDefault()` (for example custom touch dragging), attach a non-passive listener via an action or explicit `addEventListener`, not legacy event modifiers.

## Purpose

- Use the existing boundaries in this file and the folder AGENTS.md files before inventing new ones.
- Optimize for reliability, low duplication, and clear ownership.
- Keep behavior stable at the route, SSE, DB, and component-contract layers unless the change is explicitly intended to alter those contracts.
- Prefer extending an existing subsystem over adding a new top-level service, store, or client helper.

## Core Rules

- Shared UI follows [Visual System And Layout Guardrails](src/lib/components/AGENTS.md#visual-system-and-layout-guardrails). Feature components arrange kit pieces and add shared variants at their owner.
- Routes are adapters. Durable logic belongs in server services, client API modules, stores, or shared helpers.
- Shared behavior should exist once. Do not copy logic between `send` and `stream`, between multiple stores, or between multiple services.
- Composer command and skill work belongs in explicit app-owned boundaries: composer UI in `src/lib/components/chat/MessageInput.svelte` and related chat command components, browser fetch logic in `src/lib/client/api/skills.ts`, durable skill/session/note behavior in `src/lib/server/services/skills/`, chat-turn parsing and prompt integration in `src/lib/server/services/chat-turn/`, and Skill Note artifact behavior through the knowledge service boundary. Do not hide skill persistence, note writes, command parsing, or Skill Control Envelope handling in route-local closures.
- Runtime config flows through `src/lib/server/config-store.ts`. Do not bypass it in code that should respect admin overrides.
- New Composer Command, Skill, Skill Session, Skill Note, and Linked Source UI labels, errors, confirmations, empty states, and accessibility strings must be localized in both English and Hungarian.
- `src/lib/server/env.ts` owns environment parsing, including `getDatabasePath()` for DB bootstrap-only access. Do not read `DATABASE_PATH` directly anywhere else.
- The model chooses the reply language under one rule, and everything the app writes into a model request is English (ruling 79). Read `src/lib/server/services/chat-turn/AGENTS.md`, which holds the rule and its five invariants, before changing prompt text or adding a model call.
- An address the app requests without a click comes from the user's own words or a tool's result, never from the model's (ADR-0068). Read `src/lib/server/services/url-provenance/AGENTS.md` before adding anything that loads, embeds or fetches an address on its own.
- The Feature Guide (`/guide`) is the app's one map of what a person can do. A change that adds, removes, renames or moves a user-facing feature updates its guide entry (`src/lib/components/guide/guide-content.ts`, `src/lib/i18n/guide.ts`) in the same change, and its section's drawing when a pictured control changes. A moved control keeps its spotlight marker, so Show me still finds it.
- An opened tool row says what happened in plain words, in English and Hungarian, and every error case a tool's server code tells apart has its own words. Codes and raw error text stay in the server log: a row never shows a code, an exception or the note written for the model. `src/lib/components/chat/AGENTS.md` ("Tool Rows") and `src/lib/utils/tool-reason-words.test.ts` hold the rule, and a new tool or reason code ships with its words or that test fails.

## Folder Rules

Each folder below keeps the rules for its code in its own AGENTS.md. Claude Code, OpenCode and dsh add that file, with every AGENTS.md between it and the root, the first time an agent Reads a file in the folder. A file reached any other way (a Bash `cat` or `sed`, Grep, Glob, a Write of a new file) adds nothing: Read the folder's AGENTS.md yourself before changing code you reached that way.

Server:

- `src/lib/server/services/` — every service and its role: Normal Chat prompt assembly, model runs and sampling, tools, web grounding, embeddings, titles; where each memory, tour and campaign rule lives.
- `src/lib/server/services/chat-turn/` — the Normal Chat turn (send, stream, retry); the reply-language rule (ruling 79); follow-up chips; short-text cleanup.
- `src/lib/server/services/artifacts/` — the artifact family (Document, App, Canvas, Slides, File, Image, Video): facade, tables, History derivation, the App audit and WebRTC guard, delete and Regenerate.
- `src/lib/server/services/images/` — making and changing pictures: the ComfyUI client and its fake, graphs, pixel guards, picture files, cards and takes, the image job.
- `src/lib/server/services/file-production/` — durable file jobs, exports, renderers, report pictures.
- `src/lib/server/services/knowledge/` — the knowledge store, uploads, retrieval, the library's rules.
- `src/lib/server/services/memory-profile/` — all profile memory (every `memory-*/` folder and `memory*.ts`): Hindsight delivery, the worker's lanes, self-repair, what Administration reads and does, recall, user-protected facts, and the old judge and consolidation.
- `src/lib/server/services/task-state/` — task continuity.
- `src/lib/server/services/read-aloud/` — read aloud's sessions: who may read a reply, the containment check, one reading per person, the replay, the idle end.
- `src/lib/server/services/url-provenance/` — ADR-0068: which addresses the app may fetch without a click.
- `src/lib/server/services/vision/` — what the chat model sees of an image: preparation, pixel budgets, who may receive pixels.
- `src/lib/server/db/` — connection bootstrap, schema, migrations; `src/lib/server/sandbox/` — the sandbox's security model; `src/lib/server/utils/` — shared server helpers.

Browser and shared:

- `src/lib/client/` — reusable browser `fetch` calls and the landing-to-chat handoff; `src/lib/stores/` — browser state; `src/lib/services/` — the stream protocol and browser stream transport.
- `src/lib/client/read-aloud/` — read aloud in the browser: the speech script, marks, the reading machine and controller, its language detector.
- `src/lib/shared/artifacts/` — shared artifact types, and where the board's rules live.
- `src/lib/components/` — design tokens, fonts, icons, scroll ownership, component contracts.
- `src/lib/components/chat/` — composer, message list, Mermaid (an untrusted source), what a turn made, the tool rows' words (the rule and where it lives).
- `src/lib/components/document-workspace/` — the side panel: dock width, tab memory, history entries.
- `src/lib/components/artifacts/` — card, rows, headers, popovers, Download; `canvas/`, `document/`, `history/`, `image/`, `takes/` (the picture and video cards' one shell) and `tour/` each keep their own file.
- `src/lib/components/drawings/` — the drawing kit: small drawn copies of real controls (words from their keys, Lucide icons, colours, fonts and shadows from tokens and sizes in design pixels, hidden from screen readers, spots a guide row lights), and the rule that a drawing follows its control.
- `src/lib/components/guide/` — the Feature Guide page: its content list and words, its six drawings, Try it and Show me, NEW, and the rule that every Show me spotlight has a marker on its real control and a line in the end-to-end spec.

Routes and tests:

- `src/routes/` — API routes; `src/routes/(app)/` — the app shell, page boundaries, announcements.
- `tests/` — the e2e harness and spec conventions.

Deploy:

- `deploy/speech-service/` — the read-aloud speech service on the GPU box: loopback only, nothing on disk, no reply text in logs; how to run its tests.

## Config And Environment

- Environment parsing:
  - [`src/lib/server/env.ts`](./src/lib/server/env.ts)
- Runtime merge and normalization:
  - [`src/lib/server/config-store.ts`](./src/lib/server/config-store.ts)
- Admin config route:
  - [`src/routes/api/admin/config/+server.ts`](./src/routes/api/admin/config/+server.ts)
- Admin user-management routes:
  - [`src/routes/api/admin/users/+server.ts`](./src/routes/api/admin/users/+server.ts)
  - [`src/routes/api/admin/users/[id]/+server.ts`](./src/routes/api/admin/users/[id]/+server.ts)
  - [`src/routes/api/admin/users/[id]/sessions/+server.ts`](./src/routes/api/admin/users/[id]/sessions/+server.ts)
- Settings loaders:
  - [`src/routes/(app)/settings/+page.server.ts`](<./src/routes/(app)/settings/+page.server.ts>)
  - [`src/routes/api/settings/+server.ts`](./src/routes/api/settings/+server.ts)
- Two-scope instruction resolution: [`src/lib/server/services/instructions.ts`](./src/lib/server/services/instructions.ts)

Notes:

- `env.ts` also owns `getDatabasePath()` for bootstrap-only DB path access.
- Title-generator prompt variants flow through `env.ts`, `config-store.ts`, and the admin system settings UI. Keep English/Hungarian base prompts and code-only appendices aligned across those layers.
- TEI endpoint/model tuning also flows through `env.ts` plus `config-store.ts`. Keep API keys env-only, and keep runtime overrides on the non-secret fields.
- `config-store.ts` remains the override-aware runtime config boundary. `getDatabasePath()` is for early DB/bootstrap code, not for general runtime settings reads.
- Context token limits (`MAX_MODEL_CONTEXT`, `COMPACTION_UI_THRESHOLD`, `TARGET_CONSTRUCTED_CONTEXT`) are admin-configurable. Their defaults and ratios live in `src/lib/model-context-defaults.ts`; read them through the getters in `config-store.ts` (`getMaxModelContext()`, `getCompactionUiThreshold()`, `getTargetConstructedContext()`), which apply admin overrides.

If you add a new runtime-configurable setting:

1. add env parsing/default handling in `env.ts` if it is environment-backed
2. add runtime normalization and override support in `config-store.ts`
3. expose it to the relevant settings/admin loaders and routes
4. update [README.md](./README.md) and [`.env.example`](./.env.example)

Do not:

- read directly from `process.env` or `env.ts` inside services that should respect admin overrides
- read `process.env.DATABASE_PATH` directly outside `env.ts`
- import override-aware runtime config into bootstrap code that only needs the DB file path
- document a config variable publicly without confirming it exists in real code paths
- add admin-configurable behavior in the UI without threading it through `config-store.ts`

## Known Traps

- If you touch chat send/stream behavior, you are changing a multi-file contract:
  - server route
  - `chat-turn/*`
  - browser stream consumer
  - related tests
- Admin settings can override env-backed defaults. A change that looks correct in `.env` may still be superseded at runtime.
- Auxiliary services such as title generation and context summarization should degrade gracefully. Do not make them hard dependencies of the core chat path unless that behavior change is intentional.

## Change Placement Guide

- New chat request/shared turn logic:
  - `src/lib/server/services/chat-turn/`
- New Normal Chat prompt/model/tool behavior:
  - `src/lib/server/services/normal-chat-context.ts`
  - `src/lib/server/services/normal-chat-model/`
  - `src/lib/server/services/normal-chat-tools/`
  - `src/lib/server/services/normal-chat-control-model.ts`
  - `src/lib/server/services/normal-chat-failover.ts`
- New admin-managed user account behavior:
  - `src/lib/server/services/user-admin.ts`
- New knowledge artifact or context behavior:
  - `src/lib/server/services/knowledge/`
- New artifact-family (Document/App/Canvas/Slides/File/Image/Video) behavior:
  - `src/lib/server/services/artifacts/`
  - `src/lib/components/artifacts/`
- New chat-generated file behavior:
  - `src/lib/server/services/chat-files.ts`
  - `src/lib/server/services/sandbox-execution.ts`
- New continuity or evidence-context logic:
  - `src/lib/server/services/task-state.ts`
- New profile-memory behavior:
  - `src/lib/server/services/memory-profile/` (native replacement; see ADR-0071); `memory-judge/` and `memory-consolidation/` are legacy-authority compatibility only
- New reusable browser API call:
  - `src/lib/client/api/`
- New client state transition:
  - `src/lib/stores/`
- New landing/chat handoff behavior:
  - `src/lib/client/conversation-session.ts`
- New environment-backed runtime setting:
  - `src/lib/server/env.ts` and `src/lib/server/config-store.ts`

## Commit and Push Discipline

- Commit in small, focused chunks. Each commit should contain one logical change — a single feature, a single fix, or a single refactoring — so that `git bisect` and `git revert` remain useful tools.
- Write commit messages that explain the *why*, not just the *what*.
- Never push to any remote branch without explicit user request. The local commit history is the source of truth until the user explicitly asks for a push.
- Do not batch unrelated changes into a single commit just because they happen in the same session.

## Build and Runtime Warning Discipline

- A clean build is a required invariant. `npm run build` must produce **zero warnings** from Vite, Svelte, TypeScript, or any compiler plugin.
- Every warning must be fixed or explicitly suppressed with a comment explaining why suppression is safe.
- In Svelte 5, `state_referenced_locally` warnings indicate a prop is being read inside `$state()` initialisation and will not react to future changes. When capturing an initial value is intentional, wrap the read in `untrack(() => ...)` to make the intent explicit and silence the compiler.
- Do not ignore warnings because the app "still works." Warnings are often early signals of stale data, missed reactivity, or future breaking changes.
- If a dependency upgrade introduces new warnings that cannot be immediately resolved, pin the dependency and file a tracked follow-up task. Do not leave unpinned warnings in the build output.


## Mandatory Verification

Default verification after meaningful changes (an agent runs the whole of it **once, at the end**: the owner's speed rule):

```bash
scripts/gates.sh agent <out-dir> --port <base> [--workers N] <the e2e specs you changed or added>
```

It runs the static gates (`npm run check`, `npx biome check src scripts tests`, `npm run check:migrations`, the admission queue’s Python tests (`deploy/hindsight/test_admission_*.py`), selected Vitest files, `npm run build`, `npm run check:artifact-chunks`, Fallow against its baseline) side by side, then your specs in full plus the `@smoke` tests of every other file, and prints one screen with each step's exit code, numbers and duration (about 4 minutes; vitest is most of it). `--skip a,b` leaves steps out (`check`, `biome`, `migrations`, `python`, `vitest`, `build`, `chunks`, `fallow`, `playwright`) and every other step runs, the build included, so skipping all but `build` is a build and nothing else. A run that skips every step exits 1 and says `nothing ran`: it checked nothing. A step that fails says why on its own line of the screen, a failed build with the first lines of its error report, and the steps that needed it say `not run: build failed`. While iterating, run the single commands: `npm run check`, `npm test`, `npm run build`. In a worktree use `npx biome check src scripts tests`, not `npm run lint` (it stops at the nested worktrees' biome roots).

Agent gates select unit tests through imports from changes since the merge-base with `origin/main` (override with `--base <ref>`) and include `// @always-run:` tests. Package, test setup, framework config or migration changes select the full unit suite. Use `--all-unit-tests` to request the full unit suite explicitly. A failed typecheck, lint, migration check, Fallow or build stops the remaining agent steps. Use `--no-fail-fast` to collect all independent failures. The release gate runs the full unit suite and lets all independent checks finish.

Name the specs that cover what you changed (they run in full; the `@smoke` set covers the rest of the app):

- chat send/stream behavior: `tests/e2e/chat.spec.ts tests/e2e/streaming.spec.ts tests/e2e/conversation.spec.ts`
- landing/chat draft handoff or composer behavior: `tests/e2e/chat.spec.ts tests/e2e/conversation.spec.ts`
- settings/admin/config behavior: `tests/e2e/settings-admin.spec.ts tests/e2e/login.test.ts`
- login/search/shell regressions: `tests/e2e/login.test.ts tests/e2e/search-modal.spec.ts`
- an artifact kind: its `tests/e2e/artifact*.spec.ts` files (the Document, App and Canvas ones are named by kind)
- seeing images (image attachments, the "Can see images" tick, what the model is sent of a picture): `tests/e2e/vision.spec.ts`
- making pictures (the `make_image` tool, the picture job, the card and the Image item, against the fake ComfyUI): `tests/e2e/images-pipeline.spec.ts`
- an Image (the picture card, the panel, History, Attach and marks in the composer, the Knowledge Base's Images chip): `tests/e2e/images*.spec.ts`
- asking the person (`ask_user`, the card, the folded line, the resume): `tests/e2e/ask-me-first.spec.ts`
- Memory (the Memory page, Administration's Memory page, the notice administrators get, a new account learning on its own): `tests/e2e/memory-*.spec.ts tests/e2e/admin-memory-*.spec.ts tests/e2e/home-memory-review-notice.spec.ts`
- read aloud (the speaker, the player, Read from here, the session routes, the speech script, Settings → Read aloud and the voice editor; a Document or a standard report read aloud in the side panel, the report's bridge): `tests/e2e/read-aloud.spec.ts tests/e2e/read-aloud-failures.spec.ts tests/e2e/read-aloud-voices.spec.ts tests/e2e/read-aloud-document.spec.ts tests/e2e/read-aloud-report.spec.ts`

Playwright runs against the **production build** (`npm run build` first, about 15 s alone; a build older than `src/` is refused before any server starts, and a build that does not hydrate stops the run in two seconds), with one server and one SQLite file per worker slot: slot N is Playwright's `TEST_PARALLEL_INDEX` N, served on `E2E_PORT + N` with `data/playwright-e2e-chat-wN.db` and its own seeded admin, so spec files run side by side without meeting each other's rows. `tests/e2e/e2e-env.ts` says what a slot is, `tests/e2e/global-setup.ts` makes the databases and starts the servers, `playwright.config.ts` points each worker at its slot. **Never run `npm run check` or `npm test` while `npm run build` runs** (both run `svelte-kit sync`, which rewrites `.svelte-kit/` under the build: it still exits 0 and the app it made does not hydrate); `scripts/gates.sh` orders them for you.

- **The release gate:** `scripts/gates.sh release <out-dir> --port <base>` is the complete check before pushing or deploying. It runs every static step, all Vitest tests, and all Playwright specs outside `tests/e2e/quarantine.json`. Every new spec joins automatically. Quarantine entries name the spec or test and give a reason. About fifteen minutes is the accepted Mac release timing. Ten minutes remains a stretch goal, and the timing warning is informational. Investigate regressions against the accepted timing. The gate summary and shared history record timing, worker counts and Mac conditions.

- A flaky test is a bug in the test or the app: find the cause (shared state, a measurement taken mid-animation: `waitForStableBoundingBox`, `waitForMotionToSettle`, `expectTopmost` in `tests/e2e/helpers.ts`). Never a blanket retry, a longer global timeout or a weaker assertion. A worker keeps its database from one spec file to the next, so state a spec sets (an admin override, a provider, the user's model, a language) is put back in that spec's own cleanup (`clearAdminConfig`, `deleteProvidersWithPrefix` in `helpers.ts`).
- Run a whole suite or many browser specs through `scripts/gates.sh`. Heavy steps share a Mac queue in the Git common directory across linked worktrees. The gate logs when it proceeds without the queue. Browser runs have at most eight workers and Vitest has at most six. When they overlap, they share at most eight worker slots and smaller hosts get fewer. Run a single test file directly.
- Only one e2e run per worktree at a time (they share the databases and `build/`); a second one is refused with the holder's process id.

Run these too when relevant:

- deployment/config/docs changes:
  - `npm run db:prepare`
  - keep `scripts/deploy.sh` and `npm start` aligned with the current DB migration story; deploys through that script should always run the idempotent `db:prepare` step before serving new code, and the production start command must not skip pending migrations
  - verify [`src/routes/api/health/+server.ts`](./src/routes/api/health/+server.ts) still matches docs and deploy expectations
- knowledge upload or extraction changes:
  - verify upload size expectations remain aligned with [README.md](./README.md) and deployment docs

## What Not To Reintroduce

- No new top-level `src/lib/server/services/*.ts` public boundary just because one file is getting large.
- No parallel memory subsystem beside `task-state.ts` (continuity) and the authority-gated profile-memory boundary. ADR-0071 authorizes the native Hindsight replacement under `memory-profile/`; legacy Judge/Consolidation remain only for migration/rollback accounts. Keep native extraction native and use the existing job engine.
- No duplicated route-specific chat execution logic.
- No new raw `sessionStorage` protocol outside `conversation-session.ts`.
- No direct env reads in override-aware runtime services.
- No general runtime migrations in app bootstrap. If production safety ever requires a bounded additive compatibility shim, keep it isolated in `src/lib/server/db/compat.ts`, document it in the README, and continue treating `npm run db:prepare` as the real migration path.
- No duplicate DB repository wrappers. (Per-table wrappers stay forbidden. ONE query-execution
  seam is permitted under [ADR-0059](docs/adr/0059-db-execution-seam.md) — owning *how* a query
  runs, not *what* is queried.)
- No stores that also become API clients.
- No monolithic catch-all service file that mixes unrelated concerns again.
- No revival of deleted legacy files just because they reappear as untracked leftovers after merges or agentic runs; verify git history before restoring anything outside the tracked graph.
- No new hand-crafted inline `<svg>` icon elements. All UI icons must come from `@lucide/svelte` (see Visual System rules).

## Doc Map

- [README.md](./README.md)
  - public setup, deployment, stack, env vars, operational caveats
- [AGENTS.md](./AGENTS.md) and the folder AGENTS.md files it lists
  - canonical engineering boundaries and placement rules
- Supplemental references
  - [deploy/README.md](./deploy/README.md)

If a supplemental doc conflicts with this file or the README, update the supplemental doc rather than copying the stale pattern back into the codebase.
