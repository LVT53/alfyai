// What an administrator does about somebody's Memory. The operator's scripts
// call the same functions.
//
// Every action goes through the job engine or the worker's lane, asks its rule
// again inside its own write, and changes nothing the second time. None of them
// talks to Hindsight: they queue work, and the worker does it.

import { sql } from "drizzle-orm";
import type {
	MemoryHealthAction,
	MemoryHealthActionResponse,
} from "$lib/memory-health-types";
import { db } from "$lib/server/db";
import { cancelAll, wake } from "../jobs";
import {
	canPause,
	canResume,
	readMemoryAccountHealth,
	readMemoryAccounts,
} from "./admin-health";
import {
	reopenChatDelivery,
	reopenOwningJob,
	requestBankRepair,
} from "./bank-repair";
import { readRepairOutlook } from "./bank-retry-rules";
import { deadDeliveries } from "./dead-deliveries";
import { memoryDeliveryJob } from "./delivery-job";
import { pauseLane, resumeLane } from "./worker-lanes";

export interface RetryResult {
	/** The jobs that are queued again, in the order they were taken up. */
	jobIds: string[];
	/** Failed chats behind one of those that now go on without anybody's help. */
	byThemselves: string[];
	/** Failed chats behind one of those that need another Retry afterwards. */
	needRetry: string[];
}

/**
 * Retry: everything `readRepairOutlook` names, in its order. Where a bank is
 * blocked, self-repair and the claim decide what goes out when: what becomes of
 * the chats that had to wait is read once the others are queued, from the same
 * answer as Administration's counts.
 */
export async function retryFailedMemory(userId: string): Promise<RetryResult> {
	const read = () => db.transaction((tx) => readRepairOutlook(tx, userId));
	const { retry, left } = read();
	const jobIds: string[] = [];
	for (const { jobId, is } of retry) {
		const reopen = is === "chat" ? reopenChatDelivery : reopenOwningJob;
		if ((await reopen({ userId, jobId })).applies) jobIds.push(jobId);
	}
	if (!left.length) return { jobIds, byThemselves: [], needRetry: [] };
	const after = read();
	const goesOn = new Set(after.goesOn);
	const failed = new Set([
		...after.left,
		...after.retry.map(({ jobId }) => jobId),
	]);
	return {
		jobIds,
		byThemselves: left.filter((id) => goesOn.has(id)),
		needRetry: left.filter((id) => failed.has(id) && !goesOn.has(id)),
	};
}

/** Repair: one set-aside for each bank that has a chat to take out. */
async function repairMemory(userId: string): Promise<number> {
	const { repair } = db.transaction((tx) => readRepairOutlook(tx, userId));
	let queued = 0;
	for (const { bankId } of repair)
		if ((await requestBankRepair({ userId, bankId })).applies) queued += 1;
	return queued;
}

/**
 * Clear: cancels what can never deliver anything (`deadDeliveries`). The
 * operator's settle-dead also takes a chat learned without being sent
 * (`learned`), and only the jobs it showed before (`only`).
 */
export function clearDeadDeliveries(
	userId: string,
	{ learned, only }: { learned?: boolean; only?: readonly string[] } = {},
): Promise<number> {
	return cancelAll(memoryDeliveryJob, {
		userId,
		where: (jobs) =>
			sql`${jobs.id} IN ${deadDeliveries({ learned })}${
				only
					? sql` AND ${jobs.id} IN (SELECT value FROM json_each(${JSON.stringify(only)}))`
					: sql``
			}`,
	});
}

/** The account's lane, never the person's own Memory switch. */
export function pauseMemory(userId: string, by: string | null): boolean {
	const [account] = readMemoryAccounts(db, userId);
	return !!account && canPause(account) && pauseLane(userId, by);
}

/** The worker is told at once, not left to find out on its next tick. */
export function resumeMemory(userId: string): boolean {
	const [account] = readMemoryAccounts(db, userId);
	const resumed = !!account && canResume(account) && resumeLane(userId);
	if (resumed) wake(memoryDeliveryJob);
	return resumed;
}

/**
 * One press of a button on one account, and the account as it is afterwards.
 * Null when there is no such account.
 */
export async function runMemoryHealthAction(input: {
	userId: string;
	action: MemoryHealthAction;
	/** The administrator's user id. */
	by: string;
}): Promise<MemoryHealthActionResponse | null> {
	const { userId, action, by } = input;
	if (!readMemoryAccounts(db, userId).length) return null;
	let affected = 0;
	let later: MemoryHealthActionResponse["later"];
	switch (action) {
		case "retry": {
			const { jobIds, byThemselves, needRetry } =
				await retryFailedMemory(userId);
			affected = jobIds.length;
			if (byThemselves.length || needRetry.length)
				later = {
					byThemselves: byThemselves.length,
					needRetry: needRetry.length,
				};
			break;
		}
		case "repair":
			affected = await repairMemory(userId);
			break;
		case "clear":
			affected = await clearDeadDeliveries(userId);
			break;
		case "pause":
			affected = pauseMemory(userId, by) ? 1 : 0;
			break;
		case "resume":
			affected = resumeMemory(userId) ? 1 : 0;
			break;
	}
	const detail = readMemoryAccountHealth(userId);
	return detail && { action, affected, ...(later && { later }), detail };
}
