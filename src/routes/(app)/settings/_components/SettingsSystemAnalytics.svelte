<script module lang="ts">
export type SystemTab =
	| "overview"
	| "byModel"
	| "toolsLatency"
	| "parallel"
	| "byUser";
</script>
<script lang="ts">
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import { analyticsPeriodLabel, currentAnalyticsMonth } from "$lib/stores/analytics-period";
import { uiLanguage } from "$lib/stores/settings";
import { intlLocale } from "$lib/utils/locale";
import {
	DataChart,
	Legend,
	Meter,
	PeriodNav,
	DataTable,
	Stat,
	StatRow,
	type TableColumn,
	type TableRow,
} from "$lib/components/analytics";
import PictureSearchAnalytics from "./analytics/PictureSearchAnalytics.svelte";
import {
	buildComparisonDelta,
	type CostSegmentInput,
	findPreviousMonth,
	formatCompactNumber,
	monthlyChartPoints,
} from "./analytics/chassis-math";
import { t } from "$lib/i18n";
import {
	type AnalyticsResponse,
	fetchAnalytics,
	PROMPT_TOKEN_BUCKETS,
} from "$lib/client/api/settings";

// The Administration index selects the pane. Analytics filters and period state stay here.
let {
	activeTab = "overview",
	analyticsData = null,
	analyticsLoading = false,
	analyticsError = "",
	modelNames,
	modelIcons = {},
	onRetry,
	selectedSystemMonth = null,
	onSystemMonthChange = undefined,
	allUsers = [],
	excludedUserIds = [],
	onExcludedUsersChange = undefined,
}: {
	activeTab?: SystemTab | undefined;
	analyticsData?: AnalyticsResponse | null;
	analyticsLoading?: boolean;
	analyticsError?: string;
	modelNames: Record<string, string>;
	modelIcons?: Record<string, string | null | undefined>;
	onRetry: () => void | Promise<void>;
	selectedSystemMonth?: string | null;
	onSystemMonthChange?: ((month: string | null) => void) | undefined;
	allUsers?: Array<{ id: string; email: string; name: string | null }>;
	excludedUserIds?: string[];
	onExcludedUsersChange?:
		| ((userIds: string[]) => Promise<void> | void)
		| undefined;
} = $props();

// The two tabs whose content is drawn from the filtered read model, and so the
// only two that may offer the User/Provider/Model filters.
const filtersApplyToActiveTab = $derived(
	activeTab === "byModel" || activeTab === "toolsLatency",
);

let excludedUsersSaveState = $state<"idle" | "saving" | "saved" | "error">(
	"idle",
);
let excludedUsersSaveTimer: ReturnType<typeof setTimeout> | null = null;

const system = $derived(analyticsData?.system);
const parallel = $derived(system?.parallel);
const perUserRows = $derived(analyticsData?.perUser ?? []);

const currentMonth = currentAnalyticsMonth();
const periodLabel = $derived(analyticsPeriodLabel(selectedSystemMonth, $uiLanguage, $t));
const paneLabel = $derived({
	overview: $t("analytics.overview"),
	byModel: $t("analytics.usageByModel"),
	toolsLatency: $t("analytics.toolsAndLatency"),
	parallel: $t("analytics.parallelApi"),
	byUser: $t("analytics.byUser"),
}[activeTab]);

const chartKeyboard = $derived($t("admin.analytics.chartKeyboard"));

const onMonth = $derived(onSystemMonthChange ?? (() => {}));

// Owner-approved mockup — "Usage by model" and "Tools & latency" gain three
// admin-only select filters (User/Provider/Model) that call GET /api/analytics
// with userId/modelId/providerId query params. "" means "all" (a native
// <select> value is always a string). Kept local to this component — the
// month stays parent-owned (selectedSystemMonth/onSystemMonthChange), but a
// filtered fetch below always includes the current month so the two never
// drift apart.
let filterUserId = $state("");
let filterModelId = $state("");
let filterProviderId = $state("");
let showRetired = $state(false);
const hasActiveFilters = $derived(
	Boolean(filterUserId || filterModelId || filterProviderId),
);

let filteredData = $state<AnalyticsResponse | null>(null);
let filteredLoading = $state(false);
// A failed filtered fetch used to be swallowed, leaving the previous (wrongly
// labelled) numbers on screen under the new filter. It now feeds the page's
// existing error state, together with the parent-owned analyticsError.
let filteredError = $state("");
let filterFetchToken = 0;

function runFilteredFetch(
	userId: string,
	modelId: string,
	providerId: string,
	month: string | null,
) {
	const token = ++filterFetchToken;
	filteredLoading = true;
	fetchAnalytics(false, undefined, undefined, month ?? undefined, {
		userId: userId || null,
		modelId: modelId || null,
		providerId: providerId || null,
	})
		.then((data) => {
			if (token !== filterFetchToken) return;
			filteredData = data;
			filteredError = "";
		})
		.catch((error: unknown) => {
			if (token !== filterFetchToken) return;
			// Drop the stale rows too: leaving them up under the new filter
			// labels somebody else's numbers as the filtered result.
			filteredData = null;
			filteredError = error instanceof Error ? error.message : String(error);
		})
		.finally(() => {
			if (token === filterFetchToken) filteredLoading = false;
		});
}

$effect(() => {
	const userId = filterUserId;
	const modelId = filterModelId;
	const providerId = filterProviderId;
	const month = selectedSystemMonth;
	if (!userId && !modelId && !providerId) {
		filterFetchToken += 1;
		filteredData = null;
		filteredLoading = false;
		filteredError = "";
		return;
	}
	runFilteredFetch(userId, modelId, providerId, month);
});

// Either source of failure renders in the one error card below.
const displayError = $derived(analyticsError || (filtersApplyToActiveTab ? filteredError : ""));

function retry() {
	filteredError = "";
	if (hasActiveFilters) {
		runFilteredFetch(
			filterUserId,
			filterModelId,
			filterProviderId,
			selectedSystemMonth,
		);
	}
	void onRetry();
}

// The prop data (unfiltered by userId/modelId/providerId) once filters are
// cleared; the locally fetched filtered read model while any are active.
const effectiveData = $derived(
	hasActiveFilters ? (filteredData ?? analyticsData) : analyticsData,
);
const effectiveSystem = $derived(effectiveData?.system);

// A stable Provider select option list: refreshed from every unfiltered (by
// provider) response so picking a provider doesn't collapse the dropdown to
// just that one entry on the next render.
let providerOptions = $state<Array<{ id: string; name: string }>>([]);
$effect(() => {
	if (filterProviderId) return;
	const rows = effectiveSystem?.byProvider ?? [];
	providerOptions = rows
		.filter((row): row is typeof row & { providerId: string } =>
			Boolean(row.providerId),
		)
		.map((row) => ({ id: row.providerId, name: row.displayName }))
		.sort((a, b) => a.name.localeCompare(b.name));
});

// The Model select uses the full, unfiltered model universe (the modelNames
// prop) rather than the current byModel breakdown, so it never shrinks when
// another filter narrows the visible rows.
const modelOptions = $derived(
	Object.entries(modelNames)
		.map(([id, name]) => ({ id, name }))
		.sort((a, b) => a.name.localeCompare(b.name)),
);

// PeriodNav expects chronologically ascending "YYYY-MM" keys.
const months = $derived(
	[
		...new Set([
			...(analyticsData?.systemAvailableMonths ??
				system?.monthly?.map((m) => m.month) ??
				[]),
			...(activeTab === "parallel"
				? (parallel?.pictureMonths?.map((row) => row.month) ?? [])
				: []),
		]),
	].sort(),
);

function modelDisplayName(key: string): string {
	return modelNames[key] ?? key;
}

function modelIconUrl(key: string | null | undefined): string | null {
	return key ? (modelIcons[key] ?? null) : null;
}

// Money, everywhere, to two places: `$0.0042` reads as a bug.
const usd = $derived(new Intl.NumberFormat(intlLocale($uiLanguage), {
	style: "currency",
	currency: "USD",
	currencyDisplay: "narrowSymbol",
}));
const formatUsd = (value: number) => usd.format(value);

// Admin-only, but an admin has an interface language like anyone else, and
// this pane's labels around these numbers are already translated — a
// Hungarian heading over an American date is the mismatch, not the fix.
// The formatter is $derived rather than module-level so it follows a
// language change without a reload.
const numberFmt = $derived(new Intl.NumberFormat(intlLocale($uiLanguage), { useGrouping: "always" }));

function formatNum(value: number): string {
	if (!value) return "0";
	return numberFmt.format(value);
}

function formatMonthShort(ym: string): string {
	const [y, m] = ym.split("-");
	const date = new Date(Number(y), Number(m) - 1, 1);
	return date.toLocaleDateString(intlLocale($uiLanguage), {
		year: "numeric",
		month: "short",
	});
}

function formatMonthLong(ym: string): string {
	const [y, m] = ym.split("-");
	const date = new Date(Number(y), Number(m) - 1, 1);
	return date.toLocaleDateString(intlLocale($uiLanguage), {
		year: "numeric",
		month: "long",
	});
}

// ---- Overview ----------------------------------------------------------
const pictureMonth = $derived(
	parallel?.pictureMonths?.find(
		(row) => row.month === (selectedSystemMonth ?? parallel?.allowance?.month),
	),
);
const parallelCostUsd = $derived(parallel?.totalCostUsd ?? 0);
const llmCostUsd = $derived((system?.totalCostUsd ?? 0) - parallelCostUsd);
const parallelTotalCalls = $derived(
	(parallel?.totalTurboCalls ?? 0) +
		(parallel?.totalExtractCalls ?? 0) +
		(parallel?.totalImageCalls ?? 0),
);
// Provider spend comes from the same authorized period as the headline.
type ProviderRows = NonNullable<typeof system>["byProvider"];

function providerCostSegments(rows: ProviderRows): CostSegmentInput[] {
	return rows.filter((row) => row.totalCostUsd > 0)
		.sort((a, b) => b.totalCostUsd - a.totalCostUsd)
		.map((row, index) => ({
			label: row.displayName,
			value: row.totalCostUsd,
			color: `var(--chart-${(index % 5) + 1})`,
		}));
}

const costSegments = $derived.by(() => {
	const providers = providerCostSegments(system?.byProvider ?? []);
	if (providers.length > 0) return providers;
	return [
		{
			label: $t("analytics.llmCost"),
			value: llmCostUsd,
			color: "var(--chart-1)",
		},
		{
			label: $t("analytics.parallelCostLabel"),
			value: parallelCostUsd,
			color: "var(--chart-2)",
		},
	];
});

function costComparison(scope: typeof system): string {
	const monthly = scope?.history?.cost ?? scope?.monthly ?? [];
	if (!selectedSystemMonth) return "";
	const current = monthly.find((row) => row.month === selectedSystemMonth);
	const previous = findPreviousMonth(monthly, selectedSystemMonth);
	if (!(current && previous)) return "";
	const delta = buildComparisonDelta(current.totalCostUsd, previous.totalCostUsd);
	if (!delta) return "";
	return $t("analytics.comparisonVsMonth", {
		direction: delta.direction === "up" ? "↑" : delta.direction === "down" ? "↓" : "→",
		percent: formatNum(delta.percent),
		month: formatMonthLong(previous.month),
	});
}
const systemComparison = $derived(costComparison(system));
const modelComparison = $derived(costComparison(effectiveSystem));

// Active users against configured accounts. The numerator counts distinct
// users in the analytics window AFTER the excluded accounts are dropped
// (analytics.ts filters systemFilteredUsage by the excluded set before it
// counts), so the denominator has to drop them too — otherwise excluding
// three admins makes the ratio look WORSE, which is the opposite of what the
// toggle is for. The account list can also lag the analytics window, so the
// denominator is never allowed to fall below the numerator: "9 / 1" is not a
// fact about anything.
const excludedUserIdSet = $derived(new Set(excludedUserIds));
const configuredAccountCount = $derived(
	Math.max(
		allUsers.filter((user) => !excludedUserIdSet.has(user.id)).length,
		system?.totalUsers ?? 0,
	),
);

const heroLabel = $derived(
	selectedSystemMonth === null
		? $t("analytics.estimatedCostAllTime")
		: selectedSystemMonth === currentMonth
			? $t("analytics.estimatedCostThisMonth")
			: $t("admin.analytics.estimatedCostPeriod", { period: periodLabel }),
);

// Monthly cost, on the shared chart chassis: same grid, same emphasised
// endpoint, different series.
const monthlyCostPoints = $derived(
	monthlyChartPoints(system?.history?.cost ?? system?.monthly ?? [], (month) => ({
		label: formatMonthShort(month.month),
		value: month.totalCostUsd,
		current: month.month === currentMonth,
	})),
);

// ---- Usage by model ----------------------------------------------------
const providerPresent = $derived(
	(effectiveSystem?.byModel ?? []).some((row) => row.providerDisplayName),
);

const overviewModelColumns = $derived<TableColumn[]>([
	{ key: "model", label: $t("analytics.model"), type: "text" },
	{ key: "calls", label: $t("analytics.calls"), type: "number" },
	{ key: "tokens", label: $t("analytics.totalTokens"), type: "tokens" },
	{ key: "cost", label: $t("analytics.cost"), type: "usd" },
]);

const modelColumns = $derived<TableColumn[]>([
	{ key: "model", label: $t("analytics.model"), type: "text" },
	...(providerPresent
		? [
				{
					key: "provider",
					label: $t("analytics.provider"),
					type: "text" as const,
				},
			]
		: []),
	{ key: "status", label: $t("analytics.status"), type: "text" },
	{ key: "calls", label: $t("analytics.calls"), type: "number" },
	{ key: "tokens", label: $t("analytics.totalTokens"), type: "tokens" },
	{ key: "cost", label: $t("analytics.cost"), type: "usd" },
	{
		key: "firstTokenP50",
		label: $t("analytics.firstTokenP50"),
		type: "number",
	},
	{
		key: "firstTokenP90",
		label: $t("analytics.firstTokenP90"),
		type: "number",
	},
	{
		key: "generationP50",
		label: $t("analytics.generationP50"),
		type: "number",
	},
	{
		key: "reasoningTokens",
		label: $t("analytics.reasoningTokens"),
		type: "number",
	},
]);

function statusLabel(status: unknown): string {
	if (status === "disabled") return $t("analytics.statusDisabled");
	if (status === "removed") return $t("analytics.statusRemoved");
	return $t("analytics.statusActive");
}

function statusPillClass(status: unknown): string {
	if (status === "disabled") return "status-pill--disabled";
	if (status === "removed") return "status-pill--removed";
	return "status-pill--active";
}

// Every byModel row (Analytics overhaul, frontend half) — availability,
// avgReasoningTokens and the first-token/generation percentiles are
// undefined for a row predating those message_analytics marks; blank in the
// table rather than a misleading 0.
type SystemByModelRows = NonNullable<typeof effectiveSystem>["byModel"];

function toModelRows(rows: SystemByModelRows): TableRow[] {
	return rows.map((row) => ({
		model: row.displayName ?? modelDisplayName(row.model),
		iconUrl: modelIconUrl(row.model),
		provider: row.providerDisplayName ?? "",
		status: row.availability ?? "active",
		calls: row.msgCount,
		tokens: row.totalTokens ?? 0,
		cost: row.totalCostUsd,
		firstTokenP50: row.firstTokenP50Ms ?? null,
		firstTokenP90: row.firstTokenP90Ms ?? null,
		generationP50: row.generationP50Ms ?? null,
		reasoningTokens: row.avgReasoningTokens ?? null,
	}));
}

function sumRows(rows: readonly TableRow[], key: string): number {
	return rows.reduce((sum, row) => sum + ((row[key] as number) ?? 0), 0);
}

const allModelRows = $derived<TableRow[]>(
	toModelRows(effectiveSystem?.byModel ?? []),
);

// Overview reads the UNFILTERED breakdown. Its hero and tiles come from
// `system` (the prop), and a table drawn from `effectiveSystem` under them
// would let a filter set on another tab make the card disagree with its own
// Total row.
const overviewModelRows = $derived<TableRow[]>(
	toModelRows(system?.byModel ?? []),
);
const overviewActiveModelRows = $derived(
	overviewModelRows.filter((row) => row.status !== "removed"),
);
const overviewModelTotalRow = $derived<TableRow>({
	model: $t("analytics.total"),
	provider: "",
	status: "",
	calls: sumRows(overviewModelRows, "calls"),
	tokens: sumRows(overviewModelRows, "tokens"),
	cost: sumRows(overviewModelRows, "cost"),
});

// A model is "removed" once neither it nor its provider is offered anymore
// (see ModelAvailability) — grouped separately at the bottom, behind the
// "Show retired" toggle, rather than mixed into the main breakdown.
const activeModelRows = $derived(
	allModelRows.filter((row) => row.status !== "removed"),
);
const retiredModelRows = $derived(
	allModelRows.filter((row) => row.status === "removed"),
);

// Totalled over EVERY model in scope, retired ones included, so the pinned
// Total row and the stat row above it describe the same set — a retired
// model's spend must not silently disappear from the card's arithmetic just
// because its rows moved into the collapsed group below.
const modelTotalRow = $derived<TableRow>({
	model: $t("analytics.total"),
	provider: "",
	status: "",
	calls: sumRows(allModelRows, "calls"),
	tokens: sumRows(allModelRows, "tokens"),
	cost: sumRows(allModelRows, "cost"),
});

function formatMs(value: number | null | undefined): string {
	return value == null ? "—" : `${formatNum(Math.round(value))} ms`;
}

// A simple calls-weighted mean across models in scope — a fair single figure
// for the stat row above the table, not a re-derivation of any single
// model's own percentile.
function weightedMeanMs(
	rows: readonly TableRow[],
	key: "firstTokenP50" | "firstTokenP90",
): number | null {
	let weightedSum = 0;
	let totalWeight = 0;
	for (const row of rows) {
		const value = row[key];
		const weight = row.calls as number;
		if (typeof value === "number" && weight > 0) {
			weightedSum += value * weight;
			totalWeight += weight;
		}
	}
	return totalWeight > 0 ? weightedSum / totalWeight : null;
}

// The tile above this table says "Model calls", so it reads the call count —
// `totalMessages` now counts what people actually wrote and would understate
// this table's own Total row by every background call in the period.
const modelCallsTotal = $derived(effectiveSystem?.modelCalls ?? 0);
const modelTokensTotal = $derived(effectiveSystem?.totalTokens ?? 0);
const modelCostTotal = $derived(sumRows(allModelRows, "cost"));
const modelFirstTokenP50Agg = $derived(
	weightedMeanMs(allModelRows, "firstTokenP50"),
);
const modelFirstTokenP90Agg = $derived(
	weightedMeanMs(allModelRows, "firstTokenP90"),
);
const overviewFirstTokenP50 = $derived(weightedMeanMs(overviewModelRows, "firstTokenP50"));
const overviewFirstTokenP90 = $derived(weightedMeanMs(overviewModelRows, "firstTokenP90"));
const activeModelsCount = $derived(
	allModelRows.filter((row) => row.status === "active").length,
);
const configuredModelsCount = $derived(
	allModelRows.filter((row) => row.status !== "removed").length,
);

const modelCostPoints = $derived(
	[...activeModelRows, ...(showRetired ? retiredModelRows : [])]
		.filter((row) => Number(row.cost) > 0)
		.sort((a, b) => Number(b.cost) - Number(a.cost))
		.map((row) => ({ label: String(row.model), value: Number(row.cost) })),
);

const modelCostSegments = $derived(providerCostSegments(effectiveSystem?.byProvider ?? []));

// ---- Tools & latency (Analytics overhaul, frontend half) ---------------
// Three admin-only cards honouring the same User/Provider/Model filters as
// the Usage by model tab — see `effectiveData` above.
const TOP_N = 10;

function showAllFooterLabel(shownCount: number, totalCount: number): string {
	return `${$t("analytics.showingOfTotal", { shown: formatNum(shownCount), total: formatNum(totalCount) })} · ${$t(
		"analytics.viewAllCount",
		{ total: formatNum(totalCount) },
	)}`;
}

// $derived, like modelColumns above: a plain const would freeze the labels
// at mount and leave them in the previous language after an in-app switch.
const toolsColumns = $derived<TableColumn[]>([
	{ key: "tool", label: $t("analytics.tool"), type: "text" },
	{ key: "calls", label: $t("analytics.calls"), type: "number" },
	{ key: "failedPct", label: $t("analytics.failedPercent"), type: "number" },
	{ key: "cachedPct", label: $t("analytics.cachedPercent"), type: "number" },
	{ key: "p50", label: $t("analytics.durationP50"), type: "number" },
]);

function percentOf(part: number, total: number): number {
	return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

const toolsRows = $derived<TableRow[]>(
	(effectiveData?.tools ?? []).map((tool) => ({
		tool: tool.name,
		calls: tool.calls,
		failedPct: percentOf(tool.failed, tool.calls),
		cachedPct: percentOf(tool.cached, tool.calls),
		p50: tool.p50DurationMs,
	})),
);
const toolsShowAllLabel = $derived(
	showAllFooterLabel(Math.min(TOP_N, toolsRows.length), toolsRows.length),
);

function kindLabel(kind: unknown): string {
	if (kind === "composer_command") return $t("analytics.kindCommand");
	if (kind === "skill_use") return $t("analytics.kindSkill");
	if (kind === "regenerate") return $t("analytics.kindRegenerate");
	if (kind === "edit_resend") return $t("analytics.kindEditResend");
	return $t("analytics.kindClick");
}

const commandsColumns = $derived<TableColumn[]>([
	{ key: "name", label: $t("analytics.name"), type: "text" },
	{ key: "kind", label: $t("analytics.kind"), type: "text" },
	{ key: "uses", label: $t("analytics.uses"), type: "number" },
]);

const commandsRows = $derived<TableRow[]>(
	(effectiveData?.commandsAndSkills ?? []).map((entry) => ({
		name: entry.name,
		kind: entry.kind,
		uses: entry.count,
	})),
);
const commandsShowAllLabel = $derived(
	showAllFooterLabel(Math.min(TOP_N, commandsRows.length), commandsRows.length),
);

const latencyColumns = $derived<TableColumn[]>([
	{ key: "bucket", sortKey: "order", sortType: "number", label: $t("analytics.promptBucket"), type: "text" },
	{ key: "turns", label: $t("analytics.turns"), type: "number" },
	{ key: "p50", label: $t("analytics.firstTokenP50"), type: "number" },
	{ key: "p90", label: $t("analytics.firstTokenP90"), type: "number" },
	{
		key: "reasoningMedian",
		label: $t("analytics.reasoningTokensMedian"),
		type: "number",
	},
]);

const latencyRows = $derived((effectiveData?.latencyByPromptBucket ?? []).map((row) => ({
	bucket: row.bucket,
	order: PROMPT_TOKEN_BUCKETS.indexOf(row.bucket),
	turns: row.n,
	p50: row.firstTokenP50Ms,
	p90: row.firstTokenP90Ms,
	reasoningMedian: row.reasoningTokensMedian,
})).sort((a, b) => a.order - b.order));
const latencyPoints = $derived(latencyRows.map(({bucket, p50, p90}) => ({
	label: bucket,
	value: p50,
	additional: [p90],
})));
const toolCalls = $derived(sumRows(toolsRows, "calls"));
const toolPercent = $derived(new Intl.NumberFormat(intlLocale($uiLanguage), {
	style: "percent",
	maximumFractionDigits: 1,
}));
const toolTotals = $derived((effectiveData?.tools ?? []).reduce((total, tool) => ({
	failed: total.failed + tool.failed,
	cached: total.cached + tool.cached,
}), {failed: 0, cached: 0}));

// Every bucket is always present in the read model (n: 0 when empty), so
// "has data" means a turn landed in some bucket — a non-empty row list is
// always true here and would render five rows of em-dashes in place of the
// empty state.
const hasLatencyData = $derived(latencyRows.some((row) => row.turns > 0));

// ---- Parallel API ------------------------------------------------------

// The free monthly allowance (Slice B). "$X of $Y used" counts the month's
// LIST price against the allowance — that is what the allowance absorbs —
// while the reset line's "$Z" is what users were actually charged.
const parallelUsd = $derived(
	new Intl.NumberFormat(intlLocale($uiLanguage), {
		style: "currency",
		currency: "USD",
		currencyDisplay: "narrowSymbol",
		minimumFractionDigits: 2,
		maximumFractionDigits: 6,
	}),
);
const parallelAllowance = $derived(parallel?.allowance);
const parallelAllowanceUsedUsd = $derived(
	(parallelAllowance?.monthListMicros ?? 0) / 1_000_000,
);
const parallelAllowanceUsd = $derived(
	(parallelAllowance?.allowanceMicros ?? 0) / 1_000_000,
);
const parallelAllowanceLabel = $derived($t("analytics.parallelAllowanceOf", {
	allowance: parallelUsd.format(parallelAllowanceUsd),
}));
const parallelMonthChargedUsd = $derived(
	(parallelAllowance?.monthBilledMicros ?? 0) / 1_000_000,
);
// An allowance of zero absorbs nothing, so the bar reads full rather than
// empty — a bar at 0% next to "of $0.00 free allowance used" would look like
// headroom that does not exist. A very large allowance clamps the other way.
const parallelAllowancePercent = $derived.by(() => {
	const allowanceMicros = parallelAllowance?.allowanceMicros ?? 0;
	if (allowanceMicros <= 0) return 100;
	const used = (parallelAllowance?.monthListMicros ?? 0) / allowanceMicros;
	return Math.min(100, Math.max(0, used * 100));
});
// "1 <Month>" is the month AFTER the one being metered: the allowance resets
// on the 1st of the next calendar month.
const parallelAllowanceResetMonth = $derived.by(() => {
	const month = parallelAllowance?.month;
	if (!month) return "";
	const [year, monthNumber] = month.split("-").map(Number);
	if (!year || !monthNumber) return "";
	return new Date(year, monthNumber, 1).toLocaleDateString(
		intlLocale($uiLanguage),
		{ month: "long" },
	);
});
const parallelFreeUsd = $derived(
	(parallel?.monthRows ?? []).reduce((sum, row) => sum + row.freeMicros, 0) /
		1_000_000,
);

const parallelHistory = $derived(system?.history?.parallel ?? parallel);
const parallelChartPoints = $derived(
	monthlyChartPoints(parallelHistory?.monthly ?? [], (month) => ({
		label: formatMonthShort(month.month),
		value: month.turboCalls,
		additional: [month.extractCalls, month.imageCalls ?? 0],
		current: month.month === currentMonth,
	})),
);

const parallelColumns = $derived<TableColumn[]>([
	{ key: "month", sortKey: "monthKey", label: $t("analytics.month"), type: "text" },
	{ key: "turbo", label: $t("analytics.turbo"), type: "number" },
	{ key: "extract", label: $t("analytics.extract"), type: "number" },
	{ key: "images", label: $t("analytics.imageSearches"), type: "number" },
	{
		key: "calls",
		label: $t("analytics.parallelMonthlyBreakdownCalls"),
		type: "number",
	},
	{ key: "free", label: $t("analytics.parallelFreeUsage"), type: "usd" },
	{ key: "counted", label: $t("analytics.parallelCountedCost"), type: "usd" },
]);

// The per-tool counts and the allowance arithmetic are both derived from
// the same walk over the month's rows, so the two lists share a month key.
const parallelMonthlyByMonth = $derived(
	new Map((parallelHistory?.monthly ?? []).map((entry) => [entry.month, entry])),
);

const parallelRows = $derived<TableRow[]>(
	(parallelHistory?.monthRows ?? []).map((row) => ({
		month: formatMonthLong(row.month),
		monthKey: row.month,
		turbo: parallelMonthlyByMonth.get(row.month)?.turboCalls ?? 0,
		extract: parallelMonthlyByMonth.get(row.month)?.extractCalls ?? 0,
		images: parallelMonthlyByMonth.get(row.month)?.imageCalls ?? 0,
		calls: row.calls,
		free: row.freeMicros / 1_000_000,
		counted: row.billedMicros / 1_000_000,
	})),
);

const parallelTotalRow = $derived<TableRow>({
	month: $t("analytics.total"),
	turbo: sumRows(parallelRows, "turbo"),
	extract: sumRows(parallelRows, "extract"),
	images: sumRows(parallelRows, "images"),
	calls: sumRows(parallelRows, "calls"),
	free: sumRows(parallelRows, "free"),
	counted: sumRows(parallelRows, "counted"),
});

// ---- By user -----------------------------------------------------------
// "Messages" and "Conversations" are what the PERSON wrote (rows in
// `messages` with role = 'user', and the conversations carrying at least
// one); "Model calls" is what the platform billed against them, background
// calls included. The two used to be one column, which is why an owner who
// had typed a couple of dozen things was told they had sent hundreds — both
// are shown now, named apart, so neither can be misread as the other.
// $derived, like modelColumns above: a plain const would freeze the labels
// at mount and leave them in the previous language after an in-app switch.
const userColumns = $derived<TableColumn[]>([
	{ key: "user", label: $t("analytics.user"), type: "text" },
	{ key: "messages", label: $t("analytics.messages"), type: "number" },
	{
		key: "conversations",
		label: $t("analytics.conversations"),
		type: "number",
	},
	{ key: "modelCalls", label: $t("analytics.modelCalls"), type: "number" },
	{ key: "tokens", label: $t("analytics.totalTokens"), type: "tokens" },
	{ key: "cost", label: $t("analytics.cost"), type: "usd" },
]);

const userRows = $derived<TableRow[]>(
	perUserRows.map((row) => ({
		user: row.displayName || row.email,
		email: row.email,
		messages: row.messageCount,
		conversations: row.conversationCount,
		// Calls, not messages: the column that says so is the only one allowed
		// to carry this number.
		modelCalls: row.modelCalls,
		tokens: row.totalTokens ?? 0,
		cost: row.totalCostUsd,
	})),
);

const userChartPoints = $derived(
	[...perUserRows].filter((row) => row.messageCount > 0)
		.sort((a, b) => b.messageCount - a.messageCount)
		.slice(0, 10)
		.map((row) => ({
			label: row.displayName || row.email,
			value: row.messageCount,
			additional: [row.conversationCount],
		})),
);

async function toggleExcludedUser(userId: string) {
	if (!onExcludedUsersChange) return;
	const next = excludedUserIds.includes(userId)
		? excludedUserIds.filter((id) => id !== userId)
		: [...excludedUserIds, userId];
	excludedUsersSaveState = "saving";
	if (excludedUsersSaveTimer) {
		clearTimeout(excludedUsersSaveTimer);
		excludedUsersSaveTimer = null;
	}
	try {
		await onExcludedUsersChange(next);
		excludedUsersSaveState = "saved";
		excludedUsersSaveTimer = setTimeout(() => {
			excludedUsersSaveState = "idle";
		}, 2000);
	} catch {
		excludedUsersSaveState = "error";
		excludedUsersSaveTimer = setTimeout(() => {
			excludedUsersSaveState = "idle";
		}, 3000);
	}
}
</script>

{#if analyticsLoading && !analyticsData}
	<div class="flex items-center justify-center py-16 text-text-muted">{$t('analytics.loadingAnalytics')}</div>
{:else if displayError}
	<div data-kit class="card">
		<p class="text-danger text-sm">{displayError}</p>
		<button class="btn-secondary mt-3" onclick={retry}>{$t('analytics.retry')}</button>
	</div>
{:else if analyticsData && system}
	<!-- Keep filters on the two panes that use the filtered read model. -->
	{#snippet systemFilters()}
		<select
			class="system-analytics-filter"
			aria-label={$t('analytics.user')}
			bind:value={filterUserId}
		>
			<option value="">{$t('analytics.allUsers')}</option>
			{#each allUsers as user (user.id)}
				<option value={user.id}>{user.name || user.email}</option>
			{/each}
		</select>
		<select
			class="system-analytics-filter"
			aria-label={$t('analytics.provider')}
			bind:value={filterProviderId}
		>
			<option value="">{$t('analytics.allProviders')}</option>
			{#each providerOptions as provider (provider.id)}
				<option value={provider.id}>{provider.name}</option>
			{/each}
		</select>
		<select
			class="system-analytics-filter"
			aria-label={$t('analytics.model')}
			bind:value={filterModelId}
		>
			<option value="">{$t('analytics.allModels')}</option>
			{#each modelOptions as model (model.id)}
				<option value={model.id}>{model.name}</option>
			{/each}
		</select>
		{#if activeTab === "byModel"}
			<label class="flex items-center gap-1.5 text-[0.8rem] text-text-muted">
				<input type="checkbox" bind:checked={showRetired} class="h-3.5 w-3.5 rounded border-border text-accent focus:ring-accent" />
				{$t('analytics.showRetired')}
			</label>
		{/if}
		{#if filteredLoading}
			<span class="text-[0.8rem] text-text-muted" role="status">{$t('analytics.loadingAnalytics')}</span>
		{/if}
	{/snippet}

	{#snippet modelCell(row: TableRow)}
		<span class="inline-flex min-w-0 max-w-full items-center gap-2">
			<ModelIcon iconUrl={row.iconUrl as string | null} displayName={String(row.model ?? '')} size={20} />
			<span class="truncate text-text-primary">{row.model}</span>
		</span>
	{/snippet}
	{#snippet statusCell(row: TableRow)}
		{#if row.status}
			<span class="status-pill {statusPillClass(row.status)}">{statusLabel(row.status)}</span>
		{/if}
	{/snippet}
	{#snippet msCell(_row: TableRow, value: unknown)}
		{value == null ? '—' : formatMs(value as number)}
	{/snippet}
	{#snippet mutedMsCell(_row: TableRow, value: unknown)}
		<span class="text-text-muted">{value == null ? '—' : formatMs(value as number)}</span>
	{/snippet}
	{#snippet mutedNumberCell(_row: TableRow, value: unknown)}
		<span class="text-text-muted">{value == null ? '—' : formatNum(value as number)}</span>
	{/snippet}

	<section data-kit class="analytics-system" aria-label={paneLabel}>
		<header class="block-head analytics-header">
			<div>
				<h2 class="section-heading">{paneLabel}</h2>
				{#if activeTab === "overview"}
					<p class="block-note">{$t("analytics.systemAnalyticsDescription")}</p>
				{/if}
			</div>
			<PeriodNav includeCurrent months={months} selected={selectedSystemMonth} onChange={onMonth} />
		</header>
		{#if filtersApplyToActiveTab}
			<div class="system-analytics-filters">{@render systemFilters()}</div>
		{/if}

		{#if activeTab === 'overview'}
			<div id="system-analytics-overview-panel" class="analytics-pane">
				<div class="system-analytics-headline">
					<Stat variant="headline" value={formatUsd(system.totalCostUsd)} label={heroLabel} comparison={systemComparison} />
					{#if costSegments.some(({ value }) => value > 0)}
						<Meter segments={costSegments} small />
						<Legend inline items={costSegments.filter(({ value }) => value > 0).map(({ label, value, color }) => ({ label, value: formatUsd(value), color }))} />
					{/if}
				</div>
				<div class="overview-tiles">
					<StatRow>
						<Stat variant="tile" value={formatNum(system.totalMessages)} label={$t('analytics.totalMessages')} />
						<Stat
							variant="tile" value={formatCompactNumber(system.totalTokens, $uiLanguage)}
							label={$t('analytics.totalTokens')}
						/>
						<Stat
							variant="tile" value={formatNum(parallelTotalCalls)}
							label={$t('analytics.webCalls')}
							comparison={parallel
								? `${formatNum(parallel.totalTurboCalls)} ${$t('analytics.turbo')} · ${formatNum(parallel.totalExtractCalls)} ${$t('analytics.extract')} · ${formatNum(parallel.totalImageCalls)} ${$t('analytics.imageSearches')}`
								: undefined}
						/>
						<Stat variant="tile" value={formatNum(system.totalConversations ?? 0)} label={$t('analytics.totalConversations')} />
						<!-- Two tiles the Overview was missing: an admin should not have to
						     open a second tab to learn whether the server is slow. -->
						<Stat
							variant="tile" value={`${formatNum(system.totalUsers)} / ${formatNum(configuredAccountCount)}`}
							label={$t('analytics.activeUsers')}
						/>
						<Stat
							variant="tile" value={formatMs(overviewFirstTokenP50)}
							label={$t('analytics.firstTokenMedian')}
							comparison={`${$t('analytics.firstTokenP90')} ${formatMs(overviewFirstTokenP90)}`}
						/>
					</StatRow>
				</div>
				<DataChart
					points={monthlyCostPoints}
					title={$t("analytics.monthlyCost")}
					description={chartKeyboard}
					emptyLabel={$t("analytics.noData")}
					formatValue={formatUsd}
					note={monthlyCostPoints.some(({current}) => current) ? $t("analytics.currentPeriodSolid") : undefined}
				/>
				{#if overviewActiveModelRows.length > 0}
					<h3 class="block-title">
						{$t('analytics.usageByModelPeriod', {
							period: periodLabel,
						})}
					</h3>
					{#snippet overviewModelCell(row: TableRow)}
						<span class="inline-flex min-w-0 max-w-full items-center gap-2">
							<ModelIcon iconUrl={row.iconUrl as string | null} displayName={String(row.model ?? '')} size={20} />
							<span class="truncate text-text-primary">{row.model}</span>
						</span>
					{/snippet}
					<DataTable
						columns={overviewModelColumns}
						rows={overviewActiveModelRows}
						initialSort={{ key: 'cost', dir: 'desc' }}
						totalRow={overviewModelTotalRow}
						cells={{ model: overviewModelCell }}
					/>
				{/if}
			</div>
		{:else if activeTab === 'byModel'}
			<div id="system-analytics-bymodel-panel" class="analytics-pane">
				<div class="system-analytics-headline">
					<Stat variant="headline" value={formatUsd(modelCostTotal)} label={heroLabel} comparison={modelComparison} />
					{#if modelCostSegments.length > 0}
						<Meter segments={modelCostSegments} small />
						<Legend inline items={modelCostSegments.map((item) => ({...item, value: formatUsd(item.value)}))} />
					{/if}
				</div>
				<StatRow>
					<Stat variant="tile" value={formatNum(modelCallsTotal)} label={$t('analytics.modelCalls')} />
					<Stat variant="tile" value={formatCompactNumber(modelTokensTotal, $uiLanguage)} label={$t('analytics.totalTokens')} />
					<Stat variant="tile" value={formatMs(modelFirstTokenP50Agg)} label={$t('analytics.firstTokenMedian')} />
					<Stat variant="tile" value={formatMs(modelFirstTokenP90Agg)} label={$t('analytics.firstTokenP90')} />
					<Stat variant="tile" value={`${formatNum(activeModelsCount)} / ${formatNum(configuredModelsCount)}`} label={$t('analytics.modelsActiveConfigured')} />
				</StatRow>
				<DataChart
					points={modelCostPoints}
					horizontal
					title={$t("admin.analytics.costByModel")}
					description={chartKeyboard}
					emptyLabel={$t("admin.analytics.noCostData")}
					formatValue={formatUsd}
				/>
				<h3 class="block-title">{$t("analytics.usageByModelPeriod", {period: periodLabel})}</h3>
				<div class="mt-5">
					{#if activeModelRows.length > 0}
						<DataTable
							columns={modelColumns}
							dense
							rows={activeModelRows}
							initialSort={{ key: 'cost', dir: 'desc' }}
							filterable
							filterKeys={['model', 'provider']}
							filterPlaceholder={$t('analytics.filterModels')}
							totalRow={modelTotalRow}
							cells={{
								model: modelCell,
								status: statusCell,
								firstTokenP50: msCell,
								firstTokenP90: mutedMsCell,
								generationP50: msCell,
								reasoningTokens: mutedNumberCell,
							}}
						/>
					{:else}
						<div class="py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
					{/if}
				</div>
				{#if showRetired && retiredModelRows.length > 0}
					<div class="mt-6">
						<h3 class="block-title mb-3">{$t('analytics.retiredGroupLabel')}</h3>
						<DataTable
							columns={modelColumns}
							dense
							rows={retiredModelRows}
							initialSort={{ key: 'cost', dir: 'desc' }}
							cells={{
								model: modelCell,
								status: statusCell,
								firstTokenP50: msCell,
								firstTokenP90: mutedMsCell,
								generationP50: msCell,
								reasoningTokens: mutedNumberCell,
							}}
						/>
					</div>
				{/if}
			</div>
		{:else if activeTab === 'toolsLatency'}
			<div id="system-analytics-toolslatency-panel" class="analytics-pane">
				<Stat variant="headline" value={formatMs(modelFirstTokenP50Agg)} label={$t("analytics.firstTokenMedian")}
					comparison={`${$t("analytics.firstTokenP90")} ${formatMs(modelFirstTokenP90Agg)}`} />
				<StatRow>
					<Stat variant="tile" value={formatNum(toolCalls)} label={$t("analytics.calls")} />
					<Stat variant="tile" value={toolPercent.format(toolCalls > 0 ? toolTotals.failed / toolCalls : 0)} label={$t("analytics.failedPercent")} />
					<Stat variant="tile" value={toolPercent.format(toolCalls > 0 ? toolTotals.cached / toolCalls : 0)} label={$t("analytics.cachedPercent")} />
					<Stat variant="tile" value={formatNum(sumRows(commandsRows, "uses"))} label={$t("analytics.uses")} />
				</StatRow>
				<DataChart
					points={latencyPoints}
					series={[$t("analytics.firstTokenP50"), $t("analytics.firstTokenP90")]}
					title={$t("admin.analytics.firstTokenBySize")}
					description={chartKeyboard}
					emptyLabel={$t("analytics.noData")}
					formatValue={formatMs}
				/>
				<section class="analytics-block"><h3 class="block-title">{$t('analytics.tools')}</h3>
					{#if toolsRows.length > 0}
						{#snippet toolCell(_row: TableRow, value: unknown)}
							<span class="font-mono text-[0.8rem] text-text-primary">{value}</span>
						{/snippet}
						{#snippet percentCell(_row: TableRow, value: unknown)}
							<span>{toolPercent.format(Number(value) / 100)}</span>
						{/snippet}
						<DataTable
							columns={toolsColumns}
							rows={toolsRows}
							initialSort={{ key: 'calls', dir: 'desc' }}
							maxRows={TOP_N}
							showAllLabel={toolsShowAllLabel}
							showFewerLabel={$t('analytics.showFewer')}
							cells={{ tool: toolCell, failedPct: percentCell, cachedPct: percentCell }}
						/>
					{:else}
						<div class="py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
					{/if}
				</section>

				<div class="mt-4">
					<section class="analytics-block"><h3 class="block-title">{$t('analytics.commandsSkillsActions')}</h3>
						{#if commandsRows.length > 0}
							{#snippet kindCell(row: TableRow)}
								<span class="kind-pill">{kindLabel(row.kind)}</span>
							{/snippet}
							<DataTable
								columns={commandsColumns}
								rows={commandsRows}
								initialSort={{ key: 'uses', dir: 'desc' }}
								maxRows={TOP_N}
								showAllLabel={commandsShowAllLabel}
								showFewerLabel={$t('analytics.showFewer')}
								cells={{ kind: kindCell }}
							/>
						{:else}
							<div class="py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
						{/if}
					</section>
				</div>

				<div class="mt-4">
					<section class="analytics-block"><h3 class="block-title">{$t('analytics.latencyByPromptSize')}</h3>
						{#if hasLatencyData}
							<DataTable
								label={$t("analytics.latencyByPromptSize")}
								columns={latencyColumns}
								rows={latencyRows}
								initialSort={{ key: 'bucket', dir: 'asc' }}
								cells={{ p50: mutedMsCell, p90: mutedMsCell }}
							/>
						{:else}
							<div class="py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
						{/if}
					</section>
				</div>
			</div>
		{:else if activeTab === 'parallel' && parallel}
			<div id="system-analytics-parallel-panel" class="analytics-pane">
				{#if parallelAllowance}
					<div class="parallel-meter" data-testid="parallel-allowance-meter">
						<div class="parallel-meter-line">
							<div class="parallel-meter-used"><Stat variant="headline" value={parallelUsd.format(parallelAllowanceUsedUsd)}
								label={parallelAllowanceLabel} /></div>
							<span class="parallel-meter-reset">
								{$t('analytics.parallelAllowanceResets', {
									month: parallelAllowanceResetMonth,
									charged: parallelUsd.format(parallelMonthChargedUsd),
								})}
							</span>
						</div>
						<div class="parallel-meter-track">
							<div
								class="parallel-meter-fill"
								style:width={`${parallelAllowancePercent}%`}
								data-testid="parallel-allowance-fill"
							></div>
						</div>
					</div>
				{:else}
					<Stat variant="headline" value={parallelUsd.format(parallelCostUsd)} label={$t("analytics.parallelCost")} />
				{/if}
				<StatRow>
					<Stat variant="tile" value={formatNum(parallel.totalTurboCalls)} label={$t('analytics.turboSearches')} />
					<Stat variant="tile" value={formatNum(parallel.totalExtractCalls)} label={$t('analytics.extractFetches')} />
					<Stat variant="tile" value={formatNum(parallel.totalImageCalls)} label={$t('analytics.imageSearches')} />
					<Stat variant="tile" value={parallelUsd.format(parallelCostUsd + parallelFreeUsd)} label={$t('analytics.parallelCost')} />
					<Stat variant="tile" value={formatNum(parallelTotalCalls)} label={$t('analytics.totalCalls')} />
					<Stat
						variant="tile" value={parallelUsd.format(parallelCostUsd)}
						label={$t('analytics.parallelCountedAsCost')}
					/>
				</StatRow>
				<DataChart
					points={parallelChartPoints}
					series={[$t("analytics.turbo"), $t("analytics.extract"), $t("analytics.imageSearches")]}
					title={$t("analytics.parallelUsage")}
					description={chartKeyboard}
					emptyLabel={$t("analytics.noData")}
					formatValue={formatNum}
				/>

				{#if pictureMonth}
					<PictureSearchAnalytics data={pictureMonth} currency={parallelUsd} trackingSince={parallel.pictureTrackingSince}
						currentAllowance={pictureMonth.month === parallelAllowance?.month ? parallelAllowance?.allowanceMicros : undefined} />
				{/if}

				{#if parallelRows.length > 0}
					<div class="mt-4">
						<section class="analytics-block"><h3 class="block-title">{$t('analytics.monthlyBreakdown')}</h3>
							<DataTable
								columns={parallelColumns}
								rows={parallelRows}
								label={$t('analytics.monthlyBreakdown')}
								initialSort={{ key: 'month', dir: 'desc' }}
								totalRow={parallelTotalRow}
							/>
						</section>
					</div>
				{/if}
			</div>
		{:else if activeTab === 'parallel'}
			<p class="text-text-muted">{$t('analytics.noData')}</p>
		{:else if activeTab === 'byUser'}
			<div id="system-analytics-byuser-panel" class="analytics-pane">
				<Stat variant="headline" value={formatNum(sumRows(userRows, "messages"))} label={$t("analytics.messagesSent")} comparison={periodLabel} />
				<StatRow>
					<Stat variant="tile" value={formatNum(sumRows(userRows, "conversations"))} label={$t("analytics.conversations")} />
					<Stat variant="tile" value={formatNum(sumRows(userRows, "modelCalls"))} label={$t("analytics.modelCalls")} />
					<Stat variant="tile" value={formatCompactNumber(sumRows(userRows, "tokens"), $uiLanguage)} label={$t("analytics.totalTokens")} />
					<Stat variant="tile" value={formatUsd(sumRows(userRows, "cost"))} label={$t("totalCost")} />
				</StatRow>
				<DataChart
					points={userChartPoints}
					horizontal
					series={[$t("analytics.chartMessages"), $t("analytics.chartConversations")]}
					title={$t("admin.analytics.messagesByPerson")}
					description={chartKeyboard}
					emptyLabel={$t("analytics.noData")}
					formatValue={formatNum}
				/>
				<section>
					<h3 class="block-title">{$t("analytics.perUserBreakdown")}</h3>
					{#if perUserRows.length > 0}
						<DataTable
							columns={userColumns}
							rows={userRows}
							initialSort={{ key: 'messages', dir: 'desc' }}
							filterable
							filterKeys={['user', 'email']}
							filterPlaceholder={$t('analytics.filterUsers')}
						/>
					{:else}
						<div class="py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
					{/if}
				</section>

				{#if allUsers.length > 0}
					<div class="mt-4">
						<section class="analytics-block">
							<div class="mb-3 flex items-center justify-between">
								<h3 class="text-[0.9375rem] font-semibold text-text-primary">{$t('analytics.excludedUsers')}</h3>
								{#if excludedUsersSaveState !== 'idle'}
									<span
										role="status"
										class="text-[0.8rem] font-medium"
										class:text-success={excludedUsersSaveState === 'saved'}
										class:text-danger={excludedUsersSaveState === 'error'}
										class:text-text-muted={excludedUsersSaveState === 'saving'}
									>
										{#if excludedUsersSaveState === 'saving'}
											{$t('analytics.saving')}
										{:else if excludedUsersSaveState === 'saved'}
											{$t('analytics.saved')}
										{:else if excludedUsersSaveState === 'error'}
											{$t('analytics.saveFailed')}
										{/if}
									</span>
								{/if}
							</div>
							<p class="mb-3 text-[0.8rem] text-text-muted">{$t('analytics.excludedUsersDescription')}</p>
							<div class="grid grid-cols-1 gap-1 sm:grid-cols-2">
								{#each allUsers as user}
									{@const excluded = excludedUserIds.includes(user.id)}
									<label class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors duration-150 hover:bg-surface-page focus-within:bg-surface-page">
										<input
											type="checkbox"
											checked={excluded}
											oninput={() => toggleExcludedUser(user.id)}
											disabled={excludedUsersSaveState === "saving"}
											class="h-4 w-4 shrink-0 rounded border-border text-accent focus:ring-accent"
										/>
										<span class="min-w-0 wrap-anywhere"><span class="cell-name">{user.name || user.email}</span>{#if user.name}<span class="cell-sub">{user.email}</span>{/if}</span>
									</label>
								{/each}
							</div>
						</section>
					</div>
				{/if}
			</div>
		{/if}
	</section>
{:else}
	<div data-kit class="card py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
{/if}

<style>
	.analytics-system { --text-xs: 0.78125rem; }
	.analytics-system, .analytics-pane { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; gap: var(--space-lg); }
	.analytics-pane > *, .block-head > * { min-width: 0; }
	.overview-tiles :global(.stat-row) { --cols: 3; }
	@media (max-width: 640px) {
		.overview-tiles :global(.stat-row) { --cols: 2; }
		.analytics-header > :global(.period-nav) { width: 100%; }
	}
	.analytics-block { display: grid; gap: var(--space-sm); min-width: 0; }
	.system-analytics-headline { display: grid; gap: var(--space-sm); }
	.system-analytics-filters { display: flex; flex-wrap: wrap; gap: var(--space-sm); }
	.system-analytics-filter {
		min-width: 0;
		max-width: 100%;
		min-height: 2.75rem;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--surface-page);
		color: var(--text-primary);
		font-size: 0.8rem;
		padding: 0.35rem 0.6rem;
	}
	.status-pill, .kind-pill {
		display: inline-block;
		padding: 1px 8px;
		border-radius: var(--radius-full);
		font-size: 0.8rem;
		font-weight: 600;
	}
	:global(.status-pill--active) {
		color: var(--success);
		background: color-mix(in srgb, var(--success) 16%, transparent);
	}
	:global(.status-pill--disabled) { color: var(--text-muted); background: var(--surface-hover); }
	:global(.status-pill--removed) {
		color: var(--danger);
		background: color-mix(in srgb, var(--danger) 16%, transparent);
	}
	.kind-pill {
		color: var(--text-secondary);
		background: var(--surface-page);
		border: 1px solid var(--border-default);
	}
	.parallel-meter-line { display: grid; gap: var(--space-xs); }
	.parallel-meter-reset { color: var(--text-muted); font-size: 0.8rem; }
	.parallel-meter-track {
		height: 6px;
		border-radius: 999px;
		background: var(--border-default);
		overflow: hidden;
		margin-top: var(--space-sm);
	}
	.parallel-meter-fill { height: 100%; border-radius: 999px; background: var(--chart-1); }
</style>
