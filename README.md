# AlfyAI

AlfyAI is a self-hosted SvelteKit chat application for OpenAI-compatible AI workflows through the
Vercel AI SDK. It provides streaming chat with roughly 18 app-owned model-facing tools (web research,
routing/maps, file production, connected accounts, and more), a user-scoped knowledge base,
long-term memory kept in a private Hindsight service you run yourself, a Connections subsystem for
linking external accounts, and SQLite persistence — all in a single Node deployment.

## Stack At A Glance

- SvelteKit with Svelte 5 and Tailwind CSS 4
- `@sveltejs/adapter-node` for Node server deployment
- SQLite with `better-sqlite3` and Drizzle ORM
- Vercel AI SDK (`ai` v7) with OpenAI-compatible providers for Normal Chat
- OpenAI-compatible endpoints for chat, title generation, and optional context summarization
- Optional Hugging Face Text Embeddings Inference (TEI) endpoints for embeddings and reranking
- MinerU 4.1 or newer, run as a service of its own, for document/upload extraction and OCR
- Optional Sentry error monitoring and performance tracing

## Features

- **Streaming chat** over Server-Sent Events, with AI-generated conversation titles and project
  folders.
- **App-owned tools** — ~18 model-facing tools including web research and page fetch (`research_web`,
  `fetch_url`, when Parallel is configured), maps and routing (`map_route`), file production
  (`produce_file`, `run_python`), memory, image search, and connected-account tools. See
  [docs/architecture.md](docs/architecture.md#tools).
- **Atlas deep-research reports** — long-form, cited reports with selectable v1/v2/v3 pipelines. See
  [docs/atlas.md](docs/atlas.md).
- **Memory** — what matters from your chats, remembered per person and per project in a private
  Hindsight service beside the app. See [docs/configuration.md](docs/configuration.md#memory).
- **Connections** — link Google, Nextcloud, GitHub, IMAP, CalDAV, Immich, Plex, OwnTracks, and more,
  and expose their data to chat tools. See [docs/architecture.md](docs/architecture.md#connections).
- **Knowledge base and working documents** — file-backed uploads, a shared rich previewer, and
  version history. Uploads are extracted through MinerU; see [docs/uploads.md](docs/uploads.md).
- **Picture server** — `COMFYUI_URL` points Alfy at a ComfyUI server that makes and changes
  pictures. Leave it empty and picture making is off; Tool Health reports it as unconfigured when
  empty and degraded when the server stops answering `/system_stats`. `IMAGE_REFERENCE_CAP`
  (default 4, 1 to 10) is how many source pictures Alfy may hand the server for one image; each
  extra one costs the server about 2 GiB. Both are live settings on the admin System page. A
  picture's wait inside a chat turn is up to 100 s. Normal Chat model execution uses
  `REQUEST_TIMEOUT_MS` with a reserved closing budget (default 300 s total, 240 s working).
  The remaining working budget or an explicit Stop can end the picture wait earlier.
  Normal Chat bounds preparation, model execution and finalization with a 150 s meaningful-activity idle limit and the configured total deadline from admission, plus a 30 s finalization window: model execution ends at the deadline (`REQUEST_TIMEOUT_MS` is all the model time there is), and a reply that finished near it still has the window for the language call, the follow-up chips and the save, so it is saved instead of discarded. A finalization that hangs past the window ends in an explicit failure. If a database commit already started when the window expires, transport detaches while the durable receipt settles; plain send returns a scoped pending observation instead of inviting a duplicate retry.
- **Picture model switch** — `IMAGE_MODEL` picks the model that makes new pictures. `qwen` (the
  default) keeps the existing Qwen-Image-2.1 path unchanged: 1 MP, 4 MP print and transparent on
  `COMFYUI_URL`. `h3` uses MiniMax-H3-Image on `COMFYUI_H3_URL`: new pictures at 12 MP, and a
  change to a picture in its own shape with the short edge at 2048 px (about 4-7.5 MP for
  ordinary shapes, and quicker), with no transparent option, no 8 MP and no 16 MP; switch to Qwen
  when a transparent picture is wanted. Both URLs and the model are live settings in admin
  System > Integrations > Pictures, and a picture already queued keeps the model it was queued
  with. Leave `COMFYUI_H3_URL` empty and H3 pictures are off.
- **Video** — `COMFYUI_LTX_URL` points Alfy at a ComfyUI server running LTX-2.5; leave it empty and
  video making is off. A video take is its own job kind (one at a time, because LTX and H3 cannot
  be resident on the card together). A clip is one render at 1280x704 (704x1280 for a portrait
  still, both sides multiples of 32), 121 frames for 5 s and 241 for 10 s at 24 fps, sharpened and
  upscaled x2 before it is encoded. The clip is
  stored as an mp4 with a poster and a thumbnail, and the explicit-picture filter checks **every
  frame** of it before anything is kept: one pass writes the frames at the classifier's size and
  batches of 16 run on one session — 8 inference runs for a 5 s clip (≈3.7–4.2 s on the app host)
  and 16 for a 10 s one (≈7.0 s). The server needs `ffmpeg` and `ffprobe` on PATH. The person's
  motion idea can be rewritten first by an OpenAI-compatible chat server
  (`LTX_CAPTION_URL` + `LTX_CAPTION_MODEL`, optionally `LTX_CAPTION_API_KEY`) whose system message
  is ComfyUI's own LTX-2.5 image-to-video instruction; with no endpoint the idea goes to LTX as it
  is.
- **Read aloud** — `TTS_ENABLED` (default `false`) and `TTS_URL`, the speech service in
  `deploy/speech-service/` on loopback (`http://127.0.0.1:1920`). With either unset, no speaker
  appears and Settings has no Read aloud card. Both are live settings in admin System >
  Integrations. When it is on, every finished reply has a speaker, and Settings → Read aloud picks
  each language's voice and the default speed, makes personal voices (a built-in voice with five
  knobs and seven styles) and plays a short preview of each voice. Why it is built this way:
  [ADR-0070](docs/adr/0070-read-aloud-runs-beside-the-model.md). Deploying it (the box, the Apache
  streaming routes, switching it on and off): [deploy/README.md](deploy/README.md#read-aloud).
- **Explicit picture filter** — on for everyone by default (`IMAGE_EXPLICIT_FILTER_ENABLED`, a live
  setting in admin System > Integrations > Pictures; an admin can also exempt one person in Users).
  Alfy declines explicit picture requests, the server refuses a make_image prompt that plainly asks
  for one, and every finished picture (generate, edit, Another, retries) is checked on this server
  by a local classifier before it is stored: a picture that looks explicit is never shown or kept.
  The classifier is Falconsai/nsfw_image_detection (fp32 ONNX, 343 MB, run in-process on the CPU
  through onnxruntime-node, about 150 ms a picture; loaded on the first check and released after
  15 minutes without one). Its model file is pinned by SHA-256 and fetched into
  `data/models/picture-check/` by `npm run models:fetch` (the deploy scripts run it). Without the
  file the filter fails closed: pictures are held back as "could not be checked", and Tool Health
  reports `make_image:picture_check` as degraded.
- **Maps and routing** — inline map cards and self-hosted OpenRouteService routing with optional
  on-demand regions and GTFS transit. See [docs/routing.md](docs/routing.md).

## Quick Start (Local Development)

Requires **Node.js 22.x** (see `.nvmrc`).

```bash
# onnxruntime-node's install script would otherwise download 272 MB of CUDA
# libraries on linux-x64; the picture check runs on the CPU, which ships in the package.
export ONNXRUNTIME_NODE_INSTALL=skip
npm install
cp .env.example .env
# edit .env — at minimum set SESSION_SECRET and your MODEL_1_* endpoint
npm run models:fetch   # the explicit-picture check's model (343 MB, pinned by SHA-256)
npm run dev
```

Then create an initial account from the CLI:

```bash
# Creates a NORMAL user. The default credentials are admin@local / admin123,
# but the account role is "user" — the name is only a default, not an admin grant.
npm run seed

# To create (or promote) an ADMIN, use seed-admin with the --admin flag:
npx tsx scripts/seed-admin.ts --email=admin@example.com --password=secret123 --name="Admin User" --admin
```

There is no first-user auto-promotion — `npm run seed` never produces an admin. Once you can sign in as
an admin, ongoing account management lives in the app UI under `Settings > Administration > Users`
(create users, promote/demote admins, revoke sessions, delete users).

### Two-step sign-in recovery

Two-step sign-in is optional per account and can be turned off in Settings with a
current code or a backup code. If that is impossible — the phone is gone and the
backup codes are too, or `SESSION_SECRET` was changed and every stored secret is
unreadable — run this on the server, the same way `npm run db:prepare` runs there:

```bash
npm run auth:reset-two-step -- --email person@example.com
```

It deletes that account's second factor, its backup codes, any pending sign-in
attempt and every session of that person, and prints what it did. Everyone else
is untouched. An admin can do the same for another account in
`Settings > Administration > Users`; the script is the way back when the account
with the lost phone is the only admin's.

## Configuration

Configuration is environment-variable first, with selected values optionally overridden later in the
admin UI. The essentials:

Set `GOOGLE_CALENDAR_WRITE_REVIEW_USER_IDS` to the comma-separated internal AlfyAI user IDs permitted to request Google Calendar event editing for OAuth review. For general release, set `GOOGLE_CALENDAR_EVENT_EDITING_ENABLED=true` to offer the same opt-in to everyone. It defaults to false. With an empty review list and the switch off, existing grants remain usable and new write consent stays disabled. Each event change still requires confirmation.

- `SESSION_SECRET` — **required in production**: a server started with `NODE_ENV=production` refuses
  to boot without a real one (`openssl rand -hex 32`). It also derives the encryption keys for stored
  connection and provider credentials and for two-step sign-in secrets, so changing it makes those
  undecryptable. Outside production it falls back to an insecure built-in value and warns once.
- `MODEL_1_BASEURL`, `MODEL_1_API_KEY`, `MODEL_1_NAME` — the primary OpenAI-compatible chat model.
- `PARALLEL_API_KEY` — enables web research (`research_web` / `fetch_url`), image search (`image_search`, Fast mode) and Atlas.
- `PARALLEL_FREE_MONTHLY_USD` — server-wide Parallel spend every calendar month is free for
  (default `5`). Calls past it are billed to the user who made them.
- `DATABASE_PATH` — SQLite location (default `./data/chat.db`).

The complete reference — every variable, default, and caveat — is in
[docs/configuration.md](docs/configuration.md).

Normal Chat reserves a bounded output budget before preparing its context: the selected model's
positive max-token setting takes precedence, then the provider's positive output setting. If both
are absent or invalid, the app uses the room outside its default constructed-context target
(about 10% of the model context window: 820 tokens for an 8,192-token window). Existing preparation
clamps still apply. The effective cap is sent to the provider and retained for closing and resume;
reasoning settings are unchanged. This application fallback may differ from a provider's native
default; set an explicit output cap to override it. A continuation that cannot fit its complete
permitted context plus the retained reserve fails explicitly rather than dropping evidence.

The context is built to a target that leaves the rest of the request its room: the output reserve
above, the turn's tool catalogue (counted the way the completion engine counts it, so it follows the
connectors the person has on: 11,595 tokens with none and 16,529 with all nine in the default
configuration) and the engine's 4,096-token margin. A configured `TARGET_CONSTRUCTED_CONTEXT` that
already leaves that room is used as it is; one that does not (the default 90% on a 131,072 or
146,000 window, the built-in 262,144 slot's 235,929) is lowered for that turn, and the status the page
reads (the context target, the compaction threshold, the output budget) shows the number the context
was built to, not the configured one. A window that cannot hold the catalogue is still refused
before any provider request.

### Microsoft Teams

Use the existing Microsoft OAuth client and callback. Users choose Teams chats, channel messages and channel files separately. Selecting any Teams service uses Microsoft’s organizational sign-in endpoint. Personal accounts can still use Outlook and OneDrive through the existing sign-in flow.

Request delegated `Chat.Read` for chats. For channels, request `Team.ReadBasic.All`, `Channel.ReadBasic.All` and `ChannelMessage.Read.All`. Channel files require both discovery scopes plus `Files.Read.All`. Users can separately opt in to `ChatMessage.Send`, `ChannelMessage.Send` and `Files.ReadWrite.All` for the corresponding changes. Work or school administrators may have to approve the permissions under their tenant policy.

### Google Tasks

Enable the Google Tasks API in the same Google Cloud project as the Google connection. In Connections, select Google Tasks to read lists and tasks. To create, edit, complete or delete a task, select **Request Google Tasks editing** during consent, enable changes in the connection details, and confirm the change in chat. Tasks is optional for both existing and new Google connections.

### Google Drive pilot

Set `DRIVE_TEST_USER_IDS` to the AlfyAI user IDs permitted to connect Google Drive and enable the Drive API in the existing Google OAuth project. Users can request read access or separately opt in to manage their Drive files. Writes also require local permission and confirmation.

### Gmail pilot

Set `GMAIL_TEST_USER_IDS` to a comma-separated list of AlfyAI user IDs and enable the Gmail API in the existing Google OAuth project. Only those users can select Gmail while connecting Google. Gmail requests read-only access by default. Managing mail requires separate consent and enabling writes in Connections. The existing Google callback and credentials serve this flow.

#### Bosch eBike Flow for individual riders

Open **Settings → Connections → Bosch eBike Flow**. Each rider registers under **I am a user** in the [Bosch Data Act portal](https://portal.bosch-ebike.com/data-act) and creates their own Smart System client. Copy the Login URL and Redirect URI displayed in Connections into the Bosch registration. For an existing client, add the displayed hosted redirect URI. Enable the personal client in the [Flow portal](https://flow.bosch-ebike.com/data-act). In Connections, enter the client ID, choose the data to share, and select **Sign in with Bosch**. In Flow’s **Manage Access**, enable the client for each bike. Riders can change permissions later under **Manage bike access**.

Hosted setup works in the browser. AlfyAI stores the rider’s credentials encrypted and reads on demand. A rider with a paired helper can choose **Set up in AlfyAI** to move to hosted access. The existing helper remains paired until hosted sign-in succeeds.

**Optional private helper.** Riders who maintain their own helper can expand **Run the bridge yourself**. Register its loopback callback `http://127.0.0.1:47831/callback`. For an always-on installation, run one private server helper per rider using `deploy/bosch/alfyai-bosch@.service` and Node.js 22 or later. Install the released helper as `/opt/alfyai-bosch/alfyai-bosch.mjs`. In `/etc/alfyai-bosch/<instance>.env` set `ALFYAI_BOSCH_PORT` to a distinct loopback port and `ALFYAI_BOSCH_BROWSER_PORT=47831`. Enable and start `alfyai-bosch@<instance>.service`. The unit assigns a private state directory and service identity to that rider.

Before pairing with a third-party host, review the individual agreement in the Bosch portal. Section 1.1.3 calls for advance notice when engaging a third party. Confirm that the hosted setup meets the credential conditions in section 5.8. An unpaired helper can run without Bosch credentials.

The operator gives the rider access to their instance’s setup page through an SSH tunnel from browser port 47831 to that instance’s port. Read its initial setup URL privately from `/var/lib/alfyai-bosch-<instance>/rider/setup-url`. Starting the service rotates this one-time setup link. In **Settings → Connections → Bosch eBike Flow → Run the bridge yourself**, create the pairing key for that rider’s AlfyAI account. Enter the pairing key and that rider’s Bosch application details on their private setup page. Sign in with Bosch, review the fields, and authorize future questions there. Each rider must grant their own access.

While that service is available, a cycling question requests a new Bosch snapshot. Idle checks for questions do not read bike or ride data from Bosch. The server can answer from the last snapshot with its sync time if the rider’s helper cannot complete a fresh read. The summaries contain bike names and ride times and distances. Pairing again replaces that account’s upload key, and removing the connection removes its stored snapshot.


## Development

```bash
npm run check   # Type check with svelte-check
npm run lint    # Lint with Biome
npm test        # Unit/integration tests (Vitest)
npm run build   # Production build
```

Node 22.x is required. `npm run build` runs the Vite build and then patches adapter-node so the default
`BODY_SIZE_LIMIT` becomes `100M`.

<!-- The SSR CanvasEditor output imports @xyflow/system directly. Keep its exact version in
production dependencies so adapter-node externalizes that runtime boundary instead of rebundling
its D3 dependency graph and emitting upstream circular-dependency warnings. -->

## Testing

- **Unit / integration:** Vitest (`npm test`). A guard test,
  `src/lib/server/services/no-honcho.test.ts`, enforces that the retired external memory substrate
  stays out of the code.
- **End-to-end:** Playwright (`npm run test:e2e`) covers critical browser flows such as login, chat
  streaming, conversations, and admin settings. Playwright runs set `PLAYWRIGHT_TEST=1`, and the
  conversation-title endpoint returns `null` in that mode so browser tests do not depend on an external
  title-generation service. The suite runs against the production build (`npm run build` first), with one
  server and one SQLite file per worker (`E2E_WORKERS`, default 6; `E2E_SERVER=dev` uses `vite dev`
  instead). `npm run test:e2e:smoke` runs the ~25 `@smoke` tests across the main flows in about half a
  minute, and `scripts/gates.sh release <out-dir>` runs every gate (static checks, unit tests, build,
  the whole Playwright suite minus `tests/e2e/quarantine.json`, Fallow) and prints one screen, in about
  8.5 minutes on a 14-core Mac (it was 51 on `vite dev` with one worker).
- **Atlas report quality:** `scripts/atlas-eval.ts` measures and compares Atlas pipelines against a
  live deployment. See [docs/atlas.md](docs/atlas.md#report-quality-evaluation-scriptsatlas-evalts).

### Workspace Search's index

Long text (message bodies, the text of documents and files) is found through two full-text indexes
that triggers keep in step with every write (migration `1777140000145` builds and fills them during
`npm run db:prepare`). To check them against their tables, or refill them if they ever fall out of
step (a table restored by hand, say), run on the server:

```bash
npm run search:index
npm run search:index -- --rebuild
```

The check prints counts by row id and exits 1 when a row is missing or extra; the rebuild empties
both indexes and fills them again in one transaction (about a second for production's text), then
prints the check. Neither prints any text. `npm run db:prepare` (every deploy and every `npm start`)
runs the same count and refills a table whose index is out of step, with a `[prepare-db]` warning.

## Deployment

`scripts/deploy.sh` builds each deploy into its own immutable `releases/<sha>/` directory and cuts the
live service over with a single atomic symlink flip, then restarts the systemd unit and polls
`/api/health` (rolling back on failure). Every change deploys to **staging** first
(`scripts/deploy-dev.sh`) and is verified there before production. For host-managed `adapter-node`
runs, `npm start` runs `npm run check:migrations && npm run db:prepare && node build`, applying pending
Drizzle migrations before serving. `src/lib/server/db/compat.ts` also re-applies, at every start and
before the job engine starts, the idempotent rewrite of the document-extraction ledger's status words
that migration `1777140000115` made (the previous release keeps serving for up to two minutes after
`db:prepare` and writes the old words); it goes in the cleanup after production has run that release.
Full runbook, release layout, staging flow, and operational caveats are in
[deploy/README.md](deploy/README.md).

## Architecture

The Normal Chat completion ledger (`normal_chat_turns`, `normal_chat_attempts`, migration
`1777140000125`) stores content-free turn/segment identity, terminal outcomes, result references and
actual-attempt usage. `services/chat-turn/completion-lifetime.ts` integrates admission, attempt
registration, snapshot usage and terminal settlement with `services/chat-turn/turn-ledger.ts`.
Turn outcome/stop cause are recorded; per-attempt outcome/stop-cause fields currently remain null
because the snapshot interface supplies usage rather than those facts. Recording them remains open.
The ledger contains no model continuation or private prompt/evidence.
Rows cascade with their conversation and account; incognito remains untracked. Known attempt costs
use existing pricing and `usage_events` exactly once, including unsaved failures. Message analytics carries `turnSegmentId`; analytics owns association and billing writes, so terminal
settlement and message metrics can arrive in either order. Linked-message costs
are a read-time aggregate, ready only after the sealed attempt list has reconciled; unknown costs stay
nullable and pending. Legacy message usage retains its existing delayed-cost read contract.

AlfyAI runs as a single SvelteKit application with server routes, client UI, and SQLite persistence in
one repository. Server hooks validate sessions, load config overrides, and start optional schedulers; a
shared chat-turn pipeline handles request parsing, model execution over the Vercel AI SDK, tool calls,
memory/context updates, and persistence. Subsystems (Memory, Connections, MinerU extraction, maps
and routing, Atlas) sit behind server service boundaries. The full picture, with links to the relevant
ADRs, is in [docs/architecture.md](docs/architecture.md).

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — what changed in each release, and upgrade notes
- [docs/configuration.md](docs/configuration.md) — complete environment-variable reference
- [docs/architecture.md](docs/architecture.md) — architecture and subsystems
- [docs/atlas.md](docs/atlas.md) — Atlas deep-research pipelines, tuning, and evaluation
- [docs/routing.md](docs/routing.md) — maps, `map_route`, on-demand regions, and GTFS transit
- [docs/uploads.md](docs/uploads.md) — MinerU extraction, accepted formats, and host setup
- [deploy/README.md](deploy/README.md) — deployment runbook and operations
- [docs/adr/README.md](docs/adr/README.md) — architecture decision records
- [AGENTS.md](AGENTS.md) — agent-facing codebase guide

### Native Memory editing model

The Hindsight replacement uses `HINDSIGHT_CURATION_MODEL` for deliberate edits and removals only. Set it to an existing enabled local model binding whose endpoint is `HINDSIGHT_URL/ext/alfyai/inference/v1` (the shared background admission gateway) (`provider:<provider-id>:<model-id>`, or an explicitly configured `model1`/`model2`); the admin Memory editing model setting overrides the environment. It defaults to unset, so missing/disabled configuration fails honestly instead of selecting a paid fallback. Both provider resolution and the outgoing transport enforce the gateway endpoint; redirects are prohibited. Native Hindsight extraction has its own service-side model configuration. Enabling a worker or configuring this field does not enroll or migrate real users.

For a server-only curation binding, leave `HINDSIGHT_CURATION_MODEL` unset and load `HINDSIGHT_CURATION_GATEWAY_MODEL` with the gateway’s exact model name and `HINDSIGHT_API_HTTP_INFERENCE_KEY` with its paired inference key. The app derives the endpoint from the approved Hindsight URL and lists no additional chat model. An explicit admin Memory editing model takes precedence. Remove the gateway model setting to turn off the dedicated binding.

### Native Memory

Review-only draft extraction additionally requires `HINDSIGHT_QUARANTINE_ENABLED=true` in the app and `HINDSIGHT_API_ENABLE_DRY_RUN_EXTRACT=true` on the private native deployment. Both default to off in the AlfyAI configuration. Draft extraction cannot enroll an account or publish a memory.

The replacement uses a private, pinned Hindsight service for native extraction and consolidation. AlfyAI owns authenticated tenant/scope routing, immutable source revisions, deliberate edit/remove intent, job delivery and coherent published UI generations. Personal memories may be used in every chat; project facts stay inside their project. Project awareness outside it is an explicit minimal disclosure, not permission to recall the project's contents. The app's own worker serves every account on Hindsight, so a new account needs no step of its own; enabling it moves no account from the old Memory, whose tables remain for controlled migration and rollback.

When Memory is on, eligible earlier chats can contribute to Memory without a separate setting. Migration preserves recorded declines, periods when Memory was off, and reset, withdrawal and project boundaries. For earlier messages admitted by the default, the service receives only the eligible user-authored message. Chats imported from a ChatGPT export count as earlier chats, judged by their own dates under the same rules (a recorded decline, periods when Memory was off and a past Clear Memory apply by that date): only the person's own messages can reach Memory, never ChatGPT's replies, and neither a message the export gives no time nor the copies an import makes of ChatGPT's branches counts. An account already on native Memory takes up the chats just imported, queued behind the person's own Memory work, and memory maintenance or switching Memory back on catches up any it missed, chats imported before this rule included; a message a removal or an edit touches waits for an operator's preparation (`scripts/memory-backfill.ts`), and a deleted chat is never taken up again.

`HINDSIGHT_NEW_ACCOUNTS_ENABLED` is an environment-only switch, default true, read through runtime config. A newly created account starts on native Memory: native authority with an opaque tenant and known memory interval, made in its account-creation transaction, whether Administration, `npm run seed` or `scripts/seed-admin.ts` creates it. Existing accounts are not affected. This switch is independent of worker pause; a native outage never silently switches users back to legacy. Only an explicit `false` keeps new accounts out of native Memory (a rollout pause).

See [private service setup and operational boundaries](deploy/hindsight/README.md). `HINDSIGHT_URL`, `HINDSIGHT_WORKER_ENABLED` (default false), and `HINDSIGHT_CONCURRENCY` (default 1, app job concurrency) pass through runtime config. The deployment's `HINDSIGHT_URL` and optional comma-separated `HINDSIGHT_ALLOWED_URLS` pin the permitted private destinations, including stored bank bindings. `HINDSIGHT_TENANT_MASTER_KEYS`, `HINDSIGHT_TENANT_ACTIVE_KEY`, `HINDSIGHT_TENANT_KEYS` (static compatibility), `HINDSIGHT_ADMISSION_KEY`, `HINDSIGHT_OVERNIGHT_IDLE` and `HINDSIGHT_RESTORE_HOLD` are environment-only. The restore hold blocks app HTTP and startup workers during isolated backup verification. The default tenant extension automatically provisions opaque authenticated tenant schemas. Keys never belong in browser/admin settings. Native inference and deliberate edit/remove calls share a bounded private proxy: daytime one, explicit healthy idle ceiling six. Job concurrency is not model concurrency. Already admitted background calls finish during a downshift, and failed activity tracking degrades chat gracefully. Native recall shares each chat's memory space: `MEMORY_RECALL_CORE_PERCENT` (default 25) is kept for the person's basics and, in a project chat, `MEMORY_RECALL_PROJECT_PERCENT` (default 50) for that project's own memories; what the message is about fills the rest. Both are admin-overridable; if they add up to more than 100, the project's share fills first. Entries age at read time: a temporary entry counts as earlier `MEMORY_TEMPORARY_EARLIER_DAYS` (default 21) after the later of its last mention and its event, and an ongoing one goes quiet after `MEMORY_ONGOING_QUIET_DAYS` (21) and earlier after `MEMORY_ONGOING_EARLIER_DAYS` (90) without a new fact; lasting entries and anything the person added or edited never age. Earlier entries are not brought up on their own, only when a message is about them. All three are admin-overridable whole days from 1 to 3650. A message is about an Earlier entry that ranks in its bank's top three when the reranker (`TEI_RERANKER_URL`, one call a turn, at most 500 ms) scores the person's own words against it at or above `MEMORY_EARLIER_RERANK_MIN` (default 0.002), or at or above `MEMORY_EARLIER_RERANK_WORD_MIN` (default 0.0005) when the message also shares a significant word with it; both are admin-overridable decimals from 0 to 1. With no reranker, a timeout or an error, the word rule alone decides and the turn goes on. A Memory job waits for Hindsight's own operation state instead of a fixed three minutes: `MEMORY_RETAIN_WAIT_MINUTES` (default 30) for a retain and `MEMORY_CONSOLIDATION_WAIT_MINUTES` (default 60) for a consolidation or the bank's quiet, in all across its attempts; waiting spends none of the job's attempts. Both are admin-overridable whole minutes from 1 to 1440.

No native pipeline performs the legacy nightly persona rewrite. Existing legacy account scheduling/data remains only behind its authority gate until migration and rollback retirement are separately approved. The replacement does not import unreliable old extracted facts: per-user chat backfill follows the agreed opt-out/history policy and explicit migration plan. Service health alone does not prove local-model readiness or semantic acceptance.
