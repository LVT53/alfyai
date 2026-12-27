// Dropped connections, stops and timeouts, through the real engine and the real
// SDK. See ai-sdk-boundary-streams.test.ts for why these exist.
//
// The connection dies with the error shapes production sees (undici's
// `terminated`, `ECONNRESET`, `socket hang up`), not a TimeoutError, which AI
// SDK 7 treats differently.
//
// Every row is one line:
//   requests primary+fallback | tool runs primary+fallback | end | answer | tool events
// `now` is what happens. A row with a D-number (section 3 of the upgrade plan,
// docs/plans/ai-sdk-7-upgrade/implementation.md) changed on purpose with AI SDK
// 7: `v6` is what AI SDK 6 did and `why` says what changed. Every other row is as
// it was on AI SDK 6.
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { tool } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	mapUsage,
	type NormalChatModelRunProvider,
} from "$lib/server/services/normal-chat-model";
import {
	type NormalChatCompletionDependencies,
	runNormalChatCompletion,
} from "$lib/server/services/normal-chat-model/completion";
import { hang } from "$lib/server/services/normal-chat-model/failover.test-helpers";
import type { NormalChatOutputEvent } from "$lib/shared/normal-chat-output";
import * as H from "./ai-sdk-boundary.test-helpers";

// Lazy wrappers: the helpers import the mocked modules themselves.
vi.mock("$lib/server/services/providers", () => ({
	getProviderByName: async () => null,
	getProviderWithSecrets: (id: string) =>
		H.providersMock.getProviderWithSecrets(id),
	decryptApiKey: () => "synthetic",
}));
vi.mock("$lib/server/services/provider-models", () => ({
	listEnabledProviderModels: (id: string) =>
		H.providerModelsMock.listEnabledProviderModels(id),
	getProviderModel: (id: string) => H.providerModelsMock.getProviderModel(id),
}));

type Row = { now: string; d?: string; v6?: string; why?: string };

const NO_TOOL_D3 =
	"the tool never ran on the primary; the fallback answers with tools";

// ----- streamed: the connection dies ----------------------------------------

const STREAMED_DROP = {
	"before any output": {
		parts: [] as string[],
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | call:fb-1 result:fb-1",
		} as Row,
		// The older path hands the fallback the primary's tool, hence 1+0.
		older: {
			now: "1+2 | 1+0 | finish:stop | fallback answer | call:fb-1 result:fb-1",
		} as Row,
	},
	"after text": {
		parts: [H.textChunk("half")],
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | call:fb-1 result:fb-1",
		} as Row,
		older: { now: "1+0 | 0+0 | error | half | " } as Row,
	},
	"after a tool call": {
		parts: [H.callChunk()],
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | call:fb-1 result:fb-1",
			d: "D3",
			v6: "1+1 | 1+0 | answered/natural_stop | fallback answer | call:c1 result:c1",
			why: NO_TOOL_D3,
		} as Row,
		older: {
			now: "1+2 | 1+0 | finish:stop | fallback answer | call:fb-1 result:fb-1",
			d: "D3",
			v6: "1+0 | 1+0 | error |  | call:c1 result:c1",
			why: "the tool never ran; the fallback is asked, and makes its own call",
		} as Row,
	},
};

// ----- whole: the connection dies -------------------------------------------

const WHOLE = H.wholeReply(
	{ text: "half", call: { id: "c1", name: "lookup" } },
	"stop",
);
const CUT = "the fallback is asked, as for any lost connection";

const WHOLE_DROP = {
	"before any reply": {
		parts: null as string[] | null,
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | ",
		} as Row,
		older: { now: "1+2 | 1+0 | finish:stop | fallback answer | " } as Row,
	},
	"with the reply half read": {
		parts: [WHOLE.slice(0, 60)],
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | ",
			d: "D6",
			v6: "2+0 | 0+0 | answered/natural_stop | primary second | ",
			why: CUT,
		} as Row,
		older: {
			now: "1+2 | 1+0 | finish:stop | fallback answer | ",
			d: "D6",
			v6: "1+0 | 0+0 | throws |  | ",
			why: CUT,
		} as Row,
	},
	"with the call already received": {
		parts: [WHOLE.slice(0, -40)],
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | ",
			d: "D6",
			v6: "2+0 | 0+0 | answered/natural_stop | primary second | ",
			why: CUT,
		} as Row,
		older: {
			now: "1+2 | 1+0 | finish:stop | fallback answer | ",
			d: "D6",
			v6: "1+0 | 0+0 | throws |  | ",
			why: CUT,
		} as Row,
	},
};

// ----- stops and timeouts ----------------------------------------------------

/** `stop` aborts the run from outside; `timeout` is the provider's own. */
const ENDINGS: Array<{
	name: string;
	path: "engine" | "older";
	transport: H.Transport;
	parts: string[];
	by: "stop" | "timeout";
	row: Row;
}> = [
	{
		name: "a user stop",
		path: "engine",
		transport: "streaming",
		parts: [H.textChunk("half")],
		by: "stop",
		row: { now: "1+0 | 0+0 | stopped/user_stop |  | " },
	},
	{
		name: "a user stop",
		path: "engine",
		transport: "plain",
		parts: [],
		by: "stop",
		row: { now: "1+0 | 0+0 | stopped/user_stop |  | " },
	},
	{
		name: "an outside abort mid-text",
		path: "older",
		transport: "streaming",
		parts: [H.textChunk("half")],
		by: "stop",
		row: {
			now: "1+0 | 0+0 | error | half | ",
			d: "D10",
			v6: "1+0 | 0+0 | quiet | half | ",
			why: "an error event, never quiet half-text",
		},
	},
	{
		name: "an outside abort",
		path: "older",
		transport: "plain",
		parts: [],
		by: "stop",
		row: { now: "1+0 | 0+0 | throws |  | " },
	},
	{
		name: "a provider timeout mid-text",
		path: "older",
		transport: "streaming",
		parts: [H.textChunk("half")],
		by: "timeout",
		row: {
			now: "1+0 | 0+0 | error | half | ",
			d: "D10",
			v6: "1+0 | 0+0 | quiet | half | ",
			why: "an error event",
		},
	},
	{
		name: "a provider timeout before any output",
		path: "older",
		transport: "streaming",
		parts: [],
		by: "timeout",
		row: {
			now: "1+0 | 0+0 | error |  | ",
			d: "D10",
			v6: "1+0 | 0+0 | quiet |  | ",
			why: "an error event",
		},
	},
	{
		name: "a provider timeout after a tool call",
		path: "older",
		transport: "streaming",
		parts: [H.callChunk()],
		by: "timeout",
		row: {
			now: "1+0 | 0+0 | error |  | ",
			d: "D10, D3",
			v6: "1+0 | 1+0 | quiet |  | call:c1 result:c1",
			why: "the tool does not run; an error event",
		},
	},
	{
		name: "a provider timeout",
		path: "older",
		transport: "plain",
		parts: [],
		by: "timeout",
		row: { now: "1+2 | 1+0 | finish:stop | fallback answer | " },
	},
];

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const PATHS = { engine: H.engine, older: H.older };

async function check(
	path: keyof typeof PATHS,
	transport: H.Transport,
	options: H.Options,
	row: Row,
) {
	const seen = await PATHS[path](transport, options).observe();
	expect(seen.ran[0] + seen.ran[1]).toBeLessThanOrEqual(1);
	expect(H.line(seen), row.d ?? "must not change").toBe(row.now);
}

describe.each(Object.entries(H.DROPS))("%s", (_shape, error) => {
	describe.each(["engine", "older"] as const)("%s path", (path) => {
		it.each(Object.entries(STREAMED_DROP))("streamed, %s", async (_at, c) => {
			await check(
				path,
				"streaming",
				{ primary: [H.dropped(error, c.parts)] },
				c[path],
			);
		});

		it.each(Object.entries(WHOLE_DROP))("whole, %s", async (_at, c) => {
			const primary: H.Responder =
				c.parts === null
					? () => {
							throw error();
						}
					: H.dropped(error, c.parts, "application/json");
			await check(path, "plain", { primary: [primary] }, c[path]);
		});
	});
});

describe("stops and timeouts", () => {
	it.each(ENDINGS)("$name, $path path, $transport", async (c) => {
		const stop = new AbortController();
		const timer =
			c.by === "stop" ? setTimeout(() => stop.abort(), 30) : undefined;
		try {
			await check(
				c.path,
				c.transport,
				{
					primary: [H.stalled(c.parts)],
					abortSignal: stop.signal,
					requestTimeoutMs: c.by === "timeout" ? 40 : undefined,
				},
				c.row,
			);
		} finally {
			clearTimeout(timer);
		}
	});
});

// ----- the reason the engine hands its failover hook ------------------------

// The hook is only reached by the engine's own clocks: a person's stop (and an
// abort the turn's owner calls a deadline or a transport error) ends the turn
// before it. A plain AI SDK abort must not replace these reasons.
describe.each(H.TRANSPORTS)("the failover hook, %s", (transport) => {
	async function run(options: {
		primary: H.Responder[];
		totalTimeoutMs?: number;
		firstOutputMs?: number;
		stopAfterMs?: number;
	}) {
		const given: unknown[] = [];
		const output: NormalChatOutputEvent[] = [];
		const replies = [...options.primary];
		const fetch = (async (_input: unknown, init?: RequestInit) => {
			const responder = replies.shift() ?? H.primaryAgain;
			return responder({
				transport,
				body: JSON.parse(String(init?.body)),
				signal: init?.signal ?? undefined,
			});
		}) as typeof globalThis.fetch;
		const provider = {
			id: "p",
			name: "openai",
			displayName: "Primary",
			baseUrl: `https://${H.PRIMARY}/v1`,
			modelName: "primary-model",
			apiKey: "synthetic",
			maxOutputTokens: 1000,
		} satisfies NormalChatModelRunProvider;
		const deps: NormalChatCompletionDependencies = {
			model: createOpenAICompatible({
				name: "p",
				baseURL: provider.baseUrl,
				fetch,
			}).chatModel(provider.modelName),
			maxModelContext: 32000,
			providerOptions: undefined,
			stopWhen: [],
			metadata: (responseModel) => ({
				modelId: "model1",
				providerId: provider.id,
				providerName: provider.name,
				displayName: provider.displayName,
				requestedModelName: provider.modelName,
				responseModelName: responseModel,
			}),
			mapUsage,
			firstOutputTimeoutMs: async () => options.firstOutputMs ?? null,
			fallback: async (error) => {
				given.push(error);
				return null;
			},
		};
		const stop = new AbortController();
		const timer = options.stopAfterMs
			? setTimeout(() => stop.abort(), options.stopAfterMs)
			: undefined;
		const totalTimeoutMs = options.totalTimeoutMs ?? 300000;
		const run = runNormalChatCompletion(
			{
				provider,
				messages: [{ role: "user", content: "Find it" }],
				tools: {
					lookup: tool({
						inputSchema: z.object({}),
						execute: async () => ({ fact: "evidence" }),
					}),
				},
				abortSignal: stop.signal,
				completionPolicy: {
					turnId: "t",
					segmentId: "s",
					deadlineAt: Date.now() + totalTimeoutMs,
					totalTimeoutMs,
					onOutputEvent: (event) => output.push(event),
					forAttempt: () => ({
						classifyExecution: () => "succeeded" as const,
					}),
				},
			},
			deps,
			transport === "streaming",
		);
		while (!(await run.next()).done);
		clearTimeout(timer);
		const completion = output.findLast(
			(event) => event.type === "completion",
		)?.completion;
		return {
			given: given.map(
				(error) => `${(error as Error).name}: ${(error as Error).message}`,
			),
			stopCause: completion?.workingStopCause,
			outcome: completion?.outcome,
		};
	}

	/** Silence: a stream that never says anything, or a reply that never comes. */
	const silent = transport === "plain" ? hang : H.stalled([]);

	it("gets the turn's deadline as its own reason", async () => {
		const seen = await run({
			primary: [({ transport: t }) => H.respond(t, { call: "c1" }), silent],
			// The working clock is three quarters of this.
			totalTimeoutMs: 400,
		});
		expect(seen.given).toEqual(["TurnDeadlineReason: deadline"]);
		expect(seen.stopCause).toBe("deadline");
	});

	it("gets the first-output timeout as its own reason", async () => {
		const seen = await run({ primary: [silent], firstOutputMs: 30 });
		expect(seen.given).toEqual([
			"Error: Timed out waiting for first upstream output",
		]);
		// With no fallback the same provider gets one retry, which answers.
		expect(seen.outcome).toBe("answered");
	});

	it("is not asked on a user stop, which stays a stop", async () => {
		const seen = await run({ primary: [silent], stopAfterMs: 30 });
		expect(seen.given).toEqual([]);
		expect(seen.outcome).toBe("stopped");
	});
});
