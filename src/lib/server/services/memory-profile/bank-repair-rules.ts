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
// everybody else's.
//
// WHO FAILED? A chat's own check said no: that is about the chat. Hindsight
// said it, a worker was lost, or the local model that judges gave no answer
// (`failedOutside`): that may be anybody's fault, and nobody's until a chat of
// any account proves that Hindsight and its model worked after it
// (`hindsight-evidence.ts`).
//
// Failed by its own check, oldest first, one at a time (reopened together, two
// would refuse each other), the first line that matches:
//
//   it may not be set aside (*)     reopen once, then "needs a look"
//   refused for its content (***)   set aside at once
//   anything else                   reopen once
//   anything else, tried already    set aside
//
// Failed outside itself:
//
//   Hindsight worked since          reopen: at once, and once more a day later;
//                                   failed again both times, it is given up
//                                   (a try that never sent it does not count)
//   nothing says that it did        one chat of the bank at a time, after a
//                                   growing delay, without limit
//   it is in the way (**), and      set aside. Not given up: unsent now, it is
//   its try or its end is behind it reopened by the same two lines
//   its retain left facts behind    set aside at once: no try can go past them
//   an administrator set it aside   given up
//
// The model that judges (`judgeAway`) is not Hindsight: nothing proves that it
// is back but an answer. So a chat it left waiting stands on the second line
// however much was learned since, and is never set aside for being in the way:
// it would only need the same answer again.
//
//   (**) A chat was turned away for this bank's unpublished facts since this one
//   failed. That also says that Hindsight answered. A chat that nobody was
//   turned away for holds nobody, so it is never set aside.
//
// While nothing says that Hindsight works, the bank's sent and unsent chats take
// turns (`nextTry`): a chat Hindsight cannot take must not keep the others from
// being the proof, and one turned away again after another's try settles that
// one. Its new chats wait for the delay too, so an outage spends one try of a
// bank at a time.
//
// At most three set-asides a day per bank; those of one chat on the next lines
// count once.
//
// Tried as an edit of what the chat said before, and set aside or never sent:
//
//   it can be learned by itself     reopen: at once, a day later and three days
//   (`resendStandsAlone`)           after that; refused each time, it stays out
//
// It was refused as one, or could not go on as one: in an outage the cleanup of
// what it said before waits no longer, and then there is nothing left to edit.
// By itself it is another question than the one that failed, so it is asked, but
// never while an Edit or Remove of the bank is unfinished, which is often what
// it was refused for: what is to be taken away must be known before the message
// is learned (`leaveOutTakenAway`). Any other chat refused for its content would
// only be refused again, and waits for a person.
//
//   (*) it is a statement the person wrote themselves. Nothing else: the later
//   chats its own repair had held are left out of publication until the
//   cleanup of its earlier version, or its own Retry, rebuilds them
//   (`heldByEnded`), and an edit it had half written is recorded refused as it
//   is set aside (`recordRefusedSourceEdit`).
//   (***) by this release. A refusal of the release before it carries no mark
//   (`RepairTries.judged`): that one refuses chats for an Edit this one learns
//   beside it, so such a chat is reopened once first.
//
// Then the bank, once no chat above has a step left:
//
//   nothing holds it any more       reopen every chat that only waited, or that
//                                   Hindsight may now take
//   only what may not be touched    reopen the oldest waiting chat as a test,
//                                   after a growing delay; once a chat was
//                                   published again, all of them
//
// A chat refused for its content is not sent again while an Edit of the bank is
// half done, by self-repair or by a person (`refusedBehindEdit`).
//
// While anything of the bank is on its way (a sent chat, a set-aside) the
// answer is "wait". A note, a replacement of another job's repair, an Edit that
// ended half done: not touched here, only listed (`readBankBlockers`). That Edit
// is taken up by `deletion-retry.ts`, as a Remove is, and once its tries are used
// up it is ended and its chats are recorded once more (`action-way-out.ts`).
// Those are chats like any other to everything above.
//
// "Refused for its content" is read from what was recorded, not from the code
// alone: `memory_dependency_check_rejected`, or a changed resend whose
// `source_edit` was recorded `rejected`, which the delivery does for every end
// no retry of that edit can change (`refusedForGood`, `delivery-runner.ts`).
// With no such record those codes are "anything else".

import {
	and,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	lt,
	notInArray,
	or,
	sql,
} from "drizzle-orm";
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
	deliveryRetryStateOf,
	REFUSED_BY_CHECK,
	type RepairTries,
	UNPUBLISHED_CHAT_FACTS,
	WORKER_LOST,
} from "./delivery-policy";
import { RESEND_STANDS_ALONE, resendStandsAlone } from "./edited-resend";
import {
	failedOutside,
	failedOutsideIn,
	hindsightAwaySince,
	hindsightWorkedSince,
	judgeAway,
	RETAIN_LEFT_FACTS,
	sentSinceReopened,
} from "./hindsight-evidence";
import { parseJsonRecord } from "./internal-json";
import { assertCurationPublication, unpublishedChats } from "./publication";
import { assertMemoryBankFence, RETAIN_RESENT_FROM } from "./revisions";

type Job = typeof memoryDeliveryJobs.$inferSelect;
type Source = typeof memorySourceRevisions.$inferSelect;

const WANTED = ["pending", "staged"];
const LIVE = ["queued", "running"];
/** What a chat ends with that was refused for its bank's sake alone. */
const WAITED_FOR_BANK = [
	UNPUBLISHED_CHAT_FACTS,
	"memory_curation_publication_held",
];
/**
 * How often a chat is tried again once Hindsight is known to work, a day apart:
 * one such try can still fall into the next outage, two hardly ever do.
 */
const PROVEN_TRIES = 2;
/** And how often such a try may end before it sent the chat, which says nothing about it. */
const IDLE_TRIES = 7;
/** How often a chat's worker is lost in its first run: the free ones, and three. */
const FIRST_CRASHES = 8;
/** And with three tries more, of three each. */
const CRASH_LIMIT = FIRST_CRASHES + 9;
/** How many chats of one bank may be set aside within a day. */
const SET_ASIDE_LIMIT = 3;
const DAY_MS = 86_400_000;
/** How long after its last end a refused edit is learned by itself: once for each. */
const ALONE_DELAYS_MS = [0, DAY_MS, 3 * DAY_MS];
/** How often that was done. One damaged row must not stop everybody's repair. */
const aloneTriesOf = sql`coalesce(CASE WHEN json_valid(${memoryDeliveryJobs.retryState})
	THEN json_extract(${memoryDeliveryJobs.retryState}, '$.repair.alone') END, 0)`;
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

export type ReopenReason =
	| "outage"
	| "proven"
	| "try"
	| "freed"
	| "test"
	| "alone";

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
	/**
	 * Chats said after this, epoch ms, do not start yet: an older one goes first,
	 * or (0) the next try of a bank Hindsight does nothing for is not due.
	 */
	holdsAfter: number | null;
	blockers: BankBlocker[];
	/**
	 * Since when, epoch ms, Hindsight or its model has done nothing for this bank,
	 * as far as anybody can tell (`hindsightAwaySince`); null while it works.
	 */
	hindsightSince: number | null;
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

export function lanePausedIn(tx: Tx, userId: string) {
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
 * A set-aside's request id: `bank-repair:<source id>:<how many before it>`, the
 * number after a `p` when an administrator asked for it, which is final. It
 * carries the chat's id: the engine writes no checkpoint when it queues a job
 * and clears it when one fails, and `source_id` stays empty so that an older
 * release fails the row instead of delivering the chat. A new number each time,
 * so one that ended never stands in a later one's way.
 */
export function nextRepairRequestId(
	tx: Tx,
	userId: string,
	sourceId: string,
	byPerson: boolean,
) {
	const number = repairJobs(tx, userId, sourceId).length;
	return `${REPAIR_REQUEST}${sourceId}:${byPerson ? "p" : ""}${number}`;
}

export function repairedSourceId(job: Pick<Job, "requestId">): string | null {
	return job.requestId.startsWith(REPAIR_REQUEST)
		? job.requestId.slice(REPAIR_REQUEST.length, job.requestId.lastIndexOf(":"))
		: null;
}

const askedByPerson = (job: Pick<Job, "requestId">) =>
	job.requestId.startsWith("p", job.requestId.lastIndexOf(":") + 1);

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
 * The chats that may not be set aside: statements the person wrote themselves
 * (moved from the old memory).
 */
function mayNotBeSetAside(tx: Tx, sources: ChatSource[]): Set<string> {
	if (!sources.length) return new Set();
	return new Set(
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
				// One nobody can read holds its bank too, and is left to a person.
				sql`CASE WHEN json_valid(${memoryActions.intentJson}) THEN
					json_extract(${memoryActions.intentJson}, '$.rollbackPending') = 1
					OR (json_type(${memoryActions.intentJson}, '$.proposal') = 'array'
						AND json_extract(${memoryActions.intentJson}, '$.outcome') IS NULL)
					ELSE 1 END`,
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
			.filter(({ job }) => job.errorCode === REFUSED_BY_CHECK)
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
	nativeAcknowledged: memorySourceRevisions.nativeAcknowledged,
	nativeOperationId: memorySourceRevisions.nativeOperationId,
	assertedAt: memorySourceRevisions.assertedAt,
	explicitEditAt: memorySourceRevisions.explicitEditAt,
};
type ChatJob = Pick<Job, keyof typeof CHAT_JOB>;
type ChatSource = Pick<Source, keyof typeof CHAT_SOURCE>;

export interface FailedChat {
	job: ChatJob;
	source: ChatSource;
	tries: Readonly<RepairTries>;
	/** Whether its last run sent it (`sentSinceReopened`). */
	sentLast: boolean;
}

/** The bank's wanted chats whose delivery failed and is not on its way, oldest first. */
function failedChats(tx: Tx, bank: typeof memoryBanks.$inferSelect) {
	const rows = tx
		.select({
			job: CHAT_JOB,
			source: CHAT_SOURCE,
			// Read for a chat reopened after it was sent, and for no other: a
			// context can be long.
			resentFrom: sql<
				string | null
			>`CASE WHEN instr(${memoryDeliveryJobs.retryState}, '"sent":true') > 0
				AND json_valid(${memorySourceRevisions.context}) THEN
				json_extract(${memorySourceRevisions.context}, ${`$.${RETAIN_RESENT_FROM}`}) END`,
		})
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
	const live = rows.filter(({ job }) => LIVE.includes(job.status));
	const other = new Set(
		rows
			.filter(({ job }) => job.status !== "failed")
			.map(({ source }) => source.id),
	);
	const latest = new Map<string, FailedChat>();
	for (const { job, source, resentFrom } of rows) {
		if (other.has(source.id)) continue;
		const known = latest.get(source.id);
		if (!known || endedAt(known.job) <= endedAt(job))
			latest.set(source.id, {
				job,
				source,
				tries: deliveryRetryStateOf(job.retryState).repair,
				sentLast: sentSinceReopened(job, source, resentFrom),
			});
	}
	return {
		failed: [...latest.values()].sort(
			(a, b) =>
				saidAt(a.source) - saidAt(b.source) ||
				a.job.createdAt.getTime() - b.job.createdAt.getTime() ||
				a.source.id.localeCompare(b.source.id),
		),
		/** A chat not sent yet is in line: it will test the bank by itself. */
		queued: live.length > 0,
		/** One of the bank's chats has begun and not ended. */
		underWay: live.some(
			({ job }) => job.status === "running" || job.errorCode !== null,
		),
		/** When the oldest chat in line was said, epoch ms. */
		nextInLineAt: live.length
			? Math.min(...live.map(({ source }) => saidAt(source)))
			: null,
	};
}

/** What the rules read of a bank first, for a caller that asks several of them. */
export interface BankChatReading {
	failed: FailedChat[];
	queued: boolean;
	underWay?: boolean;
	nextInLineAt?: number | null;
	writers: ReturnType<typeof unpublishedChats>["chats"];
}

export function readBankChats(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
): BankChatReading {
	return {
		...failedChats(tx, bank),
		writers: unpublishedChats(tx, bank).chats,
	};
}

function endedAt(job: Pick<Job, "completedAt">) {
	return job.completedAt?.getTime() ?? 0;
}

/** Whether a chat is still due a try that sends it while Hindsight works. */
function provenTryLeft({ tries, sentLast }: FailedChat) {
	return tries.proven > 0 && !sentLast
		? (tries.idle ?? 0) < IDLE_TRIES
		: tries.proven < PROVEN_TRIES;
}

/**
 * What is left to do for a chat that failed outside itself (`failedOutside`):
 * `proven`, Hindsight works, so it is tried now; `later`, the same tomorrow;
 * `unproven`, nobody can tell yet; `given_up`, nothing more by itself.
 */
type Standing = "proven" | "later" | "unproven" | "given_up";

function standingOf(
	chat: FailedChat,
	workedSince: number,
	setAsides: SetAside[],
	now: number,
): Standing {
	const { job, source, tries } = chat;
	const at = endedAt(job);
	if (
		!source.nativeSubmitted &&
		setAsides.some(
			(aside) =>
				aside.byPerson && aside.sourceId === source.id && aside.at >= at,
		)
	)
		return "given_up";
	if (judgeAway(job.errorCode)) return "unproven";
	if (!provenTryLeft(chat)) return "given_up";
	if (workedSince <= at) return "unproven";
	return tries.proven > 0 && now < at + DAY_MS ? "later" : "proven";
}

/**
 * Its worker was lost with it, and nobody knows why: each further try may take
 * the app down again. So with no proof it gets three, a day between them.
 */
function restsAfterCrash({ job }: FailedChat, now: number) {
	if (job.errorCode !== WORKER_LOST) return false;
	const { lost } = deliveryRetryStateOf(job.retryState);
	return (
		lost >= CRASH_LIMIT || (lost > FIRST_CRASHES && now < endedAt(job) + DAY_MS)
	);
}

/**
 * Refused by the final check of the release before this one, which judged the
 * chat by a rule this one no longer has.
 */
function refusedElsewhere({ job, tries }: FailedChat) {
	return job.errorCode === REFUSED_BY_CHECK && !tries.judged;
}

/** Whether self-repair would send a chat its own check failed once more, rather than set it aside. */
function repairSendsAgain(
	chat: FailedChat,
	refused: ReadonlySet<string>,
	kept: ReadonlySet<string>,
) {
	const id = chat.source.id;
	return (
		!chat.tries.tried &&
		(kept.has(id) || !refused.has(id) || refusedElsewhere(chat))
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
			.filter((chat) =>
				failedOutside(chat.job.errorCode)
					? judgeAway(chat.job.errorCode) || provenTryLeft(chat)
					: repairSendsAgain(chat, refused, kept),
			)
			.map(({ source }) => source.id),
	);
}

interface SetAside {
	sourceId: string | null;
	byPerson: boolean;
	/** When it was done, epoch ms. */
	at: number;
}

/** The set-asides of this bank that took a chat out of Hindsight. */
export function setAsidesOf(tx: Tx, bankId: string): SetAside[] {
	return tx
		.select({
			requestId: memoryDeliveryJobs.requestId,
			completedAt: memoryDeliveryJobs.completedAt,
		})
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bankId),
				eq(memoryDeliveryJobs.kind, "bank_repair"),
				eq(memoryDeliveryJobs.status, "succeeded"),
				// One that found nothing to do any more settled nothing.
				eq(memoryDeliveryJobs.cleanupSettled, true),
			),
		)
		.all()
		.map((job) => ({
			sourceId: repairedSourceId(job),
			byPerson: askedByPerson(job),
			at: endedAt(job),
		}));
}

/**
 * The Edits and Removes of the bank that are at work, or ended with something
 * left to do. `cleanupPending` alone says neither: a removal a migration brought
 * along keeps it for good (`migration_remove`, which has no job), and so does a
 * Remove whose job was cancelled. What goes on has a job that is queued, running
 * or failed (`deletion-retry.ts` takes that one up).
 */
export function unfinishedActions(tx: Tx, bank: { id: string; epoch: number }) {
	const halfDone = halfDoneEdits(tx, bank).map(({ id }) => id);
	return tx
		.select({
			jobId: memoryDeliveryJobs.id,
			status: memoryDeliveryJobs.status,
			errorCode: memoryDeliveryJobs.errorCode,
			intentJson: memoryActions.intentJson,
		})
		.from(memoryActions)
		.leftJoin(
			memoryDeliveryJobs,
			eq(memoryDeliveryJobs.actionId, memoryActions.id),
		)
		.where(
			and(
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				inArray(memoryActions.kind, ["edit", "remove"]),
				or(
					inArray(memoryActions.id, halfDone),
					inArray(memoryDeliveryJobs.status, LIVE),
					and(
						eq(memoryActions.cleanupPending, true),
						eq(memoryDeliveryJobs.status, "failed"),
					),
				),
			),
		)
		.all();
}

/** Whether there is one, or one that holds the bank's publications without a job. */
export const changeUnfinished = (
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
) => unfinishedActions(tx, bank).length > 0 || publicationHeld(tx, bank);

/**
 * The chats that failed as an edit of what they said before, not in Hindsight
 * any more, that are still to be learned by themselves. Not one an administrator
 * set aside, nor one that only ever was sent by itself: that was its question.
 */
function toLearnAlone(tx: Tx, unsent: FailedChat[], setAsides: SetAside[]) {
	const own = unsent.filter(
		({ job, source, tries }) =>
			!failedOutside(job.errorCode) &&
			!WAITED_FOR_BANK.includes(job.errorCode ?? "") &&
			(tries.alone ?? 0) < ALONE_DELAYS_MS.length &&
			!setAsides.some(
				(aside) =>
					aside.byPerson &&
					aside.sourceId === source.id &&
					aside.at >= endedAt(job),
			),
	);
	const refused = refusedChats(tx, own);
	return own.filter(({ source: { id, predecessorSourceId }, tries }) => {
		const source =
			predecessorSourceId &&
			tx
				.select()
				.from(memorySourceRevisions)
				.where(eq(memorySourceRevisions.id, id))
				.get();
		return (
			!!source &&
			(refused.has(id) ||
				!!tries.alone ||
				parseJsonRecord(source.context)[RESEND_STANDS_ALONE] !== true) &&
			resendStandsAlone(tx, source) !== null
		);
	});
}

/** Whether no further try of a chat can end differently: refused for its content, or by itself as often as it is tried. */
export function refusedForGood(tx: Tx, job: Job, source: Source) {
	return (
		refusedChats(tx, [{ job, source }]).size > 0 ||
		(deliveryRetryStateOf(job.retryState).repair.alone ?? 0) >=
			ALONE_DELAYS_MS.length
	);
}

/** Whether a failed chat is out of Hindsight, and for something of its own. */
export function unsentByOwnCheck(job: Job, source: Source) {
	return (
		!source.nativeSubmitted &&
		!failedOutside(job.errorCode) &&
		!WAITED_FOR_BANK.includes(job.errorCode ?? "")
	);
}

/** The second half of it, of a code in SQL. */
export function ownCheckIn(code: typeof memoryDeliveryJobs.errorCode) {
	return and(
		sql`NOT (${failedOutsideIn(code)})`,
		notInArray(code, WAITED_FOR_BANK),
	);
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
export function publicationHeld(tx: Tx, bank: typeof memoryBanks.$inferSelect) {
	try {
		assertCurationPublication(tx, bank.id, bank.epoch);
		return false;
	} catch {
		return true;
	}
}

const NO_PLAN: BankRepairPlan = {
	step: { do: "nothing" },
	holdsAfter: null,
	blockers: [],
	hindsightSince: null,
	goesOn: [],
};
/** `holdsAfter` for every chat of the bank. */
const HOLDS_ALL = 0;

/** The latest end among these chats' deliveries, epoch ms. */
const lastEnd = (chats: FailedChat[]) =>
	Math.max(0, ...chats.map(({ job }) => endedAt(job)));

/** Three tries for one chat, then for the next: the oldest first, but not for ever. */
const turnOf = ({ tries }: FailedChat) =>
	Math.floor(tries.outages / 3) + tries.tried + tries.proven;
const firstInTurn = (chats: FailedChat[]): FailedChat | undefined =>
	[...chats].sort((a, b) => turnOf(a) - turnOf(b))[0];

/**
 * The next try of a bank whose chats fail while nothing says that Hindsight
 * works. Those sent and those not sent take turns: a sent one may be what is in
 * the way, and an unsent one tells, by being turned away or by being learned.
 */
function nextTry(
	bank: {
		/** Failed outside themselves with no proof since; oldest first, like the others. */
		sent: FailedChat[];
		unsent: FailedChat[];
		/** Turned away for the bank's sake, or due anyway. */
		waiting: FailedChat[];
		/** When the oldest chat in line was said, or null. */
		nextInLineAt: number | null;
		/** When a chat was last set aside. */
		setAsideAt: number;
		inTheWay: (chat: FailedChat) => boolean;
	},
	now: number,
): Pick<BankRepairPlan, "step" | "holdsAfter"> {
	const { sent, unsent, waiting, nextInLineAt } = bank;
	const unproven = [...sent, ...unsent];
	const others = [...waiting, ...unsent];
	const othersTurn =
		!sent.length ||
		((others.length > 0 || nextInLineAt !== null) &&
			lastEnd(others) < Math.max(lastEnd(sent), bank.setAsideAt));
	const times = Math.max(...unproven.map(({ tries }) => tries.outages));
	const delayMs = unproven.every(({ tries }) => tries.proven > 0)
		? testDelayMs
		: retryDelayMs;
	// After a sent chat's try, the next one says at once whether it is in the way.
	const dueAt =
		othersTurn && sent.some(({ tries }) => tries.tried > 0)
			? 0
			: lastEnd(unproven) + delayMs(times);
	const chat = othersTurn
		? (waiting[0] ?? firstInTurn(unsent))
		: firstInTurn(sent);
	const inLineFirst =
		othersTurn &&
		!waiting.length &&
		nextInLineAt !== null &&
		(!chat || turnOf(chat) > 0 || nextInLineAt < saidAt(chat.source));
	// Hindsight worked since each of them first failed: likely it is them, and a
	// new chat goes at once. Another outage would hold the next one back.
	const holdsMeanwhile = unproven.every(({ tries }) => tries.proven > 0)
		? null
		: HOLDS_ALL;
	if (now < dueAt) return { step: { do: "wait" }, holdsAfter: holdsMeanwhile };
	if (inLineFirst || !chat)
		return { step: { do: "wait" }, holdsAfter: nextInLineAt };
	const why = !othersTurn
		? bank.inTheWay(chat)
			? "try"
			: "outage"
		: !waiting.length
			? "outage"
			: failedOutside(chat.job.errorCode)
				? "proven"
				: "test";
	return {
		step: { do: "reopen", why, jobIds: [chat.job.id] },
		holdsAfter: HOLDS_ALL,
	};
}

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
	const chats = reading ?? readBankChats(tx, bank);
	const { failed, queued, writers } = chats;
	const setAsides = setAsidesOf(tx, bankId);
	const setAsideAt = Math.max(0, ...setAsides.map(({ at }) => at));
	const outside = failed.filter(({ job }) => failedOutside(job.errorCode));
	const workedSince = outside.length ? hindsightWorkedSince(tx) : 0;
	const standings = new Map(
		outside.map((chat) => [
			chat.source.id,
			standingOf(chat, workedSince, setAsides, now),
		]),
	);
	const standing = (chat: FailedChat) => standings.get(chat.source.id);
	const sent = failed.filter(({ source }) => source.nativeSubmitted);
	const unsent = failed.filter(({ source }) => !source.nativeSubmitted);
	const waiting = unsent.filter(
		(chat) =>
			WAITED_FOR_BANK.includes(chat.job.errorCode ?? "") ||
			standing(chat) === "proven",
	);
	const alone = toLearnAlone(tx, unsent, setAsides);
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
	// Hindsight answered, and named facts of this bank that nobody published.
	const turnedAwayAt = lastEnd(
		unsent.filter(({ job }) => job.errorCode === UNPUBLISHED_CHAT_FACTS),
	);
	const known = sent.some(({ source }) => source.nativeAcknowledged);
	/** Another chat was turned away since this one failed, and nothing explains it better. */
	const inTheWay = ({ job, source }: FailedChat) =>
		!judgeAway(job.errorCode) &&
		turnedAwayAt > setAsideAt &&
		turnedAwayAt >= endedAt(job) &&
		(source.nativeAcknowledged || !known);
	/** Sent chats with nothing left that self-repair does. */
	const over = new Set<string>();
	const plan = (
		step: RepairStep,
		automatic: boolean,
		options: {
			goesOn?: FailedChat[];
			repairJobId?: string;
			holdsAfter?: number | null;
		} = {},
	): BankRepairPlan => {
		// A chat whose own replacements hold the bank is listed there too, and
		// still gets its one try.
		const stuck = new Set(
			blockers
				.filter(({ why }) => PERSON_DECIDES.has(why))
				.map(({ jobId }) => jobId),
		);
		const goesOn = options.goesOn ?? (automatic ? [...sent, ...waiting] : []);
		const followed = outside.filter((chat) => standing(chat) !== "given_up");
		return {
			step: lanePausedIn(tx, userId) ? { do: "nothing" } : step,
			holdsAfter:
				options.holdsAfter !== undefined
					? options.holdsAfter
					: automatic && waiting.length
						? saidAt(waiting[0].source)
						: null,
			blockers,
			hindsightSince: outside.some((chat) => standing(chat) === "unproven")
				? hindsightAwaySince(tx, bankId)
				: null,
			goesOn: [
				...new Set([...goesOn, ...followed, ...alone].map(({ job }) => job.id)),
				...(options.repairJobId ? [options.repairJobId] : []),
			].filter((id) => !stuck.has(id) && !over.has(id)),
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

	const tryBlind: FailedChat[] = [];
	for (const chat of sent) {
		const { job, source, tries } = chat;
		const about = standing(chat);
		if (about && behindEdit.has(source.id)) {
			if (busy) return plan({ do: "wait" }, true);
			return plan({ do: editEnded ? "nothing" : "wait" }, !editEnded);
		}
		if (about) {
			const rests = restsAfterCrash(chat, now);
			const behindIt = about !== "unproven" || tries.tried > 0 || rests;
			const makesRoom =
				!kept.has(source.id) &&
				(job.errorCode === RETAIN_LEFT_FACTS ||
					(about !== "proven" && behindIt && inTheWay(chat)));
			if (!makesRoom && about !== "proven") {
				if (about === "given_up") over.add(job.id);
				if (about === "given_up" && kept.has(source.id))
					blockers.push(blocker(bankId, "cannot_set_aside", job));
				if (about === "unproven" && !rests) tryBlind.push(chat);
				continue;
			}
			if (busy) return plan({ do: "wait" }, true);
			if (!makesRoom)
				return plan({ do: "reopen", why: "proven", jobIds: [job.id] }, true);
		} else {
			if (kept.has(source.id) && tries.tried) {
				blockers.push(blocker(bankId, "cannot_set_aside", job));
				continue;
			}
			if (busy) return plan({ do: "wait" }, true);
			if (repairSendsAgain(chat, refused, kept))
				return behindEdit.has(source.id)
					? plan({ do: editEnded ? "nothing" : "wait" }, !editEnded)
					: plan({ do: "reopen", why: "try", jobIds: [job.id] }, true);
		}
		if (setAsidesToday(tx, setAsides, now) >= SET_ASIDE_LIMIT) {
			blockers.push(blocker(bankId, "set_aside_limit", job));
			if (about !== "unproven") return plan({ do: "nothing" }, false);
			// Another try is all there is until tomorrow, and it may be enough.
			tryBlind.push(chat);
			continue;
		}
		return setAsideStep(tx, chat, now, plan);
	}

	const blind = unsent.filter(
		(chat) => standing(chat) === "unproven" && !restsAfterCrash(chat, now),
	);
	if (tryBlind.length || (blind.length && !waiting.length)) {
		if (busy || chats.underWay)
			return plan({ do: "wait" }, true, { holdsAfter: HOLDS_ALL });
		const next = nextTry(
			{
				sent: tryBlind,
				unsent: blind,
				waiting,
				nextInLineAt: chats.nextInLineAt ?? null,
				setAsideAt,
				inTheWay,
			},
			now,
		);
		return plan(next.step, true, { holdsAfter: next.holdsAfter });
	}

	if (!waiting.length) {
		const due = alone.find(
			({ job, tries }) =>
				now >= endedAt(job) + ALONE_DELAYS_MS[tries.alone ?? 0],
		);
		if (!due) return plan({ do: "nothing" }, false);
		return plan(
			busy || changeUnfinished(tx, bank)
				? { do: "wait" }
				: { do: "reopen", why: "alone", jobIds: [due.job.id] },
			false,
		);
	}
	// An unfinished Edit or Remove refuses every chat for certain: nothing to
	// test, and nothing to do before it ends or a person retries it.
	if (publicationHeld(tx, bank))
		return plan({ do: blockers.length ? "nothing" : "wait" }, false, {
			goesOn: blockers.length ? [] : waiting,
		});
	const publishedAt = blockers.length ? lastPublishedChatAt(tx, bank) : 0;
	const free = blockers.length
		? waiting.filter(({ job }) => endedAt(job) < publishedAt)
		: waiting;
	if (free.length)
		return plan(
			{
				do: "reopen",
				why: "freed",
				jobIds: free.slice(0, FREED_AT_ONCE).map(({ job }) => job.id),
			},
			true,
		);
	const [{ job, tries }] = waiting;
	return plan(
		busy || queued || now < endedAt(job) + testDelayMs(tries.tests)
			? { do: "wait" }
			: { do: "reopen", why: "test", jobIds: [job.id] },
		false,
	);
}

/**
 * The bank's set-asides of the last day. Those of one chat count once when it was
 * tried by itself: its tries have an end of their own, and say nothing of the bank.
 */
function setAsidesToday(tx: Tx, setAsides: SetAside[], now: number) {
	const today = setAsides.filter(({ at }) => at >= now - DAY_MS);
	if (today.length < SET_ASIDE_LIMIT) return today.length;
	const alone = new Set(
		tx
			.select({ id: memoryDeliveryJobs.sourceId })
			.from(memoryDeliveryJobs)
			.where(
				and(
					eq(memoryDeliveryJobs.kind, "source"),
					inArray(
						memoryDeliveryJobs.sourceId,
						today.flatMap(({ sourceId }) => sourceId ?? []),
					),
					sql`${aloneTriesOf} > 0`,
				),
			)
			.all()
			.map(({ id }) => id),
	);
	const others = today.filter(({ sourceId }) => !alone.has(sourceId));
	return alone.size + others.length;
}

/** One chat's set-aside: queued now, or taken up again after a growing delay when the last one failed. */
function setAsideStep(
	tx: Tx,
	{ source }: FailedChat,
	now: number,
	plan: (
		step: RepairStep,
		automatic: boolean,
		options: { repairJobId?: string },
	) => BankRepairPlan,
): BankRepairPlan {
	const [last] = repairJobs(tx, source.userId, source.id);
	const step = { do: "set_aside", sourceId: source.id } as const;
	if (last?.status !== "failed") return plan(step, true, {});
	const { tried } = deliveryRetryStateOf(last.retryState).repair;
	const away = failedOutside(last.errorCode);
	const againAt = endedAt(last) + (away ? retryDelayMs : testDelayMs)(tried);
	// It is tried again for ever, but not for ever without a word.
	const tooLong = tried >= (away ? LONG_OUTAGE_REOPENS : LONG_TEST_REOPENS);
	return plan(now < againAt ? { do: "wait" } : step, true, {
		repairJobId: tooLong ? undefined : last.id,
	});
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
					inArray(memoryDeliveryJobs.errorCode, WAITED_FOR_BANK),
					failedOutsideIn(memoryDeliveryJobs.errorCode),
					// Failed as an edit, with a try by itself left (`toLearnAlone`).
					and(
						isNotNull(memorySourceRevisions.predecessorSourceId),
						sql`${aloneTriesOf} < ${ALONE_DELAYS_MS.length}`,
					),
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
 * chat can be refused for contradicting a newer one. Nor does it while
 * Hindsight does nothing for the bank and its next try is not due (`nextTry`).
 * It never holds a chat already begun, nor one whose repair is under way, and
 * once nothing automatic is left it holds nothing: a newer chat then tests the
 * bank by itself.
 */
export function chatOrderHolds(jobs: typeof memoryDeliveryJobs) {
	const held: Array<{ bankId: string; after: number }> = [];
	try {
		db.transaction((tx) => {
			for (const { userId, bankId } of banksToRepair(tx)) {
				const { holdsAfter } = planBankRepair(tx, userId, bankId);
				if (holdsAfter !== null) held.push({ bankId, after: holdsAfter });
			}
		});
	} catch (error) {
		// An order lost is worth less than every account's claims.
		console.error("[MEMORY] Chat order unknown", { error: errorClass(error) });
	}
	const waits = held.map(
		({ bankId, after }) => sql`AND NOT (
			${jobs.bankId} = ${bankId} AND ${jobs.errorCode} IS NULL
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

/**
 * The set-aside of this chat that failed last, to take up again; null for a new
 * one. An administrator's is always their own, or it would not be final.
 */
export function failedRepairJobId(
	tx: Tx,
	userId: string,
	sourceId: string,
	byPerson: boolean,
) {
	const [last] = repairJobs(tx, userId, sourceId);
	return last?.status === "failed" && (!byPerson || askedByPerson(last))
		? last.id
		: null;
}
