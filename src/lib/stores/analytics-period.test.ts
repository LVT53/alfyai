// @vitest-environment jsdom
import { get } from "svelte/store";
import { expect, it } from "vitest";
import { t } from "$lib/i18n";
import {
	analyticsPeriod,
	analyticsPeriodLabel,
	currentAnalyticsMonth,
	resetAnalyticsPeriodOnExit,
} from "./analytics-period";

it("starts at the current billing month and retains historical and all-time choices", () => {
	const initial = currentAnalyticsMonth();
	expect(get(analyticsPeriod)).toBe(initial);
	expect(analyticsPeriodLabel(initial, "en", get(t))).toBe("This month");
	try {
		analyticsPeriod.set("2026-11");
		expect(analyticsPeriodLabel(get(analyticsPeriod), "en", get(t))).toBe(
			initial === "2026-11" ? "This month" : "November 2026",
		);
		resetAnalyticsPeriodOnExit("/settings");
		expect(get(analyticsPeriod)).toBe("2026-11");
		analyticsPeriod.set(null);
		expect(analyticsPeriodLabel(get(analyticsPeriod), "en", get(t))).toBe(
			"All time",
		);
	} finally {
		analyticsPeriod.set(initial);
	}
});
