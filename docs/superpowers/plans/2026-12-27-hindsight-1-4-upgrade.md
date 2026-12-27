# Hindsight v1.3.1 → v1.4.1: audit, upgrade and cleanup plan

Status: **2026-12-27. The owner approved the plan's direction; Phase 0 (read-only) has been run.** Everything else is still to do. This document authorizes no deployment, production write or real-account processing.

**Replaced in part, 2026-12-27:** Phase M and Phase 6 are now covered by [the native-only plan](2026-12-27-memory-native-only-plan.md), which also says when Phases 1 to 5 run. Where the two differ, that plan wins.

**Goal:** move the pinned engine to v1.4.1 without losing, resurfacing or silently rewording anyone's memories, fix two retention gaps the audit found, and use the engine's own capabilities to delete app code.

**Target:** v1.4.1, commit `7dcd90ed76fe565b22fbc47a520b71963196f09f` (released 2026-12-22, latest at the time of writing).
**Current:** v1.3.1, commit `931ace5ed911be6e988ed388f115823eb25109f6`. The gap is 278 commits.

**How this was checked:** by reading both engine versions' source and our code; by read-only production queries on 2026-12-27 (counts, statuses, dates and settings, never memory text); and, for the Memory page, by running the app locally with made-up memories. No engine was started. Points that still need a running engine are marked **[run]**.

**Before any code work:** the local `main` is 6 commits behind the production release `665ff2985`. Pull first; one of the six changes `memory-profile/curation.ts`.

---

## 1. What the audit found

### 1.1 Problems that exist today, whatever we do about the upgrade

**A. Deleting a chat can leave its archived facts behind (privacy).**
Engine migration `c9a1b2d3e4f5` adds the foreign key that deletes a document's rows in `invalidated_memory_units`. At v1.3.1 it first asks whether a constraint of that name exists *anywhere in the database*, so only the first schema migrated gets it. We run one schema per account. `delete_document` relies on that key; it has no explicit delete of its own.

- Upstream fixed this in v1.3.3 by editing the old migration. Our schemas have already run it, and v1.4.1 contains no repair for them. **Upgrading does not fix existing accounts.**
- A person's Remove overwrites the text with `[removed]` first, so it is less exposed. The path that keeps text is "Taken away by the user's own edit" (`curation-runner.ts`, near line 3852), followed later by deletion of that chat.
- Deleting a whole bank clears the archive explicitly, so Clear Memory and account erasure are not affected by this gap.
- **Production, 2026-12-27:** all **9** account schemas lack the key (the one copy is in `public`). **0** orphaned rows so far, among 15 archived rows, so nothing has leaked yet.

**B. Hindsight keeps a copy of every chat message we send, with no expiry (privacy).**
A retain's `async_operations` row stores the message in `task_payload.contents`. Completing the operation does not clear it, deleting the document does not touch it, and `HINDSIGHT_API_OPERATION_RETENTION_DAYS` defaults to 0, meaning "keep forever". Our compose file does not set it. Bank deletion does cascade to these rows.

- **Production, 2026-12-27:** no retention is set. **3,892** operation rows hold message text, the oldest from 19 November. **249** of them (about 32,000 characters, in 3 accounts) belong to documents Hindsight no longer has: chats or messages that were deleted, withdrawn or replaced.
- This also corrects one of our own assumptions. `delivery-runner.ts` and the folder rules say "Hindsight forgets an ended operation's receipt in time". With the default setting it never does. The handling is still needed, because fixing B makes it true.

**C. Memory has stopped learning for some people (urgent, found in Phase 0).**
When a chat was sent to Hindsight but its facts were never published, the bank refuses every later chat with `memory_bank_unpublished_facts`. Accounts are numbered here in `user_id` order.

| Account | State |
|---|---|
| 2 | **Nothing learned since 16 December.** One chat failed with `memory_migration_authored_observation_changed` and still blocks the bank; the 35 messages after it failed, up to 25 December |
| 8 (the admin) | Working again (last delivery 26 December), but 23 messages from 9-17 December failed and were never retried |
| 3 | One sent, unpublished chat from 12 December (`memory_preparation_failed`). Later chats did land until 18 December; whether it blocks the next one is not established |

The failed messages are retryable and their chats still exist. Nobody is told: the person sees at most "Memories couldn't be updated".

**D. Documentation drift.**

| We say | Source says |
|---|---|
| Knowledge banks are off by default (`deploy/hindsight/README.md`) | True at the old pin `9fb28dbd`; **on** by default at v1.3.1, and we do not set the flag |
| "Hindsight gives no relevance score at the pin" (`memory-profile/AGENTS.md`) | Recall returns `scores.{final,reranker,semantic,keyword}`; it already did at `9fb28dbd` |
| ADR-0071 pins `9fb28dbd` | We run `931ace5e` |
| Clone from `vectorize-io/hindsight` | The repository is now `hindsightai/hindsight`; the old address redirects |

### 1.2 What changes for us in v1.4.1

| Change | Version | Effect on AlfyAI | Risk |
|---|---|---|---|
| **Extraction prompt rewritten.** Facts name who said them ("User says…"); a problem and its outcome are kept as one fact of up to five sentences; an event without its own date gets none | 1.3.2–1.3.3 | New facts may read differently and be coarser. This can affect page wording, `kind`/`subject` labels, near-duplicates, Edit readback and the Earlier thresholds | **High [run]** |
| **No earlier-state notes for a bank with an observations mission** (`earlier_state_notes=not observations_mission`) | 1.3.3 | Every bank of ours has a mission. When an older statement arrives after a newer one (imports, backfills), the "(date: older fact)" note is no longer written, so `parseEarlierStates` finds nothing for new cases | **High, certain** |
| Consolidation: the code, not the model, decides which statement is newer; "newer" now means *said* later, not *happens* later; "Marta" and "Marta Ruiz" are one person | 1.3.2–1.3.3 | Should improve corrections and duplicates. Observations may regroup | Medium [run] |
| Live sessions, **on by default** | 1.3.3 | New routes and tables that could store conversations. We do not use them | Low if switched off |
| Five new migrations | 1.3.3–1.4.0 | Session tables, plus a column on `kb_*` tables. None alters `memory_units` | Low |
| Deadlock fixes on retain, invalidate and delete; a retried write no longer pays for extraction again | 1.3.2–1.3.3 | Fewer failed deliveries | Benefit |
| Recall and reflect no longer log the query at INFO | 1.3.3 | Removes one reason for our `warning` log level; keep the level anyway | Benefit |
| Each memory's context is capped before reranking | 1.3.2 | Changes reranker scores for facts with long contexts | Low [run] |

**Checked and unchanged:** the tenant and HTTP extension interfaces we use, `engine._pool`, `run_migration`, the static-keys extension, the memory-list route, the operation-status route, retain idempotency by `operation_id`, and embedding dimensions (no re-embed needed).

### 1.3 Rollback is cheaper than our runbook assumes

v1.3.1 explicitly tolerates a database at a newer revision: it logs a warning and starts. The new migrations only add things v1.3.1 never reads. So going back should mean *starting the old image*, not restoring a dump. That matters because a restore brings back anything erased since. **[run]** Task 3.4 proves this before we rely on it.

Facts written by v1.4.1 keep their new wording after a rollback.

---

## 2. Decisions for the owner

1. **Earlier-state notes.** Recommended: **accept the engine's new behaviour.** Our mission already says "do not narrate earlier erroneous or superseded values", and upstream made the change because these notes ignored such missions. Existing notes keep showing until an entry is next rewritten, and the model can still write a real change as history ("lives in Vienna; earlier in Graz"). The alternative, rebuilding the notes in the app, means guessing which supporting facts were superseded.
2. **How long operation rows are kept.** Recommended: delete a chat's row when the chat is withdrawn, plus a **30-day** backstop for the rest. Shorter is more private. Too short is risky: a delivery reopened after its receipt has gone would be sent and extracted a second time.
3. **When to remove the legacy memory engine** (Phase 6). This depends on whether any account still needs it as a rollback.

---

## 3. The plan

Phases 1 and 2 are useful even if v1.4.1 is rejected. Each phase is its own change, and each production step needs its own go-ahead.

### Phase 0 — Read-only production check (done 2026-12-27)

| Checked | Result |
|---|---|
| Engine | Production and `stage-gpu` run `931ace5e` (v1.3.1), image `sha256:0eb3fa0f…`. The older `stage` still runs `9fb28dbd` |
| Model services | The TEI override is in use (embeddings and reranker). One model call at a time |
| `OPERATION_RETENTION_DAYS`, `ENABLE_KB` | Neither is set, so rows are kept forever and knowledge banks are on. All `kb_*` tables are empty |
| Database | 9 account schemas, all at the same revision, 339 MB |
| Accounts | 8: seven on Hindsight, one `preparing` (the account kept out of migration). **None is `legacy`** |
| Labels | Every account verified |
| Banks (current epoch) | 12 on config 1, 9 on config 3, 1 never configured |
| Earlier-state notes | 14 of 12,817 stored published rows, all generations counted |
| Delivery jobs | 34 `source` and 1 `provision` queued, 0 running, 76 `source` and 15 `source_cleanup` failed |
| Workers | Seven scoped workers, all active and pinned to the current release |
| New accounts | `HINDSIGHT_NEW_ACCOUNTS_ENABLED=false` |

### Phase M — Repair the Memory page and the stuck jobs (first; independent of the engine)

**M0. Get learning going again (production write, needs its own go-ahead).** Take a paired backup, then dry-run the runbook's stuck-delivery tools for account 2's blocking chat, clear it, and drain accounts 2 and 8 so the 58 failed messages are learned. Establish account 3's state the same way. Then find out why account 2's chat failed: the check comes from the migration rules, and it stopped an account that had finished migrating.

**M1. "Updating memories…" that never ends.** Three causes stack up:

1. *Dead jobs.* Deleting a chat marks its message withdrawn but leaves its queued job. The production worker skips jobs whose chat is gone, so they stay queued for good: 27 of them today (21 on the admin account, 6 on account 3), none ever sent to Hindsight.
2. *The status counts them.* `memoryBankStatus` (`native-read.ts:163`) says "updating" if any job is queued, whatever it is for. It also says "failed" for old failures on withdrawn messages. Accounts 2, 3 and 8 show "updating" permanently; 1 and 5 show "failed" permanently.
3. *The page polls through all of it.* `scheduleBackground` rereads everything every 3 seconds on queued, working **and failed**, without slowing down.

Fix:
- [ ] `revokeMemorySources` also cancels the message's queued job when nothing was ever sent. One operator pass (dry run first) settles the existing 27.
- [ ] `memoryBankStatus` counts a `source` job only while its message is still wanted (`pending` or `staged`). Keep counting cleanup jobs: those are real work.
- [ ] The page stops polling on "failed", and backs off from 3 to 30 seconds otherwise, as the review panel already does.

**M2. The flashing switcher.** Every poll sets `loading`, and the Personal/project switcher is `disabled={loading}` (`MemorySubjectIndex.svelte`, `MemoryList.svelte`). Measured locally: opacity drops from 1 to 0.55 for the length of each read, every 3 seconds. More buttons are switched off the same way.
- [ ] Split `loading` (first read, or a change of scope) from a silent `refreshing` that disables and dims nothing.
- [ ] Test: a background refresh never disables the switcher.

**M3. Pages become dialogs.** The 4 December restyle moved these views onto the kit's pieces but kept November's page flow, so opening, editing, adding or removing an entry still replaces the whole tab behind "Back to memories".

| Today | Becomes |
|---|---|
| Entry detail: a page of four stacked cards | One dialog (`DialogShell`, a sheet on a phone): the memory, where it came from, earlier wording folded, Edit and Remove in the foot. No cards inside it |
| Edit: its own page | The same dialog switches to editing; Cancel returns to the entry |
| Add: its own page, with a button that says "Save changes" | A small dialog; the button says "Add" |
| Remove: its own page with a solid red button | `ConfirmDialog`, danger. The spec allows solid red only in a dialog |
| Review earlier chats: opens inline and pushes the page down | A notice with one button that opens a dialog |
| Subject list, subject pane, Overview | Stay: the approved layout C, already on the kit |

- [ ] `KnowledgeMemoryView` loses the `view` state machine, the page transition and the scroll/focus bookkeeping; the dialog returns focus itself. Keep unsaved text, stale-entry handling and "status unknown" working inside the dialog, and do not close it while a save is unsettled.
- [ ] A search link to an entry opens its dialog over the list.

**M4. Visual faults found in the screenshots.**
- [ ] The review notice has no styling at all: it uses `.memory-notice`, whose rules were removed on 4 December. Use the shared `Notice`.
- [ ] Status lines and the review notice touch the toolbar: `.memory-replacement p { margin: 0 }` overrides `.memory-status`.
- [ ] The switcher has no arrow, so it does not look like a menu. Other selects draw one.
- [ ] The review panel writes dates as 11/18/2026; the rest of the page writes "Nov 18, 2026".

Check all of it in English and Hungarian, light and dark, phone and desktop. Update `memory-replacement.spec.ts`, `memory-subjects.spec.ts` and the Feature Guide's Memory entry and drawing. `MemoryList.svelte` is only for accounts with unverified labels, and there are none, so Phase 6 can remove it instead of redesigning it.

### Phase 1 — Close the retention gaps on v1.3.1

- [ ] **1.1 Cascade repair.** An idempotent operator script in `deploy/hindsight/`. For each `alfyai_t_*` schema, in one transaction: delete archive rows whose document is gone, then add the missing key. Dry run by default, prints counts only. The delete must come first or adding the key fails. Phase 0 found no rows to delete; if a later dry run finds some, show the counts first, because deleting them is permanent.
- [ ] **1.2 Delete the operation row on withdrawal.** Add `deleteOperation(id)` to `hindsight-client.ts` (`DELETE …/operations/{id}/delete`, ended operations only) and call it after `deleteDocument` in source cleanup. Treat 404 as done. A message large enough to be split has child rows that also hold text; cover those in the test or leave them to 1.3.
- [ ] **1.3 Backstop.** Set `HINDSIGHT_API_OPERATION_RETENTION_DAYS` in `compose.yaml` to the value from decision 2.
- [ ] **1.4 Existing rows.** Delete the 249 operation rows whose document is already gone (dry run first; permanent, so confirm before running). The backstop would only reach them after its limit.
- [ ] **1.5** Test: a sent, unacknowledged retain whose receipt has expired must not be extracted twice.
- [ ] **1.6** Correct the "forgets receipts" wording in the folder rules.

### Phase 2 — Make the engine swap safe

- [ ] **2.1 Accept two engine commits during the change.** `verifyCapabilities` demands one exact commit, and a mismatch is *not retryable*, so any delivery that runs between the app deploy and the engine deploy fails for good. Replace the single constant with a short list (new, previous). Drop the old one in Phase 5.
- [ ] **2.2 One test for the pin.** The commit is written in `Dockerfile` (twice), `compose.yaml`, `alfyai_http.py`, `engine-commit` and `contracts.ts`, and nothing checks that they agree. Add a test that does. Keep the image's *observed* commit separate from the configured one.
- [ ] **2.3 Say what is off.** In `compose.yaml` and the Dockerfile: `HINDSIGHT_API_ENABLE_KB=false` and `HINDSIGHT_API_ENABLE_SESSIONS=false`. Extend `test_effective_config.py` to assert both, so a future default cannot switch a feature on unnoticed. Phase 0 found no `kb_*` rows, so switching it off loses nothing.
- [ ] **2.4** Fix the drift in 1.1 D and add an amendment to ADR-0071.

### Phase 3 — Prove v1.4.1 on synthetic data

Run v1.3.1 and v1.4.1 side by side on a non-production host with the same model, fixtures and bank config 3. Reuse `docs/plans/hindsight-memory/part-2-acceptance/` (its `start.py` still targets `9fb28dbd` and needs updating), `integrated-native-benchmark/` and `native-acceptance/`. There is no Docker on the Mac, so the image tests need another host.

- [ ] **3.1 Build** from `7dcd90ed…` and record the digest. Run `test_admission`, `test_tenant` and `test_effective_config` inside the image. Pin the base image digest and lock Python dependencies while here; today a rebuild is not reproducible.
- [ ] **3.2 Quality, compared with v1.3.1**, in English and Hungarian:

| Check | Pass |
|---|---|
| Benchmark recall | No worse than v1.3.1 beyond the variation between repeated runs |
| Requests, brainstorms and assistant claims kept as memories | No increase |
| `kind` / `subject` labels against the fixtures | No worse |
| Corrections, moves, and older statements arriving late | The current value wins every time; nothing superseded is shown as current |
| "User says…" in published entries | Judged by the owner on a sample |
| Add, Edit, Remove, changed resend, dependency repair | All settle; no new `memory_edit_readback_mismatch` |
| Earlier gate | At least 77% of related messages in, at most 8% of unrelated (the recorded baseline) |

- [ ] **3.3 If wording or granularity fails:** add one sentence to the retain mission as **bank config 4**, using the existing upgrade path. Do not switch to `custom` extraction or patch the engine. If one round of that does not fix it, stay on v1.3.1; Phases 1 and 2 still stand.
- [ ] **3.4 Rehearse on a populated copy** with at least three tenant schemas, two of them older than the change:
  1. Start v1.4.1, confirm every schema migrated, and time it.
  2. Confirm published rows, labels and recall are unchanged for untouched banks.
  3. Deliver, edit and remove.
  4. Start the v1.3.1 image on the migrated database, then deliver, recall and erase again.
  5. Return to v1.4.1.
- [ ] **3.5 App gates:** `scripts/gates.sh agent` with `tests/e2e/memory-replacement.spec.ts`, and the live native tests (`HINDSIGHT_NATIVE_ACCEPTANCE=1`).

### Phase 4 — Production rollout (needs approval)

1. Deploy the app with both commits accepted (2.1). Nothing changes yet. Re-pin any scoped workers.
2. Confirm Phase M left no blocked bank: an unpublished chat must not cross the engine change. Pause Memory delivery and wait until no native operation is pending. Chat keeps working; new memories queue.
3. Back up PostgreSQL, SQLite and the secret bundle together, as the runbook describes. Keep the v1.3.1 image.
4. Stop Hindsight, run `hindsight-admin run-db-migration` with the new image, and check that every schema is at the new revision. This separates a migration failure from a startup failure. With the TEI profile, the one-off container needs the server's fixed address, so the server must be stopped.
5. Start v1.4.1. Check capabilities, tenant isolation, and one synthetic account end to end.
6. Resume delivery for one account, then for everyone.
7. Watch for a week: failed deliveries by code, consolidation failures, admission refusals, and the numbers-only quality report before and after.

**Roll back** if tenant isolation, erasure or publication misbehaves, or if failures rise clearly above the week before: pause delivery, start the v1.3.1 image, resume. Restore the dump only if data is damaged, and then follow "Restore hold".

### Phase 5 — Use the engine's own capabilities

After a stable week. Each item is a separate small change.

| Change | Replaces | Available |
|---|---|---|
| List with `document_id` | Downloading the whole bank to find one chat's facts (`documentFacts` in `operator-tools.ts`, the resubmission check in `delivery-runner.ts`) | Today |
| Read `total` with `consolidation_state=failed` or `pending` | Downloading every fact to count failures (`countFailed`) | Today |
| Page size 1,000 instead of 100 | Up to ten times the requests per capture, and most of the window in which a page shift raises `native_capture_unstable` | Today |
| `POST /memories/get` | One request per archived fact in the edit-restore check | v1.4.1 |
| `POST /memories/invalidate` | The one-by-one loop for facts taken away by an edit: one transaction, one consolidation | v1.4.1 |
| `POST /documents/delete` | The delete loop in `migration-pending-rewind.ts`, only if Phase 6 keeps that file | v1.4.1 |
| Recall's `scores.reranker` for the Earlier gate | The extra reranker call per turn (up to 500 ms) and most of `earlier-rerank.ts` | Today, **measure first** |

- **Earlier gate:** the engine scores different text (it adds the context and a date) against a different query (for short messages ours includes the chat title). The current thresholds therefore do not carry over. Log both decisions side by side without content, then recalibrate. Switch only if the 77% / 8% baseline holds.
- **Remove stays one request per fact.** Bulk invalidate cannot overwrite the text with `[removed]`, and that overwrite is the privacy guarantee.
- **Trial:** `HINDSIGHT_API_LLM_STRICT_SCHEMA_CONSOLIDATION=true`. From v1.3.2 it asks for fewer output tokens per verdict, which matters because we run one call per fact. It needs the local model server to support strict schemas **[run]**.
- Finish by removing the previous commit from the accepted list.

### Phase 6 — Remove finished migration code

This is the largest cleanup, and it depends on production state rather than on v1.4.1. Phase 0 shows it is close. What still stands in the way:

- **One account** is `preparing` on purpose (kept out of migration). Decide whether it moves to Hindsight, stays without Memory, or is the reason to keep the old engine.
- **New accounts** still start on the old engine until `HINDSIGHT_NEW_ACCOUNTS_ENABLED` is switched on.
- **12 banks** are still on config 1.
- **Four accounts** have a held history choice (three live, one preparing).

| Code | Source lines | Test lines | Can go when |
|---|---:|---:|---|
| `migration*.ts` | 5,303 | 9,091 | No account is `legacy` or `preparing`, no held history choice is open, and rollback to legacy is formally ended |
| `label-migration*.ts`, `label-relabel*.ts`, `MemoryList.svelte` | 1,881 + 53 | 2,685 | Every account's labels are verified (**true today**) and no bank is on config 1 |
| `bank-config-restore.ts`, configs 1 and 2 | 186 + part of `contracts.ts` | 453 | No live bank is on config 1 or 2. Idle banks never upgrade by themselves, so they need one deliberate pass |
| `memory-judge/`, `memory-consolidation/` | 2,728 | not counted | As the first row, **and** their other users are moved out |
| Static tenant keys | small | small | `HINDSIGHT_TENANT_KEYS` is empty in production |

- `memory-judge` or `memory-consolidation` is still referenced from `hooks.server.ts`, `conversations.ts`, the ChatGPT import and several chat-turn files. Trace these before deleting anything.
- `HINDSIGHT_NEW_ACCOUNTS_ENABLED` defaults to false, so a new account is still created as `legacy`. That must change first.
- Keep the tester exclusion (`memory_migration_excluded`) working, or replace it on purpose.
- Database tables go last, in a later release than the code.

---

## 4. New features we should not adopt

| Feature | Why not |
|---|---|
| Live sessions and thoughts | Stores whole conversations in Hindsight; duplicates our chat history and delivery fences |
| Webhooks instead of polling | Delivery is not guaranteed, so polling must stay as well: more code, plus a new inbound endpoint |
| `scan` chunking | Marked experimental; we send single messages, not transcripts |
| Knowledge banks | Duplicates the app's own Knowledge Base |
| Decision model | Needs another model service; upstream found its own reranker better for recall |
| Mental models / reflect | Unpublished generated text would bypass our publication and evidence rules |

---

## 5. Order and stopping points

`0 (done) → M → 1 → 2 → 3 → 4 → 5`, with 6 whenever its conditions are met.

- **M0 is the urgent one:** every day it waits, account 2 loses more to learn.
- **Phase 1 next, on its own:** it stops the kept message text growing and closes the archive gap before anything leaks.
- **After Phase 3:** the go/no-go for v1.4.1. A no-go loses only the v1.4.1 rows in Phase 5.
- **After Phase 4's week:** drop the old image and start the cleanup.
