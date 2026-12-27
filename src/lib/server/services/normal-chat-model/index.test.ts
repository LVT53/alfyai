import {
	generateText,
	NoSuchToolError,
	streamText,
	type ToolResultPart,
	tool,
} from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	createModelCapabilitySet,
	isModelCapabilitySupported,
} from "$lib/model-capabilities";
import { setModelImageInput } from "$lib/model-image-input";
import type { ModelId } from "$lib/model-types";
import { resultLookLabel } from "$lib/server/services/images/result-look";
import { estimateTokenCount } from "$lib/utils/tokens";
import {
	createFixtureEventStreamResponse,
	type ProviderStreamFixture,
	providerStreamFixtures,
} from "../../../../../tests/fixtures/ai/openai-compatible-stream-fixtures";
import { createAskUserTool as createRealAskUserTool } from "../normal-chat-tools/ask-user";
import { TOOL_RESULT_MAX_TOKENS } from "../normal-chat-tools/model-payload-budget";
import {
	createToolCallRecorder,
	executeToolWithEnvelope,
} from "../normal-chat-tools/shared";
import { stableStringify } from "../normal-chat-tools/stable-stringify";
import {
	createStepImageQueue,
	type StepImageQueue,
} from "../vision/step-images";
import {
	buildCurrentUserMessage,
	type LabelledPicture,
	STRIPPED_IMAGE_NOTE,
	type TurnImage,
} from "../vision/turn-images";

const mocks = vi.hoisted(() => ({
	decryptApiKey: vi.fn(),
	getProviderWithSecrets: vi.fn(),
	getProviderByName: vi.fn(),
	getProviderModel: vi.fn(),
	listEnabledProviderModels: vi.fn(),
}));

vi.mock("../providers", () => ({
	getProviderByName: mocks.getProviderByName,
	getProviderWithSecrets: mocks.getProviderWithSecrets,
	decryptApiKey: mocks.decryptApiKey,
}));

vi.mock("../provider-models", () => ({
	getProviderModel: mocks.getProviderModel,
	listEnabledProviderModels: mocks.listEnabledProviderModels,
}));

// The store is the database. What the real ask tool returns through the tool
// envelope, which the run stops on and the capture keeps, is what the resume
// tests below read.
vi.mock("../chat-turn/ask-questions", () => ({
	recordAskQuestion: vi.fn(async () => ({ id: "question-1" })),
}));

import { recordAskQuestion } from "../chat-turn/ask-questions";

import {
	buildNormalChatModelRunProviderOptions,
	createOpenAICompatibleProviderForNormalChatModelRun,
	mapNormalChatModelRunUsageToProviderSnapshot,
	mapUsage,
	resolveNormalChatModelRunProvider,
	runPlainNormalChatModelRun,
	runStreamingNormalChatModelRun,
} from "./index";

type ChatCompletionMessage = {
	role: "assistant";
	content?: string | Array<{ type: string; text: string }> | null;
	tool_calls?: unknown;
	reasoning_content?: string;
};

type RunPlainNormalChatModelRunArgs = Parameters<
	typeof runPlainNormalChatModelRun
>[0];
type ChatRunMessage = RunPlainNormalChatModelRunArgs["messages"][number];
type FetchMock = ReturnType<typeof vi.fn<typeof globalThis.fetch>>;
type StreamRunArgs = Parameters<typeof runStreamingNormalChatModelRun>[0];
type StreamUsage = {
	prompt_tokens: number;
	completion_tokens: number;
	total_tokens: number;
};

const produceFileSchema = z.object({
	title: z.string(),
});

const researchWebSchema = z.object({
	query: z.string(),
});

function userTextMessage(content: string): ChatRunMessage {
	return {
		role: "user",
		content: [{ type: "text", text: content }],
	} as ChatRunMessage;
}

function createProduceFileTool(
	execute: (
		input: { title: string },
		context?: { toolCallId?: string },
	) => unknown = vi.fn(),
) {
	return tool({
		description: "Queue a file production job.",
		inputSchema: produceFileSchema,
		execute,
	});
}

function createResearchWebTool(
	execute: (
		input: { query: string },
		context?: { toolCallId?: string },
	) => unknown = vi.fn(),
) {
	return tool({
		description: "Search the web.",
		inputSchema: researchWebSchema,
		execute,
	});
}

function createMemoryContextTool(
	execute: (
		input: Record<string, never>,
		context?: { toolCallId?: string },
	) => unknown = vi.fn(),
) {
	return tool({
		description: "Read relevant memory context.",
		inputSchema: z.object({}),
		execute,
	});
}

function createProviderModelRow(params: {
	id: string;
	providerId?: string;
	name: string;
	displayName: string;
	fallbackProviderModelId?: string | null;
	capabilitiesJson?: string;
	aliases?: string[];
}) {
	return {
		id: params.id,
		providerId: params.providerId ?? "provider-1",
		name: params.name,
		displayName: params.displayName,
		aliases: params.aliases ?? [],
		iconAssetId: null,
		fallbackProviderModelId: params.fallbackProviderModelId ?? null,
		maxModelContext: null,
		compactionUiThreshold: null,
		targetConstructedContext: null,
		maxMessageLength: null,
		maxTokens: 4096,
		reasoningEffort: null,
		thinkingType: null,
		capabilitiesJson:
			params.capabilitiesJson ??
			JSON.stringify({
				chat: true,
				streaming: true,
				tools: false,
				structuredOutput: false,
				reasoningControls: false,
				usageReporting: false,
				fileMessageParts: false,
				imageMessageParts: false,
				modelsEndpoint: false,
			}),
		inputUsdMicrosPer1m: 1,
		cachedInputUsdMicrosPer1m: 1,
		cacheHitUsdMicrosPer1m: 1,
		cacheMissUsdMicrosPer1m: 1,
		outputUsdMicrosPer1m: 1,
		enabled: true,
		sortOrder: 0,
		createdAt: new Date("2026-01-01T00:00:00.000Z"),
		updatedAt: new Date("2026-01-01T00:00:00.000Z"),
	};
}

function parseRequestBody(fetchMock: FetchMock, callIndex = 0) {
	return JSON.parse(String(fetchMock.mock.calls[callIndex]?.[1]?.body));
}

function extractPromptCacheKeyFromRequestBody(
	body: unknown,
): string | undefined {
	if (!body || typeof body !== "object") return undefined;
	const record = body as Record<string, unknown>;
	if (typeof record.promptCacheKey === "string") return record.promptCacheKey;
	if (typeof record.prompt_cache_key === "string")
		return record.prompt_cache_key;
	const providerOptions = record.providerOptions;
	if (!providerOptions || typeof providerOptions !== "object") return undefined;
	const providerOptionsRecord = providerOptions as Record<string, unknown>;
	const openai =
		providerOptionsRecord.openai &&
		typeof providerOptionsRecord.openai === "object"
			? (providerOptionsRecord.openai as Record<string, unknown>)
			: undefined;
	if (openai && typeof openai.promptCacheKey === "string") {
		return openai.promptCacheKey;
	}
	const fireworks =
		providerOptionsRecord.fireworks &&
		typeof providerOptionsRecord.fireworks === "object"
			? (providerOptionsRecord.fireworks as Record<string, unknown>)
			: undefined;
	if (fireworks && typeof fireworks.promptCacheKey === "string") {
		return fireworks.promptCacheKey;
	}
	if (fireworks && typeof fireworks.prompt_cache_key === "string") {
		return fireworks.prompt_cache_key;
	}
	return undefined;
}

function createStreamChunk(input: {
	id?: string;
	model?: string;
	created?: number;
	content?: string;
	reasoningContent?: string;
	toolCalls?: Array<{
		id: string;
		name: string;
		arguments: string;
	}>;
	finishReason?: string | null;
	usage?: StreamUsage;
}) {
	const {
		id = "chatcmpl-1",
		model = "stream-model",
		created = 1_717_171_717,
	} = input;
	const message: {
		content?: string;
		reasoning_content?: string;
		tool_calls?: Array<{
			index: number;
			id: string;
			type: "function";
			function: {
				name: string;
				arguments: string;
			};
		}>;
	} = {};

	if (input.content !== undefined) {
		message.content = input.content;
	}

	if (input.reasoningContent !== undefined) {
		message.reasoning_content = input.reasoningContent;
	}

	if (input.toolCalls && input.toolCalls.length > 0) {
		message.tool_calls = input.toolCalls.map((toolCall, index) => ({
			index,
			type: "function",
			id: toolCall.id,
			function: {
				name: toolCall.name,
				arguments: toolCall.arguments,
			},
		}));
	}

	return {
		id,
		object: "chat.completion.chunk",
		created,
		model,
		choices: [
			{
				index: 0,
				delta: message,
				finish_reason: input.finishReason ?? null,
			},
		],
		...(input.usage ? { usage: input.usage } : {}),
	};
}

function createStreamResponse(
	chunks: Parameters<typeof createStreamChunk>[0][],
) {
	return new Response(
		[
			...chunks.flatMap((chunk) => [
				`data: ${JSON.stringify(createStreamChunk(chunk))}`,
				"",
			]),
			"data: [DONE]",
			"",
		].join("\n"),
		{
			status: 200,
			headers: { "Content-Type": "text/event-stream" },
		},
	);
}

function createProviderFromFixture(
	fixture: ProviderStreamFixture,
	options: { requestedModelName?: string } = {},
) {
	return {
		id: `${fixture.providerName}-provider`,
		name: fixture.providerName,
		displayName: fixture.providerDisplayName,
		baseUrl: fixture.baseUrl,
		modelName: options.requestedModelName ?? fixture.model,
		apiKey: "plain-secret",
	};
}

function createModelProvider(overrides: {
	id: string;
	name: string;
	displayName: string;
	baseUrl: string;
	modelName: string;
	apiKey?: string;
}) {
	return {
		id: overrides.id,
		name: overrides.name,
		displayName: overrides.displayName,
		baseUrl: overrides.baseUrl,
		modelName: overrides.modelName,
		apiKey: overrides.apiKey ?? "plain-secret",
	};
}

async function collectStreamingEvents(args: StreamRunArgs) {
	const events = [];
	for await (const event of runStreamingNormalChatModelRun(args)) {
		events.push(event);
	}
	return events;
}

/** The same run as chat makes it: through the completion engine, bound like a prepared turn. */
function onCompletionEngine(args: StreamRunArgs): StreamRunArgs {
	return {
		...args,
		// The engine sends nothing it cannot prove to fit, so it needs a cap.
		maxOutputTokens: 1000,
		completionPolicy: {
			turnId: "turn",
			segmentId: "segment",
			deadlineAt: Date.now() + 300_000,
			totalTimeoutMs: 300_000,
			forAttempt: () => ({
				tools: args.tools,
				classifyExecution: () => "succeeded" as const,
				projectContext: ({ system, messages }) => ({ system, messages }),
			}),
		},
	};
}

function expectedUsageEvent(fixture: ProviderStreamFixture) {
	return {
		type: "usage",
		usage: {
			inputTokens: fixture.expected.usage?.prompt_tokens,
			outputTokens: fixture.expected.usage?.completion_tokens,
			totalTokens: fixture.expected.usage?.total_tokens,
		},
	};
}

function expectedFinishReason(fixture: ProviderStreamFixture) {
	return fixture.expected.finishReason === "tool_calls"
		? "tool-calls"
		: fixture.expected.finishReason;
}

function expectedFixtureFinishEvent(
	fixture: ProviderStreamFixture,
	requestedModelName: string,
) {
	return {
		type: "finish",
		finishReason: expectedFinishReason(fixture),
		rawFinishReason: fixture.expected.finishReason,
		model: {
			modelId: `${fixture.providerName}-provider`,
			providerId: `${fixture.providerName}-provider`,
			providerName: fixture.providerName,
			displayName: fixture.providerDisplayName,
			requestedModelName,
			responseModelName: fixture.expected.responseModelName,
		},
	};
}

function createMockChatCompletionResponse({
	message,
	model = "provider-returned-model",
	responseId = "chatcmpl-1",
	created = 1_717_171_717,
	finishReason = "stop",
	usage = {
		prompt_tokens: 11,
		completion_tokens: 7,
		total_tokens: 18,
	},
	status = 200,
	errorMessage,
}: {
	message: ChatCompletionMessage;
	model?: string;
	responseId?: string;
	created?: number;
	finishReason?: string;
	usage?: {
		prompt_tokens: number;
		completion_tokens: number;
		total_tokens: number;
	} | null;
	status?: number;
	errorMessage?: { message: string; type: string };
}) {
	const payload = errorMessage
		? { error: errorMessage }
		: {
				id: responseId,
				model,
				created,
				choices: [
					{
						index: 0,
						message,
						finish_reason: finishReason,
					},
				],
				...(usage === null ? {} : { usage }),
			};
	return new Response(JSON.stringify(payload), {
		status,
		headers: {
			"Content-Type": errorMessage ? "application/json" : "application/json",
		},
	});
}

describe("Normal Chat Model Run provider resolution", () => {
	beforeEach(() => {
		mocks.getProviderByName.mockReset();
		mocks.listEnabledProviderModels.mockReset();
		mocks.getProviderWithSecrets.mockReset();
		mocks.getProviderModel.mockReset();
		mocks.decryptApiKey.mockReset();
		mocks.getProviderByName.mockResolvedValue(null);
	});

	it("resolves built-in model IDs from runtime config", async () => {
		await expect(
			resolveNormalChatModelRunProvider("model1", {
				model1: {
					baseUrl: "https://openai-compatible.example/v1/chat/completions",
					apiKey: "model-1-secret",
					modelName: "gpt-4.1",
					displayName: "Model One",
					maxTokens: 1234,
					reasoningEffort: "high",
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://unused.example/v1",
					apiKey: "unused",
					modelName: "unused",
					displayName: "Unused",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			}),
		).resolves.toEqual({
			id: "model1",
			modelId: "model1",
			name: "model1",
			displayName: "Model One",
			baseUrl: "https://openai-compatible.example/v1",
			modelName: "gpt-4.1",
			apiKey: "model-1-secret",
			maxOutputTokens: 1234,
			reasoningEffort: "high",
		});
		expect(mocks.getProviderWithSecrets).not.toHaveBeenCalled();
	});

	it("resolves an enabled OpenAI-compatible provider with a normalized base URL", async () => {
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				id: "model-a",
				name: "accounts/fireworks/models/kimi-k2p6",
				maxTokens: 4096,
				reasoningEffort: "medium",
				thinkingType: "enabled",
			},
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		mocks.getProviderWithSecrets.mockImplementation(async (providerId) => {
			if (providerId !== "provider-1") return null;
			return {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1/chat/completions",
				apiKeyEncrypted: "encrypted-secret",
				apiKeyIv: "secret-iv",
				enabled: true,
			};
		});

		await expect(
			resolveNormalChatModelRunProvider("provider:provider-1"),
		).resolves.toEqual({
			id: "provider-1",
			modelId: "provider:provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			iconUrl: null,
			baseUrl: "https://api.fireworks.ai/inference/v1",
			modelName: "accounts/fireworks/models/kimi-k2p6",
			apiKey: "plain-secret",
			maxOutputTokens: 4096,
			reasoningEffort: "medium",
			thinkingType: "enabled",
		});
		expect(mocks.decryptApiKey).toHaveBeenCalledWith(
			"encrypted-secret",
			"secret-iv",
		);
		expect(mocks.getProviderWithSecrets).toHaveBeenCalledWith("provider-1");
		expect(mocks.getProviderByName).not.toHaveBeenCalledWith(
			"provider:provider-1",
		);
	});

	it("resolves a composite provider model ID to the selected provider model row", async () => {
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				id: "model-a",
				name: "accounts/fireworks/models/other",
				displayName: "Other Model",
				maxTokens: 2048,
				reasoningEffort: null,
				thinkingType: null,
			},
			{
				id: "model-b",
				name: "qwen3-6-35b",
				displayName: "Qwen 3.6 35B",
				maxTokens: 24576,
				reasoningEffort: null,
				thinkingType: null,
			},
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "model2",
			displayName: "AlfyAI 5000",
			baseUrl: "http://192.168.1.96:30000/v1",
			apiKeyEncrypted: "legacy-local-token",
			apiKeyIv: "",
			enabled: true,
		});

		await expect(
			resolveNormalChatModelRunProvider("provider:provider-1:model-b"),
		).resolves.toMatchObject({
			id: "provider-1",
			modelId: "provider:provider-1:model-b",
			name: "model2",
			displayName: "Qwen 3.6 35B",
			baseUrl: "http://192.168.1.96:30000/v1",
			modelName: "qwen3-6-35b",
			apiKey: "plain-secret",
			maxOutputTokens: 24576,
		});
		expect(mocks.getProviderByName).not.toHaveBeenCalled();
		expect(mocks.decryptApiKey).toHaveBeenCalledWith("legacy-local-token", "");
	});

	it("projects provider model aliases into the runtime provider without changing the outbound model name", async () => {
		mocks.listEnabledProviderModels.mockResolvedValue([
			createProviderModelRow({
				id: "model-b",
				name: "kimi-k2.6",
				displayName: "Kimi K2.6",
				aliases: ["accounts/fireworks/models/kimi-k2p6", "kimi/kimi-k2.6"],
			}),
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			apiKeyEncrypted: "encrypted-secret",
			apiKeyIv: "secret-iv",
			enabled: true,
		});

		await expect(
			resolveNormalChatModelRunProvider("provider:provider-1:model-b"),
		).resolves.toMatchObject({
			modelName: "kimi-k2.6",
			modelAliases: ["accounts/fireworks/models/kimi-k2p6", "kimi/kimi-k2.6"],
		});
	});

	it("does not fall back to runtime config when a DB-backed built-in provider secret is invalid", async () => {
		mocks.getProviderByName.mockResolvedValue({
			id: "provider-1",
			name: "model1",
			displayName: "Primary",
			baseUrl: "https://primary.example/v1",
			enabled: true,
		});
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				id: "model-a",
				name: "deepseek-v4-pro",
				displayName: "DeepSeek V4 Pro",
				maxTokens: 8192,
				reasoningEffort: null,
				thinkingType: null,
			},
		]);
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "model1",
			displayName: "Primary",
			baseUrl: "https://primary.example/v1",
			apiKeyEncrypted: "bad-secret",
			apiKeyIv: "iv",
			enabled: true,
		});
		mocks.decryptApiKey.mockImplementation(() => {
			throw new Error("bad decrypt");
		});

		await expect(
			resolveNormalChatModelRunProvider("model1", {
				model1: {
					baseUrl: "https://fallback.example/v1",
					apiKey: "fallback-secret",
					modelName: "fallback-model",
					displayName: "Fallback Model",
					maxTokens: 4096,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://unused.example/v1",
					apiKey: "unused",
					modelName: "unused",
					displayName: "Unused",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			}),
		).rejects.toThrow("bad decrypt");
	});

	it("surfaces composite provider secret failures instead of reporting a generic missing provider", async () => {
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				id: "deepseek-model",
				name: "deepseek-v4-pro",
				displayName: "DeepSeek V4 Pro",
				maxTokens: 8192,
				reasoningEffort: "high",
				thinkingType: null,
			},
		]);
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "deepseek-provider",
			name: "deepseek",
			displayName: "DeepSeek",
			baseUrl: "https://api.deepseek.com/v1",
			apiKeyEncrypted: "bad-secret",
			apiKeyIv: "iv",
			enabled: true,
		});
		mocks.decryptApiKey.mockImplementation(() => {
			throw new Error("bad decrypt");
		});

		await expect(
			resolveNormalChatModelRunProvider(
				"provider:deepseek-provider:deepseek-model",
			),
		).rejects.toThrow("bad decrypt");
		expect(mocks.getProviderByName).not.toHaveBeenCalled();
	});

	it("projects provider model runtime context defaults into the model-run provider", async () => {
		mocks.getProviderByName.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			enabled: true,
		});
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				name: "accounts/fireworks/models/kimi-k2p6",
				maxModelContext: 200_000,
				maxTokens: 4096,
				reasoningEffort: null,
				thinkingType: null,
			},
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			apiKeyEncrypted: "encrypted-secret",
			apiKeyIv: "secret-iv",
			enabled: true,
		});

		await expect(
			resolveNormalChatModelRunProvider("provider:provider-1"),
		).resolves.toMatchObject({
			maxOutputTokens: 4096,
			maxModelContext: 200_000,
			compactionUiThreshold: 160_000,
			targetConstructedContext: 180_000,
		});
	});

	it("carries provider capability evidence into the model-run provider", async () => {
		const capabilities = createModelCapabilitySet({
			tools: {
				state: "not_detected",
				source: "manual_override",
				supported: false,
			},
			reasoningControls: {
				state: "detected",
				source: "probe",
			},
		});
		mocks.getProviderByName.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			enabled: true,
		});
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				name: "accounts/fireworks/models/kimi-k2p6",
				maxTokens: null,
				reasoningEffort: "medium",
				capabilitiesJson: JSON.stringify(capabilities),
			},
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			apiKeyEncrypted: "encrypted-secret",
			apiKeyIv: "secret-iv",
			enabled: true,
		});

		await expect(
			resolveNormalChatModelRunProvider("provider:provider-1"),
		).resolves.toMatchObject({
			id: "provider-1",
			capabilities,
		});
	});

	describe("the stored Can see images entry", () => {
		function arrangeProviderRow(capabilitiesJson: string) {
			mocks.getProviderByName.mockResolvedValue({
				id: "provider-1",
				name: "local",
				displayName: "Local",
				baseUrl: "https://vllm.example/v1",
				enabled: true,
			});
			mocks.listEnabledProviderModels.mockResolvedValue([
				{ name: "flash-next", maxTokens: null, capabilitiesJson },
			]);
			mocks.decryptApiKey.mockReturnValue("plain-secret");
			mocks.getProviderWithSecrets.mockResolvedValue({
				id: "provider-1",
				name: "local",
				displayName: "Local",
				baseUrl: "https://vllm.example/v1",
				apiKeyEncrypted: "encrypted-secret",
				apiKeyIv: "secret-iv",
				enabled: true,
			});
		}

		// What the admin form shows as ticked is what the run builds as supported,
		// for the shapes older rows and hand edits left behind, and the other way
		// round for an entry its own supported value contradicts.
		it.each([
			['"detected"', '{"imageMessageParts":"detected"}', true],
			["a bare true", '{"imageMessageParts":true}', true],
			[
				"an object that only says supported",
				'{"imageMessageParts":{"supported":true}}',
				true,
			],
			[
				"a detected state that supported false contradicts",
				'{"imageMessageParts":{"state":"detected","supported":false}}',
				false,
			],
			[
				"a manual override that says no",
				'{"imageMessageParts":{"state":"manual_override","supported":false}}',
				false,
			],
			["a bare false", '{"imageMessageParts":false}', false],
		])("reads %s like the admin form", async (_label, json, supported) => {
			arrangeProviderRow(json);

			const provider = await resolveNormalChatModelRunProvider(
				"provider:provider-1",
			);

			expect(provider.capabilities?.imageMessageParts.supported).toBe(
				supported,
			);
			expect(
				isModelCapabilitySupported(provider.capabilities, "imageMessageParts"),
			).toBe(supported);
		});

		it("leaves every other capability on the strict reading it always had", async () => {
			arrangeProviderRow(
				'{"imageMessageParts":"detected","tools":"detected","chat":true,"streaming":false,"reasoningControls":{"state":"detected"}}',
			);

			const provider = await resolveNormalChatModelRunProvider(
				"provider:provider-1",
			);

			// A string or a bare boolean is unknown there, so a model whose row says
			// tools: "detected" still gets the retry without tools, and one that says
			// streaming: false is still not refused for it.
			expect(provider.capabilities?.tools.supported).toBeNull();
			expect(provider.capabilities?.chat.supported).toBeNull();
			expect(provider.capabilities?.streaming.supported).toBeNull();
			expect(provider.capabilities?.reasoningControls.supported).toBe(true);
			expect(provider.capabilities?.imageMessageParts).toMatchObject({
				supported: true,
			});
		});

		it("keeps a probe's whole status entry exactly as stored", async () => {
			const stored = createModelCapabilitySet({
				imageMessageParts: {
					state: "detected",
					source: "probe",
					detail: "Accepted an image part",
					checkedAt: "2026-10-26T10:00:00.000Z",
				},
			});
			arrangeProviderRow(JSON.stringify(stored));

			const provider = await resolveNormalChatModelRunProvider(
				"provider:provider-1",
			);

			expect(provider.capabilities?.imageMessageParts).toEqual(
				stored.imageMessageParts,
			);
		});
	});
});

describe("Normal Chat Model Run provider options", () => {
	it("uses configured reasoning effort for auto/on and disables known thinking models for off", () => {
		const provider = {
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			modelName: "accounts/fireworks/models/kimi-k2p6",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
		};

		expect(buildNormalChatModelRunProviderOptions(provider, "auto")).toEqual({
			fireworks: { reasoningEffort: "high" },
		});
		expect(buildNormalChatModelRunProviderOptions(provider, "on")).toEqual({
			fireworks: { reasoningEffort: "high" },
		});
		expect(buildNormalChatModelRunProviderOptions(provider, "off")).toEqual({
			fireworks: { thinking: { type: "disabled" } },
		});
	});

	it("adds a stable OpenAI prompt-cache key for plain attempts based on prompt shape", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: {
					prompt_tokens: 11,
					completion_tokens: 7,
					total_tokens: 18,
				},
			}),
		);
		const provider = createModelProvider({
			id: "openai-provider",
			name: "openai",
			displayName: "OpenAI",
			baseUrl: "https://api.openai.com/v1",
			modelName: "gpt-4.1",
		});
		const commonParams = {
			modelId: "provider-openai" as ModelId,
			messages: [userTextMessage("Tell me the latest headline.")],
			system: "Use short, direct answers.",
			fetch,
		};

		await runPlainNormalChatModelRun({
			...commonParams,
			provider,
		});

		const firstBody = parseRequestBody(fetch);
		const firstKey = extractPromptCacheKeyFromRequestBody(firstBody);
		expect(typeof firstKey).toBe("string");
		expect(firstKey).toHaveLength(32);
		expect(firstKey).not.toContain("latest headline");
		expect(firstKey).not.toContain("Use short, direct answers.");

		fetch.mockClear();
		await runPlainNormalChatModelRun({
			...commonParams,
			provider,
			messages: [userTextMessage("What is the weather tomorrow?")],
			system: "Use short, direct answers.",
		});

		const secondBody = parseRequestBody(fetch);
		expect(extractPromptCacheKeyFromRequestBody(secondBody)).toBe(firstKey);
	});

	it("preserves a caller-supplied openai.promptCacheKey for plain attempts", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: {
					prompt_tokens: 11,
					completion_tokens: 7,
					total_tokens: 18,
				},
			}),
		);
		const provider = createModelProvider({
			id: "provider-openai",
			name: "openai",
			displayName: "OpenAI",
			baseUrl: "https://api.openai.com/v1",
			modelName: "gpt-4.1",
		});

		await runPlainNormalChatModelRun({
			provider,
			messages: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
			providerOptions: {
				openai: {
					promptCacheKey: "caller-key-123",
				},
			},
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(extractPromptCacheKeyFromRequestBody(body)).toBe("caller-key-123");
	});

	it("adds a Fireworks prompt-cache key using the Fireworks wire field", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: {
					prompt_tokens: 11,
					completion_tokens: 7,
					total_tokens: 18,
				},
			}),
		);

		await runPlainNormalChatModelRun({
			provider: createModelProvider({
				id: "fireworks-provider",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
			}),
			messages: [userTextMessage("Tell me the latest headline.")],
			system: "Use short, direct answers.",
			fetch,
		});

		const body = parseRequestBody(fetch);
		const promptCacheKey = extractPromptCacheKeyFromRequestBody(body);
		expect(typeof promptCacheKey).toBe("string");
		expect(promptCacheKey).toHaveLength(32);
		expect(promptCacheKey).not.toContain("latest headline");
		expect(promptCacheKey).not.toContain("Use short, direct answers.");
		expect(body).toHaveProperty("prompt_cache_key", promptCacheKey);
		expect(body).not.toHaveProperty("promptCacheKey");
	});

	it("preserves a caller-supplied Fireworks prompt-cache key", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: {
					prompt_tokens: 11,
					completion_tokens: 7,
					total_tokens: 18,
				},
			}),
		);

		await runPlainNormalChatModelRun({
			provider: createModelProvider({
				id: "fireworks-provider",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
			}),
			messages: [userTextMessage("Hi")],
			providerOptions: {
				fireworks: {
					promptCacheKey: "caller-fireworks-key",
				},
			},
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(extractPromptCacheKeyFromRequestBody(body)).toBe(
			"caller-fireworks-key",
		);
		expect(body).toHaveProperty("prompt_cache_key", "caller-fireworks-key");
		expect(body).not.toHaveProperty("promptCacheKey");
	});

	it("does not add a prompt-cache key for DeepSeek automatic context caching", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: {
					prompt_tokens: 11,
					completion_tokens: 7,
					total_tokens: 18,
				},
			}),
		);

		await runPlainNormalChatModelRun({
			provider: createModelProvider({
				id: "deepseek-provider",
				name: "deepseek",
				displayName: "DeepSeek",
				baseUrl: "https://api.deepseek.com/v1",
				modelName: "deepseek-chat",
			}),
			messages: [userTextMessage("Hi")],
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(extractPromptCacheKeyFromRequestBody(body)).toBeUndefined();
		expect(body).not.toHaveProperty("prompt_cache_key");
		expect(body).not.toHaveProperty("promptCacheKey");
	});

	it("suppresses reasoning options when capability evidence says reasoning controls are unsupported", () => {
		const provider = {
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			modelName: "accounts/fireworks/models/kimi-k2p6",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
			capabilities: createModelCapabilitySet({
				reasoningControls: {
					state: "not_detected",
					source: "probe",
					detail: "Provider rejected reasoning_effort",
				},
			}),
		};

		expect(buildNormalChatModelRunProviderOptions(provider, "on")).toBe(
			undefined,
		);
	});

	it("uses Qwen thinking request options instead of reasoning effort", () => {
		const provider = {
			id: "provider-1",
			name: "dashscope",
			displayName: "Qwen Cloud",
			baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
			modelName: "qwen3.6-plus",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
		};

		expect(buildNormalChatModelRunProviderOptions(provider, "on")).toEqual({
			dashscope: {
				enable_thinking: true,
				preserve_thinking: true,
			},
		});
		expect(buildNormalChatModelRunProviderOptions(provider, "off")).toEqual({
			dashscope: {
				enable_thinking: false,
			},
		});
	});
});

describe("Normal Chat Model Run OpenAI-compatible provider factory", () => {
	it("keeps the resolved adapter profile for request body transforms and runs caller transforms afterwards", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: null,
			}),
		);
		const provider = {
			name: "xiaomi_mimo",
			displayName: "Xiaomi MiMo",
			baseUrl: "https://api.xiaomimimo.example/v1/chat/completions",
			modelName: "mimo-v2.5-pro",
			apiKey: "plain-secret",
		};
		const openaiCompatibleProvider =
			createOpenAICompatibleProviderForNormalChatModelRun({
				provider,
				fetch,
				normalizeStreaming: false,
				transformRequestBody: (body) => ({
					...body,
					caller_transform_saw_max_completion_tokens:
						body.max_completion_tokens,
					caller_transform_saw_max_tokens: body.max_tokens,
				}),
			});

		Object.assign(provider, {
			name: "generic",
			displayName: "Generic",
			baseUrl: "https://generic.example/v1",
			modelName: "generic-chat-model",
		});

		await generateText({
			model: openaiCompatibleProvider("mimo-v2.5-pro"),
			prompt: "Hello",
			maxOutputTokens: 321,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledWith(
			"https://api.xiaomimimo.example/v1/chat/completions",
			expect.objectContaining({
				method: "POST",
			}),
		);
		const body = parseRequestBody(fetch);
		expect(body.max_completion_tokens).toBe(321);
		expect(body.caller_transform_saw_max_completion_tokens).toBe(321);
		expect(body).not.toHaveProperty("max_tokens");
		expect(body).not.toHaveProperty("caller_transform_saw_max_tokens");
	});

	it("passes OpenAI-compatible factory options through to the AI SDK provider", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([
				{
					content: "Streamed answer",
					finishReason: "stop",
					usage: {
						prompt_tokens: 11,
						completion_tokens: 3,
						total_tokens: 14,
					},
				},
			]),
		);
		const openaiCompatibleProvider =
			createOpenAICompatibleProviderForNormalChatModelRun({
				provider: {
					name: "customhost",
					displayName: "Custom Host",
					baseUrl: "https://openai-compatible.example/chat/completions",
					modelName: "custom-chat-model",
					apiKey: "plain-secret",
				},
				fetch,
				includeUsage: true,
				supportsStructuredOutputs: true,
				normalizeStreaming: false,
			});
		const model = openaiCompatibleProvider("custom-chat-model");

		expect(
			(model as { supportsStructuredOutputs?: boolean })
				.supportsStructuredOutputs,
		).toBe(true);

		for await (const _part of streamText({
			model,
			prompt: "Hello",
			maxRetries: 0,
		}).fullStream) {
			// Consume the stream so the AI SDK sends the request.
		}

		expect(fetch).toHaveBeenCalledWith(
			"https://openai-compatible.example/v1/chat/completions",
			expect.objectContaining({
				method: "POST",
				headers: expect.objectContaining({
					authorization: "Bearer plain-secret",
					"content-type": "application/json",
				}),
			}),
		);
		expect(parseRequestBody(fetch)).toMatchObject({
			model: "custom-chat-model",
			stream: true,
			stream_options: {
				include_usage: true,
			},
		});
	});
});

describe("Normal Chat Model Run usage mapping", () => {
	it("maps AI SDK usage into provider usage snapshots when any token count is present", () => {
		expect(
			mapNormalChatModelRunUsageToProviderSnapshot({
				inputTokens: 11,
				outputTokens: 7,
				totalTokens: 18,
			}),
		).toEqual({
			promptTokens: 11,
			completionTokens: 7,
			totalTokens: 18,
			source: "provider",
		});
	});

	it("returns null when AI SDK usage has no token counts", () => {
		expect(
			mapNormalChatModelRunUsageToProviderSnapshot({
				inputTokens: undefined,
				outputTokens: undefined,
				totalTokens: undefined,
			}),
		).toBeNull();
	});

	it("maps cached prompt tokens from usage input token details", () => {
		expect(
			mapUsage({
				inputTokens: 100,
				outputTokens: 20,
				totalTokens: 120,
				outputTokenDetails: {
					textTokens: 20,
					reasoningTokens: 0,
				},
				inputTokenDetails: {
					cacheReadTokens: 11,
					cacheWriteTokens: 3,
					noCacheTokens: 86,
				},
			}),
		).toEqual({
			inputTokens: 100,
			outputTokens: 20,
			totalTokens: 120,
			cachedInputTokens: 14,
			cacheHitTokens: 11,
			cacheMissTokens: 86,
		});
	});

	it("falls back to provider metadata cached prompt tokens when details are absent", () => {
		expect(
			mapUsage(
				{
					inputTokens: 50,
					outputTokens: 10,
					totalTokens: 60,
					inputTokenDetails: {
						noCacheTokens: undefined,
						cacheReadTokens: undefined,
						cacheWriteTokens: undefined,
					},
					outputTokenDetails: {
						textTokens: 10,
						reasoningTokens: 0,
					},
				},
				{
					openai: {
						cachedPromptTokens: 75,
					},
				},
			),
		).toEqual({
			inputTokens: 50,
			outputTokens: 10,
			totalTokens: 60,
			cachedInputTokens: 75,
			cacheHitTokens: 75,
		});
	});

	it("maps DeepSeek prompt cache hit and miss tokens from raw usage", () => {
		expect(
			mapUsage({
				inputTokens: 100,
				outputTokens: 20,
				totalTokens: 120,
				inputTokenDetails: {
					noCacheTokens: undefined,
					cacheReadTokens: undefined,
					cacheWriteTokens: undefined,
				},
				outputTokenDetails: {
					textTokens: 20,
					reasoningTokens: 0,
				},
				raw: {
					prompt_tokens: 100,
					completion_tokens: 20,
					total_tokens: 120,
					prompt_cache_hit_tokens: 9,
					prompt_cache_miss_tokens: 91,
				},
			}),
		).toEqual({
			inputTokens: 100,
			outputTokens: 20,
			totalTokens: 120,
			cachedInputTokens: 9,
			cacheHitTokens: 9,
			cacheMissTokens: 91,
		});
	});

	it("preserves zero DeepSeek cache hits when misses are reported", () => {
		expect(
			mapUsage({
				inputTokens: 100,
				outputTokens: 20,
				totalTokens: 120,
				inputTokenDetails: {
					noCacheTokens: undefined,
					cacheReadTokens: undefined,
					cacheWriteTokens: undefined,
				},
				outputTokenDetails: {
					textTokens: 20,
					reasoningTokens: 0,
				},
				raw: {
					prompt_tokens: 100,
					completion_tokens: 20,
					total_tokens: 120,
					prompt_cache_hit_tokens: 0,
					prompt_cache_miss_tokens: 100,
				},
			}),
		).toEqual({
			inputTokens: 100,
			outputTokens: 20,
			totalTokens: 120,
			cachedInputTokens: 0,
			cacheHitTokens: 0,
			cacheMissTokens: 100,
		});
	});

	// The provider snapshot is what recordMessageAnalytics reads before pricing.
	// mapUsage feeds it for BOTH streaming and non-streaming runs (both call
	// mapUsage), so a DeepSeek-shaped usage must surface hit/miss on the snapshot
	// with promptTokens = hit + miss (so regular input prices to ~0 downstream).
	it("surfaces DeepSeek cache hit/miss on the provider usage snapshot", () => {
		const snapshot = mapNormalChatModelRunUsageToProviderSnapshot(
			mapUsage({
				inputTokens: 1000,
				outputTokens: 500,
				totalTokens: 1500,
				inputTokenDetails: {
					noCacheTokens: undefined,
					cacheReadTokens: undefined,
					cacheWriteTokens: undefined,
				},
				outputTokenDetails: { textTokens: 500, reasoningTokens: 0 },
				raw: {
					prompt_tokens: 1000,
					completion_tokens: 500,
					total_tokens: 1500,
					prompt_cache_hit_tokens: 800,
					prompt_cache_miss_tokens: 200,
				},
			}),
		);
		expect(snapshot).toMatchObject({
			promptTokens: 1000,
			completionTokens: 500,
			cacheHitTokens: 800,
			cacheMissTokens: 200,
			source: "provider",
		});
		// prompt = hit + miss, so calculateCostUsdMicros charges 0 regular input.
		expect(
			(snapshot?.cacheHitTokens ?? 0) + (snapshot?.cacheMissTokens ?? 0),
		).toBe(snapshot?.promptTokens);
	});
});

describe("Plain Normal Chat Model Run", () => {
	it("rejects tool-required plain runs before the provider call when tools are unsupported", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>();

		await expect(
			runPlainNormalChatModelRun({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
					capabilities: createModelCapabilitySet({
						tools: {
							state: "not_detected",
							source: "probe",
							detail: "Provider rejected a tool probe",
						},
					}),
				},
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: "Create a report file" }],
					},
				],
				tools: {
					produce_file: createProduceFileTool(),
				},
				fetch,
			}),
		).rejects.toThrow(
			"Normal Chat Model Run provider does not support required tools",
		);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("maps generated text, usage, and model metadata from an OpenAI-compatible response", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: { role: "assistant", content: "Plain answer" },
				usage: {
					prompt_tokens: 11,
					completion_tokens: 7,
					total_tokens: 18,
				},
			}),
		);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				maxOutputTokens: 2048,
			},
			messages: [userTextMessage("Hello")],
			fetch,
		});

		expect(result).toMatchObject({
			text: "Plain answer",
			finishReason: "stop",
			usage: {
				inputTokens: 11,
				outputTokens: 7,
				totalTokens: 18,
			},
			model: {
				modelId: "provider-1",
				providerId: "provider-1",
				providerName: "fireworks",
				displayName: "Fireworks",
				requestedModelName: "accounts/fireworks/models/kimi-k2p6",
				responseModelName: "provider-returned-model",
			},
		});
		expect(fetch).toHaveBeenCalledWith(
			"https://api.fireworks.ai/inference/v1/chat/completions",
			expect.objectContaining({
				method: "POST",
				headers: expect.objectContaining({
					authorization: "Bearer plain-secret",
					"content-type": "application/json",
				}),
			}),
		);
	});

	it("serializes generic reasoning effort to the outbound OpenAI-compatible body", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: null,
			}),
		);
		const provider = {
			id: "provider-1",
			name: "customhost",
			displayName: "Custom Host",
			baseUrl: "https://openai-compatible.example/v1",
			modelName: "gpt-oss-120b",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
		};

		await runPlainNormalChatModelRun({
			provider,
			messages: [userTextMessage("Hello")],
			providerOptions: buildNormalChatModelRunProviderOptions(provider, "on"),
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.reasoning_effort).toBe("high");
		expect(body).not.toHaveProperty("reasoningEffort");
		expect(body).not.toHaveProperty("thinking");
	});

	it("serializes Kimi thinking and reasoning effort to the outbound body", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: null,
			}),
		);
		const provider = {
			id: "provider-1",
			name: "moonshot",
			displayName: "Kimi",
			baseUrl: "https://api.moonshot.ai/v1",
			modelName: "kimi-k2.6",
			apiKey: "plain-secret",
			reasoningEffort: "medium" as const,
			thinkingType: "enabled" as const,
		};

		await runPlainNormalChatModelRun({
			provider,
			messages: [userTextMessage("Hello")],
			providerOptions: buildNormalChatModelRunProviderOptions(provider, "on"),
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.reasoning_effort).toBe("medium");
		expect(body.thinking).toEqual({ type: "enabled", keep: "all" });
		expect(body).not.toHaveProperty("reasoningEffort");
	});

	it("serializes Qwen thinking options without reasoning effort", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: null,
			}),
		);
		const provider = {
			id: "provider-1",
			name: "dashscope",
			displayName: "Qwen Cloud",
			baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
			modelName: "qwen3.6-plus",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
		};

		await runPlainNormalChatModelRun({
			provider,
			messages: [userTextMessage("Hello")],
			providerOptions: buildNormalChatModelRunProviderOptions(provider, "on"),
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.enable_thinking).toBe(true);
		expect(body.preserve_thinking).toBe(true);
		expect(body).not.toHaveProperty("reasoning_effort");
		expect(body).not.toHaveProperty("reasoningEffort");
	});

	it("sends Qwen's default top_k sampling in the outbound request body instead of an unsupported call option", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: null,
			}),
		);
		const provider = {
			id: "provider-1",
			name: "dashscope",
			displayName: "Qwen Cloud",
			baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
			modelName: "qwen3.6-plus",
			apiKey: "plain-secret",
		};

		await runPlainNormalChatModelRun({
			provider,
			messages: [userTextMessage("Hello")],
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.top_k).toBe(20);
		// The AI SDK has no `topK` call-option mapping for the openai-compatible
		// provider (only temperature/topP reach the body); asserting it never
		// reaches the fetch call as a bare option is what keeps the "topK is not
		// supported" warning from firing.
		expect(body).not.toHaveProperty("topK");
	});

	it("does not send top_k for a family without a topK sampling default", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: "Plain answer",
				},
				usage: null,
			}),
		);
		const provider = createModelProvider({
			id: "deepseek-provider",
			name: "deepseek",
			displayName: "DeepSeek",
			baseUrl: "https://api.deepseek.com/v1",
			modelName: "deepseek-chat",
		});

		await runPlainNormalChatModelRun({
			provider,
			messages: [userTextMessage("Hi")],
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body).not.toHaveProperty("top_k");
	});

	it("does not retry plain chat calls by default", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						error: {
							message: "rate limited",
							type: "rate_limit_error",
						},
					}),
					{
						status: 429,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			runPlainNormalChatModelRun({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
				},
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: "Hello" }],
					},
				],
				fetch,
			}),
		).rejects.toBeInstanceOf(Error);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("retries a plain chat call on the configured timeout failover target", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue(null);
		mocks.listEnabledProviderModels.mockResolvedValue([]);
		const timeoutError = Object.assign(
			new Error("Provider request timed out"),
			{
				name: "TimeoutError",
			},
		);
		const fetch = vi
			.fn()
			.mockRejectedValueOnce(timeoutError)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model-2",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Fallback answer",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 12,
							completion_tokens: 4,
							total_tokens: 16,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "model1",
				name: "model1",
				displayName: "Model One",
				baseUrl: "https://model-one.example/v1",
				modelName: "model-one",
				apiKey: "model-one-secret",
			},
			modelId: "model1",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [userTextMessage("Hello")],
			fetch,
			maxRetries: 0,
		});

		expect(result.text).toBe("Fallback answer");
		expect(result.model).toMatchObject({
			providerId: "model2",
			displayName: "Model Two",
			requestedModelName: "model-two",
			responseModelName: "provider-returned-model-2",
		});
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[0]?.[0]).toBe(
			"https://model-one.example/v1/chat/completions",
		);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://model-two.example/v1/chat/completions",
		);
	});

	it("retries a plain chat call on a provider-model timeout failover target", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockImplementation(async (providerId) => {
			if (providerId !== "provider-1") return null;
			return {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1/chat/completions",
				apiKeyEncrypted: "encrypted-secret",
				apiKeyIv: "secret-iv",
				enabled: true,
			};
		});
		mocks.getProviderModel.mockImplementation(async (id: string) => {
			if (id === "model-a") {
				return createProviderModelRow({
					id: "model-a",
					name: "accounts/fireworks/models/kimi-k2p6",
					displayName: "Kimi K2",
				});
			}
			return null;
		});
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				id: "model-a",
				name: "accounts/fireworks/models/kimi-k2p6",
				displayName: "Kimi K2",
				maxTokens: null,
				reasoningEffort: null,
				thinkingType: null,
			},
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		const timeoutError = Object.assign(
			new Error("Provider request timed out"),
			{
				name: "TimeoutError",
			},
		);
		const fetch = vi
			.fn()
			.mockRejectedValueOnce(timeoutError)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					responseId: "chatcmpl-provider-fallback",
					message: {
						role: "assistant",
						content: "Provider fallback answer",
					},
					created: 1_717_171_718,
					usage: null,
				}),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "model1",
				name: "model1",
				displayName: "Model One",
				baseUrl: "https://model-one.example/v1",
				modelName: "model-one",
				apiKey: "model-one-secret",
			},
			modelId: "model1",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "provider:provider-1:model-a",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://unused.example/v1",
					apiKey: "unused",
					modelName: "unused",
					displayName: "Unused",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [userTextMessage("Hello")],
			fetch,
			maxRetries: 0,
		});

		expect(result.text).toBe("Provider fallback answer");
		expect(result.model).toMatchObject({
			modelId: "provider:provider-1:model-a",
			providerId: "provider-1",
			displayName: "Kimi K2",
			requestedModelName: "accounts/fireworks/models/kimi-k2p6",
			responseModelName: "provider-returned-model",
		});
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://api.fireworks.ai/inference/v1/chat/completions",
		);
		const fallbackBody = parseRequestBody(fetch, 1);
		expect(fallbackBody.model).toBe("accounts/fireworks/models/kimi-k2p6");
		expect(mocks.getProviderWithSecrets).toHaveBeenCalledWith("provider-1");
		expect(mocks.getProviderByName).not.toHaveBeenCalledWith(
			"provider:provider-1",
		);
	});

	it("does not retry a plain chat call for a permanent unavailable error", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1/chat/completions",
			apiKeyEncrypted: "encrypted-secret",
			apiKeyIv: "secret-iv",
			enabled: true,
		});
		mocks.getProviderModel.mockImplementation(async (id: string) => {
			if (id === "model-a") {
				return createProviderModelRow({
					id: "model-a",
					name: "accounts/fireworks/models/kimi-k2p6",
					displayName: "Kimi K2",
				});
			}
			return null;
		});
		const unavailableError = new Error("model unavailable");
		const fetch = vi.fn().mockRejectedValueOnce(unavailableError);

		await expect(
			runPlainNormalChatModelRun({
				provider: {
					id: "model1",
					name: "model1",
					displayName: "Model One",
					baseUrl: "https://model-one.example/v1",
					modelName: "model-one",
					apiKey: "model-one-secret",
				},
				modelId: "model1",
				runtimeConfig: {
					requestTimeoutMs: 30_000,
					modelTimeoutFailoverEnabled: true,
					modelTimeoutFailoverTargetModel: "provider:provider-1:model-a",
					modelTimeoutFailoverTimeoutMs: 1_000,
					model2Enabled: true,
					model1: {
						baseUrl: "https://model-one.example/v1",
						apiKey: "model-one-secret",
						modelName: "model-one",
						displayName: "Model One",
						systemPrompt: "",
						maxTokens: null,
						reasoningEffort: null,
						thinkingType: null,
					},
					model2: {
						baseUrl: "https://unused.example/v1",
						apiKey: "unused",
						modelName: "unused",
						displayName: "Unused",
						systemPrompt: "",
						maxTokens: null,
						reasoningEffort: null,
						thinkingType: null,
					},
				} as never,
				messages: [userTextMessage("Hello")],
				fetch,
				maxRetries: 0,
			}),
		).rejects.toThrow("model unavailable");

		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("uses the selected adapter profile to classify structured provider errors for plain fallback", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue(null);
		mocks.listEnabledProviderModels.mockResolvedValue([]);
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "provider family capacity guard tripped",
							type: "overloaded_error",
						},
					}),
					{
						status: 418,
						statusText: "Provider Family Error",
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					responseId: "chatcmpl-adapter-classified-fallback",
					model: "provider-returned-model-2",
					message: {
						role: "assistant",
						content: "Adapter-classified fallback answer",
					},
					created: 1_717_171_721,
					usage: null,
				}),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "model1",
				name: "dashscope",
				displayName: "Qwen Cloud",
				baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
				modelName: "qwen3.6-plus",
				apiKey: "model-one-secret",
			},
			modelId: "model1",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [userTextMessage("Hello")],
			fetch,
			maxRetries: 0,
		});

		expect(result.text).toBe("Adapter-classified fallback answer");
		expect(result.model).toMatchObject({
			providerId: "model2",
			displayName: "Model Two",
			requestedModelName: "model-two",
			responseModelName: "provider-returned-model-2",
		});
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[0]?.[0]).toBe(
			"https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
		);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://model-two.example/v1/chat/completions",
		);
	});

	it("uses the source provider model fallback once and does not chain to the global target", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockImplementation(async (providerId) => {
			if (providerId !== "provider-1") return null;
			return {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1/chat/completions",
				apiKeyEncrypted: "encrypted-secret",
				apiKeyIv: "secret-iv",
				enabled: true,
			};
		});
		mocks.getProviderModel.mockImplementation(async (id: string) => {
			if (id === "source-model") {
				return createProviderModelRow({
					id: "source-model",
					name: "source-model",
					displayName: "Source Model",
					fallbackProviderModelId: "fallback-model",
				});
			}
			if (id === "fallback-model") {
				return createProviderModelRow({
					id: "fallback-model",
					name: "fallback-model",
					displayName: "Fallback Model",
				});
			}
			return null;
		});
		mocks.listEnabledProviderModels.mockResolvedValue([
			{
				id: "source-model",
				name: "accounts/fireworks/models/source-model",
				displayName: "Source Model",
				maxTokens: 4096,
				reasoningEffort: null,
				thinkingType: null,
			},
			{
				id: "fallback-model",
				name: "accounts/fireworks/models/fallback-model",
				displayName: "Fallback Model",
				maxTokens: 4096,
				reasoningEffort: null,
				thinkingType: null,
			},
			{
				id: "global-model",
				name: "accounts/fireworks/models/global-model",
				displayName: "Global Model",
				maxTokens: 4096,
				reasoningEffort: null,
				thinkingType: null,
			},
		]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
		const rateLimitError = Object.assign(new Error("Too many requests"), {
			statusCode: 429,
		});
		const fetch = vi
			.fn()
			.mockRejectedValueOnce(rateLimitError)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					responseId: "chatcmpl-provider-fallback",
					message: {
						role: "assistant",
						content: "Fallback answer",
					},
					created: 1_717_171_719,
					usage: null,
				}),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				modelId: "provider:provider-1:source-model",
				name: "fireworks",
				displayName: "Source Model",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/source-model",
				apiKey: "model-secret",
			},
			modelId: "provider:provider-1:source-model",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "provider:provider-1:global-model",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [userTextMessage("Hello")],
			fetch,
			maxRetries: 0,
		});

		expect(result.text).toBe("Fallback answer");
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[0]?.[0]).toBe(
			"https://api.fireworks.ai/inference/v1/chat/completions",
		);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://api.fireworks.ai/inference/v1/chat/completions",
		);
		expect(parseRequestBody(fetch, 1).model).toBe(
			"accounts/fireworks/models/fallback-model",
		);
		expect(result.model).toMatchObject({
			modelId: "provider:provider-1:fallback-model",
			providerId: "provider-1",
			displayName: "Fallback Model",
			requestedModelName: "accounts/fireworks/models/fallback-model",
			responseModelName: "provider-returned-model",
		});
	});

	it("uses a compatible cross-provider provider-model fallback once", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockImplementation(async (providerId) => {
			if (providerId === "provider-1") {
				return {
					id: "provider-1",
					name: "source-provider",
					displayName: "Source Provider",
					baseUrl: "https://source.example/v1/chat/completions",
					apiKeyEncrypted: "encrypted-source",
					apiKeyIv: "source-iv",
					enabled: true,
				};
			}
			if (providerId === "provider-2") {
				return {
					id: "provider-2",
					name: "fallback-provider",
					displayName: "Fallback Provider",
					baseUrl: "https://fallback.example/v1/chat/completions",
					apiKeyEncrypted: "encrypted-fallback",
					apiKeyIv: "fallback-iv",
					enabled: true,
				};
			}
			return null;
		});
		mocks.getProviderModel.mockImplementation(async (id: string) => {
			if (id === "source-model") {
				return createProviderModelRow({
					id: "source-model",
					providerId: "provider-1",
					name: "source-model",
					displayName: "Source Model",
					fallbackProviderModelId: "fallback-model",
					capabilitiesJson: JSON.stringify({
						chat: true,
						streaming: true,
						tools: true,
						structuredOutput: true,
						reasoningControls: false,
						usageReporting: false,
						fileMessageParts: false,
						imageMessageParts: false,
						modelsEndpoint: false,
					}),
				});
			}
			if (id === "fallback-model") {
				return createProviderModelRow({
					id: "fallback-model",
					providerId: "provider-2",
					name: "fallback-model",
					displayName: "Fallback Model",
					capabilitiesJson: JSON.stringify({
						chat: true,
						streaming: true,
						tools: true,
						structuredOutput: true,
						reasoningControls: false,
						usageReporting: false,
						fileMessageParts: false,
						imageMessageParts: false,
						modelsEndpoint: false,
					}),
				});
			}
			return null;
		});
		mocks.listEnabledProviderModels.mockImplementation(
			async (providerId: string) => {
				if (providerId === "provider-1") {
					return [
						{
							id: "source-model",
							name: "source-model",
							displayName: "Source Model",
							maxTokens: 4096,
							reasoningEffort: null,
							thinkingType: null,
						},
					];
				}
				if (providerId === "provider-2") {
					return [
						{
							id: "fallback-model",
							name: "fallback-model",
							displayName: "Fallback Model",
							maxTokens: 4096,
							reasoningEffort: null,
							thinkingType: null,
						},
					];
				}
				return [];
			},
		);
		mocks.decryptApiKey.mockImplementation((encrypted: string) => {
			if (encrypted === "encrypted-source") return "source-secret";
			if (encrypted === "encrypted-fallback") return "fallback-secret";
			return "plain-secret";
		});
		const rateLimitError = Object.assign(new Error("Too many requests"), {
			statusCode: 429,
		});
		const fetch = vi
			.fn()
			.mockRejectedValueOnce(rateLimitError)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					responseId: "chatcmpl-provider-fallback",
					message: {
						role: "assistant",
						content: "Cross-provider fallback answer",
					},
					created: 1_717_171_720,
					usage: null,
				}),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				modelId: "provider:provider-1:source-model",
				name: "source-provider",
				displayName: "Source Model",
				baseUrl: "https://source.example/v1",
				modelName: "source-model",
				apiKey: "source-secret",
			},
			modelId: "provider:provider-1:source-model",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [userTextMessage("Hello")],
			fetch,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(parseRequestBody(fetch, 1).model).toBe("fallback-model");
		expect(result.model).toMatchObject({
			modelId: "provider:provider-2:fallback-model",
			providerId: "provider-2",
			displayName: "Fallback Model",
			requestedModelName: "fallback-model",
			responseModelName: "provider-returned-model",
		});
	});

	it("retries a plain chat call once without tools when the provider rejects tools", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "tools are not supported by this model",
							type: "invalid_request_error",
						},
					}),
					{
						status: 400,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Plain fallback answer",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 12,
							completion_tokens: 4,
							total_tokens: 16,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(),
			},
			fetch,
		});

		expect(result.text).toBe("Plain fallback answer");
		expect(fetch).toHaveBeenCalledTimes(2);

		const firstBody = parseRequestBody(fetch);
		expect(firstBody.tools).toEqual([
			expect.objectContaining({
				type: "function",
				function: expect.objectContaining({ name: "produce_file" }),
			}),
		]);

		const fallbackBody = parseRequestBody(fetch, 1);
		expect(fallbackBody).not.toHaveProperty("tools");
	});

	it("sends named tool choice for required plain tool runs", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Queued the report.",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a PDF report" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(),
			},
			toolChoice: { type: "tool", toolName: "produce_file" },
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.tool_choice).toEqual({
			type: "function",
			function: { name: "produce_file" },
		});
	});

	it("disables Qwen thinking when preserving a forced named tool choice", async () => {
		const qwenProvider = {
			id: "provider-1",
			name: "dashscope",
			displayName: "Qwen Cloud",
			baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
			modelName: "qwen3.6-plus",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
		};
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Queued the report.",
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await runPlainNormalChatModelRun({
			provider: qwenProvider,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a PDF report" }],
				},
			],
			providerOptions: buildNormalChatModelRunProviderOptions(
				qwenProvider,
				"on",
			),
			tools: {
				produce_file: createProduceFileTool(),
			},
			toolChoice: { type: "tool", toolName: "produce_file" },
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.tool_choice).toEqual({
			type: "function",
			function: { name: "produce_file" },
		});
		expect(body.enable_thinking).toBe(false);
		expect(body).not.toHaveProperty("preserve_thinking");
		expect(body).not.toHaveProperty("reasoning_effort");
	});

	it("adapts DeepSeek thinking tool requests before sending them to the provider", async () => {
		const deepSeekProvider = {
			id: "provider-1",
			name: "deepseek",
			displayName: "DeepSeek",
			baseUrl: "https://api.deepseek.com/v1",
			modelName: "deepseek-v4-pro",
			apiKey: "plain-secret",
			reasoningEffort: "high" as const,
			thinkingType: "enabled" as const,
		};
		const toolExecute = vi.fn(async () => ({
			jobId: "job-1",
			title: "Quarterly report",
		}));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: null,
									reasoning_content: "I should create the requested file.",
									tool_calls: [
										{
											id: "call-1",
											type: "function",
											function: {
												name: "produce_file",
												arguments: JSON.stringify({
													title: "Quarterly report",
												}),
											},
										},
									],
								},
								finish_reason: "tool_calls",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Queued the report.",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 12,
							completion_tokens: 4,
							total_tokens: 16,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		await runPlainNormalChatModelRun({
			provider: deepSeekProvider,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a PDF report" }],
				},
			],
			providerOptions: buildNormalChatModelRunProviderOptions(
				deepSeekProvider,
				"on",
			),
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			toolChoice: { type: "tool", toolName: "produce_file" },
			fetch,
		});

		const firstBody = parseRequestBody(fetch);
		expect(firstBody.thinking).toEqual({ type: "enabled" });
		expect(firstBody.reasoning_effort).toBe("high");
		expect(firstBody.tool_choice).toEqual({
			type: "function",
			function: { name: "produce_file" },
		});

		const secondBody = parseRequestBody(fetch, 1);
		expect(secondBody.messages).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					role: "assistant",
					content: "",
					reasoning_content: "I should create the requested file.",
					tool_calls: [
						expect.objectContaining({
							id: "call-1",
							type: "function",
							function: expect.objectContaining({
								name: "produce_file",
							}),
						}),
					],
				}),
			]),
		);
	});

	it("forces firstStepToolChoice on the first step only, leaving later steps automatic", async () => {
		const researchExecute = vi.fn(async () => ({ answerBrief: "Brief" }));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: null,
									tool_calls: [
										{
											id: "call-1",
											type: "function",
											function: {
												name: "research_web",
												arguments: JSON.stringify({ query: "today" }),
											},
										},
									],
								},
								finish_reason: "tool_calls",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Here is what changed today.",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 12,
							completion_tokens: 4,
							total_tokens: 16,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "What changed today?" }],
				},
			],
			tools: {
				research_web: createResearchWebTool(researchExecute),
			},
			// No top-level `toolChoice` — only the FIRST step is forced.
			firstStepToolChoice: { type: "tool", toolName: "research_web" },
			fetch,
		});

		expect(fetch).toHaveBeenCalledTimes(2);

		const firstBody = parseRequestBody(fetch, 0);
		expect(firstBody.tool_choice).toEqual({
			type: "function",
			function: { name: "research_web" },
		});

		const secondBody = parseRequestBody(fetch, 1);
		expect(secondBody.tool_choice).not.toEqual({
			type: "function",
			function: { name: "research_web" },
		});
		expect(researchExecute).toHaveBeenCalledTimes(1);
	});

	it("does not retry required tool-choice runs without tools", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						error: {
							message: "tool_choice is not supported by this model",
							type: "invalid_request_error",
						},
					}),
					{
						status: 400,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			runPlainNormalChatModelRun({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
				},
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: "Create a PDF report" }],
					},
				],
				tools: {
					produce_file: createProduceFileTool(),
				},
				toolChoice: { type: "tool", toolName: "produce_file" },
				fetch,
			}),
		).rejects.toBeInstanceOf(Error);

		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("does not drop tools as a fallback when capability evidence says tools are supported", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						error: {
							message: "tools are not supported by this model",
							type: "invalid_request_error",
						},
					}),
					{
						status: 400,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			runPlainNormalChatModelRun({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
					capabilities: createModelCapabilitySet({
						tools: {
							state: "detected",
							source: "probe",
						},
					}),
				},
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: "Hello" }],
					},
				],
				tools: {
					produce_file: createProduceFileTool(),
				},
				fetch,
			}),
		).rejects.toBeInstanceOf(Error);

		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it.each([
		{
			name: "generic 400",
			status: 400,
			message: "max_tokens must be greater than zero",
		},
		{
			name: "rate limit",
			status: 429,
			message: "tools are not supported during provider overload",
		},
		{
			name: "server error",
			status: 500,
			message: "tools are not supported during provider failure",
		},
	])("does not retry without tools for $name errors", async (errorCase) => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						error: {
							message: errorCase.message,
							type: "invalid_request_error",
						},
					}),
					{
						status: errorCase.status,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			runPlainNormalChatModelRun({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
				},
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: "Hello" }],
					},
				],
				tools: {
					produce_file: createProduceFileTool(),
				},
				fetch,
			}),
		).rejects.toBeInstanceOf(Error);

		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("uses call-specific max output tokens for a plain chat run", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Plain answer",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				maxOutputTokens: 2048,
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			maxOutputTokens: 777,
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.max_completion_tokens).toBe(777);
		expect(body).not.toHaveProperty("max_tokens");
	});

	it("executes provided tools and continues the plain chat run across model steps", async () => {
		const toolExecute = vi.fn(async ({ title }: { title: string }) => ({
			jobId: "job-1",
			title,
		}));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: null,
									tool_calls: [
										{
											id: "call-1",
											type: "function",
											function: {
												name: "produce_file",
												arguments: JSON.stringify({
													title: "Quarterly report",
												}),
											},
										},
									],
								},
								finish_reason: "tool_calls",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Queued the report.",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 13,
							completion_tokens: 5,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				capabilities: createModelCapabilitySet({
					tools: {
						state: "detected",
						source: "probe",
					},
				}),
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a report file" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			fetch,
		});

		expect(result.text).toBe("Queued the report.");
		expect(toolExecute).toHaveBeenCalledWith(
			{ title: "Quarterly report" },
			expect.objectContaining({ toolCallId: "call-1" }),
		);
		expect(fetch).toHaveBeenCalledTimes(2);

		const firstBody = parseRequestBody(fetch);
		expect(firstBody.tools).toEqual([
			expect.objectContaining({
				type: "function",
				function: expect.objectContaining({ name: "produce_file" }),
			}),
		]);

		const secondBody = parseRequestBody(fetch, 1);
		expect(secondBody.messages).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					role: "tool",
					tool_call_id: "call-1",
				}),
			]),
		);
	});

	it("shrinks a real tool result to its digest before the next step", async () => {
		// The guard is composed into the run's prepareStep, so it must see the
		// tool result the SDK really appends (a `{type: "json"}` ToolResultPart)
		// and hand the provider a smaller message list on the next request.
		const hugeResults = Array.from({ length: 2_000 }, (_, index) => ({
			name: `file-${index}.txt`,
			path: `/Documents/file-${index}.txt`,
			size: index,
		}));
		const toolExecute = vi.fn(async () => ({
			success: true,
			name: "files",
			action: "list",
			message: "Listed 2,000 files.",
			results: hugeResults,
		}));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: null,
									tool_calls: [
										{
											id: "call-1",
											type: "function",
											function: {
												name: "produce_file",
												arguments: JSON.stringify({
													title: "Quarterly report",
												}),
											},
										},
									],
								},
								finish_reason: "tool_calls",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "Queued the report.",
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 13,
							completion_tokens: 5,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const result = await runPlainNormalChatModelRun({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				maxOutputTokens: 2048,
				maxModelContext: 16_384,
				capabilities: createModelCapabilitySet({
					tools: {
						state: "detected",
						source: "probe",
					},
				}),
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a report file" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			maxOutputTokens: 512,
			fetch,
		});

		expect(result.text).toBe("Queued the report.");
		expect(fetch).toHaveBeenCalledTimes(2);

		const secondMessages = JSON.stringify(parseRequestBody(fetch, 1).messages);
		// The digest is what the model sees, with the truncation notice.
		expect(secondMessages).toContain("Listed 2,000 files.");
		expect(secondMessages).toContain("[truncated to fit the context window]");
		// The whole result is not carried, and the person's request survives.
		expect(secondMessages).not.toContain("file-1999.txt");
		expect(secondMessages).toContain("Create a report file");
		expect(secondMessages.length).toBeLessThan(50_000);
	});

	it("the plain run returns the last step's text, and an empty string when that step has none", async () => {
		const provider = {
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			baseUrl: "https://api.fireworks.ai/inference/v1",
			modelName: "accounts/fireworks/models/kimi-k2p6",
			apiKey: "plain-secret",
		};
		const messages = [userTextMessage("What do the costs come to?")];
		const tools = {
			research_web: createResearchWebTool(async () => ({
				answerBrief: "Brief",
			})),
		};
		const lookItUp = {
			id: "call-1",
			type: "function",
			function: {
				name: "research_web",
				arguments: JSON.stringify({ query: "costs" }),
			},
		};

		// A preamble and a tool call, then a last step with text: the run's text is
		// that last step's text, not the words before the call.
		const answered = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					message: {
						role: "assistant",
						content: "I'll look that up.",
						tool_calls: [lookItUp],
					},
					finishReason: "tool_calls",
				}),
			)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					message: { role: "assistant", content: "The answer." },
				}),
			);
		const withAnswer = await runPlainNormalChatModelRun({
			provider,
			messages,
			tools,
			fetch: answered,
			maxRetries: 0,
		});
		expect(withAnswer.text).toBe("The answer.");
		expect(answered).toHaveBeenCalledTimes(2);

		// A last step with no text gives an empty string, and nothing stands in for
		// the answer. A `done` call's summary used to; the tool is gone, so a model
		// that still calls it from habit gets the SDK's error and its summary is
		// not the reply.
		const unanswered = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					message: {
						role: "assistant",
						content: "I'll look that up.",
						tool_calls: [lookItUp],
					},
					finishReason: "tool_calls",
				}),
			)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					message: {
						role: "assistant",
						content: null,
						tool_calls: [
							{
								id: "call-habit",
								type: "function",
								function: {
									name: "done",
									arguments: JSON.stringify({ summary: "Looked it up." }),
								},
							},
						],
					},
					finishReason: "tool_calls",
				}),
			)
			.mockResolvedValueOnce(
				createMockChatCompletionResponse({
					message: { role: "assistant", content: null },
				}),
			);
		const withoutAnswer = await runPlainNormalChatModelRun({
			provider,
			messages,
			tools,
			fetch: unanswered,
			maxRetries: 0,
		});
		expect(withoutAnswer.text).toBe("");
		expect(unanswered).toHaveBeenCalledTimes(3);
	});
});

describe("Streaming Normal Chat Model Run", () => {
	it("rejects streaming runs before the provider call when streaming is unsupported", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>();

		expect(() =>
			runStreamingNormalChatModelRun({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
					capabilities: createModelCapabilitySet({
						streaming: {
							state: "not_detected",
							source: "probe",
							detail: "Provider rejected a streaming probe",
						},
					}),
				},
				messages: [
					{
						role: "user",
						content: [{ type: "text", text: "Hello" }],
					},
				],
				fetch,
			}),
		).toThrow(
			"Normal Chat Model Run provider does not support required streaming",
		);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("emits neutral text, usage, and finish events from an OpenAI-compatible stream", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([
				{ content: "Plain " },
				{ content: "stream" },
				{
					finishReason: "stop",
					usage: {
						prompt_tokens: 5,
						completion_tokens: 2,
						total_tokens: 7,
					},
				},
			]),
		);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				maxOutputTokens: 2048,
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
		});

		const expected = [
			{ type: "text_delta", text: "Plain " },
			{ type: "text_delta", text: "stream" },
			{
				type: "usage",
				usage: {
					inputTokens: 5,
					outputTokens: 2,
					totalTokens: 7,
				},
			},
			{
				type: "finish",
				finishReason: "stop",
				rawFinishReason: "stop",
				model: {
					modelId: "provider-1",
					providerId: "provider-1",
					providerName: "fireworks",
					displayName: "Fireworks",
					requestedModelName: "accounts/fireworks/models/kimi-k2p6",
					responseModelName: "stream-model",
				},
			},
		];
		expect(events).toHaveLength(expected.length);
		expect(events).toMatchObject(expected);
		expect(fetch).toHaveBeenCalledWith(
			"https://api.fireworks.ai/inference/v1/chat/completions",
			expect.objectContaining({
				method: "POST",
				headers: expect.objectContaining({
					authorization: "Bearer plain-secret",
					"content-type": "application/json",
				}),
			}),
		);
	});

	it("emits neutral reasoning delta events when the provider streams reasoning", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([
				{ reasoningContent: "Thinking" },
				{ content: "Answer" },
				{
					finishReason: "stop",
					usage: {
						prompt_tokens: 5,
						completion_tokens: 2,
						total_tokens: 7,
					},
				},
			]),
		);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
		});

		expect(events).toContainEqual({
			type: "reasoning_delta",
			text: "Thinking",
		});
		expect(events).toContainEqual({ type: "text_delta", text: "Answer" });
	});

	it("replays a provider fixture into neutral text, reasoning, usage, and finish events", async () => {
		const fixture = providerStreamFixtures.qwen3ReasoningUsage;
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createFixtureEventStreamResponse(fixture, {
				chunkBoundaries: [4, 13, 89],
			}),
		);

		const events = await collectStreamingEvents({
			provider: createProviderFromFixture(fixture),
			messages: [userTextMessage("Hello")],
			fetch,
		});

		const expected = [
			{
				type: "reasoning_delta",
				text: "Use preserved thinking. ",
			},
			{ type: "text_delta", text: "Qwen answer." },
			{
				type: "usage",
				usage: {
					inputTokens: 19,
					outputTokens: 6,
					totalTokens: 25,
				},
			},
			{
				type: "finish",
				finishReason: "stop",
				rawFinishReason: "stop",
				model: {
					modelId: "dashscope-provider",
					providerId: "dashscope-provider",
					providerName: "dashscope",
					displayName: "Qwen Cloud",
					requestedModelName: "qwen3.6-plus",
					responseModelName: "qwen3.6-plus",
				},
			},
		];

		expect(events).toHaveLength(expected.length);
		expect(events).toMatchObject(expected);
	});

	it("sends Qwen's default top_k sampling in the outbound streaming request body", async () => {
		const fixture = providerStreamFixtures.qwen3ReasoningUsage;
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createFixtureEventStreamResponse(fixture),
		);

		await collectStreamingEvents({
			provider: createProviderFromFixture(fixture),
			messages: [userTextMessage("Hello")],
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.top_k).toBe(20);
		expect(body).not.toHaveProperty("topK");
	});

	it.each([
		{
			name: "DeepSeek V4 reasoning text",
			fixture: providerStreamFixtures.deepseekV4ReasoningText,
			expectedEvents: [
				{
					type: "reasoning_delta",
					text: "Inspect provider evidence. ",
				},
				{
					type: "text_delta",
					text: "DeepSeek answer.",
				},
			],
		},
		{
			name: "Xiaomi MiMo argument-first tool call",
			fixture: providerStreamFixtures.xiaomiMiMoArgumentsBeforeName,
			maxToolSteps: 1,
			tools: () => ({
				produce_file: createProduceFileTool(({ title }) => ({
					jobId: "job-xiaomi-mimo",
					title,
				})),
			}),
			expectedEvents: [
				{
					type: "reasoning_delta",
					text: "Need a file-producing tool. ",
				},
				{
					type: "tool_call",
					callId: "call_compat_0",
					toolName: "produce_file",
					input: { title: "MiMo report" },
				},
				{
					type: "tool_result",
					callId: "call_compat_0",
					toolName: "produce_file",
					output: {
						jobId: "job-xiaomi-mimo",
						title: "MiMo report",
					},
				},
			],
		},
		{
			name: "Kimi K2 split tool arguments",
			fixture: providerStreamFixtures.kimiK2SplitArguments,
			maxToolSteps: 1,
			tools: () => ({
				produce_file: createProduceFileTool(({ title }) => ({
					jobId: "job-kimi-k2",
					title,
				})),
			}),
			expectedEvents: [
				{
					type: "text_delta",
					text: "Preparing Kimi tool call. ",
				},
				{
					type: "tool_call",
					callId: "call-kimi-1",
					toolName: "produce_file",
					input: { title: "Kimi deck" },
				},
				{
					type: "tool_result",
					callId: "call-kimi-1",
					toolName: "produce_file",
					output: {
						jobId: "job-kimi-k2",
						title: "Kimi deck",
					},
				},
			],
		},
		{
			name: "GLM 5 parameterless tool call",
			fixture: providerStreamFixtures.glm5ParameterlessTool,
			maxToolSteps: 1,
			tools: () => ({
				memory_context: createMemoryContextTool(() => ({
					memories: [],
				})),
			}),
			expectedEvents: [
				{
					type: "tool_call",
					callId: "call_compat_0",
					toolName: "memory_context",
					input: {},
				},
				{
					type: "tool_result",
					callId: "call_compat_0",
					toolName: "memory_context",
					output: {
						memories: [],
					},
				},
			],
		},
		{
			name: "Qwen 3 reasoning usage",
			fixture: providerStreamFixtures.qwen3ReasoningUsage,
			expectedEvents: [
				{
					type: "reasoning_delta",
					text: "Use preserved thinking. ",
				},
				{
					type: "text_delta",
					text: "Qwen answer.",
				},
			],
		},
	])(
		"maps the $name fixture to public neutral stream events after adapter shaping",
		async ({ fixture, tools, maxToolSteps, expectedEvents }) => {
			const requestedModelName = `${fixture.model}-requested`;
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				createFixtureEventStreamResponse(fixture, {
					chunkBoundaries: [3, 17, 51],
				}),
			);

			const events = await collectStreamingEvents({
				provider: createProviderFromFixture(fixture, { requestedModelName }),
				messages: [userTextMessage("Exercise provider fixture")],
				...(tools ? { tools: tools() } : {}),
				...(maxToolSteps ? { maxToolSteps } : {}),
				fetch,
				maxRetries: 0,
			});
			const expected = [
				...expectedEvents,
				expectedUsageEvent(fixture),
				expectedFixtureFinishEvent(fixture, requestedModelName),
			];

			expect(events).toHaveLength(expected.length);
			expect(events).toMatchObject(expected);
			expect(events.map((event) => event.type)).toEqual(
				expected.map((event) => event.type),
			);
			expect(fetch).toHaveBeenCalledTimes(1);
		},
	);

	it("maps fixture tool execution failures to neutral tool_error events after adapter shaping", async () => {
		const fixture = providerStreamFixtures.glm5ParameterlessTool;
		const requestedModelName = `${fixture.model}-requested`;
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createFixtureEventStreamResponse(fixture, {
				chunkBoundaries: [3, 17, 51],
			}),
		);

		const events = await collectStreamingEvents({
			provider: createProviderFromFixture(fixture, { requestedModelName }),
			messages: [userTextMessage("Exercise provider fixture")],
			tools: {
				memory_context: createMemoryContextTool(() => {
					throw new Error("memory unavailable");
				}),
			},
			maxToolSteps: 1,
			fetch,
			maxRetries: 0,
		});

		expect(events).toMatchObject([
			{
				type: "tool_call",
				callId: "call_compat_0",
				toolName: "memory_context",
				input: {},
			},
			{
				type: "tool_error",
				callId: "call_compat_0",
				toolName: "memory_context",
				error: "memory unavailable",
			},
			expectedUsageEvent(fixture),
			expectedFixtureFinishEvent(fixture, requestedModelName),
		]);
	});

	it("replays a fixture tool call and passes the normalized call id to local tool execution", async () => {
		const toolFixture = providerStreamFixtures.xiaomiMiMoArgumentsBeforeName;
		const finalFixture = providerStreamFixtures.xiaomiMiMoFinalText;
		const toolExecute = vi.fn(
			async (
				{ title }: { title: string },
				context?: { toolCallId?: string },
			) => ({
				jobId: "job-mimo",
				title,
				toolCallId: context?.toolCallId,
			}),
		);
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
				createFixtureEventStreamResponse(toolFixture, {
					chunkBoundaries: [3, 17, 51],
				}),
			)
			.mockResolvedValueOnce(
				createFixtureEventStreamResponse(finalFixture, {
					chunkBoundaries: [5, 23, 71],
				}),
			);

		const events = await collectStreamingEvents({
			provider: createProviderFromFixture(toolFixture),
			messages: [userTextMessage("Create a report file")],
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			fetch,
		});

		expect(events).toContainEqual({
			type: "reasoning_delta",
			text: "Need a file-producing tool. ",
		});
		expect(events).toContainEqual({
			type: "tool_call",
			callId: "call_compat_0",
			toolName: "produce_file",
			input: { title: "MiMo report" },
		});
		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call_compat_0",
			toolName: "produce_file",
			output: {
				jobId: "job-mimo",
				title: "MiMo report",
				toolCallId: "call_compat_0",
			},
		});
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Queued the MiMo report.",
		});
		expect(toolExecute).toHaveBeenCalledWith(
			{ title: "MiMo report" },
			expect.objectContaining({ toolCallId: "call_compat_0" }),
		);
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("does not request streaming usage when usage reporting is unsupported", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([{ content: "Answer" }, { finishReason: "stop" }]),
		);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				capabilities: createModelCapabilitySet({
					usageReporting: {
						state: "not_detected",
						source: "probe",
						detail: "Provider rejected stream_options.include_usage",
					},
				}),
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
		});

		expect(events).toContainEqual({ type: "text_delta", text: "Answer" });
		const body = parseRequestBody(fetch);
		expect(body.stream_options).toBeUndefined();
	});

	it("does not retry streaming chat calls by default", async () => {
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						error: {
							message: "rate limited",
							type: "rate_limit_error",
						},
					}),
					{
						status: 429,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
		});

		expect(fetch).toHaveBeenCalledTimes(1);
		expect(consoleError).not.toHaveBeenCalled();
		expect(events).toEqual([
			{ type: "error", error: expect.stringContaining("rate limited") },
		]);
		consoleError.mockRestore();
	});

	it("does not use provider-wide rate-limit fallback in Normal Chat", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			enabled: true,
			rateLimitFallbackEnabled: true,
			rateLimitFallbackBaseUrl: "https://fallback.fireworks.example/v1",
			rateLimitFallbackModelName: "fallback-model",
			rateLimitFallbackApiKeyEncrypted: "encrypted-fallback",
			rateLimitFallbackApiKeyIv: "fallback-iv",
			rateLimitFallbackTimeoutMs: 12_000,
		});
		mocks.decryptApiKey.mockReturnValue("fallback-secret");
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "rate limited",
							type: "rate_limit_error",
						},
					}),
					{
						status: 429,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				createStreamResponse([
					{ model: "fallback-returned-model", content: "Fallback " },
					{ model: "fallback-returned-model", content: "stream" },
					{
						model: "fallback-returned-model",
						finishReason: "stop",
						usage: {
							prompt_tokens: 5,
							completion_tokens: 2,
							total_tokens: 7,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledTimes(1);
		expect(events).toEqual([
			{ type: "error", error: expect.stringContaining("rate limited") },
		]);
	});

	it("switches a streaming chat call to the configured timeout failover model", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue(null);
		const timeoutError = Object.assign(new Error("provider timed out"), {
			name: "TimeoutError",
		});
		const fetch = vi
			.fn()
			.mockRejectedValueOnce(timeoutError)
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "provider-returned-model-2",
						content: "Model 2 answer",
					},
					{
						model: "provider-returned-model-2",
						finishReason: "stop",
						usage: {
							prompt_tokens: 6,
							completion_tokens: 3,
							total_tokens: 9,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "model1",
				name: "model1",
				displayName: "Model One",
				baseUrl: "https://model-one.example/v1",
				modelName: "model-one",
				apiKey: "model-one-secret",
			},
			modelId: "model1",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[0]?.[0]).toBe(
			"https://model-one.example/v1/chat/completions",
		);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://model-two.example/v1/chat/completions",
		);
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Model 2 answer",
		});
		expect(events).toContainEqual(
			expect.objectContaining({
				type: "finish",
				model: expect.objectContaining({
					providerId: "model2",
					displayName: "Model Two",
					requestedModelName: "model-two",
					responseModelName: "provider-returned-model-2",
				}),
			}),
		);
	});

	it("uses the selected adapter profile to classify structured streaming provider errors for fallback", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue(null);
		mocks.listEnabledProviderModels.mockResolvedValue([]);
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "provider family capacity guard tripped",
							type: "overloaded_error",
						},
					}),
					{
						status: 418,
						statusText: "Provider Family Error",
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "provider-returned-model-2",
						content: "Adapter streaming fallback",
					},
					{
						model: "provider-returned-model-2",
						finishReason: "stop",
						usage: {
							prompt_tokens: 6,
							completion_tokens: 3,
							total_tokens: 9,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "model1",
				name: "dashscope",
				displayName: "Qwen Cloud",
				baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
				modelName: "qwen3.6-plus",
				apiKey: "model-one-secret",
			},
			modelId: "model1",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[0]?.[0]).toBe(
			"https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
		);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://model-two.example/v1/chat/completions",
		);
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Adapter streaming fallback",
		});
		expect(events).toContainEqual(
			expect.objectContaining({
				type: "finish",
				model: expect.objectContaining({
					providerId: "model2",
					displayName: "Model Two",
					requestedModelName: "model-two",
					responseModelName: "provider-returned-model-2",
				}),
			}),
		);
	});

	it("switches streaming providers when the first visible output timeout fires", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue(null);
		const fetch = vi
			.fn()
			.mockImplementationOnce((_url: string, init?: RequestInit) => {
				const signal = init?.signal as AbortSignal | undefined;
				return new Promise<Response>((_resolve, reject) => {
					if (!signal) {
						reject(new Error("missing abort signal"));
						return;
					}
					signal.addEventListener(
						"abort",
						() => reject(signal.reason ?? new Error("aborted")),
						{ once: true },
					);
				});
			})
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "provider-returned-model-2",
						content: "Timed fallback",
					},
					{
						model: "provider-returned-model-2",
						finishReason: "stop",
						usage: {
							prompt_tokens: 6,
							completion_tokens: 3,
							total_tokens: 9,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "model1",
				name: "model1",
				displayName: "Model One",
				baseUrl: "https://model-one.example/v1",
				modelName: "model-one",
				apiKey: "model-one-secret",
			},
			modelId: "model1",
			runtimeConfig: {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never,
			firstOutputTimeoutMs: 1,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Hello" }],
				},
			],
			fetch,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(fetch.mock.calls[1]?.[0]).toBe(
			"https://model-two.example/v1/chat/completions",
		);
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Timed fallback",
		});
	});

	it("does not switch providers after streaming tool output", async () => {
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue({
			id: "provider-1",
			name: "fireworks",
			displayName: "Fireworks",
			enabled: true,
			rateLimitFallbackEnabled: true,
			rateLimitFallbackBaseUrl: "https://fallback.fireworks.example/v1",
			rateLimitFallbackModelName: "fallback-model",
			rateLimitFallbackApiKeyEncrypted: "encrypted-fallback",
			rateLimitFallbackApiKeyIv: "fallback-iv",
			rateLimitFallbackTimeoutMs: 12_000,
		});
		mocks.decryptApiKey.mockReturnValue("fallback-secret");
		const toolExecute = vi.fn(async ({ title }: { title: string }) => ({
			jobId: "job-1",
			title,
		}));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "stream-model",
						toolCalls: [
							{
								id: "call-1",
								name: "produce_file",
								arguments: JSON.stringify({ title: "Quarterly report" }),
							},
						],
					},
					{
						model: "stream-model",
						finishReason: "tool_calls",
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					},
				]),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "rate limited after tool output",
							type: "rate_limit_error",
						},
					}),
					{
						status: 429,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a report file" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			fetch,
			maxRetries: 0,
		});
		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call-1",
			toolName: "produce_file",
			output: { jobId: "job-1", title: "Quarterly report" },
		});
		expect(events).toContainEqual({
			type: "error",
			error: expect.stringContaining("rate limited after tool output"),
		});
	});

	it("executes provided tools and emits neutral tool events during a streaming chat run", async () => {
		const toolExecute = vi.fn(async ({ title }: { title: string }) => ({
			jobId: "job-1",
			title,
		}));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "stream-model",
						toolCalls: [
							{
								id: "call-1",
								name: "produce_file",
								arguments: JSON.stringify({ title: "Quarterly report" }),
							},
						],
					},
					{
						model: "stream-model",
						finishReason: "tool_calls",
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					},
				]),
			)
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "stream-model",
						content: "Queued the report.",
					},
					{
						model: "stream-model",
						finishReason: "stop",
						usage: {
							prompt_tokens: 13,
							completion_tokens: 5,
							total_tokens: 18,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a report file" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			fetch,
		});

		expect(events).toContainEqual({
			type: "tool_call",
			callId: "call-1",
			toolName: "produce_file",
			input: { title: "Quarterly report" },
		});
		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call-1",
			toolName: "produce_file",
			output: { jobId: "job-1", title: "Quarterly report" },
		});
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Queued the report.",
		});
		expect(toolExecute).toHaveBeenCalledWith(
			{ title: "Quarterly report" },
			expect.objectContaining({ toolCallId: "call-1" }),
		);

		const firstBody = parseRequestBody(fetch);
		expect(firstBody.tools).toEqual([
			expect.objectContaining({
				type: "function",
				function: expect.objectContaining({ name: "produce_file" }),
			}),
		]);

		const secondBody = parseRequestBody(fetch, 1);
		expect(secondBody.messages).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					role: "tool",
					tool_call_id: "call-1",
				}),
			]),
		);
	});

	it("shrinks a real streamed tool result to its digest before the next step", async () => {
		const hugeResults = Array.from({ length: 2_000 }, (_, index) => ({
			name: `file-${index}.txt`,
			path: `/Documents/file-${index}.txt`,
			size: index,
		}));
		const toolExecute = vi.fn(async () => ({
			success: true,
			name: "files",
			action: "list",
			message: "Listed 2,000 files.",
			results: hugeResults,
		}));
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "stream-model",
						toolCalls: [
							{
								id: "call-1",
								name: "produce_file",
								arguments: JSON.stringify({ title: "Quarterly report" }),
							},
						],
					},
					{
						model: "stream-model",
						finishReason: "tool_calls",
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					},
				]),
			)
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "stream-model",
						content: "Queued the report.",
					},
					{
						model: "stream-model",
						finishReason: "stop",
						usage: {
							prompt_tokens: 13,
							completion_tokens: 5,
							total_tokens: 18,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
				maxOutputTokens: 2048,
				maxModelContext: 16_384,
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a report file" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(toolExecute),
			},
			maxOutputTokens: 512,
			fetch,
		});

		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call-1",
			toolName: "produce_file",
			output: expect.objectContaining({ message: "Listed 2,000 files." }),
		});

		const secondMessages = JSON.stringify(parseRequestBody(fetch, 1).messages);
		expect(secondMessages).toContain("[truncated to fit the context window]");
		expect(secondMessages).not.toContain("file-1999.txt");
		expect(secondMessages).toContain("Create a report file");
		expect(secondMessages.length).toBeLessThan(50_000);
	});

	it.each([1, 3])(
		"records original finish statistics for %i steps",
		async (count) => {
			const fetch = vi.fn<typeof globalThis.fetch>();
			for (let i = 0; i < count; i++) {
				fetch.mockResolvedValueOnce(
					createStreamResponse([
						...(i < count - 1
							? [
									{
										toolCalls: [
											{
												id: `call-${i}`,
												name: "research_web",
												arguments: JSON.stringify({ query: `query-${i}` }),
											},
										],
									},
								]
							: [{ content: "The answer." }]),
						{
							finishReason: i < count - 1 ? "tool_calls" : "stop",
							usage: {
								prompt_tokens: 11,
								completion_tokens: i + 3,
								total_tokens: i + 14,
							},
						},
					]),
				);
			}
			const events = await collectStreamingEvents({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
				},
				messages: [userTextMessage("Research this")],
				tools: { research_web: createResearchWebTool() },
				fetch,
				maxRetries: 0,
			});
			expect(events.at(-1)).toMatchObject({
				type: "finish",
				stepCount: count,
				lastStepOutputTokens: count + 2,
				droppedToolCalls: 0,
			});
		},
	);

	// "done" is the call a model makes from habit; "wrap_up" shows the rule is
	// about the tool set the run was built with, not about one name.
	it.each(["done", "wrap_up", "x".repeat(60)])(
		"goes on after a call to a tool it does not offer, and shows nothing of that call (%s)",
		async (unofferedToolName) => {
			const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockImplementationOnce(async () =>
					createStreamResponse([
						{
							toolCalls: [
								{
									id: "call-habit",
									name: unofferedToolName,
									arguments: JSON.stringify({ summary: "Finished." }),
								},
							],
						},
						{
							finishReason: "tool_calls",
							usage: {
								prompt_tokens: 11,
								completion_tokens: 7,
								total_tokens: 18,
							},
						},
					]),
				)
				.mockImplementationOnce(async () =>
					createStreamResponse([
						{ content: "The answer." },
						{
							finishReason: "stop",
							usage: {
								prompt_tokens: 20,
								completion_tokens: 6,
								total_tokens: 26,
							},
						},
					]),
				);

			const events = await collectStreamingEvents({
				provider: {
					id: "provider-1",
					name: "fireworks",
					displayName: "Fireworks",
					baseUrl: "https://api.fireworks.ai/inference/v1",
					modelName: "accounts/fireworks/models/kimi-k2p6",
					apiKey: "plain-secret",
				},
				messages: [userTextMessage("Wrap this up")],
				tools: { research_web: createResearchWebTool() },
				fetch,
				maxRetries: 0,
			});

			// The run goes on: the model gets another step and writes its answer.
			expect(fetch).toHaveBeenCalledTimes(2);
			expect(events).toContainEqual({
				type: "text_delta",
				text: "The answer.",
			});
			expect(events).toContainEqual(
				expect.objectContaining({ type: "finish", finishReason: "stop" }),
			);

			expect(events.at(-1)).toMatchObject({
				stepCount: 2,
				lastStepOutputTokens: 6,
				droppedToolCalls: 1,
			});
			expect(
				log.mock.calls.filter(
					([line]) =>
						line ===
						"[NORMAL_CHAT_MODEL] dropped a call to a tool that is not offered",
				),
			).toEqual([
				[
					"[NORMAL_CHAT_MODEL] dropped a call to a tool that is not offered",
					unofferedToolName.slice(0, 40),
				],
			]);
			log.mockRestore();

			// The model is answered with the SDK's own error for the call.
			const sdkError = new NoSuchToolError({
				toolName: unofferedToolName,
				availableTools: ["research_web"],
			}).message;
			expect(parseRequestBody(fetch, 1).messages).toContainEqual(
				expect.objectContaining({
					role: "tool",
					tool_call_id: "call-habit",
					content: sdkError,
				}),
			);

			// The person is shown nothing of it: no tool_call, tool_result or
			// tool_error for a tool this run was not built with.
			expect(
				events.filter(
					(event) =>
						"toolName" in event && event.toolName === unofferedToolName,
				),
			).toEqual([]);
		},
	);

	// The filter above is for a run built with a tool set. A run with none reports
	// a tool call as it always did: the App generator declares no tools and reads
	// that event as the model trying to look around instead of writing the app
	// (artifacts/app/generate.ts).
	it("a run without tools still reports a tool call", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([
				{
					toolCalls: [
						{
							id: "call-look-around",
							name: "research_web",
							arguments: JSON.stringify({ query: "costs" }),
						},
					],
				},
				{
					finishReason: "tool_calls",
					usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
				},
			]),
		);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [userTextMessage("Write the app")],
			fetch,
			maxRetries: 0,
		});

		expect(events).toContainEqual({
			type: "tool_call",
			callId: "call-look-around",
			toolName: "research_web",
			input: { query: "costs" },
		});
		// Its error is reported too, as it was before the filter.
		expect(events).toContainEqual(
			expect.objectContaining({
				type: "tool_error",
				callId: "call-look-around",
				toolName: "research_web",
			}),
		);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("a preamble, a tool call, then a last step with text ends the run with that text", async () => {
		const toolExecute = vi.fn(async () => ({ answerBrief: "Brief" }));
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockImplementationOnce(async () =>
				createStreamResponse([
					{ content: "I'll look that up." },
					{
						toolCalls: [
							{
								id: "call-1",
								name: "research_web",
								arguments: JSON.stringify({ query: "costs" }),
							},
						],
					},
					{
						finishReason: "tool_calls",
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					},
				]),
			)
			.mockImplementationOnce(async () =>
				createStreamResponse([
					{ content: "The answer." },
					{
						finishReason: "stop",
						usage: {
							prompt_tokens: 20,
							completion_tokens: 6,
							total_tokens: 26,
						},
					},
				]),
			);

		const events = await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [userTextMessage("What do the costs come to?")],
			tools: { research_web: createResearchWebTool(toolExecute) },
			fetch,
			maxRetries: 0,
		});

		// Two steps and no third: a step with no tool call ends the run, with
		// nothing in the tool set to say so.
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(toolExecute).toHaveBeenCalledTimes(1);
		expect(events.map((event) => event.type)).toEqual([
			"text_delta",
			"tool_call",
			"tool_result",
			"text_delta",
			"usage",
			"finish",
		]);
		expect(
			events.flatMap((event) =>
				event.type === "text_delta" ? [event.text] : [],
			),
		).toEqual(["I'll look that up.", "The answer."]);
		expect(events.at(-1)).toMatchObject({
			type: "finish",
			finishReason: "stop",
			rawFinishReason: "stop",
		});
	});

	it("sends named tool choice for required streaming tool runs", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([{ content: "Answer" }, { finishReason: "stop" }]),
		);

		await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "Create a PDF report" }],
				},
			],
			tools: {
				produce_file: createProduceFileTool(),
			},
			toolChoice: { type: "tool", toolName: "produce_file" },
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(body.tool_choice).toEqual({
			type: "function",
			function: { name: "produce_file" },
		});
	});

	it("forces firstStepToolChoice on the first streaming step only, leaving later steps automatic", async () => {
		const researchExecute = vi.fn(async () => ({ answerBrief: "Brief" }));
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						toolCalls: [
							{
								id: "call-1",
								name: "research_web",
								arguments: JSON.stringify({ query: "today" }),
							},
						],
					},
					{
						model: "stream-model",
						finishReason: "tool_calls",
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					},
				]),
			)
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						model: "stream-model",
						content: "Here is what changed today.",
					},
					{
						model: "stream-model",
						finishReason: "stop",
						usage: {
							prompt_tokens: 12,
							completion_tokens: 4,
							total_tokens: 16,
						},
					},
				]),
			);

		await collectStreamingEvents({
			provider: {
				id: "provider-1",
				name: "fireworks",
				displayName: "Fireworks",
				baseUrl: "https://api.fireworks.ai/inference/v1",
				modelName: "accounts/fireworks/models/kimi-k2p6",
				apiKey: "plain-secret",
			},
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: "What changed today?" }],
				},
			],
			tools: {
				research_web: createResearchWebTool(researchExecute),
			},
			// No top-level `toolChoice` — only the FIRST step is forced.
			firstStepToolChoice: { type: "tool", toolName: "research_web" },
			fetch,
		});

		expect(fetch).toHaveBeenCalledTimes(2);

		const firstBody = parseRequestBody(fetch, 0);
		expect(firstBody.tool_choice).toEqual({
			type: "function",
			function: { name: "research_web" },
		});

		const secondBody = parseRequestBody(fetch, 1);
		expect(secondBody.tool_choice).not.toEqual({
			type: "function",
			function: { name: "research_web" },
		});
		expect(researchExecute).toHaveBeenCalledTimes(1);
	});
});

describe("Normal Chat Model Run pictures in the user message", () => {
	// The run logs every step it finishes; these tests read the request instead.
	let warn: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
	});

	afterEach(() => {
		warn.mockRestore();
	});

	const photo: LabelledPicture = {
		number: 1,
		name: "room.jpg",
		image: {
			base64: "/9j/4AAQSkZJRgABAQ==",
			mediaType: "image/jpeg",
			width: 64,
			height: 48,
			estimatedTokens: 6,
		},
	};
	const seeingProvider = {
		id: "provider-1",
		name: "local",
		displayName: "Local",
		baseUrl: "https://vllm.example/v1",
		modelName: "flash-next",
		apiKey: "plain-secret",
		capabilities: createModelCapabilitySet({
			imageMessageParts: {
				state: "manual_override",
				supported: true,
				source: "manual_override",
			},
		}),
	};

	function lastUserMessage(body: {
		messages: Array<{ role: string; content: unknown }>;
	}) {
		return body.messages.filter((message) => message.role === "user").at(-1);
	}

	it("sends a picture of the current message to a plain run as an image_url data URL", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: { role: "assistant", content: "A living room." },
			}),
		);

		await runPlainNormalChatModelRun({
			provider: seeingProvider,
			messages: [buildCurrentUserMessage("What is in this photo?", [photo])],
			fetch,
		});

		const user = lastUserMessage(parseRequestBody(fetch));
		expect(JSON.stringify(user)).toContain(
			'{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,',
		);
		expect(user?.content).toEqual([
			{ type: "text", text: "What is in this photo?" },
			{ type: "text", text: "Picture 1: room.jpg" },
			{
				type: "image_url",
				image_url: { url: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==" },
			},
		]);
	});

	it("sends every picture, in the order they were attached", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: { role: "assistant", content: "Two rooms." },
			}),
		);
		const second: LabelledPicture = {
			...photo,
			number: 2,
			name: "kitchen.jpg",
			image: { ...photo.image, base64: "/9j/AAAA" },
		};

		await runPlainNormalChatModelRun({
			provider: seeingProvider,
			messages: [buildCurrentUserMessage("Compare them", [photo, second])],
			fetch,
		});

		const content = lastUserMessage(parseRequestBody(fetch))?.content as Array<{
			type: string;
			image_url?: { url: string };
		}>;
		expect(content.map((part) => part.type)).toEqual([
			"text",
			"text",
			"image_url",
			"text",
			"image_url",
		]);
		expect(content.map((part) => (part as { text?: string }).text)).toEqual([
			"Compare them",
			"Picture 1: room.jpg",
			undefined,
			"Picture 2: kitchen.jpg",
			undefined,
		]);
		expect(content[2]?.image_url?.url).toContain("/9j/4AAQ");
		expect(content[4]?.image_url?.url).toContain("/9j/AAAA");
	});

	it("sends the open picture and the marked copy like any other picture, each under its Picture N line", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: { role: "assistant", content: "Done." },
			}),
		);
		const open: LabelledPicture = {
			...photo,
			number: 4,
			name: "Cosy living room (open in the panel)",
		};
		const marked: LabelledPicture = {
			...photo,
			number: 5,
			name: "Picture 4 with the user's marks: A = red box",
		};

		await runPlainNormalChatModelRun({
			provider: seeingProvider,
			messages: [buildCurrentUserMessage("Make it warmer", [open, marked])],
			fetch,
		});

		const content = lastUserMessage(parseRequestBody(fetch))?.content as Array<{
			type: string;
			text?: string;
		}>;
		expect(content.map((part) => part.text ?? part.type)).toEqual([
			"Make it warmer",
			"Picture 4: Cosy living room (open in the panel)",
			"image_url",
			"Picture 5: Picture 4 with the user's marks: A = red box",
			"image_url",
		]);
	});

	it("sends a picture to a streaming run the same way", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createStreamResponse([
				{ content: "A living room." },
				{ finishReason: "stop" },
			]),
		);

		await collectStreamingEvents({
			provider: seeingProvider,
			messages: [buildCurrentUserMessage("What is in this photo?", [photo])],
			fetch,
		});

		expect(JSON.stringify(lastUserMessage(parseRequestBody(fetch)))).toContain(
			'{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=="}}',
		);
	});

	it("leaves a message without pictures as the plain text it was", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			createMockChatCompletionResponse({
				message: { role: "assistant", content: "Hi." },
			}),
		);

		await runPlainNormalChatModelRun({
			provider: seeingProvider,
			messages: [buildCurrentUserMessage("Hello", [])],
			fetch,
		});

		const body = parseRequestBody(fetch);
		expect(lastUserMessage(body)?.content).toBe("Hello");
		expect(JSON.stringify(body)).not.toContain("image_url");
	});

	// A model that cannot see is never sent a picture, on the first attempt or on
	// the one a failover makes: the primary may be ticked and its fallback not.
	// Each case runs on both paths, the plain loop and the streaming failover.
	describe.each([
		["a plain run", "plain"],
		["a streaming run", "streaming"],
	] as const)("%s", (_label, path) => {
		const question = "What is in this photo?";

		beforeEach(() => {
			mocks.getProviderByName.mockReset();
			mocks.getProviderWithSecrets.mockReset();
			mocks.getProviderModel.mockReset();
			mocks.listEnabledProviderModels.mockReset();
			mocks.decryptApiKey.mockReset();
			mocks.getProviderByName.mockResolvedValue(null);
			mocks.getProviderWithSecrets.mockResolvedValue(null);
			mocks.getProviderModel.mockResolvedValue(null);
			mocks.listEnabledProviderModels.mockResolvedValue([]);
			mocks.decryptApiKey.mockReturnValue("plain-secret");
		});

		function failoverConfig(target: string) {
			return {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: target,
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never;
		}

		/** A provider model row of the admin's, as the failover target of a run. */
		function arrangeProviderModelRow(capabilitiesJson: string) {
			const row = createProviderModelRow({
				id: "model-b",
				name: "flash-next-b",
				displayName: "Flash B",
				capabilitiesJson,
			});
			mocks.getProviderWithSecrets.mockResolvedValue({
				id: "provider-1",
				name: "local",
				displayName: "Local",
				baseUrl: "https://vllm.example/v1",
				apiKeyEncrypted: "encrypted-secret",
				apiKeyIv: "secret-iv",
				enabled: true,
			});
			mocks.getProviderModel.mockImplementation(async (id: string) =>
				id === "model-b" ? row : null,
			);
			mocks.listEnabledProviderModels.mockResolvedValue([row]);
		}

		function answer() {
			return path === "plain"
				? createMockChatCompletionResponse({
						message: { role: "assistant", content: "An answer." },
					})
				: createStreamResponse([
						{ content: "An answer." },
						{ finishReason: "stop" },
					]);
		}

		async function run(args: StreamRunArgs) {
			if (path === "plain") {
				await runPlainNormalChatModelRun(args);
			} else {
				await collectStreamingEvents(args);
			}
		}

		/** The seeing primary's request times out, so the run retries on `target`. */
		async function failOver(target: string) {
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockRejectedValueOnce(
					Object.assign(new Error("Provider request timed out"), {
						name: "TimeoutError",
					}),
				)
				.mockResolvedValueOnce(answer());

			await run({
				provider: seeingProvider,
				modelId: "model1",
				runtimeConfig: failoverConfig(target),
				messages: [buildCurrentUserMessage(question, [photo])],
				fetch,
				maxRetries: 0,
			});

			expect(fetch).toHaveBeenCalledTimes(2);
			return {
				fetch,
				first: lastUserMessage(parseRequestBody(fetch, 0)),
				second: lastUserMessage(parseRequestBody(fetch, 1)),
				secondBody: parseRequestBody(fetch, 1),
			};
		}

		it("sends the picture to the model it chose and none to a fallback that cannot see", async () => {
			const { fetch, first, second, secondBody } = await failOver("model2");

			expect(fetch.mock.calls[1]?.[0]).toBe(
				"https://model-two.example/v1/chat/completions",
			);
			expect(JSON.stringify(first)).toContain('"type":"image_url"');
			expect(JSON.stringify(secondBody)).not.toContain("image_url");
			expect(second?.content).toEqual([
				{ type: "text", text: question },
				{ type: "text", text: "Picture 1: room.jpg" },
				{ type: "text", text: STRIPPED_IMAGE_NOTE },
			]);
		});

		it("strips the picture for a provider model nobody ticked as well", async () => {
			arrangeProviderModelRow(JSON.stringify({ tools: "detected" }));

			const { fetch, secondBody, second } = await failOver(
				"provider:provider-1:model-b",
			);

			expect(fetch.mock.calls[1]?.[0]).toBe(
				"https://vllm.example/v1/chat/completions",
			);
			expect(JSON.stringify(secondBody)).not.toContain("image_url");
			expect(JSON.stringify(second)).toContain(STRIPPED_IMAGE_NOTE);
		});

		it("keeps the picture for a fallback that can see", async () => {
			arrangeProviderModelRow(setModelImageInput("{}", true));

			const { fetch, first, second } = await failOver(
				"provider:provider-1:model-b",
			);

			expect(fetch.mock.calls[1]?.[0]).toBe(
				"https://vllm.example/v1/chat/completions",
			);
			expect(JSON.stringify(second)).toContain('"type":"image_url"');
			expect(JSON.stringify(second)).not.toContain(STRIPPED_IMAGE_NOTE);
			expect(second?.content).toEqual(first?.content);
		});

		it("sends no picture to the first model either when it cannot see", async () => {
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockResolvedValueOnce(answer());

			await run({
				provider: { ...seeingProvider, capabilities: undefined },
				messages: [buildCurrentUserMessage(question, [photo])],
				fetch,
			});

			const body = parseRequestBody(fetch);
			expect(JSON.stringify(body)).not.toContain("image_url");
			expect(lastUserMessage(body)?.content).toEqual([
				{ type: "text", text: question },
				{ type: "text", text: "Picture 1: room.jpg" },
				{ type: "text", text: STRIPPED_IMAGE_NOTE },
			]);
		});

		it("leaves the first model's request alone when it can see", async () => {
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockResolvedValueOnce(answer());

			await run({
				provider: seeingProvider,
				messages: [buildCurrentUserMessage(question, [photo])],
				fetch,
			});

			expect(lastUserMessage(parseRequestBody(fetch))?.content).toEqual([
				{ type: "text", text: question },
				{ type: "text", text: "Picture 1: room.jpg" },
				{
					type: "image_url",
					image_url: { url: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==" },
				},
			]);
		});
	});
});

describe.each([
	["older path", (args: StreamRunArgs) => args],
	["completion engine", onCompletionEngine],
] as const)(
	"Normal Chat Model Run thumbnails a tool asked the model to see (%s)",
	(_runPath, onPath) => {
		// A tool result reaches the model as text, so the pictures a tool wants it to
		// see ride in a user message that follows the result (vision/AGENTS.md). The
		// step that adds it is built for each attempt, on the model that attempt runs.
		let warn: ReturnType<typeof vi.spyOn>;

		beforeEach(() => {
			warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
			mocks.getProviderByName.mockReset();
			mocks.getProviderWithSecrets.mockReset();
			mocks.getProviderModel.mockReset();
			mocks.listEnabledProviderModels.mockReset();
			mocks.decryptApiKey.mockReset();
			mocks.getProviderByName.mockResolvedValue(null);
			mocks.getProviderWithSecrets.mockResolvedValue(null);
			mocks.getProviderModel.mockResolvedValue(null);
			mocks.listEnabledProviderModels.mockResolvedValue([]);
			mocks.decryptApiKey.mockReturnValue("plain-secret");
		});

		afterEach(() => {
			warn.mockRestore();
		});

		const LABEL =
			"Thumbnails from the photos tool, in result order: 1 = beach.jpg, 2 = dunes.jpg";
		const LABEL_WITHOUT_NAMES =
			"Thumbnails from the photos tool, in result order: 1, 2";
		const question = "Which of my beach photos is the sharpest?";
		const thumbnails: TurnImage[] = [
			{
				artifactId: "immich:asset-1",
				name: "beach.jpg",
				image: {
					base64: "QUFBQQ==",
					mediaType: "image/jpeg",
					width: 64,
					height: 48,
					estimatedTokens: 6,
				},
			},
			{
				artifactId: "immich:asset-2",
				name: "dunes.jpg",
				image: {
					base64: "QkJCQg==",
					mediaType: "image/jpeg",
					width: 64,
					height: 48,
					estimatedTokens: 6,
				},
			},
		];
		const seeingProvider = {
			id: "provider-1",
			name: "local",
			displayName: "Local",
			baseUrl: "https://vllm.example/v1",
			modelName: "flash-next",
			apiKey: "plain-secret",
			capabilities: createModelCapabilitySet({
				imageMessageParts: {
					state: "manual_override",
					supported: true,
					source: "manual_override",
				},
			}),
		};
		const blindProvider = { ...seeingProvider, capabilities: undefined };

		const photosSchema = z.object({ query: z.string() });

		/**
		 * A photos tool that, like the real one, queues thumbnails and returns text.
		 * With `localOnly` the entry is cleared for a model on the person's own box
		 * only, as the real tool queues it for a person who keeps summarising local.
		 */
		function createPhotosTool(
			queue: StepImageQueue,
			options: { queueNothing?: boolean; localOnly?: boolean } = {},
		) {
			return tool({
				description: "Find photos.",
				inputSchema: photosSchema,
				execute: async () => {
					if (!options.queueNothing) {
						queue.push({
							label: LABEL,
							images: thumbnails,
							...(options.localOnly
								? {
										localOnly: true as const,
										labelWithoutNames: LABEL_WITHOUT_NAMES,
									}
								: {}),
						});
					}
					return { success: true, message: "2 thumbnails follow" };
				},
			});
		}

		function plainToolCall() {
			return createMockChatCompletionResponse({
				message: {
					role: "assistant",
					content: null,
					tool_calls: [
						{
							id: "call-1",
							type: "function",
							function: {
								name: "photos",
								arguments: JSON.stringify({ query: "beach" }),
							},
						},
					],
				},
				finishReason: "tool_calls",
			});
		}

		function plainAnswer() {
			return createMockChatCompletionResponse({
				message: { role: "assistant", content: "The first one." },
			});
		}

		function streamedToolCall() {
			return createStreamResponse([
				{
					toolCalls: [
						{
							id: "call-1",
							name: "photos",
							arguments: JSON.stringify({ query: "beach" }),
						},
					],
				},
				{ finishReason: "tool_calls" },
			]);
		}

		function streamedAnswer() {
			return createStreamResponse([
				{ content: "The first one." },
				{ finishReason: "stop" },
			]);
		}

		type Body = {
			messages: Array<{ role: string; content: unknown }>;
			tool_choice?: unknown;
		};

		describe.each([
			["a plain run", "plain"],
			["a streaming run", "streaming"],
		] as const)("%s", (_label, path) => {
			function toolCallResponse() {
				return path === "plain" ? plainToolCall() : streamedToolCall();
			}

			function answerResponse() {
				return path === "plain" ? plainAnswer() : streamedAnswer();
			}

			async function run(args: StreamRunArgs) {
				if (path === "plain") {
					await runPlainNormalChatModelRun(onPath(args));
				} else {
					await collectStreamingEvents(onPath(args));
				}
			}

			/** A model that calls the photos tool, then answers. */
			function toolThenAnswer() {
				return vi
					.fn<typeof globalThis.fetch>()
					.mockResolvedValueOnce(toolCallResponse())
					.mockResolvedValueOnce(answerResponse());
			}

			it("hands the model the thumbnails in the step after the tool result", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue) },
					stepImages: queue,
					fetch,
				});

				expect(fetch).toHaveBeenCalledTimes(2);
				const first = parseRequestBody(fetch, 0) as Body;
				expect(JSON.stringify(first)).not.toContain("image_url");
				const second = parseRequestBody(fetch, 1) as Body;
				// ... assistant's call, the tool result, then the pictures as the user.
				expect(second.messages.at(-2)?.role).toBe("tool");
				expect(second.messages.at(-1)).toEqual({
					role: "user",
					content: [
						{ type: "text", text: LABEL },
						{
							type: "image_url",
							image_url: { url: "data:image/jpeg;base64,QUFBQQ==" },
						},
						{
							type: "image_url",
							image_url: { url: "data:image/jpeg;base64,QkJCQg==" },
						},
					],
				});
				// The question is where it was.
				expect(second.messages.find((m) => m.role === "user")?.content).toEqual(
					question,
				);
			});

			it("takes the pictures out of the queue: the model has them once", async () => {
				const queue = createStepImageQueue();

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue) },
					stepImages: queue,
					fetch: toolThenAnswer(),
				});

				expect(queue.drain()).toEqual([]);
			});

			it("gives a model that cannot see the label and the note, and no picture", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: blindProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue) },
					stepImages: queue,
					fetch,
				});

				const second = parseRequestBody(fetch, 1) as Body;
				expect(JSON.stringify(second)).not.toContain("image_url");
				expect(JSON.stringify(second)).not.toContain("QUFBQQ==");
				expect(second.messages.at(-1)).toEqual({
					role: "user",
					content: [
						{ type: "text", text: LABEL },
						{ type: "text", text: STRIPPED_IMAGE_NOTE },
					],
				});
			});

			/** A tool that, like make_image, queues the look at a picture it made. */
			function createPictureTool(queue: StepImageQueue) {
				return tool({
					description: "Make a picture.",
					inputSchema: photosSchema,
					execute: async () => {
						queue.reserve(1);
						queue.push({
							label: resultLookLabel("take-1", 2),
							images: [
								{
									artifactId: "image-file:file-1",
									name: "make_image result",
									image: thumbnails[0].image,
								},
							],
						});
						return { ok: true, status: "succeeded" };
					},
				});
			}

			it("hands the model a made picture under its label, as one picture, in the step after the tool result", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPictureTool(queue) },
					stepImages: queue,
					fetch,
				});

				const second = parseRequestBody(fetch, 1) as Body;
				expect(second.messages.at(-2)?.role).toBe("tool");
				expect(second.messages.at(-1)).toEqual({
					role: "user",
					content: [
						{
							type: "text",
							text: "Result of make_image (takeId take-1), changed from picture 2:",
						},
						{
							type: "image_url",
							image_url: { url: "data:image/jpeg;base64,QUFBQQ==" },
						},
					],
				});
			});

			it("gives an attempt on a model that cannot see a made picture the label and the note, no pixels", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: blindProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPictureTool(queue) },
					stepImages: queue,
					fetch,
				});

				const second = parseRequestBody(fetch, 1) as Body;
				expect(JSON.stringify(second)).not.toContain("image_url");
				expect(second.messages.at(-1)).toEqual({
					role: "user",
					content: [
						{
							type: "text",
							text: "Result of make_image (takeId take-1), changed from picture 2:",
						},
						{ type: "text", text: STRIPPED_IMAGE_NOTE },
					],
				});
			});

			it("adds nothing when the tool queued nothing", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue, { queueNothing: true }) },
					stepImages: queue,
					fetch,
				});

				const second = parseRequestBody(fetch, 1) as Body;
				expect(second.messages.at(-1)?.role).toBe("tool");
				expect(JSON.stringify(second)).not.toContain("image_url");
			});

			it("is the same run as before when no queue is given", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue) },
					fetch,
				});

				const second = parseRequestBody(fetch, 1) as Body;
				expect(second.messages.at(-1)?.role).toBe("tool");
				expect(JSON.stringify(second)).not.toContain("image_url");
				// Nothing took the pictures.
				expect(queue.drain()).toHaveLength(1);
			});

			it("keeps forcing the first step's tool and adds the pictures to the next", async () => {
				const queue = createStepImageQueue();
				const fetch = toolThenAnswer();

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue) },
					firstStepToolChoice: { type: "tool", toolName: "photos" },
					stepImages: queue,
					fetch,
				});

				const first = parseRequestBody(fetch, 0) as Body;
				expect(first.tool_choice).toEqual({
					type: "function",
					function: { name: "photos" },
				});
				const second = parseRequestBody(fetch, 1) as Body;
				expect(second.tool_choice).not.toEqual({
					type: "function",
					function: { name: "photos" },
				});
				expect(JSON.stringify(second.messages.at(-1))).toContain("image_url");
			});

			it("applies both steps when they land on the same one: the forced tool and the pictures", async () => {
				const queue = createStepImageQueue();
				// Pictures already waiting when the run starts, so the first step has both
				// a tool to force and pictures to add.
				queue.push({ label: LABEL, images: thumbnails });
				const fetch = vi
					.fn<typeof globalThis.fetch>()
					.mockResolvedValueOnce(answerResponse());

				await run({
					provider: seeingProvider,
					messages: [buildCurrentUserMessage(question, [])],
					tools: { photos: createPhotosTool(queue) },
					firstStepToolChoice: { type: "tool", toolName: "photos" },
					stepImages: queue,
					fetch,
				});

				const first = parseRequestBody(fetch, 0) as Body;
				expect(first.tool_choice).toEqual({
					type: "function",
					function: { name: "photos" },
				});
				expect(JSON.stringify(first.messages.at(-1))).toContain("image_url");
			});
		});

		// A failover starts the attempt over, and the step is built for the model it
		// runs on: the primary may see and the fallback not. Only the plain loop can
		// fail over after a tool has run (a stream may not, once it has said a tool
		// was called), so only it is driven here.
		describe("a plain run that fails over after the pictures were handed over", () => {
			function failoverConfig(target: string) {
				return {
					requestTimeoutMs: 30_000,
					modelTimeoutFailoverEnabled: true,
					modelTimeoutFailoverTargetModel: target,
					modelTimeoutFailoverTimeoutMs: 1_000,
					model2Enabled: true,
					model1: {
						baseUrl: "https://model-one.example/v1",
						apiKey: "model-one-secret",
						modelName: "model-one",
						displayName: "Model One",
						systemPrompt: "",
						maxTokens: null,
						reasoningEffort: null,
						thinkingType: null,
					},
					model2: {
						baseUrl: "https://model-two.example/v1",
						apiKey: "model-two-secret",
						modelName: "model-two",
						displayName: "Model Two",
						systemPrompt: "",
						maxTokens: null,
						reasoningEffort: null,
						thinkingType: null,
					},
				} as never;
			}

			/** The seeing primary calls the tool, then its next request times out. */
			async function failOverAfterTheToolRan(
				fallbackIsAnswered: () => Response[],
			) {
				const queue = createStepImageQueue();
				const timeout = Object.assign(new Error("Provider request timed out"), {
					name: "TimeoutError",
				});
				const fetch = vi
					.fn<typeof globalThis.fetch>()
					.mockResolvedValueOnce(plainToolCall())
					.mockRejectedValueOnce(timeout);
				for (const response of fallbackIsAnswered()) {
					fetch.mockResolvedValueOnce(response);
				}

				await runPlainNormalChatModelRun(
					onPath({
						provider: seeingProvider,
						modelId: "model1",
						runtimeConfig: failoverConfig("model2"),
						messages: [buildCurrentUserMessage(question, [])],
						tools: { photos: createPhotosTool(queue) },
						stepImages: queue,
						fetch,
						maxRetries: 0,
					}),
				);
				return { fetch, queue };
			}

			it("gives the fallback that cannot see the label and the note, though the primary was handed the pictures", async () => {
				const engine = onPath === onCompletionEngine;
				// The engine never runs a tool a second time: its fallback closes the reply
				// from what the primary's run already read, pictures included.
				const { fetch } = await failOverAfterTheToolRan(() =>
					engine ? [plainAnswer()] : [plainToolCall(), plainAnswer()],
				);

				expect(fetch).toHaveBeenCalledTimes(engine ? 3 : 4);
				// The primary's second step carried the pictures ...
				expect(JSON.stringify(parseRequestBody(fetch, 1))).toContain(
					"image_url",
				);
				expect(fetch.mock.calls[2]?.[0]).toBe(
					"https://model-two.example/v1/chat/completions",
				);
				// ... the fallback's, which cannot see, did not.
				const fallbackSecond = parseRequestBody(fetch, engine ? 2 : 3) as Body;
				expect(JSON.stringify(fallbackSecond)).not.toContain("image_url");
				expect(JSON.stringify(fallbackSecond)).not.toContain("QUFBQQ==");
				// The engine's closing request ends with its own instruction.
				expect(fallbackSecond.messages.at(engine ? -2 : -1)).toEqual({
					role: "user",
					content: [
						{ type: "text", text: LABEL },
						{ type: "text", text: STRIPPED_IMAGE_NOTE },
					],
				});
			});
		});

		// The person keeps summarising local, so the tool cleared the pictures for a
		// model on their own box (`localOnly`). The tool decided for the model the turn
		// started on; the attempt that is sent them can be somewhere else, and then it
		// is sent neither the pictures nor the names of the photos, whatever it can see.
		describe.each([
			["a plain run", "plain"],
			["a streaming run", "streaming"],
		] as const)(
			"%s, with pictures cleared for the box only",
			(_label, path) => {
				// A model on the person's own box, and one that is not.
				const onTheBox = {
					...seeingProvider,
					baseUrl: "http://192.168.1.96:30000/v1",
				};

				async function run(args: StreamRunArgs) {
					if (path === "plain") {
						await runPlainNormalChatModelRun(onPath(args));
					} else {
						await collectStreamingEvents(onPath(args));
					}
				}

				async function afterTheTool(provider: StreamRunArgs["provider"]) {
					const queue = createStepImageQueue();
					const fetch = vi
						.fn<typeof globalThis.fetch>()
						.mockResolvedValueOnce(
							path === "plain" ? plainToolCall() : streamedToolCall(),
						)
						.mockResolvedValueOnce(
							path === "plain" ? plainAnswer() : streamedAnswer(),
						);

					await run({
						provider,
						messages: [buildCurrentUserMessage(question, [])],
						tools: { photos: createPhotosTool(queue, { localOnly: true }) },
						stepImages: queue,
						fetch,
					});

					return parseRequestBody(fetch, 1) as Body;
				}

				it("sends an attempt on another host that can see no picture and no name", async () => {
					const second = await afterTheTool(seeingProvider);

					const wire = JSON.stringify(second);
					expect(wire).not.toContain("image_url");
					expect(wire).not.toContain("base64,");
					expect(wire).not.toContain("QUFBQQ==");
					expect(wire).not.toContain("beach.jpg");
					expect(wire).not.toContain("dunes.jpg");
					expect(second.messages.at(-1)).toEqual({
						role: "user",
						content: [
							{ type: "text", text: LABEL_WITHOUT_NAMES },
							{ type: "text", text: STRIPPED_IMAGE_NOTE },
						],
					});
				});

				it("sends an attempt on another host that cannot see the same", async () => {
					const second = await afterTheTool(blindProvider);

					const wire = JSON.stringify(second);
					expect(wire).not.toContain("image_url");
					expect(wire).not.toContain("beach.jpg");
					expect(second.messages.at(-1)).toEqual({
						role: "user",
						content: [
							{ type: "text", text: LABEL_WITHOUT_NAMES },
							{ type: "text", text: STRIPPED_IMAGE_NOTE },
						],
					});
				});

				it("shows an attempt on the person's box that can see the pictures, with the names", async () => {
					const second = await afterTheTool(onTheBox);

					expect(second.messages.at(-1)).toEqual({
						role: "user",
						content: [
							{ type: "text", text: LABEL },
							{
								type: "image_url",
								image_url: { url: "data:image/jpeg;base64,QUFBQQ==" },
							},
							{
								type: "image_url",
								image_url: { url: "data:image/jpeg;base64,QkJCQg==" },
							},
						],
					});
				});

				it("names the photos to an attempt on the box that cannot see: the names stay on the box", async () => {
					const second = await afterTheTool({
						...onTheBox,
						capabilities: undefined,
					});

					expect(JSON.stringify(second)).not.toContain("image_url");
					expect(second.messages.at(-1)).toEqual({
						role: "user",
						content: [
							{ type: "text", text: LABEL },
							{ type: "text", text: STRIPPED_IMAGE_NOTE },
						],
					});
				});
			},
		);

		// The path of the review, through the real loops: a local primary, a person who
		// keeps summarising local, and a failover to a cloud model that is ticked "Can
		// see images". In the plain loop the primary asks for the photos and then fails;
		// in a stream, which may not fail over once it has said a tool was called, the
		// primary fails before its first output. Either way the cloud model asks for
		// the photos, and the tool (which decided for the model the turn started on)
		// clears the pictures for the box again.
		describe("a run that fails over from a local primary to a cloud model that can see", () => {
			const localPrimary = {
				...seeingProvider,
				baseUrl: "http://192.168.1.96:30000/v1",
			};

			function failoverConfig(target: string) {
				return {
					requestTimeoutMs: 30_000,
					modelTimeoutFailoverEnabled: true,
					modelTimeoutFailoverTargetModel: target,
					modelTimeoutFailoverTimeoutMs: 1_000,
					model2Enabled: true,
					model1: {
						baseUrl: "http://192.168.1.96:30000/v1",
						apiKey: "model-one-secret",
						modelName: "model-one",
						displayName: "Model One",
						systemPrompt: "",
						maxTokens: null,
						reasoningEffort: null,
						thinkingType: null,
					},
					model2: {
						baseUrl: "https://model-two.example/v1",
						apiKey: "model-two-secret",
						modelName: "model-two",
						displayName: "Model Two",
						systemPrompt: "",
						maxTokens: null,
						reasoningEffort: null,
						thinkingType: null,
					},
				} as never;
			}

			/** A cloud provider's model the admin ticked "Can see images". */
			function arrangeCloudModelThatSees() {
				const row = createProviderModelRow({
					id: "model-b",
					name: "flash-next-b",
					displayName: "Flash B",
					capabilitiesJson: setModelImageInput("{}", true),
				});
				mocks.getProviderWithSecrets.mockResolvedValue({
					id: "provider-1",
					name: "cloud",
					displayName: "Cloud",
					baseUrl: "https://cloud.example/v1",
					apiKeyEncrypted: "encrypted-secret",
					apiKeyIv: "secret-iv",
					enabled: true,
				});
				mocks.getProviderModel.mockImplementation(async (id: string) =>
					id === "model-b" ? row : null,
				);
				mocks.listEnabledProviderModels.mockResolvedValue([row]);
			}

			async function failOverToTheCloud() {
				arrangeCloudModelThatSees();
				const queue = createStepImageQueue();
				const timeout = Object.assign(new Error("Provider request timed out"), {
					name: "TimeoutError",
				});
				const fetch = vi
					.fn<typeof globalThis.fetch>()
					// The local primary asks for the photos, and its next request fails ...
					.mockResolvedValueOnce(plainToolCall())
					.mockRejectedValueOnce(timeout)
					// ... and the cloud model takes over. On the older path it asks for them
					// too; the engine never runs a tool a second time and only answers.
					.mockResolvedValueOnce(
						onPath === onCompletionEngine ? plainAnswer() : plainToolCall(),
					)
					.mockResolvedValueOnce(plainAnswer());

				await runPlainNormalChatModelRun(
					onPath({
						provider: localPrimary,
						modelId: "model1",
						runtimeConfig: failoverConfig("provider:provider-1:model-b"),
						messages: [buildCurrentUserMessage(question, [])],
						tools: { photos: createPhotosTool(queue, { localOnly: true }) },
						stepImages: queue,
						fetch,
						maxRetries: 0,
					}),
				);
				return fetch;
			}

			it("sends the cloud model no picture, no bytes and no file name", async () => {
				const fetch = await failOverToTheCloud();

				const engine = onPath === onCompletionEngine;
				expect(fetch).toHaveBeenCalledTimes(engine ? 3 : 4);
				const cloudRequests = (engine ? [2] : [2, 3]).map((call) => {
					expect(fetch.mock.calls[call]?.[0]).toBe(
						"https://cloud.example/v1/chat/completions",
					);
					return JSON.stringify(parseRequestBody(fetch, call));
				});
				for (const wire of cloudRequests) {
					expect(wire).not.toContain("image_url");
					expect(wire).not.toContain("base64,");
					expect(wire).not.toContain("QUFBQQ==");
					expect(wire).not.toContain("QkJCQg==");
					expect(wire).not.toContain("beach.jpg");
					expect(wire).not.toContain("dunes.jpg");
				}
				const cloudSecond = parseRequestBody(fetch, engine ? 2 : 3) as Body;
				expect(cloudSecond.messages.at(engine ? -2 : -1)).toEqual({
					role: "user",
					content: [
						{ type: "text", text: LABEL_WITHOUT_NAMES },
						{ type: "text", text: STRIPPED_IMAGE_NOTE },
					],
				});
			});

			it("still shows the local primary the pictures and the names, before it fails", async () => {
				const fetch = await failOverToTheCloud();

				expect(fetch.mock.calls[1]?.[0]).toBe(
					"http://192.168.1.96:30000/v1/chat/completions",
				);
				const primarySecond = parseRequestBody(fetch, 1) as Body;
				expect(primarySecond.messages.at(-1)).toEqual({
					role: "user",
					content: [
						{ type: "text", text: LABEL },
						{
							type: "image_url",
							image_url: { url: "data:image/jpeg;base64,QUFBQQ==" },
						},
						{
							type: "image_url",
							image_url: { url: "data:image/jpeg;base64,QkJCQg==" },
						},
					],
				});
			});

			// What a stream hands its fallback is a turn that has run nothing yet: the
			// primary fails before its first output, and the cloud model is the first to
			// ask for the photos.
			describe("in a stream, before its first output", () => {
				async function streamAndFailOverToTheCloud() {
					arrangeCloudModelThatSees();
					const queue = createStepImageQueue();
					const timeout = Object.assign(
						new Error("Provider request timed out"),
						{
							name: "TimeoutError",
						},
					);
					const fetch = vi
						.fn<typeof globalThis.fetch>()
						.mockRejectedValueOnce(timeout)
						.mockResolvedValueOnce(streamedToolCall())
						.mockResolvedValueOnce(streamedAnswer());

					await collectStreamingEvents(
						onPath({
							provider: localPrimary,
							modelId: "model1",
							runtimeConfig: failoverConfig("provider:provider-1:model-b"),
							messages: [buildCurrentUserMessage(question, [])],
							tools: { photos: createPhotosTool(queue, { localOnly: true }) },
							stepImages: queue,
							fetch,
							maxRetries: 0,
						}),
					);
					return fetch;
				}

				it("sends the cloud model no picture, no bytes and no file name", async () => {
					const fetch = await streamAndFailOverToTheCloud();

					expect(fetch).toHaveBeenCalledTimes(3);
					expect(fetch.mock.calls[0]?.[0]).toBe(
						"http://192.168.1.96:30000/v1/chat/completions",
					);
					for (const call of [1, 2]) {
						expect(fetch.mock.calls[call]?.[0]).toBe(
							"https://cloud.example/v1/chat/completions",
						);
						const wire = JSON.stringify(parseRequestBody(fetch, call));
						expect(wire).not.toContain("image_url");
						expect(wire).not.toContain("base64,");
						expect(wire).not.toContain("QUFBQQ==");
						expect(wire).not.toContain("QkJCQg==");
						expect(wire).not.toContain("beach.jpg");
						expect(wire).not.toContain("dunes.jpg");
					}
					const cloudSecond = parseRequestBody(fetch, 2) as Body;
					expect(cloudSecond.messages.at(-1)).toEqual({
						role: "user",
						content: [
							{ type: "text", text: LABEL_WITHOUT_NAMES },
							{ type: "text", text: STRIPPED_IMAGE_NOTE },
						],
					});
				});
			});
		});
	},
);

describe("Normal Chat Model Run asking the user", () => {
	// The run logs every step it finishes; these tests read the requests instead.
	let warn: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		mocks.getProviderByName.mockReset();
		mocks.getProviderWithSecrets.mockReset();
		mocks.getProviderModel.mockReset();
		mocks.listEnabledProviderModels.mockReset();
		mocks.decryptApiKey.mockReset();
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.getProviderWithSecrets.mockResolvedValue(null);
		mocks.getProviderModel.mockResolvedValue(null);
		mocks.listEnabledProviderModels.mockResolvedValue([]);
		mocks.decryptApiKey.mockReturnValue("plain-secret");
	});

	afterEach(() => {
		warn.mockRestore();
	});

	const provider = {
		id: "provider-1",
		name: "fireworks",
		displayName: "Fireworks",
		baseUrl: "https://api.fireworks.ai/inference/v1",
		modelName: "accounts/fireworks/models/kimi-k2p6",
		apiKey: "plain-secret",
	};
	const usage = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 };
	const askInput = {
		questions: [
			{
				question: "How do you want to shape the day?",
				options: [{ label: "Slow" }, { label: "Packed" }],
			},
		],
	};
	// What the real tool returns when it pauses the reply: the run reads the
	// result off the step and never imports the tool (normal-chat-tools).
	const pauseResult = {
		status: "waiting_for_user",
		note: "The question is on the screen. Wait for the answer.",
	};

	function createAskUserTool(execute: () => unknown = async () => pauseResult) {
		return tool({
			description: "Ask the person a question.",
			inputSchema: z.object({
				questions: z.array(
					z.object({
						question: z.string(),
						options: z.array(z.object({ label: z.string() })),
					}),
				),
			}),
			execute,
		});
	}

	/** A step that may say something first, and then calls ask_user. */
	function askingStep(text?: string) {
		return createStreamResponse([
			...(text === undefined ? [] : [{ content: text }]),
			{
				toolCalls: [
					{
						id: "call-ask",
						name: "ask_user",
						arguments: JSON.stringify(askInput),
					},
				],
			},
			{ finishReason: "tool_calls", usage },
		]);
	}

	function researchStep() {
		return createStreamResponse([
			{
				toolCalls: [
					{
						id: "call-research",
						name: "research_web",
						arguments: JSON.stringify({ query: "Saturday plans" }),
					},
				],
			},
			{ finishReason: "tool_calls", usage },
		]);
	}

	function answeringStep(text: string) {
		return createStreamResponse([
			{ content: text },
			{ finishReason: "stop", usage },
		]);
	}

	it("stops right after the step whose ask_user result is the pause", async () => {
		const execute = vi.fn(async () => pauseResult);
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
				askingStep("The biggest fork is the shape of the day itself."),
			)
			// A second step would be this one; the run must never ask for it.
			.mockResolvedValueOnce(answeringStep("Saturday it is."));

		const events = await collectStreamingEvents({
			provider,
			messages: [userTextMessage("Plan my Saturday")],
			tools: { ask_user: createAskUserTool(execute) },
			fetch,
			maxRetries: 0,
		});

		expect(fetch).toHaveBeenCalledTimes(1);
		expect(execute).toHaveBeenCalledTimes(1);
		expect(events).toContainEqual({
			type: "text_delta",
			text: "The biggest fork is the shape of the day itself.",
		});
		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call-ask",
			toolName: "ask_user",
			output: pauseResult,
		});
		expect(events).not.toContainEqual({
			type: "text_delta",
			text: "Saturday it is.",
		});
		expect(events.at(-1)).toMatchObject({ type: "finish" });
	});

	it("goes on after an ask_user call that was refused", async () => {
		// The call reached the tool and the tool refused it: the model must see
		// why and get its turn, where `hasToolCall` would have ended the run.
		const refused = {
			ok: false,
			errorCode: "invalid_questions",
			message: "Question 1 needs 2 to 4 options.",
		};
		const execute = vi.fn(async () => refused);
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(askingStep())
			.mockResolvedValueOnce(
				answeringStep("Then I will plan a slow Saturday."),
			);

		const events = await collectStreamingEvents({
			provider,
			messages: [userTextMessage("Plan my Saturday")],
			tools: { ask_user: createAskUserTool(execute) },
			fetch,
			maxRetries: 0,
		});

		expect(execute).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(JSON.stringify(parseRequestBody(fetch, 1))).toContain(
			"Question 1 needs 2 to 4 options.",
		);
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Then I will plan a slow Saturday.",
		});
	});

	// Plan's call 5, the whole reason the stop is a condition on the pause result and
	// not `hasToolCall`: a call the SDK marks invalid (its input fails the tool's schema)
	// is followed by a tool-error, never by the pause marker. The run must not stop on
	// it: the model sees why and gets its turn to fix the card or go on without asking.
	// Since 2026-11-05 the schema is the shape only (the counts, the lengths and the
	// Recommended rule are the tool's check, which names every problem at once), so what
	// the SDK refuses is a call that is not a card: here, answers sent as one string.
	it("goes on after an ask_user call that is not a card, the schema refusing it and the tool never run", async () => {
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(
				createStreamResponse([
					{
						toolCalls: [
							{
								id: "call-bad-ask",
								name: "ask_user",
								// the answers as one string, where a question needs a list of them
								arguments: JSON.stringify({
									questions: [
										{ question: "Which way?", options: "Slow, Fast" },
									],
								}),
							},
						],
					},
					{ finishReason: "tool_calls", usage },
				]),
			)
			// A second step is the model's turn after the error.
			.mockResolvedValueOnce(
				answeringStep("Then I will plan a slow Saturday."),
			);
		const onStepMessages = vi.fn();

		const events = await collectStreamingEvents({
			provider,
			messages: [userTextMessage("Plan my Saturday")],
			tools: {
				ask_user: createRealAskUserTool({
					userId: "user-1",
					conversationId: "conversation-1",
					canPause: true,
					recorder: createToolCallRecorder(),
					text: {
						description: "Ask the user.",
						errorPrefix: "Asking the user failed",
					},
				}).tool,
			},
			onStepMessages,
			fetch,
			maxRetries: 0,
		});

		// The tool never ran: the store was not asked to record a question.
		expect(vi.mocked(recordAskQuestion)).not.toHaveBeenCalled();
		// The run did not stop: the model had its second step ...
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(events).toContainEqual({
			type: "text_delta",
			text: "Then I will plan a slow Saturday.",
		});
		// ... and was told why in the call's result.
		const toolMessage = (
			parseRequestBody(fetch, 1).messages as Array<{
				role: string;
				tool_call_id?: string;
				content?: unknown;
			}>
		).find((message) => message.role === "tool");
		expect(toolMessage?.tool_call_id).toBe("call-bad-ask");
		expect(String(toolMessage?.content)).toMatch(/invalid/i);
		// What was captured holds no pause marker, so nothing would be paused.
		const captured = onStepMessages.mock.calls.at(-1)?.[0] as ChatRunMessage[];
		expect(JSON.stringify(captured)).not.toContain("waiting_for_user");
	});

	// Owner, 2026-11-05, after the real-model measurement: one refusal names every problem of a
	// card, so the model fixes the whole card in one retry. The Hungarian holiday card broke a
	// count and a mark at once: the schema refused the count before the tool ran, the tool
	// named the mark on the next try, and the card was still refused after its retry. Here the
	// real tool refuses once, naming both, and the card the model fixes from that pauses.
	it("tells the model every problem of a card in one refusal, and pauses on the card it fixes", async () => {
		vi.mocked(recordAskQuestion).mockClear();
		const way = [
			{ label: "Slow", recommended: true },
			{ label: "Fast" },
			{ label: "Walk" },
			{ label: "Ride" },
		];
		const brokenCard = {
			questions: [
				// five answers, and no Recommended one (a card holds one question since 2026-11-05)
				{
					question: "Which way?",
					options: [...way.map(({ label }) => ({ label })), { label: "Swim" }],
				},
			],
		};
		const fixedCard = {
			questions: [{ question: "Which way?", options: way }],
		};
		const askingStepOf = (id: string, card: unknown) =>
			createStreamResponse([
				{
					toolCalls: [
						{ id, name: "ask_user", arguments: JSON.stringify(card) },
					],
				},
				{ finishReason: "tool_calls", usage },
			]);
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(askingStepOf("call-broken-ask", brokenCard))
			.mockResolvedValueOnce(askingStepOf("call-fixed-ask", fixedCard))
			// A third step would be this one; the pause must stop the run before it.
			.mockResolvedValueOnce(
				answeringStep("Then I will plan a slow Saturday."),
			);

		const events = await collectStreamingEvents({
			provider,
			messages: [userTextMessage("Plan my Saturday")],
			tools: {
				ask_user: createRealAskUserTool({
					userId: "user-1",
					conversationId: "conversation-1",
					canPause: true,
					recorder: createToolCallRecorder(),
					text: {
						description: "Ask the user.",
						errorPrefix: "Asking the user failed",
					},
				}).tool,
			},
			fetch,
			maxRetries: 0,
		});

		// One refusal and one retry: two model steps, and the run stopped at the pause.
		expect(fetch).toHaveBeenCalledTimes(2);
		// The tool ran for the broken card (no schema refusal before it), and what it
		// said is what the second request carries: both problems, a line each.
		const refusal = {
			ok: false,
			errorCode: "invalid_questions",
			message: [
				"Question 1 needs 2 to 4 options.",
				"Question 1 takes one pick: mark exactly one of its options recommended.",
			].join("\n"),
		};
		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call-broken-ask",
			toolName: "ask_user",
			output: refusal,
		});
		const toolMessage = (
			parseRequestBody(fetch, 1).messages as Array<{
				role: string;
				tool_call_id?: string;
				content?: unknown;
			}>
		).find((message) => message.role === "tool");
		expect(toolMessage?.tool_call_id).toBe("call-broken-ask");
		expect(JSON.parse(String(toolMessage?.content))).toEqual(refusal);
		// Only the corrected card was asked, and it paused the reply.
		expect(vi.mocked(recordAskQuestion)).toHaveBeenCalledTimes(1);
		expect(vi.mocked(recordAskQuestion)).toHaveBeenCalledWith(
			expect.objectContaining({
				toolCallId: "call-fixed-ask",
				questions: fixedCard.questions,
			}),
		);
		expect(events).toContainEqual({
			type: "tool_result",
			callId: "call-fixed-ask",
			toolName: "ask_user",
			output: expect.objectContaining({ status: "waiting_for_user" }),
		});
		expect(events).not.toContainEqual({
			type: "text_delta",
			text: "Then I will plan a slow Saturday.",
		});
	});

	it("hands onStepMessages the attempt's cumulative response messages, the ask's result in full", async () => {
		const onStepMessages = vi.fn();
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(researchStep())
			.mockResolvedValueOnce(
				askingStep("The biggest fork is the shape of the day itself."),
			);

		// The turn reads the capture when `finish` arrives, so both steps' messages
		// must be handed over by then.
		const handedOverAtFinish: number[] = [];
		for await (const event of runStreamingNormalChatModelRun({
			provider,
			messages: [userTextMessage("Plan my Saturday")],
			tools: {
				research_web: createResearchWebTool(async () => ({
					answerBrief: "Brief",
				})),
				ask_user: createAskUserTool(),
			},
			onStepMessages,
			fetch,
			maxRetries: 0,
		})) {
			if (event.type === "finish") {
				handedOverAtFinish.push(onStepMessages.mock.calls.length);
			}
		}

		expect(handedOverAtFinish).toEqual([2]);
		expect(onStepMessages).toHaveBeenCalledTimes(2);
		// After the first step: the research call and its result.
		expect(onStepMessages.mock.calls[0]?.[0]).toHaveLength(2);
		// After the last: all the attempt said and read, the ask's result whole.
		expect(onStepMessages.mock.calls[1]?.[0]).toEqual([
			{
				role: "assistant",
				content: [
					{
						type: "tool-call",
						toolCallId: "call-research",
						toolName: "research_web",
						input: { query: "Saturday plans" },
					},
				],
			},
			{
				role: "tool",
				content: [
					{
						type: "tool-result",
						toolCallId: "call-research",
						toolName: "research_web",
						output: { type: "json", value: { answerBrief: "Brief" } },
					},
				],
			},
			{
				role: "assistant",
				content: [
					{
						type: "text",
						text: "The biggest fork is the shape of the day itself.",
					},
					{
						type: "tool-call",
						toolCallId: "call-ask",
						toolName: "ask_user",
						input: askInput,
					},
				],
			},
			{
				role: "tool",
				content: [
					{
						type: "tool-result",
						toolCallId: "call-ask",
						toolName: "ask_user",
						output: { type: "json", value: pauseResult },
					},
				],
			},
		]);
	});

	describe("a resume under the context guard and the tool-result ceiling", () => {
		// The window the guard keeps a step inside; small, so a long captured
		// result overflows it.
		const guardedProvider = { ...provider, maxModelContext: 16_384 };

		function fileListing(count: number) {
			return {
				success: true,
				name: "files",
				action: "list",
				message: `Listed ${count} files.`,
				results: Array.from({ length: count }, (_, index) => ({
					name: `file-${index}.txt`,
					path: `/Documents/file-${index}.txt`,
					size: index,
				})),
			};
		}

		/** The reply so far as a capture holds it: an answered first ask after a long read. */
		function capturedSegment(listing: ReturnType<typeof fileListing>) {
			return [
				{
					role: "assistant",
					content: [
						{ type: "text", text: "Let me look at your files first." },
						{
							type: "tool-call",
							toolCallId: "call-read",
							toolName: "files",
							input: { folder: "/Documents" },
						},
					],
				},
				{
					role: "tool",
					content: [
						{
							type: "tool-result",
							toolCallId: "call-read",
							toolName: "files",
							output: { type: "json", value: listing },
						},
					],
				},
				{
					role: "assistant",
					content: [
						{
							type: "tool-call",
							toolCallId: "call-first-ask",
							toolName: "ask_user",
							input: askInput,
						},
					],
				},
				{
					role: "tool",
					content: [
						{
							type: "tool-result",
							toolCallId: "call-first-ask",
							toolName: "ask_user",
							output: {
								type: "json",
								value: {
									status: "answered",
									answers: [
										{
											question: "How do you want to shape the day?",
											picked: ["Slow"],
										},
									],
									note: "The user answered. Go on with the same reply.",
								},
							},
						},
					],
				},
			] as ChatRunMessage[];
		}

		/** A tool that reads `count` files through the real envelope, which caps what the model is handed. */
		function createEnvelopedReadTool(count: number) {
			const recorder = createToolCallRecorder();
			return tool({
				description: "List a folder.",
				inputSchema: z.object({ folder: z.string() }),
				execute: (input, options) =>
					executeToolWithEnvelope({
						toolName: "files",
						timeoutMs: 5_000,
						options,
						recorder,
						run: async () => ({
							modelPayload: fileListing(count),
							entry: {
								callId: options.toolCallId,
								name: "files",
								input,
								status: "done",
								outputSummary: `Listed ${count} files.`,
								sourceType: "tool",
								metadata: {},
							},
						}),
						onError: (error) => {
							throw error;
						},
					}),
			});
		}

		it("shrinks a continuation that would overflow the window before the first request", async () => {
			// A resume sends the reply so far after the person's message, the captured
			// results whole. The guard rides on every step's prepareStep, the first
			// one included, so the continuation is shrunk before the model sees it,
			// as any other step is.
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockResolvedValueOnce(answeringStep("A slow Saturday, then."));

			const events = await collectStreamingEvents({
				provider: guardedProvider,
				messages: [
					userTextMessage("Plan my Saturday"),
					...capturedSegment(fileListing(2_000)),
				],
				tools: { ask_user: createAskUserTool() },
				maxOutputTokens: 512,
				fetch,
				maxRetries: 0,
			});

			expect(events).toContainEqual({
				type: "text_delta",
				text: "A slow Saturday, then.",
			});
			expect(fetch).toHaveBeenCalledTimes(1);
			const wire = JSON.stringify(parseRequestBody(fetch, 0).messages);
			// The digest and the notice stand in for the listing ...
			expect(wire).toContain("Listed 2000 files.");
			expect(wire).toContain("[truncated to fit the context window]");
			expect(wire).not.toContain("file-1999.txt");
			// ... and what the reply said, the answer and the person's message stay.
			expect(wire).toContain("Plan my Saturday");
			expect(wire).toContain("Let me look at your files first.");
			expect(wire).toContain("Slow");
			expect(wire.length).toBeLessThan(50_000);
		});

		it("pauses again on a resume with the ask's result captured whole, under the ceiling and the guard", async () => {
			// 6,000 files are well over the envelope's 32k-token ceiling. The ceiling
			// cuts what the model is handed, the guard shrinks the next request to
			// fit the window, and neither may touch what the run is captured as: the
			// cut result stays as the ceiling left it and the ask's result is the
			// pause marker, whole, so the next resume can answer it.
			const onStepMessages = vi.fn();
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockResolvedValueOnce(
					createStreamResponse([
						{
							toolCalls: [
								{
									id: "call-read-again",
									name: "files",
									arguments: JSON.stringify({ folder: "/Photos" }),
								},
							],
						},
						{ finishReason: "tool_calls", usage },
					]),
				)
				.mockResolvedValueOnce(
					createStreamResponse([
						{ content: "One more thing to settle." },
						{
							toolCalls: [
								{
									id: "call-ask",
									name: "ask_user",
									// A card the real tool accepts: a one-pick question
									// marks one option as recommended.
									arguments: JSON.stringify({
										questions: [
											{
												question: "Which photos go in the album?",
												options: [
													{ label: "All of them" },
													{ label: "Only the best", recommended: true },
												],
											},
										],
									}),
								},
							],
						},
						{ finishReason: "tool_calls", usage },
					]),
				)
				// A third request would be this one: the pause must end the run.
				.mockResolvedValueOnce(answeringStep("Never asked for."));

			const events = await collectStreamingEvents({
				provider: guardedProvider,
				messages: [
					userTextMessage("Plan my Saturday"),
					...capturedSegment(fileListing(10)),
				],
				tools: {
					files: createEnvelopedReadTool(6_000),
					ask_user: createRealAskUserTool({
						userId: "user-1",
						conversationId: "conversation-1",
						canPause: true,
						recorder: createToolCallRecorder(),
						text: {
							description: "Ask the user.",
							errorPrefix: "Asking the user failed",
						},
					}).tool,
				},
				maxOutputTokens: 512,
				onStepMessages,
				fetch,
				maxRetries: 0,
			});

			expect(fetch).toHaveBeenCalledTimes(2);
			expect(events).not.toContainEqual({
				type: "text_delta",
				text: "Never asked for.",
			});
			// The guard shrank the second request: the cut listing it carried is
			// now its digest and the notice.
			expect(JSON.stringify(parseRequestBody(fetch, 1).messages)).toContain(
				"[truncated to fit the context window]",
			);

			const captured = onStepMessages.mock.calls.at(
				-1,
			)?.[0] as ChatRunMessage[];
			const toolResults = captured.flatMap((message) =>
				message.role === "tool"
					? message.content.filter(
							(part): part is ToolResultPart => part.type === "tool-result",
						)
					: [],
			);
			// The listing is as the envelope's ceiling left it: a result with its
			// list cut short and the notice, never the guard's digest text.
			const listing = toolResults.find(
				(part) => part.toolCallId === "call-read-again",
			);
			if (!listing) throw new Error("expected the read-again tool result");
			expect(listing?.output.type).toBe("json");
			const listed = (listing.output as { value: unknown }).value as ReturnType<
				typeof fileListing
			> & {
				truncated?: boolean;
				omitted?: Record<string, number>;
			};
			expect(listed.truncated).toBe(true);
			expect(listed.omitted?.results).toBeGreaterThan(0);
			expect(listed.results.length).toBeGreaterThan(0);
			expect(estimateTokenCount(stableStringify(listed))).toBeLessThanOrEqual(
				TOOL_RESULT_MAX_TOKENS,
			);
			// The ask's result is the pause marker, whole.
			expect(
				toolResults.find((part) => part.toolCallId === "call-ask"),
			).toEqual({
				type: "tool-result",
				toolCallId: "call-ask",
				toolName: "ask_user",
				output: {
					type: "json",
					value: {
						status: "waiting_for_user",
						note: "Asked. The reply pauses here until the user chooses.",
					},
				},
			});
		});
	});

	describe("the gate on each attempt's messages", () => {
		const primary = {
			id: "model1",
			name: "model1",
			displayName: "Model One",
			baseUrl: "https://model-one.example/v1",
			modelName: "model-one",
			apiKey: "model-one-secret",
		};

		function failoverConfig() {
			return {
				requestTimeoutMs: 30_000,
				modelTimeoutFailoverEnabled: true,
				modelTimeoutFailoverTargetModel: "model2",
				modelTimeoutFailoverTimeoutMs: 1_000,
				model2Enabled: true,
				model1: {
					baseUrl: "https://model-one.example/v1",
					apiKey: "model-one-secret",
					modelName: "model-one",
					displayName: "Model One",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
				model2: {
					baseUrl: "https://model-two.example/v1",
					apiKey: "model-two-secret",
					modelName: "model-two",
					displayName: "Model Two",
					systemPrompt: "",
					maxTokens: null,
					reasoningEffort: null,
					thinkingType: null,
				},
			} as never;
		}

		/** A gate that adds a line naming the provider it was asked for. */
		function createGate() {
			return vi.fn(
				(messages: ChatRunMessage[], attemptProvider: { id: string }) => [
					...messages,
					userTextMessage(`gated for ${attemptProvider.id}`),
				],
			);
		}

		function timeoutError() {
			return Object.assign(new Error("provider timed out"), {
				name: "TimeoutError",
			});
		}

		function expectEachAttemptGated(
			gate: ReturnType<typeof createGate>,
			fetch: FetchMock,
		) {
			// Once per attempt, with the provider that attempt runs on ...
			expect(gate).toHaveBeenCalledTimes(2);
			expect(gate.mock.calls[0]?.[1]).toBe(primary);
			expect(gate.mock.calls[1]?.[1]).toMatchObject({
				id: "model2",
				modelName: "model-two",
			});
			// ... each time from the original messages, never the last gate's output ...
			expect(gate.mock.calls[0]?.[0]).toEqual([userTextMessage("Hello")]);
			expect(gate.mock.calls[1]?.[0]).toEqual([userTextMessage("Hello")]);
			// ... and each request carries what its own attempt's gate returned.
			const wires = [0, 1].map((call) =>
				JSON.stringify(parseRequestBody(fetch, call)),
			);
			expect(wires[0]).toContain("gated for model1");
			expect(wires[0]).not.toContain("gated for model2");
			expect(wires[1]).toContain("gated for model2");
			expect(wires[1]).not.toContain("gated for model1");
		}

		it("rebuilds each attempt's messages through gateMessagesForAttempt, with that attempt's provider", async () => {
			// The primary fails before any output, so the stream may fail over.
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockRejectedValueOnce(timeoutError())
				.mockResolvedValueOnce(answeringStep("Model 2 answer"));
			const gate = createGate();

			const events = await collectStreamingEvents({
				provider: primary,
				modelId: "model1",
				runtimeConfig: failoverConfig(),
				messages: [userTextMessage("Hello")],
				gateMessagesForAttempt: gate,
				fetch,
				maxRetries: 0,
			});

			expect(events).toContainEqual({
				type: "text_delta",
				text: "Model 2 answer",
			});
			expectEachAttemptGated(gate, fetch);
		});

		it("passes the plain run's attempts through the gate too", async () => {
			const fetch = vi
				.fn<typeof globalThis.fetch>()
				.mockRejectedValueOnce(timeoutError())
				.mockResolvedValueOnce(
					createMockChatCompletionResponse({
						message: { role: "assistant", content: "Model 2 answer" },
					}),
				);
			const gate = createGate();

			const result = await runPlainNormalChatModelRun({
				provider: primary,
				modelId: "model1",
				runtimeConfig: failoverConfig(),
				messages: [userTextMessage("Hello")],
				gateMessagesForAttempt: gate,
				fetch,
				maxRetries: 0,
			});

			expect(result.text).toBe("Model 2 answer");
			expectEachAttemptGated(gate, fetch);
		});
		it.each([
			["a streaming run", "streaming"],
			["a plain run", "plain"],
		] as const)(
			"gates every request the completion engine makes, with that attempt's provider (%s)",
			async (_label, path) => {
				const fetch = vi
					.fn<typeof globalThis.fetch>()
					.mockRejectedValueOnce(timeoutError())
					.mockResolvedValueOnce(
						path === "streaming"
							? answeringStep("Model 2 answer")
							: createMockChatCompletionResponse({
									message: { role: "assistant", content: "Model 2 answer" },
								}),
					);
				const gate = createGate();
				const args = onCompletionEngine({
					provider: primary,
					modelId: "model1",
					runtimeConfig: failoverConfig(),
					messages: [userTextMessage("Hello")],
					gateMessagesForAttempt: gate,
					fetch,
					maxRetries: 0,
				});

				if (path === "streaming") {
					expect(await collectStreamingEvents(args)).toContainEqual({
						type: "text_delta",
						text: "Model 2 answer",
					});
				} else {
					expect((await runPlainNormalChatModelRun(args)).text).toBe(
						"Model 2 answer",
					);
				}

				// The engine gates each time it projects a request, so more than once
				// an attempt: always from the original messages, never a gate's own
				// output, for the primary first and then only for the fallback.
				const providers = gate.mock.calls.map((call) => call[1].id);
				const firstFallback = providers.indexOf("model2");
				expect(firstFallback).toBeGreaterThan(0);
				expect(providers).toEqual(
					providers.map((_, index) =>
						index < firstFallback ? "model1" : "model2",
					),
				);
				for (const [messages] of gate.mock.calls)
					expect(messages).toEqual([userTextMessage("Hello")]);
				expect(fetch).toHaveBeenCalledTimes(2);
				const wires = [0, 1].map((call) =>
					JSON.stringify(parseRequestBody(fetch, call)),
				);
				expect(wires[0]).toContain("gated for model1");
				expect(wires[0]).not.toContain("gated for model2");
				expect(wires[1]).toContain("gated for model2");
				expect(wires[1]).not.toContain("gated for model1");
			},
		);
	});
});
