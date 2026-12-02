import { createHash } from "node:crypto";
import {
	APICallError,
	type FinishReason,
	generateText,
	type LanguageModelUsage,
	type ModelMessage,
	type OnStepFinishEvent,
	type PrepareStepFunction,
	type StopCondition,
	stepCountIs,
	streamText,
	type TextStreamPart,
	type ToolChoice,
	type ToolSet,
} from "ai";
import {
	createModelCapabilitySet,
	isModelCapabilitySupported,
	isModelCapabilityUnsupported,
	MODEL_CAPABILITY_KEYS,
	type ModelCapabilityKey,
	type ModelCapabilitySet,
} from "$lib/model-capabilities";
import { readModelImageInput } from "$lib/model-image-input";
import type { ModelId } from "$lib/model-types";
import type { ThinkingMode } from "$lib/reasoning-depth-types";
import {
	getMaxModelContext,
	type RuntimeConfig,
} from "$lib/server/config-store";
import type { ModelConfig } from "$lib/server/env";
import { ASK_USER_TOOL_NAME, isAskPauseOutput } from "$lib/shared/ask-user";
import type { NormalChatCompletion } from "$lib/shared/normal-chat-completion";
import { estimateTokenCount } from "$lib/utils/tokens";
import type { ProviderUsageSnapshot } from "../analytics";
import { providerAllowsPersonalData } from "../connections/host-locality";
import { DEFAULT_MODEL_MAX_RETRIES } from "../normal-chat-model-config";
import { normalizeOpenAICompatibleBaseUrl } from "../openai-compatible-url";
import { resolveProviderModelRuntimeDefaults } from "../provider-model-runtime-defaults";
import { listEnabledProviderModels } from "../provider-models";
import {
	decryptApiKey,
	getProviderByName,
	getProviderWithSecrets,
} from "../providers";
import {
	providerCanSeeImages,
	providerRunsLocally,
} from "../vision/provider-vision";
import {
	buildVisionPrepareStep,
	type StepImageQueue,
} from "../vision/step-images";
import { stripImageParts } from "../vision/turn-images";
import {
	type NormalChatCompletionDependencies,
	type NormalChatCompletionPolicy,
	type NormalChatContinuationSnapshot,
	runNormalChatCompletion,
} from "./completion";
import { toolCallRepairFunction } from "./completion-tools";
import { buildContextGuardPrepareStep } from "./context-guard";
import { cloneNormalChatContextValue } from "./continuation-codec";
import {
	isRetryableNormalChatFallbackError,
	resolveNormalChatFallbackTargetModelId,
} from "./failover";
import { createOpenAICompatibleProviderForNormalChatModelRun } from "./openai-compatible-provider";
import { resolveOpenAICompatibleProviderAdapterProfile } from "./provider-compatibility";
import { resolveModelCallSampling } from "./sampling";

export type {
	NormalChatAttemptPolicy,
	NormalChatCompletionPolicy,
	NormalChatContinuationSnapshot,
	NormalChatContinuationStep,
	NormalChatExecution,
} from "./completion";
export {
	parseNormalChatContinuation,
	serializeNormalChatContinuation,
} from "./continuation-codec";
export {
	createOpenAICompatibleProviderForNormalChatModelRun,
	type NormalChatOpenAICompatibleProviderConfig,
} from "./openai-compatible-provider";

const DEFAULT_MAX_TOOL_STEPS = 20;
type NormalChatModelRunProviderOptions = NonNullable<
	Parameters<typeof generateText>[0]["providerOptions"]
>;

function stagnantProgress(): StopCondition<ToolSet> {
	return ({ steps }) => {
		if (steps.length < 4) return false;

		const withToolResults = steps.filter(
			(s) => (s.toolResults?.length ?? 0) > 0,
		);
		if (withToolResults.length < 3) return false;

		const recent = withToolResults.slice(-3);

		const allToolNames = new Set(
			recent.flatMap((s) => s.toolCalls?.map((tc) => tc.toolName) ?? []),
		);
		if (allToolNames.size === 1 && withToolResults.length >= 5) {
			const recentToolCalls = recent.flatMap((s) => s.toolCalls ?? []);
			const uniqueArgs = new Set(
				recentToolCalls.map((tc) => JSON.stringify(tc.input ?? {})),
			);
			if (uniqueArgs.size === 1) {
				return true;
			}
		}

		const resultSizes = recent
			.flatMap(
				(s) =>
					s.toolResults?.map((tr) =>
						typeof tr.output === "string" ? tr.output.length : 0,
					) ?? [],
			)
			.filter((n) => n > 0);

		if (resultSizes.length >= 3) {
			const last3 = resultSizes.slice(-3);
			if (
				last3[0] > 0 &&
				last3.every((v, i) => i === 0 || v <= last3[i - 1] * 0.5)
			) {
				return true;
			}
		}

		return false;
	};
}

// `ask_user` pauses the reply: the run ends right after the step whose ask
// result is the pause marker, and the turn keeps what the run said and read so
// the answer can carry the same reply on. Only that result counts. `hasToolCall`
// would also stop on a call the schema refused or the tool declined, and the
// model must get its turn after those to fix the call or go on without asking.
function askedTheUser(): StopCondition<ToolSet> {
	return ({ steps }) => {
		const last = steps.at(-1);
		return (
			last?.toolResults?.some(
				(result) =>
					result.toolName === ASK_USER_TOOL_NAME &&
					isAskPauseOutput(result.output),
			) ?? false
		);
	};
}

// A run ends when the model stops calling tools: a step with no tool call is
// the SDK's own end of the loop. These conditions end it early, when the person
// is asked, when the calls stop getting anywhere, or when the step budget is spent.
function buildToolStopWhen(maxToolSteps: number): StopCondition<ToolSet>[] {
	return [askedTheUser(), stagnantProgress(), stepCountIs(maxToolSteps)];
}

// Forces a specific tool choice on the FIRST model step only (stepNumber is
// 0-indexed), leaving every later step's tool choice automatic. Used for a
// forced-web-search turn: the model must call research_web on step 1 (so it
// can't answer from parametric memory instead), but forcing it on every step
// would loop until the step budget is spent: a run ends on a step with no tool
// call, and a model made to call a tool on every step never takes one. Returns
// `undefined` when no tool choice needs forcing, so callers can pass this
// straight through to `prepareStep` without a null check.
function buildFirstStepOnlyPrepareStep(
	toolChoice: ToolChoice<ToolSet> | undefined,
): PrepareStepFunction<ToolSet> | undefined {
	if (!toolChoice) return undefined;
	return ({ stepNumber }) => (stepNumber === 0 ? { toolChoice } : {});
}

// Runs the given step functions in order for one step and merges what they
// return, each seeing the messages the ones before it left. A step that returns
// nothing leaves the step as it is. With one function it is that function, with
// none `undefined`, so a run without extra steps is the run it always was.
function composePrepareSteps(
	...steps: Array<PrepareStepFunction<ToolSet> | undefined>
): PrepareStepFunction<ToolSet> | undefined {
	const active = steps.filter(
		(step): step is PrepareStepFunction<ToolSet> => step !== undefined,
	);
	if (active.length <= 1) return active[0];
	return async (options) => {
		let merged: NonNullable<Awaited<ReturnType<PrepareStepFunction<ToolSet>>>> =
			{};
		let messages = options.messages;
		for (const step of active) {
			const result = await step({ ...options, messages });
			if (!result) continue;
			merged = { ...merged, ...result };
			if (result.messages) messages = result.messages;
		}
		return merged;
	};
}

// Every step function one attempt needs, built for the provider that attempt
// runs on: the forced first-step tool choice, the one that hands the model
// the pictures a tool queued (the photos tool's Immich thumbnails), and the
// context guard, which shrinks what those produced if the step would not fit
// the provider's window. The picture step asks THIS attempt's provider whether
// it can see and whether it runs on the person's own box, whatever the model
// before it could do: a fallback that cannot see gets the label and a note in
// place of the pixels, and pictures cleared for the box only (the person keeps
// connector data local) are sent to a fallback on another host neither as
// pixels nor with the photos' names (vision/AGENTS.md, Failover).
//
// The guard is composed THIRD, so it only ever shrinks the messages the two
// steps before it produced; the attempt's own numbers (`maxModelContext` from
// the provider, the effective output limit and the system prompt cost) are
// handed in rather than read from the run params inside it.
function buildAttemptPrepareStep(params: {
	provider: NormalChatModelRunProvider;
	firstStepToolChoice?: ToolChoice<ToolSet>;
	stepImages?: StepImageQueue;
	maxOutputTokens?: number;
	systemPromptTokens?: number;
}): PrepareStepFunction<ToolSet> | undefined {
	const providerCanSee = providerCanSeeImages(params.provider);
	if (params.stepImages)
		params.stepImages.visionAttempt = { canSee: providerCanSee };
	return composePrepareSteps(
		buildFirstStepOnlyPrepareStep(params.firstStepToolChoice),
		params.stepImages
			? buildVisionPrepareStep({
					queue: params.stepImages,
					providerCanSee,
					providerIsLocal: providerRunsLocally(params.provider),
				})
			: undefined,
		buildContextGuardPrepareStep({
			maxModelContext: params.provider.maxModelContext,
			maxOutputTokens: params.maxOutputTokens,
			systemPromptTokens: params.systemPromptTokens,
		}),
	);
}

type NormalChatReasoningEffort = NonNullable<ModelConfig["reasoningEffort"]>;
type NormalChatThinkingType = NonNullable<ModelConfig["thinkingType"]>;

export type NormalChatModelRunProvider = {
	id: string;
	modelId?: ModelId;
	name: string;
	displayName: string;
	baseUrl: string;
	keepsNoData?: boolean;
	modelName: string;
	modelAliases?: string[];
	apiKey: string;
	requestTimeoutMs?: number;
	maxOutputTokens?: number;
	maxModelContext?: number;
	compactionUiThreshold?: number;
	targetConstructedContext?: number;
	reasoningEffort?: NormalChatReasoningEffort;
	thinkingType?: NormalChatThinkingType;
	capabilities?: ModelCapabilitySet;
	iconUrl?: string | null;
};

type BuiltinNormalChatModelConfig = Pick<
	ModelConfig,
	| "baseUrl"
	| "apiKey"
	| "modelName"
	| "displayName"
	| "maxTokens"
	| "reasoningEffort"
	| "thinkingType"
>;

type NormalChatModelRunRuntimeConfig = {
	model1: BuiltinNormalChatModelConfig;
	model2: BuiltinNormalChatModelConfig;
};

export type NormalChatModelRunBaseParams = {
	/** Normal Chat only. Omit to preserve generic model-run behavior. */
	completionPolicy?: NormalChatCompletionPolicy;
	provider: NormalChatModelRunProvider;
	modelId?: ModelId;
	runtimeConfig?: RuntimeConfig;
	messages: ModelMessage[];
	system?: string;
	headers?: Record<string, string | undefined>;
	providerOptions?: NormalChatModelRunProviderOptions;
	resolveProviderOptions?: (
		provider: NormalChatModelRunProvider,
	) => NormalChatModelRunProviderOptions | undefined;
	abortSignal?: AbortSignal;
	fetch?: typeof fetch;
	maxRetries?: number;
	maxOutputTokens?: number | null;
};

// What the turn does to an attempt's messages: given the ones the attempt would
// be sent and the provider it runs on, it returns the ones to send.
type NormalChatModelRunMessageGate = (
	messages: ModelMessage[],
	provider: NormalChatModelRunProvider,
) => ModelMessage[];

export type PlainNormalChatModelRunParams = NormalChatModelRunBaseParams & {
	tools?: ToolSet;
	toolChoice?: ToolChoice<ToolSet>;
	// Forces this tool choice on the first model step only (see
	// buildFirstStepOnlyPrepareStep); every later step's tool choice stays
	// automatic. Distinct from `toolChoice`, which (when set) applies to
	// every step for the run's whole lifetime.
	firstStepToolChoice?: ToolChoice<ToolSet>;
	// The turn's pictures a tool queued for the model to see (the photos tool's
	// Immich thumbnails). A tool result reaches the model as text, so each
	// attempt hands them over in a user message that follows the result, in the
	// next step, built for the model that attempt runs on (see
	// buildAttemptPrepareStep). Only used with `tools`.
	stepImages?: StepImageQueue;
	maxToolSteps?: number;
	stopWhen?: StopCondition<ToolSet> | Array<StopCondition<ToolSet>>;
	// The turn's own rule for what each attempt may be sent, applied after the
	// pictures a model that cannot see are taken out. Every attempt, the first
	// and each failover, is rebuilt from the original `messages` through it with
	// the provider that attempt runs on, so the rule is decided per provider and
	// never once for the run (see messagesForAttempt).
	gateMessagesForAttempt?: NormalChatModelRunMessageGate;
};

export type StreamingNormalChatModelRunParams = NormalChatModelRunBaseParams & {
	tools?: ToolSet;
	toolChoice?: ToolChoice<ToolSet>;
	// See PlainNormalChatModelRunParams.firstStepToolChoice.
	firstStepToolChoice?: ToolChoice<ToolSet>;
	// See PlainNormalChatModelRunParams.stepImages.
	stepImages?: StepImageQueue;
	maxToolSteps?: number;
	stopWhen?: StopCondition<ToolSet> | Array<StopCondition<ToolSet>>;
	firstOutputTimeoutMs?: number | null;
	// Called as each step of an attempt finishes, with everything that attempt
	// has said and read so far (the SDK's cumulative `response.messages`, tool
	// results whole). A reply that pauses on `ask_user` is carried on from the
	// last call. A failover starts its next attempt's messages afresh, so the
	// last call holds the final attempt's alone.
	onStepMessages?: (messages: ModelMessage[]) => void;
	// See PlainNormalChatModelRunParams.gateMessagesForAttempt.
	gateMessagesForAttempt?: NormalChatModelRunMessageGate;
};

export type PlainNormalChatModelRunResult = {
	completion?: NormalChatCompletion;
	continuation?: NormalChatContinuationSnapshot;
	text: string;
	finishReason: FinishReason;
	usage: NormalChatModelRunUsage;
	model: {
		modelId: string;
		providerId: string;
		providerName: string;
		displayName: string;
		requestedModelName: string;
		responseModelName: string;
	};
};

export type PreparedNormalChatCompletionRun = {
	runPlain(): Promise<PlainNormalChatModelRunResult>;
	stream(): AsyncIterable<StreamingNormalChatModelRunEvent>;
	getSnapshot(): NormalChatContinuationSnapshot | null;
};

/** A single-use prepared run owns either transport. Reusing it can never restart tools. */
export function prepareNormalChatCompletionRun(
	params: StreamingNormalChatModelRunParams & {
		completionPolicy: NormalChatCompletionPolicy;
	},
): PreparedNormalChatCompletionRun {
	let mode: "plain" | "stream" | null = null;
	let plain: Promise<PlainNormalChatModelRunResult> | undefined;
	let snapshot = params.completionPolicy.continuation
		? cloneNormalChatContextValue(params.completionPolicy.continuation)
		: null;
	const owned = {
		...params,
		completionPolicy: {
			...params.completionPolicy,
			onSnapshot: (next: NormalChatContinuationSnapshot) => {
				snapshot = next;
				params.completionPolicy.onSnapshot?.(next);
			},
		},
	};
	return {
		runPlain() {
			if (mode === "stream")
				throw new Error("Prepared model run already uses streaming transport");
			if (plain) return plain;
			mode = "plain";
			plain = runPlainNormalChatModelRun(owned);
			return plain;
		},
		stream() {
			if (mode) throw new Error("Prepared model run was already consumed");
			mode = "stream";
			return runStreamingNormalChatModelRun(owned);
		},
		getSnapshot: () =>
			snapshot ? cloneNormalChatContextValue(snapshot) : null,
	};
}

export type NormalChatModelRunUsage = {
	reasoningTokens?: number;
	inputTokens: number | undefined;
	outputTokens: number | undefined;
	totalTokens: number | undefined;
	cachedInputTokens?: number;
	cacheHitTokens?: number;
	cacheMissTokens?: number;
	// Input tokens of the last model step only. inputTokens sums every step
	// of a tool loop; this stays the size of the final prompt.
	lastStepInputTokens?: number;
};

export type NormalChatModelRunModelMetadata = {
	modelId: string;
	providerId: string;
	providerName: string;
	displayName: string;
	requestedModelName: string;
	responseModelName: string;
};

export type StreamingNormalChatModelRunEvent =
	| {
			type: "text_delta";
			text: string;
	  }
	| {
			type: "reasoning_delta";
			text: string;
	  }
	| {
			type: "tool_call";
			callId: string;
			toolName: string;
			input: unknown;
	  }
	| {
			type: "tool_result";
			callId: string;
			toolName: string;
			output: unknown;
	  }
	| {
			type: "tool_error";
			callId: string;
			toolName: string;
			error: string;
	  }
	| {
			type: "usage";
			usage: NormalChatModelRunUsage;
	  }
	| {
			type: "finish";
			stepCount?: number;
			lastStepOutputTokens?: number;
			droppedToolCalls?: number;
			finishReason: FinishReason;
			rawFinishReason: string | undefined;
			model: NormalChatModelRunModelMetadata;
	  }
	| {
			type: "error";
			error: string;
	  };

type StreamingNormalChatModelRunAttemptEvent =
	| StreamingNormalChatModelRunEvent
	| {
			type: "internal_error";
			error: string;
			rawError: unknown;
	  };

export async function resolveNormalChatModelRunProvider(
	modelId: string,
	runtimeConfig?: NormalChatModelRunRuntimeConfig,
): Promise<NormalChatModelRunProvider> {
	if (modelId === "model1" || modelId === "model2") {
		const newProvider = await resolveBuiltinFromNewProvidersTable(modelId);
		if (newProvider) return newProvider;

		if (!runtimeConfig) {
			throw new Error(
				`Normal Chat Model Run runtime config is required for ${modelId}`,
			);
		}
		return builtinModelRunProvider(modelId, runtimeConfig[modelId]);
	}

	const newProvider = await resolveBuiltinFromNewProvidersTable(modelId);
	if (newProvider) return newProvider;

	throw new Error(`Normal Chat Model Run provider not found: ${modelId}`);
}

async function resolveBuiltinFromNewProvidersTable(
	name: string,
): Promise<NormalChatModelRunProvider | null> {
	// Handle composite ID format: provider:<provider-uuid>:<model-uuid>
	const providerModelIdParts = name.startsWith("provider:")
		? name.split(":")
		: null;
	if (providerModelIdParts && providerModelIdParts.length >= 3) {
		const providerId = providerModelIdParts[1];
		const modelId = providerModelIdParts[2];
		const provider = await getProviderWithSecrets(providerId);
		if (provider?.enabled) {
			const models = await listEnabledProviderModels(provider.id);
			const model = models.find((m) => m.id === modelId);
			if (!model) return null;
			return buildProviderModelRunConfig(
				provider,
				model,
				providerModelRunId(provider.id, model),
			);
		}
		return null;
	}

	if (providerModelIdParts && providerModelIdParts.length === 2) {
		const providerId = providerModelIdParts[1];
		const provider = await getProviderWithSecrets(providerId);
		if (provider?.enabled) {
			const models = await listEnabledProviderModels(provider.id);
			const model = models[0];
			if (!model) return null;

			return buildProviderModelRunConfig(provider, model, name as ModelId);
		}
	}

	// Legacy format: provider:<provider-name> or bare name
	const provider = await getProviderByName(name);
	if (!provider?.enabled) return null;

	const models = await listEnabledProviderModels(provider.id);
	const model = models[0];
	if (!model) return null;

	const providerWithSecrets = await getProviderWithSecrets(provider.id);
	if (!providerWithSecrets) return null;

	return buildProviderModelRunConfig(
		providerWithSecrets,
		model,
		providerModelRunId(providerWithSecrets.id, model),
	);
}

function providerModelRunId(
	providerId: string,
	model: Awaited<ReturnType<typeof listEnabledProviderModels>>[number],
): ModelId {
	return model.id
		? (`provider:${providerId}:${model.id}` as ModelId)
		: (`provider:${providerId}` as ModelId);
}

function buildProviderModelRunConfig(
	providerWithSecrets: NonNullable<
		Awaited<ReturnType<typeof getProviderWithSecrets>>
	>,
	model: Awaited<ReturnType<typeof listEnabledProviderModels>>[number],
	modelId?: ModelId,
): NormalChatModelRunProvider {
	const runtimeDefaults = resolveProviderModelRuntimeDefaults(model);
	const aliases =
		Array.isArray(model.aliases) && model.aliases.length > 0
			? model.aliases
			: null;

	return {
		id: providerWithSecrets.id,
		...(modelId ? { modelId } : {}),
		name: providerWithSecrets.name,
		displayName: model.displayName ?? providerWithSecrets.displayName,
		iconUrl: providerWithSecrets.iconAssetId
			? `/api/campaign-assets/${encodeURIComponent(
					providerWithSecrets.iconAssetId,
				)}/content`
			: null,
		baseUrl: normalizeOpenAICompatibleBaseUrl(providerWithSecrets.baseUrl),
		keepsNoData: providerWithSecrets.keepsNoData,
		modelName: model.name,
		...(aliases ? { modelAliases: aliases } : {}),
		apiKey: decryptApiKey(
			providerWithSecrets.apiKeyEncrypted,
			providerWithSecrets.apiKeyIv,
		),
		...runtimeDefaults,
		...(() => {
			const caps = parseProviderModelCapabilities(model.capabilitiesJson);
			return caps ? { capabilities: caps } : {};
		})(),
	};
}

function parseProviderModelCapabilities(
	json: string,
): ModelCapabilitySet | undefined {
	if (!json || json === "{}") return undefined;
	try {
		const parsed: unknown = JSON.parse(json);
		if (typeof parsed !== "object" || parsed === null) return undefined;

		const entries = MODEL_CAPABILITY_KEYS.filter(
			(key) => key in (parsed as Record<string, unknown>),
		);
		if (entries.length === 0) return undefined;

		return withStoredImageInput(
			createModelCapabilitySet(
				Object.fromEntries(
					entries.map((key) => [key, (parsed as Record<string, unknown>)[key]]),
				),
			),
			json,
		);
	} catch {
		return undefined;
	}
}

// "Can see images" is the one capability two readers decide on: the admin form
// and the model list read the stored entry with modelCanSeeImages
// (model-image-input.ts), and a chat turn reads the provider built here. The
// strict builder above only understands the status object a probe writes, so an
// entry saved as "detected", as a bare true or as an object without a state
// would read as unknown here and as ticked there (and the reverse for a state
// that its own supported value contradicts). The image entry therefore takes the
// admin's reading: readModelImageInput, which modelCanSeeImages takes its yes
// from, with all three of its answers, a yes, an explicit no and nothing said.
// (The boolean would turn the last two into one, and a whole capability set that
// knows nothing about images must stay unknown.) Every other key keeps the
// strict reading: a string or a bare boolean there has always read as unknown,
// and the tools fallback depends on it.
function withStoredImageInput(
	capabilities: ModelCapabilitySet,
	json: string,
): ModelCapabilitySet {
	const stored = readModelImageInput(json);
	if (capabilities.imageMessageParts.supported === stored) return capabilities;
	return {
		...capabilities,
		imageMessageParts: createModelCapabilitySet({
			imageMessageParts:
				stored === null
					? { state: "unknown", source: capabilities.imageMessageParts.source }
					: {
							state: "manual_override",
							supported: stored,
							source: "manual_override",
						},
		}).imageMessageParts,
	};
}

function builtinModelRunProvider(
	modelId: "model1" | "model2",
	modelConfig: BuiltinNormalChatModelConfig,
): NormalChatModelRunProvider {
	if (!modelConfig.baseUrl || !modelConfig.modelName) {
		throw new Error(`Normal Chat Model Run ${modelId} is not configured`);
	}
	return {
		id: modelId,
		modelId,
		name: modelId,
		displayName: modelConfig.displayName,
		baseUrl: normalizeOpenAICompatibleBaseUrl(modelConfig.baseUrl),
		modelName: modelConfig.modelName,
		apiKey: modelConfig.apiKey,
		maxOutputTokens:
			typeof modelConfig.maxTokens === "number"
				? modelConfig.maxTokens
				: undefined,
		...(modelConfig.reasoningEffort
			? { reasoningEffort: modelConfig.reasoningEffort }
			: {}),
		...(modelConfig.thinkingType
			? { thinkingType: modelConfig.thinkingType }
			: {}),
	};
}

export function buildNormalChatModelRunProviderOptions(
	provider: NormalChatModelRunProvider,
	thinkingMode: ThinkingMode | undefined,
): NormalChatModelRunProviderOptions | undefined {
	if (isCapabilityUnsupported(provider, "reasoningControls")) return undefined;

	const adapterProfile =
		resolveOpenAICompatibleProviderAdapterProfile(provider);
	const options = adapterProfile.buildProviderOptions(provider, thinkingMode);
	if (Object.keys(options).length === 0) return undefined;

	return { [provider.name]: options };
}

function isCapabilityUnsupported(
	provider: NormalChatModelRunProvider,
	capability: ModelCapabilityKey,
): boolean {
	return isModelCapabilityUnsupported(provider.capabilities, capability);
}

function isCapabilitySupported(
	provider: NormalChatModelRunProvider,
	capability: ModelCapabilityKey,
): boolean {
	return isModelCapabilitySupported(provider.capabilities, capability);
}

function assertCapabilitySupported(params: {
	provider: NormalChatModelRunProvider;
	capability: ModelCapabilityKey;
	requirement: string;
}): void {
	if (!isCapabilityUnsupported(params.provider, params.capability)) return;

	throw new Error(
		`Normal Chat Model Run provider does not support required ${params.requirement}: ${params.provider.displayName}`,
	);
}

function assertNormalChatModelRunCapabilities(params: {
	provider: NormalChatModelRunProvider;
	streaming: boolean;
	tools?: ToolSet;
}): void {
	assertCapabilitySupported({
		provider: params.provider,
		capability: "chat",
		requirement: "chat",
	});

	if (params.streaming) {
		assertCapabilitySupported({
			provider: params.provider,
			capability: "streaming",
			requirement: "streaming",
		});
	}

	if (params.tools && Object.keys(params.tools).length > 0) {
		assertCapabilitySupported({
			provider: params.provider,
			capability: "tools",
			requirement: "tools",
		});
	}
}

function createNormalChatOpenAICompatibleProvider(params: {
	provider: NormalChatModelRunProvider;
	fetch?: typeof fetch;
}) {
	return createOpenAICompatibleProviderForNormalChatModelRun({
		provider: params.provider,
		fetch: params.fetch,
		includeUsage: !isCapabilityUnsupported(params.provider, "usageReporting"),
	});
}

type NormalChatModelRunPromptCacheContext = {
	provider: NormalChatModelRunProvider;
	modelId?: string;
	messages: ModelMessage[];
	system?: string;
	tools?: ToolSet;
	toolChoice?: ToolChoice<ToolSet>;
};

type NormalChatModelRunProviderOptionAttemptContext = {
	modelId?: string;
	messages?: ModelMessage[];
	system?: string;
	tools?: ToolSet;
	toolChoice?: ToolChoice<ToolSet>;
};

type NormalChatModelRunProviderAttemptParams = NormalChatModelRunBaseParams & {
	tools?: ToolSet;
	toolChoice?: ToolChoice<ToolSet>;
};

function asNumber(value: unknown): number | undefined {
	if (typeof value !== "number") return undefined;
	if (!Number.isFinite(value)) return undefined;
	return Math.max(0, value);
}

function stableProviderOptionsObject(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function normalizePromptShape(content: unknown): string {
	if (typeof content === "string") return "string";
	if (typeof content === "undefined") return "none";
	if (Array.isArray(content)) {
		const partKinds = content
			.map((part) =>
				part &&
				typeof part === "object" &&
				"type" in (part as Record<string, unknown>)
					? String((part as Record<string, unknown>).type ?? "other")
					: "other",
			)
			.join("|");
		return `array(${partKinds})`;
	}
	if (content && typeof content === "object") return "object";
	return "unknown";
}

function summarizeModelMessage(message: unknown): Record<string, unknown> {
	if (!message || typeof message !== "object" || Array.isArray(message)) {
		return { kind: "non-object" };
	}
	const record = message as Record<string, unknown>;
	const hasName = (value: unknown): value is { name: unknown } =>
		typeof value === "object" && value !== null && "name" in value;
	const role = typeof record.role === "string" ? record.role : "unknown";
	const toolCalls = Array.isArray(record.tool_calls)
		? record.tool_calls.map((toolCall) =>
				toolCall && typeof toolCall === "object"
					? (toolCall as Record<string, unknown>).function &&
						hasName((toolCall as Record<string, unknown>).function)
						? String(
								(
									(toolCall as Record<string, unknown>).function as Record<
										string,
										unknown
									>
								).name ?? "unknown",
							)
						: "tool-call"
					: "tool-call",
			)
		: [];

	return {
		role,
		content: normalizePromptShape(record.content),
		toolCallCount: toolCalls.length,
		toolChoiceCount: toolCalls.length,
		toolNames:
			toolCalls.length > 0 ? [...new Set(toolCalls)].sort().slice(0, 8) : [],
		isToolMessage: role === "tool",
	};
}

function summarizeSystemPrompt(system: unknown): string {
	if (system === undefined) return "absent";
	if (typeof system === "string") return "string";
	if (typeof system === "object" && Array.isArray(system))
		return `array:${normalizePromptShape(system)}`;
	if (typeof system === "object") return "object";
	return "unknown";
}

function buildPromptCacheKey(
	context: NormalChatModelRunPromptCacheContext,
): string {
	const modelId =
		context.modelId ??
		context.provider.modelId ??
		context.provider.id ??
		"provider-unknown";
	const roleCounts: Record<string, number> = {};
	for (const message of context.messages) {
		if (!message || typeof message !== "object" || Array.isArray(message)) {
			continue;
		}
		const role =
			typeof (message as Record<string, unknown>).role === "string"
				? String((message as Record<string, unknown>).role)
				: "unknown";
		roleCounts[role] = (roleCounts[role] ?? 0) + 1;
	}
	const sortedRoleCounts = Object.keys(roleCounts)
		.sort()
		.map((key) => `${key}:${roleCounts[key]}`)
		.join(",");
	const toolChoice = (() => {
		if (!context.toolChoice) return "unset";
		if (typeof context.toolChoice === "string") {
			return context.toolChoice;
		}
		if (typeof context.toolChoice === "object") {
			if (
				typeof (context.toolChoice as { toolName?: unknown }).toolName ===
				"string"
			) {
				return `tool:${String((context.toolChoice as { toolName: string }).toolName)}`;
			}
			return String((context.toolChoice as { type?: unknown }).type ?? "unset");
		}
		return "unset";
	})();
	const toolKeys = context.tools ? Object.keys(context.tools).sort() : [];
	const seed = {
		providerId: context.provider.id,
		providerName: context.provider.name,
		providerModelId: modelId,
		modelName: context.provider.modelName,
		system: summarizeSystemPrompt(context.system),
		roleCounts: sortedRoleCounts,
		messageCount: context.messages.length,
		messageShapes: context.messages.map((message) =>
			summarizeModelMessage(message),
		),
		toolKeys,
		toolChoice,
	};
	return createHash("sha256")
		.update(JSON.stringify(seed))
		.digest("hex")
		.slice(0, 32);
}

function resolvePromptCacheOptionsNamespace(
	provider: NormalChatModelRunProvider,
): "openai" | "fireworks" | null {
	if (
		resolveOpenAICompatibleProviderAdapterProfile(provider).family === "openai"
	) {
		return "openai";
	}
	if (isFireworksPromptCacheProvider(provider)) {
		return "fireworks";
	}
	return null;
}

function isFireworksPromptCacheProvider(
	provider: NormalChatModelRunProvider,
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

function withPromptCacheOption(
	context: NormalChatModelRunPromptCacheContext,
	options?: NormalChatModelRunProviderOptions,
): NormalChatModelRunProviderOptions | undefined {
	const namespace = resolvePromptCacheOptionsNamespace(context.provider);
	if (!namespace) return options;

	const promptCacheKey = buildPromptCacheKey(context);
	if (!promptCacheKey) return options;

	const normalizedOptions = stableProviderOptionsObject(options);
	const providerOptions = stableProviderOptionsObject(
		normalizedOptions[namespace],
	);
	const existingPromptCacheKey =
		providerOptions.promptCacheKey ?? providerOptions.prompt_cache_key;
	if (
		typeof existingPromptCacheKey === "string" &&
		existingPromptCacheKey.length > 0
	) {
		return options;
	}

	return {
		...normalizedOptions,
		[namespace]: {
			...providerOptions,
			promptCacheKey,
		},
	} as NormalChatModelRunProviderOptions;
}

function mapInputTokenDetails(usage: LanguageModelUsage): {
	cacheReadTokens?: number;
	cacheWriteTokens?: number;
	cacheMissTokens?: number;
	hasCacheContext: boolean;
} {
	const raw = stableProviderOptionsObject(
		(usage as LanguageModelUsage & { raw?: unknown }).raw,
	);
	const rawPromptTokenDetails = stableProviderOptionsObject(
		raw.prompt_tokens_details,
	);
	const rawCacheHitTokens = asNumber(
		raw.prompt_cache_hit_tokens ??
			raw.promptCacheHitTokens ??
			rawPromptTokenDetails.cached_tokens ??
			rawPromptTokenDetails.cachedTokens,
	);
	const rawCacheMissTokens = asNumber(
		raw.prompt_cache_miss_tokens ?? raw.promptCacheMissTokens,
	);
	const details = usage.inputTokenDetails as
		| {
				cacheReadTokens?: number;
				cacheWriteTokens?: number;
				noCacheTokens?: number;
		  }
		| undefined;
	const detailCacheReadTokens = asNumber(details?.cacheReadTokens);
	const detailCacheWriteTokens = asNumber(details?.cacheWriteTokens);
	const detailNoCacheTokens = asNumber(details?.noCacheTokens);
	const cacheReadTokens = detailCacheReadTokens ?? rawCacheHitTokens;
	const cacheWriteTokens = detailCacheWriteTokens;
	const cacheMissTokens = rawCacheMissTokens ?? detailNoCacheTokens;
	const hasRawCacheContext =
		rawCacheHitTokens !== undefined || rawCacheMissTokens !== undefined;
	const hasPositiveGenericCacheContext =
		(cacheReadTokens !== undefined && cacheReadTokens > 0) ||
		(cacheWriteTokens !== undefined && cacheWriteTokens > 0);

	return {
		cacheReadTokens,
		cacheWriteTokens,
		cacheMissTokens,
		hasCacheContext: hasRawCacheContext || hasPositiveGenericCacheContext,
	};
}

function mapCachedPromptTokensFromProviderMetadata(providerMetadata: unknown): {
	cachedInputTokens?: number;
	cacheHitTokens?: number;
	cacheMissTokens?: number;
} {
	const metadata = stableProviderOptionsObject(providerMetadata);
	const openaiMetadata = stableProviderOptionsObject(metadata.openai);
	const sharedOpenAiMetadata = stableProviderOptionsObject(
		openaiMetadata.openai,
	);
	const cachedPromptTokens = asNumber(
		openaiMetadata.cachedPromptTokens ??
			openaiMetadata.cached_prompt_tokens ??
			sharedOpenAiMetadata.cached_prompt_tokens ??
			openaiMetadata.cachedTokens ??
			sharedOpenAiMetadata.cachedTokens,
	);
	if (cachedPromptTokens === undefined) return {};

	return {
		cachedInputTokens: cachedPromptTokens,
		cacheHitTokens: cachedPromptTokens,
	};
}

export function mapUsage(
	usage: LanguageModelUsage,
	providerMetadata?: unknown,
): NormalChatModelRunUsage {
	const inputTokenDetails = mapInputTokenDetails(usage);
	const providerMetadataCachedPromptTokens =
		mapCachedPromptTokensFromProviderMetadata(providerMetadata);
	const cacheReadTokens = asNumber(inputTokenDetails.cacheReadTokens);
	const cacheWriteTokens = asNumber(inputTokenDetails.cacheWriteTokens);
	const cacheMissTokens = asNumber(inputTokenDetails.cacheMissTokens);
	const cacheHitTokens =
		cacheReadTokens !== undefined
			? cacheReadTokens
			: providerMetadataCachedPromptTokens.cacheHitTokens;
	const cachedInputTokens = (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0);
	const hasCacheContext =
		inputTokenDetails.hasCacheContext ||
		providerMetadataCachedPromptTokens.cacheMissTokens !== undefined ||
		providerMetadataCachedPromptTokens.cacheHitTokens !== undefined ||
		providerMetadataCachedPromptTokens.cachedInputTokens !== undefined;

	const resolvedCachedInputTokens =
		hasCacheContext &&
		(cacheReadTokens !== undefined || cacheWriteTokens !== undefined)
			? cachedInputTokens
			: providerMetadataCachedPromptTokens.cachedInputTokens;
	const resolvedCacheMissTokens =
		hasCacheContext && cacheMissTokens !== undefined
			? cacheMissTokens
			: providerMetadataCachedPromptTokens.cacheMissTokens;
	const resolvedCacheHitTokens =
		cacheHitTokens !== undefined
			? cacheHitTokens
			: providerMetadataCachedPromptTokens.cacheHitTokens;

	return {
		inputTokens: usage.inputTokens,
		outputTokens: usage.outputTokens,
		totalTokens: usage.totalTokens,
		...(resolvedCachedInputTokens !== undefined
			? { cachedInputTokens: resolvedCachedInputTokens }
			: {}),
		...(resolvedCacheHitTokens !== undefined
			? { cacheHitTokens: resolvedCacheHitTokens }
			: {}),
		...(resolvedCacheMissTokens !== undefined
			? { cacheMissTokens: resolvedCacheMissTokens }
			: {}),
	};
}

export function mapNormalChatModelRunUsageToProviderSnapshot(
	usage: NormalChatModelRunUsage,
): ProviderUsageSnapshot | null {
	const hasUsage =
		typeof usage.inputTokens === "number" ||
		typeof usage.outputTokens === "number" ||
		typeof usage.totalTokens === "number" ||
		typeof usage.cachedInputTokens === "number" ||
		typeof usage.cacheHitTokens === "number" ||
		typeof usage.cacheMissTokens === "number";
	if (!hasUsage) return null;

	return {
		promptTokens: usage.inputTokens,
		completionTokens: usage.outputTokens,
		totalTokens: usage.totalTokens,
		cachedInputTokens: usage.cachedInputTokens,
		cacheHitTokens: usage.cacheHitTokens,
		cacheMissTokens: usage.cacheMissTokens,
		lastStepPromptTokens: usage.lastStepInputTokens,
		source: "provider",
	};
}

function modelMetadata(
	provider: NormalChatModelRunProvider,
	responseModelName: string,
	modelId = provider.modelId ?? provider.id,
): NormalChatModelRunModelMetadata {
	return {
		modelId,
		providerId: provider.id,
		providerName: provider.name,
		displayName: provider.displayName,
		requestedModelName: provider.modelName,
		responseModelName,
	};
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === "string") return error;
	return "Unknown Normal Chat Model Run stream error";
}

function serializedErrorText(error: unknown): string {
	const parts = [];
	if (error instanceof Error) parts.push(error.message);
	if (typeof error === "string") parts.push(error);
	if (APICallError.isInstance(error)) {
		if (error.responseBody) parts.push(error.responseBody);
		if (error.data) parts.push(JSON.stringify(error.data));
	}
	return parts.join("\n").toLowerCase();
}

function combineAbortSignals(
	...signals: Array<AbortSignal | undefined>
): AbortSignal | undefined {
	const activeSignals = signals.filter((signal): signal is AbortSignal =>
		Boolean(signal),
	);
	if (activeSignals.length === 0) return undefined;
	if (activeSignals.length === 1) return activeSignals[0];
	return AbortSignal.any(activeSignals);
}

function createProviderAttemptAbortSignal(params: {
	abortSignal?: AbortSignal;
	provider: NormalChatModelRunProvider;
}): AbortSignal | undefined {
	const timeoutSignal =
		typeof params.provider.requestTimeoutMs === "number" &&
		Number.isFinite(params.provider.requestTimeoutMs) &&
		params.provider.requestTimeoutMs > 0
			? AbortSignal.timeout(params.provider.requestTimeoutMs)
			: undefined;
	return combineAbortSignals(params.abortSignal, timeoutSignal);
}

function createFirstOutputTimeoutError(): Error {
	return new Error("Timed out waiting for first visible upstream output");
}

function createModelAttemptTimeoutError(): Error {
	return new Error(
		"Provider request timed out before configured failover threshold",
	);
}

async function resolveFirstOutputTimeoutMs(
	params: StreamingNormalChatModelRunParams,
	currentModelId: string,
	allowFallbackAttempt: boolean,
	originalModelId: string,
	skipPerModelFallback: boolean,
): Promise<number | null> {
	if (!allowFallbackAttempt) return null;

	if (params.firstOutputTimeoutMs !== undefined) {
		if (params.firstOutputTimeoutMs === null) return null;
		const effective = params.firstOutputTimeoutMs;
		if (!params.runtimeConfig || effective <= 0) return effective;
		const resolved = Math.min(params.runtimeConfig.requestTimeoutMs, effective);
		console.warn("[NORMAL_CHAT_MODEL] first-output timeout adjusted", {
			baseMs: params.firstOutputTimeoutMs,
			resolvedMs: resolved,
			modelId: currentModelId,
		});
		return resolved;
	}
	if (!params.runtimeConfig) return null;
	const fallbackTarget = await resolveNormalChatFallbackTargetModelId(
		originalModelId as ModelId,
		params.runtimeConfig,
		{ skipPerModelFallback },
	);
	// The timer exists so that a silent provider can be left for another one. An
	// attempt that is already on the last provider of the chain has none to be
	// left for: the timer would only turn a slow answer into a failure (the plain
	// loop never armed it there either).
	if (!fallbackTarget || fallbackTarget === currentModelId) return null;
	const effective = Math.max(
		1000,
		params.runtimeConfig.modelTimeoutFailoverTimeoutMs,
	);
	const resolved = Math.min(params.runtimeConfig.requestTimeoutMs, effective);
	console.warn("[NORMAL_CHAT_MODEL] first-output timeout adjusted", {
		baseMs: effective,
		resolvedMs: resolved,
		modelId: currentModelId,
	});
	return resolved;
}

function requestContainsToolResult(error: unknown): boolean {
	if (!APICallError.isInstance(error)) return false;
	return (JSON.stringify(error.requestBodyValues) ?? "").includes(
		'"role":"tool"',
	);
}

function isUnsupportedToolsRequestError(error: unknown): boolean {
	if (!APICallError.isInstance(error)) return false;
	if (error.statusCode !== 400 && error.statusCode !== 422) return false;
	if (requestContainsToolResult(error)) return false;

	const text = serializedErrorText(error);
	const referencesTools =
		/\btools?\b/.test(text) ||
		/\btool_choice\b/.test(text) ||
		/\btool calls?\b/.test(text) ||
		/\bfunctions?\b/.test(text);
	const rejectsRequestShape =
		/unsupported/.test(text) ||
		/not supported/.test(text) ||
		/unknown field/.test(text) ||
		/unrecognized field/.test(text) ||
		/unexpected field/.test(text) ||
		/invalid field/.test(text) ||
		/schema/.test(text) ||
		/property/.test(text);

	return referencesTools && rejectsRequestShape;
}

// A model that cannot see is never sent a picture, whichever attempt it is
// (vision/AGENTS.md, Failover): the primary may be ticked "Can see images" and
// the fallback it fails over to not, or be a cloud model nobody ticked. Both the
// plain loop and the streaming failover build every attempt's messages here,
// from the original messages each time, and then hand them to the turn's gate
// (if it gave one) with the provider the attempt runs on.
function messagesForAttempt(
	messages: ModelMessage[],
	provider: NormalChatModelRunProvider,
	gate?: NormalChatModelRunMessageGate,
): ModelMessage[] {
	const stripped = providerCanSeeImages(provider)
		? messages
		: stripImageParts(messages);
	return gate ? gate(stripped, provider) : stripped;
}

export async function runPlainNormalChatModelRun(
	params: PlainNormalChatModelRunParams,
): Promise<PlainNormalChatModelRunResult> {
	if (params.completionPolicy) {
		const run = createCompletionRun(
			{ ...params, completionPolicy: params.completionPolicy },
			false,
		);
		for (;;) {
			const next = await run.next();
			if (next.done) return next.value;
		}
	}
	let currentProvider = params.provider;
	const originalModelId =
		params.modelId ?? params.provider.modelId ?? params.provider.id;
	let currentModelId = originalModelId;
	let fallbackAttempts = 0;
	const MAX_FALLBACK_ATTEMPTS = 2;

	for (;;) {
		const runtimeConfig = params.runtimeConfig;
		const nextFallbackTarget =
			runtimeConfig && fallbackAttempts < MAX_FALLBACK_ATTEMPTS
				? await resolveNormalChatFallbackTargetModelId(
						originalModelId as ModelId,
						runtimeConfig,
						{ skipPerModelFallback: fallbackAttempts > 0 },
					)
				: null;
		const shouldArmAttemptTimeout =
			Boolean(runtimeConfig) &&
			nextFallbackTarget !== null &&
			nextFallbackTarget !== currentModelId;
		const attemptTimeoutMs = runtimeConfig
			? Math.min(
					runtimeConfig.requestTimeoutMs,
					Math.max(1000, runtimeConfig.modelTimeoutFailoverTimeoutMs),
				)
			: 0;
		const attemptTimeoutController = shouldArmAttemptTimeout
			? new AbortController()
			: null;
		let attemptTimedOut = false;
		const attemptTimeoutId = attemptTimeoutController
			? setTimeout(() => {
					attemptTimedOut = true;
					attemptTimeoutController.abort(createModelAttemptTimeoutError());
				}, attemptTimeoutMs)
			: null;
		attemptTimeoutId?.unref?.();
		const attemptMessages = messagesForAttempt(
			params.messages,
			currentProvider,
			params.gateMessagesForAttempt,
		);
		const attemptParams = {
			...params,
			provider: currentProvider,
			modelId: currentModelId as ModelId,
			messages: attemptMessages,
			abortSignal: combineAbortSignals(
				params.abortSignal,
				attemptTimeoutController?.signal,
			),
			providerOptions: resolveProviderOptionsForAttempt(
				params,
				currentProvider,
				{
					modelId: currentModelId,
					messages: attemptMessages,
					system: params.system,
					tools: params.tools,
					toolChoice: params.toolChoice,
				},
			),
		};

		try {
			return await runPlainNormalChatModelRunAttempt(attemptParams);
		} catch (error) {
			const retryableError = attemptTimedOut
				? createModelAttemptTimeoutError()
				: error;
			if (params.abortSignal?.aborted && !attemptTimedOut) {
				throw error;
			}

			if (
				nextFallbackTarget &&
				nextFallbackTarget !== currentModelId &&
				params.runtimeConfig &&
				isRetryableNormalChatFallbackError(retryableError, {
					provider: currentProvider,
				})
			) {
				currentProvider = await resolveNormalChatModelRunProvider(
					nextFallbackTarget,
					params.runtimeConfig,
				);
				currentModelId = nextFallbackTarget;
				fallbackAttempts += 1;
				continue;
			}

			throw error;
		} finally {
			if (attemptTimeoutId) clearTimeout(attemptTimeoutId);
		}
	}
}

export function resolveProviderOptionsForAttempt(
	params: NormalChatModelRunProviderAttemptParams,
	provider: NormalChatModelRunProvider,
	context?: NormalChatModelRunProviderOptionAttemptContext,
): NormalChatModelRunProviderOptions | undefined {
	const resolved = params.resolveProviderOptions?.(provider);
	const baseOptions =
		resolved !== undefined
			? resolved
			: provider === params.provider
				? params.providerOptions
				: undefined;
	const resolvedContext = {
		provider,
		modelId: context?.modelId,
		messages: context?.messages ?? params.messages ?? [],
		system: context?.system ?? params.system,
		tools: context?.tools ?? params.tools,
		toolChoice: context?.toolChoice ?? params.toolChoice,
	};
	return withPromptCacheOption(resolvedContext, baseOptions);
}

async function runPlainNormalChatModelRunAttempt(
	params: PlainNormalChatModelRunParams,
): Promise<PlainNormalChatModelRunResult> {
	assertNormalChatModelRunCapabilities({
		provider: params.provider,
		streaming: false,
		tools: params.tools,
	});
	const provider = createNormalChatOpenAICompatibleProvider({
		provider: params.provider,
		fetch: params.fetch,
	});
	const stopWhen =
		params.stopWhen ??
		(params.tools
			? buildToolStopWhen(params.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS)
			: undefined);
	const effectiveMaxOutputTokens =
		params.maxOutputTokens ?? params.provider.maxOutputTokens;
	const prepareStep = params.tools
		? buildAttemptPrepareStep({
				provider: params.provider,
				firstStepToolChoice: params.firstStepToolChoice,
				stepImages: params.stepImages,
				maxOutputTokens: effectiveMaxOutputTokens,
				systemPromptTokens: params.system
					? estimateTokenCount(params.system)
					: undefined,
			})
		: undefined;
	const sampling = resolveModelCallSampling(params.provider);

	const request = {
		model: provider(params.provider.modelName),
		messages: params.messages,
		system: params.system,
		tools: params.tools,
		toolChoice: params.toolChoice,
		stopWhen,
		prepareStep,
		maxOutputTokens: effectiveMaxOutputTokens,
		temperature: sampling.temperature,
		topP: sampling.topP,
		// topK is intentionally not passed here: the openai-compatible provider
		// has no mapping for it as a call option (it always warns "topK is not
		// supported" and drops it). The provider builder's transformRequestBody
		// injects `top_k` straight into the body from the same profile
		// (sampling.ts), for families that declare one.
		maxRetries: params.maxRetries ?? DEFAULT_MODEL_MAX_RETRIES,
		abortSignal: createProviderAttemptAbortSignal(params),
		headers: params.headers,
		providerOptions: params.providerOptions,
		experimental_repairToolCall: toolCallRepairFunction,
		onStepFinish: ({
			stepNumber,
			finishReason,
			usage,
		}: OnStepFinishEvent<ToolSet>) => {
			console.warn("[NORMAL_CHAT_MODEL] plain step finish", {
				providerId: params.provider.id,
				stepNumber,
				finishReason,
				inputTokens: usage.inputTokens,
				outputTokens: usage.outputTokens,
			});
		},
	};

	let result: Awaited<ReturnType<typeof generateText>>;
	try {
		result = await generateText(request);
	} catch (error) {
		if (
			!params.tools ||
			params.toolChoice ||
			!isUnsupportedToolsRequestError(error)
		) {
			throw error;
		}
		if (isCapabilitySupported(params.provider, "tools")) {
			throw error;
		}

		result = await generateText({
			...request,
			tools: undefined,
			stopWhen: undefined,
			prepareStep: undefined,
		});
	}

	return {
		text: result.text || "",
		finishReason: result.finishReason,
		usage: {
			// generateText's `usage` is already the LAST step's usage (its
			// `totalUsage` is the all-steps sum), so the last-step input count
			// is the same figure here; it is carried separately as its own
			// field for the context usage ring to read directly.
			...mapUsage(result.usage, result.providerMetadata),
			...(typeof result.usage.inputTokens === "number"
				? { lastStepInputTokens: result.usage.inputTokens }
				: {}),
		},
		model: modelMetadata(
			params.provider,
			result.response.modelId,
			params.modelId ?? params.provider.modelId ?? params.provider.id,
		),
	};
}

export function runStreamingNormalChatModelRun(
	params: StreamingNormalChatModelRunParams,
): AsyncIterable<StreamingNormalChatModelRunEvent> {
	if (params.completionPolicy)
		return createCompletionRun(
			{ ...params, completionPolicy: params.completionPolicy },
			true,
		);
	assertNormalChatModelRunCapabilities({
		provider: params.provider,
		streaming: true,
		tools: params.tools,
	});

	return streamStreamingNormalChatModelRunWithFailover(params);
}

function createCompletionRun(
	params: (
		| PlainNormalChatModelRunParams
		| StreamingNormalChatModelRunParams
	) & { completionPolicy: NormalChatCompletionPolicy },
	streaming: boolean,
) {
	if (!params.completionPolicy.forAttempt)
		assertNormalChatModelRunCapabilities({
			provider: params.provider,
			streaming,
			tools: params.tools,
		});
	return runNormalChatCompletion(
		params,
		completionDependencies(params, streaming),
		streaming,
	);
}

function completionDependencies(
	params: (
		| PlainNormalChatModelRunParams
		| StreamingNormalChatModelRunParams
	) & { completionPolicy: NormalChatCompletionPolicy },
	streaming: boolean,
	fallbackAttempts = 0,
	originalModelId = params.modelId ??
		params.provider.modelId ??
		params.provider.id,
): NormalChatCompletionDependencies {
	const send = params.fetch ?? globalThis.fetch;
	const provider = createNormalChatOpenAICompatibleProvider({
		provider: params.provider,
		// The retention declaration belongs to this destination. Never forward a
		// request that can contain personal data to an HTTP redirect target.
		fetch: providerAllowsPersonalData(params.provider)
			? (input, init) => send(input, { ...init, redirect: "error" })
			: params.fetch,
	});
	return {
		model: provider(params.provider.modelName),
		maxModelContext:
			params.provider.maxModelContext ??
			(params.modelId === "model1"
				? params.runtimeConfig?.model1MaxModelContext
				: params.modelId === "model2"
					? params.runtimeConfig?.model2MaxModelContext
					: params.runtimeConfig?.maxModelContext) ??
			getMaxModelContext(params.modelId),
		providerOptions: resolveProviderOptionsForAttempt(params, params.provider),
		stopWhen:
			params.stopWhen ??
			buildToolStopWhen(params.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS),
		metadata: (responseModel) =>
			modelMetadata(
				params.provider,
				responseModel,
				params.modelId ?? params.provider.modelId ?? params.provider.id,
			),
		mapUsage,
		validateTools: (tools) =>
			assertNormalChatModelRunCapabilities({
				provider: params.provider,
				streaming,
				tools,
			}),
		firstOutputTimeoutMs: () =>
			resolveFirstOutputTimeoutMs(
				params,
				params.modelId ?? params.provider.modelId ?? params.provider.id,
				fallbackAttempts < 2,
				originalModelId,
				fallbackAttempts > 0,
			),
		fallback: async (error) => {
			const target = await resolveNormalChatFallbackProvider({
				error,
				currentProvider: params.provider,
				currentModelId:
					params.modelId ?? params.provider.modelId ?? params.provider.id,
				originalModelId,
				skipPerModelFallback: fallbackAttempts > 0,
				allowFallbackAttempt: fallbackAttempts < 2,
				runtimeConfig: params.runtimeConfig,
			});
			if (!target) return null;
			const next = {
				...params,
				provider: target.provider,
				modelId: target.modelId as ModelId,
			};
			return {
				provider: next.provider,
				modelId: next.modelId,
				dependencies: completionDependencies(
					next,
					streaming,
					fallbackAttempts + 1,
					originalModelId,
				),
			};
		},
	};
}

function hasEmittedRetryBoundaryEvent(
	event: StreamingNormalChatModelRunEvent,
): boolean {
	return (
		event.type === "text_delta" ||
		event.type === "reasoning_delta" ||
		event.type === "tool_call" ||
		event.type === "tool_result" ||
		event.type === "tool_error"
	);
}

async function* streamStreamingNormalChatModelRunWithFailover(
	params: StreamingNormalChatModelRunParams,
): AsyncIterable<StreamingNormalChatModelRunEvent> {
	let currentProvider = params.provider;
	const originalModelId =
		params.modelId ?? params.provider.modelId ?? params.provider.id;
	let currentModelId = originalModelId;
	let fallbackAttempts = 0;
	const MAX_FALLBACK_ATTEMPTS = 2;

	attemptLoop: for (;;) {
		const allowFallbackAttempt = fallbackAttempts < MAX_FALLBACK_ATTEMPTS;
		const skipPerModelFallback = fallbackAttempts > 0;
		const firstOutputTimeoutMs = await resolveFirstOutputTimeoutMs(
			params,
			currentModelId,
			allowFallbackAttempt,
			originalModelId,
			skipPerModelFallback,
		);
		const timeoutMs = firstOutputTimeoutMs ?? 0;
		const attemptAbortController = timeoutMs > 0 ? new AbortController() : null;
		let firstOutputTimedOut = false;
		const firstOutputTimeoutId = attemptAbortController
			? setTimeout(() => {
					firstOutputTimedOut = true;
					attemptAbortController.abort(createFirstOutputTimeoutError());
				}, timeoutMs)
			: null;
		firstOutputTimeoutId?.unref?.();
		const clearFirstOutputTimeout = () => {
			if (!firstOutputTimeoutId) return;
			clearTimeout(firstOutputTimeoutId);
		};
		const attemptMessages = messagesForAttempt(
			params.messages,
			currentProvider,
			params.gateMessagesForAttempt,
		);
		const attemptParams = {
			...params,
			provider: currentProvider,
			modelId: currentModelId as ModelId,
			messages: attemptMessages,
			abortSignal: combineAbortSignals(
				params.abortSignal,
				attemptAbortController?.signal,
			),
			providerOptions: resolveProviderOptionsForAttempt(
				params,
				currentProvider,
				{
					modelId: currentModelId,
					messages: attemptMessages,
					system: params.system,
					tools: params.tools,
					toolChoice: params.toolChoice,
				},
			),
		};
		let hasEmittedRetryBoundary = false;

		try {
			assertNormalChatModelRunCapabilities({
				provider: currentProvider,
				streaming: true,
				tools: params.tools,
			});

			for await (const event of streamStreamingNormalChatModelRunAttempt(
				attemptParams,
			)) {
				if (event.type === "internal_error") {
					if (params.abortSignal?.aborted || hasEmittedRetryBoundary) {
						yield { type: "error", error: event.error };
						return;
					}

					const upstreamError = firstOutputTimedOut
						? createFirstOutputTimeoutError()
						: event.rawError;
					const retry = await resolveNormalChatFallbackProvider({
						error: upstreamError,
						currentProvider,
						currentModelId,
						originalModelId,
						skipPerModelFallback,
						allowFallbackAttempt,
						runtimeConfig: params.runtimeConfig,
					});
					if (retry) {
						currentProvider = retry.provider;
						currentModelId = retry.modelId;
						fallbackAttempts += 1;
						continue attemptLoop;
					}

					yield { type: "error", error: event.error };
					return;
				}

				if (hasEmittedRetryBoundaryEvent(event)) {
					hasEmittedRetryBoundary = true;
					clearFirstOutputTimeout();
				}
				yield event;
			}
			if (firstOutputTimedOut) {
				const upstreamError = createFirstOutputTimeoutError();
				const retry = await resolveNormalChatFallbackProvider({
					error: upstreamError,
					currentProvider,
					currentModelId,
					originalModelId,
					skipPerModelFallback,
					allowFallbackAttempt,
					runtimeConfig: params.runtimeConfig,
				});
				if (retry) {
					currentProvider = retry.provider;
					currentModelId = retry.modelId;
					fallbackAttempts += 1;
					continue;
				}
				yield { type: "error", error: upstreamError.message };
			}
			return;
		} catch (error) {
			const terminalError = firstOutputTimedOut
				? createFirstOutputTimeoutError()
				: error;
			if (params.abortSignal?.aborted || hasEmittedRetryBoundary) {
				yield { type: "error", error: errorMessage(terminalError) };
				return;
			}

			const retry = await resolveNormalChatFallbackProvider({
				error: terminalError,
				currentProvider,
				currentModelId,
				originalModelId,
				skipPerModelFallback,
				allowFallbackAttempt,
				runtimeConfig: params.runtimeConfig,
			});
			if (retry) {
				currentProvider = retry.provider;
				currentModelId = retry.modelId;
				fallbackAttempts += 1;
				continue;
			}

			yield { type: "error", error: errorMessage(terminalError) };
			return;
		} finally {
			clearFirstOutputTimeout();
		}
	}
}

async function resolveNormalChatFallbackProvider(params: {
	error: unknown;
	currentProvider: NormalChatModelRunProvider;
	currentModelId: string;
	originalModelId: string;
	skipPerModelFallback: boolean;
	allowFallbackAttempt: boolean;
	runtimeConfig?: RuntimeConfig;
}): Promise<{
	provider: NormalChatModelRunProvider;
	modelId: string;
} | null> {
	if (!params.allowFallbackAttempt || !params.runtimeConfig) return null;
	if (
		!isRetryableNormalChatFallbackError(params.error, {
			provider: params.currentProvider,
		})
	) {
		return null;
	}

	const fallbackModelId = await resolveNormalChatFallbackTargetModelId(
		params.originalModelId as ModelId,
		params.runtimeConfig,
		{ skipPerModelFallback: params.skipPerModelFallback },
	);
	if (!fallbackModelId || fallbackModelId === params.currentModelId)
		return null;

	const provider = await resolveNormalChatModelRunProvider(
		fallbackModelId,
		params.runtimeConfig,
	);

	return {
		provider,
		modelId: fallbackModelId,
	};
}

async function* streamStreamingNormalChatModelRunAttempt(
	params: StreamingNormalChatModelRunParams,
): AsyncIterable<StreamingNormalChatModelRunAttemptEvent> {
	const provider = createNormalChatOpenAICompatibleProvider({
		provider: params.provider,
		fetch: params.fetch,
	});
	const stopWhen =
		params.stopWhen ??
		(params.tools
			? buildToolStopWhen(params.maxToolSteps ?? DEFAULT_MAX_TOOL_STEPS)
			: undefined);
	const sampling = resolveModelCallSampling(params.provider);
	const effectiveMaxOutputTokens =
		params.maxOutputTokens ?? params.provider.maxOutputTokens;
	const systemPromptTokens = params.system
		? estimateTokenCount(params.system)
		: undefined;
	const buildStreamConfig = (
		tools?: ToolSet,
		toolStopWhen?: StopCondition<ToolSet> | Array<StopCondition<ToolSet>>,
	) => ({
		model: provider(params.provider.modelName),
		messages: params.messages,
		system: params.system,
		tools,
		toolChoice: params.toolChoice,
		stopWhen: toolStopWhen,
		prepareStep: tools
			? buildAttemptPrepareStep({
					provider: params.provider,
					firstStepToolChoice: params.firstStepToolChoice,
					stepImages: params.stepImages,
					maxOutputTokens: effectiveMaxOutputTokens,
					systemPromptTokens,
				})
			: undefined,
		maxOutputTokens: effectiveMaxOutputTokens,
		temperature: sampling.temperature,
		topP: sampling.topP,
		// topK is intentionally not passed here: the openai-compatible provider
		// has no mapping for it as a call option (it always warns "topK is not
		// supported" and drops it). The provider builder's transformRequestBody
		// injects `top_k` straight into the body from the same profile
		// (sampling.ts), for families that declare one.
		maxRetries: params.maxRetries ?? DEFAULT_MODEL_MAX_RETRIES,
		abortSignal: createProviderAttemptAbortSignal(params),
		headers: params.headers,
		providerOptions: params.providerOptions,
		experimental_repairToolCall: toolCallRepairFunction,
		onError: () => undefined,
		onStepFinish: ({
			stepNumber,
			finishReason,
			usage,
			response,
		}: OnStepFinishEvent<ToolSet>) => {
			console.warn("[NORMAL_CHAT_MODEL] stream step finish", {
				providerId: params.provider.id,
				stepNumber,
				finishReason,
				inputTokens: usage.inputTokens,
				outputTokens: usage.outputTokens,
			});
			// The SDK has finished this callback before it sends `finish`, so a turn
			// that reads what it was handed when `finish` arrives has the last step's.
			params.onStepMessages?.(response.messages);
		},
	});

	let responseModelName = params.provider.modelName;

	// `offeredTools` is the tool set this stream was built with. When there is
	// one, a call to a tool outside it (a model may still call `done` from habit)
	// is not shown: no tool_call, tool_result or tool_error reaches the turn for
	// it. The SDK has already answered the model with its own error for the call,
	// and the run goes on. A run built with no tool set is not filtered: it
	// reports every tool call, because a caller that declares no tools reads that
	// event as the model reaching for one it was never given (the App generator,
	// artifacts/app/generate.ts, fails the attempt on it).
	const yieldStreamEvents = async function* (
		fullStream: AsyncIterable<TextStreamPart<ToolSet>>,
		offeredTools: ToolSet | undefined,
	): AsyncGenerator<StreamingNormalChatModelRunAttemptEvent, void, undefined> {
		const isShown = (toolName: string) =>
			offeredTools === undefined || Object.hasOwn(offeredTools, toolName);
		// `finish.totalUsage` sums input tokens across every step of a tool
		// loop; the last step's own input count is the real size of the final
		// prompt, which the context usage ring reports.
		let lastStepInputTokens: number | undefined;
		let stepCount = 0;
		let lastStepOutputTokens: number | undefined;
		let droppedToolCalls = 0;
		for await (const part of fullStream) {
			switch (part.type) {
				case "text-delta":
					if (typeof part.text === "string") {
						yield { type: "text_delta", text: part.text };
					}
					break;
				case "reasoning-delta":
					if (typeof part.text === "string") {
						yield { type: "reasoning_delta", text: part.text };
					}
					break;
				case "tool-call":
					if (typeof part.toolName === "string" && !isShown(part.toolName)) {
						droppedToolCalls++;
						console.warn(
							"[NORMAL_CHAT_MODEL] dropped a call to a tool that is not offered",
							part.toolName.slice(0, 40),
						);
						break;
					}
					if (
						typeof part.toolCallId !== "string" ||
						typeof part.toolName !== "string" ||
						!isShown(part.toolName)
					) {
						break;
					}
					yield {
						type: "tool_call",
						callId: part.toolCallId,
						toolName: part.toolName,
						input: part.input,
					};
					break;
				case "tool-result":
					if (
						typeof part.toolCallId !== "string" ||
						typeof part.toolName !== "string" ||
						!isShown(part.toolName)
					) {
						break;
					}
					yield {
						type: "tool_result",
						callId: part.toolCallId,
						toolName: part.toolName,
						output: part.output,
					};
					break;
				case "tool-error":
					if (
						typeof part.toolCallId !== "string" ||
						typeof part.toolName !== "string" ||
						!isShown(part.toolName)
					) {
						break;
					}
					yield {
						type: "tool_error",
						callId: part.toolCallId,
						toolName: part.toolName,
						error: errorMessage(part.error),
					};
					break;
				case "finish-step":
					stepCount++;
					lastStepOutputTokens = part.usage?.outputTokens;
					if (
						part.response &&
						typeof part.response === "object" &&
						"modelId" in part.response &&
						typeof part.response.modelId === "string"
					) {
						responseModelName = part.response.modelId;
					}
					if (typeof part.usage?.inputTokens === "number") {
						lastStepInputTokens = part.usage.inputTokens;
					}
					break;
				case "finish":
					yield {
						type: "usage",
						usage: {
							...mapUsage(
								part.totalUsage,
								"providerMetadata" in part
									? (part as { providerMetadata?: unknown }).providerMetadata
									: undefined,
							),
							...(lastStepInputTokens !== undefined
								? { lastStepInputTokens }
								: {}),
						},
					};
					yield {
						type: "finish",
						stepCount,
						lastStepOutputTokens,
						droppedToolCalls,
						finishReason: part.finishReason,
						rawFinishReason: part.rawFinishReason,
						model: modelMetadata(
							params.provider,
							responseModelName,
							params.modelId ?? params.provider.modelId ?? params.provider.id,
						),
					};
					break;
				case "error":
					yield {
						type: "internal_error",
						error: errorMessage(part.error),
						rawError: part.error,
					};
					break;
				default:
					break;
			}
		}
	};

	try {
		try {
			yield* yieldStreamEvents(
				streamText(buildStreamConfig(params.tools, stopWhen)).fullStream,
				params.tools,
			);
		} catch (innerError) {
			if (
				!params.tools ||
				params.toolChoice ||
				!isUnsupportedToolsRequestError(innerError)
			) {
				throw innerError;
			}
			if (isCapabilitySupported(params.provider, "tools")) {
				throw innerError;
			}

			// Reset stream state before retry without tools
			responseModelName = params.provider.modelName;

			yield* yieldStreamEvents(
				streamText(buildStreamConfig(undefined, undefined)).fullStream,
				undefined,
			);
		}
	} catch (error) {
		yield {
			type: "internal_error",
			error: errorMessage(error),
			rawError: error,
		};
	}
}
