<script lang="ts">
// The ONE chip row (chips redesign, owner-approved boards 2026-09-15).
//
// Before this, the composer grew a list per feature: one for attachments,
// one for linked Library documents, one for the pending skill, one for the
// web switch, one for Atlas — five stacked <ul>s, 355px of chrome before a
// word was typed. They are now a single wrapping row with a 6px gap, sitting
// between the textarea and the action row, in a stable reading order:
// behaviour chips (skill, web, Atlas) lead, material (files, images, quotes,
// linked documents) follows, so removing one chip does not move another.
//
// On a phone the row stops wrapping and scrolls sideways, one line high,
// under a fade in the composer's own fill. A `+N` counter pins to the right
// edge outside the fade; tapping it wraps the row open to full height so
// nothing is permanently hidden, and tapping it again collapses it. The
// behaviour chips being FIRST is what makes that safe: the expensive,
// turn-changing ones are the chips you can always see without scrolling.
import { type Snippet, setContext } from "svelte";
import {
	COMPOSER_CHIP_ROW_CONTEXT,
	type ComposerChipRowContext,
} from "./composer-chip-kinds";

let {
	children,
	counter,
	twoRowsOnPhone = false,
	label,
	testId = "composer-chip-row",
	focusFallback,
}: {
	children: Snippet;
	/** Right-aligned slot — today the over-length counter. */
	counter?: Snippet | undefined;
	/** True at phone width: wrap into two rows and scroll sideways. */
	twoRowsOnPhone?: boolean;
	label: string;
	testId?: string;
	/**
	 * Where focus goes when a chip is removed from the keyboard and no
	 * neighbouring chip is left to take it — the composer hands over its
	 * textarea. Without it focus would fall to <body>, and a keyboard user
	 * who just pressed Delete would have to tab back in from the top.
	 */
	focusFallback?: (() => void) | undefined;
} = $props();

setContext<ComposerChipRowContext>(COMPOSER_CHIP_ROW_CONTEXT, {
	focusFallback: () => focusFallback?.(),
});
</script>

<div class="composer-chip-rail" data-testid={testId}>
	<ul class="composer-chip-row" class:composer-chip-row--scroll={twoRowsOnPhone} aria-label={label}>
		{@render children()}
	</ul>
	{#if counter}
		<span class="composer-chip-rail__counter">{@render counter()}</span>
	{/if}
</div>

<style lang="postcss">
	.composer-chip-rail {
		position: relative;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.composer-chip-row {
		display: flex;
		flex: 1 1 auto;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		min-width: 0;
		margin: 0;
		padding: 2px 6px 8px;
		list-style: none;
	}


	/* Each column holds up to two chips. Keep the 44px touch targets inside
	   the clipping viewport, including the halo around each remove button. */
	.composer-chip-row--scroll {
		display: grid;
		grid-template-rows: repeat(2, minmax(38px, auto));
		grid-auto-columns: max-content;
		grid-auto-flow: column;
		justify-content: start;
		align-items: center;
		padding: 6px;
		overflow-x: auto;
		overflow-y: hidden;
		scrollbar-width: thin;
		-webkit-overflow-scrolling: touch;
	}

	.composer-chip-row--scroll:has(> :global(:only-child)) {
		grid-template-rows: minmax(38px, auto);
	}

	.composer-chip-row--scroll:empty {
		display: none;
	}

	.composer-chip-row--scroll > :global(*) {
		max-width: min(280px, calc(100vw - 42px));
	}

	/* The over-length counter, moved off the page margin (where it sat
	   outside the composer's border, next to nothing) into the chip row —
	   the one place the eye is already looking before it presses send. */
	.composer-chip-rail__counter {
		flex: 0 0 auto;
		margin-left: auto;
		padding-right: 4px;
		padding-bottom: 6px;
		white-space: nowrap;
	}
</style>
