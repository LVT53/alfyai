<script lang="ts">
// The Document owns selection geometry and comment persistence. The Ask
// action hands the selected passage back to the chat's composer.
import { MessageSquare, Play, Sparkles } from "@lucide/svelte";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import { t } from "$lib/i18n";
import {
	isPhoneViewport,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";

const QUOTE_MAX_CHARS = 44;

let {
	position,
	quote,
	onSubmit,
	onAskAlfy,
	onDismiss,
	onReadFromHere = undefined,
}: {
	position: { x: number; y: number; placement?: "above" | "below" };
	/** The raw selected text (`readSelectionAnchorContext`'s own `quote`) — truncated here for display, never by the caller. */
	quote: string;
	/**
	 * `sourceRect` is the comment box's on-screen rect at
	 * the moment of sending — `null` on a phone (the sheet has nothing to
	 * travel from) — for the caller's own "composer travels to the margin"
	 * animation (motion #9); reduced motion is the caller's decision, not
	 * this component's.
	 */
	onSubmit: (body: string, sourceRect: DOMRect | null) => void | Promise<void>;
	onAskAlfy?: (() => void) | undefined;
	onDismiss: () => void;
	/** Reads the Document from the selection's sentence; absent while read aloud is off. Called in the press itself (iOS lets the audio play only from a gesture). */
	onReadFromHere?: () => void;
} = $props();

let mode = $state<"pill" | "comment">("pill");
let draftText = $state("");
let posting = $state(false);
// Read synchronously at init (never inside an `$effect`) so the very FIRST
// render already picks the right presentation — an effect only runs after
// mount, which would render the desktop pill for one frame on a phone.
let isPhone = $state(isPhoneViewport());
let rootEl = $state<HTMLDivElement | undefined>();
let textareaEl = $state<HTMLTextAreaElement | undefined>();

$effect(() => {
	return watchPhoneViewport((next) => {
		isPhone = next;
	});
});

// Composer: "focus starts in the textarea" (redesign §4.4). The phone sheet's
// own `DialogShell` runs its own focus trap/initial-focus handling, so this
// only drives the desktop inline composer.
$effect(() => {
	if (mode !== "pill" && !isPhone) textareaEl?.focus();
});

// Shortcut: ⌘/Ctrl+Alt+M opens the Comment composer directly (redesign
// §4.4's "the Google Docs convention"), while a selection (this component's
// own mount) is active.
// Window-level (not just the pill's own `onkeydown`) so Escape dismisses the
// pill/docked bar regardless of where focus actually is — the pill's own
// buttons are never auto-focused (redesign §4.4: focus only moves in on Tab),
// so a local listener alone would miss the common case of the editor itself
// still holding focus while the pill merely floats beside the selection.
$effect(() => {
	function onWindowKeydown(event: KeyboardEvent): void {
		if (mode !== "pill") return;
		if (event.key === "Escape") {
			event.preventDefault();
			onDismiss();
			return;
		}
		if (!(event.metaKey || event.ctrlKey) || !event.altKey) return;
		if (event.key.toLowerCase() !== "m") return;
		event.preventDefault();
		openComment();
	}
	window.addEventListener("keydown", onWindowKeydown);
	return () => window.removeEventListener("keydown", onWindowKeydown);
});

let anchorTransform = $derived(
	position.placement === "below"
		? "translate(-50%, 0%)"
		: "translate(-50%, -100%)",
);

let truncatedQuote = $derived.by(() => {
	const trimmed = quote.trim().replace(/\s+/g, " ");
	return trimmed.length > QUOTE_MAX_CHARS
		? `${trimmed.slice(0, QUOTE_MAX_CHARS).trimEnd()}…`
		: trimmed;
});

/** Comment mode's own "@Alfy switch" (redesign §4.2 item 2: "typing @Alfy turns the button into ✦ Ask Alfy"). */
let mentionsAlfyInDraft = $derived(/@alfy\b/i.test(draftText));

let composerLabel = $derived(
	$t("artifacts.document.comment.commentHeader", { quote: truncatedQuote }),
);

function openComment(): void {
	draftText = "";
	mode = "comment";
}

/**
 * Redesign §4.4 (rd/review-2-5.md:198-207): "arrow keys inside the
 * `role="toolbar"`" — a plain horizontal roving-focus pattern between "Ask
 * Alfy" and "Comment" (or however many trigger buttons ever end up here),
 * matching `Tabs.svelte`'s own ArrowLeft/ArrowRight handler for its
 * horizontal strip.
 */
function handleToolbarKeydown(event: KeyboardEvent): void {
	if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
	const toolbar = event.currentTarget as HTMLElement;
	const buttons = Array.from(
		toolbar.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
	);
	const currentIndex = buttons.indexOf(
		document.activeElement as HTMLButtonElement,
	);
	if (currentIndex === -1) return;
	event.preventDefault();
	const step = event.key === "ArrowRight" ? 1 : -1;
	const nextIndex = (currentIndex + step + buttons.length) % buttons.length;
	buttons[nextIndex]?.focus();
}

function cancel(): void {
	mode = "pill";
	draftText = "";
	onDismiss();
}

async function submit(): Promise<void> {
	const text = draftText.trim();
	if (!text || posting) return;
	const sourceRect = isPhone ? null : (rootEl?.getBoundingClientRect() ?? null);
	posting = true;
	try {
		await onSubmit(text, sourceRect);
	} finally {
		posting = false;
	}
}

/**
 * rd/review-2-5.md:229-232: on the DESKTOP composer's own wrapping
 * `role="dialog"` (not just the textarea, which is where this used to live
 * alone) so Escape — and ⌘/Ctrl+Enter — work from the
 * Cancel/Send buttons too, not only while focus happens to be in the
 * textarea itself. The phone sheet needs no equivalent: `DialogShell`'s own
 * `focusTrap` already owns Escape there (`onClose={cancel}`, window-level,
 * independent of which descendant currently has focus).
 */
function handleComposerKeydown(event: KeyboardEvent): void {
	if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
		event.preventDefault();
		void submit();
		return;
	}
	if (event.key === "Escape") {
		event.preventDefault();
		cancel();
	}
}
</script>

{#snippet triggerButtons()}
	{#if onAskAlfy}
		<button type="button" class="selection-bubble-action" onclick={onAskAlfy}>
			<Sparkles size={14} strokeWidth={2} aria-hidden="true" />
			<span class="selection-bubble-label">{$t('artifacts.document.comment.ask')}</span>
		</button>
	{/if}
	<button type="button" class="selection-bubble-action" onclick={openComment}>
		<MessageSquare size={14} strokeWidth={2} aria-hidden="true" />
		<span class="selection-bubble-label">{$t('artifacts.document.comment.add')}</span>
	</button>
	{#if onReadFromHere}
		<button type="button" class="selection-bubble-action" onclick={onReadFromHere}>
			<Play size={14} strokeWidth={2} aria-hidden="true" />
			<span class="selection-bubble-label">{$t('readAloud.readFromHere')}</span>
		</button>
	{/if}
{/snippet}

{#snippet composerFields()}
	<div class="selection-bubble-composer-header">
		<MessageSquare size={14} strokeWidth={2} aria-hidden="true" />
		<span>{composerLabel}</span>
	</div>
	<textarea
		bind:this={textareaEl}
		class="selection-bubble-textarea"
		placeholder={$t('artifacts.document.comment.placeholder')}
		bind:value={draftText}
		disabled={posting}
	></textarea>
	<p class="selection-bubble-effect">{$t('artifacts.document.comment.mentionHint')}</p>
	<div class="selection-bubble-composer-actions">
		<button type="button" class="btn-secondary" onclick={cancel} disabled={posting}>
			{$t('artifacts.document.comment.cancel')}
		</button>
		<button
			type="button"
			class="btn-primary"
			onclick={submit}
			disabled={posting || !draftText.trim()}
		>
			{mentionsAlfyInDraft
				? $t('artifacts.document.comment.ask')
				: $t('artifacts.document.comment.add')}
		</button>
	</div>
{/snippet}

{#if isPhone}
	{#if mode === 'pill'}
		<div
			class="sel-bubble selection-docked-bar"
			class:selection-docked-bar-three={Boolean(onAskAlfy && onReadFromHere)}
			data-testid="selection-bubble"
			role="toolbar"
			tabindex="-1"
			aria-label={$t('artifacts.document.comment.selectionToolbar')}
			onkeydown={handleToolbarKeydown}
		>
			{@render triggerButtons()}
		</div>
	{:else}
		<!-- The phone sheet uses the menu layer above the workspace panel. -->
		<DialogShell
			title={composerLabel}
			onClose={cancel}
			phonePresentation="sheet"
			zIndexClass="z-menu"
		>
			<div class="selection-bubble-sheet-fields">
				{@render composerFields()}
			</div>
		</DialogShell>
	{/if}
{:else}
	<div
		bind:this={rootEl}
		class="sel-bubble selection-bubble"
		class:selection-bubble-composing={mode !== 'pill'}
		data-testid="selection-bubble"
		style="left: {position.x}px; top: {position.y}px; transform: {anchorTransform};"
	>
		{#if mode === 'pill'}
			<div
				class="selection-bubble-toolbar"
				role="toolbar"
				tabindex="-1"
				aria-label={$t('artifacts.document.comment.selectionToolbar')}
				onkeydown={handleToolbarKeydown}
			>
				{@render triggerButtons()}
			</div>
		{:else}
			<div
				class="selection-bubble-composer"
				role="dialog"
				tabindex="-1"
				aria-label={composerLabel}
				onkeydown={handleComposerKeydown}
			>
				{@render composerFields()}
			</div>
		{/if}
	</div>
{/if}

<style>
	.selection-bubble {
		position: absolute;
		z-index: 20;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
		box-shadow: var(--shadow-lg, var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.18)));
		/* `transform` is set inline (script's `anchorTransform`) so it can flip
		   between anchoring above vs. below the selection. */
		width: max-content;
		transition:
			width var(--duration-emphasis, 250ms) var(--ease-emphasis, ease),
			height var(--duration-emphasis, 250ms) var(--ease-emphasis, ease);
	}

	.selection-bubble-composing {
		width: 21.25rem; /* 340px — redesign §4.2 item 2. */
	}


	.selection-bubble-toolbar {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.375rem;
		height: 2.375rem; /* 38px — redesign §4.2 item 1. */
	}

	.selection-bubble-action {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.375rem 0.625rem;
		border-radius: var(--radius-sm);
		font-size: 0.8125rem;
		color: var(--text-primary);
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		white-space: nowrap;
	}

	.selection-bubble-action:hover {
		background-color: var(--surface-elevated);
	}

	.selection-bubble-action:focus-visible {
		outline: 2px solid var(--border-focus);
		outline-offset: 1px;
	}

	.selection-bubble-composer {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.625rem;
		/* Contents fade in after the box has started morphing (motion #8:
		   "contents fade in after 80ms"); the global reduced-motion override
		   collapses this to an instant, held-open state. */
		animation: selection-bubble-content-in var(--duration-standard, 150ms)
			var(--ease-out, ease) 80ms both;
	}

	@keyframes selection-bubble-content-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	.selection-bubble-composer-header {
		display: flex;
		align-items: flex-start;
		gap: 0.375rem;
		color: var(--accent-text);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.selection-bubble-textarea {
		min-height: 4.5rem;
		padding: 0.5rem;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-sm);
		background-color: var(--surface-page);
		color: var(--text-primary);
		font: inherit;
		resize: vertical;
	}

	.selection-bubble-effect {
		margin: 0;
		color: var(--text-muted);
		font-size: var(--text-xs);
	}

	.selection-bubble-composer-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	/* Phone: a docked bar above the toolbar (redesign §4.3's "Phone" row),
	   sticky to the bottom of the scrolling text column rather than a
	   viewport-fixed overlay — no extra JS rect math, and it never drifts out
	   from under an on-screen keyboard the way `position: fixed` can. */
	/* `position: fixed` to the viewport, not `sticky` to the scroll pane: this
	   sits alongside the (potentially very tall) editor content in normal
	   flow, so a `sticky` bottom offset only holds true near the END of that
	   flow — once a long document is scrolled deep, the "natural" position
	   sticky measures from has already scrolled past, and the bar stops
	   tracking the viewport (confirmed against a real 40-paragraph document:
	   scrolled fully off-screen). `fixed` has no such dependency on where
	   this happens to sit in the DOM. */
	.selection-docked-bar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: calc(var(--document-composer-height, 0px) + var(--document-keyboard-inset, 0px));
		z-index: 20;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.75rem;
		border-top: 1px solid var(--border-subtle);
		box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.08);
	}

	.selection-docked-bar .selection-bubble-action {
		flex: 1;
		min-width: 44px;
		justify-content: center;
		min-height: 44px; /* redesign §4.4: "on phones they get a 44px hit area". */
	}

	.selection-docked-bar .selection-bubble-label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.selection-docked-bar-three .selection-bubble-action > :global(svg) {
		display: none;
	}

	.selection-bubble-sheet-fields {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
	}

	.selection-bubble-sheet-fields .selection-bubble-textarea {
		min-height: 6rem;
	}

	.selection-bubble-sheet-fields .selection-bubble-composer-actions button {
		min-height: 44px;
	}

	/* No `prefers-reduced-motion` override needed here: `src/app.css`'s
	   global rule already collapses every `transition`/`animation` duration
	   to 0.01ms with `!important` (motion.ts's own doc comment), covering
	   both the width/height morph above and the content fade-in. */
</style>
