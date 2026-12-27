# AI SDK 6 → 7.1 upgrade: audit and plan

**Date:** 2026-12-27. **Status:** proposed, not started. **Audited at:** `54f231700`.
**Next step:** [the implementation plan](ai-sdk-7-upgrade/implementation.md), which has the final phases and package list. Where the two differ, that one wins.
**Replaces:** the findings in `docs/ai-sdk-v7-upgrade-handoff.md` (2026-09-16), which are out of date.

## 1. The target is 7.1, because 8.x does not exist

On 2026-12-27 npm has no `8.*` version of `ai`. `latest` is 7.1.21, the `vercel/ai` main branch is also 7.1.21, and the newest migration guide is 6 → 7. The plan targets 7.1 and finishes with no deprecated name left in our code, so a later 8.0 starts from a clean base.

The four packages pin each other exactly, so they move together:

| Package | Now | Target |
|---|---|---|
| `ai` | 6.0.193 | 7.1.21 |
| `@ai-sdk/openai-compatible` | 2.0.48 | 3.0.112 |
| `@ai-sdk/provider` | 3.0.10 | 4.0.43 |
| `@ai-sdk/provider-utils` | 4.0.27 | 5.0.99 |

Our Node 22, ESM, zod 4.6.7 and TypeScript 6 already meet the requirements. Pin all four exactly (no `^`).

## 2. What was measured

Everything ran on Node 22 in scratch copies of the repo. No app code was changed.

| Check | v6 today | v7, no code changes | v7, three-file trial patch |
|---|---|---|---|
| AI-related tests (6,343) | 6,342 pass, 0 fail | 66 fail | 11 fail |
| `svelte-check` | 0 errors | 284 errors | not finished, see 3.2 |
| AI SDK npm advisories | 4 low | 0 | 0 |

- The trial patch covers fixes S1, S2, S3 and S5 below. It touches `completion.ts`, `normal-chat-model/index.ts` and `normal-chat-control-model.ts`.
- The 11 remaining failures all have a known cause: S4 (3 tests), S6 (1), S8 (3) and S9 (4).
- For one sample two-step tool turn (image, reasoning, tool result, provider options), v6 and v7 sent byte-identical request bodies.

**Not run:** the full unit suite, build, Fallow, Biome, Playwright, or any call to a live model. Those belong to the phases below.

## 3. What breaks

### 3.1 Silent changes

These are the real risk. Most compile without an error and then do the wrong thing.

| # | v7 change | Where it hits us | Fix |
|---|---|---|---|
| S1 | A step's `response.messages` holds that step only; it used to be cumulative | `normal-chat-model/completion.ts:1113` slices by a running count, so every step after the first looks empty and the engine sends an **extra closing request**. Largest cluster of failures | Use `event.response.messages` directly; delete `cumulativeMessageCount` |
| S2 | Same change | `normal-chat-model/index.ts:1966` (`onStepMessages`) hands on only the last step | Accumulate, or delete with the dead code in Phase 0 |
| S3 | Response bodies are left out by default | `normal-chat-control-model.ts:468,489,507` loses truncation detection, cached-token counts and the reasoning fallback. `memory-profile/curation.ts:279` reads the same body | `include: { responseBody: true }` first; stop reading the body in Phase 3 |
| S4 | **Tools start only after the model's message has finished.** v6 started them as soon as the call was streamed | Parallel calls all wait for the last one. A connection lost mid-message now means the tool never ran. Three tests wait for the old order and time out | Accept it. Rewrite the three tests; check the "running" row still appears in time |
| S5 | `generateText().usage` is the sum of all steps, not the last one | `normal-chat-model/index.ts:1552-1554` would overstate the context ring | Read `result.finalStep.usage` and `finalStep.providerMetadata` |
| S6 | Aborting with a custom reason ends the stream with an `abort` part; v6 threw the reason | `completion.ts` has no `abort` case, so the failover hook gets `undefined` instead of `TurnDeadlineReason` | Handle `abort` and pass on the signal's reason. Test user stop, deadline and first-output timeout |
| S7 | **A reply with no `finish_reason` is an error.** v6 finished it as `other`. Tool calls in such a reply, or in one cut off by `length`, no longer run | Any provider that omits the field would go from working to failing over | Agreed, see section 5 |
| S8 | The message for an unknown tool gains the prefix `AI_NoSuchToolError: ` | Three tests. No production code matches on the text. Any tool error the SDK words itself changes the same way: `bad` becomes `Error: bad` | Update the tests |
| S9 | A forced tool the model does not call throws `ToolChoiceViolationError` | Four tests. No production caller forces a tool | Delete the unused option (Phase 0) |
| S10 | `messages` returned from `prepareStep` carry over to later steps | `vision/step-images.ts` and `context-guard.ts` on the older path: a picture would be sent again on every step. The main engine rebuilds its messages each step and is not affected | Rebuild from `initialMessages` + `responseMessages` |
| S11 | System messages inside `messages` are rejected | No call site does this. `video-caption.ts:256` sends one, but with plain `fetch`, not the SDK | None |
| S12 | Same change as S6 | `normal-chat-model/index.ts` stream loop (App generate, Atlas): an outside abort ends the stream with half the text and no `error` event. Confirmed by a probe on both versions | Turn the `abort` part into an error event |
| S13 | A connection that breaks mid-reply arrives as `APICallError`, status 200, with the real error as `cause` | `failover.ts`, `error-cause.ts`: 200 reads as "not retryable", so the fallback is never asked, in chat, App and Atlas. Confirmed on both versions | Classify it by its cause |
| S14 | A call the SDK declines to run has no result (follows from S4) | `completion.ts`: the closing request is refused with `AI_MissingToolResultsError` and the turn ends with no answer. Confirmed | Leave such calls out of the closing request and close their rows |

### 3.2 Type errors

284 errors in 28 files, mostly mechanical:

- **About 206 are test calls** to a tool's `execute` without the new required `context` field. One shared test helper for the call options fixes them.
- **34** are `ToolExecutionOptions` needing a type argument, 25 of them in `normal-chat-tools/index.ts`.
- **27** come from one generic constraint in `tool-health-hints.ts` (`applyDegradedToolHints`).
- **The rest** are small: `ask-capture.ts:137-140` (JSON values are now read-only), `stream-completion.ts:572` (new finish reason `interrupted`), `canvas-web.ts:247`, and `experimental_context` at `completion.ts:537`.

### 3.3 Rollback and privacy

- **Rollback.** A paused "ask me first" turn is stored with SDK message shapes (`continuation-codec.ts`). v7 still reads v6's `image` parts, but v6 cannot read v7's `file` parts. The upgrade therefore keeps writing `image`, so it can be rolled back.
- **Sentry.** v7 publishes telemetry that Sentry's default `VercelAI` integration listens to. With our settings a local probe recorded no AI spans and no prompt or reply text, and content recording was off. That depends on our Sentry options staying as they are, so Phase 1 removes the integration and adds a test.

## 4. What v7 lets us improve

### Adopt

| Change | Evidence | Gain |
|---|---|---|
| Shrink `openai-compatible-stream-normalizer.ts` (521 lines) | Tested nine provider quirks without it. v6 failed on four (missing id, arguments before name, both, null name); v7 handles all of them. Two still need us: usage reported on the choice, and DeepSeek's cache-hit field | Only the usage part stays |
| Delete `mimo-reasoning-replay.ts` (366 lines) | The SDK already sends `reasoning_content` back. With the file switched off, the only extra failure was its own unit test | One fewer request rewriter |
| Set `maxOutputTokens` per step in `prepareStep` | `completion.ts:1201` works around v6 not allowing this | Simpler closing step |
| Read finish reason, raw usage and reasoning from `finalStep` | The fields exist in v7 | No raw body parsing in `normal-chat-control-model.ts` |
| `mapToolResults` in `context-guard.ts` | Replaces `toolResultSlots` and `replaceToolResultAt` | Less hand-written traversal |
| One `defineTool` helper of our own | 25 repeated option annotations in `normal-chat-tools/index.ts` | Less boilerplate in a 4,008-line file |

The normalizer's tests also expect our own generated call ids. Without it the ids come from the SDK, so those expectations change. Before deleting either file, replay a real recorded stream from each provider family.

### Do not adopt

- **`toolApproval`:** connections already have a stored approval flow (`connections/pending-writes.ts`).
- **`WorkflowAgent`:** conflicts with ADR-0069, one job engine.
- **`ToolLoopAgent` and `streamRetries`:** our engine owns the ledger, retries and failover.
- **SDK telemetry, `toolsContext`, top-level `reasoning`:** our versions carry distinctions the SDK's do not.

## 5. Phases and decisions

Moved to [the implementation plan](ai-sdk-7-upgrade/implementation.md). The owner agreed on 2026-12-27 how to treat a reply with no `finish_reason` (S7): accept it when the stream closed with `[DONE]`, otherwise treat it as a lost connection.
