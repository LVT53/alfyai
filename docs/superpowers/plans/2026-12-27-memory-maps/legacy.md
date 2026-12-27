# Legacy memory removal: code map

Read from `origin/main` 665ff2985 (`/private/tmp/claude-501/s/266048759464/scratchpad/src665`). Paths are repo-relative; `mp/` = `src/lib/server/services/memory-profile/`.
**[V]** = verified in code or by running it in scratch. **[I]** = inferred. **[P?]** = needs a read-only check in production; I contacted no server.

## 0. Headlines

1. The branch is reusable. Its removal commits resolve onto main with small conflicts. The resolved tree gave svelte-check 0/0 after two one-line fixes, and 72 of 73 executed test files passed. The one that failed is the fresh-start backup test, which has to be redone anyway. [V]
2. The branch's Tester tool cannot run on production: it refuses `authority=preparing`, which is the Tester's state. [V]
3. Legacy rows are load-bearing for migrated accounts. `assertAuthoredMigrationSourceCurrent` re-reads `memory_profile_items` / `memory_review_resolutions` for each authored migrated source. Dropping those tables first makes such sources throw `memory_source_changed`. [V code; how many sources: P?]
4. `migration.ts` has one runtime use left, `initializeNewMemoryAccount`. The branch kept the file for "history inclusion", but that route now answers 410. [V]
5. `inspectMemoryMigration` is live for native accounts (ChatGPT-import take-up and its delivery check). It must be replaced, not just deleted. [V]
6. Quarantine migration 137 put triggers on `messages`, `conversations`, `memory_accounts` and others that write to the quarantine tables. Drop the triggers in the same migration as the tables, or ordinary message/conversation updates that fire them fail. [V triggers; failure I]

## 1. Can the branch be reused? Yes, by cherry-pick

Branch `claude/memory-part-5-retire-legacy` (05f79fa4f), merge base 13490590f, **13** commits (the brief said 14), 146 files, +2306/-25269.

### Whole-branch merge-tree: 16 conflicts [V]

| File | Resolution |
|---|---|
| `.fallow/baseline.json` | take main's |
| `.fallowrc.json` | main's entries (quality-report, quality-judge, workspace-search-speed, probe); drop entries of deleted scripts |
| `AGENTS.md` | main's baseline sentence |
| `src/lib/server/services/artifacts/comments.test.ts` | main |
| `src/lib/server/services/chat-turn/context-selection.ts` (2 hunks) | drop `applicableScopes`; **keep main's `params.allowPersonalData === false ? null :` guards** (privacy) |
| `src/lib/server/services/home-summary.ts` (2 hunks) | main's comment without `usesNativeMemory`; `Promise.all` of weekly/running/projects |
| `mp/AGENTS.md` | one paragraph by hand |
| `mp/migration.integration.test.ts` | branch side |
| `src/routes/(app)/settings/_components/SettingsAdminSystemPane.model-fallback.test.ts` | branch's test in main's `rerender` style |
| `tests/integration/english-request-purity.test.ts` | keep main's `conversations.ts` line; drop control-model and comments lines |
| modify/delete: `scripts/memory-backfill.ts`, `home-summary.memory-review.test.ts`, `knowledge-memory-read.ts`, `memory-control-model.ts`, `memory-judge/index.test.ts`, `mp/migration-recovery.ts` | delete |

Breakage git does not show [V]:
- `src/lib/server/services/normal-chat-model/local-helper-provider.ts` (~76-80) lists `MEMORY_JUDGE_MODEL`: remove the key.
- `src/routes/(app)/knowledge/+page.server.ts:7` imports `countVisiblePersonalMemory`, which the branch's new `memory.ts` does not export. It lives in `mp/native-read.ts:216`: re-export it.

Scratch results (`map/resolved/`) [V]: svelte-check 0 errors, 0 warnings (needs `NODE_OPTIONS=--max-old-space-size=6144`). Targeted vitest on Node 22: 1513 passed, 4 failed, 4 skipped. All 4 failures are in `scripts/memory-fresh-start-cli.test.ts`; the backup check returns `backup_secret_bundle_missing` because main now also requires the secret bundle. No build, e2e or full suite was run. That tree also contained the premerge and fresh-start commits; the exact cherry-pick subset below was not built.

### Per commit

Conflicts are for each commit replayed alone onto main; in sequence some disappear.

| Commit | What | Conflicts alone | Verdict |
|---|---|---|---|
| ec855a882 | premerge check | .fallowrc | Drop. It would print `blocked` (one account preparing) |
| 5a34d15ad, 3347e9a98, 05f79fa4f | Tester's fresh start | .fallowrc, runbook, mp/AGENTS; scripts modify/delete | Redo by hand (section 5) |
| 1f4a58e08 | new accounts native | none | Cherry-pick first |
| bee06b630 | judge, consolidation, recuration | comments.test, context-selection, 3 modify/delete, english-request-purity | Cherry-pick + local-helper-provider fix |
| fc871334e | legacy settings | model-fallback test | Cherry-pick |
| 8cebd728e | projection read side | .fallowrc, home-summary(+test), seams.test, locality-raw-never-leaves.test | Cherry-pick + re-export fix |
| 1f43756fc | migration CLI, recovery, rewind | .fallowrc, 2 modify/delete, migration.integration.test | Cherry-pick |
| c73548b39 | projection write paths | seams.test | Cherry-pick |
| a3f577bfd | docs | none | Cherry-pick, then reread against current docs |
| d258290bb | Fallow baseline | baseline, AGENTS | Obsolete: main already remade it (1 cycle) |
| fb14f9529 | runbook note | not simulated | Obsolete |

**Recommendation:** a fresh branch from main; cherry-pick 1f4a58e08, bee06b630, fc871334e, 8cebd728e, 1f43756fc, c73548b39, a3f577bfd in that order. Do not merge the branch: that brings the obsolete commits. Do not rewrite by hand: about 25k deleted lines are already sorted.

## 2. Legacy on main that the branch does not cover

- `MEMORY_JUDGE_MODEL` in local-helper-provider; `countVisiblePersonalMemory` in the knowledge loader (above).
- `mp/quality-report.ts`, `mp/quality-judge.ts`, `scripts/memory-quality-report.ts`, `scripts/memory-quality-judge-check.ts`: use the migration guard, `authority`, migration contexts and `memory_history_choices` (quality-report 1177-1182).
- `mp/label-relabel.ts` and the CLI's `--relabel`; bank config 3 and the restore to 2.
- Not touched by the branch, still mention legacy:
  - `src/lib/server/services/memory-types.ts`, `src/lib/memory-profile-types.ts` (mostly legacy shapes; the latter's only importer is the former)
  - comments: `normal-chat-control-model.ts:48`, `memory-context/sanitize.ts:8`, `mp/imported-history.ts:336`
  - `CONTEXT.md` 360, 516, 528, 548; `docs/architecture-deepening-slices.md:1456`
  - `scripts/seed-campaign-data.ts` 28, 236, 262, 284 (writes legacy rows)
  - `tests/e2e/everyday-redesign-screens.spec.ts:830`; fixtures in account-lifecycle, privacy-controls and context-access-regression tests
  - `docs/plans/hindsight-memory/{paired-migration-rehearsal,integrated-native-benchmark}` import migration/judge code
- Import graph of the resolved tree: no other dangling non-test import. [V]

## 3. What the branch keeps

### 3a. Live: move or replace first

| Piece | Live use | To remove it |
|---|---|---|
| `initializeNewMemoryAccount` `mp/migration.ts:1197` | `user-admin.ts:330` | move to a small file or `revisions.ts` |
| `setMemoryEnabled` `mp/migration-policy.ts:244`, `accountFor` :25 | settings/preferences route | move; `accountFor` creates rows with the column default `legacy` |
| `inspectMemoryMigration` `mp/migration-progress.ts:314` | `mp/imported-history.ts:382` (after import, memory on, maintenance); `mp/delivery-runner.ts:388` | write a native "imported history inventory": eligibility, native curation, fork/branch/date/scope rules; no manifests or holds |
| `knownQuarantineWithdrawal` `mp/quarantine-policy.ts:121` | through that inventory: keeps out imported messages quoting something once forgotten | move with the inventory; its data is legacy rows (3d) |
| `assertAuthoredMigrationSourceCurrent` `mp/revisions.ts:638` | currency check of authored migrated sources | detach the data first (3d) |
| `verifiedMigrationAuthoredWording` `mp/publication.ts:1657-1690` | exact wording at publication; reads `memory_profile_items` | same |
| `policy-screening.ts` via `memory-context/history.ts:175` | hides past chats quoting legacy deleted/suppressed statements | decision D3 |
| `labels-verified.ts` | `bank-configuration.ts:84-97`, knowledge loader | after configs 1/2 go |
| `migration-guard.ts` | `operator-tools.ts`, `quality-report.ts` (others are rollout tools) | decision D6 |

Keep as data compatibility for migrated accounts; rename at most:
- publication's `migrationExactWording(Family)`, `migrationSelectiveArchivedHash` (:2022), `migration_edit` / `migration_remove`, approved-observation helpers
- `mp/scope-history.ts`, `mp/history-eligibility.ts`, `nativeCurationForMigration` (`mp/curation-lineage.ts:344`)
- the `context.migration` checks in `revisions.ts` (~425-488) and `delivery-runner.ts` (~902)

### 3b. Dead once no account is `preparing`

- The rest of `mp/migration.ts`: prepare, cutover, restart, unlocated approval, rollback. `prepareMemoryMigration` is reached only from the CLI, rewind, restart and `recordHistoryImportChoice`, which has no production caller: POST `api/knowledge/memory/history-import` answers 410 `history_choice_retired`. [V]
- `mp/migration-observation-proof.ts` (982 lines); `settleMemoryMigration` (called at delivery-runner :1411).
- `mp/delivery-runner.ts` ~757-893 and ~1317-1341; the `migrationRewind` clause in `mp/delivery-job.ts:110-112` [P?: no manifest carries it].

### 3c. Dead rollout code with its own precondition

- **Quarantine**: `mp/quarantine{,-policy,-worker}.ts`, `MemoryQuarantineReview.svelte` (mounted at `KnowledgeMemoryView.svelte:1042`), route `api/knowledge/memory/quarantine`, `hooks.server.ts:257-260`, client calls (`client/api/memory.ts:332-390`), types (`src/lib/memory-types.ts:210-234`), `extractDrafts` (`mp/hindsight-client.ts:317`), job kind `quarantine_extract` (delivery-runner 543-552), `HINDSIGHT_QUARANTINE_ENABLED` (`env.ts:793`), compose `HINDSIGHT_API_ENABLE_DRY_RUN_EXTRACT`. Sessions were only opened by the backfill CLI. Precondition: `knownQuarantineWithdrawal` moved; no open session or draft [P?].
- **Label migration**: `mp/label-migration.ts`, `mp/label-relabel.ts`, `mp/fact-classifier.ts`, `scripts/memory-label-migration{,-cli}.ts`. No runtime caller; all labels verified, so removable now.
- **"list" layout**: `MemoryList.svelte`. Shown only when `labels_unverified_epoch` equals the epoch. Only a pending config-1 bank (`created_by_previous_release`) can set that again on a verified account, so it goes after configs 1/2. **`fetchMemoryPage` / `listMemory` / GET `api/knowledge/memory` stay**: the subjects layout uses them for status, search and the count (view 395, 417) and to find a row (603). [V]
- **Configs 1/2**: `mp/bank-config-restore.ts` and its script, the old-version branches of `ensureConfiguredBank`, `LEGACY_UNKNOWN` uses (delivery-job :381, delivery-runner :493). 12 banks are still on 1; a bank upgrades only when a job touches it. Job kind `provision` (delivery-runner 554-575) runs exactly `ensureConfiguredBank`, so one such job per old bank finishes the upgrade without new delivery code; its only enqueuer today is `migration.ts:364`. Config 3's text is built from the older constant (contracts ~224-271): inline it. Afterwards there is no way back to a config 2 release. [P?: are any of the 12 retired-epoch banks or accounts with Memory off?]
- **Static tenant keys** `HINDSIGHT_TENANT_KEYS`: `env.ts:782`, config-store 257/430, `mp/hindsight-client.ts:613-625`, `deploy/hindsight/provision.py:26`, `.env.example:511`, README 321. Read only when no master keys are set. Removable if production uses `HINDSIGHT_TENANT_MASTER_KEYS` and each bank's stored credential hash matches [P?].

### 3d. Legacy tables

- **No live reader once the branch lands**: `memory_projection_state`, `conversation_memory_watermarks`, `memory_consolidation_reports`, `memory_dirty_ledger`, `memory_rework_telemetry`.
- **Still read by live accounts**: `memory_profile_items`, `memory_profile_item_provenance`, `memory_review_items`, `memory_review_resolutions`. Before dropping, a data migration must:
  1. remove `legacyItemId` / `legacyReviewResolutionId` from source contexts and set `migrationExactWording: true` where today's code would derive exact wording (publication 1657-1690);
  2. settle conversation-scoped items: today they are re-checked against the chat's project and incognito state (revisions 664-691), so either keep the conversation id on the source or accept the present result;
  3. carry forgotten statements to a small native table if D3 says keep.
- **Rollout tables**: `memory_migration_manifests` (read by `hasNativeMemoryScopeBoundary`, revisions 55-75, the claim clause and the inventory), `memory_quarantine_sessions`, `memory_quarantine_drafts`, `memory_label_relabels`. `memory_history_choices` is read by quality-report; the account's `history_*` columns by live eligibility: keep the columns.
- Each drop also touches `schema.ts`, `account-lifecycle/user-scoped-tables.ts` and its tests, `scripts/prepare-db.ts` (40-105, 149-150, 172), `scripts/seed-campaign-data.ts`. Latest migration: 1777140000151.
- Trigger trap: migration 137 made about ten triggers (lines 38-127) on messages, conversations, memory_accounts, memory_profile_items, memory_review_resolutions, memory_migration_manifests, memory_actions and others. Drop them all by name.

### 3e. `authority` values (last)

The column default is `legacy` (`schema.ts:3356`, migration 135) and three inserts rely on it: `accountFor`, `ensureMemoryBank` (revisions ~95), `prepareNativeMemoryErasure` (delivery-job :260). Give those an explicit value first. Readers: `src/lib/memory-types.ts` 61, 106; `client/api/memory.ts` 92, 106, 142; `mp/native-read.ts` 141-150 and more; `mp/subject-read.ts` 76-155; `mp/chat-delivery.ts` 45, 69, 115, 467, 611; `mp/curation-actions.ts` 41, 87, 307; `mp/imported-history.ts` 165, 361; `mp/revisions.ts` 62, 256; `memory-context/native.ts` 140, 172; quality-report/-judge; `account-data-archive/index.ts:234`; `cleanup/knowledge-cleanup.ts` 29-46; `api/memory/notes/+server.ts:53`; `KnowledgeMemoryView.svelte` 164, 342, 436, 1006-1015, 1042.

## 4. New accounts

Path [V]: admin UI -> `src/routes/api/admin/users/+server.ts` -> `createManagedUser` (`user-admin.ts:283-335`), which inserts the user and calls `initializeNewMemoryAccount(tx, id)` in one transaction. It returns at once unless `HINDSIGHT_NEW_ACCOUNTS_ENABLED === "true"` (`env.ts:794`; default false). Otherwise it writes a `hindsight` account with a random tenant, an open control interval and a local personal bank. No network call: the first delivery creates the bank in Hindsight (`ensureConfiguredBank`); project banks are made lazily; tenant keys are derived from the master keys.

Gaps:
1. With the flag off, a new person has no account row; the first helper that needs one creates it as `legacy`, so they silently get no Memory.
2. `scripts/seed-admin.ts:76` and `scripts/seed-user.ts:57` never call it.
3. `HINDSIGHT_WORKER_ENABLED` defaults to false (`env.ts:791`; an admin override exists, config-store 1211). If production delivers only through per-person worker units kept outside the repo [I], a new account's jobs queue and nobody runs them. The worker plan must cover this.
4. People created since the rollout without an account row, or with a `legacy` one [P?].

Asserting the flag is false: `migration-recovery.ts:161`, `migration-pending-rewind.ts:75` (both deleted by 1f43756fc) and mocks in `migration.integration.test.ts`. 1f4a58e08 makes native the default and only an explicit `false` pauses, **so an explicit `false` in production's env would still win** [P?]. End state: no flag.

## 5. The Tester's fresh start

The branch's `freshNativeStart` (operator-tools, `scripts/memory-fresh-start{,-cli}.ts`): dry run by default, flagged account only, paired backup under 4 hours old; sets authority, history "decline", a control interval, one personal bank. It refuses `preparing` (`migration_in_progress`) and any existing bank, source, job, action or manifest (`native_state_present`), and its backup check predates main's secret-bundle rule. The Tester is `preparing` and very likely has native state, since chat-delivery 69 and 115 also deliver for preparing accounts [I].

Rewrite it to: advance the epoch and queue erasure of the old banks (`prepareNativeMemoryErasure` / `bankCleanupInputs`, delivery-job 253-401; see `restartMemoryPreparation`, migration.ts 918-1050); delete the manifest and legacy rows; set `hindsight`, history decline and a fresh control interval; clear the exclusion flag. Main's Clear Memory cannot help: it throws `memory_authority_unavailable` for a preparing account (`knowledge-cleanup.ts` 29-35).
Alternative: delete and recreate the Tester through the admin UI, with no new tool, but its chats and files go too. I did not test account deletion for a preparing account.

## 6. Surfaces to change

- **Routes to delete**: `api/knowledge/memory/{summary,timeline,overview,history-import,quarantine}`, `api/admin/memory-recuration`. Keep `api/knowledge/memory` GET, scope-overview, subjects, actions, operations, cleanup, `[itemId]`, and `api/admin/memory-maintenance`.
- **UI**: `KnowledgeMemoryView.svelte` (preparing/legacy/kept-out notices 1006-1015, list branch 1044, quarantine mount 1042); `MemoryList.svelte`; `MemoryQuarantineReview.svelte`; judge/consolidation settings in AiTasksPage, SettingsAdminSystemPane, `pages.ts` (branch); the Home review notice and `users.home_memory_review_dismissed_at` (schema :119, home-summary :605).
- **i18n, EN and HU**: `knowledge.ts` `memoryNew.preparing/legacy/keptOut` (117-124, 878-884), quarantine's `memoryReview.*`, about 200 unused `memory.*` / `memoryProfile.*` keys (no static reference found; recheck when deleting); `settings.ts` judge/consolidation strings (branch). Keep `MEMORY_CONSOLIDATION_MODEL` (now "Local distill model") and `MEMORY_CONSOLIDATION_WAIT_MINUTES` (native).
- **Guide** (`guide-content.ts:195-203`): already describes the subject page; check only. **Privacy policy** (`legal.ts`): no judge/consolidation wording found; no change expected.
- **Tests**: those deleted by the branch, then migration-policy/-guard/-observation-proof, quarantine, label-migration, relabel, fact-classifier, bank-config-restore, labels-verified, hooks.server, page-server, KnowledgeMemoryView. `migration.integration.test.ts` (8585 lines) also covers imported history and authored publication: move those cases before deleting it.
- **Docs**: root, services and memory-profile `AGENTS.md`; README 313-321; `.env.example` 499-534; `CONTEXT.md`; `docs/architecture.md`; `docs/configuration.md`; ADR-0033/0045/0057/0071 (0071 says no legacy schema cleanup: add a note or a new ADR); migration-runbook; `deploy/hindsight/README.md` (:17, config rollback).
- **Fallow**: `.fallowrc.json` entries of deleted scripts. The baseline should stay at 1 cycle (chat-files -> knowledge -> memory-maintenance).

## 7. Slices

| # | Slice | Main files | Needs | Tests | Risk |
|---|---|---|---|---|---|
| S0 | Production counts, read-only (section 8) | none | owner access | none | low |
| S1 | New accounts native: 1f4a58e08, seed scripts, explicit authority on inserts | env, user-admin, seed-*, revisions, migration-policy, delivery-job | none | new-account, user-admin, env; login e2e | low |
| S2 | Cherry-pick bee06b630, fc871334e | judge/consolidation, settings, local-helper-provider, context-selection, finalize-steps | S1 | settings-admin, login, chat, streaming, conversation e2e | medium |
| S3 | Cherry-pick 8cebd728e, 1f43756fc, c73548b39, a3f577bfd | projection, home-summary, CLI, knowledge-cleanup | S2 | knowledge, home, chat e2e | medium |
| S4 | Rewrite the Tester's fresh start; owner runs it | operator-tools, scripts | S1 | integration incl. `preparing` with banks | medium: production write |
| S5 | Upgrade old banks with `provision` jobs; owner runs it | small operator command | none | bank-configuration, delivery | medium: production write |
| S6 | Native imported-history inventory; move live helpers; delete migration*, observation proof, preparing branches | imported-history, delivery-runner, delivery-job, revisions, migration* | S3, S4 run | imported-history, delivery, publication, chatgpt-import | **high** |
| S7 | Remove quarantine code; one migration drops its triggers and tables | 3c list | S6 | knowledge e2e, hooks, migrations | medium |
| S8 | Remove the label tools | label-*, fact-classifier, scripts | none | operator CLI | low |
| S9 | Remove configs 1/2, restore tool, list layout, labels-verified | contracts, bank-configuration, KnowledgeMemoryView | S5 run, S8 | bank-configuration, knowledge | medium; one-way |
| S10 | Detach authored sources; forgotten statements per D3 | revisions, publication, policy-screening, migration | S6 | publication, revisions, on a copy of production | **high** |
| S11 | Remove `authority` states and notices | 3e list | S4 run, S6 | knowledge, notes API, archive | medium |
| S12 | Drop legacy tables and columns, one release later | schema, user-scoped-tables, prepare-db | S7, S10, S11 deployed and observed | full unit suite, db:prepare on a copy | **high**, irreversible |
| S13 | Dead i18n keys, docs, Fallow | i18n, docs | last | check, i18n tests | low |

Never in parallel:
- S1, S2, S3 (shared chat-turn, env and settings files)
- S6, S7, S10, S11 (delivery-runner, revisions, publication)
- anything editing `KnowledgeMemoryView.svelte` or `i18n/knowledge.ts` (S7, S9, S11, S13) with the Memory redesign or the flashing fix; let the redesign start after S9 and S11, or own those deletions
- two slices that each add a drizzle migration

S8 can run beside S1-S3. Stuck-message work in delivery-runner should land before S6 or wait for it.

## 8. Production facts needed (counts only)

1. Users with no `memory_accounts` row, or with authority `legacy`.
2. The Tester's banks, sources, jobs, manifests.
3. `HINDSIGHT_NEW_ACCOUNTS_ENABLED`, `HINDSIGHT_WORKER_ENABLED` (env and admin override), `HINDSIGHT_QUARANTINE_ENABLED` as set; master or static tenant keys (which, not the values).
4. Quarantine sessions and drafts; manifests with `migrationRewind`.
5. Live sources whose context has `legacyItemId`, `legacyReviewResolutionId` or `migrationSelectiveArchivedHash`; how many of the items are conversation-scoped.
6. The 12 config-1 banks: current or retired epoch, Memory on or off, any pending or null version.
7. Per account, legacy deleted/suppressed statements (the size of D3).

## 9. Production answers to section 8 (2026-12-27, counts only)

- Users without a `memory_accounts` row: 0. `legacy`: 0. `preparing`: 1 (the Tester).
- Tester: 1 bank (never configured), 6 sources, **none ever sent**, 7 queued jobs (6 source, 1 provision), 1 manifest, 0 actions, Memory on, epoch 0, 116 legacy items.
- Switches: `HINDSIGHT_NEW_ACCOUNTS_ENABLED=false` and `HINDSIGHT_WORKER_ENABLED=false`, both in `/etc/alfyai-memory/production/app-runtime.env`; no admin override of any `HINDSIGHT_*` key. Master keys in use (one map entry, active key present); static keys empty.
- Quarantine: 0 sessions, 0 drafts, 12 triggers present. Manifests: 10, none with `migrationRewind`.
- Live accepted sources naming a legacy row: 29 (accounts 1: 19, 2: 2, 7: 7, 8: 1); 0 conversation-scoped banks.
- Config-1 banks: 12, all `ready`, current epoch, Memory on (accounts 1: 1, 2: 3, 6: 1 personal, 8: 7).
- Forgotten statements (deleted + suppressed): account 1: 3, account 8: 32, Tester: 3.
- Admin overrides of legacy settings that become dead rows: `MEMORY_JUDGE_DRY_RUN`, `MEMORY_JUDGE_IDLE_MINUTES`, `MEMORY_JUDGE_MODEL`, `MEMORY_LEGACY_CURATION_MODEL`, `MEMORY_CONSOLIDATION_INTERVAL_MINUTES`. `MEMORY_CONSOLIDATION_MODEL` stays (native use).
- Latest migration: 1777140000151.
