import {
	createConversationDraftRecord,
	type DraftSaveRequest,
} from "$lib/client/conversation-session";
import { normalChatOutputView } from "$lib/client/normal-chat-output-view";
import { buildAppRebuildActivity } from "$lib/components/artifacts/app/app-rebuild-activity";
import { buildCanvasAlfyActivity } from "$lib/components/artifacts/canvas/canvas-alfy-activity";
import {
	buildDocumentAlfyActivity,
	buildDocumentReadActivity,
	type DocumentAlfyActivity,
} from "$lib/components/artifacts/document/alfy-activity";
import {
	hasActiveImageTakes,
	hasHeldImageTakes,
} from "$lib/components/artifacts/image/image-card-view";
import { isTakeActive } from "$lib/components/artifacts/takes/take-card-view";
import { extractionReasonKey } from "$lib/components/chat/composer-chip-presentation";
import {
	type ComposerMarks,
	type ComposerPictureRef,
	pictureKey,
} from "$lib/components/chat/composer-pictures";
import { isPendingFileProductionJobId } from "$lib/components/chat/file-production-helpers";
import { continuesRowAbove } from "$lib/components/chat/reply-segments";
import type { I18nKey } from "$lib/i18n";
import type { ModelId } from "$lib/model-types";
import type { ReasoningDepth } from "$lib/reasoning-depth-types";
import type { ResponseActivityEntry } from "$lib/response-activity-types";
import type {
	AtlasAction,
	AtlasJobCard,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { PendingWrite } from "$lib/server/services/connections/pending-write-dto";
import type { ConversationDraft } from "$lib/server/services/conversations";
import type { FileProductionJob } from "$lib/server/services/file-production/types";
import type { ImageCardView } from "$lib/server/services/images/read-model";
import type { VideoCardView } from "$lib/server/services/images/video/read-model";
import type {
	ArtifactSummary,
	PendingAttachment,
} from "$lib/server/services/knowledge/types";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import type {
	EvidenceSourceType,
	ToolEvidenceCandidate,
} from "$lib/server/services/message-evidence";
import type {
	ChatMessage,
	ThinkingSegment,
	ToolCallFilesData,
	ToolCallMapData,
} from "$lib/server/services/messages-types";
import type {
	PendingSkillSelection,
	SkillDraftProposal,
} from "$lib/server/services/skills/types";
import type { StreamMetadata } from "$lib/services/streaming";
import { linkedContextSourcesOverlap } from "$lib/services/working-document-identity";
import {
	type ImageMarksRequest,
	marksRideWith,
	type PictureRef,
	recordedPictureRequest,
	type UserPicturesMetadata,
} from "$lib/shared/artifacts/image-body";
import type { AskAnswer, AskQuestionDto } from "$lib/shared/ask-user";
import {
	attachmentReadinessReasonKey,
	isAttachmentReadinessReason,
} from "$lib/shared/attachment-readiness";
import type { InstructionSuggestion } from "$lib/shared/instructions";
import { isOsFileDropEvent } from "$lib/utils/file-drag";
import {
	isConnectionWriteToolName,
	isFileProductionToolName,
	toolCallInputKey,
} from "$lib/utils/tool-calls";

export { isOsFileDropEvent };

export type SendPayload = {
	message: string;
	attachmentIds: string[];
	attachments: ArtifactSummary[];
	pendingAttachments: PendingAttachment[];
	linkedSources?: LinkedContextSource[];
	// Card pictures attached under their numbers, and the same with their names
	// (plan 2b T5). See normal-chat-client-turn-runtime.ts's NormalChatSendPayload.
	pictureRefs?: PictureRef[];
	pictures?: UserPicturesMetadata;
	// The marks drawn on one picture, and (client-only) the item they were drawn
	// on (plan 2b T6). See NormalChatSendPayload.
	imageMarks?: ImageMarksRequest | null;
	markedPicture?: {
		artifactId: string;
		name: string;
		addedRef: boolean;
		version: number | null;
	};
	pendingSkill?: PendingSkillSelection | null;
	conversationId?: string | null;
	modelId?: ModelId;
	personalityProfileId?: string | null;
	reasoningDepth?: ReasoningDepth;
	forceWebSearch?: boolean;
	// Issue 7.2 — composer connection capability selection for this turn.
	enabledConnectionCapabilities?: string[];
	atlasMode?: boolean;
	atlasProfile?: AtlasProfile | null;
	atlasAction?: AtlasAction;
	parentAtlasJobId?: string | null;
	clientAtlasTurnId?: string | null;
	// Gap 2 — set by handleEdit's edit-and-resend flow so the server can
	// record an activity_events "edit_resend" row. See
	// normal-chat-client-turn-runtime.ts's NormalChatSendPayload.
	isEditResend?: boolean;
	editSourceMessageId?: string;
};

export type MessageEditPayload = {
	messageId: string;
	newText: string;
};

export type MessageRegeneratePayload = {
	messageId: string;
};

export type DraftChangePayload = {
	conversationId: string | null;
	draftText: string;
	selectedAttachmentIds: string[];
	selectedAttachments: PendingAttachment[];
	selectedLinkedSources: LinkedContextSource[];
	pendingSkill: PendingSkillSelection | null;
	atlasMode?: boolean;
	atlasProfile?: AtlasProfile | null;
	clientAtlasTurnId?: string | null;
};

export type StreamToolCallDetails = {
	callId?: string;
	outputSummary?: string | null;
	sourceType?: EvidenceSourceType | null;
	candidates?: ToolEvidenceCandidate[];
	metadata?: Record<string, string | number | boolean | null>;
	map?: ToolCallMapData | null;
	files?: ToolCallFilesData | null;
};

type Translate = (
	key: I18nKey,
	params?: Record<string, string | number>,
) => string;

const FRIENDLY_SEND_ERROR_KEYS = {
	timeout: "chat.error.timeout",
	network: "chat.error.network",
	backend_failure: "chat.error.backend",
	capacity_exceeded: "chat.error.capacity",
	file_too_large: "chat.error.fileTooLarge",
	message_too_long: "chat.error.messageTooLong",
	provider_tool_rounds: "chat.error.providerToolRounds",
	linked_source_not_found: "chat.error.linkedSourceNotFound",
} as const satisfies Record<string, I18nKey>;

// E2 — user-appropriate fallback copy for when no `translate` function is
// supplied (e.g. non-Svelte callers, tests). Operator instructions ("check
// the model and provider logs", "check the server connection") were removed
// here and from the matching src/lib/i18n/chat.ts entries — a user reading
// this has no server/provider logs to check.
const FALLBACK_SEND_ERRORS: Record<
	keyof typeof FRIENDLY_SEND_ERROR_KEYS,
	string
> = {
	timeout:
		"The model stopped sending updates before it finished. This usually means the provider stream stalled or the request ran too long. Retry the message; if it repeats, try a shorter prompt or another model.",
	network:
		"The chat service lost its connection to the model provider. Retry the message; if it keeps happening, the provider may be temporarily unavailable.",
	backend_failure:
		"The model provider returned an error before a complete response was produced. Retry the message; if it keeps happening, try again in a moment or switch to a different model.",
	capacity_exceeded:
		"The chat service is already handling the maximum number of active responses. Wait a moment, then retry.",
	file_too_large:
		"The uploaded file is larger than the configured upload limit. Upload a smaller file or raise the limit in admin settings.",
	message_too_long:
		"That message is longer than the configured model input limit. Shorten it or split the request into smaller parts.",
	provider_tool_rounds:
		"The provider needed too many tool-call rounds and the turn was stopped to avoid looping. Retry with a narrower request or fewer required sources.",
	linked_source_not_found:
		"One of the linked Library documents is no longer available. Remove the missing source or link it again, then retry.",
};

function friendlyError(
	code: keyof typeof FRIENDLY_SEND_ERROR_KEYS,
	translate?: Translate,
): string {
	return (
		translate?.(FRIENDLY_SEND_ERROR_KEYS[code]) ?? FALLBACK_SEND_ERRORS[code]
	);
}

function isKnownSendErrorCode(
	code: unknown,
): code is keyof typeof FRIENDLY_SEND_ERROR_KEYS {
	return typeof code === "string" && code in FRIENDLY_SEND_ERROR_KEYS;
}

/**
 * One line per blocked attachment: its name and the translated reason.
 *
 * Returns null when there is nothing to say — no rows, or no `translate` (a
 * non-Svelte caller) — and the caller then keeps the server's sentence, which
 * is English but still specific. The rows are untrusted wire data, so every
 * field is read defensively.
 */
function translateAttachmentExtraction(
	rows: unknown,
	translate?: Translate,
): string | null {
	if (!translate || !Array.isArray(rows) || rows.length === 0) return null;

	const lines = rows.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const row = entry as {
			name?: unknown;
			status?: unknown;
			errorCode?: unknown;
			retryable?: unknown;
		};
		if (typeof row.status !== "string") return [];
		const reason = translate(
			extractionReasonKey({
				status: row.status as never,
				errorCode: (typeof row.errorCode === "string"
					? row.errorCode
					: null) as never,
				retryable: row.retryable === true,
			}) as I18nKey,
		);
		const name =
			typeof row.name === "string" && row.name.trim() ? row.name : null;
		return [name ? `${name}: ${reason}` : reason];
	});

	return lines.length > 0 ? lines.join("\n") : null;
}

/**
 * One line per blocked attachment, from the readiness REASON rather than the
 * ledger row — the only description a refusal without a ledger row has.
 *
 * Same defensive reading as `translateAttachmentExtraction`: the rows are
 * untrusted wire data. An unrecognised reason is dropped rather than printed,
 * so a server newer than this client cannot put a raw key in front of a user;
 * if every row drops, the caller falls back to the server's sentence.
 */
function translateAttachmentReadiness(
	rows: unknown,
	translate?: Translate,
): string | null {
	if (!translate || !Array.isArray(rows) || rows.length === 0) return null;

	const lines = rows.flatMap((entry) => {
		if (!entry || typeof entry !== "object") return [];
		const row = entry as { name?: unknown; reason?: unknown };
		if (!isAttachmentReadinessReason(row.reason)) return [];
		const reason = translate(
			attachmentReadinessReasonKey(row.reason) as I18nKey,
		);
		const name =
			typeof row.name === "string" && row.name.trim() ? row.name : null;
		return [name ? `${name}: ${reason}` : reason];
	});

	return lines.length > 0 ? lines.join("\n") : null;
}

// E2 — the send path's failures now all carry a stable errorKey `code` (E1's
// cause -> code seam: classifyStreamErrorCause / StreamErrorCode on
// /api/chat/send and the stream's data-stream-error part; see
// src/lib/server/services/error-cause.ts). This is a straight code -> i18n-key
// lookup — no more `error.message.toLowerCase().includes(...)` prose
// scanning, which could misclassify (or echo) unrelated message text.
export function toFriendlySendError(
	error: Error,
	translate?: Translate,
): string {
	const errorWithCode = error as Error & {
		code?: unknown;
		attachmentExtraction?: unknown;
		attachmentReadiness?: unknown;
	};
	// The two extraction refusals carry the per-attachment rows beside the
	// server's English sentence, so the message is rebuilt from them: name plus
	// the same translated reason clause the chip beside the composer is already
	// showing. A retryable failure's clause is `chat.extraction.failedRetry`,
	// which points at the Retry button the chip puts there.
	if (
		errorWithCode.code === "attachment_extraction_pending" ||
		errorWithCode.code === "attachment_extraction_failed"
	) {
		const translated = translateAttachmentExtraction(
			errorWithCode.attachmentExtraction,
			translate,
		);
		if (translated) return translated;
	}
	// Every readiness refusal — `attachment_not_ready` included — now carries a
	// reason code per attachment. That is the last of the server's English
	// readiness sentences: a deleted file and a non-document have no ledger row
	// for the clause above to read, so their message used to reach a Hungarian
	// user verbatim.
	if (
		errorWithCode.code === "attachment_not_ready" ||
		errorWithCode.code === "attachment_extraction_pending" ||
		errorWithCode.code === "attachment_extraction_failed"
	) {
		const translated = translateAttachmentReadiness(
			errorWithCode.attachmentReadiness,
			translate,
		);
		if (translated) return translated;
		return error.message;
	}
	if (isKnownSendErrorCode(errorWithCode.code)) {
		return friendlyError(errorWithCode.code, translate);
	}

	// No recognized code: the browser's own fetch() throws a structured
	// TypeError (never a string it composed from prose) when the request
	// never reached the server at all — a genuine client-side network
	// failure, not a substring match on arbitrary error text.
	if (error instanceof TypeError) {
		return friendlyError("network", translate);
	}

	return friendlyError("backend_failure", translate);
}

/**
 * What a fresh turn waits for before it starts: the open artifact's save of the
 * reader's last step (`ArtifactPanelBodyActions.flush`), because the turn can make
 * Alfy change what is open and a step still inside the body's save delay would then
 * be written over, or refused as stale (RV-3 I2). Bounded, and it never rejects: a
 * stalled connection, or a body that could not save, does not hold a message back.
 * The save itself is left to finish.
 */
export async function awaitOpenStepSave(
	save: (() => Promise<void>) | null,
	maxMs: number,
): Promise<void> {
	if (!save) return;
	await withinOrNull(Promise.resolve().then(save), maxMs);
}

/**
 * What `work` gave, or null when it failed or has not answered within `maxMs`: for
 * work a message can go without, so a stalled connection never holds one back.
 * The work itself is left to finish.
 */
export async function withinOrNull<T>(
	work: Promise<T>,
	maxMs: number,
): Promise<T | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work.catch(() => null),
			new Promise<null>((resolve) => {
				timer = setTimeout(() => resolve(null), maxMs);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

export function hasActiveFileProductionJobs(
	jobs: FileProductionJob[],
): boolean {
	return jobs.some(
		(job) => job.status === "queued" || job.status === "running",
	);
}

/** How long after a job last changed the page still expects its files to be rows of the list. */
const FILE_LIST_EXPECTED_WITHIN_MS = 120_000;

/**
 * When the page asks the server for the chat again after a turn made a file and
 * the file is not yet a row of the panel's list: soon, then less and less often,
 * then it stops (a file that is not there after this long is not coming).
 */
export const FILE_LIST_RETRY_DELAYS_MS: readonly number[] = [
	300, 700, 1_200, 2_000, 3_000, 4_500, 6_000,
];

/**
 * A file the chat shows a card for that is not yet a row of the panel's list or a
 * step of the header's count. The server links a produced file to its reply when
 * the turn has ended, after the terminal frame (the deferred post-turn projection)
 * and the list only has files that hang from a reply, so the read the page made
 * when the tool finished could not have had it and the stream says nothing more:
 * every file request left the list stale until a reload (RC-A).
 *
 * Only a succeeded job of a reply counts, a recent one (an old job whose files are
 * not listed for some other reason must not make the page ask on every visit),
 * with files that were not deleted (`knownArtifactIds` holds the ids the list has
 * and the ones this browser deleted).
 */
export function filesWaitingForTheList(
	jobs: FileProductionJob[],
	knownArtifactIds: ReadonlySet<string>,
	nowMs: number,
): boolean {
	return jobs.some(
		(job) =>
			job.status === "succeeded" &&
			Boolean(job.assistantMessageId) &&
			!job.dismissed &&
			!job.filesDeleted &&
			nowMs - job.updatedAt < FILE_LIST_EXPECTED_WITHIN_MS &&
			job.files.some(
				(file) =>
					Boolean(file.artifactId) &&
					!knownArtifactIds.has(file.artifactId ?? ""),
			),
	);
}

/** How long after a take was made the page still expects its item to be a row of the list (a clip may take minutes). */
const TAKE_LIST_EXPECTED_WITHIN_MS = 20 * 60_000;

/**
 * A picture or a clip the chat shows on its card whose Image or Video is not yet
 * a row of the panel's list, or whose row holds an older version than the card's
 * pick. A take that lands after its tool call stopped waiting makes or changes
 * its item only when it lands, and what the page reads then is the cards alone
 * (`hydrateConversationImageCards`), so the list and the header's count kept
 * what they had until a reload. The page asks again with the files' delays
 * (`FILE_LIST_RETRY_DELAYS_MS`).
 *
 * `listed` maps each row of the list (as the server last sent it) to its
 * version; `gone` holds the ids deleted or out of this chat's reach. Only a
 * recent take counts, so an item listed nowhere for another reason never makes
 * the page ask on every visit.
 */
export function takesWaitingForTheList(
	imageCards: readonly ImageCardView[],
	videoCards: readonly VideoCardView[],
	listed: ReadonlyMap<string, number>,
	gone: ReadonlySet<string>,
	nowMs: number,
): boolean {
	const waits = (
		artifactId: string | null,
		versionNumber: number | null,
		madeAt: number,
	) => {
		if (!artifactId || gone.has(artifactId)) return false;
		if (nowMs - madeAt >= TAKE_LIST_EXPECTED_WITHIN_MS) return false;
		const row = listed.get(artifactId);
		return row === undefined || (versionNumber !== null && versionNumber > row);
	};
	return (
		imageCards.some((card) => {
			const picked = card.takes.find((take) => take.id === card.pickedTakeId);
			return (
				picked !== undefined &&
				waits(card.artifactId, picked.versionNumber, picked.createdAt)
			);
		}) ||
		videoCards.some(
			(card) =>
				card.take?.status === "succeeded" &&
				waits(card.artifactId, null, card.take.createdAt),
		)
	);
}

export function hasActiveAtlasJobs(jobs: AtlasJobCard[]): boolean {
	return jobs.some(
		(job) => job.status === "queued" || job.status === "running",
	);
}

/** Whether a take of the chat's picture or video cards is still being made. */
function hasActiveTakes(
	imageCards: readonly ImageCardView[],
	videoCards: readonly VideoCardView[],
): boolean {
	return (
		hasActiveImageTakes(imageCards) ||
		videoCards.some((card) => isTakeActive(card.take))
	);
}

/**
 * Whether the chat page keeps polling for its picture and video cards (plan 2b
 * T2, F4; video slice 3b): a take is still being made; a picture's take is
 * held, which is settled for the card only once its hold is let go or runs
 * out, and nothing announces that (a clip has no held takes, no takes strip to
 * settle); or a make_image or make_video call of the reply being streamed runs
 * before its card exists (the stream carries no card; only the cards read
 * does).
 */
export function shouldPollTakeCards(
	imageCards: readonly ImageCardView[],
	videoCards: readonly VideoCardView[],
	streamingToolCalls: readonly { name: string; status: string }[],
): boolean {
	return (
		hasActiveTakes(imageCards, videoCards) ||
		hasHeldImageTakes(imageCards) ||
		streamingToolCalls.some(
			(call) =>
				(call.name === "make_image" || call.name === "make_video") &&
				call.status === "running",
		)
	);
}

/** The poll while a take is being made: the card must show the result the moment it lands. */
const TAKE_CARDS_ACTIVE_POLL_MS = 750;
/** The poll otherwise: file and Atlas jobs still need their full detail reads, but no result waits. */
const TAKE_CARDS_IDLE_POLL_MS = 2500;

/**
 * How often the chat page polls while it watches the picture and video cards
 * (`shouldPollTakeCards`): fast while a take of either is being made, so a
 * picture or a clip that lands between two reads waits at most ~0.75 s
 * instead of ~2.5 s, and the chat's ordinary 2.5 s otherwise (a held take, a
 * streaming call before its card exists, or only file and Atlas jobs moving).
 * One tick reads both kinds.
 */
export function takeCardsPollIntervalMs(
	imageCards: readonly ImageCardView[],
	videoCards: readonly VideoCardView[],
): number {
	return hasActiveTakes(imageCards, videoCards)
		? TAKE_CARDS_ACTIVE_POLL_MS
		: TAKE_CARDS_IDLE_POLL_MS;
}

export function isConversationReadOnly(conversation: {
	status?: "open" | "sealed" | null;
}): boolean {
	return conversation.status === "sealed";
}

/**
 * How many replies, besides the one being redone, an edit of this message
 * deletes. Editing a message deletes it and everything after it, then asks the
 * model again; the message's own reply, the row right after it, is the one that
 * comes back, so only the assistant messages after that are "later replies". A
 * message whose turn failed has no reply of its own, so every reply after it
 * counts. 0 for an id the list does not hold.
 *
 * A reply that paused to ask the person is several rows (segments), each carrying
 * on from the row above it. That is one reply: it counts once, and a row that
 * carries on from the one above is no reply of its own.
 */
export function countLaterReplies(
	messages: readonly Pick<ChatMessage, "id" | "role" | "continuesMessageId">[],
	editedMessageId: string,
): number {
	const editedIndex = messages.findIndex(
		(message) => message.id === editedMessageId,
	);
	if (editedIndex === -1) return 0;
	let repliesAfter = 0;
	for (let index = editedIndex + 1; index < messages.length; index += 1) {
		if (
			messages[index].role === "assistant" &&
			!continuesRowAbove(messages, index)
		) {
			repliesAfter += 1;
		}
	}
	return messages[editedIndex + 1]?.role === "assistant"
		? repliesAfter - 1
		: repliesAfter;
}

export function shouldHydrateFileProductionJobsOnToolCall(
	name: string,
	status: "running" | "done" | "failed",
): boolean {
	// Issue 7.5 — also fires for a completed connection tool call (files/
	// calendar/email/photos), not just produce_file: the runtime's only
	// consumer of this predicate calls adapters.hydrateConversationDetail(),
	// which +page.svelte's hydrateConversationDetail() also uses to refresh
	// pending writes — reusing this exact same trigger point means a
	// "save"/"send"/etc. write proposal's pending-write card can appear
	// mid-turn without a second, parallel hydration mechanism.
	//
	// E2 — "failed" (E1) also concludes the call, same as "done": a failed
	// produce_file/connection call still needs the conversation re-hydrated
	// so the (now-failed) job/write shows up rather than looking stuck.
	return (
		status !== "running" &&
		(isFileProductionToolName(name) || isConnectionWriteToolName(name))
	);
}

/**
 * Wave 2.5 review (F2): "the in-chat card's version is stale" — a
 * create_artifact/edit_artifact call's fresh versionNumber/
 * pendingReviewCount reaches the chat card and panel list row only through
 * `+page.svelte`'s `hydrateConversationDetail()` (it copies `artifacts` out
 * of the fetched payload; `ThinkingBlock.svelte`'s
 * `buildEnrichedToolActivityItem` derives the card's own `preview` by
 * matching against that same array) — the stream's own inline metadata has
 * no such field, so nothing else ever refreshes it without a full reload.
 * A separate predicate from `shouldHydrateFileProductionJobsOnToolCall`
 * above rather than folding artifact tool names into it: same trigger
 * shape (fires once a tool call has actually concluded), different reason,
 * kept distinguishable at the call site.
 */
export function shouldHydrateArtifactsOnToolCall(
	name: string,
	status: "running" | "done" | "failed",
): boolean {
	// make_image (plan 2b T2): the picture's card would otherwise wait for the
	// next 2.5 s poll and still say "Making the picture…" under a reply that
	// already says it is made.
	return (
		status !== "running" &&
		(name === "create_artifact" ||
			name === "edit_artifact" ||
			name === "make_image")
	);
}

export function mergeFileProductionJob(
	currentJobs: FileProductionJob[],
	updatedJob: FileProductionJob,
): FileProductionJob[] {
	const existingIndex = currentJobs.findIndex(
		(job) => job.id === updatedJob.id,
	);
	if (existingIndex === -1) {
		return [updatedJob, ...currentJobs];
	}

	return currentJobs.map((job, index) =>
		index === existingIndex ? updatedJob : job,
	);
}

const FILE_PRODUCTION_PLACEHOLDER_TITLE_KEY: I18nKey =
	"fileProduction.placeholderTitle";
const FALLBACK_FILE_PRODUCTION_PLACEHOLDER_TITLE = "Preparing your file…";

const FILE_PRODUCTION_TOOL_FAILED_KEY: I18nKey =
	"fileProduction.error.tool_failed";
const FALLBACK_FILE_PRODUCTION_TOOL_FAILED_MESSAGE =
	"The file request failed before it could start.";

function pickPendingFileProductionJobTitle(
	input: Record<string, unknown>,
	translate?: Translate,
): string {
	const candidates = [
		input.requestTitle,
		input.title,
		input.filename,
	] as unknown[];
	for (const candidate of candidates) {
		if (typeof candidate === "string" && candidate.trim().length > 0) {
			return candidate.trim();
		}
	}
	return (
		translate?.(FILE_PRODUCTION_PLACEHOLDER_TITLE_KEY) ??
		FALLBACK_FILE_PRODUCTION_PLACEHOLDER_TITLE
	);
}

// Item 6 (UX-speed plan) — a produce_file tool call currently only shows a
// FileProductionCard once the call finishes AND the conversation has been
// re-hydrated from the server. This builds a client-only "queued" stand-in
// the instant the call starts, so the card appears immediately. It carries
// no server id (see PENDING_FILE_PRODUCTION_JOB_ID_PREFIX /
// isPendingFileProductionJobId in ./file-production-helpers, which gate
// every job-mutating action against it) and is superseded the moment a real
// job lands — mergeFileProductionJobs strips these before merging real jobs
// in, and hydrateConversationDetail's full-array replace drops them
// implicitly either way.
export function buildPendingFileProductionJobPlaceholder(params: {
	id: string;
	conversationId: string;
	input: Record<string, unknown>;
	now: number;
	translate?: Translate;
}): FileProductionJob {
	return {
		id: params.id,
		conversationId: params.conversationId,
		assistantMessageId: null,
		title: pickPendingFileProductionJobTitle(params.input, params.translate),
		status: "queued",
		createdAt: params.now,
		updatedAt: params.now,
		files: [],
		warnings: [],
		dismissed: false,
		// Unknown until the real job lands — this placeholder predates the
		// server round-trip that would tell us.
		sourceMode: null,
	};
}

// Sibling to buildPendingFileProductionJobPlaceholder above — called when
// the produce_file tool call itself reports "failed" before any real job
// was ever merged in, so the placeholder card turns into a failed card
// instead of silently vanishing. `retryable` is always false: there is no
// server-side job to retry, only the tool call that produced this
// placeholder in the first place.
export function failPendingFileProductionJobPlaceholder(
	job: FileProductionJob,
	params: { message?: string | null; now: number; translate?: Translate },
): FileProductionJob {
	return {
		...job,
		status: "failed",
		updatedAt: params.now,
		error: {
			code: "tool_failed",
			message:
				params.message ??
				params.translate?.(FILE_PRODUCTION_TOOL_FAILED_KEY) ??
				FALLBACK_FILE_PRODUCTION_TOOL_FAILED_MESSAGE,
			retryable: false,
		},
	};
}

// A real job list (mergeFileProductionJobs) always supersedes whatever
// placeholder currently stands in for this turn's produce_file call — call
// this before merging real jobs in so a placeholder and its real
// replacement never render side by side (Item 6, UX-speed plan).
export function dropPendingFileProductionJobs(
	currentJobs: FileProductionJob[],
): FileProductionJob[] {
	return currentJobs.filter((job) => !isPendingFileProductionJobId(job.id));
}

/**
 * The optimistic mirror of what the server assigns when a turn finishes: the jobs
 * this turn made, stamped with the reply that made them. `createdSince` is what
 * keeps it to that. The server assigns only jobs made after the turn began, but
 * this used to stamp EVERY job of the conversation that hung from no reply, so a
 * job an earlier Download had left (or one whose intake failed) came back as a
 * card of a reply that never made it, until the next reload (friction audit F1).
 * Left out, every unassigned job of the conversation is stamped, as before.
 */
export function attachUnassignedFileProductionJobsToAssistant(
	currentJobs: FileProductionJob[],
	params: {
		conversationId: string;
		assistantMessageId: string;
		createdSince?: number;
	},
): FileProductionJob[] {
	return currentJobs.map((job) =>
		job.conversationId === params.conversationId &&
		job.assistantMessageId === null &&
		(params.createdSince === undefined || job.createdAt >= params.createdSince)
			? { ...job, assistantMessageId: params.assistantMessageId }
			: job,
	);
}

// Issue 7.5 — sibling to attachUnassignedFileProductionJobsToAssistant
// above, applied to pending writes. This is a purely client-side
// optimistic stamp: it runs synchronously the instant the turn's
// assistantMessageId is known, so a pending write proposed mid-turn never
// has a flicker window between "the message stops streaming" (which drops
// it out of MessageArea's currentStreamingAssistantMessageId fallback
// match) and refreshPendingWrites()'s async refetch landing. The refetch
// still happens right alongside this (see +page.svelte) for durability —
// this is only the zero-latency local update, not the source of truth.
export function attachUnassignedPendingWritesToAssistant(
	currentWrites: PendingWrite[],
	params: { conversationId: string; assistantMessageId: string },
): PendingWrite[] {
	return currentWrites.map((write) =>
		write.conversationId === params.conversationId &&
		write.assistantMessageId === null
			? { ...write, assistantMessageId: params.assistantMessageId }
			: write,
	);
}

// "Ask me first": Alfy can stop a reply to ask the person a question (a stored card
// holds up to 3), and the
// page keeps what it knows of them (the question rows, and its own `busy` flag for an
// answer that is going out). These are the pure rules the page reads that state with.

/**
 * Whether a question holds the chat for the person: it waits, its segment is saved,
 * the page holds the row that asked it, and no answer of theirs is out. While one is
 * open nothing else may start a turn and the message box is off (its words and saved
 * draft untouched); once the answer is on its way (`busy`) the box is theirs again, and
 * what the page does next is the running turn's: a message queues behind the resume. A
 * question that no longer waits (answering, answered, closed) holds nothing.
 *
 * An answer is on its way only when the page has handed it to the runtime. From the
 * press until then it is at the page's gate (`atGate`: the open item's step is saved,
 * the cloud-connector warning settled, the connections loaded), where it is no turn
 * yet and nothing else may become one: the question stays open through the gate.
 *
 * A question not stamped yet (`assistantMessageId` null) is one the stream that asked
 * it is still running: the reply has not paused, the running turn's own guards hold,
 * and Stop still works. Counting it would also leave a question behind for good if
 * that stream failed before it paused (the server never saves it), with the box off
 * and no card to answer. The pause stamps it (`withQuestionStamped`), and then it opens.
 *
 * The card is drawn on the row that asked, so a question whose row the page does not
 * hold (several reads fetch the questions without the rows) has no card to answer and
 * holds nothing: a box turned off for it would stay off with nothing to do about it.
 * The page reads the chat once for such a question, and then it opens.
 */
export function isQuestionOpen(
	questions: readonly AskQuestionDto[],
	actionState: Record<string, { busy?: boolean; atGate?: boolean }>,
	messages: readonly Pick<ChatMessage, "id">[],
): boolean {
	return questions.some((question) => {
		if (question.status !== "waiting" || question.assistantMessageId === null) {
			return false;
		}
		const state = actionState[question.id];
		if (state?.busy === true && state.atGate !== true) return false;
		return messages.some((row) => row.id === question.assistantMessageId);
	});
}

/**
 * The questions that wait with their segment saved while the page does not hold the
 * row that asked them (see `isQuestionOpen`): the ones the chat is read for.
 */
export function waitingQuestionsWithoutRow(
	questions: readonly AskQuestionDto[],
	messages: readonly Pick<ChatMessage, "id">[],
): AskQuestionDto[] {
	return questions.filter(
		(question) =>
			question.status === "waiting" &&
			question.assistantMessageId !== null &&
			!messages.some((row) => row.id === question.assistantMessageId),
	);
}

/**
 * The question once its answer was taken up by the server (the resume runs): it is
 * answering, with the answer given, and its card folds into the line that shows
 * it, until the page reads the question again. Only a waiting question changes: an
 * answered one is not taken back.
 */
export function withQuestionAnswering(
	questions: readonly AskQuestionDto[],
	questionId: string,
	answer: AskAnswer,
): AskQuestionDto[] {
	return questions.map((question) =>
		question.id === questionId && question.status === "waiting"
			? { ...question, status: "answering", answer }
			: question,
	);
}

/**
 * The question once its segment is saved and the reply has paused: it belongs to
 * that row, so its card wakes. An unstamped question belongs to a row only while
 * that row streams, so the page stamps it in the same update that ends the stream,
 * or the card and the reply's buttons would flicker until the next read of the
 * questions. A stamp the server already gave stays.
 */
export function withQuestionStamped(
	questions: readonly AskQuestionDto[],
	questionId: string,
	assistantMessageId: string,
): AskQuestionDto[] {
	return questions.map((question) =>
		question.id === questionId && question.assistantMessageId === null
			? { ...question, assistantMessageId }
			: question,
	);
}

/**
 * Whether an assistant row has landed, as polling for a reply judges it: it has
 * words, or it asked a question. A segment that paused to ask can have no words at
 * all, and without the second rule polling would wait for it for ever.
 */
export function landedAssistantRow(
	row: ChatMessage,
	questions: readonly AskQuestionDto[],
): boolean {
	return (
		Boolean(row.content) ||
		Boolean(normalChatOutputView(row)?.completion) ||
		questions.some((question) => question.assistantMessageId === row.id)
	);
}

export type WorkspacePresentation = "docked" | "expanded";

export function getWorkspacePresentationAfterDocumentOpen(
	currentPresentation: WorkspacePresentation,
	options: {
		preservePresentation?: boolean;
		presentation?: WorkspacePresentation;
	} = {},
): WorkspacePresentation {
	if (options.presentation) return options.presentation;
	return options.preservePresentation ? currentPresentation : "docked";
}

/** Which of the panel's two composer feet the one `MessageInput` is docked in. */
export type ComposerDockKind = "phone" | "expanded";

/**
 * Which foot the chat's one composer is docked in, read from what the page
 * already knows (owner, 2026-12). The composer is docked only while the panel's
 * foot slot holds it (`docked`), and the panel's shape names the foot.
 *
 * - `expanded`: the desktop overlay's foot. The chat stays behind it, so the
 *   composer there is the field and the send alone — no quote pills on top.
 * - `phone`: the panel's own mobile shell covers the chat, so its docked
 *   composer is the only way to see and remove the passage. That shell is the
 *   panel's breakpoint (below 768 px, `DocumentWorkspace`'s
 *   `DESKTOP_PREVIEW_MEDIA_QUERY`), not the viewport tier: a 700 px window is
 *   the `tablet` tier but the panel is already the mobile shell, and a stale
 *   `expanded` presentation read there must not be taken for the desktop
 *   overlay.
 *
 * `docked: false` is `null`: beside a docked panel the composer is the chat's
 * own, and a chat composer keeps its pills wherever the panel is.
 */
export function composerDockKindFor(input: {
	docked: boolean;
	presentation: WorkspacePresentation;
	/** The panel's own preview shell: its mobile one below 768, whatever the viewport tier is. */
	mobileSurface: boolean;
}): ComposerDockKind | null {
	if (!input.docked) return null;
	return input.presentation === "expanded" && !input.mobileSurface
		? "expanded"
		: "phone";
}

export function createAssistantPlaceholder(
	id: string,
	timestamp = Date.now(),
): ChatMessage {
	return {
		id,
		renderKey: id,
		role: "assistant",
		content: "",
		timestamp,
		isStreaming: true,
		runtimePhase: "preparing",
	};
}

export function appendAssistantPlaceholder(
	list: ChatMessage[],
	placeholder: ChatMessage,
): ChatMessage[] {
	return [...list, placeholder];
}

export function updateMessageById(
	list: ChatMessage[],
	messageId: string,
	updater: (message: ChatMessage) => ChatMessage,
): ChatMessage[] {
	return list.map((message) =>
		message.id === messageId ? updater(message) : message,
	);
}

export function patchSkillDraftInMessageList(
	list: ChatMessage[],
	params: { messageId: string; draft: SkillDraftProposal },
): ChatMessage[] {
	return list.map((message) => {
		if (message.id !== params.messageId) return message;
		const skillDrafts = message.skillDrafts ?? [];
		if (!skillDrafts.some((draft) => draft.id === params.draft.id))
			return message;
		return {
			...message,
			skillDrafts: skillDrafts.map((draft) =>
				draft.id === params.draft.id ? params.draft : draft,
			),
		};
	});
}

/**
 * Swaps one suggestion's status in place after the write route answered.
 *
 * The offered text is carried through untouched: the row is the model's own
 * words, and a client that re-rendered them from its own copy could show the
 * user something they never reviewed.
 */
export function patchInstructionSuggestionInMessageList(
	list: ChatMessage[],
	params: { messageId: string; suggestion: InstructionSuggestion },
): ChatMessage[] {
	return list.map((message) => {
		if (message.id !== params.messageId) return message;
		const suggestions = message.instructionSuggestions ?? [];
		if (!suggestions.some((entry) => entry.id === params.suggestion.id)) {
			return message;
		}
		return {
			...message,
			instructionSuggestions: suggestions.map((entry) =>
				entry.id === params.suggestion.id ? params.suggestion : entry,
			),
		};
	});
}

export function appendTokenChunkToMessageList(
	list: ChatMessage[],
	placeholderId: string,
	chunk: string,
): ChatMessage[] {
	// NOTE: Do NOT set isThinkingStreaming: false here.
	// isThinkingStreaming tracks whether thinking chunks are still arriving.
	// It should only be set true by appendThinkingChunkToMessageList (when thinking
	// chunks arrive) and set false by finalizeStreamingMessageList (when stream ends).
	// Setting it false on first visible token causes thinkingIsDone to become true
	// while tool_call thinking segments may still be arriving, showing <tool_call|>
	// artifacts in the UI before the thinking block is fully rendered.
	return updateMessageById(list, placeholderId, (message) => ({
		...message,
		content: message.content + chunk,
	}));
}

export function appendThinkingChunkToMessageList(
	list: ChatMessage[],
	placeholderId: string,
	chunk: string,
): ChatMessage[] {
	return updateMessageById(list, placeholderId, (message) => {
		const segments = message.thinkingSegments ?? [];
		const lastSegment = segments[segments.length - 1];
		const nextSegments =
			lastSegment?.type === "text"
				? [
						...segments.slice(0, -1),
						{ type: "text" as const, content: lastSegment.content + chunk },
					]
				: [...segments, { type: "text" as const, content: chunk }];

		return {
			...message,
			thinking: (message.thinking ?? "") + chunk,
			thinkingSegments: nextSegments,
			isThinkingStreaming: true,
		};
	});
}

function mergeResponseActivityEntries(
	message: ChatMessage,
	entries: ResponseActivityEntry[],
): ChatMessage {
	if (entries.length === 0) return message;
	const nextEntries = [...(message.responseActivity ?? [])];
	for (const entry of entries) {
		const existingIndex = nextEntries.findIndex((item) => item.id === entry.id);
		if (existingIndex === -1) {
			nextEntries.push(entry);
		} else {
			nextEntries[existingIndex] = {
				...nextEntries[existingIndex],
				...entry,
			};
		}
	}
	return {
		...message,
		responseActivity: nextEntries,
	};
}

function finalizeThinkingSegment(segment: ThinkingSegment): ThinkingSegment {
	if (segment.type === "tool_call" && segment.status === "running") {
		return { ...segment, status: "done" };
	}
	if (segment.type === "status" && segment.status === "running") {
		return { ...segment, status: "done" };
	}
	return segment;
}

export function applyResponseActivityEntryToMessageList(
	list: ChatMessage[],
	placeholderId: string,
	entry: ResponseActivityEntry,
): ChatMessage[] {
	return updateMessageById(list, placeholderId, (message) =>
		mergeResponseActivityEntries(message, [entry]),
	);
}

function toolActivityStatus(
	status: "running" | "done" | "failed",
	metadata?: Record<string, string | number | boolean | null>,
): ResponseActivityEntry["status"] {
	// E1's explicit "failed" status is now the primary signal — it replaces
	// the metadata.ok/error/errorCode heuristics below for calls the server
	// itself marked failed. The heuristics stay as a fallback for any
	// "done" call carrying only the older ok/error metadata shape.
	if (status === "failed") {
		return "error";
	}
	if (
		status === "done" &&
		(metadata?.ok === false ||
			typeof metadata?.error === "string" ||
			typeof metadata?.errorCode === "string")
	) {
		return "error";
	}
	return status;
}

function toolActivityId(params: {
	name: string;
	input: Record<string, unknown>;
	callId?: string;
}): string {
	return `tool:${params.callId ?? `${params.name}:${toolCallInputKey(params.input)}`}`;
}

function sourceActivityId(params: {
	toolId: string;
	candidate: ToolEvidenceCandidate;
	index: number;
}): string {
	return `source:${params.toolId}:${params.candidate.id || params.candidate.url || params.index}`;
}

function buildResponseActivityEntriesForToolCall(params: {
	name: string;
	input: Record<string, unknown>;
	status: "running" | "done" | "failed";
	details?: StreamToolCallDetails;
}): ResponseActivityEntry[] {
	const callId = params.details?.callId;
	const toolId = callId ?? `${params.name}:${toolCallInputKey(params.input)}`;
	const status = toolActivityStatus(params.status, params.details?.metadata);
	const candidates = params.details?.candidates ?? [];
	const toolEntry: ResponseActivityEntry = {
		id: toolActivityId({
			name: params.name,
			input: params.input,
			callId,
		}),
		kind: isFileProductionToolName(params.name) ? "file" : "tool",
		status,
		...(callId ? { callId } : {}),
		toolName: params.name,
		...(params.details?.sourceType
			? { sourceType: params.details.sourceType }
			: {}),
		...(params.details?.outputSummary
			? { detail: params.details.outputSummary }
			: {}),
		...(candidates.length > 0 ? { count: candidates.length } : {}),
	};
	const sourceEntries = candidates.map((candidate, index) => ({
		id: sourceActivityId({ toolId, candidate, index }),
		kind: "source" as const,
		status,
		...(callId ? { callId } : {}),
		toolName: params.name,
		sourceType: candidate.sourceType,
		title: candidate.title,
		...(candidate.url ? { url: candidate.url } : {}),
	}));
	return [toolEntry, ...sourceEntries];
}

export function applyToolCallUpdateToMessageList(
	list: ChatMessage[],
	params: {
		placeholderId: string;
		name: string;
		input: Record<string, unknown>;
		status: "running" | "done" | "failed";
		details?: StreamToolCallDetails;
	},
): ChatMessage[] {
	return updateMessageById(list, params.placeholderId, (message) => {
		const activityEntries = buildResponseActivityEntriesForToolCall(params);
		if (isFileProductionToolName(params.name)) {
			return mergeResponseActivityEntries(message, activityEntries);
		}

		const segments = message.thinkingSegments ?? [];
		const callId = params.details?.callId;
		if (params.status === "running") {
			const inputKey = toolCallInputKey(params.input);
			const duplicateRunning = segments.some(
				(segment) =>
					segment.type === "tool_call" &&
					segment.status === "running" &&
					segment.name === params.name &&
					(callId
						? segment.callId === callId
						: toolCallInputKey(segment.input) === inputKey),
			);
			if (duplicateRunning) return message;
			return mergeResponseActivityEntries(
				{
					...message,
					thinkingSegments: [
						...segments,
						{
							type: "tool_call" as const,
							...(callId ? { callId } : {}),
							name: params.name,
							input: params.input,
							status: "running" as const,
						},
					],
				},
				activityEntries,
			);
		}

		const updatedSegments = [...segments];
		let lastRunningIndex = -1;
		for (let i = updatedSegments.length - 1; i >= 0; i -= 1) {
			const segment = updatedSegments[i];
			if (
				segment.type === "tool_call" &&
				segment.name === params.name &&
				segment.status === "running" &&
				(callId ? segment.callId === callId : true)
			) {
				lastRunningIndex = i;
				break;
			}
		}

		if (lastRunningIndex !== -1) {
			const updatedSegment = updatedSegments[lastRunningIndex];
			if (updatedSegment.type === "tool_call") {
				updatedSegments[lastRunningIndex] = {
					...updatedSegment,
					// E1 — params.status is "done" | "failed" here (the "running"
					// case returned above); propagate whichever the server sent
					// instead of collapsing a failed call into "done".
					status: params.status as "done" | "failed",
					...(callId ? { callId } : {}),
					outputSummary: params.details?.outputSummary ?? null,
					sourceType: params.details?.sourceType ?? null,
					candidates: params.details?.candidates,
					metadata: params.details?.metadata,
					map: params.details?.map,
					files: params.details?.files,
				};
			}
		}

		return mergeResponseActivityEntries(
			{ ...message, thinkingSegments: updatedSegments },
			activityEntries,
		);
	});
}

export function finalizeStreamingMessageList(
	list: ChatMessage[],
	params: {
		canonicalMessage?: ChatMessage;
		placeholderId: string;
		clientUserMessageId: string | null;
		metadata?: StreamMetadata;
	},
): ChatMessage[] {
	const serverAssistantId = params.metadata?.assistantMessageId;
	const serverUserMessageId = params.metadata?.userMessageId;

	// A reload may already have inserted the durable row beside this placeholder.
	// Keep the placeholder's render identity and adopt exactly one canonical row.
	const canonicalId = params.canonicalMessage?.id;
	const hasPlaceholder = list.some(
		(message) => message.id === params.placeholderId,
	);
	const rows =
		canonicalId && canonicalId !== params.placeholderId && hasPlaceholder
			? list.filter((message) => message.id !== canonicalId)
			: list;

	return rows.map((message) => {
		if (message.id === params.placeholderId) {
			if (params.canonicalMessage) {
				// The read-model row is the complete durable snapshot. Only client
				// identity/lifecycle survive; omitted durable fields must disappear.
				return {
					...params.canonicalMessage,
					renderKey: message.renderKey ?? message.id,
					isStreaming: false,
					isThinkingStreaming: false,
					runtimePhase: undefined,
					responseActivity: undefined,
					evidencePending: !params.canonicalMessage.evidenceSummary,
				};
			}
			const finalizedThinkingSegments = message.thinkingSegments?.map(
				finalizeThinkingSegment,
			);
			return {
				...message,
				renderKey: message.renderKey ?? params.placeholderId,
				id: serverAssistantId ?? message.id,
				// Finding 4 (web-citation auto-repair) — `finalContent` carries the
				// final PERSISTED text, and only when the server's citation
				// repair rewrote what was already streamed here as tokens.
				// Without this swap the live bubble keeps the raw links while
				// the reloaded conversation shows the repaired ones.
				content:
					params.metadata?.finalContent ??
					(params.metadata?.wasStopped && !normalChatOutputView(message)
						? message.content || "Stopped"
						: message.content),
				// stopped-marker — carry wasStopped onto the finalized client
				// message so the LIVE session can render the "stopped early" chip
				// immediately, not just after a reload (server persistence already
				// round-trips this field; this closes the same-tab gap).
				wasStopped: params.metadata?.wasStopped ? true : message.wasStopped,
				personalDataWithheld: params.metadata?.personalDataWithheld,
				normalChatFinalization:
					params.metadata?.normalChatFinalization ??
					message.normalChatFinalization,
				isStreaming: false,
				runtimePhase: undefined,
				thinking: params.metadata?.thinking ?? message.thinking,
				isThinkingStreaming: false,
				modelId: params.metadata?.modelId ?? message.modelId,
				modelDisplayName:
					params.metadata?.modelDisplayName ?? message.modelDisplayName,
				providerDisplayName:
					params.metadata?.providerDisplayName ?? message.providerDisplayName,
				providerIconUrl:
					params.metadata?.providerIconUrl ?? message.providerIconUrl,
				depthMetadata: params.metadata?.depthMetadata ?? message.depthMetadata,
				thinkingTokenCount: params.metadata?.thinkingTokenCount,
				responseTokenCount: params.metadata?.responseTokenCount,
				totalTokenCount: params.metadata?.totalTokenCount,
				generationDurationMs: params.metadata?.generationDurationMs,
				thinkingSegments: finalizedThinkingSegments,
				responseActivity: undefined,
				evidenceSummary: message.evidenceSummary,
				evidencePending: Boolean(serverAssistantId),
				// E2 — surfaces E1's completionWarningCodes even when `content`
				// stayed empty (truncation/content-filter), instead of the message
				// finalizing with nothing to explain the blank body.
				completionWarningCodes:
					params.metadata?.completionWarningCodes ??
					message.completionWarningCodes,
				// P3d (ADR-0056) — surfaces P3b's thoughtSteps (now riding the
				// terminal data-stream-metadata frame, mirroring
				// completionWarningCodes above) so the completed step-rail
				// populates in the same session, without a reload.
				thoughtSteps: params.metadata?.thoughtSteps ?? message.thoughtSteps,
				// Owner idea (variant A) — surfaces the terminal frame's follow-up
				// suggestions the same way thoughtSteps does, so the action row's
				// chips populate in the same session without a reload.
				followUps: params.metadata?.followUps ?? message.followUps,
				// Which instruction scopes shaped the turn, for the Info popover's
				// instruction row — riding the terminal frame like followUps above
				// so the row is there in the same session, not only after a reload.
				instructionsApplied:
					params.metadata?.instructionsApplied ?? message.instructionsApplied,
				// Slice F — the instruction offers this turn made, so the
				// Review/Dismiss row is on screen in the session that produced it,
				// not only after a reload. Same shape as followUps just above; the
				// terminal frame omits the field when the turn offered nothing
				// (stream-completion.ts), and a regenerated placeholder carries no
				// offers of its own (the replaced message leaves the list), so the
				// fallback cannot show a suggestion the server did not persist.
				instructionSuggestions:
					params.metadata?.instructionSuggestions ??
					message.instructionSuggestions,
				// The skill drafts this turn proposed, riding the terminal frame
				// (stream-completion.ts) the same way instructionSuggestions does,
				// so the Save/Dismiss card is on screen in the session that
				// produced it. The server never sends both for one turn — a
				// drafting turn carries no instruction offer — so the card and the
				// Review/Dismiss row cannot appear together.
				skillDrafts: params.metadata?.skillDrafts ?? message.skillDrafts,
				// The user's own choices for this turn. A terminal frame that names
				// the persisted assistant message is the server's COMPLETE
				// statement about them (the frame omits the record entirely when
				// there is nothing to say — stream-completion.ts), so it replaces
				// the optimistic stamp outright rather than merging with it.
				// Without that, a regenerate whose recorded skill no longer
				// resolves — dropped server side so the turn still runs, see
				// services/chat-turn/retry.ts — would keep the chip it inherited
				// from the message it replaced and claim a skill that was never
				// applied. Only a frame-less finalize (a dropped or undelivered
				// terminal frame) falls back to what the placeholder was stamped
				// with at send.
				userIntent: serverAssistantId
					? params.metadata?.userIntent
					: (params.metadata?.userIntent ?? message.userIntent),
			};
		}

		if (
			params.clientUserMessageId &&
			message.id === params.clientUserMessageId &&
			serverUserMessageId
		) {
			return {
				...message,
				renderKey: message.renderKey ?? params.clientUserMessageId,
				id: serverUserMessageId,
			};
		}

		return message;
	});
}

export function removeMessageById(
	list: ChatMessage[],
	messageId: string,
): ChatMessage[] {
	return list.filter((message) => message.id !== messageId);
}

/** A card, strip or History picture put in the composer: each file once, in the order added. */
export function addComposerPicture(
	list: readonly ComposerPictureRef[],
	picture: ComposerPictureRef,
): readonly ComposerPictureRef[] {
	if (list.some((entry) => entry.imageFileId === picture.imageFileId)) {
		return list;
	}
	return [
		...list,
		{
			imageFileId: picture.imageFileId,
			name: picture.name,
			...(picture.at === undefined ? {} : { at: picture.at }),
		},
	];
}

/** The chips of a queued turn put back in the composer (in their number order). */
export function composerPicturesFromSend(
	pictures: UserPicturesMetadata | undefined,
	/** The marked picture the send added as a ref itself (T6): it comes back as the marks chip, not as a picture chip. */
	exceptFileId: string | null = null,
): ComposerPictureRef[] {
	return [...(pictures?.refs ?? [])]
		.filter((ref) => ref.imageFileId !== exceptFileId)
		.sort((a, b) => a.number - b.number)
		.map((ref) => ({ imageFileId: ref.imageFileId, name: ref.name }));
}

/**
 * The marks chip a queued or failed turn had (plan 2b T6), or `null`: its
 * request, the item and the item's version it was drawn on.
 */
export function composerMarksFromSend(
	payload: Pick<SendPayload, "imageMarks" | "markedPicture">,
): ComposerMarks | null {
	const { imageMarks, markedPicture } = payload;
	if (!imageMarks || !markedPicture || imageMarks.marks.length === 0) {
		return null;
	}
	return {
		...imageMarks,
		marks: imageMarks.marks.map((mark) => ({ ...mark })),
		artifactId: markedPicture.artifactId,
		name: markedPicture.name,
		// The version they were drawn on, never today's: a newer one drops them.
		version: markedPicture.version ?? null,
	};
}

/**
 * Whether the marks the page holds were left by an older picture (Review Focus
 * 4): their item has a newer version than the one they were drawn on. A version
 * either side does not know never drops them. Looking at another item keeps
 * them, as the send adds their picture (F14); drawing there moves them, and says
 * so. Silently losing boxes was the worse surprise.
 */
export function marksOutdated(
	held: ComposerMarks,
	now: { version: number | null },
): boolean {
	return (
		held.version !== null && now.version !== null && now.version > held.version
	);
}

/**
 * The key order of a queued or failed turn's pictures, from the numbers it was
 * sent under (refs as `ref:<id>`, uploads as `upload:<artifactId>`), so a turn put
 * back in the composer keeps the numbers the person's own text names.
 */
export function pictureOrderFromSend(
	pictures: UserPicturesMetadata | undefined,
): string[] {
	if (!pictures) return [];
	return [
		...pictures.refs.map((ref) => ({
			key: pictureKey({ kind: "ref", imageFileId: ref.imageFileId }),
			number: ref.number,
		})),
		...(pictures.uploads ?? []).map((upload) => ({
			key: pictureKey({ kind: "upload", artifactId: upload.artifactId }),
			number: upload.number,
		})),
	]
		.sort((a, b) => a.number - b.number)
		.map((entry) => entry.key);
}

/**
 * Held text, a blank line, then the added text: the join an edit that leaves the
 * chat makes. Nothing is added to an empty composer, and nothing is joined when
 * the two are the same words once trimmed.
 */
export function joinDraftText(held: string, added: string): string {
	if (!added.trim()) return held;
	if (!held.trim()) return added;
	if (held.trim() === added.trim()) return held;
	return `${held}\n\n${added}`;
}

/**
 * The draft a chat is opened with. The server's copy (`saved`) is older than words
 * this tab still holds for the chat: a save that failed and is being sent again
 * (`pendingDraftSave`, a message that waited for an update when the chat was left).
 * Those are the newest words there are, so the composer shows them, and the page's
 * own saves from there take the hold over (`createDraftPersistence`). Files come from
 * the held save when it carries them, else from the saved draft, by id.
 */
export function arrivalDraftOf(
	conversationId: string,
	saved: ConversationDraft | null,
	pending: DraftSaveRequest | null,
): ConversationDraft | null {
	if (!pending) return saved;
	const savedAttachments = saved?.selectedAttachments ?? [];
	const arrival = createConversationDraftRecord({
		conversationId,
		draftText: pending.draftText,
		selectedAttachmentIds: pending.selectedAttachmentIds,
		selectedAttachments:
			pending.selectedAttachments ??
			savedAttachments.filter((attachment) =>
				pending.selectedAttachmentIds.includes(attachment.artifact.id),
			),
		selectedLinkedSources: pending.selectedLinkedSources,
		pendingSkill: pending.pendingSkill,
		atlasMode: pending.atlasMode === true,
		atlasProfile: pending.atlasProfile ?? null,
		clientAtlasTurnId: pending.clientAtlasTurnId ?? null,
		// The composer takes a draft by its version: newer than the copy it replaces.
		updatedAt: Math.max(Date.now(), (saved?.updatedAt ?? 0) + 1),
	});
	return arrival ?? saved;
}

/** What the composer holds, as far as the page knows: its last draft, the card pictures waiting in it and the marks. */
export type HeldComposer = {
	draft: ConversationDraft | null;
	pictures: readonly ComposerPictureRef[];
	marks: ComposerMarks | null;
};

export type RestoredComposer = HeldComposer & {
	/** The order the restored turn's pictures were numbered in: the composer puts it behind its own. */
	pictureOrder: readonly string[];
};

/**
 * A turn that stopped, failed or was taken back from the queue puts its words
 * back, and what the composer holds meanwhile is the person's own: a restore
 * never replaces it, it joins it.
 *
 * - The words: the held ones, a blank line, then the restored ones (`joinDraftText`).
 * - Files and linked sources: the held ones stay, the restored ones join, none twice.
 * - Card pictures: the held ones stay, the restored ones join.
 * - Marks: the held ones stay. The restored turn's come in only if none are held, and
 *   then the picture its send added by itself comes back as their chip; when they are
 *   let go that picture comes back as a plain picture instead.
 * - The skill and the Atlas mode: the held draft's while it holds words, the restored
 *   turn's when it does not (as a restore into an empty composer always did).
 */
export function joinRestoredPayload(
	held: HeldComposer,
	payload: SendPayload,
	draft: { conversationId: string; updatedAt: number },
): RestoredComposer {
	const heldDraft = held.draft;
	const wordsHeld = (heldDraft?.draftText.trim().length ?? 0) > 0;
	const marksComeIn = held.marks === null;
	const pictures = composerPicturesFromSend(
		payload.pictures,
		marksComeIn && payload.markedPicture?.addedRef
			? (payload.imageMarks?.imageFileId ?? null)
			: null,
	).reduce(addComposerPicture, held.pictures);

	const heldAttachments = heldDraft?.selectedAttachments ?? [];
	const restoredAttachments = payload.pendingAttachments ?? [];
	const heldSources = heldDraft?.selectedLinkedSources ?? [];
	const restoredSources = (payload.linkedSources ?? []).filter(
		(source) =>
			!heldSources.some((heldSource) =>
				linkedContextSourcesOverlap(heldSource, source),
			),
	);
	const keepsHeldMode = wordsHeld && heldDraft !== null;

	return {
		draft: createConversationDraftRecord({
			conversationId: draft.conversationId,
			draftText: joinDraftText(heldDraft?.draftText ?? "", payload.message),
			selectedAttachmentIds: [
				...new Set([
					...(heldDraft?.selectedAttachmentIds ?? []),
					...payload.attachmentIds,
				]),
			],
			selectedAttachments: [
				...heldAttachments,
				...restoredAttachments.filter(
					(attachment) =>
						!heldAttachments.some(
							(heldAttachment) =>
								heldAttachment.artifact.id === attachment.artifact.id,
						),
				),
			],
			selectedLinkedSources: [...heldSources, ...restoredSources],
			pendingSkill: keepsHeldMode
				? heldDraft.pendingSkill
				: (payload.pendingSkill ?? null),
			atlasMode: keepsHeldMode
				? heldDraft.atlasMode === true
				: payload.atlasMode === true,
			atlasProfile: keepsHeldMode
				? (heldDraft.atlasProfile ?? null)
				: (payload.atlasProfile ?? null),
			clientAtlasTurnId: keepsHeldMode
				? (heldDraft.clientAtlasTurnId ?? null)
				: (payload.clientAtlasTurnId ?? null),
			updatedAt: draft.updatedAt,
		}),
		pictures,
		pictureOrder: pictureOrderFromSend(payload.pictures),
		marks: held.marks ?? composerMarksFromSend(payload),
	};
}

/**
 * The pictures an edit's resend carries. An edit deletes the message and sends it
 * again, so what it carried has to go with it. They come from the message's
 * record, read as a regenerate reads it (`recordedPictureRequest`): its card
 * pictures under the numbers they had, and its marks rebuilt from the recorded
 * boxes, kept while their picture goes along (`marksRideWith`: a regenerate also
 * keeps marks on the picture open at that moment, which the page cannot tell).
 * Its photos ride as attachments and the open picture is the one open when the
 * resend goes, as in every send. `pictures` is what the new bubble draws from its
 * first paint; there is no `markedPicture` because the record does not say which
 * item the marks were drawn on.
 */
export function editResendPictures(
	recorded: UserPicturesMetadata | undefined,
	attachmentIds: readonly string[],
): Pick<SendPayload, "pictureRefs" | "pictures" | "imageMarks"> {
	if (!recorded) return {};
	const { pictureRefs, imageMarks } = recordedPictureRequest(recorded);
	const marks =
		imageMarks &&
		marksRideWith(imageMarks, {
			imageFileIds: pictureRefs.map((ref) => ref.imageFileId),
			attachmentIds,
		})
			? { ...imageMarks, marks: imageMarks.marks.map((box) => ({ ...box })) }
			: null;
	const uploads = (recorded.uploads ?? [])
		.filter((upload) => attachmentIds.includes(upload.artifactId))
		.map((upload) => ({ ...upload }));
	return {
		...(pictureRefs.length > 0 ? { pictureRefs } : {}),
		...(recorded.refs.length > 0 || uploads.length > 0
			? {
					pictures: {
						refs: recorded.refs.map(({ imageFileId, number, name }) => ({
							imageFileId,
							number,
							name,
						})),
						...(uploads.length > 0 ? { uploads } : {}),
						open: null,
						marks: null,
					},
				}
			: {}),
		...(marks ? { imageMarks: marks } : {}),
	};
}

export function cloneSendPayload(payload: SendPayload): SendPayload {
	return {
		message: payload.message,
		attachmentIds: [...(payload.attachmentIds ?? [])],
		attachments: [...(payload.attachments ?? [])],
		pendingAttachments: (payload.pendingAttachments ?? []).map(
			(attachment) => ({
				...attachment,
			}),
		),
		linkedSources: (payload.linkedSources ?? []).map((source) => ({
			...source,
			familyArtifactIds: [...source.familyArtifactIds],
		})),
		pendingSkill: payload.pendingSkill
			? {
					id: payload.pendingSkill.id,
					ownership: payload.pendingSkill.ownership,
					skillKind: payload.pendingSkill.skillKind,
					displayName: payload.pendingSkill.displayName,
					baseSkillId: payload.pendingSkill.baseSkillId ?? null,
					baseSkillDisplayName:
						payload.pendingSkill.baseSkillDisplayName ?? null,
					unavailable: payload.pendingSkill.unavailable === true,
				}
			: null,
		pictureRefs: payload.pictureRefs?.map((ref) => ({ ...ref })),
		imageMarks: payload.imageMarks
			? {
					...payload.imageMarks,
					marks: payload.imageMarks.marks.map((mark) => ({ ...mark })),
				}
			: payload.imageMarks,
		markedPicture: payload.markedPicture
			? { ...payload.markedPicture }
			: undefined,
		pictures: payload.pictures
			? {
					...payload.pictures,
					refs: payload.pictures.refs.map((ref) => ({ ...ref })),
					...(payload.pictures.uploads
						? {
								uploads: payload.pictures.uploads.map((upload) => ({
									...upload,
								})),
							}
						: {}),
				}
			: undefined,
		conversationId: payload.conversationId ?? null,
		modelId: payload.modelId,
		reasoningDepth: payload.reasoningDepth,
		forceWebSearch: payload.forceWebSearch === true,
		enabledConnectionCapabilities: payload.enabledConnectionCapabilities
			? [...payload.enabledConnectionCapabilities]
			: undefined,
	};
}

export function isPendingSkillUnavailableError(error: unknown): boolean {
	const maybeError = error as { code?: unknown; message?: unknown } | null;
	return (
		maybeError?.code === "pending_skill_unavailable" ||
		maybeError?.code === "skill_unavailable"
	);
}

export function markPendingSkillUnavailable(payload: SendPayload): SendPayload {
	const cloned = cloneSendPayload(payload);
	if (!cloned.pendingSkill) return cloned;
	return {
		...cloned,
		pendingSkill: {
			...cloned.pendingSkill,
			unavailable: true,
		},
	};
}

/**
 * T8 live: the most recent Document-relevant `create_artifact`/
 * `edit_artifact` tool-call segment across the WHOLE message list, mapped
 * through `alfy-activity.ts`'s pure boundary — the page's own view of "what
 * is Alfy doing to a document right now" that `DocumentWorkspace`'s
 * `alfyActivity` prop carries down to the open body. The open Document
 * itself filters by artifactId, so a call for a document the panel does not
 * currently show is simply ignored downstream; this scan does not need to
 * know which document (if any) is open.
 *
 * An `edit_artifact` of a BOARD is the same activity (Slice 3 T6): a board's
 * call is recognised first (`buildCanvasAlfyActivity`: the ops on its input, or
 * the kind its metadata names), everything else is the Document's reading. The
 * name is the Document's for history's sake; the value is "the latest artifact
 * edit the open body may want to show".
 */
export function findLiveDocumentAlfyActivity(
	messages: ChatMessage[],
): DocumentAlfyActivity | null {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const segments = messages[i]?.thinkingSegments ?? [];
		for (let j = segments.length - 1; j >= 0; j -= 1) {
			const segment = segments[j];
			if (
				segment.type !== "tool_call" ||
				(segment.name !== "create_artifact" && segment.name !== "edit_artifact")
			) {
				continue;
			}
			// An App's rebuild first (F2, ruling 77): its call is told by its
			// `instruction`, and the Document reading would take the running call for a
			// Document's and drop the settled one.
			const activity =
				buildAppRebuildActivity(segment) ??
				buildCanvasAlfyActivity(segment) ??
				buildDocumentAlfyActivity(segment);
			if (activity) return activity;
		}
		// F6 (ruling 77): a turn that is still running and has read a Document but has
		// not (as far as the browser can hear) begun to change it: the model is writing
		// its patch. Only while the message streams, so a stopped, failed or finished
		// turn hands nothing on and the panel's "Alfy is at work" never outlives it.
		if (messages[i]?.isStreaming) {
			for (let j = segments.length - 1; j >= 0; j -= 1) {
				const segment = segments[j];
				if (segment.type !== "tool_call") continue;
				const reading = buildDocumentReadActivity(segment);
				if (reading) return reading;
			}
		}
	}
	return null;
}

/**
 * RV-1B: `findLiveDocumentAlfyActivity` deliberately scans the WHOLE message
 * list with no regard for how long ago a call settled ("picks the MOST
 * RECENT Document call across the whole message list", this file's own
 * test) — necessary so a call that finishes while this tab is backgrounded
 * is still found. But that same breadth means a fresh page load (or the
 * first moment a conversation's history is observed this session) finds
 * whatever Document call happened last, even if it settled in a PREVIOUS
 * session and the user already Kept/Undid it there — replaying its
 * Keep/Undo marks and refusal notice as if it just happened, on text the
 * user may have changed further since.
 *
 * `suppressKey` names the one activity key (if any) that must never be
 * reported live: the key `findLiveDocumentAlfyActivity` already returned the
 * FIRST time this conversation's message list was observed this session,
 * before any live update could have produced a NEWER key. A live call that
 * settles WHILE this page is open always has a different key (a fresh
 * `callId`) and is never suppressed — only the one snapshot-time key is.
 */
export function liveDocumentAlfyActivityExcluding(
	messages: ChatMessage[],
	suppressKey: string | null,
): DocumentAlfyActivity | null {
	const activity = findLiveDocumentAlfyActivity(messages);
	if (activity && suppressKey !== null && activity.key === suppressKey) {
		return null;
	}
	return activity;
}

/**
 * The composer's placeholder while an item is open (redesign §9.2): an App and
 * an Image are asked to be CHANGED ("Ask Alfy to change {title}…"), every
 * other kind is asked ABOUT.
 */
export function composerPlaceholderKey(
	kind: string | null | undefined,
): I18nKey {
	return kind === "app" || kind === "image"
		? "artifacts.chat.composerPlaceholderApp"
		: "artifacts.chat.composerPlaceholder";
}
