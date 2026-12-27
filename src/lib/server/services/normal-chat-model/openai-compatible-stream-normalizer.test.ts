import { streamText, tool } from "ai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	collectFixtureFinishReasons,
	collectFixtureReasoningDeltas,
	collectFixtureTextDeltas,
	collectFixtureUsage,
	collectFixtureUsageFrames,
	createFixtureEventStreamResponse,
	createFixtureEventStreamResponseFromDataFrames as eventStreamResponse,
	normalizerProviderStreamFixtureCatalog,
	parseFixtureEventStreamData,
	parseFixtureEventStreamJson,
	parseFixtureEventStreamData as parseServerSentEventData,
	providerStreamFixtureCatalog,
	providerStreamFixtures,
} from "../../../../../tests/fixtures/ai/openai-compatible-stream-fixtures";
import {
	composeOpenAICompatibleProviderAdapterFetch,
	createOpenAICompatibleProviderForNormalChatModelRun,
} from "./openai-compatible-provider";
import { createOpenAICompatibleStreamNormalizingFetch } from "./openai-compatible-stream-normalizer";

describe("OpenAI-compatible stream normalizer", () => {
	it("fixture harness preserves SSE framing across deterministic chunk boundaries", async () => {
		const response = createFixtureEventStreamResponse(
			providerStreamFixtures.deepseekV4ReasoningText,
			{
				chunkBoundaries: [1, 9, 27],
			},
		);

		expect(response.headers.get("content-type")).toContain("text/event-stream");
		await expect(response.text()).resolves.toBe(
			providerStreamFixtures.deepseekV4ReasoningText.expected.rawEventStream,
		);
		expect(
			parseFixtureEventStreamData(
				providerStreamFixtures.deepseekV4ReasoningText.expected.rawEventStream,
			),
		).toEqual(
			providerStreamFixtures.deepseekV4ReasoningText.expected.rawDataFrames,
		);
	});

	it.each(normalizerProviderStreamFixtureCatalog)(
		"normalizes provider fixture $id",
		async (fixture) => {
			const fetch = createOpenAICompatibleStreamNormalizingFetch(
				vi.fn(async () =>
					createFixtureEventStreamResponse(fixture, {
						chunkBoundaries: [2, 11, 37, 101],
					}),
				),
			);

			const response = await fetch(
				"https://provider.example/v1/chat/completions",
			);
			const rawEventStream = await response.text();
			const dataFrames = parseFixtureEventStreamData(rawEventStream);
			const frames = parseFixtureEventStreamJson(rawEventStream);

			expect(dataFrames.at(-1)).toBe("[DONE]");
			expect(collectFixtureTextDeltas(frames)).toEqual(
				fixture.expected.textDeltas,
			);
			expect(collectFixtureReasoningDeltas(frames)).toEqual(
				fixture.expected.reasoningDeltas,
			);
			// The SDK joins a call's deltas, so the calls are asserted through it.
			expect(
				await collectSdkToolCalls(createFixtureEventStreamResponse(fixture)),
			).toEqual(
				fixture.expected.toolCalls.map(({ id, name, input }) => ({
					// A made-up id is random; a provider's own id arrives as it is.
					id: id?.startsWith("call_compat_")
						? expect.stringMatching(/^call_compat_./)
						: id,
					name,
					input,
				})),
			);
			expect(collectFixtureUsage(frames)).toEqual(fixture.expected.usage);
			if (fixture.expected.finishReason) {
				expect(collectFixtureFinishReasons(frames)).toContain(
					fixture.expected.finishReason,
				);
			}
		},
	);

	it("fixtures model provider-specific usage frame topology", () => {
		for (const fixture of normalizerProviderStreamFixtureCatalog) {
			expect(
				collectFixtureUsageFrames(
					parseFixtureEventStreamJson(fixture.expected.rawEventStream),
				),
			).toEqual(fixture.expected.usageFrames);
		}

		expect(
			providerStreamFixtures.deepseekV4ReasoningText.expected.usageFrames,
		).toEqual([
			expect.objectContaining({ location: "top-level-empty-choices" }),
		]);
		expect(
			providerStreamFixtures.kimiK2SplitArguments.expected.usageFrames,
		).toEqual([expect.objectContaining({ location: "choice-finish" })]);
		expect(
			providerStreamFixtures.qwen3ReasoningUsage.expected.usageFrames[0]?.usage,
		).toMatchObject({
			prompt_tokens_details: { cached_tokens: 2 },
		});
		expect(
			providerStreamFixtures.qwen3ReasoningUsage.expected.usageFrames[0]?.usage,
		).not.toHaveProperty("prompt_cache_hit_tokens");
	});

	it("catalogs current official provider stream topologies without guessing undocumented shapes", () => {
		const catalogIds = new Set(
			providerStreamFixtureCatalog.map((fixture) => fixture.id),
		);
		const normalizerCatalogIds = new Set(
			normalizerProviderStreamFixtureCatalog.map((fixture) => fixture.id),
		);
		const documentedNormalizerFixtureIds = [
			"deepseek-v4-reasoning-tool-calls",
			"kimi-k2-7-code-reasoning-tool-calls",
			"glm-5-2-reasoning-tool-calls",
			"qwen-3-dashscope-content-usage",
			"xiaomi-mimo-v2-5-reasoning-tool-calls",
			"minimax-m3-content-usage",
		];

		for (const fixtureId of documentedNormalizerFixtureIds) {
			expect(catalogIds).toContain(fixtureId);
			expect(normalizerCatalogIds).toContain(fixtureId);
		}
	});

	it("leaves non-streaming responses untouched", async () => {
		const fetch = createOpenAICompatibleStreamNormalizingFetch(
			vi.fn(
				async () =>
					new Response('{"choices":[{"message":{"content":"Plain answer"}}]}', {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
			),
		);

		const response = await fetch(
			"https://provider.example/v1/chat/completions",
		);

		expect(response.headers.get("content-type")).toContain("application/json");
		await expect(response.text()).resolves.toBe(
			'{"choices":[{"message":{"content":"Plain answer"}}]}',
		);
	});

	it("normalizes DeepSeek cache usage fields in non-streaming JSON responses", async () => {
		const fetch = createOpenAICompatibleStreamNormalizingFetch(
			vi.fn(
				async () =>
					new Response(
						JSON.stringify({
							choices: [{ message: { content: "Plain answer" } }],
							usage: {
								prompt_tokens: 100,
								completion_tokens: 20,
								total_tokens: 120,
								prompt_cache_hit_tokens: 9,
								prompt_cache_miss_tokens: 91,
							},
						}),
						{
							status: 200,
							headers: { "Content-Type": "application/json" },
						},
					),
			),
		);

		const response = await fetch(
			"https://provider.example/v1/chat/completions",
		);
		const payload = await response.json();

		expect(payload.usage).toMatchObject({
			prompt_cache_hit_tokens: 9,
			prompt_cache_miss_tokens: 91,
			prompt_tokens_details: { cached_tokens: 9 },
		});
	});

	it("normalizes DeepSeek cache usage fields in stream usage frames", async () => {
		const fetch = createOpenAICompatibleStreamNormalizingFetch(
			vi.fn(async () =>
				eventStreamResponse([
					{
						id: "deepseek-cache-1",
						choices: [],
						usage: {
							prompt_tokens: 100,
							completion_tokens: 20,
							total_tokens: 120,
							prompt_cache_hit_tokens: 9,
							prompt_cache_miss_tokens: 91,
						},
					},
					"[DONE]",
				]),
			),
		);

		const response = await fetch(
			"https://provider.example/v1/chat/completions",
		);
		const frames = parseFixtureEventStreamJson(await response.text());

		expect(frames[0]).toMatchObject({
			usage: {
				prompt_cache_hit_tokens: 9,
				prompt_cache_miss_tokens: 91,
				prompt_tokens_details: { cached_tokens: 9 },
			},
		});
	});

	it("delays incomplete tool-call deltas until the provider streams the function name", async () => {
		// D1: the stream closed with [DONE] and no reason, so one is filled in.
		const calls = await collectSdkToolCalls(
			eventStreamResponse([
				toolCallFrame({
					index: 0,
					id: 42,
					type: "function",
					function: { arguments: '{"title":' },
				}),
				toolCallFrame({
					index: 0,
					type: "function",
					function: { name: "produce_file", arguments: '"Quarterly report"}' },
				}),
				"[DONE]",
			]),
		);

		expect(calls).toEqual([
			{
				id: expect.stringMatching(/^call_compat_./),
				name: "produce_file",
				input: { title: "Quarterly report" },
			},
		]);
	});

	it.each([
		["a blank name before the real one", { name: "", arguments: '{"title":' }],
		["a delta without a function", undefined],
	])("runs a call that starts with %s", async (_shape, first) => {
		const calls = await collectSdkToolCalls(
			eventStreamResponse([
				toolCallFrame({
					index: 0,
					id: "call-provider-1",
					type: "function",
					function: first,
				}),
				toolCallFrame({
					index: 0,
					function: {
						name: "produce_file",
						arguments: first ? '"Report"}' : '{"title":"Report"}',
					},
				}),
				"[DONE]",
			]),
		);

		expect(calls).toEqual([
			{
				id: "call-provider-1",
				name: "produce_file",
				input: { title: "Report" },
			},
		]);
	});

	it("completes parameterless tool calls that stream an empty arguments string", async () => {
		const calls = await collectSdkToolCalls(
			eventStreamResponse([
				toolCallFrame({
					index: 0,
					id: "call-provider-1",
					type: "function",
					function: { name: "memory_context", arguments: "" },
				}),
				{
					id: "chunk-1",
					choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
				},
				"[DONE]",
			]),
		);

		expect(calls).toEqual([
			{ id: "call-provider-1", name: "memory_context", input: {} },
		]);
	});

	it("does not treat an empty first argument delta as parameterless when later JSON arguments arrive", async () => {
		const fetch = createOpenAICompatibleStreamNormalizingFetch(
			vi.fn(async () =>
				eventStreamResponse([
					{
						id: "chunk-1",
						choices: [
							{
								index: 0,
								delta: {
									tool_calls: [
										{
											index: 0,
											id: "call-provider-1",
											type: "function",
											function: {
												name: "memory_context",
												arguments: "",
											},
										},
									],
								},
								finish_reason: null,
							},
						],
					},
					{
						id: "chunk-1",
						choices: [
							{
								index: 0,
								delta: {
									tool_calls: [
										{
											index: 0,
											id: "call-provider-1",
											type: "function",
											function: {
												arguments: '{"query":"forecast"}',
											},
										},
									],
								},
								finish_reason: null,
							},
						],
					},
					{
						id: "chunk-1",
						choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
					},
					"[DONE]",
				]),
			),
		);

		const response = await fetch(
			"https://provider.example/v1/chat/completions",
		);
		const frames = parseServerSentEventData(await response.text());
		const chunks = frames.slice(0, -1).map((frame) => JSON.parse(frame));

		expect(chunks).toHaveLength(3);
		expect(chunks[0].choices[0].delta.tool_calls[0].function.arguments).toBe(
			"",
		);
		expect(chunks[1].choices[0].delta.tool_calls[0].function.arguments).toBe(
			'{"query":"forecast"}',
		);
		expect(
			chunks.some(
				(chunk) =>
					chunk.choices?.[0]?.delta?.tool_calls?.[0]?.function?.arguments ===
					"{}",
			),
		).toBe(false);
		expect(frames.at(-1)).toBe("[DONE]");
	});

	it("preserves ordinary stream chunks and valid tool-call fields", async () => {
		const fetch = createOpenAICompatibleStreamNormalizingFetch(
			vi.fn(async () =>
				eventStreamResponse([
					{
						id: "chunk-1",
						choices: [
							{
								index: 0,
								delta: { reasoning_content: "Thinking" },
								finish_reason: null,
							},
						],
					},
					{
						id: "chunk-1",
						choices: [
							{
								index: 0,
								delta: { content: "Answer" },
								finish_reason: null,
							},
						],
					},
					{
						id: "chunk-1",
						choices: [
							{
								index: 0,
								delta: {
									tool_calls: [
										{
											index: 0,
											id: "call-provider-1",
											type: "function",
											function: {
												name: "produce_file",
												arguments: '{"title":"Report"}',
											},
										},
									],
								},
								finish_reason: null,
							},
						],
					},
					"[DONE]",
				]),
			),
		);

		const response = await fetch(
			"https://provider.example/v1/chat/completions",
		);
		const frames = parseServerSentEventData(await response.text());

		expect(JSON.parse(frames[0] ?? "")).toMatchObject({
			choices: [
				{
					delta: { reasoning_content: "Thinking" },
					finish_reason: null,
				},
			],
		});
		expect(JSON.parse(frames[1] ?? "")).toMatchObject({
			choices: [
				{
					delta: { content: "Answer" },
					finish_reason: null,
				},
			],
		});
		expect(JSON.parse(frames[2] ?? "")).toMatchObject({
			choices: [
				{
					delta: {
						tool_calls: [
							{
								index: 0,
								id: "call-provider-1",
								type: "function",
								function: {
									name: "produce_file",
									arguments: '{"title":"Report"}',
								},
							},
						],
					},
				},
			],
		});
		expect(frames.at(-1)).toBe("[DONE]");
	});

	it.each(normalizerProviderStreamFixtureCatalog)(
		"normalizes provider fixture $id through the adapter-composed fetch",
		async (fixture) => {
			const openaiCompatibleProvider =
				createOpenAICompatibleProviderForNormalChatModelRun({
					provider: providerConfigFromFixture(fixture),
					fetch: vi.fn(async () =>
						createFixtureEventStreamResponse(fixture, {
							chunkBoundaries: [2, 11, 37, 101],
						}),
					),
					includeUsage: true,
				});

			const parts = [];
			for await (const part of streamText({
				model: openaiCompatibleProvider(fixture.model),
				prompt: "Exercise provider stream fixture.",
				tools: fixtureTools,
				maxRetries: 0,
			}).stream) {
				parts.push(part);
			}

			expect(collectAiSdkTextDeltas(parts)).toEqual(
				fixture.expected.textDeltas,
			);
			expect(collectAiSdkReasoningDeltas(parts)).toEqual(
				fixture.expected.reasoningDeltas,
			);
			expect(collectAiSdkToolCalls(parts)).toEqual(
				fixture.expected.toolCalls.map(({ id, name, input }) => ({
					// A made-up id is random; a provider's own id arrives as it is.
					id: id?.startsWith("call_compat_")
						? expect.stringMatching(/^call_compat_./)
						: id,
					name,
					input,
				})),
			);
			expect(collectAiSdkUsage(parts)).toEqual(
				mapExpectedUsageToAiSdkUsage(fixture.expected.usage),
			);
			if (fixture.expected.finishReason) {
				expect(collectAiSdkFinishReasons(parts)).toContain(
					mapExpectedFinishReasonToAiSdkFinishReason(
						fixture.expected.finishReason,
					),
				);
			}
		},
	);

	it.each([
		"insufficient_system_resource",
		"aborted",
		"abort",
		"error",
		"repetition",
	])(
		"leaves a call's cut-off reason %s as the provider sent it",
		async (reason) => {
			const read = await readWithSdk([
				toolCallFrame({
					index: 0,
					id: "call-provider-1",
					type: "function",
					function: { name: "produce_file", arguments: '{"title":"Rep' },
				}),
				{ choices: [{ index: 0, delta: {}, finish_reason: reason }] },
				"[DONE]",
			]);

			// `other` with the raw reason: the SDK runs no tool after it.
			expect(read.finish).toEqual({ unified: "other", raw: reason });
		},
	);

	const lookupCall = {
		index: 0,
		id: "call-provider-1",
		type: "function",
		function: { name: "produce_file", arguments: '{"title":"Report"}' },
	};
	const report = {
		id: "call-provider-1",
		name: "produce_file",
		input: { title: "Report" },
	};

	it.each([
		["empty arguments", { index: 0, function: { arguments: "" } }],
		["no function", { index: 0, id: "call-empty" }],
		["a blank name", { index: 0, function: { name: "" } }],
		["no index", { function: { arguments: "" } }],
	])("drops a call delta that never gets a name: %s", async (_shape, empty) => {
		const read = await readWithSdk([
			{ choices: [{ index: 0, delta: { content: "The whole answer." } }] },
			toolCallFrame(empty),
			"[DONE]",
		]);

		// The answer stays an answer, also when the reason is one we fill in.
		expect(read).toMatchObject({
			failed: false,
			text: "The whole answer.",
			calls: [],
			finish: { unified: "stop" },
		});
	});

	it("runs a real call once when an empty nameless one follows at the next index", async () => {
		const read = await readWithSdk([
			toolCallFrame(lookupCall),
			toolCallFrame({ index: 1, function: { arguments: "" } }),
			{ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
			"[DONE]",
		]);

		expect(read).toMatchObject({ failed: false, calls: [report] });
	});

	it("keeps the id of an empty delta for the name that comes later", async () => {
		const read = await readWithSdk([
			toolCallFrame({ index: 0, id: "call-provider-1", function: {} }),
			toolCallFrame({ index: 0, function: lookupCall.function }),
			"[DONE]",
		]);

		expect(read.calls).toEqual([report]);
	});

	/** Deltas without an `index`, as a provider that does not document it may send. */
	const bare = (args?: string, name?: string, id?: string) =>
		toolCallFrame({
			...(id === undefined ? {} : { id }),
			function: {
				...(name === undefined ? {} : { name }),
				...(args === undefined ? {} : { arguments: args }),
			},
		});

	it.each([
		[
			"the id alone",
			[
				bare(undefined, undefined, "a"),
				bare('{"title":"A"}', "produce_file", "a"),
			],
		],
		[
			"a blank name",
			[bare('{"title":', "", "a"), bare('"A"}', "produce_file", "a")],
		],
		[
			"arguments",
			[bare('{"title":', undefined, "a"), bare('"A"}', "produce_file", "a")],
		],
		[
			"arguments without any id",
			[bare('{"title":'), bare('"A"}', "produce_file")],
		],
		[
			"a name that every delta repeats",
			[bare('{"title":', "produce_file"), bare('"A"}', "produce_file")],
		],
	])(
		"runs a call without index that starts with %s",
		async (_shape, deltas) => {
			const read = await readWithSdk([...deltas, "[DONE]"]);

			expect(read.failed).toBe(false);
			expect(read.calls).toMatchObject([
				{ name: "produce_file", input: { title: "A" } },
			]);
		},
	);

	it.each([
		[
			"whole arguments",
			[
				bare('{"title":"A"}', "produce_file"),
				bare('{"title":"B"}', "produce_file"),
			],
		],
		[
			"one has an index",
			[
				toolCallFrame(lookupCall),
				bare(undefined, undefined, "b"),
				bare('{"title":"B"}', "produce_file"),
			],
		],
	])("keeps two calls without index apart: %s", async (_shape, deltas) => {
		const read = await readWithSdk([...deltas, "[DONE]"]);

		expect(read.failed).toBe(false);
		expect(read.calls).toHaveLength(2);
		expect(read.calls[1]).toMatchObject({
			name: "produce_file",
			input: { title: "B" },
		});
		expect(read.calls[0]?.id).not.toBe(read.calls[1]?.id);
	});

	it.each([
		["the second call", bare('{"title":"A"}', "produce_file", "a"), "b"],
		["another id than the first delta", bare('{"title":', undefined, "a"), "b"],
	])(
		"fails rather than guess when arguments precede the name of %s",
		async (_shape, first, id) => {
			await expect(
				readWithSdk([
					first,
					bare('{"title":', undefined, id),
					bare('"B"}', "produce_file", id),
					"[DONE]",
				]),
			).rejects.toThrow("function.name");
		},
	);

	it("fails a call without index that has arguments and never a name", async () => {
		await expect(
			readWithSdk([bare('{"title":"A"}'), "[DONE]"]),
		).rejects.toThrow("function.name");
	});

	it("leaves provider stream fixtures raw when normalization is disabled", async () => {
		const fixture = providerStreamFixtures.xiaomiMiMoArgumentsBeforeName;
		const adapterFetch = composeOpenAICompatibleProviderAdapterFetch({
			provider: providerConfigFromFixture(fixture),
			fetch: vi.fn(async () =>
				createFixtureEventStreamResponse(fixture, {
					chunkBoundaries: [1, 9, 27],
				}),
			),
			normalizeStreaming: false,
		});

		const response = await adapterFetch(
			"https://provider.example/v1/chat/completions",
		);
		const rawEventStream = await response.text();

		expect(rawEventStream).toBe(fixture.expected.rawEventStream);
		expect(rawEventStream).toContain('"id":42');
		expect(rawEventStream).not.toContain("call_compat_");
	});
});

/** The tool calls the real SDK reads from a stream behind the normalizer. */
async function collectSdkToolCalls(response: Response) {
	const provider = createOpenAICompatibleProviderForNormalChatModelRun({
		provider: providerConfigFromFixture(
			providerStreamFixtures.glm5ParameterlessTool,
		),
		fetch: vi.fn(async () => response),
	});
	const parts = [];
	for await (const part of streamText({
		model: provider("fixture-model"),
		prompt: "Exercise provider stream.",
		tools: fixtureTools,
		maxRetries: 0,
	}).stream) {
		parts.push(part);
	}
	return collectAiSdkToolCalls(parts);
}

/** A reply as the real SDK reads it from a stream behind the normalizer. */
async function readWithSdk(frames: Parameters<typeof eventStreamResponse>[0]) {
	const provider = createOpenAICompatibleProviderForNormalChatModelRun({
		provider: providerConfigFromFixture(
			providerStreamFixtures.glm5ParameterlessTool,
		),
		fetch: vi.fn(async () => eventStreamResponse(frames)),
	});
	const parts = [];
	for await (const part of streamText({
		model: provider("fixture-model"),
		prompt: "Exercise provider stream.",
		tools: fixtureTools,
		maxRetries: 0,
		onError: () => {},
	}).stream) {
		parts.push(part);
	}
	const step = parts.find((part) => part.type === "finish-step");
	return {
		calls: collectAiSdkToolCalls(parts),
		text: collectAiSdkTextDeltas(parts).join(""),
		failed: parts.some((part) => part.type === "error"),
		finish: step && { unified: step.finishReason, raw: step.rawFinishReason },
	};
}

function toolCallFrame(toolCall: Record<string, unknown>) {
	return {
		id: "chunk-1",
		choices: [
			{ index: 0, delta: { tool_calls: [toolCall] }, finish_reason: null },
		],
	};
}

const fixtureTools = {
	produce_file: tool({
		description: "Queue a deterministic fake file production job.",
		inputSchema: z.object({ title: z.string() }),
	}),
	memory_context: tool({
		description: "Return deterministic fake memory context.",
		inputSchema: z.object({}),
	}),
};

function providerConfigFromFixture(
	fixture: (typeof normalizerProviderStreamFixtureCatalog)[number],
) {
	return {
		id: `${fixture.providerName}-provider`,
		name: fixture.providerName,
		displayName: fixture.providerDisplayName,
		baseUrl: fixture.baseUrl,
		modelName: fixture.model,
		apiKey: "plain-secret",
	};
}

type AiSdkStreamPart =
	Awaited<
		ReturnType<typeof streamText<typeof fixtureTools>>
	>["stream"] extends AsyncIterable<infer Part>
		? Part
		: never;

function collectAiSdkTextDeltas(parts: readonly AiSdkStreamPart[]): string[] {
	return parts.flatMap((part) =>
		part.type === "text-delta" ? [part.text] : [],
	);
}

function collectAiSdkReasoningDeltas(
	parts: readonly AiSdkStreamPart[],
): string[] {
	return parts.flatMap((part) =>
		part.type === "reasoning-delta" ? [part.text] : [],
	);
}

function collectAiSdkToolCalls(parts: readonly AiSdkStreamPart[]) {
	return parts.flatMap((part) =>
		part.type === "tool-call"
			? [
					{
						id: part.toolCallId,
						name: part.toolName,
						input: part.input,
					},
				]
			: [],
	);
}

function collectAiSdkUsage(parts: readonly AiSdkStreamPart[]) {
	const finishPart = findLastPart(parts, "finish");
	if (!finishPart) return undefined;
	return {
		prompt_tokens: finishPart.totalUsage.inputTokens,
		completion_tokens: finishPart.totalUsage.outputTokens,
		total_tokens: finishPart.totalUsage.totalTokens,
	};
}

function mapExpectedUsageToAiSdkUsage(
	usage:
		| (typeof normalizerProviderStreamFixtureCatalog)[number]["expected"]["usage"]
		| undefined,
) {
	if (!usage) return undefined;
	return {
		prompt_tokens: usage.prompt_tokens,
		completion_tokens: usage.completion_tokens,
		total_tokens: usage.total_tokens,
	};
}

function mapExpectedFinishReasonToAiSdkFinishReason(finishReason: string) {
	return finishReason === "tool_calls" ? "tool-calls" : finishReason;
}

function collectAiSdkFinishReasons(
	parts: readonly AiSdkStreamPart[],
): string[] {
	return parts.flatMap((part) =>
		part.type === "finish" ? [part.finishReason] : [],
	);
}

function findLastPart<Type extends AiSdkStreamPart["type"]>(
	parts: readonly AiSdkStreamPart[],
	type: Type,
): Extract<AiSdkStreamPart, { type: Type }> | undefined {
	for (let index = parts.length - 1; index >= 0; index -= 1) {
		const part = parts[index];
		if (part?.type === type) {
			return part as Extract<AiSdkStreamPart, { type: Type }>;
		}
	}
	return undefined;
}
