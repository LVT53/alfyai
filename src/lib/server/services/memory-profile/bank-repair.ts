// The deliberate repairs, for Administration and the operator's scripts: each
// has a verdict (`bank-repair-rules.ts`, `bank-retry-rules.ts`) that says
// beforehand whether it applies and why not, and pressing any of them twice
// changes nothing more.

import { inArray } from "drizzle-orm";
import { db } from "$lib/server/db";
import { memorySourceRevisions } from "$lib/server/db/schema";
import { reopen } from "../jobs";
import {
	bankRepairVerdict,
	chatReopenVerdict,
	type RepairVerdict,
} from "./bank-repair-rules";
import { type MemoryQueue, reopenFresh, setAside } from "./bank-repair-steps";
import { type OwnerVerdict, ownerReopenVerdict } from "./bank-retry-rules";
import { enqueueMemoryMutation, memoryDeliveryJob } from "./delivery-job";
import { freshDeliveryAttempts, NO_REPAIR_TRIES } from "./delivery-policy";

const queue: MemoryQueue = {
	kind: memoryDeliveryJob,
	enqueue: enqueueMemoryMutation,
};

/**
 * An admin's Retry of one chat: its delivery starts afresh, with its whole
 * attempt limit and without what self-repair did with it, whatever it failed
 * with and whether it was ever sent. The person's own Retry refuses a failure
 * that is not retryable; this one does not. `chatReopenVerdict` says beforehand
 * whether it applies, and is asked again inside the write: a second press finds
 * the job queued and changes nothing.
 */
export async function reopenChatDelivery(input: {
	userId: string;
	jobId: string;
}): Promise<RepairVerdict> {
	let verdict: RepairVerdict = { applies: false, why: "job_not_found" };
	await reopenFresh(
		queue,
		input.jobId,
		input.userId,
		["failed", "cancelled"],
		(tx) => {
			verdict = chatReopenVerdict(tx, input);
			return verdict.applies;
		},
		() => NO_REPAIR_TRIES,
	);
	// A job in any other state never reaches the check inside the write.
	return verdict.applies
		? verdict
		: db.transaction((tx) => chatReopenVerdict(tx, input));
}

/**
 * An admin's Retry of a job that is no chat's: a deletion that did not get
 * through, or the owner of what holds a bank (`ownerReopenVerdict` names them).
 * Like a chat's, it starts afresh with its whole attempt limit, also when it
 * ended "not retryable", which the engine's own Retry refuses. It carries the
 * account's settings as they are now, and so do the replacements it saved: made
 * under older ones, it would be refused again for that alone.
 */
export async function reopenOwningJob(input: {
	userId: string;
	jobId: string;
}): Promise<OwnerVerdict> {
	const before = db.transaction((tx) => ownerReopenVerdict(tx, input));
	if (!before.applies) return before;
	let verdict: OwnerVerdict = { applies: false, why: "changed_meanwhile" };
	let attempts = 0;
	await reopen(memoryDeliveryJob, input.jobId, {
		userId: before.ownerId,
		from: ["failed", "cancelled"],
		// An action's repair plan stands in its own row; what a job kept is its own.
		keepCheckpoint: true,
		allow: (tx, row) => {
			attempts = row.attemptCount;
			verdict = ownerReopenVerdict(tx, input);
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
		retryState: (state) => freshDeliveryAttempts(state, attempts),
	});
	return verdict;
}

/**
 * An admin's Repair of one bank: queues the set-aside of the oldest chat that
 * holds it, for the worker, and never talks to Hindsight here. The chat's text
 * stays; its delivery stays failed, for Retry. `bankRepairVerdict` says
 * beforehand whether it applies, and is asked again inside the write: a second
 * press finds it under way.
 */
export async function requestBankRepair(input: {
	userId: string;
	bankId: string;
}): Promise<RepairVerdict> {
	const verdict = db.transaction((tx) => bankRepairVerdict(tx, input));
	if (!verdict.applies) return verdict;
	const queued = await setAside(
		queue,
		{ ...input, sourceId: verdict.sourceId },
		(tx) => {
			const now = bankRepairVerdict(tx, input);
			return now.applies && now.sourceId === verdict.sourceId;
		},
	);
	return queued ? verdict : { applies: false, why: "changed_meanwhile" };
}
