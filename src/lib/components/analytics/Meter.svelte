<script lang="ts">
let {
	segments,
	capacity,
	small = false,
	label,
}: {
	segments: readonly { value: number; color: string }[];
	capacity?: number;
	small?: boolean;
	label?: string;
} = $props();

const visible = $derived(
	segments.filter(({ value }) => Number.isFinite(value) && value > 0),
);
const total = $derived(
	visible.reduce((sum, segment) => sum + segment.value, 0),
);
const free = $derived(Math.max(0, (capacity ?? total) - total));
</script>

<div class="meter" class:meter--sm={small} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"}>
	{#each visible as segment (segment)}
		<span class="meter-seg" style:--tone={segment.color} style:flex-grow={segment.value / (total + free)}></span>
	{/each}
	{#if free > 0}<span class="meter-seg" style:flex-grow={free / (total + free)}></span>{/if}
</div>
