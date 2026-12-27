# AI SDK 7.1 runs under the app's own completion engine

Accepted (2026-12-27). The owner approved the [upgrade plan](../plans/ai-sdk-7-upgrade/implementation.md) that day; the [audit](../plans/ai-sdk-7-upgrade-2026-12.md) holds the evidence. Pushing and deploying are decided separately, and no live model was checked when this was written.

## Context

The app ran on `ai` 6.0.193. There is no 8.x, so 7.1 is the newest line, and moving to it with no deprecated name left gives a later 8.0 a clean base. Most of what v7 changes compiles without an error and then behaves differently: a step's messages are that step's only, tools start when the model's message is complete, a reply with no `finish_reason` is an error, and a connection that breaks mid-reply arrives as an API error with status 200.

## Decision

**1. Move to AI SDK 7.1 and keep behaviour, except for the changes listed below.** The provider-facing fixes keep the rest as it was.

**2. A streamed reply with no `finish_reason` is complete only if it closed with `[DONE]`** (owner, 2026-12-27). It then ends as `tool-calls` when it holds a tool call and as `stop` otherwise; an empty reason counts as missing. Without `[DONE]` it is a lost connection. After an error or an unreadable chunk nothing is filled in. A tool call whose reason is unknown (for example `eos`), or missing in a whole JSON reply, still runs, unless the reason says the reply was cut off (D12). A whole JSON text reply with no reason still counts as unfinished.

**3. The app keeps its own completion engine** (`normal-chat-model/completion.ts`). It owns the execution ledger, retries, failover, the single closing request and pause/resume. Not adopted:

- `ToolLoopAgent` and `streamRetries`: the engine owns the ledger, retries and failover.
- `WorkflowAgent`: it conflicts with [ADR-0069](0069-background-work-runs-on-one-job-engine.md), one job engine.
- `toolApproval`: connections already have a stored approval flow (`connections/pending-writes.ts`).
- SDK telemetry, `toolsContext` and the top-level `reasoning` option: the app's own versions carry distinctions the SDK's do not. v7 also publishes telemetry that Sentry's default `VercelAI` integration listens to, so the plan filters that integration out.
- `timeout.firstChunkMs`: it counts per step, the app's first-output timer per attempt.

**4. The four packages are pinned exactly and move together:** `ai` 7.1.21, `@ai-sdk/openai-compatible` 3.0.112, `@ai-sdk/provider` 4.0.43, `@ai-sdk/provider-utils` 5.0.99. They pin each other exactly, and a patch bump inside v6 once changed how a forced tool choice behaved.

**5. Two guards stop a tool from running a second time, and both stay.** v7 runs the calls of a message that ends with `stop` or `tool_calls`, also when an error came before that ending, while the failed attempt's fallback may run the same tool again.

- The stream normalizer (`openai-compatible-stream-normalizer.ts`) fills in no reason after an error, an unreadable chunk or a chunk without `choices`, and drops any reason the provider sends after one. It works before the SDK sees the reply, and it is the only guard on the older path (App, Atlas).
- In the engine, a tool the SDK starts after the attempt has failed refuses to run (`completion-tools.ts`). It covers what the normalizer cannot see, such as a chunk that has `choices` the SDK rejects.

**6. Stored pauses keep the `image` message part.** A paused question is stored in the SDK's message shapes. v7 reads the parts v6 wrote, but v6 cannot read v7's `file` parts, so writing `image` keeps a rollback able to resume. v7 logs a deprecation warning for it.

## Behaviour that changed

| | What differs from v6 |
|---|---|
| D1 | A streamed reply with no `finish_reason` that closed with `[DONE]` is taken as complete, where the model used to be asked again. |
| D2 | A tool starts, and its row appears, when the model's message is complete, not while it is still being written. |
| D3 | If the reply breaks after a tool call but before the message ends (a lost connection, an unreadable or rejected chunk), the tool never ran and no row appears. The turn can be recovered with tools still available. |
| D4 | A tool call in a reply cut off by `length` does not run. In chat its row ends as failed, saying the step never started, and the turn still ends with an answer. |
| D5 | The model reads a failed call as `Error: <message>`, and a call to a tool it was not offered as `AI_NoSuchToolError: …`. |
| D6 | A stream that closes with neither `[DONE]` nor a reason, a provider error such as 503 or overloaded, a whole JSON reply whose connection drops midway and a stream holding only `[DONE]` are lost connections: the fallback is asked, where the same provider used to be asked again or App and Atlas took a half reply as finished. On the older path a bare close after some output ends in an error. |
| D7 | The older path records the tokens of all steps of a run that uses tools (seen most in App checks), not only of the last. |
| D8 | On the older path, a tool result the context guard shortened stays shortened in later steps. |
| D9 | An `ask_user` card does not appear when its reply is cut off; the turn answers without asking. |
| D10 | App and Atlas get an error on a provider timeout or an outside abort, where they used to end quietly. |
| D11 | A tool call in a reply that ends with `content_filter` does not run, and the turn ends with the notice that the reply was filtered. A reply in the `refusal` field ends the same way, where the model used to be asked again. The owner accepted both on 2026-12-27. |
| D12 | A tool call in a reply that ends with `insufficient_system_resource`, `aborted`, `abort`, `error` or `repetition` does not run, as in D4. The reason reaches the SDK as the provider sent it. |

## Consequences

- Several calls made in one message all start when the message ends.
- Rolling back is redeploying the previous release: there is no database migration, and pause snapshots resume both ways.
- A new SDK release is a deliberate change: all four pins together, with `tests/integration/ai-sdk-boundary*.test.ts` showing what differs.
- The provider workarounds that v7 may make unnecessary stay until each removal has its own evidence. The stream normalizer no longer holds back a call until its name arrives, nor adds `{}` to a call without arguments: the SDK does both. It still replaces an id that is not a string, gives a call without an id a random `call_compat_` one (a count repeated after a resume or a failover), fills in a missing `function`, drops a blank name, and drops a delta with neither a name nor arguments, which the SDK would fail the attempt over. The SDK waits for a late name only for a delta with an `index`, so one that lacks it (Fireworks does not document it) gets one: the call of its id, else the one open at its place in the array, else a new one. Given up: a call with arguments that never gets a name fails the attempt, and calls streamed side by side with no `index` and no usable id can still be mixed up. The reasoning replay for MiMo and MiniMax is still there, although the SDK sends a reply's `reasoning_content` back by itself. A resumed turn on a cloud model, for a person who keeps connector data local (the default), is sent no reasoning parts, so only the replay returns what the model thought before a tool it called in that run (`tests/integration/mimo-reasoning-replay-resume.test.ts`). In the other compared cases the request was the same with and without it. It holds one run's replies in memory and does nothing for history.
