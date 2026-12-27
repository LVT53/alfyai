# AI SDK 7.1 upgrade: progress

Integration branch `feat/ai-sdk-7`, worktree `.claude/worktrees/ai-sdk-7`, base `665ff2985`. Nothing pushed.

| Date | Step | Result |
|---|---|---|
| 2026-12-27 | Setup | Worktree made, Playwright chromium 1217 installed |
| 2026-12-27 | v6 baseline (`gates.sh agent`, all unit tests, 13 browser specs plus smoke, 4 workers, 8m02s) | Browser 150 of 150. Unit 30,688 pass, 1 fails (`send.test.ts`, WP-03). Fallow, build, chunks, migrations, python ok. `check` failed on a `svelte-kit sync` file race; alone it gives 0 and 0. Biome fails on errors already in the base commit |
| 2026-12-27 | WP-02 merged | 226 literals through one helper; 712 tests pass, type-check 0 and 0. Left for WP-10: `tests/cross-cutting/incognito-conversation-containment.test.ts` (about line 581), and `experimental_context` in `model-payload-budget.test.ts` |
| 2026-12-27 | WP-01 merged after one fix round | About 620 lines gone. A run without a completion policy now refuses the privacy gate and queued pictures instead of ignoring them. Merged tree: 6,396 tests pass, type-check 0 and 0. For WP-13: `vision/AGENTS.md` and `chat-turn/AGENTS.md` describe removed options |
| 2026-12-27 | R0 review of WP-01 and WP-02 (Sonnet) | No behaviour change, no lost guard; 14 guards broken one by one, each turned a test red. One older gap: nothing tests the privacy gate on closing requests. Added to WP-03 |
| 2026-12-27 | WP-03 merged | 297 boundary cases in 3.4 s, three clean runs. The failing `send` test was out of date since `217304fd5`; the test was corrected. Privacy gate on closing requests now covered |
| 2026-12-27 | Do the boundary tests catch the known faults? | Yes. On v7 with the trial patch: 148 cases differ from v6, no double run. With the patch's double-run guards removed: 21 cases change, and the "at most one tool run" check fails |
| 2026-12-27 | Phase 0 gate at `15a51858b` (4m49s) | Type-check, Biome, Fallow, build, chunks ok; browser 97 of 97; unit 13,869 pass, 1 fails: the pause test lacks its `@always-run` header. WP-10 adds it |
| 2026-12-27 | WP-10 started | One Sonnet agent, worktree `ai-sdk-7-wp-10` |
| 2026-12-27 | WP-10 merged: AI SDK 7.1.21 | Diff read against the patch and the plan. 21,722 tests pass, 0 fail; type-check and Biome 0. The same 148 boundary cases changed as in the trial, no tool ran on both providers, the v6 pause resumes. New row words `not_started` in both languages |
| 2026-12-27 | Notes for later packages | WP-12: v7 also warns about a hyphenated provider name as a `providerOptions` key (`memory-curation`). R1: on the older path a call in a cut-off reply is announced and never closed |
| 2026-12-27 | Gate on the upgrade at `8f8d63bf3` (7m52s) | Browser 150 of 150, type-check, Biome, Fallow, build, chunks ok. Unit 30,865 pass, 114 fail in `hooks.server.test.ts` and `hooks.server.session-hash.test.ts`: `completion.ts` imports `CALL_NOT_STARTED_ERROR` from the tools module, which loads all tools. Move the constant, leave the tests |
| 2026-12-27 | WP-11 and WP-13 merged | A pure rename, proven by undoing it; docs read. WP-12 waits for the memory run's T9 |
| 2026-12-27 | For the fix round | The 114 tests above; 7 old type errors in three `tests/integration` files; ADR-0072 row D6 "cut off midway" should read "whose connection drops midway"; `README.md:14` still says v6 (last, the memory run edits it) |
| 2026-12-27 | R1 (Opus): ready after fixes | No double run, no run after a stop, none on two providers. New: cut-off control-model replies lost their text (fixed, `1c4b9f93e`); a log line could hold model text (fixed, `e5e8e1192`). Not in section 3, for the owner at checkpoint A: a tool call in a reply that ends with `content_filter` does not run and the turn ends without an answer (v6 ran it and answered); a reply in the `refusal` field ends as filtered (v6 asked again) |
| 2026-12-27 | Fix round and WP-12 merged | The review's four tests and the 114 hook tests pass on the merged tree. The memory run's T9 was merged first; no conflict with `memory/native-only`. The Sentry filter was broken on purpose: both its tests fail |
| 2026-12-27 | Follow-up, outside this run | `filterSentryEvent` does not strip request bodies; harmless while `sendDefaultPii` is false |
| 2026-12-27 | Release gate at `28c584a55` (24m30s) | All pass: unit 30,997, browser 2,134, 0 failed |
| 2026-12-27 | R1 recheck: ready. Last two fixes merged at `6db0dfea4` | A blank cut-off reply reads the reasoning again (`0e5621275`); Sentry's `Console` integration is off on the server, so log lines no longer reach it (`dee43c7af`). Agent gate with all unit tests on the result: see the checkpoint report |
| 2026-12-27 | **Checkpoint A** | Nothing pushed. For the owner: push, staging, live-model checks, and what a filtered reply with a tool call should do. Separate task: conversation text in the server's own log lines (there on v6 too) |
| 2026-12-27 | Owner at checkpoint A | Content-filter and refusal behaviour of v7 accepted. Staging, live checks with the local Mistral and Phases 2 and 3 approved. Production stays a separate yes |
| 2026-12-27 | Staging | Mistral configured as on production. v6 (`665ff2985`) measured, then v7 (`5b89deb01`): **pass**. No extra request in a tool turn; stored tokens equal the relay's sums; the chat paused on v6 was answered on v7; the drop after a tool call, which left v6 without an answer, is answered; Stop aborted the model request 13 of 13 times (v6 1 of 3). Scripts in `live-check/` |
| 2026-12-27 | Open from staging | Atlas research notes ended on their token cap in 20 of 32 calls on v7 and 10 of 30 on v6; the request bodies are being compared. A tool row stays "running" after Stop on both versions |
| 2026-12-27 | Atlas notes on their token cap | Not the upgrade: 4,697 requests per version compared, only the user agent differs. The owner accepts Atlas as it was before |
| 2026-12-27 | WP-20 merged | Diff read: renames only, request bodies byte-identical, no deprecated reference left but the `image` part. Kept: the hyphenated `providerOptions` key (its name also keys metadata in stored pauses). R2 done by the orchestrator |
| 2026-12-27 | Added by the owner | A tool row must not stay "running" after Stop (WP-37). The engine skips closing calls when the person stopped |
| 2026-12-27 | WP-37 merged | After a Stop every announced tool row is closed: `stopped`, or its real result if it had finished. Without the engine change its 7 tests fail. For the owner: whether a stopped step that writes should add "It may still have gone through." |
