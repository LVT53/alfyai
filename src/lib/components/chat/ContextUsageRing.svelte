<script lang="ts">
import { TriangleAlert } from "@lucide/svelte";
import { spotlightTarget } from "$lib/actions/spotlight";
import Legend from "$lib/components/analytics/Legend.svelte";
import Meter from "$lib/components/analytics/Meter.svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import type { ConversationContextStatus } from "$lib/server/services/knowledge/context-types";
import { intlLocale } from "$lib/utils/locale";

let {
	contextStatus = null,
	totalCostUsd = null,
	lastTurnCostUsd = null,
	modelIsFree = false,
	summedMessageCount = 0,
	summary = null,
	onStartNewChat,
}: {
	contextStatus?: ConversationContextStatus | null;
	totalCostUsd?: number | null;
	lastTurnCostUsd?: number | null;
	/** The model costs nothing (`modelRunsFree`): a zero or missing figure reads "Free". */
	modelIsFree?: boolean;
	summedMessageCount?: number;
	summary?: string | null;
	onStartNewChat?: () => Promise<void>;
} = $props();

const colors = {
	you: "var(--ramp-1)",
	alfy: "var(--ramp-2)",
	docs: "var(--ramp-5)",
	files: "var(--ramp-6)",
	memory: "var(--ramp-7)",
};
let trigger = $state<HTMLButtonElement>();
let open = $state(false);
let showSummary = $state(false);
let starting = $state(false);
const summaryId = $props.id();

const ratio = $derived(
	contextStatus && contextStatus.maxContextTokens > 0
		? Math.min(
				1,
				Math.max(
					0,
					contextStatus.promptTokens / contextStatus.maxContextTokens,
				),
			)
		: null,
);
const percent = $derived(ratio === null ? null : Math.round(ratio * 100));
const almostFull = $derived((ratio ?? 0) >= 0.92);
// A chat nothing has measured yet (the figure is the reply's, so an older chat
// has none until its next reply) keeps the ring's empty state and says so.
const tooltip = $derived(
	percent === null
		? $t("contextRoom.notMeasured")
		: $t("contextRoom.tooltip", { percent }),
);
const items = $derived(
	(contextStatus?.parts ?? []).map(({ id, share }) => {
		const value = share * (ratio ?? 0);
		return {
			label: $t(`contextRoom.${id}`),
			value: new Intl.NumberFormat(intlLocale($uiLanguage), {
				style: "percent",
				maximumFractionDigits: 1,
			}).format(value),
			share: value,
			color: colors[id],
		};
	}),
);
const segments = $derived(
	items.map(({ share, color }) => ({ value: share, color })),
);

function positive(value: number | null) {
	return value !== null && value > 0 ? value : null;
}

function estimate(value: number) {
	const amount = new Intl.NumberFormat(intlLocale($uiLanguage), {
		style: "currency",
		currency: "USD",
		maximumFractionDigits: value < 0.01 ? 4 : 2,
		currencyDisplay: "narrowSymbol",
	}).format(value);
	return $t("contextRoom.estimate", { amount });
}

// What the card says about money. A figure above zero is an estimate. A zero
// or missing one is "Free" when the model costs nothing, and otherwise an
// unknown price, which the card leaves out rather than calling "Unavailable";
// with nothing to say there is no cost line at all.
const costLine = $derived.by(() => {
	const spentTotal = positive(totalCostUsd);
	const spentLast = positive(lastTurnCostUsd);
	if (modelIsFree && spentTotal === null && spentLast === null) {
		return $t("contextRoom.costFree");
	}
	const free = modelIsFree ? $t("contextRoom.free") : null;
	const total = spentTotal === null ? free : estimate(spentTotal);
	const last = spentLast === null ? free : estimate(spentLast);
	if (total !== null && last !== null) {
		return $t("contextRoom.cost", { total, last });
	}
	if (total !== null) return $t("contextRoom.costTotal", { total });
	if (last !== null) return $t("contextRoom.costLast", { last });
	return null;
});

function closeCard() {
	open = false;
	showSummary = false;
}

async function startNewChat() {
	if (starting || !onStartNewChat) return;
	starting = true;
	try {
		await onStartNewChat();
	} finally {
		starting = false;
	}
}
</script>

<button
	type="button"
	class="btn-icon-bare is-accent room-ring"
	class:is-warning={almostFull}
	bind:this={trigger}
	use:spotlightTarget={"composer.room"}
	aria-label={tooltip}
	title={open ? undefined : tooltip}
	aria-haspopup="dialog"
	aria-expanded={open}
	data-testid="context-usage-ring"
	onclick={() => open ? closeCard() : (open = true)}
>
	<svg class="room-ring__graphic" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
		<circle class="room-ring__track" cx="12" cy="12" r="9" />
		<circle class="room-ring__arc" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray={`${percent ?? 0} 100`} />
	</svg>
</button>

<Menu {open} {trigger} label={$t("contextRoom.label")} onClose={closeCard} variant="popover" class="popover--card" align="end" side="above">
	<div class="room-card" data-testid="context-usage-popover">
		<h2>{percent === null ? $t("contextRoom.notMeasured") : $t("contextRoom.title", { percent })}</h2>
		{#if contextStatus?.promptTokensSource === "estimated"}
			<p class="text-text-muted">{$t("contextRoom.roomEstimated")}</p>
		{/if}
		{#if segments.length > 0}
			<Meter {segments} capacity={1} />
			<Legend {items} />
		{/if}
		{#if items.length > 0 && summedMessageCount > 0}
			<p>
				{$t("contextRoom.summed", { count: summedMessageCount })}
				{#if summary}
					· <button type="button" class="link" aria-expanded={showSummary} aria-controls={summaryId} onclick={() => (showSummary = !showSummary)}>{$t("contextRoom.seeSummary")}</button>
				{/if}
			</p>
			{#if showSummary && summary}
				<p id={summaryId} class="room-summary">{summary}</p>
			{/if}
		{/if}
		{#if almostFull}
			<Notice shape="inline" role="status" tone="warning" title={$t("contextRoom.almostFull")} text={$t("contextRoom.almostFullBody")}>
				{#snippet icon()}<TriangleAlert size={16} aria-hidden="true" />{/snippet}
				{#snippet action()}
					{#if onStartNewChat}
						<button type="button" class="btn-secondary btn-sm" disabled={starting} onclick={startNewChat}>
							{starting ? $t("contextRoom.starting") : $t("contextRoom.newChat")}
						</button>
					{/if}
				{/snippet}
			</Notice>
		{/if}
		{#if costLine}
			<p class="room-cost">{costLine}</p>
		{/if}
	</div>
</Menu>

<style>
	.room-ring__graphic {
		fill: none;
		stroke-width: 2.5;
	}
	.room-ring__track {
		stroke: var(--border-subtle);
	}
	.room-ring__arc {
		stroke: currentColor;
		stroke-linecap: round;
		transform: rotate(-90deg);
		transform-origin: center;
		transition: stroke-dasharray var(--duration-emphasis) var(--ease-emphasis);
	}
	.room-card {
		display: grid;
		gap: var(--space-sm);
	}
	h2 {
		font-size: var(--text-base);
		font-weight: 700;
	}
	p {
		font-size: var(--text-sm);
		color: var(--text-muted);
	}
	.room-summary {
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.room-cost {
		border-top: 1px solid var(--border-subtle);
		padding-top: var(--space-sm);
	}
	@media (prefers-reduced-motion: reduce) {
		.room-ring__arc {
			transition: none;
		}
	}
</style>
