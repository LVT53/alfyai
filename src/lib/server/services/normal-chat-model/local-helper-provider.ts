import {
	type AdminConfigKey,
	getConfig,
	getEnvDefaults,
	getResolvedAdminConfigValues,
	type RuntimeConfig,
} from "$lib/server/config-store";
import { isLocalServiceUrl } from "../connections/host-locality";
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
		return isLocalServiceUrl(provider.baseUrl) ? provider : null;
	} catch {
		return null;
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

		if (urlChanged && url && !isLocalServiceUrl(url)) invalid.add(urlKey);
		if (
			modelChanged &&
			model &&
			(registeredModel
				? !(await resolveLocalHelperProvider(model, modelConfig))
				: url && !isLocalServiceUrl(url))
		)
			invalid.add(modelKey);
	}

	for (const key of memoryModels) {
		if (!changes.has(key)) continue;
		const model = effectiveValue(key);
		if (!model && key === "HINDSIGHT_CURATION_MODEL") continue;
		if (
			!/^(model[12]|provider:[^:]+:[^:]+)$/.test(model) ||
			!(await resolveLocalHelperProvider(model, modelConfig))
		)
			invalid.add(key);
	}
	return [...invalid];
}
