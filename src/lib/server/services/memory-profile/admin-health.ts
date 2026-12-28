// The administrator's view of everybody's Memory: one state per account, why,
// since when, and what can be done about it.
//
// Read from the rows each time and never stored. The reads take counts, times,
// ids, flags and closed-list words out of the database and nothing else: no
// text a person wrote, no title, no error message, no tenant, address or key.
// A code or a worker id is passed on only in the shape the app writes.
//
// What an administrator may do (`actions`, a problem's `retryable`) is not
// worked out here: `readRepairOutlook` (bank-retry-rules.ts) names the jobs, and
// `admin-health-actions.ts` acts on that same answer, so what is offered and
// what is done are one thing. It is asked only for the people something failed
// for; everything else is read for everybody at once.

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
	MemoryWaitCause,
} from "$lib/memory-health-types";
import { MEMORY_ACCOUNT_STATES } from "$lib/memory-health-types";
import { getConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryControlIntervals,
	memoryMigrationManifests,
	memoryResetGenerations,
	users,
} from "$lib/server/db/schema";
import { DETACHED_SHARED_CONTENT_OWNER_ID } from "../account-lifecycle";
import type { Tx } from "../jobs/types";
import { parseWorkerId } from "../jobs/worker-identity";
import { WILL_NOT_LEAVE } from "./action-way-out";
import { describeMemoryCode } from "./admin-health-codes";
import { LONG_OUTAGE_REOPENS } from "./bank-repair-rules";
import { peopleWithFailures, readRepairOutlook } from "./bank-retry-rules";
import { deadDeliveries } from "./dead-deliveries";
import { deletionsGoingOn, WAITS_FOR_MEMORY } from "./deletion-retry";
import {
	BANK_BUSY_WAITING,
	BANK_REPAIR_WAITING,
	countedDeliveryAttempt,
	NATIVE_WAIT_CODES,
	UNPUBLISHED_CHAT_FACTS,
} from "./delivery-policy";
import { readForgotten } from "./forgotten-messages";
import { hindsightAwayDuringTries } from "./hindsight-evidence";
import { RETAIN_RESENT_FROM } from "./revisions";
import {
	readWorkerStatus,
	WORKER_SEEN_MS,
	type WorkerStatus,
} from "./worker-lanes";

const MINUTE = 60_000;
/**
 * The limits of "too long". A real attempt takes minutes (the longest of
 * December 2026 took 6.5), and hands itself back every five while Hindsight
 * works; a wait in all ends within an hour and a half (`getMemoryNativeWaits`).
 */
export const MEMORY_HEALTH_LIMITS = {
	/** A cleanup due later than this is held in reserve: `memoryBankStatus`'s rule. */
	dueSoonMs: 5 * MINUTE,
	workerSeenMs: WORKER_SEEN_MS,
	runningMs: 45 * MINUTE,
	/** With work due and nothing of the account moving, for one deletion in all, or with Hindsight doing nothing: its turn comes far sooner. */
	idleMs: 120 * MINUTE,
	/** A move to Hindsight that begins or does something is given this long for its next step. */
	movingMs: 30 * MINUTE,
	/** A pause that holds something up is somebody's choice for so long, and then forgotten. */
	pausedMs: 24 * 60 * MINUTE,
	/** So many of one person's chats left out, over whatever time, are no accident. */
	manySetAside: 3,
	/** So many set aside in one bank within the window, and repair stops (bank-repair.ts). */
	setAsides: 3,
	setAsideWindowMs: 24 * 60 * MINUTE,
} as const;

/** The job that takes one chat out of a blocked bank. Read by name: a release without it has no such row. */
const REPAIR_KIND = "bank_repair";
/** What `retry_state_json` says that repair already did with a job (`RepairTries`). Missing: nothing. */
const REPAIR_TRY_FIELD = "repair.tried";
const REPAIR_OUTAGES_FIELD = "repair.outages";
/** All of them: a person's Retry sets them back to nothing. */
const REPAIR_FIELDS = [
	REPAIR_TRY_FIELD,
	REPAIR_OUTAGES_FIELD,
	"repair.proven",
	"repair.tests",
	"repair.alone",
];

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
	/** Of the account's current Memory: its epoch, and not of a deleted project. */
	current: boolean;
	/** Repair took it out of Hindsight and left it to be retried by hand. */
	setAside: boolean;
	repairTried: boolean;
	/** Retry takes it up now. */
	retryNow: boolean;
	/** Repair takes it out of Hindsight now. */
	repairNow: boolean;
	/** Clear cancels it. */
	clearNow: boolean;
	/** It ended, holds its bank up, and nothing but a person ends that. */
	blocks: boolean;
	/** It ended, and is taken up again without anybody's help. */
	goesOn: boolean;
	/** Hindsight has been out of reach for it for hours. */
	longOutage: boolean;
	/** A failed repair of a chat that needs none any more. */
	moot: boolean;
	/** A deletion asked for over `idleMs` ago, queued, running, or tried again by itself. */
	lateDeletion: boolean;
	/** The same of an Edit that ended half done and is tried again by itself. */
	lateEdit: boolean;
	/**
	 * First tried over `idleMs` ago, not over, and nothing self-repair is at: a
	 * person's Retry put it back. One that repair had set aside held nobody up.
	 */
	unfinished: boolean;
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
	/** When the first of them was first tried, however often it was put back since. */
	startedAt: number | null;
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
	/** When its move to Hindsight was last begun. */
	moveBegunAt: number | null;
	offSince: number | null;
	erasingSince: number | null;
	lane: MemoryAccountHealth["lane"];
	pausedAt: number | null;
	/** When the worker last had the lane. */
	seenAt: number | null;
	/**
	 * Since when its work could be done without a break: the lane made or
	 * resumed, or the worker back after it was off or away. Idle time counts
	 * from here at the earliest.
	 */
	openSince: number;
}

/** One value out of a JSON column that may be damaged. */
const json = (column: SQL, path: string) =>
	sql`CASE WHEN json_valid(${column}) THEN json_extract(${column}, ${`$.${path}`}) END`;

/** The chat a repair is about, by the repair's request id (`nextRepairRequestId`). */
const repairedChat = (repair: SQL) =>
	sql`substr(${repair}.request_id, 13, instr(substr(${repair}.request_id, 13), ':') - 1)`;

/** Repair took the chat out of Hindsight, and its delivery waits for a Retry. */
const setAsideChat = (job: SQL, source: SQL) => sql`(
	${job}.kind = 'source' AND ${job}.status = 'failed'
	AND coalesce(${job}.error_code, '') <> ${UNPUBLISHED_CHAT_FACTS}
	AND ${source}.native_submitted = 0 AND ${source}.state IN ('pending', 'staged')
	AND (${json(sql`${source}.context`, RETAIN_RESENT_FROM)}) IS NOT NULL)`;

const flag = (condition: SQL) => sql`coalesce((${condition}), 0)`;

/** What the repair rules say about people's jobs, by job id. */
interface RepairReading {
	retry: string[];
	repair: string[];
	blocks: string[];
	goesOn: string[];
	/** The people one of whose banks a repair closed. */
	closed: Set<string>;
	/** The people for whom repair would set one more chat aside, but for the day's limit. */
	limited: Set<string>;
	/** Since when, epoch ms, Hindsight has done nothing for these people's chats. */
	hindsightSince: Map<string, number>;
	/** The people with a message that nobody owes: tried again, or tried enough. */
	forgotten: Map<string, NonNullable<MemoryAccountSituation["forgotten"]>>;
}

/**
 * Only for the people something failed for: a handful of queries for each of
 * their banks. An account the rules cannot read (a damaged row) has nothing to
 * offer and goes on by nothing, so its failures show as they stand; the
 * coordinator logs the same bank by its error's class on every tick.
 */
function readRepairs(tx: Tx, userId: string | null): RepairReading {
	const reading: RepairReading = {
		retry: [],
		repair: [],
		blocks: [],
		goesOn: [],
		closed: new Set(),
		limited: new Set(),
		hindsightSince: new Map(),
		forgotten: new Map(),
	};
	const away = (person: string, since: number) =>
		reading.hindsightSince.set(
			person,
			Math.min(since, reading.hindsightSince.get(person) ?? since),
		);
	for (const { userId: person, since } of hindsightAwayDuringTries(tx))
		away(person, since);
	try {
		reading.goesOn.push(...deletionsGoingOn(tx));
	} catch {
		// Then they show as failed, and the tick logs which one it cannot read.
	}
	try {
		const { trying, leftOut, jobIds } = readForgotten(tx, userId);
		reading.goesOn.push(...jobIds);
		for (const person of trying) reading.forgotten.set(person, "trying");
		for (const person of leftOut) reading.forgotten.set(person, "left_out");
	} catch {
		// As above: the tick logs it.
	}
	for (const person of peopleWithFailures(tx, userId)) {
		let outlook: ReturnType<typeof readRepairOutlook>;
		try {
			outlook = readRepairOutlook(tx, person);
		} catch {
			continue;
		}
		const goesOn = new Set([...outlook.goesOn, ...reading.goesOn]);
		reading.retry.push(...outlook.retry.map(({ jobId }) => jobId));
		reading.repair.push(...outlook.repair.map(({ jobId }) => jobId));
		reading.goesOn.push(...outlook.goesOn);
		if (outlook.hindsightSince !== null) away(person, outlook.hindsightSince);
		for (const { why, jobId } of outlook.blockers) {
			if (why === "bank_closed") reading.closed.add(person);
			// The daily limit has a reason of its own, and ends by itself.
			else if (why === "set_aside_limit") reading.limited.add(person);
			else if (jobId && !goesOn.has(jobId)) reading.blocks.push(jobId);
		}
	}
	return reading;
}

/** The jobs `j` of one person, their tenant's included. */
const ofPerson = (userId: string) => sql`(j.user_id = ${userId}
	OR j.user_id = (SELECT tenant_id FROM memory_accounts WHERE user_id = ${userId}))`;

/**
 * Every job that is not over, one row each, for one account or for all: queued,
 * running and failed ones, and the cancelled ones that may leave something in
 * Hindsight. An erased bank's cleanup belongs to a tenant and not to a person,
 * so it is found through the account; its `owner` is null once the account is
 * gone. Only flags are taken out of JSON columns and out of the message's row.
 */
function openJobs(
	now: number,
	userId: string | null,
	repairs: RepairReading,
): SQL {
	const soon = Math.floor((now + MEMORY_HEALTH_LIMITS.dueSoonMs) / 1000);
	const late = Math.floor((now - MEMORY_HEALTH_LIMITS.idleMs) / 1000);
	const named = (ids: string[]) =>
		sql`j.id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`;
	const own = userId === null ? sql`` : sql`AND ${ofPerson(userId)}`;
	const triedByRepair = sql`(${sql.join(
		REPAIR_FIELDS.map((field) =>
			flag(sql`(${json(sql`j.retry_state_json`, field)}) NOT IN (0, '')`),
		),
		sql` OR `,
	)})`;
	return sql`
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
			${flag(sql`j.kind = 'cleanup' OR (j.epoch = account.epoch
				AND coalesce(bank.status, '') <> 'retired')`)} AS current,
			${flag(setAsideChat(sql`j`, sql`source`))} AS setAside,
			${flag(sql`(${json(sql`j.retry_state_json`, REPAIR_TRY_FIELD)}) NOT IN (0, '')`)} AS repairTried,
			${flag(named(repairs.retry))} AS retryNow,
			${flag(named(repairs.repair))} AS repairNow,
			${flag(sql`j.id IN ${deadDeliveries()}`)} AS clearNow,
			${flag(named(repairs.blocks))} AS blocks,
			${flag(named(repairs.goesOn))} AS goesOn,
			${flag(sql`(j.status <> 'failed' OR j.error_code = 'native_unavailable')
				AND (${json(sql`j.retry_state_json`, REPAIR_OUTAGES_FIELD)}) >= ${LONG_OUTAGE_REOPENS}`)} AS longOutage,
			${flag(sql`j.kind = ${REPAIR_KIND} AND j.status = 'failed' AND repaired.id IS NOT NULL
				AND NOT (repaired.native_submitted = 1 AND repaired.state IN ('pending', 'staged'))`)} AS moot,
			${flag(sql`(j.status IN ('queued', 'running') OR ${named(repairs.goesOn)}) AND j.created_at < ${late}
				AND (j.kind IN ('cleanup', 'source_cleanup') OR action.kind = 'remove')`)} AS lateDeletion,
			${flag(sql`action.kind = 'edit' AND j.created_at < ${late} AND (${named(repairs.goesOn)}
				OR (j.status IN ('queued', 'running') AND ${triedByRepair}))`)} AS lateEdit,
			${flag(
				// CASE: SQLite would look for the repair of every job otherwise.
				sql`CASE WHEN j.status IN ('queued', 'running') AND j.started_at < ${late} THEN
				NOT ${triedByRepair}
				AND NOT EXISTS (SELECT 1 FROM memory_delivery_jobs repair
					WHERE repair.user_id = j.user_id AND repair.kind = ${REPAIR_KIND}
						AND repair.status = 'succeeded' AND repair.cleanup_settled = 1
						AND ${repairedChat(sql`repair`)} = j.source_id) END`,
			)} AS unfinished,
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
		LEFT JOIN memory_source_revisions repaired ON j.kind = ${REPAIR_KIND}
			AND repaired.id = ${repairedChat(sql`j`)}
		LEFT JOIN memory_delivery_attempts attempt ON j.status = 'running'
			AND attempt.id = j.current_attempt_id
		WHERE (j.status IN ('queued', 'running', 'failed')
			OR (j.status = 'cancelled' AND (j.kind = 'action' OR ${named(repairs.blocks)}))) ${own}`;
}

/** The columns of `openJobs` that are facts: what equal jobs are grouped by. */
const FACT_COLUMNS = sql.raw(
	"owner, bankId, kind, status, code, actionKind, cleanupPending, sourceState, sent, current, setAside, repairTried, retryNow, repairNow, clearNow, blocks, goesOn, longOutage, moot, lateDeletion, lateEdit, unfinished, reserved",
);

type Flags =
	| "cleanupPending"
	| "sent"
	| "current"
	| "setAside"
	| "repairTried"
	| "retryNow"
	| "repairNow"
	| "clearNow"
	| "blocks"
	| "goesOn"
	| "longOutage"
	| "moot"
	| "lateDeletion"
	| "lateEdit"
	| "unfinished"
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
		current: row.current === 1,
		setAside: row.setAside === 1,
		repairTried: row.repairTried === 1,
		retryNow: row.retryNow === 1,
		repairNow: row.repairNow === 1,
		clearNow: row.clearNow === 1,
		blocks: row.blocks === 1,
		goesOn: row.goesOn === 1,
		longOutage: row.longOutage === 1,
		moot: row.moot === 1,
		lateDeletion: row.lateDeletion === 1,
		lateEdit: row.lateEdit === 1,
		unfinished: row.unfinished === 1,
		reserved: row.reserved === 1,
	};
}

type Reader = Pick<Tx, "all">;

/** Everybody's open jobs, counted by what is known of them. Null: an erased account's. */
function readJobGroups(
	reader: Reader,
	now: number,
	userId: string | null,
	repairs: RepairReading,
): Map<string | null, MemoryJobGroup[]> {
	type Row = FactRow & {
		count: number;
		createdAt: number;
		dueAt: number;
		endedAt: number;
		runningAt: number | null;
		startedAt: number | null;
	};
	const groups = new Map<string | null, MemoryJobGroup[]>();
	for (const row of reader.all<Row>(sql`
		SELECT ${FACT_COLUMNS}, count(*) AS count, min(createdAt) AS createdAt,
			min(dueAt) AS dueAt, min(endedAt) AS endedAt, min(runningAt) AS runningAt,
			min(startedAt) AS startedAt
		FROM (${openJobs(now, userId, repairs)}) GROUP BY ${FACT_COLUMNS}`)) {
		const of = groups.get(row.owner) ?? [];
		of.push({
			...factsOf(row),
			count: row.count,
			createdAt: row.createdAt * 1000,
			dueAt: row.dueAt * 1000,
			endedAt: row.endedAt * 1000,
			runningAt: row.runningAt === null ? null : row.runningAt * 1000,
			startedAt: row.startedAt === null ? null : row.startedAt * 1000,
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
	repairs: RepairReading,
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
			sql`SELECT * FROM (${openJobs(now, userId, repairs)}) ${only} ORDER BY createdAt, id`,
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

/** One account's open jobs, one by one and oldest first. */
export function readMemoryJobs(userId: string): MemoryJob[] {
	return db.transaction((tx) =>
		readJobRows(tx, Date.now(), userId, readRepairs(tx, userId)),
	);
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
			moveBegunAt: sql<
				number | null
			>`(SELECT max(${memoryMigrationManifests.createdAt})
				FROM ${memoryMigrationManifests} WHERE ${memoryMigrationManifests.userId} = ${users.id})`,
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
			const switchedOnAt = worker.switchedOnAt ?? 0;
			const { workerId = null, release = null } = lane ?? {};
			return {
				...row,
				createdAt: row.createdAt?.getTime() ?? null,
				moveBegunAt: row.moveBegunAt === null ? null : row.moveBegunAt * 1000,
				offSince: row.offSince?.getTime() ?? null,
				erasingSince: row.erasingSince?.getTime() ?? null,
				seenAt,
				pausedAt,
				openSince: Math.max(
					lane?.sameSince?.getTime() ?? 0,
					// Switched on after a break, and its first tick is still to come.
					switchedOnAt - (seenAt ?? 0) > MEMORY_HEALTH_LIMITS.workerSeenMs
						? switchedOnAt
						: 0,
				),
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

/** The person's Memory is being deleted (`erasureStates` in delivery-job.ts). */
function erasing(account: MemoryAccountFacts): boolean {
	return account.lifecycle?.startsWith("erasing") ?? false;
}

/**
 * On neither Memory for the time being: its move to Hindsight, or its way back,
 * was begun. Nothing of the person is learned until that ends.
 */
function betweenMemories(account: MemoryAccountFacts): boolean {
	return (
		account.lifecycle === "rollback_blocked" ||
		(account.lifecycle === "active" && account.authority === "preparing")
	);
}

/**
 * The person has Memory on, and Alfy learns nothing of them on Hindsight. Somebody
 * without a Memory account never wrote anything yet: the first message makes one,
 * where new accounts start.
 */
function notOnHindsight(account: MemoryAccountFacts): boolean {
	if (!account.memoryEnabled || erasing(account) || served(account))
		return false;
	return account.authority !== null || !getConfig().hindsightNewAccountsEnabled;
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
	if (!COUNTED_KINDS.has(job.kind) || !job.current || job.moot) return false;
	if (job.blocks) return true;
	if (job.kind === "source" && !wantedChat(job)) return false;
	if (job.status === "queued") return !job.reserved;
	if (job.status === "running") return true;
	if (job.kind === "action") return job.cleanupPending || job.goesOn;
	return job.status === "failed";
}

/** The account's jobs that count: only deletions, where nothing may be learned. */
function countedJobs<J extends MemoryJobFacts>(
	account: MemoryAccountFacts,
	jobs: readonly J[],
): J[] {
	return jobs.filter(
		(job) =>
			matters(job) &&
			(learns(account) ||
				(isDeletion(job) &&
					// The deleted chat has left Hindsight and the page; what stays is put
					// in order once the person has Memory on again.
					!(
						job.kind === "source_cleanup" &&
						job.status === "failed" &&
						!account.memoryEnabled &&
						WAITS_FOR_MEMORY.includes(job.code ?? "")
					))),
	);
}

const ended = (job: MemoryJobFacts) =>
	job.status === "failed" || job.status === "cancelled";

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
	const count = (applies: (job: MemoryJobGroup) => boolean) =>
		total(jobs.filter(applies));
	return {
		retry: count((job) => job.retryNow),
		repair: count((job) => job.repairNow),
		clear: count((job) => job.clearNow),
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
	/** When it was switched on, if this process saw it. */
	switchedOnAt: number | null;
	/** Since when it has been at work without a break, for all accounts. */
	workerSince: number;
	draining: boolean;
	/** When an attempt of any of the account's jobs last began or ended. */
	movedAt: number | null;
	/** When something of the account was last learned, changed or cleaned up. */
	doneAt: number | null;
	/** When repair set aside the chat that made it stop, while that still shows. */
	setAsidesAt: number | null;
	/** A repair found more than it may touch and closed one of the banks. */
	bankClosed: boolean;
	/** Since when Hindsight has done nothing for the account's chats, or null. */
	hindsightSince: number | null;
	/**
	 * A message still said is off the page with nobody to learn it again
	 * (`forgotten-messages.ts`): the net has tries left for it, or has none.
	 */
	forgotten?: "trying" | "left_out" | null;
}

interface Finding {
	since: number | null;
	reason?: MemoryAccountReason;
	/** Asks an administrator to look though its state does not. */
	attention?: true;
}

const total = (jobs: readonly MemoryJobGroup[]) =>
	jobs.reduce((sum, job) => sum + job.count, 0);

/** The earliest of one time over some jobs, as a finding; none, nothing found. */
function first(
	jobs: readonly MemoryJobGroup[],
	time: "createdAt" | "dueAt" | "endedAt" | "runningAt" | "startedAt",
	reason?: MemoryAccountReason,
): Finding | null {
	if (!jobs.length) return null;
	const times = jobs.flatMap((job) => job[time] ?? []);
	return { since: times.length ? Math.min(...times) : null, reason };
}

/** Still waiting for its turn, as far as the account's own lane goes. */
const waits = (job: MemoryJobFacts) => job.status === "queued";

/**
 * Which jobs are chats waiting in a bank that a failed one holds and nothing
 * takes up: a chat that was sent, or one that was itself turned away by such a
 * chat.
 */
function behindBlock(
	jobs: readonly MemoryJobFacts[],
): (job: MemoryJobFacts) => boolean {
	const held = new Set(
		jobs
			.filter(
				(job) =>
					ended(job) &&
					!job.goesOn &&
					wantedChat(job) &&
					(job.sent || job.code === UNPUBLISHED_CHAT_FACTS),
			)
			.map(({ bankId }) => bankId),
	);
	return (job) => waits(job) && job.kind === "source" && held.has(job.bankId);
}

/** What a pause holds up: all but the deletions, and what was set aside before it. */
const heldUp = (
	account: MemoryAccountFacts,
	jobs: readonly MemoryJobGroup[],
) =>
	account.pausedAt === null
		? []
		: jobs.filter(
				(job) =>
					!isDeletion(job) && !job.setAside && (!ended(job) || job.goesOn),
			);

/** A move to Hindsight that was begun and that nothing takes further. */
function unfinishedMove({
	account,
	movedAt,
	now,
}: MemoryAccountSituation): Finding | null {
	if (!account.memoryEnabled || !betweenMemories(account)) return null;
	const since = Math.max(
		account.moveBegunAt ?? 0,
		account.createdAt ?? 0,
		movedAt ?? 0,
	);
	return now - since > MEMORY_HEALTH_LIMITS.movingMs
		? { since, reason: "move_unfinished" }
		: null;
}

/** The worker, or the way to it, is back for less than what counts as late. */
const hadNoChance = ({
	account,
	workerSince,
	now,
}: Pick<MemoryAccountSituation, "account" | "workerSince" | "now">) =>
	Math.max(workerSince, account.openSince) >= now - MEMORY_HEALTH_LIMITS.idleMs;

/**
 * A deletion the person asked for hours ago. No pause holds one, and that others
 * of the account's jobs go on is no excuse.
 */
function lateDeletion({
	account,
	jobs,
	workerSince,
	now,
}: MemoryAccountSituation): Finding | null {
	const patience = now - MEMORY_HEALTH_LIMITS.idleMs;
	if (hadNoChance({ account, workerSince, now })) return null;
	const late = first(
		jobs.filter((job) => job.lateDeletion),
		"createdAt",
		"deletion_waiting",
	);
	if (late) return late;
	return erasing(account) &&
		account.erasingSince !== null &&
		account.erasingSince < patience
		? { since: account.erasingSince, reason: "deletion_waiting" }
		: null;
}

/**
 * An Edit asked for hours ago that the app still tries to end. What it waits for
 * is Hindsight, or for Hindsight to let go of a document. A pause holds it.
 */
function lateEdit(situation: MemoryAccountSituation): Finding | null {
	if (hadNoChance(situation)) return null;
	const late = situation.jobs.filter((job) => job.lateEdit);
	return (
		first(
			late.filter(({ code }) => code === WILL_NOT_LEAVE),
			"createdAt",
			"edit_held",
		) ?? first(late, "createdAt", "edit_waiting")
	);
}

/**
 * Work that was tried hours ago, put back, and nothing of the account is done
 * since: neither a Retry nor an attempt that begins or ends is progress.
 */
function neverDone({
	account,
	jobs,
	doneAt,
	now,
}: MemoryAccountSituation): Finding | null {
	const behind = behindBlock(jobs);
	const begun = first(
		jobs.filter((job) => job.unfinished && !behind(job)),
		"startedAt",
	);
	if (begun?.since == null) return null;
	const since = Math.max(begun.since, doneAt ?? 0, account.openSince);
	return now - since > MEMORY_HEALTH_LIMITS.idleMs
		? { since, reason: "waiting_too_long" }
		: null;
}

/** What self-repair is doing, or will do next, for the account. */
function repairAtWork(
	account: MemoryAccountFacts,
	jobs: readonly MemoryJobGroup[],
): Finding | null {
	// A pause holds repair as well: then the pause is what there is to say.
	if (account.pausedAt !== null) return null;
	return (
		first(
			jobs.filter(
				(job) =>
					!ended(job) &&
					(job.kind === REPAIR_KIND ||
						(job.kind === "source" && job.repairTried)),
			),
			"dueAt",
		) ??
		first(
			jobs.filter((job) => job.goesOn),
			"endedAt",
		)
	);
}

/**
 * The states, each with what makes it true. The first that holds, in the order
 * of `MEMORY_ACCOUNT_STATES`, is the account's. `attention` says whether an
 * administrator is asked to look: not for what repairs itself, for what a person
 * or an administrator chose, nor for a chat already set aside, which holds
 * nothing up and may well be refused again. A finding asks for it all the same
 * where that goes too far: a pause that is forgotten, or many chats set aside.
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
		when: (situation) => {
			const { now, jobs, setAsidesAt, bankClosed, hindsightSince } = situation;
			return (
				unfinishedMove(situation) ??
				first(
					// Publication leaves out all that a Remove holds: it blocks nobody.
					jobs.filter((job) => job.blocks && !isRemoval(job)),
					"endedAt",
					"blocked_for_good",
				) ??
				(bankClosed ? { since: null, reason: "bank_closed" } : null) ??
				(hindsightSince !== null &&
				now - hindsightSince > MEMORY_HEALTH_LIMITS.idleMs
					? { since: hindsightSince, reason: "hindsight_away" }
					: null) ??
				(setAsidesAt === null
					? null
					: { since: setAsidesAt, reason: "repeated_set_asides" }) ??
				first(
					// One that is tried again by itself is only late (`lateDeletion`).
					jobs.filter((job) => isDeletion(job) && ended(job) && !job.goesOn),
					"endedAt",
					"deletion_failed",
				) ??
				// Only where nothing else says what is wrong.
				(situation.forgotten === "left_out" &&
				!(["worker_missing", "stuck", "failed"] as const).some((state) =>
					STATE_RULES[state].when(situation),
				)
					? { since: null, reason: "message_left_out" }
					: null)
			);
		},
	},
	worker_missing: {
		attention: true,
		when: ({ account, workerOn, switchedOnAt, now }) => {
			// An account made a moment ago gets its lane at the next tick, and so
			// does every account once the worker is switched on.
			const since = account.seenAt ?? account.createdAt;
			return learns(account) &&
				workerOn &&
				now - Math.max(since ?? 0, switchedOnAt ?? 0) >
					MEMORY_HEALTH_LIMITS.workerSeenMs
				? { since }
				: null;
		},
	},
	stuck: {
		attention: true,
		when: (situation) => {
			const { account, jobs, workerOn, draining, movedAt, now } = situation;
			const long = jobs.filter(
				(job) =>
					job.runningAt !== null &&
					now - job.runningAt > MEMORY_HEALTH_LIMITS.runningMs,
			);
			if (long.length) return first(long, "runningAt", "running_too_long");
			if (!workerOn || draining) return null;
			const late = lateDeletion(situation);
			if (late) return late;
			if (account.pausedAt !== null) return null;
			const edit = lateEdit(situation);
			if (edit) return edit;
			const undone = neverDone(situation);
			if (undone) return undone;
			if (jobs.some((job) => job.runningAt !== null)) return null;
			// What waits behind a block does not wait for the worker: then the block
			// is what there is to say.
			const behind = behindBlock(jobs);
			const due = first(
				jobs.filter((job) => waits(job) && !behind(job) && !isDeletion(job)),
				"dueAt",
			);
			if (due?.since == null) return null;
			const since = Math.max(due.since, movedAt ?? 0, account.openSince);
			return now - since > MEMORY_HEALTH_LIMITS.idleMs
				? { since, reason: "waiting_too_long" }
				: null;
		},
	},
	failed: {
		attention: true,
		when: ({ jobs }) => {
			const failed = jobs.filter(
				(job) => ended(job) && !job.setAside && !job.goesOn,
			);
			return (
				first(
					failed,
					"endedAt",
					failed.some((job) => job.code === UNPUBLISHED_CHAT_FACTS) ||
						jobs.some(behindBlock(jobs))
						? "blocked"
						: undefined,
				) ??
				// It goes on by itself, but Hindsight has been away for hours.
				first(
					jobs.filter((job) => job.longOutage),
					"createdAt",
				)
			);
		},
	},
	set_aside: {
		attention: false,
		// All that is left, so not while a repair is still at work beside it, or a
		// pause holds something up.
		when: ({ account, jobs, forgotten }) => {
			if (repairAtWork(account, jobs) || heldUp(account, jobs).length)
				return null;
			const left = jobs.filter((job) => job.setAside);
			const found = first(left, "endedAt");
			if (found && total(left) >= MEMORY_HEALTH_LIMITS.manySetAside)
				return { ...found, reason: "many_set_aside", attention: true };
			return forgotten === "trying" ? null : found;
		},
	},
	repairing: {
		attention: false,
		when: ({ account, jobs, forgotten }) =>
			repairAtWork(account, jobs) ??
			(forgotten === "trying" ? { since: null } : null),
	},
	paused: {
		attention: false,
		// With Memory off it matters only while a deletion waits behind it.
		when: ({ account, jobs, now }) => {
			if (
				!served(account) ||
				account.pausedAt === null ||
				!(account.memoryEnabled || jobs.length)
			)
				return null;
			const waiting = first(heldUp(account, jobs), "createdAt")?.since ?? now;
			return now - Math.max(waiting, account.pausedAt) >
				MEMORY_HEALTH_LIMITS.pausedMs
				? {
						since: account.pausedAt,
						reason: "paused_too_long",
						attention: true,
					}
				: { since: account.pausedAt };
		},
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
			erasing(account) ? { since: account.erasingSince } : null,
	},
	not_on_hindsight: {
		attention: false,
		when: ({ account }) => (served(account) ? null : { since: null }),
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
				needsAttention: found.attention ?? rule.attention,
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
	doneAt: number | null;
}

/**
 * When each person last learned, last had anything run and last had anything
 * done: an erased bank's cleanup, which belongs to their tenant, is theirs too.
 */
function readMovement(userId: string | null): Map<string, Movement> {
	const rows = db.all<{
		owner: string;
		learnedAt: number | null;
		movedAt: number | null;
		doneAt: number | null;
	}>(sql`
		SELECT coalesce(tenant.user_id, j.user_id) AS owner,
			max(CASE WHEN j.kind = 'source' AND j.status = 'succeeded' THEN j.completed_at END) AS learnedAt,
			max(CASE WHEN j.attempt_count > 0 AND j.status <> 'cancelled' THEN j.updated_at END) AS movedAt,
			max(CASE WHEN j.status = 'succeeded' AND j.kind <> 'provision'
				AND (j.kind <> ${REPAIR_KIND} OR j.cleanup_settled = 1) THEN j.completed_at END) AS doneAt
		FROM memory_delivery_jobs j
		LEFT JOIN memory_accounts tenant ON j.kind = 'cleanup' AND tenant.tenant_id = j.user_id
		${userId === null ? sql`` : sql`WHERE ${ofPerson(userId)}`}
		GROUP BY owner`);
	return new Map(
		rows.map((row) => [
			row.owner,
			{
				learnedAt: row.learnedAt === null ? null : row.learnedAt * 1000,
				movedAt: row.movedAt === null ? null : row.movedAt * 1000,
				doneAt: row.doneAt === null ? null : row.doneAt * 1000,
			},
		]),
	);
}

/**
 * The people one of whose banks had so many chats set aside in a day that repair
 * stopped, while that still shows: one of those chats is still set aside, or the
 * limit keeps another in the bank. A repair that found nothing left to do
 * settled nothing and is not counted, and those of a chat tried by itself count
 * once (`setAsidesToday` in bank-repair-rules.ts).
 */
function readRepeatedSetAsides(
	now: number,
	userId: string | null,
	{ limited }: RepairReading,
): Map<string, number> {
	const from = Math.floor((now - MEMORY_HEALTH_LIMITS.setAsideWindowMs) / 1000);
	const rows = db.all<{ owner: string; at: number; open: number }>(sql`
		SELECT j.user_id AS owner, max(j.completed_at) AS at,
			max(EXISTS (
				SELECT 1 FROM memory_source_revisions source
				JOIN memory_delivery_jobs delivery ON delivery.source_id = source.id
				WHERE source.id = ${repairedChat(sql`j`)}
					AND ${setAsideChat(sql`delivery`, sql`source`)}
			)) AS open
		FROM memory_delivery_jobs j
		WHERE j.kind = ${REPAIR_KIND} AND j.status = 'succeeded'
			AND j.cleanup_settled = 1 AND j.completed_at >= ${from}
			${userId === null ? sql`` : sql`AND j.user_id = ${userId}`}
		GROUP BY j.user_id, j.bank_id
		HAVING count(DISTINCT CASE WHEN EXISTS (
			SELECT 1 FROM memory_delivery_jobs alone
			WHERE alone.source_id = ${repairedChat(sql`j`)} AND alone.kind = 'source'
				AND (${json(sql`alone.retry_state_json`, "repair.alone")}) > 0
		) THEN ${repairedChat(sql`j`)} ELSE j.id END) >= ${MEMORY_HEALTH_LIMITS.setAsides}`);
	const latest = new Map<string, number>();
	for (const { owner, at, open } of rows)
		if (open || limited.has(owner))
			latest.set(owner, Math.max(latest.get(owner) ?? 0, at * 1000));
	return latest;
}

/** Said only when there is some: most accounts never repair anything. */
const repairingCount = (repairing: number) => (repairing ? { repairing } : {});

interface Read {
	now: number;
	worker: WorkerStatus;
	repairs: RepairReading;
	/** The accounts whose repairs do go on (`repairMoves`). */
	moving: Set<string>;
	/** Since when the worker has been at work without a break. */
	workerSince: number;
	health: MemoryAccountHealth[];
	/** The open jobs of accounts that no longer exist. */
	orphans: MemoryJobGroup[];
	groups: Map<string | null, MemoryJobGroup[]>;
	facts: Map<string, MemoryAccountFacts>;
}

/**
 * Whether "goes on by itself" holds: the worker is on and moved something of the
 * account's lately, or could not until lately. One that is dead, or has not come
 * round to it for hours, repairs nothing. A pause is somebody's choice and says so itself.
 */
function repairMoves(
	account: MemoryAccountFacts,
	worker: WorkerStatus,
	movedAt: number | null,
	now: number,
): boolean {
	return (
		account.pausedAt !== null ||
		(worker.workerEnabled &&
			now - Math.max(movedAt ?? 0, account.openSince) <=
				MEMORY_HEALTH_LIMITS.idleMs)
	);
}

/**
 * Since when the worker has been at work without a break, by the lane it has had
 * the longest: a pause, a resume and a new account each begin only their own.
 */
function atWorkSince({ lanes, switchedOnAt }: WorkerStatus): number {
	const since = lanes.flatMap((lane) =>
		lane.served && lane.seenAt ? (lane.sameSince?.getTime() ?? []) : [],
	);
	return Math.max(switchedOnAt ?? 0, since.length ? Math.min(...since) : 0);
}

/** The same jobs, nothing of which goes on by itself. */
const left = <J extends MemoryJobFacts>(jobs: readonly J[]): J[] =>
	jobs.map((job) => ({ ...job, goesOn: false }));

/**
 * Eight reads, whatever the number of accounts and jobs, and a handful more for
 * each bank something failed in.
 */
function readHealth(userId: string | null): Read {
	const now = Date.now();
	const worker = readWorkerStatus();
	const accounts = readMemoryAccounts(db, userId, worker);
	const repairs = db.transaction((tx) => readRepairs(tx, userId));
	const groups = readJobGroups(db, now, userId, repairs);
	const movement = readMovement(userId);
	const setAsides = readRepeatedSetAsides(now, userId, repairs);
	const moving = new Set<string>();
	const workerSince = atWorkSince(worker);
	const health = accounts.map((account): MemoryAccountHealth => {
		const all = groups.get(account.userId) ?? [];
		const moved = movement.get(account.userId);
		const moves = repairMoves(account, worker, moved?.movedAt ?? null, now);
		if (moves) moving.add(account.userId);
		const counted = countedJobs(account, all);
		const jobs = moves ? counted : left(counted);
		const { state, reason, needsAttention, since } = memoryAccountState({
			now,
			account,
			jobs,
			workerOn: worker.workerEnabled,
			switchedOnAt: worker.switchedOnAt,
			workerSince,
			draining: worker.draining,
			movedAt: moved?.movedAt ?? null,
			doneAt: moved?.doneAt ?? null,
			setAsidesAt: learns(account)
				? (setAsides.get(account.userId) ?? null)
				: null,
			bankClosed: learns(account) && repairs.closed.has(account.userId),
			// A pause or a worker that is off holds the tries too, and is said itself.
			hindsightSince:
				learns(account) && account.pausedAt === null && worker.workerEnabled
					? (repairs.hindsightSince.get(account.userId) ?? null)
					: null,
			forgotten: worker.workerEnabled
				? (repairs.forgotten.get(account.userId) ?? null)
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
				failed: total(
					jobs.filter((job) => ended(job) && !job.setAside && !job.goesOn),
				),
				...repairingCount(total(jobs.filter((job) => job.goesOn))),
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
		repairs,
		moving,
		workerSince,
		health,
		orphans: groups.get(null) ?? [],
		groups,
		facts: new Map(accounts.map((account) => [account.userId, account])),
	};
}

function overallOf(read: Read): MemoryHealthOverall {
	const { worker, health, orphans } = read;
	const config = getConfig();
	const people = (applies: (account: MemoryAccountFacts) => boolean) =>
		[...read.facts.values()].filter(applies).length;
	const hadTime =
		read.now - read.workerSince > MEMORY_HEALTH_LIMITS.idleMs &&
		worker.workerEnabled;
	const sum = (count: (account: MemoryAccountHealth) => number) =>
		health.reduce((all, account) => all + count(account), 0);
	return {
		needsAttention: sum((account) => (account.needsAttention ? 1 : 0)),
		waiting: sum((account) => account.counts.waiting),
		failed: sum((account) => account.counts.failed),
		...repairingCount(sum((account) => account.counts.repairing ?? 0)),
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
		notLearning: {
			paused: people((account) => learns(account) && account.pausedAt !== null),
			notOnHindsight: people(notOnHindsight),
		},
		deletedAccounts: {
			waiting: total(orphans.filter((job) => !ended(job) || job.goesOn)),
			late: hadTime ? total(orphans.filter((job) => job.lateDeletion)) : 0,
			failed: total(orphans.filter((job) => ended(job) && !job.goesOn)),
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
	if (ended(job)) return job.goesOn ? "retrying" : "failed";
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

/** What a job that is not done waits for. */
function waitsFor(
	job: MemoryJob,
	{ pausedAt }: MemoryAccountFacts,
): MemoryWaitCause {
	if (job.status === "running") return "running";
	if (pausedAt !== null && !isDeletion(job)) return "resume";
	if (job.code === null) return "turn";
	if (job.code === BANK_REPAIR_WAITING) return "repair";
	const { group } = describeMemoryCode(job.code);
	if (job.code === BANK_BUSY_WAITING || group === "blocked")
		return "other_work";
	return group === "too_slow"
		? "hindsight"
		: group === "unreachable"
			? "answer"
			: "next_try";
}

/**
 * The oldest work not done, for an account that needs a look though nothing of
 * it failed: a deletion or an Edit, where that is what takes too long.
 */
function oldestUnfinished(
	{ now, repairs }: Read,
	facts: MemoryAccountFacts,
	{ reason }: MemoryAccountHealth,
): MemoryProblem[] {
	const jobs = countedJobs(
		facts,
		readJobRows(
			db,
			now,
			facts.userId,
			repairs,
			sql`WHERE status IN ('queued', 'running')`,
		),
	);
	const job =
		(reason === "deletion_waiting"
			? jobs.find(({ lateDeletion }) => lateDeletion)
			: reason === "edit_waiting" || reason === "edit_held"
				? jobs.find(({ lateEdit }) => lateEdit)
				: undefined) ?? jobs[0];
	return job
		? [
				{
					...problemOf(job, "unfinished", now),
					waitsFor: waitsFor(job, facts),
				},
			]
		: [];
}

function problemOf(
	job: MemoryJob,
	status: MemoryProblem["status"],
	now: number,
): MemoryProblem {
	const since = {
		failed: job.endedAt,
		set_aside: job.endedAt,
		retrying: job.startedAt ?? job.createdAt,
		running_too_long: job.runningAt,
		unfinished: job.createdAt,
	}[status];
	return {
		jobId: job.id,
		kind: problemKind(job),
		status,
		...describeMemoryCode(job.code),
		attempts: job.attempts,
		since: iso(since),
		retryable: job.retryNow,
		nextTryAt:
			job.runAfter !== null && job.runAfter > now ? iso(job.runAfter) : null,
	};
}

/** One account and its problems one by one, or null when there is no such account. */
export function readMemoryAccountHealth(
	userId: string,
): MemoryAccountDetail | null {
	const read = readHealth(userId);
	const [account] = read.health;
	const facts = read.facts.get(userId);
	if (!account || !facts) return null;
	const rows = countedJobs(
		facts,
		// Never tried and only waiting for its turn is no problem, and there can
		// be thousands of those.
		readJobRows(
			db,
			read.now,
			userId,
			read.repairs,
			sql`WHERE NOT (status = 'queued' AND code IS NULL AND attemptCount = 0)`,
		),
	);
	const found = (read.moving.has(userId) ? rows : left(rows))
		.flatMap((job): MemoryProblem[] => {
			const status = problemStatus(job, read.now);
			return status ? [problemOf(job, status, read.now)] : [];
		})
		.sort((a, b) => (a.since ?? "").localeCompare(b.since ?? ""));
	// One that is only tried again, and no longer says what stopped it, names no cause.
	const named = found.some(
		({ status, code }) => status !== "retrying" || code !== null,
	);
	const problems =
		account.needsAttention && !named
			? oldestUnfinished(read, facts, account)
			: found;
	return {
		account,
		problems: problems.slice(0, PROBLEMS_SHOWN),
		problemsTotal: problems.length,
	};
}
