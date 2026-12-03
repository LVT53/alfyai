import type { ChatTurnOrigin } from "$lib/chat-turn-origin";
import type { ModelId } from "$lib/model-types";
import type { ReasoningDepth, ThinkingMode } from "$lib/reasoning-depth-types";
import type { ProviderUsageSnapshot } from "$lib/server/services/analytics";
import type {
	AtlasAction,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { LegacyContextTraceSectionInput } from "$lib/server/services/chat-turn/context-trace";
import type { DepthMetadata } from "$lib/server/services/chat-turn/depth-metadata-types";
import type {
	ContextDebugState,
	ConversationContextStatus,
} from "$lib/server/services/knowledge/context-types";
import type { SupportedLanguage } from "$lib/server/services/language";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import type { ToolCallEntry } from "$lib/server/services/messages-types";
import type { PendingSkillSelection } from "$lib/server/services/skills/types";
import type { TaskState } from "$lib/server/services/task-state/types";
import type { WebCitationAudit } from "$lib/server/services/web-citation-audit";
import type {
	ImageMarksRequest,
	PictureRef,
} from "$lib/shared/artifacts/image-body";
import type { AttachmentReadinessItem } from "$lib/shared/attachment-readiness";
import type { AttachmentExtractionStatusItem } from "$lib/shared/extraction-status";
import type { MemoryTurnAcceptance } from "../memory-profile/chat-delivery";

export type ChatTurnRoute = "send" | "stream";

// The turn kinds that actually exist (F1) — reused as the discriminant for
// Normal Chat Turn Completion (chat-turn/finalize.ts) so completion logging
// derives its display prefix from the same "send" | "stream" concept the
// request-parsing route already uses, instead of threading a caller-chosen
// logPrefix string through the module.
export function turnLogPrefix(kind: ChatTurnRoute): "[SEND]" | "[STREAM]" {
	return kind === "stream" ? "[STREAM]" : "[SEND]";
}

export type {
	AtlasAction,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";

/**
 * One blocked attachment, as the send gate saw it.
 *
 * The server's prose is English — `knowledge/store/attachments.ts` builds it
 * from hard-wired literals — so the refusal carries the machine-readable
 * facts beside the sentence and lets the client render a translated message
 * from `status` and `errorCode`. `retryable` is the DTO's, so the composer can
 * decide whether to offer a Retry affordance without a second round trip.
 *
 * An alias, not a second declaration: the rows are built by
 * `knowledge/store/attachments.ts`, carried here, and read by the composer,
 * and three copies of one wire shape is how the three drift apart.
 */
export type ChatTurnAttachmentExtraction = AttachmentExtractionStatusItem;

export type { AttachmentReadinessItem };

export type ChatTurnRequestError = {
	status: number;
	error: string;
	code?: string;
	attachmentIds?: string[];
	/**
	 * Set when `code` is `attachment_extraction_pending` or
	 * `attachment_extraction_failed`. Absent for every other refusal, including
	 * the plain `attachment_not_ready` a deleted or unreadable file still gets.
	 */
	attachmentExtraction?: ChatTurnAttachmentExtraction[];
	/**
	 * One row per refused attachment, present for EVERY readiness refusal.
	 *
	 * `attachmentExtraction` above only exists where a ledger row does, so the
	 * plain `attachment_not_ready` refusal — a deleted file, a non-document —
	 * had nothing but the server's English sentence to show. These rows carry
	 * the reason as a code the composer translates.
	 */
	attachmentReadiness?: AttachmentReadinessItem[];
};

export type ParsedChatTurnRequest = {
	conversationId: string;
	normalizedMessage: string;
	streamId?: string;
	reconnectToStreamId?: string;
	modelId: ModelId | undefined;
	modelDisplayName: string;
	providerDisplayName?: string;
	attachmentIds: string[];
	// Card pictures the person attached (Attach), under the numbers they saw
	// them with, and the marks they drew on one picture. Not a picture cap: the
	// parser's bound (MAX_PICTURE_REFS) is an abuse guard.
	pictureRefs: PictureRef[];
	imageMarks: ImageMarksRequest | null;
	linkedSources: LinkedContextSource[];
	pendingSkill: PendingSkillSelection | null;
	selection?: import("$lib/shared/artifacts/canvas").CanvasSelection;
	activeDocumentArtifactId?: string;
	personalityProfileId?: string;
	reasoningDepth: ReasoningDepth;
	thinkingMode: ThinkingMode;
	forceWebSearch: boolean;
	// Issue 7.2 — per-turn connection capability selection from the composer.
	// undefined = the client didn't send a selection (older client, or none
	// made yet): the model-run resolver falls back to the defaultOn set.
	// A defined array (including []) is a fail-closed request to narrow the
	// server's served-capabilities set to this list — see
	// resolveActiveCapabilities in connections/resolve.ts.
	enabledConnectionCapabilities?: string[];
	skipPersistUserMessage: boolean;
	// Gap 2 — why this turn exists (see $lib/chat-turn-origin.ts). request.ts
	// only ever yields "send" or "edit_resend" (the client's edit-and-resend
	// flow); chat-turn/retry.ts overwrites it with the regenerate family.
	// chat-turn/finalize.ts records the activity_events "regenerate" /
	// "edit_resend" rows from it, and preflight.ts lets an edit-resend drop a
	// picture deleted since instead of refusing it. Otherwise unused by turn
	// processing itself — an edit-resend is, and remains, an ordinary send.
	// Deliberately NOT derived from skipPersistUserMessage: /api/chat/stream
	// accepts that flag straight from the client body.
	turnOrigin: ChatTurnOrigin;
	editSourceMessageId?: string;
	attachmentTraceId?: string;
	atlasMode: boolean;
	atlasProfile: AtlasProfile | null;
	atlasAction: AtlasAction;
	parentAtlasId: string | null;
	clientAtlasTurnId: string | null;
};

// An explicit `$` composer selection, resolved and forced into this turn's
// packet (see skills/prompt-context.ts's resolvePendingSkillApplication) —
// no durable session row. `instructionsEnvelope` is the exact text injected
// into the packet, byte-identical to what the `use_skill` tool would return
// for the same skill.
export interface AppliedSkillContext {
	skillId: string;
	skillOwnership: "user" | "system";
	skillKind: "user_skill" | "skill_pack" | "skill_variant";
	skillDisplayName: string;
	instructionsEnvelope: string;
}

export type PreflightedChatTurn = ParsedChatTurnRequest & {
	depthMetadata: DepthMetadata;
	appliedSkill?: AppliedSkillContext | null;
};

declare const admittedChatTurnBrand: unique symbol;

export type AdmittedChatTurn = ParsedChatTurnRequest & {
	readonly [admittedChatTurnBrand]: "admitted-chat-turn";
};

export type ChatTurnAdmissionResult =
	| { ok: true; value: AdmittedChatTurn }
	| { ok: false; error: ChatTurnRequestError };

export type ChatTurnPreparationResult =
	| { ok: true; value: PreflightedChatTurn }
	| { ok: false; error: ChatTurnRequestError };

export type ChatTurnPreflight = PreflightedChatTurn;

export type WorkingSetItem = {
	id: string;
	type: string;
	name: string;
	mimeType: string | null;
	sizeBytes: number | null;
	conversationId: string | null;
	summary: string | null;
	createdAt: number;
	updatedAt: number;
};

export type WorkCapsuleSummary =
	| {
			workflowSummary: string | null;
			taskSummary: string | null;
			artifact: { name: string };
	  }
	| null
	| undefined;

export type AssistantAnalytics = {
	turnSegmentId?: string;
	model: string;
	modelDisplayName?: string | null;
	promptTokens?: number;
	completionTokens?: number;
	reasoningTokens?: number;
	generationTimeMs?: number;
	// ADR-0042 amendment — server stream-timeline marks (ms elapsed since turn
	// start, server-side only). Optional/absent when the turn never reached
	// that phase (no reasoning, stopped early, etc).
	firstByteMs?: number;
	firstThinkingMs?: number;
	firstTokenMs?: number;
	providerUsage?: ProviderUsageSnapshot | null;
};

export type PersistAssistantTurnStateParams = {
	userId: string;
	conversationId: string;
	normalizedMessage: string;
	assistantResponse: string;
	attachmentIds: string[];
	activeDocumentArtifactId?: string;
	contextStatus?: ConversationContextStatus | null;
	initialTaskState?: TaskState | null;
	initialContextDebug?: ContextDebugState | null;
	userMessageId?: string | null;
	assistantMessageId: string;
	analytics?: AssistantAnalytics | null;
};

export type PersistAssistantTurnStateResult = {
	activeWorkingSet: WorkingSetItem[] | undefined;
	taskState: TaskState | null | undefined;
	contextDebug: ContextDebugState | null | undefined;
	workCapsule: WorkCapsuleSummary;
};

export type PersistAssistantEvidenceParams = {
	turnKind: ChatTurnRoute;
	userId: string;
	conversationId: string;
	assistantMessageId: string;
	normalizedMessage: string;
	assistantResponse: string;
	attachmentIds: string[];
	taskState?: TaskState | null;
	contextStatus?: ConversationContextStatus | null;
	contextDebug?: ContextDebugState | null;
	initialTaskState?: TaskState | null;
	initialContextDebug?: ContextDebugState | null;
	contextTraceSections?: LegacyContextTraceSectionInput[];
	toolCalls?: ToolCallEntry[];
	webCitationAudit?: WebCitationAudit | null;
};

export type RunPostTurnTasksParams = {
	turnOrigin?: string;
	editSourceMessageId?: string;
	turnKind: ChatTurnRoute;
	userId: string;
	conversationId: string;
	upstreamMessage: string;
	userMessage: string;
	userMessageId?: string | null;
	assistantResponse: string;
	assistantMirrorContent?: string;
	assistantMessageId?: string | null;
	workCapsule?: WorkCapsuleSummary;
	maintenanceReason: "chat_send" | "chat_stream";
	startedResetGeneration?: number;
	memoryAcceptance?: MemoryTurnAcceptance | null;
	skipAssistantProseMemoryIntake?: boolean;
	// Fix 1 (data-loss race) — the in-flight evidence write for THIS same
	// message (updateMessageEvidence + updateMessageWebCitationAudit). Those two
	// and the rail-summary write (updateMessageRailSummary) are all
	// unsynchronized SELECT-metadataJson → spread → UPDATE-metadataJson cycles;
	// if the rail write interleaves with them it can clobber (or be clobbered
	// by) the evidence/webCitationAudit fields. The stream path already gates
	// the whole tail behind evidence; the send path runs the tail concurrently.
	// Passing the evidence task here makes the rail step specifically await it
	// on BOTH paths — so its metadata write always observes committed evidence,
	// never races it — without gating the send path's other, independent tail
	// work. Optional: a caller with no evidence write in flight simply omits it.
	evidenceWriteBarrier?: Promise<unknown>;
	// The language of the conversation for the person, named after the reply
	// (chat-turn/reply-language.ts); the rail headline is written in it.
	responseLanguage: SupportedLanguage;
};
