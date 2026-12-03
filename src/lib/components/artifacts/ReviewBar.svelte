<script lang="ts">
/**
 * The shared review bar (Feature 2 · Artifacts redesign §4.2 item 5/6, §8's
 * own row: "pending count, refused count, index, prev/next, Keep all / Undo
 * all"; Wave 2.5 Step 10). Knows nothing about Tiptap or ProseMirror — a
 * Document body drives it from `pendingChanges`/`refusalNotice` (this
 * session), Canvas and Slides will drive the SAME component from their own
 * state later. Positioning ("bottom of the text column" / "bottom of the
 * board / the slide", §8) is the CALLER's job: this component lays out its
 * own content but does not place itself on the page.
 *
 * rd/review-2-5.md:217-222: a plain, non-live, NAMED `role="region"` — it
 * used to be `role="status"`, on the theory that the region's own text
 * (already populated the moment it mounts, since the caller only renders
 * this component once `pendingCount > 0`) would double as its own polite
 * landing announcement (§4.4: "Alfy changed 1 part and left 1 alone. Review
 * it below the text."). Two real problems with that: most screen readers do
 * not announce a region that already carries text at the moment of
 * insertion (only a text CHANGE on an already-mounted live region reliably
 * is), and because the stepper's own buttons live INSIDE that same live
 * region, moving `currentIndex` re-announced the WHOLE bar — buttons and
 * all — on every Prev/Next click. `DocumentBody.svelte`'s own shared,
 * always-mounted announcer now owns every one of this surface's
 * announcements (the landing summary included); this component's own region
 * is a landmark by name only.
 *
 * G2-B (G1-A's laptop screenshots): beside the comment column the Hungarian
 * bar wrapped to two rows and floated a strip above the text's bottom edge
 * with text showing under it. Now it stays one row at every width a desktop
 * text column can have (480px and up): the message gives way first (it wraps
 * onto a second line, its basis is small), then the bar compacts in two
 * container-query steps on its OWN width (never the window's — the column
 * beside it decides): 40rem drops the buttons' icons; 34rem drops the
 * position number, and the whole stepper while there is nothing to step
 * through. `docked` is for a caller that pins the bar flush to the bottom of
 * a text column: flat, full width, a rule on top instead of a floating card —
 * on a phone too (G3), where it stacks its rows but stays flush.
 */
import { Check, ChevronDown, ChevronUp, Sparkles, Undo2 } from "@lucide/svelte";
import { t } from "$lib/i18n";

let {
	pendingCount,
	refusedCount = 0,
	currentIndex,
	onPrev,
	onNext,
	onKeepAll,
	onDone,
	landingSummary,
	refusalLine,
	typingLine,
	onAskAgain,
	onUndoAll,
	onSeeRefused,
	docked = false,
	summary = undefined,
	regionLabel = undefined,
}: {
	/** Always > 0 while this component is mounted — the caller renders nothing otherwise (redesign §4.3: "no bar" once nothing is pending). */
	pendingCount: number;
	refusedCount?: number;
	/** 0-based; shown as `currentIndex + 1`. */
	currentIndex: number;
	onPrev: () => void;
	onNext: () => void;
	onKeepAll?: () => void;
	onDone?: () => void;
	landingSummary?: string | undefined;
	refusalLine?: string | undefined;
	typingLine?: string | undefined;
	onAskAgain?: (() => void) | undefined;
	onUndoAll: () => void;
	/** Omitted when nothing was refused — there is nothing to jump to. */
	onSeeRefused?: () => void;
	/** Flat and flush: the caller pins the bar to the bottom edge of a text column, so it has no floating card's radius, sides or shadow (redesign §4.2: "at the bottom of the text column"). On a phone as well. */
	docked?: boolean;
	/** What the bar says about what changed, already localised. The Document's ("Alfy changed 3 parts.") when absent; a board says "blocks", and what it removed. */
	summary?: string | undefined;
	/** The landmark's name, already localised. The Document's when absent. */
	regionLabel?: string | undefined;
} = $props();
</script>

<div class="review-bar-host">
	<div
		class="review-bar changes-bar"
		class:is-document={Boolean(onDone)}
		class:is-docked={docked}
		class:is-single={pendingCount < 2}
		class:has-refused={refusedCount > 0}
		class:has-notices={Boolean(refusalLine || typingLine)}
		role="region"
		aria-label={regionLabel ?? $t(onDone ? (pendingCount === 1 ? 'artifacts.document.changes.titleOne' : 'artifacts.document.changes.title') : 'artifacts.document.review.regionLabel', { count: pendingCount })}
	>
		{#if pendingCount > 0}
		<div class="review-bar-msg">
			<span class="review-bar-spark" aria-hidden="true">
				<Sparkles size={14} strokeWidth={2} />
			</span>
			<span class="review-bar-text">
				{#if onDone}
					<span class="changes-title-wide">{$t(pendingCount === 1 ? 'artifacts.document.changes.titleOne' : 'artifacts.document.changes.title', { count: pendingCount })}</span>
					<span class="changes-title-short">{$t(pendingCount === 1 ? 'artifacts.document.changes.titleShortOne' : 'artifacts.document.changes.titleShort', { count: pendingCount })}</span>
					{#if landingSummary}<span class="changes-summary" title={landingSummary}>{landingSummary}</span>{/if}
				{:else}
					{summary ?? $t('artifacts.document.review.summary', { count: pendingCount })}
				{/if}
				{#if refusedCount > 0 && !onDone}
					<button
						type="button"
						class="review-bar-left-link"
						onclick={onSeeRefused}
					>
						{$t('artifacts.document.refused.reviewBarLeft', { count: refusedCount })}
					</button>
				{/if}
			</span>

		</div>
		{/if}
		{#if pendingCount > 0}
		<div class="review-bar-nav">
			<button
				type="button"
				class="btn-icon"
				aria-label={$t('artifacts.document.review.prev')}
				disabled={pendingCount < 2}
				onclick={onPrev}
			>
				<ChevronUp size={16} strokeWidth={2} aria-hidden="true" />
			</button>
			<span class="review-bar-pos">{currentIndex + 1} / {pendingCount}</span>
			<button
				type="button"
				class="btn-icon"
				aria-label={$t('artifacts.document.review.next')}
				disabled={pendingCount < 2}
				onclick={onNext}
			>
				<ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
			</button>
		</div>
		{/if}
		<div class="review-bar-actions">
			{#if pendingCount > 0}
			<button
				type="button"
				class="btn-secondary btn-sm"
				aria-label={$t(onDone ? 'artifacts.document.changes.undoAll' : 'artifacts.document.review.undoAll')}
				onclick={onUndoAll}
			>
				<Undo2 size={13} strokeWidth={2} aria-hidden="true" />
				<span class="review-bar-label-full" aria-hidden="true">{$t(onDone ? 'artifacts.document.changes.undoAll' : 'artifacts.document.review.undoAll')}</span>
				<span class="review-bar-label-short" aria-hidden="true">{$t(onDone ? 'artifacts.document.changes.undoAll' : 'artifacts.document.review.undoShort')}</span>
			</button>
			{/if}
			{#if onDone}
				<button type="button" class="btn-primary btn-sm changes-done" onclick={onDone}>
					{$t('artifacts.document.changes.done')}
				</button>
			{:else}
			<button
				type="button"
				class="btn-primary btn-sm"
				aria-label={$t('artifacts.document.review.keepAll')}
				onclick={onKeepAll}
			>
				<Check size={13} strokeWidth={2} aria-hidden="true" />
				<span class="review-bar-label-full" aria-hidden="true">{$t('artifacts.document.review.keepAll')}</span>
				<span class="review-bar-label-short" aria-hidden="true">{$t('artifacts.document.review.keepShort')}</span>
			</button>
			{/if}
		</div>
		{#if refusalLine || typingLine}
			<div class="changes-notices">
				{#if refusalLine}<span data-testid="document-landing-refusal">{refusalLine}</span>{/if}
				{#if typingLine}<span>{typingLine}</span>{/if}
				{#if onSeeRefused}<button type="button" class="btn-ghost btn-sm" onclick={onSeeRefused}>{$t('artifacts.document.changes.show')}</button>{/if}
				{#if onAskAgain}<button type="button" class="btn-ghost btn-sm" onclick={onAskAgain}>{$t('artifacts.document.comment.askAgain')}</button>{/if}
			</div>
		{/if}

	</div>
</div>

<style>
	/* The bar's own width (the text column beside the comment column, not the
	   window's) is what the compaction steps below query. */
	.review-bar-host {
		container: review-bar / inline-size;
	}

	/* Mirrors the mockup's `.review` exactly, minus positioning (the
	   caller's own `position: sticky` wrapper places this on the page —
	   this component only knows its own internal layout). */
	.review-bar {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		flex-wrap: wrap;
		min-height: 3rem;
		padding: 0.4375rem 0.5rem 0.4375rem 0.875rem;
		border-radius: 0.75rem;
		background-color: var(--surface-overlay);
		border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border-default));
		box-shadow: var(--shadow-lg);
	}

	/* Flush with the bottom of a text column: nothing of the text shows under
	   or beside it, so no radius and no sides, just the rule on top. */
	.review-bar.is-docked {
		border-radius: 0;
		border-width: 1px 0 0;
		box-shadow: none;
		/* On a phone the bar sits at the very bottom of the screen: keep its
		   buttons clear of the home indicator (0 wherever there is none). */
		padding-bottom: calc(0.4375rem + env(safe-area-inset-bottom, 0px));
	}

	.review-bar.is-document.is-docked {
		border: 1px solid var(--border-default);
		border-radius: 14px;
		box-shadow: var(--shadow-md);
		padding-bottom: 0.4375rem;
	}

	/* The message is the part that gives way: a small basis instead of the
	   mockup's 260px, so the controls never wrap under it. */
	.review-bar-msg {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
		flex: 1 1 5rem;
		font-size: var(--text-sm);
	}

	.review-bar-spark {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		width: 1.625rem;
		height: 1.625rem;
		border-radius: var(--radius-full, 999px);
		background-color: var(--accent-tint);
		color: var(--accent-text);
	}

	/* The short words are for a phone's one row (below); everywhere else the full ones. */
	.review-bar-label-short {
		display: none;
	}

	.review-bar-left-link {
		border: none;
		background: none;
		padding: 0;
		margin-left: 0.25rem;
		color: var(--accent-text);
		font-family: var(--font-sans);
		font-size: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	.review-bar-left-link:focus-visible {
		outline: 2px solid var(--focus-ring, var(--border-focus));
		outline-offset: 1px;
	}

	.review-bar-nav {
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		gap: 0.125rem;
		font-size: var(--text-xs);
		color: var(--text-muted);
	}

	/* The mockup's `.review-nav .btn-icon`: 28px, not the app's 40px ghost
	   button (the global phone rule still lifts it to 44px, `!important`). */
	.review-bar-nav :global(button.btn-icon) {
		width: 1.75rem;
		height: 1.75rem;
		min-width: 0;
		min-height: 0;
		padding: 0;
	}

	.review-bar-pos {
		min-width: 2.75rem;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}

	.review-bar-actions {
		display: inline-flex;
		flex: 0 0 auto;
		gap: 0.375rem;
		margin-left: auto;
	}

	/* The mockup's `.btn-sm` puts 5px between a button's icon and its label;
	   the app's own `.btn-sm` puts none (same fix as the refusal card's). */
	.review-bar-actions :global(button) {
		gap: 0.3125rem;
	}

	/* Beside the comment column the bar is 480-650px wide, and the Hungarian
	   labels alone ("Mindet visszavonom", "Mindet megtartom") take 275px. Two
	   steps, each on the bar's own width; a phone (below) has its own layout. */
	@media (min-width: 481px) {
		@container review-bar (max-width: 40rem) {
			.review-bar {
				gap: 0.5rem;
				padding-left: 0.75rem;
			}

			/* The labels say what the buttons do; the icons are decoration. */
			.review-bar-actions :global(svg) {
				display: none;
			}
		}

		@container review-bar (max-width: 34rem) {
			.review-bar-pos {
				display: none;
			}

			/* One change: there is nothing to step through, and the stepper's
			   arrows were disabled anyway. */
			.review-bar.is-single .review-bar-nav {
				display: none;
			}
		}
	}

	/* Redesign §4.4: 44px Keep all / Undo all on phones. Review 2.5 Critical
	   finding (rd/review-2-5.md:45-56): under `flex-direction: column`, a
	   flex-basis meant for the DESKTOP row layout (`.review-bar-msg`'s own
	   `flex: 1 1 5rem` above) becomes a 260px HEIGHT basis instead of a
	   width one — the message row alone ballooned to ~390px, covering half
	   the document.

	   F13 (ruling 77): the stacked layout was three rows, ~150px, and with the
	   header and toolbar about 45% of a phone was chrome. It is one row now, of
	   44px targets: the spark, then (with more than one change) the count the
	   stepper says and the stepper, then the two buttons with their short
	   words ("Keep", "Undo"; their accessible names stay "Keep all" and "Undo
	   all"). With one change there is nothing to step through, so the stepper
	   goes and the sentence takes its place; with several, the sentence gives
	   way to the count and stays for a screen reader. A refused part (the link
	   to it) is the only reason for a second line, and says so on its own. */
	@media (max-width: 480px) {
		.review-bar {
			flex-wrap: nowrap;
			gap: 0.25rem;
			min-height: 0;
			padding: 0.25rem 0.5rem 0.25rem 0.75rem;
		}

		.review-bar.is-docked {
			padding-bottom: calc(0.25rem + env(safe-area-inset-bottom, 0px));
		}

		.review-bar.has-refused,
		.review-bar.has-notices {
			flex-wrap: wrap;
		}

		.review-bar.has-refused:not(.is-document) .review-bar-msg {
			flex: 1 1 100%;
		}

		.review-bar-msg {
			flex: 1 1 0;
			gap: 0.375rem;
			font-size: var(--text-xs);
			line-height: 1.25;
		}

		/* More than one change: the count says it, the sentence stays for a screen reader. */
		.review-bar:not(.is-document):not(.is-single):not(.has-refused) .review-bar-text {
			position: absolute;
			width: 1px;
			height: 1px;
			margin: -1px;
			padding: 0;
			overflow: hidden;
			clip: rect(0, 0, 0, 0);
			white-space: nowrap;
			border: 0;
		}

		.review-bar:not(.is-document):not(.is-single):not(.has-refused) .review-bar-msg {
			flex: 0 0 auto;
		}

		/* One change: nothing to step through (the arrows were disabled anyway). */
		.review-bar.is-single .review-bar-nav {
			display: none;
		}

		.review-bar-pos {
			min-width: 0;
			padding-inline: 0.25rem;
			white-space: nowrap;
		}

		.review-bar-actions {
			margin-left: auto;
			gap: 0.25rem;
		}

		.review-bar-actions :global(button) {
			flex: 0 0 auto;
			min-height: 2.75rem;
			padding-inline: 0.625rem;
			white-space: nowrap;
		}

		.review-bar-actions :global(svg),
		.review-bar-label-full {
			display: none;
		}

		.review-bar-label-short {
			display: inline;
		}

		/* Review 2.5 (rd/review-2-5.md:45-56, "4b's open item #4"): the global
		   `@media (max-width: 767px) .btn-icon` rule in app.css already
		   targets 44px, but this bar's own prev/next need to hit that target
		   deterministically without depending on a cross-file cascade —
		   `min-width`/`min-height` here are the local, self-contained source
		   of truth for this specific control. */
		.review-bar-nav :global(button.btn-icon) {
			min-height: 44px;
			min-width: 44px;
		}
	}
	.changes-notices {
		display: flex;
		flex: 1 1 100%;
		gap: 6px;
		align-items: center;
		flex-wrap: wrap;
		font-size: var(--text-xs);
	}

	.is-document .review-bar-text,
	.changes-summary {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.changes-summary {
		display: block;
		color: var(--text-muted);
		white-space: nowrap;
	}

	.changes-title-short { display: none; white-space: nowrap; }

	@media (max-width: 767.98px) {
		.is-document .review-bar-msg { flex: 1 1 0; }
		.is-document:not(.is-single) .review-bar-nav { display: flex; }
		.is-document .review-bar-actions { width: auto; }
		.is-document .review-bar-pos,
		.is-document .review-bar-spark,
		.changes-title-wide,
		.changes-summary { display: none; }
		.changes-title-short { display: inline; }
		.is-document .review-bar-actions button,
		.is-document .review-bar-nav button { min-height: 44px; }
	}

</style>
