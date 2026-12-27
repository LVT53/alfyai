// The deliberate repairs, for Administration and the operator's scripts: each
// has a verdict (`bank-repair-rules.ts`, `bank-retry-rules.ts`) that says
// beforehand whether it applies and why not, and pressing any of them twice
// changes nothing more.

import { db } from "$lib/server/db";
import {
	bankRepairVerdict,
	chatReopenVerdict,
	type RepairVerdict,
} from "./bank-repair-rules";
import {
	type MemoryQueue,
	reopenFresh,
	reopenOwner,
	setAside,
} from "./bank-repair-steps";
import { type OwnerVerdict, ownerReopenVerdict } from "./bank-retry-rules";
import { enqueueMemoryMutation, memoryDeliveryJob } from "./delivery-job";
import { NO_REPAIR_TRIES } from "./delivery-policy";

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
 * ended "not retryable", which the engine's own Retry refuses (`reopenOwner`).
 */
export async function reopenOwningJob(input: {
	userId: string;
	jobId: string;
}): Promise<OwnerVerdict> {
	return reopenOwner(
		queue,
		(tx) => ownerReopenVerdict(tx, input),
		() => NO_REPAIR_TRIES,
	);
}

/**
 * An admin's Repair of one bank: queues the set-aside of the oldest chat that
 * holds it, for the worker, and never talks to Hindsight here. The chat's text
 * stays; its delivery stays failed, for Retry: self-repair leaves it alone. `bankRepairVerdict` says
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
		{ ...input, sourceId: verdict.sourceId, byPerson: true },
		(tx) => {
			const now = bankRepairVerdict(tx, input);
			return now.applies && now.sourceId === verdict.sourceId;
		},
	);
	return queued ? verdict : { applies: false, why: "changed_meanwhile" };
}
