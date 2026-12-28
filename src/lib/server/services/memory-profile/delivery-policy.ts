import { getMemoryNativeWaits } from "$lib/server/config-store";
import type {
	FailureDecision,
	FailureHistory,
	JobFailure,
} from "../jobs/types";
import { NATIVE_DELIVERY_ATTEMPT_LIMIT } from "./contracts";

/**
 * What a Memory job's failure does to it: the memory kind's `onFailure`.
 *
 * Hindsight finishes its work on its own clock: under one serialized local
 * model a retain takes minutes and a consolidation longer. A job polls the
 * operation in slices (`delivery-runner.ts`) and, when a slice ends while
 * Hindsight still reports it running, hands the job back under a waiting
 * code. A wait is not a failure: it is requeued without spending an attempt,
 * for as long as that kind's whole wait (config-store's `getMemoryNativeWaits`)
 * allows, measured from when the streak began, and never longer in all than
 * both waits together, however the job switches between them. Past it the job ends
 * `native_operation_timeout`, retryable, so an operator's drain or the
 * person's retry can take it up again. A try lost with its worker (a restart, a
 * crash) says nothing about the job either: it is free
 * `FREE_LOST_ATTEMPTS` times per job, and counts after that, so a job that
 * takes its worker down every time still ends. Every other failure counts
 * against `NATIVE_DELIVERY_ATTEMPT_LIMIT` exactly as before, the free
 * attempts left out.
 */
export type NativeWaitKind = "retain" | "consolidation" | "repair";

/**
 * A `bank_repair` job waits for Hindsight, or for the person's own Edit or
 * Remove, before its next step (`bank-repair-worker.ts`).
 */
export const BANK_REPAIR_WAITING = "native_bank_repair_waiting";

/**
 * Another chat of the bank has facts in Hindsight that nobody published and
 * its delivery is still queued or running: this job waits for it to publish
 * (a wait, like Hindsight's own; `unpublishedChats` in publication.ts).
 */
export const BANK_BUSY_WAITING = "native_bank_busy_waiting";

/**
 * Another chat of the bank has facts in Hindsight that nobody published and
 * its delivery failed or was cancelled: nothing publishes them until an
 * operator repairs the bank, so this job ends at once, retryable, its
 * attempt unspent. A chat not yet sent is refused before it sends anything
 * (`delivery-runner.ts`), so it adds nothing more to repair.
 */
export const UNPUBLISHED_CHAT_FACTS = "memory_bank_unpublished_facts";

/** The failure codes that mean "Hindsight is still working", and which wait each is. */
export const NATIVE_WAIT_CODES: Readonly<Record<string, NativeWaitKind>> = {
	native_retain_waiting: "retain",
	native_consolidation_waiting: "consolidation",
	// A failed retain's one resubmission, held back so it does not meet the
	// refusal that failed the first send: part of the retain's wait.
	native_retain_resubmit_due: "retain",
	// Another chat's delivery is publishing what it sent.
	[BANK_BUSY_WAITING]: "consolidation",
	[BANK_REPAIR_WAITING]: "repair",
};

/** What a chat ends with whose own final check refused it. */
export const REFUSED_BY_CHECK = "memory_dependency_check_rejected";

/** The code of a try the engine took back because its worker was gone. */
export const WORKER_LOST = "memory_worker_lost";

/** How many tries a job may lose with their worker before one counts. */
const FREE_LOST_ATTEMPTS = 5;

/** How soon a waiting job is claimable again when its failure names no delay. */
export const NATIVE_WAIT_REQUEUE_DELAY_MS = 5_000;

/**
 * What self-repair already did with a failed job (`bank-repair-rules.ts`). A
 * failure and a wait carry it; only a deliberate fresh start clears it.
 */
export interface RepairTries {
	/** Reopened to see whether it works now: once for a chat, then it is set aside. */
	tried: number;
	/** Reopened though nothing said that Hindsight works again. */
	outages: number;
	/** Reopened once another chat proved that Hindsight works. */
	proven: number;
	/** Reopened to test whether its bank learns again. */
	tests: number;
	/**
	 * 1 once this release refused the chat for its content. The release before
	 * it drops the mark, and refuses chats this one learns.
	 */
	judged: number;
	/** Reopened as `proven` once more, because the try before it never sent the chat. */
	idle?: number;
	/** Reopened, refused as an edit of what the chat said before, to be learned by itself. */
	alone?: number;
}

export const NO_REPAIR_TRIES: Readonly<RepairTries> = {
	tried: 0,
	outages: 0,
	proven: 0,
	tests: 0,
	judged: 0,
};

/**
 * What the policy remembers between attempts, in the job's `retry_state_json`.
 * A new field goes here, in `EMPTY` and in `parseDeliveryRetryState`; every
 * decision then carries it by itself (`nextRetryState`).
 */
export interface DeliveryRetryState {
	/**
	 * Attempts never counted: those that ended waiting on Hindsight, those lost
	 * for free with their worker, and those a reopen discounted.
	 */
	waits: number;
	/** Attempts lost with their worker over the job's whole life. Nothing resets it. */
	lost: number;
	/** The wait the current streak is for. Null: no streak. */
	waiting: NativeWaitKind | null;
	/** When the current streak began, epoch ms. */
	since: number | null;
	/**
	 * When the job began waiting at all, epoch ms: a switch between a retain and a
	 * consolidation wait starts a new streak but not a new total. A real failure
	 * or a deliberate reopen clears it.
	 */
	firstWaitAt: number | null;
	/** What self-repair did with the job. The release before this one ignores it. */
	repair: Readonly<RepairTries>;
	/** How its chat stood when the job was last reopened; none, it never was. */
	reopened?: Readonly<ReopenedChat>;
}

/** A chat as a reopening found it: what the run after it did is told by the difference. */
export interface ReopenedChat {
	/** Epoch ms. */
	at: number;
	/** The operation Hindsight was given, or will be. */
	operationId: string | null;
	/** Sent already under that id: the run begins by asking about it. */
	sent: boolean;
}

const EMPTY: DeliveryRetryState = {
	waits: 0,
	lost: 0,
	waiting: null,
	since: null,
	firstWaitAt: null,
	repair: NO_REPAIR_TRIES,
};

/** A whole number of attempts, or 0 for anything else. */
function attemptsIn(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value)
		? Math.max(0, Math.trunc(value))
		: 0;
}

/**
 * The state after a decision: the state before it with `change` applied. Every
 * decision and every reopen builds its state here and nowhere else, so a field
 * nobody mentions is carried, never dropped. Only the wait streak is not: it
 * ends unless `change` goes on with it.
 */
function nextRetryState(
	state: DeliveryRetryState,
	change: Partial<DeliveryRetryState> = {},
): DeliveryRetryState {
	return {
		...state,
		waiting: null,
		since: null,
		firstWaitAt: null,
		...change,
	};
}

function repairTriesIn(value: unknown): RepairTries {
	const record = (
		value && typeof value === "object" && !Array.isArray(value) ? value : {}
	) as Record<string, unknown>;
	return {
		tried: attemptsIn(record.tried),
		outages: attemptsIn(record.outages),
		proven: attemptsIn(record.proven),
		tests: attemptsIn(record.tests),
		judged: attemptsIn(record.judged),
		...(attemptsIn(record.idle) && { idle: attemptsIn(record.idle) }),
		...(attemptsIn(record.alone) && { alone: attemptsIn(record.alone) }),
	};
}

function reopenedIn(value: unknown): { reopened?: ReopenedChat } {
	if (!value || typeof value !== "object") return {};
	const { at, operationId, sent } = value as Record<string, unknown>;
	return typeof at === "number" && Number.isFinite(at)
		? {
				reopened: {
					at,
					operationId: typeof operationId === "string" ? operationId : null,
					sent: sent === true,
				},
			}
		: {};
}

export function parseDeliveryRetryState(state: unknown): DeliveryRetryState {
	if (!state || typeof state !== "object" || Array.isArray(state)) return EMPTY;
	const record = state as Record<string, unknown>;
	if (typeof record.waits !== "number" || !Number.isFinite(record.waits))
		return EMPTY;
	return {
		waits: attemptsIn(record.waits),
		lost: attemptsIn(record.lost),
		waiting:
			record.waiting === "retain" ||
			record.waiting === "consolidation" ||
			record.waiting === "repair"
				? record.waiting
				: null,
		since:
			typeof record.since === "number" && Number.isFinite(record.since)
				? record.since
				: null,
		firstWaitAt:
			typeof record.firstWaitAt === "number" &&
			Number.isFinite(record.firstWaitAt)
				? record.firstWaitAt
				: null,
		repair: repairTriesIn(record.repair),
		...reopenedIn(record.reopened),
	};
}

/** The same out of the job's column; a damaged one reads as nothing done yet. */
export function deliveryRetryStateOf(column: string | null) {
	try {
		return parseDeliveryRetryState(JSON.parse(column ?? "null"));
	} catch {
		return EMPTY;
	}
}

function waitStartedAt(diagnostics: unknown): number | null {
	if (!diagnostics || typeof diagnostics !== "object") return null;
	const value = (diagnostics as Record<string, unknown>).waitStartedAt;
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function decideMemoryDeliveryFailure(
	failure: JobFailure,
	history: FailureHistory,
	waits: { retainMs: number; consolidationMs: number } = getMemoryNativeWaits(),
): FailureDecision {
	const state = parseDeliveryRetryState(history.state);
	const kind = NATIVE_WAIT_CODES[failure.code];
	if (kind) {
		const startedAt = waitStartedAt(failure.diagnostics) ?? history.nowMs;
		// A resubmission is a new retain: it gets a retain wait of its own.
		const since =
			state.waiting === kind &&
			state.since !== null &&
			failure.code !== "native_retain_resubmit_due"
				? state.since
				: startedAt;
		const firstWaitAt = state.firstWaitAt ?? startedAt;
		const streak = {
			retain: waits.retainMs,
			consolidation: waits.consolidationMs,
			// Its chat's retain may have to end first, then the bank settles.
			repair: waits.retainMs + waits.consolidationMs,
		}[kind];
		if (
			history.nowMs - since < streak &&
			history.nowMs - firstWaitAt < waits.retainMs + waits.consolidationMs
		)
			return {
				requeue: true,
				delayMs: failure.retryAfterMs ?? NATIVE_WAIT_REQUEUE_DELAY_MS,
				code: failure.code,
				retryable: true,
				state: nextRetryState(state, {
					waits: state.waits + 1,
					waiting: kind,
					since,
					firstWaitAt,
				}),
			};
		return {
			requeue: false,
			retryable: true,
			code: "native_operation_timeout",
			state: nextRetryState(state, { waits: state.waits + 1 }),
		};
	}
	// Any other failure ends the streak; the free attempts stay discounted.
	// Retrying cannot help until an operator repairs the bank, and the job
	// sent nothing: it ends now, its attempt discounted like a wait.
	if (failure.code === UNPUBLISHED_CHAT_FACTS)
		return {
			requeue: false,
			retryable: true,
			state: nextRetryState(state, { waits: state.waits + 1 }),
		};
	const counted = history.attempts - state.waits;
	const lost = failure.code === WORKER_LOST ? state.lost + 1 : state.lost;
	// Discounted through `waits`, which the runner and the release before this
	// one read already.
	if (lost > state.lost && lost <= FREE_LOST_ATTEMPTS)
		return {
			requeue: true,
			delayMs: Math.min(60_000, 5_000 * counted),
			state: nextRetryState(state, { waits: state.waits + 1, lost }),
		};
	const next = nextRetryState(state, {
		lost,
		...(failure.code === REFUSED_BY_CHECK && {
			repair: { ...state.repair, judged: 1 },
		}),
	});
	return failure.retryable && counted < NATIVE_DELIVERY_ATTEMPT_LIMIT
		? {
				requeue: true,
				delayMs: Math.min(60_000, 5_000 * counted),
				state: next,
			}
		: { requeue: false, retryable: failure.retryable, state: next };
}

/**
 * The retry state for a job deliberately reopened (an admin's Retry, the resend
 * and reattach tools, self-repair): every attempt it has had so far is
 * discounted, so it gets the whole attempt limit again. What the job lost with
 * its workers is kept: a reopen must not make a job that takes its worker down
 * free again. What self-repair did with it is forgotten, a fresh start, unless
 * self-repair itself reopens and says what it did (`repair`). Never used by the
 * person's Retry, which keeps the job's history.
 */
export function freshDeliveryAttempts(
	state: unknown,
	attemptCount: number,
	repair: Readonly<RepairTries> = NO_REPAIR_TRIES,
): DeliveryRetryState {
	const before = parseDeliveryRetryState(state);
	return nextRetryState(before, {
		waits: Math.max(before.waits, attemptCount),
		repair,
	});
}

/**
 * Which real try this attempt is: its number less the attempts before it that
 * only waited on Hindsight or were lost for free. What a handler compares with
 * `NATIVE_DELIVERY_ATTEMPT_LIMIT` (curation's last-try rules), never the raw
 * attempt number, which waits push past the limit.
 */
export function countedDeliveryAttempt(
	row: { retryState: string | null },
	attemptNumber: number,
): number {
	return Math.max(
		1,
		attemptNumber - deliveryRetryStateOf(row.retryState).waits,
	);
}
