// src/lib/server/env.ts
// Centralized environment configuration module
import type { ModelId } from "$lib/model-types";
import {
	DEFAULT_MAX_MODEL_CONTEXT_TOKENS,
	deriveDefaultCompactionUiThreshold as deriveCompactionUiThreshold,
	deriveDefaultTargetConstructedContext as deriveTargetConstructedContext,
	MIN_MODEL_CONTEXT_TOKENS,
} from "../model-context-defaults";
import { deriveMaxMessageLengthFromContextTokens } from "../model-limit-presets";
import { resolveSessionSecret } from "./session-secret";

export interface ModelConfig {
	baseUrl: string;
	apiKey: string;
	modelName: string;
	displayName: string;
	systemPrompt: string;
	maxTokens: number | null;
	reasoningEffort:
		| "none"
		| "minimal"
		| "low"
		| "medium"
		| "high"
		| "max"
		| "xhigh"
		| null;
	thinkingType: "enabled" | "disabled" | null;
}

/**
 * Which ComfyUI picture model new pictures use. Qwen keeps the existing 1 MP /
 * 4 MP print / transparent path on `COMFYUI_URL`; H3 uses its own server on
 * `COMFYUI_H3_URL` (12 MP new pictures, changes on a 2048 px short edge).
 */
export type ImageModel = "qwen" | "h3";

interface Config {
	alfyaiApiSigningKey: string;
	attachmentTraceDebug: boolean;
	composerCommandRegistryEnabled: boolean;
	contextDiagnosticsDebug: boolean;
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
	// Native Memory recall: percent of each chat's memory space kept for the
	// person's basics, and in a project chat for the project's own memories.
	memoryRecallCorePercent: number;
	memoryRecallProjectPercent: number;
	// Native Memory aging, in whole days: when a temporary entry becomes
	// Earlier, and when an ongoing one goes quiet and then Earlier.
	memoryTemporaryEarlierDays: number;
	memoryOngoingQuietDays: number;
	memoryOngoingEarlierDays: number;
	// The Earlier gate's reranker floors, scores from 0 to 1: an Earlier entry
	// in the top three joins a turn at or above `memoryEarlierRerankMin`, or at
	// or above `memoryEarlierRerankWordMin` when the words agree.
	memoryEarlierRerankMin: number;
	memoryEarlierRerankWordMin: number;
	// How long a Memory job waits for Hindsight, across its attempts, in whole
	// minutes: for a retain, and for a consolidation or the bank's quiet.
	memoryRetainWaitMinutes: number;
	memoryConsolidationWaitMinutes: number;
	atlasWorkerEnabled: boolean;
	atlasGlobalActiveLimit: number;
	atlasSynthesisModel: ModelId;
	atlasAuditModel: ModelId;
	atlasStaleMonths: number;
	/**
	 * ADR 0063: one model per Atlas v3 task. `null` means "inherit" —
	 * ATLAS_SYNTHESIS_MODEL for the researcher and writer, ATLAS_AUDIT_MODEL for
	 * the ask, outline and critic.
	 */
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
	// How long a user's assembled home summary is held, in milliseconds. `0`
	// is a real value — "no cache" — for an environment that writes the rows
	// the summary reads out-of-band: the e2e suite seeds SQLite behind the
	// server's back and runs with it off (playwright.config.ts). Not an admin
	// setting.
	homeSummaryCacheTtlMs: number;
	// Cap on the research_web answer-brief markdown emitted to the model, in
	// characters. fetch_url derives its own cap from the selected model's
	// context window instead and never reads this. A flat, operator-tunable
	// knob rather than an admin setting.
	webResearchBriefMaxChars: number;
	sessionSecret: string;
	databasePath: string;
	model1: ModelConfig;
	model2: ModelConfig;
	model2Enabled: boolean;
	memoryMaintenanceIntervalMinutes: number;
	mineruApiUrl: string;
	// Empty means picture making is off.
	comfyuiUrl: string;
	// Which picture model new pictures use. The Qwen path above stays as it is;
	// H3 has its own server address below.
	imageModel: ImageModel;
	// Empty means the H3 model cannot make pictures, even when selected. Only
	// read while `imageModel` is "h3".
	comfyuiH3Url: string;
	// The LTX video server. Empty means video making is off; it is a third
	// engine, separate from the two picture servers, because LTX and H3 cannot
	// be resident on the card together.
	comfyuiLtxUrl: string;
	// The caption endpoint of the video take: an OpenAI-compatible chat server
	// whose answer replaces the person's motion idea. Empty means no caption
	// step (the idea is rendered unchanged). The key is env-only.
	ltxCaptionUrl: string;
	ltxCaptionModel: string;
	ltxCaptionApiKey: string;
	// Read aloud: the speech service in deploy/speech-service/ (loopback, port
	// 1920). The speaker shows only when the switch is on AND the address is
	// set; either one missing leaves no speaker anywhere.
	ttsEnabled: boolean;
	ttsUrl: string;
	imageReferenceCap: number;
	// The explicit-picture filter (request check and picture check). On unless
	// the environment says "false"; an admin may turn it off at runtime.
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
	// On-box OwnTracks Recorder base URL (e.g. http://127.0.0.1:8083). Admin
	// config only — the user never supplies this (see providers/owntracks.ts)
	// — so, unlike Immich/Nextcloud's user-pasted serverUrl, this is
	// intentionally NOT run through the SSRF guard (assertPublicHttpsUrl):
	// there is no user-controlled fetch target here to protect against.
	owntracksRecorderUrl: string;
	owntracksRecorderUser: string;
	owntracksRecorderPass: string;
	parallelApiKey: string;
	parallelBaseUrl: string;
	// Parallel's list price is free to users while the whole server's spend for
	// the current calendar month is at or below this many US dollars. Zero is a
	// real value — "charge everything, never free" — and a fraction is allowed,
	// because the allowance is a dollar amount rather than a call count.
	parallelFreeMonthlyUsd: number;
	// On-box OpenRouteService (ORS) v2 API base URL for the map_route tool
	// (e.g. http://127.0.0.1:8080/ors). Admin config only — the user never
	// supplies this. Empty => the routing tool degrades to "unavailable" and is
	// not registered. Self-hosted, so nothing leaves the box.
	orsBaseUrl: string;
	// Optional geocoder base URL (Nominatim `/search` JSON API) for resolving
	// place-name strings to coordinates. ORS core ships no geocoder, so this is
	// a separate service. Empty => geocoding degrades ("pass coordinates").
	geocoderBaseUrl: string;
	// Optional label for the region the ORS graph covers (e.g. "Hungary").
	// Shown to the model in the map_route description and in out-of-coverage
	// failures so it can explain the limit instead of calling the tool "down".
	orsCoverageLabel: string;
	// On-demand routing coverage (region manager). See routing/region-manager.ts.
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
	// Comma-separated mirror bases tried when Geofabrik cannot serve an
	// extract (Geofabrik's *.osm.pbf endpoints answered 502 for days in
	// September 2026 while its index stayed up).
	routingExtractMirrors: string;
	// Comma-separated Geofabrik ids that are downloaded on start and never
	// stopped by the idle sweep.
	routingResidentRegionIds: string;
	// Public-transport timetables. `regionId=url[|url...][,regionId=...]` — `|`
	// separates the feeds of one region, `,` separates regions. Empty or the
	// literal "catalogue" uses the shipped feed catalogue (gtfs-catalogue.ts),
	// which is national for Hungary, Ireland and the Netherlands. A region with
	// feeds gets a `public-transport` profile built into its ORS container;
	// regions without one keep road routing only.
	routingGtfsFeeds: string;
	// `regionId:feedId[,regionId:feedId...]` dropped from the resolved feed set
	// (`regionId:*` drops a whole region). For feeds an operator may not
	// redistribute — e.g. `hungary:mav-gysev` without MÁV's request form.
	routingGtfsFeedExclude: string;
	// How old a downloaded GTFS feed may get before the region's
	// public-transport graph is rebuilt from a fresh download (nightly window).
	routingGtfsRefreshDays: number;
	// Hard cap on a single GTFS feed download, in MB.
	routingGtfsMaxMb: number;
	// Tile proxy for the inline map_route card (GET /api/map-tiles/[z]/[x]/[y]).
	// There is no self-hosted tile server yet, so this proxies+caches OSM's
	// standard raster tiles. Swapping to a self-hosted server later is a
	// one-line change: point mapTileUpstreamBaseUrl at it instead.
	mapTileUpstreamBaseUrl: string;
	// Contact appended to the tile proxy's User-Agent, per OSM's tile usage
	// policy ("identify with a valid User-Agent... include a way to contact
	// you"), e.g. an email or URL. Empty => the header identifies only the
	// app name.
	mapTileContact: string;
	// Disk cache directory for proxied tiles.
	mapTilesDir: string;
	// Send prior turns as native chat messages (with tool parts) instead of a
	// flattened "Session Context" block. Default on; the flag is the rollback.
	nativeHistoryEnabled: boolean;
	// Log the outbound message shape (roles, part types, token estimates —
	// never content) for each model call. Verification aid; off by default.
	normalChatDebugOutbound: boolean;
	googleOauthClientId: string;
	googleOauthClientSecret: string;
	onedriveClientId: string;
	onedriveClientSecret: string;
	concurrentStreamLimit: number;
	systemPrompt: string;
	perUserStreamLimit: number;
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
	fileProductionStaleAttemptMs: number;
	fileProductionWorkerEnabled: boolean;
	fileProductionMaxOutputFileBytes: number;
	fileProductionMaxTotalOutputBytes: number;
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
}

export function getDatabasePath(env: NodeJS.ProcessEnv = process.env): string {
	return env.DATABASE_PATH || "./data/chat.db";
}

const DEFAULT_ADAPTER_BODY_SIZE_LIMIT = "100M";
const BYTE_SUFFIX_MULTIPLIERS: Record<string, number> = {
	K: 1024,
	M: 1024 * 1024,
	G: 1024 * 1024 * 1024,
};

function parseByteSizeLimit(value: string): number {
	const trimmed = value.trim();
	if (/^infinity$/i.test(trimmed)) return Infinity;

	const suffix = trimmed.at(-1)?.toUpperCase() ?? "";
	const multiplier = BYTE_SUFFIX_MULTIPLIERS[suffix] ?? 1;
	const numeric = multiplier === 1 ? trimmed : trimmed.slice(0, -1);
	return Number(numeric) * multiplier;
}

export function getAdapterBodySizeLimitBytes(
	env: NodeJS.ProcessEnv = process.env,
): number {
	return parseByteSizeLimit(
		env.BODY_SIZE_LIMIT || DEFAULT_ADAPTER_BODY_SIZE_LIMIT,
	);
}

function normalizeModelReasoningEffort(
	value: string | undefined,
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

function normalizeModelThinkingType(
	value: string | undefined,
): ModelConfig["thinkingType"] {
	return value === "enabled" || value === "disabled" ? value : null;
}

function validateConfiguredModelIdEnv(
	value: string | undefined,
	key: string,
	fallback: ModelId = "model1",
): ModelId {
	const trimmed = value?.trim();
	if (!trimmed) return fallback;

	if (trimmed === "model1" || trimmed === "model2") {
		return trimmed;
	}

	if (trimmed.startsWith("provider:")) {
		const parts = trimmed.split(":");
		if (parts.length === 3 && parts[1] && parts[2]) {
			return trimmed as ModelId;
		}
	}

	console.warn(
		`[CONFIG] Invalid ${key} format: "${value}". Expected "model1", "model2", or "provider:<providerId>:<modelId>". Using "${fallback}".`,
	);
	return fallback;
}

function normalizeConfiguredModelId(value: unknown): ModelId {
	if (value === "model1" || value === "model2") return value;
	if (typeof value === "string" && value.startsWith("provider:")) {
		return value as ModelId;
	}
	return "model1";
}

function parseIntegerEnv(value: string | undefined, fallback: number): number {
	const parsed = parseInt(value ?? "", 10);
	return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * A whole percent from 0 to 100 written as digits, or null for anything else
 * (text, a fraction, a sign, a value above 100), so the caller keeps what it
 * had: the environment its default, an admin override the current value.
 */
export function parseWholePercent(value: string | undefined): number | null {
	const trimmed = value?.trim() ?? "";
	if (!/^\d{1,3}$/.test(trimmed)) return null;
	const percent = Number(trimmed);
	return percent <= 100 ? percent : null;
}

/**
 * A whole number of days from 1 to 3650 written as digits, or null for
 * anything else, so the caller keeps what it had (a default, or the current
 * value for an admin override). Zero is refused: an entry would age at once.
 */
export function parseWholeDays(value: string | undefined): number | null {
	const trimmed = value?.trim() ?? "";
	if (!/^\d{1,4}$/.test(trimmed)) return null;
	const days = Number(trimmed);
	return days >= 1 && days <= 3650 ? days : null;
}

/**
 * A whole number of minutes from 1 to 1440 (a day) written as digits, or null
 * for anything else, so the caller keeps what it had. Zero is refused: a job
 * would give up on Hindsight before asking it once.
 */
export function parseWholeMinutes(value: string | undefined): number | null {
	const trimmed = value?.trim() ?? "";
	if (!/^\d{1,4}$/.test(trimmed)) return null;
	const minutes = Number(trimmed);
	return minutes >= 1 && minutes <= 1440 ? minutes : null;
}

/**
 * A plain decimal from 0 to 1 ("0.002", ".5", "1"), or null for anything else
 * (a sign, an exponent, a word), so the caller keeps what it had: a typo must
 * not move a score floor to a value nobody typed.
 */
export function parseUnitInterval(value: string | undefined): number | null {
	const trimmed = value?.trim() ?? "";
	if (!/^\d*\.?\d+$/.test(trimmed)) return null;
	const parsed = Number(trimmed);
	return parsed >= 0 && parsed <= 1 ? parsed : null;
}

/**
 * An OPTIONAL model key. Unset (or unreadable) means "inherit", which is not
 * the same as "model1": ADR 0063's per-task model keys must be absent by
 * default so a deployment that sets none keeps the synthesis/audit model
 * split.
 */
function parseOptionalConfiguredModelIdEnv(
	value: string | undefined,
	key: string,
): ModelId | null {
	const trimmed = value?.trim();
	if (!trimmed) return null;
	if (trimmed === "model1" || trimmed === "model2") return trimmed;
	if (trimmed.startsWith("provider:")) {
		const parts = trimmed.split(":");
		if (parts.length === 3 && parts[1] && parts[2]) return trimmed as ModelId;
	}
	console.warn(
		`[CONFIG] Invalid ${key} format: "${value}". Expected "model1", "model2", or "provider:<providerId>:<modelId>". Inheriting the Atlas synthesis/audit model instead.`,
	);
	return null;
}

function parsePositiveIntegerEnv(
	value: string | undefined,
	fallback: number,
	minimum = 1,
): number {
	const parsed = parseInt(value ?? "", 10);
	return Math.max(
		minimum,
		Number.isNaN(parsed) || parsed <= 0 ? fallback : parsed,
	);
}

// For settings where 0 is a real value and a fraction is meaningful. A
// negative or unparseable value falls back to the default rather than being
// clamped to 0, which would silently turn "misconfigured" into "charge
// everything". The admin-config registry is the real gate for stored
// overrides; this only guards a hand-edited environment.
function parseNonNegativeNumberEnv(
	value: string | undefined,
	fallback: number,
): number {
	const parsed = Number.parseFloat(value ?? "");
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

// The whole-number twin of parseNonNegativeNumberEnv, on the same terms: 0 is
// a real value, and a negative or unparseable one falls back to the default
// instead of being clamped to 0.
function parseNonNegativeIntegerEnv(
	value: string | undefined,
	fallback: number,
): number {
	const parsed = Number.parseInt(value ?? "", 10);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * The tier MinerU is asked for by default. `auto` means "send no `tier` key at
 * all and let the server's start-up tier decide" — deliberately distinct from
 * naming a tier, because `tier: null` is a 400 on the real V1 API.
 *
 * An unrecognised value clamps to `auto` rather than throwing: the admin route
 * validates this key against its `select` spec, so the only way a bad value
 * reaches here is a hand-edited environment, where refusing to boot would be a
 * worse outcome than falling back to the server's own choice.
 */
function normalizeMineruDefaultTier(value: string | undefined): string {
	const normalized = (value ?? "").trim().toLowerCase();
	return ["auto", "flash", "basic", "standard", "advanced"].includes(normalized)
		? normalized
		: "auto";
}

/** Same rule for `ocr_mode`, where `auto` also means "omit the key". */
function normalizeMineruOcrMode(value: string | undefined): string {
	const normalized = (value ?? "").trim().toLowerCase();
	return ["auto", "txt", "ocr"].includes(normalized) ? normalized : "auto";
}

/**
 * The picture model. `qwen` is the behaviour every install has today, so a
 * missing or unrecognised value keeps it instead of refusing to boot; the admin
 * route validates the two names before a stored override can reach here.
 */
function normalizeImageModel(value: string | undefined): ImageModel {
	return (value ?? "").trim().toLowerCase() === "h3" ? "h3" : "qwen";
}

/**
 * A bounded integer whose valid range INCLUDES zero, so the `|| fallback` idiom
 * the older keys use would silently turn a deliberate `0` back into the
 * default. Used by the two extraction wait budgets, where `0` means "never wait
 * inline" and is a setting an admin may legitimately want.
 */
function clampParsedInt(
	value: string | undefined,
	fallback: number,
	min: number,
	max: number,
): number {
	const parsed = parseInt(value ?? "", 10);
	return Math.max(min, Math.min(max, Number.isNaN(parsed) ? fallback : parsed));
}

// Read and validate environment variables
function readConfig(): Config {
	// SESSION_SECRET derives the encryption keys for stored connection secrets
	// and provider API keys, so a deployment must not run on the public
	// development fallback. That is enforced at the two real runtime entry
	// points — `init` in src/hooks.server.ts and scripts/prepare-db.ts — via
	// assertSessionSecret().
	//
	// It is deliberately NOT enforced here. `readConfig()` runs at BUILD time:
	// src/lib/server/config-store.ts calls buildDefaultConfig() at module
	// scope, and SvelteKit's postbuild `analyse` pass imports that module to
	// read each route's prerender/ssr/csr exports. A throw on this line makes
	// `npm run build` fail on any host whose environment happens to carry
	// NODE_ENV=production without the secret — including the deploy script,
	// which sources shared/.env before building. Failing the build is the one
	// outcome worse than the lazy check, because it takes down deploys that
	// have nothing to do with the secret.
	const sessionSecret = resolveSessionSecret();

	const databasePath = getDatabasePath();
	// Atlas runs pipeline v3 exclusively (Phase B of the v3-only
	// consolidation); the v1/v2 pipelines and this switch are gone. Rollback
	// is the `atlas-v1-v2-final` tag, not a config value.
	if (process.env.ATLAS_PIPELINE) {
		console.warn(
			"[CONFIG] ATLAS_PIPELINE is no longer read; Atlas always runs pipeline v3.",
		);
	}
	const model2Enabled = process.env.MODEL_2_ENABLED !== "false";
	// MINERU_JOB_TIMEOUT_MS replaces MINERU_TIMEOUT_MS. The old variable is kept
	// in the chain for one release so an unchanged `.env` on a deployed box does
	// not silently fall back to the default the day this ships; the admin_config
	// half of the rename is done by the 1777140000098 migration.
	const mineruJobTimeoutMs = clampParsedInt(
		process.env.MINERU_JOB_TIMEOUT_MS ||
			process.env.MINERU_TIMEOUT_MS ||
			process.env.REQUEST_TIMEOUT_MS,
		300000,
		10000,
		3600000,
	);
	const maxModelContext = parsePositiveIntegerEnv(
		process.env.MAX_MODEL_CONTEXT,
		DEFAULT_MAX_MODEL_CONTEXT_TOKENS,
		MIN_MODEL_CONTEXT_TOKENS,
	);
	const compactionUiThreshold =
		process.env.COMPACTION_UI_THRESHOLD !== undefined
			? parsePositiveIntegerEnv(
					process.env.COMPACTION_UI_THRESHOLD,
					deriveCompactionUiThreshold(maxModelContext),
				)
			: deriveCompactionUiThreshold(maxModelContext);
	const targetConstructedContext =
		process.env.TARGET_CONSTRUCTED_CONTEXT !== undefined
			? parsePositiveIntegerEnv(
					process.env.TARGET_CONSTRUCTED_CONTEXT,
					deriveTargetConstructedContext(maxModelContext),
				)
			: deriveTargetConstructedContext(maxModelContext);
	const model1MaxModelContext = parsePositiveIntegerEnv(
		process.env.MODEL_1_MAX_MODEL_CONTEXT ?? process.env.MAX_MODEL_CONTEXT,
		maxModelContext,
		MIN_MODEL_CONTEXT_TOKENS,
	);
	const model1CompactionUiThreshold =
		process.env.MODEL_1_COMPACTION_UI_THRESHOLD !== undefined
			? parsePositiveIntegerEnv(
					process.env.MODEL_1_COMPACTION_UI_THRESHOLD,
					deriveCompactionUiThreshold(model1MaxModelContext),
				)
			: process.env.COMPACTION_UI_THRESHOLD !== undefined
				? compactionUiThreshold
				: deriveCompactionUiThreshold(model1MaxModelContext);
	const model1TargetConstructedContext =
		process.env.MODEL_1_TARGET_CONSTRUCTED_CONTEXT !== undefined
			? parsePositiveIntegerEnv(
					process.env.MODEL_1_TARGET_CONSTRUCTED_CONTEXT,
					deriveTargetConstructedContext(model1MaxModelContext),
				)
			: process.env.TARGET_CONSTRUCTED_CONTEXT !== undefined
				? targetConstructedContext
				: deriveTargetConstructedContext(model1MaxModelContext);
	const model2MaxModelContext = parsePositiveIntegerEnv(
		process.env.MODEL_2_MAX_MODEL_CONTEXT ?? process.env.MAX_MODEL_CONTEXT,
		maxModelContext,
		MIN_MODEL_CONTEXT_TOKENS,
	);
	const model2CompactionUiThreshold =
		process.env.MODEL_2_COMPACTION_UI_THRESHOLD !== undefined
			? parsePositiveIntegerEnv(
					process.env.MODEL_2_COMPACTION_UI_THRESHOLD,
					deriveCompactionUiThreshold(model2MaxModelContext),
				)
			: process.env.COMPACTION_UI_THRESHOLD !== undefined
				? compactionUiThreshold
				: deriveCompactionUiThreshold(model2MaxModelContext);
	const model2TargetConstructedContext =
		process.env.MODEL_2_TARGET_CONSTRUCTED_CONTEXT !== undefined
			? parsePositiveIntegerEnv(
					process.env.MODEL_2_TARGET_CONSTRUCTED_CONTEXT,
					deriveTargetConstructedContext(model2MaxModelContext),
				)
			: process.env.TARGET_CONSTRUCTED_CONTEXT !== undefined
				? targetConstructedContext
				: deriveTargetConstructedContext(model2MaxModelContext);
	const parsedMaxMessageLength = parseInt(
		process.env.MAX_MESSAGE_LENGTH || "",
		10,
	);
	const explicitMaxMessageLength = Number.isNaN(parsedMaxMessageLength)
		? null
		: Math.max(1, parsedMaxMessageLength);
	const model1MaxMessageLength = Math.max(
		1,
		parseInt(process.env.MODEL_1_MAX_MESSAGE_LENGTH || "", 10) ||
			explicitMaxMessageLength ||
			deriveMaxMessageLengthFromContextTokens(model1MaxModelContext),
	);
	const model2MaxMessageLength = Math.max(
		1,
		parseInt(process.env.MODEL_2_MAX_MESSAGE_LENGTH || "", 10) ||
			explicitMaxMessageLength ||
			deriveMaxMessageLengthFromContextTokens(model2MaxModelContext),
	);
	const maxMessageLength =
		explicitMaxMessageLength ??
		Math.min(
			model1MaxMessageLength,
			...(model2Enabled ? [model2MaxMessageLength] : []),
		);

	return {
		alfyaiApiSigningKey: process.env.ALFYAI_API_SIGNING_KEY || "",
		attachmentTraceDebug: process.env.ATTACHMENT_TRACE_DEBUG === "true",
		composerCommandRegistryEnabled:
			process.env.COMPOSER_COMMAND_REGISTRY_ENABLED !== "false",
		contextDiagnosticsDebug: process.env.CONTEXT_DIAGNOSTICS_DEBUG === "true",
		// Effective helper endpoints are checked after admin overrides and provider resolution.
		titleGenUrl: process.env.TITLE_GEN_URL || "http://localhost:30001/v1",
		titleGenApiKey: process.env.TITLE_GEN_API_KEY || "",
		titleGenModel: process.env.TITLE_GEN_MODEL || "nemotron-nano",
		titleGenSystemPromptEn: process.env.TITLE_GEN_SYSTEM_PROMPT_EN || "",
		titleGenSystemPromptHu: process.env.TITLE_GEN_SYSTEM_PROMPT_HU || "",
		titleGenSystemPromptCodeAppendixEn:
			process.env.TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_EN || "",
		titleGenSystemPromptCodeAppendixHu:
			process.env.TITLE_GEN_SYSTEM_PROMPT_CODE_APPENDIX_HU || "",
		contextSummarizerUrl:
			process.env.CONTEXT_SUMMARIZER_URL || process.env.TITLE_GEN_URL || "",
		contextSummarizerApiKey:
			process.env.CONTEXT_SUMMARIZER_API_KEY ||
			process.env.TITLE_GEN_API_KEY ||
			"",
		contextSummarizerModel:
			process.env.CONTEXT_SUMMARIZER_MODEL || process.env.TITLE_GEN_MODEL || "",
		teiEmbedderUrl: process.env.TEI_EMBEDDER_URL || "",
		teiEmbedderApiKey: process.env.TEI_EMBEDDER_API_KEY || "",
		teiEmbedderModel: process.env.TEI_EMBEDDER_MODEL || "",
		teiEmbedderBatchSize: Math.max(
			1,
			parseInt(process.env.TEI_EMBEDDER_BATCH_SIZE || "8", 10) || 8,
		),
		teiEmbedderDimensions: Math.max(
			0,
			parseInt(process.env.TEI_EMBEDDER_DIMENSIONS || "0", 10) || 0,
		),
		teiRerankerUrl: process.env.TEI_RERANKER_URL || "",
		teiRerankerApiKey: process.env.TEI_RERANKER_API_KEY || "",
		teiRerankerModel: process.env.TEI_RERANKER_MODEL || "",
		teiRerankerMaxTexts: Math.max(
			1,
			parseInt(process.env.TEI_RERANKER_MAX_TEXTS || "32", 10) || 32,
		),
		teiTimeoutMs: Math.max(
			100,
			parseInt(
				process.env.TEI_TIMEOUT_MS ||
					process.env.REQUEST_TIMEOUT_MS ||
					"300000",
				10,
			) || 300000,
		),
		requestTimeoutMs: parseInt(process.env.REQUEST_TIMEOUT_MS || "300000", 10),
		modelTimeoutFailoverEnabled:
			process.env.MODEL_TIMEOUT_FAILOVER_ENABLED === "true",
		modelTimeoutFailoverTimeoutMs: Math.max(
			1000,
			parseInt(
				process.env.MODEL_TIMEOUT_FAILOVER_TIMEOUT_MS ||
					process.env.REQUEST_TIMEOUT_MS ||
					"60000",
				10,
			) || 60000,
		),
		modelTimeoutFailoverTargetModel: normalizeConfiguredModelId(
			process.env.MODEL_TIMEOUT_FAILOVER_TARGET_MODEL || "model2",
		),
		defaultNewUserModel: normalizeConfiguredModelId(
			process.env.DEFAULT_NEW_USER_MODEL || "model1",
		),
		hindsightCurationModel: /^(model[12]|provider:[^:]+:[^:]+)$/.test(
			process.env.HINDSIGHT_CURATION_MODEL?.trim() ?? "",
		)
			? normalizeConfiguredModelId(process.env.HINDSIGHT_CURATION_MODEL)
			: null,
		hindsightCurationGatewayModel: process.env.HINDSIGHT_CURATION_MODEL?.trim()
			? ""
			: (process.env.HINDSIGHT_CURATION_GATEWAY_MODEL?.trim() ?? ""),
		hindsightInferenceKey: process.env.HINDSIGHT_API_HTTP_INFERENCE_KEY ?? "",
		hindsightUrl: process.env.HINDSIGHT_URL || "http://127.0.0.1:8888",
		hindsightAllowedUrls: [
			process.env.HINDSIGHT_URL || "http://127.0.0.1:8888",
			...(process.env.HINDSIGHT_ALLOWED_URLS?.split(",")
				.map((url) => url.trim())
				.filter(Boolean) ?? []),
		],
		hindsightTenantKeys: process.env.HINDSIGHT_TENANT_KEYS || "{}",
		hindsightTenantMasterKeys: process.env.HINDSIGHT_TENANT_MASTER_KEYS || "{}",
		hindsightTenantActiveKey: process.env.HINDSIGHT_TENANT_ACTIVE_KEY || "",
		hindsightAdmissionKey: process.env.HINDSIGHT_ADMISSION_KEY || "",
		hindsightOvernightIdle: process.env.HINDSIGHT_OVERNIGHT_IDLE === "true",
		// A malformed explicit restore setting keeps the quarantined app offline.
		hindsightRestoreHold:
			process.env.HINDSIGHT_RESTORE_HOLD !== undefined &&
			process.env.HINDSIGHT_RESTORE_HOLD !== "false",
		hindsightWorkerEnabled: process.env.HINDSIGHT_WORKER_ENABLED === "true",
		hindsightQuarantineEnabled:
			process.env.HINDSIGHT_QUARANTINE_ENABLED === "true",
		// Native Memory is where a new account starts (Memory part 5); only an
		// explicit "false" keeps new accounts out of it, as a rollout pause.
		hindsightNewAccountsEnabled:
			process.env.HINDSIGHT_NEW_ACCOUNTS_ENABLED !== "false",
		hindsightConcurrency: Math.max(
			1,
			Math.min(6, parseIntegerEnv(process.env.HINDSIGHT_CONCURRENCY, 1)),
		),
		memoryJudgeModel: validateConfiguredModelIdEnv(
			process.env.MEMORY_JUDGE_MODEL,
			"MEMORY_JUDGE_MODEL",
		),
		memoryConsolidationModel: validateConfiguredModelIdEnv(
			process.env.MEMORY_CONSOLIDATION_MODEL,
			"MEMORY_CONSOLIDATION_MODEL",
		),
		memoryJudgeIdleMinutes: Math.max(
			1,
			parseIntegerEnv(process.env.MEMORY_JUDGE_IDLE_MINUTES, 30),
		),
		memoryConsolidationIntervalMinutes: Math.max(
			1,
			parseIntegerEnv(process.env.MEMORY_CONSOLIDATION_INTERVAL_MINUTES, 1440),
		),
		memoryJudgeDryRun: process.env.MEMORY_JUDGE_DRY_RUN === "true",
		memoryRecallCorePercent:
			parseWholePercent(process.env.MEMORY_RECALL_CORE_PERCENT) ?? 25,
		memoryRecallProjectPercent:
			parseWholePercent(process.env.MEMORY_RECALL_PROJECT_PERCENT) ?? 50,
		memoryTemporaryEarlierDays:
			parseWholeDays(process.env.MEMORY_TEMPORARY_EARLIER_DAYS) ?? 21,
		memoryOngoingQuietDays:
			parseWholeDays(process.env.MEMORY_ONGOING_QUIET_DAYS) ?? 21,
		memoryOngoingEarlierDays:
			parseWholeDays(process.env.MEMORY_ONGOING_EARLIER_DAYS) ?? 90,
		memoryEarlierRerankMin:
			parseUnitInterval(process.env.MEMORY_EARLIER_RERANK_MIN) ?? 0.002,
		memoryEarlierRerankWordMin:
			parseUnitInterval(process.env.MEMORY_EARLIER_RERANK_WORD_MIN) ?? 0.0005,
		memoryRetainWaitMinutes:
			parseWholeMinutes(process.env.MEMORY_RETAIN_WAIT_MINUTES) ?? 30,
		memoryConsolidationWaitMinutes:
			parseWholeMinutes(process.env.MEMORY_CONSOLIDATION_WAIT_MINUTES) ?? 60,
		atlasWorkerEnabled: process.env.ATLAS_WORKER_ENABLED !== "false",
		atlasGlobalActiveLimit: Math.max(
			1,
			parseIntegerEnv(process.env.ATLAS_GLOBAL_ACTIVE_LIMIT, 2),
		),
		atlasSynthesisModel: validateConfiguredModelIdEnv(
			process.env.ATLAS_SYNTHESIS_MODEL,
			"ATLAS_SYNTHESIS_MODEL",
			"model1",
		),
		atlasAuditModel: validateConfiguredModelIdEnv(
			process.env.ATLAS_AUDIT_MODEL,
			"ATLAS_AUDIT_MODEL",
			"model2",
		),
		atlasStaleMonths: parsePositiveIntegerEnv(
			process.env.ATLAS_STALE_MONTHS,
			18,
			1,
		),
		atlasV3AskModel: parseOptionalConfiguredModelIdEnv(
			process.env.ATLAS_V3_ASK_MODEL,
			"ATLAS_V3_ASK_MODEL",
		),
		atlasV3ResearcherModel: parseOptionalConfiguredModelIdEnv(
			process.env.ATLAS_V3_RESEARCHER_MODEL,
			"ATLAS_V3_RESEARCHER_MODEL",
		),
		atlasV3OutlineModel: parseOptionalConfiguredModelIdEnv(
			process.env.ATLAS_V3_OUTLINE_MODEL,
			"ATLAS_V3_OUTLINE_MODEL",
		),
		atlasV3WriterModel: parseOptionalConfiguredModelIdEnv(
			process.env.ATLAS_V3_WRITER_MODEL,
			"ATLAS_V3_WRITER_MODEL",
		),
		atlasV3CriticModel: parseOptionalConfiguredModelIdEnv(
			process.env.ATLAS_V3_CRITIC_MODEL,
			"ATLAS_V3_CRITIC_MODEL",
		),
		atlasV3CriticRounds: Math.min(
			3,
			Math.max(0, parseIntegerEnv(process.env.ATLAS_V3_CRITIC_ROUNDS, 2)),
		),
		atlasV3ResearcherConcurrency: parsePositiveIntegerEnv(
			process.env.ATLAS_V3_RESEARCHER_CONCURRENCY,
			3,
			1,
		),
		atlasV3SearchesPerStep: Math.min(
			5,
			parsePositiveIntegerEnv(process.env.ATLAS_V3_SEARCHES_PER_STEP, 3, 3),
		),
		atlasV3PagesPerQuestionOverview: parsePositiveIntegerEnv(
			process.env.ATLAS_V3_PAGES_PER_QUESTION_OVERVIEW,
			2,
			1,
		),
		atlasV3PagesPerQuestionInDepth: parsePositiveIntegerEnv(
			process.env.ATLAS_V3_PAGES_PER_QUESTION_IN_DEPTH,
			3,
			1,
		),
		atlasV3PagesPerQuestionExhaustive: parsePositiveIntegerEnv(
			process.env.ATLAS_V3_PAGES_PER_QUESTION_EXHAUSTIVE,
			4,
			1,
		),
		atlasV3LanguageStandardHu:
			process.env.ATLAS_V3_LANGUAGE_STANDARD_HU !== "false",
		webPushVapidPublicKey: process.env.WEB_PUSH_VAPID_PUBLIC_KEY || "",
		webPushVapidPrivateKey: process.env.WEB_PUSH_VAPID_PRIVATE_KEY || "",
		webPushVapidSubject:
			process.env.WEB_PUSH_VAPID_SUBJECT || "mailto:admin@localhost",
		maxMessageLength,
		maxModelContext,
		compactionUiThreshold,
		targetConstructedContext,
		model1MaxModelContext,
		model1CompactionUiThreshold,
		model1TargetConstructedContext,
		model1MaxMessageLength,
		model2MaxModelContext,
		model2CompactionUiThreshold,
		model2TargetConstructedContext,
		model2MaxMessageLength,
		workingSetDocumentTokenBudget: Math.max(
			100,
			parseInt(process.env.WORKING_SET_DOCUMENT_TOKEN_BUDGET || "4000", 10) ||
				4000,
		),
		workingSetPromptTokenBudget: Math.max(
			1000,
			parseInt(process.env.WORKING_SET_PROMPT_TOKEN_BUDGET || "20000", 10) ||
				20000,
		),
		smallFileThresholdChars: Math.max(
			100,
			parseInt(process.env.SMALL_FILE_THRESHOLD_CHARS || "5000", 10) || 5000,
		),
		// Unset means the 30 seconds the home screen is designed around.
		homeSummaryCacheTtlMs: parseNonNegativeIntegerEnv(
			process.env.HOME_SUMMARY_CACHE_TTL_MS,
			30_000,
		),
		// 0/negative/unparseable falls back to the default rather than
		// producing a brief-less payload.
		webResearchBriefMaxChars: parsePositiveIntegerEnv(
			process.env.WEB_RESEARCH_BRIEF_MAX_CHARS,
			12_000,
		),
		sessionSecret,
		databasePath,
		model1: {
			baseUrl: process.env.MODEL_1_BASEURL || "http://localhost:30001/v1",
			apiKey: process.env.MODEL_1_API_KEY || "",
			modelName: process.env.MODEL_1_NAME || "model-1",
			displayName: process.env.MODEL_1_DISPLAY_NAME || "Model 1",
			systemPrompt:
				process.env.SYSTEM_PROMPT || process.env.MODEL_1_SYSTEM_PROMPT || "",
			maxTokens: process.env.MODEL_1_MAX_TOKENS
				? Math.max(1, parseInt(process.env.MODEL_1_MAX_TOKENS, 10) || 1)
				: null,
			reasoningEffort: normalizeModelReasoningEffort(
				process.env.MODEL_1_REASONING_EFFORT,
			),
			thinkingType: normalizeModelThinkingType(
				process.env.MODEL_1_THINKING_TYPE,
			),
		},
		model2: {
			baseUrl: process.env.MODEL_2_BASEURL || "",
			apiKey: process.env.MODEL_2_API_KEY || "",
			modelName: process.env.MODEL_2_NAME || "",
			displayName: process.env.MODEL_2_DISPLAY_NAME || "Model 2",
			systemPrompt:
				process.env.SYSTEM_PROMPT || process.env.MODEL_2_SYSTEM_PROMPT || "",
			maxTokens: process.env.MODEL_2_MAX_TOKENS
				? Math.max(1, parseInt(process.env.MODEL_2_MAX_TOKENS, 10) || 1)
				: null,
			reasoningEffort: normalizeModelReasoningEffort(
				process.env.MODEL_2_REASONING_EFFORT,
			),
			thinkingType: normalizeModelThinkingType(
				process.env.MODEL_2_THINKING_TYPE,
			),
		},
		model2Enabled,
		memoryMaintenanceIntervalMinutes: Math.max(
			0,
			parseInt(process.env.MEMORY_MAINTENANCE_INTERVAL_MINUTES || "0", 10) || 0,
		),
		mineruApiUrl: process.env.MINERU_API_URL || "http://127.0.0.1:8001",
		comfyuiUrl: (process.env.COMFYUI_URL || "").trim(),
		imageModel: normalizeImageModel(process.env.IMAGE_MODEL),
		comfyuiH3Url: (process.env.COMFYUI_H3_URL || "").trim(),
		comfyuiLtxUrl: (process.env.COMFYUI_LTX_URL || "").trim(),
		ltxCaptionUrl: (process.env.LTX_CAPTION_URL || "").trim(),
		ltxCaptionModel: (process.env.LTX_CAPTION_MODEL || "").trim(),
		ltxCaptionApiKey: (process.env.LTX_CAPTION_API_KEY || "").trim(),
		ttsEnabled: process.env.TTS_ENABLED === "true",
		ttsUrl: (process.env.TTS_URL || "").trim(),
		imageReferenceCap: clampParsedInt(
			process.env.IMAGE_REFERENCE_CAP,
			4,
			1,
			10,
		),
		imageExplicitFilterEnabled:
			process.env.IMAGE_EXPLICIT_FILTER_ENABLED !== "false",
		mineruApiKey: process.env.MINERU_API_KEY || "",
		mineruDefaultTier: normalizeMineruDefaultTier(
			process.env.MINERU_DEFAULT_TIER,
		),
		mineruOcrMode: normalizeMineruOcrMode(process.env.MINERU_OCR_MODE),
		mineruJobTimeoutMs,
		mineruPollMinMs: clampParsedInt(
			process.env.MINERU_POLL_MIN_MS,
			2000,
			250,
			60000,
		),
		mineruPollMaxMs: clampParsedInt(
			process.env.MINERU_POLL_MAX_MS,
			30000,
			1000,
			300000,
		),
		mineruRequestTimeoutMs: clampParsedInt(
			process.env.MINERU_REQUEST_TIMEOUT_MS,
			30000,
			1000,
			300000,
		),
		mineruTransferTimeoutMs: clampParsedInt(
			process.env.MINERU_TRANSFER_TIMEOUT_MS,
			600000,
			10000,
			3600000,
		),
		// Zero is a legitimate value here — it means "never serve a cached
		// capability probe" — so this one must not use the `|| fallback` idiom.
		mineruCapabilitiesTtlMs: clampParsedInt(
			process.env.MINERU_CAPABILITIES_TTL_MS,
			300000,
			0,
			3600000,
		),
		mineruBundleMaxBytes: clampParsedInt(
			process.env.MINERU_BUNDLE_MAX_BYTES,
			33554432,
			1048576,
			536870912,
		),
		// 2 GiB by default. Zero is a legitimate value — "no total budget" —
		// so the floor is 0, not one bundle's worth.
		mineruBundleUserQuotaBytes: clampParsedInt(
			process.env.MINERU_BUNDLE_USER_QUOTA_BYTES,
			2147483648,
			0,
			549755813888,
		),
		mineruStructureChunkingEnabled:
			process.env.MINERU_STRUCTURE_CHUNKING_ENABLED !== "false",
		owntracksRecorderUrl: process.env.OWNTRACKS_RECORDER_URL || "",
		owntracksRecorderUser: process.env.OWNTRACKS_RECORDER_USER || "",
		owntracksRecorderPass: process.env.OWNTRACKS_RECORDER_PASS || "",
		parallelApiKey: process.env.PARALLEL_API_KEY || "",
		parallelBaseUrl: process.env.PARALLEL_BASE_URL || "https://api.parallel.ai",
		parallelFreeMonthlyUsd: parseNonNegativeNumberEnv(
			process.env.PARALLEL_FREE_MONTHLY_USD,
			5,
		),
		orsBaseUrl: process.env.ORS_BASE_URL || "",
		geocoderBaseUrl: process.env.GEOCODER_BASE_URL || "",
		orsCoverageLabel: process.env.ORS_COVERAGE_LABEL || "",
		routingOnDemandEnabled: process.env.ROUTING_ON_DEMAND_ENABLED === "true",
		routingRegionsDir:
			process.env.ROUTING_REGIONS_DIR || "./data/routing-regions",
		routingOrsImage:
			process.env.ROUTING_ORS_IMAGE ||
			"openrouteservice/openrouteservice:latest",
		routingRegionXmx: process.env.ROUTING_REGION_XMX || "12g",
		routingRegionPortRange:
			process.env.ROUTING_REGION_PORT_RANGE || "8300-8399",
		routingRegionHostIp: process.env.ROUTING_REGION_HOST_IP || "127.0.0.1",
		routingRegionIdleMinutes: Math.max(
			5,
			parseInt(process.env.ROUTING_REGION_IDLE_MINUTES || "180", 10) || 180,
		),
		routingRegionMaxPbfMb: Math.max(
			50,
			parseInt(process.env.ROUTING_REGION_MAX_PBF_MB || "2500", 10) || 2500,
		),
		routingGeocoderImportContainer:
			process.env.ROUTING_GEOCODER_IMPORT_CONTAINER || "",
		routingLegacyRegionId: process.env.ROUTING_LEGACY_REGION_ID || "hungary",
		routingExtractMirrors:
			process.env.ROUTING_EXTRACT_MIRRORS ||
			"https://download.openstreetmap.fr/extracts",
		routingResidentRegionIds: process.env.ROUTING_RESIDENT_REGION_IDS || "",
		routingGtfsFeeds: process.env.ROUTING_GTFS_FEEDS || "",
		routingGtfsFeedExclude: process.env.ROUTING_GTFS_FEED_EXCLUDE || "",
		routingGtfsRefreshDays: Math.max(
			1,
			parseInt(process.env.ROUTING_GTFS_REFRESH_DAYS || "7", 10) || 7,
		),
		routingGtfsMaxMb: Math.max(
			10,
			parseInt(process.env.ROUTING_GTFS_MAX_MB || "600", 10) || 600,
		),
		mapTileUpstreamBaseUrl:
			process.env.MAP_TILE_UPSTREAM_BASE_URL ||
			"https://tile.openstreetmap.org",
		mapTileContact: process.env.MAP_TILE_CONTACT || "",
		mapTilesDir: process.env.MAP_TILES_DIR || "./data/map-tiles",
		nativeHistoryEnabled: process.env.NATIVE_HISTORY_ENABLED !== "false",
		normalChatDebugOutbound: process.env.NORMAL_CHAT_DEBUG_OUTBOUND === "1",
		systemPrompt:
			process.env.DEFAULT_SYSTEM_PROMPT || process.env.SYSTEM_PROMPT || "",
		googleOauthClientId: process.env.GOOGLE_OAUTH_CLIENT_ID || "",
		googleOauthClientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET || "",
		onedriveClientId: process.env.ONEDRIVE_CLIENT_ID || "",
		onedriveClientSecret: process.env.ONEDRIVE_CLIENT_SECRET || "",
		concurrentStreamLimit: Math.max(
			1,
			parseInt(process.env.CONCURRENT_STREAM_LIMIT || "3", 10) || 3,
		),
		perUserStreamLimit: Math.max(
			1,
			parseInt(process.env.PER_USER_STREAM_LIMIT || "1", 10) || 1,
		),
		maxFileUploadSize: Math.max(
			1048576,
			parseInt(process.env.MAX_FILE_UPLOAD_SIZE || "104857600", 10) ||
				104857600,
		),
		fileProductionMaxOutputs: Math.max(
			1,
			parseInt(process.env.FILE_PRODUCTION_MAX_OUTPUTS || "5", 10) || 5,
		),
		fileProductionMaxSourceJsonBytes: Math.max(
			1024,
			parseInt(
				process.env.FILE_PRODUCTION_MAX_SOURCE_JSON_BYTES || "2097152",
				10,
			) || 2097152,
		),
		fileProductionMaxProjectionBytes: Math.max(
			1024,
			parseInt(
				process.env.FILE_PRODUCTION_MAX_PROJECTION_BYTES || "1048576",
				10,
			) || 1048576,
		),
		fileProductionMaxPdfPages: Math.max(
			1,
			parseInt(process.env.FILE_PRODUCTION_MAX_PDF_PAGES || "250", 10) || 250,
		),
		fileProductionMaxTableRows: Math.max(
			1,
			parseInt(process.env.FILE_PRODUCTION_MAX_TABLE_ROWS || "10000", 10) ||
				10000,
		),
		fileProductionMaxTableColumns: Math.max(
			1,
			parseInt(process.env.FILE_PRODUCTION_MAX_TABLE_COLUMNS || "50", 10) || 50,
		),
		fileProductionMaxChartDataPoints: Math.max(
			1,
			parseInt(
				process.env.FILE_PRODUCTION_MAX_CHART_DATA_POINTS || "20000",
				10,
			) || 20000,
		),
		fileProductionMaxChartSeries: Math.max(
			1,
			parseInt(process.env.FILE_PRODUCTION_MAX_CHART_SERIES || "50", 10) || 50,
		),
		fileProductionMaxImageCount: Math.max(
			1,
			parseInt(process.env.FILE_PRODUCTION_MAX_IMAGE_COUNT || "50", 10) || 50,
		),
		fileProductionMaxImageBytes: Math.max(
			1024,
			parseInt(process.env.FILE_PRODUCTION_MAX_IMAGE_BYTES || "26214400", 10) ||
				26214400,
		),
		fileProductionMaxTotalImageBytes: Math.max(
			1024,
			parseInt(
				process.env.FILE_PRODUCTION_MAX_TOTAL_IMAGE_BYTES || "209715200",
				10,
			) || 209715200,
		),
		fileProductionSandboxTimeoutMs: Math.max(
			1000,
			parseInt(
				process.env.FILE_PRODUCTION_SANDBOX_TIMEOUT_MS || "300000",
				10,
			) || 300000,
		),
		fileProductionRendererTimeoutMs: Math.max(
			1000,
			parseInt(
				process.env.FILE_PRODUCTION_RENDERER_TIMEOUT_MS || "300000",
				10,
			) || 300000,
		),
		fileProductionStaleAttemptMs: Math.max(
			60000,
			Math.min(
				3600000,
				parseInt(
					process.env.FILE_PRODUCTION_STALE_ATTEMPT_MS || "120000",
					10,
				) || 120000,
			),
		),
		// Default true, like every other worker switch: the flag exists to pause
		// production deliberately, never to be something a deploy can forget to
		// set and quietly lose the worker to.
		fileProductionWorkerEnabled:
			process.env.FILE_PRODUCTION_WORKER_ENABLED !== "false",
		fileProductionMaxOutputFileBytes: Math.max(
			1024,
			parseInt(
				process.env.FILE_PRODUCTION_MAX_OUTPUT_FILE_BYTES || "104857600",
				10,
			) || 104857600,
		),
		fileProductionMaxTotalOutputBytes: Math.max(
			1024,
			parseInt(
				process.env.FILE_PRODUCTION_MAX_TOTAL_OUTPUT_BYTES || "262144000",
				10,
			) || 262144000,
		),
		// Document-extraction ledger. Every clamp here is repeated verbatim in
		// `config-store.ts`'s override applier: an admin write and an env value
		// must land on the same number, and nothing else checks that they do.
		documentExtractionWorkerEnabled:
			process.env.DOCUMENT_EXTRACTION_WORKER_ENABLED !== "false",
		documentExtractionMaxConcurrency: Math.max(
			1,
			Math.min(
				16,
				parseInt(process.env.DOCUMENT_EXTRACTION_MAX_CONCURRENCY || "3", 10) ||
					3,
			),
		),
		documentExtractionPerUserConcurrency: Math.max(
			1,
			Math.min(
				16,
				parseInt(
					process.env.DOCUMENT_EXTRACTION_PER_USER_CONCURRENCY || "2",
					10,
				) || 2,
			),
		),
		documentExtractionMaxAttempts: Math.max(
			1,
			Math.min(
				10,
				parseInt(process.env.DOCUMENT_EXTRACTION_MAX_ATTEMPTS || "3", 10) || 3,
			),
		),
		documentExtractionRetryBaseMs: Math.max(
			100,
			Math.min(
				600000,
				parseInt(process.env.DOCUMENT_EXTRACTION_RETRY_BASE_MS || "2000", 10) ||
					2000,
			),
		),
		documentExtractionRetryMaxMs: Math.max(
			1000,
			Math.min(
				3600000,
				parseInt(process.env.DOCUMENT_EXTRACTION_RETRY_MAX_MS || "60000", 10) ||
					60000,
			),
		),
		// Half an hour of patience for a backend that is not answering. The
		// floor is one minute — anything shorter is the ten-second tolerance
		// this key exists to replace — and the ceiling is a day.
		documentExtractionOutageWindowMs: Math.max(
			60000,
			Math.min(
				86400000,
				parseInt(
					process.env.DOCUMENT_EXTRACTION_OUTAGE_WINDOW_MS || "1800000",
					10,
				) || 1800000,
			),
		),
		documentExtractionStaleAttemptMs: Math.max(
			60000,
			Math.min(
				3600000,
				parseInt(
					process.env.DOCUMENT_EXTRACTION_STALE_ATTEMPT_MS || "120000",
					10,
				) || 120000,
			),
		),
		documentExtractionHeartbeatMs: Math.max(
			1000,
			Math.min(
				120000,
				parseInt(process.env.DOCUMENT_EXTRACTION_HEARTBEAT_MS || "15000", 10) ||
					15000,
			),
		),
		// 0 is a meaningful value (never wait inline), so it cannot ride the
		// `|| default` idiom the other keys use.
		documentExtractionInlineBudgetMs: clampParsedInt(
			process.env.DOCUMENT_EXTRACTION_INLINE_BUDGET_MS,
			1500,
			0,
			15000,
		),
		documentExtractionPreflightWaitMs: clampParsedInt(
			process.env.DOCUMENT_EXTRACTION_PREFLIGHT_WAIT_MS,
			2500,
			0,
			30000,
		),
		documentExtractionMaxDirectTextBytes: Math.max(
			1024,
			Math.min(
				134217728,
				parseInt(
					process.env.DOCUMENT_EXTRACTION_MAX_DIRECT_TEXT_BYTES || "8388608",
					10,
				) || 8388608,
			),
		),
	};
}

let cachedConfig: Config | null = null;

function getConfig(): Config {
	if (!cachedConfig) {
		cachedConfig = readConfig();
	}

	return cachedConfig;
}

export function drivePilotEnabled(userId: string): boolean {
	return Boolean(
		userId &&
			(process.env.DRIVE_TEST_USER_IDS ?? "")
				.split(",")
				.some((id) => id.trim() === userId),
	);
}

export function gmailPilotEnabled(userId: string): boolean {
	return Boolean(
		userId &&
			(process.env.GMAIL_TEST_USER_IDS ?? "")
				.split(",")
				.some((id) => id.trim() === userId),
	);
}

export function googleCalendarWriteReviewEnabled(userId: string): boolean {
	return (
		!!userId &&
		(process.env.GOOGLE_CALENDAR_EVENT_EDITING_ENABLED === "true" ||
			(process.env.GOOGLE_CALENDAR_WRITE_REVIEW_USER_IDS ?? "")
				.split(",")
				.some((id) => id.trim() === userId))
	);
}

export const config: Config = new Proxy({} as Config, {
	get(_target, prop) {
		const resolved = getConfig() as unknown as Record<PropertyKey, unknown>;
		return resolved[prop];
	},
	has(_target, prop) {
		return prop in getConfig();
	},
	ownKeys() {
		return Reflect.ownKeys(getConfig());
	},
	getOwnPropertyDescriptor(_target, prop) {
		const descriptor = Object.getOwnPropertyDescriptor(getConfig(), prop);
		return descriptor ? { ...descriptor, configurable: true } : undefined;
	},
});
