import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./providers", () => ({
	listEnabledProviders: vi.fn(),
}));

vi.mock("./provider-models", () => ({
	listEnabledProviderModels: vi.fn(),
}));

import { setModelImageInput } from "$lib/model-image-input";
import type { RuntimeConfig } from "../config-store";
import {
	getAvailableModelProviderGroups,
	getAvailableModelsWithProvidersForSettings,
	projectBuiltInAvailableModels,
} from "./available-models";
import { listEnabledProviderModels } from "./provider-models";
import { listEnabledProviders } from "./providers";

const mockListEnabledProviders = vi.mocked(listEnabledProviders);
const mockListEnabledProviderModels = vi.mocked(listEnabledProviderModels);

function runtimeConfig(): RuntimeConfig {
	return {
		model1: {
			baseUrl: "http://localhost:3001/v1",
			apiKey: "",
			modelName: "primary",
			displayName: "Primary",
			systemPrompt: "",
			maxTokens: null,
			reasoningEffort: null,
			thinkingType: null,
		},
		model2: {
			baseUrl: "http://localhost:3002/v1",
			apiKey: "",
			modelName: "backup",
			displayName: "Backup",
			systemPrompt: "",
			maxTokens: null,
			reasoningEffort: null,
			thinkingType: null,
		},
		model1IconAssetId: "primary-icon",
		model2IconAssetId: null,
		model2Enabled: true,
	} as RuntimeConfig;
}

describe("available model projection", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockListEnabledProviders.mockResolvedValue([
			{
				id: "provider-1",
				name: "openrouter",
				displayName: "OpenRouter",
				iconAssetId: "provider-icon",
				processingRegionCode: "US",
				privacyPolicyUrl: "https://example.com/privacy",
				enabled: true,
			} as Awaited<ReturnType<typeof listEnabledProviders>>[number],
		]);
		mockListEnabledProviderModels.mockResolvedValue([
			{
				id: "model-a",
				displayName: "Model A",
				iconAssetId: "model-icon",
				guideNoteEn: "Best for careful work.",
				guideNoteHu: null,
				guideBadge: "intelligent",
				guideNoCost: true,
				estimatedTokensPerSecond: 150,
				maxModelContext: 128000,
				inputUsdMicrosPer1m: 1000,
				outputUsdMicrosPer1m: 2000,
				enabled: true,
			} as Awaited<ReturnType<typeof listEnabledProviderModels>>[number],
		]);
	});

	it("projects built-in models plus enabled provider models for settings and API groups", async () => {
		const config = runtimeConfig();

		expect(projectBuiltInAvailableModels(config)).toEqual([
			{
				id: "model1",
				displayName: "Primary",
				iconAssetId: "primary-icon",
				iconUrl: "/api/campaign-assets/primary-icon/content",
			},
			{
				id: "model2",
				displayName: "Backup",
				iconAssetId: null,
				iconUrl: null,
			},
		]);

		await expect(
			getAvailableModelsWithProvidersForSettings(config),
		).resolves.toEqual([
			{
				id: "model1",
				displayName: "Primary",
				isThirdParty: false,
				iconAssetId: "primary-icon",
				iconUrl: "/api/campaign-assets/primary-icon/content",
			},
			{
				id: "model2",
				displayName: "Backup",
				isThirdParty: false,
				iconAssetId: null,
				iconUrl: null,
			},
			{
				id: "provider:provider-1:model-a",
				displayName: "OpenRouter - Model A",
				isThirdParty: true,
				iconAssetId: "model-icon",
				iconUrl: "/api/campaign-assets/model-icon/content",
			},
		]);

		await expect(getAvailableModelProviderGroups(config)).resolves.toEqual([
			{
				id: "built-in",
				name: "built-in",
				displayName: "AlfyAI",
				iconAssetId: null,
				iconUrl: null,
				processingRegionCode: null,
				privacyPolicyUrl: null,
				models: [
					{
						id: "model1",
						displayName: "Primary",
						iconUrl: "/api/campaign-assets/primary-icon/content",
						guideNoteEn: null,
						allowsPersonalData: true,
						guideNoteHu: null,
						guideBadge: null,
						guideNoCost: false,
						estimatedTokensPerSecond: null,
						maxModelContext: null,
						inputUsdMicrosPer1m: 0,
						outputUsdMicrosPer1m: 0,
						supportsReasoningControls: true,
						supportsImages: false,
					},
					{
						id: "model2",
						displayName: "Backup",
						iconUrl: null,
						guideNoteEn: null,
						allowsPersonalData: true,
						guideNoteHu: null,
						guideBadge: null,
						guideNoCost: false,
						estimatedTokensPerSecond: null,
						maxModelContext: null,
						inputUsdMicrosPer1m: 0,
						outputUsdMicrosPer1m: 0,
						supportsReasoningControls: true,
						supportsImages: false,
					},
				],
			},
			{
				id: "provider-1",
				name: "openrouter",
				displayName: "OpenRouter",
				iconAssetId: "provider-icon",
				iconUrl: "/api/campaign-assets/provider-icon/content",
				processingRegionCode: "US",
				privacyPolicyUrl: "https://example.com/privacy",
				allowsPersonalData: false,
				models: [
					{
						id: "provider:provider-1:model-a",
						displayName: "Model A",
						iconUrl: "/api/campaign-assets/model-icon/content",
						guideNoteEn: "Best for careful work.",
						guideNoteHu: null,
						guideBadge: "intelligent",
						guideNoCost: true,
						estimatedTokensPerSecond: 150,
						maxModelContext: 128000,
						inputUsdMicrosPer1m: 1000,
						outputUsdMicrosPer1m: 2000,
						supportsReasoningControls: true,
						supportsImages: false,
					},
				],
			},
		]);
	});

	it("hides reasoning controls only when capabilitiesJson explicitly marks them unsupported", async () => {
		mockListEnabledProviderModels.mockResolvedValue([
			{
				id: "model-b",
				displayName: "Model B",
				iconAssetId: null,
				guideNoteEn: null,
				guideNoteHu: null,
				guideBadge: null,
				guideNoCost: false,
				estimatedTokensPerSecond: null,
				maxModelContext: null,
				inputUsdMicrosPer1m: 0,
				outputUsdMicrosPer1m: 0,
				capabilitiesJson: JSON.stringify({ reasoningControls: "not_detected" }),
				enabled: true,
			} as Awaited<ReturnType<typeof listEnabledProviderModels>>[number],
		]);

		const groups = await getAvailableModelProviderGroups(runtimeConfig());
		const providerGroup = groups.find((group) => group.id === "provider-1");
		expect(providerGroup?.models[0]?.supportsReasoningControls).toBe(false);
	});

	it("lists supportsImages only for a provider model the admin marked as able to see", async () => {
		const providerModel = (id: string, capabilitiesJson: string) =>
			({
				id,
				displayName: id,
				iconAssetId: null,
				guideNoteEn: null,
				guideNoteHu: null,
				guideBadge: null,
				guideNoCost: false,
				estimatedTokensPerSecond: null,
				maxModelContext: null,
				inputUsdMicrosPer1m: 0,
				outputUsdMicrosPer1m: 0,
				capabilitiesJson,
				enabled: true,
			}) as Awaited<ReturnType<typeof listEnabledProviderModels>>[number];
		mockListEnabledProviderModels.mockResolvedValue([
			providerModel("sees", setModelImageInput("{}", true)),
			providerModel("blind", "{}"),
			providerModel("refused", '{"imageMessageParts":"not_detected"}'),
			providerModel("broken", "not json"),
		]);

		const groups = await getAvailableModelProviderGroups(runtimeConfig());

		const providerGroup = groups.find((group) => group.id === "provider-1");
		expect(
			providerGroup?.models.map((model) => [model.id, model.supportsImages]),
		).toEqual([
			["provider:provider-1:sees", true],
			["provider:provider-1:blind", false],
			["provider:provider-1:refused", false],
			["provider:provider-1:broken", false],
		]);

		const builtIn = groups.find((group) => group.id === "built-in");
		expect(builtIn?.models.map((model) => model.supportsImages)).toEqual([
			false,
			false,
		]);
	});
});
