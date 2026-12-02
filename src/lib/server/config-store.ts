// Runtime config store: merges env vars with admin_config DB overrides.
// All services should call getConfig() instead of importing from env.ts directly.

import { toPlainDecimal } from "$lib/config/admin-config-registry";
import {
	deriveDefaultCompactionUiThreshold as deriveCompactionUiThreshold,
	deriveDefaultTargetConstructedContext as deriveTargetConstructedContext,
} from "$lib/model-context-defaults";
import { deriveMaxMessageLengthFromContextTokens } from "$lib/model-limit-presets";
import type { ModelId } from "$lib/model-types";
import { db } from "./db";
import { adminConfig } from "./db/schema";
import type { ImageModel, ModelConfig } from "./env";
import {
	config as envConfig,
	parseUnitInterval,
	parseWholeDays,
	parseWholeMinutes,
	parseWholePercent,
} from "./env";
import { getSystemPrompt, normalizeSystemPromptReference } from "./prompts";
import {
	getAvailableModelsWithProvidersForSettings,
	projectBuiltInAvailableModels,
	modelIconUrl as projectedModelIconUrl,
} from "./services/available-models";
import { isLocalServiceUrl } from "./services/connections/host-locality";

export type { ImageModel, ModelConfig } from "./env";

export const ADMIN_CONFIG_KEYS = [
	"MAX_MESSAGE_LENGTH",
	"MAX_MODEL_CONTEXT",
	"COMPACTION_UI_THRESHOLD",
	"TARGET_CONSTRUCTED_CONTEXT",
	"MODEL_1_MAX_MODEL_CONTEXT",
	"MODEL_1_COMPACTION_UI_THRESHOLD",
	"MODEL_1_TARGET_CONSTRUCTED_CONTEXT",
	"MODEL_1_MAX_MESSAGE_LENGTH",
	"MODEL_2_MAX_MODEL_CONTEXT",
	"MODEL_2_COMPACTION_UI_THRESHOLD",
	"MODEL_2_TARGET_CONSTRUCTED_CONTEXT",
	"MODEL_2_MAX_MESSAGE_LENGTH",
	"WORKING_SET_DOCUMENT_TOKEN_BUDGET",
	"WORKING_SET_PROMPT_TOKEN_BUDGET",
	"SMALL_FILE_THRESHOLD_CHARS",
	"MODEL_1_BASEURL",
	"MODEL_1_API_KEY",
	"MODEL_1_NAME",
	"MODEL_1_DISPLAY_NAME",
	"MODEL_1_ICON_ASSET_ID",
	"MODEL_1_SYSTEM_PROMPT",
	"MODEL_1_MAX_TOKENS",
	"MODEL_1_REASONING_EFFORT",
	"MODEL_1_THINKING_TYPE",
	"MODEL_2_BASEURL",
	"MODEL_2_API_KEY",
	"MODEL_2_NAME",
	"MODEL_2_DISPLAY_NAME",
	"MODEL_2_ICON_ASSET_ID",
	"MODEL_2_SYSTEM_PROMPT",
	"MODEL_2_MAX_TOKENS",
	"MODEL_2_REASONING_EFFORT",
	"MODEL_2_THINKING_TYPE",
	"MODEL_2_ENABLED",
	"COMPOSER_COMMAND_REGISTRY_ENABLED",
	"TITLE_GEN_URL",
	"TITLE_GEN_MODEL",
	"TITLE_GEN_SYSTEM_PROMPT_EN",
	"TITLE_GEN_SYSTEM_PROMPT_HU",
	"TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_EN",
	"TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_HU",
	"CONTEXT_SUMMARIZER_URL",
	"CONTEXT_SUMMARIZER_MODEL",
	"TEI_EMBEDDER_URL",
	"TEI_EMBEDDER_MODEL",
	"TEI_EMBEDDER_BATCH_SIZE",
	"TEI_EMBEDDER_DIMENSIONS",
	"TEI_RERANKER_URL",
	"TEI_RERANKER_MODEL",
	"TEI_RERANKER_MAX_TEXTS",
	"MINERU_API_URL",
	"COMFYUI_URL",
	"IMAGE_MODEL",
	"COMFYUI_H3_URL",
	"COMFYUI_LTX_URL",
	"LTX_CAPTION_URL",
	"LTX_CAPTION_MODEL",
	"TTS_ENABLED",
	"TTS_URL",
	"IMAGE_REFERENCE_CAP",
	"IMAGE_EXPLICIT_FILTER_ENABLED",
	"MINERU_API_KEY",
	"MINERU_DEFAULT_TIER",
	"MINERU_OCR_MODE",
	"MINERU_JOB_TIMEOUT_MS",
	"MINERU_POLL_MIN_MS",
	"MINERU_POLL_MAX_MS",
	"MINERU_REQUEST_TIMEOUT_MS",
	"MINERU_TRANSFER_TIMEOUT_MS",
	"MINERU_CAPABILITIES_TTL_MS",
	"MINERU_BUNDLE_MAX_BYTES",
	"MINERU_BUNDLE_USER_QUOTA_BYTES",
	"MINERU_STRUCTURE_CHUNKING_ENABLED",
	"GOOGLE_OAUTH_CLIENT_ID",
	"GOOGLE_OAUTH_CLIENT_SECRET",
	"ONEDRIVE_CLIENT_ID",
	"ONEDRIVE_CLIENT_SECRET",
	"OWNTRACKS_RECORDER_URL",
	"OWNTRACKS_RECORDER_USER",
	"OWNTRACKS_RECORDER_PASS",
	"PARALLEL_API_KEY",
	"PARALLEL_BASE_URL",
	"PARALLEL_FREE_MONTHLY_USD",
	"ORS_BASE_URL",
	"GEOCODER_BASE_URL",
	"ORS_COVERAGE_LABEL",
	"ROUTING_ON_DEMAND_ENABLED",
	"ROUTING_REGIONS_DIR",
	"ROUTING_ORS_IMAGE",
	"ROUTING_REGION_XMX",
	"ROUTING_REGION_PORT_RANGE",
	"ROUTING_REGION_HOST_IP",
	"ROUTING_REGION_IDLE_MINUTES",
	"ROUTING_REGION_MAX_PBF_MB",
	"ROUTING_GEOCODER_IMPORT_CONTAINER",
	"ROUTING_LEGACY_REGION_ID",
	"ROUTING_EXTRACT_MIRRORS",
	"ROUTING_RESIDENT_REGION_IDS",
	"ROUTING_GTFS_FEEDS",
	"ROUTING_GTFS_FEED_EXCLUDE",
	"ROUTING_GTFS_REFRESH_DAYS",
	"ROUTING_GTFS_MAX_MB",
	"NATIVE_HISTORY_ENABLED",
	"APP_VERSION_OVERRIDE",
	"SYSTEM_PROMPT",
	"MAX_FILE_UPLOAD_SIZE",
	"REQUEST_TIMEOUT_MS",
	"MODEL_TIMEOUT_FAILOVER_ENABLED",
	"MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS",
	"MODEL_TIMEOUT_FAILOVER_TARGET_MODEL",
	"DEFAULT_NEW_USER_MODEL",
	"MEMORY_JUDGE_MODEL",
	"MEMORY_CONSOLIDATION_MODEL",
	"MEMORY_JUDGE_IDLE_MINUTES",
	"MEMORY_CONSOLIDATION_INTERVAL_MINUTES",
	"MEMORY_RECALL_CORE_PERCENT",
	"MEMORY_RECALL_PROJECT_PERCENT",
	"MEMORY_TEMPORARY_EARLIER_DAYS",
	"MEMORY_ONGOING_QUIET_DAYS",
	"MEMORY_ONGOING_EARLIER_DAYS",
	"MEMORY_EARLIER_RERANK_MIN",
	"MEMORY_EARLIER_RERANK_WORD_MIN",
	"MEMORY_RETAIN_WAIT_MINUTES",
	"MEMORY_CONSOLIDATION_WAIT_MINUTES",
	"HINDSIGHT_URL",
	"HINDSIGHT_WORKER_ENABLED",
	"HINDSIGHT_CONCURRENCY",
	"HINDSIGHT_CURATION_MODEL",
	"MEMORY_JUDGE_DRY_RUN",
	"ATLAS_WORKER_ENABLED",
	"ATLAS_GLOBAL_ACTIVE_LIMIT",
	"ATLAS_SYNTHESIS_MODEL",
	"ATLAS_AUDIT_MODEL",
	"ATLAS_STALE_MONTHS",
	"ATLAS_V3_ASK_MODEL",
	"ATLAS_V3_RESEARCHER_MODEL",
	"ATLAS_V3_OUTLINE_MODEL",
	"ATLAS_V3_WRITER_MODEL",
	"ATLAS_V3_CRITIC_MODEL",
	"ATLAS_V3_CRITIC_ROUNDS",
	"ATLAS_V3_RESEARCHER_CONCURRENCY",
	"ATLAS_V3_SEARCHES_PER_STEP",
	"ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW",
	"ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH",
	"ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE",
	"ATLAS_V3_LANGUAGE_STANDARD_HU",
	"WEB_PUSH_VAPID_PUBLIC_KEY",
	"WEB_PUSH_VAPID_PRIVATE_KEY",
	"WEB_PUSH_VAPID_SUBJECT",
	"FILE_PRODUCTION_MAX_OUTPUTS",
	"FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES",
	"FILE_PRODUCTION_MAX_PROJECTION_BYTES",
	"FILE_PRODUCTION_MAX_PDF_PAGES",
	"FILE_PRODUCTION_MAX_TABLE_ROWS",
	"FILE_PRODUCTION_MAX_TABLE_COLUMNS",
	"FILE_PRODUCTION_MAX_CHART_DATA_POINTS",
	"FILE_PRODUCTION_MAX_CHART_SERIES",
	"FILE_PRODUCTION_MAX_IMAGE_COUNT",
	"FILE_PRODUCTION_MAX_IMAGE_BYTES",
	"FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES",
	"FILE_PRODUCTION_SANDBOX_TIMEOUT_MS",
	"FILE_PRODUCTION_RENDERER_TIMEOUT_MS",
	"FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES",
	"FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES",
	"FILE_PRODUCTION_STALE_ATTEMPT_MS",
	"FILE_PRODUCTION_WORKER_ENABLED",
	"DOCUMENT_EXTRACTION_WORKER_ENABLED",
	"DOCUMENT_EXTRACTION_MAX_CONCURRENCY",
	"DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY",
	"DOCUMENT_EXTRACTION_MAX_ATTEMPTS",
	"DOCUMENT_EXTRACTION_RETRY_BASE_MS",
	"DOCUMENT_EXTRACTION_RETRY_MAX_MS",
	"DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS",
	"DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS",
	"DOCUMENT_EXTRACTION_HEARTBEAT_MS",
	"DOCUMENT_EXTRACTION_INLINE_BUDGET_MS",
	"DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS",
	"DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES",
	"ANALYTICS_EXCLUDED_USER_IDS",
	"CONTEXT_DIAGNOSTICS_DEBUG",
	// Admin System redesign: keys that were env-only but are read live through
	// getConfig() on every call, so an admin_config row is enough — no restart.
	// Each one is surfaced on the System → Advanced page.
	"TEI_TIMEOUT_MS",
	"MEMORY_MAINTENANCE_INTERVAL_MINUTES",
	"ATTACHMENT_TRACE_DEBUG",
	"NORMAL_CHAT_DEBUG_OUTBOUND",
	"CONCURRENT_STREAM_LIMIT",
	"PER_USER_STREAM_LIMIT",
] as const;

export type AdminConfigKey = (typeof ADMIN_CONFIG_KEYS)[number];

export interface RuntimeConfig {
	attachmentTraceDebug: boolean;
	composerCommandRegistryEnabled: boolean;
	contextDiagnosticsDebug: boolean;
	appVersionOverride: string | null;
	titleGenUrl: string;
	titleGenApiKey: string;
	titleGenModel: string;
	titleGenSystemPromptEn: string;
	titleGenSystemPromptHu: string;
	titleGenSystemPromptCodeAppendixEn: string;
	titleGenSystemPromptCodeAppendixHu: string;
	contextSummarizerUrl: string;
	contextSummarizerApiKey: string;
	contextSummarizerModel: string;
	teiEmbedderUrl: string;
	teiEmbedderApiKey: string;
	teiEmbedderModel: string;
	teiEmbedderBatchSize: number;
	teiEmbedderDimensions: number;
	teiRerankerUrl: string;
	teiRerankerApiKey: string;
	teiRerankerModel: string;
	teiRerankerMaxTexts: number;
	teiTimeoutMs: number;
	requestTimeoutMs: number;
	modelTimeoutFailoverEnabled: boolean;
	modelTimeoutFailoverTimeoutMs: number;
	modelTimeoutFailoverTargetModel: ModelId;
	defaultNewUserModel: ModelId;
	hindsightUrl: string;
	hindsightAllowedUrls: string[];
	hindsightTenantKeys: string;
	hindsightTenantMasterKeys: string;
	hindsightTenantActiveKey: string;
	hindsightAdmissionKey: string;
	hindsightOvernightIdle: boolean;
	hindsightRestoreHold: boolean;
	hindsightWorkerEnabled: boolean;
	hindsightQuarantineEnabled: boolean;
	hindsightNewAccountsEnabled: boolean;
	hindsightConcurrency: number;
	hindsightCurationModel: ModelId | null;
	hindsightCurationGatewayModel: string;
	hindsightInferenceKey: string;
	memoryJudgeModel: ModelId;
	memoryConsolidationModel: ModelId;
	memoryJudgeIdleMinutes: number;
	memoryConsolidationIntervalMinutes: number;
	memoryJudgeDryRun: boolean;
	memoryRecallCorePercent: number;
	memoryRecallProjectPercent: number;
	memoryTemporaryEarlierDays: number;
	memoryOngoingQuietDays: number;
	memoryOngoingEarlierDays: number;
	memoryEarlierRerankMin: number;
	memoryEarlierRerankWordMin: number;
	memoryRetainWaitMinutes: number;
	memoryConsolidationWaitMinutes: number;
	atlasWorkerEnabled: boolean;
	atlasGlobalActiveLimit: number;
	atlasSynthesisModel: ModelId;
	atlasAuditModel: ModelId;
	atlasStaleMonths: number;
	// ADR 0063: Atlas v3's per-task models and knobs. A null model inherits.
	atlasV3AskModel: ModelId | null;
	atlasV3ResearcherModel: ModelId | null;
	atlasV3OutlineModel: ModelId | null;
	atlasV3WriterModel: ModelId | null;
	atlasV3CriticModel: ModelId | null;
	atlasV3CriticRounds: number;
	atlasV3ResearcherConcurrency: number;
	atlasV3SearchesPerStep: number;
	atlasV3PagesPerQuestionOverview: number;
	atlasV3PagesPerQuestionInDepth: number;
	atlasV3PagesPerQuestionExhaustive: number;
	atlasV3LanguageStandardHu: boolean;
	webPushVapidPublicKey: string;
	webPushVapidPrivateKey: string;
	webPushVapidSubject: string;
	maxMessageLength: number;
	maxModelContext: number;
	compactionUiThreshold: number;
	targetConstructedContext: number;
	model1MaxModelContext: number;
	model1CompactionUiThreshold: number;
	model1TargetConstructedContext: number;
	model1MaxMessageLength: number;
	model2MaxModelContext: number;
	model2CompactionUiThreshold: number;
	model2TargetConstructedContext: number;
	model2MaxMessageLength: number;
	workingSetDocumentTokenBudget: number;
	workingSetPromptTokenBudget: number;
	smallFileThresholdChars: number;
	sessionSecret: string;
	databasePath: string;
	model1: ModelConfig;
	model2: ModelConfig;
	model1IconAssetId: string | null;
	model2IconAssetId: string | null;
	model2Enabled: boolean;
	memoryMaintenanceIntervalMinutes: number;
	mineruApiUrl: string;
	comfyuiUrl: string;
	imageModel: ImageModel;
	comfyuiH3Url: string;
	comfyuiLtxUrl: string;
	ltxCaptionUrl: string;
	ltxCaptionModel: string;
	// Env-only, never an admin override (a local caption server usually has no key).
	ltxCaptionApiKey: string;
	ttsEnabled: boolean;
	ttsUrl: string;
	imageReferenceCap: number;
	imageExplicitFilterEnabled: boolean;
	mineruApiKey: string;
	mineruDefaultTier: string;
	mineruOcrMode: string;
	mineruJobTimeoutMs: number;
	mineruPollMinMs: number;
	mineruPollMaxMs: number;
	mineruRequestTimeoutMs: number;
	mineruTransferTimeoutMs: number;
	mineruCapabilitiesTtlMs: number;
	mineruBundleMaxBytes: number;
	mineruBundleUserQuotaBytes: number;
	mineruStructureChunkingEnabled: boolean;
	owntracksRecorderUrl: string;
	owntracksRecorderUser: string;
	owntracksRecorderPass: string;
	parallelApiKey: string;
	parallelBaseUrl: string;
	parallelFreeMonthlyUsd: number;
	orsBaseUrl: string;
	geocoderBaseUrl: string;
	orsCoverageLabel: string;
	routingOnDemandEnabled: boolean;
	routingRegionsDir: string;
	routingOrsImage: string;
	routingRegionXmx: string;
	routingRegionPortRange: string;
	routingRegionHostIp: string;
	routingRegionIdleMinutes: number;
	routingRegionMaxPbfMb: number;
	routingGeocoderImportContainer: string;
	routingLegacyRegionId: string;
	routingExtractMirrors: string;
	routingResidentRegionIds: string;
	routingGtfsFeeds: string;
	routingGtfsFeedExclude: string;
	routingGtfsRefreshDays: number;
	routingGtfsMaxMb: number;
	nativeHistoryEnabled: boolean;
	normalChatDebugOutbound: boolean;
	googleOauthClientId: string;
	googleOauthClientSecret: string;
	onedriveClientId: string;
	onedriveClientSecret: string;
	concurrentStreamLimit: number;
	perUserStreamLimit: number;
	systemPrompt: string;
	maxFileUploadSize: number;
	fileProductionMaxOutputs: number;
	fileProductionMaxSourceJsonBytes: number;
	fileProductionMaxProjectionBytes: number;
	fileProductionMaxPdfPages: number;
	fileProductionMaxTableRows: number;
	fileProductionMaxTableColumns: number;
	fileProductionMaxChartDataPoints: number;
	fileProductionMaxChartSeries: number;
	fileProductionMaxImageCount: number;
	fileProductionMaxImageBytes: number;
	fileProductionMaxTotalImageBytes: number;
	fileProductionSandboxTimeoutMs: number;
	fileProductionRendererTimeoutMs: number;
	fileProductionMaxOutputFileBytes: number;
	fileProductionMaxTotalOutputBytes: number;
	fileProductionStaleAttemptMs: number;
	fileProductionWorkerEnabled: boolean;
	documentExtractionWorkerEnabled: boolean;
	documentExtractionMaxConcurrency: number;
	documentExtractionPerUserConcurrency: number;
	documentExtractionMaxAttempts: number;
	documentExtractionRetryBaseMs: number;
	documentExtractionRetryMaxMs: number;
	documentExtractionOutageWindowMs: number;
	documentExtractionStaleAttemptMs: number;
	documentExtractionHeartbeatMs: number;
	documentExtractionInlineBudgetMs: number;
	documentExtractionPreflightWaitMs: number;
	documentExtractionMaxDirectTextBytes: number;
	analyticsExcludedUserIds: string[];
}

function buildDefaultConfig(): RuntimeConfig {
	return {
		...envConfig,
		model1: { ...envConfig.model1 },
		model2: { ...envConfig.model2 },
		appVersionOverride: null,
		model1IconAssetId: null,
		model2IconAssetId: null,
		hindsightUrl: envConfig.hindsightUrl,
		hindsightAllowedUrls: envConfig.hindsightAllowedUrls,
		hindsightTenantKeys: envConfig.hindsightTenantKeys,
		hindsightTenantMasterKeys: envConfig.hindsightTenantMasterKeys,
		hindsightTenantActiveKey: envConfig.hindsightTenantActiveKey,
		hindsightAdmissionKey: envConfig.hindsightAdmissionKey,
		hindsightOvernightIdle: envConfig.hindsightOvernightIdle,
		hindsightRestoreHold: envConfig.hindsightRestoreHold,
		hindsightWorkerEnabled: envConfig.hindsightWorkerEnabled,
		hindsightQuarantineEnabled: envConfig.hindsightQuarantineEnabled,
		hindsightNewAccountsEnabled: envConfig.hindsightNewAccountsEnabled,
		hindsightConcurrency: envConfig.hindsightConcurrency,
		hindsightCurationModel: envConfig.hindsightCurationModel,
		hindsightCurationGatewayModel: envConfig.hindsightCurationGatewayModel,
		hindsightInferenceKey: envConfig.hindsightInferenceKey,
		memoryJudgeModel: envConfig.memoryJudgeModel,
		memoryConsolidationModel: envConfig.memoryConsolidationModel,
		memoryJudgeIdleMinutes: envConfig.memoryJudgeIdleMinutes,
		memoryConsolidationIntervalMinutes:
			envConfig.memoryConsolidationIntervalMinutes,
		memoryJudgeDryRun: envConfig.memoryJudgeDryRun,
		memoryRecallCorePercent: envConfig.memoryRecallCorePercent,
		memoryRecallProjectPercent: envConfig.memoryRecallProjectPercent,
		memoryTemporaryEarlierDays: envConfig.memoryTemporaryEarlierDays,
		memoryOngoingQuietDays: envConfig.memoryOngoingQuietDays,
		memoryOngoingEarlierDays: envConfig.memoryOngoingEarlierDays,
		memoryEarlierRerankMin: envConfig.memoryEarlierRerankMin,
		memoryEarlierRerankWordMin: envConfig.memoryEarlierRerankWordMin,
		memoryRetainWaitMinutes: envConfig.memoryRetainWaitMinutes,
		memoryConsolidationWaitMinutes: envConfig.memoryConsolidationWaitMinutes,
		composerCommandRegistryEnabled:
			envConfig.composerCommandRegistryEnabled ?? true,
		analyticsExcludedUserIds: [],
	};
}

let runtimeConfig: RuntimeConfig = buildDefaultConfig();

type OverrideApplier = (config: RuntimeConfig, value: string) => void;

function parseIntOverride(value: string): number | undefined {
	const parsed = parseInt(value, 10);
	return Number.isNaN(parsed) ? undefined : parsed;
}

// Unlike parseIntOverride, "0" is a real value here and a fraction is allowed,
// so the only rejected inputs are the ones no allowance can mean: NaN and
// negatives. Anything else is returned as the admin typed it.
function parseFloatOverride(value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const parsed = Number.parseFloat(value);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function normalizeReasoningEffortOverride(
	value: string,
): ModelConfig["reasoningEffort"] {
	return value === "low" ||
		value === "none" ||
		value === "minimal" ||
		value === "medium" ||
		value === "high" ||
		value === "max" ||
		value === "xhigh"
		? value
		: null;
}

function normalizeThinkingTypeOverride(
	value: string,
): ModelConfig["thinkingType"] {
	return value === "enabled" || value === "disabled" ? value : null;
}

function normalizeConfiguredModelId(value: unknown): ModelId {
	if (value === "model1" || value === "model2") return value;
	if (typeof value === "string" && value.startsWith("provider:")) {
		return value as ModelId;
	}
	return "model1";
}

/**
 * ADR 0063's per-task model keys. Unlike `normalizeConfiguredModelId`, an
 * empty or unrecognised value resolves to `null` — "inherit the Atlas
 * synthesis or audit model" — rather than to `model1`, so clearing the admin
 * field restores the inherited model instead of pinning one.
 */
function normalizeOptionalConfiguredModelId(value: unknown): ModelId | null {
	if (value === "model1" || value === "model2") return value;
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed === "model1" || trimmed === "model2") return trimmed;
		if (trimmed.startsWith("provider:")) {
			const parts = trimmed.split(":");
			if (parts.length === 3 && parts[1] && parts[2]) return trimmed as ModelId;
		}
	}
	return null;
}

function positiveIntegerOrNull(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value > 0
		? value
		: null;
}

async function resolveLowestModelMaxMessageLength(
	config: RuntimeConfig,
): Promise<number> {
	const candidates = [
		positiveIntegerOrNull(config.model1MaxMessageLength),
		config.model2Enabled === false
			? null
			: positiveIntegerOrNull(config.model2MaxMessageLength),
	];

	return Math.min(
		...candidates.filter((value): value is number => value != null),
	);
}

function applyDerivedContextLimitDefaults(
	config: RuntimeConfig,
	overrides: Record<string, string>,
): void {
	if (overrides.MAX_MODEL_CONTEXT !== undefined) {
		if (overrides.COMPACTION_UI_THRESHOLD === undefined) {
			config.compactionUiThreshold = deriveCompactionUiThreshold(
				config.maxModelContext,
			);
		}
		if (overrides.TARGET_CONSTRUCTED_CONTEXT === undefined) {
			config.targetConstructedContext = deriveTargetConstructedContext(
				config.maxModelContext,
			);
		}
	}

	if (overrides.MODEL_1_MAX_MODEL_CONTEXT !== undefined) {
		if (overrides.MODEL_1_COMPACTION_UI_THRESHOLD === undefined) {
			config.model1CompactionUiThreshold = deriveCompactionUiThreshold(
				config.model1MaxModelContext,
			);
		}
		if (overrides.MODEL_1_TARGET_CONSTRUCTED_CONTEXT === undefined) {
			config.model1TargetConstructedContext = deriveTargetConstructedContext(
				config.model1MaxModelContext,
			);
		}
	}

	if (overrides.MODEL_2_MAX_MODEL_CONTEXT !== undefined) {
		if (overrides.MODEL_2_COMPACTION_UI_THRESHOLD === undefined) {
			config.model2CompactionUiThreshold = deriveCompactionUiThreshold(
				config.model2MaxModelContext,
			);
		}
		if (overrides.MODEL_2_TARGET_CONSTRUCTED_CONTEXT === undefined) {
			config.model2TargetConstructedContext = deriveTargetConstructedContext(
				config.model2MaxModelContext,
			);
		}
	}
}

function applyDerivedMaxMessageLengthDefaults(
	config: RuntimeConfig,
	overrides: Record<string, string>,
): void {
	if (
		overrides.MODEL_1_MAX_MODEL_CONTEXT !== undefined &&
		overrides.MODEL_1_MAX_MESSAGE_LENGTH === undefined
	) {
		config.model1MaxMessageLength = deriveMaxMessageLengthFromContextTokens(
			config.model1MaxModelContext,
		);
	}

	if (
		overrides.MODEL_2_MAX_MODEL_CONTEXT !== undefined &&
		overrides.MODEL_2_MAX_MESSAGE_LENGTH === undefined
	) {
		config.model2MaxMessageLength = deriveMaxMessageLengthFromContextTokens(
			config.model2MaxModelContext,
		);
	}
}

function validateConfiguredMemoryModelField(
	config: RuntimeConfig,
	field: "memoryJudgeModel" | "memoryConsolidationModel",
	label: string,
): void {
	const modelId = config[field]?.trim();
	if (!modelId) {
		config[field] = "model1";
		return;
	}

	if (modelId === "model1" || modelId === "model2") {
		if (!isModelEnabled(modelId, config)) {
			console.warn(
				`[CONFIG] ${label} "${modelId}" is not enabled. Falling back to "model1".`,
			);
			config[field] = "model1";
		}
		return;
	}

	if (modelId.startsWith("provider:")) {
		const parts = modelId.split(":");
		if (parts.length === 3 && parts[1] && parts[2]) {
			return;
		}
	}

	console.warn(
		`[CONFIG] Invalid ${label} format: "${modelId}". Expected "model1", "model2", or "provider:<providerId>:<modelId>". Falling back to "model1".`,
	);
	config[field] = "model1";
}

function validateMemoryJudgeAndConsolidationConfig(
	config: RuntimeConfig,
): void {
	validateConfiguredMemoryModelField(
		config,
		"memoryJudgeModel",
		"Memory judge model",
	);
	validateConfiguredMemoryModelField(
		config,
		"memoryConsolidationModel",
		"Memory consolidation model",
	);
}

function validateContextLimitTriples(config: RuntimeConfig): void {
	function invalidTriple(
		max: number,
		threshold: number,
		target: number,
	): boolean {
		return target >= max || threshold >= max;
	}

	if (
		invalidTriple(
			config.maxModelContext,
			config.compactionUiThreshold,
			config.targetConstructedContext,
		)
	) {
		config.targetConstructedContext = envConfig.targetConstructedContext;
		config.compactionUiThreshold = envConfig.compactionUiThreshold;
		config.maxModelContext = envConfig.maxModelContext;
	}

	if (
		invalidTriple(
			config.model1MaxModelContext,
			config.model1CompactionUiThreshold,
			config.model1TargetConstructedContext,
		)
	) {
		config.model1TargetConstructedContext =
			envConfig.model1TargetConstructedContext;
		config.model1CompactionUiThreshold = envConfig.model1CompactionUiThreshold;
		config.model1MaxModelContext = envConfig.model1MaxModelContext;
	}

	if (
		invalidTriple(
			config.model2MaxModelContext,
			config.model2CompactionUiThreshold,
			config.model2TargetConstructedContext,
		)
	) {
		config.model2TargetConstructedContext =
			envConfig.model2TargetConstructedContext;
		config.model2CompactionUiThreshold = envConfig.model2CompactionUiThreshold;
		config.model2MaxModelContext = envConfig.model2MaxModelContext;
	}
}

const overrideAppliers: Record<AdminConfigKey, OverrideApplier> = {
	MAX_MESSAGE_LENGTH: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.maxMessageLength = parsed;
	},
	MAX_MODEL_CONTEXT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.maxModelContext = parsed;
	},
	COMPACTION_UI_THRESHOLD: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.compactionUiThreshold = parsed;
	},
	TARGET_CONSTRUCTED_CONTEXT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.targetConstructedContext = parsed;
	},
	MODEL_1_MAX_MODEL_CONTEXT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model1MaxModelContext = parsed;
	},
	MODEL_1_COMPACTION_UI_THRESHOLD: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model1CompactionUiThreshold = parsed;
	},
	MODEL_1_TARGET_CONSTRUCTED_CONTEXT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model1TargetConstructedContext = parsed;
	},
	MODEL_1_MAX_MESSAGE_LENGTH: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model1MaxMessageLength = parsed;
	},
	MODEL_2_MAX_MODEL_CONTEXT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model2MaxModelContext = parsed;
	},
	MODEL_2_COMPACTION_UI_THRESHOLD: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model2CompactionUiThreshold = parsed;
	},
	MODEL_2_TARGET_CONSTRUCTED_CONTEXT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model2TargetConstructedContext = parsed;
	},
	MODEL_2_MAX_MESSAGE_LENGTH: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.model2MaxMessageLength = parsed;
	},
	WORKING_SET_DOCUMENT_TOKEN_BUDGET: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.workingSetDocumentTokenBudget = Math.max(100, parsed);
	},
	WORKING_SET_PROMPT_TOKEN_BUDGET: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.workingSetPromptTokenBudget = Math.max(1000, parsed);
	},
	SMALL_FILE_THRESHOLD_CHARS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.smallFileThresholdChars = Math.max(100, parsed);
	},
	MODEL_1_BASEURL: (config, value) => {
		config.model1.baseUrl = value;
	},
	MODEL_1_API_KEY: (config, value) => {
		config.model1.apiKey = value;
	},
	MODEL_1_NAME: (config, value) => {
		config.model1.modelName = value;
	},
	MODEL_1_DISPLAY_NAME: (config, value) => {
		config.model1.displayName = value;
	},
	MODEL_1_ICON_ASSET_ID: (config, value) => {
		config.model1IconAssetId = value.trim() || null;
	},
	MODEL_1_SYSTEM_PROMPT: (config, value) => {
		config.model1.systemPrompt =
			normalizeSystemPromptReference(value, "MODEL_1_SYSTEM_PROMPT") ?? "";
	},
	MODEL_1_MAX_TOKENS: (config, value) => {
		const parsed = parseIntOverride(value);
		config.model1.maxTokens = parsed !== undefined ? Math.max(1, parsed) : null;
	},
	MODEL_1_REASONING_EFFORT: (config, value) => {
		config.model1.reasoningEffort = normalizeReasoningEffortOverride(value);
	},
	MODEL_1_THINKING_TYPE: (config, value) => {
		config.model1.thinkingType = normalizeThinkingTypeOverride(value);
	},
	MODEL_2_BASEURL: (config, value) => {
		config.model2.baseUrl = value;
	},
	MODEL_2_API_KEY: (config, value) => {
		config.model2.apiKey = value;
	},
	MODEL_2_NAME: (config, value) => {
		config.model2.modelName = value;
	},
	MODEL_2_DISPLAY_NAME: (config, value) => {
		config.model2.displayName = value;
	},
	MODEL_2_ICON_ASSET_ID: (config, value) => {
		config.model2IconAssetId = value.trim() || null;
	},
	MODEL_2_SYSTEM_PROMPT: (config, value) => {
		config.model2.systemPrompt =
			normalizeSystemPromptReference(value, "MODEL_2_SYSTEM_PROMPT") ?? "";
	},
	MODEL_2_MAX_TOKENS: (config, value) => {
		const parsed = parseIntOverride(value);
		config.model2.maxTokens = parsed !== undefined ? Math.max(1, parsed) : null;
	},
	MODEL_2_REASONING_EFFORT: (config, value) => {
		config.model2.reasoningEffort = normalizeReasoningEffortOverride(value);
	},
	MODEL_2_THINKING_TYPE: (config, value) => {
		config.model2.thinkingType = normalizeThinkingTypeOverride(value);
	},
	MODEL_2_ENABLED: (config, value) => {
		config.model2Enabled = value === "true";
	},
	COMPOSER_COMMAND_REGISTRY_ENABLED: (config, value) => {
		config.composerCommandRegistryEnabled = value === "true";
	},
	TITLE_GEN_URL: (config, value) => {
		config.titleGenUrl = value;
	},
	TITLE_GEN_MODEL: (config, value) => {
		config.titleGenModel = value;
	},
	TITLE_GEN_SYSTEM_PROMPT_EN: (config, value) => {
		config.titleGenSystemPromptEn = value;
	},
	TITLE_GEN_SYSTEM_PROMPT_HU: (config, value) => {
		config.titleGenSystemPromptHu = value;
	},
	TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_EN: (config, value) => {
		config.titleGenSystemPromptCodeAppendixEn = value;
	},
	TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_HU: (config, value) => {
		config.titleGenSystemPromptCodeAppendixHu = value;
	},
	CONTEXT_SUMMARIZER_URL: (config, value) => {
		config.contextSummarizerUrl = value;
	},
	CONTEXT_SUMMARIZER_MODEL: (config, value) => {
		config.contextSummarizerModel = value;
	},
	TEI_EMBEDDER_URL: (config, value) => {
		config.teiEmbedderUrl = value;
	},
	TEI_EMBEDDER_MODEL: (config, value) => {
		config.teiEmbedderModel = value;
	},
	TEI_EMBEDDER_BATCH_SIZE: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.teiEmbedderBatchSize = Math.max(1, parsed);
	},
	TEI_EMBEDDER_DIMENSIONS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.teiEmbedderDimensions = Math.max(0, parsed);
	},
	TEI_RERANKER_URL: (config, value) => {
		config.teiRerankerUrl = value;
	},
	TEI_RERANKER_MODEL: (config, value) => {
		config.teiRerankerModel = value;
	},
	TEI_RERANKER_MAX_TEXTS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.teiRerankerMaxTexts = Math.max(1, parsed);
	},
	MINERU_API_URL: (config, value) => {
		config.mineruApiUrl = value;
	},
	COMFYUI_URL: (config, value) => {
		config.comfyuiUrl = value.trim();
	},
	IMAGE_MODEL: (config, value) => {
		const normalized = value.trim().toLowerCase();
		// The registry refuses anything else; a hand-edited row is ignored so the
		// env default (or the last good override) stays in effect.
		if (normalized === "h3" || normalized === "qwen") {
			config.imageModel = normalized;
		}
	},
	COMFYUI_H3_URL: (config, value) => {
		config.comfyuiH3Url = value.trim();
	},
	COMFYUI_LTX_URL: (config, value) => {
		config.comfyuiLtxUrl = value.trim();
	},
	LTX_CAPTION_URL: (config, value) => {
		config.ltxCaptionUrl = value.trim();
	},
	LTX_CAPTION_MODEL: (config, value) => {
		config.ltxCaptionModel = value.trim();
	},
	TTS_ENABLED: (config, value) => {
		config.ttsEnabled = value.trim() === "true";
	},
	TTS_URL: (config, value) => {
		config.ttsUrl = value.trim();
	},
	IMAGE_REFERENCE_CAP: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.imageReferenceCap = Math.max(1, Math.min(10, parsed));
	},
	IMAGE_EXPLICIT_FILTER_ENABLED: (config, value) => {
		config.imageExplicitFilterEnabled = value !== "false";
	},
	MINERU_API_KEY: (config, value) => {
		config.mineruApiKey = value.trim();
	},
	MINERU_DEFAULT_TIER: (config, value) => {
		const normalized = value.trim().toLowerCase();
		if (
			["auto", "flash", "basic", "standard", "advanced"].includes(normalized)
		) {
			config.mineruDefaultTier = normalized;
		}
	},
	MINERU_OCR_MODE: (config, value) => {
		const normalized = value.trim().toLowerCase();
		if (["auto", "txt", "ocr"].includes(normalized)) {
			config.mineruOcrMode = normalized;
		}
	},
	MINERU_JOB_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.mineruJobTimeoutMs = Math.max(10000, Math.min(3600000, parsed));
		}
	},
	MINERU_POLL_MIN_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.mineruPollMinMs = Math.max(250, Math.min(60000, parsed));
	},
	MINERU_POLL_MAX_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.mineruPollMaxMs = Math.max(1000, Math.min(300000, parsed));
	},
	MINERU_REQUEST_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.mineruRequestTimeoutMs = Math.max(1000, Math.min(300000, parsed));
	},
	MINERU_TRANSFER_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.mineruTransferTimeoutMs = Math.max(
				10000,
				Math.min(3600000, parsed),
			);
	},
	MINERU_CAPABILITIES_TTL_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.mineruCapabilitiesTtlMs = Math.max(0, Math.min(3600000, parsed));
	},
	MINERU_BUNDLE_MAX_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.mineruBundleMaxBytes = Math.max(
				1048576,
				Math.min(536870912, parsed),
			);
	},
	MINERU_BUNDLE_USER_QUOTA_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		// 0 is meaningful here — "no total budget" — so it must not be clamped
		// away by the `|| fallback` idiom or by a non-zero floor.
		if (parsed !== undefined)
			config.mineruBundleUserQuotaBytes = Math.max(
				0,
				Math.min(549755813888, parsed),
			);
	},
	MINERU_STRUCTURE_CHUNKING_ENABLED: (config, value) => {
		config.mineruStructureChunkingEnabled = value !== "false";
	},
	OWNTRACKS_RECORDER_URL: (config, value) => {
		config.owntracksRecorderUrl = value.trim();
	},
	OWNTRACKS_RECORDER_USER: (config, value) => {
		config.owntracksRecorderUser = value.trim();
	},
	OWNTRACKS_RECORDER_PASS: (config, value) => {
		config.owntracksRecorderPass = value;
	},
	PARALLEL_API_KEY: (config, value) => {
		config.parallelApiKey = value.trim();
	},
	PARALLEL_BASE_URL: (config, value) => {
		config.parallelBaseUrl = value.trim() || "https://api.parallel.ai";
	},
	PARALLEL_FREE_MONTHLY_USD: (config, value) => {
		const parsed = parseFloatOverride(value);
		if (parsed !== undefined) config.parallelFreeMonthlyUsd = parsed;
	},
	ORS_BASE_URL: (config, value) => {
		config.orsBaseUrl = value.trim();
	},
	GEOCODER_BASE_URL: (config, value) => {
		config.geocoderBaseUrl = value.trim();
	},
	ORS_COVERAGE_LABEL: (config, value) => {
		config.orsCoverageLabel = value.trim();
	},
	ROUTING_ON_DEMAND_ENABLED: (config, value) => {
		config.routingOnDemandEnabled = value.trim() === "true";
	},
	ROUTING_REGIONS_DIR: (config, value) => {
		config.routingRegionsDir = value.trim() || "./data/routing-regions";
	},
	ROUTING_ORS_IMAGE: (config, value) => {
		config.routingOrsImage =
			value.trim() || "openrouteservice/openrouteservice:latest";
	},
	ROUTING_REGION_XMX: (config, value) => {
		config.routingRegionXmx = value.trim() || "12g";
	},
	ROUTING_REGION_PORT_RANGE: (config, value) => {
		config.routingRegionPortRange = value.trim() || "8300-8399";
	},
	ROUTING_REGION_HOST_IP: (config, value) => {
		config.routingRegionHostIp = value.trim() || "127.0.0.1";
	},
	ROUTING_REGION_IDLE_MINUTES: (config, value) => {
		const parsed = parseInt(value, 10);
		if (Number.isFinite(parsed) && parsed >= 5) {
			config.routingRegionIdleMinutes = parsed;
		}
	},
	ROUTING_REGION_MAX_PBF_MB: (config, value) => {
		const parsed = parseInt(value, 10);
		if (Number.isFinite(parsed) && parsed >= 50) {
			config.routingRegionMaxPbfMb = parsed;
		}
	},
	ROUTING_GEOCODER_IMPORT_CONTAINER: (config, value) => {
		config.routingGeocoderImportContainer = value.trim();
	},
	ROUTING_LEGACY_REGION_ID: (config, value) => {
		config.routingLegacyRegionId = value.trim() || "hungary";
	},
	ROUTING_EXTRACT_MIRRORS: (config, value) => {
		config.routingExtractMirrors =
			value.trim() || "https://download.openstreetmap.fr/extracts";
	},
	ROUTING_RESIDENT_REGION_IDS: (config, value) => {
		config.routingResidentRegionIds = value.trim();
	},
	ROUTING_GTFS_FEEDS: (config, value) => {
		config.routingGtfsFeeds = value.trim();
	},
	ROUTING_GTFS_FEED_EXCLUDE: (config, value) => {
		config.routingGtfsFeedExclude = value.trim();
	},
	ROUTING_GTFS_REFRESH_DAYS: (config, value) => {
		const parsed = parseInt(value, 10);
		if (Number.isFinite(parsed) && parsed >= 1) {
			config.routingGtfsRefreshDays = parsed;
		}
	},
	ROUTING_GTFS_MAX_MB: (config, value) => {
		const parsed = parseInt(value, 10);
		if (Number.isFinite(parsed) && parsed >= 10) {
			config.routingGtfsMaxMb = parsed;
		}
	},
	NATIVE_HISTORY_ENABLED: (config, value) => {
		config.nativeHistoryEnabled = value.trim() !== "false";
	},
	GOOGLE_OAUTH_CLIENT_ID: (config, value) => {
		config.googleOauthClientId = value.trim();
	},
	GOOGLE_OAUTH_CLIENT_SECRET: (config, value) => {
		config.googleOauthClientSecret = value.trim();
	},
	ONEDRIVE_CLIENT_ID: (config, value) => {
		config.onedriveClientId = value.trim();
	},
	ONEDRIVE_CLIENT_SECRET: (config, value) => {
		config.onedriveClientSecret = value.trim();
	},
	APP_VERSION_OVERRIDE: (config, value) => {
		config.appVersionOverride = value.trim() || null;
	},
	SYSTEM_PROMPT: (config, value) => {
		config.systemPrompt =
			normalizeSystemPromptReference(value, "SYSTEM_PROMPT") ?? "";
	},
	MAX_FILE_UPLOAD_SIZE: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.maxFileUploadSize = Math.max(1048576, parsed);
	},
	REQUEST_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.requestTimeoutMs = Math.max(1000, parsed);
	},
	MODEL_TIMEOUT_FAILOVER_ENABLED: (config, value) => {
		config.modelTimeoutFailoverEnabled = value === "true";
	},
	MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.modelTimeoutFailoverTimeoutMs = Math.max(1000, parsed);
		}
	},
	MODEL_TIMEOUT_FAILOVER_TARGET_MODEL: (config, value) => {
		config.modelTimeoutFailoverTargetModel = normalizeConfiguredModelId(value);
	},
	DEFAULT_NEW_USER_MODEL: (config, value) => {
		config.defaultNewUserModel = normalizeConfiguredModelId(value);
	},
	MEMORY_JUDGE_MODEL: (config, value) => {
		config.memoryJudgeModel = normalizeConfiguredModelId(value);
	},
	MEMORY_CONSOLIDATION_MODEL: (config, value) => {
		config.memoryConsolidationModel = normalizeConfiguredModelId(value);
	},
	MEMORY_JUDGE_IDLE_MINUTES: (config, value) => {
		const n = Number.parseInt(value, 10);
		if (Number.isFinite(n) && n > 0) config.memoryJudgeIdleMinutes = n;
	},
	MEMORY_CONSOLIDATION_INTERVAL_MINUTES: (config, value) => {
		const n = Number.parseInt(value, 10);
		if (Number.isFinite(n) && n > 0)
			config.memoryConsolidationIntervalMinutes = n;
	},
	// A share that is not a whole percent from 0 to 100 leaves the current
	// value: a typo must not hand the whole recall budget to one lane.
	MEMORY_RECALL_CORE_PERCENT: (config, value) => {
		const percent = parseWholePercent(value);
		if (percent !== null) config.memoryRecallCorePercent = percent;
	},
	MEMORY_RECALL_PROJECT_PERCENT: (config, value) => {
		const percent = parseWholePercent(value);
		if (percent !== null) config.memoryRecallProjectPercent = percent;
	},
	// An aging threshold that is not a whole day count from 1 to 3650 leaves
	// the current value: a typo must not make every entry Earlier at once.
	MEMORY_TEMPORARY_EARLIER_DAYS: (config, value) => {
		const days = parseWholeDays(value);
		if (days !== null) config.memoryTemporaryEarlierDays = days;
	},
	MEMORY_ONGOING_QUIET_DAYS: (config, value) => {
		const days = parseWholeDays(value);
		if (days !== null) config.memoryOngoingQuietDays = days;
	},
	MEMORY_ONGOING_EARLIER_DAYS: (config, value) => {
		const days = parseWholeDays(value);
		if (days !== null) config.memoryOngoingEarlierDays = days;
	},
	// A floor that is not a plain decimal from 0 to 1 leaves the current value:
	// a typo must not let every Earlier entry in, or none.
	MEMORY_EARLIER_RERANK_MIN: (config, value) => {
		const floor = parseUnitInterval(value);
		if (floor !== null) config.memoryEarlierRerankMin = floor;
	},
	MEMORY_EARLIER_RERANK_WORD_MIN: (config, value) => {
		const floor = parseUnitInterval(value);
		if (floor !== null) config.memoryEarlierRerankWordMin = floor;
	},
	// A wait that is not a whole minute count from 1 to 1440 leaves the current
	// value: a typo must not make every Memory job give up on Hindsight at once.
	MEMORY_RETAIN_WAIT_MINUTES: (config, value) => {
		const minutes = parseWholeMinutes(value);
		if (minutes !== null) config.memoryRetainWaitMinutes = minutes;
	},
	MEMORY_CONSOLIDATION_WAIT_MINUTES: (config, value) => {
		const minutes = parseWholeMinutes(value);
		if (minutes !== null) config.memoryConsolidationWaitMinutes = minutes;
	},
	HINDSIGHT_CURATION_MODEL: (config, value) => {
		config.hindsightCurationModel = /^(model[12]|provider:[^:]+:[^:]+)$/.test(
			value.trim(),
		)
			? normalizeConfiguredModelId(value)
			: null;
		if (value.trim() && !config.hindsightCurationModel)
			config.hindsightCurationGatewayModel = "";
	},
	HINDSIGHT_URL: (config, value) => {
		config.hindsightUrl = value.trim();
	},
	HINDSIGHT_WORKER_ENABLED: (config, value) => {
		config.hindsightWorkerEnabled = value === "true";
	},
	HINDSIGHT_CONCURRENCY: (config, value) => {
		const n = Number(value);
		if (Number.isInteger(n) && n >= 1 && n <= 6)
			config.hindsightConcurrency = n;
	},
	MEMORY_JUDGE_DRY_RUN: (config, value) => {
		config.memoryJudgeDryRun = value.trim().toLowerCase() === "true";
	},
	ATLAS_WORKER_ENABLED: (config, value) => {
		config.atlasWorkerEnabled = value !== "false";
	},
	ATLAS_GLOBAL_ACTIVE_LIMIT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.atlasGlobalActiveLimit = Math.max(1, parsed);
	},
	ATLAS_SYNTHESIS_MODEL: (config, value) => {
		config.atlasSynthesisModel = normalizeConfiguredModelId(value);
	},
	ATLAS_AUDIT_MODEL: (config, value) => {
		config.atlasAuditModel = normalizeConfiguredModelId(value);
	},
	ATLAS_STALE_MONTHS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.atlasStaleMonths = Math.max(1, parsed);
	},
	// ADR 0063: per-task models. An EMPTY override clears the key back to
	// "inherit" rather than silently pinning model1, so an admin can undo a
	// per-task choice from the same field they set it in.
	ATLAS_V3_ASK_MODEL: (config, value) => {
		config.atlasV3AskModel = normalizeOptionalConfiguredModelId(value);
	},
	ATLAS_V3_RESEARCHER_MODEL: (config, value) => {
		config.atlasV3ResearcherModel = normalizeOptionalConfiguredModelId(value);
	},
	ATLAS_V3_OUTLINE_MODEL: (config, value) => {
		config.atlasV3OutlineModel = normalizeOptionalConfiguredModelId(value);
	},
	ATLAS_V3_WRITER_MODEL: (config, value) => {
		config.atlasV3WriterModel = normalizeOptionalConfiguredModelId(value);
	},
	ATLAS_V3_CRITIC_MODEL: (config, value) => {
		config.atlasV3CriticModel = normalizeOptionalConfiguredModelId(value);
	},
	ATLAS_V3_CRITIC_ROUNDS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.atlasV3CriticRounds = Math.min(3, Math.max(0, parsed));
		}
	},
	ATLAS_V3_RESEARCHER_CONCURRENCY: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.atlasV3ResearcherConcurrency = Math.min(8, Math.max(1, parsed));
		}
	},
	ATLAS_V3_SEARCHES_PER_STEP: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.atlasV3SearchesPerStep = Math.min(5, Math.max(3, parsed));
		}
	},
	ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.atlasV3PagesPerQuestionOverview = Math.min(6, Math.max(0, parsed));
		}
	},
	ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.atlasV3PagesPerQuestionInDepth = Math.min(6, Math.max(0, parsed));
		}
	},
	ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.atlasV3PagesPerQuestionExhaustive = Math.min(
				6,
				Math.max(0, parsed),
			);
		}
	},
	ATLAS_V3_LANGUAGE_STANDARD_HU: (config, value) => {
		config.atlasV3LanguageStandardHu = value.trim().toLowerCase() !== "false";
	},
	WEB_PUSH_VAPID_PUBLIC_KEY: (config, value) => {
		config.webPushVapidPublicKey = value.trim();
	},
	WEB_PUSH_VAPID_PRIVATE_KEY: (config, value) => {
		config.webPushVapidPrivateKey = value.trim();
	},
	WEB_PUSH_VAPID_SUBJECT: (config, value) => {
		config.webPushVapidSubject = value.trim() || "mailto:admin@localhost";
	},
	FILE_PRODUCTION_MAX_OUTPUTS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxOutputs = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxSourceJsonBytes = Math.max(1024, parsed);
	},
	FILE_PRODUCTION_MAX_PROJECTION_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxProjectionBytes = Math.max(1024, parsed);
	},
	FILE_PRODUCTION_MAX_PDF_PAGES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxPdfPages = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_TABLE_ROWS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxTableRows = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_TABLE_COLUMNS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxTableColumns = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_CHART_DATA_POINTS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxChartDataPoints = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_CHART_SERIES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxChartSeries = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_IMAGE_COUNT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxImageCount = Math.max(1, parsed);
	},
	FILE_PRODUCTION_MAX_IMAGE_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxImageBytes = Math.max(1024, parsed);
	},
	FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxTotalImageBytes = Math.max(1024, parsed);
	},
	FILE_PRODUCTION_SANDBOX_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionSandboxTimeoutMs = Math.max(1000, parsed);
	},
	FILE_PRODUCTION_RENDERER_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionRendererTimeoutMs = Math.max(1000, parsed);
	},
	FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxOutputFileBytes = Math.max(1024, parsed);
	},
	FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionMaxTotalOutputBytes = Math.max(1024, parsed);
	},
	FILE_PRODUCTION_STALE_ATTEMPT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.fileProductionStaleAttemptMs = Math.max(
				60000,
				Math.min(3600000, parsed),
			);
	},
	FILE_PRODUCTION_WORKER_ENABLED: (config, value) => {
		config.fileProductionWorkerEnabled = value !== "false";
	},
	// Document-extraction ledger. Each clamp below must match `env.ts`'s clamp
	// for the same key exactly; an admin write and a deployment env var have to
	// mean the same number, and no test compares the two.
	DOCUMENT_EXTRACTION_WORKER_ENABLED: (config, value) => {
		config.documentExtractionWorkerEnabled = value !== "false";
	},
	DOCUMENT_EXTRACTION_MAX_CONCURRENCY: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionMaxConcurrency = Math.max(
				1,
				Math.min(16, parsed),
			);
	},
	DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionPerUserConcurrency = Math.max(
				1,
				Math.min(16, parsed),
			);
	},
	DOCUMENT_EXTRACTION_MAX_ATTEMPTS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionMaxAttempts = Math.max(1, Math.min(10, parsed));
	},
	DOCUMENT_EXTRACTION_RETRY_BASE_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionRetryBaseMs = Math.max(
				100,
				Math.min(600000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_RETRY_MAX_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionRetryMaxMs = Math.max(
				1000,
				Math.min(3600000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionOutageWindowMs = Math.max(
				60000,
				Math.min(86400000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionStaleAttemptMs = Math.max(
				60000,
				Math.min(3600000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_HEARTBEAT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionHeartbeatMs = Math.max(
				1000,
				Math.min(120000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_INLINE_BUDGET_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionInlineBudgetMs = Math.max(
				0,
				Math.min(15000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionPreflightWaitMs = Math.max(
				0,
				Math.min(30000, parsed),
			);
	},
	DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.documentExtractionMaxDirectTextBytes = Math.max(
				1024,
				Math.min(134217728, parsed),
			);
	},
	ANALYTICS_EXCLUDED_USER_IDS: (config, value) => {
		try {
			const parsed: unknown = JSON.parse(value);
			if (
				Array.isArray(parsed) &&
				parsed.every((id): id is string => typeof id === "string")
			) {
				config.analyticsExcludedUserIds = parsed.filter((id) => id.length > 0);
			}
		} catch {
			config.analyticsExcludedUserIds = [];
		}
	},
	CONTEXT_DIAGNOSTICS_DEBUG: (config, value) => {
		config.contextDiagnosticsDebug = value === "true";
	},
	TEI_TIMEOUT_MS: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.teiTimeoutMs = Math.max(100, parsed);
	},
	MEMORY_MAINTENANCE_INTERVAL_MINUTES: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) {
			config.memoryMaintenanceIntervalMinutes = Math.max(0, parsed);
		}
	},
	ATTACHMENT_TRACE_DEBUG: (config, value) => {
		config.attachmentTraceDebug = value === "true";
	},
	// The env var is read as the literal "1" (see env.ts), so both spellings
	// are accepted here rather than only the admin UI's "true".
	NORMAL_CHAT_DEBUG_OUTBOUND: (config, value) => {
		const normalized = value.trim().toLowerCase();
		config.normalChatDebugOutbound =
			normalized === "true" || normalized === "1";
	},
	CONCURRENT_STREAM_LIMIT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined)
			config.concurrentStreamLimit = Math.max(1, parsed);
	},
	PER_USER_STREAM_LIMIT: (config, value) => {
		const parsed = parseIntOverride(value);
		if (parsed !== undefined) config.perUserStreamLimit = Math.max(1, parsed);
	},
};

export async function refreshConfig(): Promise<void> {
	const rows = await db.select().from(adminConfig);
	const overrides: Record<string, string> = Object.fromEntries(
		rows.map((r) => [r.key, r.value]),
	);
	const hasMaxMessageLengthOverride =
		overrides.MAX_MESSAGE_LENGTH !== undefined;

	const base = buildDefaultConfig();

	for (const key of ADMIN_CONFIG_KEYS) {
		const value = overrides[key];
		if (value === undefined) continue;
		overrideAppliers[key](base, value);
	}

	applyDerivedContextLimitDefaults(base, overrides);
	validateContextLimitTriples(base);
	applyDerivedMaxMessageLengthDefaults(base, overrides);
	validateMemoryJudgeAndConsolidationConfig(base);

	if (!hasMaxMessageLengthOverride) {
		base.maxMessageLength = await resolveLowestModelMaxMessageLength(base);
	}

	runtimeConfig = base;
	// Global SYSTEM_PROMPT overrides per-model system prompts
	if (runtimeConfig.systemPrompt) {
		runtimeConfig.model1.systemPrompt = runtimeConfig.systemPrompt;
		runtimeConfig.model2.systemPrompt = runtimeConfig.systemPrompt;
	}
}

export function getConfig(): RuntimeConfig {
	return runtimeConfig;
}

/** Source pictures one make_image call gives the picture server (1..10). */
export function getImageReferenceCap(): number {
	return runtimeConfig.imageReferenceCap;
}

/** Which picture model NEW pictures use. Queued takes keep their own model. */
export function getImageModel(): ImageModel {
	return runtimeConfig.imageModel;
}

/** The H3 picture server address, trimmed; empty means H3 is off. */
export function getComfyuiH3Url(): string {
	return runtimeConfig.comfyuiH3Url.trim();
}

/** The LTX video server address, trimmed; empty means video making is off. */
export function getComfyuiLtxUrl(): string {
	return runtimeConfig.comfyuiLtxUrl.trim();
}

/**
 * Video making is on only when the LTX server has an address. It is a third
 * engine beside the picture servers (LTX and H3 cannot be resident on the card
 * together), so it is never inferred from `COMFYUI_URL` or `COMFYUI_H3_URL`.
 */
export function isVideoMakingConfigured(
	config: Pick<RuntimeConfig, "comfyuiLtxUrl"> = runtimeConfig,
): boolean {
	return config.comfyuiLtxUrl.trim() !== "";
}

/**
 * The read-aloud speech service's address: trimmed, with no trailing slash, and
 * empty unless the feature is switched on AND has an address, so one without
 * the other leaves no speaker anywhere. Read it here, never from `env.ts`: an
 * admin override has to count.
 */
export function getReadAloudUrl(
	config: Pick<RuntimeConfig, "ttsEnabled" | "ttsUrl"> = runtimeConfig,
): string {
	if (!config.ttsEnabled) return "";
	return config.ttsUrl.trim().replace(/\/+$/u, "");
}

/** The caption endpoint's OpenAI-compatible base URL, trimmed; empty means no caption step. */
export function getLtxCaptionUrl(): string {
	return runtimeConfig.ltxCaptionUrl.trim();
}

/** The model the caption endpoint is asked for, trimmed. */
export function getLtxCaptionModel(): string {
	return runtimeConfig.ltxCaptionModel.trim();
}

/** The caption endpoint's bearer key. Environment only: it has no admin override. */
export function getLtxCaptionApiKey(): string {
	return runtimeConfig.ltxCaptionApiKey.trim();
}

/**
 * The caption step is on only when an admin pointed a URL and a model at one.
 * Without it `make_video` renders the person's motion idea unchanged; the
 * rewrite is an improvement, never a prerequisite.
 */
export function isVideoCaptionConfigured(
	config: Pick<
		RuntimeConfig,
		"ltxCaptionUrl" | "ltxCaptionModel"
	> = runtimeConfig,
): boolean {
	return (
		isLocalServiceUrl(config.ltxCaptionUrl) &&
		config.ltxCaptionModel.trim() !== ""
	);
}

/** The picture server address the given model uses. */
export function getComfyuiUrlForModel(model: ImageModel): string {
	return imageModelUrl(model, runtimeConfig).trim();
}

function imageModelUrl(
	model: ImageModel,
	config: { comfyuiUrl: string; comfyuiH3Url?: string },
): string {
	return model === "h3" ? (config.comfyuiH3Url ?? "") : config.comfyuiUrl;
}

/**
 * Picture making is on only when the SELECTED model has a server address.
 * `imageModel` is optional for callers (and test doubles) written before the
 * switch existed; they mean Qwen, the model every install ran first.
 */
export function isImageMakingConfigured(
	config: Pick<RuntimeConfig, "comfyuiUrl"> & {
		imageModel?: ImageModel;
		comfyuiH3Url?: string;
	},
): boolean {
	return imageModelUrl(config.imageModel ?? "qwen", config).trim() !== "";
}

export function getDocumentTokenBudget(): number {
	return runtimeConfig.workingSetDocumentTokenBudget;
}

export function getWorkingSetPromptTokenBudget(): number {
	return runtimeConfig.workingSetPromptTokenBudget;
}

export function getSmallFileThreshold(): number {
	return runtimeConfig.smallFileThresholdChars;
}

export function getMaxFileUploadSize(): number {
	return runtimeConfig.maxFileUploadSize;
}

// Per-model context limit getters

export function getMaxModelContext(modelId?: string): number {
	if (modelId === "model1") return runtimeConfig.model1MaxModelContext;
	if (modelId === "model2") return runtimeConfig.model2MaxModelContext;
	return runtimeConfig.maxModelContext;
}

export function getCompactionUiThreshold(modelId?: string): number {
	if (modelId === "model1") return runtimeConfig.model1CompactionUiThreshold;
	if (modelId === "model2") return runtimeConfig.model2CompactionUiThreshold;
	return runtimeConfig.compactionUiThreshold;
}

export function getTargetConstructedContext(modelId?: string): number {
	if (modelId === "model1") return runtimeConfig.model1TargetConstructedContext;
	if (modelId === "model2") return runtimeConfig.model2TargetConstructedContext;
	return runtimeConfig.targetConstructedContext;
}

export function getMaxMessageLength(modelId?: string): number {
	if (modelId === "model1") return runtimeConfig.model1MaxMessageLength;
	if (modelId === "model2") return runtimeConfig.model2MaxMessageLength;
	return runtimeConfig.maxMessageLength;
}

export function getAtlasStaleMonths(): number {
	return runtimeConfig.atlasStaleMonths;
}

/**
 * Admin-configurable. Non-secret. Zero means "charge every Parallel call" and
 * a fraction is allowed: the allowance is a dollar amount, so 2.5 is a real
 * setting and must not be rounded into a different allowance than the admin
 * entered. The USD → micros conversion happens once, at the call site that
 * books a call, so the billing rule itself stays integer-only.
 */
export function getParallelFreeMonthlyUsd(): number {
	return runtimeConfig.parallelFreeMonthlyUsd;
}

/**
 * Admin-configurable. The shares of each chat's memory space that native
 * Memory recall keeps: `corePercent` for the person's basics and, in a project
 * chat, `projectPercent` for that project's own memories. Whole percents from
 * 0 to 100; what the message is about fills the rest.
 */
export function getMemoryRecallShares(): {
	corePercent: number;
	projectPercent: number;
} {
	return {
		corePercent: runtimeConfig.memoryRecallCorePercent,
		projectPercent: runtimeConfig.memoryRecallProjectPercent,
	};
}

/**
 * Admin-configurable. When native Memory entries age, in whole days: a
 * temporary entry is Earlier `temporaryEarlierDays` after the later of its
 * last mention and its event; an ongoing one is quiet `ongoingQuietDays` and
 * Earlier `ongoingEarlierDays` after its last mention
 * (`memory-profile/entry-time.ts`). An entry is never quiet after it is
 * Earlier: a quiet threshold above the Earlier one (set so, or left behind by
 * lowering Earlier below quiet's default) reads as the Earlier threshold, and
 * such an entry goes from current straight to Earlier.
 */
export function getMemoryAgingThresholds(): {
	temporaryEarlierDays: number;
	ongoingQuietDays: number;
	ongoingEarlierDays: number;
} {
	return {
		temporaryEarlierDays: runtimeConfig.memoryTemporaryEarlierDays,
		ongoingQuietDays: Math.min(
			runtimeConfig.memoryOngoingQuietDays,
			runtimeConfig.memoryOngoingEarlierDays,
		),
		ongoingEarlierDays: runtimeConfig.memoryOngoingEarlierDays,
	};
}

/**
 * Admin-configurable. The floors of the Earlier gate's reranker check
 * (`memory-context/earlier-rerank.ts`), as scores from 0 to 1: an Earlier
 * entry in its bank's top three joins a turn when the reranker scores it at or
 * above `min`, or at or above `wordMin` when the words of the message mention
 * it too. A word floor above the main floor would never matter, so it reads as
 * the main floor.
 */
export function getMemoryEarlierRerank(): { min: number; wordMin: number } {
	return {
		min: runtimeConfig.memoryEarlierRerankMin,
		wordMin: Math.min(
			runtimeConfig.memoryEarlierRerankWordMin,
			runtimeConfig.memoryEarlierRerankMin,
		),
	};
}

/**
 * Admin-configurable. How long a Memory job waits for Hindsight to finish, in
 * all, across its attempts (`memory-profile/delivery-policy.ts`): a retain,
 * and a consolidation or the bank's quiet before a capture. Waiting spends
 * none of the job's attempts; past this the job ends `native_operation_timeout`.
 */
export function getMemoryNativeWaits(): {
	retainMs: number;
	consolidationMs: number;
} {
	return {
		retainMs: runtimeConfig.memoryRetainWaitMinutes * 60_000,
		consolidationMs: runtimeConfig.memoryConsolidationWaitMinutes * 60_000,
	};
}

/**
 * ADR 0063: the model configured for each Atlas v3 task. A `null` entry means
 * the task inherits ATLAS_SYNTHESIS_MODEL or ATLAS_AUDIT_MODEL; the inheritance
 * itself lives in `atlas-v3/config.ts` so the choice of which key a task falls
 * back to stays next to the tasks.
 */
export function getAtlasV3TaskModels(): {
	ask: ModelId | null;
	researcher: ModelId | null;
	outline: ModelId | null;
	writer: ModelId | null;
	critic: ModelId | null;
} {
	return {
		ask: runtimeConfig.atlasV3AskModel,
		researcher: runtimeConfig.atlasV3ResearcherModel,
		outline: runtimeConfig.atlasV3OutlineModel,
		writer: runtimeConfig.atlasV3WriterModel,
		critic: runtimeConfig.atlasV3CriticModel,
	};
}

/** ADR 0063: Atlas v3's runtime knobs. */
export function getAtlasV3Knobs(): {
	criticRounds: number;
	researcherConcurrency: number;
	searchesPerStep: number;
	pagesPerQuestion: { overview: number; inDepth: number; exhaustive: number };
	languageStandardHu: boolean;
} {
	return {
		criticRounds: runtimeConfig.atlasV3CriticRounds,
		researcherConcurrency: runtimeConfig.atlasV3ResearcherConcurrency,
		searchesPerStep: runtimeConfig.atlasV3SearchesPerStep,
		pagesPerQuestion: {
			overview: runtimeConfig.atlasV3PagesPerQuestionOverview,
			inDepth: runtimeConfig.atlasV3PagesPerQuestionInDepth,
			exhaustive: runtimeConfig.atlasV3PagesPerQuestionExhaustive,
		},
		languageStandardHu: runtimeConfig.atlasV3LanguageStandardHu,
	};
}

export function getAnalyticsExcludedUserIds(): string[] {
	return [...runtimeConfig.analyticsExcludedUserIds];
}

export function isModelEnabled(
	modelId: ModelId,
	config: RuntimeConfig = runtimeConfig,
): boolean {
	if (modelId === "model1") {
		return !!(config.model1.baseUrl && config.model1.modelName);
	}
	return (
		config.model2Enabled !== false &&
		!!(config.model2.baseUrl && config.model2.modelName)
	);
}

export function normalizeModelSelection(
	modelId: string | null | undefined,
	config: RuntimeConfig = runtimeConfig,
): ModelId {
	if (modelId === "model2" && config.model2Enabled !== false) {
		return "model2";
	}
	return "model1";
}

export async function normalizeModelSelectionWithProviders(
	modelId: string | null | undefined,
	config: RuntimeConfig = runtimeConfig,
): Promise<ModelId> {
	if (!modelId?.startsWith("provider:")) {
		return normalizeModelSelection(modelId, config);
	}

	const raw = modelId.slice("provider:".length);
	const [providerToken, modelToken] = raw.split(":");
	if (!providerToken) return normalizeModelSelection(null, config);

	try {
		const [
			{ getProviderByName, getProviderWithSecrets },
			{ listEnabledProviderModels },
		] = await Promise.all([
			import("$lib/server/services/providers"),
			import("$lib/server/services/provider-models"),
		]);
		let provider = await getProviderWithSecrets(providerToken).catch(
			() => null,
		);
		if (!provider) {
			const providerByName = await getProviderByName(providerToken).catch(
				() => null,
			);
			if (providerByName) {
				provider = await getProviderWithSecrets(providerByName.id).catch(
					() => null,
				);
			}
		}

		if (!provider?.enabled) return normalizeModelSelection(null, config);

		const models = await listEnabledProviderModels(provider.id).catch(() => []);
		const selectedModel = modelToken
			? models.find((model) => model.id === modelToken)
			: models[0];

		if (!selectedModel) return normalizeModelSelection(null, config);

		return `provider:${provider.id}:${selectedModel.id}` as ModelId;
	} catch {
		return normalizeModelSelection(null, config);
	}
}

export function modelIconUrl(
	iconAssetId: string | null | undefined,
): string | null {
	return projectedModelIconUrl(iconAssetId);
}

export function getAvailableModels(
	config: RuntimeConfig = runtimeConfig,
): Array<{
	id: ModelId;
	displayName: string;
	iconAssetId: string | null;
	iconUrl: string | null;
}> {
	return projectBuiltInAvailableModels(config);
}

export function getResolvedAdminConfigValues(
	config: RuntimeConfig = runtimeConfig,
): Record<AdminConfigKey, string> {
	return {
		MAX_MESSAGE_LENGTH: String(config.maxMessageLength),
		MAX_MODEL_CONTEXT: String(config.maxModelContext),
		COMPACTION_UI_THRESHOLD: String(config.compactionUiThreshold),
		TARGET_CONSTRUCTED_CONTEXT: String(config.targetConstructedContext),
		MODEL_1_MAX_MODEL_CONTEXT: String(config.model1MaxModelContext),
		MODEL_1_COMPACTION_UI_THRESHOLD: String(config.model1CompactionUiThreshold),
		MODEL_1_TARGET_CONSTRUCTED_CONTEXT: String(
			config.model1TargetConstructedContext,
		),
		MODEL_1_MAX_MESSAGE_LENGTH: String(config.model1MaxMessageLength),
		MODEL_2_MAX_MODEL_CONTEXT: String(config.model2MaxModelContext),
		MODEL_2_COMPACTION_UI_THRESHOLD: String(config.model2CompactionUiThreshold),
		MODEL_2_TARGET_CONSTRUCTED_CONTEXT: String(
			config.model2TargetConstructedContext,
		),
		MODEL_2_MAX_MESSAGE_LENGTH: String(config.model2MaxMessageLength),
		WORKING_SET_DOCUMENT_TOKEN_BUDGET: String(
			config.workingSetDocumentTokenBudget,
		),
		WORKING_SET_PROMPT_TOKEN_BUDGET: String(config.workingSetPromptTokenBudget),
		SMALL_FILE_THRESHOLD_CHARS: String(config.smallFileThresholdChars),
		MODEL_1_BASEURL: config.model1.baseUrl,
		MODEL_1_API_KEY: config.model1.apiKey,
		MODEL_1_NAME: config.model1.modelName,
		MODEL_1_DISPLAY_NAME: config.model1.displayName,
		MODEL_1_ICON_ASSET_ID: config.model1IconAssetId ?? "",
		MODEL_1_SYSTEM_PROMPT: getSystemPrompt(config.model1.systemPrompt),
		MODEL_1_MAX_TOKENS:
			config.model1.maxTokens != null ? String(config.model1.maxTokens) : "",
		MODEL_1_REASONING_EFFORT: config.model1.reasoningEffort ?? "",
		MODEL_1_THINKING_TYPE: config.model1.thinkingType ?? "",
		MODEL_2_BASEURL: config.model2.baseUrl,
		MODEL_2_API_KEY: config.model2.apiKey,
		MODEL_2_NAME: config.model2.modelName,
		MODEL_2_DISPLAY_NAME: config.model2.displayName,
		MODEL_2_ICON_ASSET_ID: config.model2IconAssetId ?? "",
		MODEL_2_SYSTEM_PROMPT: getSystemPrompt(config.model2.systemPrompt),
		MODEL_2_MAX_TOKENS:
			config.model2.maxTokens != null ? String(config.model2.maxTokens) : "",
		MODEL_2_REASONING_EFFORT: config.model2.reasoningEffort ?? "",
		MODEL_2_THINKING_TYPE: config.model2.thinkingType ?? "",
		MODEL_2_ENABLED: String(config.model2Enabled),
		COMPOSER_COMMAND_REGISTRY_ENABLED: String(
			config.composerCommandRegistryEnabled,
		),
		TITLE_GEN_URL: config.titleGenUrl,
		TITLE_GEN_MODEL: config.titleGenModel,
		TITLE_GEN_SYSTEM_PROMPT_EN: config.titleGenSystemPromptEn,
		TITLE_GEN_SYSTEM_PROMPT_HU: config.titleGenSystemPromptHu,
		TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_EN:
			config.titleGenSystemPromptCodeAppendixEn,
		TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_HU:
			config.titleGenSystemPromptCodeAppendixHu,
		CONTEXT_SUMMARIZER_URL: config.contextSummarizerUrl,
		CONTEXT_SUMMARIZER_MODEL: config.contextSummarizerModel,
		TEI_EMBEDDER_URL: config.teiEmbedderUrl,
		TEI_EMBEDDER_MODEL: config.teiEmbedderModel,
		TEI_EMBEDDER_BATCH_SIZE: String(config.teiEmbedderBatchSize),
		TEI_EMBEDDER_DIMENSIONS: String(config.teiEmbedderDimensions),
		TEI_RERANKER_URL: config.teiRerankerUrl,
		TEI_RERANKER_MODEL: config.teiRerankerModel,
		TEI_RERANKER_MAX_TEXTS: String(config.teiRerankerMaxTexts),
		MINERU_API_URL: config.mineruApiUrl,
		COMFYUI_URL: config.comfyuiUrl,
		IMAGE_MODEL: config.imageModel,
		COMFYUI_H3_URL: config.comfyuiH3Url,
		COMFYUI_LTX_URL: config.comfyuiLtxUrl,
		LTX_CAPTION_URL: config.ltxCaptionUrl,
		LTX_CAPTION_MODEL: config.ltxCaptionModel,
		TTS_ENABLED: config.ttsEnabled ? "true" : "false",
		TTS_URL: config.ttsUrl,
		IMAGE_REFERENCE_CAP: String(config.imageReferenceCap),
		IMAGE_EXPLICIT_FILTER_ENABLED: String(config.imageExplicitFilterEnabled),
		// Masked from day one. The four older API-key rows above return their
		// value in cleartext from GET /api/admin/config; that is the pattern this
		// key deliberately does NOT copy.
		MINERU_API_KEY: config.mineruApiKey ? "[set]" : "",
		MINERU_DEFAULT_TIER: config.mineruDefaultTier,
		MINERU_OCR_MODE: config.mineruOcrMode,
		MINERU_JOB_TIMEOUT_MS: String(config.mineruJobTimeoutMs),
		MINERU_POLL_MIN_MS: String(config.mineruPollMinMs),
		MINERU_POLL_MAX_MS: String(config.mineruPollMaxMs),
		MINERU_REQUEST_TIMEOUT_MS: String(config.mineruRequestTimeoutMs),
		MINERU_TRANSFER_TIMEOUT_MS: String(config.mineruTransferTimeoutMs),
		MINERU_CAPABILITIES_TTL_MS: String(config.mineruCapabilitiesTtlMs),
		MINERU_BUNDLE_MAX_BYTES: String(config.mineruBundleMaxBytes),
		MINERU_BUNDLE_USER_QUOTA_BYTES: String(config.mineruBundleUserQuotaBytes),
		MINERU_STRUCTURE_CHUNKING_ENABLED: String(
			config.mineruStructureChunkingEnabled,
		),
		OWNTRACKS_RECORDER_URL: config.owntracksRecorderUrl,
		OWNTRACKS_RECORDER_USER: config.owntracksRecorderUser,
		OWNTRACKS_RECORDER_PASS: config.owntracksRecorderPass ? "[set]" : "",
		PARALLEL_API_KEY: config.parallelApiKey,
		PARALLEL_BASE_URL: config.parallelBaseUrl,
		// Same plain-decimal rule as the registry's canonicaliser: this is the
		// value the System screen seeds the row's draft from and sends back on
		// the next save, so a `String(0.0000001)` "1e-7" here would be a field
		// the write endpoint refuses.
		PARALLEL_FREE_MONTHLY_USD: toPlainDecimal(config.parallelFreeMonthlyUsd),
		ORS_BASE_URL: config.orsBaseUrl,
		GEOCODER_BASE_URL: config.geocoderBaseUrl,
		ORS_COVERAGE_LABEL: config.orsCoverageLabel,
		ROUTING_ON_DEMAND_ENABLED: config.routingOnDemandEnabled ? "true" : "false",
		ROUTING_REGIONS_DIR: config.routingRegionsDir,
		ROUTING_ORS_IMAGE: config.routingOrsImage,
		ROUTING_REGION_XMX: config.routingRegionXmx,
		ROUTING_REGION_PORT_RANGE: config.routingRegionPortRange,
		ROUTING_REGION_HOST_IP: config.routingRegionHostIp,
		ROUTING_REGION_IDLE_MINUTES: String(config.routingRegionIdleMinutes),
		ROUTING_REGION_MAX_PBF_MB: String(config.routingRegionMaxPbfMb),
		ROUTING_GEOCODER_IMPORT_CONTAINER: config.routingGeocoderImportContainer,
		ROUTING_LEGACY_REGION_ID: config.routingLegacyRegionId,
		ROUTING_EXTRACT_MIRRORS: config.routingExtractMirrors,
		ROUTING_RESIDENT_REGION_IDS: config.routingResidentRegionIds,
		ROUTING_GTFS_FEEDS: config.routingGtfsFeeds,
		ROUTING_GTFS_FEED_EXCLUDE: config.routingGtfsFeedExclude,
		ROUTING_GTFS_REFRESH_DAYS: String(config.routingGtfsRefreshDays),
		ROUTING_GTFS_MAX_MB: String(config.routingGtfsMaxMb),
		NATIVE_HISTORY_ENABLED: config.nativeHistoryEnabled ? "true" : "false",
		GOOGLE_OAUTH_CLIENT_ID: config.googleOauthClientId,
		GOOGLE_OAUTH_CLIENT_SECRET: config.googleOauthClientSecret ? "[set]" : "",
		ONEDRIVE_CLIENT_ID: config.onedriveClientId,
		ONEDRIVE_CLIENT_SECRET: config.onedriveClientSecret ? "[set]" : "",
		APP_VERSION_OVERRIDE: config.appVersionOverride ?? "",
		SYSTEM_PROMPT: getSystemPrompt(config.systemPrompt),
		MAX_FILE_UPLOAD_SIZE: String(config.maxFileUploadSize),
		REQUEST_TIMEOUT_MS: String(config.requestTimeoutMs),
		MODEL_TIMEOUT_FAILOVER_ENABLED: String(config.modelTimeoutFailoverEnabled),
		MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS: String(
			config.modelTimeoutFailoverTimeoutMs,
		),
		MODEL_TIMEOUT_FAILOVER_TARGET_MODEL: config.modelTimeoutFailoverTargetModel,
		DEFAULT_NEW_USER_MODEL: config.defaultNewUserModel,
		MEMORY_JUDGE_MODEL: config.memoryJudgeModel,
		MEMORY_CONSOLIDATION_MODEL: config.memoryConsolidationModel,
		MEMORY_JUDGE_IDLE_MINUTES: String(config.memoryJudgeIdleMinutes),
		MEMORY_CONSOLIDATION_INTERVAL_MINUTES: String(
			config.memoryConsolidationIntervalMinutes,
		),
		MEMORY_RECALL_CORE_PERCENT: String(config.memoryRecallCorePercent),
		MEMORY_RECALL_PROJECT_PERCENT: String(config.memoryRecallProjectPercent),
		MEMORY_TEMPORARY_EARLIER_DAYS: String(config.memoryTemporaryEarlierDays),
		MEMORY_ONGOING_QUIET_DAYS: String(config.memoryOngoingQuietDays),
		MEMORY_ONGOING_EARLIER_DAYS: String(config.memoryOngoingEarlierDays),
		MEMORY_EARLIER_RERANK_MIN: toPlainDecimal(config.memoryEarlierRerankMin),
		MEMORY_EARLIER_RERANK_WORD_MIN: toPlainDecimal(
			config.memoryEarlierRerankWordMin,
		),
		MEMORY_RETAIN_WAIT_MINUTES: String(config.memoryRetainWaitMinutes),
		MEMORY_CONSOLIDATION_WAIT_MINUTES: String(
			config.memoryConsolidationWaitMinutes,
		),
		HINDSIGHT_URL: config.hindsightUrl,
		HINDSIGHT_WORKER_ENABLED: String(config.hindsightWorkerEnabled),
		HINDSIGHT_CONCURRENCY: String(config.hindsightConcurrency),
		HINDSIGHT_CURATION_MODEL: config.hindsightCurationModel ?? "",
		MEMORY_JUDGE_DRY_RUN: String(config.memoryJudgeDryRun),
		ATLAS_WORKER_ENABLED: String(config.atlasWorkerEnabled),
		ATLAS_GLOBAL_ACTIVE_LIMIT: String(config.atlasGlobalActiveLimit),
		ATLAS_SYNTHESIS_MODEL: config.atlasSynthesisModel,
		ATLAS_AUDIT_MODEL: config.atlasAuditModel,
		ATLAS_STALE_MONTHS: String(config.atlasStaleMonths),
		// An unset per-task model shows as "" — the effective-config view has to
		// distinguish "inherits ATLAS_SYNTHESIS_MODEL" from "pinned to model1".
		ATLAS_V3_ASK_MODEL: config.atlasV3AskModel ?? "",
		ATLAS_V3_RESEARCHER_MODEL: config.atlasV3ResearcherModel ?? "",
		ATLAS_V3_OUTLINE_MODEL: config.atlasV3OutlineModel ?? "",
		ATLAS_V3_WRITER_MODEL: config.atlasV3WriterModel ?? "",
		ATLAS_V3_CRITIC_MODEL: config.atlasV3CriticModel ?? "",
		ATLAS_V3_CRITIC_ROUNDS: String(config.atlasV3CriticRounds),
		ATLAS_V3_RESEARCHER_CONCURRENCY: String(
			config.atlasV3ResearcherConcurrency,
		),
		ATLAS_V3_SEARCHES_PER_STEP: String(config.atlasV3SearchesPerStep),
		ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW: String(
			config.atlasV3PagesPerQuestionOverview,
		),
		ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH: String(
			config.atlasV3PagesPerQuestionInDepth,
		),
		ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE: String(
			config.atlasV3PagesPerQuestionExhaustive,
		),
		ATLAS_V3_LANGUAGE_STANDARD_HU: String(config.atlasV3LanguageStandardHu),
		WEB_PUSH_VAPID_PUBLIC_KEY: config.webPushVapidPublicKey,
		WEB_PUSH_VAPID_PRIVATE_KEY: config.webPushVapidPrivateKey ? "[set]" : "",
		WEB_PUSH_VAPID_SUBJECT: config.webPushVapidSubject,
		FILE_PRODUCTION_MAX_OUTPUTS: String(config.fileProductionMaxOutputs),
		FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES: String(
			config.fileProductionMaxSourceJsonBytes,
		),
		FILE_PRODUCTION_MAX_PROJECTION_BYTES: String(
			config.fileProductionMaxProjectionBytes,
		),
		FILE_PRODUCTION_MAX_PDF_PAGES: String(config.fileProductionMaxPdfPages),
		FILE_PRODUCTION_MAX_TABLE_ROWS: String(config.fileProductionMaxTableRows),
		FILE_PRODUCTION_MAX_TABLE_COLUMNS: String(
			config.fileProductionMaxTableColumns,
		),
		FILE_PRODUCTION_MAX_CHART_DATA_POINTS: String(
			config.fileProductionMaxChartDataPoints,
		),
		FILE_PRODUCTION_MAX_CHART_SERIES: String(
			config.fileProductionMaxChartSeries,
		),
		FILE_PRODUCTION_MAX_IMAGE_COUNT: String(config.fileProductionMaxImageCount),
		FILE_PRODUCTION_MAX_IMAGE_BYTES: String(config.fileProductionMaxImageBytes),
		FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES: String(
			config.fileProductionMaxTotalImageBytes,
		),
		FILE_PRODUCTION_SANDBOX_TIMEOUT_MS: String(
			config.fileProductionSandboxTimeoutMs,
		),
		FILE_PRODUCTION_RENDERER_TIMEOUT_MS: String(
			config.fileProductionRendererTimeoutMs,
		),
		FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES: String(
			config.fileProductionMaxOutputFileBytes,
		),
		FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES: String(
			config.fileProductionMaxTotalOutputBytes,
		),
		FILE_PRODUCTION_STALE_ATTEMPT_MS: String(
			config.fileProductionStaleAttemptMs,
		),
		FILE_PRODUCTION_WORKER_ENABLED: String(config.fileProductionWorkerEnabled),
		DOCUMENT_EXTRACTION_WORKER_ENABLED: String(
			config.documentExtractionWorkerEnabled,
		),
		DOCUMENT_EXTRACTION_MAX_CONCURRENCY: String(
			config.documentExtractionMaxConcurrency,
		),
		DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY: String(
			config.documentExtractionPerUserConcurrency,
		),
		DOCUMENT_EXTRACTION_MAX_ATTEMPTS: String(
			config.documentExtractionMaxAttempts,
		),
		DOCUMENT_EXTRACTION_RETRY_BASE_MS: String(
			config.documentExtractionRetryBaseMs,
		),
		DOCUMENT_EXTRACTION_RETRY_MAX_MS: String(
			config.documentExtractionRetryMaxMs,
		),
		DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS: String(
			config.documentExtractionOutageWindowMs,
		),
		DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS: String(
			config.documentExtractionStaleAttemptMs,
		),
		DOCUMENT_EXTRACTION_HEARTBEAT_MS: String(
			config.documentExtractionHeartbeatMs,
		),
		DOCUMENT_EXTRACTION_INLINE_BUDGET_MS: String(
			config.documentExtractionInlineBudgetMs,
		),
		DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS: String(
			config.documentExtractionPreflightWaitMs,
		),
		DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES: String(
			config.documentExtractionMaxDirectTextBytes,
		),
		ANALYTICS_EXCLUDED_USER_IDS: JSON.stringify(
			config.analyticsExcludedUserIds,
		),
		CONTEXT_DIAGNOSTICS_DEBUG: String(config.contextDiagnosticsDebug),
		TEI_TIMEOUT_MS: String(config.teiTimeoutMs),
		MEMORY_MAINTENANCE_INTERVAL_MINUTES: String(
			config.memoryMaintenanceIntervalMinutes,
		),
		ATTACHMENT_TRACE_DEBUG: String(config.attachmentTraceDebug),
		NORMAL_CHAT_DEBUG_OUTBOUND: String(config.normalChatDebugOutbound),
		CONCURRENT_STREAM_LIMIT: String(config.concurrentStreamLimit),
		PER_USER_STREAM_LIMIT: String(config.perUserStreamLimit),
	};
}

// Returns the env-var default value for each admin config key (for UI display)
export function getEnvDefaults(): Record<AdminConfigKey, string> {
	return getResolvedAdminConfigValues(buildDefaultConfig());
}

export async function getAvailableModelsWithProviders(): Promise<
	Array<{
		id: ModelId;
		displayName: string;
		isThirdParty: boolean;
		iconAssetId: string | null;
		iconUrl: string | null;
	}>
> {
	return getAvailableModelsWithProvidersForSettings(runtimeConfig);
}
