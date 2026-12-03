<script lang="ts">
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import SegmentedControl from "$lib/components/ui/SegmentedControl.svelte";
import {
	DataChart,
	DataTable,
	Legend,
	Meter,
	PeriodNav,
	Stat,
	StatRow,
	type TableColumn,
	type TableRow,
} from "$lib/components/analytics";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import {
	analyticsPeriodLabel,
	currentAnalyticsMonth,
} from "$lib/stores/analytics-period";
import { intlLocale } from "$lib/utils/locale";
import type { AnalyticsResponse } from "$lib/client/api/settings";
import { formatMonthLabel } from "$lib/components/analytics/month-nav-logic";
import { buildComparisonDelta } from "./analytics/chassis-math";
import {
	activityTimelinePoints,
	type ActivityGranularity,
} from "./analytics/activity-timeline";

let {
	analyticsData = null,
	analyticsLoading = false,
	chartGranularity = undefined,
	analyticsError = "",
	modelNames,
	modelIcons = {},
	onRetry,
	selectedMonth,
	onMonthChange,
	granularity = "weekly",
	onTimelineChange,
}: {
	analyticsData?: AnalyticsResponse | null;
	analyticsLoading?: boolean;
	chartGranularity?: ActivityGranularity;
	analyticsError?: string;
	modelNames: Record<string, string>;
	modelIcons?: Record<string, string | null | undefined>;
	onRetry: () => void | Promise<void>;
	selectedMonth: string | null;
	onMonthChange: (month: string | null) => void;
	granularity?: ActivityGranularity;
	onTimelineChange: (granularity: ActivityGranularity) => void;
} = $props();

const locale = $derived(intlLocale($uiLanguage));
const period = $derived(analyticsPeriodLabel(selectedMonth, $uiLanguage, $t));
const money = $derived(
	new Intl.NumberFormat(locale, {
		style: "currency",
		currency: "USD",
		currencyDisplay: "narrowSymbol",
		useGrouping: "always",
	}).format,
);
const integer = $derived(
	new Intl.NumberFormat(locale, { useGrouping: "always" }).format,
);
const compact = $derived(
	new Intl.NumberFormat(locale, {
		notation: "compact",
		maximumFractionDigits: 1,
	}).format,
);
const personal = $derived(analyticsData?.personal);
const months = $derived(analyticsData?.availableMonths ?? []);
const NAMED_PROVIDERS = 3;

const granularityItems = $derived([
	{ id: "weekly" as const, label: $t("analytics.week") },
	{ id: "monthly" as const, label: $t("analytics.month") },
	{ id: "yearly" as const, label: $t("analytics.year") },
]);
const chartTitle = $derived(
	granularity === "weekly"
		? $t("analytics.tokenUsagePerWeek")
		: granularity === "monthly"
			? $t("analytics.tokenUsagePerMonth")
			: $t("analytics.tokenUsagePerYear"),
);
const chartPoints = $derived(
	activityTimelinePoints(
		analyticsData?.timeline ?? [],
		chartGranularity ?? granularity,
		locale,
	),
);
const comparison = $derived.by(() => {
	if (
		!selectedMonth ||
		!personal ||
		analyticsData?.previousMonthCostUsd == null
	)
		return "";
	const delta = buildComparisonDelta(
		personal.totalCostUsd,
		analyticsData.previousMonthCostUsd,
	);
	if (!delta) return "";
	const previous = new Date(`${selectedMonth}-01T00:00:00Z`);
	previous.setUTCMonth(previous.getUTCMonth() - 1);
	return $t("analytics.comparisonVsMonth", {
		direction:
			delta.direction === "up" ? "↑" : delta.direction === "down" ? "↓" : "→",
		percent: integer(delta.percent),
		month: formatMonthLabel(currentAnalyticsMonth(previous), locale),
	});
});

function modelDisplayName(key: string) {
	return modelNames[key] ?? key;
}
const favoriteModel = $derived.by(() => {
	if (!personal?.favoriteModel) return "—";
	const historical = personal.byModel?.find(
		(row) => row.model === personal.favoriteModel,
	);
	return historical?.displayName ?? modelDisplayName(personal.favoriteModel);
});

function modelIconUrl(key: string) {
	return modelIcons[key] ?? null;
}

const costSegments = $derived.by(() => {
	const ranked = [...(analyticsData?.personal?.byProvider ?? [])].sort(
		(left, right) => right.totalCostUsd - left.totalCostUsd,
	);
	const named = ranked.slice(0, NAMED_PROVIDERS).map((provider, index) => ({
		label: provider.displayName,
		value: provider.totalCostUsd,
		color: `var(--chart-${index + 1})`,
	}));
	const restTotal = ranked
		.slice(NAMED_PROVIDERS)
		.reduce((sum, provider) => sum + provider.totalCostUsd, 0);
	if (restTotal <= 0) return named;
	return [
		...named,
		{
			label: $t("analytics.otherProviders"),
			value: restTotal,
			color: "var(--chart-4)",
		},
	];
});

const modelColumns = $derived<TableColumn[]>([
	{ key: "model", label: $t("analytics.model"), type: "text" },
	{ key: "calls", label: $t("analytics.calls"), type: "number" },
	{ key: "tokens", label: $t("analytics.totalTokens"), type: "tokens" },
	{ key: "cost", label: $t("analytics.cost"), type: "usd" },
]);

const modelRows = $derived<TableRow[]>(
	(analyticsData?.personal?.byModel ?? []).map((row) => ({
		model: row.displayName ?? modelDisplayName(row.model),
		iconUrl: modelIconUrl(row.model),
		calls: row.msgCount,
		tokens: row.totalTokens ?? 0,
		cost: row.totalCostUsd,
	})),
);

const modelTotalRow = $derived<TableRow>({
	model: $t("analytics.total"),
	calls: (analyticsData?.personal?.byModel ?? []).reduce(
		(sum, row) => sum + row.msgCount,
		0,
	),
	tokens: (analyticsData?.personal?.byModel ?? []).reduce(
		(sum, row) => sum + (row.totalTokens ?? 0),
		0,
	),
	cost: (analyticsData?.personal?.byModel ?? []).reduce(
		(sum, row) => sum + row.totalCostUsd,
		0,
	),
});
</script>

<header class="activity-page-head">
	<div class="page-head-text">
		<h1 class="page-title">{$t("settings_sectionYourActivity")}</h1>
		<p class="section-lede">{$t("analytics.yourActivityDescription")}</p>
	</div>
	<PeriodNav {months} selected={selectedMonth} onChange={onMonthChange} includeCurrent />
</header>

{#if analyticsLoading && !personal}
	<p class="empty-line" role="status">{$t("analytics.loadingAnalytics")}</p>
{:else if analyticsError}
	<div role="alert">
		<p class="text-danger">{$t("analytics.loadActivityError")}</p>
		<button class="btn-secondary" onclick={onRetry}>{$t("analytics.retry")}</button>
	</div>
{:else if personal}
	<div class="activity-stack">
		<section class="activity-cost" aria-label={$t("analytics.estimatedCost")}>
			<Stat variant="headline" value={money(personal.totalCostUsd)} label={$t("analytics.estimatedCostForPeriod", { period })} {comparison} />
			{#if costSegments.some(({ value }) => value > 0)}
				<p class="block-note">{$t("analytics.whereItGoes")}</p>
				<Meter segments={costSegments} small />
				<Legend inline items={costSegments.filter(({ value }) => value > 0).map(({ label, value, color }) => ({ label, value: money(value), color }))} />
			{/if}
		</section>
		<StatRow>
			<Stat variant="tile" value={integer(personal.totalMessages)} label={$t("analytics.messagesSent")} />
			<Stat variant="tile" value={compact(personal.totalTokens)} label={$t("analytics.tokensUsed")} note={`${compact(personal.outputTokens)} ${$t("outputTokens")} · ${compact(personal.reasoningTokens)} ${$t("analytics.reasoningTokens")}`} />
			<Stat variant="tile" value={integer(personal.chatCount)} label={$t("analytics.conversations")} />
			<Stat variant="tile" text value={favoriteModel} label={$t("analytics.favoriteModel")} />
		</StatRow>
		<div aria-busy={analyticsLoading}>
			<DataChart title={chartTitle} description={$t("analytics.timelineDescription")} points={chartPoints} formatValue={integer} formatTick={compact}
				emptyLabel={$t(selectedMonth === currentAnalyticsMonth() ? "analytics.emptyThisMonth" : "analytics.emptyTimeline")}
				note={chartPoints.some(({ current }) => current) ? $t("analytics.currentPeriodSolid") : undefined}>
				{#snippet controls()}
					<SegmentedControl items={granularityItems} value={granularity} onChange={onTimelineChange} size="sm" ariaLabel={$t("analytics.timelineGranularity")} />
				{/snippet}
			</DataChart>
		</div>
		<section aria-labelledby="activity-models-heading">
			<h2 class="block-title" id="activity-models-heading">{$t("analytics.usageByModelPeriod", { period })}</h2>
			{#if modelRows.length > 0}
				{#snippet modelCell(row: TableRow)}
					<span class="cell-model">
						<ModelIcon iconUrl={row.iconUrl as string | null} displayName={String(row.model ?? "")} size={20} />
						<span class="cell-name">{row.model}</span>
					</span>
				{/snippet}
				<DataTable label={$t("analytics.usageByModel")} columns={modelColumns} rows={modelRows} initialSort={{ key: "cost", dir: "desc" }} totalRow={modelTotalRow} cells={{ model: modelCell }} freeLabel={$t("analytics.free")} />
			{:else}
				<p class="empty-line">{$t("analytics.noData")}</p>
			{/if}
		</section>
	</div>
{:else}
	<p class="empty-line">{$t("analytics.noData")}</p>
{/if}

<style>
	.activity-page-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--space-md); }
	.activity-page-head h1 { margin-bottom: var(--space-xs); }
	.activity-page-head .section-lede { margin-bottom: 0; }
	.activity-stack { display: flex; flex-direction: column; min-width: 0; gap: var(--space-xl); }
	.activity-stack > * { min-width: 0; }
	.activity-cost { display: grid; gap: var(--space-xs); }
</style>
