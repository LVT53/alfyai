<script lang="ts">
let {
	segments,
	small = false,
	label,
}: {
	segments: readonly { value: number; color: string }[];
	small?: boolean;
	label?: string;
} = $props();

const visible = $derived(
	segments.filter(({ value }) => Number.isFinite(value) && value > 0),
);
const total = $derived(
	visible.reduce((sum, segment) => sum + segment.value, 0),
);
</script>

<div class="meter" class:meter--sm={small} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"}>
	{#each visible as segment (segment)}
		<span class="meter-seg" style:--tone={segment.color} style:flex-grow={segment.value / total}></span>
	{/each}
</div>
