// What a whole turn sends and reports, through the real engine and the real SDK: requests per step, the context ring's tokens, when a tool
// starts, what the model reads of a failed call, a question cut off, the privacy
// gate, and the control model. See ai-sdk-boundary-streams.test.ts for why.
//
// The expectations that changed on purpose with AI SDK 7 (section 3 of the
// upgrade plan) are all in `CHANGES` below: `now` is what happens, `v6` is what
// AI SDK 6 did and `why` says what changed. The rest are as on AI SDK 6.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendJsonControlMessageViaProvider } from "$lib/server/services/normal-chat-control-model";
import {
	messagesOf,
	type Responder,
} from "$lib/server/services/normal-chat-model/failover.test-helpers";
import { createAskUserTool } from "$lib/server/services/normal-chat-tools/ask-user";
import { createToolCallRecorder } from "$lib/server/services/normal-chat-tools/shared";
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
// An ask that reaches the real tool records its question in the database.
const recordAskQuestion = vi.hoisted(() => vi.fn());
vi.mock("$lib/server/services/chat-turn/ask-questions", () => ({
	recordAskQuestion,
}));

/** `billed input tokens/the context ring's (the last step's)`. */
const TOKENS = {
	"one step": "100/100",
	"two steps": "300/200",
	"three steps": "600/300",
};

const CARD = "1+0 | 1+0 | paused/ask_pause | Lead in. | call:q result:q";

const CHANGES = {
	// case: a tool call sent, the reply not finished yet
	toolStart: {
		d: "D2",
		now: 0, // times the tool has run
		v6: 1,
		why: "it runs when the model's message is complete",
	},
	// case: what the model reads of a call that threw "bad"
	failedCall: {
		d: "D5",
		now: "Error: bad",
		v6: "bad",
		why: "the SDK words the failure",
	},
	// case: what it reads of a call to a tool that is not offered
	unknownTool: {
		d: "D5",
		now: "AI_NoSuchToolError: Model tried to call unavailable tool 'done'. Available tools: lookup.",
		v6: "Model tried to call unavailable tool 'done'. Available tools: lookup.",
		why: "the SDK names its error class",
	},
	// case: tokens of a whole (not streamed) run on the older path (App verify)
	olderPlainTokens: {
		d: "D7",
		now: TOKENS,
		v6: {
			"one step": "100/100",
			"two steps": "200/200",
			"three steps": "300/300",
		},
		why: "all steps are billed, not the last one only",
	},
	// case: ask_user in a reply cut at `length`
	askAtLength: {
		d: "D9",
		now: "2+0 | 0+0 | answered/natural_stop | primary second | call:q error:q",
		v6: CARD,
		why: "no card; the turn answers without asking",
	},
	// case: ask_user in a reply whose connection drops
	askDropped: {
		d: "D9",
		now: "1+2 | 0+1 | answered/natural_stop | fallback answer | call:fb-1 result:fb-1",
		v6: CARD,
		why: "no card; the fallback answers without asking",
	},
};

beforeEach(() => {
	recordAskQuestion.mockReset();
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** One step's reply with its own input tokens, on either transport. */
const step =
	(say: { text?: string; call?: string }, inputTokens: number): Responder =>
	({ transport }) => {
		const usage = {
			prompt_tokens: inputTokens,
			completion_tokens: 1,
			total_tokens: inputTokens + 1,
		};
		const finish = say.call ? "tool_calls" : "stop";
		if (transport === "plain") {
			const body = JSON.parse(
				H.wholeReply(
					say.call
						? { call: { id: say.call, name: "lookup" } }
						: { text: say.text },
					finish,
				),
			);
			return H.jsonResponse(JSON.stringify({ ...body, usage }));
		}
		return H.wire([
			say.call ? H.callChunk(say.call) : H.textChunk(say.text ?? ""),
			H.data({
				choices: [{ index: 0, delta: {}, finish_reason: finish }],
				usage,
			}),
			H.DONE,
		])({ transport, body: {}, signal: undefined });
	};

const STEPS = {
	"one step": [step({ text: "done" }, 100)],
	"two steps": [step({ call: "c1" }, 100), step({ text: "done" }, 200)],
	"three steps": [
		step({ call: "c1" }, 100),
		step({ call: "c2" }, 200),
		step({ text: "done" }, 300),
	],
};

/** The roles of each request, in order: a lost or repeated step shows here. */
const SENT = {
	"one step": ["user"],
	"two steps": ["user", "user assistant tool"],
	"three steps": [
		"user",
		"user assistant tool",
		"user assistant tool assistant tool",
	],
};

describe.each(["engine", "older"] as const)("%s path", (path) => {
	describe.each(H.TRANSPORTS)("%s", (transport) => {
		it.each(Object.keys(STEPS) as Array<keyof typeof STEPS>)(
			"sends one request per step and reports the tokens: %s",
			async (turn) => {
				const h = (path === "engine" ? H.engine : H.older)(transport, {
					primary: STEPS[turn],
				});
				let usage:
					| { inputTokens?: number; lastStepInputTokens?: number }
					| undefined;
				if (transport === "plain") {
					usage = (
						"args" in h ? await h.run() : await runOlderPlain(h.base as unknown)
					)?.usage;
				} else {
					await h.observe();
					usage = h.events.find((e) => e.type === "usage")?.usage;
				}
				expect(
					h.network.calls.map((c) =>
						messagesOf(c.body)
							.map((m) => m.role)
							.join(" "),
					),
				).toEqual(SENT[turn]);
				const expected =
					path === "older" && transport === "plain"
						? CHANGES.olderPlainTokens.now
						: TOKENS;
				expect(`${usage?.inputTokens}/${usage?.lastStepInputTokens}`).toBe(
					expected[turn],
				);
			},
		);
	});
});

async function runOlderPlain(params: unknown) {
	const { runPlainNormalChatModelRun } = await import(
		"$lib/server/services/normal-chat-model"
	);
	return runPlainNormalChatModelRun(
		params as Parameters<typeof runPlainNormalChatModelRun>[0],
	);
}

describe.each(["engine", "older"] as const)("%s path", (path) => {
	const run = path === "engine" ? H.engine : H.older;

	it("D2: starts no tool while the model is still writing", async () => {
		let ranBeforeTheReplyEnded: number | undefined;
		const h = run("streaming", {
			primary: [
				() => {
					const encoder = new TextEncoder();
					return new Response(
						new ReadableStream<Uint8Array>({
							async start(controller) {
								controller.enqueue(encoder.encode(H.callChunk()));
								await new Promise((resolve) => setTimeout(resolve, 30));
								ranBeforeTheReplyEnded = h.ran.primary;
								controller.enqueue(
									encoder.encode(H.chunk({}, "tool_calls") + H.DONE),
								);
								controller.close();
							},
						}),
						{ headers: { "content-type": "text/event-stream" } },
					);
				},
			],
		});
		await h.observe();
		expect(ranBeforeTheReplyEnded).toBe(CHANGES.toolStart.now);
		expect(h.ran.primary).toBe(1);
	});

	describe.each(H.TRANSPORTS)("%s", (transport) => {
		/** What the second request tells the model about the first one's call. */
		async function reads(call: string, lookup?: () => Promise<unknown>) {
			const h = run(transport, {
				primary: [
					({ transport: t }) =>
						H.respond(t, { call: { id: "c1", name: call } }),
				],
				lookup,
				classify: (_execution, result) =>
					result.success ? "succeeded" : "definitely_not_executed",
			});
			await h.observe();
			return messagesOf(h.network.calls[1].body).find((m) => m.role === "tool")
				?.content;
		}

		it("D5: tells the model a failed call's words as they are", async () => {
			expect(
				await reads("lookup", async () => {
					throw new Error("bad");
				}),
			).toBe(CHANGES.failedCall.now);
		});

		it("D5: names no SDK error class for an unknown tool", async () => {
			expect(await reads("done")).toBe(CHANGES.unknownTool.now);
		});
	});
});

describe("a question in a reply that is cut off", () => {
	const lead = [H.textChunk("Lead in."), H.callChunk("q", "ask_user")];
	it.each([
		{
			cut: "at `length`",
			expected: CHANGES.askAtLength.now,
			primary: H.wire([...lead, H.chunk({}, "length"), H.DONE]),
		},
		{
			cut: "by a dropped connection",
			expected: CHANGES.askDropped.now,
			primary: H.dropped(H.DROPS.ECONNRESET, lead),
		},
	])("D9: shows no card when cut $cut", async ({ primary, expected }) => {
		const seen = await H.engine("streaming", {
			primary: [primary],
			askUser: true,
		}).observe();
		expect(H.line(seen)).toBe(expected);
	});
});

describe.each(H.TRANSPORTS)(
	"an ask_user call the schema rejects, %s",
	(transport) => {
		it("asks nothing, pauses nothing, and the turn still answers", async () => {
			const ask = createAskUserTool({
				userId: "user-1",
				conversationId: "conversation-1",
				canPause: true,
				recorder: createToolCallRecorder(),
				text: { description: "Ask.", errorPrefix: "Asking failed" },
			});
			const broken = JSON.stringify({
				questions: [{ question: "Which way?", options: "Slow, Fast" }],
			});
			const h = H.engine(transport, {
				primary: [
					({ transport: t }) => {
						const call = { id: "bad", name: "ask_user" };
						if (t === "plain")
							return H.jsonResponse(
								H.wholeReply({ call }, "tool_calls").replace(
									JSON.stringify("{}"),
									JSON.stringify(broken),
								),
							);
						return H.wire([
							H.callChunk("bad", "ask_user").replace(
								JSON.stringify("{}"),
								JSON.stringify(broken),
							),
							H.chunk({}, "tool_calls"),
							H.DONE,
						])({ transport: t, body: {}, signal: undefined });
					},
				],
				params: { tools: { ask_user: ask.tool } },
			});
			const seen = await h.observe();
			expect(seen.end).toBe("answered/natural_stop");
			expect(seen.answer).toBe("primary second");
			// The card comes from the tool: it recorded no question and holds no ask.
			expect(recordAskQuestion).not.toHaveBeenCalled();
			expect(ask.getTurnAsk()).toBeNull();
			// The row, if the caller is told of one, ends as failed, with no result.
			expect(seen.events).toBe(
				transport === "streaming" ? "call:bad error:bad" : "",
			);
		});
	},
);

// ----- the privacy gate -----------------------------------------------------

describe.each(H.TRANSPORTS)("the turn's gate, %s", (transport) => {
	const MARKER = "PRIVATE-MARKER";
	/** As a turn's gate does: what one provider may read, another may not. */
	const gate = vi.fn(
		(
			messages: Array<{ role: string; content: unknown }>,
			provider: { baseUrl: string },
		) => {
			const local = !provider.baseUrl.includes(H.FALLBACK);
			return messages.map((message) =>
				message.role === "user" && typeof message.content === "string"
					? {
							...message,
							content: message.content.replace(
								MARKER,
								local
									? `${MARKER} [gated for primary]`
									: "[gated for fallback]",
							),
						}
					: message,
			);
		},
	);

	it.each([
		{
			name: "the primary closes",
			afterTool: step({ text: "closing" }, 1),
			maxToolSteps: 1,
			asked: [2, 0],
		},
		{
			name: "the connection fails and the fallback closes",
			afterTool: (() => {
				throw H.DROPS.ECONNRESET();
			}) as Responder,
			maxToolSteps: undefined,
			asked: [2, 1],
		},
	])("is applied to every request when $name", async (c) => {
		gate.mockClear();
		const h = H.engine(transport, {
			primary: [step({ call: "c1" }, 1), c.afterTool],
			params: {
				messages: [{ role: "user", content: `Find ${MARKER}` }],
				gateMessagesForAttempt: gate,
				maxToolSteps: c.maxToolSteps,
			},
		});
		const seen = await h.observe();
		expect(seen.asked).toEqual(c.asked);
		expect(seen.ran).toEqual([1, 0]);
		// The last request is the closing one: no tools.
		expect(h.network.calls.at(-1)?.body.tools).toBeUndefined();
		for (const call of h.network.calls) {
			const said = String(messagesOf(call.body)[0].content);
			if (call.host === H.FALLBACK) {
				expect(call.text).not.toContain(MARKER);
				expect(said).toBe("Find [gated for fallback]");
			} else expect(said).toBe(`Find ${MARKER} [gated for primary]`);
		}
	});
});

// ----- the control model ----------------------------------------------------

describe("the control model reads the reply", () => {
	async function ask(
		message: Record<string, unknown>,
		finish: string,
		options: Record<string, unknown> = {},
		usage: Record<string, unknown> = H.USAGE,
	) {
		return sendJsonControlMessageViaProvider(
			"Classify this.",
			{
				id: "p",
				name: "openai",
				displayName: "Control",
				baseUrl: `https://${H.PRIMARY}/v1`,
				modelName: "control-model",
				apiKey: "synthetic",
			},
			{
				systemPrompt: "Reply with JSON.",
				fetch: async () =>
					H.jsonResponse(
						JSON.stringify({
							id: "r",
							object: "chat.completion",
							created: 1,
							model: "control-model",
							choices: [
								{
									index: 0,
									message: { role: "assistant", ...message },
									finish_reason: finish,
								},
							],
							usage,
						}),
					),
				...options,
			},
			5000,
		);
	}
	const schema = {
		name: "verdict",
		schema: {
			type: "object",
			properties: { ok: { type: "boolean" } },
			required: ["ok"],
		},
	};

	it("tells a reply cut off at `length` from an empty one", async () => {
		const cut = await ask({ content: "" }, "length", {
			allowEmptyTextOnLengthFinish: true,
		});
		expect(cut.text).toBe("");
		expect(cut.rawResponse).toMatchObject({
			choices: [{ finish_reason: "length" }],
		});
	});

	it.each([
		{
			name: "OpenAI's cached_tokens",
			usage: { prompt_tokens_details: { cached_tokens: 7 } },
			expected: { cachedInputTokens: 7 },
		},
		{
			name: "DeepSeek's cache hit and miss",
			usage: { prompt_cache_hit_tokens: 7, prompt_cache_miss_tokens: 3 },
			expected: { cacheHitTokens: 7, cacheMissTokens: 3 },
		},
	])("counts $name", async ({ usage, expected }) => {
		const result = await ask(
			{ content: '{"ok":true}' },
			"stop",
			{},
			{ ...H.USAGE, ...usage },
		);
		expect(result.usage).toMatchObject({ promptTokens: 10, ...expected });
	});

	it.each([
		{ name: "plain text", options: {} },
		{ name: "a JSON schema", options: { jsonSchema: schema } },
	])(
		"falls back to the reasoning for $name when there is no content",
		async ({ options }) => {
			const result = await ask(
				{ content: "", reasoning_content: '{"ok":true}' },
				"stop",
				{ allowReasoningFallback: true, ...options },
			);
			expect(result.text).toBe('{"ok":true}');
		},
	);
});
