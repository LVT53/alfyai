import { type Readable, writable } from "svelte/store";
import { formatMonthLabel } from "$lib/components/analytics/month-nav-logic";
import type { t } from "$lib/i18n";
import { intlLocale } from "$lib/utils/locale";

export function currentAnalyticsMonth(now = new Date()): string {
	return now.toISOString().slice(0, 7);
}

// Keep the choice across client navigation. A document load starts a new visit.
export const analyticsPeriod = writable<string | null>(currentAnalyticsMonth());

export function analyticsPeriodLabel(
	month: string | null,
	language: string,
	translate: typeof t extends Readable<infer Translate> ? Translate : never,
): string {
	if (month === null) return translate("analytics.period.allTime");
	if (month === currentAnalyticsMonth())
		return translate("analytics.period.thisMonth");
	return formatMonthLabel(month, intlLocale(language));
}

/** The Settings summary and detail are one visit. A departure ends that visit. */
export function resetAnalyticsPeriodOnExit(destination: string | undefined) {
	if (destination !== "/settings" && destination !== "/settings/activity") {
		analyticsPeriod.set(currentAnalyticsMonth());
	}
}
