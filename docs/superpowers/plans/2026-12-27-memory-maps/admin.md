# Admin "Memory health" page: map and recommendation

Read-only map of src665 (665ff2985). Nothing was run except greps and file reads: no tests, no build, no server.
Marks: [F] = read in the code. [I] = inference. [R] = recommendation. [S] = from the sibling scratch file map/rootcause.md, not checked by me.
Short paths: MP = src/lib/server/services/memory-profile/, SET = src/routes/(app)/settings/, ADM = src/routes/(app)/admin/.

## 0. Corrections to the brief

1. [F] Restore hold is not per account. It is an environment switch for the whole process. In the web process it answers 503 to every route, health included (src/hooks.server.ts:256, :344). So the page can never show the web app's own restore hold. Only a worker process could report it, through its heartbeat `state`.
2. [F] "Memory off" is the person's own switch (`users.memoryEnabled`), not a fault. Turning it off cancels that account's jobs except `cleanup` and `source_cleanup` (MP/migration-policy.ts:388-393).
3. [F] There is no per-account operator pause today. There is only the box-wide HINDSIGHT_WORKER_ENABLED, the restore hold, and the person's switch.
4. [F] A blocked bank cannot always be repaired by Retry. `memory_bank_unpublished_facts` is retryable but never requeued by the app, and while the blocking chat stays unpublished each retry ends the same way. [S] For one production account the blocking chat's own failure is permanent (a merged edited statement), so neither Retry nor a resend is known to fix it until the root cause is fixed.
5. [F] The most common root code hides the reason: MP/delivery-runner.ts:1378-1405 turns any plain Error into `memory_preparation_failed`, retryable=false, with a constant message. [S] 32+ distinct errors end there. The page can only say "Something unexpected" until that code is split. This is the most valuable dependency of this page.

## 1. How Administration is built

- Guard: ADM/+page.server.ts:19-56. No user goes to /login (302); a non-admin goes to /settings (307).
- Index: ADM/+page.svelte. `SectionIndex mode="switch"` at :268. System items come from `SYSTEM_PAGE_IDS` at :62-69, with `count: dirtyByPage[id]` (unsaved settings). Users :70-76, Campaigns :77-82, five Analytics items :83-88. The System pane is always mounted and hidden (:270-285); Users mounts on first visit (:286-295); Analytics loads on demand (:239-256, :299-316). Test ids are `admin-section-<id>`.
- `SectionIndexItem` has `count` (src/lib/components/ui/section-index.ts:4-17); SectionIndex.svelte:503-507 draws it. Pass undefined, not 0.
- System pages: SET/_components/system/pages.ts:8-30 (general, models, aiTasks, integrations, limits, skills, advanced, diagnostics). `NAMED_PAGE_KEYS` maps config keys to pages; anything unmapped falls to Advanced (HINDSIGHT_URL, HINDSIGHT_WORKER_ENABLED, HINDSIGHT_CONCURRENCY: src/lib/config/admin-config-registry.ts:367-379).
- SET/_components/SettingsAdminSystemPane.svelte (38 KB) picks the page in an if/else chain, :1065-1190, with Diagnostics as the last `{:else}`.
- Settings links here from its "administration" index item, admins only (SET/+page.svelte:160-169). That item can also take `count`.
- Users: ADM/_components/AdminUsers.svelte owns state and actions, including lost access (403: toast, then /settings, :104-109). List in SET/_components/users/UsersList.svelte, sheet in UserDetailPanel.svelte, helpers in users-table.ts (`userLabel`, `userInitials`, `filterUsers`, `paginate`, `describeLastActive` :125, `formatCount` :144).

### Precedents for a status
- SET/_components/system/MineruStatusCard.svelte is the closest: fetches its own data through an injectable `load`, title + status chip + "Re-check", a warning Notice in words, `dl.sys-kv` facts, "Checked {time}".
- SET/_components/system/DiagnosticsPage.svelte: card, "Checked {time}", re-run button, SystemTabs, `table sys-table`, status chips. [F] It translates known details but passes unknown raw detail, config keys and `model.error` through in small mono. So codes beside words already happen on an admin page; codes alone do not.
- src/lib/components/chat/DegradedCapabilitiesBanner.svelte: admin-only band above the composer on Home and in chat. Polls every 5 minutes, dismissible per set of faults, links to Diagnostics. It covers the TEI embedder and reranker under `memory_context` (tool-health/registry.ts:355-370), not Hindsight.

### API and client patterns
- `requireAdmin(event)` (src/lib/server/auth/hooks.ts:149-160) first in every handler.
- GET cached, live check by `?refresh=1` (/api/admin/mineru-status/+server.ts) or by POST (/api/admin/tool-health). Follow mineru-status.
- Browser fetchers: src/lib/client/api/admin-system-health.ts uses `requestJson` and defensive normalisers. It is separate from admin.ts because many tests mock admin.ts by explicit export list.
- Polling: 60 s in SettingsAdminRoutingRegions.svelte:219; 30 s plus focus/visibility in BoschBikeNames.svelte:55-66; 5 min in the banner. Diagnostics does not poll.

### Legacy admin memory routes
- /api/admin/memory-recuration (POST): legacy, goes.
- /api/admin/memory-maintenance (POST) and /memory-maintenance-metrics (GET, DELETE): likely go. I found no UI caller for any of the three. Caveat [F]: services/memory-maintenance.ts also does embedding backfill, duplicate repair and dormant-family work, so removing the route is not the same as removing the service. The legacy-removal slice decides.
- Not legacy: tool-health, mineru-status, normal-chat-stability (no UI found), drain (used by deploy).

## 2. Data

### What SQLite answers now
Tables in src/lib/server/db/schema.ts: `memoryAccounts` :3348, `memoryBanks` :3380, `memorySourceRevisions` :3405, `memoryActions` :3578, `memoryDeliveryJobs` :3642, `memoryDeliveryAttempts` :3671.

| Item | Source | Needs heartbeat |
|---|---|---|
| Blocked account | `unpublishedChats` (MP/publication.ts:1186) with a chat whose `live` is false, or a later job failed `memory_bank_unpublished_facts` | no |
| Failed, never retried | jobs status=failed, `retryable`, error_code, completed_at | no |
| Queued that can never run | queued `source` job whose revision is missing or revoked, or whose epoch/control revision is behind the account (the checks in assertDelivery, MP/delivery-runner.ts:367-400), or whose bank is missing | no |
| Long-running / waiting | status=running with started_at; queued with a `native_*_waiting` code | no |
| Oldest queued | min(created_at) where queued | no |
| Last learned | max(completed_at) where kind=source, succeeded | no |
| Failed consolidation (job level) | codes `native_consolidation_incomplete`, `native_operation_failed` | no |
| Failed consolidation (per fact) | only Hindsight's list: pages of 100, returns text. On demand inside the repair only | no |
| Hindsight reachable / right version | `verifyCapabilities()` (MP/hindsight-client.ts:193-224) | no |
| Worker dead / old release / holding | heartbeat only. Attempts carry a worker id `<slice>:<host>:<pid>:<nonce>` (jobs/worker-identity.ts:34-75), which names no release | yes |

Fallback without heartbeat [I]: a due, claimable queued job older than N minutes while no memory job runs box-wide means "nobody is processing". If another account's job runs with a fresh beat, it is "waiting its turn", because the job limit is box-wide and an import can take days.
The web process's own worker switch says nothing about an account: production workers are separate per-account processes [I, from the runbook and operator-tools comments].

Traps:
- `cleanup` jobs hold the TENANT id in `user_id`. Join them through `memoryAccounts.tenantId`.
- `unpublishedChats` says a bank MAY be blocked; whether facts landed is Hindsight's to say (its own comment). Say "blocked" once a later job failed with the code, else "may be blocked".
- `verifyCapabilities` needs a tenant-bound client, and gives one code, `native_capability_mismatch`, for a wrong engine commit, extension or tenant binding. A typed reader must separate "wrong version" from "wrong account binding".

Cost [I]: a few grouped queries over memory tables only. `unpublishedChats` returns early when nothing is submitted and pending. Run it only for accounts with a failed or queued job. Cache the live probe about 60 s. I measured nothing.

### Never select
source `text`, `context`; action `text`, `previousText`, `intentJson`; published rows and overviews; job `errorMessage`, `checkpoint`, `retryState`; attempt `errorMessage`, `diagnosticsJson`; conversation titles; project names; bank base URLs and credential hashes. A `project:<id>` scope is shown as "a project", with no name.

### Operator tools (MP/operator-tools.ts)
All four refuse excluded accounts first, do a dry run unless `execute`, and return content-free step reports. None needs a backup; backups belong to label migration and config restore.

| Tool | Does | From a web request |
|---|---|---|
| `resendDelivery` :267 | Sends one failed chat again under a new operation id. With `deleteLanded` it first deletes the chat's document in Hindsight and waits for quiet | no: can wait up to 60 min |
| `reattachDelivery` :412 | Facts landed and bank quiet: marks the chat acknowledged and reopens it to publish | short, but calls Hindsight; same job as repair |
| `recoverConsolidation` :532 | Finds facts whose consolidation failed, recovers, consolidates, waits | no: up to 60 min |
| `drainMemory` :682 | Takes back stale jobs, retries each retryable failure once, runs the account | no: needs the worker switch, 60 min default |

scripts/memory-*.ts wrap these; scripts/memory-quality-report.ts is numbers-only but reads text in-process, so it stays a CLI tool.

### Failure codes, grouped into admin states
Keep this mapping in one shared file. Unknown codes fall to the last group.

| Plain state | Codes | Next action |
|---|---|---|
| Hindsight can't be reached | native_unavailable, native_capability_unavailable, native_backlog_limit, memory_unavailable | Check the service; retry after |
| Hindsight is set up wrong | native_capability_mismatch, native_config_invalid/_mismatch/_unconfirmed, native_unauthorized, memory_unauthorized, native_tenant_invalid/_unconfigured, native_binding_credentials_changed, native_destination_invalid, native_format_unsupported, native_preview_disabled, native_preview_input_invalid, memory_curation_model_not_local/_unavailable/_unconfigured, memory_curation_admission_required | Fix the setup; retry can't help |
| Learning is blocked by one chat | memory_bank_unpublished_facts | Repair |
| Waiting on Hindsight (normal) | native_retain_waiting, native_consolidation_waiting, native_retain_resubmit_due, native_bank_busy_waiting | None |
| Interrupted or took too long | native_operation_timeout, memory_worker_lost, native_capture_unstable, native_acknowledgement_unknown, native_cancelled, memory_cancelled, memory_meaning_check_interrupted | Retry |
| Hindsight couldn't finish sorting facts | native_consolidation_incomplete, memory_consolidation_incomplete, native_operation_failed | Repair (recover consolidation) |
| A chat couldn't be saved | native_retain_resubmit_failed, native_retain_cancelled, native_retain_left_facts, native_capture_too_large, native_not_found, memory_operation_identity_missing | Repair (resend or reattach) |
| A change the person asked for didn't finish | memory_edit_*, memory_dependency_*, memory_candidate_*, memory_action_*, memory_meaning_check_missing, memory_curation_incomplete, memory_curation_publication_held, memory_curation_unavailable, native_curation_scope_unresolved, memory_unchanged_source_*, memory_source_edit_protected_fact, memory_rejected_cleanup_pending, memory_restore_failed | Look in the log |
| A deletion didn't finish | memory_cleanup_*, and any failed cleanup / source_cleanup / Remove job whatever its code | Retry; never clear |
| No longer needed | memory_source_missing/_revoked/_withdrawn/_changed/_control_changed/_scope_changed/_unavailable, memory_control_changed, memory_scope_moved/_removed, memory_bank_missing, memory_historical_permission_changed, memory_legacy_authority_changed, memory_account_erasing/_missing | Clear |
| Nothing to learn | memory_no_facts, memory_no_observations | None |
| Something unexpected | memory_preparation_failed, memory_migration_*, memory_quality_*, the rest (corrupt, stale, conflict, fence, generation, predecessor codes) | Look in the log |

"A deletion didn't finish" is judged by job kind BEFORE code. It is a privacy matter and ranks high.
The grouping is my reading of names and call sites; the owner of each code should confirm it [I]. A test must enumerate the codes in the folder and fail on one that has no group.

## 3. The page

### Where [R]
Its own item "Memory" / "Memória" in the System group, just before Diagnostics, address /admin#memory.
- Diagnostics is a read-only tab page about configuration and tools. This page has people, a sheet and actions.
- Analytics is month-based usage.
- Cost: `count` on System items means unsaved settings today, so this item's count needs its own source; and SettingsAdminSystemPane must not grow. Put the page in its own component that fetches its own data, as MineruStatusCard does.

### Desktop, top to bottom
1. `SystemCard`: title "Memory", one sentence of health, chip (`chip chip--status chip--success|--warning|--danger`), "Checked {time}", `btn-secondary btn-sm` Re-check with RefreshCw.
   Headline: "Memory is working" / "{n} accounts need attention" / "Hindsight can't be reached" / "Hindsight is on the wrong version".
2. `Notice shape="card"` only for a box-wide cause (unreachable, wrong setup, workers on an old release). While it stands, accounts are not blamed one by one for the same cause.
3. `StatRow` of `Stat variant="tile"`: Need attention, Messages waiting, Messages failed, Oldest waiting.
4. Accounts: heading with `section-count`; `SegmentedControl` "Needs attention / Everyone"; `.search` in Everyone; `ul.list data-kit` with `button.list-main aria-haspopup="dialog"`, avatar, name, meta "Last learned {time}", ONE state chip, ChevronRight. Worst first. `.empty.empty--compact` "Nothing needs attention". 25 a page through `paginate`.
5. After the heartbeat: a line for workers, "All on this release" or "{n} on an old release".

### Phone
Same order in one column; tiles two by two; no table. The sheet is a phone sheet. Targets 44 px. Check Hungarian at 360 px.

### Account sheet
`DialogShell phonePresentation="sheet" scrollPanel maxWidthClass="max-w-[38rem]" titleVisuallyHidden`, as UserDetailPanel.
- Avatar, name, state chip.
- `Notice shape="inline"`: the main problem in words and what to do.
- `Stat` tiles: waiting, failed, learned in the last 30 days.
- dl rows: last learned, oldest waiting, memory on/off, worker last seen and release (after the heartbeat).
- Problems: one row per group with words, count and "since"; the code in small mono (`sys-xs sys-muted sys-mono-text`) beside the words, as Diagnostics does.
- Actions in the footer. Only actions that apply are shown.

### One state per account, worst first
Blocked > deletion didn't finish > worker stopped or on an old release* > not being processed > failed, needs a look > failed, can retry > stuck past both waits > being erased > waiting (Hindsight, or its turn) > learning > up to date > Memory off > not on Hindsight. (* needs the heartbeat)
"Not on Hindsight" disappears with the legacy system.

### Actions

| Action | Safe from the web? | Guard | Confirm |
|---|---|---|---|
| Retry failed messages | Yes. Engine `retry` per job (jobs/index.ts:95); the worker picks it up from SQLite | Only failed + retryable. Refuse while the bank is blocked or Hindsight is down. A second press does nothing (ledger.ts:1237-1273). Oldest first: [S] a late chat behind a newer one can fail with memory_candidate_curation_drift | No |
| Repair a blocked account | Only as queued work the account's worker runs, never inside the request | requireAdmin, the tester guard, current epoch, one repair at a time per account, tool's own checks (quiet bank, no facts under the document). Then the retry above | Yes: "Deletes what Hindsight kept from one chat and learns it again" |
| Clear dead jobs | Yes. Engine `cancel` (jobs/index.ts:75) | Only queued `source` jobs whose chat is gone or revoked AND `nativeSubmitted=false`. Re-check in the transaction. NEVER cleanup, source_cleanup or action jobs: they are deletions or edits the person asked for | Yes |
| Pause / Resume | Not today. Must not flip `users.memoryEnabled`: that is the person's consent and cancels their jobs | Needs a worker-level pause from the heartbeat design | Yes for Pause |

- [F] Never cancel a `source` job already sent to Hindsight: its writer is then no longer live, which is what blocks a bank.
- [F] jobs/one-writer.test.ts forbids writing job lifecycle columns outside the engine, so every action goes through it.
- [F] revokeSourcesAndQueue (MP/chat-delivery.ts:554-608) revokes and queues a cleanup but does not cancel the queued `source` job in that function. It would end `memory_source_*` if a worker claims it. So dead jobs are produced by normal chat deletion; the better fix is to cancel them there, with Clear as the leftover tool [R].
- Every action: POST, log admin id + account id + action + counts, return the refreshed account.

## 4. Telling the admin

[R] Smallest: extend the existing admin-only band (DegradedCapabilitiesBanner) with a memory line that links to /admin#memory. It already polls every 5 minutes on Home and in chat, and a new set of faults re-shows it after a dismissal. Add `count` on the Memory item in /admin.
- Feed it from an admin-only summary endpoint. Do NOT add Hindsight to the tool-health registry under `memory_context`: that snapshot also feeds hints to the chat model (normal-chat-tools/tool-health-hints.ts) and `/api/system/capabilities`, which any signed-in user can read.
- Browser push exists (services/browser-push.ts:140 `sendBrowserPushToUser`), but its opt-in is only offered in the composer for Atlas, so an admin may have no subscription, and something must watch for changes on a timer. Later, if wanted: the worker watchdog sends one push per new problem.

## 5. Data contract [R]

Server files, no new top-level service: MP/admin-health.ts (read model), MP/admin-health-codes.ts (code to group), MP/admin-health-actions.ts, MP/hindsight-status.ts (typed, cached probe).

```ts
type MemoryAccountState = "blocked" | "deletion_unfinished" | "worker_stopped" | "worker_old_release"
  | "not_processing" | "failed" | "failed_retryable" | "stuck" | "erasing" | "waiting"
  | "learning" | "up_to_date" | "memory_off" | "not_on_hindsight";
type MemoryProblemGroup = "unreachable" | "setup" | "blocked" | "interrupted" | "consolidation"
  | "chat_not_saved" | "change_unfinished" | "deletion_unfinished" | "not_needed" | "dead_queued" | "unexpected";
interface HindsightStatus {
  status: "ok" | "unreachable" | "wrong_version" | "wrong_setup" | "not_configured" | "not_checked";
  checkedAt: string | null; latencyMs: number | null;
}
interface MemoryAccountSummary {
  userId: string; name: string | null; email: string; state: MemoryAccountState;
  queued: number; running: number; failed: number;
  oldestQueuedAt: string | null; lastLearnedAt: string | null;
}
interface MemoryHealthReport {
  generatedAt: string; hindsight: HindsightStatus; needsAttention: number;
  totals: { queued: number; running: number; failed: number; oldestQueuedAt: string | null };
  workers: { total: number; stopped: number; oldRelease: number } | null; // null until the heartbeat
  accounts: MemoryAccountSummary[];
}
interface MemoryAccountDetail extends MemoryAccountSummary {
  memoryEnabled: boolean; learnedLast30Days: number;
  problems: Array<{ group: MemoryProblemGroup; codes: string[]; count: number; since: string }>;
  worker: { release: string; lastBeatAt: string; state: string } | null;
  actions: { retry: number; repair: boolean; clear: number };
}
```
Routes: GET /api/admin/memory-health (`?refresh=1` live probe, `?summary=1` for the band), GET /api/admin/memory-health/[userId], POST /api/admin/memory-health/[userId]/actions `{ action: "retry" | "repair" | "clear" }`. Name and email are already on the Users page.
`codes` are passed through only if they match the known list; anything else becomes "unexpected", so a stray message in error_code cannot leak.

Leak test: seed one account in every state, put a marker word in every column under "Never select", call all routes, assert the marker is in no response and no log line, and check response keys against an allow-list. Also assert 403 for a member and a redirect when signed out.

## 6. Tests

- New unit: code grouping (enumerates codes), state per account, dead-job rule, retry/clear refusals, cleanup jobs joined by tenant, leak test, route guards, normalisers, page and sheet component tests.
- Change unit: SettingsAdminSystemPane.system-health.test.ts and .mineru-status.test.ts mock the client API by export list, so a new fetcher in admin-system-health.ts would need adding there. A sibling admin-memory-health.ts avoids it. MP/seams.test.ts, memory-recuration.test.ts and tests/integration/english-request-purity.test.ts mention legacy pieces and belong to the removal slice.
- i18n: src/lib/i18n/settings.ts needs both languages. settings.test.ts checks key parity, but resolves used keys only for files in ANALYTICS_UI_FILES: add the new files to such a list. If the band changes, also src/lib/i18n/chat.ts.
- e2e new: tests/e2e/admin-memory-health.spec.ts with a phone case and Hungarian at 360 px, one `@smoke`; seed rows directly as memory-helpers.ts does and put them back.
- e2e change: page lists in settings-admin-system.spec.ts (PAGES), admin-system-screenshots.spec.ts:33-42, visual-battery.spec.ts:~340 and visual-battery/gap-states.mjs:~1007; phone sections in settings-admin.spec.ts:508. Check admin-control-layout and admin-pane-width.
- Kit rules: tests/integration/ui-kit-conventions.test.ts (`data-kit`, tokens, no own styles).
- Guide: I found no Administration entry in guide-content.ts, so probably none is needed [I]. A moved or changed band is not pictured there as far as I saw [I].
- Docs: MP/AGENTS.md, services/AGENTS.md, README, and the runbook docs/plans/hindsight-memory/migration-runbook.md.

## 7. Slices

| # | Slice | Owns | Depends on |
|---|---|---|---|
| A | Read model, codes, probe, types, leak test | new MP/admin-health*.ts, hindsight-status.ts | none; better after `memory_preparation_failed` is split |
| B | GET routes and fetchers | src/routes/api/admin/memory-health/**, client/api/admin-memory-health.ts | A's types |
| C | Page, sheet, words, index item | new SET/_components/system/memory-health/**, pages.ts, SettingsAdminSystemPane.svelte, ADM/+page.svelte, i18n/settings.ts | B's types; legacy removal finished |
| D | Retry and Clear | MP/admin-health-actions.ts, POST route, sheet footer | A, C |
| E | Repair | new job kind or requested action in the worker path (delivery-job.ts, delivery-runner.ts, maybe a migration) | the root-cause fix; owner of the delivery files |
| F | Band line and count | DegradedCapabilitiesBanner.svelte, i18n/chat.ts, ADM/+page.svelte | B, C |
| G | Worker states, old release, Pause if wanted | A's and C's files | heartbeat |
| H | e2e, screenshots, docs | tests/e2e/**, AGENTS.md files | C, D, F |

Cannot run in parallel:
- C with legacy removal: both edit i18n/settings.ts, system/pages.ts, SettingsAdminSystemPane.svelte (the legacy judge and consolidation model rows are on AI tasks).
- C, F and G with each other: ADM/+page.svelte and the page files.
- E with the root-cause fix and with the worker/heartbeat slice: delivery-job.ts, delivery-runner.ts, schema and migrations.
- C with the Memory pages redesign only if that also edits settings.ts.
A and B can start now, beside everything except a slice that renames codes.
