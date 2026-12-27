// The administrator's view of everybody's Memory: one state per account, why,
// since when, and what can be done about it.
//
// Read from the rows each time and never stored. The reads take counts, times,
// ids, flags and closed-list words out of the database and nothing else: no
// text a person wrote, no title, no error message, no tenant, address or key.
// A code or a worker id is passed on only in the shape the app writes.
//
// The rules (`matters`, `STATE_RULES`, the `can…` functions) are plain functions
// over facts, so the action that acts on an account asks them again inside its
// own write.

import { and, asc, eq, isNull, ne, type SQL, sql } from "drizzle-orm";
import type {
	MemoryAccountActions,
	MemoryAccountDetail,
	MemoryAccountHealth,
	MemoryAccountReason,
	MemoryAccountState,
	MemoryHealthOverall,
	MemoryHealthReport,
	MemoryProblem,
	MemoryProblemKind,
} from "$lib/memory-health-types";
import { MEMORY_ACCOUNT_STATES } from "$lib/memory-health-types";
import { getConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryControlIntervals,
	memoryResetGenerations,
	users,
} from "$lib/server/db/schema";
import { DETACHED_SHARED_CONTENT_OWNER_ID } from "../account-lifecycle";
import type { Tx } from "../jobs/types";
import { parseWorkerId } from "../jobs/worker-identity";
import { describeMemoryCode } from "./admin-health-codes";
import {
	countedDeliveryAttempt,
	NATIVE_WAIT_CODES,
	UNPUBLISHED_CHAT_FACTS,
} from "./delivery-policy";
import { RETAIN_RESENT_FROM } from "./revisions";
import { readWorkerStatus, type WorkerStatus } from "./worker-lanes";

const MINUTE = 60_000;
/**
 * The limits of "too long". A real attempt takes minutes (the longest of
 * December 2026 took 6.5), and hands itself back every five while Hindsight
 * works; a wait in all ends within an hour and a half (`getMemoryNativeWaits`).
 */
export const MEMORY_HEALTH_LIMITS = {
	/** A cleanup due later than this is held in reserve: `memoryBankStatus`'s rule. */
	dueSoonMs: 5 * MINUTE,
	/** The worker is seen every 30 seconds; a restart takes less than this. */
	workerSeenMs: 3 * MINUTE,
	runningMs: 45 * MINUTE,
	/** With work due and nothing of the account moving: its turn comes far sooner. */
	idleMs: 120 * MINUTE,
	/** So many set aside in one bank within the window, and repair stops (bank-repair.ts). */
	setAsides: 3,
	setAsideWindowMs: 24 * 60 * MINUTE,
} as const;

/** The job that takes one chat out of a blocked bank. Read by name: a release without it has no such row. */
const REPAIR_KIND = "bank_repair";
/** Where a chat's `retry_state_json` says that repair already tried it once more (`RepairTries`). Missing: it did not. */
const REPAIR_TRY_FIELD = "repair.tried";

/** How many problems an account's detail lists. */
const PROBLEMS_SHOWN = 200;

// ---------------------------------------------------------------------------
// Facts
// ---------------------------------------------------------------------------

/** What the rules know about a job. Nothing here is a person's. */
export interface MemoryJobFacts {
	bankId: string;
	kind: string;
	status: string;
	/** As stored: shown only through `describeMemoryCode`. */
	code: string | null;
	/** `add`, `edit` or `remove`, of an `action` job. */
	actionKind: string | null;
	/** The action still has something to take out of Hindsight. */
	cleanupPending: boolean;
	/** The state of the job's message. Null: it has none, or its row is gone. */
	sourceState: string | null;
	/** The message reached Hindsight, as far as the app knows. */
	sent: boolean;
	/** It never did: not sent, not acknowledged, not accepted (or the row is gone). */
	neverSent: boolean;
	/** Of the account's current Memory: its epoch, and not of a deleted project. */
	current: boolean;
	/** Its message was recorded under the consent that holds now. */
	consented: boolean;
	/** Repair took it out of Hindsight and left it to be retried by hand. */
	setAside: boolean;
	repairTried: boolean;
	/** The person's own note was sent for it and is not published. */
	holdsNote: boolean;
	/** Accepted messages were rewritten for it, sent, and are not published. */
	holdsReplacements: boolean;
	/**
	 * An edited message's old wording, to be cleaned up only if the new one has
	 * not done it by then. Any other queued job with a late time is waiting.
	 */
	reserved: boolean;
}

/** Jobs with the same facts, counted. Times are epoch ms. */
export interface MemoryJobGroup extends MemoryJobFacts {
	count: number;
	/** The oldest one's creation: how long the oldest message has waited. */
	createdAt: number;
	/** When the first of them became due as it stands (made, put back or reopened). */
	dueAt: number;
	/** When the first of them ended. */
	endedAt: number;
	/** When the current attempt of the first running one began. */
	runningAt: number | null;
}

export interface MemoryAccountFacts {
	userId: string;
	name: string | null;
	email: string;
	memoryEnabled: boolean;
	/** Null: the person has no Memory account. */
	authority: string | null;
	lifecycle: string | null;
	/** When the Memory account was made. */
	createdAt: number | null;
	offSince: number | null;
	erasingSince: number | null;
	lane: MemoryAccountHealth["lane"];
	pausedAt: number | null;
	/** When the worker last had the lane. */
	seenAt: number | null;
}

const flag = (condition: SQL) => sql`coalesce((${condition}), 0)`;

/**
 * Every job that is not over, one row each, for one account or for all: queued,
 * running and failed ones, and cancelled actions, which may leave something in
 * Hindsight. An erased bank's cleanup belongs to a tenant and not to a person,
 * so it is found through the account; its `owner` is null once the account is
 * gone. Only flags are taken out of JSON columns and out of the message's row.
 */
function openJobs(now: number, userId: string | null): SQL {
	const soon = Math.floor((now + MEMORY_HEALTH_LIMITS.dueSoonMs) / 1000);
	const json = (column: SQL, path: string) =>
		sql`CASE WHEN json_valid(${column}) THEN json_extract(${column}, ${`$.${path}`}) END`;
	const own =
		userId === null
			? sql``
			: sql`AND (j.user_id = ${userId}
				OR j.user_id = (SELECT tenant_id FROM memory_accounts WHERE user_id = ${userId}))`;
	return sql`
		WITH held(job_id) AS (
			SELECT DISTINCT substr(r.event_id, 12, instr(substr(r.event_id, 12), ':') - 1)
			FROM memory_accounts holder
			JOIN memory_banks hb ON hb.user_id = holder.user_id AND hb.epoch = holder.epoch
			JOIN memory_source_revisions r ON r.bank_id = hb.id AND r.state = 'repair_held'
			WHERE r.native_submitted = 1 AND r.event_id LIKE 'dependency:%'
		)
		SELECT
			j.id AS id,
			CASE WHEN j.kind = 'cleanup' THEN coalesce(tenant.user_id, account.user_id)
				ELSE j.user_id END AS owner,
			j.bank_id AS bankId,
			j.kind AS kind,
			j.status AS status,
			j.error_code AS code,
			action.kind AS actionKind,
			coalesce(action.cleanup_pending, 0) AS cleanupPending,
			source.state AS sourceState,
			coalesce(source.native_submitted, 0) AS sent,
			${flag(sql`source.id IS NULL OR (source.native_submitted = 0
				AND source.native_acknowledged = 0 AND source.accepted_generation IS NULL)`)} AS neverSent,
			${flag(sql`j.kind = 'cleanup' OR (j.epoch = account.epoch
				AND coalesce(bank.status, '') <> 'retired')`)} AS current,
			${flag(sql`source.control_revision = account.control_revision`)} AS consented,
			CASE WHEN j.kind = 'source' AND j.status = 'failed' AND source.native_submitted = 0
				AND source.state IN ('pending', 'staged')
				AND coalesce(j.error_code, '') <> ${UNPUBLISHED_CHAT_FACTS}
				THEN ${flag(sql`(${json(sql`source.context`, RETAIN_RESENT_FROM)}) IS NOT NULL`)}
				ELSE 0 END AS setAside,
			${flag(sql`(${json(sql`j.retry_state_json`, REPAIR_TRY_FIELD)}) NOT IN (0, '')`)} AS repairTried,
			${flag(sql`note.id IS NOT NULL`)} AS holdsNote,
			${flag(sql`held.job_id IS NOT NULL`)} AS holdsReplacements,
			${flag(sql`j.kind = 'source_cleanup' AND j.status = 'queued' AND j.run_after > ${soon}`)} AS reserved,
			j.created_at AS createdAt,
			max(j.updated_at, coalesce(j.run_after, 0)) AS dueAt,
			coalesce(j.completed_at, j.updated_at) AS endedAt,
			attempt.claimed_at AS runningAt,
			j.started_at AS startedAt,
			j.run_after AS runAfter,
			j.attempt_count AS attemptCount,
			${json(sql`j.retry_state_json`, "waits")} AS uncounted
		FROM memory_delivery_jobs j
		LEFT JOIN memory_accounts account ON account.user_id = j.user_id
		LEFT JOIN memory_accounts tenant ON j.kind = 'cleanup' AND tenant.tenant_id = j.user_id
		LEFT JOIN memory_banks bank ON bank.id = j.bank_id
		LEFT JOIN memory_source_revisions source ON source.id = j.source_id
		LEFT JOIN memory_actions action ON action.id = j.action_id
		LEFT JOIN memory_source_revisions note ON j.kind = 'action'
			AND note.user_id = j.user_id AND note.event_id = 'manual:' || j.action_id
			AND note.native_submitted = 1 AND note.state IN ('pending', 'staged')
		LEFT JOIN held ON held.job_id = j.id
		LEFT JOIN memory_delivery_attempts attempt ON j.status = 'running'
			AND attempt.id = j.current_attempt_id
		WHERE (j.status IN ('queued', 'running', 'failed')
			OR (j.status = 'cancelled' AND j.kind = 'action')) ${own}`;
}

/** The columns of `openJobs` that are facts: what equal jobs are grouped by. */
const FACT_COLUMNS = sql.raw(
	"owner, bankId, kind, status, code, actionKind, cleanupPending, sourceState, sent, neverSent, current, consented, setAside, repairTried, holdsNote, holdsReplacements, reserved",
);

type Flags =
	| "cleanupPending"
	| "sent"
	| "neverSent"
	| "current"
	| "consented"
	| "setAside"
	| "repairTried"
	| "holdsNote"
	| "holdsReplacements"
	| "reserved";
/** A row as SQLite gives it: flags are 0 or 1, times are seconds. */
type FactRow = Omit<MemoryJobFacts, Flags> &
	Record<Flags, number> & { owner: string | null };

function factsOf(row: FactRow): MemoryJobFacts {
	return {
		bankId: row.bankId,
		kind: row.kind,
		status: row.status,
		code: row.code,
		actionKind: row.actionKind,
		cleanupPending: row.cleanupPending === 1,
		sourceState: row.sourceState,
		sent: row.sent === 1,
		neverSent: row.neverSent === 1,
		current: row.current === 1,
		consented: row.consented === 1,
		setAside: row.setAside === 1,
		repairTried: row.repairTried === 1,
		holdsNote: row.holdsNote === 1,
		holdsReplacements: row.holdsReplacements === 1,
		reserved: row.reserved === 1,
	};
}

type Reader = Pick<Tx, "all">;

/** Everybody's open jobs, counted by what is known of them. Null: an erased account's. */
function readJobGroups(
	reader: Reader,
	now: number,
	userId: string | null,
): Map<string | null, MemoryJobGroup[]> {
	type Row = FactRow & {
		count: number;
		createdAt: number;
		dueAt: number;
		endedAt: number;
		runningAt: number | null;
	};
	const groups = new Map<string | null, MemoryJobGroup[]>();
	for (const row of reader.all<Row>(sql`
		SELECT ${FACT_COLUMNS}, count(*) AS count, min(createdAt) AS createdAt,
			min(dueAt) AS dueAt, min(endedAt) AS endedAt, min(runningAt) AS runningAt
		FROM (${openJobs(now, userId)}) GROUP BY ${FACT_COLUMNS}`)) {
		const of = groups.get(row.owner) ?? [];
		of.push({
			...factsOf(row),
			count: row.count,
			createdAt: row.createdAt * 1000,
			dueAt: row.dueAt * 1000,
			endedAt: row.endedAt * 1000,
			runningAt: row.runningAt === null ? null : row.runningAt * 1000,
		});
		groups.set(row.owner, of);
	}
	return groups;
}

export interface MemoryJob extends MemoryJobFacts {
	id: string;
	createdAt: number;
	endedAt: number;
	startedAt: number | null;
	runningAt: number | null;
	runAfter: number | null;
	/** Real tries: an attempt that only waited, or was lost for free, is not one. */
	attempts: number;
}

function readJobRows(
	reader: Reader,
	now: number,
	userId: string,
	only: SQL = sql``,
): MemoryJob[] {
	type Row = FactRow &
		Omit<MemoryJob, keyof MemoryJobFacts | "attempts"> & {
			attemptCount: number;
			uncounted: number | null;
		};
	const ms = (seconds: number | null) =>
		seconds === null ? null : seconds * 1000;
	return reader
		.all<Row>(
			sql`SELECT * FROM (${openJobs(now, userId)}) ${only} ORDER BY createdAt, id`,
		)
		.map((row) => ({
			...factsOf(row),
			id: row.id,
			createdAt: row.createdAt * 1000,
			endedAt: row.endedAt * 1000,
			startedAt: ms(row.startedAt),
			runningAt: ms(row.runningAt),
			runAfter: ms(row.runAfter),
			attempts: row.attemptCount
				? countedDeliveryAttempt(
						{ retryState: JSON.stringify({ waits: row.uncounted }) },
						row.attemptCount,
					)
				: 0,
		}));
}

/**
 * One account's open jobs, one by one and oldest first, for an action to decide
 * about inside its own write (pass its `tx`).
 */
export function readMemoryJobs(
	userId: string,
	reader: Reader = db,
): MemoryJob[] {
	return readJobRows(reader, Date.now(), userId);
}

const iso = (ms: number | null) =>
	ms === null ? null : new Date(ms).toISOString();

/** A release is a commit's name (`RELEASE_SHA` in scripts/deploy.sh). */
const RELEASE = /^[0-9a-f]{7,64}$/;

/** One account, or everyone but the row that keeps deleted people's shared files. */
export function readMemoryAccounts(
	reader: Pick<Tx, "select"> = db,
	userId: string | null = null,
	worker: WorkerStatus = readWorkerStatus(),
): MemoryAccountFacts[] {
	const lanes = new Map(worker.lanes.map((lane) => [lane.userId, lane]));
	return reader
		.select({
			userId: users.id,
			name: users.name,
			email: users.email,
			memoryEnabled: users.memoryEnabled,
			authority: memoryAccounts.authority,
			lifecycle: memoryAccounts.lifecycleState,
			createdAt: memoryAccounts.createdAt,
			offSince: memoryControlIntervals.startedAt,
			erasingSince: memoryResetGenerations.advancedAt,
		})
		.from(users)
		.leftJoin(memoryAccounts, eq(memoryAccounts.userId, users.id))
		.leftJoin(
			memoryResetGenerations,
			eq(memoryResetGenerations.userId, users.id),
		)
		.leftJoin(
			memoryControlIntervals,
			and(
				eq(memoryControlIntervals.userId, users.id),
				eq(memoryControlIntervals.enabled, false),
				isNull(memoryControlIntervals.endedAt),
			),
		)
		.where(
			userId === null
				? ne(users.id, DETACHED_SHARED_CONTENT_OWNER_ID)
				: and(
						eq(users.id, userId),
						ne(users.id, DETACHED_SHARED_CONTENT_OWNER_ID),
					),
		)
		.orderBy(asc(users.id))
		.all()
		.filter((row, index, all) => row.userId !== all[index - 1]?.userId)
		.map((row) => {
			const lane = lanes.get(row.userId);
			const seenAt = lane?.seenAt?.getTime() ?? null;
			const pausedAt = lane?.pausedAt?.getTime() ?? null;
			const { workerId = null, release = null } = lane ?? {};
			return {
				...row,
				createdAt: row.createdAt?.getTime() ?? null,
				offSince: row.offSince?.getTime() ?? null,
				erasingSince: row.erasingSince?.getTime() ?? null,
				seenAt,
				pausedAt,
				lane:
					seenAt === null && pausedAt === null
						? null
						: {
								workerId: parseWorkerId(workerId)?.raw ?? null,
								release: release && RELEASE.test(release) ? release : null,
								seenAt: iso(seenAt),
								pausedAt: iso(pausedAt),
							},
			};
		});
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** The worker serves this account: on Hindsight, and not being deleted. */
function served(account: MemoryAccountFacts): boolean {
	return account.authority === "hindsight" && account.lifecycle === "active";
}

/** Something new may be learned: served, and the person has Memory on. */
function learns(account: MemoryAccountFacts): boolean {
	return served(account) && account.memoryEnabled;
}

/** A chat's message that is still to be learned. */
function wantedChat(job: MemoryJobFacts): boolean {
	return (
		job.kind === "source" &&
		(job.sourceState === "pending" || job.sourceState === "staged")
	);
}

function isRemoval(job: MemoryJobFacts): boolean {
	return job.kind === "action" && job.actionKind === "remove";
}

/** The person took something back. It goes on whatever else is switched off. */
function isDeletion(job: MemoryJobFacts): boolean {
	return (
		job.kind === "cleanup" || job.kind === "source_cleanup" || isRemoval(job)
	);
}

/** It ended, and still has something unpublished in Hindsight that is not a chat's. */
function heldWriting(job: MemoryJobFacts): boolean {
	return (
		(job.status === "failed" || job.status === "cancelled") &&
		(job.holdsNote || job.holdsReplacements)
	);
}

const COUNTED_KINDS: ReadonlySet<string> = new Set([
	"source",
	"source_cleanup",
	"action",
	"provision",
	"quarantine_extract",
	"cleanup",
	REPAIR_KIND,
]);

/**
 * Whether a job can still change somebody's Memory: the Memory page's own rule
 * (`memoryBankStatus` in native-read.ts; a test holds the two together), with
 * what only an administrator is told on top: repairs, an erased bank's cleanup,
 * an ended action whose writes still hold up the bank, and work put off to a
 * later time.
 */
export function matters(job: MemoryJobFacts): boolean {
	if (!COUNTED_KINDS.has(job.kind) || !job.current) return false;
	if (job.kind === "source" && !wantedChat(job)) return false;
	if (job.status === "queued") return !job.reserved;
	if (job.status === "running") return true;
	if (job.kind === "action") return job.cleanupPending || heldWriting(job);
	return job.status === "failed";
}

/** The account's jobs that count: only deletions, where nothing may be learned. */
function countedJobs<J extends MemoryJobFacts>(
	account: MemoryAccountFacts,
	jobs: readonly J[],
): J[] {
	return jobs.filter(
		(job) => matters(job) && (learns(account) || isDeletion(job)),
	);
}

const ended = (job: MemoryJobFacts) =>
	job.status === "failed" || job.status === "cancelled";

/** The banks a repair is queued or running for. */
export function repairingBanks(
	jobs: readonly MemoryJobFacts[],
): ReadonlySet<string> {
	return new Set(
		jobs
			.filter(
				(job) =>
					job.kind === REPAIR_KIND &&
					(job.status === "queued" || job.status === "running"),
			)
			.map((job) => job.bankId),
	);
}

/**
 * Retry: every failed chat the person still wants learned, whatever its code,
 * and the failed job that owns a note or a replacement the bank is held up by.
 * In a blocked bank the repair decides the order.
 */
export function canRetry(
	account: MemoryAccountFacts,
	job: MemoryJobFacts,
): boolean {
	return (
		learns(account) &&
		job.current &&
		job.status === "failed" &&
		((wantedChat(job) && job.consented) || heldWriting(job))
	);
}

/**
 * Repair: takes a failed chat's facts out of Hindsight, so only a chat that was
 * sent. Never a person's note, never a chat that holds other, accepted chats,
 * and not while a repair of the bank is under way.
 */
export function canRepair(
	account: MemoryAccountFacts,
	job: MemoryJobFacts,
	repairing: ReadonlySet<string>,
): boolean {
	return (
		canRetry(account, job) &&
		wantedChat(job) &&
		job.sent &&
		!job.holdsReplacements &&
		!repairing.has(job.bankId)
	);
}

/** Clear: the queued job of a chat that is gone and never reached Hindsight. Never a deletion or an edit. */
export function canClear(job: MemoryJobFacts): boolean {
	return (
		job.kind === "source" &&
		job.status === "queued" &&
		job.neverSent &&
		(job.sourceState === null || job.sourceState === "revoked")
	);
}

/** Pause and Resume are the worker's lane, never the person's own Memory switch. */
export function canPause(account: MemoryAccountFacts): boolean {
	return served(account) && account.pausedAt === null;
}
export function canResume(account: MemoryAccountFacts): boolean {
	return account.pausedAt !== null;
}

function actionsFor(
	account: MemoryAccountFacts,
	jobs: readonly MemoryJobGroup[],
): MemoryAccountActions {
	const repairing = repairingBanks(jobs);
	const count = (applies: (job: MemoryJobGroup) => boolean) =>
		total(jobs.filter(applies));
	return {
		retry: count((job) => canRetry(account, job)),
		repair: count((job) => canRepair(account, job, repairing)),
		clear: count(canClear),
		pause: canPause(account),
		resume: canResume(account),
	};
}

/** Everything a state is decided from. */
export interface MemoryAccountSituation {
	now: number;
	account: MemoryAccountFacts;
	/** `countedJobs` only. */
	jobs: readonly MemoryJobGroup[];
	/** The worker is switched on, and nothing holds it. */
	workerOn: boolean;
	draining: boolean;
	/** When an attempt of any of the account's jobs last began or ended. */
	movedAt: number | null;
	/** When repair set aside the chat that made it stop, in the last day. */
	setAsidesAt: number | null;
}

interface Finding {
	since: number | null;
	reason?: MemoryAccountReason;
}

const total = (jobs: readonly MemoryJobGroup[]) =>
	jobs.reduce((sum, job) => sum + job.count, 0);

/** The earliest of one time over some jobs, as a finding; none, nothing found. */
function first(
	jobs: readonly MemoryJobGroup[],
	time: "createdAt" | "dueAt" | "endedAt" | "runningAt",
	reason?: MemoryAccountReason,
): Finding | null {
	if (!jobs.length) return null;
	const times = jobs.flatMap((job) => job[time] ?? []);
	return { since: times.length ? Math.min(...times) : null, reason };
}

/** Still waiting for its turn, as far as the account's own lane goes. */
const waits = (job: MemoryJobFacts) => job.status === "queued";

/**
 * The states, each with what makes it true. The first that holds, in the order
 * of `MEMORY_ACCOUNT_STATES`, is the account's. `attention` says whether an
 * administrator is asked to look: not for what repairs itself, for what a person
 * or an administrator chose, nor for a chat already set aside, which holds
 * nothing up and may well be refused again.
 */
const STATE_RULES: Readonly<
	Record<
		MemoryAccountState,
		{
			attention: boolean;
			when: (situation: MemoryAccountSituation) => Finding | null;
		}
	>
> = {
	needs_look: {
		attention: true,
		when: ({ jobs, setAsidesAt }) =>
			first(
				// Repair tries a chat with replacements once more first. Publication
				// leaves out all that a Remove holds, so a Remove blocks nobody.
				jobs.filter(
					(job) =>
						heldWriting(job) &&
						!isRemoval(job) &&
						(job.kind !== "source" || job.repairTried),
				),
				"endedAt",
				"blocked_for_good",
			) ??
			(setAsidesAt === null
				? null
				: { since: setAsidesAt, reason: "repeated_set_asides" }) ??
			first(
				jobs.filter((job) => isDeletion(job) && ended(job)),
				"endedAt",
				"deletion_failed",
			),
	},
	worker_missing: {
		attention: true,
		when: ({ account, workerOn, now }) => {
			// An account made a moment ago gets its lane at the next tick.
			const since = account.seenAt ?? account.createdAt;
			return learns(account) &&
				workerOn &&
				now - (since ?? 0) > MEMORY_HEALTH_LIMITS.workerSeenMs
				? { since }
				: null;
		},
	},
	stuck: {
		attention: true,
		when: ({ account, jobs, workerOn, draining, movedAt, now }) => {
			const long = jobs.filter(
				(job) =>
					job.runningAt !== null &&
					now - job.runningAt > MEMORY_HEALTH_LIMITS.runningMs,
			);
			if (long.length) return first(long, "runningAt", "running_too_long");
			if (!workerOn || draining || jobs.some((job) => job.status === "running"))
				return null;
			// A pause holds the account's own jobs; an erased bank's cleanup is
			// its tenant's, and goes on.
			const due = first(
				jobs.filter(
					(job) =>
						waits(job) && (account.pausedAt === null || job.kind === "cleanup"),
				),
				"dueAt",
			);
			if (due?.since == null) return null;
			const since = Math.max(due.since, movedAt ?? 0);
			return now - since > MEMORY_HEALTH_LIMITS.idleMs
				? { since, reason: "waiting_too_long" }
				: null;
		},
	},
	failed: {
		attention: true,
		when: ({ jobs }) => {
			// A repair under way is about its bank's sent chats and those behind them.
			const repairing = repairingBanks(jobs);
			const failed = jobs.filter(
				(job) =>
					ended(job) &&
					!job.setAside &&
					!(
						job.kind === "source" &&
						repairing.has(job.bankId) &&
						(job.sent || job.code === UNPUBLISHED_CHAT_FACTS)
					),
			);
			return first(
				failed,
				"endedAt",
				failed.some((job) => job.code === UNPUBLISHED_CHAT_FACTS)
					? "blocked"
					: undefined,
			);
		},
	},
	set_aside: {
		attention: false,
		when: ({ jobs }) =>
			first(
				jobs.filter((job) => job.setAside),
				"endedAt",
			),
	},
	repairing: {
		attention: false,
		when: ({ jobs }) =>
			first(
				jobs.filter(
					(job) =>
						!ended(job) &&
						(job.kind === REPAIR_KIND ||
							(job.kind === "source" && job.repairTried)),
				),
				"dueAt",
			),
	},
	paused: {
		attention: false,
		// With Memory off it matters only while a deletion waits behind it.
		when: ({ account, jobs }) =>
			served(account) &&
			account.pausedAt !== null &&
			(account.memoryEnabled || jobs.length > 0)
				? { since: account.pausedAt }
				: null,
	},
	learning: {
		attention: false,
		when: ({ account, jobs }) =>
			learns(account)
				? first(
						jobs.filter((job) => job.status === "running"),
						"runningAt",
					)
				: null,
	},
	waiting: {
		attention: false,
		when: ({ account, jobs }) =>
			learns(account) ? first(jobs.filter(waits), "createdAt") : null,
	},
	off: {
		attention: false,
		when: ({ account }) =>
			served(account) && !account.memoryEnabled
				? { since: account.offSince }
				: null,
	},
	erasing: {
		attention: false,
		when: ({ account }) =>
			account.lifecycle !== null && account.lifecycle !== "active"
				? { since: account.erasingSince }
				: null,
	},
	not_on_hindsight: {
		attention: false,
		when: ({ account }) =>
			account.authority === "hindsight" ? null : { since: null },
	},
	healthy: { attention: false, when: () => ({ since: null }) },
};

export function memoryAccountState(situation: MemoryAccountSituation): {
	state: MemoryAccountState;
	reason: MemoryAccountReason | null;
	needsAttention: boolean;
	since: number | null;
} {
	for (const state of MEMORY_ACCOUNT_STATES) {
		const rule = STATE_RULES[state];
		const found = rule.when(situation);
		if (found)
			return {
				state,
				reason: found.reason ?? null,
				needsAttention: rule.attention,
				since: found.since,
			};
	}
	// `healthy` always holds, so the loop has answered; this is for the compiler.
	return {
		state: "healthy",
		reason: null,
		needsAttention: false,
		since: null,
	};
}

// ---------------------------------------------------------------------------
// The read models
// ---------------------------------------------------------------------------

interface Movement {
	learnedAt: number | null;
	movedAt: number | null;
}

/** When each owner (a person, or a tenant's cleanups) last learned and last had anything run. */
function readMovement(userId: string | null): Map<string, Movement> {
	const rows = db.all<{
		owner: string;
		learnedAt: number | null;
		movedAt: number | null;
	}>(sql`
		SELECT user_id AS owner,
			max(CASE WHEN kind = 'source' AND status = 'succeeded' THEN completed_at END) AS learnedAt,
			max(CASE WHEN attempt_count > 0 AND status <> 'cancelled' THEN updated_at END) AS movedAt
		FROM memory_delivery_jobs
		${userId === null ? sql`` : sql`WHERE user_id = ${userId}`}
		GROUP BY user_id`);
	return new Map(
		rows.map((row) => [
			row.owner,
			{
				learnedAt: row.learnedAt === null ? null : row.learnedAt * 1000,
				movedAt: row.movedAt === null ? null : row.movedAt * 1000,
			},
		]),
	);
}

/**
 * The people one of whose banks had so many chats set aside in a day that repair
 * stopped. A repair that found nothing left to do settled nothing and is not
 * counted (`setAsideToday` in bank-repair-rules.ts).
 */
function readRepeatedSetAsides(
	now: number,
	userId: string | null,
): Map<string, number> {
	const from = Math.floor((now - MEMORY_HEALTH_LIMITS.setAsideWindowMs) / 1000);
	const rows = db.all<{ owner: string; at: number }>(sql`
		SELECT j.user_id AS owner, max(j.completed_at) AS at
		FROM memory_delivery_jobs j
		WHERE j.kind = ${REPAIR_KIND} AND j.status = 'succeeded'
			AND j.cleanup_settled = 1 AND j.completed_at >= ${from}
			${userId === null ? sql`` : sql`AND j.user_id = ${userId}`}
		GROUP BY j.user_id, j.bank_id
		HAVING count(*) >= ${MEMORY_HEALTH_LIMITS.setAsides}`);
	const latest = new Map<string, number>();
	for (const { owner, at } of rows)
		latest.set(owner, Math.max(latest.get(owner) ?? 0, at * 1000));
	return latest;
}

interface Read {
	now: number;
	worker: WorkerStatus;
	health: MemoryAccountHealth[];
	/** The open jobs of accounts that no longer exist. */
	orphans: MemoryJobGroup[];
	groups: Map<string | null, MemoryJobGroup[]>;
	facts: Map<string, MemoryAccountFacts>;
}

/** Five reads, whatever the number of accounts and jobs. */
function readHealth(userId: string | null): Read {
	const now = Date.now();
	const worker = readWorkerStatus();
	const accounts = readMemoryAccounts(db, userId, worker);
	const groups = readJobGroups(db, now, userId);
	const movement = readMovement(userId);
	const setAsides = readRepeatedSetAsides(now, userId);
	const health = accounts.map((account): MemoryAccountHealth => {
		const all = groups.get(account.userId) ?? [];
		const jobs = countedJobs(account, all);
		const moved = movement.get(account.userId);
		const { state, reason, needsAttention, since } = memoryAccountState({
			now,
			account,
			jobs,
			workerOn: worker.workerEnabled,
			draining: worker.draining,
			movedAt: moved?.movedAt ?? null,
			setAsidesAt: learns(account)
				? (setAsides.get(account.userId) ?? null)
				: null,
		});
		const waiting = jobs.filter(waits);
		return {
			userId: account.userId,
			name: account.name,
			email: account.email,
			state,
			reason,
			needsAttention,
			since: iso(since),
			lastLearnedAt: iso(moved?.learnedAt ?? null),
			counts: {
				waiting: total(waiting),
				failed: total(jobs.filter((job) => ended(job) && !job.setAside)),
				setAside: total(jobs.filter((job) => job.setAside)),
			},
			oldestWaitingAt: iso(first(waiting, "createdAt")?.since ?? null),
			lane: account.lane,
			actions: actionsFor(account, all),
		};
	});
	return {
		now,
		worker,
		health,
		orphans: groups.get(null) ?? [],
		groups,
		facts: new Map(accounts.map((account) => [account.userId, account])),
	};
}

function overallOf({ worker, health, orphans }: Read): MemoryHealthOverall {
	const config = getConfig();
	const sum = (count: (account: MemoryAccountHealth) => number) =>
		health.reduce((all, account) => all + count(account), 0);
	return {
		needsAttention: sum((account) => (account.needsAttention ? 1 : 0)),
		waiting: sum((account) => account.counts.waiting),
		failed: sum((account) => account.counts.failed),
		setAside: sum((account) => account.counts.setAside),
		// ISO strings of one form sort as the times they are.
		oldestWaitingAt:
			health.flatMap((account) => account.oldestWaitingAt ?? []).sort()[0] ??
			null,
		worker: {
			on: config.hindsightWorkerEnabled,
			restoreHold: config.hindsightRestoreHold,
			draining: worker.draining,
		},
		deletedAccounts: {
			waiting: total(orphans.filter((job) => !ended(job))),
			failed: total(orphans.filter(ended)),
		},
	};
}

/** Everybody's Memory at a glance, worst first. */
export function readMemoryHealth(): MemoryHealthReport {
	const read = readHealth(null);
	const place = (account: MemoryAccountHealth) =>
		MEMORY_ACCOUNT_STATES.indexOf(account.state);
	return {
		generatedAt: new Date(read.now).toISOString(),
		overall: overallOf(read),
		accounts: read.health.sort(
			(a, b) =>
				place(a) - place(b) ||
				(a.since ?? "9").localeCompare(b.since ?? "9") ||
				(a.name ?? a.email).localeCompare(b.name ?? b.email),
		),
	};
}

function problemKind(job: MemoryJobFacts): MemoryProblemKind {
	switch (job.kind) {
		case "cleanup":
		case "source_cleanup":
			return "cleanup";
		case "provision":
			return "bank_setup";
		case REPAIR_KIND:
			return "repair";
		case "action":
			return job.actionKind === "remove"
				? "removal"
				: job.actionKind === "add"
					? "note"
					: "edit";
		default:
			return "chat";
	}
}

/**
 * What a counted job is as a problem. Null: it is none; waiting for a turn or
 * for Hindsight is normal.
 */
function problemStatus(
	job: MemoryJob,
	now: number,
): MemoryProblem["status"] | null {
	if (job.setAside) return "set_aside";
	if (ended(job)) return "failed";
	if (job.status === "running")
		return job.runningAt !== null &&
			now - job.runningAt > MEMORY_HEALTH_LIMITS.runningMs
			? "running_too_long"
			: null;
	if (job.code !== null)
		return Object.hasOwn(NATIVE_WAIT_CODES, job.code) ? null : "retrying";
	// Reopened to be tried again, by repair or at a later time.
	return job.repairTried ||
		(job.attempts > 0 && job.runAfter !== null && job.runAfter > now)
		? "retrying"
		: null;
}

/** One account and its problems one by one, or null when there is no such account. */
export function readMemoryAccountHealth(
	userId: string,
): MemoryAccountDetail | null {
	const read = readHealth(userId);
	const [account] = read.health;
	const facts = read.facts.get(userId);
	if (!account || !facts) return null;
	const problems = countedJobs(
		facts,
		// Never tried and only waiting for its turn is no problem, and there can
		// be thousands of those.
		readJobRows(
			db,
			read.now,
			userId,
			sql`WHERE NOT (status = 'queued' AND code IS NULL AND attemptCount = 0)`,
		),
	)
		.flatMap((job): MemoryProblem[] => {
			const status = problemStatus(job, read.now);
			if (!status) return [];
			return [
				{
					jobId: job.id,
					kind: problemKind(job),
					status,
					...describeMemoryCode(job.code),
					attempts: job.attempts,
					since: iso(
						status === "running_too_long"
							? job.runningAt
							: status === "retrying"
								? (job.startedAt ?? job.createdAt)
								: job.endedAt,
					),
					retryable: canRetry(facts, job),
					nextTryAt:
						job.runAfter !== null && job.runAfter > read.now
							? iso(job.runAfter)
							: null,
				},
			];
		})
		.sort((a, b) => (a.since ?? "").localeCompare(b.since ?? ""));
	return {
		account,
		problems: problems.slice(0, PROBLEMS_SHOWN),
		problemsTotal: problems.length,
	};
}
