<script lang="ts">
import Menu from "$lib/components/ui/Menu.svelte";
import { t } from "$lib/i18n";
import {
	blockVisibleText,
	parseDocument,
} from "$lib/shared/artifact-document/blocks";

import { diffWords } from "../history/document-diff";

let {
	anchor,
	summary,
	previous,
	current,
	previousText,
	beforeLabel,
	details = [],
	unavailable,
	onUndo,
	onClose,
}: {
	anchor: HTMLElement;
	summary?: string | undefined;
	previous?: string;
	current?: string;
	previousText?: string;
	beforeLabel?: string;
	details?: string[];
	unavailable?: string;
	onUndo: () => void;
	onClose: () => void;
} = $props();

function visibleText(markdown: string) {
	return parseDocument(markdown, { mint: false })
		.blocks.map(blockVisibleText)
		.join("\n");
}

let shownPrevious = $derived.by(() => {
	if (previousText !== undefined) return previousText;
	if (previous === undefined) return undefined;
	return diffWords(visibleText(previous), visibleText(current ?? ""))
		.filter((part) => part.type === "del")
		.map((part) => part.text.trim())
		.filter(Boolean)
		.join(" … ");
});
</script>

<Menu open trigger={anchor} variant="popover" class="popover--md"
	label={$t('artifacts.document.changes.undoThis')} {onClose}>
	<div class="change-pop">
		{#if summary}<p>{summary}</p>{/if}
		{#each details as detail}<p>{detail}</p>{/each}
		{#if shownPrevious}<p>{beforeLabel ?? $t('artifacts.document.changes.before')} <s>“{shownPrevious}”</s></p>{/if}
		{#if unavailable}<p role="status">{unavailable}</p>
		{:else}<button class="btn-primary" type="button" onclick={onUndo}>{$t('artifacts.document.changes.undoThis')}</button>{/if}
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
