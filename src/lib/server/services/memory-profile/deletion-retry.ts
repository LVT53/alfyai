// What a person deleted leaves Hindsight, however long that takes. A deletion's
// own attempts are over within seconds, so on the worker's tick each one that
// ended without having finished is taken up again, for ever, after a growing
// delay: a withdrawn chat's cleanup, a Remove, and an erased bank's cleanup,
// which belongs to a tenant and outlives its account. Also while the person's
// Memory is off or their lane is paused: nothing is learned by it.
//
// So is an Edit that ended half done, while the person has Memory on: until it
// ends the bank learns nothing. It is still listed for an administrator
// (`readBankBlockers`), whose Retry is sooner.
//
// An Edit, a Remove and a withdrawn chat's cleanup are taken up whatever they
// ended with, and not for ever as they were meant: their tries are counted as a
// chat's are (`triesAfter`), and once they are used up the job ends them another
// way (`action-way-out.ts`).
//
// Not taken up: one whose own row is damaged, which no wait mends, and one that
// must not delete any more (`stillToDelete`, `ownerReopenVerdict`).

import { and, asc, eq, inArray, not, or, type SQL, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryActions,
	memoryBanks,
	memoryDeliveryJobs,
	memorySourceRevisions,
	users,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { WILL_NOT_LEAVE } from "./action-way-out";
import { type MemoryQueue, reopenOwner } from "./bank-repair-steps";
import { type OwnerVerdict, ownerReopenVerdict } from "./bank-retry-rules";
import { errorClass } from "./delivery-errors";
import { deliveryRetryStateOf, type RepairTries } from "./delivery-policy";
import { failedOutside, hindsightWorkedSince } from "./hindsight-evidence";
import { deliverRecorded } from "./learn-again";
import { DELETION_WAY_OUT } from "./revisions";

type Job = typeof memoryDeliveryJobs.$inferSelect;

/**
 * What a deletion ends with while Memory is off and all but its last part is
 * done: writing what is left of the bank anew, which would be learning.
 */
export const WAITS_FOR_MEMORY: readonly string[] = [
	"memory_dependency_paused",
	"memory_dependency_repair_paused",
];

/** What no other try can mend: the row itself cannot be read. */
const DAMAGED: ReadonlySet<string> = new Set([
	"memory_action_corrupt",
	"memory_action_missing",
	"memory_source_missing",
]);

/** Counted as a chat's tries are, and ended another way once they are used up. */
const COUNTED: ReadonlySet<string> = new Set(["action", "source_cleanup"]);

/** Doubling from one minute, an hour at most. */
function delayMs(times: number) {
	return Math.min(60, 2 ** Math.min(times, 6)) * 60_000;
}

/**
 * When a failed deletion or action is tried again by itself, epoch ms; null when
 * it is not. One whose tries are counted is, whatever it ended with. Of an
 * erased bank's cleanup a code Hindsight caused counts whatever it says of a
 * retry: "not retryable" is about the next seconds.
 */
export function deletionRetryAt(
	job: Pick<
		Job,
		"kind" | "status" | "errorCode" | "retryable" | "completedAt" | "retryState"
	>,
): number | null {
	if (
		job.status !== "failed" ||
		!(COUNTED.has(job.kind)
			? !DAMAGED.has(job.errorCode ?? "")
			: job.retryable || failedOutside(job.errorCode))
	)
		return null;
	const { outages, tried, proven } = deliveryRetryStateOf(
		job.retryState,
	).repair;
	return (job.completedAt?.getTime() ?? 0) + delayMs(outages + tried + proven);
}

/**
 * The tries of a job reopened now. Those counted say when to stop doing it as it
 * was meant (`wayOutIsDue`), so what failed it is told apart as for a chat: its
 * own check, or Hindsight, which counts only once it is known to have worked
 * since. A wait for Memory to be on says nothing about it.
 */
function triesAfter(
	job: Pick<Job, "kind" | "errorCode" | "completedAt">,
	before: Readonly<RepairTries>,
	workedSince: number,
): RepairTries {
	if (COUNTED.has(job.kind) && !WAITS_FOR_MEMORY.includes(job.errorCode ?? ""))
		if (!failedOutside(job.errorCode))
			return { ...before, tried: before.tried + 1 };
		else if (workedSince > (job.completedAt?.getTime() ?? 0))
			return { ...before, proven: before.proven + 1 };
	return { ...before, outages: before.outages + 1 };
}

/** The deletions that ended unfinished, whoever's they are. */
const DELETIONS = or(
	inArray(memoryDeliveryJobs.kind, ["cleanup", "source_cleanup"]),
	and(
		eq(memoryDeliveryJobs.kind, "action"),
		eq(memoryActions.kind, "remove"),
		eq(memoryActions.cleanupPending, true),
	),
);

/** The Edits that ended half done, or half undone: `ownerReopenVerdict` says which hold their bank. */
const HALF_DONE_EDITS = and(
	eq(memoryDeliveryJobs.kind, "action"),
	eq(memoryActions.kind, "edit"),
	or(
		eq(memoryActions.cleanupPending, true),
		// One damaged row must not hide everybody's.
		sql`CASE WHEN json_valid(${memoryActions.intentJson}) THEN
			json_extract(${memoryActions.intentJson}, '$.outcome') IS NULL
			OR json_extract(${memoryActions.intentJson}, '$.rollbackPending') = 1 END`,
	),
);

/** A Remove that is being ended another way (`action-way-out.ts`). */
const REMOVE_ON_ITS_WAY_OUT = sql`(${memoryActions.kind} = 'remove' AND CASE WHEN json_valid(${memoryActions.intentJson})
	THEN coalesce(json_type(${memoryActions.intentJson}, '$.wayOut'), '') = 'object' ELSE 0 END)`;

/** The same of a deletion, whose debt stands on the deleted message's own row. */
const DELETION_ON_ITS_WAY_OUT = sql`(
	${memoryDeliveryJobs.kind} = 'source_cleanup' AND EXISTS (
		SELECT 1 FROM memory_source_revisions deleted
		WHERE deleted.id = ${memoryDeliveryJobs.sourceId}
			AND json_valid(deleted.context)
			AND json_type(deleted.context, ${`$.${DELETION_WAY_OUT}`}) = 'object'
	)
)`;

/** The failed ones of these, the oldest first. */
function failedJobs(tx: Tx, which: SQL | undefined): Job[] {
	return tx
		.select({ job: memoryDeliveryJobs })
		.from(memoryDeliveryJobs)
		.leftJoin(memoryActions, eq(memoryActions.id, memoryDeliveryJobs.actionId))
		.where(and(eq(memoryDeliveryJobs.status, "failed"), which))
		.orderBy(asc(memoryDeliveryJobs.createdAt), asc(memoryDeliveryJobs.id))
		.all()
		.map(({ job }) => job);
}

/**
 * Whether the deletion still stands: read again in the write that reopens it.
 * An erased bank is one no account has any more, or only from before its last
 * Clear, or as part of a deleted project. A withdrawn chat stays withdrawn; one
 * that is wanted again is nobody's to delete.
 */
function stillToDelete(
	tx: Tx,
	jobId: string,
	now: number = Date.now(),
): OwnerVerdict {
	const no = (why: string) => ({ applies: false as const, why });
	const job = tx
		.select()
		.from(memoryDeliveryJobs)
		.where(eq(memoryDeliveryJobs.id, jobId))
		.get();
	const dueAt = job && deletionRetryAt(job);
	if (!job || dueAt == null) return no("not_unfinished");
	if (now < dueAt) return no("not_due");
	if (job.kind !== "cleanup") {
		const source = job.sourceId
			? tx
					.select({ state: memorySourceRevisions.state })
					.from(memorySourceRevisions)
					.where(eq(memorySourceRevisions.id, job.sourceId))
					.get()
			: null;
		if (job.kind === "source_cleanup" && source?.state !== "revoked")
			return no("wanted_again");
		// Another try would stop at the same place: the rest needs Memory on.
		if (
			WAITS_FOR_MEMORY.includes(job.errorCode ?? "") &&
			!tx
				.select({ on: users.memoryEnabled })
				.from(users)
				.where(eq(users.id, job.userId))
				.get()?.on
		)
			return no("memory_off");
		return ownerReopenVerdict(tx, { userId: job.userId, jobId });
	}
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, job.bankId))
		.get();
	const account =
		bank &&
		tx
			.select()
			.from(memoryAccounts)
			.where(eq(memoryAccounts.userId, bank.userId))
			.get();
	if (
		job.userId !== job.tenantId ||
		(account &&
			(account.tenantId !== job.tenantId ||
				(bank.status !== "retired" && bank.epoch >= account.epoch)))
	)
		return no("wanted_again");
	return {
		applies: true,
		jobId,
		ownerId: job.userId,
		controlRevision: job.controlRevision,
		replacementIds: [],
	};
}

/**
 * The failed deletions and half-done Edits that go on by themselves, due or not:
 * for Administration. Not a deletion whose document Hindsight answers for and
 * does not delete: it is tried again too, but that will not end it, and what the
 * person took back is still there, so somebody has to look at once. An Edit in
 * that place took nothing back, and is only late (`lateEdit`).
 */
export function deletionsGoingOn(tx: Tx): string[] {
	return failedJobs(
		tx,
		and(
			or(DELETIONS, HALF_DONE_EDITS),
			not(
				sql`((${REMOVE_ON_ITS_WAY_OUT} OR ${DELETION_ON_ITS_WAY_OUT}) AND coalesce(${memoryDeliveryJobs.errorCode}, '') = ${WILL_NOT_LEAVE})`,
			),
		),
	)
		.filter(({ id }) => {
			try {
				return stillToDelete(tx, id, Number.POSITIVE_INFINITY).applies;
			} catch {
				// Nobody can read it: it shows as failed, and the others go on.
				return false;
			}
		})
		.map(({ id }) => id);
}

/**
 * The step on the worker's tick: takes up every unfinished deletion, and every
 * half-done Edit, that is due, and queues what one of them left to be learned
 * again. Database reads and engine calls only, so it cannot hang; one deletion's
 * error holds up no other.
 */
export async function retryDeletions(queue: MemoryQueue): Promise<void> {
	try {
		await deliverRecorded(queue.enqueue);
	} catch (error) {
		console.error("[MEMORY] Queueing what is learned again failed", {
			error: errorClass(error),
		});
	}
	const { jobs, workedSince } = db.transaction((tx) => ({
		jobs: [...failedJobs(tx, DELETIONS), ...failedJobs(tx, HALF_DONE_EDITS)],
		workedSince: hindsightWorkedSince(tx),
	}));
	for (const job of jobs) {
		const { id } = job;
		try {
			await reopenOwner(
				queue,
				(tx) => stillToDelete(tx, id),
				(before) => triesAfter(job, before, workedSince),
			);
		} catch (error) {
			console.error("[MEMORY] Deletion retry failed", {
				jobId: id,
				error: errorClass(error),
			});
		}
	}
}
