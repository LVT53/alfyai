<script lang="ts">
import type { Snippet } from "svelte";
import Legend from "./Legend.svelte";

let {
	title,
	description,
	points,
	series = [],
	horizontal = false,
	formatValue,
	formatTick = formatValue,
	note,
	emptyLabel,
	controls,
}: {
	title: string;
	description: string;
	points: readonly {
		label: string;
		value: number | null;
		additional?: readonly (number | null)[];
		current?: boolean;
	}[];
	series?: readonly string[];
	horizontal?: boolean;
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
const groups = $derived(
	points.map((point) => [point.value, ...(point.additional ?? [])]),
);
const peak = $derived(
	groups.reduce(
		(max, values) => Math.max(max, ...values.map((value) => value ?? 0)),
		0,
	),
);
const ticks = [1, 0.75, 0.5, 0.25, 0];
const groupSize = $derived(Math.max(1, series.length));
const rowHeight = $derived(Math.max(26, groupSize * 16));
const height = $derived(horizontal ? 42 + points.length * rowHeight : 180);
const plotTop = 22;
const baseline = $derived(horizontal ? height - 23 : 150);
const left = $derived(
	horizontal ? Math.min(140, width * 0.36) : width < 360 ? 62 : 76,
);
const right = 18;
const inner = $derived(Math.max(1, width - left - right));
const step = $derived(
	horizontal ? rowHeight : inner / Math.max(1, points.length),
);
const barWidth = $derived(
	Math.min(horizontal ? 12 : 52, (step * 0.72) / groupSize),
);
const labelEvery = $derived(Math.max(1, Math.ceil(70 / step)));
const active = $derived(cursor === null ? undefined : points[cursor]);
const horizontalLabelLimit = $derived(Math.max(5, Math.floor((left - 8) / 8)));

function position(index: number) {
	return (horizontal ? plotTop : left) + step * (index + 0.5);
}

function tone(index: number) {
	return `var(--chart-${index + 1})`;
}

function describePoint(index: number) {
	return groups[index]
		.map((value, seriesIndex) => {
			const formatted = value === null ? "—" : formatValue(value);
			return series[seriesIndex]
				? `${series[seriesIndex]}: ${formatted}`
				: formatted;
		})
		.join(" · ");
}

function navigate(event: KeyboardEvent) {
	const rowKeys: Record<string, string> = {
		ArrowUp: "ArrowLeft",
		ArrowDown: "ArrowRight",
	};
	const key = horizontal ? (rowKeys[event.key] ?? event.key) : event.key;
	let next: number;
	switch (key) {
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
			Math.floor(
				(horizontal
					? event.clientY - bounds.top - plotTop
					: event.clientX - bounds.left - left) / step,
			),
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
					{#if horizontal}
						{@const x = left + tick * inner}
						<line class={tick === 0 ? "chart-baseline" : "chart-gridline"} x1={x} x2={x} y1={plotTop} y2={baseline} />
						{#if width >= 440 || tick === 0 || tick === 1}
							<text class="chart-tick" x={x} y={height - 5} text-anchor={tick === 1 ? "end" : "start"}>{formatTick(peak * tick)}</text>
						{/if}
					{:else}
						{@const y = baseline - tick * (baseline - plotTop)}
						<line class={tick === 0 ? "chart-baseline" : "chart-gridline"} x1={left} x2={width - right} y1={y} y2={y} />
						<text class="chart-tick" x={left - 8} y={y + 4} text-anchor="end">{formatTick(peak * tick)}</text>
					{/if}
				{/each}
				{#if cursor !== null && active}
					<rect class="chart-cursor" x={horizontal ? left : position(cursor) - step / 2}
						y={horizontal ? position(cursor) - step / 2 : plotTop}
						width={horizontal ? inner : step} height={horizontal ? step : baseline - plotTop} />
				{/if}
				{#each points as point, index (index)}
					{#each groups[index] as value, seriesIndex (seriesIndex)}
						{@const maxLength = horizontal ? inner : baseline - plotTop}
						{@const length = value !== null && value > 0 ? Math.max(2, value / peak * maxLength) : 0}
						{@const start = position(index) + (seriesIndex - groupSize / 2) * barWidth}
						<rect class="chart-bar" style:--tone={tone(seriesIndex)} class:is-past={point.current === false} class:is-hot={cursor === index}
							x={horizontal ? left : start} y={horizontal ? start : baseline - length}
							width={horizontal ? length : barWidth} height={horizontal ? barWidth : length} rx="2" />
					{/each}
					{#if horizontal}
						<text class="chart-label" x={left - 8} y={position(index) + 4} text-anchor="end">{point.label.length > horizontalLabelLimit ? point.label.slice(0, horizontalLabelLimit - 1) + "…" : point.label}</text>
					{:else if (points.length - 1 - index) % labelEvery === 0}
						<text class="chart-label" x={position(index)} y={baseline + 22} text-anchor="middle">{point.label}</text>
					{/if}
					{#if !horizontal && groupSize === 1 && point.current && point.value !== null && point.value > 0}
						<text class="chart-value" x={position(index)} y={baseline - (point.value / peak) * (baseline - plotTop) - 6} text-anchor="end">{formatTick(point.value)}</text>
					{/if}
				{/each}
			</svg>
			{#if active && cursor !== null}
				<div class="chart-tip" style:left={`clamp(0px, ${(horizontal ? left : position(cursor))}px - 4.5rem, 100% - 9rem)`}>
					<b>{active.label}</b> · {describePoint(cursor)}
				</div>
				<span class="sr-only" aria-live="polite">{active.label} · {describePoint(cursor)}</span>
			{/if}
		</div>
		{#if series.length > 1}<Legend inline items={series.map((label, index) => ({label, value: "", color: tone(index)}))} />{/if}
		{#if note}<figcaption class="chart-note">{note}</figcaption>{/if}
	{/if}
</figure>
