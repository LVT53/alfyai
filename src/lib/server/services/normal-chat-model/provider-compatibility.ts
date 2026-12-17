import type { ThinkingMode } from "$lib/reasoning-depth-types";
import type { ModelConfig } from "$lib/server/env";
import {
	classifyErrorCause,
	isRetryableErrorCause,
	isTerminalErrorCause,
} from "$lib/server/services/error-cause";

type NormalChatThinkingType = NonNullable<ModelConfig["thinkingType"]>;
type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| { [key: string]: JsonValue };
type NormalChatProviderOptions = { [key: string]: JsonValue };

export type NormalChatModelRunCompatibilityProvider = {
	name: string;
	displayName: string;
	baseUrl: string;
	modelName: string;
	modelAliases?: string[];
	reasoningEffort?: NonNullable<ModelConfig["reasoningEffort"]>;
	thinkingType?: NormalChatThinkingType;
};

export type OpenAICompatibleProviderFamily =
	| "openai"
	| "deepseek"
	| "mimo"
	| "kimi"
	| "glm"
	| "qwen"
	| "nemochonk"
	| "mistral"
	| "nvidia_nemotron"
	| "minimax"
	| "gemma"
	| "gpt_oss"
	| "generic";

export type OpenAICompatibleProviderErrorClassification =
	| "retryable"
	| "non_retryable"
	| "unknown";

export type OpenAICompatibleProviderAdapterProfile = {
	family: OpenAICompatibleProviderFamily;
	usesMaxCompletionTokens: boolean;
	replaysReasoningContentForToolCalls: boolean;
	historyToolMessages: "native" | "flatten";
	prefetchToolMessages: "native" | "flatten";
	classifyProviderError: (
		error: unknown,
	) => OpenAICompatibleProviderErrorClassification;
	buildProviderOptions: (
		provider: NormalChatModelRunCompatibilityProvider,
		thinkingMode: ThinkingMode | undefined,
	) => NormalChatProviderOptions;
	transformRequestBody: (
		body: Record<string, unknown>,
		provider: NormalChatModelRunCompatibilityProvider,
	) => Record<string, unknown>;
	shortLocalCallMaxTokensFloor?: number;
	defaultSampling?: NormalChatModelRunSamplingDefaults;
};

export type NormalChatModelRunSamplingDefaults = {
	temperature?: number;
	topP?: number;
	topK?: number;
};

type AdapterBehavior = {
	family: OpenAICompatibleProviderFamily;
	usesMaxCompletionTokens?: boolean;
	replaysReasoningContentForToolCalls?: boolean;
	// Server prefetch has no model reasoning. Keep its representation separate
	// from real history and SDK-native tool continuations.
	prefetchToolMessages?: "native" | "flatten";
	thinkingOptions?: "kimi" | "qwen" | "none" | "minimax";
	// A server that reads `reasoning_effort` (low/high/max) has no true
	// thinking-off switch. A short internal call that wants no thinking takes
	// this lowest effort instead of omitting the field (which would let the
	// server fall back to its default, usually high).
	reasoningEffortWhenThinkingOff?: NormalChatModelRunCompatibilityProvider["reasoningEffort"];
	// A reasoning-first model spends part of every completion on private
	// reasoning even at its lowest effort. Short control calls still need enough
	// room to finish their JSON or sentence after that, or the server stops on
	// `length` with an empty content channel. This floor is applied by the shared
	// short-call routes; null/undefined keeps the caller's own budget.
	shortLocalCallMaxTokensFloor?: number;
	toolChoicePolicy?:
		| "auto-only"
		| "deepseek-legacy-reasoner-when-thinking"
		| "kimi-unsupported-when-thinking";
	addsGlmToolStream?: boolean;
	addsReasoningSplit?: boolean;
	usesChatTemplateThinking?: boolean;
	// How prior turns' tool activity is replayed in the message history:
	// "native" sends assistant tool-call parts plus tool-result messages (every
	// OpenAI-compatible provider in use accepts them without a `tools` param);
	// "flatten" folds them into assistant text for a provider that rejects
	// tool messages. Defaults to native. The continuation of a reply that asked
	// ("Ask me first", chat-turn/streaming-normal-chat-model-run.ts) is folded
	// once, with the provider the run starts on, after the turn's gate has run on
	// that provider: a flatten primary's failover to a cloud attempt is not gated
	// again. No provider uses flatten mode today.
	historyToolMessages?: "native" | "flatten";
	// Recommended sampling defaults for this family, applied to the outbound
	// request only when the app doesn't set them explicitly. Needed because some
	// NVFP4 re-uploads ship generation_config.json with temperature 1.0, which
	// makes Qwen thinking models ramble (starving the answer budget) and degrades
	// non-English coherence. Left undefined for families whose own defaults are fine.
	defaultSampling?: NormalChatModelRunSamplingDefaults;
};

type ProviderAdapterProfileDefinition =
	OpenAICompatibleProviderAdapterProfile & {
		matchesStrong: (signals: ProviderCompatibilitySignals) => boolean;
		matchesWeak: (signals: ProviderCompatibilitySignals) => boolean;
	};

type ProviderFamilyRegistryEntry = {
	behavior: AdapterBehavior;
	modelPatterns?: RegExp[];
	weakPatterns?: RegExp[];
};

type ProviderCompatibilitySignals = {
	modelIds: string[];
	weakHaystack: string;
};

const RETRYABLE_OPENAI_COMPATIBLE_ERROR_TERMS = new Set([
	"internal_server_error",
	"overloaded_error",
	"rate_limit_error",
	"rate_limit_exceeded",
	"read_timeout",
	"request_timeout",
	"server_error",
	"service_unavailable",
	"temporarily_unavailable",
	"timeout",
]);

const NON_RETRYABLE_OPENAI_COMPATIBLE_ERROR_TERMS = new Set([
	"authentication_error",
	"bad_request",
	"content_policy_violation",
	"context_length_exceeded",
	"forbidden",
	"insufficient_quota",
	"invalid_api_key",
	"invalid_request",
	"invalid_request_error",
	"invalid_schema",
	"model_not_found",
	"not_found_error",
	"permission_error",
	"schema_validation_error",
]);

const PROVIDER_FAMILY_REGISTRY: ProviderFamilyRegistryEntry[] = [
	{
		behavior: {
			family: "openai",
			usesMaxCompletionTokens: true,
		},
		weakPatterns: [/(?:^|\s)openai(?:\s|$)/, /api\.openai\.com/],
	},
	{
		behavior: {
			family: "deepseek",
			prefetchToolMessages: "flatten",
			toolChoicePolicy: "deepseek-legacy-reasoner-when-thinking",
		},
		modelPatterns: [
			/^deepseek-v4-(?:flash|pro)$/,
			/^deepseek[-_]/,
			/\bdeepseek\b/,
		],
		weakPatterns: [/\bdeepseek\b/, /api\.deepseek\./],
	},
	{
		behavior: {
			family: "mimo",
			usesMaxCompletionTokens: true,
			replaysReasoningContentForToolCalls: true,
			toolChoicePolicy: "auto-only",
		},
		modelPatterns: [/^mimo-v2(?:\.5)?(?:-[a-z0-9]+)*$/],
		weakPatterns: [/\bmimo\b/, /xiaomimimo/, /api\.xiaomimimo\./],
	},
	{
		behavior: {
			family: "kimi",
			usesMaxCompletionTokens: true,
			thinkingOptions: "kimi",
			toolChoicePolicy: "kimi-unsupported-when-thinking",
		},
		modelPatterns: [/^kimi(?:\/|[-_])/, /\bkimi-k2/],
		weakPatterns: [/\bkimi\b/, /moonshot/],
	},
	{
		behavior: {
			family: "glm",
			addsGlmToolStream: true,
			toolChoicePolicy: "auto-only",
		},
		modelPatterns: [/^glm[-_]?5(?:\.2(?:\[1m\])?|\.1|-turbo)?(?:[-_].*)?$/],
		weakPatterns: [
			/\bglm\b/,
			/bigmodel/,
			/zhipu/,
			/open\.bigmodel\.cn/,
			/z\.ai/,
		],
	},
	{
		behavior: {
			family: "qwen",
			thinkingOptions: "qwen",
			// Qwen3 thinking models want temp 0.6 / top_p 0.95 / top_k 20; the
			// checkpoint's generation_config ships temp 1.0, so set them explicitly.
			defaultSampling: { temperature: 0.6, topP: 0.95, topK: 20 },
		},
		modelPatterns: [
			/^qwen(?:3(?:\.[67])?|[-_])/,
			/^qwen-(?:plus|max|turbo|flash)$/,
		],
		weakPatterns: [/\bqwen\b/, /dashscope/, /qwencloud/, /aliyun/, /alibaba/],
	},
	{
		// Mistral 5 Nano/Flash served through Mistral's vLLM fork: the
		// Mistral tokenizer rejects chat_template_kwargs, and the server reads
		// the reasoning control from the top-level `reasoning_effort`
		// (low/high/max). It has no thinking-off value, so "off" becomes low
		// for the app's short internal calls; normal turns use the model's
		// configured effort.
		behavior: {
			family: "nemochonk",
			thinkingOptions: "none",
			reasoningEffortWhenThinkingOff: "low",
			shortLocalCallMaxTokensFloor: 1024,
		},
		modelPatterns: [/^nemochonk(?:[-_/]|$)/, /^mistral-5-/],
		weakPatterns: [/\bnemochonk\b/],
	},
	{
		behavior: {
			family: "mistral",
			thinkingOptions: "none",
		},
		modelPatterns: [/^mistral-/, /^ministral-/],
		weakPatterns: [/\bmistral\b/, /api\.mistral\.ai/],
	},
	{
		behavior: {
			family: "nvidia_nemotron",
			usesChatTemplateThinking: true,
		},
		modelPatterns: [/^nvidia\/nemotron-3-/],
		weakPatterns: [/\bnemotron\b/],
	},
	{
		behavior: {
			family: "minimax",
			usesMaxCompletionTokens: true,
			replaysReasoningContentForToolCalls: true,
			thinkingOptions: "minimax",
			addsReasoningSplit: true,
		},
		modelPatterns: [/^minimax-m(?:2(?:\.\d)?|3)(?:[-_][a-z0-9]+)*$/],
		weakPatterns: [/\bminimax\b/, /api\.minimax\.io/],
	},
	{
		behavior: {
			family: "gemma",
			usesChatTemplateThinking: true,
		},
		modelPatterns: [/^(?:google\/)?gemma-4-/],
		weakPatterns: [/\bgemma\b/],
	},
	{
		behavior: {
			family: "gpt_oss",
		},
		modelPatterns: [/^(?:openai\/)?gpt-oss[-:](?:20b|120b)$/],
		weakPatterns: [/\bgpt-oss\b/],
	},
];

const ADAPTER_PROFILE_DEFINITIONS: ProviderAdapterProfileDefinition[] = [
	...PROVIDER_FAMILY_REGISTRY.map((entry) =>
		createProviderAdapterProfile(entry),
	),
	createProviderAdapterProfile({
		behavior: {
			family: "generic",
		},
	}),
];

export function resolveOpenAICompatibleProviderAdapterProfile(
	provider: NormalChatModelRunCompatibilityProvider,
): OpenAICompatibleProviderAdapterProfile {
	const signals = providerCompatibilitySignals(provider);
	return (
		ADAPTER_PROFILE_DEFINITIONS.find((profile) =>
			profile.matchesStrong(signals),
		) ??
		ADAPTER_PROFILE_DEFINITIONS.find((profile) =>
			profile.matchesWeak(signals),
		) ??
		ADAPTER_PROFILE_DEFINITIONS[ADAPTER_PROFILE_DEFINITIONS.length - 1]
	);
}

export function buildNormalChatModelRunCompatibilityProviderOptions(
	provider: NormalChatModelRunCompatibilityProvider,
	thinkingMode: ThinkingMode | undefined,
): NormalChatProviderOptions {
	return resolveOpenAICompatibleProviderAdapterProfile(
		provider,
	).buildProviderOptions(provider, thinkingMode);
}

export function transformNormalChatModelRunRequestBody(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
): Record<string, unknown> {
	return resolveOpenAICompatibleProviderAdapterProfile(
		provider,
	).transformRequestBody(body, provider);
}

/**
 * Raw request fields that ask a local model for a short answer without
 * reasoning in the form that provider's server reads. Qwen-family vLLM
 * deployments read `chat_template_kwargs.enable_thinking`; a Mistral-tokenizer
 * vLLM rejects that field and only has `reasoning_effort` low/high/max, so its
 * short calls take `low`. Other families keep the Qwen form here: local helper
 * models have historically been Qwen deployments, and an unsupported field still
 * falls back to the strict request in the title path.
 */
export function buildShortLocalCallThinkingFields(
	provider: NormalChatModelRunCompatibilityProvider,
): NormalChatProviderOptions {
	return resolveOpenAICompatibleProviderAdapterProfile(provider).family ===
		"nemochonk"
		? { reasoning_effort: "low" }
		: { chat_template_kwargs: { enable_thinking: false } };
}

export function shortLocalCallMaxTokensFloor(
	provider: NormalChatModelRunCompatibilityProvider,
): number | undefined {
	return resolveOpenAICompatibleProviderAdapterProfile(provider)
		.shortLocalCallMaxTokensFloor;
}

export function isMiMoProvider(
	provider: NormalChatModelRunCompatibilityProvider,
): boolean {
	return (
		resolveOpenAICompatibleProviderAdapterProfile(provider).family === "mimo"
	);
}

function createProviderAdapterProfile(
	entry: ProviderFamilyRegistryEntry,
): ProviderAdapterProfileDefinition {
	const behavior = entry.behavior;
	return {
		family: behavior.family,
		defaultSampling: behavior.defaultSampling,
		shortLocalCallMaxTokensFloor: behavior.shortLocalCallMaxTokensFloor,
		usesMaxCompletionTokens: behavior.usesMaxCompletionTokens === true,
		replaysReasoningContentForToolCalls:
			behavior.replaysReasoningContentForToolCalls === true,
		historyToolMessages: behavior.historyToolMessages ?? "native",
		prefetchToolMessages:
			behavior.prefetchToolMessages ?? behavior.historyToolMessages ?? "native",
		classifyProviderError: classifyOpenAICompatibleProviderError,
		buildProviderOptions: (provider, thinkingMode) =>
			buildProviderOptionsForProfile(provider, thinkingMode, behavior),
		transformRequestBody: (body, provider) =>
			transformRequestBodyForProfile(body, provider, behavior),
		matchesStrong: (signals) =>
			matchesAnyPattern(signals.modelIds, entry.modelPatterns),
		matchesWeak: (signals) =>
			behavior.family === "generic" ||
			matchesAnyPattern([signals.weakHaystack], entry.weakPatterns),
	};
}

function buildProviderOptionsForProfile(
	provider: NormalChatModelRunCompatibilityProvider,
	thinkingMode: ThinkingMode | undefined,
	behavior: AdapterBehavior,
): NormalChatProviderOptions {
	const options: NormalChatProviderOptions = {};
	const reasoningEffort = resolveForwardedReasoningEffort(
		provider,
		thinkingMode,
		behavior,
	);
	if (reasoningEffort) {
		options.reasoningEffort = reasoningEffort;
	}

	return {
		...options,
		...buildThinkingProviderOptions(
			resolveThinkingType(provider, thinkingMode, behavior),
			behavior,
		),
	};
}

function resolveForwardedReasoningEffort(
	provider: NormalChatModelRunCompatibilityProvider,
	thinkingMode: ThinkingMode | undefined,
	behavior: AdapterBehavior,
): NormalChatModelRunCompatibilityProvider["reasoningEffort"] {
	if (thinkingMode === "off") return behavior.reasoningEffortWhenThinkingOff;
	if (behavior.thinkingOptions === "qwen") return undefined;
	return provider.reasoningEffort;
}

function buildThinkingProviderOptions(
	thinkingType: NormalChatThinkingType | undefined,
	behavior: AdapterBehavior,
): NormalChatProviderOptions {
	if (!thinkingType || behavior.thinkingOptions === "none") return {};
	if (behavior.thinkingOptions === "qwen") {
		return thinkingType === "enabled"
			? { enable_thinking: true, preserve_thinking: true }
			: { enable_thinking: false };
	}
	if (behavior.thinkingOptions === "minimax") {
		return {
			thinking: {
				type: thinkingType === "enabled" ? "adaptive" : "disabled",
			},
		};
	}
	if (behavior.thinkingOptions === "kimi" && thinkingType === "enabled") {
		return { thinking: { type: thinkingType, keep: "all" } };
	}
	return { thinking: { type: thinkingType } };
}

function transformRequestBodyForProfile(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
	behavior: AdapterBehavior,
): Record<string, unknown> {
	const transformed: Record<string, unknown> = {
		...body,
		messages: normalizeAssistantToolCallContent(body.messages),
	};
	normalizeKimiK27CodeThinking(transformed, provider, behavior);
	normalizeToolChoiceForProfile(transformed, behavior);
	applyToolChoiceCompatibility(transformed, provider, behavior);
	applyStreamingToolCompatibility(transformed, behavior);
	applyTokenFieldCompatibility(transformed, behavior);
	applyFamilyRequestAdditions(transformed, behavior);
	applyFireworksPromptCacheCompatibility(transformed, provider);
	removeUnsupportedGpt5ToolReasoning(transformed, provider);
	return transformed;
}

function applyToolChoiceCompatibility(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
	behavior: AdapterBehavior,
): void {
	if (shouldSuppressToolChoice(body, provider, behavior)) {
		delete body.tool_choice;
	}
	if (shouldDisableQwenThinkingForToolChoice(body, behavior)) {
		body.enable_thinking = false;
		delete body.preserve_thinking;
	}
}

function applyStreamingToolCompatibility(
	body: Record<string, unknown>,
	behavior: AdapterBehavior,
): void {
	if (behavior.addsGlmToolStream === true && shouldEnableGlmToolStream(body)) {
		body.tool_stream = true;
	}
}

function applyTokenFieldCompatibility(
	body: Record<string, unknown>,
	behavior: AdapterBehavior,
): void {
	if (
		behavior.usesMaxCompletionTokens !== true ||
		body.max_tokens === undefined
	) {
		return;
	}
	body.max_completion_tokens = body.max_tokens;
	delete body.max_tokens;
}

function applyFamilyRequestAdditions(
	body: Record<string, unknown>,
	behavior: AdapterBehavior,
): void {
	if (behavior.addsReasoningSplit === true) {
		body.reasoning_split = true;
	}
	if (behavior.usesChatTemplateThinking === true) {
		translateThinkingToChatTemplateKwargs(body);
	}
	if (behavior.thinkingOptions === "qwen") {
		mirrorQwenThinkingToChatTemplate(body);
	}
	if (behavior.family === "deepseek") {
		normalizeDeepSeekReasoningEffort(body);
	}
	applyDefaultSamplingTopK(body, behavior);
}

// The AI SDK's openai-compatible provider has no mapping for a `topK` call
// option at all: only temperature/topP are forwarded into the request body,
// and topK always produces an "unsupported setting" warning while being
// silently dropped (verified against the installed @ai-sdk/openai-compatible
// — its getArgs() only ever reads temperature/top_p from LanguageModelV2 call
// options). Families with a topK sampling default therefore need it injected
// directly into the outbound body as `top_k`, the same way
// `chat_template_kwargs` is added for Qwen thinking control above. The caller
// (normal-chat-model/index.ts) must not pass `topK` as a call option or the
// warning comes back.
function applyDefaultSamplingTopK(
	body: Record<string, unknown>,
	behavior: AdapterBehavior,
): void {
	const topK = behavior.defaultSampling?.topK;
	if (topK === undefined) return;
	if (body.top_k !== undefined) return;
	body.top_k = topK;
}

function applyFireworksPromptCacheCompatibility(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
): void {
	if (!isFireworksProvider(provider)) return;

	translateBodyField(body, "promptCacheKey", "prompt_cache_key");
	translateBodyField(
		body,
		"promptCacheIsolationKey",
		"prompt_cache_isolation_key",
	);
}

function translateBodyField(
	body: Record<string, unknown>,
	camelKey: string,
	snakeKey: string,
): void {
	if (body[snakeKey] !== undefined) {
		delete body[camelKey];
		return;
	}
	const value = body[camelKey];
	if (value === undefined) return;
	body[snakeKey] = value;
	delete body[camelKey];
}

function isFireworksProvider(
	provider: NormalChatModelRunCompatibilityProvider,
): boolean {
	const signals = [
		provider.name,
		provider.displayName,
		provider.baseUrl,
		provider.modelName,
		...(provider.modelAliases ?? []),
	]
		.join(" ")
		.toLowerCase();
	return (
		signals.includes("api.fireworks.ai") ||
		signals.includes(".fireworks.ai") ||
		signals.includes("accounts/fireworks/") ||
		/\bfireworks\b/.test(signals)
	);
}

function removeUnsupportedGpt5ToolReasoning(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
): void {
	if (!isGpt5ReasoningModel(provider.modelName)) return;
	if (body.reasoning_effort === undefined) return;
	if (!Array.isArray(body.tools) || body.tools.length === 0) return;
	delete body.reasoning_effort;
}

function classifyOpenAICompatibleProviderError(
	payload: unknown,
): OpenAICompatibleProviderErrorClassification {
	const error = readOpenAICompatibleErrorObject(payload);
	if (!error) return "unknown";

	const type = normalizeErrorText(error.type);
	const code = normalizeErrorText(error.code);
	const message = normalizeErrorText(error.message);
	const exactTerms = [type, code].filter((term): term is string =>
		Boolean(term),
	);

	if (
		exactTerms.some((term) =>
			RETRYABLE_OPENAI_COMPATIBLE_ERROR_TERMS.has(term),
		) ||
		isRetryableOpenAICompatibleErrorMessage(message)
	) {
		return "retryable";
	}

	if (
		exactTerms.some((term) =>
			NON_RETRYABLE_OPENAI_COMPATIBLE_ERROR_TERMS.has(term),
		) ||
		isNonRetryableOpenAICompatibleErrorMessage(message)
	) {
		return "non_retryable";
	}

	return "unknown";
}

function readOpenAICompatibleErrorObject(
	payload: unknown,
): Record<string, unknown> | null {
	if (!isRecord(payload)) return null;
	return isRecord(payload.error) ? payload.error : null;
}

function normalizeErrorText(value: unknown): string | null {
	return typeof value === "string" ? value.toLowerCase().trim() : null;
}

// E1 — delegates to the shared cause -> code seam (error-cause.ts) instead
// of a second, near-duplicate copy of failover.ts's retryable/non-retryable
// term lists. This also drops the same "prompt"/"abort" substring landmine
// failover.ts had: classifyErrorCause only recognizes those as structured
// signals (an AI SDK InvalidPromptError instance, a `name: "AbortError"`),
// never as arbitrary text in a provider's error message.
function isRetryableOpenAICompatibleErrorMessage(
	message: string | null,
): boolean {
	if (!message) return false;
	return isRetryableErrorCause(classifyErrorCause(new Error(message)));
}

function isNonRetryableOpenAICompatibleErrorMessage(
	message: string | null,
): boolean {
	if (!message) return false;
	return isTerminalErrorCause(classifyErrorCause(new Error(message)));
}

function providerCompatibilitySignals(
	provider: NormalChatModelRunCompatibilityProvider,
): ProviderCompatibilitySignals {
	return {
		modelIds: [provider.modelName, ...(provider.modelAliases ?? [])]
			.map(normalizeProviderSignal)
			.filter(Boolean),
		weakHaystack: [provider.name, provider.displayName, provider.baseUrl]
			.map(normalizeProviderSignal)
			.filter(Boolean)
			.join(" "),
	};
}

function matchesAnyPattern(values: string[], patterns: RegExp[] = []): boolean {
	return values.some((value) =>
		patterns.some((pattern) => pattern.test(value)),
	);
}

function normalizeProviderSignal(value: string): string {
	return value.normalize("NFKC").trim().toLowerCase();
}

function resolveThinkingType(
	provider: NormalChatModelRunCompatibilityProvider,
	thinkingMode: ThinkingMode | undefined,
	behavior: AdapterBehavior,
): NormalChatThinkingType | undefined {
	if (shouldForceKimiK27CodeThinking(provider, behavior)) {
		return "enabled";
	}
	if (shouldOmitMiniMaxOffThinking(provider, thinkingMode, behavior)) {
		return undefined;
	}
	if (thinkingMode === "off") {
		return resolveOffThinkingType(provider, behavior);
	}

	if (provider.thinkingType) return provider.thinkingType;
	return shouldEnableQwenThinking(thinkingMode, behavior)
		? "enabled"
		: undefined;
}

function shouldOmitMiniMaxOffThinking(
	provider: NormalChatModelRunCompatibilityProvider,
	thinkingMode: ThinkingMode | undefined,
	behavior: AdapterBehavior,
): boolean {
	return (
		behavior.family === "minimax" &&
		thinkingMode === "off" &&
		!isMiniMaxM3Model(provider)
	);
}

function resolveOffThinkingType(
	provider: NormalChatModelRunCompatibilityProvider,
	behavior: AdapterBehavior,
): NormalChatThinkingType | undefined {
	if (provider.thinkingType === "enabled") return "disabled";
	return behavior.family === "generic" ? provider.thinkingType : "disabled";
}

function shouldEnableQwenThinking(
	thinkingMode: ThinkingMode | undefined,
	behavior: AdapterBehavior,
): boolean {
	return thinkingMode === "on" && behavior.thinkingOptions === "qwen";
}

function normalizeAssistantToolCallContent(value: unknown): unknown {
	if (!Array.isArray(value)) return value;

	return value.map((message) => {
		if (!isRecord(message)) return message;
		if (message.role !== "assistant") return message;
		if (!Array.isArray(message.tool_calls) || message.tool_calls.length === 0) {
			return message;
		}
		if (message.content !== null && message.content !== undefined) {
			return message;
		}

		return {
			...message,
			content: "",
		};
	});
}

function normalizeKimiK27CodeThinking(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
	behavior: AdapterBehavior,
): void {
	if (!shouldForceKimiK27CodeThinking(provider, behavior)) return;
	const thinking = body.thinking;
	if (!isRecord(thinking)) return;
	if (thinking.type !== "disabled" && thinking.type !== "enabled") return;
	body.thinking = { type: "enabled", keep: "all" };
}

function normalizeToolChoiceForProfile(
	body: Record<string, unknown>,
	behavior: AdapterBehavior,
): void {
	if (behavior.toolChoicePolicy !== "auto-only") return;
	if (body.tool_choice === undefined || body.tool_choice === "auto") return;
	if (body.tool_choice === "none" && behavior.family === "mimo") return;

	body.tool_choice = "auto";
}

function shouldSuppressToolChoice(
	body: Record<string, unknown>,
	provider: NormalChatModelRunCompatibilityProvider,
	behavior: AdapterBehavior,
): boolean {
	if (!isThinkingEnabled(body)) return false;
	if (behavior.toolChoicePolicy === "deepseek-legacy-reasoner-when-thinking") {
		return (
			body.tool_choice !== undefined && isLegacyDeepSeekReasonerModel(provider)
		);
	}
	if (behavior.toolChoicePolicy !== "kimi-unsupported-when-thinking") {
		return false;
	}

	return (
		body.tool_choice !== undefined && !isKimiAllowedToolChoice(body.tool_choice)
	);
}

function shouldDisableQwenThinkingForToolChoice(
	body: Record<string, unknown>,
	behavior: AdapterBehavior,
): boolean {
	return (
		behavior.thinkingOptions === "qwen" &&
		body.enable_thinking === true &&
		isNamedToolChoice(body.tool_choice)
	);
}

function isThinkingEnabled(body: Record<string, unknown>): boolean {
	if (body.enable_thinking === true) return true;
	const thinking = body.thinking;
	return isRecord(thinking) && thinking.type === "enabled";
}

function isKimiAllowedToolChoice(value: unknown): boolean {
	return value === "auto" || value === "none";
}

function isNamedToolChoice(value: unknown): boolean {
	return isRecord(value) && value.type === "function";
}

function shouldEnableGlmToolStream(body: Record<string, unknown>): boolean {
	return (
		body.stream === true && Array.isArray(body.tools) && body.tools.length > 0
	);
}

function translateThinkingToChatTemplateKwargs(
	body: Record<string, unknown>,
): void {
	const thinking = body.thinking;
	if (!isRecord(thinking)) return;
	if (thinking.type !== "enabled" && thinking.type !== "disabled") return;

	const current = isRecord(body.chat_template_kwargs)
		? body.chat_template_kwargs
		: {};
	body.chat_template_kwargs = {
		...current,
		enable_thinking: thinking.type === "enabled",
	};
	delete body.thinking;
}

// Qwen exposes its thinking switch two different ways depending on how it is
// served. Alibaba DashScope reads a TOP-LEVEL `enable_thinking`; a self-hosted
// OpenAI-compatible server (vLLM/SGLang) reads it from
// `chat_template_kwargs.enable_thinking` and silently ignores the top-level
// field. buildThinkingProviderOptions emits the top-level form (correct for
// DashScope); mirror it into chat_template_kwargs so self-hosted servers honor
// it too. Verified against a local vLLM: with only the top-level field a
// reasoning prompt still thinks (196 tokens); with the nested field it does not
// (2 tokens). Both endpoints ignore the form they don't use, so sending both is
// safe. Without this, "thinking off" is a silent no-op on self-hosted Qwen —
// the memory judge/consolidation and the main-chat thinking toggle all stay on.
function mirrorQwenThinkingToChatTemplate(body: Record<string, unknown>): void {
	if (typeof body.enable_thinking !== "boolean") return;
	const current = isRecord(body.chat_template_kwargs)
		? body.chat_template_kwargs
		: {};
	body.chat_template_kwargs = {
		...current,
		enable_thinking: body.enable_thinking,
	};
}

function normalizeDeepSeekReasoningEffort(body: Record<string, unknown>): void {
	if (typeof body.reasoning_effort !== "string") return;
	if (body.reasoning_effort === "high" || body.reasoning_effort === "max") {
		return;
	}
	body.reasoning_effort = body.reasoning_effort === "xhigh" ? "max" : "high";
}

function shouldForceKimiK27CodeThinking(
	provider: NormalChatModelRunCompatibilityProvider,
	behavior: AdapterBehavior,
): boolean {
	return behavior.family === "kimi" && isKimiK27CodeModel(provider);
}

function isKimiK27CodeModel(
	provider: NormalChatModelRunCompatibilityProvider,
): boolean {
	return providerModelIdentifiers(provider).some((modelId) =>
		/^kimi-k2\.7-code(?:-|$)/.test(modelId),
	);
}

function isMiniMaxM3Model(
	provider: NormalChatModelRunCompatibilityProvider,
): boolean {
	return providerModelIdentifiers(provider).some(
		(modelId) => modelId === "minimax-m3",
	);
}

function isLegacyDeepSeekReasonerModel(
	provider: NormalChatModelRunCompatibilityProvider,
): boolean {
	return providerModelIdentifiers(provider).some(
		(modelId) =>
			modelId === "deepseek-reasoner" || modelId.includes("reasoner"),
	);
}

function providerModelIdentifiers(
	provider: NormalChatModelRunCompatibilityProvider,
): string[] {
	return [provider.modelName, ...(provider.modelAliases ?? [])]
		.map(normalizeProviderSignal)
		.filter(Boolean);
}

function isGpt5ReasoningModel(modelName: string): boolean {
	return modelName.startsWith("gpt-5") && !modelName.startsWith("gpt-5-chat");
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// Resolve how a provider wants prior-turn tool activity replayed.
export function resolveHistoryToolMessagesMode(
	provider: NormalChatModelRunCompatibilityProvider,
): "native" | "flatten" {
	return resolveOpenAICompatibleProviderAdapterProfile(provider)
		.historyToolMessages;
}
