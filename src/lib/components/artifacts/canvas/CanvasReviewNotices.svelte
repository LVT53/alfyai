<script lang="ts">
/**
 * What is said above a board about Alfy's change (Feature 2 · Artifacts, Slice 3,
 * T6): "Alfy is arranging the board…" while the call runs, the shared `RefusalNotice` for
 * what Alfy skipped (never a canvas copy), and the same card when Undo could not
 * be done, pointing to the versions. The editor renders it in its own stack of
 * notices, top-centre over the board, and it also holds the one polite live
 * region for everything the change does (landed, kept, undone), so a screen
 * reader hears it once.
 */
import { t } from "$lib/i18n";
import RefusalNotice from "../RefusalNotice.svelte";
import type { CanvasReviewController } from "./_lib/review-controller.svelte";

let { controller }: { controller: CanvasReviewController } = $props();
</script>

{#if controller.arranging}
	<div class="work-strip" role="status" data-testid="canvas-arranging" title={controller.arranging.label || undefined}>
		<span class="dots" aria-hidden="true"><span></span><span></span><span></span></span>
		<span class="work-strip-text">{$t('artifacts.canvas.arranging')}</span>
	</div>
{/if}

{#if controller.refusal}
	<div class="card">
		<RefusalNotice
			message={controller.refusal.message}
			items={controller.refusal.items}
			seeChangeLabel={controller.canSeeChange
				? $t('artifacts.document.refused.seeChange')
				: undefined}
			onSeeChange={controller.canSeeChange ? () => controller.seeChange() : undefined}
			dismissLabel={$t('artifacts.document.refused.dismiss')}
			onDismiss={() => controller.dismissRefusal()}
		/>
	</div>
{/if}

{#if controller.undoRefused}
	<div class="card">
		<RefusalNotice
			message={$t(
				controller.undoRefused === 'user_edited'
					? 'artifacts.canvas.review.undoRefused'
					: 'artifacts.canvas.review.undoFailed',
			)}
			actionLabel={$t('artifacts.canvas.review.openHistory')}
			onAction={() => controller.openHistory()}
			dismissLabel={$t('artifacts.document.refused.dismiss')}
			onDismiss={() => controller.dismissUndoRefused()}
		/>
	</div>
{/if}

<span
	class="sr-only"
	role="status"
	aria-live="polite"
	data-testid="canvas-review-live"
>{controller.announcement}</span>

<style>
	.card {
		width: min(22rem, 100%);
		pointer-events: auto;
		background-color: var(--surface-page);
		box-shadow: var(--shadow-md);
		border-radius: var(--radius-lg);
	}
</style>
