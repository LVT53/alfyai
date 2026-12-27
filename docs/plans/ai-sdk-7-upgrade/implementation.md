# AI SDK 7.1 upgrade: implementation plan for a sub-agent run

**Date:** 2026-12-27. **Status:** approved by the owner on 2026-12-27, with the Playwright browser download. Running on `feat/ai-sdk-7`; see [progress.md](progress.md).
**Why and what changes:** [the audit](../ai-sdk-7-upgrade-2026-12.md). Its S-numbers (S1 to S14) are used below.
**Base commit:** `origin/main` at `665ff2985`. Local `main` is 6 commits behind it, and those commits edit files this work touches.

## 1. Result we want

- `ai` 7.1.21, `@ai-sdk/openai-compatible` 3.0.112, `@ai-sdk/provider` 4.0.43 and `@ai-sdk/provider-utils` 5.0.99, all pinned exactly.
- Chat, App, Atlas, pictures and pause/resume behave as they do now, apart from the changes listed in section 3.
- No deprecated SDK name left in `src`, `scripts` or `tests`, except the `image` message part. That one stays so a rollback can still read stored pauses, and v7 logs a warning for it.
- About 700 lines of provider workaround code removed, if the evidence in Phase 3 supports it.

**Not in this run:** writing `file` parts instead of `image`, pictures inside tool results, `toolApproval`, `WorkflowAgent`, `ToolLoopAgent`, SDK telemetry, `timeout.firstChunkMs` (it counts per step, ours counts per attempt), and removing the older path's unused plain failover loop.

## 2. What is already proven

Measured on Node 22 in scratch copies of `665ff2985`.

| Check | Result |
|---|---|
| Full unit suite, v7 with no code changes (30,699 tests) | 76 fail: 67 caused by v7, 9 that also fail on v6 (section 4 and WP-03) |
| Full unit suite, v7 with the trial patch | 20 fail: the same 9, and 11 with known causes that WP-10 updates |
| 100 odd-stream probes: errors, cut connections, missing, late and unknown reasons, parallel calls, pauses | With the patch, no turn runs a tool on both providers. Every turn is answered except one the user stops, two that pause to ask, and one provider timeout that ends in an error (D10) |
| `svelte-check`, v7 with the trial patch | 0 errors in production code, 24 in tests |
| `npm run build` and the chunk check | Pass with the trial patch |
| Pause snapshots | v6's resume on v7 and v7's resume on v6, for text, reasoning, an image, a failed tool and an ask call |

The trial patch is [spike-production.patch](spike-production.patch): 16 production files, and it applies cleanly to the base commit. Two earlier versions looked fine in the unit suite and still ran a tool twice after a provider error; the independent judge found both. So treat it as a starting point: the odd-stream tests in WP-03 decide, not a green suite. The probes are kept in [odd-stream-probes](odd-stream-probes/).

**Not proven:** Playwright, Fallow, any live model, and everything in Phase 3 beyond the evidence quoted there.

## 3. Behaviour that changes on purpose

These are the only differences a reviewer should accept. All but D7 and D8 were run on both versions.

| | Before | After |
|---|---|---|
| D1 | A streamed reply with no `finish_reason` ends as `other`, and the model is asked again | If it closed with `[DONE]`, it is complete: `tool-calls` when it holds a tool call, else `stop`. An empty reason counts as missing. After an error or an unreadable chunk, nothing is filled in. **Owner agreed, 2026-12-27** |
| D2 | A tool starts, and its row appears, while the model is still writing | Both happen when the model's message is complete |
| D3 | The connection drops after a tool call but before the message ends: the tool has already run, and the fallback answers without tools or the turn stops as uncertain | The tool never ran and no row appears. The fallback answers with tools available |
| D4 | A tool call in a reply cut off by `length` runs | It does not run, its row ends as failed, and the turn still ends with an answer |
| D5 | The model reads a failed call as `bad` | It reads `Error: bad`. An unknown tool reads `AI_NoSuchToolError: …` |
| D6 | A stream that closes without `[DONE]` and without a reason, or that carries a provider error such as 503 or overloaded: the same provider is asked again. The same goes for a whole JSON reply whose connection drops midway and a stream holding only `[DONE]`. App and Atlas take the first case as finished | The fallback is asked, as for any lost connection |
| D7 | App verify records the tokens of its last step only | It records all steps |
| D8 | App verify: when the context guard shortens an old tool result, the next step starts from the full one again | The shortened one is carried forward |
| D9 | A question to the user (`ask_user`) in a reply that is cut off by `length` or a dropped connection still shows its card | The card does not appear; the turn answers without asking. Follows from D3 and D4 |
| D10 | App and Atlas end quietly on a provider timeout or an outside abort | They get an error |
| D12 | A tool call in a reply that ends with `insufficient_system_resource` or `aborted` (DeepSeek), or `abort`, `error` or `repetition` (vLLM), runs | It does not run, like D4: the reply was cut off and the call may be half written |

Found while pinning v6 (WP-03), and part of the rows above:
- D6, "the same provider is asked again" is what the engine does. The older path (App, Atlas) ends with an error on a provider error, with half the text on a bare `[DONE]`, and with a thrown error on a cut JSON reply. After the change it asks the fallback too, except for a bare close with no `[DONE]` after some output, where it ends with an error. A whole JSON reply that closes cleanly but is cut short, is not JSON, or is an error object is treated as before.
- D3 also covers a chunk that cannot be read, has no `choices`, or is rejected by the SDK. The engine asks the same provider again, as now, but the tool no longer runs first.
- D7 shows on every plain run of the older path that uses tools, not only App verify.

**Must stay as now:** a tool call whose reason is unknown (for example `eos`), or missing in a whole JSON reply, still runs, unless the reason is one of D12's five. A whole JSON text reply with no reason still counts as unfinished: `does not call unfinished output answered` pins that on purpose. The browser's event format stays the same. The new finish reason `interrupted` is sent on as `other`.

## 4. Before the first agent starts

The orchestrator does these. Items marked **owner** need a yes first.

1. **Owner:** install Playwright's browser (`npx playwright install chromium`, revision 1217, from Playwright's download server). The browser folder on this Mac is empty, so every browser test and 8 unit tests fail today (`scripts/eval-artifact-contracts/browser-eval.test.ts` 7, `src/routes/api/connections/bosch/runner/runner.test.ts` 1). Without it the run can start, but "the suite passes" then means "all but those 8", and the run stops before checkpoint A, because the browser tests are required there.
2. Check the weekly and 5-hour usage. By the November measurement (about 1.4 % of the weekly limit per task with its review), this run needs roughly 15 to 20 %. Do not start a phase that will not fit.
3. `git fetch`. If `origin/main` has moved, read the new commits for section 6's files and re-apply the patch in a scratch copy before going on.
4. Create the integration worktree `.claude/worktrees/ai-sdk-7` on a new branch `feat/ai-sdk-7` from the base SHA. Run `npm ci` with Node 22 and `mkdir -p data`.
5. Run the agent gate there once, on v6, with all unit tests and the Phase 1 browser specs. Save the result as the baseline. (Changed from the release gate, which would hold the shared queue for about 15 minutes.) WP-03 repairs the one `send` test that already fails.

## 5. How the run works

**Roles.** The orchestrator dispatches, merges, runs gates and decides. It writes no app code. All implementation and routine reviews use `model: "sonnet"`. The two riskiest reviews (R1, R3) use `model: "opus"`. Every agent states its model ID in its report.

**Limits.** At most two agents write at once. Each has its own worktree and branch, `ai-sdk-7/<wp>`, cut from the current tip of `feat/ai-sdk-7`.

**Every brief contains:**
- this plan's path, the package's section, and the base SHA;
- the files it owns. It edits no other file; if it must, it stops and reports;
- "Read `AGENTS.md` and the folder `AGENTS.md` of every file you edit. Check the v7 docs in `node_modules/ai/docs` before writing SDK code, not memory";
- "Run only the test files named here while working. Do not run gates, push, or touch another worktree";
- "Commit in small steps, each explaining why, ending with the Co-Authored-By line. Use synthetic text only, never the owner's data";
- "Never weaken an assertion, lengthen a timeout, skip or delete a test to get green, unless this package names that test".

**Every report contains:** commits, files changed, exact test commands with pass and fail counts, anything not done, and anything that surprised the agent.

**Merging.** The orchestrator checks that the diff touches only owned files, reruns the named tests itself, then merges into `feat/ai-sdk-7` with `--no-ff`. It never relies on a report alone. After each wave: `scripts/gates.sh agent <out> --port <base> <specs>`.

**Beside the Hindsight memory run** (`memory/*` branches, `docs/superpowers/plans/2026-12-27-memory-native-only-plan.md`), which goes first wherever the two meet:
- Nobody here edits `memory-profile/`, `jobs/`, `deploy/`, `env.ts`, `config-store.ts`, the schema or migrations, nor touches a `memory/*` branch or a `mem-*` worktree.
- WP-12 (`hooks.server.ts`, its task T9) and WP-33 (`memory-profile/curation.ts`, its task T2) wait until that task is merged, and build on the result. If WP-12 cannot wait, only its test is written and the filter follows.
- Full suites, builds and browser runs go only through `scripts/gates.sh`, which queues across worktrees. Single test files run with `--maxWorkers=2`.
- Before each merge the orchestrator checks which files the `memory/*` branches have changed.

**When something fails.** The same agent gets one fix round. If it fails again, the orchestrator stops the wave and looks at the cause before dispatching anyone else.

**Stop and ask the owner when:** a behaviour changes that section 3 does not list; a snapshot does not resume across versions; a review finds a privacy or duplicate-execution defect; the budget will not cover the phase; or `origin/main` changes a file in section 6 in a way that conflicts.

**Progress** goes in `docs/plans/ai-sdk-7-upgrade/progress.md` after every merge, so a new session can take over.

## 6. Work packages

| WP | What | After | Model | Reviewed in |
|---|---|---|---|---|
| 01 | Remove options nothing uses | setup | Sonnet | R0 |
| 02 | One test helper for tool options | setup | Sonnet | R0 |
| 03 | Pin today's behaviour with tests | 01, 02 | Sonnet | R0 |
| 10 | The upgrade | R0 passed | Sonnet | R1 (Opus) |
| 11 | Move mocks to V4 | 10 | Sonnet | R1 |
| 12 | Keep AI content out of Sentry | 10 | Sonnet | R1 |
| 13 | ADR and docs | 10 | Sonnet | R1 |
| 20 | Remove deprecated names | checkpoint A | Sonnet | R2 |
| 31 | Shrink the stream normalizer | 20 | Sonnet | R3 (Opus) |
| 32 | Delete the MiMo replay | 31 | Sonnet | R3 |
| 33 | Stop reading raw bodies | 20 | Sonnet | R3 |
| 34 | Simplify the closing step | 20 | Sonnet | R3 |
| 35 | Shorten the context guard | 20 | Sonnet | R3 |
| 36 | One `defineTool` helper | 20 | Sonnet | R3 |

`S/` below means `src/lib/server/services/`.

### Phase 0: prepare, on v6

**WP-01. Remove options nothing uses.**
*Owns:* `S/normal-chat-model/{index,completion}.ts`, `index.test.ts`; `S/vision/step-images.ts`, `step-images.test.ts`, `web-image-look.test.ts`; `S/chat-turn/{plain-normal-chat-model-run,streaming-normal-chat-model-run,normal-chat-tool-gating}` and their tests, `prepared-normal-chat-turn.ts`, `shared-normal-chat-model-run-helpers.ts`; `tests/integration/normal-chat-completion.test.ts`; `tests/cross-cutting/locality-raw-never-leaves.test.ts`.
1. Delete `forceProduceFileTool`, `firstStepToolChoice` with `buildFirstStepOnlyPrepareStep`, and `onStepMessages`. No production code sets them.
2. Keep `toolChoice`: `scripts/verify-closing-provider.ts:252` uses it on the engine. Keep `canPause`, `gateMessagesForAttempt` and the context guard: they are live.
3. Extract a pure function from `buildVisionPrepareStep` that turns image entries into messages. The engine calls it directly instead of faking a step (`completion.ts`, around line 520). Then remove `stepImages` from the older path only, and `buildVisionPrepareStep` with it.
4. **Before deleting any `stepImages` or gate test, show where the engine covers the same behaviour.** Put the table in the report: old test, engine test that covers it. Where there is none, port the test first. This matters most for the rules that keep connected-account pictures and file names on the owner's machine (`index.test.ts`, about 6084 to 6358).
5. `locality-raw-never-leaves.test.ts` (about 883 to 900) passes `stepImages` to the older path. Move its three cases (cloud model that sees, cloud model that cannot, own box) to the engine with the same assertions.

*Test:* `S/normal-chat-model`, `S/vision`, `S/chat-turn/{plain,streaming}*`, `S/chat-turn/normal-chat-tool-gating.test.ts`, `tests/integration/{normal-chat-completion*,vision-photo-look,image-search-inspection}.test.ts`, `tests/cross-cutting/locality-raw-never-leaves.test.ts`.

**WP-02. One test helper for tool options.** Runs beside WP-01.
*Owns:* `S/normal-chat-tools/tool-health-hints.ts`; a new `S/normal-chat-tools/tool-options.test-helpers.ts`; and the test files that hand-write `{ toolCallId, messages }`: those in `S/normal-chat-tools/` and `artifact-tools/`, `S/web-grounding.test.ts`, `S/chat-turn/{finalize-steps,shared-normal-chat-model-run-helpers,prepared-normal-chat-turn-tool-refusal}.test.ts`, `tests/integration/{file-production-journey,normal-chat-completion-guards}.test.ts`.
1. Add `toolCallOptions(toolCallId, overrides?)` and use it at the roughly 216 call sites. In v7 every one of them needs a new field, so this turns 200 edits into one.
2. Relax the constraint on `applyDegradedToolHints` as the patch does.
3. Leave the `options` passed straight to `executeToolWithEnvelope` alone. Do not copy options in `bindReadResultGrant`: it identifies them by object.

*Done when* no assertion changed and the test count is the same as before.

**WP-03. Pin today's behaviour.** After both merge.
*Owns:* new `tests/integration/ai-sdk-boundary.test.ts`, new fixture `tests/integration/fixtures/ai-sdk-v6-pause.json`, `src/routes/api/chat/send/send.test.ts` and, only if the test is right, the route it tests.
1. First commit: find out why `assigns file-production jobs created during non-stream sends` fails on v6. Say whether the test or the code is wrong before changing either.
2. Write tests that pass on v6, through a fake `fetch`, never a mocked SDK:
   - requests sent for a one, two and three step turn, streamed and not (catches S1);
   - context-ring tokens come from the last step (S5);
   - user stop, deadline and first-output timeout, each reaching the failover hook with its own reason (S6);
   - an outside abort of the older path: v6 ends quietly with half the text; from v7 on it must give an `error` event (S12, D10);
   - control model: truncation is detected, cached tokens counted, reasoning fallback used (S3);
   - the finish-reason cases of D1, streamed and whole: missing, empty, `eos`, `length`, each with text and with a tool call;
   - a tool call, then an error chunk (503, overloaded), an unreadable chunk, valid JSON without `choices`, or a chunk whose `choices` the SDK rejects (for example `content: 5`, which only the guard in `completion-tools.ts` stops); then nothing, `[DONE]`, or a late `tool_calls` or `eos`; sent all at once and 15 ms apart: **count tool runs on both providers. A turn must never run the tool on both**. Port the kept probes rather than starting over;
   - a dropped connection as `terminated` with `UND_ERR_SOCKET`, `ECONNRESET` and `socket hang up`, before output, after text and after a tool call, on the engine and on the older path. The shared helper `dyingWire` throws a `TimeoutError`, which v7 treats differently, so it cannot stand in for these;
   - pause, save, load, resume, and load the v6 fixture.
3. Mark each test whose result will change with its D-number, in one table at the top.

**R0. Review (Sonnet).** Read the Phase 0 diff cold. Main question: did any deleted test protect something that is now unprotected? Then the gate, with specs `chat streaming conversation vision ask-me-first`.

### Phase 1: the upgrade

**WP-10. The upgrade.** One agent, alone. The packages cannot move separately and the tree does not pass in between, so this is one commit, or a few that are each green.
*Owns:* `package.json`, `package-lock.json`, every file in the patch (including `S/error-cause.ts` and `failover.ts`) and their tests, and the tests listed here.
1. Install the four exact versions. Apply `spike-production.patch` with `git apply --3way`; WP-01 and WP-02 have made parts of it unnecessary. Format it.
2. Check each fix is really there:

| Fix | Where | Must hold |
|---|---|---|
| S1 | `completion.ts`, `finishStep` | `cumulativeMessageCount` is gone |
| S3 | `normal-chat-control-model.ts` | `include: { responseBody: true }` |
| S5 / D7 | `normal-chat-model/index.ts`, plain path | billing stays on `result.usage` (all steps); only `lastStepInputTokens` and the provider metadata come from `finalStep` |
| S6 | `completion.ts`, stream loop | an `abort` part throws the signal's own reason |
| S7 / D1 | `openai-compatible-stream-normalizer.ts` | fills in a missing reason only on `[DONE]`, or in a whole JSON reply that holds a tool call, **never after an error, an unreadable chunk or one without `choices`**, and drops any reason the provider sends after those. Otherwise v7 runs the tool while the fallback runs it too |
| S7, second guard | `completion-tools.ts`, `completion.ts` | once the attempt has thrown, a tool the SDK starts late refuses to run. The field is optional, because `normal-chat-completion-guards.test.ts` builds the context by hand |
| S12 | `normal-chat-model/index.ts`, stream loop | an `abort` part becomes `internal_error` |
| S13 / D6 | `error-cause.ts`, `failover.ts` | a broken reply, which v7 wraps as an `APICallError` with status 200, is classified by its cause; "ended without a finish reason" counts as `premature_completion` |
| S14 / D3, D4 | `completion.ts`, `contextResponse` | a call that was never started is left out of the closing request; otherwise the turn fails with `AI_MissingToolResultsError` |
| S14 rows | `completion.ts`, end of the attempt | an announced call that never started gets one `tool_error`, and none on a user stop. Its own words, in English and Hungarian, need `src/lib/shared/tool-reasons.ts`, `src/lib/utils/tool-reason-words.ts` with its test, and `src/lib/i18n/tool-rows.ts`, which this package also owns |
| types | `canvas-web.ts`, `ask-capture.ts`, `stream-completion.ts`, `model-payload-budget.ts` | `interrupted` leaves as `other` |

3. Update exactly these expectations, and no others. For the `ai-sdk-boundary` tests, [boundary-on-v7-trial.txt](boundary-on-v7-trial.txt) lists what the trial patch did in each of the 148 cases that change:
   - D3, three tests: `keeps a tool that settled inside the failed step…` and `the wire dies while the tool is still running…` (failover), `keeps completed execution when the wire breaks before step finish…` (completion). They wait for a tool that no longer starts. Cut the connection on a timer, since no snapshot is published for a call that was only proposed, and assert D3. Keep separate coverage that a tool that did start and ended uncertain still stops the turn with no second run.
   - D5, three tests: `goes on after a call to a tool it does not offer…`.
   - S9, three tests that name a tool: make the fake model call it. The fourth goes with WP-01.
   - D1, one test: `delays incomplete tool-call deltas…` now sees the filled-in reason.
   - The D-marked cases from WP-03.
4. Add `context` in the WP-02 helper and clear the last test type errors.

*Done when* `npm run check` shows 0 and 0, the full unit suite passes, and no test outside the list changed its expectation.

**Then together, at most two at a time:**
- **WP-11. Move mocks to V4.** *Owns* the 13 test files that use `MockLanguageModelV3` or `LanguageModelV3*`. Rename only.
- **WP-12. Keep AI content out of Sentry.** *Owns* `src/hooks.server.ts`, `src/hooks.server.test.ts`, `src/lib/sentry-config*.ts`. Filter the default `VercelAI` integration out and test it. A local probe found nothing leaking with today's settings; this makes it stay so. Also decide where SDK warnings go: keep them in the server log, log the known `image` deprecation once instead of on every picture, and test that a warning carries no prompt text.
- **WP-13. ADR and docs.** *Owns* `docs/adr/0072-*.md` and the ADR index, the affected `AGENTS.md` files, `CHANGELOG.md`, `docs/ai-sdk-v7-upgrade-handoff.md` (mark superseded), and comments that cite `ai` 6.0.193. The ADR records D1 to D10 and why we keep our own engine.

**R1. Adversarial review (Opus).** Two halves, in one agent, writing a failing test before calling anything a bug:
1. *Engine:* every reader of steps, usage, finish reasons, errors and aborts. Try odd streams, not only clean ones. Can a tool run twice? Can a turn send an extra request, lose words, or end without an outcome? Is stop still a stop?
2. *Edges:* App and Atlas on the older path, pause/resume across versions, what leaves the machine, what reaches the log.

One Sonnet agent fixes confirmed findings; R1 re-checks only those. Then `scripts/gates.sh release`. Compare with the baseline from section 4.

### Checkpoint A: the owner decides

The run stops here and reports. With the owner's explicit yes, push and deploy to **staging**, then check with live models, using synthetic prompts only: a plain turn, two tools at once, stop mid-answer, pause and resume, a pause made on v6 and resumed on v7, failover, a photo, a Document, App generate and verify, and an Atlas report. Compare requests per turn, `transport_error` rate and failover rate with v6. An extra request per turn means S1 is back.

**Production is a separate yes.** Rollback is redeploying the previous release: there is no database migration, and pause snapshots resume both ways.

### Phase 2: deprecated names

**WP-20.** One agent, alone, because it touches most SDK files. Run `npx @ai-sdk/codemod v7` (a download from npm), review every hunk, and drop the `image` to `file` change, which would break rollback. Covers `instructions`, `isStepCount`, `onStepEnd`, `stream`, `usage` and `repairToolCall`. Add a test that runs one streamed and one plain call with a warning collector and fails on any `deprecated` warning except the one for `image` parts, plus a name scan for the ones with no runtime warning. `system` in our own types and Atlas prompts is ours and stays.
**R2 (Sonnet):** confirm it is only a rename. Then the agent gate.

### Phase 3: simplify

Each package is reverted alone if its evidence fails. A package that does not make the code smaller or clearer is dropped, and the report says so.

- **WP-31. Shrink the normalizer** (521 lines). *Owns* the file, its test and `openai-compatible-provider.ts`. Keep D1 with both error guards, the `eos` rule, usage reported on a choice, and DeepSeek's cache fields. Remove id, name and argument repair. Probed without it on v7: missing id, blank id, arguments before the name, both together, null name and no-argument calls all ran correctly. Our `call_compat_` ids disappear, so check nothing stores or matches them. Keep every provider fixture test, rewritten to assert the resulting tool call instead of the rewritten bytes. One fixture run (`replays a fixture tool call…`, Xiaomi MiMo) still gave an error with the normalizer off on v7. Explain it first; if the SDK does not handle that stream, keep that repair.
- **WP-32. Delete the MiMo replay** (366 lines), after 31 because both edit the provider factory. The SDK already sends `reasoning_content` back, and with the file off only its own unit test failed. Keep the two provider replay tests in `tests/integration/`. If a stored turn can lose its reasoning before the next request, keep the file.
- **WP-33. Stop reading raw bodies.** *Owns* `normal-chat-control-model.ts` and its test, and `memory-profile/curation.ts` with its tests. Use the finish reason, `usage.raw` and `reasoningText`, then drop `include`. The error case (`NoObjectGeneratedError`) must still give the reasoning fallback.
- **WP-34. Simplify the closing step.** *Owns* `completion.ts` and its tests. v7 can set `maxOutputTokens` per step. Remove `closingInput` only if every capacity and late-picture test passes unchanged.
- **WP-35. Shorten the context guard.** *Owns* `context-guard.ts` and its test. Use `mapToolResults`. The order in which results are cut must not change.
- **WP-36. One `defineTool` helper.** *Owns* `normal-chat-tools/index.ts`, `shared.ts` and `research-web-tool.ts`. All 25 tools end in the same envelope. Move the plain ones; leave `produce_file`, `create_artifact`, `edit_artifact`, `read_generated_file`, `suggest_instruction` and `ask_user`, which refuse or re-check before it. Tool names, descriptions, schemas, timeouts and read-only flags must be identical: prove it by comparing the serialized catalogue before and after.

*Order:* 31 with 33, then 32 with 34, then 35 with 36.

**Evidence from real providers for 31 and 32.** Recorded streams from each provider in use would settle both. Capturing them needs the owner's key and a yes. Without it, both packages rest on the fixtures, and the staging check must include every provider family in use.

**R3. Adversarial review (Opus)** of 31, 32 and 34, and Sonnet for the rest. Release gate. **Checkpoint B:** report, then staging and production as at checkpoint A.

## 7. Risks

| Risk | Guard |
|---|---|
| An extra model request on every tool turn | WP-03 request counts, R1, staging comparison |
| A tool runs twice after an error or lost connection | The run counts in WP-03, the uncertain-execution tests that stay, R1 |
| Half an App or report saved as finished | S12 test |
| The fallback is no longer used for real connection errors | WP-03 tests with real error shapes on both paths; failover rate on staging |
| A privacy test lost in the clean-up | WP-01 coverage table, R0 |
| The gate is red for old reasons | Baseline on v6 before any change |
| Another branch lands first | `memory-part-5` edits nearby `chat-turn` files and deletes `memory-control-model.ts`; check before each phase |
| Normalizer removed too early for a provider | WP-31 is separate and reverted alone |

## 8. What the owner decides

1. Approve this plan, or name what to change.
2. Allow the Playwright browser download.
3. At checkpoint A: push, staging, and later production.
4. Before Phase 3: whether real provider streams may be captured with your key.
