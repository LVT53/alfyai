/**
 * What an administrator is told about people's Memory, and may ask of it.
 * Counts, times, ids and closed lists of words, and an account's name and email
 * as the Users page shows them: never anything a person wrote.
 */

/** One state per account, worst first: the list is sorted by this order. */
export const MEMORY_ACCOUNT_STATES = [
	/** Nothing puts it right by itself (`reason` says what it is). */
	"needs_look",
	/** The worker is on, but has not been seen on this account for a while. */
	"worker_missing",
	/** Something runs, or waits with nothing moving, far too long. */
	"stuck",
	/** Something could not be learned or changed. */
	"failed",
	/** All that is left is a chat repair took out of the way. */
	"set_aside",
	"repairing",
	/** An administrator paused this account's worker. */
	"paused",
	"learning",
	"waiting",
	/** The person switched Memory off. */
	"off",
	/** The person's Memory is being deleted. */
	"erasing",
	"not_on_hindsight",
	"healthy",
] as const;
export type MemoryAccountState = (typeof MEMORY_ACCOUNT_STATES)[number];

/** Why, where a state has more than one cause. */
export type MemoryAccountReason =
	/** `needs_look`: held up by a note, a change or a chat that nothing ends by itself. */
	| "blocked_for_good"
	/** `needs_look`: a change touched too much, and the app closed the bank for good. */
	| "bank_closed"
	/** `needs_look`: its move to Hindsight was begun and left, and it learns nothing. */
	| "move_unfinished"
	/** `needs_look`: for over two hours Hindsight has finished none of its chats, nor anybody's. */
	| "hindsight_away"
	/** `needs_look`: repair set three chats aside within a day and stopped. */
	| "repeated_set_asides"
	/** `needs_look`: something the person deleted may still be in Hindsight. */
	| "deletion_failed"
	/** `needs_look`: a message is missing from Memory, and learning it again did not help. */
	| "message_left_out"
	/** `stuck` */
	| "running_too_long"
	| "waiting_too_long"
	/** `stuck`: something the person deleted waits for hours to be taken out of Hindsight. */
	| "deletion_waiting"
	/** `stuck`: an Edit the app has tried to end for hours. */
	| "edit_waiting"
	/** `stuck`: the same, and Hindsight does not delete a document. */
	| "edit_held"
	/** `paused`, for over a day, with something waiting behind it. */
	| "paused_too_long"
	/** `set_aside`: several of the person's chats. */
	| "many_set_aside"
	/** `failed`: later chats wait behind one that could not be published. */
	| "blocked";

/**
 * What a problem's code means, in a handful of groups: the key of its words,
 * and whether trying the same thing again can end differently.
 */
export const MEMORY_PROBLEM_GROUPS = {
	unreachable: {
		labelKey: "admin.memoryHealth.problem.unreachable",
		retryHelps: true,
	},
	too_slow: {
		labelKey: "admin.memoryHealth.problem.tooSlow",
		retryHelps: true,
	},
	interrupted: {
		labelKey: "admin.memoryHealth.problem.interrupted",
		retryHelps: true,
	},
	not_learned: {
		labelKey: "admin.memoryHealth.problem.notLearned",
		retryHelps: true,
	},
	blocked: {
		labelKey: "admin.memoryHealth.problem.blocked",
		retryHelps: false,
	},
	edit_refused: {
		labelKey: "admin.memoryHealth.problem.editRefused",
		retryHelps: false,
	},
	edit_unfinished: {
		labelKey: "admin.memoryHealth.problem.editUnfinished",
		retryHelps: true,
	},
	deletion_unfinished: {
		labelKey: "admin.memoryHealth.problem.deletionUnfinished",
		retryHelps: true,
	},
	withdrawn: {
		labelKey: "admin.memoryHealth.problem.withdrawn",
		retryHelps: false,
	},
	setup: { labelKey: "admin.memoryHealth.problem.setup", retryHelps: false },
	unknown: { labelKey: "admin.memoryHealth.problem.unknown", retryHelps: true },
} as const satisfies Record<string, { labelKey: string; retryHelps: boolean }>;
export type MemoryProblemGroup = keyof typeof MEMORY_PROBLEM_GROUPS;

export type MemoryProblemKind =
	| "chat"
	| "note"
	| "edit"
	| "removal"
	| "cleanup"
	| "repair"
	| "bank_setup";

/** What a job that is not done waits for. */
export type MemoryWaitCause =
	/** For other work of the same Memory. */
	| "other_work"
	/** For a repair of the same Memory. */
	| "repair"
	/** For Hindsight to finish it. */
	| "hindsight"
	/** For Hindsight, or the local model, to answer again. */
	| "answer"
	/** For an administrator to end the pause. */
	| "resume"
	| "turn"
	| "next_try"
	/** For nothing: it is being worked on. */
	| "running";

export type MemoryHealthAction =
	| "retry"
	| "repair"
	| "clear"
	| "pause"
	| "resume";

/**
 * What each action would act on now. An action that applies to nothing (0,
 * false) is not offered.
 */
export interface MemoryAccountActions {
	/** Failed jobs that would be tried again. */
	retry: number;
	/** Chats that would be taken out of Hindsight now: one for each bank, the rest after it. */
	repair: number;
	/** Jobs of deleted chats that never reached Hindsight. */
	clear: number;
	pause: boolean;
	resume: boolean;
}

/** All times are ISO strings. */
export interface MemoryAccountHealth {
	userId: string;
	name: string | null;
	email: string;
	state: MemoryAccountState;
	reason: MemoryAccountReason | null;
	needsAttention: boolean;
	/** Since when it is in this state, where the records say. */
	since: string | null;
	/** When a message was last accepted. */
	lastLearnedAt: string | null;
	/**
	 * `failed` leaves out what is set aside, and what self-repair takes up again
	 * by itself, which is `repairing` (left out when there is none).
	 */
	counts: {
		waiting: number;
		failed: number;
		repairing?: number;
		setAside: number;
	};
	oldestWaitingAt: string | null;
	/** Null until the worker has served the account or somebody paused it. */
	lane: {
		workerId: string | null;
		release: string | null;
		seenAt: string | null;
		pausedAt: string | null;
	} | null;
	actions: MemoryAccountActions;
}

export interface MemoryHealthOverall {
	needsAttention: number;
	waiting: number;
	failed: number;
	/** Failed, and taken up again by itself; left out when there is none. */
	repairing?: number;
	setAside: number;
	oldestWaitingAt: string | null;
	worker: {
		/** The setting. Nothing is learned while it is off. */
		on: boolean;
		restoreHold: boolean;
		/** The app is about to restart and starts nothing new. */
		draining: boolean;
	};
	/** People with Memory on of whom nothing is learned, whatever their account's state says. */
	notLearning: {
		/** An administrator paused them. */
		paused: number;
		/** Still on the old Memory, or on the way from it. */
		notOnHindsight: number;
	};
	/**
	 * Memories of accounts that no longer exist, still to be deleted in Hindsight.
	 * `late` are those of the `waiting` that have been for hours.
	 */
	deletedAccounts: { waiting: number; late: number; failed: number };
}

/** GET /api/admin/memory-health */
export interface MemoryHealthReport {
	generatedAt: string;
	overall: MemoryHealthOverall;
	/** Worst first. */
	accounts: MemoryAccountHealth[];
}

/** GET /api/admin/memory-health?summary=1: the numbers alone, for a badge or a band. */
export type MemoryHealthSummary = Omit<MemoryHealthReport, "accounts">;

export interface MemoryProblem {
	jobId: string;
	kind: MemoryProblemKind;
	status:
		| "failed"
		| "set_aside"
		| "retrying"
		| "running_too_long"
		/** Nothing failed, but the account needs a look: its oldest work not done. */
		| "unfinished";
	/** Of an `unfinished` one. */
	waitsFor?: MemoryWaitCause;
	group: MemoryProblemGroup;
	/** A small technical detail; null when it is not one of the known codes. */
	code: string | null;
	/** Real tries: waiting for Hindsight is not one. */
	attempts: number;
	since: string | null;
	/** Whether Retry would take it up. */
	retryable: boolean;
	/** When the worker tries again by itself, if a time is set. */
	nextTryAt: string | null;
}

/** GET /api/admin/memory-health/[userId] */
export interface MemoryAccountDetail {
	account: MemoryAccountHealth;
	/** Oldest first, the first 200. */
	problems: MemoryProblem[];
	problemsTotal: number;
}

/** POST /api/admin/memory-health/[userId]/actions */
export interface MemoryHealthActionRequest {
	action: MemoryHealthAction;
}
export interface MemoryHealthActionResponse {
	action: MemoryHealthAction;
	/** What it changed: 0 when there was nothing left to do. */
	affected: number;
	/**
	 * After a Retry that could not take every failed chat up, because only one
	 * sent chat of a bank may be on its way at a time. No error: left out when
	 * there is nothing to say.
	 */
	later?: {
		/** They go on by themselves: sent again in turn, or left out. */
		byThemselves: number;
		/** They need another Retry once the ones before them are through. */
		needRetry: number;
	};
	/** The account as it is now. */
	detail: MemoryAccountDetail;
}

/** GET /api/admin/memory-health/hindsight, `?refresh=1` for Re-check. */
export interface HindsightStatusReport {
	status:
		| "ok"
		| "unreachable"
		| "wrong_version"
		/** It answers, but refuses the app's credentials or is not what is expected there. */
		| "wrong_setup"
		| "not_configured"
		/** Set up, but no account is on Hindsight yet to ask with. */
		| "not_checked";
	checkedAt: string;
}
