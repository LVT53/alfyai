// What a person deleted leaves Hindsight, however long that takes. A deletion's
// own attempts are over within seconds, so on the worker's tick each one that
// ended without having finished is taken up again, for ever, after a growing
// delay: a withdrawn chat's cleanup, a Remove, and an erased bank's cleanup,
// which belongs to a tenant and outlives its account. Also while the person's
// Memory is off or their lane is paused: nothing is learned by it.
//
// So is the undoing of an Edit that failed, while the person has Memory on: it
// puts back what was accepted, and until it ends the bank learns nothing. It is
// still listed for an administrator (`readBankBlockers`), whose Retry is sooner.
//
// Not taken up: one whose own row is damaged, which no wait mends, and one that
// must not delete any more (`stillToDelete`, `ownerReopenVerdict`).

import { and, asc, eq, inArray, or, type SQL, sql } from "drizzle-orm";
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
import { type MemoryQueue, reopenOwner } from "./bank-repair-steps";
import { type OwnerVerdict, ownerReopenVerdict } from "./bank-retry-rules";
import { errorClass } from "./delivery-errors";
import { deliveryRetryStateOf } from "./delivery-policy";
import { failedOutside } from "./hindsight-evidence";

type Job = typeof memoryDeliveryJobs.$inferSelect;

/**
 * What a deletion ends with while Memory is off and all but its last part is
 * done: writing what is left of the bank anew, which would be learning.
 */
export const WAITS_FOR_MEMORY: readonly string[] = [
	"memory_dependency_paused",
	"memory_dependency_repair_paused",
];

/**
 * How a deletion ended that met a message changed, withdrawn or learned again
 * before or beside it. No try could go past that until `followLivingMessages`
 * (`dependency-plan.ts`) did, so those that ended so are taken up again too.
 */
const MET_ANOTHER_WORDING: ReadonlySet<string> = new Set([
	"memory_dependency_source_changed",
	"memory_dependency_source_missing",
	"memory_source_changed",
	"memory_source_revoked",
]);

/** Doubling from one minute, an hour at most. */
function delayMs(times: number) {
	return Math.min(60, 2 ** Math.min(times, 6)) * 60_000;
}

/**
 * When a failed deletion is tried again by itself, epoch ms; null when it is
 * not. A code Hindsight caused counts whatever it says of a retry: "not
 * retryable" is about the next seconds.
 */
export function deletionRetryAt(
	job: Pick<
		Job,
		"status" | "errorCode" | "retryable" | "completedAt" | "retryState"
	>,
): number | null {
	if (
		job.status !== "failed" ||
		!(
			job.retryable ||
			failedOutside(job.errorCode) ||
			MET_ANOTHER_WORDING.has(job.errorCode ?? "")
		)
	)
		return null;
	const { outages } = deliveryRetryStateOf(job.retryState).repair;
	return (job.completedAt?.getTime() ?? 0) + delayMs(outages);
}

/** The deletions that ended unfinished, whoever's they are, the oldest first. */
function failedDeletions(tx: Tx): Job[] {
	return failedJobs(
		tx,
		or(
			inArray(memoryDeliveryJobs.kind, ["cleanup", "source_cleanup"]),
			and(
				eq(memoryDeliveryJobs.kind, "action"),
				eq(memoryActions.kind, "remove"),
				eq(memoryActions.cleanupPending, true),
			),
		),
	);
}

/** The Edits whose undoing ended unfinished. */
function failedUndoings(tx: Tx): Job[] {
	return failedJobs(
		tx,
		and(
			eq(memoryDeliveryJobs.kind, "action"),
			eq(memoryActions.kind, "edit"),
			sql`json_extract(${memoryActions.intentJson}, '$.rollbackPending') = 1`,
		),
	);
}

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

/** The failed deletions that go on by themselves, due or not: for Administration. */
export function deletionsGoingOn(tx: Tx): string[] {
	return failedDeletions(tx)
		.filter(({ id }) => stillToDelete(tx, id, Number.POSITIVE_INFINITY).applies)
		.map(({ id }) => id);
}

/**
 * The step on the worker's tick: takes up every unfinished deletion, and every
 * unfinished undoing of an Edit, that is due. Database reads and engine calls only, so it cannot hang; one deletion's
 * error holds up no other.
 */
export async function retryDeletions(queue: MemoryQueue): Promise<void> {
	for (const { id } of db.transaction((tx) => [
		...failedDeletions(tx),
		...failedUndoings(tx),
	])) {
		try {
			await reopenOwner(
				queue,
				(tx) => stillToDelete(tx, id),
				(before) => ({ ...before, outages: before.outages + 1 }),
			);
		} catch (error) {
			console.error("[MEMORY] Deletion retry failed", {
				jobId: id,
				error: errorClass(error),
			});
		}
	}
}
