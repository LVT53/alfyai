<script lang="ts">
import { Brain, FileText } from "@lucide/svelte";
import { t } from "$lib/i18n";
import DrawnSpot from "./DrawnSpot.svelte";

let {
	active,
	lit,
	spot,
}: {
	active: "documents" | "memory";
	lit: string | null;
	spot: "library" | "memory";
} = $props();

const items = [
	{
		id: "documents",
		word: "knowledge.documents",
		Icon: FileText,
		spot: "library",
		count: 48,
	},
	{
		id: "memory",
		word: "memory.title",
		Icon: Brain,
		spot: "memory",
		count: 31,
	},
] as const;
</script>

<div class="drawn-index">
	{#each items as item (item.id)}
		{#snippet row()}
			<span class="item" class:active={item.id === active}>
				<item.Icon size={18} strokeWidth={1.9} aria-hidden="true" />
				<span class="label">{$t(item.word)}</span>
				<span class="count">{item.count}</span>
			</span>
		{/snippet}
		{#if item.spot === spot}
			<DrawnSpot {spot} {lit} radius={4}>{@render row()}</DrawnSpot>
		{:else}
			{@render row()}
		{/if}
	{/each}
</div>

<style>
	.drawn-index {
		display: flex;
		flex: 0 1 auto;
		flex-direction: column;
		gap: calc(var(--u) * 1);
		min-width: 0;
	}

	.item {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 3);
		height: calc(var(--u) * 15);
		padding-inline: calc(var(--u) * 4);
		border-radius: calc(var(--u) * 4);
		color: var(--text-secondary);
		font-size: calc(var(--u) * 7.5);
	}

	.item.active {
		background: color-mix(in srgb, var(--text-primary) 7%, transparent);
		color: var(--text-primary);
	}

	.item :global(svg) {
		flex: none;
		width: calc(var(--u) * 8);
		height: calc(var(--u) * 8);
		color: var(--icon-muted);
	}

	.count {
		margin-inline-start: auto;
		font-size: calc(var(--u) * 6.5);
		color: var(--text-muted);
	}

	.label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
