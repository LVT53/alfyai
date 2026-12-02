<script lang="ts">
import type { Snippet } from "svelte";
import MessageArea from "$lib/components/chat/MessageArea.svelte";
import WriteConfirmSheet from "$lib/components/chat/WriteConfirmSheet.svelte";
import type { DocumentAlfyActivity } from "$lib/components/artifacts/document/alfy-activity";
import type { DeletedArtifacts } from "$lib/components/artifacts/deleted-artifacts";
import type { ImageCardActionHandler } from "$lib/components/artifacts/image/image-card-view";
import type { VideoCardActionHandler } from "$lib/components/artifacts/video/video-card-view";
import type { ImageCardView } from "$lib/server/services/images/read-model";
import type { VideoCardView } from "$lib/server/services/images/video/read-model";
import type { ArtifactCardSummary } from "$lib/server/services/artifacts/types";
import type {
	AtlasAction,
	AtlasJobCard,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { WriteAnswerState } from "$lib/components/chat/write-card-view";
import type { PendingWrite } from "$lib/server/services/connections/pending-write-dto";
import type { ContextCompressionMarker } from "$lib/server/services/context-compression";
import type { ConversationForkOrigin } from "$lib/server/services/conversation-forks";
import type { FileProductionJob } from "$lib/server/services/file-production/types";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import type { ChatMessage } from "$lib/server/services/messages-types";
import type { AskAnswer, AskQuestionDto } from "$lib/shared/ask-user";
import type { InstructionSuggestion } from "$lib/shared/instructions";
import type { MessageRegeneratePayload } from "../_helpers";

let {
	threadTail,
	messages,
	conversationId,
	composerHeight = 0,
	isIncognito = false,
	isThinkingActive,
	turnRunning = false,
	modelIcons = {},
	fileProductionJobs = [],
	atlasJobs = [],
	pendingWrites = [],
	contextCompressionMarkers = [],
	forkOrigin = null,
	forkOpening = false,
	forkingMessageId = null,
	showingLinkedMessage = false,
	hasMoreMessages = false,
	olderMessagesLoading = false,
	olderMessagesFailed = false,
	olderMessagesPrependVersion = 0,
	onLoadOlderMessages = undefined,
	readOnly = false,
	onOpenDocument,
	onRegenerate,
	onSendFollowUp,
	onStartEdit,
	editingMessageId = null,
	onFork,
	onKeepAsDocument,
	skillDraftActionState = {},
	onSaveSkillDraft,
	onDismissSkillDraft,
	instructionSuggestionActionState = {},
	onReviewInstructionSuggestion,
	onDismissInstructionSuggestion,
	onRetryFileProductionJob,
	onCancelFileProductionJob,
	onDismissFileProductionJob,
	onCancelAtlasJob,
	onAtlasLifecycleAction,
	writeActionState = {},
	onConfirmWrite = undefined,
	onCancelWrite = undefined,
	artifacts = [],
	onToggleDocumentTask = undefined,
	alfyActivity = null,
	activeArtifactId = null,
	deletedArtifacts = undefined,
	imageCards = [],
	onImageAction = undefined,
	videoCards = [],
	onVideoAction = undefined,
	questions = [],
	askActionState = {},
	onAnswerQuestion = undefined,
}: {
	threadTail?: Snippet;
	messages: ChatMessage[];
	conversationId: string;
	/** The composer layer's measured height; keeps the jump-to-latest button above it. */
	composerHeight?: number;
	/** Renders the one-time "Off the record from here" opening mark. */
	isIncognito?: boolean;
	isThinkingActive: boolean;
	turnRunning?: boolean;
	modelIcons?: Record<string, string | null | undefined>;
	fileProductionJobs?: FileProductionJob[];
	atlasJobs?: AtlasJobCard[];
	pendingWrites?: PendingWrite[];
	contextCompressionMarkers?: ContextCompressionMarker[];
	forkOrigin?: ConversationForkOrigin | null;
	forkOpening?: boolean;
	forkingMessageId?: string | null;
	/** See MessageArea's prop of the same name. */
	showingLinkedMessage?: boolean;
	/** See MessageArea's prop of the same name: the bounded window has more before it. */
	hasMoreMessages?: boolean;
	olderMessagesLoading?: boolean;
	olderMessagesFailed?: boolean;
	olderMessagesPrependVersion?: number;
	onLoadOlderMessages?: (() => void | Promise<void>) | undefined;
	readOnly?: boolean;
	onOpenDocument: (document: DocumentWorkspaceItem) => void;
	onRegenerate: (payload: MessageRegeneratePayload) => void;
	onSendFollowUp?: (payload: { text: string }) => void;
	onStartEdit: (payload: { messageId: string }) => void;
	/** The message the composer is editing, if any. */
	editingMessageId?: string | null;
	onFork?: (payload: { messageId: string }) => void | Promise<void>;
	onKeepAsDocument?: (payload: { messageId: string }) => void | Promise<void>;
	skillDraftActionState?: Record<
		string,
		{ busy?: boolean; error?: string | null }
	>;
	onSaveSkillDraft?: (payload: {
		messageId: string;
		draftId: string;
	}) => void | Promise<void>;
	onDismissSkillDraft?: (payload: {
		messageId: string;
		draftId: string;
	}) => void | Promise<void>;
	instructionSuggestionActionState?: Record<
		string,
		{ busy?: boolean; error?: string | null }
	>;
	onReviewInstructionSuggestion?: (payload: {
		messageId: string;
		suggestion: InstructionSuggestion;
	}) => void | Promise<void>;
	onDismissInstructionSuggestion?: (payload: {
		messageId: string;
		suggestion: InstructionSuggestion;
	}) => void | Promise<void>;
	onRetryFileProductionJob?: (jobId: string) => void | Promise<void>;
	onCancelFileProductionJob?: (jobId: string) => void | Promise<void>;
	onDismissFileProductionJob?: (jobId: string) => void | Promise<void>;
	onCancelAtlasJob?: (jobId: string) => void | Promise<void>;
	onAtlasLifecycleAction?: (payload: {
		jobId: string;
		action: AtlasAction;
		message: string;
		profile: AtlasProfile;
	}) => void | Promise<void>;
	writeActionState?: Record<string, WriteAnswerState>;
	onConfirmWrite?: (writeId: string) => void | Promise<void>;
	onCancelWrite?: (writeId: string) => void | Promise<void>;
	/** `ConversationDetail.artifacts` (Feature 2), for every message's in-chat card. */
	artifacts?: ArtifactCardSummary[];
	onToggleDocumentTask?: (
		artifactId: string,
		blockId: string,
		checked: boolean,
	) => void;
	/** Forwarded to every message's in-chat card (Wave 2.5 Step 12). */
	alfyActivity?: DocumentAlfyActivity | null;
	/** Forwarded to every message's in-chat card (Wave 2.5 Step 13). */
	activeArtifactId?: string | null;
	/** Polish G2-A: which items were deleted, and the Regenerate that makes one again. See ToolActivityRow's own prop doc. */
	deletedArtifacts?: DeletedArtifacts | undefined;
	/** The chat's picture cards, for each reply's make_image cards (plan 2b T2). */
	imageCards?: ImageCardView[];
	onImageAction?: ImageCardActionHandler | undefined;
	/** The chat's video cards, for each reply's make_video cards (video plan, slice 3b). */
	videoCards?: VideoCardView[];
	onVideoAction?: VideoCardActionHandler | undefined;
	/** The chat's questions ("Ask me first"); MessageArea draws those of its own `conversationId`. */
	questions?: AskQuestionDto[];
	/** The page's state for each question, by id: an answer is going out (`busy`), or did not go through (`failed`). */
	askActionState?: Record<string, { busy?: boolean; failed?: boolean }>;
	/** The person answered a card; the page takes it by raising the question's `busy`, or refuses it and sets nothing. */
	onAnswerQuestion?:
		| ((questionId: string, answer: AskAnswer) => void)
		| undefined;
} = $props();
</script>

<div
	class="message-layer message-layer-active flex min-h-0 flex-1"
	class:message-layer-fork-opening={forkOpening}
	data-fork-opening={forkOpening ? 'true' : undefined}
	aria-busy={forkOpening ? 'true' : undefined}
>
	<MessageArea
		{threadTail}
		{messages}
		{conversationId}
		{composerHeight}
		{isIncognito}
		{isThinkingActive}
		{modelIcons}
		{fileProductionJobs}
		{atlasJobs}
		{pendingWrites}
		{contextCompressionMarkers}
		{forkOrigin}
		{forkingMessageId}
		{showingLinkedMessage}
		{hasMoreMessages}
		{olderMessagesLoading}
		{olderMessagesFailed}
		{olderMessagesPrependVersion}
		{onLoadOlderMessages}
		{readOnly}
		{onOpenDocument}
		{onRegenerate}
		{onSendFollowUp}
		{onStartEdit}
		{editingMessageId}
		{onFork}
		{onKeepAsDocument}
		{skillDraftActionState}
		{onSaveSkillDraft}
		{onDismissSkillDraft}
		{instructionSuggestionActionState}
		{onReviewInstructionSuggestion}
		{onDismissInstructionSuggestion}
		{onRetryFileProductionJob}
		{onCancelFileProductionJob}
		{onDismissFileProductionJob}
		{onCancelAtlasJob}
		{onAtlasLifecycleAction}
		{writeActionState}
		{onConfirmWrite}
		{onCancelWrite}
		{artifacts}
		{onToggleDocumentTask}
		{alfyActivity}
		{activeArtifactId}
		{deletedArtifacts}
		{imageCards}
		{onImageAction}
		{videoCards}
		{onVideoAction}
		{questions}
		{askActionState}
		{onAnswerQuestion}
	/>
</div>

<WriteConfirmSheet
	writes={pendingWrites}
	held={turnRunning}
	actionState={writeActionState}
	onConfirm={onConfirmWrite}
	onCancel={onCancelWrite}
/>

<style>
	.message-layer {
		opacity: 0;
		transform: translateY(18px);
		pointer-events: none;
		transition:
			opacity 220ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.message-layer-active {
		opacity: 1;
		transform: translateY(0);
		pointer-events: auto;
	}

	.message-layer-fork-opening {
		animation: forkPaneOpen 260ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	@keyframes forkPaneOpen {
		from {
			opacity: 0.72;
			transform: translateY(10px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.message-layer,
		.message-layer-fork-opening {
			animation: none;
			transition: none;
			transform: none;
		}
	}
</style>
