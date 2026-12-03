<script lang="ts">
import { cubicIn, cubicOut } from "svelte/easing";
import { t } from "$lib/i18n";
import { MOTION_DURATION, reducedMotionAware } from "$lib/utils/motion";
import ReviewBar from "../ReviewBar.svelte";
import type { CanvasReviewController } from "./_lib/review-controller.svelte";

let {
	controller,
	keptCount = 0,
	onAskAgain,
	onDone,
}: {
	controller: CanvasReviewController;
	keptCount?: number;
	onAskAgain?: (id: string) => void;
	onDone?: () => void;
} = $props();

/**
 * Redesign §7.2 #12 (the bar rises and fades in, sinks and fades out), and the room
 * it takes (F18): the bar is a row under the board, so the board is shorter by its
 * height while it is there, and what is pinned to the board's bottom edge (its
 * toolbar, the overview, the zoom control) stands higher by the same. A bar that was
 * only drawn in and out left that room to appear and vanish in one frame, and the
 * controls went 48 px in a cut. The height grows from nothing and goes back to it, over
 * the bar's own time, so the board gives up its room and takes it back in step, a few
 * pixels a frame. Under reduced motion both are instant.
 */
function room(
	node: Element,
	{ duration, easing }: { duration: number; easing: (t: number) => number },
) {
	const height = node.getBoundingClientRect().height;
	return {
		duration,
		easing,
		css: (t: number) =>
			`overflow: hidden; height: ${t * height}px; opacity: ${t};`,
	};
}
const barRoom = reducedMotionAware(room);

let shown = $derived(
	!controller.working &&
		Boolean(
			controller.change ||
				controller.refusal ||
				controller.undoResult ||
				keptCount,
		),
);
let refusalLine = $derived.by(() => {
	const items = controller.refusal?.items ?? [];
	if (!items.length) return undefined;
	if (controller.refusedShown)
		return items.map(({ label, reason }) => `${label}: ${reason}`).join(" · ");
	return $t(
		items.length === 1
			? "artifacts.canvas.changes.leftAloneOne"
			: "artifacts.canvas.changes.leftAlone",
		{ count: items.length, reason: items[0].reason },
	);
});
let typingLine = $derived(
	[
		keptCount
			? $t(
					keptCount === 1
						? "artifacts.canvas.changes.keptYoursOne"
						: "artifacts.canvas.changes.keptYours",
					{ count: keptCount },
				)
			: "",
		controller.undoResult,
		controller.undoRefused
			? controller.undoRefused === "user_edited"
				? $t("artifacts.canvas.changes.changedSince")
				: $t("artifacts.canvas.review.undoFailed")
			: "",
	]
		.filter(Boolean)
		.join(" · ") || undefined,
);
</script>

{#if shown}
	<div
		class="review-bar-slot"
		data-testid="canvas-review-bar"
		in:barRoom={{ duration: MOTION_DURATION.emphasis, easing: cubicOut }}
		out:barRoom={{ duration: MOTION_DURATION.standard, easing: cubicIn }}
	>
		<ReviewBar
			docked
			pendingCount={controller.count}
			currentIndex={controller.index}
			summary={controller.summaryText}
			summaryShort={$t(controller.count === 1 ? 'artifacts.canvas.changes.titleShortOne' : 'artifacts.canvas.changes.titleShort', { count: controller.count })}
			landingSummary={controller.change?.summary}
			{refusalLine}
			{typingLine}
			regionLabel={$t('artifacts.canvas.review.regionLabel')}
			onPrev={() => controller.step(-1)}
			onNext={() => controller.step(1)}
			onDone={() => { onDone?.(); void controller.done(); }}
			onUndoAll={() => void controller.undo()}
			onSeeRefused={controller.refusal ? () => controller.showRefused() : undefined}
			onAskAgain={controller.refusedShown && controller.refusalTarget && onAskAgain ? () => { const id = controller.refusalTarget; if (id) onAskAgain?.(id); } : undefined}
		/>
	</div>
{/if}

<style>
	/* Below the board, in the editor's column: the board and its toolbar are above it,
	   so it covers nothing (`docked`: flat, full width, a rule on top). */
	.review-bar-slot {
		flex: none;
		position: relative;
		z-index: 5;
	}
</style>
