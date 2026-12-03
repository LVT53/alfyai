<script lang="ts">
/**
 * Canvas keeps its inline Alfy change controls. The Canvas layer positions
 * the pill and handles the lifecycle of the pending, kept and undone states.
 */
import { Check, Sparkles, Undo2 } from "@lucide/svelte";
import { t } from "$lib/i18n";
import {
	alfyChangeAriaKeyShortcuts,
	alfyChangeShortcutLabel,
	chordsAreDrawn,
} from "./keyboard-shortcuts";

let {
	status = "pending",
	commentCount = 0,
	blockLabel = "",
	onKeep,
	onUndo,
	onRedo,
}: {
	status?: "pending" | "kept" | "undone";
	commentCount?: number;
	blockLabel?: string;
	onKeep: () => void;
	onUndo: () => void;
	onRedo: () => void;
} = $props();

/** Focus the Redo button when the reader has just undone a Canvas change. */
let redoButtonEl = $state<HTMLButtonElement | undefined>();
$effect(() => {
	if (status !== "undone") return;
	// Only when the focus was dropped (the removed button had it, so it fell to
	// `<body>`). An Undo by keyboard chord from the text (G3) leaves the focus
	// where it is — in the text — and a pill must not pull it out of there.
	const focused = document.activeElement;
	if (!focused || focused === document.body) redoButtonEl?.focus();
});
</script>

<div
	class="alfy-change-bar"
	class:is-done={status !== 'pending'}
	data-testid="alfy-change-bar"
	role="group"
	aria-label={$t('artifacts.document.change.groupLabel', { quote: blockLabel })}
>
	{#if status === 'pending'}
		<span class="alfy-change-bar-who">
			<Sparkles size={12} strokeWidth={2} aria-hidden="true" />
			<span class="alfy-change-bar-label">{$t('artifacts.document.change.alfy')}</span>
			{#if commentCount > 0}
				<span
					class="alfy-change-bar-comments"
					aria-label={$t('artifacts.document.change.commentCountA11y', { count: commentCount })}
				>
					{commentCount}
				</span>
			{/if}
		</span>
		<button
			type="button"
			class="alfy-change-bar-action alfy-change-bar-keep"
			aria-label={$t('artifacts.document.change.keepA11y')}
			onclick={onKeep}
		>
			<Check size={12} strokeWidth={2.5} aria-hidden="true" />
			{$t('artifacts.document.change.keep')}
		</button>
		<button
			type="button"
			class="alfy-change-bar-action alfy-change-bar-undo"
			aria-label={$t('artifacts.document.change.undoA11y')}
			aria-keyshortcuts={alfyChangeAriaKeyShortcuts('undo')}
			title={chordsAreDrawn() ? $t('artifacts.document.change.undoWithShortcut', { shortcut: alfyChangeShortcutLabel('undo') }) : undefined}
			onclick={onUndo}
		>
			<Undo2 size={12} strokeWidth={2} aria-hidden="true" />
			{$t('artifacts.document.change.undo')}
		</button>
	{:else if status === 'kept'}
		<Check size={12} strokeWidth={2.5} class="alfy-change-bar-ok" aria-hidden="true" />
		<span class="alfy-change-bar-notice">{$t('artifacts.document.change.keptNotice')}</span>
	{:else}
		<Undo2 size={12} strokeWidth={2} aria-hidden="true" />
		<span class="alfy-change-bar-notice">{$t('artifacts.document.change.undoneNotice')}</span>
		<button
			bind:this={redoButtonEl}
			type="button"
			class="alfy-change-bar-action alfy-change-bar-undo"
			aria-label={$t('artifacts.document.change.redoA11y')}
			aria-keyshortcuts={alfyChangeAriaKeyShortcuts('redo')}
			title={chordsAreDrawn() ? $t('artifacts.document.change.redoWithShortcut', { shortcut: alfyChangeShortcutLabel('redo') }) : undefined}
			onclick={onRedo}
		>
			{$t('artifacts.document.change.redo')}
		</button>
	{/if}
</div>

<style>
	/* Redesign §7.2 #11: arrives with the mark, scale 0.92 → 1 and fades in —
	   app.css's global `prefers-reduced-motion` override collapses this to
	   the resting (no-animation) state for free, the same mechanism
	   `DocumentBody.svelte`'s own `.alfy-change.arrive` already relies on. */
	.alfy-change-bar {
		display: inline-flex;
		align-items: center;
		gap: 0.125rem;
		height: 1.625rem;
		padding: 0 0.1875rem 0 0.5rem;
		margin-left: 0.375rem;
		vertical-align: 0.0625rem;
		border-radius: var(--radius-full, 999px);
		background-color: var(--surface-page);
		border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
		box-shadow: var(--shadow-md);
		color: var(--accent-text);
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		font-weight: 700;
		letter-spacing: 0.02em;
		white-space: nowrap;
		transform-origin: left center;
		animation: alfy-change-bar-in var(--duration-emphasis) var(--ease-emphasis) both;
	}

	@keyframes alfy-change-bar-in {
		from {
			opacity: 0;
			transform: scale(0.92);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	.alfy-change-bar.is-done {
		padding-right: 0.5rem;
		color: var(--text-muted);
		border-color: var(--border-default);
		box-shadow: none;
		justify-content: center;
	}

	.alfy-change-bar-who {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding-right: 0.375rem;
		margin-right: 0.125rem;
		border-right: 1px solid var(--border-default);
	}

	.alfy-change-bar-label {
		font-weight: 700;
		color: var(--text-primary);
	}

	.alfy-change-bar-comments {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1rem;
		height: 1rem;
		padding: 0 0.25rem;
		border-radius: var(--radius-full, 999px);
		background-color: var(--surface-elevated);
		font-size: var(--text-2xs, 0.66rem);
	}

	.alfy-change-bar-action {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		height: 1.25rem;
		padding: 0 0.4375rem;
		border: none;
		border-radius: var(--radius-full, 999px);
		font-family: inherit;
		font-size: 0.71875rem;
		font-weight: 700;
		cursor: pointer;
	}

	.alfy-change-bar-keep {
		transition: background-color var(--duration-micro) var(--ease-out);
		background-color: var(--accent-fill);
		color: var(--on-accent);
	}

	.alfy-change-bar-keep:hover {
		background-color: var(--accent-fill-hover);
	}

	.alfy-change-bar-undo {
		background: none;
		color: var(--text-primary);
	}

	.alfy-change-bar-undo:hover {
		background-color: var(--surface-elevated);
	}

	.alfy-change-bar-action:focus-visible {
		outline: 2px solid var(--focus-ring, var(--border-focus));
		outline-offset: 1px;
	}

	/* Phones: the buttons stay visually compact but get a 44px hit area via
	   an `::after` inset (redesign §4.4: "on phones they get a 44px hit
	   area"), matching the mockup's own `[data-device="mobile"]` rule. */
	@media (max-width: 480px) {
		/* ...and the room for that area (FX-2): the pill sits 3px under the line it is
		   about and a status chip on that line has a 44px area of its own (9px past its
		   pill), so the two areas shared pixels, and the same between a pill and the next
		   line's chip. 12px of the button's reach + 9px of the chip's need 21px between
		   them; the pill takes the room itself (an inline box's margins count in its line). */
		.alfy-change-bar {
			margin-block: 18px 9px;
		}

		.alfy-change-bar-action {
			position: relative;
		}

		/* Button is 1.25rem (20px) tall; +0.75rem (12px) on top and bottom
		   reaches the full 44px hit area the button's own visible size stays
		   short of. */
		.alfy-change-bar-action::after {
			content: "";
			position: absolute;
			inset: -0.75rem -0.25rem;
		}
	}

	.alfy-change-bar :global(.alfy-change-bar-ok) {
		color: var(--success-text, var(--success));
	}

	.alfy-change-bar-notice {
		color: var(--text-muted);
	}
</style>
