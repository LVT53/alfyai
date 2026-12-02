<script module lang="ts">
import type { EllipsisVertical } from "@lucide/svelte";

export type CampaignMenuItem = {
	id: string;
	label: string;
	icon?: typeof EllipsisVertical;
	danger?: boolean;
	disabled?: boolean;
	/** Draws the attention dot — used for unmet checklist rules. */
	attention?: boolean;
	separatorBefore?: boolean;
	onSelect: () => void;
};
</script>

<script lang="ts">
import { EllipsisVertical as EllipsisIcon } from "@lucide/svelte";
import Menu from "$lib/components/ui/Menu.svelte";

let {
	label,
	items,
	triggerLabel,
	attention = false,
	disabled = false,
	align = "right",
	testId = undefined,
}: {
	/** Small caps heading inside the menu, e.g. "Slide". */
	label: string;
	items: CampaignMenuItem[];
	/** Accessible name of the ⋯ trigger. */
	triggerLabel: string;
	attention?: boolean;
	disabled?: boolean;
	align?: "left" | "right";
	testId?: string | undefined;
} = $props();

let open = $state(false);
let trigger = $state<HTMLButtonElement>();

function select(item: CampaignMenuItem) {
	open = false;
	item.onSelect();
}
</script>

<button
	type="button"
	class="btn-icon-bare relative"
	bind:this={trigger}
	aria-haspopup="menu"
	aria-expanded={open}
	aria-label={triggerLabel}
	title={triggerLabel}
	{disabled}
	data-testid={testId}
	onclick={() => (open = !open)}
>
	<EllipsisIcon size={18} aria-hidden="true" />
	{#if attention}
		<span class="absolute top-1 right-1 size-1.5 rounded-full bg-accent" aria-hidden="true"></span>
	{/if}
</button>

<Menu {open} {trigger} {label} align={align === 'left' ? 'start' : 'end'} onClose={() => (open = false)}>
	<p class="px-2 py-1 text-xs text-text-muted" aria-hidden="true">{label}</p>
			{#each items as item (item.id)}
				{#if item.separatorBefore}
					<hr class="my-1 border-border-default" />
				{/if}
				{@const Icon = item.icon}
				<button
					type="button"
					role="menuitem"
					class="menu-item"
					class:menu-item--danger={item.danger}
					disabled={item.disabled}
					onclick={() => select(item)}
				>
					{#if Icon}
						<Icon size={14} strokeWidth={2} aria-hidden="true" />
					{/if}
					<span class="min-w-0 flex-1 wrap-anywhere">{item.label}</span>
					{#if item.attention}
						<span class="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true"></span>
					{/if}
				</button>
			{/each}
</Menu>
