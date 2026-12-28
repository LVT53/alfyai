// What the Memory page says: which words, icon and colour each closed word of
// `$lib/memory-health-types` gets, and the one sentence at the top. The words
// themselves are in the dictionary; a test holds every one of them in both
// languages.

import {
	Ban,
	Brain,
	CircleCheck,
	CirclePause,
	Clock,
	CloudOff,
	Hourglass,
	Power,
	RefreshCw,
	Settings2,
	Trash2,
	TriangleAlert,
	Unplug,
	Wrench,
} from "@lucide/svelte";
import type { I18nKey } from "$lib/i18n";
import {
	type HindsightStatusReport,
	MEMORY_PROBLEM_GROUPS,
	type MemoryAccountHealth,
	type MemoryAccountReason,
	type MemoryAccountState,
	type MemoryHealthAction,
	type MemoryHealthActionResponse,
	type MemoryHealthReport,
	type MemoryProblem,
	type MemoryProblemGroup,
	type MemoryProblemKind,
	type MemoryWaitCause,
} from "$lib/memory-health-types";
import { userInitials, userLabel } from "../../users/users-table";

type Icon = typeof TriangleAlert;
type ChipTone = "success" | "warning" | "danger" | "muted";
type Params = Record<string, string | number>;
export type Translate = (key: I18nKey, params?: Params) => string;

export const STATE_WORDS: Readonly<
	Record<
		MemoryAccountState,
		{ label: I18nKey; explain: I18nKey; icon: Icon; tone: ChipTone }
	>
> = {
	needs_look: {
		label: "admin.memoryHealth.state.needsLook",
		explain: "admin.memoryHealth.explain.needsLook",
		icon: TriangleAlert,
		tone: "danger",
	},
	worker_missing: {
		label: "admin.memoryHealth.state.workerMissing",
		explain: "admin.memoryHealth.explain.workerMissing",
		icon: Unplug,
		tone: "danger",
	},
	stuck: {
		label: "admin.memoryHealth.state.stuck",
		explain: "admin.memoryHealth.explain.stuck",
		icon: Hourglass,
		tone: "warning",
	},
	failed: {
		label: "admin.memoryHealth.state.failed",
		explain: "admin.memoryHealth.explain.failed",
		icon: TriangleAlert,
		tone: "warning",
	},
	set_aside: {
		label: "admin.memoryHealth.state.setAside",
		explain: "admin.memoryHealth.explain.setAside",
		icon: Ban,
		tone: "muted",
	},
	repairing: {
		label: "admin.memoryHealth.state.repairing",
		explain: "admin.memoryHealth.explain.repairing",
		icon: Wrench,
		tone: "muted",
	},
	paused: {
		label: "admin.memoryHealth.state.paused",
		explain: "admin.memoryHealth.explain.paused",
		icon: CirclePause,
		tone: "muted",
	},
	learning: {
		label: "admin.memoryHealth.state.learning",
		explain: "admin.memoryHealth.explain.learning",
		icon: Brain,
		tone: "muted",
	},
	waiting: {
		label: "admin.memoryHealth.state.waiting",
		explain: "admin.memoryHealth.explain.waiting",
		icon: Clock,
		tone: "muted",
	},
	off: {
		label: "admin.memoryHealth.state.off",
		explain: "admin.memoryHealth.explain.off",
		icon: Power,
		tone: "muted",
	},
	erasing: {
		label: "admin.memoryHealth.state.erasing",
		explain: "admin.memoryHealth.explain.erasing",
		icon: Trash2,
		tone: "muted",
	},
	not_on_hindsight: {
		label: "admin.memoryHealth.state.notOnHindsight",
		explain: "admin.memoryHealth.explain.notOnHindsight",
		icon: CloudOff,
		tone: "muted",
	},
	healthy: {
		label: "admin.memoryHealth.state.healthy",
		explain: "admin.memoryHealth.explain.healthy",
		icon: CircleCheck,
		tone: "success",
	},
};

export const REASON_WORDS: Readonly<Record<MemoryAccountReason, I18nKey>> = {
	blocked_for_good: "admin.memoryHealth.reason.blockedForGood",
	bank_closed: "admin.memoryHealth.reason.bankClosed",
	move_unfinished: "admin.memoryHealth.reason.moveUnfinished",
	hindsight_away: "admin.memoryHealth.reason.hindsightAway",
	repeated_set_asides: "admin.memoryHealth.reason.repeatedSetAsides",
	deletion_failed: "admin.memoryHealth.reason.deletionFailed",
	message_left_out: "admin.memoryHealth.reason.messageLeftOut",
	running_too_long: "admin.memoryHealth.reason.runningTooLong",
	waiting_too_long: "admin.memoryHealth.reason.waitingTooLong",
	deletion_waiting: "admin.memoryHealth.reason.deletionWaiting",
	edit_waiting: "admin.memoryHealth.reason.editWaiting",
	edit_held: "admin.memoryHealth.reason.editHeld",
	paused_too_long: "admin.memoryHealth.reason.pausedTooLong",
	many_set_aside: "admin.memoryHealth.reason.manySetAside",
	blocked: "admin.memoryHealth.reason.blocked",
};

/** An account's name and initials as the Users page draws them. */
export function accountName(account: MemoryAccountHealth) {
	return { label: userLabel(account), initials: userInitials(account) };
}

/** What is wrong with an account, in a sentence or two. */
export function explainAccount(account: MemoryAccountHealth): I18nKey {
	return account.reason
		? REASON_WORDS[account.reason]
		: STATE_WORDS[account.state].explain;
}

type HindsightStatus = HindsightStatusReport["status"];

export const HINDSIGHT_WORDS: Readonly<
	Record<HindsightStatus, { label: I18nKey; icon: Icon; tone: ChipTone }>
> = {
	ok: {
		label: "admin.memoryHealth.hindsight.ok",
		icon: CircleCheck,
		tone: "success",
	},
	unreachable: {
		label: "admin.memoryHealth.hindsight.unreachable",
		icon: Unplug,
		tone: "danger",
	},
	wrong_version: {
		label: "admin.memoryHealth.hindsight.wrongVersion",
		icon: TriangleAlert,
		tone: "warning",
	},
	wrong_setup: {
		label: "admin.memoryHealth.hindsight.wrongSetup",
		icon: Settings2,
		tone: "warning",
	},
	not_configured: {
		label: "admin.memoryHealth.hindsight.notConfigured",
		icon: Settings2,
		tone: "warning",
	},
	not_checked: {
		label: "admin.memoryHealth.hindsight.notChecked",
		icon: Clock,
		tone: "muted",
	},
};

export const KIND_WORDS: Readonly<Record<MemoryProblemKind, I18nKey>> = {
	chat: "admin.memoryHealth.kind.chat",
	note: "admin.memoryHealth.kind.note",
	edit: "admin.memoryHealth.kind.edit",
	removal: "admin.memoryHealth.kind.removal",
	cleanup: "admin.memoryHealth.kind.cleanup",
	repair: "admin.memoryHealth.kind.repair",
	bank_setup: "admin.memoryHealth.kind.bankSetup",
};

export const PROBLEM_STATUS_WORDS: Readonly<
	Record<MemoryProblem["status"], I18nKey>
> = {
	failed: "admin.memoryHealth.status.failed",
	set_aside: "admin.memoryHealth.status.setAside",
	retrying: "admin.memoryHealth.status.retrying",
	running_too_long: "admin.memoryHealth.status.runningTooLong",
	unfinished: "admin.memoryHealth.status.unfinished",
};

export const WAIT_WORDS: Readonly<Record<MemoryWaitCause, I18nKey>> = {
	other_work: "admin.memoryHealth.waitsFor.otherWork",
	repair: "admin.memoryHealth.waitsFor.repair",
	hindsight: "admin.memoryHealth.waitsFor.hindsight",
	answer: "admin.memoryHealth.waitsFor.answer",
	resume: "admin.memoryHealth.waitsFor.resume",
	turn: "admin.memoryHealth.waitsFor.turn",
	next_try: "admin.memoryHealth.waitsFor.nextTry",
	running: "admin.memoryHealth.waitsFor.running",
};

interface ActionWords {
	label: I18nKey;
	text: I18nKey;
	done: I18nKey;
	/** It had nothing left to act on. */
	nothing: I18nKey;
	/** Asked first: the question, what changes and what does not. */
	confirm?: {
		title: I18nKey;
		change: I18nKey;
		keep: I18nKey;
		button: I18nKey;
		variant: "primary" | "danger";
	};
}

export const ACTION_WORDS: Readonly<Record<MemoryHealthAction, ActionWords>> = {
	retry: {
		label: "admin.memoryHealth.action.retry",
		text: "admin.memoryHealth.action.retryText",
		done: "admin.memoryHealth.action.retryDone",
		nothing: "admin.memoryHealth.action.retryNothing",
	},
	repair: {
		label: "admin.memoryHealth.action.repair",
		text: "admin.memoryHealth.action.repairText",
		done: "admin.memoryHealth.action.repairDone",
		nothing: "admin.memoryHealth.action.repairNothing",
		confirm: {
			title: "admin.memoryHealth.action.repairTitle",
			change: "admin.memoryHealth.action.repairChange",
			keep: "admin.memoryHealth.action.repairKeep",
			button: "admin.memoryHealth.action.repairConfirm",
			variant: "danger",
		},
	},
	clear: {
		label: "admin.memoryHealth.action.clear",
		text: "admin.memoryHealth.action.clearText",
		done: "admin.memoryHealth.action.clearDone",
		nothing: "admin.memoryHealth.action.clearNothing",
		confirm: {
			title: "admin.memoryHealth.action.clearTitle",
			change: "admin.memoryHealth.action.clearChange",
			keep: "admin.memoryHealth.action.clearKeep",
			button: "admin.memoryHealth.action.clearConfirm",
			variant: "danger",
		},
	},
	resume: {
		label: "admin.memoryHealth.action.resume",
		text: "admin.memoryHealth.action.resumeText",
		done: "admin.memoryHealth.action.resumeDone",
		nothing: "admin.memoryHealth.action.resumeNothing",
	},
	pause: {
		label: "admin.memoryHealth.action.pause",
		text: "admin.memoryHealth.action.pauseText",
		done: "admin.memoryHealth.action.pauseDone",
		nothing: "admin.memoryHealth.action.pauseNothing",
		confirm: {
			title: "admin.memoryHealth.action.pauseTitle",
			change: "admin.memoryHealth.action.pauseChange",
			keep: "admin.memoryHealth.action.pauseKeep",
			button: "admin.memoryHealth.action.pauseConfirm",
			variant: "primary",
		},
	},
};

/** The actions that apply to an account, by its own counts, with how many each acts on. */
export function offeredActions(
	account: MemoryAccountHealth,
): { action: MemoryHealthAction; count: number }[] {
	return (Object.keys(ACTION_WORDS) as MemoryHealthAction[])
		.map((action) => ({ action, count: Number(account.actions[action]) }))
		.filter(({ count }) => count > 0);
}

/**
 * What an action did. After a Retry also what it could not take up yet: that is
 * how a retry goes, one after the other, and no failure.
 */
export function actionResult(
	translate: Translate,
	{
		action,
		affected,
		later,
	}: Pick<MemoryHealthActionResponse, "action" | "affected" | "later">,
): string {
	const words = ACTION_WORDS[action];
	const said: string[] = [
		affected > 0
			? translate(words.done, { count: affected })
			: translate(
					later ? "admin.memoryHealth.action.retryWaits" : words.nothing,
				),
	];
	if (later?.byThemselves)
		said.push(
			translate("admin.memoryHealth.action.retryFollows", {
				count: later.byThemselves,
			}),
		);
	if (later?.needRetry)
		said.push(
			translate("admin.memoryHealth.action.retryAgain", {
				count: later.needRetry,
			}),
		);
	return said.join(" ");
}

// ---------------------------------------------------------------------------
// The sentence at the top
// ---------------------------------------------------------------------------

export interface HealthHeadline {
	tone: "success" | "warning" | "accent";
	icon: Icon;
	title: I18nKey;
	text: I18nKey;
	count?: number;
	/** The cause is the whole installation's: an account cannot be blamed for it. */
	everybody?: boolean;
	/** The setting that puts it right. */
	setting?: { key: string; label: I18nKey };
}

const WORKER_SETTING = {
	key: "HINDSIGHT_WORKER_ENABLED",
	label: "admin.system.keys.HINDSIGHT_WORKER_ENABLED.label",
} as const;

const HINDSIGHT_HEADLINES: Partial<Record<HindsightStatus, HealthHeadline>> = {
	unreachable: {
		tone: "warning",
		icon: Unplug,
		title: "admin.memoryHealth.headline.unreachable",
		text: "admin.memoryHealth.headline.unreachableText",
		everybody: true,
	},
	wrong_version: {
		tone: "warning",
		icon: TriangleAlert,
		title: "admin.memoryHealth.headline.wrongVersion",
		text: "admin.memoryHealth.headline.wrongVersionText",
		everybody: true,
	},
	wrong_setup: {
		tone: "warning",
		icon: Settings2,
		title: "admin.memoryHealth.headline.wrongSetup",
		text: "admin.memoryHealth.headline.wrongSetupText",
		everybody: true,
	},
	not_configured: {
		tone: "warning",
		icon: Settings2,
		title: "admin.memoryHealth.headline.notConfigured",
		text: "admin.memoryHealth.headline.notConfiguredText",
		everybody: true,
	},
};

/** So many messages left out over all accounts, though of nobody many, are worth a look. */
const MANY_LEFT_OUT = 5;

/** Deletions of accounts that no longer exist that failed or have waited for hours. */
export function overdueDeletions({
	deletedAccounts,
}: MemoryHealthReport["overall"]): number {
	return deletedAccounts.failed + deletedAccounts.late;
}

/**
 * Whether everybody's Memory is all right, as one sentence. What stops learning
 * for everyone comes first, so a page of quiet accounts never reads as healthy
 * while nothing is learned. A success is said only when Hindsight has answered,
 * nobody who has Memory on goes without learning and no deletion waits too long.
 */
export function healthHeadline(
	{ overall, accounts }: MemoryHealthReport,
	hindsight: HindsightStatus | null,
): HealthHeadline {
	const { worker } = overall;
	if (worker.restoreHold)
		return {
			tone: "warning",
			icon: CirclePause,
			title: "admin.memoryHealth.headline.restoreHold",
			text: "admin.memoryHealth.headline.restoreHoldText",
			everybody: true,
		};
	if (!worker.on)
		return {
			tone: "warning",
			icon: Power,
			title: "admin.memoryHealth.headline.workerOff",
			text: "admin.memoryHealth.headline.workerOffText",
			everybody: true,
			setting: WORKER_SETTING,
		};
	if (worker.draining)
		return {
			tone: "accent",
			icon: RefreshCw,
			title: "admin.memoryHealth.headline.draining",
			text: "admin.memoryHealth.headline.drainingText",
			everybody: true,
		};
	const cause = hindsight ? HINDSIGHT_HEADLINES[hindsight] : undefined;
	if (cause) return cause;
	if (overall.needsAttention > 0)
		return {
			tone: "warning",
			icon: TriangleAlert,
			title: "admin.memoryHealth.headline.attention",
			text: "admin.memoryHealth.headline.attentionText",
			count: overall.needsAttention,
		};
	const deletions = overdueDeletions(overall);
	if (deletions > 0)
		return {
			tone: "warning",
			icon: TriangleAlert,
			title: "admin.memoryHealth.headline.deletedAccounts",
			text: "admin.memoryHealth.deletedAccounts.failed",
			count: deletions,
		};
	if (accounts.every((account) => account.state === "not_on_hindsight"))
		return {
			tone: "accent",
			icon: CloudOff,
			title: "admin.memoryHealth.headline.nobody",
			text: "admin.memoryHealth.headline.nobodyText",
		};
	const { paused, notOnHindsight } = overall.notLearning;
	if (paused > 0)
		return {
			tone: "accent",
			icon: CirclePause,
			title: "admin.memoryHealth.headline.paused",
			text: "admin.memoryHealth.headline.pausedText",
			count: paused,
		};
	if (notOnHindsight > 0)
		return {
			tone: "accent",
			icon: CloudOff,
			title: "admin.memoryHealth.headline.notOnHindsight",
			text: "admin.memoryHealth.headline.notOnHindsightText",
			count: notOnHindsight,
		};
	if (overall.setAside >= MANY_LEFT_OUT)
		return {
			tone: "warning",
			icon: TriangleAlert,
			title: "admin.memoryHealth.headline.leftOut",
			text: "admin.memoryHealth.headline.leftOutText",
			count: overall.setAside,
		};
	// Being asked, could not be asked, or no account to ask with.
	if (hindsight !== "ok")
		return {
			tone: "accent",
			icon: Clock,
			title: "admin.memoryHealth.headline.unknown",
			text: "admin.memoryHealth.headline.unknownText",
		};
	const working = {
		tone: "success",
		icon: CircleCheck,
		title: "admin.memoryHealth.headline.working",
	} as const;
	// A paused account's repairs are held, and that is no `repairing`.
	if (accounts.some((account) => account.state === "repairing"))
		return { ...working, text: "admin.memoryHealth.headline.repairingText" };
	if (overall.failed + (overall.repairing ?? 0) + overall.setAside > 0)
		return { ...working, text: "admin.memoryHealth.headline.leftoversText" };
	if (overall.waiting > 0)
		return { ...working, text: "admin.memoryHealth.headline.workingText" };
	if (
		overall.deletedAccounts.waiting > 0 ||
		accounts.some((account) => account.state === "erasing")
	)
		return { ...working, text: "admin.memoryHealth.headline.deletingText" };
	return {
		...working,
		title: "admin.memoryHealth.headline.fine",
		text: "admin.memoryHealth.headline.fineText",
	};
}

// ---------------------------------------------------------------------------
// Problems, grouped
// ---------------------------------------------------------------------------

export interface GroupedProblems {
	key: string;
	group: MemoryProblemGroup;
	kind: MemoryProblemKind;
	status: MemoryProblem["status"];
	count: number;
	since: string | null;
	nextTryAt: string | null;
	title: I18nKey;
	/** What a failed message needs besides another try. */
	hint: I18nKey | null;
	codes: string[];
	jobIds: string[];
}

/**
 * Only of messages: a note, a change or a deletion is offered for Retry when
 * that finishes what was begun, whatever stopped it the last time.
 */
function hintFor({ kind, status, group, retryable }: MemoryProblem) {
	if (kind !== "chat" || status !== "failed") return null;
	if (group === "blocked") return "admin.memoryHealth.problems.waitsBehind";
	return retryable && !MEMORY_PROBLEM_GROUPS[group].retryHelps
		? "admin.memoryHealth.problems.retryAlone"
		: null;
}

function titleOf({ status, group, code, waitsFor }: MemoryProblem): I18nKey {
	if (waitsFor) return WAIT_WORDS[waitsFor];
	// Taken up again, a job no longer says what stopped it the last time.
	return status === "retrying" && code === null
		? "admin.memoryHealth.problem.earlierTry"
		: MEMORY_PROBLEM_GROUPS[group].labelKey;
}

/** One line for all that failed in the same way, in the order they first came up. */
export function groupProblems(
	problems: readonly MemoryProblem[],
): GroupedProblems[] {
	const groups = new Map<string, GroupedProblems>();
	const earlier = (a: string | null, b: string | null) =>
		a !== null && (b === null || a < b) ? a : b;
	for (const problem of problems) {
		const { group, kind, status } = problem;
		const key = `${group}:${kind}:${status}`;
		const found = groups.get(key) ?? {
			key,
			group,
			kind,
			status,
			count: 0,
			since: null,
			nextTryAt: null,
			title: titleOf(problem),
			hint: hintFor(problem),
			codes: [],
			jobIds: [],
		};
		found.count++;
		found.since = earlier(problem.since, found.since);
		found.nextTryAt = earlier(problem.nextTryAt, found.nextTryAt);
		if (problem.code && !found.codes.includes(problem.code))
			found.codes.push(problem.code);
		found.jobIds.push(problem.jobId);
		groups.set(key, found);
	}
	return [...groups.values()];
}

// ---------------------------------------------------------------------------
// Times
// ---------------------------------------------------------------------------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long ago something was, as a length ("3 h"), "for 3 h" or "3 h ago". */
export function ageText(
	translate: Translate,
	form: "age" | "ago" | "lasting",
	iso: string,
	now: number,
): string {
	const ms = Math.max(0, now - Date.parse(iso));
	if (ms < MINUTE) return translate(`admin.memoryHealth.${form}.now`);
	const [unit, size] =
		ms < HOUR
			? (["minutes", MINUTE] as const)
			: ms < DAY
				? (["hours", HOUR] as const)
				: (["days", DAY] as const);
	return translate(`admin.memoryHealth.${form}.${unit}`, {
		count: Math.floor(ms / size),
	});
}
