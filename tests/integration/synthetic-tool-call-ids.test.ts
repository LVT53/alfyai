// A call a provider sends without an id gets one from the stream normalizer.
// Rows, the ledger and stored pauses need it to be the only one in its turn,
// and a turn spans several fetch instances: one per resume and per failover.
import { tool } from "ai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ModelId } from "$lib/model-types";
import { getConfig } from "$lib/server/config-store";

const records = vi.hoisted(() => ({
	providers: new Map<string, unknown>(),
	models: new Map<string, Array<Record<string, unknown>>>(),
}));
vi.mock("$lib/server/services/providers", () => ({
	getProviderByName: async () => null,
	getProviderWithSecrets: async (id: string) =>
		records.providers.get(id) ?? null,
	decryptApiKey: () => "synthetic",
}));
vi.mock("$lib/server/services/provider-models", () => ({
	listEnabledProviderModels: async (id: string) => records.models.get(id) ?? [],
	getProviderModel: async (id: string) =>
		[...records.models.values()].flat().find((m) => m.id === id) ?? null,
}));

import {
	buildAskResumeCapture,
	buildAskResumeSnapshot,
	gateCapturedConnectorResults,
} from "$lib/server/services/chat-turn/ask-capture";
import {
	type AskQuestionRow,
	readAskCapture,
} from "$lib/server/services/chat-turn/ask-questions";
import {
	type NormalChatContinuationSnapshot,
	runStreamingNormalChatModelRun,
} from "$lib/server/services/normal-chat-model";
import {
	fakeNetwork,
	type Message,
	messagesOf,
	modelRow,
	providerRecord,
	respond,
} from "$lib/server/services/normal-chat-model/failover.test-helpers";
import * as H from "./ai-sdk-boundary.test-helpers";

const HOST = "mimo.invalid";
const FALLBACK = "fallback.invalid";
const provider = {
	id: "p",
	name: "xiaomi_mimo",
	displayName: "MiMo",
	baseUrl: `https://${HOST}/v1`,
	modelName: "mimo-v2.5-pro",
	apiKey: "synthetic",
	maxOutputTokens: 1000,
	maxModelContext: 32000,
};
const tools = {
	lookup: tool({
		inputSchema: z.object({}),
		execute: async () => ({ fact: "synthetic" }),
	}),
	ask_user: tool({
		inputSchema: z.object({}),
		execute: async () => H.ASK_PAUSE,
	}),
};

const chunk = (delta: unknown, finish: string | null = null) =>
	`data: ${JSON.stringify({ id: "r", object: "chat.completion.chunk", created: 1, model: "actual-test", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const sse = (body: BodyInit) =>
	new Response(body, { headers: { "content-type": "text/event-stream" } });
/** The parts of a reply that thinks and calls a tool, with the id it is given, if any. */
const callParts = (name: string, reasoning: string, id?: string) => [
	chunk({ reasoning_content: reasoning }),
	chunk({
		tool_calls: [
			{
				index: 0,
				...(id ? { id } : {}),
				type: "function",
				function: { name, arguments: "{}" },
			},
		],
	}),
];
const calls = (name: string, reasoning: string, id?: string) => () =>
	sse(
		[
			...callParts(name, reasoning, id),
			chunk({}, "tool_calls"),
			"data: [DONE]\n\n",
		].join(""),
	);
const answers = () => respond("streaming", { text: "Done." });

async function run(
	network: ReturnType<typeof fakeNetwork>,
	segmentId: string,
	extra: {
		resumed?: NormalChatContinuationSnapshot;
		gated?: boolean;
		failover?: boolean;
	} = {},
) {
	const { resumed } = extra;
	let snapshot: NormalChatContinuationSnapshot | undefined;
	for await (const _ of runStreamingNormalChatModelRun({
		provider,
		modelId: "model1" as ModelId,
		messages: resumed?.original.messages ?? [
			{ role: "user" as const, content: "Find it" },
		],
		tools,
		fetch: network.fetch,
		runtimeConfig: extra.failover
			? {
					...getConfig(),
					modelTimeoutFailoverEnabled: true,
					modelTimeoutFailoverTargetModel: "provider:fb:fbm" as ModelId,
					modelTimeoutFailoverTimeoutMs: 10000,
				}
			: undefined,
		gateMessagesForAttempt: extra.gated
			? gateCapturedConnectorResults({
					results: [],
					keepConnectorDataLocal: true,
				})
			: undefined,
		completionPolicy: {
			turnId: "t",
			segmentId,
			deadlineAt: Date.now() + 300000,
			totalTimeoutMs: 300000,
			continuation: resumed,
			continuationKind: resumed ? ("user_resume" as const) : undefined,
			onSnapshot: (next: NormalChatContinuationSnapshot) => {
				snapshot = next;
			},
			forAttempt: (context: { toolsAllowed: boolean }) => ({
				tools: context.toolsAllowed ? tools : undefined,
				classifyExecution: () => "succeeded" as const,
				authorizeExecution: () => ({ kind: "new" as const }),
				projectContext: ({ system, messages }) => ({ system, messages }),
			}),
		},
	}));
	if (!snapshot) throw new Error("the run kept no snapshot");
	return snapshot;
}

/** Stores the pause as the app does, reads it back and answers the question. */
function answer(paused: NormalChatContinuationSnapshot) {
	const ask = paused.executions.find((e) => e.toolName === "ask_user");
	const stored = JSON.stringify(
		buildAskResumeCapture({
			continuationGiven: [],
			responseMessages: paused.steps.flatMap((step) => step.response),
			toolCalls: [],
			priorResults: [],
			snapshot: paused,
		}),
	);
	const capture = readAskCapture({ resumeJson: stored } as AskQuestionRow);
	const resumed =
		capture &&
		ask &&
		buildAskResumeSnapshot(capture, ask.callId, {
			status: "answered",
			answers: [],
		} as unknown as Parameters<typeof buildAskResumeSnapshot>[2]);
	if (!resumed) throw new Error("the pause cannot be resumed");
	return resumed;
}

/** The id of every call an assistant message of a request holds, with its reasoning. */
const sentCalls = (messages: Message[]) =>
	messages
		.filter((m) => m.tool_calls)
		.map((m) => ({
			id: m.tool_calls?.[0].id,
			reasoning: m.reasoning_content,
		}));
const resultIds = (messages: Message[]) =>
	messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id);
const SYNTHETIC = /^call_compat_[A-Za-z0-9_]{1,28}$/;

/** Pauses after a lookup, then resumes into another lookup. */
async function pauseAndResume(ids: { lookup?: string; ask?: string } = {}) {
	const network = fakeNetwork("streaming");
	network.script(
		HOST,
		calls("lookup", "R1", ids.lookup),
		calls("ask_user", "R2", ids.ask),
		calls("lookup", "R3"),
		answers,
	);
	const paused = await run(network, "s1");
	const resumed = await run(network, "s2", {
		resumed: answer(paused),
		gated: true,
	});
	const last = messagesOf(network.calls[3].body);
	return { resumed, sent: sentCalls(last), results: resultIds(last) };
}

describe("the id made up for a call that came without one", () => {
	it("is not used again after a resume, and only the new call gets the new reasoning", async () => {
		const { resumed, sent, results } = await pauseAndResume();
		const ids = resumed.executions.map((e) => e.callId);
		expect(ids).toHaveLength(3);
		expect(new Set(ids).size).toBe(3);
		for (const id of ids) expect(id).toMatch(SYNTHETIC);
		expect(results).toEqual(ids);
		expect(sent).toEqual([
			{ id: ids[0], reasoning: undefined },
			{ id: ids[1], reasoning: undefined },
			{ id: ids[2], reasoning: "R3" },
		]);
	});

	it("leaves the id of a pause stored with call_compat_0 as it is", async () => {
		// The shape an older release stored: its normalizer's ids, kept as sent.
		const { sent, results } = await pauseAndResume({
			lookup: "call_compat_0",
			ask: "call_compat_1",
		});
		expect(sent.map((call) => call.id)).toEqual([
			"call_compat_0",
			"call_compat_1",
			expect.stringMatching(SYNTHETIC),
		]);
		expect(results).toEqual(sent.map((call) => call.id));
		expect(sent[2].id).not.toBe("call_compat_0");
		expect(sent.map((call) => call.reasoning)).toEqual([
			undefined,
			undefined,
			"R3",
		]);
	});

	it("is not used again by the provider a turn fails over to", async () => {
		records.providers.set("fb", providerRecord("fb", FALLBACK));
		records.models.set("fb", [modelRow("fbm", "fb")]);
		const network = fakeNetwork("streaming");
		// The first provider is lost mid-reply, after its call.
		network.script(HOST, () =>
			sse(
				new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(
							new TextEncoder().encode(callParts("lookup", "R1").join("")),
						);
						setTimeout(() =>
							controller.error(
								Object.assign(new Error("request timed out"), {
									name: "TimeoutError",
								}),
							),
						);
					},
				}),
			),
		);
		network.script(FALLBACK, calls("lookup", "R2"), answers);
		const snapshot = await run(network, "s1", { failover: true });
		const ids = snapshot.executions.map((e) => e.callId);
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);
		for (const id of ids) expect(id).toMatch(SYNTHETIC);
		const last = messagesOf(network.to(FALLBACK)[1].body);
		expect(sentCalls(last).map((call) => call.id)).toEqual([ids[1]]);
		expect(resultIds(last)).toEqual([ids[1]]);
	});
});
