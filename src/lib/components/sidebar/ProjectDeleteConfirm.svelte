<script lang="ts">
import { t } from "$lib/i18n";
import DialogShell from "../ui/DialogShell.svelte";

let {
	count,
	onConfirm,
	onCancel,
}: {
	count: number;
	onConfirm: (deleteChats: boolean) => void;
	onCancel: () => void;
} = $props();

let deleteChats = $state(false);
const args = $derived({ count });
</script>

{#snippet footer()}
	<button type="button" class="btn-secondary" onclick={onCancel}>{$t('common.cancel')}</button>
	<button type="button" class="btn-danger btn-solid" onclick={() => onConfirm(deleteChats && count > 0)}>{$t('common.delete')}</button>
{/snippet}

<DialogShell
	title={$t('projects.deleteTitle')}
	onClose={onCancel}
	phonePresentation="sheet"
	{footer}
	maxWidthClass="max-w-[420px]"
>
	{#if count > 0}
		<p class="text-sm text-text-muted">{$t(count === 1 ? 'projects.deleteMovesOne' : 'projects.deleteMoves', args)}</p>
		<label class="flex min-h-11 items-center gap-2 text-sm text-text-primary">
			<input type="checkbox" bind:checked={deleteChats} />
			{$t(count === 1 ? 'projects.deleteAlsoOne' : 'projects.deleteAlso', args)}
		</label>
	{/if}
</DialogShell>
