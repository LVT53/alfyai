import type { ModelMessage } from "ai";
import type { ModelId } from "$lib/model-types";
import type { ThinkingMode } from "$lib/reasoning-depth-types";
import {
	getConfig,
	isImageMakingConfigured,
	isVideoMakingConfigured,
	type RuntimeConfig,
} from "$lib/server/config-store";
import type { ModelConfig } from "$lib/server/env";
import { resolveArtifactCatalogueBlock } from "$lib/server/services/artifacts";
import type { DepthMetadata } from "$lib/server/services/chat-turn/depth-metadata-types";
import { selectNormalChatToolsForRequest } from "$lib/server/services/chat-turn/normal-chat-tool-gating";
import { resolveReasoningDepthEffort } from "$lib/server/services/chat-turn/reasoning-depth-effort";
import { resolveTurnTimeZone } from "$lib/server/services/chat-turn/turn-time-zone";
import type { Capability } from "$lib/server/services/connections/registry";
import type { ContextCompressionControlSender } from "$lib/server/services/context-compression";
import { isExplicitFilterOnFor } from "$lib/server/services/images/picture-check/policy";
import { isPictureMakingOnFor } from "$lib/server/services/images/picture-making";
import type { TurnPictureIndex } from "$lib/server/services/images/turn-pictures";
import type { TurnTakes } from "$lib/server/services/images/turn-takes";
import { resolveTurnInstructions } from "$lib/server/services/instructions";
import {
	isConversationIncognito,
	isMemoryActiveForConversation,
} from "$lib/server/services/memory-controls";
import type { ToolCallEntry } from "$lib/server/services/messages-types";
import {
	type AuthenticatedPromptUser,
	estimateOutboundPromptTokenTotal,
	type PromptContextLimits,
	prepareOutboundChatContext,
	resolvePromptContextLimits,
	type TurnPictureMaking,
} from "$lib/server/services/normal-chat-context";
import { createNormalChatContextPreparationActivityHandler } from "$lib/server/services/normal-chat-context-preparation";
import {
	type NormalChatModelRunProvider,
	resolveNormalChatModelRunProvider,
} from "$lib/server/services/normal-chat-model";
import {
	resolveHistoryToolMessagesMode,
	resolveOpenAICompatibleProviderAdapterProfile,
} from "$lib/server/services/normal-chat-model/provider-compatibility";
import {
	createNormalChatTools,
	createToolCallRecorder,
} from "$lib/server/services/normal-chat-tools";
import type { TurnAsk } from "$lib/server/services/normal-chat-tools/ask-user";
import {
	buildSkillCatalogueBlock,
	listSkillCatalogueEntries,
	SKILL_DRAFT_GUIDANCE,
} from "$lib/server/services/skills/prompt-context";
import { seedBuiltInSystemSkillDefinitions } from "$lib/server/services/skills/user-skills";
import type { ResumeProvenance } from "$lib/server/services/url-provenance";
import { scheduleImageDescriptions } from "$lib/server/services/vision/describe";
import { providerCanSeeImages } from "$lib/server/services/vision/model-vision";
import {
	createStepImageQueue,
	type StepImageQueue,
} from "$lib/server/services/vision/step-images";
import { sumTurnImageTokens } from "$lib/server/services/vision/turn-images";
import type {
	ImageMarksRequest,
	PictureRef,
} from "$lib/shared/artifacts/image-body";
import { estimateTokenCount } from "$lib/utils/tokens";
import { resolveCanvasSelection } from "./canvas-selection";
import type { RequestRoom } from "./context-budget";

// Re-exported where it always lived: the thought-step classifier still imports it
// from here, which keeps this module graph loading with it (the wire tests stub
// fetch after their imports). The short control calls import the leaf itself.
export { createRequestAbortSignal } from "$lib/server/utils/request-abort-signal";

import { estimateHistoryMessagesTokens } from "./conversation-history";

export function isEvidenceReadyToolCall(toolCall: ToolCallEntry): boolean {
	return (
		toolCall.status === "done" &&
		toolCall.metadata?.ok !== false &&
		toolCall.metadata?.evidenceReady !== false
	);
}

export function resolvePromptModelConfig(params: {
	modelId: ModelId;
	provider: {
		baseUrl: string;
		apiKey: string;
		modelName: string;
		displayName: string;
		maxOutputTokens?: number;
		maxModelContext?: number;
		compactionUiThreshold?: number;
		targetConstructedContext?: number;
	};
	runtimeConfig: RuntimeConfig;
}): ModelConfig {
	const baseModelConfig =
		params.modelId === "model2"
			? params.runtimeConfig.model2
			: params.runtimeConfig.model1;

	if (params.modelId === "model2") return baseModelConfig;
	if (params.modelId === "model1") return baseModelConfig;

	return {
		...baseModelConfig,
		systemPrompt:
			params.runtimeConfig.systemPrompt || baseModelConfig.systemPrompt,
		baseUrl: params.provider.baseUrl,
		apiKey: params.provider.apiKey,
		modelName: params.provider.modelName,
		displayName: params.provider.displayName,
		maxTokens: params.provider.maxOutputTokens ?? baseModelConfig.maxTokens,
	};
}

/**
 * Count of tool schemas that will ride the provider request. Feeds the
 * fallback prompt-size estimate used by the context usage ring when the
 * provider reports no input tokens.
 */
export function countToolPackTools(tools: ToolPack["tools"]): number {
	return tools ? Object.keys(tools).length : 0;
}

/**
 * Full-prompt estimate for a turn (system prompt + final outbound packet +
 * tool schemas + the pictures of the current message). Computed once the
 * outbound context and tool pack are final, so it reflects everything the
 * provider actually receives that we can see.
 */
export function estimateTurnPromptTokens(params: {
	prepared: PreparedModelContext;
	inputValue: string;
	tools: ToolPack["tools"];
	/**
	 * What follows the person's message and is not in `prepared`: the continuation
	 * a resume of a reply that asked is sent (a long first segment, a big page read
	 * before the question, is part of what the provider receives).
	 */
	continuationMessages?: ModelMessage[];
}): number {
	return (
		estimateOutboundPromptTokenTotal({
			systemPrompt: params.prepared.systemPrompt,
			inputValue: params.inputValue,
			toolCount: countToolPackTools(params.tools),
		}) +
		estimateHistoryMessagesTokens(
			params.prepared.historyMessages ?? [],
			estimateTokenCount,
		) +
		estimateHistoryMessagesTokens(
			params.continuationMessages ?? [],
			estimateTokenCount,
		) +
		sumTurnImageTokens(params.prepared.turnPictureImages)
	);
}

// --- Shared send-model param type and helpers (plain + streaming) ---
//
// Both the plain and streaming send-model entry points share the same
// four-step orchestration (provider runtime → depth effort → outbound
// context → tool pack; the prepared turn builds the pack when the outbound
// context first asks how much room it must leave for the catalogue). Those
// steps live here so they exist once (AGENTS.md:
// "Shared behavior should exist once. Do not copy logic between send and
// stream.").
//
// The two param types differ only in that the PLAIN type carries
// `disableTools` and `forceProduceFileTool` (the streaming path never forces
// `produce_file` tool-choice and never disables tools). Both types are
// assignable to the base type below because those two fields are optional.
// The streaming entry point passes a normalized `{ ...params, disableTools:
// false, forceProduceFileTool: false }` object to the shared helpers so the
// shared code can treat `disableTools`/`forceProduceFileTool` uniformly.

export type NormalChatSendModelBaseParams = {
	resumeDepthOverride?: boolean;
	completionRequestId?: string;
	completionDeadlineAt?: number;
	/** Plain HTTP owner keeps admission through durable finalization. */
	retainCompletionForFinalization?: boolean;
	continuationSnapshot?: import("../normal-chat-model").NormalChatContinuationSnapshot;
	onOutputEvent?: (
		event: import("$lib/shared/normal-chat-output").NormalChatOutputEvent,
	) => void;
	userId: string;
	runtimeConfig: RuntimeConfig;
	message: string;
	conversationId: string;
	modelId: ModelId | undefined;
	user?: AuthenticatedPromptUser;
	attachmentIds?: string[];
	selection?: import("$lib/shared/artifacts/canvas").CanvasSelection;
	activeDocumentArtifactId?: string;
	// The card pictures attached to this message and the marks drawn on one
	// picture (see chat-turn/request.ts).
	pictureRefs?: PictureRef[];
	imageMarks?: ImageMarksRequest | null;
	/**
	 * What this turn has made with `make_image`, shared by every model run of the
	 * turn (the stream and its non-stream rerun), so a rerun finds the cards and
	 * takes already made instead of making the picture again.
	 */
	turnTakes?: TurnTakes;
	attachmentTraceId?: string;
	systemPromptAppendix?: string;
	// An explicit `$` composer selection's full instructions, resolved during
	// preflight (see chat-turn/types.ts's AppliedSkillContext) and forced into
	// this turn's packet only — no durable session row. See
	// normal-chat-context.ts's buildTurnGuidance.
	pendingSkillInstructions?: string | null;
	// Messages appended after the current user turn (a non-streaming
	// continuation replays the interrupted attempt's tool calls/results here; a
	// resume of a reply that asked carries the reply so far and the person's
	// answer: the streaming run reads it too, after the prefetched page).
	continuationMessages?: ModelMessage[];
	// The rest of what a resume of a reply that asked ("Ask me first") changes in a
	// run. The history ends before this message, the person's own, which the
	// resume sends again as the current one (`continuationMessages` carries the
	// reply from there).
	historyBeforeMessageId?: string;
	// The page for a pasted address was read when the reply began; read nothing.
	skipWebPrefetch?: boolean;
	// The turn's rule for the messages of each model attempt, applied by the model
	// run with the provider that attempt runs on (`gateCapturedConnectorResults`):
	// a resume's captured connector results stay where the person keeps them. It
	// must not change the array or the messages it is given.
	gateMessagesForAttempt?: (
		messages: ModelMessage[],
		provider: NormalChatModelRunProvider,
	) => ModelMessage[];
	// What the paused segment's tools handed the model and the words the person
	// typed into their answers, for this turn's address check (ADR-0068).
	resumeProvenance?: ResumeProvenance;
	/** Server-recorded image searches and inspections from this logical reply. */
	priorImageSearchCalls?: readonly ToolCallEntry[];
	personalityPrompt?: string;
	thinkingMode?: ThinkingMode;
	depthMetadata?: DepthMetadata;
	forceWebSearch?: boolean;
	enabledConnectionCapabilities?: string[];
	createTurnId?: () => string;
	signal?: AbortSignal;
	/** Withhold all tools (memory recall, file-production, connections). Plain-only. */
	disableTools?: boolean;
	/** Force the `produce_file` tool-choice. Plain-only; streaming never forces it. */
	forceProduceFileTool?: boolean;
	overrideProvider?: NormalChatModelRunProvider;
	onContextPreparationActivity?: Parameters<
		typeof createNormalChatContextPreparationActivityHandler
	>[0]["onContextPreparationActivity"];
	onResponseActivity?: (
		entry: import("$lib/response-activity-types").ResponseActivityEntry,
	) => void;
	/**
	 * A tool that waits on slow work (a picture being made) calls this about once
	 * a second so the stream's idle watchdog counts the wait as activity.
	 */
	onToolActivity?: () => void;
	/**
	 * Whether this run can stop a reply to wait for the person's answer to
	 * `ask_user` (the streaming run). Without it the tool is still in the
	 * catalogue and answers `not_available`, so the catalogue never varies.
	 */
	canPause?: boolean;
};

export type DepthEffort = Awaited<
	ReturnType<typeof resolveReasoningDepthEffort>
> | null;

export type PreparedModelContext = Awaited<
	ReturnType<typeof prepareOutboundChatContext>
>;

type NormalChatModelTools = Partial<
	ReturnType<typeof createNormalChatTools>["tools"]
>;

export type ProviderRuntime = {
	modelId: ModelId;
	provider: NormalChatModelRunProvider;
	modelConfig: ReturnType<typeof resolvePromptModelConfig>;
	baseContextLimits: PromptContextLimits;
	depthEffort: DepthEffort;
};

export type ActiveDepthEffort = NonNullable<DepthEffort> & {
	depthMetadata: DepthMetadata;
};

export type ToolPack = {
	tools: NormalChatModelTools | undefined;
	recorder: ReturnType<typeof createToolCallRecorder>;
	getToolCalls: ReturnType<typeof createNormalChatTools>["getToolCalls"];
	/** What the turn asked with `ask_user`, once the question is recorded; null before. */
	getTurnAsk: () => TurnAsk | null;
	/**
	 * This turn's queue of pictures a tool wants the model to see (the photos
	 * tool queues Immich thumbnails when the model asks to look). The tools are
	 * built with it and the model run is given the same one, which hands the
	 * pictures over in the step after the tool result (vision/AGENTS.md).
	 */
	stepImages: StepImageQueue;
};

export async function resolveProviderRuntime(
	params: NormalChatSendModelBaseParams,
): Promise<ProviderRuntime> {
	const modelId = params.modelId ?? "model1";
	const provider =
		params.overrideProvider ??
		(await resolveNormalChatModelRunProvider(modelId, params.runtimeConfig));
	const modelConfig = resolvePromptModelConfig({
		modelId,
		provider,
		runtimeConfig: params.runtimeConfig,
	});
	const baseContextLimits = resolvePromptContextLimits({
		modelId,
		provider,
		runtimeConfig: params.runtimeConfig,
	});
	const depthEffort = params.depthMetadata
		? resolveReasoningDepthEffort({
				depthMetadata: params.depthMetadata,
				provider,
				forceWebSearch: params.forceWebSearch,
			})
		: null;

	return {
		modelId,
		provider,
		modelConfig,
		baseContextLimits,
		depthEffort,
	};
}

// Depth clarification used to be able to rewrite `depthMetadata` ahead of the
// turn (ADR-0061); now that the gate is gone, this is a typed passthrough
// (DepthEffort -> ActiveDepthEffort) kept so callers don't need to reason
// about `depthEffort` being possibly null at each call site.
export function resolveActiveDepthEffort(
	depthEffort: DepthEffort,
): ActiveDepthEffort | null {
	return depthEffort;
}

// On-demand skill loading's per-turn prompt text: the compact "## Skills
// available" catalogue line plus the rules for drafting a new skill, resolved
// here (not as a context-preparation pipeline stage) because they only need the
// userId already available to every caller of prepareOutboundContext. Both are
// English whatever the person writes: they are scaffolding the model reads, not
// text the person does. The catalogue fails open (no catalogue) on any lookup
// error, same posture as every other best-effort context addition in this file;
// the drafting rules need no read, so a failed lookup must not take them too.
// Both are gated on the composer registry flag, which also gates the Skill
// Draft Card's Save route.
async function resolveSkillPromptContext(userId: string | undefined): Promise<{
	catalogueBlock: string | null;
	draftGuidance: string | null;
}> {
	if (!userId || !getConfig().composerCommandRegistryEnabled) {
		return { catalogueBlock: null, draftGuidance: null };
	}
	const draftGuidance = SKILL_DRAFT_GUIDANCE;
	try {
		await ensureBuiltInSystemSkillsSeeded(userId);
		const entries = await listSkillCatalogueEntries(userId);
		return { catalogueBlock: buildSkillCatalogueBlock(entries), draftGuidance };
	} catch {
		return { catalogueBlock: null, draftGuidance };
	}
}

// Built-in system packs are seeded (and refreshed to the current pack text)
// by the three skills HTTP routes. On-demand loading made the chat turn the
// primary consumer, and it touches none of them: without this, a database
// where nobody opened the `$` picker or the Skills settings tab has no system
// packs to put in the catalogue, and a pack rewrite shipped in a deploy never
// reaches the model. Seeding is idempotent and pack text only changes with a
// deploy, so once per process is enough; a failure clears the memo so the
// next turn retries.
let builtInSystemSkillSeed: Promise<void> | null = null;

async function ensureBuiltInSystemSkillsSeeded(userId: string): Promise<void> {
	builtInSystemSkillSeed ??= seedBuiltInSystemSkillDefinitions(userId).catch(
		(error: unknown) => {
			builtInSystemSkillSeed = null;
			throw error;
		},
	);
	await builtInSystemSkillSeed;
}

// Automatic context compression (normal-chat-context.ts) summarizes the
// conversation through the same JSON control call the manual compression
// route uses. Loaded lazily: it only runs on the rare turn whose context no
// longer fits, so ordinary turns never load the control-model module for it.
const sendCompressionControlMessage: ContextCompressionControlSender = async (
	message,
	modelId,
	options,
) => {
	const { sendJsonControlMessage } = await import(
		"$lib/server/services/normal-chat-control-model"
	);
	return sendJsonControlMessage(message, modelId, options);
};

/**
 * What this turn can do about pictures and videos: "offered" when the install
 * can make a picture or a video and the person has "Pictures and videos" on
 * (Settings > Profile), "switched_off" when they switched it off, and nothing
 * when the install makes neither (the switch then changes nothing, and a person
 * pointed at it would be sent on a hunt). Read once by context preparation (the
 * guidance follows it) and once by the tool pack (the catalogue leaves
 * make_image and make_video out when it is switched off), from the person's own
 * row.
 */
async function resolveTurnPictureMaking(
	userId: string,
): Promise<TurnPictureMaking | undefined> {
	const config = getConfig();
	if (!isImageMakingConfigured(config) && !isVideoMakingConfigured(config)) {
		return undefined;
	}
	return (await isPictureMakingOnFor(userId)) ? "offered" : "switched_off";
}

export async function prepareOutboundContext(
	params: NormalChatSendModelBaseParams,
	runtime: ProviderRuntime,
	activeDepthEffort: ActiveDepthEffort | null,
	enabledConnectionCapabilities: Set<Capability>,
	logLabel = "provider request",
	prefetchToolMessages?: "native" | "flatten",
	/**
	 * Asked for once, after the turn's other reads and before the context is
	 * prepared, when the turn wants its context built to leave room for the
	 * request around it (the prepared turn does: it builds its tool pack when
	 * asked, because the catalogue is the largest part of that room). The answer
	 * goes to context preparation as data, which lowers the target it builds to
	 * (`fitContextLimitsToRequest`); without it the limits are used as they are.
	 */
	requestRoom?: () => Promise<RequestRoom>,
	allowPersonalData?: boolean,
): Promise<PreparedModelContext> {
	const {
		catalogueBlock: skillCatalogueBlock,
		draftGuidance: skillDraftGuidance,
	} = await resolveSkillPromptContext(params.userId);
	params.signal?.throwIfAborted();
	// The "## In this chat" artifact catalogue: a fact about the conversation
	// (what it has already made), resolved here for the same reason the skill
	// catalogue is — it needs a DB read prepareOutboundChatContext does not
	// perform. Fails open (see resolveArtifactCatalogueBlock) so a lookup
	// error never blocks a turn.
	const artifactCatalogueBlock =
		params.userId && allowPersonalData !== false
			? await resolveArtifactCatalogueBlock({
					userId: params.userId,
					conversationId: params.conversationId,
				})
			: null;
	params.signal?.throwIfAborted();
	// Standing guidance is resolved here, once per turn, and passed in as
	// data: prompt assembly renders it and never reads for it. Unlike the
	// catalogue block these do NOT ride the user packet — short messages skip
	// the packet's folder sections, so instructions put there would silently
	// not apply on exactly the turns people type fastest.
	const instructions = await resolveTurnInstructions({
		userId: params.userId,
		conversationId: params.conversationId,
	});
	params.signal?.throwIfAborted();
	// The person's own clock: prompt assembly renders the zone and never reads
	// for it, and every kind of turn prepares its context here, so this one read
	// is the model's sense of local time on all of them. Fails open to null (the
	// clock then says the zone is unknown).
	const timeZone = await resolveTurnTimeZone(params.userId);
	params.signal?.throwIfAborted();
	// What the turn can do about pictures and videos: the guidance follows it
	// (the tool pack reads it again and withholds the tools, createToolPack). A
	// turn with no tools at all can neither make one nor ask, so it is told
	// nothing.
	const pictureMaking = params.disableTools
		? undefined
		: await resolveTurnPictureMaking(params.userId);
	params.signal?.throwIfAborted();
	// Only a turn with a known output cap has a room to ask about.
	const cap = runtime.modelConfig.maxTokens;
	const room =
		requestRoom && typeof cap === "number" && cap >= 1
			? await requestRoom()
			: undefined;
	params.signal?.throwIfAborted();
	// The model's configured max output tokens and context limits are passed
	// through untouched: reasoning depth never shrinks the output reserve or
	// the constructed-context target (those are fixed per model). Depth only
	// reaches context prep via `reasoningDepthEffort` (guidance + tool budget).
	const canvasSelection =
		params.userId && allowPersonalData !== false
			? await resolveCanvasSelection(
					params.userId,
					params.conversationId,
					params.selection,
				)
			: undefined;
	const prepared = await prepareOutboundChatContext({
		canvasSelection,
		message: params.message,
		sessionId: params.conversationId,
		modelConfig: runtime.modelConfig,
		user: params.user,
		attachmentIds: params.attachmentIds,
		activeDocumentArtifactId: params.activeDocumentArtifactId,
		pictureRefs: params.pictureRefs,
		imageMarks: params.imageMarks,
		historyBeforeMessageId: params.historyBeforeMessageId,
		skipWebPrefetch: params.skipWebPrefetch,
		attachmentTraceId: params.attachmentTraceId,
		systemPromptAppendix: params.systemPromptAppendix,
		personalityPrompt: params.personalityPrompt,
		instructions,
		timeZone,
		pictureMaking,
		forceWebSearch: params.forceWebSearch,
		modelId: runtime.modelId,
		contextLimits: runtime.baseContextLimits,
		requestRoom: room,
		// Without a sender the automatic compression stage reports
		// `missing_control_message_sender` and never compresses.
		compressionControlMessageSender:
			allowPersonalData === false ? undefined : sendCompressionControlMessage,
		signal: params.signal,
		reasoningDepthEffort: activeDepthEffort ?? undefined,
		allowPersonalData,
		activeConnectionCapabilities:
			allowPersonalData === false ? new Set() : enabledConnectionCapabilities,
		historyToolMessages: resolveHistoryToolMessagesMode(runtime.provider),
		prefetchToolMessages:
			prefetchToolMessages ??
			resolveOpenAICompatibleProviderAdapterProfile(runtime.provider)
				.prefetchToolMessages,
		// Pixels are prepared only for a model the admin marked "Can see images".
		collectImages: providerCanSeeImages(runtime.provider),
		skillCatalogueBlock,
		skillDraftGuidance,
		pendingSkillInstructions: params.pendingSkillInstructions,
		artifactCatalogueBlock,
		onContextPreparationActivity:
			createNormalChatContextPreparationActivityHandler(params),
		logLabel,
	});
	params.signal?.throwIfAborted();
	// The pictures this turn sends are described once, in the background, so the
	// turns after it carry a few words instead of the pixels (vision/AGENTS.md).
	// `currentImages` is the UPLOADED pictures alone (R15: an image file is never
	// described) and is empty unless the model can see; nothing here waits for the
	// descriptions or can fail the turn.
	if (prepared.currentImages.length > 0) {
		scheduleImageDescriptions({
			userId: params.userId,
			provider: runtime.provider,
			images: prepared.currentImages,
		});
	}
	return prepared;
}

// Ready on-demand routing regions (and, separately, the ones whose public
// transport timetables are loaded) for the map_route description. Fails open
// (no labels) so a region-manager hiccup never blocks a turn.
async function resolveRoutingCoverageLabels(): Promise<{
	routing: string | null;
	transit: string | null;
}> {
	if (!getConfig().routingOnDemandEnabled)
		return { routing: null, transit: null };
	try {
		const { getRoutingRegionManager } = await import(
			"$lib/server/services/routing/region-runtime"
		);
		const [{ loadedGtfsFeedIds }, { transitCoverageLabelFor }] =
			await Promise.all([
				import("$lib/server/services/routing/region-manager"),
				import("$lib/server/services/routing/gtfs-catalogue"),
			]);
		const ready = await getRoutingRegionManager().listReadyRegions();
		// The timetable label names what ACTUALLY loaded, feed by feed, so the
		// model is told "Hungary (national coverage: …)" only when the rail and
		// coach feeds really are in the graph.
		const transit = ready
			.filter((row) => row.transitStatus === "ready")
			.map((row) =>
				transitCoverageLabelFor(
					row.id,
					row.name,
					loadedGtfsFeedIds(row.gtfsFeeds),
				),
			);
		return {
			routing:
				ready.length > 0 ? ready.map((row) => row.name).join(", ") : "none yet",
			transit: transit.length > 0 ? transit.join(", ") : null,
		};
	} catch {
		return { routing: null, transit: null };
	}
}

export async function createToolPack(
	params: NormalChatSendModelBaseParams,
	turnId: string,
	activeDepthEffort: ActiveDepthEffort | null,
	modelId: ModelId,
	enabledConnectionCapabilities: Set<Capability>,
	turnPictures: TurnPictureIndex,
	sharedStepImages?: StepImageQueue,
	allowPersonalData?: boolean,
): Promise<ToolPack> {
	const routingCoverage = await resolveRoutingCoverageLabels();
	const routingCoverageLabel = routingCoverage.routing;
	// One queue for the turn, shared by the tools that fill it and the model run
	// that empties it (every attempt of the run, failover included).
	const stepImages = sharedStepImages ?? createStepImageQueue();
	// The person's own "Pictures and videos" switch: off, the catalogue leaves
	// make_image and make_video out (selectNormalChatToolsForRequest).
	const picturesAndVideosOff = params.disableTools
		? false
		: (await resolveTurnPictureMaking(params.userId)) === "switched_off";
	// Whether make_image's description tells the model to decline explicit
	// pictures; only read when there is a make_image to describe.
	const explicitPictureFilter =
		isImageMakingConfigured(getConfig()) && !picturesAndVideosOff
			? await isExplicitFilterOnFor(params.userId)
			: null;
	const normalChatTools = createNormalChatTools({
		selectedAttachmentIds: params.attachmentIds,
		userId: params.userId,
		conversationId: params.conversationId,
		turnId,
		requestText: params.message,
		enabledConnectionCapabilities:
			allowPersonalData === false ? new Set() : enabledConnectionCapabilities,
		modelId,
		stepImages,
		turnPictures,
		...(explicitPictureFilter === null ? {} : { explicitPictureFilter }),
		...(params.turnTakes ? { turnTakes: params.turnTakes } : {}),
		...(params.onToolActivity ? { onToolActivity: params.onToolActivity } : {}),
		...(params.canPause ? { canPause: true } : {}),
		...(params.priorImageSearchCalls?.length
			? { priorImageSearchCalls: params.priorImageSearchCalls }
			: {}),
		...(params.resumeProvenance
			? { resumeProvenance: params.resumeProvenance }
			: {}),
		...(routingCoverageLabel ? { routingCoverageLabel } : {}),
		...(routingCoverage.transit
			? { routingTransitCoverageLabel: routingCoverage.transit }
			: {}),
		...(activeDepthEffort
			? { webSourceBudget: activeDepthEffort.webSourceBudget }
			: {}),
	});

	// A controls-lookup failure withholds recall; it never grants permission.
	const memoryActive =
		params.disableTools || allowPersonalData === false
			? false
			: await isMemoryActiveForConversation({
					userId: params.userId,
					conversationId: params.conversationId,
				}).catch(() => false);
	// Incognito is resolved on its own, never through `memoryActive`: the
	// instruction *offer* is what incognito withholds, while the instructions
	// themselves keep applying there. Fails to incognito on a lookup
	// error; a missing authorization record never grants permission. Because a
	// conversation is incognito for its whole life, this gate cannot vary
	// mid-conversation anyway. Skipped entirely for a turn with no tools at
	// all, where there is no catalogue to gate.
	const incognito = params.disableTools
		? false
		: await isConversationIncognito(params.conversationId).catch(() => true);

	return {
		tools: params.disableTools
			? undefined
			: selectNormalChatToolsForRequest(normalChatTools.tools, {
					message: params.message,
					forceProduceFileTool: params.forceProduceFileTool,
					memoryActive,
					skillsEnabled: getConfig().composerCommandRegistryEnabled,
					incognito,
					picturesAndVideos: !picturesAndVideosOff,
				}),
		recorder: normalChatTools.recorder ?? createToolCallRecorder(),
		getToolCalls: normalChatTools.getToolCalls,
		getTurnAsk: normalChatTools.getTurnAsk,
		stepImages,
	};
}
