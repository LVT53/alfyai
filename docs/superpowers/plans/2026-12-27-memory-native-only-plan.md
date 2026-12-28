# Memory on Hindsight only: implementation plan for a sub-agent workflow

Status: **approved by the owner on 2026-12-27 with all six recommendations in section 2.** Release 1 is being built on `memory/native-only`. An independent judge reviewed it against the code (section 11). It authorizes no push, deployment or production write; each production step (P…) needs its own go-ahead.

**Goal**
1. Find and fix why messages failed, then learn every message that is stuck.
2. Memory workers that restart with every deploy and serve new accounts by themselves.
3. An Administration page that shows any Memory problem.
4. The old memory system fully gone: code, screens, settings, data.
5. The Memory page in the 3.0 design, without the flashing.

**Builds on**
- `2026-12-27-hindsight-1-4-upgrade.md` ("the upgrade plan"). Its Phase M and Phase 6 are replaced by this plan. Its Phases 1 to 5 stay valid and are placed in section 8.
- Four code maps in `2026-12-27-memory-maps/` (`rootcause.md`, `workers.md`, `admin.md`, `legacy.md`), with file:line evidence at `665ff2985` and the production counts. Each brief names the map section to read. **Line numbers are from that commit: find by name, not by line.**
- The branch `claude/memory-part-5-retire-legacy`, for cherry-picks only (R2).

Short paths: `mp/` = `src/lib/server/services/memory-profile/`; `jobs/` = `src/lib/server/services/jobs/`.

---

## 1. What went wrong

| Finding | How sure |
|---|---|
| **Account 2.** A saved memory this person had edited before the move to Hindsight carries a leftover migration rule: its wording and its evidence may never change. Hindsight merged a fact from a new chat into it, as it is meant to. The rule refuses that for good, so the chat was never published. Retrying repeats the failure; an attempt on 18 December did | Proven |
| **One bad chat blocks the whole account.** Once a chat's facts are in Hindsight but unpublished, every later chat ends with `memory_bank_unpublished_facts`. Nothing in the app retries or repairs that; only an operator can | Proven |
| **The real error is thrown away.** `delivery-runner.ts` turns every plain error into `memory_preparation_failed`. More than 30 different causes look the same, so the first failures of accounts 3, 5 and 8 cannot be explained from the records | Proven |
| **Two edited messages on account 8** failed `memory_edit_readback_mismatch`, then `memory_predecessor_invalid` when retried | Cause not known; T2 investigates |
| **Workers stop at each deploy** because each one is pinned to a release. A restart also uses up one of a job's three tries (5 jobs so far) | Proven |
| **"Updating…" for ever.** 27 queued jobs belong to deleted chats and can never run | Proven |

Accounts 1 and 8 each hold one edited memory with the same rule, so the account 2 failure can happen to them.

---

## 2. Decisions for the owner

| # | Question | Recommended | Otherwise |
|---|---|---|---|
| 1 | **Where do the workers run?** | **Inside the app, one lane per account**: its own turn, pause, heartbeat and status. A deploy cannot leave it behind, and a new account has its lane at once. The graphics card still does one memory job at a time, so lanes make turns fair, not parallel | One separate service with the same lanes. Isolated from chat, but another thing to install and watch. One system service per account would need the web app to have root rights; rejected |
| 2 | **The Tester account** | **Fresh start on Hindsight**, nothing carried over (your November decision). Its chats and files stay; its old memory entries are deleted | Delete and recreate the account; loses its chats and files |
| 3 | **When Hindsight rewrites a memory someone edited.** Four memories edited before the move have frozen wording (accounts 1 and 8: one each, account 2: two) | **Let go of the exact words when the evidence under them changes.** Until then they show as today. Afterwards Hindsight's wording of the same facts shows, and the person can edit it again. In rare cases such a memory is missing from the page until Hindsight has written it up again; the fact itself is kept. A new chat that touches an edited memory is still checked by the local model | Check every rewrite with the model. More code, and a refusal could again block an account |
| 4 | **A chat that keeps failing** | **Try it once more, then set it aside automatically:** take its facts out of Hindsight, let the account's other messages continue, and show it in Administration to retry | Stay blocked until someone presses Repair |
| 5 | **35 things people told the old memory to forget** (3 on account 1, 32 on account 8) | **Keep them** in a small new table, so old chats quoting them stay hidden from recall | Drop them with the old tables |
| 6 | **Alerts** | A count in Administration plus the existing warning band on Home and in chat | Also push notifications; needs a new opt-in |

Already settled when you approved the upgrade plan: accept the engine's new earlier-state behaviour, and keep operation rows 30 days at most.

---

## 3. Releases

| Release | Contains | Production steps |
|---|---|---|
| **R1 Learning again** | Causes fixed, self-repair, workers in the app, Memory page in Administration, no more flashing, tools for the Tester and the old banks | P1 to P7: deploy, Tester fresh start, move the workers over, retry everything stuck, upgrade 12 old banks |
| **R2 Old system gone** | Legacy and migration code removed, retention gaps closed, Memory page as dialogs | P8, P9: deploy, privacy repairs |
| **R3 Old tables dropped** | One irreversible migration, one release later | P10, P11: backup, deploy, remove the seven old units |

Then the engine upgrade to v1.4.1 (section 8). Three releases, because the repo's rule is that a migration may not remove anything the previous release still reads.

---

## 4. How the workflow runs

**Orchestrator (me)**
- Works from a new branch `memory/native-only`, cut from `origin/main` in its own worktree. The local `main` is 6 commits behind and is left alone.
- Gives each task to one fresh sub-agent in its own worktree, cut from the integration branch's tip. Merges one task at a time, and starts the next wave only after the wave's check passes.
- **At most three writers at once.** The Mac is shared and heavy gates queue.
- Reads each diff itself before merging. A sub-agent's report is not proof.
- Stops and asks the owner when a task needs a decision not in section 2, a production write, or a weaker test.

**Model per task:** the bounded ones run on Sonnet; those marked **high risk** run on the session's own model.

**Every brief contains:** the goal, the files it owns and may not touch, the map section to read, the interfaces it consumes and produces, the tests to write first, and the rules below.

**Rules in every brief**
1. Read root `AGENTS.md` and every folder `AGENTS.md` above the files you change. Check current Svelte, SvelteKit, Drizzle and Vitest docs before framework code.
2. Write the failing test first. For a bug, show it failing for the described reason.
3. Edit only the files you own. If you need another, stop and report.
4. Synthetic data only. No server access, push, deploy, or production database copy.
5. No memory text, message text, titles or prompts in logs, reports, codes or admin responses.
6. English and Hungarian for every string; Lucide icons; existing kit pieces only.
7. No test skipped, loosened or deleted, except with the code it tested, named in the commit.
8. Small commits that say why, ending `Memory-Native-Task: T<n>` and the co-author line.
9. While working, run only your own test files. At the end run `scripts/gates.sh agent <out> --port <base> <your specs>` once. Node 22; never `check` or `test` during a build.
10. Report: what changed, what was run with its numbers, what is unproven.

**Checks**
- *After each wave:* merge, then `gates.sh agent` on the merged tree.
- *Before each release:* two fresh reviewers on the whole diff, who did not write any of it. One hunts data loss, privacy and races; the other checks the owner's requirements, the UI and both languages. Each finding needs a failing test before its fix. Then `gates.sh release`, then staging.

**Migration numbers, one owner each**

| Number | Task | Content |
|---|---|---|
| 152 | T4 | `memory_worker_lanes` |
| 153 | T17 | `memory_forgotten_statements`, filled from the old rows; marks on the 29 sources that let them stand without the old tables |
| 154 | T20 | Drops the 12 quarantine triggers; sets remaining `legacy`/`preparing` accounts to `hindsight`; adds an insert trigger that sets `hindsight` on new rows, so going back to Release 1 keeps new accounts' Memory |
| 155 | T23 | Drops 154's trigger **first**, then the old tables and columns |

If `main` gains a migration first, the orchestrator renumbers before merging.

**Release 2's briefs are written again before it starts.** Release 1 changes several of the same files. The orchestrator refreshes T13 to T22 against the merged Release 1, and a fresh judge reviews those briefs.

---

## 5. Release 1: Learning again

| Wave | In parallel |
|---|---|
| 1 | T1 delivery errors · T3 engine turns · T6 new accounts |
| 2 | T2 old and regrouped edits · T4 lanes · T5 dead jobs and status |
| 3 | T7 self-repair · T8 Admin data · T9 deploy check |
| 4 | T10 Admin page · T11 actions and tools |
| 5 | T12a mockups · T12 end-to-end, docs · then the two reviewers |

### T1. Keep the real error
- **Owns:** all of `mp/delivery-runner.ts` in this wave; new `mp/delivery-errors.ts`; their tests.
- **Do:** a closed list of known codes. A plain `Error` whose message is on the list keeps it as its code; anything else stays `memory_preparation_failed` and logs only the error's class and the step. Give each code a retry rule. An outdated snapshot retries. `memory_fence_stale` has several meanings (Memory off, account being erased, old epoch): read which one before deciding. Check `refusedForGood` and `SOURCE_EDIT_REFUSALS`, which read plain messages today.
- **Investigate:** account 3's case: a chat whose retain completed with **no** facts, resumed on a second attempt, failed within a second. Reproduce it with a fake engine. If it reproduces, fix it: nothing to learn is a success. If not, report what was tried.
- **Tests:** every `Error("memory_…")` in the folder is on the list; an unknown message never reaches the code column, the log or the row.
- **Produces:** `memoryDeliveryErrorCode(error)` and the code list T8 groups.

### T2. Old edits let go; regrouped edits do not block (after T1) (**high risk**)
- **Owns:** `mp/publication.ts`, `mp/curation.ts`, `mp/curation-runner.ts`, `mp/curation-lineage.ts`, `mp/delivery-runner.ts`, `mp/delivery-errors.ts`, `migration.integration.test.ts` and their tests.
- **Read:** `rootcause.md`.
- **Do, part 1, frozen wording:** the first pin block in `publishNativeSnapshot` becomes display-only and **never throws**. First set aside the observations that match an unpinned earlier row (`samePriorObservation`). Then give each pinned row its exact words if exactly one remaining observation has the same evidence (`sameSupport`). Otherwise Hindsight's wording shows. Do not simply delete the block: a statement with companion rows would then lose its words with no merge at all. The judge tried this version: 401 of 401 tests passed in the four integration files, with only the old refusal assertion removed. Change that assertion to the new behaviour. The general check that every shown observation rests only on accepted, unchanged, unrevoked facts stays.
- **Do, part 2, edits made since the move:** `verifyNewAssertionCuration` throws `memory_candidate_curation_drift` in three cases that are nobody's fault. (a) The change holds no fact of the incoming chat: Hindsight only regrouped the same accepted facts, for example after a deletion. Let it go, no check; Edit already changed the facts themselves. (b) The chat is not newer than the edited row it touches. Do not reuse the normal new-chat check: it treats the chat as the newest evidence and would let it overrule the edit. Give `checkMemoryEdit` a late-chat mode: the edit is newer and wins; the older chat may add facts or history, but every claim of the edited memory must still be shown as current. Account 8's 23 late chats need this. (c) No observation cites the edited memory any more, although its facts are unchanged in Hindsight. `curatedObservationChanges` throws this itself when there is no incoming chat, and otherwise blames the incoming chat. With no incoming chat, let it go. With one, keep today's check, but if the model refuses, check again without the missing memory; if nothing is left to check, or that passes, publish. A chat is refused only for memories its own facts touch. The check runs before the write, as today; the publish call is synchronous and cannot call the model. `publishNativeSnapshot` must accept all three.
- **Investigate:** account 8's two edited resends: `memory_edit_readback_mismatch`, then `memory_predecessor_invalid` on retry, never sent. Reproduce with a fake engine and fix, or report exactly what blocks reproduction.
- **Tests:** a merged pinned statement publishes, twice in a row; an unmerged one keeps the exact words, for all three kinds of pin and with companion rows; a revoked, changed or unaccepted fact is still refused; a deletion regroups an accepted edit, then three unrelated chats publish; a deletion leaves an edited memory with no observation, then a cleanup and three unrelated chats publish; a late chat merging into an edited row publishes after the check; a late chat that contradicts a later edit is refused, and the edit still shows; a new chat that contradicts the edit is refused, and only that chat.

### T3. Fair turns and a sign of life
- **Owns:** `jobs/{types,define,scheduler,ledger}.ts`, their tests, `jobs/AGENTS.md`.
- **Do:** two options a job kind may use. `onTick` runs at start and on each enabled idle tick, before the empty-queue return; a throw is logged and ignored. `turns: "least-recent-user"` orders users by who was served longest ago, after priority; within one user, oldest first as today. Defaults unchanged for the other kinds.
- **Tests:** one account with 200 jobs does not hold up another; other kinds keep their order; `onTick` fires on an empty queue and never while disabled.

### T4. Worker lanes (after T3)
- **Owns:** migration 152, `schema.ts`, journal, `scripts/prepare-db.ts`, account-lifecycle table lists, new `mp/worker-lanes.ts`, `mp/delivery-job.ts`, `mp/delivery-policy.ts`, a small draining-flag module and `chat-turn/active-streams.ts`.
- **Do:** as `workers.md` 3.1, 3.2 and 4.
  - One lane row per account: worker, release, last seen, paused. Written on `onTick`, so a new account gets one within a tick. `pauseLane` creates the row itself, so an account can be paused while the worker is still off.
  - A paused lane holds that account's jobs, T7's `bank_repair` included, but never the person's own deletions (`cleanup`, `source_cleanup`, a Remove).
  - No new claims while a deploy drains.
  - `memory_worker_lost` does not count as a try, at most 5 times per job.
  - `prepareNativeMemoryErasure` stops relying on the column default `legacy`.
- **Tests:** two processes never run two memory jobs at once; pause holds one account only, also when set before the worker first runs; draining stops claims and undoing it resumes them; the sixth lost attempt counts.
- **Produces:** `readWorkerStatus()`, `pauseLane`, `resumeLane`.

### T5. Dead jobs, and an honest status line
- **Owns:** `mp/chat-delivery.ts`, `mp/revisions.ts`, `mp/native-read.ts`; in `src/routes/(app)/knowledge/_components/`: `KnowledgeMemoryView.svelte`, `MemorySubjectIndex.svelte`, `MemoryList.svelte`; and their tests.
- **Do:**
  - Withdrawing a chat cancels its queued job **through the engine**, only if it was never sent. A sent one stays, because its cleanup needs it.
  - `memoryBankStatus` ignores jobs of withdrawn or already accepted messages and any kind it does not know (T7's repair), and still counts deletions.
  - The page separates first load from background refresh. A refresh disables and dims nothing. Polling backs off from 3 to 30 seconds and stops on "failed".
  - `ensureMemoryBank` stops relying on the column default `legacy`.
- **Tests:** a refresh never disables the switcher; deleting an unsent chat leaves no queued job; deleting a sent one still cleans up; a failed old job on a withdrawn message does not show "couldn't be updated".

### T6. New accounts always on Hindsight
- **Owns:** `user-admin.ts`, `env.ts`, `config-store.ts`, `scripts/seed-user.ts`, `scripts/seed-admin.ts`, `mp/migration.ts` (only `initializeNewMemoryAccount`), `mp/migration-policy.ts` (only `accountFor`), `.env.example`, `README.md`.
- **Do:** cherry-pick `1f4a58e08`. Seed scripts create the memory account too. `accountFor` passes `hindsight` instead of relying on the column default.
- **Tests:** an account made in Administration or by either script is on Hindsight and its first chat is delivered with no other step.

### T7. Self-repair (after T1, T2, T4) (**high risk**)
- **Owns:** `mp/delivery-runner.ts`, `mp/delivery-errors.ts`, `mp/delivery-job.ts`, `mp/delivery-policy.ts`, new `mp/bank-repair.ts`, `mp/operator-tools.ts`.
- **Shape:** no job ever waits for another one. The worker runs one job at a time, so that would deadlock. Two parts:

  **1. A coordinator on `onTick`.** Plain database reads and engine calls, no Hindsight. It works out each bank's state from the rows every time, so a crash, a rollback or a missed event cannot lose a repair.

  It skips paused lanes, accounts with Memory off and accounts being erased. "Wanted" means the source is `pending` or `staged`, in the current epoch and control revision.

  Rows are read from the top; the first that matches a chat wins. The last four are about the bank, not one chat.

  | It finds | It does |
  |---|---|
  | A blocker that is a person's note, or a replacement whose owning job is not a chat | Never sets it aside, which could delete the person's own words. Shown in Administration, with Retry for the job that owns it |
  | A wanted, sent, failed chat, whose failure was `native_unavailable` | Reopens it with a growing delay, without limit. Never counts towards a set-aside, so an engine outage cannot cost anyone a good chat |
  | The same, failed with `native_operation_timeout` | The same, but at most three times; then it counts as any other failure |
  | A chat whose own repair sent replacements (`dependency:<job id>:…`), any other failure, refusals included | Never sets it aside, which would strand the accepted chats it holds. Reopens it once, then shows it in Administration. Its replacements follow it |
  | A sent chat refused by the model for its content | Queues a `bank_repair` job at once, with no repair try: its facts can be merged into someone's edited memory and hide it |
  | A sent chat with any other failure, no repair try yet. This includes `memory_worker_lost`, whose first five losses T4 already forgives, and failures from before this release | Reopens it once with fresh tries, without resetting T4's count of lost attempts |
  | The same, after its repair try | Queues a `bank_repair` job for it |
  | No blocker left | Reopens the chats that failed only with `memory_bank_unpublished_facts` |
  | Only blockers it may not touch | Reopens the oldest waiting chat as a test, with a growing delay. The rows only say a bank *may* be blocked; whether facts landed is Hindsight's to say |
  | Two blocking chats | One at a time, oldest first. Reopened together, each would refuse the other |
  | Three set-asides in one bank within a day | Stops and shows "needs a look" |

  *Remembering the repair try:* a named field in `DeliveryRetryState`, carried through every branch of `delivery-policy.ts` (which drops unknown fields today) and written through the engine's `reopen`. Not in the checkpoint, which a failure clears. A set-aside and an admin's Retry clear it.

  **2. The `bank_repair` job** only sets one chat aside: delete its document, wait until the bank settles, confirm no fact is left. It saves its step and hands itself back while Hindsight works, under its own waiting code and limit, so a Remove or an Edit is never held up. Then, in **one write**, what `resendDelivery` writes today: a new operation id, not sent, not acknowledged, no facts, both retain marks cleared, the old id kept as "resent from". Without the new id Hindsight would answer a later retry with the old operation, and nothing would be learned. A failed `bank_repair` is tried again with a growing delay, never on every tick.
- **Order:** a chat older than what is already published should go first. So a chat **not yet sent** is not claimed while an older wanted chat of its bank waits only because of the block. This never holds the blocker being retried or the bank's first chat in flight: the blocker can be the newer one, because imported history has older dates and runs last. The rule holds nothing once the coordinator has nothing automatic left to do. While a set-aside is under way, no chat of that bank is claimed.
- **Details:** `source_id` stays empty on the repair row and the chat's id goes in the checkpoint, so an older release fails the row harmlessly instead of treating it as a chat. A finished or cancelled repair must not stop a later one: reopen it, or use a new key per try.
- **Must hold:** an accepted chat is never deleted; a crash at any step resumes safely; a deleted chat is never sent again; Memory off and account erasure win over repair.
- **Tests:** account 2's exact story end to end, publishing without a set-aside; a live chat blocks, older imported chats fail behind it, and everything is learned; an outage longer than two full rounds of tries ends with the chat learned and nothing deleted; a repair try survives waits, failures and a restart, and is never repeated; a job that crashes the worker every time ends set aside or shown, not retried for ever; a sent leftover with no facts does not stall the bank; a paused lane is left alone; a chat that fails twice is set aside and the rest are learned, oldest first; set aside, then retried, and its facts really are extracted again; refused merge into an edited memory, then the edited memory is back; a crash after each step; two blocking chats; the person deletes the blocking chat during repair; Hindsight down; Memory switched off; a Remove during repair.
- **Produces:** `requestBankRepair`, and `reopenChatDelivery`: engine `reopen` with fresh tries for **any** failed chat still wanted, whatever its code, sent or not, with or without facts. The person's Retry and `memory-drain` refuse the non-retryable ones, and the resend tools refuse chats never sent.

### T8. Admin data (after T1, T4)
- **Owns:** new `mp/admin-health.ts`, `mp/admin-health-codes.ts`, `mp/hindsight-status.ts`, the GET routes in `src/routes/api/admin/memory-health/**`, `src/lib/client/api/admin-memory-health.ts`, and the shared types including the action requests T10 and T11 use.
- **Do:** as `admin.md` sections 2 and 5. One state per account, worst first; plain-word groups for every code; a cached check that tells "unreachable", "wrong version" and "wrong setup" apart.
- **Tests:** a marker word in every text column appears in no response or log; every code has a group; a member gets 403.

### T9. The deploy proves the workers are back (after T4)
- **Owns:** `scripts/deploy.sh`, `deploy-dev.sh`, `deploy-lib.sh`, `deploy.test.ts`, new `src/routes/api/admin/memory-workers/+server.ts`, `src/hooks.server.ts`.
- **Do:** as `workers.md` 3.4 and 3.5. After the health check, wait up to 60 seconds until every lane was seen on the new release. If not, a red warning naming the accounts by id, repeated at the end. No rollback and no second restart: chat is healthy and memory jobs wait safely.
- **Tests:** ok, late, switched off, older release without the route, no key, timeout; never a non-zero exit; both scripts stay identical in structure.

### T10. Memory in Administration (after T8)
- **Owns:** new `settings/_components/system/memory-health/**`, `system/pages.ts`, `SettingsAdminSystemPane.svelte`, `admin/+page.svelte`, `DegradedCapabilitiesBanner.svelte`, `i18n/settings.ts`, `i18n/chat.ts`.
- **Do:** as `admin.md` section 3: a "Memory" item in the System group before Diagnostics.
  - Top: one sentence of health, a Re-check button, four numbers (need attention, waiting, failed, oldest waiting).
  - Then accounts, those needing attention first, with one state each.
  - An account opens in a dialog (a sheet on a phone): what is wrong in plain words, since when, last learned, its worker, and only the actions that apply. Repair, Clear and Pause ask first.
  - The number of accounts needing attention appears on the menu item; the existing admin band on Home and in chat links here.
- **Tests:** each state in both languages, at 360 px, light and dark; keyboard and focus.

### T11. Actions and tools (after T7, T8)
- **Owns:** new `mp/admin-health-actions.ts`, the POST route in `src/routes/api/admin/memory-health/**`, new `scripts/memory-{retry-failed,settle-dead,fresh-start,upgrade-banks,lanes}.ts` with tests, `.fallowrc.json` entries for them, the runbook.
- **Admin actions**, all through the job engine:

| Action | Rule |
|---|---|
| Retry | `reopenChatDelivery` for every failed chat still wanted, oldest first, and the owning job of a blocking note or replacement. In a blocked bank the coordinator decides the order. An edited message whose edit was refused fails again by design: show the reason |
| Repair | `requestBankRepair`; never works inside the request |
| Clear | Only never-sent chat jobs whose chat is gone. Never deletions or edits |
| Pause / Resume | The lane. Never the person's own Memory switch |

- **Tools:** each is a dry run unless `--execute`, prints counts and ids only, and refuses without a fresh paired backup.
  - *Retry failed* and *lanes* (list, pause, resume): the same functions as the actions.
  - *Settle dead:* cancel queued jobs of withdrawn or accepted, never-sent messages.
  - *Fresh start:* rewrite the branch's tool, which refuses the Tester's real state (`legacy.md` 5). Excluded account only: cancel its jobs, move to a new epoch, delete its manifest and legacy rows, start an empty Hindsight account, clear the exclusion. Keep the branch tool's closed history (declined choice, control interval), or old imported chats could be taken up later. It reads the jobs again inside the write, because a `preparing` account keeps queuing. If something was sent after all, it erases that bank with the existing `cleanup` job.
  - *Upgrade banks:* one `provision` job per bank on the old configuration; refuses a bank whose account's labels are not verified for the current epoch.
- **Tests:** a second press does nothing; retry reaches each kind of failure in `rootcause.md`; the Tester tool on an account with the Tester's exact state, never sent and sent.

### T12a. Mockups show what was built (owner, 27 December; after T10 and T11)
- **Rule for the whole plan:** a task that adds or changes a screen also updates the 3.0 design package (`docs/design/ui-refresh-2026-12/`), so later agents see the app as it is: the clickable mockup, its pictures in `shots/`, the words in `SPEC.md`, the lists in `README.md`. The owner approved T10's screens as built.
- **Release 1:** Administration's Memory page, the account dialog and its confirmations (`mockups/prefs/`); the notice on Home and in chat (`mockups/notices/`, and `home/` if it draws the notice).
- **Release 2:** T15 does the same for the Memory page and its dialogs, which the package does not draw today; T13 and T21 for settings they remove.
- **Check:** `check-pages.mjs`, `verify.mjs`, and each new topic compared side by side with the real app.

### T12. End to end, words, docs
- **Owns:** `tests/e2e/**` for these features, the affected `AGENTS.md` files, `docs/configuration.md`, `deploy/README.md`, `deploy/hindsight/README.md`, an ADR-0071 note.
- **Do:** new `admin-memory-health.spec.ts` with a `@smoke` case; page lists in the existing admin specs; a status-line spec for the Memory page.

**Release 1 is done when**, on staging: a new account learns from its first chat with nobody doing anything; a deploy brings all lanes back by itself; a planted blocked account repairs itself while a second one keeps learning; each planted problem shows on the Admin page; the Memory page sits still during updates.

---

## 6. Release 2: Old system gone

Starts after P7. Before that, the Tester and the old banks still need the code being removed. Expect more conflicts than `legacy.md` lists, because Release 1 changes some of the same files.

| Wave | In parallel |
|---|---|
| 1 | T13 judge and consolidation · T14 retention gaps · T15 Memory page dialogs |
| 2 | T16 old projection and migration tools |
| 3 | T17 free live data from old rows |
| 4 | T18 imported history, migration code |
| 5 | T19 labels, old bank configurations |
| 6 | T20 last states, columns, triggers |
| 7 | T21 words, docs, Fallow · T22 end to end · then the two reviewers |

Every task runs its own unit tests, and `npm run check` must be clean at each merge.

**T13. Remove the judge, nightly consolidation and their settings**
- *Owns:* `memory-judge/`, `memory-consolidation/`, `memory-recuration.ts`, `memory-control-model.ts`, their importers under `chat-turn/`, `env.ts`, `config-store.ts`, the admin settings registry and AI tasks page, `i18n/settings.ts`, `local-helper-provider.ts`.
- *Do:* cherry-pick `bee06b630`, then `fc871334e`. Move shared helpers out of `memory-control-model.ts` before deleting it. In `context-selection.ts` **keep main's `allowPersonalData === false` guards; they protect privacy.**
- *Tests:* chat, streaming, conversation, settings-admin, login specs.

**T14. Close the retention gaps** (the upgrade plan's tasks 1.1 to 1.6)
- *Owns:* `deploy/hindsight/**`, `mp/hindsight-client.ts`, the cleanup branch of `mp/delivery-runner.ts`, `mp/bank-repair.ts`.
- *Tests:* as written there, plus: a set-aside chat's operation row goes too.

**T15. The Memory page as dialogs** (the upgrade plan's M3 and M4)
- *Owns:* every Memory file in `src/routes/(app)/knowledge/_components/`, `i18n/knowledge.ts`, the Guide entry and drawing, `memory-replacement.spec.ts`, `memory-subjects.spec.ts`. It also deletes `MemoryList.svelte`, `MemoryQuarantineReview.svelte` and the old-system notices, so nobody else edits this page.

| Today | Becomes |
|---|---|
| Entry: a page of four cards | One dialog, a sheet on a phone |
| Edit: its own page | The same dialog, switched to editing |
| Add: its own page, "Save changes" | A small dialog, "Add" |
| Remove: its own page | A confirmation dialog |

- *Mockups:* the Memory page and its dialogs join the 3.0 package in the same task (rule in T12a).
- *Tests:* unsaved text, an entry changed meanwhile, and "we don't know if that saved" still work inside the dialog; a search link opens the entry over the list; both languages, light and dark, phone and desktop.

**T16. Remove the old projection and the migration tools** (after T13)
- *Owns:* the files in `8cebd728e`, `1f43756fc`, `c73548b39`, `a3f577bfd`, cherry-picked in that order.
- *Do:* re-export `countVisiblePersonalMemory`. Do not take the branch's other commits.
- *Tests:* knowledge, home and chat specs.

**T17. Free live data from old rows** (after T16) (**high risk**)
- *Owns:* migration 153, `schema.ts`, journal, `prepare-db.ts`, `account-lifecycle/user-scoped-tables.ts`, the owner's data export, `mp/revisions.ts`, `mp/publication.ts`, `memory-context/policy-screening.ts`, `mp/quarantine-policy.ts`.
- *Do:* 29 accepted memories are checked against old tables on every use (`assertAuthoredMigrationSourceCurrent`, `verifiedMigrationAuthoredWording`). The migration picks accepted sources whose context names a `legacyItemId` or `legacyReviewResolutionId`, sets the exact-wording mark where the old row says the person edited it, and removes the two references. Check first whether any stored hash covers the context. Then the code reads only the new places. Forgotten statements (decision 5) go into their own table, which account deletion and Clear Memory must also empty and the export must include. Release 1's code must still work with the migration applied.
- *Tests:* on a synthetic database with every kind of old row: same visible memories, wording and hidden chats before and after, with the old tables emptied.

**T18. Replace the imported-history rule, delete the migration code** (after T14, T15, T17) (**high risk**)
- *Owns:* `mp/imported-history.ts`, `mp/migration*.ts`, `mp/quarantine*.ts` with its route and hook, `mp/delivery-runner.ts`, `mp/delivery-job.ts`, `migration.integration.test.ts`.
- *Do:* `inspectMemoryMigration` still decides which imported ChatGPT messages enter Memory. Write a small native version giving the same answer, including the text match against forgotten statements from T17's table (`knownQuarantineWithdrawal`). Run old and new side by side on every existing test case, then switch. First move `initializeNewMemoryAccount`, `setMemoryEnabled` and `accountFor` to live files (`legacy.md` 3a). Then delete the rest (3b, 3c).
- *Tests:* imported history, delivery, publication, ChatGPT import; the authored-publication cases move out of the migration test before it goes.

**T19. Remove the label tools and bank configurations 1 and 2** (after T18)
- *Owns:* `mp/label-*.ts`, `mp/fact-classifier.ts`, `mp/labels-verified.ts`, `mp/bank-config-restore.ts`, `mp/bank-configuration.ts`, `mp/contracts.ts`, their scripts.
- *Do:* put configuration 3's text in one place first. After this there is no way back to a release that knows only configuration 2.

**T20. Remove the last states** (after T19)
- *Owns:* migration 154, `schema.ts`, journal, `prepare-db.ts`, `account-lifecycle/**` lists, every reader of `authority` and `memory_migration_excluded` (`legacy.md` 3e).
- *Do:* stop reading **and declaring** everything migration 155 will drop. Drizzle names every declared column in each read, so a leftover declaration would break sign-in while Release 3 deploys.
- *Tests:* Release 2 runs against a database that already has 155 applied (a draft of it is written here); Release 1's code gives Memory to an account Release 2 created.

**T21. Unused words, docs, `.fallowrc.json`, the dead admin settings rows.** Fallow keeps one known cycle.

**T22. End to end:** knowledge, memory and settings specs; a ChatGPT import; account deletion; Clear Memory.

**Release 2 is done when** a search for the judge, consolidation pipeline, projection, migration, quarantine, `legacy` and `preparing` finds only database history and docs, and one account's memories are the same before and after on a synthetic copy.

---

## 7. Release 3: Old tables dropped

- **T23.** Migration 155 drops the tables with no reader left (`legacy.md` 3d), `authority`, `memory_migration_excluded`, `home_memory_review_dismissed_at`, and 154's trigger. *Owns:* the migration, journal, `prepare-db.ts`, `seed-campaign-data.ts`. Release 2 must already serve against it (T20's test), because it keeps running during the deploy, and an automatic rollback does not restore the database.

---

## 8. The engine upgrade, afterwards

The upgrade plan's Phases 2 to 5, unchanged, once Release 2 is stable. Two corrections: "re-pin any scoped workers" disappears, and pausing delivery means switching Memory's worker off in Administration. Starting it only then means a problem has one possible cause, not two.

---

## 9. Production steps

Before every write: a paired backup (app database, Hindsight database, secrets) no older than four hours. Every tool runs dry first and its counts come to you. Reads are ids, counts, states and times only.

| Step | What | If it goes wrong |
|---|---|---|
| **P0** | **Staging, one-time setup.** ai.dev has no Memory today. Connect it to the spare engine on the same server with its own keys, **never production's**. First check whether that engine shares the graphics card's queue with production | Remove the settings |
| **P1** | Release 1 on staging. Plant problems, watch repair and the Admin page. Measure chat while a large account learns: this decides whether decision 1 holds | Do not go on |
| **P2** | Deploy Release 1 to production, app worker still off. The seven old workers stop by themselves, as at every deploy. Check that the app has every setting the old workers had. Refresh the server's own copy of the deploy script once | Normal rollback. A self-repair still queued fails under the old release without touching Hindsight and is planned again after going forward. **From P5 on:** the old release knows no pauses, so switch "Hindsight background processing" off in Administration before any rollback, and before any deploy whose previous release is still the old one (`deploy/README.md`) |
| **P3** | Run "settle dead": 27 jobs plus account 2's leftover one | Nothing was ever sent, so nothing is lost |
| **P4** | **Tester fresh start.** Before the workers move: the app's worker would otherwise send its 6 old chats | From the backup |
| **P5** | **Move the workers.** Disable the seven units. Pause every lane. Set the worker switch on, remove the new-accounts `false`, restart the app. Resume one account first and watch one chat being learned, then the others one by one | Switch off in Administration at once, no restart. Clear that switch again afterwards: it beats the server's setting and would outlast the next deploy |
| **P6** | **Retry everything stuck.** Resuming account 2 lets the self-repair retry its blocking chat and then its 35, oldest first. Then "retry failed" for account 8's 23 and the single failures no repair picks up. Recount before starting. Done when every failed message is learned, withdrawn, or listed with its reason | The chat is set aside; the others continue **First count again** the waiting or failed messages said before the account's last Remove (0 on 2026-12-27); leave any such account out |
| **P7** | Upgrade the 12 old banks, then watch a few days | Banks keep working on the old configuration |
| **P8** | Deploy Release 2, staging first. After it the seven old units cannot return | Rollback works: no table is gone |
| **P9** | Privacy repairs: the missing database rule in 9 schemas, 249 leftover message copies (permanent), 30-day limit. Explain the ninth schema, which has no account, before touching it | Permanent; counts shown first |
| **P10** | Backup, then deploy Release 3 | **Cannot be undone** except from the backup |
| **P11** | Delete the seven units, permits, dispatcher and re-pin script | Kept in the backup |

**Success after P6:** no account blocked, no failed message without a reason on the Admin page, and account 2's "last learned" is current.

---

## 10. Risks

| Risk | Guard |
|---|---|
| Memory work slows chat | Measured in P1 before production; the same lanes can move into a separate service |
| Self-repair deletes too much | Only unpublished chats, only after one more try, never for an outage, never a person's note, stops after three in a day, tested with a crash at each step |
| Late retries refused for their date | Oldest first, before the account's newer chats |
| Two workers during the move | Claims are atomic and limits are counted in the database; the old worker also refuses to run when the app's is on |
| Removing old code changes someone's memories | T17 and T18 compare before and after on the same data |
| The large removal hides a mistake | Three releases, one merge at a time, two reviewers who wrote none of it |

**Not proven yet:** what first failed on accounts 3 and 8 (T1, T2); chat smoothness with memory in the same process (P1); whether staging's engine shares production's queue (P0); why there are nine schemas for eight accounts (P9).

---

## 11. The independent judge

A fresh agent that had not written any of this read the plan against the deployed code, the engine's source and the old branch, in three passes. It also tried the T2 change in a scratch copy and ran the memory integration tests. **Final verdict: approve with changes, no blocker left.** The last three changes are its own wording, put in as written; it stated that with them it has no open blocker or major finding.

| First pass: 5 blockers, 8 major | Change |
|---|---|
| Switching the workers on would have sent the Tester's old chats | Tester fresh start moved before the workers (P4) |
| A refused merge would hide an edited memory and block later chats | Frozen wording lets go (T2); a refused chat is set aside at once (T7) |
| Non-retryable failures had no way to be retried | `reopenChatDelivery`, used by the Admin page and a tool (T7, T11) |
| A set-aside chat would later have been "learned" with no facts | New operation id, written out in T7 |
| T2's check could not run where it was placed | T2 rewritten, and much smaller |
| Hindsight can regroup edited memories with no new chat | Second part of T2 |
| Self-repair would have deadlocked, lost its trigger, or set aside account 2's good chat | T7 redesigned as a coordinator plus a small job |
| Two tasks needed the same file | Waves reordered |
| Release 3 could have broken sign-in while deploying; going back from Release 2 would have cost new accounts their Memory | T20 and migration 154 |
| Release 2's briefs were too thin | Files and tests added, and a second review before it starts |

| Second pass: 1 blocker, 4 major | Change |
|---|---|
| The order rule could hold back the very chat that unblocks the account | Applies only to unsent chats, never to the blocker |
| Deleting the old wording rule loses exact words without a merge | Kept for display only, never refuses |
| A short outage would have set good chats aside | Outages never count |
| A refused regrouping would have set aside one innocent chat after another | Regrouping is let go; late chats get the normal check |
| The coordinator could not remember its own tries, and had dead ends | Exact conditions, a stored field, and a way out for each case |

| Third pass: 3 major | Change |
|---|---|
| The coordinator's rows overlapped, and one could retry a crashing job for ever | Rows have an order and limits |
| An edited memory nothing cites any more would still block innocent chats | Case (c) in T2 |
| The check for late chats would have let an older message undo a newer edit | A separate late-chat check in T2 |

---

## 12. Changes made while building

| When | What was found | Where it goes |
|---|---|---|
| T1 | Account 3's failure reproduces when a chat with no facts tried to publish a bank that still held a withdrawn chat's facts. Fixed. That this was account 3's real cause cannot be proven: the old record lost it | T1 |
| T1 | A chat **with** facts beside a withdrawn chat that is not cleaned up yet still fails for good, and then blocks that cleanup too | T2, part 3 |
| T1 | A failed edit can store a raw error message on its job, and an edit that only met an outdated snapshot is undone for good | T2, part 3 |
| T1 | The job engine logs whole error objects; a database error can quote its values | T4 (`jobs/runner.ts`) |
| T1 | Accounts still `preparing` keep the old generic code, because `migration-recovery.ts` needs it | Removed with that file in T18 |
| T6 | The pause switch is honoured wherever an account row is made, not only at sign-up | T4 and T5 do the same; the switch goes in Release 2 |
| T4 | `drainMemory` on a paused account claims nothing and loops to its deadline (60 minutes) | T7, which owns `operator-tools.ts`: check the lane first |
| T4 | A release is known only by its folder name; deploying the same commit again gives the same one | T9 also compares when the lane was last seen |
| T4 | No lane rows exist until the worker has run once | T11's "pause all" takes its list from `readWorkerStatus().lanes`, which names every served account anyway |
| T4 | If undoing a deploy's drain fails, chat and Memory stay held until a restart | T9: say so loudly |
| T4 | A Remove or cleanup on a paused lane starts, but may still wait on a held Edit or a chat already sent | T11: the pause dialog says so |
| T5 | Withdrawing any chat also cancels that person's older never-sent jobs, so some of the 27 dead jobs may be gone before P3 | P3 counts again first |
| T5 | An account with old memories but no account row would now start on Hindsight without a migration. Production had none on 27 December | P2 checks again |
| T5 | An open "Earlier in …" part of a subject closes when Memory changes | T15, which redesigns that page |
| T5 | The page was not checked in a real browser | T12 |
| T9 | Production runs the copy of the deploy script in its app folder, which no deploy updates | P2 refreshes it **first**, or that deploy will not run the new check |
| T9 | Staging runs the previous release's script, so its first deploy does not check and the second does | P1 deploys twice |
| T9 | Not tried against a real app or a real deploy yet | P1 |
| T2 | Both of account 8's failures reproduce: (1) the first version reached Hindsight but was never accepted; (2) the resend was never sent because the bank was blocked, and the first version's cleanup then ran. Fixed: such a message is learned whole, unless anything the person removed or edited rests on an earlier version. That account 8 followed exactly these paths is not proven | T2; T7 reopens the two old rows |
| T2 | "Let it go" taken literally would have taken the edit off the page. An edited memory Hindsight stops citing now stays shown as it was, so decision 3's "missing for a while" no longer applies to edits | T2 |
| T2 | A chat no longer waits for a withdrawn chat's cleanup: publication leaves the withdrawn document out. If Hindsight had merged the two, the chat's fact stays hidden until the bank's next publication | Reviewed separately; T7 if a small safe fix exists |
| T2 | Still able to block a bank for good: an exact edit whose own facts vanished or changed in Hindsight; an edit whose undo ran out of tries; an edit kept for its Retry after Hindsight's own errors; a cleanup whose replacement facts merge into an edited memory | T7: shown as "needs a look", with Retry for the owning job |
| Review of T2 | An independent review broke the merged change: an older chat could undo an edit when Hindsight regrouped them later (the plan's case (a) is wrong there), an edit could lose its protection or vanish after a joined chat was deleted or resent, a resend could fail for good, and a carried or merged memory could disappear. 16 failing tests, all reproduced | Back to T2's author; protection now comes from the accepted edit itself, not from the last published row. Reviewed again before Release 1 |
| T8 | A failed deletion was shown, but the plan gave no way to retry it | T11: Retry also covers failed cleanups and Removes, and a failed edit that left something behind; for deletions also while the person's Memory is off |
| T8 | The state list ranks "worker missing" above "stuck" and "failed", because it is their cause. A chat already set aside is shown but does not count as needing attention, because it holds nothing up | T10 |
| T8 | Two setup faults look alike to the status check: a wrong tenant binding reads as "wrong version", and the extension's build mismatch as "unreachable" | T14, which owns `hindsight-client.ts` |
| T7 | Self-repair lives in four files (`bank-repair-rules/-steps/-worker` and `bank-repair.ts`), because one made an import cycle. The chat's id is in the job's request id, since the engine clears a checkpoint on failure | T12 documents it |
| T7 | A note or a replacement whose job ended as "do not retry" can be released by nothing: the engine's Retry refuses it, and the new functions are for chats only | T11: a deliberate reopen for exactly those jobs |
| T7 | A failure that self-repair will take up by itself (an outage, a first failure) still reads "failed, needs attention" in the Admin data for some minutes | T11: ask the repair plan whether it goes on by itself |
| T7 | `drain` does not run the worker's tick, so the operator's drain repairs nothing | P6 relies on the running worker, not on a drain |
| T2, second round | Protection now rests on the accepted Edit; one function (`acceptedView`) decides what publication and both checks see, and accepted facts a rule of ours took off the page come back in accepted words. Seeded random histories test it. The earlier row about a chat merged with a withdrawn one is out of date: nothing stays hidden there | T12 rewrites those paragraphs of `mp/AGENTS.md` |
| T2, second round | A chat refused for its content must not be reopened while an Edit's undo is pending: the two block each other | T11 (`chatReopenVerdict`) |
| T2, second round | Newer facts Hindsight later groups with an edit are shown unchecked, and that wording can leave out the edited value | Known limit; the review judges it |
| T11 | Every tool run with `--execute` needs a backup at most four hours old, pausing and resuming included. Pause and Resume in Administration need none | P5 uses the Admin page for resuming one account after another |
| T11 | "Upgrade banks" also lists banks on configuration 2 | P7 may show more than 12 |
| T11 | The Tester's fresh start also deletes that account's 3 forgotten statements, so decision 5's table will hold the other people's only | Said to the owner before P4 |
| T11 | Failed bank upgrades and failed repairs are not covered by Retry | Run "upgrade banks" again; repair goes on by itself |
| T11 | The older resend and reattach tools do not know the rule about a half-done Edit | T11's author, before the reviews |
| Second review of T2 | Not ready: 20 failing tests, all reproduced. Removing a memory and then editing its message stops an account for good (**the live release has this too**); a regrouped newer fact can push an edit out and let the corrected value back in; replaced edits can return, also through the upgrade itself; a refused changed message can take later versions with it | T2's author, third round, with a simpler rule: an accepted edit is its own card in the person's words until a named event ends it. Design agreed before code; then a reviewer who has not seen it |
| Second review of T2 | A rollback from Release 1 to the live release can stop accounts whose edits this release kept; most recover by themselves after going forward again, some chats need Retry | P2's rollback step says so |
| T2, third round, design agreed | An accepted edit is one card in the person's words, read from the edit itself. No Hindsight grouping that contains an edit's own fact is shown. No chat is refused because of an edit: a newer one either ends the edit for good or stands beside it, an older one stands beside it or its corrected value is left out. An ended edit never returns, also when the chat that replaced it is deleted. Decision 3 (edits may lose their exact words) is no longer needed | T2; its author writes those paragraphs of `mp/AGENTS.md` |
| T10, last round | Tried against the real route with a stand-in for Hindsight: 32 runs, no errors. Odd server answers found: "stuck" right after a Resume, "stuck" hiding the real reason, "needs a look" lingering for a day after everything was retried, and an account closed by a repair that cannot be told from a held memory | T11's author, before the last review |
| T10, last round | The approved picture of a blocked account ("Something failed", 35 waiting) cannot occur on the real server; the mockup now shows "Needs a look" for it | Owner told |
| T12 | Two notices in a chat stood side by side on a narrow window and squeezed the thread; the older operator scripts ignored Administration's settings | Fixed, with tests |
| T12 | `HINDSIGHT_CONCURRENCY` above 1 does nothing: the worker runs one memory job at a time, as decision 1 says. Administration still calls it "Parallel Hindsight jobs" | T13 or T21: remove the setting |
| T12 | With the worker switched off, Repair still answers "It runs by itself" | Small; T21 |
| Review 3 (all but edits) | Not ready to switch the worker on; reproduced (12 red tests). (1) After hours without the model behind Hindsight, healthy chats are set aside for good and the page stays green. (2) A deletion gets three tries within seconds, then nobody takes it up. (3) Deleting a chat never sent, in a bank Hindsight does not hold, fails for good. (4) The headline is green while accounts are paused, stuck in preparing, or an erasure waits. (5) A landed chat that Hindsight always answers with a 5xx undoes Repair for ever (conditional) | 1, 2, 3, 5: T7's author. 4: T11's author. The same reviewer checks the result |
| Review 3 | Smaller: the fresh start's backup check misses rows changed in place (T11); one tick replans a bank of 5,000 chats up to 25 times; an unsent chat that ends `memory_worker_lost` is never taken up (T7) | As named |
| T7, round 2 | A failure counts against a chat only once another chat was learned after it (`hindsight-evidence.ts`). Then two tries a day apart instead of one, since a single one can fall into the next outage; this refines decision 4 | Owner told; the last review checks it |
| T7, round 2 | Deletions are retried by themselves without limit (`deletion-retry.ts`), also with Memory off, a paused lane or a deleted account | Done. The reviewer's 9 repair tests pass; two needed the worker's new step and a stand-in that can delete a bank |
| T7, round 2 | P6: an old `native_not_found` cleanup finishes by itself only when no chat of its bank was ever sent. Otherwise it stays an error and shows as late | P6: look at account 1's three |
| T7, round 2 | "Hindsight has done nothing for two hours" can also be one bad chat on a quiet server; the page says so | Accepted |
| Review 4 (repaired self-repair) | Not ready, reproduced. BLOCKER: self-repair marks a sent chat "never sent"; if the person then deletes it, no DELETE goes out, its text can stay in Hindsight and its bank stops learning. MAJOR: a try can be used up by an operation that died in the outage, so an innocent chat is given up; Memory off plus one deleted chat gives an alarm that never ends. Smaller: a clock that ran ahead, a narrow false proof, a wrong reason after Clear Memory | T7's author, then the same reviewer |
| Review 4 | The live release's resend tool sets the same mark, so a chat resent by hand and deleted before it was sent again may have left its text in Hindsight | P9: compare each bank's documents in Hindsight with the chats that are still wanted, by id and count only |
| Owner, 2026-12-27 | The Vercel AI SDK 7 work (`feat/ai-sdk-7`) goes first; this release is built on top of it. A trial merge at 532ecb520 has no conflicts | Merge it here once its session says it is final and before the last reviews; P0 and P1 come after its own release |
| Owner, 2026-12-27 | AI SDK 7 and Memory Release 1 go live together, in one deploy. `feat/ai-sdk-7` is final at 532ecb520 and is merged here before the last reviews | P1 also tries chat, tools and Stop on staging. P2 carries both, so a rollback takes both back. After P2, one short live message each to Mistral, DeepSeek and Fireworks, if the owner agrees: the last two were never tried live on SDK 7 |
| Owner, 2026-12-27 | Staging (P0 and P1, with the push it needs) is approved in advance, once the final reviews and the release gate are clean, and so are a couple of prompts to Mistral, DeepSeek and Fireworks. Production stays untouched: P2 to P11 each still need their own yes | Tell the owner when staging is done |
| T7, round 3 | The blocker is fixed: every deletion sends its DELETE, whatever the row says. A try counts only if it sent the chat. The reviewer's tests pass on the merged code | Done |
| T7, round 3 | Not provable against the stand-in: whether Hindsight 1.3.1 lists an observation for long after its fact is deleted. If so, the cleanup would keep retrying and alarm | P1: delete a chat whose fact was merged, and watch |
| T7, round 3 | Cleanups that "succeeded" without a DELETE under an earlier release are not found by this change | P9: the comparison of documents already noted |
| AI SDK 7 trial | Full gate on both together (818e6796a): all green but five unit tests that timed out while the Mac was out of memory; both files pass alone | Merge after T2 |
| T2, round 3 | The random histories kept finding new causes: six fixed since the merge. Three broke the safety rule (something taken away was on the page again) | Wide run of 1500 fresh seeds decides whether the present rule stays |
| T2, round 3 | Possible simpler rule: a chat touched by an Edit or Remove shows its facts only in their own accepted words, never through observations. Price: no grouping, and a fact reworded on relearning disappears until said again | Owner's choice, since people would see it. Not built |
| T2, round 3 | The histories skipped two cases that never finish: an Edit beneath a message that was changed (the account stops learning) and a Remove relearning such a message. Said to be in the live release too | Must be fixed before the release: branch memory/t2-deadends, then both exclusions are lifted |
| T2, round 3 | The test's expectation was changed for eight seeds | The fresh reviewer checks each |
| Owner, 2026-12-27 | "Yes, switch to the stricter rule if it fails": if the wide run of fresh histories finds another way something taken away comes back, the stricter rule replaces the present one. If it passes, nothing changes for people | Decided |
| Owner, 2026-12-27 | The Spaces session starts work overnight beside this one | Its rules were sent earlier; the Mac and staging are shared |
| T2, wide run 6000-7799 | 1800 fresh histories: nothing taken away came back. One real fault (a wanted fact left the page after an Edit of a message sent again unchanged), fixed; one wrong expectation (6413) | Present rule stays unless 8000-9999 finds one |
| T2, dead ends | Both have short histories. The second needs no changed message: two actions on one chat, one after the other. An Edit then stops the account; a Remove leaves later messages off the page | memory/t2-deadends |
| T2, dead ends | Self-repair and Retry do not take up such a job, and a stuck Remove is shown nowhere in Administration | Same branch: recovery, also for jobs written by the live release |
| T2, seed 6413 | A new note ends the Edit and its card goes, but the note's words appear only with a later publication | Author checks whether that wait can last for good |
| T2, seed 6413 | A fault after all: what ended an Edit can stay off the page for good when Hindsight files it under an entry without saying it. Nothing taken away comes back | Being fixed: it stands on its own line until an entry says it. Then 2000 fresh histories |
| T2, seed 6413 | Without any Edit, a note Hindsight files the same way reports "applied" and is not on the page either | Not in this release. Author finds out whether live does the same and whether recall finds it; for Release 2 |
| T2, wide run 8000-9999 | 8 of 2000 failed, none by something taken away coming back. Six are an Edit or Remove that never finishes, by new routes; two are a wanted fact leaving the page | Six to memory/t2-deadends, with one general way out: a failed action is ended from what is wanted now, not from its saved plan |
| T2, display rule | Five faults come from one clause: a fact Hindsight does not show, with no rule of ours in play, stays off the page. Simpler: an accepted, standing fact that no shown entry holds stands on its own line | Built aside on memory/t2-simple. Owner asked |
| Count on production, 2026-12-27 | Accepted, unrevoked facts under no published row: 73, against about 6,000 rows. Largest account 43 against 4,147; two accounts none | The price of the simpler rule: about one line in a hundred |
| T2, way out | An action whose tries are used up deletes the documents of the chats it touched and ends: a Remove as done, an Edit as refused. Their messages are learned again through the ordinary delivery | Approved with six conditions; the first: what was removed must not come back when its message is learned again in other words |
| Spaces build | Runs in its own session (local_9858ad37-889a-4576-a89e-3e7d406a812e): branch feat/spaces from 532ecb520, worktrees `spaces` and `sp-*`, ports from 6200 | Tell it: when staging tests start and end; when Memory and SDK 7 are on main, with the highest migration number; if anything above 159 is needed here |
| Owner, 2026-12-27, about 22:20 | Production approved for this release, on a condition: "deploy to staging, run your real Hindsight tests to confirm its all working as you intended. If that criteria is met, please deploy to production, with the Vercel work included from the other chat, and test it live again. Only stop working once you confirmed everything to be in order. Then let the new session know you've freed up the staging slot." Replaces the earlier rows that kept production untouched | Read as P2, P3, P5, P6 and P7, each after a backup and in this order. P4 deletes the Tester's old memories for good and is asked separately. P8 to P11 belong to Releases 2 and 3 and are not covered |
| P4 without a yes | The other steps do not need it: P5 pauses every lane, and the Tester's simply stays paused, so none of its old chats is sent | Without P4 there is no account to test Memory on live, except by watching counts |
| Owner, 2026-12-27, about 22:30 | "Yes you may delete Tester's memory and start it fresh." P4 is approved, as counted before the question: 116 items (21 active, 34 inactive, 58 retired, 3 forgotten), their history and bookkeeping, 6 old chat messages waiting; chats, files and settings stay | P4 in its place in the order, after a fresh backup and a recount. If the counts differ much, stop and say so |
| Owner, 2026-12-27, about 22:30 | "I also approve you removing the old memory system's code and it's tables." Releases 2 and 3 may be built and deployed | After Release 1 runs well on production, and in two deploys: once the tables are gone there is no way back but the backup. List the tables with their rows before dropping them. P9's other deletions (249 leftover message copies) were not part of it |
| Owner, 2026-12-27, about 22:40 | "You may include the simpler display rule in this release." | memory/t2-simple goes into memory/t2 once its tests pass |
| Owner, 2026-12-27, about 22:50 | Confirms the full removal of the pre-Hindsight memory: "I approve, you may remove that fully. I'd like you to make sure current memories with Hindsight work, as you said, stop dependence on the old tables." They will not go back to it | T17 is the condition for the drop: before migration 155 runs on production, compare every account's page, wording and hidden chats with the old tables emptied on a copy. No further question before the drop, unless a count or that comparison is not as expected |
| T2, display rule | In memory/t2 (fecc697c9, fix 609f65ff7). The new demand (whatever stands and is held by no entry is on the page) failed 46 of 200 histories under the old rule, none under the new | 2000 seeds from 10000: nothing taken away came back; 7 failures from one bug in the new code, fixed; two of the kind that never finishes, for the way out. 12000-13999 running |
| Reviewer's self-repair fuzz, seeds 12, 20 | "Deleted from the other person" is not a fault. Traced on 4b8c2d208: 14 deletes, all sent by the owner's own job in the owner's own bank; the other person's own repair ran after an outage | The test was too strict |
| Reviewer's self-repair fuzz, seed 23 | A message its own check refused through both tries stays failed. Followed nine more days: with the next new chat it is set aside, its text leaves Hindsight, new chats are learned | As designed; Retry takes it up |
| T2, way out | Conditions 2 to 6 proven by its author. Condition 1 open: an older chat's corrected value, learned again in words that share almost nothing, could stand beside the edited card | Being tested; must be closed before the merge |
| T2, note without an Edit | A note Hindsight files under an entry that does not say it: live does the same, and recall does not find it when asked | Release 2 |
| T2, way out, condition 1 | The hole is real: a corrected value can come back when its old chat is learned again in other words (2 of 6 cases). Closed by the question the app already asks on relearning: what is doubtful stays out. Price: now and then a wanted fact of that one old chat | Approved. Still to prove: the same on the path of a dependency repair or a resend, an Edit that has ended, a judge that is away |
| T2 | memory/t2-deadends becomes the common line: it merges memory/t2 and lifts both exclusions in the random test | Final reviews start on its head |
| P0, looked at 2026-12-27 | The spare engine `alfyai-memory-stage-gpu` (127.0.0.1:18894) runs, is healthy and uses the very image production uses, with its own database and keys. It shares the local model's server and the two retrieval services with production | Long tests on staging can slow production's chat: keep them short, watch, and stop if it shows |
| P0 | Three of its settings are out of date: the model name (qwen3-6-27b, production has nemochonk-nano-uncensored), the activity address (port 13003, a test app, not ai.dev), and concurrency 6 without the priority and JSON settings production has | Change them in the spare engine only, after keeping a copy of its settings, once the code is ready |
| P0 | Its database holds 19 tenant schemas from earlier tests | Left alone; staging gets new ones |
| P0 | The server's root disk is 91 % full (20 GB free) | Check before each deploy and backup |
| T2, overruled value | Two holes, both with the way-out author: the comparison looks only at the version just before, and an action that relearns an older message asks nobody | Same fix, both paths |
| T2, wide runs 10000-13999 | 4000 fresh histories under the new display rule: nothing taken away came back and nothing wanted was lost by the rule. 7 failures from one bug, fixed (609f65ff7); 4 Removes or Edits that never finish: 10734, 10557, 12618, 13808 | The four must pass on the joined code |
| T2, joined | memory/t2 = memory/t2-deadends = e06b39648. A corrected value was let through on the repair path too; one question now guards all three ways a message is learned again. The four seeds that never finished (10734, 10557, 12618, 13808) end with nothing held | 1200 seeds from 14000 and the suites are running |
| T2, seed 10557 | An Edit that only took something away loses its card when its chat is learned again and Hindsight files the rest as a separate fact in new words. Older than this work | T2's author fixes it; reviews start after it |
| Owner, 2026-12-27, about 23:15 | Asleep until the morning: "proceed as we've discussed earlier." The home folders of alfydesign and alfyws may be used for space for a time, and load on production at night does not matter: nobody uses it | Everything approved above goes on without them. Anything not covered waits for the morning. Clean up what is put in the home folders |
| P0, done 2026-12-27 23:18 | The spare engine now has production's settings: same compose.yaml, one call at a time with 12 retries, model nemochonk-nano-uncensored, activity address on ai.dev (port 3002). Healthy, and one synthetic call through its gateway answered. Its key for the local model is unchanged | The settings before are in /etc/alfyai-memory/stage-gpu/pre-release1-20261227T221733Z. The staging app itself is untouched |
| P0, left for the deploy | Staging's app needs /etc/alfyai-memory/stage-gpu/alfyai-tenants.env and an app-runtime.env of its own: HINDSIGHT_URL=http://127.0.0.1:18894, the gateway model name, the stage inference key, worker off at first; loaded by a drop-in for langflow-chat-dev.service as production has | Written and switched on with the first staging deploy |
| T2, wide run 14000-15199 on the joined code | 1196 passed; three timeouts while the Mac was out of memory pass alone; 15106 fails: three wanted facts leave the page after an unrelated note, with no Edit or Remove at that point. Older than the join | T2's author, before the reviews: which condition says they do not stand, and why the test's general demand missed it |
| T2, takeBack | A crash before or after the DELETE, and the person deleting the message in that moment: four tests pass | Done |
| T2, lost card | Fixed (4d28220a5): the card stays in the person's words however its chat is learned again; a doubt costs a line of that chat, never the card. 1092 neighbour tests pass | Merged |
| T2, detail page | The earlier versions of an edited memory still show a part removed later through another entry. Page and recall are right. Older than this work | T2's author, next |
| Release candidate | 4f5f1c868: Memory with AI SDK 7 (532ecb520), merged without conflicts, same lockfile. Typecheck 0/0, Biome clean, 519 tests around the merge pass | Three reviewers started 2026-12-27, about 23:40: edits (new to the code), the whole release (new), self-repair and the way out (third look) |
| T2, detail page and seed 15106 | Both fixed and merged. 15106: a changed message teaches Hindsight only what is new in it, and the value that replaced an Edit was looked for among the new facts alone | The random test now asks for everything the person said and still wants; 62 histories pass, 1000 from 20000 running |
| Display rule, its limit | "Held" means a shown entry rests on the fact, also when its words do not say it. Such a fact has no line of its own. Seen in 15106: two entries over the same facts, and Hindsight dropped the one that said them | Same in the live release. Tell the owner: the rule as explained to them did not mention it. Look on staging how often it happens; Release 2 |
| Final review, edits: **blocker** | When a newer chat replaces one thing an Edit says, everything else in that Edit leaves the page for good. Worse than the live release. The random test's oracle shared the mistake | T2's author: only what was replaced goes; what nobody contradicted stays; decided fact by fact |
| Final review, edits: **second blocker** | An Edit that adds one thing to an entry is refused although the judge answers correctly: it is shown only the added fact's words, not the person's whole text. Live applies it. The random test accepted any refusal as fine | T2's author. The test must count a refusal nobody caused as a failure |
| Final review, whole release | **No blocker, nothing major**, four minor points, all fixed: the headline said all is well before Hindsight had answered; a rollback after P5 ignores pauses; a queued self-repair fails under the old release; the runbook did not name the environment files | The reviewer ran P3 to P5 with the real tools on a production-like synthetic database, and migration 152 forward, back and forward |
| Final review, self-repair: **third blocker** | Memory switched off and on while a stuck Edit is on its way out: the messages it took out of Hindsight are never learned again, and Retry does not help. New with this release | The way out's author. Rule to hold: what must be learned again is written down before the first deletion, and only learning, deletion of the chat or an erase ends that |
| Final review, self-repair: **fourth blocker** | A removed memory can come back: a Remove that finished after another Remove had rebuilt its message has no facts left in its record, and two places link a change to a message by facts alone. The next way out then learns that message whole | The way out's author: one function for the link, by `sourceIds` too. The stricter Edit rule would not help here: it is a Remove |
| Final review, edits: **fifth blocker** | An Edit made on the live release gets a card that does not know all its parts; a Remove of one part then says it is done while the card still says it | Counted on production (counts only): no accepted Edit exists there, 16 accepted Removes. **Decision:** an Edit that did not record what it holds gets no card and stays as the live release shows it; the inference goes. T2's author |
| Stricter rule, open question | The fourth blocker is something removed coming back, which is what the owner tied the stricter rule to. On first reading that rule needs the same missing link, so it would not have helped | T2's author answers on paper. If the reviewers' random histories bring back anything removed after the fix, the stricter rule goes in |
| Stricter rule, answered | As written down it would not have stopped the fourth blocker: it reads the same record of facts that was empty. The link has to be fixed under either rule. With the link fixed it would be a second guard, because relearned words that match no accepted ones stay out | Present rule stays unless something removed comes back after the fix |
| T2, accepted limits | (1) A fact replaced in part gets no line of its own; the rest shows through Hindsight's entry that also rests on the newer chat, or not at all. (2) Edit here, rollback, newer chat on the live release, return: the card stands beside the newer line until the person says it again | The wide run counts (1); (2) needs a rollback |
| Final review, edits: finished | Verdict: not ready. Three blockers (above) and one more regression: a fact an edited entry holds without saying it stays hidden even when Hindsight shows it by itself. Found sound: lost answers (16 cases), other messages changed at the same time, Memory off and on, Edits of Edits, moving a chat between projects. Not reached: two accounts together, a real import, a process killed between two writes (the way out's own tests do that) | T2's author fixes the four, then the oracle's blind spots the reviewer lists |
| Final review, edits: same or worse on the live release | (a) A message changed while its own Remove or Edit runs can lose something it still says. (b) A chat said before a Remove but still waiting brings the removed thing back: older chats are asked about against Edits, never Removes | (a) fixed now if small, else Release 2. (b) Release 2. Counted on production: in the two accounts with Removes, all 25 stuck messages were said after the last Remove, so step P6 cannot bring anything back this way. **Count again right before P6** |
| Final review, self-repair: messages deleted in the middle of a chat | Five messages, delete c, then a and d together: the two cleanups hold each other's rebuilt draft and nothing gets the account out. Of 40 deletion patterns 2 fail here, 21 on the live release. The app's pages always delete from a message to the end; a direct call or perhaps an outdated second tab can do it | Not a blocker. Release 2: one of two cleanups that wait for each other gives way. Tests zz-review5-plain and zz-review5-two2 to be taken over then |
| Final review, self-repair: **sixth blocker** | An Edit and a Remove that are both on their way out hold each other's publication for good, after both deleted their chats from Hindsight | The way out's author, together with the third and fourth. Rule: a way out that has begun and deleted holds nobody |
| Final review, self-repair: Administration | A stuck account reads as merely waiting for hours after a Retry, under a green headline, and later as failed without a cause | Minor, but it is what the page is for. T7's author |
| Way out, one design for blockers 3, 4 and 6 | The action's own row says *begun* (before the first deletion: it owes the listed messages and still holds publication), then *cleared* (Hindsight's fresh list shows none of it any more: it still owes the messages and holds nobody). The link from a change to its messages is one function (b486eb09a) | If the proof shows another fault between two stuck actions, it is replaced by one job per bank that clears everything stuck at once |
| Merged 2026-12-28, 00:29 | The way out's fixes for blockers 3 and 4 (b5b3a116a) and T2's four regressions (953724351), as 315724d0a. 794 neighbour tests; of the self-repair reviewer's cases 292 of 292 on the way out and 14 of 15 seeds pass | Open: blocker 6 (7 of 96 pairs), seed 1055 (a wanted fact left out because the judge is not told what is still remembered) |
| Recheck of the edits: **seventh blocker** | Removing an edited memory also takes a separate line that shares one word with it. And the word test still hides facts the card does not say | **Decision:** words no longer decide. What the saved text says is asked once when the Edit is made and recorded by fact; unclear means it keeps its own line |
| T7, Administration after a Retry | Merged (706416982): what was stuck before a Retry stays stuck until something is learned, changed or cleaned up, and an account that needs a look always names what it waits for | Left: a retried chat that Hindsight refuses again can read as repairing or waiting for about two hours before it asks for a look again. Release 2 |
| Recheck of the edits at 315724d0a | Findings 1 to 3 closed. Partly ended cards sound in 17 attacks; two accounts sound (no call, question or row reached the other person); 109 of 110 fresh histories. None of the 29 cases that still fail is unexplained | New: **N1**, a value changed twice after an Edit leaves the outdated one beside the new one (regression, fixed now); **N2**, a judge naming the wrong fact can end it (small, fixed now); **N3**, an Edit can be refused while an unrelated chat waits for the judge, page unchanged (known limit; live is worse) |
| Early check of the combined version, ff345c14a, 00:48 | Everything outside `memory-profile/`: 30,208 tests pass; build, types, Biome, migrations, chunks, Python and Fallow clean. All browser tests started after it | Not the release gate, which runs once the blockers are fixed |
| **The owner's condition for the stricter rule is met**, 2026-12-28, 01:05 | Something removed came back a second time after relearning (seed 6187): a message learned on its own is rebuilt by a later Remove, and the guard skips it. Also on the merged code | The guard loses every exception and moves to the last step before acceptance. What it does with words that are not among the accepted ones is one constant: *ask* (only a clear no lets it in) or *accepted words only* (the owner's rule to the letter) |
| Stricter rule, a price not told to the owner | They were told a fact would disappear "now and then". But the real Hindsight may word a relearned message differently, and then everything that message taught would go each time another memory of the chat is removed | Measured on staging. **Production waits for the owner's choice between the two, unless the literal rule is used** |
| T2, what the saved text says | Built (6eb5b29f7, not merged yet): `planMemoryEdit` also gets the entry's facts and answers which of them the saved text fully says; recorded by fact with the plan. No clear answer: its own line. Words only cast doubt on an answer. Reviewer's cases for it pass | Known limit: a wrong yes for a fact that shares a word with the text hides it while the card stands. Check the question on the real model on staging |
| Merged 2026-12-28, 01:25 | T2: what the saved text says, N1, N2, a message changed during its own Remove (5b7ca8c1f). Way out: begun and cleared, blocker 6 (e6fc1826a), and asking for a new change while another is on its way out (b88d31d22) | Open: the guard without exceptions with its two ways, seed 1055, the last resort for a bank that stands still |
| Last resort, decided | One job per bank takes everything stuck at once, failed chats included, and learns it again. Only when nothing else can move the bank any more, once per standstill | The way out's author, after the guard. If it is not proven when all else is ready, it moves to Release 2: such a bank stands still on the live release too, and there nobody is told |
| Early browser run of the combined version, ff345c14a | 2134 passed, 77 skipped, 21 failed (2 of them already in quarantine). One to look at first: the account archive download | A helper compares each with the live release and fixes what is ours |
| Third pass over the edits: regression | A value the person corrected back keeps the mark "replaced" from the Edit before; the next newer chat then takes an undisputed detail of the same sentence off the page for good. Live keeps it | T2's author. Rule: the person's newest saved text is the newest word |
| Account archive | One bank under repair, or an account not active, made the whole archive fail, chats and files too (the live release as well). Now the memories that cannot be read are left out and the archive says so; every other error still fails it | The browser tests' helper, on memory/final2 |
| T2, merged 2026-12-28 | A value corrected back; and three real losses that eight failing histories showed when read one by one (940061ec9, 598d15c59, cbce725aa). The histories' other failures: the oracle, N3, a value restated in a later Edit (fixed by the same rule), one limit | Accepted risk: an entry over a fact the person partly took back is shown when it also rests on what replaced it and says none of the words taken; the corrected value in other words ("navy" for blue) would pass |
| Third pass over the edits, finished | N1, N2 and the word pairs closed; the corrected-back value fixed since. A wrong "not said" keeps a deleted thing on the card: such an answer now counts as unclear when words are shared. Three replacements and a deletion leave two values side by side: fixed if small, else Release 2 | A message changed during its own Remove recovers only through Retry: T7's author finds out whether self-repair can do it |
| The guard, merged as f7761d513 | Every message learned again that an Edit or Remove rests on goes through one question, and publication refuses any fact that was not let in there. `RELEARNED_FACTS` in relearned-facts.ts is `ask` or `accepted_words_only`. Seed 1055 fixed. In the way out's random histories the literal rule lost 18 of 1066 wanted facts, all of them among 277 that Hindsight had reworded | **The owner chooses before production**, with staging's count of how often the real Hindsight rewords |
| Stuck deletions | Of six histories that still end stuck, five are deletions only, two of them without any fault | A deletion gets the existing way out; the job per bank only for what is left |
| Random histories 121 to 500 with the corrected oracle: **eighth blocker** (seed 245) | 19 of 380 fail, none with something removed or corrected on the page. One is a breach: after an Edit of an entry joined from two chats, a deleted chat's sentence still reached the judge, in the Edit's stored text (`still_remembered`). New with this release, nothing rare | T2's author: the words as shown now. Then every payload is listed field by field, and the random test looks for removed and corrected words too |
| T7, a changed message refused during a Remove or Edit | Merged: learned on its own by itself, at most three tries (at once, a day, three more days), never while an Edit or Remove of the bank is unfinished; after that it stays out and Administration lists it. Retry still works | A Remove whose own record is damaged keeps such a message waiting |
| Browser tests, the 21 failures | All explained and fixed; each affected spec passes (299 of 299 on the final code). 13 were ours: on a phone the administrator's Memory notice stacked on the tools notice and took the whole chat. AI SDK 7 caused none | Decided: on a narrow or short window the Memory notice waits until the tools notice is dismissed |
| Account archive | Fixed: a closed bank or a held account leaves only those memories out, and the archive says so. Its first page now counts the learned memories too | One missing file still fails the whole archive, on the live release as well and on purpose: a question for the owner, not for this release |
| The way out, finished (2c49f43c7) | An Edit, a Remove and a deletion all end now, also the two deletion patterns without any fault, which leaves the Release 2 entry about two cleanups waiting for each other done. 400 fresh histories in each rule; `ask` lost none of 1099 wanted entries, `accepted_words_only` 16 (of 303 reworded). No job per bank | An account stuck in the live release is whole again 3 to 7 minutes after the first tick (fake Hindsight). A deletion with `memory_source_missing` still needs a look |
| **Ninth blocker, found by listing every field a question carries** | An Edit on a card that only may have said a fact did not count that fact's chat: after its deletion the text before still reached the judge (`ordered_edits`), the detail page and the archive. The random test had never hit it | Merged (2cb2a7a49): one place, `toldInHistory`/`askedWords`. Seeds 30113 and 31090 were the oracle's mistake: the old value stands only beside the newest |
| Administration's words for a failed Edit | It asks for a look and says the app leaves it alone, while the way out ends it within minutes | Way-out author: counts as being repaired, with the same two-hour alarm as a Remove |
| **Tenth blocker, from rows the live release's own code wrote** | A Remove of the live release that failed before its plan and takes the way out counts every memory of its messages as removed (2 of 170 upgrades) | Way-out author: the exact entry first, then `familyFactIds`. Production's one unfinished Remove has its plan and proposal, so it is not this case; count again before P6 |
| The tenth blocker is wider | Every Remove of the live release without a proposal, planned or not (6 of 80 production-like upgrades). All 17 on production have one | Same fix; if nothing says which entry it was, no way out but a look |
| A message changed while Hindsight or the judge is away for three tries | Never learned by itself, its old memories gone, Administration says "set aside" without asking for a look; Retry mends it. The live release does the same | T7's author: fixed in this release |
| Seeds 0 to 499 pass with the finished oracle | Of its failures three were real and are fixed (a reworded Edit dropped a line; a deleted chat's words in a question; a message sent again unchanged and then changed made every earlier Edit, Remove or deletion in that conversation fail). Every field that reaches the judge is listed in T2's report; no other reader of an Edit's stored words is left | Release 2: the chain of three replacements; doubled lines after a vague answer |
| **Decided: neighbours of a refused change** | A changed message refused for good also hid, for good, every memory Hindsight had joined with the old text, from other chats too. The owner's rule of 2026-11-24 (nothing taken out of a message stays) is kept: each neighbour comes back in the words accepted from its own chat, never in Hindsight's rebuilt words | Built now under five conditions, reviewed separately. **Tell the owner** |
| Neighbours of a refused change, found again by the self-repair reviewer | One failure is enough, no outage or refusing judge needed. Production's two rejected source_edits hide nothing (0 excluded facts) | As decided above |
| **Eleventh blocker** | A Remove that stopped, then an Edit that rebuilt the later chats, then Memory off while the Remove finishes: the later chats stay held for good, nothing listed | Way-out author: the cause. T7's author: a net in self-repair for the pattern (held or set aside, and nobody owes it), with a line in the log each time it catches something |
| **Last review of self-repair, on d6000b3b7: not ready** | Three blockers, all known by then: held messages nobody owes (steps of a try live only in its lost checkpoint, dependency-plan.ts:608; an ordinary outage is enough; a second route by deletions, seed 3242, cause open), neighbours of a refused change, old Removes without a proposal (fixed, ec3d1551d). Held up: 1,698 of 1,700 histories, 1,300 new ones aimed at the way out, a kill at any call, two people at once, 500 upgrades from rows live's own code wrote (Removes like production's one lost nothing), and the guard never stops an account | Fixes in work, then a short look at them |
| Release 2 | An unchanged message sent again while the judge is away empties the page and stops learning for that account until the judge is back; all returns by itself | |
| Held messages, both routes | Fixed and merged: a held message records the job that holds it (`heldBy`); the next try and the way out take it up. Seed 3242 passes | T7's net follows |
| Neighbours of a refused change | Merged (db6e9d7a4), 20 tests, rows of the live release are mended at the next publication | Edits reviewer looks at it |
| **P2/P5: count accepted Edits again right before the update** | An Edit accepted by the live release has no recorded entry, so no card protects it: an older chat's old value could join it on the page. Production had none on 2026-12-28. Tested on live's real code: live protects such an Edit, this release does not | If there is one, stop and decide first. The same after a rollback |
| **Twelfth finding, mine** | An edited message was silently never recorded when its earlier version had been withdrawn before by something else (chat moved into a project and back, a repair's draft) or cleaned up already (a reply longer than 30 minutes). Live does the same: four of the reviewer's upgrade dumps and seed 3040 | On branch memory/resend: the change is noted where the message stood; learned once, never for a deleted message or a second tab |
| Fourth look over the edits, so far | **Thirteenth blocker:** the guard reads only `edit` and `remove`, not `migration_remove` (185 accepted on production): what a migration removed could come back when its message is learned again. And a neighbour's own line can be an outdated value beside the new one | Way-out author: the guard. T2's author: a line only if the entry shown before said it, Hindsight's entry back once it rests on something newer and carries none of the taken words; otherwise the neighbours go to Release 2 (live has the same loss) |
| **Neighbours of a refused change: taken out again, Release 2** | Hindsight can tell the older value as history ("Used to live in Vienna, now lives in Graz"); no word rule sees that the neighbour is outdated, only a question to the judge would. An outdated memory shown as current is no better than a missing one, and live has the same loss | Built once as db6e9d7a4 with 20 tests, to start from |
| Wide run, seeds 20000 to 20999 | 994 of 1000; of the six, two are the test's mistakes, one fixed (00f6ff2b0), one a real loss outside the edits (20013: a changed message ends with `memory_unchanged_source_unverified`), two still being read. Nothing removed, corrected or deleted came back | 20013: does self-repair take it up? |
| **Fourth look over the edits, finished** | Two blockers, both known by then: the guard and `migration_remove`, and the neighbours (taken out). Nothing else: 32 combinations around a deleted chat's words, 16 around the guard, 110 fresh histories | The random histories get migration removals; the guard's fix is looked at once more when merged |
| Wide run again | The random test's clock stood still, so "the newest word wins" was hardly tried for notes: 20000 to 20999 is run anew. 20877 fixed on the way (an Edit published beside an unfinished Remove missed its line) | |
| Fourth look, second part | The guard and migration removals: the fix (df3ee0117) read, small, 47 directed tests, 37 of them red without it. All 185 rows on production name one message each and each was learned once; 98 are withdrawn with the message still in its chat, so only the guard keeps the removed words away there | One last short look once merged |
| **Release 2 (new, live does it too)** | Something removed or corrected comes back when its message is changed twice and Memory never recorded the first change (no reply came, or Memory was off): `deliverCompletedMemoryTurn` looks up only the message just replaced, finds no row, and records a new message with no earlier version. Probe `zz-final-ai` S, four cases | Remember which message a changed one replaced when the old one is deleted, whatever becomes of the reply. An ordinary history: first in Release 2 |
| Guard and migration removals, merged | 905320140: 3619 tests green, the five random seeds that failed (2, 6, 10, 11, 13) pass; all 185 production rows are acknowledged, in the current epoch, with their words and no job, as the fix needs | 300 random histories with such removals from 31000; one last short look |
| Administration's words for an Edit, merged | An Edit the app still ends is "repairing"; "stuck" after two hours with the worker there; a row nobody can read asks for a look instead of reading healthy | |
| Release 2 | One migration removal that names two messages still to be learned makes each wait for the other (the same on main; every production row names one message). `migration_edit`: a corrected value could be lost when its message is learned by itself, from reading only (production has none) | Before any further account is migrated, if ever |
| **Seeds 31000 to 31299 (with migration removals)** | 3 of the first 200 fail: 31185 (an Edit's undo stuck, the bank closed, an old line still shown), 31174 (a replaced value found, unclear whether app or test), 31142 (an Edit over two messages ends without a reason, its undo refuses messages a repair holds; three lines missing) | The release waits for their causes |
| **The net (T7), built** | a27b79da7, `forgotten-messages.ts`: once an hour self-repair looks for messages that are still said, not on the page, and owed by nobody; after an hour of quiet (a day, if something else in the account never ends) it learns them again through the guard, three times at most, then Administration asks for a look. My three questions changed it: a refused deletion, a cancelled Remove and a busy account would each have kept it from ever running | Merge after the whole suite and the self-repair reviewer's look; watch on staging whether its log line ever fires |
| **The 300 seeds, done** | 295 pass, 5 fail, all older than tonight's merges. 31289 is the test's. 31185 is a delay: while an Edit's undo is unfinished the old line of a changed message stays, gone at hour 12, all right at hour 18 | |
| **31209, blocks** | An old sentence beats a later Edit: the person corrects a value, then changes that old message elsewhere and leaves the old sentence in; the judge is shown the whole message as newer and ends the Edit | The question quotes only what was newly learned (T2) |
| 31174 | Two cards say the same thing, a newer chat replaces it, only one gives way; the other goes on showing the outdated value | Once a fact is known to be replaced, no card says it (T2) |
| 31142 | An Edit over two messages fails, and its undo refuses messages a repair holds | With the way out's author |
| **Last look at the guard and Administration's words** | Does not block: 33 cases in four combinations, 64 and 16 beside page changes, nothing removed or corrected came back; nothing wrongly called healthy | |
| For the owner's choice of rule | Under `accepted_words_only` the 185 old removals cost something too: such a message, sent again unchanged and worded anew by Hindsight, loses the rest of what it says. Under `ask` it stays | Say so with the numbers from staging |
| Release 2 (low) | A migration removal over two chats, one of them deleted, one never learned: the guard's question carries the deleted chat's words (production has no such row). A redacted removal of a message never learned takes the whole message. What Hindsight missed the first time stays out of a message something was removed from | |
| **31142, fixed and merged** | 3effeed9a: a repair held a message the Edit or Remove itself rests on, when a message between had been changed. Nothing to do with migration removals; live fails the same histories worse (it never ends). My own probe: 36 deletions around changed and resent messages leave nothing behind, on the page or in Hindsight | |
| 31209 and 31174, fixed, not merged yet | 4ecd209c8 and 5e269554d on memory/t2, read | After their suites and the 300 seeds |
| **Self-repair reviewer, last look at ecf7ae6a0** | Does not block. H1/H2, 6136, 3242, 3040, G2/G6/G7 pass; the upgrade dumps as before, without the old Removes' failures (80/80 and 245/250 also without family ids); 99 interruptions of the net and 36 of its wishes: nothing taken away came back, nothing doubled; a message that always fails is recorded three times and then left. 60,000 rows: under 1 ms a look | |
| Release 2 (minor) | The net keeps "since when" in memory only: where something else in the account never ends, a restart a day puts it off for ever | Keep it in the row's context |
| Release 2 (minor) | A chat made incognito after its message was recorded again leaves its delivery failed (`memory_source_scope_changed`), and Administration keeps asking for a look | Count it as settled |
| 31209, corrected | The first fix quoted too little: with two changes after the Edit, a clear answer could not replace the old value (its suites caught it). a06c3161d quotes everything learned from the message since the Edit. The random test dated half its changed messages in the future; mended, so about half the seeds are new histories | Suites on b0b35d64a, 31000 to 31299 again, 32000 to 32299 fresh, and a look by the edits reviewer before the merge |
| **Edits reviewer on 31209, 31174 and 31142 (b0b35d64a)** | Does not block: 40 old sentences left in, the Edit stands in all; a real change still replaces it; no fault in two cards of one fact; 32 of 32 interrupted repairs around a changed message end cleanly | |
| Release 2 (low to medium, not new) | An old sentence of ANOTHER older message can still end an Edit, when a change of that message was refused and Hindsight joined the two (`saidSince` takes all the new version was learned from) | Leave out what an earlier version, from before the Edit, already said |
| Release 2 (low, not new) | A message changed to a new value and then back to the one the person had corrected leaves no value on the page | |
| **All code merged, 05:53** | 57ce35eb9 holds the guard for migration removals, the three fixes around corrections, the net and Administration's words. 31000 to 31299: 300 of 300; 20750 to 20949: 200 of 200 (before the net) | |
| **Release check, 05:54 to 06:15** | Browser 2,154 passed, none failed; unit 33,645 passed, 12 failed, all in knowledge/context.test.ts, whose stand-in for revisions.ts lacked a name added tonight. Mended in the test, all 12 pass; check, Biome, build, Fallow, migrations, Python green | Staging |
| The net catches three histories (3057, 3063, 3070) with all cause fixes in | The messages came back by themselves; the cause is not looked for yet | Release 2 |
| Still to run on the release's code | 20900 to 20999, 32000 to 32299, the reviewers' files, bank-repair with 200 seeds, the upgrade from live, the mutation table | Beside the staging tests; anything that comes back stops the release |
| 20900 to 20999, 32000 to 32299 on 57ce35eb9 | 100 of 100, 298 of 300. 32265 is the test's (a064d505b on memory/t2). 32259 is ours and mild: a fact with a line of its own beside a card gets no card once all else is taken off the card; it stays on the page in Hindsight's words (dcf49cd6d on memory/t2) | Both Release 2 |
| **Staging, 144f64611, 28 December 05:18 to 06:05 UTC** | Real engine 1.3.1 and judge, three test accounts, made-up facts. Works: new accounts start on Hindsight, four messages learned in 16 s, recall, Remove (3 to 15 s), delete a chat, a changed message, one resent unchanged (removed detail stays away), incognito, Memory off and on, workers back after a second deploy, engine stopped for 40 s with chat, learning and a Remove in it (all mended by themselves within 2 minutes), Administration, no flashing ("Updating memories" on once, off once, nothing moves), Mistral, DeepSeek and Kimi with a tool and a web search. External models get no memories: their provider's personal data switch is off, as meant | |
| **Edits on the real judge, blocks** | 3 of 11 ordinary Edits accepted. Six refused because the new fact repeats something known ("prefers coffee"), a dating rule from before the cards (ASSERTION_TIMING_REVIEW). At least one refused because the leftover of a shared raw fact lost its line under the card. The random test's fake judge was too kind to see either | memory/edits-real-judge; proven on the real model before it is merged |
| Changed message that repeats a removed detail, real judge | The check calls the removed detail "missing" and refuses; learned by itself, Hindsight joins it with a wanted fact and the guard leaves both out. Nothing removed comes back, a wanted fact is lost | The check is told what was taken away (same branch); trimming a mixed fact instead of leaving it out: Release 2 |
| Release 2 (from staging) | Memory switched off while a refused changed message waits to be learned by itself withdraws it, and what was known of it is gone | |
| **Edits fix, built (memory/edits-real-judge, ee7c762da)** | Real judge: 44 of 44 Edits (16 before), all 22 bad proposals refused, 22 of 22 changed messages (14 before). No dating rule for a person's Edit, three tries, a neighbouring line that shares a fact keeps its line, only what a message says about the person counts, the check knows that something was taken away | Reviewed: does not block (95 new real cases, 32 Hungarian; nothing came back). E16 (the final check lacks the neighbours' entries) goes in too |
| **Repairs after a deletion, blocks** | Eight chats, one Remove each, then the first message deleted in all eight: the real judge refused 27 of 27 withdrawal checks (a Remove's detail reads as lost; entries another repair holds read as lost), and publication stops with memory_candidate_unaccepted at a message held for another deletion, for good and without any judge. Fourteen entries were still off the page after 25 minutes; nothing removed came back | memory/withdrawal-real-judge: held messages left out on both sides, code checks what it can, one narrow question that only leaves facts out, remembered words instead of a mixed fact |
| For the owner's choice of rule | Five messages learned a second time by the real engine: five worded differently, three by punctuation only. The owner is asked, with `ask` recommended | Their answer |
| Release 2 (from the new random judge) | A standing Edit is not asked about when one of its own facts is already found replaced for another Edit (40001, 40010); what Hindsight joined with a refused changed message stays hidden after it was learned (41125); the same line shown several times when Hindsight keeps equal observations apart ("User has a cat" three times) | |
| **Owner's decision, 28 December, 08:55** | `ask` goes to production. The release stops only for: something removed or corrected comes back; something lost for good that the live release would keep; an account stuck that does not mend itself. Everything else is Release 2. Production once the deletion repairs, one short review, one staging round and one full release check pass | |
| Release 2, first | A fresh look at which of the judge's checks can go: what the code can check, it checks | |
| **Staging round on df78ff0dd, both ones real** | 6 of 7 Edits (the seventh contradicted the line beside it), 3 of 3 changed messages, 9 of 9 Removes, six deletions at once done in 176 s; nothing came back | |
| **Release check on c932042a4** | 2,153 browser and 33,683 unit tests passed; 1 and 2 failed: a pale campaign label, and a test that read another file's setting. Both fixed (b82104c16) | Once more on the final commit |
| **Review of the deletion repairs** | Does not block; 57 new real cases, nothing came back. J01 (a second detail lost after an Edit and a deletion) fixed in 9fa5069d0, narrower than proposed | |
| Release 2 (additions) | 61066 and limit D: what a refused changed message hides; a cut-off answer to the first question lets an English fact of a Hungarian message stay; a second reading that says less (F01); mixed facts in other words (B02, B18); an Edit sent while a deletion waits is refused; an answer that is no JSON counts as "judge away" and never ends; two deletions that failed after learning wait an hour for each other; a newer value takes a joined line whole | |
| **Deletions that wait for each other, blocked** | On staging four deletions, left half done by an earlier version, waited for each other's unpublished words; the end of the hour counts as Hindsight's failure, so it began again and the account learned nothing. aff66e850: a deletion leaves out what others learned again and waits for none. Real engine: three done 40 s after the deploy, the account clear in 5.5 minutes, nothing back | |
| **Review of aff66e850** | Does not block: 818 random histories, 9 real cases (106 questions); nothing came back, nothing lost | |
| **"Yesterday" lost, blocked** | An earlier message deleted, a later "I passed my driving test yesterday" went too (the live release keeps it): the judge took "yesterday" for a word only the deleted message explained, 22 of 52 facts. bda4d15bb tells it the day where a fact gives a year the message does not: 0 of 52 lost, 0 wrongly kept. Staging: 11 of 11 right in 68 s | Always telling the day, or a rule in the question, made close cases less sure |
| Release check on afc12f4d4 | One unit test failed because its helper took "mug, by the way" for a sentence (4446516af), one colour check measured under load (20 of 20 alone) | |
| Release 2 (near the top) | One question the judge never answers, while no other account learns: the account's new messages fail for as long (5 days in the test) | Count it as the deletion's own failure after some tries |
| Release 2 (additions) | Vague leftovers after a corrected detail ("The user's car is a vehicle"); an Edit is replayed on messages it never changed; at most three changed messages a day are set aside, so four take two days; the colour check in theme-switchers.spec.ts can measure during the crossfade | |
| **After Release 1: a pause (owner, 28 December)** | Releases 2, 3 and the engine upgrade start when Spaces is completely finished | Recheck this plan against main then |
| **Final release gate on 2fc750f34** | 33,696 unit and 2,154 browser tests passed, none failed; every static step green | |
| **Release 1 in production, 28 December 10:39** | 3292f50fb with AI SDK 7, worker on since 10:41. P3: 28 dead jobs ended. P4: the Tester started fresh (its 226 search vectors and one projection row went too, not listed beforehand). P6: 62 waiting messages of two accounts learned in ten minutes; a Remove stuck since November finished. P7: all 12 older banks on the new settings | |
| **Two messages refused after a stuck Remove ended, blocked** | A message the move brought over, learned anew, was checked against the move's own inventory, which leaves out every message something was ever removed from. 14cf46c2b: one Memory learned before goes by the rule for every earlier message. Both learned | |
| **Settings answered 502** | Not Memory: the page's preload header passed Apache's 8192 bytes for one line (8306), and the chat page stood at 8151. On the owner's word Apache takes 32768 for both sites (`responsefieldsize` on `ProxyPass /`) | A browser test does not see the proxy: look at the header's size when a page grows |
| **An answer that never ended** | Consolidation had no limit on its answer; one ran into the gateway's three minutes again and again, and Hindsight asks one thing at a time, so every account waited. Limit 16,384 tokens, on staging and production and in `deploy/hindsight/compose.yaml` | |
| **Live test on the Tester** | Learned three facts, recalled them in a new chat, two Edits, a Remove, a changed message that still said the removed and corrected details (both stayed away), a deleted chat; Administration says everybody's Memory is all right | |
| Release 2 (additions) | One long job holds every other account (`HINDSIGHT_CONCURRENCY` and Hindsight's own model calls are both one at a time); deliveries of withdrawn messages stay in the failed list for ever; an Edit beside half-done deletions is refused; Hindsight took "jógázom" for running | |
