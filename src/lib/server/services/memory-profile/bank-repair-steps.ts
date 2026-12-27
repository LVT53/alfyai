// Self-repair at work: the coordinator on the worker's tick, and the two writes
// every repair goes through. What to do, and why it ends, is in
// `bank-repair-rules.ts`; the deliberate actions are in `bank-repair.ts`.

import { eq } from "drizzle-orm";
import { db } from "$lib/server/db";
import { memoryBanks, type memoryDeliveryJobs } from "$lib/server/db/schema";
import { reopen } from "../jobs";
import type { JobKind, Tx } from "../jobs/types";
import {
	banksToRepair,
	failedRepairJobId,
	nextRepairRequestId,
	planBankRepair,
	type ReopenReason,
	type RepairStep,
} from "./bank-repair-rules";
import { errorClass } from "./delivery-errors";
import {
	freshDeliveryAttempts,
	MEMORY_OUTAGES,
	parseDeliveryRetryState,
	type RepairTries,
} from "./delivery-policy";

type Job = typeof memoryDeliveryJobs.$inferSelect;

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
			kind: "bank_repair";
			requestId: string;
			priority: number;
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
): RepairTries {
	switch (why) {
		case "try":
			return { ...before, tried: before.tried + 1 };
		case "outage":
			return { ...before, outages: before.outages + 1 };
		case "timeout":
			return { ...before, timeouts: before.timeouts + 1 };
		case "test":
			return { ...before, tests: before.tests + 1 };
		case "freed":
			// Only a chat not sent is freed: one that had its try was set aside
			// since, and starts over.
			return {
				tried: 0,
				tests: 0,
				outages: before.outages + (MEMORY_OUTAGES.has(code ?? "") ? 1 : 0),
				timeouts:
					before.timeouts + (code === "native_operation_timeout" ? 1 : 0),
				judged: 0,
			};
	}
}

/** Reopens a settled Memory job with its whole attempt limit, if `allow` agrees in the write. */
export async function reopenFresh(
	queue: MemoryQueue,
	jobId: string,
	userId: string,
	from: Array<"failed" | "cancelled">,
	allow: (tx: Tx) => boolean,
	tries: (before: Readonly<RepairTries>, job: Job) => Readonly<RepairTries>,
): Promise<boolean> {
	let found: Job | undefined;
	return !!(await reopen(queue.kind, jobId, {
		userId,
		from,
		allow: (tx, row) => {
			found = row;
			return allow(tx);
		},
		retryState: (state) =>
			found &&
			freshDeliveryAttempts(
				state,
				found.attemptCount,
				tries(parseDeliveryRetryState(state).repair, found),
			),
	}));
}

/** Queues one chat's set-aside, or takes up the last one that failed, if `allow` agrees in the write. */
export async function setAside(
	queue: MemoryQueue,
	chat: { userId: string; bankId: string; sourceId: string },
	allow: (tx: Tx) => boolean,
): Promise<boolean> {
	const { userId, bankId, sourceId } = chat;
	const failed = db.transaction((tx) =>
		failedRepairJobId(tx, userId, sourceId),
	);
	if (failed)
		return reopenFresh(
			queue,
			failed,
			userId,
			["failed"],
			(tx) => failedRepairJobId(tx, userId, sourceId) === failed && allow(tx),
			(before) => ({ ...before, tried: before.tried + 1 }),
		);
	const queued = await queue.enqueue((tx) => {
		const bank = tx
			.select({ epoch: memoryBanks.epoch })
			.from(memoryBanks)
			.where(eq(memoryBanks.id, bankId))
			.get();
		if (!bank || failedRepairJobId(tx, userId, sourceId) || !allow(tx))
			return [];
		return [
			{
				userId,
				bankId,
				epoch: bank.epoch,
				kind: "bank_repair",
				requestId: nextRepairRequestId(tx, userId, sourceId),
				priority: SET_ASIDE_PRIORITY,
			},
		];
	});
	return queued.length > 0;
}

/** The step still stands: the same one, worked out afresh inside its write. */
function stillPlanned(
	tx: Tx,
	userId: string,
	bankId: string,
	step: RepairStep,
	jobId?: string,
) {
	const now = planBankRepair(tx, userId, bankId).step;
	if (step.do === "reopen")
		return (
			now.do === "reopen" &&
			now.why === step.why &&
			!!jobId &&
			now.jobIds.includes(jobId)
		);
	return (
		step.do === "set_aside" &&
		now.do === "set_aside" &&
		now.sourceId === step.sourceId
	);
}

/**
 * The coordinator, on every tick of the worker: one step for each bank that
 * needs one. Database reads and engine calls only, so it cannot hang; it does
 * nothing at all while nothing failed. One bank's error holds up no other's.
 */
export async function coordinateBankRepairs(queue: MemoryQueue): Promise<void> {
	for (const { userId, bankId } of db.transaction(banksToRepair)) {
		try {
			const { step } = db.transaction((tx) =>
				planBankRepair(tx, userId, bankId),
			);
			let taken = false;
			if (step.do === "set_aside")
				taken = await setAside(
					queue,
					{ userId, bankId, sourceId: step.sourceId },
					(tx) => stillPlanned(tx, userId, bankId, step),
				);
			else if (step.do === "reopen")
				for (const jobId of step.jobIds)
					if (
						await reopenFresh(
							queue,
							jobId,
							userId,
							["failed"],
							(tx) => stillPlanned(tx, userId, bankId, step, jobId),
							(before, job) => triesAfter(before, step.why, job.errorCode),
						)
					)
						taken = true;
			if (taken)
				console.info("[MEMORY] Self-repair", {
					bankId,
					step: step.do === "reopen" ? step.why : step.do,
				});
		} catch (error) {
			console.error("[MEMORY] Self-repair failed", {
				bankId,
				error: errorClass(error),
			});
		}
	}
}
