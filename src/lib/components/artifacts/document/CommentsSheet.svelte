<script lang="ts">
import type { ComponentProps } from "svelte";
import CommentsSurface from "../CommentsSurface.svelte";
import { t } from "$lib/i18n";
import MarginPanel from "./MarginPanel.svelte";

let {
	onClose,
	...notes
}: Omit<ComponentProps<typeof MarginPanel>, "layout" | "onClose"> & {
	onClose: () => void;
} = $props();

function handleGotoAnchor(blockId: string, from: number, to: number) {
	notes.onGotoAnchor?.(blockId, from, to);
	onClose();
}
</script>

<CommentsSurface
	presentation="sheet"
	showSheetTitle
	title={$t('artifacts.note.title')}
	description={$t('artifacts.note.sheetDescription')}
	{onClose}
>
	{#snippet children()}
		<MarginPanel {...notes} layout="grouped" onGotoAnchor={handleGotoAnchor} />
	{/snippet}
	{#snippet footer()}
		<button type="button" class="btn-secondary notes-close" onclick={onClose}>{$t('common.close')}</button>
	{/snippet}
</CommentsSurface>

<style>
	.notes-close { width: 100%; }
</style>
