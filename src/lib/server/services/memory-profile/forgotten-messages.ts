// The net under self-repair: messages nobody owes. Reads only, but for the one
// write that records them once more; `bank-repair-steps.ts` queues the job and
// `bank-repair-worker.ts` runs it.
//
// A change holds the messages learned beside what it changes, and learns them
// again. Each way that could stop with nobody left to do so was mended where it
// arose. This catches the ones nobody has found: a message that is still said,
// is not on the page, and that no job, action, way out or repair will take up.
// A held message it catches is a fault somewhere else, so it says so in the log.
//
// It must never overtake something at work, so a message is somebody's
// - while something unfinished names it (`owedBy`): the job that holds it, an
//   Edit, a Remove, a deletion or a way out with it or a fact of it in its plan,
//   or a try of its own still to come;
// - and, for a day, while ANYTHING of its bank is unfinished (`quiet`), since a
//   deletion writes down what it holds only when it first runs. Not for longer:
//   Hindsight may refuse a deletion for ever, and that is not the message's.
// With all quiet it must have been so for an hour. Nothing is done at all while
// Memory is off, the lane is paused or Hindsight is away. Other chats on their
// way are no reason to wait: a bank runs one job at a time, and this one's goes
// before a new chat. So an account that never rests gets its turn too.
//
// It leaves alone what somebody decided: a message deleted, changed, moved or
// made incognito since; a chat never learned before Memory was switched off; one
// an administrator set aside or cleared; one refused for its content, or as
// often by itself as self-repair tries; and one that was sent and failed, which
// Administration lists already.
//
// What is left is taken out of Hindsight, in case anything of it is there, and
// recorded once more (`recordAnew`), as after a way out: learned whole by the
// ordinary delivery, without what the person took away or corrected. Three times
// at most; after that Administration asks for a look (`message_left_out`).

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, like, or, sql } from "drizzle-orm";
import {
	memoryAccounts,
	memoryActions,
	memoryBanks,
	memoryDeliveryJobs,
	memorySourceRevisions,
	messages,
	users,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import {
	lanePausedIn,
	learningBank,
	ownCheckIn,
	planBankRepair,
	publicationHeld,
	refusedForGood,
	setAsidesOf,
	unfinishedActions,
	unsentByOwnCheck,
} from "./bank-repair-rules";
import { errorClass } from "./delivery-errors";
import { deliveryRetryStateOf } from "./delivery-policy";
import { HELD_BY } from "./dependency-plan";
import { failedOutside } from "./hindsight-evidence";
import { isJsonRecord, parseJsonArray, parseJsonRecord } from "./internal-json";
import { recordAnew } from "./learn-again";
import {
	assertMemoryActionOriginCurrent,
	assertMemorySourceCurrent,
	DELETION_WAY_OUT,
} from "./revisions";

type Source = typeof memorySourceRevisions.$inferSelect;
type Bank = typeof memoryBanks.$inferSelect;
type Delivery = typeof memoryDeliveryJobs.$inferSelect;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** How often a bank is looked at, and how long all must have been quiet around a message. */
const LOOK_MS = HOUR_MS;
/** And how long it waits for what is unfinished and does not name it. */
const UNFINISHED_MS = DAY_MS;
/** And how soon again, where something was at work. */
const AT_WORK_LOOK_MS = 5 * 60_000;
/** How long after it was last recorded a message is learned again: once for each. */
const DELAYS_MS = [0, DAY_MS, 3 * DAY_MS];
/** How many of one bank at a time. */
const AT_ONCE = 25;

const LIVE = ["queued", "running"];
/** An Edit or Remove nobody can go on with (`DAMAGED` in `deletion-retry.ts`). */
const UNREADABLE = ["memory_action_corrupt", "memory_action_missing"];

/** In a revision's context: how often this recorded the message once more, and when last. */
const FORGOTTEN = "forgotten";
interface Tries {
	count: number;
	/** Epoch ms. */
	at: number;
}
function triesOf(source: Source): Tries {
	const saved = parseJsonRecord(
		JSON.stringify(parseJsonRecord(source.context)[FORGOTTEN] ?? {}),
	);
	return { count: Number(saved.count) || 0, at: Number(saved.at) || 0 };
}

const JOB_REQUEST = "bank-relearn:";
const ownJobs = like(memoryDeliveryJobs.requestId, `${JOB_REQUEST}%`);

/** Whether this `bank_repair` job is the net's, and not a set-aside. */
export const learnsForgotten = (job: { requestId: string }) =>
	job.requestId.startsWith(JOB_REQUEST);

export interface ForgottenMessage {
	/** Its revision that says what the message says now. */
	living: Source;
	lineage: Source[];
	tries: Tries;
	/** Whether nothing at all is unfinished in its bank. */
	quiet: boolean;
}

/**
 * The messages that may be forgotten, of everybody or of one bank, in one read:
 * held for a repair, or out of Hindsight with a delivery that failed for
 * something of its own. Joined from the jobs' side, which have no index by source.
 */
function candidates(tx: Tx, bankId?: string) {
	const jobs = memoryDeliveryJobs;
	const failed = tx
		.select({ id: jobs.sourceId })
		.from(jobs)
		.where(
			and(
				eq(jobs.kind, "source"),
				eq(jobs.status, "failed"),
				isNotNull(jobs.sourceId),
				ownCheckIn(jobs.errorCode),
			),
		);
	return tx
		.select({
			userId: memoryBanks.userId,
			bankId: memoryBanks.id,
			sourceId: memorySourceRevisions.id,
		})
		.from(memoryAccounts)
		.innerJoin(users, eq(users.id, memoryAccounts.userId))
		.innerJoin(
			memoryBanks,
			and(
				eq(memoryBanks.userId, memoryAccounts.userId),
				eq(memoryBanks.epoch, memoryAccounts.epoch),
				eq(memoryBanks.status, "ready"),
			),
		)
		.innerJoin(
			memorySourceRevisions,
			and(
				eq(memorySourceRevisions.bankId, memoryBanks.id),
				eq(memorySourceRevisions.epoch, memoryBanks.epoch),
			),
		)
		.where(
			and(
				bankId === undefined ? undefined : eq(memoryBanks.id, bankId),
				eq(memoryAccounts.authority, "hindsight"),
				eq(memoryAccounts.lifecycleState, "active"),
				eq(users.memoryEnabled, true),
				inArray(memorySourceRevisions.state, [
					"repair_held",
					"pending",
					"staged",
				]),
				isNotNull(memorySourceRevisions.messageId),
				or(
					eq(memorySourceRevisions.state, "repair_held"),
					and(
						eq(memorySourceRevisions.nativeSubmitted, false),
						inArray(memorySourceRevisions.id, failed),
					),
				),
			),
		)
		.all();
}

/** What of this bank is unfinished, by the ids it names. */
interface Unfinished {
	/** False: also a change that nobody goes on with, which owes nothing any more. */
	ends: boolean;
	jobIds: Set<string>;
	sourceIds: Set<string>;
	/** Plans and debts, as they are stored: they name chats and facts by id. */
	texts: string[];
}

/** The deletions, changes and ways out of this bank that are not done. */
function readUnfinished(tx: Tx, bank: Bank): Unfinished {
	const cleanups = tx
		.select({
			jobId: memoryDeliveryJobs.id,
			sourceId: memorySourceRevisions.id,
		})
		.from(memoryDeliveryJobs)
		.innerJoin(
			memorySourceRevisions,
			eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
		)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bank.id),
				eq(memoryDeliveryJobs.kind, "source_cleanup"),
				eq(memoryDeliveryJobs.status, "failed"),
				eq(memorySourceRevisions.state, "revoked"),
			),
		)
		.all();
	const actions = unfinishedActions(tx, bank);
	const goOn = actions.filter(
		({ status, errorCode }) =>
			status !== null &&
			[...LIVE, "failed"].includes(status) &&
			!UNREADABLE.includes(errorCode ?? ""),
	);
	return {
		ends: goOn.length === actions.length,
		jobIds: new Set([
			...cleanups.map(({ jobId }) => jobId),
			...goOn.flatMap(({ jobId }) => jobId ?? []),
		]),
		sourceIds: new Set(cleanups.map(({ sourceId }) => sourceId)),
		texts: [
			...goOn.map(({ intentJson }) => intentJson ?? ""),
			...waysOut(tx, bank),
		],
	};
}

/** The ways out with messages to learn again, on an action's row or a deleted message's. */
function waysOut(tx: Tx, bank: Bank): string[] {
	return [
		...tx
			.select({ text: memoryActions.intentJson })
			.from(memoryActions)
			.where(
				and(
					eq(memoryActions.userId, bank.userId),
					eq(memoryActions.bankId, bank.id),
					eq(memoryActions.epoch, bank.epoch),
					inArray(memoryActions.kind, ["edit", "remove"]),
					sql`instr(coalesce(${memoryActions.intentJson}, ''), '"wayOut":{') > 0`,
				),
			)
			.all(),
		...tx
			.select({ text: memorySourceRevisions.context })
			.from(memorySourceRevisions)
			.where(
				and(
					eq(memorySourceRevisions.bankId, bank.id),
					eq(memorySourceRevisions.state, "revoked"),
					eq(memorySourceRevisions.epoch, bank.epoch),
					sql`instr(${memorySourceRevisions.context}, ${`"${DELETION_WAY_OUT}":{`}) > 0`,
				),
			)
			.all(),
	].map(({ text }) => text ?? "");
}

/** The jobs of this bank that are queued or running, but the one that asks. */
function liveJobs(tx: Tx, bank: Bank, ownJobId?: string) {
	return tx
		.select({
			id: memoryDeliveryJobs.id,
			kind: memoryDeliveryJobs.kind,
			sent: memorySourceRevisions.nativeSubmitted,
		})
		.from(memoryDeliveryJobs)
		.leftJoin(
			memorySourceRevisions,
			eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
		)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bank.id),
				inArray(memoryDeliveryJobs.status, LIVE),
			),
		)
		.all()
		.filter(({ id }) => id !== ownJobId);
}

/** Whether something unfinished, or a job on its way, names this message. */
function owedBy(
	lineage: Source[],
	{ jobIds, sourceIds, texts }: Unfinished,
	deliveries: ReadonlyMap<string | null, Delivery[]>,
): boolean {
	const ids = lineage.flatMap(({ id, acknowledgedFactsJson }) => [
		id,
		...parseJsonArray(acknowledgedFactsJson).flatMap((fact) =>
			isJsonRecord(fact) && typeof fact.id === "string" ? fact.id : [],
		),
	]);
	return (
		lineage.some(
			({ id, state, context }) =>
				sourceIds.has(id) ||
				deliveries.get(id)?.some((job) => jobIds.has(job.id)) ||
				(state === "repair_held" &&
					jobIds.has(String(parseJsonRecord(context)[HELD_BY]))),
		) ||
		texts.some((text) => ids.some((id) => text.includes(JSON.stringify(id))))
	);
}

/**
 * Every revision of these messages, by message, as `lineageOf` has them for one.
 * In one read for all: neither this nor the next has an index to go by.
 */
function lineagesOf(tx: Tx, bank: Bank, sourceIds: string[]): Source[][] {
	const wanted = new Set(sourceIds);
	const inQuestion = tx
		.select({ id: memorySourceRevisions.lineageId })
		.from(memorySourceRevisions)
		.where(
			inArray(
				memorySourceRevisions.id,
				sql`(SELECT value FROM json_each(${JSON.stringify(sourceIds)}))`,
			),
		);
	const byMessage = new Map<string, Source[]>();
	for (const source of tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, bank.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				inArray(memorySourceRevisions.lineageId, inQuestion),
			),
		)
		.orderBy(sql`rowid`)
		.all()) {
		const key = JSON.stringify([source.conversationId, source.lineageId]);
		byMessage.set(key, [...(byMessage.get(key) ?? []), source]);
	}
	return [...byMessage.values()].filter((lineage) =>
		lineage.some(({ id }) => wanted.has(id)),
	);
}

/** The deliveries of each of these, the latest last. */
function deliveriesOf(tx: Tx, bank: Bank, sources: Source[]) {
	const bySource = new Map<string | null, Delivery[]>();
	const ids = JSON.stringify(sources.map(({ id }) => id));
	for (const job of tx
		.select()
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.userId, bank.userId),
				eq(memoryDeliveryJobs.kind, "source"),
				inArray(
					memoryDeliveryJobs.sourceId,
					sql`(SELECT value FROM json_each(${ids}))`,
				),
			),
		)
		.orderBy(sql`rowid`)
		.all())
		bySource.set(job.sourceId, [...(bySource.get(job.sourceId) ?? []), job]);
	return bySource;
}

/** What a look at a bank finds. */
interface Look {
	messages: ForgottenMessage[];
	/** Something but a new chat is on its way, so nothing is done now. */
	atWork: boolean;
}

/**
 * The messages of this bank that nobody owes, or null while nothing may be
 * learned there or Hindsight is away. `ownJobId` is the net's own job, which asks.
 */
export function forgottenMessages(
	tx: Tx,
	userId: string,
	bankId: string,
	ownJobId?: string,
): Look | null {
	const found = candidates(tx, bankId);
	if (!found.length) return { messages: [], atWork: false };
	const learning = learningBank(tx, userId, bankId);
	if (!learning || lanePausedIn(tx, userId)) return null;
	const { bank, account } = learning;
	const plan = planBankRepair(tx, userId, bank.id);
	if (plan.hindsightSince !== null) return null;
	const live = liveJobs(tx, bank, ownJobId);
	const atWork = live.some(({ kind, sent }) => kind !== "source" || sent);
	const unfinished = readUnfinished(tx, bank);
	const quiet =
		!atWork &&
		unfinished.ends &&
		!unfinished.jobIds.size &&
		!unfinished.texts.length &&
		!publicationHeld(tx, bank) &&
		plan.step.do === "nothing" &&
		!plan.blockers.length &&
		!plan.goesOn.length;
	for (const id of [...plan.goesOn, ...live.map((job) => job.id)])
		unfinished.jobIds.add(id);
	const byPerson = new Set(
		setAsidesOf(tx, bank.id).flatMap((aside) =>
			aside.byPerson ? (aside.sourceId ?? []) : [],
		),
	);
	const messages: ForgottenMessage[] = [];
	const lineages = lineagesOf(
		tx,
		bank,
		found.map(({ sourceId }) => sourceId),
	);
	const deliveries = deliveriesOf(tx, bank, lineages.flat());
	for (const lineage of lineages) {
		const living = notOnPage(tx, lineage);
		if (
			living &&
			!owedBy(lineage, unfinished, deliveries) &&
			stillWanted(tx, living, bank) &&
			(living.acceptedGeneration !== null ||
				(living.controlRevision === account.controlRevision &&
					!byPerson.has(living.id) &&
					deliveryIsOver(tx, living, deliveries.get(living.id)?.at(-1))))
		)
			messages.push({ living, lineage, tries: triesOf(living), quiet });
	}
	return { messages, atWork };
}

/**
 * The revision that says what a message says now, if the page lacks it or part of
 * it: it is not accepted, or an earlier one is held that has facts of its own.
 */
function notOnPage(tx: Tx, lineage: Source[]): Source | undefined {
	const standing = lineage.filter(
		(source) =>
			source.state !== "revoked" &&
			(source.acceptedGeneration !== null ||
				!source.eventId.startsWith("dependency:")),
	);
	const said = standing.filter(
		({ messageId }) =>
			messageId &&
			tx
				.select({ id: messages.id })
				.from(messages)
				.where(eq(messages.id, messageId))
				.get(),
	);
	const living = said.find(
		({ id }) => !said.some((later) => later.predecessorSourceId === id),
	);
	return living &&
		(living.state !== "accepted" ||
			standing.some(
				({ state, acknowledgedFactsJson }) =>
					state === "repair_held" && acknowledgedFactsJson !== "[]",
			))
		? living
		: undefined;
}

/** Whether a chat of this bank that Memory may read still says it in these words. */
function stillWanted(tx: Tx, living: Source, bank: Bank) {
	try {
		assertMemorySourceCurrent(tx, living.id, living.userId, bank.id);
		assertMemoryActionOriginCurrent(tx, bank, living.conversationId);
		return true;
	} catch {
		return false;
	}
}

/**
 * Of a message that was never learned: whether its own delivery ended with
 * nothing decided about it and nothing left to do. One held for another repair
 * is out of every other rule's sight, whether it was sent or not.
 */
function deliveryIsOver(
	tx: Tx,
	living: Source,
	last: Delivery | undefined,
): boolean {
	const held = living.state === "repair_held";
	// Recorded a moment ago, by a repair or a migration that has still to queue it.
	if (!last) return held;
	if (last.status === "cancelled" || refusedForGood(tx, last, living))
		return false;
	return held || (last.status === "failed" && unsentByOwnCheck(last, living));
}

/**
 * Since when a message was seen to be nobody's, and since when with nothing at
 * all unfinished around it; epoch ms.
 */
interface Seen {
	since: number;
	quietSince: number | null;
}
/** What was seen of each bank: in the worker's memory, so a restart begins anew. */
const looks = new Map<string, { at: number; seen: Map<string, Seen> }>();

/** When everybody's messages are listed again, epoch ms. */
let nextListingAt = 0;

/**
 * The net's own jobs that failed: Hindsight was away, or something came between.
 * `gaveUp`: as often for something of their own as a message is tried. Then each
 * is tried once a day, and Administration asks for a look.
 */
const failedJobs = (tx: Tx) =>
	tx
		.select({
			id: memoryDeliveryJobs.id,
			userId: memoryDeliveryJobs.userId,
			bankId: memoryDeliveryJobs.bankId,
			errorCode: memoryDeliveryJobs.errorCode,
			completedAt: memoryDeliveryJobs.completedAt,
			retryState: memoryDeliveryJobs.retryState,
		})
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.status, "failed"),
				eq(memoryDeliveryJobs.kind, "bank_repair"),
				ownJobs,
			),
		)
		.all()
		.map(({ retryState, completedAt, ...job }) => ({
			...job,
			endedAt: completedAt?.getTime() ?? 0,
			gaveUp:
				deliveryRetryStateOf(retryState).repair.tried +
					(failedOutside(job.errorCode) ? 0 : 1) >=
				DELAYS_MS.length,
		}));

const isDue = ({ tries: { count, at } }: ForgottenMessage, now: number) =>
	count < DELAYS_MS.length && now >= at + DELAYS_MS[count];

/** One bank's look. A row nobody can read ends it for that bank, not for the others. */
function lookAt(tx: Tx, userId: string, bankId: string): Look | null {
	try {
		return forgottenMessages(tx, userId, bankId);
	} catch (error) {
		console.error("[MEMORY] Looking for forgotten messages failed", {
			bankId,
			error: errorClass(error),
		});
		return null;
	}
}

/** Those that were nobody's for long enough, and whose next try is due. */
export function forgottenLongEnough(
	tx: Tx,
	userId: string,
	bankId: string,
	ownJobId?: string,
	now: number = Date.now(),
): ForgottenMessage[] {
	const seen = looks.get(bankId)?.seen;
	if (!seen?.size) return [];
	const look = forgottenMessages(tx, userId, bankId, ownJobId);
	if (!look || look.atWork) return [];
	return look.messages
		.filter((message) => {
			const { since = now, quietSince = null } =
				seen.get(message.living.id) ?? {};
			const quietEnough =
				message.quiet && quietSince !== null && quietSince <= now - LOOK_MS;
			return (
				isDue(message, now) && (quietEnough || since <= now - UNFINISHED_MS)
			);
		})
		.slice(0, AT_ONCE);
}

/** What the coordinator does for one bank: queue a job, or take up the one that failed. */
export type RelearnStep = { userId: string; bankId: string } & (
	| { failedJobId: string; ownFailure: boolean }
	| { requestId: string }
);

/**
 * Looks at the banks whose hour is over, on the worker's tick, and answers with
 * those that need the job.
 */
export function lookForForgotten(tx: Tx, now: number): RelearnStep[] {
	if (now < nextListingAt) return [];
	nextListingAt = now + AT_WORK_LOOK_MS;
	const failed = failedJobs(tx);
	const banks = new Map(
		[...failed, ...candidates(tx)].map(({ bankId, userId }) => [
			bankId,
			userId,
		]),
	);
	for (const bankId of looks.keys())
		if (!banks.has(bankId)) looks.delete(bankId);
	return [...banks].flatMap(([bankId, userId]): RelearnStep[] => {
		const last = looks.get(bankId);
		if (last && now < last.at + LOOK_MS) return [];
		const look = lookAt(tx, userId, bankId);
		const found = look?.messages ?? [];
		looks.set(bankId, {
			at: look && !look.atWork ? now : now - LOOK_MS + AT_WORK_LOOK_MS,
			seen: new Map(
				found.map(({ living, quiet }) => {
					const before = last?.seen.get(living.id);
					return [
						living.id,
						{
							since: before?.since ?? now,
							quietSince: quiet ? (before?.quietSince ?? now) : null,
						},
					];
				}),
			),
		});
		const isNew = found.filter(({ living }) => !last?.seen.has(living.id));
		if (isNew.length)
			console.warn("[MEMORY] Messages nobody owes", {
				bankId,
				count: isNew.length,
				// Held is a fault of ours. The others failed for something of their own.
				held: isNew.filter(({ lineage }) =>
					lineage.some(({ state }) => state === "repair_held"),
				).length,
				sourceIds: isNew.slice(0, AT_ONCE).map(({ living }) => living.id),
				tries: Math.max(...isNew.map(({ tries }) => tries.count)),
			});
		const own = failed.find((job) => job.bankId === bankId);
		// Also with nothing left to do: then it ends, and is no failure any more.
		if (own)
			return own.gaveUp && now < own.endedAt + DAY_MS
				? []
				: [
						{
							userId,
							bankId,
							failedJobId: own.id,
							ownFailure: !failedOutside(own.errorCode),
						},
					];
		if (!forgottenLongEnough(tx, userId, bankId, undefined, now).length)
			return [];
		return [
			{ userId, bankId, requestId: `${JOB_REQUEST}${bankId}:${randomUUID()}` },
		];
	});
}

/** Records these once more; the worker's next tick queues their deliveries. */
export function recordForgotten(tx: Tx, found: ForgottenMessage[]) {
	recordAnew(
		tx,
		// Its own delivery is over, so it is not one that waits for it.
		found.map(({ living, lineage }) => [
			{ ...living, state: "repair_held" as const },
			...lineage.filter(({ id }) => id !== living.id),
		]),
	);
	const tries = new Map(found.map(({ living, tries }) => [living.id, tries]));
	const recorded = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				inArray(memorySourceRevisions.predecessorSourceId, [...tries.keys()]),
				eq(memorySourceRevisions.state, "pending"),
			),
		)
		.all();
	for (const { id, context, predecessorSourceId } of recorded)
		tx.update(memorySourceRevisions)
			.set({
				context: JSON.stringify({
					...parseJsonRecord(context),
					[FORGOTTEN]: {
						count: (tries.get(predecessorSourceId ?? "")?.count ?? 0) + 1,
						at: Date.now(),
					} satisfies Tries,
				}),
			})
			.where(eq(memorySourceRevisions.id, id))
			.run();
	return recorded;
}

/** For Administration: the people with a message nobody owes. */
export function readForgotten(tx: Tx, userId: string | null) {
	const trying = new Set<string>();
	const leftOut = new Set<string>();
	const banks = new Map(
		candidates(tx).flatMap(({ bankId, userId: owner }) =>
			userId !== null && userId !== owner ? [] : [[bankId, owner]],
		),
	);
	const failed = failedJobs(tx);
	const stuck = new Set(
		failed.flatMap(({ bankId, gaveUp }) => (gaveUp ? bankId : [])),
	);
	for (const [bankId, owner] of banks)
		for (const { tries, quiet } of lookAt(tx, owner, bankId)?.messages ?? [])
			if (tries.count >= DELAYS_MS.length || stuck.has(bankId))
				leftOut.add(owner);
			// What is unfinished has a state of its own there.
			else if (quiet) trying.add(owner);
	return {
		trying,
		leftOut,
		/** Failed, and taken up again by itself. */
		jobIds: failed.flatMap(({ id, gaveUp }) => (gaveUp ? [] : id)),
	};
}
