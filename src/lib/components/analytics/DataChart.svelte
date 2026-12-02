<script lang="ts">
import type { Snippet } from "svelte";

let {
	title,
	description,
	points,
	formatValue,
	formatTick = formatValue,
	note,
	emptyLabel,
	controls,
}: {
	title: string;
	description: string;
	points: readonly { label: string; value: number; current?: boolean }[];
	formatValue: (value: number) => string;
	formatTick?: (value: number) => string;
	note?: string;
	emptyLabel: string;
	controls?: Snippet;
} = $props();

const id = $props.id();
let measuredWidth = $state(0);
let plot = $state<HTMLDivElement>();

$effect(() => {
	if (!plot || typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(([entry]) => {
		measuredWidth = entry.contentRect.width;
	});
	observer.observe(plot);
	return () => observer.disconnect();
});
const width = $derived(measuredWidth || 600);
let cursor = $state<number | null>(null);
let focused = $state(false);
const peak = $derived(
	points.reduce((max, point) => Math.max(max, point.value), 0),
);
const ticks = [1, 0.75, 0.5, 0.25, 0];
const height = 180;
const plotTop = 22;
const baseline = 150;
const left = 44;
const right = 18;
const inner = $derived(Math.max(1, width - left - right));
const step = $derived(inner / Math.max(1, points.length));
const barWidth = $derived(Math.min(52, step * 0.69));
const labelEvery = $derived(Math.max(1, Math.ceil(64 / step)));
const active = $derived(cursor === null ? undefined : points[cursor]);

function x(index: number) {
	return left + step * (index + 0.5);
}

function navigate(event: KeyboardEvent) {
	let next: number;
	switch (event.key) {
		case "ArrowLeft":
			next = (cursor ?? points.length) - 1;
			break;
		case "ArrowRight":
			next = (cursor ?? -1) + 1;
			break;
		case "Home":
			next = 0;
			break;
		case "End":
			next = points.length - 1;
			break;
		case "Escape":
			cursor = null;
			return;
		default:
			return;
	}
	event.preventDefault();
	cursor = Math.max(0, Math.min(points.length - 1, next));
}

function pointAt(event: PointerEvent) {
	const bounds =
		event.currentTarget instanceof SVGElement
			? event.currentTarget.getBoundingClientRect()
			: null;
	if (!bounds) return;
	cursor = Math.max(
		0,
		Math.min(
			points.length - 1,
			Math.floor((event.clientX - bounds.left - left) / step),
		),
	);
}
</script>

<figure class="chart" aria-labelledby={id + "-title"}>
	<div class="chart-head">
		<h2 class="block-title" id={id + "-title"}>{title}</h2>
		{@render controls?.()}
	</div>
	{#if peak <= 0}
		<p class="empty-line">{emptyLabel}</p>
	{:else}
		<div class="chart-plot" bind:this={plot}>
			<!-- This labelled SVG supports arrow-key and pointer exploration as well as a description. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<svg viewBox={`0 0 ${Math.max(1, width)} ${height}`} aria-labelledby={id + "-title"} aria-describedby={id + "-desc"} role="img" tabindex="0"
				onfocus={() => { focused = true; cursor = points.length - 1; }}
				onblur={() => { focused = false; cursor = null; }}
				onkeydown={navigate} onpointermove={pointAt} onpointerdown={pointAt} onpointerleave={() => { if (!focused) cursor = null; }}>
				<desc id={id + "-desc"}>{description}</desc>
				{#each ticks as tick (tick)}
					{@const y = baseline - tick * (baseline - plotTop)}
					<line class={tick === 0 ? "chart-baseline" : "chart-gridline"} x1={left} x2={width - right} y1={y} y2={y} />
					<text class="chart-tick" x={left - 8} y={y + 4} text-anchor="end">{formatTick(peak * tick)}</text>
				{/each}
				{#if cursor !== null && active}<rect class="chart-cursor" x={x(cursor) - step / 2} y={plotTop} width={step} height={baseline - plotTop} />{/if}
				{#each points as point, index (index)}
					{@const barHeight = point.value > 0 ? Math.max(2, (point.value / peak) * (baseline - plotTop)) : 0}
					{@const distanceFromEnd = points.length - 1 - index}
					<rect class="chart-bar tone-1" class:is-past={!point.current} class:is-hot={cursor === index}
						x={x(index) - barWidth / 2} y={baseline - barHeight} width={barWidth} height={barHeight} rx="2" />
					{#if point.current && point.value > 0}
						<text class="chart-value" x={x(index)} y={baseline - barHeight - 6} text-anchor="end">{formatTick(point.value)}</text>
					{/if}
					{#if distanceFromEnd % labelEvery === 0}
						<text class="chart-label" x={x(index)} y={baseline + 22} text-anchor="middle">{point.label}</text>
					{/if}
				{/each}
			</svg>
			{#if active && cursor !== null}
				<div class="chart-tip" style:left={`clamp(0px, ${x(cursor)}px - 4.5rem, 100% - 9rem)`}>
					<b>{active.label}</b> · {formatValue(active.value)}
				</div>
				<span class="sr-only" aria-live="polite">{active.label} · {formatValue(active.value)}</span>
			{/if}
		</div>
		{#if note}<figcaption class="chart-note">{note}</figcaption>{/if}
	{/if}
</figure>
