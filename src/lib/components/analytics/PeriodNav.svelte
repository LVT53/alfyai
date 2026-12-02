<script lang="ts">
import { Check, ChevronLeft, ChevronRight } from "@lucide/svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import { t } from "$lib/i18n";
import {
	currentAnalyticsMonth,
	analyticsPeriodLabel,
} from "$lib/stores/analytics-period";
import { uiLanguage } from "$lib/stores/settings";
import { intlLocale } from "$lib/utils/locale";
import {
	formatMonthLabel,
	isNextDisabled,
	isPrevDisabled,
	stepMonth,
} from "./month-nav-logic";

let {
	months,
	selected,
	onChange,
	includeCurrent = false,
}: {
	months: string[];
	selected: string | null;
	onChange: (month: string | null) => void;
	includeCurrent?: boolean;
} = $props();

let open = $state(false);
let trigger = $state<HTMLButtonElement>();
const current = $derived(includeCurrent ? currentAnalyticsMonth() : undefined);
const options = $derived(
	[
		...new Set([
			...months,
			...(current ? [current] : []),
			...(selected ? [selected] : []),
		]),
	].sort(),
);
const locale = $derived(intlLocale($uiLanguage));

function label(month: string | null) {
	return includeCurrent || !month
		? analyticsPeriodLabel(month, $uiLanguage, $t)
		: formatMonthLabel(month, locale);
}

function choose(month: string | null) {
	open = false;
	trigger?.focus();
	if (month !== selected) onChange(month);
}
</script>

<div class="period-nav" role="group" aria-label={$t("analytics.period.label")}>
	<button type="button" class="btn-icon-bare" disabled={isPrevDisabled(options, selected)} aria-label={$t("analytics.previousMonth")} onclick={() => onChange(stepMonth(options, selected, -1))}>
		<ChevronLeft size={18} aria-hidden="true" />
	</button>
	<button type="button" class="btn-ghost period-label" bind:this={trigger} aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>{label(selected)}</button>
	<button type="button" class="btn-icon-bare" disabled={isNextDisabled(options, selected)} aria-label={$t("analytics.nextMonth")} onclick={() => onChange(stepMonth(options, selected, 1))}>
		<ChevronRight size={18} aria-hidden="true" />
	</button>
</div>

<Menu {open} {trigger} label={$t("analytics.period.label")} onClose={() => (open = false)}>
	{#each [...options].reverse() as month (month)}
		<button type="button" class="menu-item" role="menuitemradio" aria-checked={selected === month} onclick={() => choose(month)}>
			<span class="menu-text">{label(month)}</span>
			{#if month === current}<span class="menu-hint">{formatMonthLabel(month, locale)}</span>{/if}
			{#if month === selected}<Check size={15} class="menu-check" aria-hidden="true" />{/if}
		</button>
	{/each}
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item" role="menuitemradio" aria-checked={selected === null} onclick={() => choose(null)}>
		<span class="menu-text">{$t("analytics.period.allTime")}</span>
		{#if selected === null}<Check size={15} class="menu-check" aria-hidden="true" />{/if}
	</button>
</Menu>
