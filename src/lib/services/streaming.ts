import { GATEWAY_STATUSES, reportAuthFailure } from "$lib/client/api/http";
import {
	type MessageUserIntent,
	parseMessageUserIntent,
} from "$lib/message-user-intent";
import type { ModelId } from "$lib/model-types";
import {
	isNormalChatContextPreparationActivityClass,
	type ResponseActivityEntry,
} from "$lib/response-activity-types";
import type { AskAnswer } from "$lib/shared/ask-user";
import type { AttachmentReadinessItem } from "$lib/shared/attachment-readiness";
import { isAttachmentReadinessReason } from "$lib/shared/attachment-readiness";
import type { AttachmentExtractionStatusItem } from "$lib/shared/extraction-status";
import {
	isDocumentExtractionStatus,
	isExtractionErrorCode,
} from "$lib/shared/extraction-status";
import {
	type NormalChatCompletion,
	type NormalChatFinalizationFailure,
	parseNormalChatFinalization,
	projectNormalChatFinalization,
} from "$lib/shared/normal-chat-completion";
import {
	createNormalChatOutputAccumulator,
	type NormalChatOutputProjection,
} from "$lib/shared/normal-chat-output";
import {
	captureSessionRequest,
	observeSessionFromResponse,
} from "$lib/stores/session";
import {
	type AiSdkUiStreamFrame,
	consumeAiSdkUiStreamFrames,
	createNormalChatWireDecoder,
	extractAiSdkUiStreamMetadataData,
	type NormalChatTurnObservation,
	type UiMessageStreamPart,
} from "./ai-sdk-ui-stream-contract";
import {
	createInlineThinkingState,
	flushInlineThinkingState,
	processInlineThinkingChunk,
} from "./stream-protocol";
import {
	BROWSER_STREAM_TIMING_MARKS,
	type BrowserStreamTimingRecord,
	parseServerTimingHeader,
	recordDurationStreamTimelineMark,
	type StreamTimelineTerminalPayload,
	type StreamTimelineTimingRecord,
} from "./stream-timeline";

export interface StreamMetadata {
	personalDataWithheld?: boolean;
	normalChatFinalization?: NormalChatFinalizationFailure;
	observation?: NormalChatTurnObservation;
	thinkingTokenCount?: number;
	responseTokenCount?: number;
	totalTokenCount?: number;
	totalCostUsdMicros?: number;
	totalTokens?: number;
	thinking?: string;
	wasStopped?: boolean;
	completionWarning?: string;
	// E2 — stable codes from E1's completionWarningCodes seam (see
	// ChatTurnCompletionWarningCode in server/services/messages-types.ts),
	// riding data-stream-metadata.
	// Localized into copy by the rendering component, not here.
	completionWarningCodes?: import("$lib/server/services/messages-types").ChatTurnCompletionWarningCode[];
	// P3d (ADR-0056) — the durable Interim Thought Step rail for this turn,
	// mirroring how completionWarningCodes rides this same terminal
	// data-stream-metadata payload. Lets the completed step-rail populate in
	// the same session, without a reload.
	thoughtSteps?: import("$lib/response-activity-types").InterimThoughtStep[];
	// Owner idea (variant A) — up to two short follow-up questions for this
	// turn, riding the terminal data-stream-metadata payload exactly like
	// thoughtSteps above, so the action row's chips populate live without a
	// reload.
	followUps?: string[];
	// What the USER chose for this turn (see $lib/message-user-intent.ts),
	// riding the terminal data-stream-metadata payload like followUps above so
	// the provenance line is server-authoritative live, not only on reload.
	// Validated on the way in; absent when the user chose nothing.
	userIntent?: MessageUserIntent;
	// Which instruction scopes shaped this turn (scopes only, never the text —
	// see $lib/shared/instructions.ts), riding the terminal payload like
	// userIntent above so the Info popover's instruction row is there in the
	// same session, not only after a reload. Absent when nothing applied.
	instructionsApplied?: import("$lib/shared/instructions").InstructionScopeApplication;
	// Slice F — the standing instructions the model offered to write this turn.
	// They are persisted on the assistant message (chat-turn/finalize.ts) and
	// ride the terminal payload like instructionsApplied above so the
	// Review/Dismiss row is on screen in the same session, not only after a
	// reload. Absent when the turn offered nothing.
	instructionSuggestions?: import("$lib/shared/instructions").InstructionSuggestion[];
	// The skill drafts this turn proposed. They are persisted on the assistant
	// message (chat-turn/finalize.ts) and ride the terminal payload like
	// instructionSuggestions above so the Save/Dismiss card is on screen in the
	// same session, not only after a reload. A turn that carries drafts never
	// carries instructionSuggestions: the card is the turn's one thing to
	// review. Absent when the turn drafted nothing.
	skillDrafts?: import("$lib/server/services/skills/types").SkillDraftProposal[];
	// Finding 4 (web-citation auto-repair) — the final PERSISTED assistant
	// text, present only when the server's citation repair rewrote what was
	// already streamed as text-delta frames. The client replaces the
	// streamed text with this so the live bubble matches the reloaded
	// conversation; absent (the common case) means the streamed text is
	// already final.
	finalContent?: string;
	upstreamFinishReason?: string;
	upstreamRawFinishReason?: string;
	streamClosedWithoutFinish?: boolean;
	userMessageId?: string;
	assistantMessageId?: string;
	// The question this turn stopped to ask the person ("Ask me first"). The
	// server sets it only when the question was saved on the reply's row, so a
	// turn whose terminal metadata carries it paused instead of finishing: the
	// answer, sent to that question's route, carries the same reply on.
	waitingQuestionId?: string;
	modelId?: import("$lib/model-types").ModelId;
	modelDisplayName?: string;
	providerDisplayName?: string;
	providerIconUrl?: string;
	depthMetadata?: import("$lib/server/services/chat-turn/depth-metadata-types").DepthMetadata;
	contextStatus?: import("$lib/server/services/knowledge/context-types").ConversationContextStatus;
	activeWorkingSet?: import("$lib/server/services/knowledge/types").ArtifactSummary[];
	taskState?: import("$lib/server/services/task-state/types").TaskState | null;
	contextDebug?:
		| import("$lib/server/services/knowledge/context-types").ContextDebugState
		| null;
	messageEvidence?:
		| import("$lib/server/services/message-evidence").MessageEvidenceSummary
		| null;
	generatedFiles?: import("$lib/server/services/file-production/types").ChatGeneratedFile[];
	fileProductionJobs?: import("$lib/server/services/file-production/types").FileProductionJob[];
	contextCompressionSnapshots?: import("$lib/server/services/context-compression").ContextCompressionMarker[];
	generationDurationMs?: number;
	serverTimeline?: StreamTimelineTerminalPayload;
}

export interface StreamTimingSnapshot {
	streamId: string;
	url: string;
	serverTiming?: string | null;
	parsedServerTiming?: StreamTimelineTimingRecord;
	serverTimeline?: StreamTimelineTerminalPayload;
	outcome: "success" | "error" | "stopped" | "closed";
	phases: BrowserStreamTimingRecord;
}

export type StreamFinishPart = Extract<UiMessageStreamPart, { type: "finish" }>;

export interface StreamCallbacks {
	onReplayComplete?: () => void;
	onNormalChatOutput?: (view: NormalChatOutputProjection) => void;
	onToken: (chunk: string) => void;
	onThinking: (chunk: string) => void;
	onEnd: (fullText: string, metadata?: StreamMetadata) => void;
	onError: (error: Error) => void;
	onFinishPart?: (part: StreamFinishPart) => void;
	onTiming?: (timing: StreamTimingSnapshot) => void;
	onWaiting?: (observation?: NormalChatTurnObservation) => void;
	onToolCall?: (
		name: string,
		input: Record<string, unknown>,
		// E1 — "failed" is a genuine terminal outcome distinct from "done" (see
		// the ToolCallEntry comment in server/services/messages-types.ts); riding the same
		// data-tool-call part with metadata.errorCode set.
		status: "running" | "done" | "failed",
		details?: {
			callId?: string;
			outputSummary?: string | null;
			sourceType?:
				| import("$lib/server/services/message-evidence").EvidenceSourceType
				| null;
			candidates?: import("$lib/server/services/message-evidence").ToolEvidenceCandidate[];
			metadata?: Record<string, string | number | boolean | null>;
			map?:
				| import("$lib/server/services/messages-types").ToolCallMapData
				| null;
			files?:
				| import("$lib/server/services/messages-types").ToolCallFilesData
				| null;
		},
	) => void;
	onResponseActivity?: (entry: ResponseActivityEntry) => void;
}

export type { ModelId };

export interface StreamHandle {
	readonly streamId?: string;
	stop: () => void;
	detach: () => void;
}

/**
 * The per-attachment rows a `attachment_extraction_*` refusal carries.
 *
 * Read structurally and defensively: it comes off the wire, and the only thing
 * downstream does with it is look up an i18n key, so a malformed row is
 * dropped rather than allowed to throw inside an error handler.
 */
function readAttachmentExtraction(
	value: unknown,
): AttachmentExtractionStatusItem[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const rows = value.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const row = entry as Record<string, unknown>;
		if (typeof row.artifactId !== "string") return [];
		if (!isDocumentExtractionStatus(row.status)) return [];
		return [
			{
				artifactId: row.artifactId,
				name: typeof row.name === "string" ? row.name : null,
				status: row.status,
				errorCode: isExtractionErrorCode(row.errorCode) ? row.errorCode : null,
				retryable: row.retryable === true,
			},
		];
	});
	return rows.length > 0 ? rows : undefined;
}

/**
 * The send gate's per-attachment REASON rows, read defensively.
 *
 * Beside `readAttachmentExtraction`, which reads ledger rows: those only exist
 * where an extraction ran, so the plain `attachment_not_ready` refusal — a
 * deleted file, a non-document — had nothing but the server's English sentence
 * to show. An unrecognised reason is dropped rather than carried, so a server
 * newer than this client cannot put a raw key in front of a user.
 */
function readAttachmentReadiness(
	value: unknown,
): AttachmentReadinessItem[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const rows = value.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const row = entry as {
			artifactId?: unknown;
			name?: unknown;
			reason?: unknown;
		};
		if (typeof row.artifactId !== "string") return [];
		if (!isAttachmentReadinessReason(row.reason)) return [];
		return [
			{
				artifactId: row.artifactId,
				name: typeof row.name === "string" ? row.name : null,
				reason: row.reason,
			},
		];
	});
	return rows.length > 0 ? rows : undefined;
}

/**
 * What the server answered when it turned a request away before any turn began
 * (the `!res.ok` branch of `streamChat`). It is carried on the error that
 * `onError` receives: an error with a `status` is such a refusal, and one without
 * came after the stream was accepted (the connection dropped, the server's own
 * `data-stream-error`).
 */
type StreamRefusal = {
	status: number;
	/** The body's `reason`: a 503 `CAPACITY_EXCEEDED` says `draining`, `global_limit` or `user_limit`. */
	reason?: string;
	/** The reverse proxy answered, not the app: a 502, 503 or 504 whose body is not the app's JSON. */
	serverUnavailable?: boolean;
};

function toStreamError(
	message: string,
	code?: string,
	attachmentExtraction?: AttachmentExtractionStatusItem[],
	attachmentReadiness?: AttachmentReadinessItem[],
	refusal?: StreamRefusal,
): Error {
	const error = new Error(message) as Error &
		Partial<StreamRefusal> & {
			code?: string;
			attachmentExtraction?: AttachmentExtractionStatusItem[];
			attachmentReadiness?: AttachmentReadinessItem[];
		};
	if (code) {
		error.code = code;
	}
	if (refusal) {
		error.status = refusal.status;
		if (refusal.reason) error.reason = refusal.reason;
		if (refusal.serverUnavailable) error.serverUnavailable = true;
	}
	if (attachmentExtraction) {
		// The send gate's refusals are the one class of send error whose message
		// is per-file. Carrying the rows lets the composer render a translated
		// sentence instead of echoing the server's English.
		error.attachmentExtraction = attachmentExtraction;
	}
	if (attachmentReadiness) {
		error.attachmentReadiness = attachmentReadiness;
	}
	return error;
}

/**
 * The response ended without its terminal event: the connection was cut, or the
 * server's side of it closed early. Marked `transport` (`isStreamTransportFailure`):
 * it is the connection failing, not the server naming a cause.
 */
function toStreamClosedError(): Error {
	return Object.assign(
		toStreamError("Stream closed before a terminal completion event"),
		{ transport: true },
	);
}

/**
 * Whether the server turned this request away because it is being updated: it
 * said so (`reason: "draining"` on the 503 of a server getting ready for a
 * restart), or the reverse proxy answered instead of it (`serverUnavailable`: a
 * 502, 503 or 504 that is not the app's JSON, the maintenance page a restart
 * shows). Either way the turn never began, so the same request can be sent again
 * once the server is back.
 */
export function isServerUpdateRefusal(error: unknown): boolean {
	if (!error || typeof error !== "object") return false;
	const refusal = error as { reason?: unknown; serverUnavailable?: unknown };
	return refusal.reason === "draining" || refusal.serverUnavailable === true;
}

/**
 * Whether the error is the connection failing, as opposed to the server saying
 * something: a fetch or a reader that fails (the Fetch standard rejects those with
 * a `TypeError`, in every browser) or the stream closing with no terminal event
 * (marked `transport` below), and no HTTP status (so not a refusal) and no code
 * (so not the server's own `data-stream-error`, which names its cause). During an
 * update these are what the restart looks like from a reply that was running.
 */
export function isStreamTransportFailure(error: unknown): boolean {
	if (!error || typeof error !== "object") return false;
	const { status, code, transport } = error as {
		status?: unknown;
		code?: unknown;
		transport?: unknown;
	};
	if (typeof status === "number" || typeof code === "string") return false;
	return error instanceof TypeError || transport === true;
}

const TOOL_CALLS_BLOCK_PATTERN =
	/<tool_calls>[\r\n]*[\r\n\ta-zA-Z0-9_./:,'"{}\u4e00-\u9fff-]*?<\/tool_calls>/gi;

function readObservation(
	value: unknown,
): NormalChatTurnObservation | undefined {
	if (!value || typeof value !== "object") return undefined;
	const row = value as Record<string, unknown>;
	if (
		row.version !== 1 ||
		typeof row.streamId !== "string" ||
		typeof row.conversationId !== "string"
	)
		return undefined;
	if (row.state === "unavailable") return value as NormalChatTurnObservation;
	if (
		row.state === "pending" &&
		typeof row.turnId === "string" &&
		typeof row.segmentId === "string" &&
		(row.deadlineAt === undefined ||
			(typeof row.deadlineAt === "number" &&
				Number.isFinite(row.deadlineAt) &&
				row.deadlineAt > 0)) &&
		(row.remainingMs === undefined ||
			(typeof row.remainingMs === "number" &&
				Number.isFinite(row.remainingMs) &&
				row.remainingMs >= 0))
	)
		return value as NormalChatTurnObservation;
	if (row.state !== "terminal") return undefined;
	// Scope is already validated. A malformed marked terminal still carries a
	// failure fact; never let shape validation erase it into an ordinary end.
	const unavailable: NormalChatTurnObservation = {
		version: 1,
		streamId: row.streamId,
		conversationId: row.conversationId,
		state: "unavailable",
	};
	const completion = readObservationCompletion(row.completion);
	if (
		(row.assistantMessageId !== null &&
			typeof row.assistantMessageId !== "string") ||
		!completion
	)
		return unavailable;
	const marker = parseNormalChatFinalization(row.normalChatFinalization);
	const modelCompletion = readObservationCompletion(row.modelCompletion);
	if (row.normalChatFinalization !== undefined) {
		if (!marker || !modelCompletion || row.assistantMessageId === null)
			return unavailable;
		const expected = projectNormalChatFinalization(modelCompletion, marker);
		if (
			!expected ||
			!Object.entries(expected).every(
				([key, value]) =>
					(completion as unknown as Record<string, unknown>)[key] === value,
			)
		)
			return unavailable;
	}
	if (row.modelCompletion !== undefined && !modelCompletion) return unavailable;
	return {
		version: 1,
		streamId: row.streamId,
		conversationId: row.conversationId,
		state: "terminal",
		assistantMessageId: row.assistantMessageId as string | null,
		completion,
		...(marker ? { normalChatFinalization: marker } : {}),
		...(modelCompletion ? { modelCompletion } : {}),
	};
}

function readObservationCompletion(
	value: unknown,
): NormalChatCompletion | undefined {
	if (!value || typeof value !== "object") return undefined;
	const c = value as Record<string, unknown>;
	if (
		c.version !== 1 ||
		typeof c.turnId !== "string" ||
		typeof c.segmentId !== "string" ||
		!["working", "closing"].includes(String(c.phase)) ||
		![
			"answered",
			"delivered",
			"paused",
			"stopped",
			"incomplete",
			"failed",
		].includes(String(c.outcome)) ||
		typeof c.stopCause !== "string" ||
		typeof c.workingStopCause !== "string" ||
		typeof c.closingAttempted !== "boolean"
	)
		return undefined;
	return value as NormalChatCompletion;
}

function buildStreamMetadata(data: unknown): StreamMetadata | undefined {
	const parsed =
		data && typeof data === "object" ? (data as Record<string, unknown>) : {};
	let observation = readObservation(parsed.observation);
	const marker = parseNormalChatFinalization(parsed.normalChatFinalization);
	if (
		observation?.state === "terminal" &&
		((parsed.assistantMessageId !== undefined &&
			parsed.assistantMessageId !== observation.assistantMessageId) ||
			(parsed.normalChatFinalization !== undefined &&
				(!marker ||
					!observation.normalChatFinalization ||
					marker.wasStopped !==
						observation.normalChatFinalization.wasStopped)) ||
			(observation.normalChatFinalization &&
				parsed.wasStopped !== undefined &&
				parsed.wasStopped !== (observation.completion.outcome === "stopped")))
	)
		observation = {
			version: 1,
			streamId: observation.streamId,
			conversationId: observation.conversationId,
			state: "unavailable",
		};
	const nextMetadata: StreamMetadata = {
		personalDataWithheld:
			parsed.personalDataWithheld === true ? true : undefined,
		observation,
		normalChatFinalization: marker,
		thinkingTokenCount: parsed.thinkingTokenCount as
			| StreamMetadata["thinkingTokenCount"]
			| undefined,
		responseTokenCount: parsed.responseTokenCount as
			| StreamMetadata["responseTokenCount"]
			| undefined,
		totalTokenCount: parsed.totalTokenCount as
			| StreamMetadata["totalTokenCount"]
			| undefined,
		totalCostUsdMicros: parsed.totalCostUsdMicros as
			| StreamMetadata["totalCostUsdMicros"]
			| undefined,
		totalTokens: parsed.totalTokens as
			| StreamMetadata["totalTokens"]
			| undefined,
		thinking: parsed.thinking as StreamMetadata["thinking"] | undefined,
		wasStopped: parsed.wasStopped as StreamMetadata["wasStopped"] | undefined,
		completionWarning: parsed.completionWarning as
			| StreamMetadata["completionWarning"]
			| undefined,
		completionWarningCodes: parsed.completionWarningCodes as
			| StreamMetadata["completionWarningCodes"]
			| undefined,
		thoughtSteps: parsed.thoughtSteps as
			| StreamMetadata["thoughtSteps"]
			| undefined,
		followUps: parsed.followUps as StreamMetadata["followUps"] | undefined,
		userIntent: parseMessageUserIntent(parsed.userIntent),
		instructionsApplied: parsed.instructionsApplied as
			| StreamMetadata["instructionsApplied"]
			| undefined,
		instructionSuggestions: parsed.instructionSuggestions as
			| StreamMetadata["instructionSuggestions"]
			| undefined,
		skillDrafts: parsed.skillDrafts as
			| StreamMetadata["skillDrafts"]
			| undefined,
		finalContent: parsed.finalContent as
			| StreamMetadata["finalContent"]
			| undefined,
		upstreamFinishReason: parsed.upstreamFinishReason as
			| StreamMetadata["upstreamFinishReason"]
			| undefined,
		upstreamRawFinishReason: parsed.upstreamRawFinishReason as
			| StreamMetadata["upstreamRawFinishReason"]
			| undefined,
		streamClosedWithoutFinish: parsed.streamClosedWithoutFinish as
			| StreamMetadata["streamClosedWithoutFinish"]
			| undefined,
		userMessageId: parsed.userMessageId as
			| StreamMetadata["userMessageId"]
			| undefined,
		assistantMessageId: parsed.assistantMessageId as
			| StreamMetadata["assistantMessageId"]
			| undefined,
		waitingQuestionId:
			typeof parsed.waitingQuestionId === "string"
				? parsed.waitingQuestionId
				: undefined,
		modelId: parsed.modelId as StreamMetadata["modelId"] | undefined,
		modelDisplayName: parsed.modelDisplayName as
			| StreamMetadata["modelDisplayName"]
			| undefined,
		providerDisplayName: parsed.providerDisplayName as
			| StreamMetadata["providerDisplayName"]
			| undefined,
		providerIconUrl: parsed.providerIconUrl as
			| StreamMetadata["providerIconUrl"]
			| undefined,
		depthMetadata: parsed.depthMetadata as
			| StreamMetadata["depthMetadata"]
			| undefined,
		contextStatus: parsed.contextStatus as
			| StreamMetadata["contextStatus"]
			| undefined,
		activeWorkingSet: parsed.activeWorkingSet as
			| StreamMetadata["activeWorkingSet"]
			| undefined,
		taskState: parsed.taskState as StreamMetadata["taskState"] | undefined,
		contextDebug: parsed.contextDebug as
			| StreamMetadata["contextDebug"]
			| undefined,
		messageEvidence: parsed.messageEvidence as
			| StreamMetadata["messageEvidence"]
			| undefined,
		generatedFiles: parsed.generatedFiles as
			| StreamMetadata["generatedFiles"]
			| undefined,
		fileProductionJobs: parsed.fileProductionJobs as
			| StreamMetadata["fileProductionJobs"]
			| undefined,
		contextCompressionSnapshots: parsed.contextCompressionSnapshots as
			| StreamMetadata["contextCompressionSnapshots"]
			| undefined,
		generationDurationMs: parsed.generationDurationMs as
			| StreamMetadata["generationDurationMs"]
			| undefined,
		serverTimeline: parsed.serverTimeline as
			| StreamMetadata["serverTimeline"]
			| undefined,
	};
	return Object.values(nextMetadata).some((value) => value !== undefined)
		? nextMetadata
		: undefined;
}

function isResponseActivityKind(
	value: unknown,
): value is ResponseActivityEntry["kind"] {
	return (
		value === "depth" ||
		value === "context" ||
		value === "tool" ||
		value === "source" ||
		value === "drafting" ||
		value === "fallback" ||
		value === "file" ||
		// P3c (ADR-0056) — "thought_step" (P3b's classified-step kind) was
		// missing from this allow-list, so every live `thought_step`
		// data-response-activity event was silently dropped by
		// buildResponseActivityEntry below before it ever reached
		// message.responseActivity. Fixed here since the live step rail
		// depends on it. "acknowledgment" (P2's kind) had the exact same
		// gap — pre-existing, unrelated to P3c's own scope, but the same
		// one-line fix in the same allow-list; left broken it would have
		// meant P2's instant acknowledgment never actually renders in a
		// real browser session either (its own tests never exercise this
		// parser — they construct message.responseActivity directly).
		value === "acknowledgment" ||
		value === "thought_step" ||
		// Vision: the line that says the model is reading the message's pictures.
		// Left out of this list it is dropped here and never shows.
		value === "viewing_images" ||
		value === "personal_data_withheld"
	);
}

function isResponseActivityStatus(
	value: unknown,
): value is ResponseActivityEntry["status"] {
	return value === "running" || value === "done" || value === "error";
}

function isResponseActivitySourceType(
	value: unknown,
): value is NonNullable<ResponseActivityEntry["sourceType"]> {
	return (
		value === "web" ||
		value === "document" ||
		value === "memory" ||
		value === "tool"
	);
}

function buildResponseActivityEntry(
	data: unknown,
): ResponseActivityEntry | null {
	const parsed =
		data && typeof data === "object" ? (data as Record<string, unknown>) : {};
	if (
		typeof parsed.id !== "string" ||
		!parsed.id ||
		!isResponseActivityKind(parsed.kind) ||
		!isResponseActivityStatus(parsed.status)
	) {
		return null;
	}

	return {
		id: parsed.id,
		kind: parsed.kind,
		status: parsed.status,
		...(typeof parsed.label === "string" ? { label: parsed.label } : {}),
		...(typeof parsed.detail === "string" ? { detail: parsed.detail } : {}),
		...(typeof parsed.callId === "string" ? { callId: parsed.callId } : {}),
		...(typeof parsed.toolName === "string"
			? { toolName: parsed.toolName }
			: {}),
		...(isResponseActivitySourceType(parsed.sourceType)
			? { sourceType: parsed.sourceType }
			: {}),
		...(parsed.kind === "context" &&
		isNormalChatContextPreparationActivityClass(parsed.contextPreparationClass)
			? { contextPreparationClass: parsed.contextPreparationClass }
			: {}),
		...(typeof parsed.title === "string" ? { title: parsed.title } : {}),
		...(typeof parsed.url === "string" ? { url: parsed.url } : {}),
		...(typeof parsed.count === "number" ? { count: parsed.count } : {}),
		...(typeof parsed.occurredAt === "number"
			? { occurredAt: parsed.occurredAt }
			: {}),
		// Amendment (2026-08-16) to ADR-0056 — the entity-grounded summary on a
		// "thought_step" entry. Same allow-list-by-field-copy discipline as
		// every other field above: without this, the live payload's `summary`
		// (see stream-orchestrator.ts's onStep -> emitResponseActivity) would
		// be silently stripped here before ever reaching message.responseActivity,
		// exactly the P3c "acknowledgment"/"thought_step" kind bug noted above,
		// but for a field instead of a kind.
		...(typeof parsed.summary === "string" ? { summary: parsed.summary } : {}),
	};
}

export async function checkForOrphanedStream(
	conversationId: string,
): Promise<string | null> {
	try {
		const generation = captureSessionRequest();
		const res = await fetch(
			`/api/chat/stream/status?conversationId=${encodeURIComponent(conversationId)}`,
		);
		observeSessionFromResponse(res, generation);
		if (!res.ok) return null;
		const data = await res.json();
		return data.hasOrphanedStream ? data.streamId : null;
	} catch {
		return null;
	}
}

export interface StreamBufferInfo {
	exists: boolean;
	userMessage?: string;
	reasoningDepth?: import("$lib/reasoning-depth-types").ReasoningDepth;
	tokenCount?: number;
	thinkingCount?: number;
	toolCallCount?: number;
	activityCount?: number;
	createdAt?: number;
}

export async function getStreamBufferInfo(
	streamId: string,
	conversationId: string,
): Promise<StreamBufferInfo | null> {
	try {
		const generation = captureSessionRequest();
		const res = await fetch(
			`/api/chat/stream/buffer?streamId=${encodeURIComponent(streamId)}&conversationId=${encodeURIComponent(conversationId)}`,
		);
		observeSessionFromResponse(res, generation);
		if (!res.ok) return null;
		return await res.json();
	} catch {
		return null;
	}
}

async function requestServerSideStreamStop(streamId: string): Promise<void> {
	try {
		await fetch("/api/chat/stream/stop", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ streamId }),
		});
	} catch {
		/* noop */
	}
}

export type StreamChatOptions = {
	modelId?: ModelId;
	skipPersistUserMessage?: boolean;
	attachmentIds?: string[];
	linkedSources?: import("$lib/server/services/linked-context-sources").LinkedContextSource[];
	pendingSkill?:
		| import("$lib/server/services/skills/types").PendingSkillSelection
		| null;
	reasoningDepth?: import("$lib/reasoning-depth-types").ReasoningDepth;
	forceWebSearch?: boolean;
	// Issue 7.2 — composer connection capability selection for this turn.
	// undefined/omitted means "no client selection" — the server falls back
	// to the user's defaultOn set.
	enabledConnectionCapabilities?: string[];
	selection?: import("$lib/shared/artifacts/canvas").CanvasSelection;
	activeDocumentArtifactId?: string;
	// The card pictures attached to this message (under the numbers the person
	// saw) and the marks drawn on one picture; the server numbers them with the
	// uploads and the open picture (images/turn-pictures.ts).
	pictureRefs?: import("$lib/shared/artifacts/image-body").PictureRef[];
	imageMarks?:
		| import("$lib/shared/artifacts/image-body").ImageMarksRequest
		| null;
	personalityProfileId?: string | null;
	retryAssistantMessageId?: string;
	retryUserMessageId?: string;
	retryUserMessage?: string;
	confirmForkedSourceHistoryMutation?: boolean;
	reconnectToStreamId?: string;
	reconnectUserMessage?: string;
	// Gap 2 — an edit-and-resend turn, carried to the server so
	// chat-turn/finalize.ts can record an activity_events "edit_resend" row and
	// chat-turn/preflight.ts can drop a picture deleted since. Only ever true
	// for the plain (non-retry) request below; regenerate turns go through the
	// retryAssistantMessageId branch instead.
	isEditResend?: boolean;
	editSourceMessageId?: string;
	// Gap 2 — which retry-route caller this is (retry requests only; see
	// $lib/chat-turn-origin.ts), so the server counts only a plain Regenerate
	// as the "answer was wrong" signal.
	retryOrigin?: import("$lib/chat-turn-origin").RetryOrigin;
	// The skill and the forced web search of the turn being retried (retry
	// requests only). The server reads them off the reply it replaces; when that
	// reply is already gone it has no record, and this is what it has.
	retryUserIntent?: import("$lib/message-user-intent").MessageUserIntent;
	// The person's answer to a question Alfy asked in the middle of a reply
	// ("Ask me first"). It goes to the question's own route and the server carries
	// the same reply on from it, so the message is the server's to find: of the
	// turn's choices, only the model, depth, personality, connection capabilities
	// and open item ride along (the composer's, as of the answer).
	questionAnswer?: { questionId: string; answer: AskAnswer };
};

export function streamChat(
	message: string,
	conversationId: string,
	callbacks: StreamCallbacks,
	options?: StreamChatOptions,
): StreamHandle {
	const {
		modelId,
		skipPersistUserMessage,
		attachmentIds,
		linkedSources,
		pendingSkill,
		reasoningDepth,
		forceWebSearch,
		enabledConnectionCapabilities,
		selection,
		activeDocumentArtifactId,
		pictureRefs,
		imageMarks,
		personalityProfileId,
		retryAssistantMessageId,
		retryUserMessageId,
		retryUserMessage,
		confirmForkedSourceHistoryMutation,
		reconnectToStreamId,
		reconnectUserMessage,
		isEditResend,
		editSourceMessageId,
		retryOrigin,
		retryUserIntent,
		questionAnswer,
	} = options ?? {};
	const controller = new AbortController();
	const streamId = reconnectToStreamId ?? crypto.randomUUID();
	const timingStart =
		typeof performance !== "undefined" && typeof performance.now === "function"
			? performance.now()
			: Date.now();
	const timingPhases: StreamTimingSnapshot["phases"] = {
		[BROWSER_STREAM_TIMING_MARKS.FETCH_START]: 0,
	};
	let serverTiming: string | null = null;
	let parsedServerTiming: StreamTimelineTimingRecord | undefined;
	let streamUrl = "/api/chat/stream";
	let timingReported = false;
	let stopRequested = false;
	let detached = false;
	let fullText = "";
	let structuralOutput = false;
	const output = createNormalChatOutputAccumulator();
	const wireOutput = createNormalChatWireDecoder();
	// Wire-kind lookup for the legacy thinking callback only. The accumulator
	// exclusively owns block text, order and roles; this stores no text/history.
	const reasoningBlocks = new Set<string>();
	let latestMetadata: StreamMetadata | undefined;
	let terminalPartSeen = false;
	let finishPartReported = false;
	let completed = false;
	const inlineThinkingState = createInlineThinkingState();
	let isReplaying = false;
	const replayTokenBuffer: string[] = [];
	const replayThinkingBuffer: string[] = [];

	function emitInlineChunk(chunk: string) {
		void processInlineThinkingChunk(inlineThinkingState, chunk, {
			onVisible(visibleChunk) {
				fullText += visibleChunk;
				callbacks.onToken(visibleChunk);
			},
			onThinking(thinkingChunk) {
				callbacks.onThinking(thinkingChunk);
			},
		});
	}

	function flushInlineBufferAtEnd() {
		if (structuralOutput) return;
		void flushInlineThinkingState(inlineThinkingState, {
			onVisible(visibleChunk) {
				fullText += visibleChunk;
				callbacks.onToken(visibleChunk);
			},
			onThinking(thinkingChunk) {
				callbacks.onThinking(thinkingChunk);
			},
		});
	}

	function elapsedMs(): number {
		const now =
			typeof performance !== "undefined" &&
			typeof performance.now === "function"
				? performance.now()
				: Date.now();
		return Math.max(0, now - timingStart);
	}

	function markTimingPhase(name: keyof BrowserStreamTimingRecord) {
		recordDurationStreamTimelineMark(timingPhases, name, elapsedMs());
	}

	function reportTiming(outcome: StreamTimingSnapshot["outcome"]) {
		if (timingReported) return;
		timingReported = true;
		callbacks.onTiming?.({
			streamId,
			url: streamUrl,
			serverTiming,
			...(parsedServerTiming
				? { parsedServerTiming: { ...parsedServerTiming } }
				: {}),
			...(latestMetadata?.serverTimeline
				? { serverTimeline: latestMetadata.serverTimeline }
				: {}),
			outcome,
			phases: { ...timingPhases },
		});
	}

	function finishSuccessfully(metadata?: StreamMetadata): boolean {
		if (completed) {
			return true;
		}
		completed = true;
		markTimingPhase(BROWSER_STREAM_TIMING_MARKS.END);
		flushInlineBufferAtEnd();
		reportTiming("success");
		callbacks.onEnd(fullText, metadata);
		return true;
	}

	function emitThinkingChunk(rawThinking: string) {
		const thinkingChunk = rawThinking.replace(TOOL_CALLS_BLOCK_PATTERN, "");
		if (!thinkingChunk) {
			return;
		}
		markTimingPhase(BROWSER_STREAM_TIMING_MARKS.FIRST_THINKING);
		if (isReplaying) {
			replayThinkingBuffer.push(thinkingChunk);
		} else {
			callbacks.onThinking(thinkingChunk);
		}
	}

	function emitToolCall(data: unknown) {
		const parsed =
			data && typeof data === "object" ? (data as Record<string, unknown>) : {};
		markTimingPhase(BROWSER_STREAM_TIMING_MARKS.FIRST_TOOL_CALL);
		callbacks.onToolCall?.(
			parsed.name as string,
			(parsed.input as Record<string, unknown> | undefined) ?? {},
			parsed.status as "running" | "done" | "failed",
			{
				callId: parsed.callId as string | undefined,
				outputSummary: parsed.outputSummary as string | null | undefined,
				sourceType: parsed.sourceType as
					| import("$lib/server/services/message-evidence").EvidenceSourceType
					| null
					| undefined,
				candidates: parsed.candidates as
					| import("$lib/server/services/message-evidence").ToolEvidenceCandidate[]
					| undefined,
				metadata: parsed.metadata as
					| Record<string, string | number | boolean | null>
					| undefined,
				map: parsed.map as
					| import("$lib/server/services/messages-types").ToolCallMapData
					| null
					| undefined,
				files: parsed.files as
					| import("$lib/server/services/messages-types").ToolCallFilesData
					| null
					| undefined,
			},
		);
	}

	function emitResponseActivity(data: unknown) {
		markTimingPhase(BROWSER_STREAM_TIMING_MARKS.FIRST_RESPONSE_ACTIVITY);
		const entry = buildResponseActivityEntry(data);
		if (!entry) return;
		callbacks.onResponseActivity?.(entry);
	}

	function startReplayBuffer() {
		isReplaying = true;
		replayTokenBuffer.length = 0;
		replayThinkingBuffer.length = 0;
		console.info("[STREAM] Replay started");
	}

	function flushReplayBuffer() {
		console.info(
			"[STREAM] Replay ended, flushing",
			replayTokenBuffer.length,
			"tokens,",
			replayThinkingBuffer.length,
			"thinking chunks",
		);
		isReplaying = false;
		for (const chunk of replayTokenBuffer) {
			emitInlineChunk(chunk);
		}
		for (const chunk of replayThinkingBuffer) {
			callbacks.onThinking(chunk);
		}
		void flushInlineThinkingState(inlineThinkingState, {
			onVisible(visibleChunk) {
				fullText += visibleChunk;
				callbacks.onToken(visibleChunk);
			},
			onThinking(thinkingChunk) {
				callbacks.onThinking(thinkingChunk);
			},
		});
		callbacks.onReplayComplete?.();
	}

	function emitWaiting() {
		console.info("[STREAM] Waiting for original stream to complete");
		flushInlineBufferAtEnd();
		callbacks.onWaiting?.(latestMetadata?.observation);
	}

	(async () => {
		try {
			const url = questionAnswer
				? `/api/conversations/${encodeURIComponent(conversationId)}/questions/${encodeURIComponent(questionAnswer.questionId)}/answer`
				: retryAssistantMessageId
					? "/api/chat/retry"
					: "/api/chat/stream";
			streamUrl = url;
			const body = questionAnswer
				? JSON.stringify({
						answer: questionAnswer.answer,
						streamId,
						model: modelId,
						reasoningDepth,
						personalityProfileId,
						enabledConnectionCapabilities,
						selection,
						activeDocumentArtifactId,
					})
				: retryAssistantMessageId
					? JSON.stringify({
							conversationId,
							assistantMessageId: retryAssistantMessageId,
							userMessageId: retryUserMessageId,
							userMessage: retryUserMessage ?? message,
							streamId,
							model: modelId,
							reasoningDepth,
							attachmentIds,
							selection,
							activeDocumentArtifactId,
							pictureRefs: pictureRefs?.length ? pictureRefs : undefined,
							imageMarks: imageMarks ?? undefined,
							personalityProfileId,
							confirmForkedSourceHistoryMutation:
								confirmForkedSourceHistoryMutation === true ? true : undefined,
							retryOrigin,
							userIntent: retryUserIntent,
						})
					: JSON.stringify({
							message,
							conversationId,
							streamId,
							model: modelId,
							skipPersistUserMessage,
							attachmentIds,
							linkedSources,
							pendingSkill,
							reasoningDepth,
							forceWebSearch: forceWebSearch === true ? true : undefined,
							enabledConnectionCapabilities,
							selection,
							activeDocumentArtifactId,
							pictureRefs: pictureRefs?.length ? pictureRefs : undefined,
							imageMarks: imageMarks ?? undefined,
							personalityProfileId,
							reconnectToStreamId,
							userMessage: reconnectUserMessage,
							isEditResend: isEditResend === true ? true : undefined,
							editSourceMessageId: isEditResend
								? editSourceMessageId
								: undefined,
						});
			const generation = captureSessionRequest();
			const res = await fetch(url, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Alfy-Output-Transport": "compact-v1",
				},
				body,
				signal: controller.signal,
			});
			markTimingPhase(BROWSER_STREAM_TIMING_MARKS.RESPONSE_HEADERS);
			// This transport does not go through `client/api/http.ts`, so it
			// reports the session gate's verdict itself. Without this a send on
			// an expired session would only ever surface as one failed turn.
			observeSessionFromResponse(res, generation);
			serverTiming = res.headers.get("Server-Timing");
			parsedServerTiming = serverTiming
				? parseServerTimingHeader(serverTiming)
				: undefined;

			if (!res.ok) {
				let errorMessage = `HTTP ${res.status}`;
				let errorCode: string | undefined;
				let errorReason: string | undefined;
				let isAppResponse = false;
				let attachmentExtraction: AttachmentExtractionStatusItem[] | undefined;
				let attachmentReadiness: AttachmentReadinessItem[] | undefined;
				try {
					const json = await res.json();
					errorMessage = json.error ?? errorMessage;
					errorCode = json.code;
					errorReason =
						typeof json.reason === "string" ? json.reason : undefined;
					// The app answers in JSON with an `error` or a `code` (or, for
					// SvelteKit's own errors, a `message`); a body that is none of them
					// is not the app's (the proxy's page, an empty reply).
					isAppResponse =
						typeof json.error === "string" ||
						typeof json.code === "string" ||
						typeof json.message === "string";
					attachmentExtraction = readAttachmentExtraction(
						json.attachmentExtraction,
					);
					attachmentReadiness = readAttachmentReadiness(
						json.attachmentReadiness,
					);
				} catch {
					/* noop */
				}
				markTimingPhase(BROWSER_STREAM_TIMING_MARKS.ERROR);
				reportTiming("error");
				// This client builds its own fetch, so it does not pass through
				// `readErrorPayload` where every other API call notices an expired
				// session. Tell the same central handler: the turn still fails
				// cleanly through `onError` below (the composer shows the message
				// and re-enables Send), and the shell's signed-out row goes up
				// exactly as it does for a non-streaming call. The response goes
				// with it so a route's own "Unauthorized" is caught too, not only
				// the gate's header that `observeSessionFromResponse` above saw.
				reportAuthFailure(res.status, errorMessage, res, generation);
				// The page was left while the refusal's body was read. Detaching aborts
				// that read, which makes a 503 from the app look like the proxy's page
				// (no JSON to say otherwise), and a refusal that reaches the runtime now
				// would start a wait on a page nobody sees.
				if (detached) return;
				callbacks.onError(
					toStreamError(
						errorMessage,
						errorCode,
						attachmentExtraction,
						attachmentReadiness,
						{
							status: res.status,
							reason: errorReason,
							// The restart window: the reverse proxy answers its maintenance
							// page (a 503 with HTML) for as long as the app does not.
							serverUnavailable:
								!isAppResponse && GATEWAY_STATUSES.has(res.status),
						},
					),
				);
				return;
			}

			if (!res.body) {
				markTimingPhase(BROWSER_STREAM_TIMING_MARKS.ERROR);
				reportTiming("error");
				callbacks.onError(toStreamError("Response has no body"));
				return;
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";

			const processAiSdkUiFrame = (frame: AiSdkUiStreamFrame): boolean => {
				if (frame.kind === "done") {
					return finishSuccessfully(latestMetadata);
				}

				const { part } = frame;
				switch (part.type) {
					case "data-normal-chat-output":
					case "data-normal-chat-delta": {
						const event = wireOutput.consume(part);
						if (!event) return false;
						if (!structuralOutput) replayThinkingBuffer.length = 0;
						structuralOutput = true;
						replayTokenBuffer.length = 0;
						if (output.apply(event)) {
							const view = output.getProjection();
							const blockKey =
								"blockId" in event
									? JSON.stringify([
											event.turnId,
											event.segmentId,
											event.attemptId,
											event.stepId,
											event.blockId,
										])
									: "";
							if (event.type === "block_start" && event.kind === "reasoning")
								reasoningBlocks.add(blockKey);
							if (event.type === "block_delta" && reasoningBlocks.has(blockKey))
								emitThinkingChunk(event.text);
							fullText = view.answer;
							if (fullText)
								markTimingPhase(BROWSER_STREAM_TIMING_MARKS.FIRST_TOKEN);
							callbacks.onNormalChatOutput?.(view);
						}
						return false;
					}
					case "text-delta": {
						if (structuralOutput) return false;
						const chunk =
							typeof part.delta === "string"
								? part.delta
								: typeof part.text === "string"
									? part.text
									: "";
						if (chunk) {
							markTimingPhase(BROWSER_STREAM_TIMING_MARKS.FIRST_TOKEN);
							if (isReplaying) {
								replayTokenBuffer.push(chunk);
							} else {
								emitInlineChunk(chunk);
							}
						}
						return false;
					}

					case "reasoning-delta": {
						if (structuralOutput) return false;
						const rawThinking =
							typeof part.delta === "string"
								? part.delta
								: typeof part.text === "string"
									? part.text
									: "";
						emitThinkingChunk(rawThinking);
						return false;
					}

					case "data-stream-metadata":
						latestMetadata = buildStreamMetadata(
							extractAiSdkUiStreamMetadataData(part),
						);
						return false;

					case "data-tool-call": {
						emitToolCall(part.data);
						return false;
					}

					case "data-response-activity": {
						emitResponseActivity(part.data);
						return false;
					}

					case "data-stream-error": {
						const parsed =
							part.data && typeof part.data === "object"
								? (part.data as Record<string, unknown>)
								: {};
						const errorMessage =
							(typeof part.data === "string" && part.data) ||
							(typeof parsed.message === "string" && parsed.message) ||
							(typeof parsed.error === "string" && parsed.error) ||
							"Stream error";
						const errorCode =
							typeof parsed.code === "string" ? parsed.code : undefined;
						markTimingPhase(BROWSER_STREAM_TIMING_MARKS.ERROR);
						reportTiming("error");
						callbacks.onError(
							toStreamError(
								errorMessage,
								errorCode,
								readAttachmentExtraction(parsed.attachmentExtraction),
								readAttachmentReadiness(parsed.attachmentReadiness),
							),
						);
						return true;
					}

					case "error": {
						const errorMessage =
							(typeof part.errorText === "string" && part.errorText) ||
							(typeof part.error === "string" && part.error) ||
							"Stream error";
						markTimingPhase(BROWSER_STREAM_TIMING_MARKS.ERROR);
						reportTiming("error");
						callbacks.onError(toStreamError(errorMessage));
						return true;
					}

					case "data-replay-start":
						startReplayBuffer();
						return false;

					case "data-replay-end":
						flushReplayBuffer();
						return false;

					case "data-waiting":
						emitWaiting();
						return false;

					case "finish":
						if (!finishPartReported) {
							finishPartReported = true;
							callbacks.onFinishPart?.(part as StreamFinishPart);
						}
						terminalPartSeen = true;
						return false;

					default:
						return false;
				}
			};

			const drainBuffer = (isFinalChunk = false): boolean => {
				const result = consumeAiSdkUiStreamFrames(buffer);
				buffer = result.remaining;

				for (const frame of result.frames) {
					if (processAiSdkUiFrame(frame)) {
						return true;
					}
				}

				if (isFinalChunk) {
					buffer = "";
				}
				return false;
			};

			try {
				while (true) {
					const { done, value } = await reader.read();

					if (done) {
						buffer += decoder.decode();
						if (drainBuffer(true)) {
							break;
						}
						if (terminalPartSeen) {
							finishSuccessfully(latestMetadata);
							break;
						}
						markTimingPhase(BROWSER_STREAM_TIMING_MARKS.END);
						reportTiming("closed");
						callbacks.onError(toStreamClosedError());
						break;
					}

					markTimingPhase(BROWSER_STREAM_TIMING_MARKS.FIRST_BYTE);
					buffer += decoder.decode(value, { stream: true });
					if (drainBuffer()) {
						return;
					}
				}
			} finally {
				reader.releaseLock();
			}
		} catch (err) {
			if (detached) {
				return;
			}
			if (stopRequested) {
				markTimingPhase(BROWSER_STREAM_TIMING_MARKS.STOP);
				markTimingPhase(BROWSER_STREAM_TIMING_MARKS.END);
				reportTiming("stopped");
				callbacks.onEnd(fullText, { wasStopped: true });
			} else if (err instanceof Error) {
				markTimingPhase(BROWSER_STREAM_TIMING_MARKS.ERROR);
				reportTiming("error");
				callbacks.onError(err);
			} else {
				markTimingPhase(BROWSER_STREAM_TIMING_MARKS.ERROR);
				reportTiming("error");
				callbacks.onError(toStreamError(String(err)));
			}
		}
	})();

	return {
		streamId,
		stop() {
			if (stopRequested) return;
			stopRequested = true;
			// Passive detach ends observation, not ownership of upstream cancellation.
			void requestServerSideStreamStop(streamId);
			if (detached) return;
			markTimingPhase(BROWSER_STREAM_TIMING_MARKS.STOP);
			controller.abort();
		},
		detach() {
			if (stopRequested || detached) {
				return;
			}
			detached = true;
			controller.abort();
		},
	};
}
