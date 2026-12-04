<script lang='ts'>
import type { StopHostCallback } from "$lib/client/normal-chat-client-turn-runtime";
import type { Snippet } from "svelte";
import type {
	ComposerMarks,
	ComposerPictureRef,
} from "$lib/components/chat/composer-pictures";
import MessageInput from "$lib/components/chat/MessageInput.svelte";
import ReadAloudPlayer from "$lib/components/read-aloud/ReadAloudPlayer.svelte";
import type { ModelId } from "$lib/model-types";
import type { ReasoningDepth } from "$lib/reasoning-depth-types";
import type {
	AtlasAvailability,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { ConversationContextStatus } from "$lib/server/services/knowledge/context-types";
import type { PendingAttachment } from "$lib/server/services/knowledge/types";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import type { PendingSkillSelection } from "$lib/server/services/skills/types";
import {
	readAloudAvailable,
	readAloudPlayerInPanel,
	readAloudView,
} from "$lib/stores/read-aloud";
import {
	MOTION_DURATION,
	MOTION_EASING,
	type MotionAnimation,
	prefersReducedMotion,
	reducedMotionAnimate,
} from "$lib/utils/motion";
import type { DraftChangePayload, SendPayload } from "../_helpers";

let {
	dropState,
	onSend,
	onQueue,
	pictureRefs = [],
	onRemovePictureRef = undefined,
	draftPictureOrder = [],
	imageMarks = null,
	onClearMarks = undefined,
	onRestoreVisualDraft = undefined,
	focusRequest = 0,
	typingRequest = 0,
	onOpenAttachment = undefined,
	onStop,
	onDraftChange,
	editing = null,
	onEditSubmit = undefined,
	onEditCancel = undefined,
	onEditQueuedMessage,
	onDeleteQueuedMessage,
	onCompact,
	disabled,
	waitingForAnswer = false,
	isGenerating,
	canStopStreaming,
	waitingForServerUpdate = false,
	hasQueuedMessage,
	queuedMessagePreview,
	maxLength,
	conversationId,
	contextStatus,
	draftText,
	draftAttachments,
	draftLinkedSources = [],
	draftPendingSkill = null,
	draftAtlasMode = false,
	draftAtlasProfile = null,
	draftClientAtlasTurnId = null,
	draftVersion,
	draftTakeoverVersion = 0,
	resetRequest = 0,
	onUploadReady,
	onUploadFiles,
	totalCostUsd,
	lastTurnCostUsd = null,
	localReply = false,
	summedMessageCount = 0,
	roomSummary = null,
	onCarryOver = undefined,
	composerCommandRegistryEnabled = false,
	onInstructionCommand,
	atlasAvailability = null,
	personalityProfiles,
	selectedPersonalityId,
	onPersonalityChange,
	onModelChange,
	reasoningDepth,
	onReasoningDepthChange,
	memoryIncognito = false,
	onToggleIncognito,
	onMemoryIncognitoChange,
	activeCapabilities = $bindable(new Set<string>()),
	beforeSend = undefined,
	checkingCloudWarning = false,
	onCapabilitiesReady = undefined,
	children,
	placeholder = null,
	onLayerHeightChange = undefined,
	dock = null,
	dockKind = null,
	replyPeek = null,
	onOpenChat,
}: {
	dropState?: "ready" | "blocked";
	onSend: (payload: SendPayload) => void;
	onQueue: (payload: SendPayload) => void;
	/** Card, strip and History pictures waiting in the message (Attach), numbered by the composer. */
	pictureRefs?: readonly ComposerPictureRef[];
	onRemovePictureRef?: ((imageFileId: string) => void) | undefined;
	/** The numbering order of a restored turn's pictures, applied with the draft. */
	draftPictureOrder?: readonly string[];
	/** The marks drawn on one picture in the panel (plan 2b T6): one chip, cleared by its x. */
	imageMarks?: ComposerMarks | null;
	onClearMarks?: (() => void) | undefined;
	onRestoreVisualDraft?: (
		pictures: readonly ComposerPictureRef[],
		marks: ComposerMarks | null,
	) => void;
	/** Rises when a picture was just attached: the composer takes focus. */
	focusRequest?: number;
	typingRequest?: number;
	onOpenAttachment?:
		| ((artifact: {
				id: string;
				name: string;
				mimeType?: string | null;
		  }) => void)
		| undefined;
	onStop: StopHostCallback;
	onDraftChange: (payload: DraftChangePayload) => void;
	/** A sent message being edited in the composer (MessageInput's `editing`). */
	editing?: { text: string; laterReplies: number } | null;
	onEditSubmit?: ((text: string) => void) | undefined;
	onEditCancel?: (() => void) | undefined;
	onEditQueuedMessage: () => void;
	onDeleteQueuedMessage: () => void;
	onCompact: () => void;
	disabled: boolean;
	/**
	 * Alfy stopped its reply to ask a question and waits for the answer ("Ask me
	 * first"). The box is drawn at half strength. It is `disabled` too (the page's
	 * word), but off is not what this is: the look is this prop's, so the box stays as
	 * it is with its words in it, and goes back to full strength with them.
	 */
	waitingForAnswer?: boolean;
	isGenerating: boolean;
	canStopStreaming?: boolean | undefined;
	waitingForServerUpdate?: boolean;
	hasQueuedMessage: boolean;
	queuedMessagePreview: string;
	maxLength: number;
	conversationId: string;
	contextStatus: ConversationContextStatus | null;
	draftText: string;
	draftAttachments: PendingAttachment[];
	draftLinkedSources?: LinkedContextSource[];
	draftPendingSkill?: PendingSkillSelection | null;
	draftAtlasMode?: boolean;
	draftAtlasProfile?: AtlasProfile | null;
	draftClientAtlasTurnId?: string | null;
	draftVersion: number;
	/** The draft version the composer takes though it holds something (MessageInput's `draftTakeoverVersion`). */
	draftTakeoverVersion?: number;
	/** Rises when another chat replaces the one on screen: the composer empties for it (MessageInput's `resetRequest`). */
	resetRequest?: number;
	onUploadReady?:
		| ((uploadFn: (files: FileList | null) => Promise<void>) => void)
		| undefined;
	onUploadFiles?:
		| ((payload: {
				files: File[];
				conversationId: string;
				done: (
					result:
						| { success: true; attachment: PendingAttachment }
						| { success: false; fileName: string; error: string },
					index?: number,
				) => void;
		  }) => void)
		| undefined;
	totalCostUsd?: number | null;
	lastTurnCostUsd?: number | null;
	localReply?: boolean;
	summedMessageCount?: number;
	roomSummary?: string | null;
	onCarryOver?: () => Promise<void>;
	composerCommandRegistryEnabled?: boolean;
	// `/instruction <text>` — the chat page owns the dialog, so it owns the
	// scopes it can offer (project scope only exists when the conversation has
	// a project). Pure pass-through, same shape as `onCompact`.
	onInstructionCommand?: ((text: string) => void) | undefined;
	atlasAvailability?: AtlasAvailability | null;
	personalityProfiles?: Array<{
		id: string;
		name: string;
		description: string;
	}>;
	selectedPersonalityId?: string | null;
	onPersonalityChange?: ((id: string | null) => void) | undefined;
	onModelChange?: ((modelId: ModelId) => void) | undefined;
	reasoningDepth?: ReasoningDepth;
	onReasoningDepthChange?: ((depth: ReasoningDepth) => void) | undefined;
	memoryIncognito?: boolean;
	onToggleIncognito?: () => void;
	onMemoryIncognitoChange?:
		| ((value: boolean, conversationId: string) => void)
		| undefined;
	// Issue 7.4 fix pass — pass-through to MessageInput. See its prop docs:
	// `activeCapabilities` lets the page (the single cloud-warning chokepoint)
	// read the composer's current capability selection for regenerate/edit/
	// retry gate checks; `beforeSend`/`checkingCloudWarning` let the page
	// drive the composer's own send + queued-after-upload send through that
	// same chokepoint.
	activeCapabilities?: Set<string>;
	beforeSend?: (() => Promise<boolean>) | undefined;
	checkingCloudWarning?: boolean;
	// Issue 7.4 race-fix follow-up — pass-through to MessageInput; see its
	// prop doc for the full race this closes.
	// It also hands up the function the composer's own send uses for
	// `enabledConnectionCapabilities`, for the turn an answer starts.
	onCapabilitiesReady?:
		| ((
				ensureLoaded: () => Promise<void>,
				enabledForSend: () => string[] | undefined,
		  ) => void)
		| undefined;
	children?: Snippet;
	/**
	 * Redesign §9.2, Wave 2.5 Step 12: "composer placeholder names the open
	 * item" — the chat page passes the title of whichever document/app/etc.
	 * is currently open in the artifact panel. Unset (the ordinary chat
	 * placeholder) when nothing is open, exactly like MessageInput's own
	 * `placeholder` prop doc already describes for the project page.
	 */
	placeholder?: string | null;
	/** The rendered composer-layer height, for the jump-to-latest button above it. */
	onLayerHeightChange?: ((height: number) => void) | undefined;
	dock?: HTMLElement | null;
	/**
	 * Which foot `dock` is, from the page: the expanded desktop panel's or a
	 * phone's. The expanded panel asks for the field and the send alone, with no
	 * quote pills on top; a phone's docked composer keeps them, being the only
	 * way to see and drop a passage there. A host that docks without naming the
	 * foot keeps the pills, so the difference is never guessed here.
	 */
	dockKind?: "phone" | "expanded" | null;
	replyPeek?: {
		failed: boolean;
		text: string;
		retry?: (() => void) | undefined;
	} | null;
	onOpenChat?: (() => void) | undefined;
} = $props();

// The soft-keyboard offset is handled natively by the browser via the
// `interactive-widget=resizes-content` viewport directive (see src/app.html):
// when the keyboard opens the layout viewport shrinks, so the relative parent
// (`.chat-main`) resizes and this composer — anchored with `position: absolute;
// bottom: 0` — rides up with it. No manual keyboard-offset math required.
let layerEl = $state<HTMLElement | null>(null);
let layerHeight = $state(0);
$effect(() => {
	const element = layerEl;
	if (!element || typeof ResizeObserver === "undefined") return;
	layerHeight = element.clientHeight;
	const observer = new ResizeObserver(() => {
		layerHeight = element.clientHeight;
	});
	observer.observe(element);
	return () => observer.disconnect();
});
$effect(() => {
	onLayerHeightChange?.(layerHeight);
});

// Keep the layer and its draft in the same component. The marker is the
// layer's home when the Document no longer covers the chat.
//
// The one composer moves between the chat's foot and the Document panel's foot
// (spec §2.11: the same `MessageInput`, never a remount). Its arrival in the
// panel belongs to the panel's own shape change (`DocumentWorkspace`'s
// `moveComposerFoot`: the foot rides the expanding shell and fades in with it).
// Coming home after a dock or a close, it fades and rises into the chat on the
// kit's arrive recipe instead of popping in once the panel is gone. Reduced
// motion brings it home at once.
function dockComposer(node: HTMLElement): { destroy: () => void } {
	const origin = document.createComment("chat composer");
	node.before(origin);
	let wasDocked = false;
	let returnMotion: MotionAnimation | null = null;
	$effect(() => {
		const target = dock;
		if (target) {
			wasDocked = true;
			target.append(node);
			return;
		}
		origin.after(node);
		if (!wasDocked) return;
		wasDocked = false;
		returnMotion?.cancel();
		returnMotion = null;
		if (prefersReducedMotion()) return;
		returnMotion = reducedMotionAnimate(
			node,
			[
				{ opacity: 0, transform: "translateY(8px)" },
				{ opacity: 1, transform: "translateY(0)" },
			],
			{
				duration: MOTION_DURATION.standard,
				easing: MOTION_EASING.out,
				fill: "none",
			},
		);
	});
	return {
		destroy() {
			returnMotion?.cancel();
			origin.remove();
			node.remove();
		},
	};
}

// Read aloud's player lives in this layer, so the measured height includes it. It hushes
// while the command tray is open; the composer column gets a backdrop while it reads. A
// Document's reading whose panel draws the player itself (a phone, an expanded panel) is
// not this layer's.
let commandTrayOpen = $state(false);
const reading = $derived(
	$readAloudAvailable &&
		$readAloudView.status !== "idle" &&
		!($readAloudView.target === "document" && $readAloudPlayerInPanel),
);
</script>

<div class='composer-layer' class:composer-docked={Boolean(dock)} bind:this={layerEl} use:dockComposer>
	<div
		class='composer-shell mx-auto flex w-full max-w-[780px] flex-col gap-3'
		data-reading={reading ? '' : undefined}
	>
		{@render children?.()}

		{#if $readAloudAvailable}
			<ReadAloudPlayer {conversationId} hushed={commandTrayOpen} />
		{/if}

		<!-- Only the box is dimmed while a question waits: the error line and the
		     snippet above it are not part of it. -->
		<div
			class='composer-box'
			data-testid='composer-box'
			data-waiting-for-answer={waitingForAnswer ? 'true' : undefined}
		>
			<MessageInput
				docked={Boolean(dock)}
				{dockKind}
				{replyPeek}
				{onOpenChat}
				{dropState}
				{onSend}
				{onQueue}
				{pictureRefs}
				{onRemovePictureRef}
				{draftPictureOrder}
				{imageMarks}
				{onClearMarks}
				{onRestoreVisualDraft}
				{focusRequest}
				{typingRequest}
				{onOpenAttachment}
				{onStop}
				{onDraftChange}
				{editing}
				{onEditSubmit}
				{onEditCancel}
				{onEditQueuedMessage}
				{onDeleteQueuedMessage}
				{onCompact}
				{disabled}
				{isGenerating}
				{canStopStreaming}
				{waitingForServerUpdate}
				{hasQueuedMessage}
				{queuedMessagePreview}
				{maxLength}
				{conversationId}
				{contextStatus}
				{draftText}
				{draftAttachments}
				{draftLinkedSources}
				{draftPendingSkill}
				{draftAtlasMode}
				{draftAtlasProfile}
				{draftClientAtlasTurnId}
				{draftVersion}
				{draftTakeoverVersion}
				{resetRequest}
				attachmentsEnabled={true}
				{onUploadReady}
				{onUploadFiles}
				{totalCostUsd}
				{lastTurnCostUsd}
				{localReply}
				{summedMessageCount}
				{roomSummary}
				{onCarryOver}
				{composerCommandRegistryEnabled}
				{onInstructionCommand}
				{atlasAvailability}
				{personalityProfiles}
				{selectedPersonalityId}
				{onPersonalityChange}
				{onModelChange}
				{reasoningDepth}
				{onReasoningDepthChange}
				{memoryIncognito}
				{onToggleIncognito}
				{onMemoryIncognitoChange}
				bind:activeCapabilities
				{beforeSend}
				{checkingCloudWarning}
				{onCapabilitiesReady}
				{placeholder}
				onCommandTrayChange={(open) => (commandTrayOpen = open)}
			/>
		</div>
	</div>
</div>

<style>
	.composer-layer.composer-docked {
		position: relative;
		inset: auto;
		padding: 0;
	}

	.composer-layer {
		position: absolute;
		bottom: 0;
		left: 0;
		right: 0;
		z-index: 10;
		/* Static safe-area gap at the bottom; the keyboard is handled natively by
		   `interactive-widget=resizes-content` resizing the layout viewport, so no
		   dynamic offset or padding-bottom transition is needed. */
		padding: 0.5rem 0.75rem calc(0.35rem + env(safe-area-inset-bottom));
		background: transparent;
		border: 0;
		box-shadow: none;
		isolation: isolate;
		/* Pass mouse events through the transparent overlay to the scrollbar below.
		   Interactive children inside .composer-shell restore pointer-events: auto. */
		pointer-events: none;
	}

	.composer-shell {
		position: relative;
		isolation: isolate;
		background: transparent;
		border: 0;
		box-shadow: none;
		pointer-events: auto;
	}

	/* While read aloud reads, the composer column (not the whole layer, so the thread's
	   scrollbar stays clear) gets a page-coloured backdrop that fades in over 20 px above
	   the player: nothing in the thread shows through around it (spec §4.3). */
	.composer-shell::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: -20px;
		bottom: calc(-0.35rem - env(safe-area-inset-bottom));
		z-index: -1;
		pointer-events: none;
		background: linear-gradient(to bottom, transparent 0, var(--surface-page) 20px);
		opacity: 0;
		transition: opacity var(--duration-emphasis) var(--ease-emphasis);
	}

	.composer-shell[data-reading]::before {
		opacity: 1;
	}

	/* The row never lets the thread through. The chips and the field draw soft fills, so
	   a message scrolled behind them showed in the gaps and under them: while the composer
	   floats over the thread, the same page-coloured backdrop is always there. Docked in
	   the Document's panel it is not over a thread, and only reading draws it. */
	.composer-layer:not(.composer-docked) .composer-shell::before {
		opacity: 1;
	}

	/* A question waits for the person's answer: the message box is off, and what it holds
	   is drawn at half strength so the card above it is the one thing to answer (the
	   mockup's `.composer:has(.waiting)`). The surface itself stays opaque, in both
	   themes: a tall card opens at its top, so its last rows sit under the floating
	   composer, and a surface at half strength showed them through it, text over text.
	   So the dim is on the surface's children, not on the box or the surface. Not the
	   queued-message strip, which says something the person still needs to know. A face
	   that is off carries a dim of its own (MessageInput), which would be halved twice
	   here: it is let go, and the group's half is its only one. */
	.composer-box[data-waiting-for-answer] :global(:is(.message-composer > :not(.queued-next, .composer-input-surface), .composer-input-surface > *)) {
		opacity: 0.5;
	}

	.composer-box[data-waiting-for-answer] :global(:is(.composer-toolbar .chip:disabled, .submit-action:disabled)) {
		opacity: 1;
	}

	@media (max-width: 767px) {
		.composer-layer {
			padding-top: 0.4rem;
			padding-left: max(0.75rem, env(safe-area-inset-left));
			padding-right: max(0.75rem, env(safe-area-inset-right));
		}

		/* The strip around the column is the layer's padding: the backdrop covers it
		   too, edge to edge (a phone's scrollbar is an overlay, so none is covered). */
		.composer-shell::before {
			left: calc(-1 * max(0.75rem, env(safe-area-inset-left)));
			right: calc(-1 * max(0.75rem, env(safe-area-inset-right)));
		}
	}
</style>
