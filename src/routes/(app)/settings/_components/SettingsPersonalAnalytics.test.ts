// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnalyticsResponse } from "$lib/client/api/settings";
import { uiLanguage } from "$lib/stores/settings";
import SettingsPersonalAnalytics from "./SettingsPersonalAnalytics.svelte";

function personalFixture(): AnalyticsResponse {
	return {
		availableMonths: ["2026-04", "2026-05", "2026-06"],
		personal: {
			byModel: [],
			byProvider: [],
			totalMessages: 1,
			modelCalls: 3,
			avgGenerationMs: 1200,
			totalTokens: 150,
			promptTokens: 100,
			cachedInputTokens: 0,
			outputTokens: 50,
			reasoningTokens: 0,
			totalCostUsd: 1,
			favoriteModel: "model1",
			chatCount: 1,
			monthly: [
				{ month: "2026-03", modelCalls: 1, totalTokens: 150, totalCostUsd: 1 },
				{ month: "2026-06", modelCalls: 1, totalTokens: 150, totalCostUsd: 2 },
			],
		},
	};
}

const callbacks = {
	onRetry: vi.fn(),
	onMonthChange: vi.fn(),
	onTimelineChange: vi.fn(),
};
afterEach(() => uiLanguage.set("en"));

describe("Your activity", () => {
	it("shows a single sortable table, four soft tiles and the provider cost comparison", async () => {
		const fixture = personalFixture();
		const data = {
			...fixture,
			previousMonthCostUsd: 1.7,
			personal: {
				...fixture.personal,
				totalCostUsd: 3.4,
				totalMessages: 1234,
				byModel: [
					{
						model: "model1",
						displayName: "Flash",
						msgCount: 1234,
						totalTokens: 1234,
						totalCostUsd: 3.4,
					},
				],
				byProvider: [
					{
						providerId: "provider1",
						displayName: "Provider one",
						totalCostUsd: 3.4,
						totalTokens: 1234,
						msgCount: 1234,
					},
				],
			},
		};
		uiLanguage.set("hu");
		const { container } = render(SettingsPersonalAnalytics, {
			analyticsData: data,
			selectedMonth: "2026-06",
			modelNames: {},
			...callbacks,
		});
		const normalize = (text: string | null) => text?.replace(/\s+/g, " ");
		expect(screen.getAllByText("Flash")).toHaveLength(2); // historical favourite tile and table row

		expect(container.querySelectorAll(".stat--tile")).toHaveLength(4);
		expect(
			normalize(container.querySelector(".stat--headline")?.textContent ?? ""),
		).toContain("3,40 $");
		expect(normalize(screen.getByRole("table").textContent)).toContain("1 234");
		expect(normalize(screen.getByRole("table").textContent)).toContain(
			"3,40 $",
		);
		expect(screen.getAllByRole("table")).toHaveLength(1);
		expect(screen.getByText("Provider one")).toBeInTheDocument();
		expect(container.querySelector(".stat-compare")).toHaveTextContent("100");
		await fireEvent.click(screen.getByRole("button", { name: "Hónap" }));
		expect(callbacks.onTimelineChange).toHaveBeenCalledWith("monthly");
	});

	it("keeps a zero headline and a readable empty chart when there is no activity", () => {
		const fixture = personalFixture();
		const { container } = render(SettingsPersonalAnalytics, {
			analyticsData: {
				...fixture,
				personal: { ...fixture.personal, totalCostUsd: 0 },
			},
			selectedMonth: null,
			modelNames: {},
			...callbacks,
		});

		expect(container.querySelector(".stat--headline")).toHaveTextContent(
			"$0.00",
		);
		expect(
			screen.getByText("Nothing to chart for this period yet"),
		).toBeInTheDocument();
		expect(screen.queryByRole("table")).toBeNull();
	});
});
