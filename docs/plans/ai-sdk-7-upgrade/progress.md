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
