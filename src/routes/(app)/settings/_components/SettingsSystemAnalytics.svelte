<script lang="ts">
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import PageSwitcher from "$lib/components/ui/PageSwitcher.svelte";
import { uiLanguage } from "$lib/stores/settings";
import { intlLocale } from "$lib/utils/locale";
import {
	AnalyticsCard,
	AnalyticsChart,
	DataChart,
	Legend,
	Meter,
	PeriodNav,
	SERIES,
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
	formatCurrencyUsd,
	monthlyChartPoints,
} from "./analytics/chassis-math";
import { t } from "$lib/i18n";
import {
	type AnalyticsResponse,
	fetchAnalytics,
} from "$lib/client/api/settings";

// Everyday-screens redesign: the system view sits on the same chassis as the
// personal one (hero number, split bar, tiles, gridded column chart, model
// table with a pinned Total), and gains the two Overview tiles it was missing —
// active users against configured, and the first-token median with its p90 —
// rather than making an admin open a second tab to learn whether the server is
// slow. ADMIN-GATED by its host (rendered only under the admin-only
// Administration tab) — contains NO personal content. Every tab, filter and
// metric is kept, and the prop interface is unchanged so the parent wiring
// (month change reloads via onSystemMonthChange; excluded-users persists via
// onExcludedUsersChange) keeps working.
let {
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

type SystemTab =
	| "overview"
	| "byModel"
	| "toolsLatency"
	| "parallel"
	| "byUser";
let activeTab = $state<SystemTab>("overview");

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
const displayError = $derived(analyticsError || filteredError);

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

const tabItems = $derived([
	{
		id: "overview",
		label: $t("analytics.overview"),
		tabId: "system-analytics-overview-tab",
		panelId: "system-analytics-overview-panel",
	},
	{
		id: "byModel",
		label: $t("analytics.usageByModel"),
		tabId: "system-analytics-bymodel-tab",
		panelId: "system-analytics-bymodel-panel",
	},
	{
		id: "toolsLatency",
		label: $t("analytics.toolsAndLatency"),
		tabId: "system-analytics-toolslatency-tab",
		panelId: "system-analytics-toolslatency-panel",
	},
	...(parallel
		? [
				{
					id: "parallel",
					label: $t("analytics.parallelApi"),
					tabId: "system-analytics-parallel-tab",
					panelId: "system-analytics-parallel-panel",
				},
			]
		: []),
	{
		id: "byUser",
		label: $t("analytics.byUser"),
		tabId: "system-analytics-byuser-tab",
		panelId: "system-analytics-byuser-panel",
	},
]);

function modelDisplayName(key: string): string {
	return modelNames[key] ?? key;
}

function modelIconUrl(key: string | null | undefined): string | null {
	return key ? (modelIcons[key] ?? null) : null;
}

// Money, everywhere, to two places: `$0.0042` reads as a bug.
const formatUsd = formatCurrencyUsd;

// Admin-only, but an admin has an interface language like anyone else, and
// this pane's labels around these numbers are already translated — a
// Hungarian heading over an American date is the mismatch, not the fix.
// The formatter is $derived rather than module-level so it follows a
// language change without a reload.
const numberFmt = $derived(new Intl.NumberFormat(intlLocale($uiLanguage)));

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
// The hero is the sum of LLM spend and Parallel spend; the bar shows the
// proportion and the legend names both halves with their amounts, so the hero
// explains itself instead of needing a second card.
const costSegments = $derived<CostSegmentInput[]>(
	parallel
		? [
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
			]
		: [],
);

// The comparison line the personal view has always had, now on both sides.
// The previous month is found by its key, not by its neighbour in the array —
// see findPreviousMonth.
const systemComparison = $derived.by(() => {
	const monthly = system?.monthly ?? [];
	if (!selectedSystemMonth || monthly.length === 0) return "";
	const current = monthly.find((m) => m.month === selectedSystemMonth);
	const previous = findPreviousMonth(monthly, selectedSystemMonth);
	if (!(current && previous)) return "";
	const delta = buildComparisonDelta(
		current.totalCostUsd,
		previous.totalCostUsd,
	);
	if (!delta) return "";
	return $t("analytics.comparisonVsMonth", {
		direction:
			delta.direction === "up" ? "↑" : delta.direction === "down" ? "↓" : "→",
		percent: delta.percent,
		month: formatMonthLong(previous.month),
	});
});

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
		: $t("analytics.estimatedCostThisMonth"),
);

// Monthly cost, on the shared chart chassis: same grid, same emphasised
// endpoint, different series.
const monthlyCostPoints = $derived(
	monthlyChartPoints(system?.monthly ?? [], (m) => ({
		label: formatMonthShort(m.month),
		value: m.totalCostUsd,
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
	if (status === "disabled") return "status-pill status-pill--disabled";
	if (status === "removed") return "status-pill status-pill--removed";
	return "status-pill status-pill--active";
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
const modelCostTotal = $derived(effectiveSystem?.totalCostUsd ?? 0);
const modelFirstTokenP50Agg = $derived(
	weightedMeanMs(allModelRows, "firstTokenP50"),
);
const modelFirstTokenP90Agg = $derived(
	weightedMeanMs(allModelRows, "firstTokenP90"),
);
const activeModelsCount = $derived(
	allModelRows.filter((row) => row.status === "active").length,
);
const configuredModelsCount = $derived(
	allModelRows.filter((row) => row.status !== "removed").length,
);

// ---- Tools & latency (Analytics overhaul, frontend half) ---------------
// Three admin-only cards honouring the same User/Provider/Model filters as
// the Usage by model tab — see `effectiveData` above.
const TOP_N = 10;

function showAllFooterLabel(shownCount: number, totalCount: number): string {
	return `${$t("analytics.showingOfTotal", { shown: shownCount, total: totalCount })} · ${$t(
		"analytics.viewAllCount",
		{ total: totalCount },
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
	{ key: "bucket", label: $t("analytics.promptBucket"), type: "text" },
	{ key: "turns", label: $t("analytics.turns"), type: "number" },
	{ key: "p50", label: $t("analytics.firstTokenP50"), type: "number" },
	{ key: "p90", label: $t("analytics.firstTokenP90"), type: "number" },
	{
		key: "reasoningMedian",
		label: $t("analytics.reasoningTokensMedian"),
		type: "number",
	},
	{ key: "bar", label: "", type: "number" },
]);

const latencyRows = $derived.by(() => {
	const rows = effectiveData?.latencyByPromptBucket ?? [];
	const maxP90 = Math.max(1, ...rows.map((row) => row.firstTokenP90Ms ?? 0));
	return rows.map((row) => ({
		bucket: row.bucket,
		turns: row.n,
		p50: row.firstTokenP50Ms,
		p90: row.firstTokenP90Ms,
		reasoningMedian: row.reasoningTokensMedian,
		bar: row.firstTokenP90Ms ?? 0,
		barPct:
			row.firstTokenP90Ms != null
				? Math.round((row.firstTokenP90Ms / maxP90) * 100)
				: 0,
	}));
});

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

const parallelChartData = $derived({
	labels: (parallel?.monthly ?? []).map((m) => formatMonthShort(m.month)),
	datasets: [
		{
			label: $t("analytics.turbo"),
			data: (parallel?.monthly ?? []).map((m) => m.turboCalls),
			backgroundColor: SERIES.turbo,
			borderRadius: 4,
		},
		{
			label: $t("analytics.extract"),
			data: (parallel?.monthly ?? []).map((m) => m.extractCalls),
			backgroundColor: SERIES.extract,
			borderRadius: 4,
		},
		{
			label: $t("analytics.imageSearches"),
			data: (parallel?.monthly ?? []).map((m) => m.imageCalls),
			backgroundColor: SERIES.images,
			borderRadius: 4,
		},
	],
});

const parallelColumns: TableColumn[] = [
	{ key: "month", label: $t("analytics.month"), type: "text" },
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
];

// The per-tool counts and the allowance arithmetic are both derived from
// the same walk over the month's rows, so the two lists share a month key.
const parallelMonthlyByMonth = $derived(
	new Map((parallel?.monthly ?? []).map((entry) => [entry.month, entry])),
);

const parallelRows = $derived<TableRow[]>(
	(parallel?.monthRows ?? []).map((row) => ({
		month: formatMonthShort(row.month),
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
	turbo: parallel?.totalTurboCalls ?? 0,
	extract: parallel?.totalExtractCalls ?? 0,
	images: parallel?.totalImageCalls ?? 0,
	calls: parallelTotalCalls,
	free: parallelFreeUsd,
	counted: parallelCostUsd,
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

const userChartData = $derived.by(() => {
	const top10 = [...perUserRows]
		.sort((a, b) => b.messageCount - a.messageCount)
		.slice(0, 10);
	return {
		labels: top10.map((row) => row.displayName || row.email),
		datasets: [
			{
				label: $t("analytics.chartMessages"),
				data: top10.map((row) => row.messageCount),
				backgroundColor: SERIES.llm,
				borderRadius: 4,
			},
			{
				label: $t("analytics.chartConversations"),
				data: top10.map((row) => row.conversationCount),
				backgroundColor: SERIES.turbo,
				borderRadius: 4,
			},
		],
	};
});

const userChartOptions = { indexAxis: "y" } as const;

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
	<!-- Only the two tabs that read the filtered read model get the filter row.
	     Drawn above Overview, Parallel API or By user these are controls that
	     change nothing there — and worse on Overview, where the hero and the
	     tiles come from the unfiltered prop while a filtered table would sit
	     under them, so the card would contradict its own Total row. Passed as
	     `undefined` rather than gated inside the snippet, so the chassis does
	     not reserve an empty row for it either. -->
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
			<label class="flex items-center gap-1.5 text-xs text-text-muted">
				<input type="checkbox" bind:checked={showRetired} class="h-3.5 w-3.5 rounded border-border text-accent focus:ring-accent" />
				{$t('analytics.showRetired')}
			</label>
			{#if filteredLoading}
				<span class="text-xs text-text-muted" role="status" aria-live="polite">{$t('analytics.loadingAnalytics')}</span>
			{/if}
	{/snippet}

 <section data-kit class="card analytics-system" aria-label={$t("analytics.systemOverview")}>
  <header class="block-head">
   <div>
    <h3 class="block-title">{$t("analytics.systemOverview")}</h3>
    <p class="block-note">{$t("analytics.systemAnalyticsDescription")}</p>
   </div>
   <PeriodNav months={months} selected={selectedSystemMonth} onChange={onMonth} />
  </header>
  {#if filtersApplyToActiveTab}
   <div class="system-analytics-filters">{@render systemFilters()}</div>
  {/if}
  <PageSwitcher
   items={tabItems}
   activeId={activeTab}
   scrollable
   ariaLabel={$t("analytics.systemOverview")}
   onChange={(id) => (activeTab = id as SystemTab)}
  />

	{#if activeTab === 'overview'}
		<div role="tabpanel" id="system-analytics-overview-panel" aria-labelledby="system-analytics-overview-tab">
   <div class="system-analytics-headline">
    <Stat variant="headline" value={formatUsd(system.totalCostUsd)} label={heroLabel} comparison={systemComparison} />
    {#if costSegments.some(({ value }) => value > 0)}
     <Meter segments={costSegments} small />
     <Legend inline items={costSegments.filter(({ value }) => value > 0).map(({ label, value, color }) => ({ label, value: formatUsd(value), color }))} />
    {/if}
   </div>
			<div class="mt-3">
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
						label={$t('analytics.activeUsersThisMonth')}
					/>
					<Stat
						variant="tile" value={formatMs(modelFirstTokenP50Agg)}
						label={$t('analytics.firstTokenMedian')}
						comparison={`${$t('analytics.firstTokenP90')} ${formatMs(modelFirstTokenP90Agg)}`}
					/>
				</StatRow>
			</div>
			{#if monthlyCostPoints.length > 0}
				<div class="hr"></div>
    <DataChart
     points={monthlyCostPoints.map((point, index) => ({ ...point, current: index === monthlyCostPoints.length - 1 }))}
     title={$t("analytics.monthlyCost")}
     description={$t("analytics.monthlyCost")}
     emptyLabel={$t("analytics.noData")}
     formatValue={formatUsd}
     note={$t("analytics.currentPeriodSolid")}
    />
			{/if}
			{#if overviewActiveModelRows.length > 0}
				<div class="hr"></div>
				<p class="field-label mb-2">
					{$t('analytics.usageByModelPeriod', {
						period: selectedSystemMonth
							? formatMonthShort(selectedSystemMonth)
							: $t('analytics.allTime'),
					})}
				</p>
				{#snippet overviewModelCell(row: TableRow)}
					<span class="inline-flex min-w-0 items-center gap-2">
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
		<div role="tabpanel" id="system-analytics-bymodel-panel" aria-labelledby="system-analytics-bymodel-tab">
			<AnalyticsCard title={$t('analytics.usageByModel')}>
				<StatRow>
					<Stat variant="headline" value={formatUsd(modelCostTotal)} label={$t('totalCost')} />
					<Stat variant="tile" value={formatNum(modelCallsTotal)} label={$t('analytics.modelCalls')} />
					<Stat variant="tile" value={formatNum(modelTokensTotal)} label={$t('analytics.totalTokens')} />
					<Stat variant="tile" value={formatMs(modelFirstTokenP50Agg)} label={$t('analytics.firstTokenMedian')} />
					<Stat variant="tile" value={formatMs(modelFirstTokenP90Agg)} label={$t('analytics.firstTokenP90')} />
					<Stat variant="tile" value={`${activeModelsCount} / ${configuredModelsCount}`} label={$t('analytics.modelsActiveConfigured')} />
				</StatRow>
				<div class="mt-5">
					{#if activeModelRows.length > 0}
						{#snippet modelCell(row: TableRow)}
							<span class="inline-flex min-w-0 items-center gap-2">
								<ModelIcon iconUrl={row.iconUrl as string | null} displayName={String(row.model ?? '')} size={20} />
								<span class="truncate text-text-primary">{row.model}</span>
							</span>
						{/snippet}
						{#snippet statusCell(row: TableRow)}
							{#if row.status}
								<span class={statusPillClass(row.status)}>{statusLabel(row.status)}</span>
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
						<DataTable
							columns={modelColumns}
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
						<p class="retired-group-label mb-3">{$t('analytics.retiredGroupLabel')}</p>
						{#snippet retiredModelCell(row: TableRow)}
							<span class="inline-flex min-w-0 items-center gap-2">
								<ModelIcon iconUrl={row.iconUrl as string | null} displayName={String(row.model ?? '')} size={20} />
								<span class="truncate text-text-primary">{row.model}</span>
							</span>
						{/snippet}
						{#snippet retiredStatusCell(row: TableRow)}
							{#if row.status}
								<span class={statusPillClass(row.status)}>{statusLabel(row.status)}</span>
							{/if}
						{/snippet}
						{#snippet retiredMsCell(_row: TableRow, value: unknown)}
							{value == null ? '—' : formatMs(value as number)}
						{/snippet}
						{#snippet retiredMutedMsCell(_row: TableRow, value: unknown)}
							<span class="text-text-muted">{value == null ? '—' : formatMs(value as number)}</span>
						{/snippet}
						{#snippet retiredMutedNumberCell(_row: TableRow, value: unknown)}
							<span class="text-text-muted">{value == null ? '—' : formatNum(value as number)}</span>
						{/snippet}
						<DataTable
							columns={modelColumns}
							rows={retiredModelRows}
							initialSort={{ key: 'cost', dir: 'desc' }}
							cells={{
								model: retiredModelCell,
								status: retiredStatusCell,
								firstTokenP50: retiredMsCell,
								firstTokenP90: retiredMutedMsCell,
								generationP50: retiredMsCell,
								reasoningTokens: retiredMutedNumberCell,
							}}
						/>
					</div>
				{/if}
			</AnalyticsCard>
		</div>
	{:else if activeTab === 'toolsLatency'}
		<div role="tabpanel" id="system-analytics-toolslatency-panel" aria-labelledby="system-analytics-toolslatency-tab">
			<AnalyticsCard title={$t('analytics.tools')}>
				{#if toolsRows.length > 0}
					{#snippet toolCell(_row: TableRow, value: unknown)}
						<span class="font-mono text-xs text-text-primary">{value}</span>
					{/snippet}
					{#snippet percentCell(_row: TableRow, value: unknown)}
						<span>{value}%</span>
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
			</AnalyticsCard>

			<div class="mt-4">
				<AnalyticsCard title={$t('analytics.commandsSkillsActions')}>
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
				</AnalyticsCard>
			</div>

			<div class="mt-4">
				<AnalyticsCard title={$t('analytics.latencyByPromptSize')}>
					{#if hasLatencyData}
						{#snippet p90Cell(_row: TableRow, value: unknown)}
							<span class="text-text-muted">{value == null ? '—' : `${formatNum(value as number)} ms`}</span>
						{/snippet}
						{#snippet barCell(row: TableRow)}
							<div class="latency-bar-track">
								<div class="latency-bar-fill" style={`width: ${row.barPct}%;`}></div>
							</div>
						{/snippet}
						<DataTable
							columns={latencyColumns}
							rows={latencyRows}
							initialSort={{ key: 'bucket', dir: 'asc' }}
							cells={{ p90: p90Cell, bar: barCell }}
						/>
					{:else}
						<div class="py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
					{/if}
				</AnalyticsCard>
			</div>
		</div>
	{:else if activeTab === 'parallel' && parallel}
		<div role="tabpanel" id="system-analytics-parallel-panel" aria-labelledby="system-analytics-parallel-tab">
			<AnalyticsCard title={$t('analytics.parallelApi')}>
				{#if parallelAllowance}
					<div class="parallel-meter" data-testid="parallel-allowance-meter">
						<div class="parallel-meter-line">
							<b class="parallel-meter-used">{parallelUsd.format(parallelAllowanceUsedUsd)}</b>
							<span class="parallel-meter-caption">
								{$t('analytics.parallelAllowanceOf', {
									allowance: parallelUsd.format(parallelAllowanceUsd),
								})}
							</span>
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
				{/if}
				<StatRow>
					<Stat variant="tile" value={formatNum(parallel.totalTurboCalls)} label={$t('analytics.turboSearches')} />
					<Stat variant="tile" value={formatNum(parallel.totalExtractCalls)} label={$t('analytics.extractFetches')} />
					<Stat variant="tile" value={formatNum(parallel.totalImageCalls)} label={$t('analytics.imageSearches')} />
					<Stat variant="headline" value={parallelUsd.format(parallelCostUsd)} label={$t('analytics.parallelCost')} />
					<Stat variant="tile" value={formatNum(parallelTotalCalls)} label={$t('analytics.totalCalls')} />
					<Stat
						variant="tile" value={parallelUsd.format(parallelMonthChargedUsd)}
						label={$t('analytics.parallelCountedAsCost')}
					/>
				</StatRow>
				{#if (parallel.monthly ?? []).length > 0}
					<div class="mt-5">
						<p class="field-label mb-3">{$t('analytics.parallelUsage')}</p>
						<AnalyticsChart type="bar" data={parallelChartData} height="220px" />
					</div>
				{/if}
			</AnalyticsCard>

			{#if pictureMonth}
				<PictureSearchAnalytics data={pictureMonth} currency={parallelUsd} trackingSince={parallel.pictureTrackingSince}
					currentAllowance={pictureMonth.month === parallelAllowance?.month ? parallelAllowance?.allowanceMicros : undefined} />
			{/if}

			{#if (parallel.monthly ?? []).length > 0}
				<div class="mt-4">
					<AnalyticsCard title={$t('analytics.monthlyBreakdown')}>
						<DataTable
							columns={parallelColumns}
							rows={parallelRows}
							initialSort={{ key: 'month', dir: 'desc' }}
							totalRow={parallelTotalRow}
						/>
					</AnalyticsCard>
				</div>
			{/if}
		</div>
	{:else if activeTab === 'byUser'}
		<div role="tabpanel" id="system-analytics-byuser-panel" aria-labelledby="system-analytics-byuser-tab">
			<AnalyticsCard title={$t('analytics.perUserBreakdown')}>
				{#if perUserRows.length > 0}
					<div class="mb-5">
						<AnalyticsChart
							type="bar"
							data={userChartData}
							options={userChartOptions}
							height={`${Math.min(perUserRows.slice(0, 10).length * 36 + 60, 420)}px`}
						/>
					</div>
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
			</AnalyticsCard>

			{#if allUsers.length > 0}
				<div class="mt-4">
					<AnalyticsCard>
						<div class="mb-3 flex items-center justify-between">
							<h3 class="text-[0.9375rem] font-semibold text-text-primary">{$t('analytics.excludedUsers')}</h3>
							{#if excludedUsersSaveState !== 'idle'}
								<span
									class="text-xs font-medium transition-opacity duration-200"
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
						<p class="mb-3 text-xs text-text-muted">{$t('analytics.excludedUsersDescription')}</p>
						<div class="grid grid-cols-1 gap-1 sm:grid-cols-2">
							{#each allUsers as user}
								{@const excluded = excludedUserIds.includes(user.id)}
								<label class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors duration-150 hover:bg-surface-page focus-within:bg-surface-page">
									<input
										type="checkbox"
										checked={excluded}
										oninput={() => toggleExcludedUser(user.id)}
										class="h-4 w-4 rounded border-border text-accent focus:ring-accent"
									/>
									<span class="text-text-primary">{user.name || user.email}</span>
									<span class="text-xs text-text-muted">{user.email}</span>
								</label>
							{/each}
						</div>
					</AnalyticsCard>
				</div>
			{/if}
		</div>
	{/if}
	</section>
{:else}
	<div data-kit class="card py-8 text-center text-sm text-text-muted">{$t('analytics.noData')}</div>
{/if}

<style>
.system-analytics-headline { display: grid; gap: var(--space-sm); margin-top: var(--space-md); }
.system-analytics-filters { display: flex; flex-wrap: wrap; gap: var(--space-sm); margin-bottom: var(--space-sm); }

:global(.status-pill),
:global(.kind-pill) {
	display: inline-flex;
	align-items: center;
	padding: 1px 8px;
	border-radius: 9999px;
	font-size: 0.7rem;
	font-weight: 600;
	white-space: nowrap;
}

:global(.status-pill--active) {
	color: var(--success);
	background: color-mix(in srgb, var(--success) 16%, transparent);
}

:global(.status-pill--disabled) {
	color: var(--text-muted);
	background: color-mix(in srgb, var(--text-muted) 16%, transparent);
}

:global(.status-pill--removed) {
	color: var(--danger);
	background: color-mix(in srgb, var(--danger) 16%, transparent);
}

:global(.kind-pill) {
	color: var(--text-secondary);
	background: var(--surface-page);
	border: 1px solid var(--border-default);
}

:global(.retired-group-label) {
	font-size: 0.7rem;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--text-muted);
}

:global(.latency-bar-track) {
	position: relative;
	width: 100%;
	min-width: 60px;
	height: 6px;
	border-radius: 3px;
	background: var(--surface-page);
	overflow: hidden;
}

:global(.latency-bar-fill) {
	position: absolute;
	inset: 0 auto 0 0;
	height: 100%;
	border-radius: 3px;
	background: var(--accent);
}

	.system-analytics-filter {
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--surface-page);
		color: var(--text-primary);
		font-size: 0.8rem;
		padding: 0.35rem 0.6rem;
	}

	.system-analytics-filter:focus {
		outline: none;
		border-color: var(--accent);
	}

	/* The allowance meter. Same 6px bar geometry as the latency bars, in the
	   accent colour, on a tinted card so the number reads as the tab's own. */
	.parallel-meter {
		border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
		background: color-mix(in srgb, var(--accent) 6%, transparent);
		border-radius: var(--radius-lg);
		padding: 0.75rem 0.875rem;
		margin-bottom: 1rem;
	}

	.parallel-meter-line {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.parallel-meter-used {
		color: var(--accent);
		font-size: 1.3125rem;
	}

	.parallel-meter-caption {
		color: var(--text-muted);
		font-size: 0.8125rem;
	}

	.parallel-meter-reset {
		margin-left: auto;
		color: var(--text-muted);
		font-size: 0.75rem;
	}

	.parallel-meter-track {
		height: 6px;
		border-radius: 999px;
		background: var(--border-default);
		overflow: hidden;
		margin-top: 0.625rem;
	}

	.parallel-meter-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--accent);
	}</style>
