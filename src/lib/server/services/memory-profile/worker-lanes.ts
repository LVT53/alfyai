// The Memory worker's lanes: one row per account in `memory_worker_lanes`.
//
// The app's own worker serves every account on Hindsight. A lane says that it
// does (which worker, on which release, when it was last seen) and is where an
// operator pauses one account's Memory work without stopping anybody else's.
// It holds ids, times and booleans, never anything a person wrote.
//
// A pause is not the person's own Memory switch: the switch decides whether
// anything may be learned, a pause only when the worker gets to it.

import { basename, dirname } from "node:path";
import { and, asc, eq, isNotNull, or, type SQL, sql } from "drizzle-orm";
import { getConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	type memoryDeliveryJobs,
	memoryWorkerLanes,
	users,
} from "$lib/server/db/schema";
import { isDraining } from "../chat-turn/draining";
import { errorClass } from "./delivery-errors";

/**
 * The release this process runs: the folder it was started in, when that is one
 * of a deploy's `releases/<commit>` folders (`RELEASE_SHA` in
 * scripts/deploy.sh). Null anywhere else. Read once, at load: a later deploy
 * may remove the folder, and `cwd()` throws then.
 */
const RELEASE = ((): string | null => {
	try {
		const directory = process.cwd();
		return basename(dirname(directory)) === "releases"
			? basename(directory)
			: null;
	} catch {
		return null;
	}
})();

/** This process's worker, once it has ticked. */
let ownWorkerId: string | null = null;

/**
 * The worker is seen every 30 seconds; a restart takes less than this. A lane
 * not seen for longer was closed to the worker meanwhile.
 */
export const WORKER_SEEN_MS = 3 * 60_000;

/** The last answer of `memoryDeliveryEnabled`, and since when it is a yes after a no. */
let wasEnabled: boolean | null = null;
let switchedOnAt: number | null = null;

/**
 * Whether Memory jobs may run in this process: the worker switch, and no restore
 * hold. The engine asks on every tick, also while it is off, so the time it was
 * switched on is known before the worker has touched a lane.
 */
export function memoryDeliveryEnabled(): boolean {
	const config = getConfig();
	const enabled = config.hindsightWorkerEnabled && !config.hindsightRestoreHold;
	if (enabled && wasEnabled === false) switchedOnAt = Date.now();
	wasEnabled = enabled;
	return enabled;
}

/** The accounts the worker serves: on Hindsight, and not being erased. */
const SERVED = and(
	eq(memoryAccounts.authority, "hindsight"),
	eq(memoryAccounts.lifecycleState, "active"),
) as SQL;

/**
 * Marks every served account's lane as seen by this worker, and makes the lanes
 * that are missing: an account has its own within a tick of being made. One
 * statement, whatever the number of accounts. Never touches a pause, so a
 * paused lane still shows its worker alive.
 *
 * `updated_at` says since when the lane is as it is: seen without a break, and
 * not paused or resumed since. A tick leaves it, unless the lane was not seen
 * for `WORKER_SEEN_MS`: the worker was off, or away.
 */
export function touchLanes(workerId: string): void {
	ownWorkerId = workerId;
	const now = Math.floor(Date.now() / 1000);
	db.run(sql`
		INSERT INTO memory_worker_lanes
			(user_id, worker_id, release, seen_at, created_at, updated_at)
		SELECT ${memoryAccounts.userId}, ${workerId}, ${RELEASE}, ${now}, ${now}, ${now}
		FROM ${memoryAccounts} WHERE ${SERVED}
		ON CONFLICT (user_id) DO UPDATE SET
			worker_id = excluded.worker_id,
			release = excluded.release,
			seen_at = excluded.seen_at,
			updated_at = CASE
				WHEN coalesce(${memoryWorkerLanes.seenAt}, 0) < ${now - WORKER_SEEN_MS / 1000}
				THEN excluded.updated_at ELSE ${memoryWorkerLanes.updatedAt} END`);
}

/**
 * Holds one account's Memory jobs until `resumeLane`, except what `laneOpen`
 * lets through. The lane need not exist: a pause set before the worker was ever
 * switched on holds from its first claim. A job already running finishes. A
 * lane already paused keeps its first pause.
 *
 * `by` is the user id of the admin who asked, or null for an operator's script.
 * False when there is no such account.
 */
export function pauseLane(userId: string, by: string | null): boolean {
	return setPause(userId, { at: Math.floor(Date.now() / 1000), by });
}

/** Lifts a pause. The worker takes the account's jobs up within one tick. */
export function resumeLane(userId: string): boolean {
	return setPause(userId, null);
}

function setPause(
	userId: string,
	pause: { at: number; by: string | null } | null,
): boolean {
	const now = Math.floor(Date.now() / 1000);
	const lane = memoryWorkerLanes;
	const result = db.run(sql`
		INSERT INTO memory_worker_lanes
			(user_id, paused_at, paused_by, created_at, updated_at)
		SELECT ${users.id}, ${pause?.at ?? null}, ${pause?.by ?? null}, ${now}, ${now}
		FROM ${users} WHERE ${eq(users.id, userId)}
		ON CONFLICT (user_id) DO UPDATE SET
			paused_by = CASE WHEN excluded.paused_at IS NOT NULL AND ${lane.pausedAt} IS NOT NULL
				THEN ${lane.pausedBy} ELSE excluded.paused_by END,
			paused_at = CASE WHEN excluded.paused_at IS NOT NULL
				THEN coalesce(${lane.pausedAt}, excluded.paused_at) END,
			updated_at = excluded.updated_at`);
	return result.changes > 0;
}

/**
 * Part of the Memory kind's claim condition: what may start now.
 *
 * A draining process starts nothing. It asks here and not in the kind's
 * `enabled`: a kind that is switched off also stops its tick and its sweeps,
 * and sweeps again as if it had just booted when it comes back on. This only
 * holds the claim, so the running job goes on, the lanes stay fresh, and an
 * undone drain is taken up on the next tick.
 *
 * A paused lane holds its account's jobs, whatever their kind, a kind added
 * later included. The person's own deletions are the exception: a withdrawn
 * chat's cleanup, an erased bank's (it belongs to no account any more), and a
 * Remove, which is an `action` job told from an Edit by its action's row.
 */
export function laneOpen(jobs: typeof memoryDeliveryJobs): SQL {
	if (isDraining()) return sql`0`;
	return sql`(
		${jobs.kind} IN ('cleanup', 'source_cleanup')
		OR NOT EXISTS (
			SELECT 1 FROM memory_worker_lanes lane
			WHERE lane.user_id = ${jobs.userId} AND lane.paused_at IS NOT NULL
		)
		OR (${jobs.kind} = 'action' AND EXISTS (
			SELECT 1 FROM memory_actions removal
			WHERE removal.id = ${jobs.actionId} AND removal.kind = 'remove'
		))
	)`;
}

interface WorkerLane {
	userId: string;
	/** On Hindsight and active: the worker is meant to see this lane. */
	served: boolean;
	workerId: string | null;
	release: string | null;
	seenAt: Date | null;
	/** Since when the worker has it without a break, a pause or a resume (`touchLanes`). */
	sameSince: Date | null;
	pausedAt: Date | null;
	pausedBy: string | null;
}

export interface WorkerStatus {
	/** The worker switch is on, and no restore hold is. */
	workerEnabled: boolean;
	/** When this process saw it switched on, epoch ms; null when it was on from the start. */
	switchedOnAt: number | null;
	/** This process is being emptied ahead of a restart and starts nothing. */
	draining: boolean;
	/** This process's own worker: null until its first tick, or while switched off since start. */
	workerId: string | null;
	release: string | null;
	/** Every served account, seen yet or not, and every other account with a lane. */
	lanes: WorkerLane[];
}

export function readWorkerStatus(): WorkerStatus {
	const lane = memoryWorkerLanes;
	const workerEnabled = memoryDeliveryEnabled();
	return {
		workerEnabled,
		switchedOnAt: workerEnabled ? switchedOnAt : null,
		draining: isDraining(),
		workerId: ownWorkerId,
		release: RELEASE,
		lanes: db
			.select({
				userId: users.id,
				served: sql<number>`coalesce(${SERVED}, 0)`.mapWith(Boolean),
				workerId: lane.workerId,
				release: lane.release,
				seenAt: lane.seenAt,
				sameSince: lane.updatedAt,
				pausedAt: lane.pausedAt,
				pausedBy: lane.pausedBy,
			})
			.from(users)
			.leftJoin(memoryAccounts, eq(memoryAccounts.userId, users.id))
			.leftJoin(lane, eq(lane.userId, users.id))
			.where(or(SERVED, isNotNull(lane.userId)))
			.orderBy(asc(users.id))
			.all(),
	};
}

type TickStep = (workerId: string) => void | Promise<void>;

/** The steps still at work from an earlier tick. */
const stepsAtWork = new WeakSet<TickStep>();

/**
 * Runs the worker's tick steps (`TICK_STEPS` in delivery-job.ts), each on its
 * own: one that throws or rejects is logged by class, and one still at work from
 * an earlier tick is skipped, so it holds up no other step and no other tick.
 * Nothing waits for them: the engine calls a hook again only once the last call
 * has ended, so waiting here would let one hung step silence them all.
 */
export function runTickSteps(
	steps: Readonly<Record<string, TickStep>>,
	workerId: string,
): void {
	for (const [name, step] of Object.entries(steps)) {
		if (stepsAtWork.has(step)) continue;
		stepsAtWork.add(step);
		void Promise.resolve()
			.then(() => step(workerId))
			.catch((error: unknown) => {
				console.warn("[MEMORY] Tick step failed", {
					step: name,
					error: errorClass(error),
				});
			})
			.finally(() => stepsAtWork.delete(step));
	}
}
