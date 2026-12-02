<script lang="ts">
let {
	value,
	label,
	variant = "plain",
	text = false,
	note,
	comparison,
}: {
	value: string;
	label: string;
	variant?: "plain" | "tile" | "headline";
	text?: boolean;
	note?: string;
	comparison?: string;
} = $props();
</script>

<div class="stat" class:stat--tile={variant === "tile"} class:stat--headline={variant === "headline"}>
	<span class="stat-num" class:is-text={text}>{value}</span>
	<span class="stat-label">{label}</span>
	{#if note}<span class="stat-note">{note}</span>{/if}
	{#if comparison}<span class="stat-compare">{comparison}</span>{/if}
</div>
