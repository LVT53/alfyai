import {
	type AdminConfigKey,
	getConfig,
	getEnvDefaults,
	getResolvedAdminConfigValues,
	type RuntimeConfig,
} from "$lib/server/config-store";
import { isLocalModelUrl } from "$lib/server/outbound/private-model";
import {
	approvedMemoryBase,
	isMemoryInferenceGatewayPath,
	privateMemoryUrl,
} from "../memory-profile/private-endpoint";
import type { NormalChatModelRunProvider } from "./index";

/** Dedicated helpers also accept a served model name on their own endpoint. */
export function isHelperProviderModelId(model: string): boolean {
	return (
		model === "model1" || model === "model2" || model.startsWith("provider:")
	);
}

/** Resolve once so that the endpoint checked is the endpoint the helper calls. */
export async function resolveLocalHelperProvider(
	modelId: string,
	config?: Pick<RuntimeConfig, "model1" | "model2" | "model2Enabled">,
): Promise<NormalChatModelRunProvider | null> {
	if (modelId === "model2" && config?.model2Enabled === false) return null;
	try {
		const { resolveNormalChatModelRunProvider } = await import("./index");
		const provider = await resolveNormalChatModelRunProvider(modelId, config);
		return isLocalModelUrl(provider.baseUrl) ? provider : null;
	} catch {
		return null;
	}
}

/** The dedicated summary setting accepts either a registered model or a served name. */
export async function resolveConfiguredLocalSummaryProvider(
	config: RuntimeConfig,
): Promise<NormalChatModelRunProvider | null> {
	const modelName = config.contextSummarizerModel?.trim();
	if (!modelName) return null;
	if (isHelperProviderModelId(modelName))
		return resolveLocalHelperProvider(modelName, config);
	if (!isLocalModelUrl(config.contextSummarizerUrl)) return null;
	return {
		id: "context-summarizer",
		name: "context-summarizer",
		displayName: "Context Summarizer",
		baseUrl: config.contextSummarizerUrl,
		apiKey: config.contextSummarizerApiKey,
		modelName,
	};
}

function isBoundNativeCurationProvider(
	provider: NormalChatModelRunProvider,
	base: string,
	allowed: readonly string[],
): boolean {
	try {
		const gateway = new URL(
			`${approvedMemoryBase(base, allowed)}/ext/alfyai/inference/v1`,
		);
		return isMemoryInferenceGatewayPath(
			privateMemoryUrl(provider.baseUrl),
			gateway,
		);
	} catch {
		return false;
	}
}

const helperEndpoints = [
	["TITLE_GEN_URL", "TITLE_GEN_MODEL"],
	["CONTEXT_SUMMARIZER_URL", "CONTEXT_SUMMARIZER_MODEL"],
	["LTX_CAPTION_URL", "LTX_CAPTION_MODEL"],
] as const;

const memoryModels = [
	"MEMORY_JUDGE_MODEL",
	"MEMORY_CONSOLIDATION_MODEL",
	"HINDSIGHT_CURATION_MODEL",
] as const;

/** Validate edited helper settings as one patch, including resets to defaults. */
export async function invalidLocalHelperSettings(
	changes: ReadonlyMap<AdminConfigKey, string>,
): Promise<AdminConfigKey[]> {
	if (
		!helperEndpoints.some(
			([urlKey, modelKey]) => changes.has(urlKey) || changes.has(modelKey),
		) &&
		!memoryModels.some((key) => changes.has(key))
	)
		return [];

	const current = getResolvedAdminConfigValues();
	const defaults = getEnvDefaults();
	const effectiveValue = (key: AdminConfigKey): string => {
		const next = changes.get(key)?.trim();
		return (next === undefined ? current[key] : next || defaults[key]) ?? "";
	};

	const config = getConfig();
	const modelConfig = {
		model2Enabled: effectiveValue("MODEL_2_ENABLED") !== "false",
		model1: {
			...config.model1,
			baseUrl: effectiveValue("MODEL_1_BASEURL"),
			modelName: effectiveValue("MODEL_1_NAME"),
		},
		model2: {
			...config.model2,
			baseUrl: effectiveValue("MODEL_2_BASEURL"),
			modelName: effectiveValue("MODEL_2_NAME"),
		},
	};

	const invalid = new Set<AdminConfigKey>();
	for (const [urlKey, modelKey] of helperEndpoints) {
		const urlChanged = changes.has(urlKey);
		const modelChanged = changes.has(modelKey);
		if (!urlChanged && !modelChanged) continue;
		const url = effectiveValue(urlKey);
		const model = effectiveValue(modelKey);
		const registeredModel =
			urlKey !== "LTX_CAPTION_URL" && isHelperProviderModelId(model);

		const endpointInvalid = Boolean(url && !isLocalModelUrl(url));
		if (urlChanged && endpointInvalid) invalid.add(urlKey);
		const selectionInvalid = registeredModel
			? !(await resolveLocalHelperProvider(model, modelConfig))
			: Boolean(model && endpointInvalid);
		if (selectionInvalid) invalid.add(modelChanged ? modelKey : urlKey);
	}

	for (const key of memoryModels) {
		if (!changes.has(key)) continue;
		const model = effectiveValue(key);
		if (!model && key === "HINDSIGHT_CURATION_MODEL") continue;
		const provider = /^(model[12]|provider:[^:]+:[^:]+)$/.test(model)
			? await resolveLocalHelperProvider(model, modelConfig)
			: null;
		if (
			!provider ||
			(key === "HINDSIGHT_CURATION_MODEL" &&
				!isBoundNativeCurationProvider(
					provider,
					effectiveValue("HINDSIGHT_URL"),
					config.hindsightAllowedUrls,
				))
		)
			invalid.add(key);
	}
	return [...invalid];
}
