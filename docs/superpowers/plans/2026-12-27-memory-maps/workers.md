# Memory workers: automatic start for new accounts, automatic re-attach after a deploy

Code read: `src665` (origin/main, 665ff2985). Paths are relative to it. `S/` = `src/lib/server/services/`.
[OBS] = quoted to me from the server. [INF] = my inference. Everything else was read in the code. Nothing was run on the server, no test suite or build was run.

## 0. Recommendation

**Design A: the engine's built-in worker inside the app, plus a small per-account "lane" layer** (heartbeat, pause, fair turns, status).

- Nothing is left to re-attach: the worker is the app process, so every deploy, rollback and crash restart carries it.
- A new account is served because the claim reads the whole table, with no list of accounts anywhere.
- The lane layer is app code and does not care which process runs it. If staging shows memory work disturbing chat, the same code can run in design B's separate service later.

## 1. How the built-in worker works

| Topic | Behaviour | Evidence |
|---|---|---|
| Start | `init` calls `startJobs([memoryDeliveryJob, ...])`, not awaited. With the switch off, only an idle tick is armed ("Worker disabled by configuration") | `src/hooks.server.ts:295`; `S/jobs/scheduler.ts:704-735` |
| Switch | `hindsightWorkerEnabled && !hindsightRestoreHold`, read before every claim and every tick, live both ways | `S/memory-profile/delivery-job.ts:63-66,71`; `scheduler.ts:299-306,560-585` |
| Admin control | `HINDSIGHT_WORKER_ENABLED` is an admin-overridable, live key. **A DB override beats the env value** | `src/lib/server/config-store.ts:157,1210`; `src/lib/config/admin-config-registry.ts:373` |
| Limits | global = `hindsightConcurrency` (1), perUser = 1, counted over `running` rows, so they hold across processes | `delivery-job.ts:73`; `S/jobs/ledger.ts:449-471,529-538` |
| Claim | one immediate transaction, compare-and-set on `status='queued'` | `ledger.ts:439-605` |
| Lease | beat 15 s, stale after 120 s | `delivery-job.ts:74` |
| Lost attempts | boot: dead-worker sweep (same host, pid gone) requeues at once; stale sweep; follow-up sweep 120 s later; then a sweep per 30 s tick | `scheduler.ts:220-285,560-625,645-690`; `S/jobs/worker-identity.ts:109-126` |
| Shutdown | `stopJobs()` on `sveltekit:shutdown`: no new claims, timers cleared; the process exits 10 s later. A running attempt is left for the next boot | `hooks.server.ts:324-341`; `scheduler.ts:748` |
| Chat priority | not in the engine. Chat turns write `memory_foreground_leases`; Hindsight's admission gateway reads them through `/api/internal/memory-admission`. Same for any worker | `S/chat-turn/request-activity.ts:32-91`; `src/routes/api/internal/memory-admission/+server.ts` |
| Several processes | correct: claims are CAS and caps are counted over rows. Two workers never run the same job, nor two jobs of one account | `ledger.ts:439-452` |
| Every account? | **Yes.** The claim takes each user's first claimable job, up to 32 users, with no account filter | `ledger.ts:484-514` |

### Weak points found in the built-in worker

1. **Turns are not fair between accounts.** Heads are ordered by priority, then `created_at` (`ledger.ts:509`). An account with 200 older queued jobs goes first 200 times before a job queued later by someone else. Imports are already priority 10 (`S/memory-profile/imported-history.ts:30`), so this bites for ordinary backlogs. Today's seven separate pollers share the slot roughly at random [INF].
2. **Every restart costs the running job an attempt.** `memory_worker_lost` falls into the counted branch of `decideMemoryDeliveryFailure`, and the limit is 3 (`S/memory-profile/contracts.ts:29`). A long job that meets three deploys fails for good. This may explain part of the owner's failed jobs [INF: check `memory_delivery_attempts.error_code`].
3. **`HINDSIGHT_CONCURRENCY` above 1 does nothing in one process.** `drainLoop` awaits each attempt (`scheduler.ts:299-312,328-350`). The admin setting "Parallel Hindsight jobs" is misleading. Harmless at 1.
4. **During the deploy drain the worker keeps claiming.** The drain only gates chat streams (`S/chat-turn/active-streams.ts`). A job claimed then is cut by the restart.
5. **No limit on one attempt's total length.** The beat is on its own timer, so a handler that hangs holds the box's one slot forever. Native HTTP calls have timeouts (180 s, `hindsight-client.ts:238`) and waits are cut into 5-minute slices (`delivery-runner.ts:98`), so a hang is unlikely, but nothing would report it.

### What the scoped dispatcher adds, and whether it is still needed

| Dispatcher check [OBS] | Built-in equivalent | Still needed? |
|---|---|---|
| Per-account permit (user, email, tenant, epoch) | Every delivery re-checks account, epoch, bank, control revision and memory switch: `assertMemoryBankFence` (`S/memory-profile/revisions.ts:216-258`), `assertDelivery` (`delivery-runner.ts:364-398`) | No. It was pilot gating |
| `authority === 'hindsight'` | The fence refuses `legacy` (`revisions.ts:256`), allows `preparing` | No, once no account is `preparing` |
| Endpoint equals permit | Address must be on the env allowlist, private, no redirects (`S/memory-profile/private-endpoint.ts`, `hindsight-client.ts:624-672`) | No |
| No quarantine session | Quarantine work has its own switch | No, provided no session is open at cutover |
| `restoreHold === false` | In `memoryDeliveryEnabled()` | Already there |
| `concurrency === 1` | Counted cap | Already there |
| Config unchanged since start; `realpath(current) === release` | None | No. These two are what kill the workers on each deploy |
| Per-account stop | None | **Yes**: replace with lane pause |
| Source job's message and chat must exist (`scope.mjs`) | The delivery's own fence refuses it before anything is sent (`ensureConfiguredBank` runs the fence first, `S/memory-profile/bank-configuration.ts:63`) | No, and it causes the 27 stuck jobs (below) |
| Loopback-only network, read-only filesystem | None; the app needs the internet | Lost in A. The keys are no more exposed than now: the app already builds tenant clients for recall (`S/memory-context/native.ts:262`) |

**The 27 stuck jobs.** Deleting a chat revokes the source and queues a `source_cleanup` job, but never cancels the original `source` job (`S/memory-profile/chat-delivery.ts:536-606`). It relies on a worker claiming and failing it; `scope.mjs` never lets one. The built-in worker would claim these first (they are the oldest), and each would end `failed / memory_preparation_failed`, not retryable (`delivery-runner.ts:1378-1409`), with nothing sent. That unblocks them, but shows as 27 new failures. A stuck job whose chat *was* sent also holds its whole bank (`IN_FLIGHT`, `delivery-job.ts:47-60,96-108`), so its account's later chats may be waiting on it [INF: check `native_submitted` for the 27].

**Cleanup jobs.** After Clear Memory or account deletion, `cleanup` jobs are stored with `user_id = tenant_id` (`delivery-job.ts:345-400`), so they belong to no account. The built-in worker runs them. Whether `scope.mjs` does is unknown to me; check for queued `cleanup` rows. Any per-account design must have an owner for these.

## 2. Designs compared

| | A: built in + lanes | B: one repo-owned service + lanes | C: one unit per account |
|---|---|---|---|
| New account | served at once, no step | served at once, no step | needs something privileged to create a unit: a root path watcher or wider sudo |
| Deploy | same process as the app | `PartOf` + `WantedBy` on the app unit restart it, no new sudo | same per unit, and each new unit must be enabled |
| Worker dies alone | cannot, short of a bug in the loop | possible; needs `Restart=always`, heartbeat and alarm | the same, eight times |
| Isolation | a memory crash or heavy publish can touch chat, as for the five other job kinds already in the app | full | full |
| Resources | none extra | one more Node process running TypeScript through tsx | eight processes for one GPU slot |
| Security | tenant keys already in the app; no loopback jail | keeps the jail; keys in two processes | keeps the jail; web-to-root path is a real risk |
| Rollback | automatic with the app | automatic with the app | per unit |
| Root install | only to retire the seven units | plus one new unit per environment | plus a template and a root helper |
| New work picked up | at once (enqueue wakes the kind) | by polling: wakes do not cross processes | by polling |
| Admin setting changes | live | the service must re-read config itself (`refreshConfig` runs only in the app) | the same |
| Effort | small to medium | medium to large | large |

**"Their own workers."** A and B give each account its own lane: own turn, one job at a time, own pause, own heartbeat and status. No design gives real parallel work, because one GPU model runs one memory job at a time. The planner should tell the owner this plainly.

### systemd facts (for B, and for the cutover)

Checked in systemd v255's `transaction.c` and `systemd.unit` manual; the server's version is not known to me.

- `PartOf=app` turns an app restart into a **try-restart** of the worker: a worker that is already dead is **not** started.
- `Wants=` (from `WantedBy=app` in `[Install]`) is pulled in as a **start** job when the app restarts. So `PartOf` **and** `WantedBy=langflow-chat.service` together restart a live worker and revive a dead one, using only the existing sudo rule.
- `Requisite=` makes the start fail at once if the app is not up, and that is not a process exit `Restart=` acts on. Do not use it.
- `WorkingDirectory=.../current` is resolved when the process starts; a later symlink flip does not move a running process.

If B is ever chosen: `After=` + `PartOf=` + `WantedBy=langflow-chat.service`, `WorkingDirectory=<app>/current`, `ExecStart=/usr/bin/node --import tsx scripts/memory-worker.ts`, `Restart=always`, `RestartSec=10`, `StartLimitIntervalSec=0`, `ReadWritePaths=<app>/shared/data`, the current loopback-only and `NoNewPrivileges` lines; and an env-only role setting so that app and service never both claim, whatever the admin switch says.

## 3. Changes for design A

### 3.1 Engine (`S/jobs/`)

- `types.ts`, `scheduler.ts`: optional `onTick?(info: { workerId: string })` on a kind, called when the kind starts and on every idle tick while it is enabled, **before** the empty-queue early return (`scheduler.ts:586-592`). A throw is logged and ignored. This proves the memory loop is alive, where a separate timer would only prove the process is.
- `types.ts`, `ledger.ts`: optional `turns: "least-recent-user"`: after priority, order the per-user heads by that user's latest attempt (never served first), then age. Default order unchanged for the other kinds.

### 3.2 Memory (`S/memory-profile/`)

- New `worker-lanes.ts`:
  - `touchLanes(workerId)`: one statement that upserts a lane for every account with `authority='hindsight'`.
  - `pauseLane` / `resumeLane` (resume wakes the kind).
  - `readWorkerStatus()`: the model in section 4.
- `delivery-job.ts`:
  - `onTick: touchLanes`; `turns: "least-recent-user"`.
  - `claimable`: also require no paused lane for `jobs.user_id`. Cleanup rows carry a tenant id, so they are never paused.
  - `enabled`: also false while the app is draining. Move the draining flag to a small leaf module; importing `active-streams.ts` from here risks a new import cycle, which Fallow fails on.
- `delivery-policy.ts`: `memory_worker_lost` requeues without spending an attempt, at most 5 times per job (new `lost` count in the retry state). It must stay bounded: a job that crashes the process would otherwise loop.
- `chat-delivery.ts`: when a source is revoked, settle its queued `source` job in the same flow. Coordinate with whoever owns the stuck-message work.

### 3.3 New accounts

- `initializeNewMemoryAccount` (`migration.ts:1197-1216`) already writes account, control interval and personal bank inside the user-creation transaction (`S/user-admin.ts:318-331`). It returns early unless `HINDSIGHT_NEW_ACCOUNTS_ENABLED=true`. Remove the flag with the old system; also insert the lane row here.
- Bank and Hindsight tenant are created at the first delivery (`ensureConfiguredBank`; `deploy/hindsight/alfyai_tenant.py` provisions a schema on first use). No Hindsight call at sign-up, so an outage cannot block it.
- **This works only with master keys.** With static `HINDSIGHT_TENANT_KEYS`, a new tenant fails `native_tenant_unconfigured` (`hindsight-client.ts:619-623`). Check that production has non-empty `HINDSIGHT_TENANT_MASTER_KEYS` and `HINDSIGHT_TENANT_ACTIVE_KEY`.
- `scripts/seed-user.ts:57` and `scripts/seed-admin.ts:76` insert users directly and create no memory account. Fix both. `S/account-lifecycle/index.ts:395` inserts a detached system owner, which needs none.
- `migration-recovery.ts:160` and `migration-pending-rewind.ts:74` refuse to run while the worker or new-account flag is on. They act only on `preparing` accounts; confirm there are none, then remove them with the old system.

### 3.4 Status route

`GET /api/admin/memory-workers`, authorised like the drain route (admin session or the signing-key bearer token, `src/routes/api/admin/drain/+server.ts`), added to `PUBLIC_PATHS` (`hooks.server.ts:65`) so the bearer call is not redirected. Counts and ids only. Keep it out of public `/api/health`. The Admin page and the deploy script read the same route.

### 3.5 Deploy scripts

Re-attachment needs nothing here. Add verification:

- `scripts/deploy-lib.sh`: `verify_memory_workers <port> <sha>`: poll the route for up to 60 s with bounded curls, no `jq`, until it answers `"ok":true` for this release. Always returns 0.
  - ok: prints how many lanes are alive.
  - switched off by configuration: yellow line.
  - 404 (older release) or no signing key: skipped, with a line saying so.
  - otherwise: `deploy_warn` naming the accounts, repeated in red at the end.
- `deploy.sh` and `deploy-dev.sh`: step **10b**, after `trap - EXIT` (`deploy.sh:305`) and before the prune. Guard the call with `declare -F verify_memory_workers`: the library is sourced from the release being deployed, so a rollback to an older release has no such function and would abort under `set -e`. Add it to the stand-ins too.
- **Do not roll back** when only this check fails: chat is healthy and queued memory jobs are durable. Do not restart again either; that cuts live replies.
- The release's sha: `basename` of the process's real working directory, read once at start.
- Production runs `deploy.sh` from the app-root checkout, which a deploy never updates (`deploy/README.md:221-236`). The owner must refresh that checkout once to get step 10b. Re-attachment does not depend on it.

### 3.6 Safety net between deploys

1. App process dies: systemd restarts it (`Restart=on-failure` in the repo's unit; confirm the live unit) and the boot sweep requeues the lost job.
2. Loop stops while the app lives: the lane heartbeat goes stale; Admin shows it.
3. One attempt running over a threshold (suggest 45 min, to be checked against real attempt lengths) shows as "stuck running". Report only; do not kill it in the first version.
4. Optional: a browser push to admins when 2 or 3 lasts 10 minutes (`S/browser-push.ts` exists).

### 3.7 Cutover from the seven units

Overlap is safe at every point: claims are CAS with caps counted over rows, and a dispatcher that starts with the worker switch on refuses to run [OBS: its own assertion]. No job can be lost, because jobs are rows.

Read-only checks first:
- `HINDSIGHT_WORKER_ENABLED` in `admin_config` (an override of `false` would silently win over the env).
- Which env file sets the key for the app: `shared/.env`, or `/etc/alfyai-memory/production/app-runtime.env` loaded later.
- That the app's own unit loads the tenant env.
- Master keys present; no `preparing` account; no open quarantine session; what the 27 jobs and any queued `cleanup` rows look like.

Steps (R = needs root):
1. Deploy the release with the worker still off. The seven units stop on their own, as on every deploy. Settle the 27 jobs with that release's tool.
2. R: `systemctl disable --now` the seven units. Nothing runs memory from here until step 4; jobs wait in the queue.
3. Set `HINDSIGHT_WORKER_ENABLED=true` in the file that wins.
4. Restart the app. The boot sweep takes back any attempt a unit left behind (same host, dead pid).
5. Check the route: 7 lanes alive on this release, and one job finishing for a real account.
6. After a week: R: mask the units, then delete the permits, `/opt/alfyai-owner-memory-delivery` and `cc-repin.py`.

### 3.8 Rollback

- **Memory only:** turn the switch off in Admin. It stops before the next claim, with no restart.
- **Release:** the normal symlink rollback. The previous release has the same built-in worker and the same env, so memory continues; it ignores the lanes table, so a paused account would run again.
- **Back to the seven units:** worker off, restart, re-pin, enable. Possible only until step 6, and only while the engine functions the dispatcher imports keep their shape.

## 4. Heartbeat and status

No existing table covers it. Attempt rows carry `worker_id` and `heartbeat_at`, but only while a job runs, so an idle account looks the same as a dead worker. `memory_foreground_leases` is anonymous chat activity. `tool-health` is a live probe with nothing stored.

One new table; everything else is derived:

```sql
CREATE TABLE `memory_worker_lanes` (
  `user_id` text PRIMARY KEY NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `worker_id` text,
  `release` text,
  `seen_at` integer,
  `paused_at` integer,
  `paused_by` text,
  `created_at` integer DEFAULT (unixepoch()) NOT NULL
);
```

Expand-only migration, journal entry, and the table added to `requiredExistingTables` in `scripts/prepare-db.ts:39`. Cost: one statement every 30 s.

Derived per account from `memory_delivery_jobs` and `memory_delivery_attempts`: queued, due and waiting counts, age of the oldest due job, the running job with its phase and length, last success, last failure code, failed count (retryable or not).

States, first match wins:

| State | Rule |
|---|---|
| paused | lane paused, or the worker switched off |
| worker down | `seen_at` older than 90 s, or another release's |
| stuck running | one attempt over the threshold |
| blocked | due jobs that `claimable` refuses, nothing running, for over 15 min |
| failing | failed jobs since the last success |
| waiting its turn | due jobs while another account holds the slot |
| working / idle | otherwise |

"Blocked" is the state that would have shown the 27 stuck jobs. Tenant-owned `cleanup` rows need a separate "Clean-up" line, since they match no account.

`ok` for the deploy = worker enabled, and every native account's lane seen by this process on this release.

## 5. Staging

- Same code. Worker on only if staging's own env says so; otherwise step 10b prints one yellow line.
- **Staging must have its own Hindsight.** A copy of production's database pointed at production's Hindsight would let two apps write to the same banks. Use `HINDSIGHT_RESTORE_HOLD=true` for any restored copy (`deploy/hindsight/README.md`, "Restore hold").
- Without passwordless sudo the restart fails and prints the root command; the old process keeps running its own worker until someone restarts it. Design A adds no second restart to forget.
- Production's flip should follow a staging run with a large account while chatting, measuring event-loop delay and reply smoothness. That is the one real risk of A, and I have no numbers for it.

## 6. Tests

Existing:
- `scripts/deploy.test.ts`: mirror check (`:130`, `:1407`), drain and health steps executed in real bash, stand-in list.
- `S/jobs/scheduler.test.ts` (tick, boot sweeps, switch both ways), `enqueue-claim.test.ts`, `recovery.test.ts`, `worker-identity.test.ts`, `drain-user.test.ts`.
- `S/memory-profile/delivery-job.integration.test.ts` (claim conditions), `delivery-policy.test.ts`.
- `src/hooks.server.test.ts:411-437` (what `init` starts).

To add:
- Engine: `onTick` fires with an empty queue, not while disabled, and a throw does not stop the tick; fair turns with one large backlog; default order unchanged.
- Lanes: a new account is served with no other step; pause holds one account and not others, nor cleanup rows; deleting the user removes the lane; each state in section 4.
- Policy: a lost attempt is uncounted up to the bound, then counted.
- Drain: no memory claim while draining; claims resume when the drain is undone.
- Two processes (`bootSecondProcess`): never two running memory jobs.
- Route: 401 without auth, bearer accepted, no names or memory text in the answer.
- Deploy: step 10b executed with a fake curl for ok, stale, off, 404, no key and timeout; never a non-zero exit; library without the function.
- `create user` and both seed scripts give a native account.

## 7. Slices

| # | Slice | Owns | After |
|---|---|---|---|
| W1 | Engine: `onTick`, fair turns | `S/jobs/{types,scheduler,ledger}.ts` + tests, `S/jobs/AGENTS.md` | none |
| W2 | Lanes table, pause, status model, drain gate, uncounted lost attempts | `schema.ts`, migration + journal, `prepare-db.ts`, `worker-lanes.ts`, `delivery-job.ts`, `delivery-policy.ts`, draining leaf | W1 |
| W3 | Status route | new route, `hooks.server.ts` + test | W2 |
| W4 | Deploy check | `deploy.sh`, `deploy-dev.sh`, `deploy-lib.sh`, `deploy.test.ts` | route contract (W3) agreed |
| W5 | New accounts always native | `user-admin.ts`, `migration.ts`, flag in `env.ts`/`config-store.ts`, seed scripts, `.env.example` | W2; with the old-system removal |
| W6 | Settle source jobs of deleted chats; clear the 27 | `chat-delivery.ts`, operator tool | with the stuck-message work |
| W7 | Docs: README, `deploy/README.md`, `deploy/hindsight/README.md`, ADR-0071 note, cutover runbook | docs | W1-W6 |
| W8 | Cutover (owner or root) | server | staging run of all the above |

Not in parallel:
- W1 then W2: W2 uses the new engine options.
- W2 with any slice that adds a migration (the Admin page, the old-system removal): `schema.ts` and the journal need one owner at a time.
- W5 with the old-system removal: both edit `migration.ts`, `env.ts` and `config-store.ts`.
- W6 with the stuck-message slice: same files.

W4 can run beside W2 and W3 once the route's answer is fixed. The Admin page depends only on W3's answer.

## 8. Not known, to check on the server

1. Master or static tenant keys (blocks requirement (a) if static).
2. An admin override of `HINDSIGHT_WORKER_ENABLED`.
3. Which env file wins for the app, and that the app unit loads the tenant env (likely, since recall works).
4. The live app unit's `Restart=` and `TimeoutStopSec`.
5. Any `preparing` account, open quarantine session, or queued `cleanup` row.
6. How many of the 27 jobs have `native_submitted = 1`.
7. How often `memory_worker_lost` appears in attempts.
8. Whether staging has its own Hindsight.

## 9. Production answers to section 8 (2026-12-27)

- Master keys, not static. No admin override of `HINDSIGHT_*`. The app unit loads `current/.env`, then `alfyai-tenants.env`, then `app-runtime.env` (last wins, holds the switches).
- App unit: `Restart=on-failure`, `RestartSec=10`, `TimeoutStopSec=120`. systemd 257.
- Queued: account 2 one `source` on an already accepted, never-sent revision; account 3 six and account 8 twenty-one on revoked, never-sent revisions; Tester six `source` + one `provision`. No queued `cleanup` (9 succeeded).
- `memory_worker_lost`: 5 attempts (account 3: 3 jobs, account 5: 2 jobs).
- Successful `source` attempts in 14 days: 287, average 0.6 min, longest 6.5 min. App memory: 289 MB.
- Staging app (ai.dev) has **no** `HINDSIGHT_*` setting at all; its database has 6 users, 2 `legacy` memory accounts. A spare engine at the production version runs as `alfyai-memory-stage-gpu-hindsight-1` on 127.0.0.1:18894.
- 9 account schemas exist for 8 accounts: one schema has no current account (not explained).
