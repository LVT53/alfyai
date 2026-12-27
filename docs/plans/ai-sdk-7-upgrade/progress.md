# AI SDK 7.1 upgrade: progress

Integration branch `feat/ai-sdk-7`, worktree `.claude/worktrees/ai-sdk-7`, base `665ff2985`. Nothing pushed.

| Date | Step | Result |
|---|---|---|
| 2026-12-27 | Setup | Worktree made, Playwright chromium 1217 installed |
| 2026-12-27 | v6 baseline (`gates.sh agent`, all unit tests, 13 browser specs plus smoke, 4 workers, 8m02s) | Browser 150 of 150. Unit 30,688 pass, 1 fails (`send.test.ts`, WP-03). Fallow, build, chunks, migrations, python ok. `check` failed on a `svelte-kit sync` file race; alone it gives 0 and 0. Biome fails on errors already in the base commit |
| 2026-12-27 | WP-02 merged | 226 literals through one helper; 712 tests pass, type-check 0 and 0. Left for WP-10: `tests/cross-cutting/incognito-conversation-containment.test.ts` (about line 581), and `experimental_context` in `model-payload-budget.test.ts` |
| 2026-12-27 | WP-01 in its fix round | A type slip, and a privacy gate that was silently ignored now has to throw. For WP-13: `vision/AGENTS.md` and `chat-turn/AGENTS.md` describe removed options |
