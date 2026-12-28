// @always-run: tests/integration/fixtures/ai-sdk-v6-pause.json
// A reply that paused on `ask_user` must resume after an SDK upgrade, and after
// a rollback: the pause is stored with the SDK's message shapes inside
// (continuation-codec.ts). A pause made on AI SDK 6 reads back word for word; one
// made on AI SDK 7 differs only in how the SDK words a failed call (D5).
//
// fixtures/ai-sdk-v6-pause.json is a pause made on AI SDK 6 (ai 6.0.193). It is
// what `pauseOnDisk()` below returned there: the real engine and SDK ran the two
// replies in `PRIMARY_REPLIES`, and the capture was built and serialized the way
// the app fills the question's `resumeJson` column. Biome then indented the
// file; the test serializes it again, which gives the app's bytes back. It holds
// text, reasoning, a picture (a synthetic 1x1 PNG), a failed tool result and the
// ask. Do NOT make it again on a newer SDK: its worth is that the old one wrote
// it.
import { readFileSync } from "node:fs";
import { tool } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ModelId } from "$lib/model-types";
import {
	buildAskResumeCapture,
	buildAskResumeSnapshot,
	holdsAskResult,
} from "$lib/server/services/chat-turn/ask-capture";
import {
	type AskQuestionRow,
	readAskCapture,
} from "$lib/server/services/chat-turn/ask-questions";
import {
	type NormalChatContinuationSnapshot,
	type NormalChatModelRunProvider,
	runPlainNormalChatModelRun,
	runStreamingNormalChatModelRun,
} from "$lib/server/services/normal-chat-model";
import {
	fakeNetwork,
	messagesOf,
	respond,
	TRANSPORTS,
	type Transport,
} from "$lib/server/services/normal-chat-model/failover.test-helpers";
import { buildCurrentUserMessage } from "$lib/server/services/vision/turn-images";
import * as H from "./ai-sdk-boundary.test-helpers";

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const PNG =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const provider = {
	id: "p",
	name: "openai",
	displayName: "Primary",
	baseUrl: `https://${H.PRIMARY}/v1`,
	modelName: "primary-model",
	apiKey: "synthetic",
	maxOutputTokens: 1000,
	maxModelContext: 32000,
	capabilities: { imageMessageParts: { supported: true } },
} as NormalChatModelRunProvider;

const tools = {
	lookup: tool({
		inputSchema: z.object({}),
		execute: async (): Promise<string> => {
			throw new Error("the lookup is not available");
		},
	}),
	ask_user: tool({
		inputSchema: z.object({}),
		execute: async () => H.ASK_PAUSE,
	}),
};

const policy = (segmentId: string) => ({
	turnId: "turn-1",
	segmentId,
	deadlineAt: Date.now() + 300000,
	totalTimeoutMs: 300000,
	forAttempt: () => ({
		// The throwing lookup never reached anything, so the turn may go on.
		classifyExecution: (_: unknown, result: { success: boolean }) =>
			result.success
				? ("succeeded" as const)
				: ("definitely_not_executed" as const),
		authorizeExecution: () => ({ kind: "new" as const }),
	}),
});

const PRIMARY_REPLIES = [
	{ reasoning: "I should look first.", text: "Looking.", call: "look-1" },
	{
		reasoning: "Now ask them.",
		text: "One thing before I plan it.",
		call: { id: "ask-1", name: "ask_user" },
	},
];

/** A paused turn, as the text the app keeps of it. */
async function pauseOnDisk(transport: Transport = "streaming") {
	const network = fakeNetwork(transport);
	network.script(
		H.PRIMARY,
		...PRIMARY_REPLIES.map((turn) => () => respond(transport, turn)),
	);
	const picture = { base64: PNG, mediaType: "image/png" as const };
	const params = {
		provider,
		modelId: "model1" as ModelId,
		system: "Synthetic system prompt.",
		messages: [
			buildCurrentUserMessage("What is in this picture?", [
				{
					number: 1,
					name: "dot.png",
					image: { ...picture, width: 1, height: 1, estimatedTokens: 1 },
				},
			] as Parameters<typeof buildCurrentUserMessage>[1]),
		],
		tools,
		fetch: network.fetch,
		completionPolicy: policy("segment-1"),
	};
	let snapshot: NormalChatContinuationSnapshot | undefined;
	if (transport === "plain")
		snapshot = (await runPlainNormalChatModelRun(params)).continuation;
	else {
		for await (const _ of runStreamingNormalChatModelRun({
			...params,
			completionPolicy: {
				...params.completionPolicy,
				onSnapshot: (next) => {
					snapshot = next;
				},
			},
		}));
	}
	if (!snapshot) throw new Error("the run kept no snapshot");
	return JSON.stringify(
		buildAskResumeCapture({
			continuationGiven: [],
			responseMessages: snapshot.steps.flatMap((step) => step.response),
			toolCalls: [],
			priorResults: [],
			snapshot,
		}),
	);
}

const ANSWER = {
	status: "answered" as const,
	answers: [{ question: "Which way?", answer: "The slow one" }],
};

/** Carries the stored pause on with the person's answer; returns what was sent. */
async function resume(stored: string, transport: Transport) {
	const capture = readAskCapture({ resumeJson: stored } as AskQuestionRow);
	if (!capture) throw new Error("the app cannot read the stored pause");
	expect(holdsAskResult(capture.messages, "ask-1")).toBe(true);
	const snapshot = buildAskResumeSnapshot(
		capture,
		"ask-1",
		ANSWER as unknown as Parameters<typeof buildAskResumeSnapshot>[2],
	);
	if (!snapshot) throw new Error("the capture cannot be resumed exactly");
	const network = fakeNetwork(transport);
	network.script(H.PRIMARY, () => respond(transport, { text: "Planned." }));
	const params = {
		provider,
		modelId: "model1" as ModelId,
		system: snapshot.original.system,
		messages: snapshot.original.messages,
		tools,
		fetch: network.fetch,
		completionPolicy: {
			...policy("segment-2"),
			continuation: snapshot,
			continuationKind: "user_resume" as const,
		},
	};
	let answer = "";
	if (transport === "plain")
		answer = (await runPlainNormalChatModelRun(params)).text;
	else
		for await (const event of runStreamingNormalChatModelRun(params))
			if (event.type === "text_delta") answer += event.text;
	expect(network.calls).toHaveLength(1);
	return { answer, sent: messagesOf(network.calls[0].body) };
}

/** What the model was told of the lookup that threw, by the SDK that paused. */
const FAILED_LOOKUP = {
	now: "Error: the lookup is not available",
	// D5: AI SDK 6 sent the words as they were, and a pause it made keeps them.
	v6: "the lookup is not available",
};

function expectTheWholePause(
	seen: Awaited<ReturnType<typeof resume>>,
	failedLookup: string,
) {
	expect(seen.answer).toBe("Planned.");
	expect(seen.sent.map((m) => m.role)).toEqual([
		"system",
		"user",
		"assistant",
		"tool",
		"assistant",
		"tool",
	]);
	const [system, user, looked, failed, asked, answered] = seen.sent;
	expect(system.content).toBe("Synthetic system prompt.");
	expect(user.content).toEqual([
		{ type: "text", text: "What is in this picture?" },
		{ type: "text", text: expect.stringContaining("dot.png") },
		{ type: "image_url", image_url: { url: `data:image/png;base64,${PNG}` } },
	]);
	expect(looked).toMatchObject({
		content: "Looking.",
		reasoning_content: "I should look first.",
		tool_calls: [{ id: "look-1" }],
	});
	expect(failed).toMatchObject({
		tool_call_id: "look-1",
		content: failedLookup,
	});
	expect(asked).toMatchObject({
		content: "One thing before I plan it.",
		reasoning_content: "Now ask them.",
		tool_calls: [{ id: "ask-1" }],
	});
	expect(answered.tool_call_id).toBe("ask-1");
	expect(JSON.parse(String(answered.content))).toEqual(ANSWER);
}

describe.each(TRANSPORTS)("a paused reply, %s", (transport) => {
	it("is saved, loaded and carried on with everything it said and read", async () => {
		expectTheWholePause(
			await resume(await pauseOnDisk(transport), transport),
			FAILED_LOOKUP.now,
		);
	});

	it("made on AI SDK 6 is carried on", async () => {
		const stored = JSON.stringify(
			JSON.parse(
				readFileSync(
					new URL("./fixtures/ai-sdk-v6-pause.json", import.meta.url),
					"utf8",
				),
			),
		);
		expectTheWholePause(await resume(stored, transport), FAILED_LOOKUP.v6);
	});
});
