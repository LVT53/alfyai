// Self-repair's rules: what the database says is wrong with a bank, and the
// one next step. Reads only: `bank-repair-steps.ts` acts on the worker's tick,
// `bank-repair-worker.ts` is the job that sets a chat aside, and `bank-repair.ts`
// holds what a person asks for.
//
// THE STATE MACHINE. Nothing is remembered but a chat's tries
// (`DeliveryRetryState.repair`) and its `bank_repair` rows. `planBankRepair`
// reads a bank's rows and answers with ONE step; the coordinator takes it on
// the worker's tick, and the write that takes it plans again first and does
// nothing unless the answer is still the same. So a crash, a rollback, or a
// person who deletes, edits or switches Memory off in between changes the next
// answer and never leaves a step half meant.
//
// A chat "holds" its bank when it was sent, is still wanted (pending or
// staged, of this epoch and control revision) and its delivery failed: its
// facts may sit in Hindsight unpublished, and publication then refuses
// everybody else's. Oldest first, one at a time (reopened together, two would
// refuse each other), the first line that matches:
//
//   Hindsight could not be reached  reopen after a growing delay, no limit
//   a wait on Hindsight ran out     the same, three times, then as below
//   it may not be set aside (*)     reopen once, then "needs a look"
//   refused for its content         set aside at once
//   anything else                   reopen once
//   anything else, tried already    set aside; at most three a day per bank
//
//   (*) its own repair holds accepted chats, its edit is half written into
//   accepted facts, or it is a statement the person wrote themselves.
//
// Then the bank, once no chat above has a step left:
//
//   nothing holds it any more       reopen every chat that only waited, or
//                                   that Hindsight's outage kept from being sent
//   only what may not be touched    reopen the oldest waiting chat as a test,
//                                   after a growing delay; once a chat was
//                                   published again, all of them
//
// A chat refused for its content is not sent again while an Edit of the bank is
// half done, by self-repair or by a person (`refusedBehindEdit`).
//
// While anything of the bank is on its way (a sent chat, a set-aside) the
// answer is "wait". A note, a replacement of another job's repair, a dead Edit:
// never touched, only listed (`readBankBlockers`).
//
// "Refused for its content" is read from what was recorded, not from the code
// alone: `memory_dependency_check_rejected`, or a changed resend whose
// `source_edit` was recorded `rejected`. The delivery records that for
// `memory_edit_rejected`, `memory_edit_invalid`, `memory_edit_too_large`,
// `memory_source_edit_protected_fact` and `memory_edit_readback_mismatch`
// alike, and a retry then ends at once, so a try would be wasted. With no such
// record those codes are "anything else".

import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryActions,
	memoryBanks,
	memoryDeliveryJobs,
	memorySourceRevisions,
	memoryWorkerLanes,
	users,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { errorClass } from "./delivery-errors";
import {
	parseDeliveryRetryState,
	type RepairTries,
	UNPUBLISHED_CHAT_FACTS,
} from "./delivery-policy";
import { parseJsonRecord } from "./internal-json";
import { assertCurationPublication, unpublishedChats } from "./publication";
import { assertMemoryBankFence } from "./revisions";

type Job = typeof memoryDeliveryJobs.$inferSelect;
type Source = typeof memorySourceRevisions.$inferSelect;

const WANTED = ["pending", "staged"];
const LIVE = ["queued", "running"];
/** What a chat ends with that was refused for its bank's sake alone. */
const WAITED_FOR_BANK = [
	UNPUBLISHED_CHAT_FACTS,
	"memory_curation_publication_held",
];
const REFUSED = "memory_dependency_check_rejected";
const OUTAGE = "native_unavailable";
const TIMEOUT = "native_operation_timeout";
const TIMEOUT_LIMIT = 3;
/** How many chats of one bank may be set aside within a day. */
const SET_ASIDE_LIMIT = 3;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** How many waiting chats one step reopens; the next tick takes the rest. */
const FREED_AT_ONCE = 25;

/**
 * Doubling from one minute, a quarter of an hour at most: Hindsight may be back
 * any time, and newer chats keep their place meanwhile (`chatOrderHolds`).
 */
function retryDelayMs(times: number) {
	return Math.min(15, 2 ** Math.min(times, 4)) * MINUTE_MS;
}
/** Doubling from five minutes, six hours at most: nothing says the answer will change. */
function testDelayMs(times: number) {
	return Math.min(360, 5 * 2 ** Math.min(times, 7)) * MINUTE_MS;
}

/**
 * From this many reopenings on, Hindsight was out of reach for two hours or
 * more: long enough for an administrator to hear of it.
 */
export const LONG_OUTAGE_REOPENS = reopensWithin(120 * MINUTE_MS, retryDelayMs);
const LONG_TEST_REOPENS = reopensWithin(120 * MINUTE_MS, testDelayMs);

/** How many reopenings it takes until their delays add up to `totalMs`. */
function reopensWithin(totalMs: number, delay: (times: number) => number) {
	let times = 0;
	for (let spent = 0; spent < totalMs; times++) spent += delay(times);
	return times;
}

function retryStateOf(job: Pick<Job, "retryState">) {
	try {
		return parseDeliveryRetryState(JSON.parse(job.retryState ?? "null"));
	} catch {
		return parseDeliveryRetryState(null);
	}
}

export type ReopenReason = "outage" | "timeout" | "try" | "freed" | "test";

export type RepairStep =
	| { do: "reopen"; why: ReopenReason; jobIds: string[] }
	| { do: "set_aside"; sourceId: string }
	/** Something is on its way, or a delay has not passed. */
	| { do: "wait" }
	/** Nothing is wrong, or nothing self-repair may do would help. */
	| { do: "nothing" };

/** Why self-repair leaves a blocker to a person. */
type BlockerReason =
	/** The person's own note; Retry the Add or Edit that owns it. */
	| "note"
	/** A replacement another job's repair wrote; Retry that job. */
	| "replacement"
	/** An Edit or Remove that ended half done and holds the bank; Retry it. */
	| "unfinished_change"
	/** A chat that may not be set aside, and its one try failed too. */
	| "cannot_set_aside"
	/** Three chats were set aside within a day: something else is wrong. */
	| "set_aside_limit"
	/** A chat whose delivery was cancelled, or that belongs to earlier settings. */
	| "not_wanted"
	/** A repair found more than it may touch and closed the bank. */
	| "bank_closed";

/** The reasons a failed chat itself is out of self-repair's hands. */
const PERSON_DECIDES: ReadonlySet<BlockerReason> = new Set([
	"cannot_set_aside",
	"set_aside_limit",
]);

/** Ids, a code and a reason only: never anything a person wrote. */
export interface BankBlocker {
	bankId: string;
	why: BlockerReason;
	/** The job whose Retry can end it; null when no job can. */
	jobId: string | null;
	jobKind: string | null;
	code: string | null;
	/** Whether the person's own Retry takes that job. */
	retryable: boolean;
}

interface BankRepairPlan {
	step: RepairStep;
	/** The bank goes on by itself: a newer chat should keep its place. */
	automatic: boolean;
	blockers: BankBlocker[];
	/** When the oldest chat that only waits was said, epoch ms. */
	oldestWaitingAt: number | null;
	/**
	 * The failed jobs that need nobody: self-repair, or a person's change that
	 * is still at work, takes them up again. For Administration, which must not
	 * call them failed.
	 */
	goesOn: string[];
}

/** When the person said it, or last changed it. */
export function saidAt(source: Pick<Source, "assertedAt" | "explicitEditAt">) {
	return (source.explicitEditAt ?? source.assertedAt).getTime();
}

/** The bank, when its account learns with Hindsight and Memory is on. */
export function learningBank(tx: Tx, userId: string, bankId: string) {
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, bankId))
		.get();
	const account = tx
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, userId))
		.get();
	if (
		!bank ||
		bank.userId !== userId ||
		bank.status !== "ready" ||
		account?.authority !== "hindsight"
	)
		return null;
	try {
		assertMemoryBankFence(tx, userId, bankId, bank.epoch);
	} catch {
		return null;
	}
	return { bank, account };
}

function lanePausedIn(tx: Tx, userId: string) {
	return !!tx
		.select({ pausedAt: memoryWorkerLanes.pausedAt })
		.from(memoryWorkerLanes)
		.where(eq(memoryWorkerLanes.userId, userId))
		.get()?.pausedAt;
}

/** Whether an operator holds this account's Memory work (`worker-lanes.ts`). */
export function memoryLanePaused(userId: string): boolean {
	return db.transaction((tx) => lanePausedIn(tx, userId));
}

const REPAIR_REQUEST = "bank-repair:";

/**
 * A set-aside's request id: `bank-repair:<source id>:<how many before it>`. It
 * carries the chat's id: the engine writes no checkpoint when it queues a job
 * and clears it when one fails, and `source_id` stays empty so that an older
 * release fails the row instead of delivering the chat. A new number each time,
 * so one that ended never stands in a later one's way.
 */
export function nextRepairRequestId(tx: Tx, userId: string, sourceId: string) {
	return `${REPAIR_REQUEST}${sourceId}:${repairJobs(tx, userId, sourceId).length}`;
}

export function repairedSourceId(job: Pick<Job, "requestId">): string | null {
	return job.requestId.startsWith(REPAIR_REQUEST)
		? job.requestId.slice(REPAIR_REQUEST.length, job.requestId.lastIndexOf(":"))
		: null;
}

/** Every set-aside of one chat, the latest first. */
function repairJobs(tx: Tx, userId: string, sourceId: string) {
	const prefix = `${REPAIR_REQUEST}${sourceId}:`;
	return tx
		.select()
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.userId, userId),
				gte(memoryDeliveryJobs.requestId, prefix),
				// ";" is the character after ":".
				lt(memoryDeliveryJobs.requestId, `${prefix.slice(0, -1)};`),
				eq(memoryDeliveryJobs.kind, "bank_repair"),
			),
		)
		.orderBy(desc(sql`rowid`))
		.all();
}

/**
 * The chat a set-aside may take out of Hindsight: sent, never accepted, still
 * wanted, and nothing of its bank on its way, its own delivery included (a
 * person may retry any of them; the set-aside then gives way, or each would
 * wait for the other). Asked again in the write before the delete, and right
 * before the delete goes out.
 */
export function chatToSetAside(
	tx: Tx,
	userId: string,
	bankId: string,
	sourceId: string,
): Source | null {
	const learning = learningBank(tx, userId, bankId);
	const source = tx
		.select()
		.from(memorySourceRevisions)
		.where(eq(memorySourceRevisions.id, sourceId))
		.get();
	if (
		!learning ||
		!source ||
		source.userId !== userId ||
		source.bankId !== bankId ||
		source.epoch !== learning.bank.epoch ||
		source.controlRevision !== learning.account.controlRevision ||
		!WANTED.includes(source.state) ||
		source.acceptedGeneration !== null ||
		!source.nativeSubmitted
	)
		return null;
	const deliveries = tx
		.select({ status: memoryDeliveryJobs.status })
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.kind, "source"),
				eq(memoryDeliveryJobs.sourceId, sourceId),
			),
		)
		.all();
	return deliveries.some(({ status }) => status === "failed") &&
		!deliveries.some(({ status }) => status === "succeeded") &&
		!unpublishedChats(tx, learning.bank).chats.some(({ live }) => live) &&
		!mayNotBeSetAside(tx, [source]).has(sourceId)
		? source
		: null;
}

/**
 * The chats setting aside would harm somebody else's memory, or the person's
 * own words:
 * - its own repair holds accepted chats: their replacements hang on its job
 *   (`dependency:<job id>:…`), or, for a resend, the bank still holds an
 *   accepted chat no replacement was written for;
 * - its edit was written into accepted facts and has no verdict yet, which only
 *   its own delivery can finish;
 * - it is a statement the person wrote (moved from the old memory).
 */
function mayNotBeSetAside(tx: Tx, sources: ChatSource[]): Set<string> {
	if (!sources.length) return new Set();
	const [{ userId, bankId, epoch }] = sources;
	const kept = new Set(
		tx
			.select({
				id: memorySourceRevisions.id,
				context: memorySourceRevisions.context,
			})
			.from(memorySourceRevisions)
			.where(
				inArray(
					memorySourceRevisions.id,
					sources.map(({ id }) => id),
				),
			)
			.all()
			.filter(
				({ context }) =>
					typeof parseJsonRecord(context).migrationAuthoredId === "string",
			)
			.map(({ id }) => id),
	);
	for (const edit of tx
		.select({ requestId: memoryActions.requestId })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, userId),
				eq(memoryActions.kind, "source_edit"),
				inArray(
					memoryActions.requestId,
					sources.map(({ id }) => id),
				),
				sql`json_type(${memoryActions.intentJson}, '$.proposal') = 'array'`,
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') IS NULL`,
			),
		)
		.all())
		kept.add(edit.requestId);
	const held = tx
		.select({
			id: memorySourceRevisions.id,
			eventId: memorySourceRevisions.eventId,
			original: memorySourceRevisions.predecessorSourceId,
			accepted: memorySourceRevisions.acceptedGeneration,
		})
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bankId),
				eq(memorySourceRevisions.state, "repair_held"),
				eq(memorySourceRevisions.epoch, epoch),
			),
		)
		.all();
	if (!held.length) return kept;
	const replaced = new Set(held.map(({ original }) => original));
	const orphaned = held.some(
		({ id, accepted }) => accepted !== null && !replaced.has(id),
	);
	const repairing = new Set(
		held.flatMap(({ eventId }) => {
			const [prefix, jobId] = eventId.split(":");
			return prefix === "dependency" && jobId ? [jobId] : [];
		}),
	);
	const owners = repairing.size
		? tx
				.select({ sourceId: memoryDeliveryJobs.sourceId })
				.from(memoryDeliveryJobs)
				.where(
					and(
						inArray(memoryDeliveryJobs.id, [...repairing]),
						eq(memoryDeliveryJobs.kind, "source"),
					),
				)
				.all()
		: [];
	for (const { sourceId } of owners) if (sourceId) kept.add(sourceId);
	if (orphaned)
		for (const source of sources)
			if (source.predecessorSourceId) kept.add(source.id);
	return kept;
}

/** The bank's Edits that are half written, or half undone: publication waits for them. */
function halfDoneEdits(tx: Tx, bank: { id: string; epoch: number }) {
	return tx
		.select({ id: memoryActions.id })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "edit"),
				or(
					sql`json_extract(${memoryActions.intentJson}, '$.rollbackPending') = 1`,
					and(
						sql`json_type(${memoryActions.intentJson}, '$.proposal') = 'array'`,
						sql`json_extract(${memoryActions.intentJson}, '$.outcome') IS NULL`,
					),
				),
			),
		)
		.all();
}

/**
 * Those of these ended chats that may not be sent again yet: refused for their
 * content, while an Edit of the bank is half done. Publication leaves such a
 * chat out only while its job stays ended. On its way again, the Edit's undo
 * would wait for it, it would wait for the Edit, and the bank would never learn
 * again. Not only during the undo: an Edit half written that meets the chat's
 * facts is undone for them.
 */
export function refusedBehindEdit(
	tx: Tx,
	bank: { id: string; epoch: number },
	chats: EndedChat[],
	refused: ReadonlySet<string> = refusedChats(tx, chats),
): ReadonlySet<string> {
	return refused.size && halfDoneEdits(tx, bank).length ? refused : new Set();
}

type EndedChat = {
	job: Pick<Job, "errorCode">;
	source: Pick<Source, "id" | "userId">;
};

/** The chats refused for their content: a retry is refused again. */
function refusedChats(tx: Tx, failed: EndedChat[]): Set<string> {
	const refused = new Set(
		failed
			.filter(({ job }) => job.errorCode === REFUSED)
			.map(({ source }) => source.id),
	);
	if (!failed.length) return refused;
	for (const edit of tx
		.select({ requestId: memoryActions.requestId })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, failed[0].source.userId),
				eq(memoryActions.kind, "source_edit"),
				inArray(
					memoryActions.requestId,
					failed.map(({ source }) => source.id),
				),
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'rejected'`,
			),
		)
		.all())
		refused.add(edit.requestId);
	return refused;
}

/** What the rules read of a delivery and its chat: the claim reads them too, so no text. */
const CHAT_JOB = {
	id: memoryDeliveryJobs.id,
	kind: memoryDeliveryJobs.kind,
	status: memoryDeliveryJobs.status,
	errorCode: memoryDeliveryJobs.errorCode,
	retryable: memoryDeliveryJobs.retryable,
	retryState: memoryDeliveryJobs.retryState,
	createdAt: memoryDeliveryJobs.createdAt,
	completedAt: memoryDeliveryJobs.completedAt,
};
const CHAT_SOURCE = {
	id: memorySourceRevisions.id,
	userId: memorySourceRevisions.userId,
	bankId: memorySourceRevisions.bankId,
	epoch: memorySourceRevisions.epoch,
	predecessorSourceId: memorySourceRevisions.predecessorSourceId,
	nativeSubmitted: memorySourceRevisions.nativeSubmitted,
	assertedAt: memorySourceRevisions.assertedAt,
	explicitEditAt: memorySourceRevisions.explicitEditAt,
};
type ChatJob = Pick<Job, keyof typeof CHAT_JOB>;
type ChatSource = Pick<Source, keyof typeof CHAT_SOURCE>;

export interface FailedChat {
	job: ChatJob;
	source: ChatSource;
	tries: Readonly<RepairTries>;
}

/** The bank's wanted chats whose delivery failed and is not on its way, oldest first. */
function failedChats(tx: Tx, bank: typeof memoryBanks.$inferSelect) {
	const rows = tx
		.select({ job: CHAT_JOB, source: CHAT_SOURCE })
		.from(memoryDeliveryJobs)
		.innerJoin(
			memorySourceRevisions,
			eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
		)
		.innerJoin(memoryAccounts, eq(memoryAccounts.userId, bank.userId))
		.where(
			and(
				eq(memoryDeliveryJobs.userId, bank.userId),
				eq(memoryDeliveryJobs.bankId, bank.id),
				eq(memoryDeliveryJobs.kind, "source"),
				inArray(memoryDeliveryJobs.status, ["failed", ...LIVE, "succeeded"]),
				eq(memorySourceRevisions.epoch, bank.epoch),
				inArray(memorySourceRevisions.state, WANTED),
				eq(
					memorySourceRevisions.controlRevision,
					memoryAccounts.controlRevision,
				),
			),
		)
		.all();
	const other = new Set(
		rows
			.filter(({ job }) => job.status !== "failed")
			.map(({ source }) => source.id),
	);
	const latest = new Map<string, FailedChat>();
	for (const { job, source } of rows) {
		if (other.has(source.id)) continue;
		const known = latest.get(source.id);
		if (!known || endedAt(known.job) <= endedAt(job))
			latest.set(source.id, { job, source, tries: retryStateOf(job).repair });
	}
	return {
		failed: [...latest.values()].sort(
			(a, b) =>
				saidAt(a.source) - saidAt(b.source) ||
				a.job.createdAt.getTime() - b.job.createdAt.getTime() ||
				a.source.id.localeCompare(b.source.id),
		),
		/** A chat not sent yet is in line: it will test the bank by itself. */
		queued: rows.some(({ job }) => LIVE.includes(job.status)),
	};
}

/** What the rules read of a bank first, for a caller that asks several of them. */
export function readBankChats(tx: Tx, bank: typeof memoryBanks.$inferSelect) {
	return {
		...failedChats(tx, bank),
		writers: unpublishedChats(tx, bank).chats,
	};
}
export type BankChatReading = ReturnType<typeof readBankChats>;

function endedAt(job: Pick<Job, "completedAt">) {
	return job.completedAt?.getTime() ?? 0;
}

/**
 * Hindsight could not be reached, or was too busy. `native_unavailable` is also
 * what a plain refusal of the request is stored as, not retryable: that one is
 * a failure like any other, or it would be asked for ever.
 */
function wasOutage(job: Pick<Job, "errorCode" | "retryable">) {
	return job.errorCode === OUTAGE && job.retryable;
}

/** The delayed reopen an outage or a timeout gets, or null for any other failure. */
function reopenLater({ job, tries }: FailedChat) {
	if (wasOutage(job))
		return {
			why: "outage" as const,
			dueAt: endedAt(job) + retryDelayMs(tries.outages),
		};
	if (job.errorCode === TIMEOUT && tries.timeouts < TIMEOUT_LIMIT)
		return {
			why: "timeout" as const,
			dueAt: endedAt(job) + retryDelayMs(tries.timeouts),
		};
	return null;
}

/** Whether self-repair would send a failed, sent chat once more, rather than set it aside. */
function repairSendsAgain(
	chat: FailedChat,
	refused: ReadonlySet<string>,
	kept: ReadonlySet<string>,
) {
	const id = chat.source.id;
	return (
		reopenLater(chat) !== null ||
		(!chat.tries.tried && (kept.has(id) || !refused.has(id)))
	);
}

/** Which of a bank's failed, sent chats self-repair will send once more by itself. */
export function sentAgainByRepair(tx: Tx, sent: FailedChat[]): Set<string> {
	const refused = refusedChats(tx, sent);
	const kept = mayNotBeSetAside(
		tx,
		sent.map(({ source }) => source),
	);
	return new Set(
		sent
			.filter((chat) => repairSendsAgain(chat, refused, kept))
			.map(({ source }) => source.id),
	);
}

/** How many chats of the bank were set aside within the last day. */
function setAsideToday(tx: Tx, bankId: string, now: number) {
	return tx
		.select({ id: memoryDeliveryJobs.id })
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bankId),
				eq(memoryDeliveryJobs.kind, "bank_repair"),
				eq(memoryDeliveryJobs.status, "succeeded"),
				// One that found nothing to do any more settled nothing.
				eq(memoryDeliveryJobs.cleanupSettled, true),
				gte(memoryDeliveryJobs.completedAt, new Date(now - DAY_MS)),
			),
		)
		.all().length;
}

/** The Edits and Removes that hold the bank's publications and whose job ended. */
function unfinishedChanges(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
): BankBlocker[] {
	const actions = halfDoneEdits(tx, bank);
	if (!actions.length) return [];
	const jobs = tx
		.select()
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.kind, "action"),
				inArray(
					memoryDeliveryJobs.actionId,
					actions.map(({ id }) => id),
				),
			),
		)
		.orderBy(desc(sql`rowid`))
		.all();
	return actions.flatMap((action) => {
		const own = jobs.filter((job) => job.actionId === action.id);
		return own.some((job) => LIVE.includes(job.status))
			? []
			: [blocker(bank.id, "unfinished_change", own[0])];
	});
}

function blocker(
	bankId: string,
	why: BlockerReason,
	job:
		| Pick<Job, "id" | "kind" | "status" | "errorCode" | "retryable">
		| undefined,
): BankBlocker {
	return {
		bankId,
		why,
		jobId: job?.id ?? null,
		jobKind: job?.kind ?? null,
		code: job?.errorCode ?? null,
		retryable: job?.status === "failed" && job.retryable,
	};
}

/** The job behind a note or a replacement, for its Retry. */
export function owningJob(tx: Tx, sourceId: string) {
	const eventId =
		tx
			.select({ eventId: memorySourceRevisions.eventId })
			.from(memorySourceRevisions)
			.where(eq(memorySourceRevisions.id, sourceId))
			.get()?.eventId ?? "";
	const [prefix, ownerId] = eventId.split(":");
	const owner =
		prefix === "manual"
			? eq(memoryDeliveryJobs.actionId, eventId.slice("manual:".length))
			: prefix === "dependency" && ownerId
				? eq(memoryDeliveryJobs.id, ownerId)
				: eq(memoryDeliveryJobs.sourceId, sourceId);
	return tx
		.select()
		.from(memoryDeliveryJobs)
		.where(owner)
		.orderBy(desc(sql`rowid`))
		.get();
}

/** Whether an Edit or Remove, at work or dead, holds the bank's publications. */
function publicationHeld(tx: Tx, bank: typeof memoryBanks.$inferSelect) {
	try {
		assertCurationPublication(tx, bank.id, bank.epoch);
		return false;
	} catch {
		return true;
	}
}

const NO_PLAN: BankRepairPlan = {
	step: { do: "nothing" },
	automatic: false,
	blockers: [],
	oldestWaitingAt: null,
	goesOn: [],
};

/** The bank's state and its one next step. See the top of this file. */
export function planBankRepair(
	tx: Tx,
	userId: string,
	bankId: string,
	now: number = Date.now(),
	reading?: BankChatReading,
): BankRepairPlan {
	const learning = learningBank(tx, userId, bankId);
	if (!learning) return NO_PLAN;
	const { bank } = learning;
	const { failed, queued, writers } = reading ?? readBankChats(tx, bank);
	const sent = failed.filter(({ source }) => source.nativeSubmitted);
	const waiting = failed.filter(
		(chat) =>
			!chat.source.nativeSubmitted &&
			(WAITED_FOR_BANK.includes(chat.job.errorCode ?? "") ||
				reopenLater(chat) !== null),
	);
	const refused = refusedChats(tx, sent);
	const kept = mayNotBeSetAside(
		tx,
		sent.map(({ source }) => source),
	);
	const behindEdit = refusedBehindEdit(tx, bank, sent, refused);
	const blockers = unfinishedChanges(tx, bank);
	const editEnded = blockers.length > 0;
	const own = new Set(sent.map(({ source }) => source.id));
	for (const writer of writers)
		if (!writer.live && !own.has(writer.id))
			blockers.push(
				blocker(
					bankId,
					writer.kind === "chat" ? "not_wanted" : writer.kind,
					owningJob(tx, writer.id),
				),
			);
	const plan = (
		step: RepairStep,
		automatic: boolean,
		goesOn: FailedChat[] = automatic ? [...sent, ...waiting] : [],
		repairJobId?: string,
	): BankRepairPlan => {
		// A chat whose own replacements hold the bank is listed there too, and
		// still gets its one try.
		const stuck = new Set(
			blockers
				.filter(({ why }) => PERSON_DECIDES.has(why))
				.map(({ jobId }) => jobId),
		);
		return {
			step: lanePausedIn(tx, userId) ? { do: "nothing" } : step,
			automatic,
			blockers,
			oldestWaitingAt: waiting.length ? saidAt(waiting[0].source) : null,
			goesOn: [
				...goesOn.map(({ job }) => job.id),
				...(repairJobId ? [repairJobId] : []),
			].filter((id) => !stuck.has(id)),
		};
	};
	const busy =
		writers.some(({ live }) => live) ||
		!!tx
			.select({ id: memoryDeliveryJobs.id })
			.from(memoryDeliveryJobs)
			.where(
				and(
					eq(memoryDeliveryJobs.bankId, bankId),
					eq(memoryDeliveryJobs.kind, "bank_repair"),
					inArray(memoryDeliveryJobs.status, LIVE),
				),
			)
			.get();

	for (const chat of sent) {
		const { job, source, tries } = chat;
		const later = reopenLater(chat);
		if (!later && kept.has(source.id) && tries.tried) {
			blockers.push(blocker(bankId, "cannot_set_aside", job));
			continue;
		}
		if (busy) return plan({ do: "wait" }, true);
		if (behindEdit.has(source.id) && repairSendsAgain(chat, refused, kept))
			return plan({ do: editEnded ? "nothing" : "wait" }, !editEnded);
		if (later)
			return plan(
				now < later.dueAt
					? { do: "wait" }
					: { do: "reopen", why: later.why, jobIds: [job.id] },
				true,
			);
		if (repairSendsAgain(chat, refused, kept))
			return plan({ do: "reopen", why: "try", jobIds: [job.id] }, true);
		if (setAsideToday(tx, bankId, now) >= SET_ASIDE_LIMIT) {
			blockers.push(blocker(bankId, "set_aside_limit", job));
			return plan({ do: "nothing" }, false);
		}
		const [last] = repairJobs(tx, userId, source.id);
		const lastFailed = last?.status === "failed" ? last : null;
		const triedAgain = lastFailed ? retryStateOf(lastFailed).repair.tried : 0;
		const againAt = lastFailed
			? endedAt(lastFailed) +
				(wasOutage(lastFailed) ? retryDelayMs : testDelayMs)(triedAgain)
			: 0;
		// It is tried again for ever, but not for ever without a word.
		const tooLong =
			lastFailed &&
			triedAgain >=
				(wasOutage(lastFailed) ? LONG_OUTAGE_REOPENS : LONG_TEST_REOPENS);
		return plan(
			now < againAt ? { do: "wait" } : { do: "set_aside", sourceId: source.id },
			true,
			undefined,
			tooLong ? undefined : lastFailed?.id,
		);
	}

	if (!waiting.length) return plan({ do: "nothing" }, false);
	// An unfinished Edit or Remove refuses every chat for certain: nothing to
	// test, and nothing to do before it ends or a person retries it.
	if (publicationHeld(tx, bank))
		return plan(
			{ do: blockers.length ? "nothing" : "wait" },
			false,
			blockers.length ? [] : waiting,
		);
	const publishedAt = blockers.length ? lastPublishedChatAt(tx, bank) : 0;
	const free = blockers.length
		? waiting.filter(({ job }) => endedAt(job) < publishedAt)
		: waiting;
	const due = free.filter(
		(chat) => (reopenLater(chat)?.dueAt ?? Number.NEGATIVE_INFINITY) <= now,
	);
	if (due.length)
		return plan(
			{
				do: "reopen",
				why: "freed",
				jobIds: due.slice(0, FREED_AT_ONCE).map(({ job }) => job.id),
			},
			true,
		);
	if (free.length) return plan({ do: "wait" }, true);
	const [{ job, tries }] = waiting;
	return plan(
		busy || queued || now < endedAt(job) + testDelayMs(tries.tests)
			? { do: "wait" }
			: { do: "reopen", why: "test", jobIds: [job.id] },
		false,
	);
}

/**
 * When a chat of the bank was last published with something learned. A chat
 * that failed before that only waits for a bank that learns again. One that
 * left no fact publishes nothing, so it proves nothing.
 */
function lastPublishedChatAt(tx: Tx, bank: typeof memoryBanks.$inferSelect) {
	return (
		tx
			.select({ at: memoryDeliveryJobs.completedAt })
			.from(memoryDeliveryJobs)
			.innerJoin(
				memorySourceRevisions,
				eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
			)
			.where(
				and(
					eq(memoryDeliveryJobs.bankId, bank.id),
					eq(memoryDeliveryJobs.kind, "source"),
					eq(memoryDeliveryJobs.status, "succeeded"),
					eq(memorySourceRevisions.state, "accepted"),
					sql`${memorySourceRevisions.acknowledgedFactsJson} <> '[]'`,
				),
			)
			.orderBy(desc(memoryDeliveryJobs.completedAt))
			.limit(1)
			.get()
			?.at?.getTime() ?? 0
	);
}

/**
 * The banks self-repair may have a step for. One read of the jobs, and nothing
 * else on a healthy database: every other read here is per bank it names.
 */
export function banksToRepair(
	tx: Tx,
): Array<{ userId: string; bankId: string }> {
	return tx
		.selectDistinct({
			userId: memoryDeliveryJobs.userId,
			bankId: memoryDeliveryJobs.bankId,
		})
		.from(memoryDeliveryJobs)
		.innerJoin(
			memorySourceRevisions,
			eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
		)
		.innerJoin(
			memoryAccounts,
			eq(memoryAccounts.userId, memoryDeliveryJobs.userId),
		)
		.innerJoin(users, eq(users.id, memoryDeliveryJobs.userId))
		.where(
			and(
				eq(memoryDeliveryJobs.status, "failed"),
				eq(memoryDeliveryJobs.kind, "source"),
				eq(memoryAccounts.authority, "hindsight"),
				eq(memoryAccounts.lifecycleState, "active"),
				eq(memoryDeliveryJobs.epoch, memoryAccounts.epoch),
				eq(users.memoryEnabled, true),
				inArray(memorySourceRevisions.state, WANTED),
				or(
					eq(memorySourceRevisions.nativeSubmitted, true),
					inArray(memoryDeliveryJobs.errorCode, [
						...WAITED_FOR_BANK,
						OUTAGE,
						TIMEOUT,
					]),
				),
			),
		)
		.all();
}

/**
 * Part of the Memory kind's claim condition: a bank's chats keep their order
 * around a repair.
 *
 * While a chat is being set aside, no chat of its bank starts. And a chat not
 * sent yet does not start while an older one of its bank waits only for the
 * bank and self-repair will still reopen it: learned out of order, an older
 * chat can be refused for contradicting a newer one. It never holds a chat
 * already sent, nor one whose repair is under way, and once nothing automatic
 * is left it holds nothing: a newer chat then tests the bank by itself.
 */
export function chatOrderHolds(jobs: typeof memoryDeliveryJobs) {
	const held: Array<{ bankId: string; after: number }> = [];
	try {
		db.transaction((tx) => {
			for (const { userId, bankId } of banksToRepair(tx)) {
				const plan = planBankRepair(tx, userId, bankId);
				if (plan.automatic && plan.oldestWaitingAt !== null)
					held.push({ bankId, after: plan.oldestWaitingAt });
			}
		});
	} catch (error) {
		// An order lost is worth less than every account's claims.
		console.error("[MEMORY] Chat order unknown", { error: errorClass(error) });
	}
	const waits = held.map(
		({ bankId, after }) => sql`AND NOT (
			${jobs.bankId} = ${bankId}
			AND instr(coalesce(${jobs.checkpoint}, ''), '"dependencyRepair"') = 0
			AND EXISTS (
				SELECT 1 FROM memory_source_revisions newer
				WHERE newer.id = ${jobs.sourceId} AND newer.native_submitted = 0
					AND coalesce(newer.explicit_edit_at, newer.asserted_at) > ${Math.floor(after / 1000)}
			)
		)`,
	);
	return sql`(${jobs.kind} <> 'source' OR (
		${jobs.bankId} NOT IN (
			SELECT repair.bank_id FROM memory_delivery_jobs repair
			WHERE repair.kind = 'bank_repair' AND repair.status IN ('queued', 'running')
		) ${sql.join(waits, sql` `)}
	))`;
}

/**
 * What holds this account's learning that self-repair will not end by itself,
 * with the job whose Retry can: for Administration. Empty while a repair is
 * still at work. It says a bank MAY be held: whether facts did land is
 * Hindsight's to say.
 */
export function readBankBlockers(userId: string): BankBlocker[] {
	return db.transaction((tx) => {
		const epoch = tx
			.select({ epoch: memoryAccounts.epoch })
			.from(memoryAccounts)
			.where(eq(memoryAccounts.userId, userId))
			.get()?.epoch;
		if (epoch === undefined) return [];
		return tx
			.select()
			.from(memoryBanks)
			.where(and(eq(memoryBanks.userId, userId), eq(memoryBanks.epoch, epoch)))
			.all()
			.flatMap((bank) =>
				bank.status === "repair_blocked"
					? [blocker(bank.id, "bank_closed", undefined)]
					: planBankRepair(tx, userId, bank.id).blockers,
			);
	});
}

/** Whether a deliberate action may go ahead, and if not, why: a word for the caller. */
export type RepairVerdict =
	| { applies: true; sourceId: string; jobId: string }
	| { applies: false; why: string };

/**
 * Whether an admin's Retry may reopen this chat's delivery now
 * (`reopenChatDelivery`). It reads only. Any failure will do, sent or not. A
 * chat already sent waits while another one of its bank is on its way: the two
 * would refuse each other, and self-repair takes it in turn. One refused for its
 * content waits for an Edit that is half done (`refusedBehindEdit`).
 */
export function chatReopenVerdict(
	tx: Tx,
	input: { userId: string; jobId: string },
): RepairVerdict {
	const refuse = (why: string) => ({ applies: false as const, why });
	const job = tx
		.select()
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.id, input.jobId),
				eq(memoryDeliveryJobs.userId, input.userId),
			),
		)
		.get();
	if (!job) return refuse("job_not_found");
	if (job.kind !== "source" || !job.sourceId) return refuse("not_a_chat");
	if (job.status !== "failed" && job.status !== "cancelled")
		return refuse(`job_${job.status}`);
	const learning = learningBank(tx, input.userId, job.bankId);
	if (!learning) return refuse("memory_not_learning");
	const { bank, account } = learning;
	const source = tx
		.select()
		.from(memorySourceRevisions)
		.where(eq(memorySourceRevisions.id, job.sourceId))
		.get();
	if (
		!source ||
		source.bankId !== bank.id ||
		source.epoch !== account.epoch ||
		job.epoch !== account.epoch ||
		source.controlRevision !== account.controlRevision ||
		job.controlRevision !== account.controlRevision ||
		!WANTED.includes(source.state)
	)
		return refuse("no_longer_wanted");
	const others = tx
		.select({ status: memoryDeliveryJobs.status })
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.kind, "source"),
				eq(memoryDeliveryJobs.sourceId, source.id),
				inArray(memoryDeliveryJobs.status, [...LIVE, "succeeded"]),
			),
		)
		.all();
	if (others.length) return refuse("already_delivered_or_queued");
	if (
		repairJobs(tx, input.userId, source.id).some(({ status }) =>
			LIVE.includes(status),
		)
	)
		return refuse("being_set_aside");
	if (refusedBehindEdit(tx, bank, [{ job, source }]).size)
		return refuse("edit_first");
	if (
		source.nativeSubmitted &&
		unpublishedChats(tx, bank, [source.id]).chats.some(({ live }) => live)
	)
		return refuse("another_chat_first");
	return { applies: true, sourceId: source.id, jobId: job.id };
}

/**
 * Whether an admin's Repair may set aside a chat of this bank now, and which
 * (`requestBankRepair`): the oldest that holds it and may be set aside, without
 * waiting for its try, its delay or the daily limit. It reads only.
 */
export function bankRepairVerdict(
	tx: Tx,
	input: { userId: string; bankId: string },
	reading?: BankChatReading,
): RepairVerdict {
	const refuse = (why: string) => ({ applies: false as const, why });
	const learning = learningBank(tx, input.userId, input.bankId);
	if (!learning) return refuse("memory_not_learning");
	const { bank } = learning;
	const underWay = tx
		.select({ id: memoryDeliveryJobs.id })
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bank.id),
				eq(memoryDeliveryJobs.kind, "bank_repair"),
				inArray(memoryDeliveryJobs.status, LIVE),
			),
		)
		.get();
	if (underWay) return refuse("being_set_aside");
	const { failed, writers } = reading ?? readBankChats(tx, bank);
	if (writers.some(({ live }) => live)) return refuse("another_chat_first");
	const sent = failed.filter(({ source }) => source.nativeSubmitted);
	const kept = mayNotBeSetAside(
		tx,
		sent.map(({ source }) => source),
	);
	const chat = sent.find(({ source }) => !kept.has(source.id));
	return chat
		? { applies: true, sourceId: chat.source.id, jobId: chat.job.id }
		: refuse(sent.length ? "cannot_set_aside" : "nothing_to_set_aside");
}

/** The set-aside of this chat that failed last, to take up again; null for a new one. */
export function failedRepairJobId(tx: Tx, userId: string, sourceId: string) {
	const [last] = repairJobs(tx, userId, sourceId);
	return last?.status === "failed" ? last.id : null;
}
