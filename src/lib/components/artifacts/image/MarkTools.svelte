<script lang="ts">
// The Mark button and, once a box is drawn on a phone, the way back to the chat:
// there the panel covers the composer, so the marks chip lands out of sight and
// a drawn box looked like nothing happened. One control for an Image and an
// uploaded photo.
import SquareDashed from "@lucide/svelte/icons/square-dashed";
import { t } from "$lib/i18n";

let {
	marking,
	compact = false,
	disabled = false,
	canContinue = false,
	onToggle,
	onContinue,
}: {
	marking: boolean;
	compact?: boolean;
	disabled?: boolean;
	/** Boxes are drawn and the composer is out of sight. */
	canContinue?: boolean;
	onToggle: () => void;
	onContinue?: (() => void) | undefined;
} = $props();
</script>

{#if canContinue && onContinue}
	<button type="button" class="btn-primary btn-touch" class:btn-sm={compact} data-testid="mark-continue" onclick={onContinue}>
		{$t('artifacts.image.panel.markContinue')}
	</button>
{/if}
<button
	type="button"
	class="btn-secondary btn-sm btn-touch"
	aria-pressed={marking}
	aria-label={$t('artifacts.image.panel.mark')}
	title={$t('artifacts.image.panel.mark')}
	{disabled}
	data-testid="image-body-mark"
	onclick={onToggle}
>
	<SquareDashed size={compact ? 14 : 16} strokeWidth={2} aria-hidden="true" />
	<span class="image-body-mark-label">{$t('artifacts.image.panel.mark')}</span>
</button>

<style>
	@media (hover: none) and (pointer: coarse) {
		.image-body-mark-label {
			display: none;
		}
	}
</style>
