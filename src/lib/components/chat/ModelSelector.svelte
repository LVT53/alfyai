<script lang="ts">
import { ChevronDown, Cpu } from "@lucide/svelte";
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import { t } from "$lib/i18n";

let {
	name,
	iconUrl,
	disabled,
	open,
	onOpen,
}: {
	name: string | null;
	iconUrl: string | null;
	disabled: boolean;
	open: boolean;
	onOpen: () => void;
} = $props();
</script>

<button
	type="button"
	class="chip model-chip"
	data-testid="model-chip"
	aria-haspopup="dialog"
	aria-expanded={open}
	aria-label={name ? $t("modelSelector.currentModel", { model: name }) : $t("modelSelector.guideTitle")}
	title={name ?? undefined}
	{disabled}
	onclick={onOpen}
>
	{#if name}
		<ModelIcon {iconUrl} displayName={name} size={18} />
	{:else}
		<Cpu size={16} strokeWidth={2} aria-hidden="true" />
	{/if}
	<span class="chip-label">{name ?? $t("modelSelector.selectModel")}</span>
	<ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
</button>

<style>
	.model-chip {
		min-width: 0;
		max-width: 12rem;
	}

	.model-chip :global(svg) {
		flex: none;
	}
</style>
