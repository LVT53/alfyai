// @vitest-environment jsdom
import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import { type I18nKey, t } from "$lib/i18n";
import {
	type HindsightStatusReport,
	MEMORY_ACCOUNT_STATES,
	MEMORY_PROBLEM_GROUPS,
	type MemoryAccountHealth,
	type MemoryHealthReport,
	type MemoryProblem,
} from "$lib/memory-health-types";
import { uiLanguage } from "$lib/stores/settings";
import {
	ACTION_WORDS,
	accountName,
	ageText,
	explainAccount,
	groupProblems,
	HINDSIGHT_WORDS,
	healthHeadline,
	KIND_WORDS,
	offeredActions,
	PROBLEM_STATUS_WORDS,
	REASON_WORDS,
	STATE_WORDS,
} from "./memory-health-words";

const NOW = "2026-12-27T12:00:00.000Z";

function account(over: Partial<MemoryAccountHealth> = {}): MemoryAccountHealth {
	return {
		userId: "u1",
		name: "Anna",
		email: "anna@example.test",
		state: "healthy",
		reason: null,
		needsAttention: false,
		since: null,
		lastLearnedAt: null,
		counts: { waiting: 0, failed: 0, setAside: 0 },
		oldestWaitingAt: null,
		lane: null,
		actions: { retry: 0, repair: 0, clear: 0, pause: false, resume: false },
		...over,
	};
}

type Overall = MemoryHealthReport["overall"];
function report(
	overall: Partial<Overall> = {},
	worker: Partial<Overall["worker"]> = {},
	accounts = [account()],
): MemoryHealthReport {
	return {
		generatedAt: NOW,
		accounts,
		overall: {
			needsAttention: 0,
			waiting: 0,
			failed: 0,
			setAside: 0,
			oldestWaitingAt: null,
			deletedAccounts: { waiting: 0, failed: 0 },
			...overall,
			worker: { on: true, restoreHold: false, draining: false, ...worker },
		},
	};
}

function problem(over: Partial<MemoryProblem> = {}): MemoryProblem {
	return {
		jobId: "j1",
		kind: "chat",
		status: "failed",
		group: "unreachable",
		code: "hindsight_unreachable",
		attempts: 1,
		since: NOW,
		retryable: true,
		nextTryAt: null,
		...over,
	};
}

const HINDSIGHT_STATUSES = Object.keys(
	HINDSIGHT_WORDS,
) as HindsightStatusReport["status"][];

/** Every key the page can choose for one of the server's closed words. */
function everyKey(): I18nKey[] {
	return [
		...Object.values(STATE_WORDS).flatMap((words) => [
			words.label,
			words.explain,
		]),
		...Object.values(REASON_WORDS),
		...Object.values(MEMORY_PROBLEM_GROUPS).map((group) => group.labelKey),
		...Object.values(KIND_WORDS),
		...Object.values(PROBLEM_STATUS_WORDS),
		...Object.values(HINDSIGHT_WORDS).map((words) => words.label),
		...Object.values(ACTION_WORDS).flatMap(({ confirm, ...words }) => [
			...Object.values(words),
			...(confirm
				? [confirm.title, confirm.change, confirm.keep, confirm.button]
				: []),
		]),
		...HINDSIGHT_STATUSES.map((status) => healthHeadline(report(), status))
			.concat(
				healthHeadline(report({}, { on: false }), null),
				healthHeadline(report({}, { restoreHold: true }), null),
				healthHeadline(report({}, { draining: true }), null),
				healthHeadline(report({ needsAttention: 2 }), "ok"),
				healthHeadline(
					report({ deletedAccounts: { waiting: 0, failed: 1 } }),
					"ok",
				),
				healthHeadline(report({}, {}, []), "ok"),
				healthHeadline(report({ waiting: 1 }), "ok"),
				healthHeadline(report({ setAside: 1 }), "ok"),
			)
			.flatMap(({ title, text }) => [title, text]),
	];
}

afterEach(() => uiLanguage.set("en"));

describe("the Memory page's words", () => {
	it("cover every state", () => {
		expect(Object.keys(STATE_WORDS)).toEqual([...MEMORY_ACCOUNT_STATES]);
	});

	it.each(["en", "hu"] as const)(
		"has words in %s for every state, reason, group and answer, one and many, free of jargon",
		(language) => {
			uiLanguage.set(language);
			for (const key of everyKey()) {
				for (const count of [1, 35]) {
					const words = get(t)(key, { count, name: "Anna", setting: "S" });
					expect(words, key).not.toBe(key);
					expect(words.trim(), key).not.toBe("");
					expect(words, key).not.toMatch(/[{}]/);
					expect(words, key).not.toMatch(
						/\b(lane|job|bank|epoch|consolidation|worker)s?\b/i,
					);
				}
			}
		},
	);

	it("says one and many in English", () => {
		const say = (key: I18nKey, count: number) => get(t)(key, { count });
		expect(say(KIND_WORDS.chat, 1)).toBe("1 message");
		expect(say(KIND_WORDS.chat, 35)).toBe("35 messages");
		expect(say("admin.memoryHealth.headline.attention", 1)).toBe(
			"1 account needs attention",
		);
		expect(say("admin.memoryHealth.headline.attention", 2)).toBe(
			"2 accounts need attention",
		);
	});
});

describe("the sentence at the top", () => {
	const title = (...args: Parameters<typeof healthHeadline>) =>
		healthHeadline(...args).title.replace("admin.memoryHealth.headline.", "");

	it("never looks healthy while nothing is learned", () => {
		for (const worker of [
			{ on: false },
			{ restoreHold: true },
			{ draining: true },
		]) {
			const headline = healthHeadline(report({}, worker), "ok");
			expect(headline.tone).not.toBe("success");
			expect(headline.everybody).toBe(true);
		}
		for (const status of HINDSIGHT_STATUSES.filter(
			(status) => status !== "ok" && status !== "not_checked",
		))
			expect(healthHeadline(report(), status).tone).not.toBe("success");
	});

	it("names the cause of everybody's trouble before the accounts it troubles", () => {
		const troubled = { needsAttention: 3 };
		expect(title(report(troubled, { on: false }), "unreachable")).toBe(
			"workerOff",
		);
		expect(title(report(troubled), "unreachable")).toBe("unreachable");
		expect(title(report(troubled), "ok")).toBe("attention");
	});

	it("does not wait for Hindsight's answer", () => {
		expect(title(report(), null)).toBe("fine");
		expect(title(report({ waiting: 4 }), null)).toBe("working");
	});
});

describe("grouped problems", () => {
	it("makes one line of 35 that failed the same way", () => {
		const problems = Array.from({ length: 35 }, (_, index) =>
			problem({
				jobId: `j${index}`,
				since: `2026-12-27T10:${String(59 - index).padStart(2, "0")}:00.000Z`,
			}),
		);
		const groups = groupProblems([
			...problems,
			problem({ jobId: "x", kind: "edit", group: "edit_refused", code: null }),
		]);
		expect(groups).toHaveLength(2);
		expect(groups[0]).toMatchObject({
			count: 35,
			since: "2026-12-27T10:25:00.000Z",
			codes: ["hindsight_unreachable"],
			retryAlone: false,
		});
		expect(groups[1]).toMatchObject({ count: 1, codes: [], retryAlone: true });
	});

	it("keeps apart what is given up and what is still tried", () => {
		const groups = groupProblems([
			problem(),
			problem({ jobId: "j2", status: "retrying", nextTryAt: NOW }),
		]);
		expect(groups.map((group) => group.nextTryAt)).toEqual([null, NOW]);
	});
});

describe("an account's words", () => {
	it("gives the reason where there is one", () => {
		expect(explainAccount(account({ state: "failed" }))).toBe(
			STATE_WORDS.failed.explain,
		);
		expect(
			explainAccount(account({ state: "failed", reason: "blocked" })),
		).toBe(REASON_WORDS.blocked);
	});

	it("falls back to the email for an account without a name", () => {
		expect(accountName(account({ name: " " }))).toEqual({
			label: "anna@example.test",
			initials: "AN",
		});
	});

	it("offers only what has something to act on, whatever the state", () => {
		expect(offeredActions(account())).toEqual([]);
		expect(
			offeredActions(
				account({
					state: "needs_look",
					reason: "deletion_failed",
					actions: {
						retry: 2,
						repair: 0,
						clear: 0,
						pause: true,
						resume: false,
					},
				}),
			),
		).toEqual([
			{ action: "retry", count: 2 },
			{ action: "pause", count: 1 },
		]);
	});

	it.each([
		["en", 20_000, "just now"],
		["en", 5 * 60_000, "5 min ago"],
		["en", 3 * 3_600_000, "3 h ago"],
		["en", 24 * 3_600_000, "1 day ago"],
		["hu", 48 * 3_600_000, "2 napja"],
		// A time ahead of the server's own clock is not "in -5 minutes".
		["hu", -5 * 60_000, "az imént"],
	] as const)("says in %s how long ago %d ms was", (language, ms, words) => {
		uiLanguage.set(language);
		const now = Date.parse(NOW);
		expect(ageText(get(t), "ago", new Date(now - ms).toISOString(), now)).toBe(
			words,
		);
	});
});
