import {
	generateText,
	jsonSchema,
	type ModelMessage,
	NoObjectGeneratedError,
	Output,
} from "ai";
import type { ModelId } from "$lib/model-types";
import type { ThinkingMode } from "$lib/reasoning-depth-types";
import {
	fetchLocalModel,
	isLocalModelUrl,
} from "$lib/server/outbound/private-model";
import { getConfig } from "../config-store";
import { getSystemPrompt } from "../prompts";
import { buildOutboundSystemPrompt } from "./chat-turn/outbound-system-prompt";
import {
	buildNormalChatModelRunProviderOptions,
	createOpenAICompatibleProviderForNormalChatModelRun,
	type NormalChatModelRunProvider,
	resolveNormalChatModelRunProvider,
} from "./normal-chat-model";
import {
	resolveConfiguredLocalSummaryProvider,
	resolveLocalHelperProvider,
} from "./normal-chat-model/local-helper-provider";
import { shortLocalCallMaxTokensFloor } from "./normal-chat-model/provider-compatibility";
import { resolveModelCallSampling } from "./normal-chat-model/sampling";
import {
	CONTROL_MODEL_DEFAULT_MAX_TOKENS,
	CONTROL_MODEL_MAX_TOKEN_CAP,
	CONTROL_MODEL_TEMPERATURE,
	DEFAULT_MODEL_MAX_RETRIES,
} from "./normal-chat-model-config";

export type JsonControlResponseSchema = {
	name: string;
	schema: Record<string, unknown>;
	strict?: boolean;
};

export type JsonControlMessageUsage = {
	promptTokens: number;
	completionTokens: number;
	totalTokens: number;
	// Optional cache breakdown surfaced from cache-aware providers (DeepSeek's
	// prompt_cache_hit_tokens/prompt_cache_miss_tokens, OpenAI's
	// prompt_tokens_details.cached_tokens) so memory-cost pricing is cache-aware.
	cachedInputTokens?: number;
	cacheHitTokens?: number;
	cacheMissTokens?: number;
};

export type JsonControlMessageResult = {
	text: string;
	rawResponse: unknown;
	modelId: ModelId;
	modelDisplayName: string;
	usage?: JsonControlMessageUsage;
};

export type JsonControlMessageOptions = {
	systemPrompt: string;
	thinkingMode?: ThinkingMode;
	maxTokens?: number;
	/**
	 * The temperature of an answer only a machine reads (a JSON classification):
	 * it wins over the family's, and the family's top_p/top_k still go along.
	 * Omit it for anything a person reads: that takes the whole family profile
	 * (normal-chat-model/sampling.ts).
	 */
	temperature?: number;
	/**
	 * What a family with no sampling profile sends for an answer a person reads
	 * (default: the flat control-model temperature); the family's own profile
	 * wins whenever it has one.
	 */
	profilelessTemperature?: number;
	signal?: AbortSignal;
	jsonSchema?: JsonControlResponseSchema;
	allowStructuredOutputFallback?: boolean;
	allowReasoningFallback?: boolean;
	allowEmptyTextOnLengthFinish?: boolean;
	skipStructuredOutputs?: boolean;
	fetch?: typeof fetch;
	localOnly?: true | "summary-fallback";
	/**
	 * The whole call's timeout for `sendJsonControlMessage`, instead of the
	 * configured REQUEST_TIMEOUT_MS: a memory call that may wait in the
	 * admission queue first needs longer (memory-profile/admission.ts).
	 */
	requestTimeoutMs?: number;
};

function createControlModelProvider(params: {
	provider: NormalChatModelRunProvider;
	fetch?: typeof fetch;
	skipStructuredOutputs?: boolean;
}) {
	return createOpenAICompatibleProviderForNormalChatModelRun({
		provider: params.provider,
		fetch: params.fetch,
		includeUsage: true,
		supportsStructuredOutputs: !params.skipStructuredOutputs,
		normalizeStreaming: false,
	});
}

function buildProviderOptions(params: {
	provider: NormalChatModelRunProvider;
	thinkingMode?: ThinkingMode;
	jsonSchema?: JsonControlResponseSchema;
}) {
	const normalChatProviderOptions =
		buildNormalChatModelRunProviderOptions(
			params.provider,
			params.thinkingMode,
		) ?? {};
	const normalChatOptions =
		normalChatProviderOptions[params.provider.name] ?? {};
	const schemaOptions = params.jsonSchema
		? { strictJsonSchema: params.jsonSchema.strict ?? true }
		: {};
	const providerOptions = {
		...normalChatOptions,
		...schemaOptions,
	};

	if (Object.keys(providerOptions).length === 0) return undefined;

	return {
		[params.provider.name]: {
			...providerOptions,
		},
	};
}

function buildOutput(
	options: Pick<
		JsonControlMessageOptions,
		"jsonSchema" | "skipStructuredOutputs"
	>,
) {
	if (!options.jsonSchema || options.skipStructuredOutputs) {
		return Output.json({
			name: options.jsonSchema?.name ?? "json_control_message",
		});
	}

	return Output.object({
		name: options.jsonSchema.name,
		schema: jsonSchema(options.jsonSchema.schema),
	});
}

function buildJsonFallbackOutput(
	options: Pick<JsonControlMessageOptions, "jsonSchema">,
) {
	return Output.json({
		name: options.jsonSchema?.name ?? "json_control_message",
	});
}

function resultText(params: {
	text: string;
	output: () => unknown;
	rawResponse?: unknown;
	reasoningText?: string;
	allowReasoningFallback?: boolean;
	allowEmptyTextOnLengthFinish?: boolean;
}): string {
	const text = params.text.trim();
	if (text) return text;

	if (params.allowReasoningFallback && params.reasoningText?.trim()) {
		return params.reasoningText.trim();
	}

	if (
		params.allowEmptyTextOnLengthFinish &&
		hasLengthFinishReason(params.rawResponse)
	) {
		return "";
	}

	const output = params.output();
	if (output !== undefined) {
		return JSON.stringify(output);
	}

	throw new Error("Could not extract message text from control model response");
}

function extractReasoningFallbackText(rawResponse: unknown): string | null {
	const record =
		rawResponse && typeof rawResponse === "object"
			? (rawResponse as Record<string, unknown>)
			: {};
	const choices = Array.isArray(record.choices) ? record.choices : [];
	const firstChoice = choices[0] as Record<string, unknown> | undefined;
	const message =
		firstChoice?.message && typeof firstChoice.message === "object"
			? (firstChoice.message as Record<string, unknown>)
			: null;
	const reasoning = message?.reasoning ?? message?.reasoning_content;
	if (typeof reasoning === "string" && reasoning.trim()) {
		return reasoning.trim();
	}
	return null;
}

export function hasLengthFinishReason(rawResponse: unknown): boolean {
	const record =
		rawResponse && typeof rawResponse === "object"
			? (rawResponse as Record<string, unknown>)
			: null;
	const choices = Array.isArray(record?.choices) ? record.choices : [];
	const firstChoice = choices[0] as Record<string, unknown> | undefined;
	return firstChoice?.finish_reason === "length";
}

const JSON_OBJECT_MODE_GUARD_SENTENCE = "Respond with a single JSON object.";

function withJsonKeywordGuard(params: {
	systemPrompt: string;
	message: string;
}): string {
	const mentionsJson =
		/json/i.test(params.systemPrompt) || /json/i.test(params.message);
	if (mentionsJson) return params.systemPrompt;
	return `${params.systemPrompt}\n\n${JSON_OBJECT_MODE_GUARD_SENTENCE}`;
}

function readFiniteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value)
		? value
		: undefined;
}

// Surface token usage from a control-model call. The AI SDK exposes usage on
// `result.usage` (inputTokens/outputTokens/totalTokens). When that is absent we
// fall back to the raw OpenAI-shaped usage on the response body
// (prompt_tokens/completion_tokens/total_tokens). Returns undefined when neither
// carries any usage so callers can treat "no usage" distinctly from zero.
// Read the DeepSeek/OpenAI-shaped cache-token breakdown from a raw usage object.
function readCacheBreakdown(source: unknown): {
	cachedInputTokens?: number;
	cacheHitTokens?: number;
	cacheMissTokens?: number;
} {
	const obj =
		source && typeof source === "object"
			? (source as Record<string, unknown>)
			: null;
	if (!obj) return {};
	const details =
		obj.prompt_tokens_details && typeof obj.prompt_tokens_details === "object"
			? (obj.prompt_tokens_details as Record<string, unknown>)
			: null;
	const cacheHitTokens = readFiniteNumber(
		obj.prompt_cache_hit_tokens ??
			obj.promptCacheHitTokens ??
			details?.cached_tokens ??
			details?.cachedTokens,
	);
	const cacheMissTokens = readFiniteNumber(
		obj.prompt_cache_miss_tokens ?? obj.promptCacheMissTokens,
	);
	if (cacheHitTokens === undefined && cacheMissTokens === undefined) return {};
	return {
		...(cacheHitTokens !== undefined
			? { cachedInputTokens: cacheHitTokens, cacheHitTokens }
			: {}),
		...(cacheMissTokens !== undefined ? { cacheMissTokens } : {}),
	};
}

function extractControlModelUsage(params: {
	usage: unknown;
	rawResponse: unknown;
}): JsonControlMessageUsage | undefined {
	const sdkUsage =
		params.usage && typeof params.usage === "object"
			? (params.usage as Record<string, unknown>)
			: null;
	const body =
		params.rawResponse && typeof params.rawResponse === "object"
			? (params.rawResponse as Record<string, unknown>)
			: null;
	const rawUsage =
		body?.usage && typeof body.usage === "object"
			? (body.usage as Record<string, unknown>)
			: null;
	// Cache tokens can live on the SDK usage's `raw` passthrough or on the
	// OpenAI-shaped response-body usage; prefer whichever carries them.
	const cacheBreakdown = {
		...readCacheBreakdown(rawUsage),
		...readCacheBreakdown(sdkUsage?.raw),
	};

	const inputTokens = readFiniteNumber(sdkUsage?.inputTokens);
	const outputTokens = readFiniteNumber(sdkUsage?.outputTokens);
	const sdkTotalTokens = readFiniteNumber(sdkUsage?.totalTokens);
	if (
		inputTokens !== undefined ||
		outputTokens !== undefined ||
		sdkTotalTokens !== undefined
	) {
		const promptTokens = inputTokens ?? 0;
		const completionTokens = outputTokens ?? 0;
		return {
			promptTokens,
			completionTokens,
			totalTokens: sdkTotalTokens ?? promptTokens + completionTokens,
			...cacheBreakdown,
		};
	}

	const promptTokens = readFiniteNumber(rawUsage?.prompt_tokens);
	const completionTokens = readFiniteNumber(rawUsage?.completion_tokens);
	const rawTotalTokens = readFiniteNumber(rawUsage?.total_tokens);
	if (
		promptTokens !== undefined ||
		completionTokens !== undefined ||
		rawTotalTokens !== undefined
	) {
		const prompt = promptTokens ?? 0;
		const completion = completionTokens ?? 0;
		return {
			promptTokens: prompt,
			completionTokens: completion,
			totalTokens: rawTotalTokens ?? prompt + completion,
			...cacheBreakdown,
		};
	}

	return undefined;
}

function extractRawResponseBody(response: unknown): unknown {
	const record =
		response && typeof response === "object"
			? (response as Record<string, unknown>)
			: null;
	return record && "body" in record ? record.body : response;
}

function isUnsupportedStructuredOutputError(error: unknown): boolean {
	const record =
		error && typeof error === "object"
			? (error as Record<string, unknown>)
			: {};
	const message = typeof record.message === "string" ? record.message : "";
	const responseBody =
		typeof record.responseBody === "string" ? record.responseBody : "";
	const detail = `${message}\n${responseBody}`;
	return (
		/response_format/i.test(detail) &&
		/(unavailable|unsupported|not supported|json_schema|invalid_request)/i.test(
			detail,
		)
	);
}

export async function sendJsonControlMessage(
	message: string,
	modelId: ModelId | undefined,
	options: JsonControlMessageOptions,
): Promise<JsonControlMessageResult> {
	const config = getConfig();
	const selectedModelId = modelId ?? "model1";
	const provider =
		options.localOnly === "summary-fallback"
			? ((await resolveLocalHelperProvider(selectedModelId, config)) ??
				(await resolveConfiguredLocalSummaryProvider(config)) ??
				(await resolveLocalHelperProvider(
					config.memoryConsolidationModel,
					config,
				)))
			: await resolveNormalChatModelRunProvider(selectedModelId, config);
	if (!provider) throw new Error("No local summary model is configured");
	return {
		...(await sendJsonControlMessageViaProvider(
			message,
			provider,
			options,
			options.requestTimeoutMs ?? config.requestTimeoutMs,
		)),
		modelId:
			options.localOnly === "summary-fallback"
				? (provider.modelId ?? selectedModelId)
				: selectedModelId,
	};
}

/** Use an explicitly bound server-side provider without registering a chat model. */
export async function sendJsonControlMessageViaProvider(
	message: string,
	provider: NormalChatModelRunProvider,
	options: JsonControlMessageOptions,
	requestTimeoutMs: number,
): Promise<Omit<JsonControlMessageResult, "modelId">> {
	if (!provider.baseUrl || !provider.modelName) {
		throw new Error("Selected control model is not configured");
	}

	if (options.localOnly && !isLocalModelUrl(provider.baseUrl)) {
		throw new Error("Background processing requires a local model");
	}

	const systemPrompt = buildOutboundSystemPrompt({
		basePrompt: getSystemPrompt(options.systemPrompt),
		inputValue: message,
		modelDisplayName: provider.displayName,
		modelName: provider.modelName,
		skipDefaultRuntimeGuidance: true,
	});
	const openaiCompatible = createControlModelProvider({
		provider,
		fetch: options.localOnly
			? (input, init) => fetchLocalModel(input, init, options.fetch)
			: options.fetch,
		skipStructuredOutputs: options.skipStructuredOutputs,
	});
	// The one sampling route (normal-chat-model/sampling.ts), the same one the
	// chat turn's own run takes. A caller's own temperature is for a deterministic
	// machine-read answer only (the turn acknowledgment's and the App
	// classifier's 0); anything a person reads names none and takes the family
	// profile. top_k reaches the wire through the provider builder.
	const sampling = resolveModelCallSampling(provider, {
		machineReadTemperature: options.temperature,
		profilelessTemperature:
			options.profilelessTemperature ?? CONTROL_MODEL_TEMPERATURE,
	});
	const requestedMaxOutputTokens =
		options.maxTokens ??
		(provider.maxOutputTokens != null
			? Math.min(provider.maxOutputTokens, CONTROL_MODEL_MAX_TOKEN_CAP)
			: CONTROL_MODEL_DEFAULT_MAX_TOKENS);
	// A reasoning-first model spends part of a short call on private reasoning
	// even at its lowest effort; leave room for the actual JSON/short answer.
	const maxOutputTokens = Math.max(
		requestedMaxOutputTokens,
		shortLocalCallMaxTokensFloor(provider) ?? 0,
	);
	const messages: ModelMessage[] = [{ role: "user", content: message }];
	const generate = (params: { useJsonFallbackOutput?: boolean }) =>
		generateText({
			model: openaiCompatible(provider.modelName),
			instructions: params.useJsonFallbackOutput
				? withJsonKeywordGuard({ systemPrompt, message })
				: systemPrompt,
			messages,
			output: params.useJsonFallbackOutput
				? buildJsonFallbackOutput(options)
				: buildOutput({
						jsonSchema: options.jsonSchema,
						skipStructuredOutputs: options.skipStructuredOutputs,
					}),
			temperature: sampling.temperature,
			topP: sampling.topP,
			maxOutputTokens,
			maxRetries: DEFAULT_MODEL_MAX_RETRIES,
			// Left out unless asked for; truncation, cached tokens and the
			// reasoning fallback are read from it.
			include: { responseBody: true },
			abortSignal: options.signal,
			timeout: requestTimeoutMs,
			providerOptions: buildProviderOptions({
				provider,
				thinkingMode: options.thinkingMode,
				jsonSchema: params.useJsonFallbackOutput
					? undefined
					: options.jsonSchema,
			}),
		});
	const reply = async (params: { useJsonFallbackOutput: boolean }) => {
		try {
			const result = await generate(params);
			const rawResponse = result.finalStep.response.body;
			return {
				text: resultText({
					text: result.text,
					output: () => result.output,
					rawResponse,
					reasoningText: result.finalStep.reasoningText,
					allowReasoningFallback: options.allowReasoningFallback,
					allowEmptyTextOnLengthFinish: options.allowEmptyTextOnLengthFinish,
				}),
				rawResponse,
				modelDisplayName: provider.displayName,
				usage: extractControlModelUsage({ usage: result.usage, rawResponse }),
			};
		} catch (error) {
			// The SDK parses the output of every reply that holds text, and throws
			// for one that was cut off. Only a reply that ended with "stop" owes us
			// JSON: the callers read a cut-off one themselves (they split the batch,
			// find the envelope, keep the summary).
			if (
				!NoObjectGeneratedError.isInstance(error) ||
				error.finishReason === "stop"
			) {
				throw error;
			}
			const rawResponse = extractRawResponseBody(error.response);
			const text =
				error.text?.trim() ||
				(options.allowReasoningFallback &&
					extractReasoningFallbackText(rawResponse));
			if (!text) throw error;
			return {
				text,
				rawResponse,
				modelDisplayName: provider.displayName,
				usage: extractControlModelUsage({ usage: error.usage, rawResponse }),
			};
		}
	};
	try {
		return await reply({ useJsonFallbackOutput: false });
	} catch (error) {
		if (
			options.allowStructuredOutputFallback !== false &&
			options.jsonSchema &&
			isUnsupportedStructuredOutputError(error)
		) {
			return await reply({ useJsonFallbackOutput: true });
		} else if (
			options.allowReasoningFallback &&
			NoObjectGeneratedError.isInstance(error)
		) {
			const rawResponse = extractRawResponseBody(error.response);
			const fallbackText = extractReasoningFallbackText(rawResponse);
			if (fallbackText) {
				return {
					text: fallbackText,
					rawResponse,
					modelDisplayName: provider.displayName,
					usage: extractControlModelUsage({
						usage: undefined,
						rawResponse,
					}),
				};
			}
			throw error;
		} else {
			throw error;
		}
	}
}
