// Self-repair at work: the coordinator on the worker's tick, and the two writes
// every repair goes through. What to do, and why it ends, is in
// `bank-repair-rules.ts`; the deliberate actions are in `bank-repair.ts`.

import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryBanks,
	type memoryDeliveryJobs,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import { reopen } from "../jobs";
import type { JobKind, Tx } from "../jobs/types";
import {
	banksToRepair,
	failedRepairJobId,
	nextRepairRequestId,
	planBankRepair,
	type ReopenReason,
} from "./bank-repair-rules";
import type { OwnerVerdict } from "./bank-retry-rules";
import { errorClass } from "./delivery-errors";
import {
	freshDeliveryAttempts,
	parseDeliveryRetryState,
	type ReopenedChat,
	type RepairTries,
} from "./delivery-policy";
import { lookForForgotten } from "./forgotten-messages";
import { failedOutside, sentSinceReopened } from "./hindsight-evidence";
import { parseJsonRecord } from "./internal-json";
import {
	RETAIN_ENDED,
	RETAIN_RESENT_FROM,
	RETAIN_RESUBMITTED_FROM,
	retainEndRecorded,
} from "./revisions";

type Job = typeof memoryDeliveryJobs.$inferSelect;
type Source = typeof memorySourceRevisions.$inferSelect;

/**
 * The Memory kind and its enqueue, handed in by whoever asks: the kind's own
 * tick runs the coordinator, so this module cannot import the kind.
 */
export interface MemoryQueue {
	kind: JobKind<typeof memoryDeliveryJobs>;
	enqueue(
		prepare: (tx: Tx) => Array<{
			userId: string;
			bankId: string;
			epoch: number;
			kind: "bank_repair" | "source";
			sourceId?: string;
			requestId: string;
			priority?: number;
		}>,
	): Promise<unknown[]>;
}

/**
 * Ahead of the account's chats, which may be hundreds; each of its claims is one
 * look at Hindsight, so a person's own change waits seconds for it at most.
 */
const SET_ASIDE_PRIORITY = -1;

/** What a chat's tries are after self-repair reopened it. */
function triesAfter(
	before: Readonly<RepairTries>,
	why: ReopenReason,
	code: string | null,
	sent: boolean,
): RepairTries {
	// Only a try that sent the chat says anything about it: this one takes the
	// place of one that did not.
	const proven =
		before.proven && !sent
			? { idle: (before.idle ?? 0) + 1 }
			: { proven: before.proven + 1 };
	switch (why) {
		case "try":
			return { ...before, tried: before.tried + 1 };
		case "outage":
			// Its try is still to come: nobody can hold this one against it.
			return { ...before, tried: 0, outages: before.outages + 1 };
		case "proven":
			return { ...before, tried: 0, ...proven };
		case "test":
			return { ...before, tests: before.tests + 1 };
		case "alone":
			return { ...before, tried: 0, alone: (before.alone ?? 0) + 1 };
		case "freed":
			// Only a chat not sent is freed: one that had its try was set aside
			// since, and starts over.
			return {
				...before,
				tried: 0,
				tests: 0,
				...(failedOutside(code) && proven),
				judged: 0,
			};
	}
}

/**
 * A chat's row as it is written to be sent again: nothing on its way, nothing
 * acknowledged, under an operation id nobody used. Hindsight answers an id it
 * knows with that old operation, so a retry under the old one would learn
 * nothing. It says nothing about what Hindsight still holds: a document stays
 * until its DELETE, also one without a fact. The old id says that it was sent
 * once (`neverHeld`).
 */
export function neverSentAgain(
	source: Source,
	operationId: string,
	resentFrom: string | null,
) {
	const {
		[RETAIN_RESUBMITTED_FROM]: _resubmitted,
		[RETAIN_ENDED]: _ended,
		...envelope
	} = parseJsonRecord(source.context);
	return {
		nativeOperationId: operationId,
		nativeSubmitted: false,
		nativeAcknowledged: false,
		acknowledgedFactsJson: "[]",
		context: JSON.stringify({ ...envelope, [RETAIN_RESENT_FROM]: resentFrom }),
	};
}

/** Whether the end written down is the one with facts in Hindsight: only a DELETE goes past it. */
function leftFacts(source: Source) {
	const ended = parseJsonRecord(source.context)[RETAIN_ENDED];
	return (
		!!ended &&
		typeof ended === "object" &&
		"reason" in ended &&
		ended.reason === "facts_left_behind"
	);
}

/**
 * A chat whose retain Hindsight ended without a fact carries that end, and every
 * later attempt would only repeat it. Sent again, it is a new one. One whose
 * delivery never heard how its retain ended asks first, and may have it sent
 * once more: the resubmission it had belongs to the run before. Returns how the
 * chat stands now and whether the run before sent it; nothing for a job that is
 * no chat's.
 */
function freshChat(
	tx: Tx,
	job: Job,
): { reopened: ReopenedChat; sent: boolean } | undefined {
	const source =
		job.kind === "source" && job.sourceId
			? tx
					.select()
					.from(memorySourceRevisions)
					.where(eq(memorySourceRevisions.id, job.sourceId))
					.get()
			: undefined;
	if (!source) return;
	const {
		[RETAIN_RESUBMITTED_FROM]: resubmitted,
		[RETAIN_RESENT_FROM]: resentFrom,
		...context
	} = parseJsonRecord(source.context);
	const sent = sentSinceReopened(job, source, resentFrom);
	const change = retainEndRecorded(source)
		? // Its last run may have met an outage before it could say so again.
			!leftFacts(source) &&
			neverSentAgain(source, randomUUID(), source.nativeOperationId)
		: source.nativeSubmitted &&
			(resubmitted !== undefined ||
				resentFrom === source.nativeOperationId) && {
				context: JSON.stringify({
					...context,
					...(resentFrom !== source.nativeOperationId && {
						[RETAIN_RESENT_FROM]: resentFrom,
					}),
				}),
			};
	if (change)
		tx.update(memorySourceRevisions)
			.set(change)
			.where(eq(memorySourceRevisions.id, source.id))
			.run();
	const now = { ...source, ...change };
	return {
		reopened: {
			at: Date.now(),
			operationId: now.nativeOperationId,
			sent: now.nativeSubmitted,
		},
		sent,
	};
}

/** Reopens a settled Memory job with its whole attempt limit, if `allow` agrees in the write. */
export async function reopenFresh(
	queue: MemoryQueue,
	jobId: string,
	userId: string,
	from: Array<"failed" | "cancelled">,
	allow: (tx: Tx) => boolean,
	tries: (
		before: Readonly<RepairTries>,
		job: Job,
		/** Whether its last run sent the chat (`sentSinceReopened`). */
		sent: boolean,
	) => Readonly<RepairTries>,
): Promise<boolean> {
	let found: Job | undefined;
	let chat: ReturnType<typeof freshChat>;
	return !!(await reopen(queue.kind, jobId, {
		userId,
		from,
		allow: (tx, row) => {
			found = row;
			if (!allow(tx)) return false;
			chat = freshChat(tx, row);
			return true;
		},
		retryState: (state) =>
			found && {
				...freshDeliveryAttempts(
					state,
					found.attemptCount,
					tries(
						parseDeliveryRetryState(state).repair,
						found,
						chat?.sent ?? true,
					),
				),
				...(chat && { reopened: chat.reopened }),
			},
	}));
}

/**
 * Reopens a job that is no chat's (`OwnerVerdict` says whose), with its whole
 * attempt limit, if `verdictOf` agrees now and in the write. It carries the
 * account's settings as they are now, and so do the replacements it saved: made
 * under older ones, it would be refused again for that alone.
 */
export async function reopenOwner(
	queue: MemoryQueue,
	verdictOf: (tx: Tx) => OwnerVerdict,
	tries: (before: Readonly<RepairTries>) => Readonly<RepairTries>,
): Promise<OwnerVerdict> {
	const before = db.transaction(verdictOf);
	if (!before.applies) return before;
	let verdict: OwnerVerdict = { applies: false, why: "changed_meanwhile" };
	let attempts = 0;
	await reopen(queue.kind, before.jobId, {
		userId: before.ownerId,
		from: ["failed", "cancelled"],
		// An action's repair plan stands in its own row; what a job kept is its own.
		keepCheckpoint: true,
		allow: (tx, row) => {
			attempts = row.attemptCount;
			verdict = verdictOf(tx);
			if (!verdict.applies) return false;
			if (verdict.replacementIds.length)
				tx.update(memorySourceRevisions)
					.set({ controlRevision: verdict.controlRevision })
					.where(inArray(memorySourceRevisions.id, verdict.replacementIds))
					.run();
			return true;
		},
		patch: () =>
			verdict.applies ? { controlRevision: verdict.controlRevision } : {},
		retryState: (state) =>
			freshDeliveryAttempts(
				state,
				attempts,
				tries(parseDeliveryRetryState(state).repair),
			),
	});
	return verdict;
}

/**
 * Queues one chat's set-aside, or takes up the last one that failed, if `allow`
 * agrees in the write. One an administrator asked for is final.
 */
export async function setAside(
	queue: MemoryQueue,
	chat: {
		userId: string;
		bankId: string;
		sourceId: string;
		byPerson: boolean;
	},
	allow: (tx: Tx) => boolean,
): Promise<boolean> {
	const { userId, bankId, sourceId, byPerson } = chat;
	const lastFailed = (tx: Tx) =>
		failedRepairJobId(tx, userId, sourceId, byPerson);
	const failed = db.transaction(lastFailed);
	if (failed)
		return reopenFresh(
			queue,
			failed,
			userId,
			["failed"],
			(tx) => lastFailed(tx) === failed && allow(tx),
			(before) => ({ ...before, tried: before.tried + 1 }),
		);
	const queued = await queue.enqueue((tx) => {
		const bank = tx
			.select({ epoch: memoryBanks.epoch })
			.from(memoryBanks)
			.where(eq(memoryBanks.id, bankId))
			.get();
		if (!bank || lastFailed(tx) || !allow(tx)) return [];
		return [
			{
				userId,
				bankId,
				epoch: bank.epoch,
				kind: "bank_repair",
				requestId: nextRepairRequestId(tx, userId, sourceId, byPerson),
				priority: SET_ASIDE_PRIORITY,
			},
		];
	});
	return queued.length > 0;
}

/**
 * One bank's step. A batch of chats is planned and reopened in one transaction,
 * so nothing can change in between and one plan does for all of them: `reopen`
 * does its whole work before it returns its promise. A set-aside is queued by a
 * write of its own, which plans once more.
 */
async function takeStep(
	queue: MemoryQueue,
	userId: string,
	bankId: string,
): Promise<string | null> {
	const { step, reopened } = db.transaction((tx) => {
		const { step } = planBankRepair(tx, userId, bankId);
		return {
			step,
			reopened:
				step.do === "reopen"
					? step.jobIds.map((jobId) =>
							reopenFresh(
								queue,
								jobId,
								userId,
								["failed"],
								() => true,
								(before, job, sent) =>
									triesAfter(before, step.why, job.errorCode, sent),
							),
						)
					: [],
		};
	});
	if (step.do === "reopen")
		return (await Promise.all(reopened)).some(Boolean) ? step.why : null;
	if (step.do !== "set_aside") return null;
	const { sourceId } = step;
	const queued = await setAside(
		queue,
		{ userId, bankId, sourceId, byPerson: false },
		(tx) => {
			const now = planBankRepair(tx, userId, bankId).step;
			return now.do === "set_aside" && now.sourceId === sourceId;
		},
	);
	return queued ? step.do : null;
}

/**
 * The coordinator, on every tick of the worker: one step for each bank that
 * needs one. Database reads and engine calls only, so it cannot hang; it does
 * nothing at all while nothing failed. One bank's error holds up no other's, and
 * requests get their turn between two banks.
 */
export async function coordinateBankRepairs(queue: MemoryQueue): Promise<void> {
	for (const { userId, bankId } of db.transaction(banksToRepair)) {
		try {
			const step = await takeStep(queue, userId, bankId);
			if (step) console.info("[MEMORY] Self-repair", { bankId, step });
		} catch (error) {
			console.error("[MEMORY] Self-repair failed", {
				bankId,
				error: errorClass(error),
			});
		}
		await new Promise((resolve) => setImmediate(resolve));
	}
	await relearnForgotten(queue);
}

/** The net: messages nobody owes any more (`forgotten-messages.ts`). */
async function relearnForgotten(queue: MemoryQueue) {
	try {
		for (const step of db.transaction((tx) => lookForForgotten(tx, Date.now())))
			if ("failedJobId" in step)
				await reopenFresh(
					queue,
					step.failedJobId,
					step.userId,
					["failed"],
					() => true,
					(before) =>
						step.ownFailure
							? { ...before, tried: before.tried + 1 }
							: { ...before, outages: before.outages + 1 },
				);
			else
				await queue.enqueue((tx) => {
					const epoch = tx
						.select({ epoch: memoryBanks.epoch })
						.from(memoryBanks)
						.where(eq(memoryBanks.id, step.bankId))
						.get()?.epoch;
					return epoch === undefined
						? []
						: [
								{
									userId: step.userId,
									bankId: step.bankId,
									epoch,
									kind: "bank_repair",
									requestId: step.requestId,
									priority: SET_ASIDE_PRIORITY,
								},
							];
				});
	} catch (error) {
		console.error("[MEMORY] Looking for forgotten messages failed", {
			error: errorClass(error),
		});
	}
}
