// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uiLanguage } from "$lib/stores/settings";

vi.mock("$lib/client/api/system", () => ({
	fetchSystemCapabilities: vi.fn(),
}));
vi.mock("$lib/client/api/admin-memory-health", () => ({
	fetchMemoryHealthSummary: vi.fn(),
}));

import { fetchMemoryHealthSummary } from "$lib/client/api/admin-memory-health";
import { fetchSystemCapabilities } from "$lib/client/api/system";
import { noteMemoryHealth } from "$lib/stores/memory-attention";
import DegradedCapabilitiesBanner from "./DegradedCapabilitiesBanner.svelte";

const mockFetch = fetchSystemCapabilities as ReturnType<typeof vi.fn>;

const mockSummary = fetchMemoryHealthSummary as ReturnType<typeof vi.fn>;
const overall = (over: object = {}) => ({
	needsAttention: 0,
	waiting: 0,
	failed: 0,
	setAside: 0,
	oldestWaitingAt: null,
	worker: { on: true, restoreHold: false, draining: false },
	notLearning: { paused: 0, notOnHindsight: 0 },
	deletedAccounts: { waiting: 0, late: 0, failed: 0 },
	...over,
});
const needing = (needsAttention: number) => ({
	overall: overall({ needsAttention }),
});

const degradedResponse = {
	degraded: [
		{
			tool: "image_search",
			backend: "Parallel API",
			since: "2026-09-05T10:00:00.000Z",
		},
		{
			tool: "map_route",
			backend: "OpenRouteService",
			since: "2026-09-05T10:00:00.000Z",
		},
		{
			tool: "map_route",
			backend: "Geocoder (Nominatim)",
			since: "2026-09-05T10:00:00.000Z",
		},
	],
	checkedAt: "2026-09-05T10:00:00.000Z",
};

describe("DegradedCapabilitiesBanner", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query.includes("prefers-reduced-motion"),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
		}));
		sessionStorage.clear();
		mockFetch.mockResolvedValue(degradedResponse);
		mockSummary.mockResolvedValue(needing(0));
	});

	afterEach(() => {
		uiLanguage.set("en");
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("stays hidden when nothing is degraded", async () => {
		mockFetch.mockResolvedValue({ degraded: [], checkedAt: "" });
		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });

		await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});

	it("stays hidden for members and never polls capability status", async () => {
		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: false });

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it("links admins to the tool health section", async () => {
		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });

		const link = await screen.findByTestId("degraded-capabilities-admin-link");
		expect(link).toHaveAttribute("href", "/settings?section=tool-health");
		expect(link).toHaveTextContent("Open tool health");
	});

	it("dismisses for the session and stays hidden for the same degraded set", async () => {
		const first = render(DegradedCapabilitiesBanner, {
			pollMs: 0,
			isAdmin: true,
		});
		await screen.findByRole("status");

		await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
		await waitFor(() =>
			expect(screen.queryByRole("status")).not.toBeInTheDocument(),
		);
		first.unmount();

		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
		await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
		expect(screen.queryByRole("status")).not.toBeInTheDocument();
	});

	it("re-shows the banner when a different tool degrades after dismissal", async () => {
		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
		await screen.findByRole("status");
		await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
		await waitFor(() =>
			expect(screen.queryByRole("status")).not.toBeInTheDocument(),
		);

		mockFetch.mockResolvedValue({
			degraded: [
				{
					tool: "research_web",
					backend: "Parallel API",
					since: "2026-09-05T10:05:00.000Z",
				},
			],
			checkedAt: "2026-09-05T10:05:00.000Z",
		});
		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });

		const banner = await screen.findByRole("status");
		expect(banner).toHaveTextContent("web research");
	});

	it("polls on the configured interval", async () => {
		vi.useFakeTimers();
		render(DegradedCapabilitiesBanner, { pollMs: 1_000, isAdmin: true });
		expect(mockFetch).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(1_000);
		expect(mockFetch).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(mockFetch).toHaveBeenCalledTimes(3);
	});

	it("uses Hungarian copy when the UI language is Hungarian", async () => {
		uiLanguage.set("hu");
		render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });

		const banner = await screen.findByRole("status");
		expect(banner).toHaveTextContent(
			"Néhány képesség korlátozottan működik: képkeresés, útvonaltervezés",
		);
		expect(screen.getByRole("button", { name: "Elrejtés" })).toBeVisible();
	});

	describe("about Memory", () => {
		const FIVE_MINUTES = 5 * 60_000;
		const band = () => screen.queryByTestId("memory-attention-band");
		let clock = Date.parse("2026-12-27T12:00:00.000Z");

		beforeEach(() => {
			// What the store knows outlives a test: each starts with an answer gone stale.
			clock += 10 * FIVE_MINUTES;
			vi.useFakeTimers({ now: clock, shouldAdvanceTime: true });
			noteMemoryHealth(overall({ needsAttention: 0 }));
			clock += FIVE_MINUTES;
			vi.setSystemTime(clock);
			mockFetch.mockResolvedValue({ degraded: [], checkedAt: "" });
		});

		it("says for how many accounts and leads to the page", async () => {
			mockSummary.mockResolvedValue(needing(2));
			render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });

			await waitFor(() =>
				expect(band()).toHaveTextContent(
					"Memory needs attention for 2 accounts",
				),
			);
			expect(screen.getByTestId("memory-attention-link")).toHaveAttribute(
				"href",
				"/admin#memory",
			);
		});

		it.each([
			[
				"the setting is off",
				{ on: false, restoreHold: false, draining: false },
				"Its background work is switched off",
				"háttérfeldolgozása ki van kapcsolva",
			],
			[
				"a backup is being checked",
				{ on: true, restoreHold: true, draining: false },
				"A restored backup is being checked",
				"visszaállított mentés",
			],
		])(
			"says that nobody learns while %s, as one band before the accounts",
			async (_, worker, en, hu) => {
				mockSummary.mockResolvedValue({
					overall: overall({ needsAttention: 2, waiting: 35, worker }),
				});
				render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
				await waitFor(() =>
					expect(band()).toHaveTextContent("Memory has stopped learning"),
				);
				expect(band()).toHaveTextContent(en);
				expect(screen.getAllByRole("status")).toHaveLength(1);
				expect(screen.getByTestId("memory-attention-link")).toHaveAttribute(
					"href",
					"/admin#memory",
				);
				uiLanguage.set("hu");
				await waitFor(() => expect(band()).toHaveTextContent(hu));
				expect(mockSummary).toHaveBeenCalledTimes(1);

				// Out of the way, it does not take the accounts' message with it.
				await fireEvent.click(screen.getByRole("button", { name: "Elrejtés" }));
				await waitFor(() =>
					expect(band()).toHaveTextContent(
						"2 fiók memóriája figyelmet igényel",
					),
				);
			},
		);

		it("waits on a phone's chat until the tools' message is dismissed", async () => {
			vi.stubGlobal("matchMedia", () => ({
				matches: true,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
			}));
			mockFetch.mockResolvedValue(degradedResponse);
			mockSummary.mockResolvedValue(needing(2));
			render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
			await screen.findByTestId("degraded-capabilities-banner");
			await vi.advanceTimersByTimeAsync(100);
			expect(mockSummary).toHaveBeenCalledTimes(1);
			expect(band()).not.toBeInTheDocument();

			await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
			await waitFor(() => expect(band()).toBeInTheDocument());
		});

		it.each([
			["card", false],
			["strip", true],
		] as const)(
			"shows both where there is room (%s, small window: %s)",
			async (variant, matches) => {
				vi.stubGlobal("matchMedia", () => ({
					matches,
					addEventListener: vi.fn(),
					removeEventListener: vi.fn(),
				}));
				mockFetch.mockResolvedValue(degradedResponse);
				mockSummary.mockResolvedValue(needing(2));
				render(DegradedCapabilitiesBanner, {
					pollMs: 0,
					isAdmin: true,
					variant,
				});
				await waitFor(() => expect(band()).toBeInTheDocument());
				expect(
					await screen.findByTestId("degraded-capabilities-banner"),
				).toBeInTheDocument();
			},
		);

		it("says when memories of deleted accounts may be left", async () => {
			mockSummary.mockResolvedValue({
				overall: overall({
					deletedAccounts: { waiting: 0, late: 0, failed: 1 },
				}),
			});
			render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
			await waitFor(() =>
				expect(band()).toHaveTextContent("1 deletion has not finished"),
			);
			expect(band()).toHaveTextContent("accounts that no longer exist");
		});

		it("asks nothing for members, and shows them nothing", async () => {
			noteMemoryHealth(overall({ needsAttention: 2 }));
			vi.setSystemTime(clock + 2 * FIVE_MINUTES);
			render(DegradedCapabilitiesBanner, { pollMs: 1000, isAdmin: false });
			await vi.advanceTimersByTimeAsync(5000);

			expect(mockSummary).not.toHaveBeenCalled();
			expect(band()).not.toBeInTheDocument();
		});

		it("does not ask again on every page, only on its own timer", async () => {
			const first = render(DegradedCapabilitiesBanner, { isAdmin: true });
			await waitFor(() => expect(mockSummary).toHaveBeenCalledTimes(1));
			first.unmount();
			render(DegradedCapabilitiesBanner, { isAdmin: true });
			await vi.advanceTimersByTimeAsync(1000);
			expect(mockSummary).toHaveBeenCalledTimes(1);

			await vi.advanceTimersByTimeAsync(FIVE_MINUTES);
			expect(mockSummary).toHaveBeenCalledTimes(2);
		});

		it("stays dismissed until one more account needs attention", async () => {
			mockSummary.mockResolvedValue(needing(2));
			const first = render(DegradedCapabilitiesBanner, {
				pollMs: 0,
				isAdmin: true,
			});
			await waitFor(() => expect(band()).toBeInTheDocument());
			await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
			await waitFor(() => expect(band()).not.toBeInTheDocument());
			first.unmount();

			render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
			await vi.advanceTimersByTimeAsync(100);
			expect(band()).not.toBeInTheDocument();
			noteMemoryHealth(overall({ needsAttention: 3 }));
			await waitFor(() => expect(band()).toBeInTheDocument());
		});

		it("goes when nothing needs attention, and comes back for new trouble", async () => {
			mockSummary.mockResolvedValue(needing(1));
			render(DegradedCapabilitiesBanner, { pollMs: 0, isAdmin: true });
			await waitFor(() => expect(band()).toBeInTheDocument());
			await fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

			noteMemoryHealth(overall({ needsAttention: 0 }));
			await waitFor(() => expect(band()).not.toBeInTheDocument());
			noteMemoryHealth(overall({ needsAttention: 1 }));
			await waitFor(() => expect(band()).toBeInTheDocument());
		});

		it("keeps what it knows when a read fails", async () => {
			mockSummary.mockResolvedValue(needing(1));
			render(DegradedCapabilitiesBanner, { pollMs: 1000, isAdmin: true });
			await waitFor(() => expect(band()).toBeInTheDocument());
			mockSummary.mockRejectedValue(new Error("nope"));
			await vi.advanceTimersByTimeAsync(2500);
			expect(band()).toBeInTheDocument();
		});
	});
});
