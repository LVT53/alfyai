<script lang="ts">
import { prefersReducedMotion } from "$lib/utils/motion";
import { loadLinkedMessage } from "$lib/client/linked-message-navigation";
import { applyNormalChatOutputView } from "$lib/client/normal-chat-output-view";
import { get, writable } from "svelte/store";
import { onMount, onDestroy, tick, untrack } from "svelte";
import { createMessageUsageRefresher } from "$lib/client/message-usage";
import { confirmAction } from "$lib/client/confirm-dialog";
import { t } from "$lib/i18n";
import { showToast } from "$lib/stores/toast";
import {
	anotherImageTake,
	awaitImageTakeSettled,
	imageFileUrl,
	retryImageTake,
	sendVideoCardAction,
	stopImageTake,
	useImageTake,
} from "$lib/client/api/images";
import { startAuthenticatedDownload } from "$lib/client/downloads";
import type {
	ImageCardAction,
	ImageCardActionResult,
} from "$lib/components/artifacts/image/image-card-view";
import type {
	VideoCardAction,
	VideoCardActionResult,
} from "$lib/components/artifacts/video/video-card-view";
import type { ImageCardView } from "$lib/server/services/images/read-model";
import type { VideoCardView } from "$lib/server/services/images/video/read-model";
import {
	type ComposerMarks,
	type ComposerPictureRef,
	marksAfterDrawing,
	marksAfterUndo,
	marksRequest,
} from "$lib/components/chat/composer-pictures";
import { page, updated } from "$app/state";
import { goto, invalidate, pushState, replaceState } from "$app/navigation";
import { browser } from "$app/environment";
import {
	cleanupPreparedConversation,
	consumePendingConversationMessage,
	readComposerMarks,
	storeComposerMarks,
	createConversationDraftRecord,
	createDraftPersistence,
	getConversationModelSelection,
	getConversationPersonalitySelection,
	hasMeaningfulDraft,
	hasPendingConversationMessage,
	pendingDraftSave,
	setConversationModelSelection,
	setConversationPersonalitySelection,
} from "$lib/client/conversation-session";
import {
	deleteConversation,
	carryOverChat,
	persistConversationDraft,
	deleteConversationMessages,
	fetchConversationDetail,
	fetchConversationImageCards,
	fetchMessageEvidence,
	fetchOlderConversationMessages,
	generateConversationTitle,
	createConversationFork,
	keepMessageAsDocument,
	runConversationContextCompression,
	setConversationMemoryIncognito,
} from "$lib/client/api/conversations";
import {
	cancelAtlasJob as cancelAtlasJobRequest,
	submitAtlasTurn,
} from "$lib/client/api/atlas";
import { checkChatTurn } from "$lib/client/api/chat-turn";
import { fetchServerHealth } from "$lib/client/api/health";
import { judgeServerUpdate } from "$lib/client/server-update-watch";
import {
	cancelFileProductionJob as cancelFileProductionJobRequest,
	chatFileStillExists,
	dismissFileProductionJob as dismissFileProductionJobRequest,
	regenerateFileProductionJob as regenerateFileProductionJobRequest,
	retryFileProductionJob as retryFileProductionJobRequest,
} from "$lib/client/api/file-production";
import {
	dismissSkillDraft as dismissSkillDraftRequest,
	saveSkillDraft as saveSkillDraftRequest,
} from "$lib/client/api/skills";
import { updateInstructionSuggestionStatus } from "$lib/client/api/conversations";
import {
	deleteArtifact as deleteArtifactRequest,
	fetchArtifact,
	regenerateDeletedArtifact,
	subscribeArtifactChanges,
	toggleDocumentTask,
} from "$lib/client/api/artifacts";
import {
	dropDeletedArtifacts,
	forgetObservedArtifact,
	type LatestMoment,
	markArtifactDeleted,
	NO_OBSERVED_ARTIFACT_MOMENTS,
	type ObservedArtifactMoments,
	observeArtifactMoment,
	withCurrentItemMoment,
	withCurrentSummaryMoment,
} from "$lib/client/artifact-versions";
import { ApiError } from "$lib/client/api/http";
import {
	recordDocumentWorkspaceOpen,
	uploadKnowledgeAttachment,
	uploadRefusalFromError,
} from "$lib/client/api/knowledge";
import { extractionFromUploadResponse } from "$lib/client/extraction-poll";
import type { OpenInstructionDialog } from "$lib/client/instruction-command";
import {
	artifactVersionMessagesFromMessages,
	createdArtifactOf,
	markRegenerable,
	regenerableArtifactIdsFromMessages,
} from "$lib/shared/artifacts/artifact-calls";
import type {
	ImageMarksRequest,
	UserPicturesMetadata,
} from "$lib/shared/artifacts/image-body";
import { isAttachmentReadinessReason } from "$lib/shared/attachment-readiness";
import {
	conversationDisplayTitle,
	DEFAULT_CONVERSATION_TITLE,
} from "$lib/shared/conversation-title";
import type { InstructionSuggestion } from "$lib/shared/instructions";
import { fetchPublicPersonalityProfiles } from "$lib/client/api/admin";
import {
	ackCloudConnector,
	checkCloudWarning,
	setLocalDistill,
} from "$lib/client/api/connections";
import { fetchConversationQuestions } from "$lib/client/api/ask-questions";
import {
	cancelWrite as cancelWriteRequest,
	confirmWrite as confirmWriteRequest,
	fetchConversationPendingWrites,
} from "$lib/client/api/connection-writes";
import { chatWouldBeSqueezed } from "$lib/client/workspace-dock";
import {
	createPanelHistory,
	type PanelLayer,
	panelPageState,
} from "$lib/client/panel-history";
import {
	currentConversationId,
	setSidebarFoldNeeded,
	sidebarWidth,
} from "$lib/stores/ui";
import { viewportStore } from "$lib/utils/viewport.svelte";
import { projects } from "$lib/stores/projects";
import {
	reportServerUpdateSign,
	setTurnWaitingForUpdate,
} from "$lib/stores/server-update";
import {
	selectedModel,
	selectedReasoningDepth,
	setSelectedModel,
	setSelectedReasoningDepth,
} from "$lib/stores/settings";
import type { DeletedArtifacts } from "$lib/components/artifacts/deleted-artifacts";
import { isPendingFileProductionJobId } from "$lib/components/chat/file-production-helpers";
import {
	MESSAGE_JUMP_GAP_PX,
	jumpOffset,
	remainingJumpOffset,
} from "$lib/components/chat/message-jump-offset";
import CloudConnectorWarningModal from "$lib/components/chat/CloudConnectorWarningModal.svelte";
import { isProviderModelId } from "$lib/model-types";
import type { ModelId } from "$lib/model-types";
import type { MessageUserIntent } from "$lib/message-user-intent";
import type {
	AtlasAction,
	AtlasAvailability,
	AtlasJobCard,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { ArtifactCardSummary } from "$lib/server/services/artifacts/types";
import type { ChatGeneratedFile } from "$lib/server/services/file-production/types";
import type { WriteAnswerState } from "$lib/components/chat/write-card-view";
import type { PendingWrite } from "$lib/server/services/connections/pending-write-dto";
import type { AskAnswer, AskQuestionDto } from "$lib/shared/ask-user";
import type { ContextCompressionMarker } from "$lib/server/services/context-compression";
import type { ConversationForkOrigin } from "$lib/server/services/conversation-forks";
import type { ConversationDraft } from "$lib/server/services/conversations";
import type { FileProductionJob } from "$lib/server/services/file-production/types";
import type { ConversationContextStatus } from "$lib/server/services/knowledge/context-types";
import type {
	ArtifactSummary,
	DocumentWorkspaceItem,
} from "$lib/server/services/knowledge/types";
import type {
	ChatMessage,
	NormalChatRuntimePhase,
} from "$lib/server/services/messages-types";
import type { TaskState } from "$lib/server/services/task-state/types";
import type { I18nKey } from "$lib/i18n";
import type { PageProps } from "./$types";
import {
	type AskRuntimeEvent,
	createBrowserNormalChatClientTurnRuntime,
	type NormalChatRuntimeSnapshot,
	type StopIntent,
	type StopHostResult,
} from "$lib/client/normal-chat-client-turn-runtime";
import {
	personMessageOfReply,
	replyFirstMessageId,
} from "$lib/components/chat/reply-segments";
import type { StreamTimingSnapshot } from "$lib/services/streaming";
import {
	buildChatSourceMessageHref,
	clearChatFocusMessageParam,
	getChatFocusMessageIdFromUrl,
} from "$lib/client/document-workspace-navigation";
import {
	discardPersistedWorkspaceDocumentStateOfIncognitoConversation,
	loadPersistedWorkspaceDocumentState,
	reduceWorkspaceClose,
	reduceWorkspaceDocumentsForDeletedConversation,
	reduceWorkspaceDocumentClose,
	reduceWorkspaceDocumentOpen,
	savePersistedWorkspaceDocumentState,
	WORKSPACE_CONVERSATION_DELETED_EVENT,
	type WorkspaceConversation,
} from "$lib/client/document-workspace-state";
import {
	conversations,
	removeConversationLocal,
	updateConversationMemoryIncognitoLocal,
	updateConversationTitleLocal,
	updateConversationWaitingForAnswerLocal,
	watchConversationTitle,
	upsertConversationLocal,
} from "$lib/stores/conversations";
import {
	getForkCreationErrorKey,
	hasForkedAssistantInRange,
	isForkedSourceHistoryConfirmationRequired,
	laterTurnCount,
	regenerateDropsLaterTurns,
} from "./lifecycle-guards";
import ChatComposerPanel from "./_components/ChatComposerPanel.svelte";
import DegradedCapabilitiesBanner from "$lib/components/chat/DegradedCapabilitiesBanner.svelte";
import ChatMessagePane from "./_components/ChatMessagePane.svelte";
import ErrorMessage from "$lib/components/chat/ErrorMessage.svelte";
import { chatErrorKind } from "$lib/components/chat/chat-error-kind";
import ConversationTitleText from "$lib/components/chat/ConversationTitleText.svelte";
import DocumentWorkspace from "$lib/components/document-workspace/DocumentWorkspace.svelte";
import { LayoutGrid } from "@lucide/svelte";
import InstructionCommandDialog from "$lib/components/instructions/InstructionCommandDialog.svelte";
import {
	appendAssistantPlaceholder,
	appendThinkingChunkToMessageList,
	appendTokenChunkToMessageList,
	applyResponseActivityEntryToMessageList,
	applyToolCallUpdateToMessageList,
	attachUnassignedFileProductionJobsToAssistant,
	addComposerPicture,
	attachUnassignedPendingWritesToAssistant,
	awaitOpenStepSave,
	withinOrNull,
	buildPendingFileProductionJobPlaceholder,
	arrivalDraftOf,
	joinRestoredPayload,
	type HeldComposer,
	marksOutdated,
	composerPlaceholderKey,
	dropPendingFileProductionJobs,
	editResendPictures,
	failPendingFileProductionJobPlaceholder,
	finalizeStreamingMessageList,
	findLiveDocumentAlfyActivity,
	getWorkspacePresentationAfterDocumentOpen,
	FILE_LIST_RETRY_DELAYS_MS,
	filesWaitingForTheList,
	hasActiveAtlasJobs,
	liveDocumentAlfyActivityExcluding,
	countLaterReplies,
	hasActiveFileProductionJobs,
	isQuestionOpen,
	landedAssistantRow,
	mergeFileProductionJob,
	removeMessageById,
	patchInstructionSuggestionInMessageList,
	patchSkillDraftInMessageList,
	toFriendlySendError,
	updateMessageById,
	waitingQuestionsWithoutRow,
	withQuestionAnswering,
	withQuestionStamped,
	isPendingSkillUnavailableError,
	isConversationReadOnly,
	isOsFileDropEvent,
	markPendingSkillUnavailable,
	shouldHydrateArtifactsOnToolCall,
	shouldHydrateFileProductionJobsOnToolCall,
	shouldPollTakeCards,
	takeCardsPollIntervalMs,
	takesWaitingForTheList,
	type DraftChangePayload,
	type MessageEditPayload,
	type MessageRegeneratePayload,
	type SendPayload,
} from "./_helpers";

type ChatPageDataWithAtlas = PageProps["data"] & {
	atlasJobs?: AtlasJobCard[];
	atlasAvailability?: AtlasAvailability | null;
};
type ChatPageProps = Omit<PageProps, "data"> & {
	data: ChatPageDataWithAtlas;
	params?: { conversationId: string };
};
let { data }: ChatPageProps = $props();
const getData = () => data;
type ChatAvailableModel = {
	id: string;
	iconUrl?: string | null;
	guideNoCost?: boolean;
};
type AvailableModelsValue =
	| ChatAvailableModel[]
	| Promise<ChatAvailableModel[]>
	| null
	| undefined;
type ChatPageDataWithAvailableModels = Omit<
	ChatPageDataWithAtlas,
	"availableModels"
> & {
	availableModels?: AvailableModelsValue;
};

function getAvailableModelsValue(
	source: ChatPageDataWithAtlas,
): AvailableModelsValue {
	return (source as ChatPageDataWithAvailableModels).availableModels;
}

function getAtlasAvailabilityValue(
	source: ChatPageDataWithAtlas,
): AtlasAvailability {
	return (
		source.atlasAvailability ?? {
			enabled: false,
			configured: false,
			reason: $t("composerTools.atlasUnavailableReason"),
		}
	);
}

const initialMessages = getData().messages ?? [];
const initialHasPersistedMessages = initialMessages.length > 0;
// The chat opens on a bounded window of its history. The page's own state says
// whether more waits above it, from here on (a page of older messages may end
// at the start of the conversation, and then the thread's control goes away).
const initialHasMoreMessages = getData().hasMoreMessages ?? false;
const initialContextStatus = getData().contextStatus ?? null;
const initialTotalCostUsdMicros = getData().totalCostUsdMicros ?? null;
const initialTotalTokens = getData().totalTokens ?? null;
const initialAttachedArtifacts = getData().attachedArtifacts ?? [];
const initialTaskState = getData().taskState ?? null;
// What a chat is opened with: the saved draft, or newer words this tab still holds
// for it (`arrivalDraftOf`). The composer takes its first draft from here, and only an
// empty composer takes another later. A chat opened to send the landing page's first
// message takes no saved draft (`opensWithLandingMessage`).
const initialConversationDraft = arrivalDraftOf(
	getData().conversation.id,
	opensWithLandingMessage(getData().conversation.id)
		? null
		: (getData().draft ?? null),
	pendingDraftSave(getData().conversation.id),
);
const initialForkOrigin = getData().forkOrigin ?? null;
const initialBootstrapMode = getData().bootstrap ?? false;
const initialGeneratedFiles = getData().generatedFiles ?? [];
const initialFileProductionJobs = getData().fileProductionJobs ?? [];
const initialArtifacts = getData().artifacts ?? [];
const initialDeletedArtifactIds = getData().deletedArtifactIds ?? [];
const initialUnreachableArtifactIds = getData().unreachableArtifactIds ?? [];
const initialAtlasJobs = getData().atlasJobs ?? [];
const initialImageCards = getData().imageCards ?? [];
const initialVideoCards = getData().videoCards ?? [];
const initialPendingWrites = getData().pendingWrites ?? [];
const initialQuestions = getData().questions ?? [];
const initialContextCompressionSnapshots =
	getData().contextCompressionSnapshots ?? [];
const initialSidecarPending = getData().sidecarPending ?? false;
const initialConversationId = getData().conversation.id;
const initialConversationStatus = getData().conversation.status ?? "open";
const initialUserPersonality = getData().userPersonality ?? null;
const initialUserModel = (getData().userModel ?? "model1") as ModelId;
let availableModelsForIcons = $state<ChatAvailableModel[]>([]);
let availableModelsSequence = 0;

$effect(() => {
	const sequence = ++availableModelsSequence;
	const nextAvailableModels = getAvailableModelsValue(data);
	if (Array.isArray(nextAvailableModels)) {
		availableModelsForIcons = nextAvailableModels;
		return;
	}

	Promise.resolve(nextAvailableModels ?? [])
		.then((models) => {
			if (sequence === availableModelsSequence && Array.isArray(models)) {
				availableModelsForIcons = models;
			}
		})
		.catch((error) => {
			console.warn("Failed to resolve chat model metadata:", error);
		});
});

const modelIcons = $derived.by(() => {
	const currentAvailableModels = getAvailableModelsValue(data);
	const models = Array.isArray(currentAvailableModels)
		? currentAvailableModels
		: availableModelsForIcons;
	return Object.fromEntries(
		models.map((model) => [model.id, model.iconUrl ?? null]),
	) as Record<string, string | null>;
});
const atlasAvailability = $derived(getAtlasAvailabilityValue(data));
const skillDraftLocalizedApiErrorKeys: Record<string, I18nKey> = {
	"composerCommandRegistry.disabled": "composerCommandRegistry.disabled",
	"skillDrafts.notFound": "skillDrafts.notFound",
	"skillDrafts.inheritedCopyBlocked": "skillDrafts.inheritedCopyBlocked",
	"skills.notFound": "skills.notFound",
};

let titleSyncedConversationId: string | null = null;

let confirmedIncognitoChoice = $state<{ id: string; armed: boolean } | null>(
	null,
);
const conversationIncognito = $derived(
	confirmedIncognitoChoice?.id === data.conversation.id
		? confirmedIncognitoChoice.armed
		: Boolean(data.conversation.memoryIncognito),
);

$effect(() => {
	// Incognito, one-way — pass the freshly-loaded server truth directly
	// rather than relying on the local map alone: the landing page's
	// creation flow hard-navigates here (a full page load), which wipes
	// that map, so on this row's first paint after arming incognito it
	// would otherwise be empty. See upsertConversationLocal's own comment.
	upsertConversationLocal(
		data.conversation.id,
		data.conversation.title,
		data.conversation.updatedAt,
		data.conversation.projectId ?? null,
		conversationIncognito ?? false,
	);
	// Arriving on a conversation, its freshly-loaded detail is the newest
	// word on its title, so it replaces whatever the sidebar snapshot held.
	// Only on arrival: a later reload of the same conversation (a
	// visibility-restore invalidate) could have left before a generated
	// title was saved, and must not put "New Conversation" back.
	if (titleSyncedConversationId !== data.conversation.id) {
		titleSyncedConversationId = data.conversation.id;
		updateConversationTitleLocal(data.conversation.id, data.conversation.title);
	}
});

// The conversations store is the one live source for a conversation's title:
// a generated title and a sidebar rename both land there, and the sidebar,
// the phone header (+layout.svelte) and this page's title bar and <title>
// all read it. The page's own data only covers the moment before the row
// exists.
let effectiveConversationTitle = $derived(
	$conversations.find((item) => item.id === data.conversation.id)?.title ??
		data.conversation?.title ??
		"",
);
// The same title as a reader sees it: until something names the conversation
// it is "Új beszélgetés" in a Hungarian UI, not the stored English default (F5).
let displayConversationTitle = $derived(
	conversationDisplayTitle(
		effectiveConversationTitle,
		$t("chat.untitledConversation"),
	),
);

// Project breadcrumb for the desktop title bar (see the chat-title-bar
// markup below) — looked up from the shared projects store rather than
// fetched here, since the sidebar already keeps it populated.
let activeProjectId = $derived(data.conversation?.projectId ?? null);
let activeProjectName = $derived(
	activeProjectId
		? ($projects.find((project) => project.id === activeProjectId)?.name ??
				null)
		: null,
);

// Handed up by the `/instruction` dialog host on mount; null until then, and
// the command tray cannot be opened before hydration either.
let openInstructionDialog: OpenInstructionDialog | null = $state(null);

const messages = writable<ChatMessage[]>(initialMessages);
const draftPersistence = createDraftPersistence();
let sendError = $state<string | null>(null);
let offlineMessage = $state<string | null>(null);
let canKeepPartialReply = $state(false);
let canEditFailedMessage = $state(false);
let isSending = $state(false);
let isEditResendPending = $state(false);
// A sent message being edited in the composer (the pencil on its bubble). The
// composer shows `text` and the bubble dims. Null when nothing is being edited.
let editingMessage = $state<{ id: string; text: string } | null>(null);
// What the composer is told. The count comes from the list as it stands, so the
// red line stays true if the list changes under an open edit.
let composerEditing = $derived(
	editingMessage
		? {
				text: editingMessage.text,
				laterReplies: countLaterReplies($messages, editingMessage.id),
			}
		: null,
);
let normalChatRuntimeActive = $state(false);
let normalChatRuntimePhase = $state<NormalChatRuntimePhase>("idle");
// R1 (ADR-0060) — canRetry crosses the seam now: the runtime already
// decides whether a Retry affordance is meaningful (it silently refused
// retry() before this existed), and the page must not offer one it knows
// will be refused.
let normalChatRuntimeCanRetry = $state(false);
let normalChatRuntimeCanStop = $state(false);
let queuedTurn = $state<SendPayload | null>(null);
// Pictures waiting in the composer (plan 2b T5): a card's, a strip frame's or a
// History version's Attach puts one here; the composer numbers them with the
// uploaded photos and the send carries them. Cleared by a send, a queue and a
// switch to another chat; not kept in the draft.
let composerPictures = $state.raw<readonly ComposerPictureRef[]>([]);
// The order a restored turn's pictures were numbered in (travels with the draft
// it restores). Let go with the pictures (a send, a queue, another chat), so a
// later draft apply never brings back a stale order.
let composerPictureOrder = $state.raw<readonly string[]>([]);
// The draft version the composer takes though it holds something: a restore joins
// its words behind the ones typed since (`restorePayloadToDraft`). It names one
// draft and is let go with the chat.
let composerDraftTakeoverVersion = $state(0);
// Rises when another chat replaces this one on the same page, which reuses its
// composer: whatever the composer holds was typed in the chat that was left, so
// it empties and shows the new chat's own draft (MessageInput's `resetRequest`).
let composerResetRequest = $state(0);
// The marks drawn on the open picture (plan 2b T6): one composer chip, and the
// boxes in the panel. Held with the version of their item they were drawn on,
// and let go when they would be left from an older picture (another item
// opens, a newer version lands: Review Focus 4), on the chip's x, on a send or
// queue, and on a switch to another chat.
let heldMarks = $state.raw<ComposerMarks | null>(null);
/** The chat `heldMarks` belongs to: set with them, so a chat switch never files one chat's boxes under the next. */
let heldMarksConversationId = $state<string | null>(null);
$effect(() => {
	if (heldMarksConversationId) {
		storeComposerMarks(heldMarksConversationId, heldMarks);
	}
});
let composerFocusRequest = $state(0);
let composerTypingRequest = $state(0);
let titleGenerationTriggered = false;
let prevConversationId: string | null = null;

// Issue 7.4 fix pass — single chokepoint for the cloud-connector privacy
// warning. Previously this check/modal lived inside MessageInput.svelte's
// local send() path, so any caller that reached normalChatRuntime.send()
// (or the runtime's separate retry() path) WITHOUT going through that one
// component's send() — regenerate, edit-then-resend, retry, and (found while
// doing this pass) the Atlas lifecycle-action send — could dispatch a
// message to a cloud model with active connector capabilities without ever
// showing the warning. The check + modal now live here, at the page, and
// EVERY fresh-send-to-model path (handleSend/handleRegenerate/handleEdit/
// handleRetry/handleAtlasLifecycleAction, plus the composer's own send and
// its queued-after-upload send via the `beforeSend` prop MessageInput now
// awaits) funnels through `ensureCloudWarningAcked()` before it may proceed.
// `composerActiveCapabilities` is bound two-way from MessageInput (which
// still owns loading/toggling the per-conversation capability set — that's
// composer UI state, not part of the gate) so every gated path checks the
// SAME "does the user currently have connector capabilities active" signal
// the composer itself would use.
let composerActiveCapabilities = $state<Set<string>>(new Set());
let cloudWarningOpen = $state(false);
let cloudWarningChecking = $state(false);
let cloudWarningAcked = $state(false);
let cloudWarningResolve: ((proceed: boolean) => void) | null = null;
// Issue 7.4 race-fix follow-up — MessageInput hands this up once on mount
// (see its `onCapabilitiesReady` prop). Calling it returns the SAME
// in-flight-or-settled promise as its own on-mount `fetchActiveCapabilities()`
// call, so `ensureCloudWarningAcked` can await the real capability set
// instead of racing it. Left null if the composer hasn't mounted yet (should
// never happen in practice — ChatComposerPanel is always rendered on this
// page — but `ensureCloudWarningAcked` degrades gracefully if so, by simply
// reading whatever `composerActiveCapabilities` currently holds).
let ensureComposerCapabilitiesLoaded: (() => Promise<void>) | null = null;
// Handed up with it: the function the composer's own send uses for the connections it
// carries. The turn an answer starts carries them by the same rule (see the adapter
// `getEnabledConnectionCapabilities`), and `handleAnswerQuestion` waits for the load first.
let composerEnabledCapabilities: (() => string[] | undefined) | null = null;
function handleCapabilitiesReady(
	ensureLoaded: () => Promise<void>,
	enabledForSend: () => string[] | undefined,
) {
	ensureComposerCapabilitiesLoaded = ensureLoaded;
	composerEnabledCapabilities = enabledForSend;
}

function shouldCheckCloudWarning(): boolean {
	return (
		!cloudWarningAcked &&
		composerActiveCapabilities.size > 0 &&
		isProviderModelId($selectedModel)
	);
}

// Returns true once it's safe to dispatch (no warning needed, or the user
// acknowledged/enabled local mode), false if a warning is already in
// progress for a different caller (reentrancy — treat as a no-op, matching
// the pre-existing double-Enter-must-be-a-no-op guarantee) or the user
// cancelled.
async function ensureCloudWarningAcked(): Promise<boolean> {
	if (cloudWarningChecking || cloudWarningOpen) return false;
	if (cloudWarningAcked) return true;

	// Cheap, synchronous pre-check: an on-box/local model never needs the
	// warning regardless of connector capabilities, so we can return
	// immediately without ever touching the (possibly still-loading)
	// capability fetch below. Keeps the overwhelmingly common local-model
	// send path latency-free.
	if (!isProviderModelId($selectedModel)) return true;

	// `composerActiveCapabilities` is populated asynchronously by
	// MessageInput's on-mount `fetchActiveCapabilities()` call. If that
	// fetch hasn't resolved yet, the set is still its empty initial value —
	// reading it right now would silently conclude "no connectors, no
	// warning" purely because the fetch hasn't finished, not because the
	// user actually has no active connectors. This is exactly the race that
	// let `maybeSendPendingInitialMessage` (a brand-new conversation's very
	// first message, sent moments after mount) under-warn. Await the SAME
	// promise MessageInput itself is awaiting before deciding: if it's
	// already resolved this costs a single microtask (no perceptible
	// delay); if it's still in flight, wait for the real answer instead of
	// guessing "empty".
	if (ensureComposerCapabilitiesLoaded) {
		await ensureComposerCapabilitiesLoaded();
	}

	if (!shouldCheckCloudWarning()) return true;

	cloudWarningChecking = true;
	let shouldWarn = false;
	try {
		const result = await checkCloudWarning($selectedModel, [
			...composerActiveCapabilities,
		]);
		shouldWarn = result.shouldWarn;
	} catch {
		// Fail open: this is a UI nudge, not a data boundary (the actual
		// on-device-vs-cloud handling is enforced server-side). Don't block
		// sending a message over a network hiccup on the warning check itself.
		shouldWarn = false;
	} finally {
		cloudWarningChecking = false;
	}

	if (!shouldWarn) return true;

	cloudWarningOpen = true;
	return new Promise<boolean>((resolve) => {
		cloudWarningResolve = resolve;
	});
}

async function handleCloudWarningContinue() {
	try {
		await ackCloudConnector();
	} catch {
		// Non-fatal: the ack didn't persist, so the warning may simply
		// reappear on a future send — not a reason to block this one.
	}
	cloudWarningAcked = true;
	cloudWarningOpen = false;
	const resolve = cloudWarningResolve;
	cloudWarningResolve = null;
	resolve?.(true);
}

async function handleCloudWarningEnableLocalMode() {
	try {
		await setLocalDistill(true);
	} catch {
		// Non-fatal: local mode can be turned on later from Settings.
	}
	cloudWarningOpen = false;
	const resolve = cloudWarningResolve;
	cloudWarningResolve = null;
	resolve?.(true);
}

function handleCloudWarningCancel() {
	// Aborts the pending send; whatever state the caller preserved (composer
	// text/attachments for a fresh send, the not-yet-mutated message list for
	// regenerate/edit) is untouched, since every gated caller awaits this
	// resolution before doing anything destructive.
	cloudWarningOpen = false;
	const resolve = cloudWarningResolve;
	cloudWarningResolve = null;
	resolve?.(false);
}

// A turn can make Alfy change the artifact that is open beside the chat, and a step
// of the reader's that has not been saved yet (typed a moment ago, still inside the
// body's own save delay) would be written over, or refused as stale, when Alfy's
// change lands (RV-3 I2). So the open body's pending step is saved before any fresh
// turn starts. The body hands its way of doing that up through the workspace, once
// it is open (`ArtifactPanelBodyActions.flush`); a plain variable, like the
// composer's `ensureComposerCapabilitiesLoaded` above, because nothing renders from it.
let saveOpenArtifactStep: (() => Promise<void>) | null = null;
function handleFlushReady(flush: (() => Promise<void>) | null) {
	saveOpenArtifactStep = flush;
}

/** A save that has not answered by now is left to finish on its own: a stalled connection never holds a message back. */
const ARTIFACT_STEP_SAVE_MAX_MS = 2000;

/** The composer's load of the person's connections that has not answered by now is left: an answer then goes with none said, as a send of the composer would, and a stalled connection never holds it back. */
const CAPABILITIES_LOAD_MAX_MS = 2000;

/** What every fresh turn passes first: the open artifact's pending step is saved, then the cloud-connector warning is settled. True once the turn may go. */
function prepareTurn(): Promise<boolean> {
	// With nothing open that keeps a step back (the usual chat) this is the cloud check
	// alone, as it always was, without a tick more.
	const save = saveOpenArtifactStep;
	if (!save) return ensureCloudWarningAcked();
	return awaitOpenStepSave(save, ARTIFACT_STEP_SAVE_MAX_MS).then(
		ensureCloudWarningAcked,
	);
}
let hasPersistedMessages = $state(initialHasPersistedMessages);
// The one history control's state: whether a page of older messages waits above
// the loaded window, whether it is on its way, and whether the last try failed.
// `olderMessagesPrependVersion` rises with every prepend so the thread's scroll
// orchestrator can tell a page that grew above the reader from a new message
// below them, and puts the view back by the height the page added.
let hasMoreMessages = $state(initialHasMoreMessages);
let loadingOlderMessages = $state(false);
let olderMessagesFailed = $state(false);
let olderMessagesPrependVersion = $state(0);
let contextStatus = $state<ConversationContextStatus | null>(
	initialContextStatus,
);
let totalCostUsdMicros = $state(initialTotalCostUsdMicros);
let totalTokens = $state(initialTotalTokens);
let totalCostUsd = $derived(
	totalCostUsdMicros === null ? null : totalCostUsdMicros / 1_000_000,
);
const modelsForRoom = $derived(availableModelsForIcons);
const lastReply = $derived(
	$messages.findLast((message) => message.role === "assistant"),
);
const lastTurnCostUsd = $derived(lastReply?.costUsd ?? null);
const localReply = $derived(
	lastReply?.modelId != null &&
		modelsForRoom.some(
			(model) => model.id === lastReply.modelId && model.guideNoCost,
		),
);

async function handleCarryOver() {
	const source = data.conversation.id;
	try {
		const { conversation } = await carryOverChat(source, $selectedModel);
		if (data.conversation.id === source)
			await goto(`/chat/${conversation.id}`, { invalidateAll: true });
	} catch {
		showToast({ type: "error", message: $t("contextRoom.carryFailed") });
	}
}
let attachedArtifacts = $state<ArtifactSummary[]>(initialAttachedArtifacts);
let taskState = $state<TaskState | null>(initialTaskState);
let conversationDraft = $state<ConversationDraft | null>(
	initialConversationDraft,
);
// Counts the changes the page itself makes to `conversationDraft`. A read of the
// chat carries the draft as the server had it when the read was asked, so a read
// that was out while the draft changed (a send deleted it, the person typed or
// emptied it, a turn put words back) must not set it: that would bring back what
// the person has since let go of. Every write goes through `setConversationDraft`.
let draftEpoch = 0;
function setConversationDraft(next: ConversationDraft | null) {
	conversationDraft = next;
	draftEpoch += 1;
}

// What the composer holds, as far as the page can tell: what it last said
// (`handleDraftChange`) or was last told to show (a chat's saved draft on
// arrival, the draft a restore joined). A restore joins this, never
// `conversationDraft`: a load of the chat sets that to null, and a read can set
// it to a copy older than typing that is not saved yet, while the composer still
// holds the typing. Let go when the composer is emptied by a send or a queue.
let heldDraft: ConversationDraft | null = null;
let forkOrigin = $state<ConversationForkOrigin | null>(initialForkOrigin);
let generatedFiles = $state<ChatGeneratedFile[]>(initialGeneratedFiles);
let fileProductionJobs = $state<FileProductionJob[]>(initialFileProductionJobs);
// The chat header's count button and the panel's list state (Slice 0 Task
// S7): the conversation detail payload's own artifacts field, refreshed
// alongside generatedFiles/fileProductionJobs everywhere they are, never a
// second fetch path.
let artifacts = $state<ArtifactCardSummary[]>(initialArtifacts);
// The chat's picture cards (plan 2b T2): the detail's `imageCards`, kept from
// the load and every read of the detail; the stream carries none.
let imageCards = $state<ImageCardView[]>(initialImageCards);
// The chat's video cards (video plan, slice 3b): the detail's `videoCards`,
// kept from the load and every read of the detail, exactly as the picture
// cards are; the stream carries no card.
let videoCards = $state<VideoCardView[]>(initialVideoCards);
// Ruling 76, amendment A1 (one latest moment everywhere): the newest version
// the server has told this browser about, per artifact, with its time, author
// and kind — fed by every save, fetch, restore and History read
// (`subscribeArtifactChanges`), so the list row, the chat card and the panel
// header's history button all say what History says instead of a copy taken
// when the list was loaded or the item was opened. The number only orders and
// guards.
let observedArtifactMoments = $state.raw<ObservedArtifactMoments>(
	NO_OBSERVED_ARTIFACT_MOMENTS,
);
// Polish G2-A: what was deleted — the ids the server says this chat's cards
// point at that no longer exist, plus the ones this browser deletes (or finds
// gone) while the page is open.
let deletedArtifactIds = $state.raw<readonly string[]>(
	initialDeletedArtifactIds,
);
// The ids this chat's cards point at that still EXIST but are out of its reach
// (made in another chat — the parent of a forked incognito chat). Not deleted:
// their cards say where they were made, and nothing regenerates them.
let unreachableArtifactIds = $state.raw<readonly string[]>(
	initialUnreachableArtifactIds,
);
// Regenerate on a deleted card: which items are being made again right now,
// and which the server said cannot be (nothing stored to make them from).
let regeneratingArtifactIds = $state.raw<readonly string[]>([]);
let unavailableArtifactIds = $state.raw<readonly string[]>([]);
// The panel's list shows the item being made again as a row of its own (F29), not
// only the card's button: titled and kinded by the chat's own create call, and
// gone the moment the real row is there.
let regeneratingRows = $derived.by(() => {
	if (regeneratingArtifactIds.length === 0) return [];
	return regeneratingArtifactIds.flatMap((id) => {
		if (artifacts.some((row) => row.id === id)) return [];
		const made = createdArtifactOf($messages, id);
		return made ? [{ id, ...made }] : [];
	});
});
let deletedArtifactsForCards = $derived<DeletedArtifacts>({
	deletedIds: deletedArtifactIds,
	unreachableIds: unreachableArtifactIds,
	regeneratingIds: regeneratingArtifactIds,
	unavailableIds: unavailableArtifactIds,
	onRegenerate: handleRegenerateArtifact,
});
// Final polish D4: the server marks an item `regenerable` from the messages it
// has persisted, and a Document made by a create_artifact call of the turn that
// is still running (or has only just ended) is in none of them yet — the
// delete confirm then said "can't be undone" for something the deleted card
// offers to make again. The messages held here carry the same tool calls the
// server will read, so they mark it live. Keyed by the ids' text so a token
// streaming in, which changes `$messages` but not this, hands `liveArtifacts`
// (and everything derived from it) nothing new.
let regenerableIdsKey = $derived(
	regenerableArtifactIdsFromMessages($messages).join("|"),
);
let regenerableFromMessages = $derived(
	new Set(regenerableIdsKey ? regenerableIdsKey.split("|") : []),
);
// "From the chat" (ruling 76): which loaded message made which version of which
// item. Keyed by its text so a token streaming in, which changes `$messages` but
// not this, hands the panel nothing new (as `regenerableIdsKey` above).
let versionMessagesKey = $derived(
	JSON.stringify(
		[...artifactVersionMessagesFromMessages($messages)].map(
			([artifactId, versions]) => [artifactId, [...versions]],
		),
	),
);
let artifactVersionMessages = $derived(
	new Map(
		(
			JSON.parse(versionMessagesKey) as Array<[string, Array<[string, string]>]>
		).map(([artifactId, versions]) => [artifactId, new Map(versions)]),
	),
);
let liveArtifacts = $derived(
	markRegenerable(
		dropDeletedArtifacts(artifacts, deletedArtifactIds).map((row) =>
			withCurrentSummaryMoment(row, observedArtifactMoments),
		),
		regenerableFromMessages,
	),
);
// A file the chat shows a card for that the panel's list does not have yet: the
// server links a produced file to its reply after the turn's terminal frame, so
// the page asks again until the list agrees with the card (see
// filesWaitingForTheList, and the effect that asks, next to the jobs' own poll).
let filesWaitingForList = $derived(
	filesWaitingForTheList(
		fileProductionJobs,
		new Set([...artifacts.map((row) => row.id), ...deletedArtifactIds]),
		Date.now(),
	),
);
// The same for a picture or a clip that landed after its tool call stopped
// waiting: it made or changed its item then, and the cards' own read carries no
// list (see takesWaitingForTheList). Compared with the list as the server sent
// it, so a row whose version this browser saw rise elsewhere still asks again.
let takesWaitingForList = $derived(
	takesWaitingForTheList(
		imageCards,
		videoCards,
		new Map(artifacts.map((row) => [row.id, row.versionNumber])),
		new Set([...deletedArtifactIds, ...unreachableArtifactIds]),
		Date.now(),
	),
);
let artifactListOpen = $state(false);
/**
 * Whether the open item is in History, the panel's mode (ruling 76): what the panel
 * has told us (`onHistoryOpenChange`) and what the browser's Back and Forward ask of
 * it (`applyPanelLayer`). It is a layer of the panel's history entries like the list
 * and the item are (FX-2), so a Back leaves History before it closes the item.
 */
let artifactHistoryOpen = $state(false);
// Read by closeWorkspace() to return focus to the button that opens "what
// this chat made" when the panel closes — both refs exist because the
// desktop and compact buttons are both always in the DOM (CSS decides which
// one is visible per breakpoint); calling .focus() on the hidden one is a
// harmless no-op, so trying both always lands on whichever one is showing.
let artifactCountButtonEl = $state<HTMLButtonElement | null>(null);
let artifactCountButtonCompactEl = $state<HTMLButtonElement | null>(null);
let atlasJobs = $state<AtlasJobCard[]>(initialAtlasJobs);
let pendingWrites = $state<PendingWrite[]>(initialPendingWrites);
// "Ask me first": the questions Alfy asked in this chat. The card, and the line it folds
// into, are drawn from these rows and never from the stream, so they survive a reload
// and show on another device. `askActionState` is the page's own word on each: an answer
// is going out (`busy`) or did not go through (`failed`), as `writeActionState` is for a
// write, and while it is still at the page's gate (`atGate`: pressed, not yet handed to
// the runtime) nothing else may start a turn. Both belong to this chat alone (`resetState`).
let questions = $state<AskQuestionDto[]>(initialQuestions);
let askActionState = $state<
	Record<string, { busy?: boolean; failed?: boolean; atGate?: boolean }>
>({});
// The answer of each question whose answer is on its way: the folded line shows it the
// moment the server takes the answer up, and the runtime's event names only the question.
// Not drawn from, so not state.
const answersOnTheirWay = new Map<string, AskAnswer>();
// The questions the chat was read for because they waited on a row the page did not hold
// (`readChatForQuestionsWithoutRow`): one read each, so a chat that does not bring the row
// is not read again and again. Not drawn from, so not state.
const chatReadForQuestion = new Set<string>();
let contextCompressionMarkers = $state<ContextCompressionMarker[]>(
	initialContextCompressionSnapshots,
);
const latestRoomSummary = $derived(
	contextCompressionMarkers
		.filter((marker) => marker.status === "valid")
		.reduce<ContextCompressionMarker | null>(
			(latest, marker) =>
				!latest || marker.updatedAt >= latest.updatedAt ? marker : latest,
			null,
		),
);
let skillDraftActionState = $state<
	Record<string, { busy?: boolean; error?: string | null }>
>({});
let instructionSuggestionActionState = $state<
	Record<string, { busy?: boolean; error?: string | null }>
>({});
let writeActionState = $state<Record<string, WriteAnswerState>>({});
let forkingMessageId = $state<string | null>(null);
let contextCompressionInFlight = $state(false);
let forkOpening = $state(Boolean(initialForkOrigin));
let forkOpeningTimeout: ReturnType<typeof setTimeout> | null = null;
let conversationStatus = $state(initialConversationStatus);
let isConversationReadOnlyForChat = $derived(
	isConversationReadOnly({ status: conversationStatus }),
);
// A question of Alfy's waits for the person's answer. Nothing else starts a turn
// meanwhile (the guards below, as for an open edit), the messages are drawn read-only
// and the message box is off and dimmed, with its words and saved draft untouched. It
// holds through the answer's own gate (`atGate`), and ends when the answer is handed to
// the runtime: from then on it is the running turn's guards. A question counts only
// while the page holds the row that asked it: the card is drawn on that row.
let questionOpen = $derived(
	isQuestionOpen(questions, askActionState, $messages),
);
// What the cards are given: the page's state, except that in a chat that is sealed
// (archived) a waiting card is drawn off, since nothing it sends could run. Without
// this a card that looks answerable would do nothing on a press (Ruling 23).
let askStateForCards = $derived(
	isConversationReadOnlyForChat
		? Object.fromEntries(
				questions.map((question) => [question.id, { busy: true }]),
			)
		: askActionState,
);
const initialWorkspaceState = getPersistedWorkspaceState();
let workspaceDocuments = $state<DocumentWorkspaceItem[]>(
	initialWorkspaceState?.documents ?? [],
);
let activeWorkspaceDocumentId = $state<string | null>(
	initialWorkspaceState?.activeDocumentId ?? null,
);
let workspaceOpen = $state(initialWorkspaceState?.isOpen ?? false);
// Measured by ChatComposerPanel; MessageArea keeps the jump-to-latest button
// above the composer instead of letting a full-width composer cover it.
let composerLayerHeight = $state(0);
function handleComposerLayerHeight(height: number) {
	composerLayerHeight = height;
}
let workspacePresentation = $state<"docked" | "expanded">(
	initialWorkspaceState?.presentation ?? "docked",
);
let returnToDockedOnExpandedClose = $derived.by(() => {
	const activeDocument =
		workspaceDocuments.find(
			(document) => document.id === activeWorkspaceDocumentId,
		) ?? null;
	if (activeDocument?.mimeType !== "text/html") return true;
	return !atlasJobs.some(
		(job) => job.outputs.htmlChatGeneratedFileId === activeDocument.id,
	);
});
let personalityProfiles = $state<
	Array<{ id: string; name: string; description: string }>
>([]);
let selectedPersonalityId = $state<string | null>(
	getConversationPersonalitySelection(
		initialConversationId,
		initialUserPersonality,
	),
);
let bootstrapMode = initialBootstrapMode;
let sidecarPending = initialSidecarPending;
let hydratingConversation = false;
// The poll's own cheap read has its own guard: a slow cards answer must not
// stack ticks, and it must never hold up a full read (whose guard is above).
let hydratingImageCards = false;
let detailMetadataEpoch = 0;
// Accounting can settle before a slower conversation-detail snapshot arrives.
let usageMetadataEpoch = 0;
const detailUsageEpochs = new WeakMap<
	Awaited<ReturnType<typeof fetchConversationDetail>>,
	number
>();

function readConversationDetail(conversationId: string) {
	const epoch = usageMetadataEpoch;
	const reading = fetchConversationDetail(conversationId);
	// Tag the original promise's result without delaying its existing consumers.
	void reading.then(
		(detail) => detailUsageEpochs.set(detail, epoch),
		() => {},
	);
	return reading;
}

function applyConversationUsage(
	detail: Awaited<ReturnType<typeof fetchConversationDetail>>,
) {
	if (detailUsageEpochs.get(detail) !== usageMetadataEpoch) return;
	totalCostUsdMicros = detail.totalCostUsdMicros ?? totalCostUsdMicros;
	totalTokens = detail.totalTokens ?? totalTokens;
}
let suppressHydration = $state(false);
// Set to true when we're waiting for the initial pending message to be sent (landing page transition)
let initialStreamPending = $state(untrack(() => data.bootstrap ?? false));
const evidencePollMaxAttempts = 48;
const evidencePollControllers = new Map<string, AbortController>();
const messageUsageRefresher = createMessageUsageRefresher(
	(conversationId, messageId, usage) => {
		if (data.conversation.id !== conversationId) return;
		messages.update((list) =>
			updateMessageById(list, messageId, (message) => ({
				...message,
				costUsd: usage.costUsd,
				generationDurationMs:
					usage.generationDurationMs ?? message.generationDurationMs,
			})),
		);
		usageMetadataEpoch += 1;
		totalCostUsdMicros = usage.totalCostUsdMicros;
		totalTokens = usage.totalTokens;
	},
);

const streamTimingDiagnostics = {
	latest: null as StreamTimingSnapshot | null,
	record(timing: StreamTimingSnapshot) {
		this.latest = timing;
	},
};

function markDetailMetadataFreshnessBoundary() {
	detailMetadataEpoch += 1;
}

function applyNormalChatRuntimeSnapshot(snapshot: NormalChatRuntimeSnapshot) {
	normalChatRuntimeActive = snapshot.active;
	normalChatRuntimePhase = snapshot.phase;
	normalChatRuntimeCanRetry = snapshot.canRetry;
	normalChatRuntimeCanStop = snapshot.canStop;
	isSending = snapshot.isSending;
	queuedTurn = snapshot.queuedTurn;
	offlineMessage = snapshot.offlineMessage;
	canKeepPartialReply = snapshot.canKeepPartialReply;
	canEditFailedMessage = snapshot.canEditFailedMessage;
}

const normalChatRuntime = createBrowserNormalChatClientTurnRuntime({
	submitAtlasTurn,
	getConversationId: () => data.conversation.id,
	getSelectedModel: () => $selectedModel,
	getReasoningDepth: () => $selectedReasoningDepth,
	getPersonalityProfileId: () => selectedPersonalityId,
	getActiveDocumentArtifactId: () => getActiveWorkspaceArtifactId(),
	getMessages: () => $messages,
	isReadOnly: () => isConversationReadOnlyForChat,
	isEditResendPending: () => isEditResendPending,
	isEditOpen: () => editingMessage !== null,
	isOffline: () => browser && navigator.onLine === false,
	hasDraft: () =>
		Boolean(
			heldDraft?.draftText.trim() ||
				heldDraft?.selectedAttachments.length ||
				heldDraft?.selectedLinkedSources.length ||
				heldDraft?.pendingSkill ||
				heldDraft?.atlasMode,
		),
	isBrowserHidden: () =>
		browser && typeof document !== "undefined"
			? document.visibilityState === "hidden"
			: false,
	randomId: () => crypto.randomUUID(),
	schedule: (callback, delayMs) => setTimeout(callback, delayMs),
	onStateChange: applyNormalChatRuntimeSnapshot,
	onStreamTiming: (timing) => {
		streamTimingDiagnostics.record(timing);
	},
	setConversationModelSelection: (modelId) =>
		setConversationModelSelection(data.conversation.id, modelId),
	setInitialStreamPending: (pending) => {
		initialStreamPending = pending;
	},
	setSuppressHydration: (suppress) => {
		suppressHydration = suppress;
	},
	markHasPersistedMessages: () => {
		hasPersistedMessages = true;
	},
	clearDraft: () => {
		setConversationDraft(null);
		heldDraft = null;
		draftPersistence.clear();
	},
	deleteDraft: () => {
		void draftPersistence.deleteDraft(data.conversation.id);
	},
	clearAttachedArtifacts: () => {
		const currentAttachedArtifacts = attachedArtifacts;
		attachedArtifacts = [];
		return currentAttachedArtifacts;
	},
	recordConversationActivity: () => {
		upsertConversationLocal(
			data.conversation.id,
			data.conversation.title,
			Date.now() / 1000,
		);
	},
	// R1 (ADR-0060) — one dispatch point for every visible message-list
	// mutation the runtime drives, replacing nine separate one-line
	// pass-throughs to the helpers below. The page still owns the list and
	// still owns exactly how each event mutates it; the runtime just no
	// longer needs nine differently-shaped adapter members to say so.
	applyMessageListEvent: (event) => {
		switch (event.type) {
			case "appendUser":
				messages.update((list) => [...list, event.message]);
				return;
			case "appendAssistantPlaceholder":
				messages.update((list) =>
					appendAssistantPlaceholder(list, event.placeholder),
				);
				return;
			case "applyNormalChatOutput":
				messages.update((list) =>
					applyNormalChatOutputView(list, event.placeholderId, event.view),
				);
				return;
			case "appendToken":
				messages.update((list) =>
					appendTokenChunkToMessageList(list, event.placeholderId, event.chunk),
				);
				return;
			case "appendThinking":
				messages.update((list) =>
					appendThinkingChunkToMessageList(
						list,
						event.placeholderId,
						event.chunk,
					),
				);
				return;
			case "applyToolCall":
				messages.update((list) =>
					applyToolCallUpdateToMessageList(list, {
						placeholderId: event.placeholderId,
						name: event.name,
						input: event.input,
						status: event.status,
						details: event.details,
					}),
				);
				return;
			case "applyResponseActivity":
				messages.update((list) =>
					applyResponseActivityEntryToMessageList(
						list,
						event.placeholderId,
						event.entry,
					),
				);
				return;
			case "setRuntimePhase":
				messages.update((list) =>
					updateMessageById(list, event.placeholderId, (message) => ({
						...message,
						runtimePhase: event.phase,
					})),
				);
				return;
			case "remove":
				messages.update((list) => removeMessageById(list, event.messageId));
				return;
			case "finalize":
				messages.update((list) =>
					finalizeStreamingMessageList(list, {
						placeholderId: event.placeholderId,
						canonicalMessage: event.canonicalMessage,
						clientUserMessageId: event.clientUserMessageId,
						metadata: event.metadata,
					}),
				);
				// "Ask me first": a turn that answered a question has ended, and the server
				// holds that question as answered now. Reading it again is what keeps a
				// local `answering` from outliving its resume (a later reconnect would take
				// the old asking row for the row it continues).
				if (questions.some((question) => question.status === "answering")) {
					void refreshQuestions();
				}
				return;
		}
	},
	shouldHydrateFileProductionJobsOnToolCall,
	shouldHydrateArtifactsOnToolCall,
	applyStreamMetadata: (metadata) => {
		if (metadata) {
			markDetailMetadataFreshnessBoundary();
		}
		contextStatus = metadata?.contextStatus ?? contextStatus;
		taskState = metadata?.taskState ?? taskState;
		if (
			metadata?.totalCostUsdMicros !== undefined ||
			metadata?.totalTokens !== undefined
		) {
			usageMetadataEpoch += 1;
		}
		totalCostUsdMicros = metadata?.totalCostUsdMicros ?? totalCostUsdMicros;
		totalTokens = metadata?.totalTokens ?? totalTokens;
	},
	attachFileProductionJobsToAssistantMessage,
	// Item 6 (UX-speed plan) — see buildPendingFileProductionJobPlaceholder /
	// failPendingFileProductionJobPlaceholder in ./_helpers for what the
	// placeholder looks like; this just wires it into the same
	// fileProductionJobs array real jobs live in, so the existing
	// getFileProductionJobsForMessage matching in MessageArea.svelte (an
	// assistantMessageId-less job matches the currently-streaming assistant
	// message by conversationId + recency) picks it up with no further
	// plumbing.
	addFileProductionJobPlaceholder: (placeholder) => {
		fileProductionJobs = [
			buildPendingFileProductionJobPlaceholder({
				id: placeholder.id,
				conversationId: placeholder.conversationId,
				input: placeholder.input,
				now: Date.now(),
				translate: $t,
			}),
			...fileProductionJobs,
		];
	},
	failFileProductionJobPlaceholder: (params) => {
		fileProductionJobs = fileProductionJobs.map((job) =>
			job.id === params.id
				? failPendingFileProductionJobPlaceholder(job, {
						message: params.message,
						now: Date.now(),
						translate: $t,
					})
				: job,
		);
	},
	refreshPendingWrites: () => {
		void refreshPendingWrites();
	},
	// "Ask me first": the runtime reads the questions when an ask call is done, tells
	// the page when a reply paused or an answer was taken up, lost or turned away
	// (`handleAskEvent`), and asks which row an answer in flight continues and what
	// the composer has switched on for the turn an answer starts.
	refreshQuestions: () => {
		void refreshQuestions();
	},
	onAskEvent: handleAskEvent,
	getAnsweringQuestionMessageId: () =>
		questions.find((question) => question.status === "answering")
			?.assistantMessageId ?? null,
	// What a send of the composer would carry as `enabledConnectionCapabilities`, by the
	// composer's own rule: the switched-on connections once they are known, the empty
	// list when they are all off (that gives the turn none), and nothing said before
	// they are known, after a failed load or when none is served (the server then gives
	// the person's defaults, as for a send).
	getEnabledConnectionCapabilities: () => composerEnabledCapabilities?.(),
	pollMessageEvidence: (assistantMessageId) => {
		void pollMessageEvidence(assistantMessageId);
	},
	refreshMessageCost: (assistantMessageId) => {
		refreshMessageCost(assistantMessageId);
	},
	hydrateConversationDetail: () => {
		void hydrateConversationDetail(data.conversation.id);
	},
	pollForCompletion: (placeholderId, clientUserMessageId) => {
		void pollForCompletion(placeholderId, clientUserMessageId ?? null);
	},
	loadPersistedData: () => {
		return loadPersistedData();
	},
	readChatMessages: async () =>
		(
			await withinOrNull(
				readConversationDetail(data.conversation.id),
				SERVER_MESSAGES_READ_MAX_MS,
			)
		)?.messages ?? null,
	// A message that waits for a server update asks the health route, and tells the
	// shell: it watches the server while one waits and holds its Refresh notice (the
	// stores hold the state; the layout acts on it).
	fetchServerHealth,
	onServerUpdateSign: reportServerUpdateSign,
	setTurnWaitingForUpdate,
	// A reply cut by a failed connection: is that an update, and how? The runtime
	// reads `updated.current` the moment the failure is handled (before it awaits
	// anything), and asks with that: a version that was already live then is an
	// earlier deploy this tab missed, not this reply's. The server draining, the
	// proxy answering instead of the app, or a version that went live since each
	// say something else; a connection that is merely lost says nothing.
	isNewVersionLive: () => updated.current,
	askServerUpdate: (versionWasLive) =>
		judgeServerUpdate({
			fetchHealth: fetchServerHealth,
			checkVersion: () => updated.check(),
			versionWasLive,
			isOffline: () => browser && navigator.onLine === false,
			setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
			clearTimer: (handle) =>
				clearTimeout(handle as ReturnType<typeof setTimeout>),
		}),
	mergeGeneratedFiles: (files) => {
		markDetailMetadataFreshnessBoundary();
		const existingIds = new Set(generatedFiles.map((file) => file.id));
		const newFiles = files.filter((file) => !existingIds.has(file.id));
		generatedFiles = [...generatedFiles, ...newFiles];
	},
	mergeFileProductionJobs: (jobs) => {
		markDetailMetadataFreshnessBoundary();
		// Item 6 (UX-speed plan) — a real job list always supersedes whatever
		// placeholder stood in for it; drop placeholders first so a
		// placeholder and its real replacement never render side by side.
		fileProductionJobs = jobs.reduce(
			(currentJobs, job) => mergeFileProductionJob(currentJobs, job),
			dropPendingFileProductionJobs(fileProductionJobs),
		);
	},
	setContextCompressionMarkers: (markers) => {
		markDetailMetadataFreshnessBoundary();
		contextCompressionMarkers = markers;
	},
	maybeTriggerTitleGeneration,
	runManualContextCompression,
	restorePayloadToDraft,
	markPendingSkillUnavailable,
	isPendingSkillUnavailableError,
	isForkedSourceHistoryConfirmationRequired,
	toFriendlySendError: (error, hasPartial) => {
		const kind = chatErrorKind({ error, hasPartial });
		if (kind === "timeout") return $t("chat.error.timeout");
		if (kind === "interrupted") return $t("chat.error.interrupted");
		return toFriendlySendError(error, $t);
	},
	setSendError: (message) => {
		if (message === "pendingSkill.recoveryError") {
			sendError = $t("pendingSkill.recoveryError");
			return;
		}
		if (message === "fork.regenerateWarning") {
			sendError = get(t)("fork.regenerateBody");
			return;
		}
		// The sentences for a server update: a wait that ran out, and a reply it cut.
		if (message === "chat.updateStillRunning") {
			sendError = $t("chat.updateStillRunning");
			return;
		}
		if (message === "chat.observationUnavailable") {
			sendError = $t("chat.observationUnavailable");
			return;
		}
		if (message === "chat.updateCutReply") {
			sendError = $t("chat.updateCutReply");
			return;
		}
		sendError = message;
	},
	onBackgroundInterrupted: () => {
		// The runtime owns the interruption flag; the page owns the recovery fetch.
	},
	onBackgroundVisibilityRestore: () => {
		void invalidate(`app:conversation-detail:${data.conversation.id}`);
	},
});

let isThinkingActive = $derived(
	Boolean($messages[$messages.length - 1]?.isThinkingStreaming),
);
/**
 * T8 live: the chat page's own view of "what is Alfy doing to a document
 * right now" — `DocumentWorkspace`'s `alfyActivity` prop carries this down
 * to whichever body is open. See `_helpers.ts`'s
 * `findLiveDocumentAlfyActivity` for the (unit-tested) scan itself.
 *
 * RV-1B: `findLiveDocumentAlfyActivity` scans the WHOLE message list with no
 * regard for how long ago a call settled, so a page reload (or the first
 * time this conversation's history is observed this session) would find
 * whatever Document edit happened last — even one already Kept/Undone in a
 * PREVIOUS session — and replay its Keep/Undo mark and refusal notice as if
 * it just happened. `documentAlfyActivitySuppressKey` captures, once per
 * conversation, whatever key that scan ALREADY returns before any live
 * update could add a newer one; `liveDocumentAlfyActivityExcluding` never
 * suppresses a genuinely new key, only that one already-historical one.
 */
let documentAlfyActivitySuppressKey = $state<string | null>(null);
$effect(() => {
	const conversationId = data.conversation.id;
	void conversationId;
	documentAlfyActivitySuppressKey = untrack(
		() => findLiveDocumentAlfyActivity($messages)?.key ?? null,
	);
});
let liveDocumentAlfyActivity = $derived(
	liveDocumentAlfyActivityExcluding($messages, documentAlfyActivitySuppressKey),
);
// Show loading state when waiting for the first response (either from pending message or new send)
let showInitialLoading = $derived(
	!offlineMessage &&
		(isSending || initialStreamPending) &&
		$messages.length === 0,
);
let availableWorkspaceDocuments = $derived(
	generatedFiles.map((file) => ({
		id: file.id,
		source: "chat_generated_file" as const,
		filename: file.filename,
		title: file.documentLabel ?? file.filename,
		documentFamilyId: file.documentFamilyId ?? null,
		documentFamilyStatus: file.documentFamilyStatus ?? null,
		documentLabel: file.documentLabel ?? null,
		documentRole: file.documentRole ?? null,
		versionNumber: file.versionNumber ?? 1,
		originConversationId: file.originConversationId ?? file.conversationId,
		originAssistantMessageId:
			file.originAssistantMessageId ?? file.assistantMessageId ?? null,
		sourceChatFileId: file.sourceChatFileId ?? file.id,
		mimeType: file.mimeType,
		sizeBytes: file.sizeBytes,
		previewUrl: `/api/chat/files/${file.id}/preview`,
		artifactId: file.artifactId ?? null,
		conversationId: file.conversationId,
		downloadUrl: `/api/chat/files/${file.id}/download`,
	})),
);

// The chat header's count button and the panel's list (Slice 0 Task S7).
// Absent-at-zero (the button is not drawn at all in a chat that made
// nothing), never a second query: `artifacts` is the same conversation
// detail payload field generatedFiles/fileProductionJobs already refresh
// from.
let artifactCount = $derived(liveArtifacts.length);

/**
 * Wave 2.5 Step 4 (redesign §5.3): "pressed (panel open)" means the panel is
 * showing anything at all — the list OR an item — not just the list.
 * Mirrors `DocumentWorkspace.svelte`'s own `shouldShowWorkspaceShell`
 * (`open && (documents.length > 0 || Boolean(list?.open))`) using this
 * page's own copies of the same three inputs, so the button's pressed state
 * agrees with the panel it is controlling instead of clearing the moment a
 * list row is opened (which only sets `artifactListOpen = false`, not
 * `workspaceOpen`).
 */
let isArtifactPanelOpen = $derived(
	workspaceOpen && (artifactListOpen || workspaceDocuments.length > 0),
);

// While the panel is docked beside the chat, the chat column keeps a floor
// (`CHAT_COLUMN_FLOOR`): the panel gives up width before the chat goes under it
// (the panel's own CSS), and when the chat would be under it anyway because the
// sidebar is open, the sidebar folds to its rail and comes back when the panel
// goes (FB-3, F3). The reader's own choice of sidebar is never changed by the
// fold, and the page says what the panel needs whatever that choice is (a press on
// the reader's own rail has to be able to stand: FB-9).
let windowWidth = $state(browser ? window.innerWidth : 0);
let dockPreferredWidth = $state(950);
let sidebarNeededForPanel = $derived(
	browser &&
		isArtifactPanelOpen &&
		viewportStore.tier === "desktop" &&
		windowWidth > 0 &&
		chatWouldBeSqueezed(dockPreferredWidth, windowWidth - $sidebarWidth),
);
$effect(() => {
	setSidebarFoldNeeded(sidebarNeededForPanel);
});
onDestroy(() => setSidebarFoldNeeded(false));

/**
 * Wave 2.5 Step 12/13 (redesign §9.2): the panel's own open item — looked up
 * from `workspaceDocuments` (the panel's own open tabs), never from
 * `DocumentWorkspace.svelte`'s internal `activeDocument` derivation, which
 * this page has no access to. `null` whenever there is no specific item
 * actually ON SCREEN: the panel is closed, or it is open but showing the
 * LIST (`artifactListOpen`) rather than an item — the list has no single
 * "open item" to name, even if a document tab is still active underneath it
 * (push-navigation keeps that state so "back" is instant). Both
 * `composerPlaceholder` and `activeArtifactId` below read from this one
 * lookup rather than each re-deriving it.
 */
let activeWorkspaceDocument = $derived(
	workspaceOpen && !artifactListOpen
		? (workspaceDocuments.find(
				(document) => document.id === activeWorkspaceDocumentId,
			) ?? null)
		: null,
);
/**
 * Wave 2.5 Step 13: the bare artifact id of the panel's own open item,
 * forwarded to every in-chat create_artifact/edit_artifact card
 * (`ToolActivityRow`'s `activeArtifactId` prop) so the one card that matches
 * shows "Open in panel" instead of "Open ›" — see that prop's own doc.
 * Distinct from `activeWorkspaceDocumentId`, which is the workspace ITEM id
 * ("artifact:" + id for the four new kinds, minted in
 * `ToolActivityRow.svelte`'s own `handleOpenArtifact`), not the bare id a
 * card's `body.artifactId` carries.
 */
let activeArtifactId = $derived(activeWorkspaceDocument?.artifactId ?? null);
let documentComposerDock = $state<HTMLElement | null>(null);
let documentReplyPeek = $derived.by(() => {
	if (!documentComposerDock || isSending || normalChatRuntimeActive) return null;
	if (sendError) {
		return { failed: true, text: "", retry: normalChatRuntimeCanRetry && !editingMessage && !questionOpen ? handleRetry : undefined };
	}
	const latest = $messages.at(-1);
	if (latest?.role !== "assistant") return null;
	const text = latest.content.trim().split("\n", 1)[0] ?? "";
	return text ? { failed: false, text, retry: undefined } : null;
});

function openChatFromDocumentPeek(): void {
	if (window.matchMedia("(max-width: 767.98px)").matches) closeWorkspace();
	else workspacePresentation = "docked";
}

/** Wave 2.5 Step 12/13 (redesign §9.2): "composer placeholder names the open item" — App and Image get "ask to CHANGE it" (plan 2b T3), every other kind keeps the generic "ask ABOUT it". */
let composerPlaceholder = $derived(
	activeWorkspaceDocument
		? $t(composerPlaceholderKey(activeWorkspaceDocument.kind), {
				title: activeWorkspaceDocument.title,
			})
		: null,
);

/**
 * Wave 2.5 review (F1): the count button's dot — "a change waits while the
 * panel is closed" — now reads the SAME persisted `artifacts` list the chat
 * card and the panel's list row do (`row.pendingReviewCount`, populated on
 * load/refresh and kept live by `handlePendingReviewCountChange` while a
 * Document body is open), instead of independently re-deriving its own
 * ephemeral guess from `liveDocumentAlfyActivity` — the bug this replaces:
 * that guess never changed after Keep/Undo/Keep-all (nothing about them
 * touches `$messages`, which is all `liveDocumentAlfyActivity` ever scans),
 * so the dot could come back lit after the panel closed even once nothing
 * was actually pending, and stayed dark after a reload even when something
 * genuinely was (the ephemeral signal is deliberately suppressed for
 * history — see `documentAlfyActivitySuppressKey` above).
 *
 * A row this page has NEVER heard a persisted count for yet (`pendingReviewCount`
 * still `undefined` — mid-turn, before any conversation-detail load ever
 * added this artifact) falls back to that same ephemeral signal, so a live,
 * panel-closed edit still lights the dot instantly; once EITHER a real
 * persisted count exists for that same artifact, it is what every future
 * read trusts instead, never the frozen ephemeral one.
 */
let hasUnreviewedArtifactChange = $derived(
	artifacts.some((row) => {
		if (row.pendingReviewCount != null) return row.pendingReviewCount > 0;
		return (
			liveDocumentAlfyActivity !== null &&
			liveDocumentAlfyActivity.artifactId === row.id &&
			(liveDocumentAlfyActivity.status === "applied" ||
				liveDocumentAlfyActivity.status === "refused") &&
			liveDocumentAlfyActivity.appliedCount > 0
		);
	}),
);
let showArtifactPendingDot = $derived(
	hasUnreviewedArtifactChange && !isArtifactPanelOpen,
);
let artifactCountButtonA11yLabel = $derived(
	$t(
		showArtifactPendingDot
			? "artifacts.header.buttonA11yPending"
			: "artifacts.header.buttonA11y",
		{ count: artifactCount },
	),
);

/**
 * The File kind reuses the SAME real item (`previewUrl`, `mimeType`, …)
 * `availableWorkspaceDocuments` already builds for the produced-file row's
 * own Open action, rather than a second, poorer representation built from
 * the bare summary. The other four kinds have no real body yet (Slice 0
 * non-goal — the registry ships empty), so their item is minimal and honest:
 * the panel's existing preview stack shows "not available" instead of
 * inventing content.
 *
 * `updatedAt` is carried through either way, so the list row can show "made
 * by Alfy {when}" (mockup surface 2) regardless of which branch built the
 * item.
 */
function artifactToWorkspaceItem(
	summary: ArtifactCardSummary,
): DocumentWorkspaceItem {
	if (summary.kind === "file") {
		const matching = availableWorkspaceDocuments.find(
			(item) => item.artifactId === summary.id,
		);
		// availableWorkspaceDocuments predates `kind`/`updatedAt` and never
		// sets either, so both are carried in explicitly here — otherwise the
		// panel's type/version pill (DocumentWorkspace.svelte's
		// `{#if activeDocument.kind}`) silently never renders for the single
		// most common open: a File that already has a real item.
		if (matching) {
			return {
				...matching,
				kind: summary.kind,
				updatedAt: summary.updatedAt,
				canRegenerate: summary.regenerable,
			};
		}
	}
	return {
		id: summary.id,
		source: "knowledge_artifact",
		filename: summary.title,
		title: summary.title,
		mimeType: null,
		artifactId: summary.id,
		conversationId: summary.conversationId,
		canRegenerate: summary.regenerable,
		versionNumber: summary.versionNumber,
		kind: summary.kind,
		updatedAt: summary.updatedAt,
		lastAuthor: summary.lastAuthor ?? null,
		lastKind: summary.lastKind ?? null,
		documentPreview: summary.documentPreview,
		pendingReviewCount: summary.pendingReviewCount,
		imagePreview: summary.imagePreview,
	};
}

/**
 * T9.7: the panel list's own tick. Writes through `toggleDocumentTask` (the
 * same patch path the open editor's toolbar uses), then applies the new
 * checked state to the LOCAL card so it does not wait for a full
 * conversation-detail refresh to look right — a refusal leaves the card
 * exactly as it was (spec: "the card shows the refusal/conflict states
 * instead of lying"), matching the panel body's own toggle contract.
 */
async function handleToggleDocumentTask(
	artifactId: string,
	blockId: string,
	checked: boolean,
): Promise<void> {
	const result = await toggleDocumentTask(
		artifactId,
		blockId,
		checked,
		data.conversation.id,
	);
	if (!result.ok) return;
	artifacts = artifacts.map((row) => {
		if (row.id !== artifactId || !row.documentPreview) return row;
		return {
			...row,
			versionNumber: result.version,
			documentPreview: {
				...row.documentPreview,
				tasks: row.documentPreview.tasks.map((task) =>
					task.blockId === blockId ? { ...task, checked } : task,
				),
			},
		};
	});
}

/**
 * Wave 2.5 review (F1): the open Document body's own live report (through
 * `DocumentWorkspace`'s `onPendingReviewCountChange`) lands here and patches
 * the SAME `artifacts` state everything else reads — the same optimistic-
 * patch shape `handleToggleDocumentTask` above already uses for
 * `documentPreview`. Because the chat card's `body.preview` (`ThinkingBlock`)
 * and the panel's own `artifactWorkspaceItems` (below) both derive from this
 * one array, a Keep/Undo/Keep-all click updates the chat card, the list row
 * and the count-button dot together, without a reload.
 *
 * Idempotent on purpose: `DocumentBody`'s own effect reports the CURRENT
 * count on every render where it is read, including ones this page's own
 * `artifacts` reassignment (below) itself causes downstream (`documents` →
 * `activeDocument` → the body's props). Reassigning `artifacts` again with
 * an UNCHANGED value would still mint new array/row references, which
 * un-does nothing logically but keeps every dependent `$derived` (and, one
 * more hop down, the body's own props) "changing" forever — Svelte's own
 * `effect_update_depth_exceeded`. Bailing out when the count already
 * matches breaks that cycle at its source.
 */
function handlePendingReviewCountChange(
	artifactId: string,
	count: number,
): void {
	const current = artifacts.find((row) => row.id === artifactId);
	if (!current || current.pendingReviewCount === count) return;
	artifacts = artifacts.map((row) =>
		row.id === artifactId ? { ...row, pendingReviewCount: count } : row,
	);
}

let artifactWorkspaceItems = $derived(
	liveArtifacts.map(artifactToWorkspaceItem),
);

// The panel keeps each open item as the snapshot taken when it was opened —
// saved across reloads with the moment it had then. The header's history button
// reads that item, so it takes the current moment from the same live list the
// rows and cards read.
let currentArtifactMomentById = $derived(
	new Map<string, LatestMoment>(
		liveArtifacts.map((row) => [
			row.id,
			{
				version: row.versionNumber,
				at: row.updatedAt,
				author: row.lastAuthor ?? null,
				kind: row.lastKind ?? null,
			},
		]),
	),
);
let liveWorkspaceDocuments = $derived(
	workspaceDocuments.map((document) =>
		withCurrentItemMoment(document, currentArtifactMomentById),
	),
);

// The panel's list rows call the existing onSelectDocument(item.id) path
// (Task S5) rather than a second lookup, so every item this slice can open
// — File through its real generatedFiles entry, the four new kinds through
// their minimal one — must be findable through availableDocuments too.
//
// artifactWorkspaceItems first, availableWorkspaceDocuments only as
// fallback: for a File that already has a real generatedFiles entry, both
// arrays carry an item with the SAME id, but only the artifact-derived one
// carries `kind`/`updatedAt` (availableWorkspaceDocuments predates the
// artifact family and never sets either). DocumentWorkspace.svelte's
// activeDocument derivation resolves by id through `documents` then
// `availableDocuments` — the FIRST match wins — so the artifact-aware copy
// must be findable before the plain one, or the panel opens the plain one
// and its type/version pill silently never renders.
let availableWorkspaceDocumentsWithArtifacts = $derived([
	...artifactWorkspaceItems,
	...availableWorkspaceDocuments.filter(
		(item) =>
			!artifactWorkspaceItems.some((existing) => existing.id === item.id),
	),
]);

function openArtifactList() {
	workspaceOpen = true;
	artifactListOpen = true;
}

/**
 * The count button's own click (Wave 2.5 Step 4): opens this chat's list
 * ("This chat"), or — if the panel is already open, showing the list or an
 * item — closes the whole panel. The button is the neutral entry: it never
 * opens an item, not the one the panel was last closed on and not the latest
 * one (Task 14, the owner's call); opening one item is the card's and the
 * row's job.
 */
function handleArtifactCountButtonClick() {
	if (isArtifactPanelOpen) {
		closeWorkspace();
		return;
	}
	openArtifactList();
}

/** The chat this page shows right now, as the stored panel state names it: a restore and a save each name the conversation they happen in. */
function getWorkspaceConversation(): WorkspaceConversation {
	const { conversation } = getData();
	return {
		conversationId: conversation.id,
		incognito: conversation.memoryIncognito ?? false,
	};
}

// The chat whose panel `workspaceDocuments` and the state beside it hold right
// now: set where a panel is restored into them, so a save names the chat the
// items belong to even in the moment `data` is already the next chat's.
let workspaceConversation: WorkspaceConversation = getWorkspaceConversation();

function getPersistedWorkspaceState() {
	if (!browser) return null;
	return loadPersistedWorkspaceDocumentState(
		window.sessionStorage,
		getWorkspaceConversation(),
	);
}

function triggerForkOpeningTransition() {
	if (!browser || !forkOrigin) return;
	forkOpeningTimeout && clearTimeout(forkOpeningTimeout);
	forkOpening = true;
	forkOpeningTimeout = setTimeout(() => {
		forkOpening = false;
		forkOpeningTimeout = null;
	}, 320);
}

function restorePersistedWorkspaceState() {
	workspaceConversation = getWorkspaceConversation();
	artifactHistoryOpen = false;
	const persistedWorkspaceState = getPersistedWorkspaceState();
	if (!persistedWorkspaceState) {
		workspaceDocuments = [];
		activeWorkspaceDocumentId = null;
		workspaceOpen = false;
		workspacePresentation = "docked";
		return;
	}

	workspaceDocuments = persistedWorkspaceState.documents;
	activeWorkspaceDocumentId = persistedWorkspaceState.activeDocumentId;
	workspaceOpen = persistedWorkspaceState.isOpen;
	workspacePresentation = persistedWorkspaceState.presentation;
}

$effect(() => {
	if (!browser) return;
	savePersistedWorkspaceDocumentState(window.sessionStorage, {
		documents: workspaceDocuments,
		activeDocumentId: activeWorkspaceDocumentId,
		isOpen: workspaceOpen && workspaceDocuments.length > 0,
		presentation: workspacePresentation,
		// The panel's owner, not `data`'s chat: on a switch to another chat this
		// effect can run before `resetState()` has replaced the old chat's items,
		// and must not file them under the new one.
		conversation: workspaceConversation,
	});
});

/**
 * A produced file opened from a chat card is the same File the panel's list opens
 * (FB-5, F21): it carries the kind and the moment its row in the list carries. The
 * card builds its item from the job's file and knows neither, and the panel draws
 * its standard header (a way back, the title, the kind) for an item that has a
 * kind, so without this the same file got the older "Active document" header with
 * an AI chip from the card.
 */
function asArtifactFile(
	document: DocumentWorkspaceItem,
): DocumentWorkspaceItem {
	if (
		document.kind ||
		document.source !== "chat_generated_file" ||
		!document.artifactId
	) {
		return document;
	}
	const row = liveArtifacts.find((entry) => entry.id === document.artifactId);
	return {
		...document,
		kind: "file",
		...(row
			? { updatedAt: row.updatedAt, canRegenerate: row.regenerable }
			: {}),
	};
}

function openWorkspaceDocument(
	opened: DocumentWorkspaceItem,
	options: {
		preservePresentation?: boolean;
		presentation?: "docked" | "expanded";
	} = {},
) {
	const document = asArtifactFile(opened);
	const result = reduceWorkspaceDocumentOpen(workspaceDocuments, document);
	workspaceDocuments = result.documents;
	activeWorkspaceDocumentId = result.activeDocumentId;
	workspaceOpen = result.isOpen;
	// The panel's list wins over an open item, so opening a specific item —
	// from a chat card, "Open as document", a list row — leaves the list.
	artifactListOpen = false;
	workspacePresentation = getWorkspacePresentationAfterDocumentOpen(
		workspacePresentation,
		options,
	);
	if (browser && document.artifactId) {
		void recordDocumentWorkspaceOpen(document.artifactId).catch(
			() => undefined,
		);
	}
}

/**
 * "Open as document" (Feature 2 · Artifacts, Slice 1, spec §2.1): get-or-create
 * the Document a message was kept as, open it in the panel through the same
 * path every other artifact open uses, and refresh conversation detail so the
 * header count and the panel's own list catch up — mirroring how a
 * file-producing turn already refreshes `artifacts` (applyConversationDetailMetadata).
 */
async function handleKeepAsDocument(payload: { messageId: string }) {
	const conversationId = data.conversation.id;
	const { artifactId, title } = await keepMessageAsDocument(
		conversationId,
		payload.messageId,
	);
	openWorkspaceDocument({
		id: artifactId,
		source: "knowledge_artifact",
		filename: title,
		title,
		mimeType: null,
		artifactId,
		conversationId,
		kind: "document",
	});
	const detail = await readConversationDetail(conversationId).catch(() => null);
	if (detail) applyConversationDetailMetadata(detail);
}

function selectWorkspaceDocument(documentId: string) {
	// The panel's "what this chat made" list (Task S7) calls this same
	// onSelectDocument path for an item that may not be an open tab yet —
	// it only ever appeared in availableDocuments. Selecting such an item
	// has to open it (adding it to workspaceDocuments), not merely point
	// activeWorkspaceDocumentId at an id no open tab has: the shell's own
	// shouldShowWorkspaceShell depends on workspaceDocuments.length once
	// the list itself has closed, so "select" alone would close the panel
	// the instant the list did.
	const alreadyOpenTab = workspaceDocuments.some(
		(entry) => entry.id === documentId,
	);
	if (!alreadyOpenTab) {
		const candidate = availableWorkspaceDocumentsWithArtifacts.find(
			(entry) => entry.id === documentId,
		);
		if (candidate) {
			openWorkspaceDocument(candidate, { preservePresentation: true });
			return;
		}
	}
	activeWorkspaceDocumentId = documentId;
	workspaceOpen = true;
	artifactListOpen = false;
	const document =
		workspaceDocuments.find((entry) => entry.id === documentId) ?? null;
	if (browser && document?.artifactId) {
		void recordDocumentWorkspaceOpen(document.artifactId).catch(
			() => undefined,
		);
	}
}

function closeWorkspaceDocument(documentId: string) {
	const result = reduceWorkspaceDocumentClose(
		workspaceDocuments,
		documentId,
		activeWorkspaceDocumentId,
	);
	workspaceDocuments = result.documents;
	activeWorkspaceDocumentId = result.activeDocumentId;
	workspaceOpen = result.isOpen;
}

/**
 * An artifact is gone — this browser deleted it, or found the server has no
 * such item any more (`subscribeArtifactChanges`): forget what was heard about
 * it, drop its row (the count and the list follow), remember it as deleted so
 * the chat cards that point at it say so, and close it if it is open. A copy
 * made later under the same id (Regenerate) starts from its own numbers.
 */
function handleArtifactDeleted(artifactId: string) {
	// The panel is on this very item right now (before anything below changes it).
	const panelWasOnIt = activeWorkspaceDocument?.artifactId === artifactId;
	observedArtifactMoments = forgetObservedArtifact(
		observedArtifactMoments,
		artifactId,
	);
	deletedArtifactIds = markArtifactDeleted(deletedArtifactIds, artifactId);
	artifacts = artifacts.filter((row) => row.id !== artifactId);
	for (const document of workspaceDocuments.filter(
		(entry) => entry.artifactId === artifactId,
	)) {
		closeWorkspaceDocument(document.id);
	}
	// Deleting the open item shows what is left, in the same breath: the panel
	// does not close and open again around a frame of a full-width chat. Only
	// when nothing is left is there nothing to list, and the panel goes.
	if (panelWasOnIt && artifacts.length > 0) {
		artifactListOpen = true;
		workspaceOpen = true;
	}
}

/**
 * The panel's Delete (header and list rows): the server removes the item —
 * the announcement it makes reaches `handleArtifactDeleted` above — and a
 * short toast says so. A failure throws, so the confirm stays open and says
 * it could not.
 */
async function handleDeleteArtifact(
	item: DocumentWorkspaceItem,
): Promise<void> {
	if (!item.artifactId) return;
	await deleteArtifactRequest(item.artifactId, data.conversation.id);
	if (item.kind === "file") {
		// A produced file's chat rows and its job come from the conversation
		// detail: read it back, so they say the file was deleted.
		const detail = await readConversationDetail(data.conversation.id).catch(
			() => null,
		);
		if (detail) applyConversationDetailMetadata(detail);
	}
	showToast({
		type: "success",
		message: get(t)(`artifacts.delete.done.${item.kind ?? "file"}` as I18nKey),
	});
}

/** The card or row just flipped to deleted on its own (nothing the user asked for changed it): say so, since a screen reader user would not otherwise hear it. */
function announceItemGone(kind: NonNullable<DocumentWorkspaceItem["kind"]>) {
	showToast({
		type: "error",
		message: get(t)(`artifacts.deleted.${kind}` as I18nKey),
	});
}

/** The same for a card that flipped to "made in the original chat": the item is there, this chat just cannot open it. */
function announceItemUnreachable() {
	showToast({ type: "error", message: get(t)("artifacts.madeInOriginalChat") });
}

/**
 * An item this chat's card points at turned out to exist out of this chat's
 * reach (made in another chat): it is not deleted, so it leaves the deleted
 * ids and joins the unreachable ones, and nothing offers to make it again.
 */
function handleArtifactUnreachable(artifactId: string) {
	deletedArtifactIds = deletedArtifactIds.filter((id) => id !== artifactId);
	if (!unreachableArtifactIds.includes(artifactId)) {
		unreachableArtifactIds = [...unreachableArtifactIds, artifactId];
	}
}

/**
 * Attach, from a card, a strip frame or History (plan 2b T5): the picture
 * becomes a numbered chip in the composer and the box takes focus. The panel
 * can be in the way: on a phone it is the whole screen and an expanded panel
 * covers the chat, so it gives way (a docked panel stays, composer beside it).
 */
function attachPicture(picture: ComposerPictureRef) {
	composerPictures = addComposerPicture(composerPictures, picture);
	composerFocusRequest += 1;
	if (window.matchMedia("(max-width: 767.98px)").matches) {
		closeWorkspace();
	} else if (workspaceOpen && workspacePresentation === "expanded") {
		workspacePresentation = "docked";
	}
}

function removeComposerPicture(imageFileId: string) {
	composerPictures = composerPictures.filter(
		(picture) => picture.imageFileId !== imageFileId,
	);
}

// The pictures and the marks leave the composer with the message, sent or queued.
let incognitoChoicePending = $state<string | null>(null);
async function toggleEmptyChatIncognito() {
	const id = data.conversation.id;
	if (
		incognitoChoicePending ||
		hasPersistedMessages ||
		$messages.length ||
		isSending
	)
		return;
	incognitoChoicePending = id;
	try {
		const updated = await setConversationMemoryIncognito(
			id,
			!conversationIncognito,
		);
		const armed = updated.memoryIncognito ?? false;
		updateConversationMemoryIncognitoLocal(id, armed);
		if (data.conversation.id === id) {
			confirmedIncognitoChoice = { id, armed };
		}
	} catch {
		showToast({ type: "error", message: $t("chat.incognitoChangeFailed") });
	} finally {
		incognitoChoicePending = null;
	}
}

function handleComposerSend(payload: SendPayload) {
	if (incognitoChoicePending === data.conversation.id) return;
	composerPictures = [];
	composerPictureOrder = [];
	heldMarks = null;
	return handleSend(payload, false, false, true);
}

function handleComposerQueue(payload: SendPayload) {
	composerPictures = [];
	composerPictureOrder = [];
	heldMarks = null;
	handleQueue(payload);
}

/** The newest version the page knows of an item: its list row's, or its open panel item's. */
function latestVersionOf(artifactId: string): number | null {
	const row = currentArtifactMomentById.get(artifactId)?.version ?? null;
	const open =
		liveWorkspaceDocuments.find(
			(document) => document.artifactId === artifactId,
		)?.versionNumber ?? null;
	if (row === null) return open;
	return open === null ? row : Math.max(row, open);
}

/** The open panel item, by its artifact (or its own id when it is not one); null while the panel is shut or shows its list. */
let openPanelItemId = $derived.by(() => {
	if (!workspaceOpen || !activeWorkspaceDocumentId) return null;
	const active = liveWorkspaceDocuments.find(
		(document) => document.id === activeWorkspaceDocumentId,
	);
	return active?.artifactId ?? activeWorkspaceDocumentId;
});

/** The open Image body drew, changed or emptied its marks. */
function handleMarksChange(
	request: ImageMarksRequest | null,
	origin?: { history: true },
) {
	if (!request) {
		heldMarks = null;
		return;
	}
	const active = liveWorkspaceDocuments.find(
		(document) => document.id === activeWorkspaceDocumentId,
	);
	const artifactId = active?.artifactId;
	if (!active || !artifactId) return;
	const held = heldMarks;
	const sameFile =
		held?.artifactId === artifactId && held.imageFileId === request.imageFileId;
	const name = active.title || active.filename || "";
	const moved: ComposerMarks = {
		...request,
		artifactId,
		name,
		version: origin?.history
			? null
			: sameFile && held
				? held.version
				: latestVersionOf(artifactId),
	};
	const { displaced } = marksAfterDrawing(held, moved);
	heldMarks = moved;
	if (displaced) {
		showToast({
			type: "success",
			message: $t("artifacts.image.panel.marksMoved", { name }),
			actionLabel: $t("common.undo"),
			onAction: () => {
				heldMarks = marksAfterUndo(heldMarks, moved, displaced);
			},
		});
	}
}

/** An attached photo, opened from its composer tile. */
function openComposerAttachment(artifact: {
	id: string;
	name: string;
	mimeType?: string | null;
}) {
	void openArtifactFromChat({
		id: `artifact:${artifact.id}`,
		source: "knowledge_artifact",
		filename: artifact.name,
		title: artifact.name,
		mimeType: artifact.mimeType ?? null,
		artifactId: artifact.id,
		conversationId: data.conversation.id,
	});
}

/** From the panel back to the composer: on a phone the panel was covering it. */
function handleMarksContinue() {
	closeWorkspace();
	composerTypingRequest += 1;
}

$effect(() => {
	const held = heldMarks;
	if (!held) return;
	const now = { version: latestVersionOf(held.artifactId) };
	if (marksOutdated(held, now)) untrack(() => (heldMarks = null));
});

/** The boxes the panel shows: the held marks, on their own item only (the body matches the file). */
let panelMarks = $derived(
	heldMarks && openPanelItemId === heldMarks.artifactId
		? {
				...marksRequest(heldMarks),
				keepOnOtherFile: heldMarks.version === null,
			}
		: null,
);

/**
 * A take a card's Another or Try again just started, and the chat it belongs
 * to. The take's end is streamed while it is being made (the 750/2500 ms poll
 * is the fallback), so a picture that lands while nobody is in a turn settles
 * at once. Nothing of a chat we leave may keep a stream open.
 */
type ImageTakeWait = { conversationId: string; close: () => void };

const imageTakeWaits = new Set<ImageTakeWait>();

function waitForImageTakeToSettle(
	conversationId: string,
	takeId: string,
): void {
	const controller = new AbortController();
	const wait: ImageTakeWait = {
		conversationId,
		close: () => {
			imageTakeWaits.delete(wait);
			controller.abort();
		},
	};
	imageTakeWaits.add(wait);
	// The helper never rejects and never throws: a channel that cannot open
	// leaves the poll to settle the card.
	void awaitImageTakeSettled(conversationId, takeId, {
		signal: controller.signal,
		onSettled: () => {
			imageTakeWaits.delete(wait);
			void hydrateConversationImageCards(conversationId);
		},
	});
}

/** Closes the take channels of one chat, or of every chat. */
function closeImageTakeWaits(conversationId?: string): void {
	for (const wait of [...imageTakeWaits]) {
		if (!conversationId || wait.conversationId === conversationId) {
			wait.close();
		}
	}
}

let imageTakeWaitConversationId: string | null = null;
$effect(() => {
	const conversationId = data.conversation?.id ?? null;
	if (conversationId === imageTakeWaitConversationId) return;
	// A subscription belongs to the chat that started it, never to the next one.
	closeImageTakeWaits();
	imageTakeWaitConversationId = conversationId;
});

onDestroy(() => closeImageTakeWaits());

/**
 * What a picture card's buttons ask for (plan 2b T2). Each goes through
 * `client/api/images.ts` and reads the detail back, so the card shows what
 * the server did; a failure says so in a toast and rejects, so the card can
 * take back what it showed at once (Another's tile).
 */
async function handleImageAction(
	action: ImageCardAction,
): Promise<ImageCardActionResult> {
	const conversationId = data.conversation.id;
	const card = (artifactId: string) =>
		imageCards.find((candidate) => candidate.artifactId === artifactId);
	const openImage = (artifactId: string, history: boolean) => {
		const title = card(artifactId)?.title ?? "";
		void openArtifactFromChat({
			id: `artifact:${artifactId}`,
			source: "knowledge_artifact",
			filename: title,
			title,
			mimeType: null,
			artifactId,
			conversationId,
			kind: "image",
		}).then(() => {
			if (history) artifactHistoryOpen = true;
		});
	};
	try {
		switch (action.type) {
			case "another": {
				const { takeId } = await anotherImageTake(
					action.cardId,
					conversationId,
				);
				// The take may settle outside a turn: hear its end, so the card
				// settles at once instead of on the poll tick.
				waitForImageTakeToSettle(conversationId, takeId);
				void refreshConversationFiles();
				return { takeId };
			}
			case "use":
				await useImageTake(action.takeId, conversationId);
				break;
			case "stop":
				await stopImageTake(action.takeId, conversationId);
				break;
			case "retry":
				await retryImageTake(action.takeId, conversationId);
				waitForImageTakeToSettle(conversationId, action.takeId);
				break;
			case "download":
				await startAuthenticatedDownload(
					imageFileUrl(action.fileId, { download: true, conversationId }),
				);
				return undefined;
			case "history":
				openImage(action.artifactId, true);
				return undefined;
			case "open":
				openImage(action.artifactId, false);
				return undefined;
			case "attach":
				attachPicture({
					imageFileId: action.fileId,
					name: action.name,
					at: action.at,
				});
				return undefined;
		}
		// Read back whatever the poll is doing: Use this on a settled card has no poll.
		void refreshConversationFiles();
		return undefined;
	} catch (error) {
		showToast({
			type: "error",
			message: get(t)("artifacts.take.actionFailed"),
		});
		throw error;
	}
}

/**
 * What a video card's buttons ask for (video plan, slice 3b). Each goes
 * through `client/api/images.ts` and reads the chat back, so the card shows
 * what the server did; a failure says so in a toast and rejects, so the card
 * can take back what it showed at once (Another's pressed state). Download and
 * Open belong to the card itself and never come here.
 */
async function handleVideoAction(
	action: VideoCardAction,
): Promise<VideoCardActionResult> {
	const conversationId = data.conversation.id;
	try {
		const result = await sendVideoCardAction(action, conversationId);
		// Read back whatever the poll is doing: Stop and Try again change a take
		// the server owns, and Another queues one with no turn to hear it.
		void refreshConversationFiles();
		return result;
	} catch (error) {
		// The same shared "that didn't work" sentence the picture card's actions
		// use; it names neither kind.
		showToast({
			type: "error",
			message: get(t)("artifacts.take.actionFailed"),
		});
		throw error;
	}
}

/**
 * A chat card's or file row's Open: find out first that the item is still
 * there. If the server has no such item any more (deleted in another tab) the
 * card flips to its deleted state — an artifact by its own 404, a produced
 * file by reading the conversation detail back, which then says its job's
 * files are gone — and the panel does not open. Any other failure (offline, a
 * 5xx) lets the panel try, which shows its own state.
 */
async function openArtifactFromChat(
	document: DocumentWorkspaceItem,
	options: {
		preservePresentation?: boolean;
		presentation?: "docked" | "expanded";
	} = {},
) {
	let target = document;
	if (
		document.source === "chat_generated_file" &&
		document.previewUrl &&
		!(await chatFileStillExists(document.previewUrl))
	) {
		const detail = await readConversationDetail(data.conversation.id).catch(
			() => null,
		);
		if (detail) applyConversationDetailMetadata(detail);
		announceItemGone("file");
		return;
	}
	if (document.artifactId && document.kind && document.kind !== "file") {
		try {
			const opened = await fetchArtifact(
				document.artifactId,
				data.conversation.id,
			);
			// The item says which conversation made it: a fork's card can name its
			// parent's Document, and Delete is offered only on what this chat made.
			target = {
				...document,
				conversationId:
					opened.artifact.conversationId ?? document.conversationId,
			};
		} catch (error) {
			if (error instanceof ApiError && error.status === 404) {
				// Gone — or only out of this chat's reach (its chat became incognito,
				// say)? The read answers 404 for both; the server can tell them apart.
				const detail = await readConversationDetail(data.conversation.id).catch(
					() => null,
				);
				if (detail?.unreachableArtifactIds?.includes(document.artifactId)) {
					applyConversationDetailMetadata(detail);
					handleArtifactUnreachable(document.artifactId);
					announceItemUnreachable();
					return;
				}
				handleArtifactDeleted(document.artifactId);
				announceItemGone(document.kind);
				return;
			}
		}
	}
	openWorkspaceDocument(target, options);
}

/**
 * Regenerate on a deleted Document or App card: the server makes it again from
 * the arguments the model gave `create_artifact` (kept on the message), under
 * the id the card already carries — so once conversation detail is read back
 * the card is a card again, with no rewriting. A refusal because nothing was
 * kept says so on the card; any other failure says so in a toast and leaves
 * Regenerate there to try again.
 */
async function handleRegenerateArtifact(artifactId: string) {
	if (regeneratingArtifactIds.includes(artifactId)) return;
	regeneratingArtifactIds = [...regeneratingArtifactIds, artifactId];
	try {
		const result = await regenerateDeletedArtifact(
			data.conversation.id,
			artifactId,
		);
		if (result.ok) {
			deletedArtifactIds = deletedArtifactIds.filter((id) => id !== artifactId);
			const detail = await readConversationDetail(data.conversation.id).catch(
				() => null,
			);
			if (detail) applyConversationDetailMetadata(detail);
			showToast({
				type: "success",
				message: get(t)("artifacts.deleted.regenerated", {
					title: result.title,
				}),
			});
		} else if (result.reason === "no_stored_input") {
			unavailableArtifactIds = [...unavailableArtifactIds, artifactId];
		} else if (result.reason === "unreachable") {
			// It was never gone: an item still holds this id, out of this chat's
			// reach. Say where it was made, and stop offering to make it again.
			handleArtifactUnreachable(artifactId);
		} else {
			showToast({
				type: "error",
				message: get(t)("artifacts.deleted.regenerateFailed"),
			});
		}
	} finally {
		regeneratingArtifactIds = regeneratingArtifactIds.filter(
			(id) => id !== artifactId,
		);
	}
}

function closeWorkspace() {
	const result = reduceWorkspaceClose(
		workspaceDocuments,
		activeWorkspaceDocumentId,
	);
	workspaceDocuments = result.documents;
	activeWorkspaceDocumentId = result.activeDocumentId;
	workspaceOpen = result.isOpen;
	workspacePresentation = "docked";
	artifactListOpen = false;
	// The panel's own close control (× or Escape) is about to leave the DOM,
	// which would otherwise drop focus to <body> and strand a keyboard user
	// at the top of the page. The count button is a stable landing spot
	// whenever it exists, regardless of what actually opened this panel
	// instance. On a phone the floating pill stays mounted but is `hidden`
	// while the panel is open, so focus it after the render that takes the
	// attribute away (before it, the ref exists but the element is not
	// focusable) instead of when the state flips.
	void tick().then(() => {
		artifactCountButtonEl?.focus();
		artifactCountButtonCompactEl?.focus();
	});
}

// The browser's Back and Forward close and reopen the panel's layers one at a time
// (FB-5, ruling 77: F7). `panelLayer` is what the panel shows, `applyPanelLayer`
// the one way the history puts it somewhere (through the same functions a click
// uses, never the flags), and `client/panel-history.ts` plans the entries.
let panelLayer = $derived.by<PanelLayer | null>(() => {
	if (!isArtifactPanelOpen) return null;
	if (artifactListOpen) return { kind: "list" };
	const itemId = activeWorkspaceDocument?.id ?? workspaceDocuments[0]?.id;
	if (!itemId) return null;
	return artifactHistoryOpen
		? { kind: "item", itemId, history: true }
		: { kind: "item", itemId };
});

function applyPanelLayer(layer: PanelLayer | null) {
	if (layer?.kind === "list") {
		artifactHistoryOpen = false;
		openArtifactList();
		return;
	}
	if (layer?.kind === "item") {
		const known =
			workspaceDocuments.some((entry) => entry.id === layer.itemId) ||
			availableWorkspaceDocumentsWithArtifacts.some(
				(entry) => entry.id === layer.itemId,
			);
		if (known) {
			// History is the panel's to open and close (it flushes the body first and
			// loads its own chunk): the wish goes down as a prop, and what the panel did
			// comes back through `onHistoryOpenChange`.
			artifactHistoryOpen = layer.history === true;
			selectWorkspaceDocument(layer.itemId);
			return;
		}
		// The item is gone since the entry was made: the panel shows what is left.
		if (artifactWorkspaceItems.length > 0) {
			artifactHistoryOpen = false;
			openArtifactList();
			return;
		}
	}
	artifactHistoryOpen = false;
	if (isArtifactPanelOpen) closeWorkspace();
}

const panelHistory = createPanelHistory({
	current: () => panelLayer,
	apply: applyPanelLayer,
	push: (entry) => pushState("", panelPageState(entry)),
	replace: (entry) => replaceState("", panelPageState(entry)),
	isThisPage: () =>
		window.location.pathname === `/chat/${data.conversation.id}`,
});

function handleWorkspaceConversationDeleted(conversationId: string) {
	const nextState = reduceWorkspaceDocumentsForDeletedConversation(
		workspaceDocuments,
		conversationId,
		activeWorkspaceDocumentId,
	);
	if (nextState.documents.length === workspaceDocuments.length) return;

	workspaceDocuments = nextState.documents;
	activeWorkspaceDocumentId = nextState.activeDocumentId;
	workspaceOpen = nextState.isOpen;
	if (!nextState.isOpen) {
		workspacePresentation = "docked";
	}
}

function handleWorkspaceConversationDeletedEvent(event: Event) {
	const conversationId = (event as CustomEvent<{ conversationId?: unknown }>)
		.detail?.conversationId;
	if (typeof conversationId !== "string") return;
	handleWorkspaceConversationDeleted(conversationId);
}

// The conversation in which one particular message was brought into view for
// the reader — a search result, a jump to a document's source. The thread
// must not pull the view away from it (MessageArea's `showingLinkedMessage`).
let linkedMessageConversationId = $state<string | null>(null);
// Counts the jumps, so only the latest one ends the linked-message state.
let linkedMessageJumps = 0;

/**
 * Resolves once `element` has held still on screen for `stillFrames` frames
 * in a row, or after two seconds of a thread that keeps moving.
 */
function whenStillOnScreen(
	element: HTMLElement | null,
	stillFrames: number,
): Promise<void> {
	return new Promise((resolve) => {
		if (!element) {
			resolve();
			return;
		}
		let lastTop = element.getBoundingClientRect().top;
		let still = 0;
		let frames = 0;
		const step = () => {
			const top = element.getBoundingClientRect().top;
			still = Math.abs(top - lastTop) < 1 ? still + 1 : 0;
			lastTop = top;
			frames += 1;
			if (still >= stillFrames || frames >= 120) {
				resolve();
				return;
			}
			requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	});
}

/** The rects a jump is aimed with, read once from the message and its thread. */
function jumpInputFor(target: HTMLElement, scroller: HTMLElement) {
	const scrollerRect = scroller.getBoundingClientRect();
	const targetRect = target.getBoundingClientRect();
	return {
		targetTop: targetRect.top,
		targetHeight: targetRect.height,
		containerTop: scrollerRect.top,
		containerHeight: scroller.clientHeight,
		gap: MESSAGE_JUMP_GAP_PX,
	};
}

/** Aims the one thread scroller; smooth, as a linked message has always been. */
function scrollThreadBy(scroller: HTMLElement, offset: number) {
	if (typeof scroller.scrollBy === "function") {
		scroller.scrollBy({
			top: offset,
			behavior: prefersReducedMotion() ? "instant" : "smooth",
		});
	} else {
		scroller.scrollTop += offset;
	}
}

async function focusMessage(messageId: string) {
	const conversationId = data.conversation.id;
	const jump = ++linkedMessageJumps;
	const isCurrentJump = () =>
		jump === linkedMessageJumps &&
		linkedMessageConversationId === conversationId;
	linkedMessageConversationId = conversationId;
	await tick();
	const target = document.getElementById(`message-${messageId}`);
	// Replies render their markdown after the thread first paints; the
	// message moves until what is above it has its height, and a scroll
	// issued before then lands short of it.
	await whenStillOnScreen(target, 5);
	if (!isCurrentJump()) return;
	// The same rule as a jump from the Chat Scroller (W2): the message's first
	// line at the top of the reading area, a small gap under its edge, never the
	// middle of a long answer. `jumpOffset` owns the arithmetic; the view is
	// still the one `.scroll-container` MessageArea owns, and the page only aims
	// it at a message the person asked to see (a search result, a document's
	// source). Keep the smooth scroll a linked message has always had.
	const scroller = target?.closest<HTMLElement>(".scroll-container") ?? null;
	if (target && scroller) {
		scrollThreadBy(scroller, jumpOffset(jumpInputFor(target, scroller)));
	}
	// The page drives the view only until the message has come to rest on
	// screen (ten still frames outlast a smooth scroll's start). After that
	// the view is the reader's, and a later reply, or "jump to latest", may
	// hold the latest message in view again.
	await whenStillOnScreen(target, 10);
	if (!isCurrentJump()) return;
	// A still target is not a promise that nothing above it will grow: on a
	// loaded machine markdown or late layout can land after the aim was taken,
	// and the message comes to rest below the gap (measured: 142 px short in a
	// gate run). Measure once more at rest and apply what is left. One
	// correction only — the next measurement is not acted on even if a frame
	// moved again, so this can never loop.
	if (target && scroller) {
		const correction = remainingJumpOffset(jumpInputFor(target, scroller));
		if (correction !== null) {
			scrollThreadBy(scroller, correction);
			await whenStillOnScreen(target, 10);
		}
	}
	if (isCurrentJump()) linkedMessageConversationId = null;
}

/**
 * History's "From the chat": the message that made a version, scrolled to and
 * flashed. Where the open panel covers the chat (below the desktop breakpoint) it
 * closes first, so the message is what the reader sees.
 */
async function handleShowChatMessage(messageId: string) {
	if (window.matchMedia("(max-width: 767.98px)").matches) closeWorkspace();
	await focusMessage(messageId);
	const target = document.getElementById(`message-${messageId}`);
	if (!target) return;
	target.classList.add("history-flash");
	setTimeout(() => target.classList.remove("history-flash"), 900);
}

async function handleJumpToWorkspaceSource(document: DocumentWorkspaceItem) {
	const conversationId = document.originConversationId;
	const assistantMessageId = document.originAssistantMessageId;
	if (!(conversationId && assistantMessageId)) return;

	if (conversationId === data.conversation.id) {
		await focusMessage(assistantMessageId);
		return;
	}

	await goto(
		buildChatSourceMessageHref({
			conversationId,
			assistantMessageId,
		}),
	);
}

function getActiveWorkspaceArtifactId(): string | undefined {
	if (!workspaceOpen || !activeWorkspaceDocumentId) {
		return undefined;
	}

	const activeDocument =
		workspaceDocuments.find(
			(document) => document.id === activeWorkspaceDocumentId,
		) ?? null;
	return activeDocument?.artifactId ?? undefined;
}

function setSelectedPersonalityId(id: string | null) {
	selectedPersonalityId = id;
	setConversationPersonalitySelection(data.conversation.id, id);
}

function applyConversationModelSelection(
	conversationId: string,
	profileDefault: ModelId,
) {
	setSelectedModel(
		getConversationModelSelection(conversationId, profileDefault),
	);
}

function setSelectedConversationModelId(modelId: ModelId) {
	setSelectedModel(modelId);
	setConversationModelSelection(data.conversation.id, modelId);
}

/**
 * Whether this chat is opened to send the landing page's first message, which the
 * landing left in this tab for it (`maybeSendPendingInitialMessage` sends it a frame
 * after the chat is on screen). Until it has gone, the draft the server holds for the
 * chat is the landing composer's own copy of that message: the landing deletes it as
 * it sends, but loads this page in the same breath, and the browser can drop that
 * request with the page before it leaves (production, 2026-11-07: no delete reached
 * the server). None of it may reach this composer, which would show the words already
 * sent; the send deletes it (`clearDraft`).
 */
function opensWithLandingMessage(conversationId: string): boolean {
	return browser && hasPendingConversationMessage(conversationId);
}

// The chat the landing page's first message is on its way into, from the chat's
// arrival until `maybeSendPendingInitialMessage` has sent it or found nothing to send.
// A read of the chat asked meanwhile says nothing about the draft
// (`hydrateConversationDetail`): what it could carry is the landing's copy.
let landingMessageOnItsWay: string | null = null;

function maybeSendPendingInitialMessage() {
	const conversationId = data.conversation.id;
	const handOffEnded = () => {
		if (landingMessageOnItsWay === conversationId)
			landingMessageOnItsWay = null;
	};
	if (
		typeof window === "undefined" ||
		isSending ||
		(data.messages?.length ?? 0) > 0
	) {
		handOffEnded();
		return;
	}

	const pendingDraft = consumePendingConversationMessage(conversationId);
	// Clean up bootstrap URL param so refreshes don't replay the loading state.
	// Defer the history mutation to avoid triggering page-store updates during the
	// initial $effect flush, which can race with keyed-each reconciler state.
	if (browser && page.url.searchParams.get("view") === "bootstrap") {
		requestAnimationFrame(() => {
			const url = new URL(page.url);
			url.searchParams.delete("view");
			replaceState(url, page.state);
		});
	}
	if (!pendingDraft?.message.trim()) {
		handOffEnded();
		initialStreamPending = false;
		return;
	}
	// Show loading state until streaming actually starts
	initialStreamPending = true;
	if (pendingDraft.modelId) {
		setSelectedConversationModelId(pendingDraft.modelId);
	}
	setSelectedPersonalityId(pendingDraft.personalityProfileId ?? null);
	// Issue 7.4 fix pass — the landing-page-to-conversation bootstrap send
	// calls handleSend() directly, never through MessageInput's UI at all, so
	// it never went through any cloud-warning check even before this pass
	// (it predates 7.4). Gated here for the same reason as the other direct
	// normalChatRuntime.send() callers. This send fires moments after mount
	// (via a requestAnimationFrame in resetState), which used to race
	// MessageInput's own on-mount capability fetch: `composerActiveCapabilities`
	// could still be its empty initial value here, making the gate under-warn
	// on a brand-new conversation's very first message — the canonical moment
	// Option-C exists for. `ensureCloudWarningAcked` now closes that race by
	// awaiting the capability fetch itself before deciding (see its own
	// comment above), so this call site no longer needs special handling.
	void (async () => {
		try {
			const proceed = await prepareTurn();
			if (!proceed) {
				// Cancel on the cloud-connector warning, or any other gate that says
				// no: nothing was sent, and the words came out of the landing page's
				// composer and live in no other place. They go back into the composer
				// of the chat they were consumed for, joined behind anything typed
				// since — and `restorePayloadToDraft` drops them when the page has
				// moved to another chat meanwhile, so they never join that chat's
				// draft. This chat stops saying it is starting a conversation it never
				// started (`showInitialLoading`).
				restorePayloadToDraft({
					...pendingDraft,
					// The files were uploaded before the hand-off, so these are the
					// same already-uploaded artifacts the message carried. They come
					// back ready because the composer must not paint a readiness
					// error over them; the server's send gate (`checkTurnInputs` →
					// `validateAttachmentReadiness`) stays the authority that waits
					// for extraction before a turn runs.
					pendingAttachments: pendingDraft.attachments.map((artifact) => ({
						artifact,
						promptReady: true,
					})),
					// The captured id, not `data.conversation.id`: the gate awaits
					// the capability load and the person's answer with the page live,
					// and a switch meanwhile must not stamp these words with the chat
					// now on screen.
					conversationId,
					linkedSources: pendingDraft.linkedSources ?? [],
					pendingSkill: pendingDraft.pendingSkill ?? null,
					markedPicture: pendingDraft.markedPicture ?? undefined,
				});
				initialStreamPending = false;
				return;
			}
			// Sends at once: the draft is cleared and its delete is out (`clearDraft`)
			// before this returns.
			handleSend(
				{
					...pendingDraft,
					markedPicture: pendingDraft.markedPicture ?? undefined,
					pendingAttachments: [],
				},
				false,
				false,
				true,
			);
		} finally {
			handOffEnded();
		}
	})();
}

function resetState() {
	for (const controller of evidencePollControllers.values()) {
		controller.abort();
	}
	evidencePollControllers.clear();
	messageUsageRefresher.clear();
	usageMetadataEpoch += 1;
	normalChatRuntime.reset();
	messages.set(data.messages ?? []);
	hasPersistedMessages = (data.messages?.length ?? 0) > 0;
	// The bounded window of the chat now on screen, and no page of older
	// messages left over from the one that was.
	hasMoreMessages = data.hasMoreMessages ?? false;
	loadingOlderMessages = false;
	olderMessagesFailed = false;
	olderMessagesPrependVersion = 0;
	sendError = null;
	isSending = false;
	editingMessage = null;
	composerPictures = [];
	composerPictureOrder = [];
	composerDraftTakeoverVersion = 0;
	// Boxes drawn in this chat before a reload come back with its composer.
	heldMarks = readComposerMarks(data.conversation.id);
	heldMarksConversationId = data.conversation.id;
	titleGenerationTriggered = false;
	selectedPersonalityId = getConversationPersonalitySelection(
		data.conversation.id,
		data.userPersonality ?? null,
	);
	const lastAssistantModel = data.messages
		?.slice()
		.reverse()
		.find((m) => m.role === "assistant" && m.modelId)?.modelId;
	applyConversationModelSelection(
		data.conversation.id,
		(lastAssistantModel ?? data.userModel ?? "model1") as ModelId,
	);
	contextStatus = data.contextStatus ?? null;
	attachedArtifacts = data.attachedArtifacts ?? [];
	taskState = data.taskState ?? null;
	// The composer is given this chat's draft, whatever it held before: the saved
	// one, or newer words this tab still holds for the chat (`arrivalDraftOf`). Not
	// the saved one when the chat is opened to send the landing page's first message:
	// that is the landing's copy of the message (`opensWithLandingMessage`).
	landingMessageOnItsWay = opensWithLandingMessage(data.conversation.id)
		? data.conversation.id
		: null;
	const arrivalDraft = arrivalDraftOf(
		data.conversation.id,
		landingMessageOnItsWay ? null : (data.draft ?? null),
		pendingDraftSave(data.conversation.id),
	);
	setConversationDraft(arrivalDraft);
	heldDraft = arrivalDraft;
	forkOrigin = data.forkOrigin ?? null;
	triggerForkOpeningTransition();
	generatedFiles = data.generatedFiles ?? [];
	fileProductionJobs = data.fileProductionJobs ?? [];
	artifacts = data.artifacts ?? [];
	imageCards = data.imageCards ?? [];
	videoCards = data.videoCards ?? [];
	deletedArtifactIds = data.deletedArtifactIds ?? [];
	unreachableArtifactIds = data.unreachableArtifactIds ?? [];
	atlasJobs = data.atlasJobs ?? [];
	pendingWrites = data.pendingWrites ?? [];
	// The next chat's questions, and nothing of the last one's: a question read for the
	// chat that was left, or an answer that was going out, must not reach this one.
	questions = [...(data.questions ?? [])];
	askActionState = {};
	answersOnTheirWay.clear();
	chatReadForQuestion.clear();
	questionsReads += 1;
	contextCompressionMarkers = data.contextCompressionSnapshots ?? [];
	conversationStatus = data.conversation.status ?? "open";
	totalCostUsdMicros = data.totalCostUsdMicros ?? null;
	totalTokens = data.totalTokens ?? null;
	detailMetadataEpoch = 0;
	restorePersistedWorkspaceState();
	bootstrapMode = data.bootstrap ?? false;
	sidecarPending = data.sidecarPending ?? false;
	hydratingConversation = false;
	suppressHydration = false;
	forkingMessageId = null;
	linkedMessageConversationId = null;
	draftPersistence.clear();
	currentConversationId.set(data.conversation.id);
	// Defer pending-message send to avoid state-cascade during hydration
	if (typeof window !== "undefined") {
		requestAnimationFrame(() => {
			maybeSendPendingInitialMessage();
		});
	}
	if (bootstrapMode || sidecarPending) {
		void hydrateConversationDetail(data.conversation.id);
	}
}

// R1 (ADR-0060, defect 2) — this used to refuse to run while a turn was
// active (`|| normalChatRuntimeActive`), which was the hole: navigating
// `/chat/A` -> `/chat/B` while A was still streaming left A's turn running
// against this same component instance, its callbacks writing streamed
// text, evidence, activity, and hydration through `data.conversation.id`,
// which had already become B's id. The reset must run unconditionally on
// every conversation switch — `resetState()` calls `normalChatRuntime.reset()`
// first, which detaches the transport immediately, before anything below
// swaps in B's fresh state. (The runtime also tags every turn with the
// conversation it started in and drops any write whose conversation is no
// longer current — see `isTurnConversationActive` in
// normal-chat-client-turn-runtime.ts — as a second, independent guard for
// the same defect.)
$effect(() => {
	if (!data?.conversation?.id) {
		return;
	}
	if (data.conversation.id !== prevConversationId) {
		if (prevConversationId) {
			watchTitleOfUnfinishedTurn(prevConversationId);
			// What the composer holds was typed in the chat that is left, and stays
			// with it. A message queued behind a running reply joins that chat's draft
			// first (`resetState` drops the queue), then a save still waiting out its
			// 400 ms goes now, for that chat (it names its chat; `resetState` is about
			// to drop whatever is waiting), and then the composer empties for the next.
			saveQueuedTurnInDraftOf(prevConversationId);
			void draftPersistence.flush();
			composerResetRequest += 1;
		}
		prevConversationId = data.conversation.id;
		resetState();
	}
});

// The panel's entries in the browser's history follow the panel (FB-5, F7). After
// the reset above: a switch to another chat is an arrival, where what the entry
// the browser is on says wins over what this tab remembered of that chat's panel.
onMount(() => panelHistory.start());
$effect(() => {
	void panelLayer;
	untrack(() => panelHistory.sync());
});
$effect(() => {
	void data.conversation.id;
	untrack(() => panelHistory.arrive());
});

// Declared after the reset above so that it runs after it: resetState()
// ends any linked-message state, and on a direct load both run in the same
// flush.
//
// The navigation whose ?focus_message= has been acted on. page.url keeps the
// parameter for the whole visit (replaceState below rewrites the address
// bar and page.state, not page.url), so without this every change to the
// messages — each streamed token — would scroll back to the linked message.
let focusedFromUrl: URL | null = null;

async function navigateToSourceMessage(
	url: URL,
	messageId: string,
	conversationId: string,
) {
	const isCurrent = () =>
		page.url === url && data.conversation.id === conversationId;
	const result = await loadLinkedMessage({
		targetId: messageId,
		isCurrent,
		messageIds: () => get(messages).map((message) => message.id),
		hasMore: () => hasMoreMessages,
		loadOlder: async () => {
			await handleLoadOlderMessages();
			if (isCurrent() && olderMessagesFailed)
				throw new Error("Source pagination failed");
		},
	});
	if (!isCurrent() || result === "cancelled") return;
	if (result === "retryable") {
		focusedFromUrl = null;
		showToast({
			type: "error",
			message: get(t)("memoryNew.loadFailed"),
			actionLabel: get(t)("common.tryAgain"),
			onAction: () => {
				if (isCurrent()) {
					focusedFromUrl = url;
					void navigateToSourceMessage(url, messageId, conversationId);
				}
			},
		});
		return;
	}
	if (result === "unavailable") {
		showToast({
			type: "error",
			message: get(t)("memoryNew.sourceUnavailable"),
		});
		return;
	}
	await handleShowChatMessage(messageId);
	if (!isCurrent()) return;
	requestAnimationFrame(() => {
		if (isCurrent()) replaceState(clearChatFocusMessageParam(url), page.state);
	});
}
$effect(() => {
	const url = page.url;
	const conversationId = data.conversation.id;
	const messageId = getChatFocusMessageIdFromUrl(url);
	if (!messageId || url === focusedFromUrl) return;
	focusedFromUrl = url;
	untrack(() => {
		void navigateToSourceMessage(url, messageId, conversationId);
	});
});

function recoverVisiblePageActivity() {
	if (document.visibilityState !== "visible") return;
	normalChatRuntime.handleVisibilityVisible();
	const target = getChatFocusMessageIdFromUrl(page.url);
	if (target && focusedFromUrl !== page.url) {
		focusedFromUrl = page.url;
		void navigateToSourceMessage(page.url, target, data.conversation.id);
	}

	// Recover evidence for any messages with pending status
	recoverPendingEvidence();
}

function handleVisibilityChange() {
	recoverVisiblePageActivity();
}

function recoverPendingEvidence() {
	const currentMessages = $messages;
	for (const message of currentMessages) {
		if (
			message.role === "assistant" &&
			message.evidencePending &&
			!message.evidenceSummary
		) {
			void pollMessageEvidence(message.id);
		}
	}
}

function applyConversationDetailMetadata(
	detail: Awaited<ReturnType<typeof fetchConversationDetail>>,
) {
	markDetailMetadataFreshnessBoundary();
	contextStatus = detail.contextStatus ?? contextStatus;
	taskState = detail.taskState ?? taskState;
	if (detail.generatedFiles) {
		generatedFiles = [...detail.generatedFiles];
	}
	if (detail.fileProductionJobs) {
		fileProductionJobs = [...detail.fileProductionJobs];
	}
	if (detail.artifacts) {
		artifacts = [...detail.artifacts];
	}
	if (detail.imageCards) {
		imageCards = [...detail.imageCards];
	}
	if (detail.videoCards) {
		videoCards = [...detail.videoCards];
	}
	if (detail.deletedArtifactIds) {
		deletedArtifactIds = [...detail.deletedArtifactIds];
	}
	if (detail.unreachableArtifactIds) {
		unreachableArtifactIds = [...detail.unreachableArtifactIds];
	}
	if (detail.atlasJobs) {
		atlasJobs = [...detail.atlasJobs];
	}
	if (detail.contextCompressionSnapshots) {
		contextCompressionMarkers = [...detail.contextCompressionSnapshots];
	}
	applyConversationUsage(detail);
	// Issue 7.5 — pending writes aren't part of ConversationDetail (dedicated
	// endpoint, see +page.ts), so both callers of this function (the
	// non-streaming polling fallback and the post-timeout persisted-data
	// reload) get their pending-write cards refreshed here too. So do the
	// questions Alfy asked, which are rows of their own as well.
	void refreshPendingWrites();
	void refreshQuestions();
}

/**
 * A file was made outside a turn (a board's picture, kept as a File): read what
 * this chat made again, so the panel's list, the count and the card under the
 * reply it hangs from show it at once instead of at the next read of the chat.
 */
async function refreshConversationFiles() {
	const conversationId = data.conversation.id;
	const detail = await readConversationDetail(conversationId).catch(() => null);
	// The person may have opened another chat while this was read (a picture
	// card's button, then a sidebar click): its answer belongs to the chat it
	// was asked for, never to the one now shown (hydrateConversationDetail's rule).
	if (
		!detail ||
		conversationId !== data.conversation.id ||
		detail.conversation?.id !== conversationId
	) {
		return;
	}
	applyConversationDetailMetadata(detail);
}

let questionsReads = 0;

/** A read of the questions that has not answered by now is given up: what waits on one (polling for a reply, an answer that was refused) does not hang on a stalled connection. */
const QUESTIONS_READ_MAX_MS = 5000;

/**
 * Reads the chat's questions again ("Ask me first"). Like the pending writes, the
 * latest read wins: a read that was out when a newer one began, when an answer was
 * taken up (`answerAccepted`) or when the person moved to another chat is dropped, so
 * an older answer of the server can never lay a question that has moved on back over
 * it. Returns the list it applied, or null when the read failed, ran out of time or
 * was dropped: best-effort, as for the pending writes, since the page still works with
 * the list it has and the next read (the end of a turn, a read of the chat, a full
 * load) brings it back in step.
 */
async function refreshQuestions(): Promise<AskQuestionDto[] | null> {
	questionsReads += 1;
	const read = questionsReads;
	const conversationId = data.conversation.id;
	const fresh = await withinOrNull(
		fetchConversationQuestions(conversationId),
		QUESTIONS_READ_MAX_MS,
	);
	if (
		!fresh ||
		read !== questionsReads ||
		conversationId !== data.conversation.id
	) {
		return null;
	}
	questions = fresh;
	readChatForQuestionsWithoutRow();
	return fresh;
}

/**
 * A read that brings a question waiting on a row the page does not hold (the job poll
 * of a picture or an Atlas run, a read of the files, a pause whose row the list lacks, a
 * question another device asked) has no card to show yet: the card is drawn on that row.
 * The chat is read once for it, so the row and the card appear. Once per question and
 * never in a loop: a chat that does not bring the row (the question's reply was deleted
 * meanwhile) is not read again for it, and the box stays on (`isQuestionOpen`). A turn
 * that runs owns the chat's state (`readChatAfterQuestions` leaves it be), so nothing is
 * marked then and the next read of the questions asks again.
 */
function readChatForQuestionsWithoutRow() {
	if (isSending) return;
	const missing = waitingQuestionsWithoutRow(questions, get(messages)).filter(
		(question) => !chatReadForQuestion.has(question.id),
	);
	if (missing.length === 0) return;
	for (const question of missing) chatReadForQuestion.add(question.id);
	void readChatAfterQuestions();
}

let pendingWritesReads = 0;

async function refreshPendingWrites() {
	// The latest read wins. A hydrate started mid-turn can answer after the read
	// the turn's end started, and its older rows have no message id yet: laid
	// over the newer ones they would take the card off its message.
	pendingWritesReads += 1;
	const read = pendingWritesReads;
	const conversationId = data.conversation.id;
	try {
		const writes = await fetchConversationPendingWrites(conversationId);
		if (
			read === pendingWritesReads &&
			conversationId === data.conversation.id
		) {
			pendingWrites = writes;
		}
	} catch {
		// Best-effort — the page still functions with a stale/empty list; the
		// next successful refresh (turn completion, tool-call hydrate, or a
		// full page reload) will bring it back in sync.
	}
}

async function pollForCompletion(
	placeholderId: string,
	clientUserMessageId: string | null = null,
	attempt = 0,
) {
	const maxAttempts = 60;
	const pollInterval = 2000;

	if (attempt >= maxAttempts) {
		console.info("[CHAT] Polling timeout - checking final state");
		normalChatRuntime.completePollingRecovery();
		void loadPersistedData();
		watchConversationTitle(data.conversation.id);
		return;
	}

	console.info("[CHAT] Polling for completion, attempt:", attempt + 1);
	const conversationId = data.conversation.id;
	const detail = await readConversationDetail(conversationId).catch(() => null);

	if (!detail) {
		setTimeout(
			() =>
				void pollForCompletion(placeholderId, clientUserMessageId, attempt + 1),
			pollInterval,
		);
		return;
	}

	// Get current message IDs to avoid duplicates
	let currentMessageIds: string[] = [];
	messages.update((list) => {
		currentMessageIds = list.map((m) => m.id);
		return list;
	});

	// Find messages that are NOT already in our list and are assistant messages
	const newMessages = detail.messages ?? [];

	// Find NEW assistant messages (ones not already in our list)
	const unseenAssistantMessages = newMessages.filter(
		(m: ChatMessage) =>
			m.role === "assistant" && !currentMessageIds.includes(m.id),
	);
	// "Ask me first": a segment that stopped to ask can have no words at all, only a
	// question of its own, so a row is judged landed (`landedAssistantRow`) against the
	// questions as they are now. They are read once there is a row to judge.
	if (unseenAssistantMessages.length > 0) {
		await refreshQuestions();
		// The person may have moved to another chat while they were read.
		if (conversationId !== data.conversation.id) return;
	}
	const newAssistantMessages = unseenAssistantMessages.filter(
		(m: ChatMessage) => landedAssistantRow(m, questions),
	);

	if (newAssistantMessages.length > 0) {
		// Get the most recent new assistant message
		const newAssistant = newAssistantMessages[newAssistantMessages.length - 1];
		const newAssistantIndex = newMessages.findIndex(
			(message: ChatMessage) => message.id === newAssistant.id,
		);
		const persistedUserMessage =
			newAssistantIndex > 0 &&
			newMessages[newAssistantIndex - 1]?.role === "user"
				? (newMessages[newAssistantIndex - 1] as ChatMessage)
				: null;
		console.info(
			"[CHAT] Completion detected - new assistant message found, content length:",
			newAssistant.content.length,
		);

		// Remove the placeholder
		messages.update((list) => {
			const filtered = list.filter(
				(message) =>
					message.id !== placeholderId &&
					(message.id !== persistedUserMessage?.id ||
						message.id === clientUserMessageId),
			);
			const withPersistedUser =
				clientUserMessageId && persistedUserMessage
					? filtered.map((message) =>
							message.id === clientUserMessageId
								? {
										...persistedUserMessage,
										renderKey:
											message.renderKey ??
											persistedUserMessage.renderKey ??
											clientUserMessageId,
									}
								: message,
						)
					: filtered;
			return [...withPersistedUser, newAssistant];
		});

		normalChatRuntime.completePollingRecovery();

		applyConversationDetailMetadata(detail);
		conversationStatus = detail.conversation?.status ?? conversationStatus;
		maybeTriggerTitleGeneration();

		// Poll for evidence
		if (newAssistant.id) {
			void pollMessageEvidence(newAssistant.id);
		}
		// "Ask me first": the segment that landed stopped to ask. The reply is not over,
		// so what was queued behind it goes back to the draft, as when a Stop ends a turn,
		// and no new turn starts under an open question.
		const pausedToAsk = questions.some(
			(question) =>
				question.assistantMessageId === newAssistant.id &&
				question.status === "waiting",
		);
		if (pausedToAsk) {
			markWaitingForAnswer(true);
			normalChatRuntime.restoreQueuedTurnToDraft();
		} else {
			void normalChatRuntime.drainPostTurnQueue();
		}

		return;
	}

	// Still waiting, poll again
	setTimeout(
		() =>
			void pollForCompletion(placeholderId, clientUserMessageId, attempt + 1),
		pollInterval,
	);
}

/**
 * The thread's one way back into a bounded window's history. `offset` is how
 * many messages are already loaded, counted from the newest end — the
 * endpoint's own semantics — so the page it answers with sits immediately
 * above the oldest message on screen. The answer is in chronological order,
 * the list's own order, and is prepended whole; a message that arrived while
 * the page was out (so the count moved) is dropped rather than drawn twice.
 * The page's control state is the only source of truth: the thread reads it as
 * props and its scroll owner puts the reader's view back by the height added.
 */
let olderMessagesRead: {
	conversationId: string;
	promise: Promise<void>;
} | null = null;
function handleLoadOlderMessages(): Promise<void> {
	const conversationId = data.conversation.id;
	if (olderMessagesRead?.conversationId === conversationId)
		return olderMessagesRead.promise;
	const read = {
		conversationId,
		promise: loadOlderMessagesPage().finally(() => {
			if (olderMessagesRead === read) olderMessagesRead = null;
		}),
	};
	olderMessagesRead = read;
	return read.promise;
}
async function loadOlderMessagesPage() {
	if (!hasMoreMessages) return;
	const conversationId = data.conversation.id;
	const offset = get(messages).length;
	loadingOlderMessages = true;
	olderMessagesFailed = false;
	try {
		const page = await fetchOlderConversationMessages(conversationId, offset);
		// The person moved to another chat while the page was out: its answer
		// belongs to the chat it was asked for, which is no longer on screen.
		if (data.conversation.id !== conversationId) return;
		const current = get(messages);
		const loaded = new Set(current.map((message) => message.id));
		const older = page.messages.filter((message) => !loaded.has(message.id));
		messages.set([...older, ...current]);
		// The endpoint answers for the window it returned: nothing above it means
		// the thread's control has done its job.
		hasMoreMessages = page.hasMoreBefore;
		// Older tool calls carry the same artifact signal the detail carries for
		// the loaded window (a card deleted since, or made in another chat).
		deletedArtifactIds = page.deletedArtifactIds.reduce(
			markArtifactDeleted,
			deletedArtifactIds,
		);
		unreachableArtifactIds = [
			...new Set([...unreachableArtifactIds, ...page.unreachableArtifactIds]),
		];
		olderMessagesPrependVersion += 1;
	} catch {
		if (data.conversation.id === conversationId) olderMessagesFailed = true;
	} finally {
		if (data.conversation.id === conversationId) loadingOlderMessages = false;
	}
}

async function loadPersistedData() {
	console.info("[CHAT] Loading persisted data after polling timeout");
	// The chat this read is for. A switch to another chat while it is out makes its
	// answer another chat's: it writes nothing then (`hydrateConversationDetail`
	// holds to the same rule).
	const conversationId = data.conversation.id;
	hasPersistedMessages = true;
	const detail = await readConversationDetail(conversationId).catch(() => null);
	const stillHere = data.conversation.id === conversationId;
	if (detail && stillHere) {
		messages.set([...(detail.messages ?? [])]);
		// The read replaced the list with the server's window, so the window's
		// own "more before it" answer is the true one again.
		hasMoreMessages = detail.hasMoreMessages ?? false;
		olderMessagesFailed = false;
		applyConversationDetailMetadata(detail);
		forkOrigin = detail.forkOrigin ?? forkOrigin;
		conversationStatus = detail.conversation?.status ?? conversationStatus;
		setConversationDraft(null);
		const pending = consumePendingConversationMessage(conversationId);
		void pending;
	}
	// The recovery state ends whatever the answer was. After a switch the reset
	// that came with it has ended it already, and a turn the next chat has started
	// since owns the state now, which this must not clear.
	if (stillHere || !isSending) {
		normalChatRuntime.completePollingRecovery();
	}
}

async function checkForOrphanedStreamOnMount() {
	await normalChatRuntime.checkForOrphanedStreamOnMount();
}

onMount(() => {
	currentConversationId.set(data.conversation.id);
	requestAnimationFrame(() => {
		const lastAssistantModel = data.messages
			?.slice()
			.reverse()
			.find((m) => m.role === "assistant" && m.modelId)?.modelId;
		applyConversationModelSelection(
			initialConversationId,
			lastAssistantModel ?? initialUserModel,
		);
	});
	triggerForkOpeningTransition();
	document.addEventListener("visibilitychange", handleVisibilityChange);
	window.addEventListener("pageshow", recoverVisiblePageActivity);
	window.addEventListener("focus", recoverVisiblePageActivity);
	window.addEventListener(
		WORKSPACE_CONVERSATION_DELETED_EVENT,
		handleWorkspaceConversationDeletedEvent,
	);
	void checkForOrphanedStreamOnMount();
	void recoverPendingEvidence();
	void fetchPublicPersonalityProfiles()
		.then((p) => (personalityProfiles = p))
		.catch(() => {});
});

// One latest moment everywhere (see `observedArtifactMoments`): a save, an
// Alfy edit, an Undo or a restore anywhere in the panel reaches every surface.
onMount(() =>
	subscribeArtifactChanges((change) => {
		if (change.type === "deleted") {
			handleArtifactDeleted(change.artifactId);
			return;
		}
		if (change.type === "files") {
			if (change.conversationId === data.conversation.id) {
				void refreshConversationFiles();
			}
			return;
		}
		observedArtifactMoments = observeArtifactMoment(
			observedArtifactMoments,
			change.artifactId,
			{
				version: change.version,
				at: change.updatedAt,
				author: change.author,
				kind: change.kind,
			},
		);
	}),
);

onDestroy(() => {
	if (browser) {
		// Leaving an incognito chat leaves nothing of its panel in the tab.
		const { conversationId, incognito } = workspaceConversation;
		if (incognito) {
			discardPersistedWorkspaceDocumentStateOfIncognitoConversation(
				window.sessionStorage,
				conversationId,
			);
		}
		document.removeEventListener("visibilitychange", handleVisibilityChange);
		window.removeEventListener("pageshow", recoverVisiblePageActivity);
		window.removeEventListener("focus", recoverVisiblePageActivity);
		window.removeEventListener(
			WORKSPACE_CONVERSATION_DELETED_EVENT,
			handleWorkspaceConversationDeletedEvent,
		);
	}
	if (forkOpeningTimeout) {
		clearTimeout(forkOpeningTimeout);
		forkOpeningTimeout = null;
	}
	for (const controller of evidencePollControllers.values()) {
		controller.abort();
	}
	evidencePollControllers.clear();
	messageUsageRefresher.clear();

	watchTitleOfUnfinishedTurn(data.conversation.id);
	normalChatRuntime.detach();

	// Leaving the chat page (Home, Settings) takes the queue along too.
	saveQueuedTurnInDraftOf(data.conversation.id);
	void draftPersistence.flush();

	if (
		!hasPersistedMessages &&
		data?.conversation?.id &&
		!hasMeaningfulDraft(
			conversationDraft?.draftText ?? "",
			conversationDraft?.selectedAttachmentIds ?? [],
			conversationDraft?.selectedLinkedSources ?? [],
			conversationDraft?.pendingSkill ?? null,
			conversationDraft?.atlasMode === true,
		)
	) {
		cleanupPreparedConversation({
			conversationId: data.conversation.id,
			removeLocal: removeConversationLocal,
		});
	}
});

/**
 * The one place a read of the chat's picture cards reaches the page's state: a
 * full detail read and the picture-card poll's own `cards` read both write
 * here, so the two can never disagree about where a card goes.
 */
function applyImageCards(cards: ImageCardView[] | undefined) {
	imageCards = cards ?? imageCards;
}

/**
 * The same one place for the chat's video cards: a full detail read and the
 * card poll's own `cards` read both write here, so the two can never disagree
 * about which take a card shows.
 */
function applyVideoCards(cards: VideoCardView[] | undefined) {
	videoCards = cards ?? videoCards;
}

async function hydrateConversationDetail(conversationId: string) {
	if (hydratingConversation) return;
	hydratingConversation = true;
	const requestMetadataEpoch = detailMetadataEpoch;
	const requestDraftEpoch = draftEpoch;
	// Asked while the landing page's first message is on its way here, a read can
	// carry only the landing's copy of that message as the draft.
	const readMaySetDraft = landingMessageOnItsWay !== conversationId;

	try {
		const payload = await readConversationDetail(conversationId);
		if (
			conversationId !== data.conversation.id ||
			payload.conversation?.id !== data.conversation.id
		) {
			return;
		}
		if (!suppressHydration) {
			attachedArtifacts = payload.attachedArtifacts ?? attachedArtifacts;
		}
		const metadataIsFresh = requestMetadataEpoch === detailMetadataEpoch;
		// Wave 2.5 review (F2): a create_artifact/edit_artifact turn's fresh
		// versionNumber/pendingReviewCount must reach the chat card and the panel
		// list row without a reload — ThinkingBlock.svelte's
		// buildEnrichedToolActivityItem derives the card's `preview` from exactly
		// this array. It is applied whichever side of the freshness boundary the
		// answer lands on (polish G2-A): a tool call finishing mid-turn asks for
		// this refresh, and the turn's final stream metadata moves the boundary
		// while it is in flight — but that metadata carries no artifact list, so
		// the answer is still the newest word on it. Nothing goes backwards:
		// versions and edit times only rise (`observedArtifact*`), and an id this
		// browser deleted while the answer was in flight stays deleted (the ids
		// are added to, never replaced).
		artifacts = payload.artifacts ?? artifacts;
		// The picture cards too (plan 2b F4): a take's state only moves forward on
		// the server, and a mid-turn poll is exactly what moves the boundary, so a
		// card's first take would otherwise wait for the next poll.
		applyImageCards(payload.imageCards);
		applyVideoCards(payload.videoCards);
		deletedArtifactIds = (payload.deletedArtifactIds ?? []).reduce(
			markArtifactDeleted,
			deletedArtifactIds,
		);
		unreachableArtifactIds =
			payload.unreachableArtifactIds ?? unreachableArtifactIds;
		if (metadataIsFresh) {
			contextStatus = payload.contextStatus ?? contextStatus;
			taskState = payload.taskState ?? taskState;
			generatedFiles = payload.generatedFiles ?? generatedFiles;
			fileProductionJobs = payload.fileProductionJobs ?? fileProductionJobs;
			atlasJobs = payload.atlasJobs ?? atlasJobs;
			contextCompressionMarkers =
				payload.contextCompressionSnapshots ?? contextCompressionMarkers;
		}
		applyConversationUsage(payload);
		// The draft the read carries is the one from when it was asked: if this
		// page changed the draft since, it says nothing about it (`draftEpoch`).
		if (readMaySetDraft && requestDraftEpoch === draftEpoch && payload.draft) {
			conversationDraft = payload.draft;
			// The composer takes a draft only while it holds no words of its own, and then
			// this is what it holds: a restore joins it instead of replacing a draft that
			// another device saved.
			if (!heldDraft?.draftText.trim()) heldDraft = payload.draft;
		}
		forkOrigin = payload.forkOrigin ?? forkOrigin;
		conversationStatus = payload.conversation?.status ?? conversationStatus;
		bootstrapMode = false;
		sidecarPending = false;

		if (
			!normalChatRuntimeActive &&
			$messages.length === 0 &&
			(payload.messages?.length ?? 0) > 0
		) {
			messages.set(payload.messages ?? []);
			hasMoreMessages = payload.hasMoreMessages ?? false;
			hasPersistedMessages = true;
		}
	} catch {
		// Ignore hydration failures; the optimistic chat flow can continue without it.
	} finally {
		hydratingConversation = false;
	}
	// Issue 7.5 — this is the SAME trigger a completed connection tool call
	// (files/calendar/email/photos) uses to hydrate mid-turn (see
	// shouldHydrateFileProductionJobsOnToolCall in ./_helpers), so a
	// "save"/"send"/etc. write proposal's pending-write card can appear
	// without a dedicated, parallel hydration path. The questions ride with it.
	void refreshPendingWrites();
	void refreshQuestions();
}

/**
 * The card poll's tick: reads the chat's cards alone (the detail's `cards`
 * view — a few KB) and applies them exactly where a full read's `imageCards`
 * and `videoCards` go. It touches nothing else: the message window, artifacts,
 * files, Atlas jobs, cost and compression markers keep what they have, since
 * only the pictures are moving between two of these ticks. A failed read is no
 * reason to leave a picture mid-shimmer, so it falls back to the full detail
 * read once and the normal cadence carries on.
 */
async function hydrateConversationImageCards(conversationId: string) {
	if (hydratingImageCards) return;
	hydratingImageCards = true;
	try {
		const payload = await fetchConversationImageCards(conversationId);
		// The person may have opened another chat while this was read: its
		// answer belongs to the chat it was asked for (hydrateConversationDetail's
		// rule).
		if (
			conversationId !== data.conversation.id ||
			payload.conversationId !== data.conversation.id
		) {
			return;
		}
		applyImageCards(payload.imageCards);
		applyVideoCards(payload.videoCards);
	} catch {
		await hydrateConversationDetail(conversationId);
	} finally {
		hydratingImageCards = false;
	}
}

/** The placeholder's time is the browser's and a job's is the server's: the room the two clocks may differ by. */
const TURN_CLOCK_SLACK_MS = 30_000;

function attachFileProductionJobsToAssistantMessage(
	assistantMessageId: string,
) {
	// Only what this turn made (see attachUnassignedFileProductionJobsToAssistant):
	// the turn began when the streaming reply's placeholder was made.
	let turnStartedAt: number | undefined;
	for (const message of get(messages)) {
		if (message.role === "assistant" && message.isStreaming) {
			turnStartedAt = message.timestamp;
		}
	}
	fileProductionJobs = attachUnassignedFileProductionJobsToAssistant(
		fileProductionJobs,
		{
			conversationId: data.conversation.id,
			assistantMessageId,
			...(turnStartedAt !== undefined
				? { createdSince: turnStartedAt - TURN_CLOCK_SLACK_MS }
				: {}),
		},
	);
	// Issue 7.5 — same zero-latency optimistic stamp as above, applied to
	// pending writes; see attachUnassignedPendingWritesToAssistant's doc
	// comment in ./_helpers for why this runs alongside (not instead of)
	// the durable refreshPendingWrites() refetch (ctx.refreshPendingWrites,
	// called by the runtime right after this function).
	pendingWrites = attachUnassignedPendingWritesToAssistant(pendingWrites, {
		conversationId: data.conversation.id,
		assistantMessageId,
	});
}

// Jobs whose Retry / Regenerate request is on its way. A second press before
// the answer would reach the server after the job is already queued again and
// come back "nothing to regenerate" as an error banner, so it is not sent.
const fileJobRequestsInFlight = new Set<string>();

async function handleRetryFileProductionJob(jobId: string) {
	// Item 6 (UX-speed plan) — a placeholder card has no server-side job
	// behind it; FileProductionCard.svelte already hides this action for a
	// placeholder, this is the defense-in-depth twin.
	if (isPendingFileProductionJobId(jobId)) return;
	if (fileJobRequestsInFlight.has(jobId)) return;
	fileJobRequestsInFlight.add(jobId);
	try {
		// A job whose files were deleted has nothing failed to retry: its card
		// offers Regenerate, which queues the SAME job again from the request it
		// kept. Both come back as the job, queued, and replace it in place.
		const wasDeleted = fileProductionJobs.some(
			(job) => job.id === jobId && job.filesDeleted,
		);
		const job = wasDeleted
			? await regenerateFileProductionJobRequest(jobId)
			: await retryFileProductionJobRequest(jobId);
		fileProductionJobs = mergeFileProductionJob(fileProductionJobs, job);
	} catch (err) {
		sendError =
			err instanceof Error ? err.message : "Failed to retry file production";
	} finally {
		fileJobRequestsInFlight.delete(jobId);
	}
}

async function handleCancelFileProductionJob(jobId: string) {
	if (isPendingFileProductionJobId(jobId)) return;
	try {
		const job = await cancelFileProductionJobRequest(jobId);
		fileProductionJobs = mergeFileProductionJob(fileProductionJobs, job);
	} catch (err) {
		sendError =
			err instanceof Error ? err.message : "Failed to cancel file production";
	}
}

async function handleDismissFileProductionJob(jobId: string) {
	if (isPendingFileProductionJobId(jobId)) return;
	// Optimistic removal: hide the card immediately, then confirm via the
	// dismiss route (Slice 3). The read-model filter re-confirms on reload.
	const previous = fileProductionJobs;
	fileProductionJobs = fileProductionJobs.filter((job) => job.id !== jobId);
	try {
		await dismissFileProductionJobRequest(jobId);
	} catch (err) {
		// Roll back on failure so the user can retry the dismiss.
		fileProductionJobs = previous;
		sendError =
			err instanceof Error ? err.message : "Failed to dismiss file production";
	}
}

function createClientAtlasTurnId(): string {
	const random =
		typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
			? crypto.randomUUID()
			: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
	return `atlas-${random}`;
}

async function handleCancelAtlasJob(jobId: string) {
	try {
		const job = await cancelAtlasJobRequest(jobId);
		atlasJobs = atlasJobs.map((current) =>
			current.id === job.id ? job : current,
		);
		markDetailMetadataFreshnessBoundary();
	} catch (err) {
		sendError =
			err instanceof Error ? err.message : $t("atlas.cancelUnavailable");
	}
}

async function handleAtlasLifecycleAction(payload: {
	jobId: string;
	action: AtlasAction;
	message: string;
	profile: AtlasProfile;
}) {
	if (isConversationReadOnlyForChat || editingMessage || questionOpen) return;
	// Issue 7.4 fix pass — this was a direct normalChatRuntime.send() caller
	// that bypassed MessageInput's send() entirely (found while centralizing
	// the cloud-warning gate; not one of the three previously-known leaks).
	const proceed = await prepareTurn();
	if (!proceed || editingMessage || questionOpen) return;
	void normalChatRuntime.send(
		{
			message: payload.message,
			attachmentIds: [],
			attachments: [],
			pendingAttachments: [],
			linkedSources: [],
			pendingSkill: null,
			conversationId: data.conversation.id,
			atlasMode: true,
			atlasProfile: payload.profile,
			atlasAction: payload.action,
			parentAtlasJobId: payload.jobId,
			clientAtlasTurnId: createClientAtlasTurnId(),
		},
		// The panel's words, not the composer's: the draft stays.
		{ clearDraft: false },
	);
}

/** The tool calls of the reply being streamed: a make_image call running before its card exists keeps the poll on. */
let streamingToolCalls = $derived.by(() => {
	const calls: { name: string; status: string }[] = [];
	for (const message of $messages) {
		if (message.role !== "assistant" || !message.isStreaming) continue;
		for (const segment of message.thinkingSegments ?? []) {
			if (segment.type === "tool_call") {
				calls.push({ name: segment.name, status: segment.status });
			}
		}
	}
	return calls;
});
let pollForTakeCards = $derived(
	shouldPollTakeCards(imageCards, videoCards, streamingToolCalls),
);
// A take being made re-reads the chat four times faster than the ordinary
// poll, so a clip or a picture that lands between two reads waits ~0.75 s, not
// ~2.5 s. One tick reads both kinds.
let cardsPollMs = $derived(takeCardsPollIntervalMs(imageCards, videoCards));

$effect(() => {
	const conversationId = data.conversation?.id;
	// A file or Atlas job's state only arrives with the full read; while neither
	// is moving, a tick is the picture cards' alone (the `cards` view), so a take
	// being made costs a few KB, not the whole chat. The effect re-runs whenever
	// either list changes, so this verdict is the one its interval acts on.
	const needsFullDetailRead =
		hasActiveFileProductionJobs(fileProductionJobs) ||
		hasActiveAtlasJobs(atlasJobs);
	const shouldPollConversation = needsFullDetailRead || pollForTakeCards;
	if (!browser || !conversationId || !shouldPollConversation) {
		return;
	}

	const interval = setInterval(() => {
		if (needsFullDetailRead) {
			void hydrateConversationDetail(conversationId);
			return;
		}
		void hydrateConversationImageCards(conversationId);
	}, cardsPollMs);

	return () => {
		clearInterval(interval);
	};
});

// The file a turn made is a row of the panel's list and a step of the header's
// count once the server has linked it to the reply, which is after the turn has
// ended; the stream says nothing more and the jobs are done, so nothing else would
// read the chat again (RC-A: every file request left both stale until a reload).
// A picture or a clip that landed after its call stopped waiting is the same case.
// Asking is bounded: soon, then less often, then it stops.
$effect(() => {
	const conversationId = data.conversation?.id;
	if (
		!browser ||
		!conversationId ||
		!(filesWaitingForList || takesWaitingForList)
	)
		return;
	let attempt = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const askAgain = () => {
		if (attempt >= FILE_LIST_RETRY_DELAYS_MS.length) return;
		timer = setTimeout(() => {
			attempt += 1;
			void hydrateConversationDetail(conversationId);
			askAgain();
		}, FILE_LIST_RETRY_DELAYS_MS[attempt]);
	};
	askAgain();
	return () => clearTimeout(timer);
});

let initializedGeneratedFilesData = false;
let prevGeneratedFilesData: typeof data.generatedFiles;
$effect(() => {
	if (!initializedGeneratedFilesData) {
		prevGeneratedFilesData = data.generatedFiles;
		initializedGeneratedFilesData = true;
		return;
	}
	if (data.generatedFiles !== prevGeneratedFilesData) {
		prevGeneratedFilesData = data.generatedFiles;
		if (data.generatedFiles) {
			const currentFiles = untrack(() => generatedFiles);
			const existingIds = new Set(currentFiles.map((f) => f.id));
			const newFiles = data.generatedFiles.filter(
				(f) => !existingIds.has(f.id),
			);
			generatedFiles = [...currentFiles, ...newFiles];
		}
	}
});

let initializedFileProductionJobsData = false;
let prevFileProductionJobsData: typeof data.fileProductionJobs;
$effect(() => {
	if (!initializedFileProductionJobsData) {
		prevFileProductionJobsData = data.fileProductionJobs;
		initializedFileProductionJobsData = true;
		return;
	}
	if (data.fileProductionJobs !== prevFileProductionJobsData) {
		prevFileProductionJobsData = data.fileProductionJobs;
		fileProductionJobs = [...(data.fileProductionJobs ?? [])];
	}
});

let initializedAtlasJobsData = false;
let prevAtlasJobsData: typeof data.atlasJobs;
$effect(() => {
	if (!initializedAtlasJobsData) {
		prevAtlasJobsData = data.atlasJobs;
		initializedAtlasJobsData = true;
		return;
	}
	if (data.atlasJobs !== prevAtlasJobsData) {
		prevAtlasJobsData = data.atlasJobs;
		atlasJobs = [...(data.atlasJobs ?? [])];
	}
});

let initializedPendingWritesData = false;
let prevPendingWritesData: typeof data.pendingWrites;
$effect(() => {
	if (!initializedPendingWritesData) {
		prevPendingWritesData = data.pendingWrites;
		initializedPendingWritesData = true;
		return;
	}
	if (data.pendingWrites !== prevPendingWritesData) {
		prevPendingWritesData = data.pendingWrites;
		pendingWrites = [...(data.pendingWrites ?? [])];
	}
});

// The questions a reload of the chat brings replace the page's, as the pending writes do.
let initializedQuestionsData = false;
let prevQuestionsData: typeof data.questions;
$effect(() => {
	if (!initializedQuestionsData) {
		prevQuestionsData = data.questions;
		initializedQuestionsData = true;
		return;
	}
	if (data.questions !== prevQuestionsData) {
		prevQuestionsData = data.questions;
		questions = [...(data.questions ?? [])];
		// A fresh load is the newest word: a read that was out before it is older.
		questionsReads += 1;
		untrack(readChatForQuestionsWithoutRow);
	}
});

let initializedContextCompressionData = false;
let prevContextCompressionData: typeof data.contextCompressionSnapshots;
$effect(() => {
	if (!initializedContextCompressionData) {
		prevContextCompressionData = data.contextCompressionSnapshots;
		initializedContextCompressionData = true;
		return;
	}
	if (data.contextCompressionSnapshots !== prevContextCompressionData) {
		prevContextCompressionData = data.contextCompressionSnapshots;
		contextCompressionMarkers = [...(data.contextCompressionSnapshots ?? [])];
	}
});

$effect(() => {
	conversationStatus = data.conversation.status ?? "open";
});

/**
 * A turn that stopped, failed or came back from the queue puts its words back, and
 * a restore never replaces what the composer holds: it joins it (`joinRestoredPayload`
 * says how), the composer is told to take the joined draft (`draftTakeoverVersion`,
 * since it is not empty) and it is saved. An empty composer gets the turn's words and
 * nothing else, as it always did.
 */
function restorePayloadToDraft(payload: SendPayload) {
	// A turn of another chat never joins this chat's draft. The runtime drops the
	// writes of an abandoned turn the same way (`isTurnConversationActive`); a
	// payload that still names another chat holds that chat's words, not this one's.
	if (
		payload.conversationId &&
		payload.conversationId !== data.conversation.id
	) {
		return;
	}
	const restored = joinRestoredPayload(
		{ draft: heldDraft, pictures: composerPictures, marks: heldMarks },
		payload,
		{
			conversationId: data.conversation.id,
			// The composer takes a draft by its version, so this is newer than the
			// draft it joins even when the two are made in the same millisecond.
			updatedAt: Math.max(Date.now(), (conversationDraft?.updatedAt ?? 0) + 1),
		},
	);
	heldMarks = restored.marks;
	composerPictures = restored.pictures;
	composerPictureOrder = restored.pictureOrder;
	setConversationDraft(restored.draft);
	// The composer takes this draft and says nothing of it.
	heldDraft = restored.draft;
	composerDraftTakeoverVersion = restored.draft?.updatedAt ?? 0;
	// Words a turn gave back are in no other place than this draft: a save that
	// fails (the server restarting) is sent again, so that leaving the chat after
	// it does not lose them.
	void draftPersistence.persistUntilSaved(
		draftSaveOf(data.conversation.id, restored.draft),
	);
}

/** What `draftPersistence` saves for a chat's draft (none: the save deletes it). */
function draftSaveOf(conversationId: string, draft: ConversationDraft | null) {
	return {
		conversationId,
		draftText: draft?.draftText ?? "",
		selectedAttachmentIds: draft?.selectedAttachmentIds ?? [],
		selectedAttachments: draft?.selectedAttachments ?? [],
		selectedLinkedSources: draft?.selectedLinkedSources ?? [],
		pendingSkill: draft?.pendingSkill ?? null,
		atlasMode: draft?.atlasMode === true,
		atlasProfile: draft?.atlasProfile ?? null,
		clientAtlasTurnId: draft?.clientAtlasTurnId ?? null,
	};
}

/**
 * A message queued behind a running reply is the person's words in that chat, and
 * so is a message that waits for a server update (it has not reached the server):
 * both go with the chat, since a switch resets the runtime and a page that is left
 * is destroyed. So first their words join the draft of the chat they were typed in
 * and are saved for it, and come back when the person returns; nothing is sent. The
 * waiting message was sent before whatever was queued behind it, so it comes first.
 * `restorePayloadToDraft` cannot do this: it reads `data.conversation.id`, which is
 * already the next chat's when a switch is seen.
 */
function saveQueuedTurnInDraftOf(conversationId: string) {
	const words = [
		normalChatRuntime.takeWaitingRequest(),
		normalChatRuntime.takeQueuedTurn(),
	].filter((payload) => payload !== null);
	if (words.length === 0) return;
	let held: HeldComposer = {
		draft: heldDraft,
		pictures: composerPictures,
		marks: heldMarks,
	};
	for (const payload of words) {
		held = joinRestoredPayload(held, payload, {
			conversationId,
			updatedAt: Date.now(),
		});
	}
	// Saved at once: it replaces the save of the words typed since that is still
	// waiting, which the joined draft holds, and the flush after finds nothing.
	// These words are in no other place, and the server may be restarting (which is
	// what a waiting message is waiting for): a save that fails is sent again every
	// few seconds until it lands (for at most the 8 minutes an update takes), and
	// goes on after this page is gone. A newer save of this chat's draft takes the
	// words over and is held the same way; a delete of it ends the hold.
	void draftPersistence.persistUntilSaved(
		draftSaveOf(conversationId, held.draft),
	);
}

function restoreQueuedTurnToDraft() {
	normalChatRuntime.restoreQueuedTurnToDraft();
}

function editQueuedTurn() {
	normalChatRuntime.editQueuedTurn();
}

function clearQueuedTurn() {
	normalChatRuntime.clearQueuedTurn();
}

function maybeTriggerTitleGeneration() {
	if (
		titleGenerationTriggered ||
		effectiveConversationTitle !== DEFAULT_CONVERSATION_TITLE
	) {
		return;
	}

	titleGenerationTriggered = true;
	const conversationIdForTitle = data.conversation.id;
	generateConversationTitle(conversationIdForTitle)
		.then((title) => {
			if (title) {
				updateConversationTitleLocal(conversationIdForTitle, title);
			}
		})
		.catch(() => {
			// Ignore errors, title remains 'New conversation'
		});
}

// Leaving a chat detaches this page from its turn, and the turn goes on: the
// server names the conversation when it ends, and from then on only the sidebar
// is left to hear of it.
function watchTitleOfUnfinishedTurn(conversationId: string) {
	if (isSending || normalChatRuntimeActive) {
		watchConversationTitle(conversationId);
	}
}

async function pollMessageEvidence(messageId: string) {
	evidencePollControllers.get(messageId)?.abort();
	const controller = new AbortController();
	evidencePollControllers.set(messageId, controller);

	try {
		for (let attempt = 0; attempt < evidencePollMaxAttempts; attempt += 1) {
			if (controller.signal.aborted) return;

			try {
				const result = await fetchMessageEvidence(
					data.conversation.id,
					messageId,
					controller.signal,
				);

				if (result.status === "pending") {
					const shouldContinue = await waitForEvidencePollDelay(
						evidencePollDelayMs(attempt),
						controller.signal,
					);
					if (!shouldContinue) return;
					continue;
				}

				if (result.status === "none" || result.status === "missing") {
					messages.update((list) =>
						updateMessageById(list, messageId, (message) => ({
							...message,
							evidencePending: false,
						})),
					);
					return;
				}

				messages.update((list) =>
					updateMessageById(list, messageId, (message) => ({
						...message,
						// Only fields the answer actually carries: an answer can
						// hold a citation audit with no evidence summary (the
						// audit is persisted when the message is created, the
						// summary is composed afterwards), and applying that must
						// not clear a summary the message already shows.
						...(result.evidenceSummary !== undefined
							? { evidenceSummary: result.evidenceSummary }
							: {}),
						// Workspaces Slice E — the Info popover's "Project files"
						// row reads this count, and the poll is the only live
						// channel that carries it: the terminal stream frame is
						// sent before the server composes the evidence, and a
						// conversation-detail hydration is skipped on a normal
						// turn because that frame already carries its own
						// projection fields. The count is written with the
						// evidence and read back with it, so it arrives here.
						...(result.projectFilesRead !== undefined
							? { projectFilesRead: result.projectFilesRead }
							: {}),
						// The Info popover's "Citation audit" row: also
						// persisted-only, and older than the evidence — the turn
						// writes it when the message is created, so it arrives on
						// this answer whatever the evidence step found.
						...(result.citationAudit !== undefined
							? { citationAudit: result.citationAudit }
							: {}),
						evidencePending: false,
					})),
				);
				return;
			} catch (error) {
				if ((error as Error).name === "AbortError") {
					return;
				}
				return;
			}
		}
	} finally {
		if (evidencePollControllers.get(messageId) === controller) {
			evidencePollControllers.delete(messageId);
		}
	}
}

function evidencePollDelayMs(attempt: number): number {
	if (attempt < 4) return 250;
	if (attempt < 11) return 500;
	if (attempt < 24) return 1000;
	return 2000;
}

function waitForEvidencePollDelay(
	delayMs: number,
	signal: AbortSignal,
): Promise<boolean> {
	if (signal.aborted) return Promise.resolve(false);

	return new Promise((resolve) => {
		const timeout = setTimeout(() => {
			signal.removeEventListener("abort", handleAbort);
			resolve(true);
		}, delayMs);

		function handleAbort() {
			clearTimeout(timeout);
			signal.removeEventListener("abort", handleAbort);
			resolve(false);
		}

		signal.addEventListener("abort", handleAbort, { once: true });
	});
}

function refreshMessageCost(messageId: string) {
	messageUsageRefresher.refresh(data.conversation.id, messageId);
}

function patchSkillDraftFromResponse(
	messageId: string,
	response: { draft?: NonNullable<ChatMessage["skillDrafts"]>[number] },
) {
	if (!response.draft) return;
	const draft = response.draft;
	messages.update((list) =>
		patchSkillDraftInMessageList(list, {
			messageId,
			draft,
		}),
	);
}

function skillDraftActionKey(payload: { messageId: string; draftId: string }) {
	return `${payload.messageId}:${payload.draftId}`;
}

function setSkillDraftActionState(
	payload: { messageId: string; draftId: string },
	state: { busy?: boolean; error?: string | null },
) {
	skillDraftActionState = {
		...skillDraftActionState,
		[skillDraftActionKey(payload)]: state,
	};
}

function localizedSkillDraftActionError(
	error: unknown,
	fallbackKey: I18nKey,
): string {
	const translate = get(t);
	if (error instanceof ApiError && error.errorKey) {
		const localizedKey = skillDraftLocalizedApiErrorKeys[error.errorKey];
		if (localizedKey) return translate(localizedKey);
	}
	return translate(fallbackKey);
}

function localizedForkCreationError(error: unknown): string {
	const translate = get(t);
	if (error instanceof ApiError) {
		const localizedKey = getForkCreationErrorKey(error.code);
		if (localizedKey) return translate(localizedKey);
	}
	return error instanceof Error ? error.message : translate("fork.failed");
}

async function handleSaveSkillDraft(payload: {
	messageId: string;
	draftId: string;
}) {
	setSkillDraftActionState(payload, { busy: true, error: null });
	try {
		const response = await saveSkillDraftRequest(
			data.conversation.id,
			payload.messageId,
			payload.draftId,
		);
		patchSkillDraftFromResponse(payload.messageId, response);
		setSkillDraftActionState(payload, { busy: false, error: null });
	} catch (error) {
		setSkillDraftActionState(payload, {
			busy: false,
			error: localizedSkillDraftActionError(error, "skillDrafts.saveError"),
		});
	}
}

async function handleDismissSkillDraft(payload: {
	messageId: string;
	draftId: string;
}) {
	setSkillDraftActionState(payload, { busy: true, error: null });
	try {
		const response = await dismissSkillDraftRequest(
			data.conversation.id,
			payload.messageId,
			payload.draftId,
		);
		patchSkillDraftFromResponse(payload.messageId, response);
		setSkillDraftActionState(payload, { busy: false, error: null });
	} catch (error) {
		setSkillDraftActionState(payload, {
			busy: false,
			error: localizedSkillDraftActionError(error, "skillDrafts.dismissError"),
		});
	}
}

// Instruction suggestions (Workspace Slice F). Dismiss records the answer
// straight away; Review opens the shared dialog on the offered scope and
// records it only after the save went through — an offer the user answered
// with a save that failed stays pending, and never claims to have been
// accepted. The offered text is passed through untouched: the row is what the
// model wrote, not a paraphrase of it.
function setInstructionSuggestionActionState(
	suggestionId: string,
	state: { busy?: boolean; error?: string | null },
) {
	instructionSuggestionActionState = {
		...instructionSuggestionActionState,
		[suggestionId]: state,
	};
}

async function answerInstructionSuggestion(params: {
	messageId: string;
	suggestionId: string;
	status: "reviewed" | "dismissed";
	failureKey: I18nKey;
}) {
	setInstructionSuggestionActionState(params.suggestionId, {
		busy: true,
		error: null,
	});
	try {
		const suggestion = await updateInstructionSuggestionStatus(
			data.conversation.id,
			{
				messageId: params.messageId,
				suggestionId: params.suggestionId,
				status: params.status,
			},
		);
		messages.update((list) =>
			patchInstructionSuggestionInMessageList(list, {
				messageId: params.messageId,
				suggestion,
			}),
		);
		setInstructionSuggestionActionState(params.suggestionId, {
			busy: false,
			error: null,
		});
	} catch {
		// The row keeps the offer on screen with the failure under it: the
		// answer may still be given, and losing the text would lose the only
		// copy of what the model suggested.
		setInstructionSuggestionActionState(params.suggestionId, {
			busy: false,
			error: get(t)(params.failureKey),
		});
	}
}

function handleDismissInstructionSuggestion(payload: {
	messageId: string;
	suggestion: InstructionSuggestion;
}) {
	return answerInstructionSuggestion({
		messageId: payload.messageId,
		suggestionId: payload.suggestion.id,
		status: "dismissed",
		failureKey: "instructions.suggestionDismissFailed",
	});
}

function handleReviewInstructionSuggestion(payload: {
	messageId: string;
	suggestion: InstructionSuggestion;
}) {
	const { messageId, suggestion } = payload;
	openInstructionDialog?.(suggestion.text, {
		scope: suggestion.scope,
		onSaved: () =>
			answerInstructionSuggestion({
				messageId,
				suggestionId: suggestion.id,
				status: "reviewed",
				failureKey: "instructions.suggestionReviewFailed",
			}),
	});
}

// Issue 7.5 — write-confirm card actions. Mirrors the skill-draft handlers
// above: {busy,error} is owned here (keyed by write id — write ids are
// globally unique, so no message-id compound key is needed the way skill
// drafts need `${messageId}:${draftId}`), and the source of truth for the
// card's rendered status is always `pendingWrites` (refreshed from the
// server after every confirm/cancel — including on failure, since a 409
// "already_executed"/"cancelled" means the row's true state moved even
// though THIS call didn't do it, and the card must reflect that rather
// than get stuck showing a stale "still pending" view under an error).
function setWriteActionState(writeId: string, state: WriteAnswerState) {
	writeActionState = { ...writeActionState, [writeId]: state };
}

async function handleConfirmWrite(writeId: string) {
	setWriteActionState(writeId, { busy: true, error: null });
	try {
		const result = await confirmWriteRequest(writeId);
		pendingWrites = pendingWrites.map((write) =>
			write.id === writeId
				? { ...write, status: "executed", resultUrl: result.resultUrl }
				: write,
		);
		setWriteActionState(writeId, { busy: false, error: null });
	} catch (error) {
		// A 409 "expired" is not an error the user can do anything about, and
		// it is not a failure either: the proposal simply went stale, and the
		// refresh below is about to repaint the card into its expired state,
		// which already says so and names the move ("ask again"). Laying a red
		// "Failed to confirm the write." over that would be the third piece of
		// chrome telling the same story, in the wrong register.
		const expired =
			error instanceof ApiError &&
			error.status === 409 &&
			error.message === "expired";
		setWriteActionState(writeId, {
			busy: false,
			error: expired
				? null
				: get(t)(
						error instanceof ApiError &&
							error.status === 409 &&
							error.message === "writes_disabled"
							? "connections.writeConfirm.writesDisabled"
							: "connections.writeConfirm.confirmError",
					),
		});
	} finally {
		await refreshPendingWrites();
		void refreshQuestions();
	}
}

async function handleCancelWrite(writeId: string) {
	setWriteActionState(writeId, { busy: true, cancelling: true, error: null });
	try {
		await cancelWriteRequest(writeId);
		pendingWrites = pendingWrites.map((write) =>
			write.id === writeId ? { ...write, status: "cancelled" } : write,
		);
		setWriteActionState(writeId, { busy: false, error: null });
	} catch {
		setWriteActionState(writeId, {
			busy: false,
			error: get(t)("connections.writeConfirm.cancelError"),
		});
	} finally {
		await refreshPendingWrites();
		void refreshQuestions();
	}
}

// "Ask me first" — Alfy can stop a reply to ask the person a question, on a card
// in the reply (one question a card since 2026-11-05; a stored card holds up to 3). The rows are `questions`; what the runtime says of a pause, an answer
// or a refusal arrives in `handleAskEvent`; the answer is a turn that is not a message
// (`normalChatRuntime.answerQuestion`), and `handleAnswerQuestion` takes it.

function setAskActionState(
	questionId: string,
	state: { busy?: boolean; failed?: boolean; atGate?: boolean },
) {
	askActionState = { ...askActionState, [questionId]: state };
}

/** The sidebar's mark for this chat: on while a question of Alfy's waits for the person. */
function markWaitingForAnswer(waiting: boolean) {
	updateConversationWaitingForAnswerLocal(data.conversation.id, waiting);
}

/** After a read of the questions the mark is what the read found: on while one of them waits. */
function settleWaitingMark(read: AskQuestionDto[] | null) {
	if (read) {
		markWaitingForAnswer(
			read.some((question) => question.status === "waiting"),
		);
	}
}

function questionStillWaits(questionId: string): boolean {
	return questions.some(
		(question) => question.id === questionId && question.status === "waiting",
	);
}

/**
 * Reads the chat after the questions were read. The runtime lets its turn go before it
 * reports `answerNotSent`, `alreadyAnswered` or `refusedWhileWaiting`, so a turn that
 * runs now is another one, and a load would end its state (`loadPersistedData` ends the
 * recovery state): then nothing is read here, and that turn's own end brings the rest.
 */
async function readChatAfterQuestions() {
	if (isSending) return;
	await loadPersistedData();
}

function handleAskEvent(event: AskRuntimeEvent) {
	switch (event.type) {
		case "paused":
			// The reply stopped to ask. The questions are read (the row says what was
			// asked), and the question is stamped here at once, in the same update that
			// ended the stream: an unstamped question belongs to a row only while that
			// row streams, so the card and the reply's buttons would flicker until the
			// read lands. A pause whose row the list no longer holds stamps nothing.
			void refreshQuestions();
			if (event.assistantMessageId) {
				questions = withQuestionStamped(
					questions,
					event.questionId,
					event.assistantMessageId,
				);
			}
			markWaitingForAnswer(true);
			return;
		case "answerAccepted": {
			// The resume runs on the server: the card folds into the line that tells the
			// answer, and nothing is waiting any more. A read that began before this
			// would bring the question back as waiting, so it is let go.
			questionsReads += 1;
			const answer = answersOnTheirWay.get(event.questionId);
			answersOnTheirWay.delete(event.questionId);
			if (answer) {
				questions = withQuestionAnswering(questions, event.questionId, answer);
			}
			setAskActionState(event.questionId, {});
			markWaitingForAnswer(false);
			return;
		}
		case "answerNotSent":
			void settleAnswerNotSent(event.questionId, event.quiet);
			return;
		case "alreadyAnswered":
			void settleAlreadyAnswered(event.questionId);
			return;
		case "refusedWhileWaiting":
			void settleRefusedWhileWaiting();
			return;
	}
}

/**
 * The answer is not on its way: it was refused, its request died, the waits ran out, or
 * the resume was lost after it began. The card is answerable again, with an error line
 * unless the person stopped it themselves. The runtime cannot know whether the server
 * finished the reply before the connection was lost, so the question says: if it waits
 * the card is back (with the answer that did not go through); if not, the segment is in
 * the chat, which is read.
 *
 * The three settles below belong to the chat they began in. Each looks at the chat
 * again after every await and goes no further when the person has moved on: what they
 * read next (the chat, a running stream) is the chat the person is in now, whose first
 * send may have started meanwhile, and a load of it on this settle's account would
 * write over its list.
 */
async function settleAnswerNotSent(questionId: string, quiet: boolean) {
	const conversationId = data.conversation.id;
	answersOnTheirWay.delete(questionId);
	setAskActionState(questionId, quiet ? {} : { failed: true });
	markWaitingForAnswer(true);
	settleWaitingMark(await refreshQuestions());
	if (conversationId !== data.conversation.id) return;
	if (!questionStillWaits(questionId)) await readChatAfterQuestions();
}

/**
 * Another answer won the question (a second device, a double tap). Its reply is what
 * comes next: it is joined if it still runs, and read from the chat if it has ended.
 */
async function settleAlreadyAnswered(questionId: string) {
	const conversationId = data.conversation.id;
	answersOnTheirWay.delete(questionId);
	setAskActionState(questionId, {});
	settleWaitingMark(await refreshQuestions());
	if (conversationId !== data.conversation.id) return;
	if (await normalChatRuntime.checkForOrphanedStreamOnMount()) return;
	if (conversationId !== data.conversation.id) return;
	await readChatAfterQuestions();
}

/**
 * A message, a Retry or a regenerate was turned away because a question waits: this
 * page was stale, so it reads the questions and the chat and shows the card. The words
 * of a message are back in the draft already (the runtime put them there).
 */
async function settleRefusedWhileWaiting() {
	const conversationId = data.conversation.id;
	markWaitingForAnswer(true);
	settleWaitingMark(await refreshQuestions());
	if (conversationId !== data.conversation.id) return;
	await readChatAfterQuestions();
}

/**
 * The person answered a card (a pick, their own words, "Decide for me", or the X). The answer
 * is a fresh turn, so it passes what every fresh turn passes (`prepareTurn`: the open
 * item's pending step is saved, the cloud-connector warning settled), and it is taken
 * once. The card holds itself off on `busy`, so the page raises it here before it
 * awaits anything (Ruling 21); a refusal sets nothing and leaves the card answerable.
 *
 * Until the answer is handed to the runtime it is at the page's gate (`atGate`), and the
 * question stays open through it: the message box stays off and nothing else may start
 * a turn, which would take the turn the answer is waiting for (Ruling 30). A gate that
 * turns the answer away puts the card back with the question still open.
 */
async function handleAnswerQuestion(questionId: string, answer: AskAnswer) {
	if (
		isConversationReadOnlyForChat ||
		editingMessage ||
		isEditResendPending ||
		isSending ||
		// An answer is out already: one answer per `busy`, whatever the card did.
		askActionState[questionId]?.busy
	) {
		return;
	}
	const question = questions.find((candidate) => candidate.id === questionId);
	const askingRowId =
		question?.status === "waiting" ? question.assistantMessageId : null;
	if (!askingRowId) return;
	const conversationId = data.conversation.id;
	const before = askActionState[questionId];
	setAskActionState(questionId, { ...before, busy: true, atGate: true });

	const proceed = await prepareTurn();
	// A chat the person left takes nothing of this: its state was reset with it.
	if (conversationId !== data.conversation.id) return;
	// The answer goes with the connections the composer has, by the rule a send follows,
	// and that is not known until they have loaded (a send before that says nothing, so
	// the server gives the turn the person's defaults, and after a failed load too). So
	// it waits for them, the load being left to finish if it is slow. The gate above waits
	// for them only on a cloud model.
	if (proceed) {
		await withinOrNull(
			ensureComposerCapabilitiesLoaded?.() ?? Promise.resolve(),
			CAPABILITIES_LOAD_MAX_MS,
		);
		if (conversationId !== data.conversation.id) return;
	}
	// The gate can wait for seconds with the page live (a warning to settle, a step to
	// save): look again. A warning that was cancelled, or a page that changed meanwhile,
	// leaves the card as it was, answerable, with no error line.
	if (
		!proceed ||
		isConversationReadOnlyForChat ||
		editingMessage ||
		isEditResendPending ||
		isSending ||
		!questionStillWaits(questionId)
	) {
		setAskActionState(questionId, { ...before, busy: false });
		return;
	}
	// Handed to the runtime, which begins the turn at once: the gate lets the question go
	// and the running turn's guards (`isSending`) hold from here.
	setAskActionState(questionId, { ...before, busy: true });
	answersOnTheirWay.set(questionId, answer);
	void normalChatRuntime.answerQuestion({
		questionId,
		answer,
		continuesMessageId: askingRowId,
		// The person's message as it is stored: the runtime joins a stream by it.
		userMessage: personMessageOfReply($messages, askingRowId)?.content ?? "",
	});
}

async function handleFork(payload: { messageId: string }) {
	if (isConversationReadOnlyForChat || forkingMessageId) return;
	if (normalChatRuntimeActive) {
		sendError = get(t)("fork.activeStreamGuard");
		return;
	}
	forkingMessageId = payload.messageId;
	sendError = null;
	try {
		const result = await createConversationFork(data.conversation.id, {
			messageId: payload.messageId,
		});
		upsertConversationLocal(
			result.conversation.id,
			result.conversation.title,
			result.conversation.updatedAt,
			result.conversation.projectId ?? null,
			result.conversation.memoryIncognito ?? false,
		);
		setConversationDraft(null);
		queuedTurn = null;
		// The words typed here stay with this chat: saved now, not dropped. The
		// composer empties for the fork when the page moves to it.
		void draftPersistence.flush();
		currentConversationId.set(result.conversation.id);
		await goto(`/chat/${result.conversation.id}`);
	} catch (error) {
		sendError = localizedForkCreationError(error);
	} finally {
		forkingMessageId = null;
	}
}

async function handleSend(
	payload: SendPayload,
	skipUserMessage = false,
	skipPersistUserMessage = false,
	// Only a send of what the composer holds clears its draft: the composer's own
	// send and the landing page's first message pass true. A regenerate, a
	// follow-up chip and the resend of an edit send other words, and the person
	// may be holding a draft of their own.
	clearDraft = false,
	retryAssistantMessageId?: string,
	retryUserMessageId?: string,
	confirmForkedSourceHistoryMutation = false,
	onForkedSourceHistoryConfirmationRequired?: () => void,
	// Regenerate only — the replaced assistant message's `userIntent`, carried
	// onto the optimistic placeholder so its provenance chip does not blink off
	// and back on. See SendRuntimeOptions.retryUserIntent.
	retryUserIntent?: MessageUserIntent,
) {
	const text = payload.message;
	const modelIdForTurn = payload.modelId ?? $selectedModel;
	setConversationModelSelection(data.conversation.id, modelIdForTurn);
	if (
		!text.trim() ||
		isConversationReadOnlyForChat ||
		isSending ||
		isEditResendPending ||
		editingMessage ||
		questionOpen
	)
		return;

	await normalChatRuntime.send(payload, {
		skipUserMessage,
		skipPersistUserMessage,
		clearDraft,
		retryAssistantMessageId,
		retryUserMessageId,
		retryUserIntent,
		confirmForkedSourceHistoryMutation,
		onForkedSourceHistoryConfirmationRequired,
	});
}

async function handleRetry() {
	if (editingMessage || questionOpen) return;
	// Issue 7.4 fix pass — retry() is a runtime path entirely separate from
	// handleSend/normalChatRuntime.send() (it replays the last user message
	// via its own startStream call), so it never went through MessageInput's
	// send() and, before this pass, never went through any cloud-warning
	// check at all.
	const proceed = await prepareTurn();
	if (!proceed || editingMessage || questionOpen) return;
	// The runtime asks the server whether the turn was finished before it sends.
	void normalChatRuntime.retry();
}

function confirmRegenerate(laterMessages?: number) {
	return confirmAction({
		title: $t("fork.regenerateTitle"),
		message:
			laterMessages === undefined
				? $t("fork.regenerateBody")
				: $t("chat.regenerateLaterTurnsWarning", { count: laterMessages }),
		confirmText: $t("chat.regenerate"),
	});
}

function confirmEdit() {
	return confirmAction({
		title: $t("fork.editTitle"),
		message: $t("fork.editBody"),
		confirmText: $t("chat.edit"),
	});
}

async function handleRegenerate(
	payload: MessageRegeneratePayload,
	confirmForkedSourceHistoryMutation = false,
) {
	if (
		isConversationReadOnlyForChat ||
		isEditResendPending ||
		editingMessage ||
		questionOpen ||
		isSending
	) {
		return;
	}
	// Every regenerate crosses the identity seam, including toolbar after Stop.
	const action = await normalChatRuntime.settleStoppedAction({
		purpose: "regenerate",
		messageId: payload.messageId,
	});
	if (action.status !== "ready" || action.purpose !== "regenerate") return;
	try {
		// Issue 7.4 fix pass — gate BEFORE any optimistic mutation (removing the
		// assistant message from $messages below), so a cancelled regenerate
		// leaves the timeline untouched rather than showing a response already
		// removed while the user is still deciding. handleSend() itself is NOT
		// gated a second time below — it's already covered by this check, and
		// re-running it would risk a second round-trip re-showing the modal
		// (e.g. after "Turn on private processing", which doesn't ack — see
		// shouldWarnCloudConnector) for a single regenerate action.
		const proceed = await prepareTurn();
		if (
			!proceed ||
			!action.isCurrent() ||
			isSending ||
			isEditResendPending ||
			isConversationReadOnlyForChat ||
			editingMessage ||
			questionOpen
		)
			return;
		const { messageId } = payload;
		const msgs = $messages;
		// Stop may have replaced the clicked row's placeholder ID while keeping
		// its render key. The permit verifies the authoritative message ID.
		const pressedIdx = msgs.findIndex(
			(m) => m.id === messageId || m.renderKey === messageId,
		);
		if (pressedIdx === -1 || msgs[pressedIdx].id !== action.assistantMessageId)
			return;
		// "Ask me first": a reply that paused to ask is several rows, and the button sits
		// under the last. Redoing it redoes it all, from its first segment (the row the
		// person's message is right before); the turns it would drop are counted from its last.
		const firstSegmentId = replyFirstMessageId(msgs, msgs[pressedIdx].id);
		const assistantIdx = msgs.findIndex((m) => m.id === firstSegmentId);
		const assistantMessageId =
			assistantIdx === pressedIdx
				? action.assistantMessageId
				: msgs[assistantIdx].id;
		// Captured before the slice below removes this message from the timeline.
		const assistantUserIntent = msgs[assistantIdx].userIntent;
		const hasKnownForks = hasForkedAssistantInRange(msgs, assistantIdx);
		if (
			hasKnownForks &&
			!confirmForkedSourceHistoryMutation &&
			!(await confirmRegenerate())
		) {
			return;
		}

		// B1 — regenerating a non-latest assistant message silently discarded
		// every later turn. Warn before that destructive slice, unless the fork
		// guard above already covered this range: a fork in range implies later
		// turns exist, so one confirmation suffices (no double-prompt).
		if (
			!hasKnownForks &&
			!confirmForkedSourceHistoryMutation &&
			regenerateDropsLaterTurns(msgs, assistantIdx) &&
			!(await confirmRegenerate(laterTurnCount(msgs, assistantIdx)))
		) {
			return;
		}

		// Find the user message immediately before this assistant message
		const userIdx = assistantIdx - 1;
		if (userIdx < 0 || msgs[userIdx].role !== "user") return;

		const userText = msgs[userIdx].content;

		// Preserve the user message's attachments so they survive regenerate.
		const originalAttachments = msgs[userIdx].attachments ?? [];
		const regenAttachmentIds: string[] = originalAttachments.map(
			(a) => a.artifactId,
		);
		const regenAttachments = originalAttachments.map((a) => ({
			id: a.artifactId,
			type: a.type,
			retrievalClass: "durable" as const,
			name: a.name,
			mimeType: a.mimeType,
			sizeBytes: a.sizeBytes,
			conversationId: a.conversationId,
			summary: null,
			createdAt: a.createdAt,
			updatedAt: a.createdAt,
		}));

		if (
			!action.isCurrent() ||
			msgs !== $messages ||
			isSending ||
			isEditResendPending ||
			isConversationReadOnlyForChat ||
			editingMessage ||
			questionOpen
		)
			return;
		// Remove the assistant message(s) from in-memory state
		messages.update((m) => m.slice(0, assistantIdx));

		sendError = null;
		await handleSend(
			{
				message: userText,
				attachmentIds: regenAttachmentIds,
				attachments: regenAttachments,
				pendingAttachments: [],
			},
			true,
			true,
			// The old question again, not the composer's text: the draft stays.
			false,
			assistantMessageId,
			assistantIdx === pressedIdx
				? (action.userMessageId ?? msgs[userIdx].id)
				: msgs[userIdx].id,
			confirmForkedSourceHistoryMutation || hasKnownForks,
			() => {
				messages.set(msgs);
				void confirmRegenerate().then((confirmed) => {
					if (confirmed) void handleRegenerate(payload, true);
				});
			},
			assistantUserIntent,
		);
	} finally {
		action.release();
	}
}

// The pencil on a message: edit it in the composer. Not on a sealed chat, and
// not while a turn is running, an earlier edit is still going out, or a question
// of Alfy's waits for its answer.
function handleStartEdit(payload: { messageId: string }) {
	if (
		isConversationReadOnlyForChat ||
		isSending ||
		isEditResendPending ||
		questionOpen
	) {
		return;
	}
	const target = $messages.find((m) => m.id === payload.messageId);
	if (target?.role !== "user") return;
	editingMessage = { id: target.id, text: target.content };
}

function handleEditCancel() {
	// Once the delete has gone out there is nothing left to back out of.
	if (isEditResendPending) return;
	editingMessage = null;
}

// The composer's send while editing: the same path the inline box used.
function handleEditSubmit(newText: string) {
	if (!editingMessage) return;
	void handleEdit({ messageId: editingMessage.id, newText });
}

/** A read that has not answered by now is left: a stalled connection never holds a resend back. */
const MESSAGE_RECORD_READ_MAX_MS = 2000;

/** The turn's gate, asked before an edit deletes: an answer that has not come by now is no answer, and the edit stays open. */
const EDIT_CHECK_MAX_MS = 10_000;

/** What the server holds of the chat, asked before a failed message is sent again: no answer by now is "not known", and Retry goes on. */
const SERVER_MESSAGES_READ_MAX_MS = 5000;

/**
 * What the server recorded of a message's pictures, which an edit's resend must
 * carry (the edit deletes the message). The page's own copy cannot say: a message
 * sent in this tab holds what the composer drew for its bubble, with none of the
 * marks, and the landing page's first message and a reconnected one hold no
 * pictures at all. So every edit reads the record, and the page's copy (`held`) is
 * what goes when the server cannot be read in time.
 */
async function recordedPicturesOf(
	messageId: string,
	held: UserPicturesMetadata | undefined,
): Promise<UserPicturesMetadata | undefined> {
	const detail = await withinOrNull(
		readConversationDetail(data.conversation.id),
		MESSAGE_RECORD_READ_MAX_MS,
	);
	return (
		detail?.messages?.find((candidate) => candidate.id === messageId)
			?.pictures ?? held
	);
}

async function handleEdit(
	payload: MessageEditPayload,
	confirmForkedSourceHistoryMutation = false,
) {
	if (isConversationReadOnlyForChat || isSending || isEditResendPending) return;
	const edit = editingMessage;
	// The message's record is read beside the gate below, so the two waits overlap.
	const reading = recordedPicturesOf(
		payload.messageId,
		$messages.find((m) => m.id === payload.messageId)?.pictures,
	);
	// Issue 7.4 fix pass — gate BEFORE deleting the edited-and-onward messages
	// below, so a cancelled edit leaves the conversation untouched. handleSend()
	// at the end of this function is intentionally NOT gated again — see the
	// matching note in handleRegenerate.
	const proceed = await prepareTurn();
	const recordedPictures = await reading;
	if (!proceed) return;
	const { messageId, newText } = payload;
	// That wait can last seconds and the composer stays live through it. A
	// second press that got here first goes alone; after a Cancel or Esc nothing
	// goes, even if the same pencil was pressed again since: that is a new edit.
	if (isEditResendPending || !edit || editingMessage !== edit) return;
	const msgs = $messages;
	const editIdx = msgs.findIndex((m) => m.id === messageId);
	if (editIdx === -1) {
		// The message has left the list, so there is nothing to edit any more:
		// close the edit rather than leave a send button that does nothing.
		editingMessage = null;
		return;
	}

	// Snapshot original attachments before deleting the message so they survive edit+resubmit.
	const originalAttachments = msgs[editIdx].attachments ?? [];
	const editAttachmentIds: string[] = originalAttachments.map(
		(a) => a.artifactId,
	);
	const editAttachments = originalAttachments.map((a) => ({
		id: a.artifactId,
		type: a.type,
		retrievalClass: "durable" as const,
		name: a.name,
		mimeType: a.mimeType,
		sizeBytes: a.sizeBytes,
		conversationId: a.conversationId,
		summary: null,
		createdAt: a.createdAt,
		updatedAt: a.createdAt,
	}));

	const hasKnownForks = hasForkedAssistantInRange(msgs, editIdx);
	if (
		hasKnownForks &&
		!confirmForkedSourceHistoryMutation &&
		!(await confirmEdit())
	) {
		return;
	}

	const conversationId = data.conversation.id;
	const resendPictures = editResendPictures(
		recordedPictures,
		editAttachmentIds,
	);

	// The resend meets the turn's gate only after the delete below, and a refusal
	// there (a photo the chosen model cannot see, a file deleted since) would leave
	// the person with neither the message nor a reply. So the gate is asked now, for
	// the resend this edit is going to send, and what it refuses is a failed delete:
	// the edit stays open with what was typed, on messages that never left the
	// screen. The same goes for a check that fails or does not answer in time.
	const verdict = await withinOrNull(
		checkChatTurn({
			conversationId,
			message: newText,
			model: $selectedModel,
			attachmentIds: editAttachmentIds,
			activeDocumentArtifactId: getActiveWorkspaceArtifactId(),
			pictureRefs: resendPictures.pictureRefs,
			imageMarks: resendPictures.imageMarks,
			isEditResend: true,
		}),
		EDIT_CHECK_MAX_MS,
	);
	// The composer stayed live through that wait: look again, as after the gate above.
	if (isEditResendPending || !edit || editingMessage !== edit) return;
	if (!verdict) {
		sendError = $t("chat.editCheckFailed");
		return;
	}
	if (!verdict.ok) {
		// A server that cannot take a turn now (a reply running in another chat, one
		// at a time by default; a server that is draining) has no sentence of its own
		// in a refused send's, which would blame the model provider. A draining one
		// is an update in progress, not a reply to wait for, and says so.
		sendError = verdict.updating
			? $t("chat.editUpdating")
			: verdict.busy
				? $t("chat.editReplyRunning")
				: toFriendlySendError(verdict.error, $t);
		return;
	}
	// A turn can have started under the open edit while the check was out (the page
	// found the turn the server was still running after a dropped connection, say).
	// The resend would be refused for it, and the delete before it would take the
	// message and the words with it: the edit stays open until that reply is over.
	if (isSending) {
		sendError = $t("chat.editReplyRunning");
		return;
	}

	// The check can wait for seconds with the page live, and the chat can change
	// under an open edit (a recovered stream lands, a turn that finished in the
	// background is read back). What is deleted is what is there now, from the
	// message on, so the ids come from the list as it stands, and a message that
	// has left it is a closed edit, as above.
	const liveMessages = $messages;
	const liveIdx = liveMessages.findIndex((m) => m.id === messageId);
	if (liveIdx === -1) {
		editingMessage = null;
		return;
	}
	// What the composer holds, not the page's copy of the draft: a load of the chat
	// empties that, and the composer still holds the words that were set aside.
	const draftSetAside = heldDraft;
	const idsToDelete = liveMessages.slice(liveIdx).map((m) => m.id);

	sendError = null;
	isEditResendPending = true;
	let deleteError: unknown = null;
	try {
		await deleteConversationMessages(conversationId, idsToDelete, {
			editSourceMessageId: messageId,
			confirmForkedSourceHistoryMutation:
				confirmForkedSourceHistoryMutation || hasKnownForks,
		});
	} catch (error) {
		deleteError = error;
	}

	// The person left the chat while the delete ran. The turn must not start in
	// the chat they are in now, and this text exists nowhere else, so it waits
	// as that chat's draft, after the draft that was set aside for it.
	if (data.conversation.id !== conversationId) {
		isEditResendPending = false;
		void persistConversationDraft(conversationId, {
			...draftSetAside,
			draftText: draftSetAside?.draftText.trim()
				? `${draftSetAside.draftText}\n\n${newText}`
				: newText,
			selectedAttachmentIds: [
				...new Set([
					...(draftSetAside?.selectedAttachmentIds ?? []),
					...editAttachmentIds,
				]),
			],
		}).catch(() => undefined);
		return;
	}

	if (deleteError) {
		isEditResendPending = false;
		// The edit stays open with what was typed, on the messages that are
		// still there, whichever way this ends.
		if (
			!confirmForkedSourceHistoryMutation &&
			isForkedSourceHistoryConfirmationRequired(deleteError)
		) {
			if (await confirmEdit()) {
				void handleEdit(payload, true);
			}
			return;
		}
		sendError =
			deleteError instanceof Error
				? deleteError.message
				: "Failed to delete messages";
		return;
	}

	// The message and everything after it are gone: only now do they leave the
	// screen, and only now does the composer let go of the edit and take its
	// own draft back.
	const deletedIds = new Set(idsToDelete);
	messages.update((m) => m.filter((message) => !deletedIds.has(message.id)));
	// The questions of the rows that went went with them, on the server and here: one
	// that stayed would still hold the message box off, with no card to answer.
	questions = questions.filter(
		(question) =>
			!question.assistantMessageId ||
			!deletedIds.has(question.assistantMessageId),
	);
	editingMessage = null;
	// The rows leaving and the new turn arriving must reach the message list as
	// two updates: seen as one the list has not grown, and it would not take the
	// reader to the new turn. The pending flag stays up through it: with the edit
	// gone and no turn running yet, a send queued behind a file would go out here
	// in the resend's place, and the resend would be refused.
	await tick();
	isEditResendPending = false;

	const resend: SendPayload = {
		message: newText,
		attachmentIds: editAttachmentIds,
		attachments: editAttachments,
		pendingAttachments: [],
		// The message's own pictures go again; the composer's (`composerPictures`,
		// `heldMarks`) are the draft's, and stay where they are.
		...resendPictures,
		// Gap 2 — the server records it (activity_events "edit_resend") and
		// drops a picture deleted since instead of refusing it: the message
		// is gone by now, so a refusal would leave the person with neither.
		isEditResend: true,
		editSourceMessageId: messageId,
	};
	// The delete and the tick above are awaits too: a turn can have started in
	// them (a recovered stream reconnecting), or the chat been sealed. handleSend
	// returns silently then, and the words would be gone with the message they were
	// typed over. They go back to the composer instead, behind whatever it holds.
	if (isSending || isConversationReadOnlyForChat || questionOpen) {
		restorePayloadToDraft(resend);
		return;
	}
	// `clearDraft` false: the composer has just taken the person's own draft
	// back, and a resend of an older message is not what that draft was for.
	handleSend(resend, false, false, false);
}

// Plain Stop owns cancellation only; the actual /new command requests a permit.
function handleStop(
	intent?: StopIntent,
): StopHostResult | Promise<StopHostResult> {
	if (intent?.purpose !== "navigate") {
		normalChatRuntime.stop();
		return;
	}
	return normalChatRuntime
		.settleStoppedAction({ purpose: "navigate" })
		.then((result) => (result.status === "ready" ? result : false));
}

function latestTimelineMessageId(): string | null {
	return (
		[...$messages].reverse().find((message) => Boolean(message.id))?.id ?? null
	);
}

function upsertContextCompressionMarker(marker: ContextCompressionMarker) {
	const existingIndex = contextCompressionMarkers.findIndex(
		(existing) => existing.id === marker.id,
	);
	if (existingIndex === -1) {
		contextCompressionMarkers = [...contextCompressionMarkers, marker];
		return;
	}
	contextCompressionMarkers = contextCompressionMarkers.map((existing) =>
		existing.id === marker.id ? marker : existing,
	);
}

function replaceContextCompressionMarker(
	tempId: string,
	marker: ContextCompressionMarker,
) {
	contextCompressionMarkers = [
		...contextCompressionMarkers.filter((existing) => existing.id !== tempId),
		marker,
	];
}

async function runManualContextCompression() {
	if (contextCompressionInFlight) return;
	const sourceEndMessageId = latestTimelineMessageId();
	if (!sourceEndMessageId) return;

	contextCompressionInFlight = true;
	sendError = null;
	const now = Date.now();
	const tempId = `pending-${crypto.randomUUID()}`;
	upsertContextCompressionMarker({
		id: tempId,
		trigger: "manual",
		status: "running",
		sourceEndMessageId,
		createdAt: now,
		updatedAt: now,
	});

	try {
		const snapshot = await runConversationContextCompression(
			data.conversation.id,
			{
				selectedModelId: $selectedModel,
				trigger: "manual",
			},
		);
		replaceContextCompressionMarker(tempId, snapshot);
		if (snapshot.status === "failed") {
			sendError = $t("contextCompression.failed");
		}
		void hydrateConversationDetail(data.conversation.id);
	} catch {
		replaceContextCompressionMarker(tempId, {
			id: tempId,
			trigger: "manual",
			status: "failed",
			sourceEndMessageId,
			createdAt: now,
			updatedAt: Date.now(),
		});
		sendError = $t("contextCompression.failed");
	} finally {
		contextCompressionInFlight = false;
	}
}

function handleCompact() {
	normalChatRuntime.compact();
}

// Issue 7.4 — this queues `payload` while a previous turn is still
// streaming; it is drained later by `normalChatRuntime.drainPostTurnQueue()`
// (see normal-chat-client-turn-runtime.ts), which calls the runtime's own
// internal `send()` directly once the active turn finishes — NOT through
// this page's `handleSend`/`ensureCloudWarningAcked`. This is an
// INTENTIONAL, currently-unfixed gap in the Option-C cloud-warning gate:
// routing a mid-stream queue-drain through a blocking modal would be
// confusing UX (the warning would pop up mid-generation, disconnected from
// any user action), so it was explicitly left out of scope rather than
// papered over. It is the only remaining un-gated send path — every other
// send-to-model path (composer send, queued-after-attachment-upload,
// regenerate, edit, retry, Atlas lifecycle actions, and the landing-page
// bootstrap send) funnels through `ensureCloudWarningAcked()`.
function handleQueue(payload: SendPayload) {
	normalChatRuntime.queue(payload);
}

// Owner idea (variant A) — a follow-up chip click sends its text as the next
// user message "through the normal send path (respecting the queue/
// generating state)": mirrors MessageInput's own send()/queue() split
// (isGenerating decides which) rather than introducing a third path. Only
// ever called for the LATEST assistant message's chips (MessageBubble's own
// `isLast` gate), so there is no later turn to warn about, unlike
// handleRegenerate.
function handleSendFollowUp(payload: { text: string }) {
	if (isConversationReadOnlyForChat || questionOpen) return;
	const text = payload.text.trim();
	if (!text) return;
	const minimalPayload: SendPayload = {
		message: text,
		attachmentIds: [],
		attachments: [],
		pendingAttachments: [],
	};
	if (isSending) {
		handleQueue(minimalPayload);
		return;
	}
	void handleSend(minimalPayload);
}

async function handleEditFailedMessage() {
	const messageId = await normalChatRuntime.failedMessageForEditing();
	if (messageId) handleStartEdit({ messageId });
	composerFocusRequest += 1;
}

function handleErrorClose() {
	sendError = null;
}

function handleDraftChange(payload: DraftChangePayload) {
	const nextConversationId = payload.conversationId ?? data.conversation.id;
	const nextDraft = createConversationDraftRecord({
		conversationId: nextConversationId,
		draftText: payload.draftText,
		selectedAttachmentIds: payload.selectedAttachmentIds,
		selectedAttachments: payload.selectedAttachments,
		selectedLinkedSources: payload.selectedLinkedSources,
		pendingSkill: payload.pendingSkill,
		atlasMode: payload.atlasMode === true,
		atlasProfile: payload.atlasProfile ?? null,
		clientAtlasTurnId: payload.clientAtlasTurnId ?? null,
	});
	setConversationDraft(nextDraft);
	heldDraft = nextDraft;
	// Clearing the field to display the waiting bubble must not delete the
	// saved copy of the message before its request is actually dispatched.
	if (
		offlineMessage &&
		!payload.draftText.trim() &&
		payload.selectedAttachmentIds.length === 0 &&
		payload.selectedLinkedSources.length === 0 &&
		!payload.pendingSkill &&
		!payload.atlasMode
	)
		return;
	void draftPersistence.persist({
		conversationId: nextConversationId,
		draftText: payload.draftText,
		selectedAttachmentIds: payload.selectedAttachmentIds,
		selectedAttachments: payload.selectedAttachments,
		selectedLinkedSources: payload.selectedLinkedSources,
		pendingSkill: payload.pendingSkill,
		atlasMode: payload.atlasMode === true,
		atlasProfile: payload.atlasProfile ?? null,
		clientAtlasTurnId: payload.clientAtlasTurnId ?? null,
	});
}

let fileDragActive = $state(false);
let fileDragRejected = $state(false);
let dragEnterCount = 0;
let uploadFilesFn: ((files: FileList | null) => Promise<void>) | null = null;

function handleUploadReady(
	uploadFn: (files: FileList | null) => Promise<void>,
) {
	uploadFilesFn = uploadFn;
}

type UploadFileResult =
	| {
			success: true;
			/**
			 * The upload's extraction job rides INSIDE the attachment, on
			 * `PendingAttachment.extraction`. It used to travel beside it only
			 * because that field did not exist when this page was written. An
			 * older server response simply has none, and the composer chip then
			 * looks exactly as it did before the ledger existed.
			 */
			attachment: import("$lib/server/services/knowledge/types").PendingAttachment;
	  }
	| { success: false; fileName: string; error: string };

async function uploadSingleFile(
	file: File,
	conversationId: string,
): Promise<UploadFileResult> {
	try {
		const result = await uploadKnowledgeAttachment(file, conversationId);
		if (result?.artifact) {
			return {
				success: true,
				attachment: {
					artifact: result.artifact,
					promptReady: Boolean(result.promptReady),
					promptArtifactId:
						typeof result.promptArtifactId === "string"
							? result.promptArtifactId
							: null,
					readinessError:
						typeof result.readinessError === "string" &&
						result.readinessError.trim()
							? result.readinessError
							: null,
					// The code beside the sentence is what the composer renders,
					// so a Hungarian user reads Hungarian. The sentence stays for
					// a build whose server has not shipped the codes yet.
					readinessErrorCode: isAttachmentReadinessReason(
						result.readinessErrorCode,
					)
						? result.readinessErrorCode
						: null,
					extraction: extractionFromUploadResponse(result) ?? undefined,
				},
			};
		}
		return {
			success: false,
			fileName: file.name,
			error: $t("knowledge.uploadFailedFallback"),
		};
	} catch (err) {
		// A refused type answers with an i18n key; the `error` string beside it
		// is English whatever the user's language is.
		const refusal = uploadRefusalFromError(err, file);
		return {
			success: false,
			fileName: file.name,
			error: refusal
				? $t(refusal.key, refusal.params)
				: err instanceof Error
					? err.message
					: $t("knowledge.uploadFailedFallback"),
		};
	}
}

function handleUploadFiles(payload: {
	files: File[];
	conversationId: string;
	done: (result: UploadFileResult, index?: number) => void;
}) {
	payload.files.forEach((file, index) => {
		void uploadSingleFile(file, payload.conversationId).then((result) =>
			payload.done(result, index),
		);
	});
}

function handleDragEnter(event: DragEvent) {
	if (!isOsFileDropEvent(event)) return;
	event.preventDefault();
	dragEnterCount += 1;
	fileDragRejected =
		isConversationReadOnlyForChat ||
		isSending ||
		isEditResendPending ||
		questionOpen;
	fileDragActive = true;
}

function handleDragOver(event: DragEvent) {
	if (!isOsFileDropEvent(event)) return;
	event.preventDefault();
	if (event.dataTransfer) {
		event.dataTransfer.dropEffect = fileDragRejected ? "none" : "copy";
	}
}

function handleDragLeave(event: DragEvent) {
	if (!isOsFileDropEvent(event)) return;
	dragEnterCount -= 1;
	if (dragEnterCount <= 0) {
		dragEnterCount = 0;
		fileDragActive = false;
		fileDragRejected = false;
	}
}

function handleDrop(event: DragEvent) {
	dragEnterCount = 0;
	fileDragActive = false;
	fileDragRejected = false;
	if (!isOsFileDropEvent(event)) return;
	event.preventDefault();
	if (
		isConversationReadOnlyForChat ||
		isSending ||
		isEditResendPending ||
		questionOpen
	) {
		return;
	}
	const files = event.dataTransfer?.files;
	if (!files || files.length === 0) return;
	void uploadFilesFn?.(files);
}
</script>

<svelte:window bind:innerWidth={windowWidth} ononline={normalChatRuntime.sendWhenOnline} />

<svelte:head>
	<title>{displayConversationTitle}</title>
</svelte:head>

<div
	class="chat-page flex h-full min-w-0 flex-col" class:composer-drop-active={fileDragActive}
	role="region"
	aria-label={$t('chat.pageRegionLabel')}
	ondragenter={handleDragEnter}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
>
	<div
		class="chat-stage relative flex min-h-0 flex-1 overflow-hidden rounded-lg"
		class:chat-stage-workspace-open={workspaceOpen && workspaceDocuments.length > 0}
		class:stage--incognito={conversationIncognito}
	>
		<div class="chat-main relative flex min-h-0 flex-1 flex-col overflow-hidden">
			<div
				class="chat-title-bar hidden h-10 shrink-0 items-center justify-center border-b border-border px-6 lg:flex"
				class:chat-title-bar-counted={artifactCount > 0}
			>
				<!-- Leading spacer: equal flex-basis to the trailing actions column
				     keeps the title visually centred whether or not the count
				     button is drawn, instead of the title drifting sideways. -->
				<div class="chat-title-bar-side" aria-hidden="true"></div>
				<h1
					class="flex min-w-0 max-w-[min(42rem,72vw)] items-baseline justify-center text-center text-[13px] font-medium leading-5 text-text-primary"
					title={activeProjectName
						? `${activeProjectName} / ${displayConversationTitle}`
						: displayConversationTitle}
					aria-live="polite"
				>
					{#if activeProjectName}
						<!-- The project segment is the way back to the project's own
						     page, where its instructions and its chat list live. The
						     name is the visible text; the accessible name says it is a
						     door, for the same reason the sidebar's button does. -->
						<a
							class="chat-title-project truncate"
							href={`/projects/${activeProjectId}`}
							data-testid="chat-title-project-link"
							aria-label={$t('projects.openA11y', { name: activeProjectName })}
						>{activeProjectName}</a>
						<span class="chat-title-sep" aria-hidden="true">/</span>
					{/if}
					<span class="chat-title-main truncate">
						<ConversationTitleText title={effectiveConversationTitle} />
					</span>
				</h1>
				<div class="chat-title-bar-side chat-title-bar-actions">
					{#if artifactCount > 0}
						<button
							bind:this={artifactCountButtonEl}
							type="button"
							class="artifact-count-button"
							data-testid="artifact-count-button"
							aria-label={artifactCountButtonA11yLabel}
							aria-pressed={isArtifactPanelOpen}
							onclick={handleArtifactCountButtonClick}
						>
							<LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />
							<b>{artifactCount}</b>
							{#if showArtifactPendingDot}
								<span class="artifact-count-dot" data-testid="artifact-count-dot" aria-hidden="true"></span>
							{/if}
						</button>
					{/if}
				</div>
			</div>

			<!-- W6: below the phone breakpoint the counter leaves the header row and
			     becomes a floating pill at the top of the chat, on the reader's right
			     (owner, 2026-11-12: it belongs in its old top position, only floating
			     now). It keeps the header
			     button's count, pending dot and accessible name, opens the same
			     list, and is hidden while the panel covers the chat. It stays in the
			     DOM while it is hidden: other surfaces read its `aria-pressed` to
			     tell that the panel is already open (`artifact-canvas-helpers.ts`,
			     and the 390 px case in `artifacts-panel.spec.ts`), and the desktop
			     button has always stayed mounted too. Above the breakpoint the
			     header's own button is the one counter, unchanged. -->
			{#if artifactCount > 0}
				<div
					class="artifact-counter-pill"
					data-testid="artifact-counter-pill"
					hidden={isArtifactPanelOpen}
				>
					<button
						bind:this={artifactCountButtonCompactEl}
						type="button"
						class="artifact-counter-pill__button"
						data-testid="artifact-count-button-compact"
						aria-label={artifactCountButtonA11yLabel}
						aria-pressed={isArtifactPanelOpen}
						onclick={handleArtifactCountButtonClick}
					>
						<LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />
						<b>{artifactCount}</b>
						{#if showArtifactPendingDot}
							<span
								class="artifact-count-dot"
								data-testid="artifact-count-dot-compact"
								aria-hidden="true"
							></span>
						{/if}
					</button>
				</div>
			{/if}

			<DegradedCapabilitiesBanner isAdmin={data.user?.role === 'admin'} />

			<div class="chat-messages flex flex-1 flex-col overflow-hidden">
				{#if showInitialLoading}
					<!-- The first message of a new conversation lands on a fresh
					     document (the landing sends with a full navigation), so for the
					     moment between its first paint and the stored message being sent
					     there is nothing of the conversation to draw. This area stays
					     part of the chat, quiet and empty, instead of being a second page
					     with a spinner in it for a few frames; the "starting" mark only
					     fades in when the wait lasts (a slow connection, a cold cache). -->
					<div
						class="starting-conversation flex flex-1 items-center justify-center"
						role="status"
						aria-live="polite"
						data-testid="starting-conversation"
					>
						<div class="flex flex-col items-center gap-3">
							<div class="spinner-large" aria-hidden="true"></div>
							<span class="text-sm text-text-muted">{$t('chat.startingConversation')}</span>
						</div>
					</div>
				{:else}
					<ChatMessagePane
						messages={$messages}
						conversationId={data.conversation.id}
						isIncognito={conversationIncognito ?? false}
						composerHeight={composerLayerHeight}
						{isThinkingActive}
						turnRunning={isSending || normalChatRuntimeActive}
						{modelIcons}
						{fileProductionJobs}
						{atlasJobs}
						{pendingWrites}
						contextCompressionMarkers={contextCompressionMarkers}
						{forkOrigin}
						{forkOpening}
						{forkingMessageId}
						showingLinkedMessage={linkedMessageConversationId === data.conversation.id}
						{hasMoreMessages}
						olderMessagesLoading={loadingOlderMessages}
						olderMessagesFailed={olderMessagesFailed}
						{olderMessagesPrependVersion}
						onLoadOlderMessages={handleLoadOlderMessages}
						readOnly={isConversationReadOnlyForChat || questionOpen}
						{questions}
						askActionState={askStateForCards}
						onAnswerQuestion={handleAnswerQuestion}
						onOpenDocument={openArtifactFromChat}
						artifacts={liveArtifacts}
						onToggleDocumentTask={handleToggleDocumentTask}
						alfyActivity={liveDocumentAlfyActivity}
						{activeArtifactId}
						deletedArtifacts={deletedArtifactsForCards}
						{imageCards}
						onImageAction={handleImageAction}
						{videoCards}
						onVideoAction={handleVideoAction}
						onRegenerate={handleRegenerate}
						onSendFollowUp={handleSendFollowUp}
						onStartEdit={handleStartEdit}
						editingMessageId={editingMessage?.id ?? null}
						onFork={handleFork}
						onKeepAsDocument={handleKeepAsDocument}
						{skillDraftActionState}
						onSaveSkillDraft={handleSaveSkillDraft}
						onDismissSkillDraft={handleDismissSkillDraft}
						{instructionSuggestionActionState}
						onReviewInstructionSuggestion={handleReviewInstructionSuggestion}
						onDismissInstructionSuggestion={handleDismissInstructionSuggestion}
						onRetryFileProductionJob={handleRetryFileProductionJob}
						onCancelFileProductionJob={handleCancelFileProductionJob}
						onDismissFileProductionJob={handleDismissFileProductionJob}
						onCancelAtlasJob={handleCancelAtlasJob}
						onAtlasLifecycleAction={handleAtlasLifecycleAction}
						{writeActionState}
						onConfirmWrite={handleConfirmWrite}
						onCancelWrite={handleCancelWrite}
						threadTail={sendError || offlineMessage ? threadFailure : undefined}
					/>
				{/if}
			</div>

			{#snippet threadFailure()}
				{#if offlineMessage}
					<div class="chat-offline-message" data-testid="offline-message">
						<p>{offlineMessage}</p>
						<span>{$t("chat.waitingToSend")}</span>
					</div>
					<ErrorMessage error={$t("chat.error.offline")} offline canRetry={false} testId="chat-thread-error" />
				{:else if sendError}
					{@const canRetry = normalChatRuntimeCanRetry && !editingMessage && !questionOpen && !isSending}
					<ErrorMessage
						error={sendError}
						{canRetry}
						onRetry={handleRetry}
						onClose={handleErrorClose}
						onEdit={canRetry && canEditFailedMessage && !canKeepPartialReply ? handleEditFailedMessage : undefined}
						onKeep={canKeepPartialReply ? normalChatRuntime.keepPartialReply : undefined}
						testId="chat-thread-error"
					/>
				{/if}
			{/snippet}

			<ChatComposerPanel
				dock={documentComposerDock}
				replyPeek={documentReplyPeek}
				onOpenChat={openChatFromDocumentPeek}
				dropState={fileDragActive ? (fileDragRejected ? "blocked" : "ready") : undefined}
				onSend={handleComposerSend}
				onQueue={handleComposerQueue}
				pictureRefs={composerPictures}
				onRemovePictureRef={removeComposerPicture}
				draftPictureOrder={composerPictureOrder}
				imageMarks={heldMarks}
				onClearMarks={() => (heldMarks = null)}
				onRestoreVisualDraft={(pictures, marks) => {
					composerPictures = composerPictures.reduce(addComposerPicture, pictures);
					heldMarks ??= marks;
				}}
				focusRequest={composerFocusRequest}
				typingRequest={composerTypingRequest}
				onOpenAttachment={openComposerAttachment}
				onStop={handleStop}
				onCompact={handleCompact}
				onDraftChange={handleDraftChange}
				onEditQueuedMessage={editQueuedTurn}
				onDeleteQueuedMessage={clearQueuedTurn}
				disabled={isConversationReadOnlyForChat || isEditResendPending || questionOpen || incognitoChoicePending === data.conversation.id}
				waitingForAnswer={questionOpen}
				isGenerating={!isConversationReadOnlyForChat && (isSending || isEditResendPending)}
				canStopStreaming={!isConversationReadOnlyForChat && normalChatRuntimeCanStop}
				waitingForServerUpdate={normalChatRuntimePhase === 'awaiting_update'}
				hasQueuedMessage={Boolean(queuedTurn)}
				queuedMessagePreview={queuedTurn?.message ?? ''}
				maxLength={data.maxMessageLength}
				conversationId={data.conversation.id}
				{contextStatus}
				{attachedArtifacts}
				totalCostUsd={(totalTokens ?? 0) > 0 || (totalCostUsd ?? 0) > 0 ? totalCostUsd : null}
				{lastTurnCostUsd}
				{localReply}
				summedMessageCount={latestRoomSummary?.sourceMessageCount ?? contextStatus?.summedMessageCount ?? 0}
				roomSummary={latestRoomSummary?.summaryExcerpt ?? contextStatus?.summary}
				onCarryOver={!conversationIncognito && !isSending ? handleCarryOver : undefined}
				{totalTokens}
				composerCommandRegistryEnabled={data.composerCommandRegistryEnabled}
				onInstructionCommand={(text) => openInstructionDialog?.(text)}
				{atlasAvailability}
				{personalityProfiles}
				{selectedPersonalityId}
				onPersonalityChange={setSelectedPersonalityId}
				onModelChange={setSelectedConversationModelId}
				reasoningDepth={$selectedReasoningDepth}
				onReasoningDepthChange={setSelectedReasoningDepth}
				memoryIncognito={conversationIncognito}
				onToggleIncognito={hasPersistedMessages || $messages.length || isSending ? undefined : toggleEmptyChatIncognito}
				onMemoryIncognitoChange={(value) =>
					updateConversationMemoryIncognitoLocal(data.conversation.id, value)}
				draftText={conversationDraft?.draftText ?? ''}
				draftAttachments={conversationDraft?.selectedAttachments ?? []}
				draftLinkedSources={conversationDraft?.selectedLinkedSources ?? []}
				draftPendingSkill={conversationDraft?.pendingSkill ?? null}
				draftAtlasMode={conversationDraft?.atlasMode === true}
				draftAtlasProfile={conversationDraft?.atlasProfile ?? null}
				draftClientAtlasTurnId={conversationDraft?.clientAtlasTurnId ?? null}
				draftVersion={conversationDraft?.updatedAt ?? 0}
				draftTakeoverVersion={composerDraftTakeoverVersion}
				resetRequest={composerResetRequest}
				editing={composerEditing}
				onEditSubmit={handleEditSubmit}
				onEditCancel={handleEditCancel}
				onUploadReady={handleUploadReady}
				onUploadFiles={handleUploadFiles}
				bind:activeCapabilities={composerActiveCapabilities}
				beforeSend={prepareTurn}
				checkingCloudWarning={cloudWarningChecking}
				onCapabilitiesReady={handleCapabilitiesReady}
				onLayerHeightChange={handleComposerLayerHeight}
				placeholder={composerPlaceholder}
			/>
		</div>

		<DocumentWorkspace
			open={workspaceOpen}
			presentation={workspacePresentation}
			{returnToDockedOnExpandedClose}
			reserveDock
			readAloudComposer
			allowDocumentComposer={!isConversationReadOnlyForChat && !questionOpen && !editingMessage && !isEditResendPending && incognitoChoicePending !== data.conversation.id}
			bind:composerDock={documentComposerDock}
			onDockPreferredChange={(width) => (dockPreferredWidth = width)}
			documents={liveWorkspaceDocuments}
			availableDocuments={availableWorkspaceDocumentsWithArtifacts}
			activeDocumentId={activeWorkspaceDocumentId}
			conversationId={data.conversation.id}
			incognito={conversationIncognito ?? false}
			alfyActivity={liveDocumentAlfyActivity}
			list={{
				open: artifactListOpen,
				items: artifactWorkspaceItems,
				title: $t('artifacts.panel.title'),
				pending: regeneratingRows,
			}}
			onToggleDocumentTask={handleToggleDocumentTask}
			onListOpenChange={(open) => {
				artifactListOpen = open;
				// Showing the list shows the panel: after a delete the item
				// that held it open is gone, and "back to the list" must not
				// leave a closed panel behind.
				if (open) workspaceOpen = true;
			}}
			historyWanted={artifactHistoryOpen}
			onHistoryOpenChange={(open) => (artifactHistoryOpen = open)}
			onSelectDocument={selectWorkspaceDocument}
			onOpenDocument={(document) =>
				openWorkspaceDocument(document, { preservePresentation: true })}
			onJumpToSource={handleJumpToWorkspaceSource}
			onCloseDocument={closeWorkspaceDocument}
			onCloseWorkspace={closeWorkspace}
			onPresentationChange={(nextPresentation) => {
				workspacePresentation = nextPresentation;
			}}
			onPendingReviewCountChange={handlePendingReviewCountChange}
			onDeleteArtifact={handleDeleteArtifact}
			onFlushReady={handleFlushReady}
			{artifactVersionMessages}
			onShowChatMessage={handleShowChatMessage}
			onAttachPicture={attachPicture}
			marks={panelMarks}
			onMarksChange={handleMarksChange}
			onMarksContinue={handleMarksContinue}
			currentUser={data.user}
		/>
	</div>

	<!-- `/instruction` from this chat's composer: the shared dialog, scoped to
	     the project this conversation sits in (null for a loose chat, which
	     leaves the personal scope alone). -->
	<InstructionCommandDialog
		projectId={activeProjectId}
		onOpenReady={(openWith) => (openInstructionDialog = openWith)}
	/>

	{#if cloudWarningOpen}
		<CloudConnectorWarningModal
			cloudModelId={$selectedModel}
			onCancel={handleCloudWarningCancel}
			onContinue={handleCloudWarningContinue}
			onEnableLocalMode={handleCloudWarningEnableLocalMode}
		/>
	{/if}
</div>

<style>
	.chat-main {
		flex: 1 1 0%;
		min-width: 0;
	}

	/* History's "From the chat" flashes the message that made a version: a 3 px
	   accent ring that fades over 900 ms (the redesign's #17), and the ring alone,
	   still, for a reader who asked for reduced motion. */
	:global(.history-flash) {
		border-radius: var(--radius-md);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 55%, transparent);
		animation: history-flash-fade 900ms var(--ease-out) forwards;
	}

	@keyframes history-flash-fade {
		from {
			background: color-mix(in srgb, var(--accent) 16%, transparent);
		}
		to {
			background: transparent;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.history-flash) {
			animation: none;
		}
	}

	.chat-messages {
		min-width: 0;
	}

	.chat-title-bar {
		background: color-mix(in srgb, var(--surface-page) 92%, transparent 8%);
	}

	/* Equal-width leading/trailing columns keep the centred title from
	   drifting when the count button is or is not drawn (Slice 0 Task S7). */
	.chat-title-bar-side {
		display: flex;
		flex: 1 1 0;
		min-width: 0;
	}

	.chat-title-bar-actions {
		justify-content: flex-end;
	}

	/* The count chip hangs off the bar's right column, and the spacer opposite keeps
	   the title centred: while the chip is drawn both columns keep the room it takes
	   (its 58 px, less the 12 px it leans into the bar's gutter, and a gap), so a long
	   title gives way (it truncates) instead of running under the chip: 4 px at 1280
	   and 19 px at 1100 beside a docked panel in a project chat (RC-A). */
	.chat-title-bar-counted .chat-title-bar-side {
		min-width: 4rem;
	}

	/* Wave 2.5 polish G1-B (owner: "pushed a bit more to the right"): the
	   mockup's `#madeBtn` sits 12px from the header's right edge, not 24px.
	   The bar keeps its 24px gutter — so the title's centring, which comes
	   from the two equal side columns, does not move — and the button leans
	   12px into it. A negative margin on the button itself (not on its
	   column) changes nothing about how the columns are sized. */
	.chat-title-bar-actions .artifact-count-button {
		margin-right: -0.75rem;
	}

	.artifact-count-button {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		height: 28px;
		border: none;
		border-radius: var(--radius-md);
		background: transparent;
		padding: 0 0.5rem;
		color: var(--text-muted);
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		cursor: pointer;
		transition: background-color var(--duration-standard) var(--ease-out);
	}

	.artifact-count-button:hover {
		background: var(--surface-elevated);
		color: var(--text-primary);
	}

	.artifact-count-button:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--focus-ring) inset;
	}

	/* Wave 2.5 Step 4 (redesign §5.2/§5.3): "pressed" while the panel is
	   open, mirroring the mockup's `.made-btn[aria-expanded="true"]`. */
	.artifact-count-button[aria-pressed='true'] {
		background: var(--accent-tint);
		color: var(--accent-text);
	}

	/* The pending-change dot — "a change waits while the panel is closed". */
	.artifact-count-dot {
		width: 7px;
		height: 7px;
		margin-left: -0.05rem;
		border-radius: 50%;
		background: var(--accent-fill);
		box-shadow: 0 0 0 2px var(--surface-page);
	}

	/* W6 — the phone's counter, a floating pill in the jump-to-latest controls'
	   corner (`ConversationJumpRail.svelte`'s capsule, `MessageArea.svelte`'s
	   round button): same elevated surface, border, shadow and radius family,
	   a touch target of at least 44x44. The placement helper keeps it above
	   the jump controls' reserve and the composer; the right-edge safe area
	   keeps it off the screen's rounded side, and the measured composer already
	   carries the bottom one. Above the breakpoint it is not drawn at all: the
	   header's button is the counter there. */
	.artifact-counter-pill {
		position: absolute;
		right: max(var(--space-md), env(safe-area-inset-right, 0px));
		/* The reader's old top corner (owner, 2026-11-12), now floating over the
		   thread instead of taking a row. The shell header above already carries
		   the top safe-area inset, so this only keeps its own small gap. */
		top: var(--space-xs);
		z-index: 6;
		display: flex;
		pointer-events: none;
	}

	/* The pill stays in the DOM while the panel is open (its `aria-pressed` is
	   how other surfaces see that the panel is already up), so hide it here.
	   The author `display: flex` above would otherwise beat the `hidden`
	   attribute's own user-agent style. */
	.artifact-counter-pill[hidden] {
		display: none;
	}

	.artifact-counter-pill__button {
		pointer-events: auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-width: 44px;
		min-height: 44px;
		padding: 0 0.875rem;
		border: 1px solid var(--border-default);
		border-radius: 999px;
		background: var(--surface-elevated);
		box-shadow: var(--shadow-md);
		color: var(--text-secondary);
		font-family: var(--font-sans);
		font-size: var(--text-sm);
		cursor: pointer;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			color var(--duration-standard) var(--ease-out);
	}

	.artifact-counter-pill__button b {
		color: var(--text-primary);
		font-weight: 700;
	}

	.artifact-counter-pill__button:hover {
		background: var(--surface-page);
		color: var(--text-primary);
	}

	.artifact-counter-pill__button:focus-visible {
		outline: none;
		box-shadow:
			var(--shadow-md),
			0 0 0 2px var(--focus-ring);
	}

	/* The dot's ring is the surface it sits on, as on the header button. */
	.artifact-counter-pill__button .artifact-count-dot {
		box-shadow: 0 0 0 2px var(--surface-elevated);
	}

	@media (min-width: 1024px) {
		.artifact-counter-pill {
			display: none;
		}
	}

	/* Project breadcrumb: dimmed relative to the title so the title itself
	   still reads as the primary label. Capped narrower than the title so a
	   long project name can't crowd it out; the title gets the remaining
	   space and truncates on its own if still too tight. */
	.chat-title-project {
		flex: 0 1 auto;
		min-width: 0;
		max-width: 9rem;
		color: var(--text-muted);
		text-decoration: none;
		transition: color var(--duration-standard) var(--ease-out);
	}

	.chat-title-project:hover,
	.chat-title-project:focus-visible {
		color: var(--text-primary);
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.chat-title-sep {
		flex-shrink: 0;
		margin: 0 0.4rem;
		color: var(--text-muted);
		opacity: 0.6;
	}

	.chat-title-main {
		flex: 1 1 auto;
		min-width: 3rem;
	}

	.chat-stage-workspace-open .chat-main :global(.scroll-container > div),
	.chat-stage-workspace-open .chat-main :global(.composer-shell) {
		margin-left: auto;
		margin-right: auto;
	}

	.spinner-large {
		width: 32px;
		height: 32px;
		border: 3px solid color-mix(in srgb, var(--border-default) 50%, transparent 50%);
		border-top-color: var(--accent);
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to { transform: rotate(360deg); }
	}

	/* Invisible for the first moments, then in: a bootstrap that takes the
	   usual few dozen milliseconds never shows it. */
	.starting-conversation {
		opacity: 0;
		animation: starting-fade-in var(--duration-emphasis) var(--ease-out) 600ms
			forwards;
	}

	@keyframes starting-fade-in {
		to { opacity: 1; }
	}
</style>
