<script lang="ts">
import Menu from "$lib/components/ui/Menu.svelte";
import { t } from "$lib/i18n";
import { blockVisibleText, parseDocument } from "$lib/shared/artifact-document/blocks";

let { anchor, summary, previous, onUndo, onClose }: {
	anchor: HTMLElement;
	summary?: string | undefined;
	previous: string;
	onUndo: () => void;
	onClose: () => void;
} = $props();

let previousText = $derived(parseDocument(previous, { mint: false }).blocks.map(blockVisibleText).join("\n"));
</script>

<Menu open trigger={anchor} variant="popover" phonePresentation="anchored" class="popover--md"
	label={$t('artifacts.document.changes.undoThis')} {onClose}>
	<div class="change-pop">
		{#if summary}<p>{summary}</p>{/if}
		<p>{$t('artifacts.document.changes.before')} <s>“{previousText}”</s></p>
		<button class="btn-secondary" type="button" onclick={onUndo}>{$t('artifacts.document.changes.undoThis')}</button>
	</div>
</Menu>

<style>
	.change-pop {
		display: grid;
		gap: var(--space-sm);
		padding: var(--space-sm);
		overflow-wrap: anywhere;
	}

	.change-pop s {
		color: var(--text-muted);
		white-space: pre-line;
	}

	.change-pop button {
		justify-self: start;
		min-height: 44px;
	}
</style>
