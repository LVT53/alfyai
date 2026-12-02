// @vitest-environment jsdom
import { fireEvent, render, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyticsResponse } from "$lib/client/api/settings";
import SettingsSystemAnalytics from "./SettingsSystemAnalytics.svelte";

const { fetchAnalyticsMock } = vi.hoisted(() => ({
	fetchAnalyticsMock: vi.fn(),
}));

vi.mock("$lib/client/api/settings", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("$lib/client/api/settings")>();
	return {
		...actual,
		fetchAnalytics: fetchAnalyticsMock,
	};
});

vi.mock("chart.js/auto", () => {
	class Chart {
		static getChart = vi.fn(() => null);
		destroy = vi.fn();
		constructor(_canvas: unknown, config: CapturedChartConfig) {
			chartConfigs.push(config);
		}
	}
	return { Chart };
});

// Capture the config passed to each Chart instance so animation behaviour
// (ADR-0043 Wave 9 reduced-motion guard) and the plotted series can be
// asserted — the By user bars are a figure labelled "Messages" too, so the
// numbers they carry are held to the same test as the table's.
interface CapturedChartConfig {
	options?: { animation?: false | Record<string, unknown> };
	data?: {
		labels?: unknown[];
		datasets?: Array<{ label?: string; data?: unknown[] }>;
	};
}
const chartConfigs: CapturedChartConfig[] = [];

function reducedMotionMatchMedia() {
	Object.defineProperty(window, "matchMedia", {
		writable: true,
		value: (query: string) => ({
			matches: query === "(prefers-reduced-motion: reduce)",
			media: query,
			onchange: null,
			addListener: () => undefined,
			removeListener: () => undefined,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
			dispatchEvent: () => false,
		}),
	});
}

function systemFixture(): AnalyticsResponse {
	return {
		availableMonths: ["2026-04", "2026-05", "2026-06"],
		personal: {
			byModel: [],
			byProvider: [],
			totalMessages: 0,
			modelCalls: 0,
			avgGenerationMs: 0,
			totalTokens: 0,
			promptTokens: 0,
			cachedInputTokens: 0,
			outputTokens: 0,
			reasoningTokens: 0,
			totalCostUsd: 0,
			favoriteModel: null,
			chatCount: 0,
		},
		systemAvailableMonths: ["2026-04", "2026-05", "2026-06"],
		system: {
			byModel: [],
			byProvider: [],
			totalMessages: 1,
			modelCalls: 1,
			avgGenerationMs: 900,
			totalTokens: 600,
			promptTokens: 400,
			cachedInputTokens: 0,
			outputTokens: 200,
			reasoningTokens: 0,
			totalCostUsd: 2.5,
			totalUsers: 1,
			totalConversations: 1,
			monthly: [
				{ month: "2026-03", modelCalls: 1, totalTokens: 150, totalCostUsd: 1 },
				{
					month: "2026-06",
					modelCalls: 1,
					totalTokens: 600,
					totalCostUsd: 2.5,
				},
			],
		},
		perUser: [],
	};
}

/** The same fixture, with a different count of users seen in the window. */
function systemFixtureWithUsers(totalUsers: number): AnalyticsResponse {
	const fixture = systemFixture();
	const system = fixture.system;
	if (!system) throw new Error("fixture has no system analytics");
	return { ...fixture, system: { ...system, totalUsers } };
}

function systemWithPerUserFixture(): AnalyticsResponse {
	return {
		...systemFixture(),
		perUser: [
			{
				userId: "user-2",
				displayName: "User Two",
				email: "user2@example.com",
				messageCount: 12,
				modelCalls: 30,
				avgGenerationMs: 900,
				totalTokens: 600,
				promptTokens: 400,
				outputTokens: 200,
				reasoningTokens: 0,
				totalCostUsd: 2.5,
				favoriteModel: "model2",
				conversationCount: 3,
			},
		],
	};
}

function systemWithByModelFixture(): AnalyticsResponse {
	const base = systemFixture();
	const system = base.system;
	if (!system) throw new Error("systemFixture() must include system");
	return {
		...base,
		system: {
			...system,
			byModel: [
				{
					model: "model-a",
					displayName: "Model A",
					providerDisplayName: "OpenAI",
					msgCount: 7,
					promptTokens: 321,
					cachedInputTokens: 54,
					outputTokens: 187,
					reasoningTokens: 29,
					totalTokens: 591,
					totalCostUsd: 1.2345,
				},
			],
		},
	};
}

function systemWithAvailabilityFixture(): AnalyticsResponse {
	const base = systemFixture();
	const system = base.system;
	if (!system) throw new Error("systemFixture() must include system");
	return {
		...base,
		system: {
			...system,
			byModel: [
				{
					model: "model-active",
					displayName: "Model Active",
					providerDisplayName: "OpenAI",
					msgCount: 10,
					totalTokens: 100,
					totalCostUsd: 1,
					availability: "active",
					firstTokenP50Ms: 200,
					firstTokenP90Ms: 400,
					generationP50Ms: 1200,
					avgReasoningTokens: 50,
				},
				{
					model: "model-disabled",
					displayName: "Model Disabled",
					providerDisplayName: "OpenAI",
					msgCount: 5,
					totalTokens: 50,
					totalCostUsd: 0.5,
					availability: "disabled",
				},
				{
					model: "model-removed",
					displayName: "Model Removed",
					providerDisplayName: "OpenAI",
					msgCount: 2,
					totalTokens: 20,
					totalCostUsd: 0.2,
					availability: "removed",
				},
			],
			byProvider: [
				{
					providerId: "provider-openai",
					displayName: "OpenAI",
					msgCount: 17,
					totalTokens: 170,
					totalCostUsd: 1.7,
				},
			],
		},
	};
}

function systemWithToolsAndLatencyFixture(): AnalyticsResponse {
	const base = systemFixture();
	const system = base.system;
	if (!system) throw new Error("systemFixture() must include system");
	const tools = Array.from({ length: 12 }, (_, i) => ({
		name: `tool_${i}`,
		calls: 100 - i,
		failed: i,
		cached: i * 2,
		p50DurationMs: 300 + i,
	}));
	const commandsAndSkills = Array.from({ length: 15 }, (_, i) => ({
		kind:
			i % 3 === 0
				? ("composer_command" as const)
				: i % 3 === 1
					? ("skill_use" as const)
					: ("follow_up_click" as const),
		name: `action_${i}`,
		count: 50 - i,
	}));
	return {
		...base,
		system,
		tools,
		commandsAndSkills,
		latencyByPromptBucket: [
			{
				bucket: "<10k",
				n: 10,
				firstTokenP50Ms: 100,
				firstTokenP90Ms: 200,
				reasoningTokensMedian: 20,
			},
			{
				bucket: "10-30k",
				n: 8,
				firstTokenP50Ms: 150,
				firstTokenP90Ms: 300,
				reasoningTokensMedian: 30,
			},
			{
				bucket: "30-60k",
				n: 6,
				firstTokenP50Ms: 200,
				firstTokenP90Ms: 500,
				reasoningTokensMedian: 40,
			},
			{
				bucket: "60-120k",
				n: 4,
				firstTokenP50Ms: 300,
				firstTokenP90Ms: 900,
				reasoningTokensMedian: 60,
			},
			{
				bucket: ">120k",
				n: 2,
				firstTokenP50Ms: 500,
				firstTokenP90Ms: 1500,
				reasoningTokensMedian: 100,
			},
		],
	};
}

// A month whose usage includes a model that no longer resolves: the system
// totals (as the server computes them) cover every model in scope, retired
// ones included.
function systemWithRetiredSpendFixture(): AnalyticsResponse {
	const base = systemFixture();
	const system = base.system;
	if (!system) throw new Error("systemFixture() must include system");
	return {
		...base,
		system: {
			...system,
			// The tile this test checks says "Model calls", so the figure that
			// has to agree with the table's Total row is the call count — the
			// message count is deliberately different here to prove the tile
			// is not reading it.
			totalMessages: 7,
			modelCalls: 30,
			totalTokens: 3_000,
			totalCostUsd: 6,
			byModel: [
				{
					model: "model-live",
					displayName: "Model Live",
					msgCount: 20,
					totalTokens: 2_000,
					totalCostUsd: 4,
					availability: "active",
				},
				{
					model: "model-gone",
					displayName: "Model Gone",
					msgCount: 10,
					totalTokens: 1_000,
					totalCostUsd: 2,
					availability: "removed",
				},
			],
		},
	};
}

function systemWithEmptyLatencyFixture(): AnalyticsResponse {
	const base = systemWithToolsAndLatencyFixture();
	return {
		...base,
		latencyByPromptBucket: (base.latencyByPromptBucket ?? []).map((row) => ({
			...row,
			n: 0,
			firstTokenP50Ms: null,
			firstTokenP90Ms: null,
			reasoningTokensMedian: null,
		})),
	};
}

function systemWithParallelFixture(): AnalyticsResponse {
	const base = systemFixture();
	const system = base.system;
	if (!system) throw new Error("systemFixture() must include system");
	return {
		...base,
		system: {
			...system,
			parallel: {
				monthly: [
					{
						month: "2026-05",
						turboCalls: 3,
						extractCalls: 1,
						imageCalls: 1,
						costUsd: 0.4,
					},
					{
						month: "2026-06",
						turboCalls: 5,
						extractCalls: 4,
						imageCalls: 0,
						costUsd: 0.9,
					},
				],
				pictureTrackingSince: "2026-06-10T00:00:00Z",
				pictureMonths: [
					{
						month: "2026-05",
						coverage: "none",
						normalChatTurns: 0,
						attempts: 0,
						failed: 0,
						empty: 0,
						candidates: 0,
						searchedTurns: 0,
						extraAttempts: 0,
						meteredExtraCalls: 0,
						extraListMicros: 0,
						extraBilledMicros: 0,
						imageCalls: 1,
						imageListMicros: 1000,
						imageBilledMicros: 0,
						sharedListMicros: 4000,
						sharedBilledMicros: 0,
						shown: 0,
						loaded: 0,
						loadFailed: 0,
					},
					{
						month: "2026-06",
						coverage: "partial",
						normalChatTurns: 20,
						attempts: 4,
						failed: 1,
						empty: 1,
						candidates: 8,
						searchedTurns: 2,
						extraAttempts: 2,
						meteredExtraCalls: 1,
						extraListMicros: 1000,
						extraBilledMicros: 250,
						imageCalls: 3,
						imageListMicros: 3000,
						imageBilledMicros: 250,
						sharedListMicros: 5000250,
						sharedBilledMicros: 250,
						shown: 4,
						loaded: 2,
						loadFailed: 1,
					},
				],
				totalTurboCalls: 8,
				totalExtractCalls: 5,
				totalImageCalls: 1,
				totalCostUsd: 1.3,
				// The current month is 2026-06: $0.009 of the $5.00 allowance
				// used, all of it charged (the allowance was already spent).
				allowance: {
					allowanceMicros: 5_000_000,
					monthListMicros: 9_000,
					monthBilledMicros: 9_000,
					month: "2026-06",
				},
				monthRows: [
					{
						month: "2026-05",
						calls: 5,
						listMicros: 5_000,
						freeMicros: 1_000,
						billedMicros: 4_000,
					},
					{
						month: "2026-06",
						calls: 9,
						listMicros: 9_000,
						freeMicros: 0,
						billedMicros: 9_000,
					},
				],
			},
		},
	};
}

describe("SettingsSystemAnalytics (Phase B wave B3)", () => {
	beforeEach(() => {
		fetchAnalyticsMock.mockReset();
		fetchAnalyticsMock.mockResolvedValue(systemWithAvailabilityFixture());
	});

	it("renders the System Overview stats on the default Overview tab", () => {
		const { getByText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		expect(getByText("System Overview")).toBeInTheDocument();
		expect(getByText("Active users this month")).toBeInTheDocument();
		expect(getByText("Total conversations")).toBeInTheDocument();
	});

	it("steps from All Time to the newest month via the shared PeriodNav", async () => {
		const onSystemMonthChange = vi.fn();
		const { getByLabelText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange,
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByLabelText("Previous month"));

		expect(onSystemMonthChange).toHaveBeenCalledWith("2026-06");
	});

	it("steps to an older month from a selected month", async () => {
		const onSystemMonthChange = vi.fn();
		const { getByLabelText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: "2026-06",
			onSystemMonthChange,
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByLabelText("Previous month"));

		expect(onSystemMonthChange).toHaveBeenCalledWith("2026-05");
	});

	it("renders the Per-User Breakdown under the By user tab", async () => {
		const { getByRole, getByText, queryByText } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithPerUserFixture(),
				modelNames: { model2: "Model 2" },
				onRetry: vi.fn(),
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			},
		);

		// Not shown until the By user tab is active.
		expect(queryByText("Per-User Breakdown")).not.toBeInTheDocument();

		await fireEvent.click(getByRole("tab", { name: "By user" }));

		expect(getByText("Per-User Breakdown")).toBeInTheDocument();
		expect(getByText("User Two")).toBeInTheDocument();
	});

	// Two things the person wrote against seven calls the platform billed —
	// the same shape the read-model test seeds. The row must say 2 under
	// "Messages" and 7 only under "Model calls", while the money and the
	// tokens still describe all seven.
	function messageGrainPerUserFixture(): AnalyticsResponse {
		return {
			...systemFixture(),
			perUser: [
				{
					userId: "writer-1",
					displayName: "Writer One",
					email: "writer@example.com",
					messageCount: 2,
					modelCalls: 7,
					avgGenerationMs: 600,
					totalTokens: 770,
					promptTokens: 700,
					outputTokens: 70,
					reasoningTokens: 0,
					totalCostUsd: 7,
					favoriteModel: "model1",
					conversationCount: 1,
				},
			],
		};
	}

	function byUserRowText(container: HTMLElement): string[][] {
		const table = container.querySelector(
			"#system-analytics-byuser-panel table",
		);
		if (!table) throw new Error("the By user tab rendered no table");
		return [...table.querySelectorAll("tbody tr")].map((row) =>
			[...row.querySelectorAll("td")].map((cell) =>
				(cell.textContent ?? "").trim(),
			),
		);
	}

	it("shows user-authored messages in the By user table, and the billed calls in their own column", async () => {
		const { getByRole, container } = render(SettingsSystemAnalytics, {
			analyticsData: messageGrainPerUserFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "By user" }));

		const panel = container.querySelector(
			"#system-analytics-byuser-panel",
		) as HTMLElement;
		// The sort caret rides in the header button's text; the label is what
		// this assertion is about.
		const headers = [...panel.querySelectorAll("thead th")].map((cell) =>
			(cell.textContent ?? "").replace(/[▲▼]/g, "").trim(),
		);
		expect(headers).toEqual([
			"User",
			// Sorted by this one on arrival, which is what the caret above marks.
			"Messages",
			"Conversations",
			"Model calls",
			"Total tokens",
			"Cost",
		]);
		expect(byUserRowText(container)).toEqual([
			["Writer One", "2", "1", "7", "770", "$7.00"],
		]);
	});

	it("plots user-authored messages in the top-10 By user bars", async () => {
		chartConfigs.length = 0;
		const { getByRole } = render(SettingsSystemAnalytics, {
			analyticsData: messageGrainPerUserFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "By user" }));
		await vi.waitFor(() => {
			expect(chartConfigs.length).toBeGreaterThan(0);
		});

		const datasets = chartConfigs.at(-1)?.data?.datasets ?? [];
		expect(chartConfigs.at(-1)?.data?.labels).toEqual(["Writer One"]);
		expect(datasets.map((set) => [set.label, set.data])).toEqual([
			["Messages", [2]],
			["Conversations", [1]],
		]);
	});

	it("sorts the By user table by messages written, not by calls billed", async () => {
		const base = messageGrainPerUserFixture();
		const [writerOne] = base.perUser ?? [];
		const { getByRole, container } = render(SettingsSystemAnalytics, {
			analyticsData: {
				...base,
				perUser: [
					writerOne,
					{
						...writerOne,
						userId: "writer-2",
						displayName: "Writer Two",
						email: "writer2@example.com",
						// More written, less billed: first by messages, last by calls.
						messageCount: 5,
						modelCalls: 1,
						conversationCount: 2,
					},
				],
			},
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "By user" }));

		expect(
			byUserRowText(container).map((cells) => [cells[0], cells[1]]),
		).toEqual([
			["Writer Two", "5"],
			["Writer One", "2"],
		]);
	});

	it("renders the Excluded Users control under the By user tab", async () => {
		const { getByRole, getByText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [
				{ id: "user-2", email: "user2@example.com", name: "User Two" },
			],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "By user" }));

		const excludedCard = getByText("Excluded Users").closest("section");
		expect(excludedCard).not.toBeNull();
		expect(
			within(excludedCard as HTMLElement).getByText("User Two"),
		).toBeInTheDocument();
	});

	it("renders the per-model usage table under the Usage by model tab", async () => {
		const { getByRole, getByText, getAllByText } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithByModelFixture(),
				modelNames: {},
				onRetry: vi.fn(),
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			},
		);

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));

		expect(getByText("Model A")).toBeInTheDocument();
		expect(getByText("OpenAI")).toBeInTheDocument();
		// 591 appears in both the model row and the pinned total row.
		expect(getAllByText("591").length).toBeGreaterThan(0);
		// DataTable uses the UI language and a narrow USD symbol for Intl currency
		// formatter (2 dp), so the output is the same on every machine.
		expect(getAllByText("$1.23").length).toBeGreaterThan(0);
	});

	it("shows an empty state when byModel is empty on the Usage by model tab", async () => {
		const { getByRole, getByText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));

		expect(getByText("No analytics data yet.")).toBeInTheDocument();
	});

	it("renders the Parallel API tab only when parallel data is present", async () => {
		const { getByRole, getByText, queryByRole } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithParallelFixture(),
				modelNames: {},
				onRetry: vi.fn(),
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			},
		);

		expect(queryByRole("tab", { name: "Parallel API" })).toBeInTheDocument();

		await fireEvent.click(getByRole("tab", { name: "Parallel API" }));

		expect(getByText("Turbo searches")).toBeInTheDocument();
		expect(getByText("Extract fetches")).toBeInTheDocument();
		expect(
			getByRole("columnheader", { name: /image searches/i }),
		).toBeInTheDocument();
		expect(getByText("Parallel cost")).toBeInTheDocument();
		expect(getByText("Total calls")).toBeInTheDocument();
	});

	it("separates searched turns, embedded pictures, browser outcomes and sub-cent billing", async () => {
		const { getByRole, getByTestId, rerender } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithParallelFixture(),
				modelNames: {},
				onRetry: vi.fn(),
			},
		);
		await fireEvent.click(getByRole("tab", { name: "Parallel API" }));
		const panel = getByTestId("picture-search-analytics");
		expect(panel).toHaveTextContent("2 of 20");
		expect(panel).toHaveTextContent("10%");
		expect(
			within(panel).getByText("No load report").nextElementSibling,
		).toHaveTextContent("1");
		const extras = within(panel).getByRole("row", {
			name: /Additional searches/,
		});
		expect(extras).toHaveTextContent("$0.001");
		expect(extras).toHaveTextContent("$0.00025");
		expect(panel).toHaveTextContent("10 June 2026");
		await rerender({
			analyticsData: systemWithParallelFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: "2026-05",
		});
		expect(panel).toHaveTextContent("This month predates picture tracking");
		expect(panel).toHaveTextContent("$0.001");
		expect(within(panel).queryByText("No load report")).not.toBeInTheDocument();
	});

	it("shows the allowance meter, the counted-cost tile and the month columns", async () => {
		const { getByRole, getByTestId, getByText } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithParallelFixture(),
				modelNames: {},
				onRetry: vi.fn(),
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			},
		);

		await fireEvent.click(getByRole("tab", { name: "Parallel API" }));

		// The used figure is the month's list price against the allowance, and
		// the reset line's figure is what users were charged — the same month,
		// two different numbers, which is the whole point of the meter.
		const meter = getByTestId("parallel-allowance-meter");
		expect(meter.textContent).toContain("$0.009");
		expect(meter.textContent).toContain("of $5.00 free allowance used");
		expect(meter.textContent).toContain("users are charged $0.009");
		expect(meter.textContent).toContain("July");

		// $0.009 of $5.00 — the bar tracks the allowance consumed, not the
		// money charged.
		const fill = getByTestId("parallel-allowance-fill");
		expect(Number.parseFloat(fill.style.width)).toBeCloseTo(0.18, 2);

		expect(getByText("Counted as cost")).toBeInTheDocument();
		expect(getByText("Free usage")).toBeInTheDocument();
		expect(getByText("Counted cost")).toBeInTheDocument();
		expect(getByText("Calls")).toBeInTheDocument();
	});

	it("fills the allowance bar when there is no allowance to absorb anything", async () => {
		const fixture = systemWithParallelFixture();
		const parallel = fixture.system?.parallel;
		if (!parallel) throw new Error("the fixture must carry parallel data");
		// An allowance of zero charges everything, so the bar has no headroom
		// left to show — it must not read as an untouched allowance.
		parallel.allowance = {
			allowanceMicros: 0,
			monthListMicros: 9_000,
			monthBilledMicros: 9_000,
			month: "2026-06",
		};

		const { getByRole, getByTestId } = render(SettingsSystemAnalytics, {
			analyticsData: fixture,
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "Parallel API" }));

		expect(getByTestId("parallel-allowance-fill").style.width).toBe("100%");
	});

	it("omits the Parallel API tab when there is no parallel data", () => {
		const { queryByRole } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		expect(
			queryByRole("tab", { name: "Parallel API" }),
		).not.toBeInTheDocument();
	});

	it("disables Chart.js animation under prefers-reduced-motion (ADR-0043 Wave 9)", async () => {
		reducedMotionMatchMedia();
		chartConfigs.length = 0;

		// Overview now draws its columns with the shared chassis chart; the
		// By user tab is where Chart.js still runs.
		const { getByRole } = render(SettingsSystemAnalytics, {
			analyticsData: {
				...systemFixture(),
				perUser: [
					{
						userId: "user-1",
						displayName: "User One",
						email: "user1@example.com",
						messageCount: 10,
						modelCalls: 24,
						avgGenerationMs: 100,
						totalTokens: 1000,
						promptTokens: 600,
						outputTokens: 400,
						reasoningTokens: 0,
						totalCostUsd: 1,
						favoriteModel: null,
						conversationCount: 2,
					},
				],
			},
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "By user" }));

		await vi.waitFor(() => {
			expect(chartConfigs.length).toBeGreaterThan(0);
		});

		for (const config of chartConfigs) {
			expect(config.options?.animation).toBe(false);
		}
	});

	it("splits the hero between LLM and Parallel spend, to two decimals", () => {
		const { container } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		const hero = container.querySelector(".system-analytics-headline");
		expect(hero?.textContent).toMatch(/\$\d+\.\d{2}(\D|$)/);
		expect(hero?.textContent).not.toMatch(/\$\d+\.\d{4}/);
	});

	// Analytics overhaul (frontend half) — status badge, retired grouping, and
	// the "Show retired" toggle on the Usage by model tab.
	it("shows status badges, hides retired models by default, and reveals them via Show retired", async () => {
		const { getByRole, getByText, getByLabelText, queryByText } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithAvailabilityFixture(),
				modelNames: {},
				onRetry: vi.fn(),
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			},
		);

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));

		expect(getByText("Model Active")).toBeInTheDocument();
		expect(getByText("Model Disabled")).toBeInTheDocument();
		expect(getByText("Active")).toBeInTheDocument();
		expect(getByText("Disabled")).toBeInTheDocument();
		// Retired models are hidden until "Show retired" is toggled on.
		expect(queryByText("Model Removed")).not.toBeInTheDocument();
		expect(
			queryByText("Retired · no longer offered by any provider"),
		).not.toBeInTheDocument();

		await fireEvent.click(getByLabelText("Show retired"));

		expect(getByText("Model Removed")).toBeInTheDocument();
		expect(
			getByText("Retired · no longer offered by any provider"),
		).toBeInTheDocument();
		expect(getByText("Removed")).toBeInTheDocument();
	});

	// Analytics overhaul (frontend half) — the User/Provider/Model filters
	// call GET /api/analytics (via fetchAnalytics) with the new filter params.
	it("calls fetchAnalytics with the selected filter params", async () => {
		const { getByRole, getByLabelText } = render(SettingsSystemAnalytics, {
			analyticsData: systemWithAvailabilityFixture(),
			modelNames: { "model-active": "Model Active" },
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [
				{ id: "user-2", email: "user2@example.com", name: "User Two" },
			],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));

		await fireEvent.change(getByLabelText("User"), {
			target: { value: "user-2" },
		});

		await vi.waitFor(() => {
			expect(fetchAnalyticsMock).toHaveBeenCalledWith(
				false,
				undefined,
				undefined,
				undefined,
				{ userId: "user-2", modelId: null, providerId: null },
			);
		});

		await fireEvent.change(getByLabelText("Model"), {
			target: { value: "model-active" },
		});

		await vi.waitFor(() => {
			expect(fetchAnalyticsMock).toHaveBeenCalledWith(
				false,
				undefined,
				undefined,
				undefined,
				{ userId: "user-2", modelId: "model-active", providerId: null },
			);
		});
	});

	// A filtered fetch that fails used to be swallowed, leaving the previous
	// (differently filtered) numbers on screen as if they were the result.
	it("surfaces a failed filtered fetch in the page error state", async () => {
		fetchAnalyticsMock.mockRejectedValue(new Error("Filtered fetch failed"));
		const onRetry = vi.fn();
		const { getByRole, getByLabelText, getByText } = render(
			SettingsSystemAnalytics,
			{
				analyticsData: systemWithAvailabilityFixture(),
				modelNames: { "model-active": "Model Active" },
				onRetry,
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [
					{ id: "user-2", email: "user2@example.com", name: "User Two" },
				],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			},
		);

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));
		await fireEvent.change(getByLabelText("User"), {
			target: { value: "user-2" },
		});

		await vi.waitFor(() => {
			expect(getByText("Filtered fetch failed")).toBeInTheDocument();
		});

		fetchAnalyticsMock.mockResolvedValue(systemWithAvailabilityFixture());
		await fireEvent.click(getByRole("button", { name: "Retry" }));

		expect(onRetry).toHaveBeenCalled();
		await vi.waitFor(() => {
			expect(getByRole("tab", { name: "Usage by model" })).toBeInTheDocument();
		});
	});

	// Analytics overhaul (frontend half) — the Tools & latency tab renders
	// from the new read-model sections, and its top-10 tables expand/collapse.
	describe("Tools & latency tab", () => {
		it("renders the tools, commands/skills, and latency-by-prompt-size cards", async () => {
			const { getByRole, getByText, getAllByText } = render(
				SettingsSystemAnalytics,
				{
					analyticsData: systemWithToolsAndLatencyFixture(),
					modelNames: {},
					onRetry: vi.fn(),
					selectedSystemMonth: null,
					onSystemMonthChange: vi.fn(),
					allUsers: [],
					excludedUserIds: [],
					onExcludedUsersChange: vi.fn(),
				},
			);

			await fireEvent.click(getByRole("tab", { name: "Tools & latency" }));

			expect(getByText("tool_0")).toBeInTheDocument();
			expect(getByText("Commands, skills and actions")).toBeInTheDocument();
			expect(getByText("action_0")).toBeInTheDocument();
			expect(getAllByText("Command").length).toBeGreaterThan(0);
			expect(getByText("Latency by prompt size")).toBeInTheDocument();
			expect(getByText("<10k")).toBeInTheDocument();
		});

		it("caps the tools table at 10 rows and expands/collapses via View all / Show fewer", async () => {
			const { getByRole, getByText, queryByText } = render(
				SettingsSystemAnalytics,
				{
					analyticsData: systemWithToolsAndLatencyFixture(),
					modelNames: {},
					onRetry: vi.fn(),
					selectedSystemMonth: null,
					onSystemMonthChange: vi.fn(),
					allUsers: [],
					excludedUserIds: [],
					onExcludedUsersChange: vi.fn(),
				},
			);

			await fireEvent.click(getByRole("tab", { name: "Tools & latency" }));

			// 12 tools total, sorted by calls desc by default -> tool_0..tool_9 (top 10).
			expect(getByText("tool_9")).toBeInTheDocument();
			expect(queryByText("tool_10")).not.toBeInTheDocument();
			const viewAll = getByText("Showing 10 of 12 · View all 12 →");
			expect(viewAll).toBeInTheDocument();

			await fireEvent.click(viewAll);

			expect(getByText("tool_10")).toBeInTheDocument();
			expect(getByText("tool_11")).toBeInTheDocument();
			const showFewer = getByText("Show fewer");
			expect(showFewer).toBeInTheDocument();

			await fireEvent.click(showFewer);

			expect(queryByText("tool_10")).not.toBeInTheDocument();
		});

		// The server-observed redo kinds (the "answer was wrong" proxy) get
		// their own labels in both languages instead of falling through to the
		// generic "Click" a UI action gets.
		it("labels regenerate and edit_resend rows by kind, in English and Hungarian", async () => {
			const fixture = systemWithToolsAndLatencyFixture();
			const { getByRole, container } = render(SettingsSystemAnalytics, {
				analyticsData: {
					...fixture,
					commandsAndSkills: [
						{ kind: "regenerate", name: "regenerate", count: 7 },
						{ kind: "edit_resend", name: "edit_resend", count: 5 },
						{ kind: "follow_up_click", name: "Tell me more", count: 3 },
					],
				},
				modelNames: {},
				onRetry: vi.fn(),
				selectedSystemMonth: null,
				onSystemMonthChange: vi.fn(),
				allUsers: [],
				excludedUserIds: [],
				onExcludedUsersChange: vi.fn(),
			});

			await fireEvent.click(getByRole("tab", { name: "Tools & latency" }));

			const pills = () =>
				[...container.querySelectorAll(".kind-pill")].map(
					(node) => node.textContent?.trim() ?? "",
				);
			expect(pills()).toEqual(["Regenerate", "Edit & resend", "Click"]);

			const { uiLanguage } = await import("$lib/stores/settings");
			uiLanguage.set("hu");
			await tick();
			const huPills = pills();
			uiLanguage.set("en");
			expect(huPills).toEqual([
				"Újragenerálás",
				"Szerkesztés és újraküldés",
				"Kattintás",
			]);
		});
	});

	// The stat row and the table's pinned Total row sit inside the SAME card,
	// so they must describe the same set of models: a retired model's spend
	// must not disappear from the card's arithmetic just because its row moved
	// into the collapsed group below.
	it("totals every model in scope in the pinned Total row, retired included", async () => {
		const { getByRole, container } = render(SettingsSystemAnalytics, {
			analyticsData: systemWithRetiredSpendFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));

		const statValues = [...container.querySelectorAll(".stat-num")]
			.map((node) => node.textContent?.trim() ?? "")
			.join(" ");
		expect(statValues).toContain("$6.00");
		expect(statValues).toContain("30");
		expect(statValues).toContain("3,000");

		const totalRow = [...container.querySelectorAll("table tfoot tr")]
			.at(-1)
			?.textContent?.replace(/\s+/g, " ");
		expect(totalRow).toContain("Total");
		expect(totalRow).toContain("$6.00");
		expect(totalRow).toContain("30");
		expect(totalRow).toContain("3,000");
	});

	// Every prompt-size bucket is always present in the read model (n: 0 when
	// empty), so "is there data?" is a turn in some bucket — not a non-empty
	// row list, which renders five rows of em-dashes instead of the empty
	// state.
	it("shows the latency empty state when no prompt-size bucket has any turns", async () => {
		const { getByRole, container } = render(SettingsSystemAnalytics, {
			analyticsData: systemWithEmptyLatencyFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "Tools & latency" }));

		const latencyCard = [...container.querySelectorAll("section")]
			.filter((node) => node.textContent?.includes("Latency by prompt size"))
			.at(-1);
		expect(latencyCard).toBeTruthy();
		expect(latencyCard?.querySelector("table")).toBeNull();
		expect(latencyCard?.textContent).toContain("No analytics data yet.");
	});

	// The Tools/Commands/Latency column lists must follow the UI language the
	// way the card titles (and the byModel columns) do — a plain const would
	// freeze the labels in whatever language was active at mount.
	it("relabels the Tools table when the UI language changes", async () => {
		const { getByRole, container } = render(SettingsSystemAnalytics, {
			analyticsData: systemWithToolsAndLatencyFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		await fireEvent.click(getByRole("tab", { name: "Tools & latency" }));
		const { uiLanguage } = await import("$lib/stores/settings");
		uiLanguage.set("hu");
		await tick();

		const headers = [...container.querySelectorAll("thead th")]
			.map((node) => node.textContent?.trim() ?? "")
			.join(" | ");
		const cardTitles = [...container.querySelectorAll("h3")]
			.map((node) => node.textContent?.trim() ?? "")
			.join(" | ");
		uiLanguage.set("en");
		expect(cardTitles).toContain("Eszközök");
		expect(headers).toContain("Eszköz");
	});

	// The User/Provider/Model filters only narrow the two tabs that read the
	// filtered read model. Drawn above Overview or By user they are controls
	// that change nothing — and on Overview they would leave the hero (from the
	// unfiltered prop) disagreeing with the Total row of the table below it.
	it("offers the filters only on the tabs that honour them", async () => {
		const { getByRole, queryByLabelText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: null,
			onSystemMonthChange: vi.fn(),
			allUsers: [{ id: "user-1", email: "one@example.com", name: "One" }],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		expect(queryByLabelText("User")).toBeNull();
		expect(queryByLabelText("Provider")).toBeNull();

		await fireEvent.click(getByRole("tab", { name: "Usage by model" }));
		expect(queryByLabelText("User")).not.toBeNull();
		expect(queryByLabelText("Provider")).not.toBeNull();

		await fireEvent.click(getByRole("tab", { name: "By user" }));
		expect(queryByLabelText("User")).toBeNull();
	});

	// The numerator counts users left AFTER the excluded accounts are dropped,
	// so the denominator has to drop them too — otherwise excluding an admin
	// makes the ratio look worse, which is the opposite of what it is for.
	it("takes the excluded accounts out of the active-users denominator", () => {
		const { getByText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixture(),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: "2026-06",
			onSystemMonthChange: vi.fn(),
			allUsers: [
				{ id: "user-1", email: "one@example.com", name: "One" },
				{ id: "user-2", email: "two@example.com", name: "Two" },
				{ id: "admin-1", email: "admin@example.com", name: "Admin" },
				{ id: "admin-2", email: "admin2@example.com", name: "Admin Two" },
			],
			excludedUserIds: ["admin-1", "admin-2"],
			onExcludedUsersChange: vi.fn(),
		});

		const tile = getByText("Active users this month").closest(".stat");
		expect(tile?.textContent).toContain("1 / 2");
	});

	it("never lets the denominator fall below the users actually seen", () => {
		const { getByText } = render(SettingsSystemAnalytics, {
			analyticsData: systemFixtureWithUsers(9),
			modelNames: {},
			onRetry: vi.fn(),
			selectedSystemMonth: "2026-06",
			onSystemMonthChange: vi.fn(),
			allUsers: [{ id: "user-1", email: "one@example.com", name: "One" }],
			excludedUserIds: [],
			onExcludedUsersChange: vi.fn(),
		});

		// "9 / 1" is not a fact about anything.
		const tile = getByText("Active users this month").closest(".stat");
		expect(tile?.textContent).toContain("9 / 9");
	});
});
