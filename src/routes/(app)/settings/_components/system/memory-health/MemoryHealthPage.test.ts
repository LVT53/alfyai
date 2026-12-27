// @vitest-environment jsdom
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "$lib/client/api/http";
import type {
	MemoryAccountDetail,
	MemoryAccountHealth,
	MemoryHealthReport,
	MemoryProblem,
} from "$lib/memory-health-types";
import { memoryTroubles } from "$lib/stores/memory-attention";
import { uiLanguage } from "$lib/stores/settings";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$lib/client/api/admin-memory-health", () => ({
	fetchMemoryHealth: vi.fn(),
	fetchMemoryHealthSummary: vi.fn(),
	fetchMemoryAccountHealth: vi.fn(),
	fetchHindsightStatus: vi.fn(),
	runMemoryHealthAction: vi.fn(),
}));

import { goto } from "$app/navigation";
import * as api from "$lib/client/api/admin-memory-health";
import MemoryHealthPage from "./MemoryHealthPage.svelte";

const health = vi.mocked(api.fetchMemoryHealth);
const accountHealth = vi.mocked(api.fetchMemoryAccountHealth);
const hindsight = vi.mocked(api.fetchHindsightStatus);
const run = vi.mocked(api.runMemoryHealthAction);

const NOW = "2026-12-27T12:00:00.000Z";
const EARLIER = "2026-12-27T09:00:00.000Z";
const NO_ACTIONS = {
	retry: 0,
	repair: 0,
	clear: 0,
	pause: false,
	resume: false,
};

function account(
	userId: string,
	over: Partial<MemoryAccountHealth> = {},
): MemoryAccountHealth {
	return {
		userId,
		name: userId,
		email: `${userId}@example.test`,
		state: "healthy",
		reason: null,
		needsAttention: false,
		since: null,
		lastLearnedAt: EARLIER,
		counts: { waiting: 0, failed: 0, setAside: 0 },
		oldestWaitingAt: null,
		lane: {
			workerId: "host-1",
			release: "abc123",
			seenAt: NOW,
			pausedAt: null,
		},
		actions: { ...NO_ACTIONS, pause: true },
		...over,
	};
}

const blocked = () =>
	account("Bea", {
		state: "failed",
		reason: "blocked",
		needsAttention: true,
		since: EARLIER,
		oldestWaitingAt: EARLIER,
		counts: { waiting: 34, failed: 35, setAside: 0 },
		actions: { ...NO_ACTIONS, retry: 35, repair: 1, pause: true },
	});

function report(
	accounts: MemoryAccountHealth[],
	worker: Partial<MemoryHealthReport["overall"]["worker"]> = {},
	overall: Partial<MemoryHealthReport["overall"]> = {},
): MemoryHealthReport {
	const sum = (key: "waiting" | "failed" | "setAside") =>
		accounts.reduce((total, each) => total + each.counts[key], 0);
	return {
		generatedAt: NOW,
		accounts,
		overall: {
			needsAttention: accounts.filter((each) => each.needsAttention).length,
			waiting: sum("waiting"),
			failed: sum("failed"),
			setAside: sum("setAside"),
			oldestWaitingAt: accounts[0]?.oldestWaitingAt ?? null,
			notLearning: { paused: 0, notOnHindsight: 0 },
			deletedAccounts: { waiting: 0, late: 0, failed: 0 },
			...overall,
			worker: { on: true, restoreHold: false, draining: false, ...worker },
		},
	};
}

const problems = (count: number): MemoryProblem[] =>
	Array.from({ length: count }, (_, index) => ({
		jobId: `job-${index}`,
		kind: "chat",
		status: "failed",
		group: "unreachable",
		code: "hindsight_unreachable",
		attempts: 3,
		since: EARLIER,
		retryable: true,
		nextTryAt: null,
	}));

const detailOf = (
	of: MemoryAccountHealth,
	list: MemoryProblem[] = [],
): MemoryAccountDetail => ({
	account: of,
	problems: list,
	problemsTotal: list.length,
});

const onOpenSetting = vi.fn();
const show = () => render(MemoryHealthPage, { onOpenSetting });
const row = (name: string) =>
	within(
		screen
			.getAllByTestId("memory-account-row")
			.find((each) => each.dataset.userId === name) as HTMLElement,
	).getByRole("button");

async function openAccount(name: string) {
	await screen.findByTestId("memory-accounts");
	row(name).focus();
	await fireEvent.click(row(name));
	return screen.findByRole("dialog", { name });
}

let hidden = false;
async function setHidden(value: boolean) {
	hidden = value;
	await fireEvent(document, new Event("visibilitychange"));
}

beforeEach(() => {
	vi.clearAllMocks();
	hidden = false;
	vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query.includes("prefers-reduced-motion"),
		addEventListener() {},
		removeEventListener() {},
	}));
	health.mockResolvedValue(report([blocked(), account("Anna")]));
	accountHealth.mockImplementation(async (userId) =>
		userId === "Bea"
			? detailOf(blocked(), problems(35))
			: detailOf(account(userId)),
	);
	hindsight.mockResolvedValue({ status: "ok", checkedAt: NOW });
});

afterEach(() => {
	uiLanguage.set("en");
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("the Memory page", () => {
	it("says whose Memory needs attention, why and since when", async () => {
		show();
		expect(screen.getByTestId("memory-loading")).toBeInTheDocument();
		expect(await screen.findByTestId("memory-headline")).toHaveTextContent(
			"1 account needs attention",
		);
		const attention = screen.getByTestId("memory-accounts-attention");
		expect(attention).toHaveTextContent("Bea");
		expect(attention).toHaveTextContent("Something failed");
		expect(attention).toHaveTextContent("for 3 h");
		expect(attention).toHaveTextContent("Last learned: 3 h ago");
		expect(screen.getByTestId("memory-accounts-others")).toHaveTextContent(
			"Up to date",
		);
		expect(get(memoryTroubles)).toEqual([{ kind: "accounts", count: 1 }]);
	});

	it("does not look healthy while the setting is off, and leads to it", async () => {
		health.mockResolvedValue(report([account("Anna")], { on: false }));
		show();
		const headline = await screen.findByTestId("memory-headline");
		expect(headline).toHaveTextContent("Memory is not learning");
		expect(headline).toHaveClass("notice--warning");
		await fireEvent.click(within(headline).getByRole("button"));
		expect(onOpenSetting).toHaveBeenCalledWith("HINDSIGHT_WORKER_ENABLED");
	});

	it("shows the accounts while Hindsight does not answer, and survives a failed check", async () => {
		let fail: (error: Error) => void = () => {};
		hindsight.mockReturnValue(
			new Promise((_, reject) => {
				fail = reject;
			}),
		);
		show();
		await screen.findByTestId("memory-accounts");
		expect(screen.getByTestId("memory-hindsight-status")).toHaveTextContent(
			"Checking…",
		);
		fail(new Error("nope"));
		await waitFor(() =>
			expect(screen.getByTestId("memory-hindsight-status")).toHaveTextContent(
				"Could not be checked",
			),
		);
		hindsight.mockResolvedValue({ status: "unreachable", checkedAt: NOW });
		await fireEvent.click(screen.getByRole("button", { name: "Re-check" }));
		expect(hindsight).toHaveBeenLastCalledWith({ refresh: true });
		await waitFor(() =>
			expect(screen.getByTestId("memory-headline")).toHaveTextContent(
				"Hindsight cannot be reached",
			),
		);
	});

	it("says when nobody has an account, and when it could not load", async () => {
		health.mockRejectedValueOnce(new Error("nope"));
		show();
		const failed = await screen.findByTestId("memory-load-failed");
		health.mockResolvedValue(report([]));
		await fireEvent.click(within(failed).getByRole("button"));
		expect(
			await screen.findByText("There are no accounts yet"),
		).toBeInTheDocument();
	});

	it("warns of memories of deleted accounts beside other trouble", async () => {
		health.mockResolvedValue(
			report(
				[blocked()],
				{},
				{ deletedAccounts: { waiting: 3, late: 1, failed: 1 } },
			),
		);
		show();
		expect(
			await screen.findByTestId("memory-deleted-accounts"),
		).toHaveTextContent("2 deletions have not finished");
	});

	it("counts what repairs itself apart from what failed", async () => {
		const mending = account("Bea", {
			state: "repairing",
			counts: { waiting: 0, failed: 0, repairing: 2, setAside: 1 },
		});
		health.mockResolvedValue(
			report([mending], {}, { repairing: 2, setAside: 1 }),
		);
		accountHealth.mockResolvedValue(detailOf(mending));
		show();
		expect(await screen.findByTestId("memory-headline")).toHaveTextContent(
			"Memory is working",
		);
		expect(screen.getByTestId("memory-headline")).toHaveTextContent(
			"putting it right by itself",
		);
		expect(screen.getByTestId("system-page-memory")).toHaveTextContent(
			"and 1 left out, and 2 being repaired",
		);
		const dialog = await openAccount("Bea");
		expect(dialog).toHaveTextContent("There is nothing for you to do.");
		expect(dialog).toHaveTextContent(/Puts itself right\s*2/);
	});

	it("leaves for Settings when the admin role is gone", async () => {
		health.mockRejectedValue(new ApiError("no", { status: 403 }));
		show();
		await waitFor(() => expect(goto).toHaveBeenCalled());
	});
});

describe("quiet refresh", () => {
	beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

	it("backs off, keeps what is on screen and never overlaps", async () => {
		show();
		await screen.findByTestId("memory-accounts");
		const before = row("Anna");
		expect(health).toHaveBeenCalledTimes(1);

		let answer: (value: MemoryHealthReport) => void = () => {};
		health.mockReturnValueOnce(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		await vi.advanceTimersByTimeAsync(5000);
		expect(health).toHaveBeenCalledTimes(2);
		// Unanswered: nothing else is asked however long it takes.
		await vi.advanceTimersByTimeAsync(120_000);
		expect(health).toHaveBeenCalledTimes(2);
		expect(before).toBeEnabled();

		answer({
			...report([blocked(), account("Anna")]),
			generatedAt: "2026-12-27T12:00:05.000Z",
		});
		await vi.advanceTimersByTimeAsync(9000);
		// Nothing changed but the clock, so the wait doubled.
		expect(health).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1500);
		expect(health).toHaveBeenCalledTimes(3);
		expect(row("Anna")).toBe(before);
	});

	it("rests in a hidden tab and reads at once when shown", async () => {
		show();
		await screen.findByTestId("memory-accounts");
		await setHidden(true);
		const calls = health.mock.calls.length;
		await vi.advanceTimersByTimeAsync(300_000);
		expect(health).toHaveBeenCalledTimes(calls);
		await setHidden(false);
		expect(health).toHaveBeenCalledTimes(calls + 1);
	});

	it("keeps the old answer and says so when a refresh fails", async () => {
		show();
		await screen.findByTestId("memory-accounts");
		health.mockRejectedValueOnce(new Error("nope"));
		await vi.advanceTimersByTimeAsync(5000);
		expect(await screen.findByTestId("memory-stale")).toBeInTheDocument();
		expect(row("Bea")).toBeInTheDocument();
		await fireEvent.click(
			within(screen.getByTestId("memory-stale")).getByRole("button"),
		);
		await waitFor(() =>
			expect(screen.queryByTestId("memory-stale")).not.toBeInTheDocument(),
		);
	});

	it("keeps the focus on a row that moves to the other group", async () => {
		show();
		await screen.findByTestId("memory-accounts");
		row("Bea").focus();
		health.mockResolvedValue(report([account("Anna"), account("Bea")]));
		await vi.advanceTimersByTimeAsync(5000);
		await waitFor(() =>
			expect(
				screen.queryByTestId("memory-accounts-attention"),
			).not.toBeInTheDocument(),
		);
		await waitFor(() => expect(row("Bea")).toHaveFocus());
	});
});

describe("one account", () => {
	it("folds 35 of a kind into one line and offers only what applies", async () => {
		show();
		const dialog = await openAccount("Bea");
		const lines = await within(dialog).findAllByTestId("memory-problem");
		expect(lines).toHaveLength(1);
		expect(lines[0]).toHaveTextContent("35 messages · failed · for 3 h");
		const actions = within(dialog).getByTestId("memory-actions");
		expect(
			within(actions)
				.getAllByRole("button")
				.map((button) => button.textContent?.trim()),
		).toEqual(["Try again", "Repair…", "Pause…"]);
		expect(actions).toHaveTextContent("Tries 35 failed items again.");
		expect(dialog).not.toHaveTextContent("hindsight_unreachable");
		await fireEvent.click(within(dialog).getByTestId("memory-technical"));
		expect(dialog).toHaveTextContent("hindsight_unreachable");
		expect(dialog).toHaveTextContent("job-4");
		expect(dialog).not.toHaveTextContent("job-5");
		expect(dialog).toHaveTextContent("and 30 more");
	});

	it("offers Try again for a failed deletion as soon as there is one to retry", async () => {
		const stuck = (retry: number) =>
			account("Bea", {
				state: "needs_look",
				reason: "deletion_failed",
				needsAttention: true,
				actions: { ...NO_ACTIONS, retry, pause: true },
			});
		health.mockResolvedValue(report([stuck(0)]));
		accountHealth.mockResolvedValue(detailOf(stuck(0)));
		const { unmount } = show();
		let dialog = await openAccount("Bea");
		expect(within(dialog).getByTestId("memory-no-action")).toHaveTextContent(
			"No button on this page can solve this yet.",
		);
		unmount();

		// What a Retry took up is on its way: that is no dead end.
		const onItsWay = {
			...stuck(0),
			counts: { waiting: 1, failed: 1, setAside: 0 },
		};
		health.mockResolvedValue(report([onItsWay]));
		accountHealth.mockResolvedValue(detailOf(onItsWay));
		const second = show();
		dialog = await openAccount("Bea");
		expect(within(dialog).getByTestId("memory-no-action")).toHaveTextContent(
			"Look again once",
		);
		second.unmount();

		health.mockResolvedValue(report([stuck(2)]));
		accountHealth.mockResolvedValue(detailOf(stuck(2)));
		show();
		dialog = await openAccount("Bea");
		expect(
			within(dialog).queryByTestId("memory-no-action"),
		).not.toBeInTheDocument();
		expect(
			within(dialog).getByRole("button", { name: "Try again" }),
		).toBeInTheDocument();
	});

	it("tries again without asking, says what happened and keeps the focus", async () => {
		const waiting = account("Bea", { state: "waiting", actions: NO_ACTIONS });
		run.mockImplementation(async () => {
			health.mockResolvedValue(report([account("Anna"), waiting]));
			accountHealth.mockResolvedValue(detailOf(waiting));
			return { action: "retry", affected: 35, detail: detailOf(waiting) };
		});
		show();
		const dialog = await openAccount("Bea");
		const button = within(dialog).getByRole("button", { name: "Try again" });
		button.focus();
		await fireEvent.click(button);
		expect(run).toHaveBeenCalledWith("Bea", "retry");
		const result = within(dialog).getByTestId("memory-action-result");
		await waitFor(() =>
			expect(result).toHaveTextContent("35 items will be tried again"),
		);
		expect(
			within(dialog).getByTestId("memory-account-dialog-state"),
		).toHaveTextContent("Waiting");
		// The button went with the problem, so the focus is on the answer.
		await waitFor(() => expect(result).toHaveFocus());

		await fireEvent.click(
			within(screen.getByTestId("dialog-shell-footer")).getByRole("button"),
		);
		// The row it was opened from has moved to the other group.
		await waitFor(() => expect(row("Bea")).toHaveFocus());
	});

	it("says what else a Retry leaves for later, and never as an error", async () => {
		run.mockResolvedValue({
			action: "retry",
			affected: 1,
			later: { byThemselves: 3, needRetry: 1 },
			detail: detailOf(blocked(), problems(4)),
		});
		show();
		const dialog = await openAccount("Bea");
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Try again" }),
		);
		const result = within(dialog).getByTestId("memory-action-result");
		await waitFor(() =>
			expect(within(result).getByRole("status")).toHaveTextContent(
				/1 item will.*3 more follow by themselves.*To try 1 more as well/,
			),
		);
		expect(within(result).queryByRole("alert")).not.toBeInTheDocument();
	});

	it.each([
		["Repair…", "repair", "Repair", "The chats themselves stay as they are"],
		["Pause…", "pause", "Pause", "own Memory switch does not change"],
	] as const)(
		"asks before %s and says what stays",
		async (label, action, confirm, keeps) => {
			run.mockResolvedValue({
				action,
				affected: 1,
				detail: detailOf(blocked(), problems(35)),
			});
			show();
			const dialog = await openAccount("Bea");
			const button = within(dialog).getByRole("button", { name: label });
			button.focus();
			await fireEvent.click(button);
			const question = await screen.findByRole("dialog", {
				name: `${confirm} Bea's Memory?`,
			});
			expect(question).toHaveTextContent(keeps);
			expect(within(question).getByText("Cancel")).toHaveFocus();
			await fireEvent.click(within(question).getByText("Cancel"));
			expect(run).not.toHaveBeenCalled();
			await waitFor(() => expect(button).toHaveFocus());

			await fireEvent.click(button);
			await fireEvent.click(await screen.findByTestId("confirm-delete"));
			expect(run).toHaveBeenCalledWith("Bea", action);
			await waitFor(() => expect(button).toHaveFocus());
		},
	);

	it("says in plain words that an action failed and lets it be pressed again", async () => {
		run.mockRejectedValue(new Error("SQLITE_BUSY"));
		show();
		const dialog = await openAccount("Bea");
		const button = within(dialog).getByRole("button", { name: "Try again" });
		await fireEvent.click(button);
		await waitFor(() =>
			expect(within(dialog).getByRole("alert")).toHaveTextContent(
				"That did not work",
			),
		);
		expect(dialog).not.toHaveTextContent("SQLITE_BUSY");
		expect(button).toHaveAttribute("aria-disabled", "false");
	});

	it("drops a refresh that began before the action", async () => {
		show();
		const dialog = await openAccount("Bea");
		await within(dialog).findAllByTestId("memory-problem");
		let answer: (value: MemoryHealthReport) => void = () => {};
		health.mockReturnValueOnce(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		await setHidden(false);
		const fixed = account("Bea");
		run.mockResolvedValue({
			action: "retry",
			affected: 1,
			detail: detailOf(fixed),
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Try again" }),
		);
		const calls = health.mock.calls.length;
		let next: (value: MemoryHealthReport) => void = () => {};
		health.mockReturnValueOnce(
			new Promise((resolve) => {
				next = resolve;
			}),
		);
		accountHealth.mockResolvedValue(detailOf(fixed));
		// It carries the account as it was, and is asked for again at once.
		answer(report([blocked()]));
		await waitFor(() => expect(health).toHaveBeenCalledTimes(calls + 1));
		expect(
			within(dialog).getByTestId("memory-account-dialog-state"),
		).toHaveTextContent("Up to date");
		next(report([fixed]));
		await waitFor(() =>
			expect(
				screen.queryByTestId("memory-accounts-attention"),
			).not.toBeInTheDocument(),
		);
		expect(
			within(dialog).getByTestId("memory-account-dialog-state"),
		).toHaveTextContent("Up to date");
	});

	it("says when the account was removed meanwhile", async () => {
		accountHealth.mockRejectedValue(new ApiError("gone", { status: 404 }));
		show();
		const dialog = await openAccount("Bea");
		await waitFor(() =>
			expect(dialog).toHaveTextContent("This account no longer exists."),
		);
		expect(
			within(dialog).queryByTestId("memory-actions"),
		).not.toBeInTheDocument();
	});
});
