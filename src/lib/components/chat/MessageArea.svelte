<script lang="ts">
import { type Snippet, tick, untrack } from "svelte";
import { fade, fly } from "svelte/transition";
import {
	MOTION_DURATION,
	MOTION_EASE,
	prefersReducedMotion,
	reducedMotionAware,
} from "$lib/utils/motion";
import { browser } from "$app/environment";
import { t } from "$lib/i18n";
import {
	AlertCircle,
	ChevronDown,
	Download,
	GitBranch,
	Layers,
	LoaderCircle,
	Eye,
	EyeOff,
	RotateCw,
	VenetianMask,
} from "@lucide/svelte";
import type {
	AtlasAction,
	AtlasJobCard,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { DocumentAlfyActivity } from "$lib/components/artifacts/document/alfy-activity";
import type { DeletedArtifacts } from "$lib/components/artifacts/deleted-artifacts";
import type { ImageCardActionHandler } from "$lib/components/artifacts/image/image-card-view";
import type { VideoCardActionHandler } from "$lib/components/artifacts/video/video-card-view";
import type { ImageCardView } from "$lib/server/services/images/read-model";
import type { VideoCardView } from "$lib/server/services/images/video/read-model";
import type { ArtifactCardSummary } from "$lib/server/services/artifacts/types";
import type { WriteAnswerState } from "$lib/components/chat/write-card-view";
import type { PendingWrite } from "$lib/server/services/connections/pending-write-dto";
import type { ContextCompressionMarker } from "$lib/server/services/context-compression";
import type { ConversationForkOrigin } from "$lib/server/services/conversation-forks";
import type { FileProductionJob } from "$lib/server/services/file-production/types";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import type { ChatMessage } from "$lib/server/services/messages-types";
import type { AskAnswer, AskQuestionDto } from "$lib/shared/ask-user";
import type { InstructionSuggestion } from "$lib/shared/instructions";
import InstructionSuggestionRow from "./InstructionSuggestionRow.svelte";
import MessageBubble from "./MessageBubble.svelte";
import ReadFromHere from "$lib/components/read-aloud/ReadFromHere.svelte";
import LogoMark from "./LogoMark.svelte";
import ConversationJumpRail from "./ConversationJumpRail.svelte";
import { buildJumpRailTurns } from "./jump-rail";
import { placeReplySegments } from "./reply-segments";
import {
	threadFocusRequest,
	type ThreadFocusRequest,
} from "$lib/stores/thread-focus";
import { createDampedFollow } from "$lib/utils/damped-follow";
import { MESSAGE_JUMP_GAP_PX, jumpOffset } from "./message-jump-offset";
import { threadEndScrollTop, transformShiftYPx } from "./thread-end-target";

let {
	threadTail,
	messages = [],
	conversationId = null,
	composerHeight = 0,
	isIncognito = false,
	isThinkingActive = false,
	modelIcons = {},
	fileProductionJobs = [],
	atlasJobs = [],
	pendingWrites = [],
	contextCompressionMarkers = [],
	forkOrigin = null,
	forkingMessageId = null,
	showingLinkedMessage = false,
	hasMoreMessages = false,
	olderMessagesLoading = false,
	olderMessagesFailed = false,
	olderMessagesPrependVersion = 0,
	onLoadOlderMessages = undefined,
	readOnly = false,
	onRegenerate = undefined,
	onSendFollowUp = undefined,
	onStartEdit = undefined,
	editingMessageId = null,
	onFork = undefined,
	onKeepAsDocument = undefined,
	onOpenDocument = undefined,
	skillDraftActionState = {},
	onSaveSkillDraft = undefined,
	onDismissSkillDraft = undefined,
	instructionSuggestionActionState = {},
	onReviewInstructionSuggestion = undefined,
	onDismissInstructionSuggestion = undefined,
	onRetryFileProductionJob = undefined,
	onCancelFileProductionJob = undefined,
	onDismissFileProductionJob = undefined,
	onCancelAtlasJob = undefined,
	onAtlasLifecycleAction = undefined,
	onRetryContextCompression = undefined,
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
	messages?: ChatMessage[];
	conversationId?: string | null;
	/** Measured composer-layer height; the jump-to-latest button sits above it. */
	composerHeight?: number;
	/**
	 * Incognito, one-way (docs/plans/incognito-one-way-spec.md §5). Renders
	 * the opening mark — a single dashed-hairline row, once, before the first
	 * message — for every incognito conversation (new or reopened), never for
	 * a normal one. Part of the scrolling thread, not a sticky banner.
	 */
	isIncognito?: boolean;
	isThinkingActive?: boolean;
	modelIcons?: Record<string, string | null | undefined>;
	fileProductionJobs?: FileProductionJob[];
	atlasJobs?: AtlasJobCard[];
	pendingWrites?: PendingWrite[];
	contextCompressionMarkers?: ContextCompressionMarker[];
	forkOrigin?: ConversationForkOrigin | null;
	forkingMessageId?: string | null;
	/**
	 * The page has brought one particular message into view for the reader —
	 * a search result, a jump to a document's source. It does that before the
	 * thread has rendered, and holding a position of our own (see
	 * `heldPosition`) would pull the view away from it, so while this is true
	 * the thread holds none.
	 */
	showingLinkedMessage?: boolean;
	/**
	 * More messages wait before the loaded window (the page opened the chat on a
	 * bounded window): the thread's top offers the one "Load older messages" control.
	 */
	hasMoreMessages?: boolean;
	/** That older page is on its way; the control stays in its row, off. */
	olderMessagesLoading?: boolean;
	/** The last older page could not be read; the thread's top says so. */
	olderMessagesFailed?: boolean;
	/**
	 * Rises once for every older page the page prepended. A prepend is not a new
	 * message: it grows the thread above the reader, so the scroll orchestrator
	 * must not take them to the end, and the control's own handler puts the view
	 * back where it was by the height that was added.
	 */
	olderMessagesPrependVersion?: number;
	/** The page fetches the older page; the thread owns where the reader's view is. */
	onLoadOlderMessages?: (() => void | Promise<void>) | undefined;
	readOnly?: boolean;
	onRegenerate?: ((payload: { messageId: string }) => void) | undefined;
	onSendFollowUp?: ((payload: { text: string }) => void) | undefined;
	/** The pencil on a message: the page starts editing it in the composer. */
	onStartEdit?: ((payload: { messageId: string }) => void) | undefined;
	/**
	 * The message the composer is editing, dimmed while it is. The others are
	 * read-only meanwhile: a regenerate, a fork or a follow-up would change what
	 * the edit is about to delete, and a second pencil would drop what was typed.
	 */
	editingMessageId?: string | null;
	onFork?:
		| ((payload: { messageId: string }) => void | Promise<void>)
		| undefined;
	onKeepAsDocument?:
		| ((payload: { messageId: string }) => void | Promise<void>)
		| undefined;
	onOpenDocument?:
		| ((
				document: DocumentWorkspaceItem,
				options?: {
					preservePresentation?: boolean;
					presentation?: "docked" | "expanded";
				},
		  ) => void)
		| undefined;
	skillDraftActionState?: Record<
		string,
		{ busy?: boolean; error?: string | null }
	>;
	onSaveSkillDraft?:
		| ((payload: {
				messageId: string;
				draftId: string;
		  }) => void | Promise<void>)
		| undefined;
	onDismissSkillDraft?:
		| ((payload: {
				messageId: string;
				draftId: string;
		  }) => void | Promise<void>)
		| undefined;
	instructionSuggestionActionState?: Record<
		string,
		{ busy?: boolean; error?: string | null }
	>;
	onReviewInstructionSuggestion?:
		| ((payload: {
				messageId: string;
				suggestion: InstructionSuggestion;
		  }) => void | Promise<void>)
		| undefined;
	onDismissInstructionSuggestion?:
		| ((payload: {
				messageId: string;
				suggestion: InstructionSuggestion;
		  }) => void | Promise<void>)
		| undefined;
	onRetryFileProductionJob?: ((jobId: string) => void) | undefined;
	onCancelFileProductionJob?: ((jobId: string) => void) | undefined;
	onDismissFileProductionJob?: ((jobId: string) => void) | undefined;
	onCancelAtlasJob?: ((jobId: string) => void) | undefined;
	onAtlasLifecycleAction?:
		| ((payload: {
				jobId: string;
				action: AtlasAction;
				message: string;
				profile: AtlasProfile;
		  }) => void)
		| undefined;
	onRetryContextCompression?:
		| ((payload: { markerId: string }) => void | Promise<void>)
		| undefined;
	writeActionState?: Record<string, WriteAnswerState>;
	onConfirmWrite?: ((writeId: string) => void | Promise<void>) | undefined;
	onCancelWrite?: ((writeId: string) => void | Promise<void>) | undefined;
	/** `ConversationDetail.artifacts` (Feature 2), forwarded to every message's in-chat card for its preview. See ThinkingBlock's own prop doc. */
	artifacts?: ArtifactCardSummary[];
	onToggleDocumentTask?:
		| ((artifactId: string, blockId: string, checked: boolean) => void)
		| undefined;
	/** Forwarded to every message's in-chat card (Wave 2.5 Step 12). See ThinkingBlock's own prop doc. */
	alfyActivity?: DocumentAlfyActivity | null;
	activeArtifactId?: string | null;
	/** Polish G2-A: which items were deleted, and the Regenerate that makes one again. See ToolActivityRow's own prop doc. */
	deletedArtifacts?: DeletedArtifacts | undefined;
	/** The chat's picture cards, for each reply's make_image cards (plan 2b T2). */
	imageCards?: ImageCardView[];
	onImageAction?: ImageCardActionHandler | undefined;
	/** The chat's video cards, for each reply's make_video cards (video plan, slice 3b). */
	videoCards?: VideoCardView[];
	onVideoAction?: VideoCardActionHandler | undefined;
	/**
	 * The chat's questions ("Ask me first"): Alfy stopped a reply to ask the person.
	 * Each is drawn in the segment that asked it, as a card while it waits and then as
	 * a folded line. The messages are read-only meanwhile (the page passes `readOnly`);
	 * the card is not.
	 */
	questions?: AskQuestionDto[];
	/** The page's state for each question, by question id: an answer is going out (`busy`), or did not go through (`failed`). */
	askActionState?: Record<string, { busy?: boolean; failed?: boolean }>;
	/** The person answered a card. The page takes the answer by raising the question's `busy` before it awaits anything, or refuses it and sets nothing. */
	onAnswerQuestion?:
		| ((questionId: string, answer: AskAnswer) => void)
		| undefined;
} = $props();

const flyOut = reducedMotionAware(fly);
const fadeAware = reducedMotionAware(fade);

let scrollContainer = $state<HTMLDivElement | null>(null);
// The thread inside the scroll container; its size changes as replies render.
let threadContent = $state<HTMLDivElement | null>(null);
let forkBoundaryMarker = $state<HTMLDivElement | null>(null);
// B2 — $state (not a plain let) so the "jump to latest" button's visibility
// can react to it directly; see queueActiveJumpRailTurnUpdate for how it
// stays in sync with both scroll events and content-only changes (streaming
// growth without a scroll event).
let shouldAutoScroll = $state(true);
// B2 — actual measured distance (px) from the bottom of the scrollable
// content, refreshed alongside shouldAutoScroll. Needed in addition to
// shouldAutoScroll because a couple of call sites (fork-boundary alignment,
// jump-rail scrollToMessage) force shouldAutoScroll to false unconditionally
// even when they land exactly at the live edge — this is the real signal for
// "is there actually anything below the viewport to jump to".
let distanceToBottomPx = $state(0);
let lastMessageCount = 0;
let lastFileProductionJobCount = 0;
let lastImageCardCount = 0;
let lastVideoCardCount = 0;
let lastAtlasJobUpdateKey = "";
let lastContextCompressionMarkerCount = 0;
let lastConversationId: string | null = null;
// The older-page count the scroll orchestrator last saw. A prepend grows the
// thread above the reader, so it must not be read as a new message at the end.
let lastOlderMessagesPrependVersion = 0;
// The reader's place when they asked for the older page, taken before the page
// answers and put back once its rows have been laid out.
let pendingOlderMessagesAnchor: {
	scrollTop: number;
	scrollHeight: number;
	prependVersion: number;
} | null = null;
let shouldJumpToConversationBottom = false;
let pendingForkBoundaryMessageId: string | null = null;
let lastForkBoundaryJumpKey: string | null = null;
let pendingRestoreScroll: number | null = null;
let activeJumpRailTurnId = $state<string | null>(null);
let jumpRailActiveUpdateQueued = false;
// The reply streaming as of the scroll effect's last run, and whether the
// thread was following it then (the streaming follow rule in that effect).
let lastStreamingAssistantMessageId: string | null = null;
let followingStreamingReply = false;

/**
 * The position the view is held at while the thread settles, or null once
 * the reader — or a streaming reply — owns it.
 *
 * Jumping to the latest message happens before the thread has its final
 * height: every assistant reply renders its markdown asynchronously (a lazily
 * imported parser, then code highlighting), and images, cards and web fonts
 * land later still. A single jump therefore stops at the bottom of a
 * half-rendered thread and the rest grows in beneath the composer, leaving
 * the reader at the top of the last reply. So a jump also sets this target,
 * and a ResizeObserver re-applies it whenever the thread or its viewport
 * changes size: "bottom" keeps the end of the thread in view (its bottom, or the
 * top of a waiting question's card that does not fit: `endScrollTop`); a number
 * is the position a reload restores, held until the thread is tall enough to
 * show it.
 *
 * The hold ends when the reader takes over — a scroll up the thread, a press
 * or a key inside it, or a wheel turned while the hold is on a waiting card's
 * top (`releaseCardTopHold`) — and when a reply streams: the streaming follow
 * rules below stay exactly as they were.
 */
let heldPosition: "bottom" | number | null = null;
// Where the view was when last looked at — a scroll event or our own write —
// so that a scroll up the thread can be told from content growing below it.
let lastKnownScrollTop = 0;
// Holding needs a ResizeObserver to see the thread change size; without one
// the jump itself is all there is.
const canHoldPosition = browser && typeof ResizeObserver !== "undefined";

/**
 * While the page brings a linked message into view the thread makes no move
 * of its own toward the latest one — no hold, no jump, no streaming follow.
 * Read untracked: the scroll effect below calls this and must not re-run
 * when the page starts or stops showing a linked message.
 */
function pageShowsLinkedMessage(): boolean {
	return untrack(() => showingLinkedMessage);
}

function holdPosition(target: "bottom" | number) {
	heldPosition = canHoldPosition && !pageShowsLinkedMessage() ? target : null;
	lastKnownScrollTop = scrollContainer?.scrollTop ?? 0;
}

function releaseHeldPosition() {
	heldPosition = null;
}

/**
 * The reader's wheel hands the view to them, but only from a hold on a waiting card's
 * top (`endScrollTop` puts the end of the thread short of its bottom): a scroll down
 * inside a tall card would otherwise leave the hold set, and the next resize of the
 * thread would pull the view back to the card's top. A hold on the real bottom is not
 * released by it, so a thread that is still settling, or a trackpad's momentum after a
 * jump, keeps its hold. Passive: it only watches.
 */
function releaseCardTopHold() {
	const container = scrollContainer;
	if (!container || heldPosition !== "bottom") return;
	if (
		endScrollTop(container.scrollHeight) <
		container.scrollHeight - container.clientHeight
	) {
		releaseHeldPosition();
	}
}

$effect(() => {
	if (showingLinkedMessage) releaseHeldPosition();
});

/**
 * Records where the view is. A move up the thread since the last look —
 * the reader scrolling, or a jump to an earlier message — releases the hold.
 * The browser clamping the view as the content shrinks leaves it at the
 * bottom, so that never counts.
 */
function noteScrollPosition(scrollTop: number, distanceToBottom: number) {
	if (
		heldPosition !== null &&
		scrollTop < lastKnownScrollTop - 1 &&
		distanceToBottom > 1
	) {
		heldPosition = null;
	}
	lastKnownScrollTop = scrollTop;
}

function applyHeldPosition() {
	const container = scrollContainer;
	if (!container || heldPosition === null || glideFrame !== null) return;
	if (currentStreamingAssistantMessageId !== null) {
		releaseHeldPosition();
		return;
	}
	noteScrollPosition(
		container.scrollTop,
		container.scrollHeight - container.scrollTop - container.clientHeight,
	);
	if (heldPosition === null) return;
	container.scrollTop =
		heldPosition === "bottom"
			? endScrollTop(container.scrollHeight)
			: heldPosition;
	lastKnownScrollTop = container.scrollTop;
	if (
		typeof heldPosition === "number" &&
		Math.abs(container.scrollTop - heldPosition) <= 1
	) {
		// The restored position is on screen; from here on it is the reader's.
		releaseHeldPosition();
	}
}

$effect(() => {
	const container = scrollContainer;
	const content = threadContent;
	if (!container || !content || !canHoldPosition) return;
	const observer = new ResizeObserver(() => applyHeldPosition());
	observer.observe(content);
	observer.observe(container);
	// A press inside the thread — a toggle, a link, the scrollbar — hands the
	// view to the reader: what they opened must not be scrolled away from them.
	// Listened for here rather than as attributes: they only watch, they make
	// nothing interactive.
	container.addEventListener("pointerdown", releaseHeldPosition);
	container.addEventListener("keydown", releaseHeldPosition);
	container.addEventListener("wheel", releaseCardTopHold, { passive: true });
	// The reader's own move ends a glide where it is.
	const readerTakesOver = () => {
		stopGlide();
		focusFollow.stop();
	};
	container.addEventListener("pointerdown", readerTakesOver);
	container.addEventListener("keydown", readerTakesOver);
	container.addEventListener("wheel", readerTakesOver, { passive: true });
	container.addEventListener("touchstart", readerTakesOver, { passive: true });
	return () => {
		stopGlide();
		observer.disconnect();
		container.removeEventListener("pointerdown", releaseHeldPosition);
		container.removeEventListener("keydown", releaseHeldPosition);
		container.removeEventListener("wheel", releaseCardTopHold);
		container.removeEventListener("pointerdown", readerTakesOver);
		container.removeEventListener("keydown", readerTakesOver);
		container.removeEventListener("wheel", readerTakesOver);
		container.removeEventListener("touchstart", readerTakesOver);
	};
});

function chatScrollKey(cid: string | null): string {
	return `alfyai-chat-scroll:${cid ?? "unknown"}`;
}

$effect(() => {
	// Fork-origin updates only — conversation-change detection
	// now runs in $effect.pre before the scroll dispatch so that
	// shouldJumpToConversationBottom and counters are always
	// correct when the scroll orchestrator evaluates.
	if (conversationId && forkOrigin?.copiedForkPointMessageId) {
		const forkBoundaryJumpKey = `${conversationId}:${forkOrigin.copiedForkPointMessageId}`;
		if (forkBoundaryJumpKey !== lastForkBoundaryJumpKey) {
			pendingForkBoundaryMessageId = forkOrigin.copiedForkPointMessageId;
			shouldJumpToConversationBottom = false;
		}
	}
});

// Persist scroll position on page unload so we can restore it
// after a full-page refresh (browser auto-restoration can't target
// the inner scroll container since body is overflow:hidden).
$effect(() => {
	if (!browser || !conversationId) return;
	const cid = conversationId;
	const container = scrollContainer;

	function saveScroll() {
		if (!container) return;
		const key = chatScrollKey(cid);
		if (typeof heldPosition === "number") {
			// A restore still waiting for the thread to grow: keep its target.
			sessionStorage.setItem(key, String(heldPosition));
			return;
		}
		const distanceToBottom =
			container.scrollHeight - container.scrollTop - container.clientHeight;
		if (heldPosition === "bottom" || distanceToBottom < AUTO_SCROLL_EDGE_PX) {
			// At the latest message: the reload opens there again, held while
			// the thread re-renders, rather than at a pixel offset the
			// half-rendered thread cannot reach yet.
			sessionStorage.removeItem(key);
			return;
		}
		sessionStorage.setItem(key, String(container.scrollTop));
	}

	window.addEventListener("beforeunload", saveScroll);
	return () => window.removeEventListener("beforeunload", saveScroll);
});

// Distance-to-bottom (px) under which the view counts as "at the live edge" —
// shared by the auto-scroll-follow decision and the B2 jump-to-latest
// button's visibility gate below.
const AUTO_SCROLL_EDGE_PX = 50;

function handleScroll() {
	if (!scrollContainer) return;
	const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
	const distanceToBottom = scrollHeight - scrollTop - clientHeight;
	// A scroll event that finds the view where the thread last put it is the
	// thread's own write landing, not the reader moving.
	const readerMoved = Math.abs(scrollTop - lastKnownScrollTop) > 1;
	noteScrollPosition(scrollTop, distanceToBottom);
	// Only the reader leaves the live edge. A gap below a view they did not
	// move is content still arriving: under a held position (the observer
	// closes it before the next paint), or a streamed reply growing past the
	// follow's last write — its markdown renders in batches after that write,
	// and one taller than the edge used to end the follow for the whole reply.
	if (heldPosition === "bottom" || distanceToBottom < AUTO_SCROLL_EDGE_PX) {
		shouldAutoScroll = true;
	} else if (readerMoved) {
		shouldAutoScroll = false;
	}
	distanceToBottomPx = distanceToBottom;
	queueActiveJumpRailTurnUpdate();
}

// B2 — re-measures distanceToBottomPx from the live DOM. Called from
// updateActiveJumpRailTurn so it also refreshes on content-only changes
// (e.g. streaming growth) that don't fire a scroll event, not just from
// handleScroll.
function measureScrollMetrics() {
	if (!scrollContainer) return;
	const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
	distanceToBottomPx = scrollHeight - scrollTop - clientHeight;
}

/**
 * Recomputes which jump-rail turn is nearest the viewport center, throttled
 * to one measurement per animation frame so scroll handling stays cheap.
 */
function queueActiveJumpRailTurnUpdate() {
	if (jumpRailActiveUpdateQueued) return;
	jumpRailActiveUpdateQueued = true;
	requestAnimationFrame(() => {
		jumpRailActiveUpdateQueued = false;
		updateActiveJumpRailTurn();
	});
}

// How close to the scroll extremes counts as "there" for the purposes of
// pinning the jump-rail's active mark — a few px of slop for fractional
// scroll positions (sub-pixel zoom/DPI rounding), not a visible threshold.
const JUMP_RAIL_EDGE_SLOP_PX = 2;

function updateActiveJumpRailTurn() {
	if (!scrollContainer) return;
	measureScrollMetrics();
	const turns = buildJumpRailTurns(dedupedMessages);
	if (turns.length === 0) {
		activeJumpRailTurnId = null;
		return;
	}

	// Nearest-to-center picks whichever turn's midpoint is closest to the
	// viewport's center — but the first/last turn's midpoint often never
	// actually reaches that center (e.g. a short opening reply with lots of
	// content below it), so scrolling all the way to an edge could stop one
	// mark short of the true first/last turn. Pin explicitly at the edges
	// instead of relying on the geometric nearest-center rule there. Only
	// once there's an actual scrollable range, though — an unmeasured or
	// not-yet-laid-out container reports 0 for both, which would otherwise
	// look identical to "scrolled to the top".
	const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
	const isScrollable = scrollHeight > clientHeight;
	if (isScrollable && scrollTop <= JUMP_RAIL_EDGE_SLOP_PX) {
		activeJumpRailTurnId = turns[0].id;
		return;
	}
	if (
		isScrollable &&
		scrollTop + clientHeight >= scrollHeight - JUMP_RAIL_EDGE_SLOP_PX
	) {
		activeJumpRailTurnId = turns[turns.length - 1].id;
		return;
	}

	const containerRect = scrollContainer.getBoundingClientRect();
	const centerY = containerRect.top + containerRect.height / 2;
	let closestId: string | null = null;
	let closestDistance = Number.POSITIVE_INFINITY;

	for (const turn of turns) {
		const element = scrollContainer.querySelector(
			`[data-message-id="${CSS.escape(turn.id)}"]`,
		);
		if (!element) continue;
		const rect = element.getBoundingClientRect();
		const distance = Math.abs(rect.top + rect.height / 2 - centerY);
		if (distance < closestDistance) {
			closestDistance = distance;
			closestId = turn.id;
		}
	}

	activeJumpRailTurnId = closestId;
}

// Detect if a new message was added (not just content updates or ID reconciliation on stream end)
function hasNewMessage(currentMessages: ChatMessage[]): boolean {
	return currentMessages.length > lastMessageCount;
}

$effect.pre(() => {
	messages;
	scrollContainer;
	isThinkingActive;
	fileProductionJobs.length;
	imageCards.length;
	videoCards.length;
	atlasJobs;
	contextCompressionMarkers.length;

	if (!scrollContainer) return;

	// An older page was prepended: the thread grew above the reader, and the
	// control's handler puts the view back by that height. Reading it as a new
	// message would take them to the end they did not ask for.
	const prependedOlderMessages =
		olderMessagesPrependVersion !== lastOlderMessagesPrependVersion;
	lastOlderMessagesPrependVersion = olderMessagesPrependVersion;

	// Detect conversation change and reset before scroll dispatch.
	// Must happen here (in $effect.pre) rather than in the regular $effect
	// because $effect.pre runs first and needs correct counters/flags before
	// the isNewMessage / shouldJumpToConversationBottom checks below.
	if (conversationId && conversationId !== lastConversationId) {
		lastConversationId = conversationId;
		shouldAutoScroll = true;
		stopGlide();
		// A hold belongs to the conversation it was set in.
		releaseHeldPosition();
		lastStreamingAssistantMessageId = null;
		followingStreamingReply = false;
		lastMessageCount = 0;
		lastFileProductionJobCount = 0;
		lastImageCardCount = 0;
		lastVideoCardCount = 0;
		lastAtlasJobUpdateKey = "";
		lastContextCompressionMarkerCount = 0;
		lastOlderMessagesPrependVersion = olderMessagesPrependVersion;
		// A restore belongs to the conversation it was scheduled for. Clear any
		// stale value left over from the PREVIOUS conversation up front — only
		// the sessionStorage branch below repopulates it, and only for THIS
		// conversation — so the pending-restore check further down never
		// re-fires a foreign position against a conversation that never had
		// one of its own (the other half of the fast-switch race fixed in
		// restoreScrollToPosition itself).
		pendingRestoreScroll = null;
		pendingForkBoundaryMessageId = forkOrigin?.copiedForkPointMessageId ?? null;
		if (pendingForkBoundaryMessageId != null) {
			shouldJumpToConversationBottom = false;
		} else if (browser) {
			const key = chatScrollKey(conversationId);
			const saved = sessionStorage.getItem(key);
			if (saved !== null) {
				// Page refresh — restore previous scroll position.
				pendingRestoreScroll = Number(saved);
				sessionStorage.removeItem(key);
				shouldJumpToConversationBottom = false;
			} else {
				shouldJumpToConversationBottom = true;
			}
		} else {
			shouldJumpToConversationBottom = true;
		}
	}

	const streamingAssistantMessageId = currentStreamingAssistantMessageId;
	const streamedReplyEnded =
		streamingAssistantMessageId === null &&
		lastStreamingAssistantMessageId !== null;
	const wasFollowingStreamedReply = followingStreamingReply;
	lastStreamingAssistantMessageId = streamingAssistantMessageId;
	followingStreamingReply =
		streamingAssistantMessageId !== null &&
		shouldAutoScroll &&
		isThinkingActive;

	// Restore saved scroll position on page refresh.
	if (pendingRestoreScroll !== null) {
		void restoreScrollToPosition(pendingRestoreScroll, conversationId);
		// Update counters so subsequent effect runs don't treat
		// existing messages as "new" and override restored position.
		lastMessageCount = dedupedMessages.length;
		lastFileProductionJobCount = fileProductionJobs.length;
		lastImageCardCount = imageCards.length;
		lastVideoCardCount = videoCards.length;
		lastContextCompressionMarkerCount = contextCompressionMarkers.length;
		return;
	}

	if (messages.length === 0) {
		if (shouldJumpToConversationBottom) {
			// Do not consume the first user send as an initial-load jump for empty conversations.
			shouldJumpToConversationBottom = false;
		}
		lastMessageCount = 0;
		lastFileProductionJobCount = fileProductionJobs.length;
		lastImageCardCount = imageCards.length;
		lastVideoCardCount = videoCards.length;
		lastContextCompressionMarkerCount = contextCompressionMarkers.length;
		return;
	}

	const isNewMessage =
		hasNewMessage(dedupedMessages) && !prependedOlderMessages;
	const hasNewFileProductionJobs =
		fileProductionJobs.length > lastFileProductionJobCount;
	// A picture or video card arrives under the reply it belongs to, like a file card.
	const hasNewImageCards =
		imageCards.length > lastImageCardCount ||
		videoCards.length > lastVideoCardCount;
	const currentAtlasJobUpdateKey = atlasJobs
		.map((job) => `${job.id}:${job.status}:${job.updatedAt}`)
		.join("|");
	const hasAtlasJobUpdates =
		currentAtlasJobUpdateKey !== "" &&
		currentAtlasJobUpdateKey !== lastAtlasJobUpdateKey;
	const hasNewContextCompressionMarkers =
		contextCompressionMarkers.length > lastContextCompressionMarkerCount;

	if (pendingForkBoundaryMessageId) {
		void alignForkBoundaryAfterRender(pendingForkBoundaryMessageId);
	} else if (shouldJumpToConversationBottom) {
		// Switching to another conversation should always reveal the latest
		// response — and keep it revealed while the thread renders in.
		holdPosition("bottom");
		void alignToBottomAfterRender();
		shouldJumpToConversationBottom = false;
	} else if (isNewMessage) {
		// New message added: jump directly to the latest content, held there
		// until the thread settles (a reply that starts streaming releases it).
		holdPosition("bottom");
		void alignToBottomAfterRender();
	} else if (
		streamedReplyEnded &&
		shouldAutoScroll &&
		(wasFollowingStreamedReply || isNearLiveEdge())
	) {
		// A reply's last tokens, the code they close, its highlighting and its
		// action row render after the stream ends. A reader who was at its end
		// — the thread following it, or all of it already in view — keeps
		// that end in view while they land, held like a newly opened thread.
		holdPosition("bottom");
		void alignToBottomAfterRender();
	} else if (
		(hasNewFileProductionJobs || hasNewImageCards) &&
		shouldAutoScroll
	) {
		// File-production and picture cards render inside the latest assistant
		// message; keep that expanded area visible, gliding to it (B-I1).
		void followToBottomAfterRender();
	} else if (hasAtlasJobUpdates && shouldAutoScroll) {
		void alignToBottomAfterRender();
	} else if (hasNewContextCompressionMarkers && shouldAutoScroll) {
		void alignToBottomAfterRender();
	} else if (
		shouldAutoScroll &&
		isThinkingActive &&
		!pageShowsLinkedMessage()
	) {
		// Only follow during thinking phase; stop once content streaming begins.
		// A card mounting meanwhile glides rather than cuts (B-I1).
		followToBottom();
	}

	lastMessageCount = dedupedMessages.length;
	lastFileProductionJobCount = fileProductionJobs.length;
	lastImageCardCount = imageCards.length;
	lastVideoCardCount = videoCards.length;
	lastAtlasJobUpdateKey = currentAtlasJobUpdateKey;
	lastContextCompressionMarkerCount = contextCompressionMarkers.length;
});

/**
 * The picture card's body is a lazy chunk, and the card draws nothing until it
 * is here; the reveal above lands two frames after the card arrives. So the
 * chunk is fetched as soon as the chat has a picture card, or a make_image
 * call starts (seconds before its card exists), and the card then has its
 * height in the frame the reveal measures.
 */
let imageCardBodyWarmed = false;
$effect(() => {
	if (imageCardBodyWarmed) return;
	const wanted =
		imageCards.length > 0 ||
		messages.some((message) =>
			message.thinkingSegments?.some(
				(segment) =>
					segment.type === "tool_call" && segment.name === "make_image",
			),
		);
	if (!wanted) return;
	imageCardBodyWarmed = true;
	void import("$lib/components/artifacts/image/ImageCardBody.svelte");
});

/** The same for the video card's body: fetched once the chat has a clip card or a make_video call starts. */
let videoCardBodyWarmed = false;
$effect(() => {
	if (videoCardBodyWarmed) return;
	const wanted =
		videoCards.length > 0 ||
		messages.some((message) =>
			message.thinkingSegments?.some(
				(segment) =>
					segment.type === "tool_call" && segment.name === "make_video",
			),
		);
	if (!wanted) return;
	videoCardBodyWarmed = true;
	void import("$lib/components/artifacts/video/VideoCardBody.svelte");
});

/**
 * The top of the card the thread's last row draws for a question that waits, as an offset
 * from the top of the thread's content; null when the last row draws none. Read from the
 * page as it is now: the card is laid out by the browser, and the rows above it may still
 * be growing. Where it rests, not where it is drawn: while its entrance runs the card is
 * moved down by a transform, which `getBoundingClientRect` includes, and the thread aims
 * again only when something is resized, which the transform never does.
 */
function lastRowWaitingCardTop(container: HTMLElement): number | null {
	const last = dedupedMessages[dedupedMessages.length - 1];
	if (last?.role !== "assistant") return null;
	if (replyPlaces.get(last.id)?.question?.status !== "waiting") return null;
	const card = container.querySelector(
		`[data-message-id="${CSS.escape(last.id)}"] [data-testid="ask-card"]`,
	);
	if (!card) return null;
	return (
		card.getBoundingClientRect().top -
		transformShiftYPx(getComputedStyle(card).transform) -
		container.getBoundingClientRect().top +
		container.scrollTop
	);
}

/**
 * Where the view goes when it goes to the end of the thread, the one place that says so:
 * the jump to the latest message, the hold while the thread settles, the follow and its
 * glide all aim here. `bottom` is the caller's own count of the bottom (a jump writes the
 * full height, a glide aims at the furthest position) and is what comes back, unless the
 * last row draws a question that waits and its card does not fit: then the top of the
 * card, with the question and the X just under the top edge (`threadEndScrollTop`).
 */
function endScrollTop(bottom: number): number {
	const container = scrollContainer;
	if (!container) return bottom;
	return threadEndScrollTop({
		bottom,
		maxScrollTop: container.scrollHeight - container.clientHeight,
		waitingCardTop: lastRowWaitingCardTop(container),
	});
}

function instantScrollToBottom() {
	if (!scrollContainer) return;
	scrollContainer.scrollTop = endScrollTop(scrollContainer.scrollHeight);
	lastKnownScrollTop = scrollContainer.scrollTop;
}

/**
 * A follow longer than this glides instead of cutting (final review B-I1): a
 * picture card (or any tall deliverable) arriving under a reply moved the
 * thread ~400 px in one frame, and the reader lost their place in the prose.
 * A streamed line or two stays an instant follow, as before.
 */
const GLIDE_FROM_PX = 96;
let glideFrame: number | null = null;

function stopGlide() {
	if (glideFrame !== null) cancelAnimationFrame(glideFrame);
	glideFrame = null;
}

/**
 * Moves the view to the end of the thread over `--duration-emphasis` on
 * `--ease-out`, aiming every frame at where it is now (`endScrollTop`: the bottom, or
 * the top of a waiting card that does not fit; the card may still be growing). The
 * reader's own scroll, press or key ends it where it is.
 */
function glideToBottom() {
	const container = scrollContainer;
	if (!container) return;
	stopGlide();
	const from = container.scrollTop;
	const started = performance.now();
	// A frame callback run at once, inside the request (no real frames to
	// glide over), lands at the bottom instead of asking again forever.
	let requesting = false;
	let landed = false;
	const step = () => {
		const progress = requesting
			? 1
			: Math.min(1, (performance.now() - started) / MOTION_DURATION.emphasis);
		const target = endScrollTop(
			container.scrollHeight - container.clientHeight,
		);
		container.scrollTop = from + (target - from) * MOTION_EASE.out(progress);
		lastKnownScrollTop = container.scrollTop;
		landed = progress >= 1;
		glideFrame = landed ? null : requestFrame();
	};
	const requestFrame = (): number | null => {
		requesting = true;
		const id = requestAnimationFrame(step);
		requesting = false;
		return landed ? null : id;
	};
	glideFrame = requestFrame();
}

/**
 * Keeps the end of the thread in view while the reader follows a reply: a short
 * way is an instant follow, a long one (a card landing) glides, and under
 * reduced motion every follow is instant. A glide in flight already aims at
 * the end of the thread as it is (`endScrollTop`), so a follow asked for
 * meanwhile leaves it to finish.
 */
function followToBottom() {
	const container = scrollContainer;
	if (!container || glideFrame !== null) return;
	const distance =
		endScrollTop(container.scrollHeight - container.clientHeight) -
		container.scrollTop;
	if (distance > GLIDE_FROM_PX && !prefersReducedMotion()) glideToBottom();
	else instantScrollToBottom();
}

/**
 * Read aloud's requests to bring a sentence into view (⌖, and a scrubber drag): one
 * damped scroll that each request retargets, never a stack of smooth scrolls. The
 * area that counts is the part of the thread above the composer layer.
 */
const focusFollow = createDampedFollow({
	read: () => scrollContainer?.scrollTop ?? 0,
	write: (top) => {
		if (!scrollContainer) return;
		scrollContainer.scrollTop = top;
		lastKnownScrollTop = scrollContainer.scrollTop;
	},
	reducedMotion: prefersReducedMotion,
});

let handledFocusSeq = 0;

function focusThread(request: ThreadFocusRequest) {
	const container = scrollContainer;
	const rect = request.rect();
	if (!container || !rect) return;
	const box = container.getBoundingClientRect();
	const area = Math.max(1, container.clientHeight - composerHeight);
	const top = rect.top - box.top;
	const bottom = rect.bottom - box.top;
	if (request.mode === "reveal" && top >= 0 && bottom <= area) return;
	releaseHeldPosition();
	stopGlide();
	shouldAutoScroll = false;
	const target = container.scrollTop + (top + bottom) / 2 - area / 2;
	const max = Math.max(0, container.scrollHeight - container.clientHeight);
	focusFollow.aim(Math.min(max, Math.max(0, target)));
}

$effect(() => {
	const request = $threadFocusRequest;
	if (!request || request.seq === handledFocusSeq) return;
	handledFocusSeq = request.seq;
	untrack(() => focusThread(request));
});

/**
 * A reader at the bottom follows the composer layer as it grows (read aloud's player
 * opening, a longer draft): the thread makes room as it grows, frame by frame, and
 * nothing hides behind it. A reader scrolled up stays where they are.
 */
let composerHeightBefore = untrack(() => composerHeight);
let distanceBeforeComposerChange = 0;
$effect.pre(() => {
	composerHeight;
	const container = untrack(() => scrollContainer);
	if (!container) return;
	distanceBeforeComposerChange =
		container.scrollHeight - container.scrollTop - container.clientHeight;
});
$effect(() => {
	const height = composerHeight;
	const growth = height - composerHeightBefore;
	composerHeightBefore = height;
	const container = untrack(() => scrollContainer);
	if (!container || growth <= 0) return;
	if (distanceBeforeComposerChange < AUTO_SCROLL_EDGE_PX) {
		container.scrollTop += growth;
		lastKnownScrollTop = container.scrollTop;
	}
});

function isNearLiveEdge(): boolean {
	if (!scrollContainer) return false;
	const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
	return scrollHeight - scrollTop - clientHeight < AUTO_SCROLL_EDGE_PX;
}

// Keep the jump-rail's active mark in sync with layout changes that aren't
// user scrolling — new messages, streaming content, or a conversation switch
// all shift what's centered without firing a scroll event.
$effect(() => {
	dedupedMessages;
	scrollContainer;
	if (!browser || !scrollContainer) return;
	void tick().then(() => queueActiveJumpRailTurnUpdate());
});

let dedupedMessages = $derived(
	messages.reduce(
		(acc, msg) => {
			const key = msg.renderKey ?? msg.id;
			if (!acc.seen.has(key)) {
				acc.seen.add(key);
				acc.list.push(msg);
			}
			return acc;
		},
		{ seen: new Set<string>(), list: [] as ChatMessage[] },
	).list,
);

// B2 — floating "jump to latest" control. Shown only once the user has
// scrolled away from the live edge (shouldAutoScroll false) AND there is
// actually content below the viewport to jump back to (distanceToBottomPx
// clears the same edge threshold used for auto-scroll-follow) — see the
// distanceToBottomPx declaration above for why both checks are needed.
let showJumpToLatestButton = $derived(
	dedupedMessages.length > 0 &&
		!shouldAutoScroll &&
		distanceToBottomPx > AUTO_SCROLL_EDGE_PX,
);

// The Chat Scroller's ruler plus the margin around it needs about this much
// width. Below it the scroller is a capsule and a sheet instead. Measured on the
// message area itself (not the viewport), so an open document panel, which
// narrows the chat, switches it too. A container query would do the same job,
// but layout containment moves `position: fixed` children, so it is a width.
const RULER_MIN_WIDTH_PX = 800;
let surfaceWidth = $state(0);
// Like `bind:clientWidth`, but without a hard need for a ResizeObserver: where
// there is none (a test environment) the width is what it was at mount, as the
// hold above does without one. Always has one in a browser.
function measureSurfaceWidth(node: HTMLElement) {
	surfaceWidth = node.clientWidth;
	if (typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(() => {
		surfaceWidth = node.clientWidth;
	});
	observer.observe(node);
	return () => observer.disconnect();
}
// 0 means "not measured yet": draw neither presentation rather than guess.
let railCompact = $derived(
	surfaceWidth > 0 && surfaceWidth < RULER_MIN_WIDTH_PX,
);
// The capsule carries its own "back to latest" chevron, so the round button
// stands down wherever the capsule is what the scroller draws.
let capsuleReplacesLatestButton = $derived(
	railCompact && buildJumpRailTurns(dedupedMessages).length > 0,
);

function handleJumpToLatestClick() {
	// The reader asks for the latest message as opening the thread does; hold
	// it there while anything still rendering lands (a streaming reply
	// releases the hold and follows instead).
	holdPosition("bottom");
	instantScrollToBottom();
	shouldAutoScroll = true;
	measureScrollMetrics();
}

let currentStreamingAssistantMessageId = $derived(
	[...dedupedMessages]
		.reverse()
		.find(
			(message) =>
				message.role === "assistant" &&
				(message.isStreaming || message.isThinkingStreaming),
		)?.id ?? null,
);

// Where each assistant row sits in its reply, and the question it asked. A reply that
// paused to ask is several rows drawn as one reply (reply-segments.ts), and a question
// not stamped yet belongs to the streaming row, as an unstamped pending write does. A
// question read for another chat is not this chat's to draw: the guard the pending
// writes have too.
let replyPlaces = $derived(
	placeReplySegments(
		dedupedMessages,
		conversationId
			? questions.filter(
					(question) => question.conversationId === conversationId,
				)
			: questions,
		currentStreamingAssistantMessageId,
	),
);

let atlasFileProductionJobIds = $derived.by(() => {
	const ids = new Set<string>();
	for (const job of atlasJobs) {
		const fileProductionJobId = job.outputs.fileProductionJobId;
		if (typeof fileProductionJobId === "string" && fileProductionJobId) {
			ids.add(fileProductionJobId);
		}
	}
	return ids;
});

let contextCompressionMarkersBySourceEndMessageId = $derived(
	contextCompressionMarkers.reduce((markersByMessageId, marker) => {
		const markers = markersByMessageId.get(marker.sourceEndMessageId) ?? [];
		markers.push(marker);
		markersByMessageId.set(marker.sourceEndMessageId, markers);
		return markersByMessageId;
	}, new Map<string, ContextCompressionMarker[]>()),
);

// The rows of one reply are drawn close together: the continuation pulls up over the
// thread's gap (`-mt-lg`, the token the thread spaces its rows with) and the row above
// it gives up its bottom padding (`pb-0`). That works only while this area draws nothing
// of its own between the two rows, because a negative margin would pull that up with
// it; when it does, both rows keep their normal spacing. These are the ids of the rows
// drawn up against the row below them.
let joinedToNext = $derived.by(() => {
	const ids = new Set<string>();
	for (const [index, message] of dedupedMessages.entries()) {
		const next = dedupedMessages[index + 1];
		if (!next || !replyPlaces.get(next.id)?.continuesAbove) continue;
		if (!drawsBetween(message, index + 1)) ids.add(message.id);
	}
	return ids;
});

/**
 * Whether this area draws a row of its own between `upper` and the row at `lowerIndex`:
 * the import boundary above the lower row, or what hangs under the upper one (an
 * instruction offer, the fork boundary, a compression marker). Keep it in step with the
 * rows drawn around a bubble in the template.
 */
function drawsBetween(upper: ChatMessage, lowerIndex: number): boolean {
	return (
		shouldShowImportBoundary(dedupedMessages, lowerIndex) ||
		(!isIncognito && pendingInstructionSuggestions(upper).length > 0) ||
		forkOrigin?.copiedForkPointMessageId === upper.id ||
		contextCompressionMarkersBySourceEndMessageId.has(upper.id)
	);
}

function getFileProductionJobsForMessage(
	message: ChatMessage,
): FileProductionJob[] {
	if (getAtlasJobsForMessage(message).length > 0) return [];
	return fileProductionJobs.filter((job) => {
		if (atlasFileProductionJobIds.has(job.id)) return false;
		if (job.assistantMessageId === message.id) return true;
		if (job.assistantMessageId != null) return false;
		if (
			message.role !== "assistant" ||
			message.id !== currentStreamingAssistantMessageId
		)
			return false;
		if (conversationId && job.conversationId !== conversationId) return false;
		return job.createdAt >= message.timestamp - 1000;
	});
}

// Issue 7.5 — same matching rule as getFileProductionJobsForMessage above,
// applied to connection_pending_writes: a write already stamped with its
// assistantMessageId (the common case — reload, or after finalize's
// server-side backfill lands) matches that message directly; a write still
// unstamped (assistantMessageId === null, e.g. a write proposed moments ago
// mid-stream, before this turn's assistant message id is known) falls back
// to matching the CURRENTLY STREAMING assistant message by
// conversationId + a recency window against the message's timestamp —
// exactly like a file-production job created mid-turn shows up on the
// in-progress assistant bubble before its own backfill has run.
function getPendingWritesForMessage(message: ChatMessage): PendingWrite[] {
	return pendingWrites.filter((write) => {
		if (write.assistantMessageId === message.id) return true;
		if (write.assistantMessageId != null) return false;
		if (
			message.role !== "assistant" ||
			message.id !== currentStreamingAssistantMessageId
		)
			return false;
		if (conversationId && write.conversationId !== conversationId) return false;
		return write.createdAt >= message.timestamp - 1000;
	});
}

function getAtlasJobsForMessage(message: ChatMessage): AtlasJobCard[] {
	return atlasJobs.filter((job) => {
		if (job.assistantMessageId === message.id) return true;
		if (job.assistantMessageId != null) return false;
		if (
			message.role !== "assistant" ||
			message.id !== currentStreamingAssistantMessageId
		)
			return false;
		if (conversationId && job.conversationId !== conversationId) return false;
		return job.createdAt >= message.timestamp - 1000;
	});
}

function forkSourceHref(origin: ConversationForkOrigin): string | null {
	if (!origin.sourceConversationIdAvailable) return null;
	const messageAnchor = origin.sourceAssistantMessageIdAvailable
		? `#message-${origin.sourceAssistantMessageId}`
		: "";
	return `/chat/${origin.sourceConversationId}${messageAnchor}`;
}

/**
 * The offers still waiting for an answer. `reviewed` and `dismissed` are kept
 * in the message's metadata — the state has to survive a reload — but a row
 * the user has already answered is not drawn again.
 */
function pendingInstructionSuggestions(
	message: ChatMessage,
): InstructionSuggestion[] {
	return (message.instructionSuggestions ?? []).filter(
		(entry) => entry.status === "pending",
	);
}

function shouldShowImportBoundary(
	messages: ChatMessage[],
	index: number,
): boolean {
	const current = messages[index];
	if (current.importSource === "chatgpt") return false;
	const hasPreviousImported = messages
		.slice(0, index)
		.some((m) => m.importSource === "chatgpt");
	if (!hasPreviousImported) return false;
	// Only show before the first non-imported message after imported ones
	const previousNonImportedIndex = messages
		.slice(0, index)
		.findIndex((m) => m.importSource !== "chatgpt");
	return previousNonImportedIndex === -1;
}

function contextCompressionMarkerLabel(
	marker: ContextCompressionMarker,
): string {
	if (marker.status === "running") {
		return $t("contextCompression.summarizing");
	}
	if (marker.status === "failed") {
		return $t("contextCompression.couldNotSummarize");
	}
	const count = marker.sourceMessageCount ?? 0;
	const tokens = contextCompressionSavedTokens(marker).toLocaleString();
	return $t("contextCompression.summarizedFormat", { count, tokens });
}

// Tokens reclaimed by the summary: the source messages' estimated size minus
// the resulting summary's own size. Clamped at 0 in case the estimates ever
// invert (e.g. a very short source with a verbose summary).
function contextCompressionSavedTokens(
	marker: ContextCompressionMarker,
): number {
	const sourceTokens = marker.sourceTokenEstimate ?? 0;
	const summaryTokens = marker.estimatedTokens ?? 0;
	return Math.max(0, sourceTokens - summaryTokens);
}

// Client-only expand state for the "Show what was kept" panel. Keyed by marker
// id; no persistence, no endpoint. One marker expanded at a time per id.
let expandedCompactionMarkerIds = $state<Set<string>>(new Set());

function isCompactionMarkerExpanded(markerId: string): boolean {
	return expandedCompactionMarkerIds.has(markerId);
}

function toggleCompactionMarkerExpanded(markerId: string): void {
	const next = new Set(expandedCompactionMarkerIds);
	if (next.has(markerId)) {
		next.delete(markerId);
	} else {
		next.add(markerId);
	}
	expandedCompactionMarkerIds = next;
}

function compactionMarkerStatusClass(
	status: ContextCompressionMarker["status"],
): string {
	if (status === "running") return "context-compression-chip--running";
	if (status === "failed") return "context-compression-chip--failed";
	return "context-compression-chip--valid";
}

/**
 * The one "Load older messages" control: the page fetches the page before the
 * loaded window and prepends it. The rows land above what the reader is
 * looking at, so the scroll height they add is what the view must move by —
 * whether the reader was at the thread's top (the older page fills in under
 * the control) or partway through it. No animation: the view is the same
 * sentences, in the same place, a frame later. A failure adds only the
 * control's own sentence, and the reader's place is left alone.
 */
async function loadOlderMessages() {
	if (!onLoadOlderMessages || olderMessagesLoading) return;
	const container = scrollContainer;
	const anchor = container
		? {
				scrollTop: container.scrollTop,
				scrollHeight: container.scrollHeight,
				prependVersion: olderMessagesPrependVersion,
			}
		: null;
	// The reader asked for what is above; the thread's own hold on the end (a
	// just-opened chat, a settling reply) must not pull them back down.
	releaseHeldPosition();
	pendingOlderMessagesAnchor = anchor;
	try {
		await onLoadOlderMessages();
		await tick();
	} catch {
		// The page draws the failure sentence; changing nothing else is right.
		pendingOlderMessagesAnchor = null;
		return;
	}
	const held = pendingOlderMessagesAnchor;
	pendingOlderMessagesAnchor = null;
	// No prepend (the page reported a failure without throwing, say): the
	// reader's place must not move for the sentence that appeared instead.
	if (!held || held.prependVersion === olderMessagesPrependVersion) return;
	requestAnimationFrame(() => {
		const el = scrollContainer;
		if (!el) return;
		const added = el.scrollHeight - held.scrollHeight;
		if (added === 0) return;
		el.scrollTop = held.scrollTop + added;
		lastKnownScrollTop = el.scrollTop;
		// They are up in the thread now; a streaming reply must not take the view
		// back to the live edge from the messages they just asked for.
		shouldAutoScroll = false;
	});
}

async function restoreScrollToPosition(
	position: number,
	forConversationId: string | null,
) {
	if (!scrollContainer || forConversationId !== conversationId) {
		pendingRestoreScroll = null;
		return;
	}
	// The re-rendering thread is usually not tall enough to show the saved
	// position yet; hold it until it is.
	holdPosition(position);
	await tick();
	requestAnimationFrame(() => {
		// A conversation switch that lands before this frame fires must not
		// let a stale position from the PREVIOUS conversation get written
		// into whatever conversation the view now shows.
		if (!scrollContainer || forConversationId !== conversationId) {
			pendingRestoreScroll = null;
			return;
		}
		scrollContainer.scrollTop = position;
		lastKnownScrollTop = scrollContainer.scrollTop;
		if (
			heldPosition === position &&
			Math.abs(scrollContainer.scrollTop - position) <= 1
		) {
			releaseHeldPosition();
		}
		// Reflect the restored scroll position in shouldAutoScroll so
		// streaming content won't fight the user's manual scroll.
		const { scrollTop, scrollHeight, clientHeight } = scrollContainer;
		shouldAutoScroll = scrollHeight - scrollTop - clientHeight < 50;
		pendingRestoreScroll = null;
	});
}

async function alignToBottomAfterRender() {
	if (!scrollContainer) return;
	await tick();
	requestAnimationFrame(() => {
		// The page may be showing a linked message by now. When that message
		// is already on screen its own scroll is a no-op that lands first, so
		// a jump here would carry the view away from it.
		if (pageShowsLinkedMessage()) return;
		instantScrollToBottom();
		requestAnimationFrame(() => {
			if (pageShowsLinkedMessage()) return;
			instantScrollToBottom();
		});
	});
}

/** `alignToBottomAfterRender`'s two frames, through `followToBottom`: a tall card glides into view. */
async function followToBottomAfterRender() {
	if (!scrollContainer) return;
	await tick();
	requestAnimationFrame(() => {
		if (pageShowsLinkedMessage()) return;
		followToBottom();
		requestAnimationFrame(() => {
			if (pageShowsLinkedMessage()) return;
			followToBottom();
		});
	});
}

async function alignForkBoundaryAfterRender(messageId: string) {
	if (!scrollContainer) return;
	await tick();
	requestAnimationFrame(() => {
		if (!scrollContainer || !forkBoundaryMarker) return;
		const scrollContainerRect = scrollContainer.getBoundingClientRect();
		const markerRect = forkBoundaryMarker.getBoundingClientRect();
		scrollContainer.scrollTop += markerRect.top - scrollContainerRect.top;
		pendingForkBoundaryMessageId = null;
		lastForkBoundaryJumpKey = conversationId
			? `${conversationId}:${messageId}`
			: null;
		shouldAutoScroll = false;
	});
}

/**
 * Scroll a specific message into view (used by the conversation jump-rail).
 * Reuses the same rect-delta math as {@link alignForkBoundaryAfterRender}.
 * User-initiated jumps disable auto-scroll-follow so streaming content won't
 * fight the new position.
 */
async function scrollToMessage(messageId: string) {
	if (!scrollContainer) return;
	// The reader chose where to go; a hold would pull the view back.
	releaseHeldPosition();
	await tick();
	requestAnimationFrame(() => {
		if (!scrollContainer) return;
		const target = scrollContainer.querySelector(
			`[data-message-id="${CSS.escape(messageId)}"]`,
		) as HTMLElement | null;
		if (!target) return;
		const scrollContainerRect = scrollContainer.getBoundingClientRect();
		const targetRect = target.getBoundingClientRect();
		// Put the message's first line at the top of the reading area, a small
		// fixed gap under its top edge (the rule lives in `jumpOffset`, with a
		// test). The browser clamps the delta at both ends of the list, so the
		// first and last messages still land as far as the list can scroll.
		const offset = jumpOffset({
			targetTop: targetRect.top,
			targetHeight: targetRect.height,
			containerTop: scrollContainerRect.top,
			containerHeight: scrollContainer.clientHeight,
			gap: MESSAGE_JUMP_GAP_PX,
		});
		const reducedMotion =
			typeof window !== "undefined" &&
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (typeof scrollContainer.scrollBy === "function") {
			scrollContainer.scrollBy({
				top: offset,
				behavior: reducedMotion ? "auto" : "smooth",
			});
		} else {
			scrollContainer.scrollTop += offset;
		}
		shouldAutoScroll = false;
	});
}
</script>

<div
	class="message-area-surface"
	{@attach measureSurfaceWidth}
	style:--composer-layer-height={composerHeight > 0
		? `${composerHeight}px`
		: null}
>
	<div
		bind:this={scrollContainer}
		onscroll={handleScroll}
		class="scroll-container h-full min-h-0 w-full overflow-x-hidden overflow-y-auto"
		style="touch-action: pan-y;"
		aria-live="polite"
		aria-atomic="false"
	>
	<div bind:this={threadContent} class="thread-content mx-auto flex min-h-full w-full max-w-[760px] flex-col gap-lg px-sm py-lg md:px-lg md:py-xl lg:px-xl">
		{#if hasMoreMessages}
			<!-- The top of the thread: the one way back into the history the bounded
			     window left out. It keeps its row while the page is on its way, so
			     nothing below it moves when the answer lands. -->
			<div class="load-older-messages" data-testid="load-older-messages">
				<button
					type="button"
					class="load-older-messages__button"
					disabled={olderMessagesLoading}
					aria-busy={olderMessagesLoading ? "true" : undefined}
					onclick={loadOlderMessages}
				>
					{$t("chat.loadOlderMessages")}
				</button>
				{#if olderMessagesFailed}
					<p class="load-older-messages__error" role="alert">
						{$t("chat.loadOlderMessagesFailed")}
					</p>
				{/if}
			</div>
		{/if}
		{#if isIncognito}
			<!-- The one-time opening mark (spec §5): part of the scrolling
			     thread, not sticky, not a banner. Rendered for every incognito
			     conversation, new or reopened — never for a normal one. -->
			<div class="incognito-opening" data-testid="incognito-opening">
				<span class="incognito-opening__rule" aria-hidden="true"></span>
				<VenetianMask size={16} strokeWidth={1.8} aria-hidden="true" />
				<span>{$t('chat.incognitoOpening')}</span>
				<span class="incognito-opening__rule" aria-hidden="true"></span>
			</div>
		{/if}
		{#if messages.length === 0 && !threadTail}
			<div class="conversation-empty-state">
				<span data-testid="empty-state-logo" class="conversation-empty-logo">
					<LogoMark animated={false} size={64} />
				</span>
				<h2 class="conversation-empty-headline">{$t('chat.emptyHeadline')}</h2>
				<p class="conversation-empty-hint">
					{$t('chat.emptyHint')}
				</p>
			</div>
		{:else}
			{#each dedupedMessages as message, i (message.renderKey ?? message.id)}
				{@const place = replyPlaces.get(message.id)}
				{#if shouldShowImportBoundary(dedupedMessages, i)}
					<div
						class="import-boundary-marker import-lineage-marker"
						data-testid="import-boundary-marker"
						role="note"
						aria-label={$t('import.boundaryMarkerLabel')}
					>
						<div class="import-lineage-icon" aria-hidden="true">
							<Download size={15} strokeWidth={2} aria-hidden="true" />
						</div>
						<span class="import-boundary-title">{$t('import.boundaryTitle')}</span>
					</div>
				{/if}
				<MessageBubble
					{message}
					isLast={i === dedupedMessages.length - 1}
					{modelIcons}
					fileProductionJobs={getFileProductionJobsForMessage(message)}
					atlasJobs={getAtlasJobsForMessage(message)}
					pendingWrites={getPendingWritesForMessage(message)}
					{conversationId}
					readOnly={readOnly || editingMessageId !== null}
					trackImageLoads={!isIncognito && !readOnly}
					{onRegenerate}
					{onSendFollowUp}
					{onStartEdit}
					beingEdited={editingMessageId === message.id}
					{onFork}
					forkBusy={forkingMessageId === message.id}
					{onKeepAsDocument}
					{onOpenDocument}
					{skillDraftActionState}
					{onSaveSkillDraft}
					{onDismissSkillDraft}
				{onRetryFileProductionJob}
				{onCancelFileProductionJob}
				{onDismissFileProductionJob}
					{onCancelAtlasJob}
					{onAtlasLifecycleAction}
					{writeActionState}
					{onConfirmWrite}
					{onCancelWrite}
					conversationArtifacts={artifacts}
					{onToggleDocumentTask}
					{alfyActivity}
					{activeArtifactId}
					{deletedArtifacts}
					{imageCards}
					{onImageAction}
					{videoCards}
					{onVideoAction}
					replyPlace={place}
					joinedAbove={i > 0 && joinedToNext.has(dedupedMessages[i - 1].id)}
					joinedBelow={joinedToNext.has(message.id)}
					askQuestion={place?.question ?? null}
					askState={place?.question ? askActionState[place.question.id] : undefined}
					{onAnswerQuestion}
				/>
				{#if message.role === "assistant" && !isIncognito}
					<!-- The rows sit under the reply that prompted them, outside the
					     bubble: they are not part of what the assistant said. Never in
					     incognito — the conversation that learns nothing is not offered
					     a way to remember something. -->
					{#each pendingInstructionSuggestions(message) as suggestion (suggestion.id)}
						{@const actionState = instructionSuggestionActionState[suggestion.id]}
						<InstructionSuggestionRow
							{suggestion}
							dismissing={Boolean(actionState?.busy)}
							error={actionState?.error ?? null}
							onReview={(entry) =>
								onReviewInstructionSuggestion?.({
									messageId: message.id,
									suggestion: entry,
								})}
							onDismiss={(entry) =>
								onDismissInstructionSuggestion?.({
									messageId: message.id,
									suggestion: entry,
								})}
						/>
					{/each}
				{/if}
				{#if forkOrigin?.copiedForkPointMessageId === message.id}
					<div
						bind:this={forkBoundaryMarker}
						class="fork-boundary-marker"
						data-fork-boundary-message-id={message.id}
						data-testid="fork-boundary-marker"
						role="note"
						aria-label={$t('fork.boundaryMarkerLabel')}
					>
						<div class="fork-boundary-content">
							<div class="fork-boundary-icon-chip" aria-hidden="true">
								<GitBranch size={15} strokeWidth={2} aria-hidden="true" />
							</div>
							<span class="fork-boundary-title">{$t('fork.boundaryTitle')}</span>
							{#if forkSourceHref(forkOrigin)}
								<a
									class="fork-boundary-source"
									href={forkSourceHref(forkOrigin)}
									aria-label={$t('fork.openSourceConversation', { title: forkOrigin.sourceTitle })}
								>
									← {$t('fork.boundarySource', { title: forkOrigin.sourceTitle })}
								</a>
							{:else}
								<span class="fork-boundary-source fork-boundary-source-degraded">
									<span>{$t('fork.boundarySource', { title: forkOrigin.sourceTitle })}</span>
									<span class="fork-boundary-source-status">
										<AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
										{$t('fork.sourceUnavailable')}
									</span>
								</span>
							{/if}
						</div>
					</div>
				{/if}
				{#each contextCompressionMarkersBySourceEndMessageId.get(message.id) ?? [] as marker (marker.id)}
					<div
						class={`context-compression-chip ${compactionMarkerStatusClass(marker.status)}`}
						data-testid={`context-compression-marker-${marker.id}`}
						role="note"
						aria-label={contextCompressionMarkerLabel(marker)}
					>
						<div class="context-compression-chip-row">
							<span class="context-compression-divider-line" aria-hidden="true"></span>
							<div class="context-compression-pill">
								{#if marker.status === 'running'}
									<LoaderCircle class="context-compression-icon" size={13} strokeWidth={2} aria-hidden="true" />
									<span class="context-compression-title context-compression-shimmer">{$t('contextCompression.summarizing')}</span>
									<span class="context-compression-bar-sweep" aria-hidden="true"><span class="context-compression-bar-sweep-fill"></span></span>
								{:else if marker.status === 'failed'}
									<AlertCircle class="context-compression-icon" size={13} strokeWidth={2} aria-hidden="true" />
									<span class="context-compression-title">{$t('contextCompression.couldNotSummarize')}</span>
									<button
										type="button"
										class="btn-icon-bare context-compression-action"
										onclick={() => onRetryContextCompression?.({ markerId: marker.id })}
									>
										<RotateCw size={12} strokeWidth={2} aria-hidden="true" />
										{$t('contextCompression.retry')}
									</button>
								{:else}
									<Layers class="context-compression-icon" size={13} strokeWidth={2} aria-hidden="true" />
									<span class="context-compression-title">
										{$t('contextCompression.summarizedFormat', {
											count: marker.sourceMessageCount ?? 0,
											tokens: contextCompressionSavedTokens(marker).toLocaleString(),
										})}
									</span>
									{#if marker.summaryExcerpt}
										<button
											type="button"
											class="btn-icon-bare context-compression-action context-compression-action--icon-only"
											aria-expanded={isCompactionMarkerExpanded(marker.id)}
											aria-label={isCompactionMarkerExpanded(marker.id)
												? $t('contextCompression.hideWhatWasKept')
												: $t('contextCompression.showWhatWasKept')}
											title={isCompactionMarkerExpanded(marker.id)
												? $t('contextCompression.hideWhatWasKept')
												: $t('contextCompression.showWhatWasKept')}
											onclick={() => toggleCompactionMarkerExpanded(marker.id)}
										>
											{#if isCompactionMarkerExpanded(marker.id)}
												<EyeOff size={13} strokeWidth={2} aria-hidden="true" />
											{:else}
												<Eye size={13} strokeWidth={2} aria-hidden="true" />
											{/if}
										</button>
									{/if}
								{/if}
							</div>
							<span class="context-compression-divider-line" aria-hidden="true"></span>
						</div>
						{#if marker.status === 'valid' && isCompactionMarkerExpanded(marker.id) && marker.summaryExcerpt}
							<div
								class="context-compression-expand-panel"
								data-testid={`context-compression-expand-${marker.id}`}
								out:flyOut={{ y: -6, duration: 200 }}
							>
								<p class="context-compression-kept-body">{marker.summaryExcerpt}</p>
							</div>
						{/if}
					</div>
				{/each}
			{/each}
			{@render threadTail?.()}
			<div class="scroll-clearance" style:min-height={composerHeight > 0 ? `${composerHeight}px` : undefined} aria-hidden="true"></div>
			{/if}
		</div>
	</div>
	{#if surfaceWidth > 0}
		<ConversationJumpRail
			messages={dedupedMessages}
			{scrollToMessage}
			activeTurnId={activeJumpRailTurnId}
			compact={railCompact}
			showLatest={showJumpToLatestButton}
			onLatest={handleJumpToLatestClick}
		/>
	{/if}
	{#if showJumpToLatestButton && !capsuleReplacesLatestButton}
		<button
			type="button"
			data-testid="jump-to-latest-button"
			class="jump-to-latest-button btn-touch"
			aria-label={$t('chat.jumpToLatest')}
			title={$t('chat.jumpToLatest')}
			onclick={handleJumpToLatestClick}
			transition:fadeAware={{ duration: 150 }}
		>
			<ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
		</button>
	{/if}
	<!-- Read from here: one pill for the thread, on the body, over a selection in a reply. -->
	<ReadFromHere {conversationId} {composerHeight} scroller={scrollContainer} />
</div>

<style>
	.message-area-surface {
		position: relative;
		height: 100%;
		min-height: 0;
		width: 100%;
	}

	.scroll-container {
		/* Better momentum scrolling on mobile */
		-webkit-overflow-scrolling: touch;
		overflow-x: clip;
	}

	/* The spacer already includes the whole phone composer. Extra page padding
	   after it pushes Sources above the scroll viewport when a keyboard is up. */
	@media (max-width: 767px) {
		.thread-content:has(> .scroll-clearance) {
			padding-block-end: 0;
		}
	}

	.scroll-clearance {
		/* Keep the baseline space, growing to the measured composer when an
		   error or queued text makes its overlay taller. The existing resize
		   hold then reveals the whole message frame, including status/actions. */
		height: 10.5rem;
		flex: 0 0 auto;
	}

	/* Incognito opening mark (spec §5) — a dashed hairline / mask / label /
	   dashed hairline row, once, before the first message. It scrolls away
	   with the rest of the thread like any other row here; nothing about it
	   is sticky or fixed. */
	.incognito-opening {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		color: var(--text-muted);
		font-family: var(--font-sans);
		font-size: var(--text-2xs);
		letter-spacing: 0.02em;
	}

	.incognito-opening__rule {
		flex: 1 1 auto;
		border-top: 1px dashed var(--border-default);
	}

	/* The top of a bounded window: a quiet line, not a banner. Its row is the
	   control and nothing else, so it does not take the reader's eye from the
	   reply they were reading. */
	.load-older-messages {
		display: flex;
		flex: 0 0 auto;
		flex-direction: column;
		align-items: center;
		gap: var(--space-xs);
	}

	.load-older-messages__button {
		padding: 4px 10px;
		border: 0;
		border-radius: var(--radius-md);
		background: none;
		color: var(--text-muted);
		font-family: var(--font-sans);
		font-size: var(--text-sm);
		cursor: pointer;
	}

	.load-older-messages__button:hover:not(:disabled) {
		color: var(--text-primary);
	}

	.load-older-messages__button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.load-older-messages__button:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	/* Nothing was lost, so the line is not red (the Ask card's failed answer
	   uses the same warning colour for the same reason). */
	.load-older-messages__error {
		margin: 0;
		color: var(--warning-text);
		font-family: var(--font-sans);
		font-size: var(--text-sm);
		line-height: 1.45;
	}

	/* B2 — floating "jump to latest" control. Anchored to the message area's
	   own box (not the viewport), bottom-right, above the floating composer
	   overlay — deliberately independent of --scroll-clearance-base (that var
	   is tuned for reserving scroll room, not for sizing a small floating
	   affordance) but in the same ballpark so it clears the composer at any
	   viewport width. Sits on the opposite edge from the Chat Scroller's ruler
	   (left) so the two can never collide. Where the scroller draws its capsule
	   instead (a narrow chat with a long conversation) this button is not
	   rendered: the capsule has the same chevron. */
	.jump-to-latest-button {
		position: absolute;
		right: var(--space-md);
		/* The composer layer spans the chat column when the document panel
		   narrows it (and on narrow viewports), so its measured height is the
		   only bottom that keeps this button above it at every width. */
		bottom: max(
			8rem,
			calc(var(--composer-layer-height, 0px) + var(--space-sm))
		);
		z-index: 6;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		border: 1px solid var(--border-default);
		border-radius: 999px;
		background: var(--surface-elevated);
		color: var(--text-secondary);
		box-shadow: var(--shadow-md);
		cursor: pointer;
	}

	.jump-to-latest-button:hover,
	.jump-to-latest-button:focus-visible {
		color: var(--text-primary);
		background: var(--surface-page);
	}

	.jump-to-latest-button:focus-visible {
		outline: none;
		box-shadow:
			var(--shadow-md),
			0 0 0 2px var(--focus-ring);
	}

	.conversation-empty-state {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		flex-direction: column;
		gap: var(--space-sm);
		padding: var(--space-2xl) var(--space-sm);
		text-align: center;
	}

	.conversation-empty-headline {
		margin: 0;
		font-family: var(--font-sans);
		font-size: var(--text-lg);
		font-weight: 600;
		line-height: 1.2;
		color: var(--text-primary);
	}

	.conversation-empty-hint {
		margin: 0 auto;
		max-width: 34rem;
		font-family: var(--font-sans);
		font-size: var(--text-sm);
		line-height: 1.6;
		color: var(--text-muted);
	}

	.conversation-empty-logo {
		margin-bottom: var(--space-xs);
	}

	.fork-boundary-marker {
		display: flex;
		width: 100%;
		align-items: center;
		justify-content: center;
		margin: var(--space-sm) 0 var(--space-md);
		border-top: 1px dashed color-mix(in srgb, var(--accent) 40%, transparent);
		border-bottom: 1px dashed color-mix(in srgb, var(--accent) 40%, transparent);
		padding: var(--space-sm) 0;
		text-align: center;
	}

	.fork-boundary-content {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		gap: var(--space-xs);
	}

	.fork-boundary-icon-chip {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: color-mix(in srgb, var(--accent) 12%, transparent);
		border-radius: var(--radius-sm);
		padding: 0.2rem;
		color: var(--accent);
	}

	.fork-boundary-title {
		font-weight: 700;
		color: var(--text-primary);
		white-space: nowrap;
	}

	.fork-boundary-source {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		background: color-mix(in srgb, var(--surface-elevated) 90%, var(--accent) 10%);
		border-radius: var(--radius-sm);
		padding: 0.2rem 0.4rem;
		color: var(--text-secondary);
		text-decoration: none;
	}

	.fork-boundary-source:hover,
	.fork-boundary-source:focus-visible {
		color: var(--text-primary);
		text-decoration: underline;
		text-underline-offset: 0.18em;
		outline: none;
	}

	.fork-boundary-source-degraded {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-xs);
	}

	.fork-boundary-source-status {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		color: var(--warning);
	}

	/* C1 chip-divider compaction marker. The pill is centered between two
	   hairline gradient lines. Gold tint for done/in-progress, red for failed. */
	.context-compression-chip {
		--compaction-gold: var(--warning);
		display: flex;
		flex-direction: column;
		width: 100%;
		margin: var(--space-xs) 0 var(--space-md);
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		line-height: 1.35;
		color: var(--text-secondary);
	}

	.context-compression-chip-row {
		display: flex;
		width: 100%;
		align-items: center;
		gap: 0.5rem;
	}

	.context-compression-divider-line {
		flex: 1 1 auto;
		height: 1px;
		background: linear-gradient(
			to right,
			transparent,
			color-mix(in srgb, var(--compaction-gold) 55%, var(--border-default) 45%),
			transparent
		);
	}

	.context-compression-pill {
		display: inline-flex;
		flex: 0 1 auto;
		align-items: center;
		gap: 0.4rem;
		max-width: 100%;
		border: 1px solid color-mix(in srgb, var(--compaction-gold) 32%, var(--border-default) 68%);
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--surface-elevated) 90%, var(--compaction-gold) 10%);
		padding: 0.42rem 0.7rem;
		color: var(--text-secondary);
	}

	.context-compression-chip--failed {
		--compaction-gold: var(--danger);
	}

	.context-compression-chip--failed .context-compression-pill {
		border-color: color-mix(in srgb, var(--danger) 32%, var(--border-default) 68%);
		background: color-mix(in srgb, var(--surface-elevated) 88%, var(--danger) 12%);
	}

	.context-compression-chip--failed .context-compression-divider-line {
		background: linear-gradient(
			to right,
			transparent,
			color-mix(in srgb, var(--danger) 45%, var(--border-default) 55%),
			transparent
		);
	}

	.context-compression-icon {
		display: inline-flex;
		flex: 0 0 auto;
		color: var(--compaction-gold);
	}

	.context-compression-title {
		font-weight: 500;
		color: var(--text-secondary);
	}

	.context-compression-action {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-weight: 600;
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 0.16em;
		white-space: nowrap;
	}

	.context-compression-action--icon-only {
		gap: 0;
		text-decoration: none;
		padding: 0.2rem;
		border-radius: var(--radius-sm);
		color: var(--compaction-gold);
	}

	.context-compression-action--icon-only:hover,
	.context-compression-action--icon-only:focus-visible {
		background: color-mix(in srgb, var(--compaction-gold) 16%, transparent 84%);
		color: var(--accent);
	}

	/* In-progress shimmer: text opacity + indeterminate bar sweep.
	   The global prefers-reduced-motion override (app.css) collapses all
	   animation/transition durations to ~0ms, so this is automatically static
	   under reduced-motion. */
	.context-compression-shimmer {
		animation: context-compression-shimmer 1.4s ease-in-out infinite;
	}

	@keyframes context-compression-shimmer {
		0%,
		100% {
			opacity: 0.6;
		}
		50% {
			opacity: 1;
		}
	}

	.context-compression-bar-sweep {
		position: relative;
		flex: 1 1 auto;
		min-width: 2rem;
		max-width: 6rem;
		height: 3px;
		overflow: hidden;
		border-radius: 999px;
		background: color-mix(in srgb, var(--compaction-gold) 22%, transparent 78%);
	}

	.context-compression-bar-sweep-fill {
		position: absolute;
		top: 0;
		left: 0;
		width: 25%;
		height: 100%;
		border-radius: 999px;
		background: var(--compaction-gold);
		animation: context-compression-bar-sweep 1.6s ease-in-out infinite;
	}

	@keyframes context-compression-bar-sweep {
		0% {
			left: -25%;
		}
		100% {
			left: 100%;
		}
	}

	/* "Show what was kept" excerpt — a small floating card below the pill
	   (not attached to it), so it reads as a popover rather than an
	   extension of the box above. Fades + drops in top-to-bottom on open;
	   the global prefers-reduced-motion override (app.css) collapses the
	   animation duration to ~0ms, same as the shimmer/sweep above. */
	.context-compression-expand-panel {
		align-self: center;
		max-width: min(30rem, 100%);
		margin: 0.4rem 0 0;
		border: 1px solid color-mix(in srgb, var(--compaction-gold) 30%, var(--border-default) 70%);
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--surface-elevated) 94%, var(--compaction-gold) 6%);
		box-shadow: var(--shadow-md);
		padding: var(--space-sm) var(--space-md);
		animation: context-compression-panel-reveal 0.26s ease-out both;
	}

	@keyframes context-compression-panel-reveal {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.context-compression-kept-body {
		margin: 0;
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		line-height: 1.55;
		color: var(--text-primary);
	}

	.import-lineage-marker {
		display: flex;
		width: 100%;
		max-width: 100%;
		align-self: stretch;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-xs);
		margin: var(--space-sm) 0 var(--space-md);
		border-left: 3px solid color-mix(in srgb, var(--text-muted) 55%, var(--surface-elevated) 45%);
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--surface-elevated) 92%, var(--text-muted) 8%);
		padding: 0.42rem 0.6rem;
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		line-height: 1.35;
		color: var(--text-muted);
	}

	.import-lineage-icon {
		display: inline-flex;
		flex: 0 0 auto;
		color: var(--text-muted);
	}

	.import-boundary-title {
		font-weight: 600;
		color: var(--text-secondary);
		white-space: nowrap;
	}

	@media (min-width: 768px) {
		.scroll-clearance {
			--scroll-clearance-base: 9.5rem;
		}

	}
</style>
