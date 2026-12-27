// The Tester's fresh start: one account whose move to Hindsight was begun and
// never finished starts over on an empty one (`scripts/memory-fresh-start.ts`).
//
// It deletes that account's old Memory, so it takes one account only: the one
// the permanent tester rule keeps out of every migration
// (`users.memory_migration_excluded`), and only in the state it was found in.
// It asks that rule the other way round, by design. Chats, files, settings and
// the person's own Memory switch stay.
//
// The past stays closed: Memory is recorded as off until now and the history
// as declined, so no rule makes an earlier message, imported ones included,
// eligible (`history-eligibility.ts`).
//
// Everything is one write that reads the account again, because the app keeps
// queuing work for a `preparing` account and a worker may be running. Counts
// and code words only.

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne, type SQL, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryActions,
	memoryBanks,
	memoryControlIntervals,
	memoryDeliveryJobs,
	memoryHistoryChoices,
	memoryMigrationManifests,
	memoryQuarantineSessions,
	memoryResetGenerations,
	memorySourceRevisions,
	users,
} from "$lib/server/db/schema";
import { enqueueAtomic } from "../jobs";
import type { Tx } from "../jobs/types";
import { bankCleanupInputs, memoryDeliveryJob } from "./delivery-job";
import { HISTORY_POLICY_VERSION } from "./history-eligibility";
import { parseJsonRecord } from "./internal-json";
import { memoryMigrationGuard } from "./migration-guard";
import type { AccountReport, AccountTool } from "./operator-accounts";

/** The old Memory's own tables. Nobody reads them once the account is on Hindsight. */
export const OLD_MEMORY_TABLES = [
	"memory_profile_items",
	"memory_profile_item_provenance",
	"memory_review_items",
	"memory_review_resolutions",
	"memory_projection_state",
	"conversation_memory_watermarks",
	"memory_consolidation_reports",
	"memory_dirty_ledger",
	"memory_rework_telemetry",
] as const;

/**
 * What a deleted bank takes with it, asked of the database itself: the look
 * names every table, one a later release adds included.
 */
const bankTables = (tx: Tx) =>
	tx.all<{ name: string; bankColumn: string }>(sql`
		SELECT tables.name AS name, fk."from" AS bankColumn
		FROM sqlite_master tables, pragma_foreign_key_list(tables.name) fk
		WHERE tables.type = 'table' AND fk."table" = 'memory_banks'
			AND fk.on_delete = 'CASCADE'
		ORDER BY tables.name`);

/** Looked at to say that they stay. */
const KEPT_TABLES = ["messages", "artifacts", "memory_events"] as const;

class FreshStartRefusal extends Error {}
const refuse = (code: string): never => {
	throw new FreshStartRefusal(code);
};

const ownJobs = (userId: string) =>
	and(
		eq(memoryDeliveryJobs.userId, userId),
		ne(memoryDeliveryJobs.kind, "cleanup"),
	);

/** The account's rows, by table, that the fresh start deletes. */
function doomedRows(tx: Tx, userId: string): Record<string, number> {
	const count = (from: SQL) =>
		tx.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${from}`)?.n ?? 0;
	const banks = sql`(SELECT id FROM memory_banks WHERE user_id = ${userId})`;
	const jobs = sql`(SELECT id FROM memory_delivery_jobs WHERE user_id = ${userId} AND kind <> 'cleanup')`;
	return Object.fromEntries([
		...OLD_MEMORY_TABLES.map((table) => [
			table,
			count(sql`${sql.identifier(table)} WHERE user_id = ${userId}`),
		]),
		[
			"semantic_embeddings",
			count(
				sql`semantic_embeddings WHERE user_id = ${userId} AND subject_type = 'memory_profile_item'`,
			),
		],
		["memory_delivery_jobs", count(sql`${jobs}`)],
		[
			"memory_delivery_attempts",
			count(sql`memory_delivery_attempts WHERE job_id IN ${jobs}`),
		],
		[
			"memory_migration_manifests",
			count(sql`memory_migration_manifests WHERE user_id = ${userId}`),
		],
		["memory_banks", count(sql`${banks}`)],
		...bankTables(tx).map(({ name, bankColumn }) => [
			name,
			count(
				sql`${sql.identifier(name)} WHERE ${sql.identifier(bankColumn)} IN ${banks}`,
			),
		]),
	]);
}

/**
 * The account, if it is in exactly the state this tool is for: flagged, on
 * neither system (`preparing`, one manifest, never cut over), with Memory on,
 * nothing running, and nothing a person did on the new system.
 */
function expectedState(tx: Tx, userId: string) {
	const guard = memoryMigrationGuard(userId, tx);
	if (guard.allowed) return refuse("account_not_flagged");
	if (guard.reason === "unknown_account") return refuse("unknown_account");
	const account = tx
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, userId))
		.get();
	if (!account) return refuse("no_memory_account");
	if (account.lifecycleState !== "active")
		return refuse(`account_${account.lifecycleState}`);
	if (account.authority !== "preparing")
		return refuse(`authority_${account.authority}`);
	const enabled = tx
		.select({ enabled: users.memoryEnabled })
		.from(users)
		.where(eq(users.id, userId))
		.get()?.enabled;
	if (!enabled) return refuse("memory_off");
	const manifests = tx
		.select({
			epoch: memoryMigrationManifests.epoch,
			checkpoint: memoryMigrationManifests.checkpointJson,
		})
		.from(memoryMigrationManifests)
		.where(eq(memoryMigrationManifests.userId, userId))
		.all();
	if (manifests.length !== 1 || manifests[0].epoch !== account.epoch)
		return refuse("unexpected_manifests");
	const checkpoint = parseJsonRecord(manifests[0].checkpoint);
	if (checkpoint.cutoverAt || checkpoint.migrationRewind)
		return refuse("migration_past_preparing");
	if (
		tx
			.select({ id: memoryQuarantineSessions.userId })
			.from(memoryQuarantineSessions)
			.where(eq(memoryQuarantineSessions.userId, userId))
			.get()
	)
		return refuse("quarantine_session_present");
	if (
		tx
			.select({ id: memoryActions.id })
			.from(memoryActions)
			.where(eq(memoryActions.userId, userId))
			.get()
	)
		return refuse("actions_present");
	if (
		tx
			.select({ id: memoryDeliveryJobs.id })
			.from(memoryDeliveryJobs)
			.where(
				and(
					inArray(memoryDeliveryJobs.userId, [userId, account.tenantId]),
					eq(memoryDeliveryJobs.status, "running"),
				),
			)
			.get()
	)
		return refuse("job_running");
	const banks = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.userId, userId))
		.all();
	const sent = tx
		.select({ bankId: memorySourceRevisions.bankId })
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, userId),
				sql`(${memorySourceRevisions.nativeSubmitted} = 1 OR ${memorySourceRevisions.nativeAcknowledged} = 1)`,
			),
		)
		.all();
	// Its cleanup needs the address it was sent to.
	const bound = new Set(
		banks
			.filter((bank) => bank.nativeBaseUrl && bank.nativeCredentialHash)
			.map((bank) => bank.id),
	);
	if (sent.some(({ bankId }) => !bound.has(bankId)))
		return refuse("sent_without_address");
	return { account, banks, sent: sent.length, erase: bound.size };
}

function lookIn(tx: Tx, userId: string): AccountReport {
	const { sent, erase } = expectedState(tx, userId);
	const kept = (table: string) =>
		tx.get<{ n: number }>(
			table === "messages"
				? sql`SELECT count(*) AS n FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ${userId})`
				: sql`SELECT count(*) AS n FROM ${sql.identifier(table)} WHERE user_id = ${userId}`,
		)?.n ?? 0;
	return {
		userId,
		counts: {
			...doomedRows(tx, userId),
			chats_sent_before: sent,
			banks_to_erase_in_hindsight: erase,
		},
		ids: [userId],
		left: [],
		notes: KEPT_TABLES.map((table) => `kept_${table}=${kept(table)}`),
	};
}

const refusedReport = (userId: string, error: unknown): AccountReport => {
	if (!(error instanceof FreshStartRefusal)) throw error;
	return {
		userId,
		refused: error.message,
		counts: {},
		ids: [],
		left: [],
		notes: [],
	};
};

/** The rows only the old Memory wrote: the ones a chat cannot bring back. */
const oldRows = (counts: Record<string, number>) =>
	JSON.stringify(OLD_MEMORY_TABLES.map((table) => counts[table] ?? 0));

export const freshStartTool: AccountTool = {
	/** Only ever the account the operator names. */
	accounts: () => [],
	look(userId) {
		try {
			return db.transaction((tx) => lookIn(tx, userId));
		} catch (error) {
			return refusedReport(userId, error);
		}
	},
	async act(userId, seen) {
		let done: AccountReport | undefined;
		try {
			await enqueueAtomic(memoryDeliveryJob, (tx) => {
				const now = lookIn(tx, userId);
				// The old system still serves the account: what it wrote since the look
				// is in no backup.
				if (oldRows(now.counts) !== oldRows(seen.counts))
					return refuse("old_memory_changed_since_the_look");
				const { account, banks } = expectedState(tx, userId);
				// Before the banks go: a bank that reached Hindsight is erased there.
				const erasures = bankCleanupInputs(tx, account, banks, "restart-erase");
				startOver(tx, account);
				done = {
					...now,
					counts: {
						...now.counts,
						epoch: account.epoch + 1,
						erasures_queued: erasures.length,
					},
				};
				return erasures;
			});
		} catch (error) {
			return refusedReport(userId, error);
		}
		return done ?? refuse("nothing_written");
	},
};

function startOver(tx: Tx, account: typeof memoryAccounts.$inferSelect) {
	const { userId } = account;
	const epoch = account.epoch + 1;
	const now = new Date(Math.floor(Date.now() / 1000) * 1000);

	// None is running, so none needs telling. Attempts go with their job, and a
	// bank takes along whatever hangs on it.
	tx.delete(memoryDeliveryJobs).where(ownJobs(userId)).run();
	tx.delete(memoryMigrationManifests)
		.where(eq(memoryMigrationManifests.userId, userId))
		.run();
	tx.delete(memoryBanks).where(eq(memoryBanks.userId, userId)).run();
	for (const table of OLD_MEMORY_TABLES)
		tx.run(sql`DELETE FROM ${sql.identifier(table)} WHERE user_id = ${userId}`);
	tx.run(
		sql`DELETE FROM semantic_embeddings WHERE user_id = ${userId} AND subject_type = 'memory_profile_item'`,
	);

	const closed = {
		historyChoice: "decline",
		historyCutoff: now,
		historyDecidedAt: now,
		historyPolicyVersion: HISTORY_POLICY_VERSION,
	};
	tx.update(memoryAccounts)
		.set({
			...closed,
			authority: "hindsight",
			epoch,
			historyStatus: "not_requested",
		})
		.where(eq(memoryAccounts.userId, userId))
		.run();
	tx.insert(memoryHistoryChoices)
		.values({
			id: randomUUID(),
			userId,
			requestId: `fresh-start:${epoch}`,
			choice: closed.historyChoice,
			cutoff: now,
			decidedAt: now,
			policyVersion: HISTORY_POLICY_VERSION,
			epoch,
		})
		.run();
	tx.update(memoryControlIntervals)
		.set({ endedAt: now })
		.where(
			and(
				eq(memoryControlIntervals.userId, userId),
				isNull(memoryControlIntervals.endedAt),
			),
		)
		.run();
	const interval = { userId, epoch };
	tx.insert(memoryControlIntervals)
		.values([
			{
				...interval,
				id: randomUUID(),
				enabled: false,
				startedAt: new Date(0),
				endedAt: now,
			},
			{ ...interval, id: randomUUID(), enabled: true, startedAt: now },
		])
		.run();
	// As after Clear Memory: a turn or a pass begun before now writes nothing.
	tx.insert(memoryResetGenerations)
		.values({ userId, resetGeneration: 1, advancedAt: now })
		.onConflictDoUpdate({
			target: memoryResetGenerations.userId,
			set: {
				resetGeneration: sql`${memoryResetGenerations.resetGeneration} + 1`,
				advancedAt: now,
				updatedAt: now,
			},
		})
		.run();
	tx.insert(memoryBanks)
		.values({ id: randomUUID(), userId, scopeKey: "personal", epoch })
		.run();
	tx.update(users)
		.set({ memoryMigrationExcluded: false })
		.where(eq(users.id, userId))
		.run();
}
