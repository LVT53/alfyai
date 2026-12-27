// The engine's own guard against a tool the SDK starts after the attempt has
// failed, without the stream normalizer's guard in front of it. AI SDK 7 runs a
// call when a reply ends with `tool_calls`, also when an error came before that.
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { tool } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	mapUsage,
	type NormalChatModelRunProvider,
} from "$lib/server/services/normal-chat-model";
import {
	type NormalChatCompletionDependencies,
	runNormalChatCompletion,
} from "$lib/server/services/normal-chat-model/completion";
import * as H from "./ai-sdk-boundary.test-helpers";

afterEach(() => vi.restoreAllMocks());

describe("a call the SDK starts after its attempt failed", () => {
	it.each([0, 15])("does not run, with the parts %i ms apart", async (gap) => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		let ran = 0;
		let requests = 0;
		const failing = H.wire(
			[
				H.callChunk(),
				H.data({ error: { message: "synthetic", code: 503 } }),
				H.chunk({}, "tool_calls"),
				H.DONE,
			],
			gap,
		);
		const later = H.wire([H.textChunk("answer"), H.chunk({}, "stop"), H.DONE]);
		const fetch = (async () =>
			(++requests === 1 ? failing : later)({
				transport: "streaming",
				body: {},
				signal: undefined,
			})) as typeof globalThis.fetch;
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
			// The SDK's provider as it comes: no normalizing fetch.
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
			firstOutputTimeoutMs: async () => null,
			fallback: async () => null,
		};
		const run = runNormalChatCompletion(
			{
				provider,
				messages: [{ role: "user", content: "Find it" }],
				tools: {
					lookup: tool({
						inputSchema: z.object({}),
						execute: async () => {
							ran++;
							return { fact: "evidence" };
						},
					}),
				},
				completionPolicy: {
					turnId: "t",
					segmentId: "s",
					deadlineAt: Date.now() + 300000,
					totalTimeoutMs: 300000,
					forAttempt: () => ({
						classifyExecution: () => "succeeded" as const,
					}),
				},
			},
			deps,
			true,
		);
		while (!(await run.next()).done);
		// The SDK settles a late tool on its own time.
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(requests).toBe(2);
		expect(ran).toBe(0);
	});
});
