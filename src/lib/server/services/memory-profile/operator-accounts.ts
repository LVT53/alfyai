// The operator's tools that go over many accounts: what each would do to one
// account, and doing it (`scripts/memory-{retry-failed,settle-dead,upgrade-banks,lanes}.ts`
// are their command lines, `scripts/memory-accounts-cli.ts` what they share).
//
// They run beside the worker, in another process: every write is the job
// engine's or the lane's, and asks its rule again inside itself. They queue
// work and never talk to Hindsight. Ids, counts and code words only.

import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryBanks,
	memoryDeliveryJobs,
	users,
} from "$lib/server/db/schema";
import { reopen } from "../jobs";
import type { Tx } from "../jobs/types";
import {
	clearDeadDeliveries,
	pauseMemory,
	type RetryResult,
	resumeMemory,
	retryFailedMemory,
} from "./admin-health-actions";
import { peopleWithFailures, readRepairOutlook } from "./bank-retry-rules";
import {
	NATIVE_BANK_CONFIG_1_VERSION,
	NATIVE_BANK_CONFIG_2_VERSION,
	NATIVE_BANK_CONFIG_VERSION,
} from "./contracts";
import { readDeadDeliveries } from "./dead-deliveries";
import { enqueueMemoryMutation, memoryDeliveryJob } from "./delivery-job";
import { freshDeliveryAttempts } from "./delivery-policy";
import { memoryLabelsVerified } from "./labels-verified";
import {
	MEMORY_MIGRATION_EXCLUDED,
	memoryMigrationGuard,
} from "./migration-guard";
import { readWorkerStatus } from "./worker-lanes";

/** What a tool finds in one account, or did to it. */
export interface AccountReport {
	userId: string;
	/** Why the tool leaves this account alone. */
	refused?: string;
	counts: Record<string, number>;
	/** What it would act on, or acted on. */
	ids: string[];
	/** What it leaves as it is, each with a code word for why. */
	left: Array<{ id: string; kind: string; why: string }>;
	/** Words about the account that decide what happens next. */
	notes: string[];
}

/** One tool: the accounts it is for, a look at one, and acting on one. */
export interface AccountTool {
	accounts(): string[];
	look(userId: string): AccountReport;
	/** `seen` is the look the operator was shown. */
	act(userId: string, seen: AccountReport): Promise<AccountReport>;
}

const refuse = (userId: string, refused: string): AccountReport => ({
	userId,
	refused,
	counts: {},
	ids: [],
	left: [],
	notes: [],
});

/** The Tester's old Memory is left to its fresh start; a mistyped id is no account. */
function refusal(userId: string): string | null {
	const guard = memoryMigrationGuard(userId);
	if (guard.allowed) return null;
	return guard.reason === "excluded"
		? MEMORY_MIGRATION_EXCLUDED
		: "unknown_account";
}

/** What keeps queued work of the account from starting. */
function standstill(userId: string): string[] {
	const { workerEnabled, lanes } = readWorkerStatus();
	const enabled = db
		.select({ enabled: users.memoryEnabled })
		.from(users)
		.where(eq(users.id, userId))
		.get()?.enabled;
	return [
		...(workerEnabled ? [] : ["worker_off"]),
		...(lanes.some((lane) => lane.userId === userId && lane.pausedAt)
			? ["lane_paused"]
			: []),
		...(enabled ? [] : ["memory_off"]),
	];
}

function failedJobs(userId: string) {
	return db.all<{
		id: string;
		kind: string;
		code: string | null;
		chat: string | null;
	}>(sql`
		SELECT job.id AS id, job.kind AS kind, job.error_code AS code, chat.state AS chat
		FROM memory_delivery_jobs job
		LEFT JOIN memory_source_revisions chat ON chat.id = job.source_id AND job.kind = 'source'
		WHERE job.status = 'failed' AND (job.user_id = ${userId}
			OR job.user_id = (SELECT tenant_id FROM memory_accounts WHERE user_id = ${userId}))
		ORDER BY job.created_at, job.rowid`);
}

/** Every failed job but the ones Retry takes, with what becomes of it. */
function leftFailed(
	userId: string,
	{ jobIds, byThemselves, needRetry }: RetryResult,
): AccountReport["left"] {
	const taken = new Set(jobIds);
	const later = new Map([
		...byThemselves.map((id) => [id, "goes_on_by_itself"] as const),
		...needRetry.map((id) => [id, "needs_another_retry"] as const),
	]);
	const ENDED: Record<string, string> = {
		revoked: "withdrawn",
		accepted: "learned",
	};
	return failedJobs(userId)
		.filter((job) => !taken.has(job.id))
		.map((job) => ({
			id: job.id,
			kind: job.kind,
			why:
				later.get(job.id) ??
				ENDED[job.chat ?? ""] ??
				job.code ??
				"unknown_reason",
		}));
}

const laterCounts = ({ byThemselves, needRetry }: RetryResult) => ({
	by_themselves: byThemselves.length,
	need_retry: needRetry.length,
});

/** Retry failed: Administration's Retry, for one account or for all. */
export const retryFailedTool: AccountTool = {
	accounts: () => peopleWithFailures(db, null),
	look(userId) {
		const refused = refusal(userId);
		if (refused) return refuse(userId, refused);
		const { retry, left, following } = db.transaction((tx) => {
			const outlook = readRepairOutlook(tx, userId);
			return { ...outlook, following: outlook.following() };
		});
		const expected: RetryResult = {
			jobIds: retry.map(({ jobId }) => jobId),
			byThemselves: following,
			needRetry: left.filter((id) => !following.includes(id)),
		};
		return {
			userId,
			counts: { retry: retry.length, ...laterCounts(expected) },
			ids: expected.jobIds,
			left: leftFailed(userId, expected),
			notes: standstill(userId),
		};
	},
	async act(userId) {
		const done = await retryFailedMemory(userId);
		return {
			userId,
			counts: { retried: done.jobIds.length, ...laterCounts(done) },
			ids: done.jobIds,
			left: leftFailed(userId, done),
			notes: standstill(userId),
		};
	},
};

/**
 * Settle dead: cancels the queued deliveries of chats that never reached
 * Hindsight and never will: withdrawn, gone, or accepted without being sent.
 */
export const settleDeadTool: AccountTool = {
	accounts: () => [
		...new Set(readDeadDeliveries(null).map(({ userId }) => userId)),
	],
	look(userId) {
		const refused = refusal(userId);
		if (refused) return refuse(userId, refused);
		const dead = readDeadDeliveries(userId);
		const count = (why: string) => dead.filter((job) => job.why === why).length;
		return {
			userId,
			counts: {
				dead: dead.length,
				withdrawn: count("withdrawn"),
				gone: count("gone"),
				learned: count("learned"),
			},
			ids: dead.map(({ id }) => id),
			left: [],
			notes: [],
		};
	},
	async act(userId, seen) {
		const cancelled = await clearDeadDeliveries(userId, {
			learned: true,
			only: seen.ids,
		});
		const after = settleDeadTool.look(userId);
		const dead = new Set(after.ids);
		return {
			...after,
			counts: { cancelled, dead_now: after.counts.dead },
			ids: seen.ids.filter((id) => !dead.has(id)),
		};
	},
};

const OLD_CONFIGS = [
	NATIVE_BANK_CONFIG_1_VERSION,
	NATIVE_BANK_CONFIG_2_VERSION,
];

/** The account's banks in use that hold an older configuration. */
function oldBanks(userId: string | null, reader: Pick<Tx, "select"> = db) {
	return reader
		.select({
			id: memoryBanks.id,
			userId: memoryBanks.userId,
			epoch: memoryBanks.epoch,
			status: memoryBanks.status,
			version: memoryBanks.nativeConfigVersion,
			authority: memoryAccounts.authority,
			lifecycle: memoryAccounts.lifecycleState,
		})
		.from(memoryBanks)
		.innerJoin(memoryAccounts, eq(memoryAccounts.userId, memoryBanks.userId))
		.where(
			and(
				inArray(memoryBanks.nativeConfigVersion, OLD_CONFIGS),
				eq(memoryBanks.epoch, memoryAccounts.epoch),
				ne(memoryBanks.status, "retired"),
				userId === null ? undefined : eq(memoryBanks.userId, userId),
			),
		)
		.orderBy(asc(memoryBanks.userId), asc(memoryBanks.id))
		.all();
}

const upgradeRequest = (bankId: string) =>
	`bank-upgrade:${bankId}:${NATIVE_BANK_CONFIG_VERSION}`;

function upgradeJob(userId: string, bankId: string) {
	return db
		.select()
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.userId, userId),
				eq(memoryDeliveryJobs.requestId, upgradeRequest(bankId)),
			),
		)
		.get();
}

const underWay = (status: string | undefined) =>
	status === "queued" || status === "running";

/**
 * Upgrade banks: one `provision` job for each bank on an older configuration.
 * An account whose labels are not verified for its epoch is refused: the facts
 * an older bank holds would then be shown without theirs.
 */
export const upgradeBanksTool: AccountTool = {
	accounts: () => [...new Set(oldBanks(null).map(({ userId }) => userId))],
	look(userId) {
		const refused = refusal(userId);
		if (refused) return refuse(userId, refused);
		const banks = oldBanks(userId);
		const [first] = banks;
		if (first && first.authority !== "hindsight")
			return refuse(userId, "not_on_hindsight");
		if (first && first.lifecycle !== "active")
			return refuse(userId, `account_${first.lifecycle}`);
		if (first && !memoryLabelsVerified(userId))
			return refuse(userId, "labels_not_verified");
		const notes = standstill(userId);
		// The worker refuses a bank's configuration while the person has Memory off.
		if (first && notes.includes("memory_off"))
			return refuse(userId, "memory_off");
		const left: AccountReport["left"] = [];
		const ids: string[] = [];
		for (const bank of banks) {
			if (bank.status !== "ready")
				left.push({ id: bank.id, kind: "bank", why: `bank_${bank.status}` });
			else if (underWay(upgradeJob(userId, bank.id)?.status))
				left.push({ id: bank.id, kind: "bank", why: "already_queued" });
			else ids.push(bank.id);
		}
		const on = (version: string) =>
			banks.filter((bank) => bank.version === version).length;
		return {
			userId,
			counts: {
				upgrade: ids.length,
				config_1: on(NATIVE_BANK_CONFIG_1_VERSION),
				config_2: on(NATIVE_BANK_CONFIG_2_VERSION),
			},
			ids,
			left,
			notes,
		};
	},
	async act(userId, seen) {
		const now = upgradeBanksTool.look(userId);
		if (now.refused) return now;
		const wanted = new Set(seen.ids.filter((id) => now.ids.includes(id)));
		/** Asked again inside each write. */
		const stillOld = (tx: Tx) =>
			memoryLabelsVerified(userId, tx)
				? oldBanks(userId, tx).filter((bank) => wanted.has(bank.id))
				: [];
		const jobs = await enqueueMemoryMutation((tx) =>
			stillOld(tx).map((bank) => ({
				userId,
				bankId: bank.id,
				epoch: bank.epoch,
				kind: "provision",
				requestId: upgradeRequest(bank.id),
			})),
		);
		const queued: string[] = [];
		for (const { row, reused } of jobs) {
			let { attemptCount, controlRevision } = row;
			// An earlier try that ended, with the bank still on its old
			// configuration, is taken up again under the settings of now.
			const taken =
				!reused ||
				(await reopen(memoryDeliveryJob, row.id, {
					userId,
					from: ["failed", "cancelled", "succeeded"],
					allow(tx, job) {
						attemptCount = job.attemptCount;
						controlRevision =
							tx
								.select({ now: memoryAccounts.controlRevision })
								.from(memoryAccounts)
								.where(eq(memoryAccounts.userId, userId))
								.get()?.now ?? controlRevision;
						return stillOld(tx).some((bank) => bank.id === row.bankId);
					},
					patch: () => ({ controlRevision }),
					retryState: (state) => freshDeliveryAttempts(state, attemptCount),
				}));
			if (taken) queued.push(row.bankId);
		}
		return {
			...now,
			counts: { queued: queued.length },
			ids: queued,
		};
	},
};

function laneReport(userId: string): AccountReport {
	const lane = readWorkerStatus().lanes.find((row) => row.userId === userId);
	if (!lane) return refuse(userId, refusal(userId) ?? "not_served");
	return {
		userId,
		counts: {},
		ids: [],
		left: [],
		notes: [
			lane.served ? "served" : "not_served",
			lane.pausedAt ? `paused_at=${lane.pausedAt.toISOString()}` : "open",
			`seen_at=${lane.seenAt?.toISOString() ?? "never"}`,
			`release=${lane.release ?? "none"}`,
		],
	};
}

/** Every account the worker serves, whether it has seen the lane yet or not. */
const laneAccounts = () => readWorkerStatus().lanes.map(({ userId }) => userId);

const setLane = (
	set: (userId: string) => boolean,
	applies: (lane: { served: boolean; pausedAt: Date | null }) => boolean,
): AccountTool => ({
	accounts: laneAccounts,
	look(userId) {
		const report = laneReport(userId);
		const lane = readWorkerStatus().lanes.find((row) => row.userId === userId);
		return { ...report, ids: lane && applies(lane) ? [userId] : [] };
	},
	async act(userId) {
		const changed = set(userId);
		return {
			...laneReport(userId),
			counts: { changed: changed ? 1 : 0 },
			ids: changed ? [userId] : [],
		};
	},
});

/** The worker's lanes: looked at, held, let go. Never the person's Memory switch. */
export const laneTools = {
	list: {
		accounts: laneAccounts,
		look: laneReport,
		act: async (userId) => laneReport(userId),
	},
	pause: setLane(
		(userId) => pauseMemory(userId, null),
		(lane) => lane.served && !lane.pausedAt,
	),
	resume: setLane(resumeMemory, (lane) => lane.pausedAt !== null),
} satisfies Record<string, AccountTool>;
