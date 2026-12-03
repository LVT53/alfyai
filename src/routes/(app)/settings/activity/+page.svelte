<script lang="ts">
import { afterNavigate, onNavigate } from "$app/navigation";
import { ChevronLeft } from "@lucide/svelte";
import {
	fetchAnalytics,
	type AnalyticsResponse,
} from "$lib/client/api/settings";
import { t } from "$lib/i18n";
import {
	analyticsPeriod,
	resetAnalyticsPeriodOnExit,
} from "$lib/stores/analytics-period";
import SettingsPersonalAnalytics from "../_components/SettingsPersonalAnalytics.svelte";
import type { ActivityGranularity } from "../_components/analytics/activity-timeline";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
const modelNames = $derived(
	Object.fromEntries(
		data.availableModels.map((model) => [model.id, model.displayName]),
	),
);
const modelIcons = $derived(
	Object.fromEntries(
		data.availableModels.map((model) => [model.id, model.iconUrl]),
	),
);
let analyticsData = $state<AnalyticsResponse | null>(null);
let analyticsLoading = $state(true);
let analyticsError = $state("");
let granularity = $state<ActivityGranularity>("weekly");
let chartGranularity = $state<ActivityGranularity>("weekly");
let retry = $state(0);
let loadedMonth: string | null | undefined;
let back = $state<HTMLAnchorElement>();

onNavigate(
	({ to }) =>
		() =>
			resetAnalyticsPeriodOnExit(to?.url.pathname),
);
afterNavigate(({ from }) => {
	if (from?.url.pathname === "/settings") back?.focus({ preventScroll: true });
});

$effect(() => {
	const month = $analyticsPeriod;
	const interval = granularity;
	// Changing just the chart leaves the headline and model table in place.
	let active = true;
	analyticsLoading = true;
	analyticsError = "";
	if (loadedMonth !== month) analyticsData = null;
	void retry;
	void fetchAnalytics(
		false,
		month ?? undefined,
		interval,
		undefined,
		undefined,
		true,
	).then(
		(result) => {
			if (!active) return;
			analyticsData = result;
			loadedMonth = month;
			chartGranularity = interval;
			analyticsLoading = false;
		},
		() => {
			if (!active) return;
			analyticsError = $t("analytics.loadActivityError");
			analyticsLoading = false;
		},
	);
	return () => {
		active = false;
	};
});
</script>

<svelte:head><title>{$t("settings_sectionYourActivity")}</title></svelte:head>

<div data-kit class="activity-scroll">
	<div class="activity-column" data-testid="activity-fullview">
		<a class="btn-ghost" bind:this={back} href="/settings#activity" data-sveltekit-keepfocus><ChevronLeft size={16} aria-hidden="true" />{$t("settings")}</a>
		<SettingsPersonalAnalytics {analyticsData} {analyticsLoading} {analyticsError} {modelNames} {modelIcons} {granularity} {chartGranularity}
			selectedMonth={$analyticsPeriod} onMonthChange={analyticsPeriod.set} onTimelineChange={(next) => (granularity = next)} onRetry={() => { retry++; }} />
	</div>
</div>

<style>
	.activity-scroll { height: 100%; overflow: auto; padding: var(--space-lg); }
	.activity-column { display: grid; gap: var(--space-md); width: min(100%, 47.5rem); margin-inline: auto; }
	.activity-column > a { justify-self: start; }
</style>
