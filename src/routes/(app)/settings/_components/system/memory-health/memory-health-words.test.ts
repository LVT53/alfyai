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
	actionResult,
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
	WAIT_WORDS,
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
			notLearning: { paused: 0, notOnHindsight: 0 },
			deletedAccounts: { waiting: 0, late: 0, failed: 0 },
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

/** Every number the page has, and what the sentence at the top makes of it. */
const NUMBERS: [
	name: string,
	overall: Partial<Overall>,
	said: { tone: string; title: string; text?: string; count?: number },
][] = [
	["nothing", {}, { tone: "success", title: "fine", text: "fineText" }],
	[
		"accounts in trouble",
		{ needsAttention: 2 },
		{ tone: "warning", title: "attention", count: 2 },
	],
	[
		"messages waiting",
		{ waiting: 1 },
		{ tone: "success", title: "working", text: "workingText" },
	],
	[
		"something that failed, which is always an account's trouble",
		{ failed: 1, needsAttention: 1 },
		{ tone: "warning", title: "attention", count: 1 },
	],
	[
		"repairs held for the moment",
		{ repairing: 1 },
		{ tone: "success", title: "working", text: "leftoversText" },
	],
	[
		"a message left out here and there",
		{ setAside: 4 },
		{ tone: "success", title: "working", text: "leftoversText" },
	],
	[
		"many messages left out",
		{ setAside: 5 },
		{ tone: "warning", title: "leftOut", count: 5 },
	],
	[
		"paused accounts, with nothing waiting",
		{ notLearning: { paused: 1, notOnHindsight: 0 } },
		{ tone: "accent", title: "paused", count: 1 },
	],
	[
		"paused accounts, with messages waiting and left out",
		{
			notLearning: { paused: 3, notOnHindsight: 1 },
			waiting: 39,
			setAside: 9,
			repairing: 2,
		},
		{ tone: "accent", title: "paused", count: 3 },
	],
	[
		"accounts not on Hindsight",
		{ notLearning: { paused: 0, notOnHindsight: 2 }, waiting: 4 },
		{ tone: "accent", title: "notOnHindsight", count: 2 },
	],
	[
		"deletions of deleted accounts under way",
		{ deletedAccounts: { waiting: 2, late: 0, failed: 0 } },
		{ tone: "success", title: "working", text: "deletingText" },
	],
	[
		"deletions that did not finish, or wait for hours",
		{ deletedAccounts: { waiting: 4, late: 2, failed: 1 } },
		{ tone: "warning", title: "deletedAccounts", count: 3 },
	],
	["a long wait", { oldestWaitingAt: NOW }, { tone: "success", title: "fine" }],
];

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
		...Object.values(WAIT_WORDS),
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
				healthHeadline(report({}, {}, []), "ok"),
				...NUMBERS.map(([, overall]) => healthHeadline(report(overall), "ok")),
				healthHeadline(report({}, {}, [account({ state: "erasing" })]), "ok"),
				healthHeadline(report({ waiting: 1 }), "ok"),
				healthHeadline(report({ setAside: 1 }), "ok"),
				healthHeadline(report({}, {}, [account({ state: "repairing" })]), "ok"),
			)
			.flatMap(({ title, text }) => [title, text]),
		"admin.memoryHealth.action.retryWaits",
		"admin.memoryHealth.action.retryFollows",
		"admin.memoryHealth.action.retryAgain",
		"admin.memoryHealth.actions.noneNow",
		"admin.memoryHealth.stat.repairing",
		"admin.memoryHealth.account.repairing",
		"admin.memoryHealth.problems.waitsBehind",
		"admin.memoryHealth.problem.earlierTry",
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
		for (const status of HINDSIGHT_STATUSES.filter((status) => status !== "ok"))
			expect(healthHeadline(report(), status).tone).not.toBe("success");
	});

	it("does not call Memory all right before Hindsight has answered", () => {
		for (const status of [null, "not_checked"] as const) {
			expect(title(report(), status)).toBe("unknown");
			expect(title(report({ waiting: 1 }), status)).toBe("unknown");
			// What is known to be wrong is still said.
			expect(title(report({ needsAttention: 1 }), status)).toBe("attention");
		}
		expect(title(report(), "ok")).toBe("fine");
	});

	it.each(NUMBERS)("says it of %s", (_name, overall, said) => {
		const { title, text, tone, count } = healthHeadline(report(overall), "ok");
		const short = (key: string) => key.split(".").at(-1);
		expect({ tone, title: short(title), text: short(text), count }).toEqual({
			text: short(text),
			count: undefined,
			...said,
		});
	});

	it("has every number of the page in that table", () => {
		const told = new Set(
			NUMBERS.flatMap(([, overall]) => Object.keys(overall)),
		);
		// `worker` stops everybody, and is told above.
		expect(new Set([...told, "worker"])).toEqual(
			new Set([...Object.keys(report().overall), "repairing"]),
		);
	});

	it("is a success beside no state in which somebody learns nothing", () => {
		// `off` is the person's own choice; `erasing` too, until it takes too long.
		const fine = ["set_aside", "repairing", "learning", "waiting"];
		const quiet = ["off", "erasing", "healthy"];
		/** What the server counts of an account in this state. */
		const counted: Partial<
			Record<MemoryAccountHealth["state"], Partial<Overall>>
		> = {
			paused: { notLearning: { paused: 1, notOnHindsight: 0 } },
			not_on_hindsight: { notLearning: { paused: 0, notOnHindsight: 1 } },
		};
		for (const state of MEMORY_ACCOUNT_STATES) {
			const mine = [...fine, ...quiet].includes(state)
				? {}
				: (counted[state] ?? { needsAttention: 1 });
			const { tone } = healthHeadline(
				report(mine, {}, [account(), account({ userId: "u2", state })]),
				"ok",
			);
			expect(tone === "success", state).toBe(
				[...fine, ...quiet].includes(state),
			);
		}
	});

	it("does not say that nothing waits while somebody's Memory is being deleted", () => {
		const erasing = [account(), account({ userId: "u2", state: "erasing" })];
		expect(healthHeadline(report({}, {}, erasing), "ok").text).toBe(
			"admin.memoryHealth.headline.deletingText",
		);
	});

	it("names the cause of everybody's trouble before the accounts it troubles", () => {
		const troubled = { needsAttention: 3 };
		expect(title(report(troubled, { on: false }), "unreachable")).toBe(
			"workerOff",
		);
		expect(title(report(troubled), "unreachable")).toBe("unreachable");
		expect(title(report(troubled), "ok")).toBe("attention");
	});

	it("does not say that nothing failed while something repairs itself", () => {
		const text = (...args: Parameters<typeof report>) =>
			healthHeadline(report(...args), "ok").text;
		const repairing = account({ state: "repairing" });
		expect(text({ repairing: 2 }, {}, [repairing])).toBe(
			"admin.memoryHealth.headline.repairingText",
		);
		// A pause holds the repair, so nothing is being tried just now.
		expect(text({ repairing: 2 }, {}, [account({ state: "paused" })])).toBe(
			"admin.memoryHealth.headline.leftoversText",
		);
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
			hint: null,
		});
		expect(groups[1]).toMatchObject({ count: 1, codes: [] });
	});

	it("does not call a try that has only just begun an unknown problem", () => {
		const title = (over: Partial<MemoryProblem>) =>
			groupProblems([problem({ group: "unknown", code: null, ...over })])[0]
				.title;
		// Reopened, a job no longer says what stopped it the last time.
		expect(title({ status: "retrying" })).toBe(
			"admin.memoryHealth.problem.earlierTry",
		);
		expect(title({})).toBe("admin.memoryHealth.problem.unknown");
		expect(title({ status: "retrying", group: "too_slow", code: "x" })).toBe(
			"admin.memoryHealth.problem.tooSlow",
		);
	});

	it("says what the oldest work waits for, when nothing failed", () => {
		const [line] = groupProblems([
			problem({
				kind: "cleanup",
				status: "unfinished",
				waitsFor: "other_work",
				group: "too_slow",
				code: "native_bank_busy_waiting",
			}),
		]);
		expect(line).toMatchObject({
			title: "admin.memoryHealth.waitsFor.otherWork",
			status: "unfinished",
			count: 1,
			hint: null,
		});
	});

	it("says what a second try cannot solve, and only of messages", () => {
		const [setup, behind, edit, deletion] = groupProblems([
			problem({ group: "setup" }),
			problem({ group: "blocked" }),
			// Retry takes these up to finish what was begun.
			problem({ kind: "edit", group: "edit_refused" }),
			problem({ kind: "cleanup", group: "setup" }),
		]).map(({ hint }) => hint);
		expect(setup).toBe("admin.memoryHealth.problems.retryAlone");
		expect(behind).toBe("admin.memoryHealth.problems.waitsBehind");
		expect(edit).toBeNull();
		expect(deletion).toBeNull();
	});

	it("keeps apart what is given up and what is still tried", () => {
		const groups = groupProblems([
			problem(),
			problem({ jobId: "j2", status: "retrying", nextTryAt: NOW }),
		]);
		expect(groups.map((group) => group.nextTryAt)).toEqual([null, NOW]);
	});
});

describe("what an action did", () => {
	const said = (
		affected: number,
		later?: { byThemselves: number; needRetry: number },
	) => actionResult(get(t), { action: "retry", affected, later });

	it("says how many were taken up, follow by themselves and need another press", () => {
		expect(said(1)).toBe("1 item will be tried again. This can take a while.");
		expect(said(2, { byThemselves: 1, needRetry: 0 })).toBe(
			"2 items will be tried again. This can take a while. 1 more follows by itself after that.",
		);
		expect(said(1, { byThemselves: 3, needRetry: 2 })).toBe(
			"1 item will be tried again. This can take a while. 3 more follow by themselves, one after the other. To try 2 more as well, press Try again once more when the others are done.",
		);
		expect(said(1, { byThemselves: 0, needRetry: 1 })).toContain(
			"To try 1 more as well, press Try again once more when the others are done.",
		);
	});

	it("does not say that nothing was left while something waits its turn", () => {
		expect(said(0)).toBe("There was nothing left to try again.");
		expect(said(0, { byThemselves: 1, needRetry: 0 })).toBe(
			"Nothing new could start, because something of this account is still under way. 1 more follows by itself after that.",
		);
	});

	it("says it in Hungarian too", () => {
		uiLanguage.set("hu");
		expect(said(1, { byThemselves: 1, needRetry: 1 })).toBe(
			"1 elemet újrapróbál az alkalmazás. Ez eltarthat egy ideig. További 1 elem ezután magától sorra kerül. További 1 elemhez nyomd meg még egyszer az Újrapróbálás gombot, ha a többi elkészült.",
		);
	});
});

describe("an account's words", () => {
	it("says that deletions go on where nothing is learned", () => {
		expect(get(t)(STATE_WORDS.off.explain)).toContain("Deletions still");
	});

	it("says before a pause what still finishes and what may wait", () => {
		const { change, keep } = ACTION_WORDS.pause.confirm ?? {};
		expect(get(t)(change as I18nKey)).toContain("already running finishes");
		expect(get(t)(keep as I18nKey)).toContain("Deletions still start");
	});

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
