<script lang="ts">
let {
	items,
	inline = false,
}: {
	items: readonly { label: string; value: string; color: string }[];
	inline?: boolean;
} = $props();
</script>

<ul class="legend" class:legend--inline={inline}>
	{#each items as item (item)}
		<li><span class="swatch" style:--tone={item.color} aria-hidden="true"></span><span class="legend-name">{item.label}</span><b>{item.value}</b></li>
	{/each}
</ul>
