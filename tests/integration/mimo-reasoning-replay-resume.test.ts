// Why the MiMo reasoning replay outlives AI SDK 7, which sends a reply's
// reasoning back by itself. A resumed turn on a cloud model, for a person who
// keeps connector data local (the default), is sent no reasoning part at all
// (`gateCapturedConnectorResults`), and that includes what the model thought a
// moment ago, before a tool it has just called. MiMo refuses such a follow-up;
// the replay puts that reasoning back.
import { tool } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ModelId } from "$lib/model-types";
import { gateCapturedConnectorResults } from "$lib/server/services/chat-turn/ask-capture";
import {
	type NormalChatContinuationSnapshot,
	runPlainNormalChatModelRun,
	runStreamingNormalChatModelRun,
} from "$lib/server/services/normal-chat-model";
import {
	fakeNetwork,
	messagesOf,
	respond,
	TRANSPORTS,
	type Transport,
	type Turn,
} from "$lib/server/services/normal-chat-model/failover.test-helpers";

const HOST = "mimo.invalid";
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
};

async function resumeWithConnectorGate(transport: Transport) {
	const network = fakeNetwork(transport);
	const say = (turn: Turn) => () => respond(transport, turn);
	network.script(
		HOST,
		say({ reasoning: "Before the pause.", call: "before-1" }),
		say({ text: "Which way?" }),
		say({ reasoning: "After the pause.", call: "after-1" }),
		say({ text: "Done." }),
	);
	const run = async (
		segmentId: string,
		resumed?: NormalChatContinuationSnapshot,
	) => {
		let snapshot: NormalChatContinuationSnapshot | undefined;
		const params = {
			provider,
			modelId: "model1" as ModelId,
			messages: resumed?.original.messages ?? [
				{ role: "user" as const, content: "Find it" },
			],
			tools,
			fetch: network.fetch,
			gateMessagesForAttempt: resumed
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
				forAttempt: () => ({
					classifyExecution: () => "succeeded" as const,
					authorizeExecution: () => ({ kind: "new" as const }),
				}),
			},
		};
		if (transport === "plain") await runPlainNormalChatModelRun(params);
		else for await (const _ of runStreamingNormalChatModelRun(params));
		if (!snapshot) throw new Error("the run kept no snapshot");
		return snapshot;
	};
	await run("segment-2", await run("segment-1"));
	expect(network.calls).toHaveLength(4);
	return messagesOf(network.calls[3].body).filter((m) => m.tool_calls);
}

describe.each(TRANSPORTS)("a resumed MiMo turn, %s", (transport) => {
	it("sends back what the model thought before the tool it just called, and nothing the gate took from before the pause", async () => {
		const [before, after] = await resumeWithConnectorGate(transport);
		expect(before.tool_calls?.[0].id).toBe("before-1");
		expect(before).not.toHaveProperty("reasoning_content");
		expect(after.tool_calls?.[0].id).toBe("after-1");
		expect(after.reasoning_content).toBe("After the pause.");
	});
});
