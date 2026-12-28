// The administrator's view of everybody's Memory, read from real rows.

import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	MemoryAccountState,
	MemoryHealthAction,
	MemoryHealthActionResponse,
} from "$lib/memory-health-types";
import { MEMORY_ACCOUNT_STATES } from "$lib/memory-health-types";
import { healthHeadline } from "../../../../routes/(app)/settings/_components/system/memory-health/memory-health-words";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const MIN = 60;
const HOUR = 60 * MIN;
const now = Math.floor(NOW.getTime() / 1000);
/** So many seconds ago, as it is shown. */
const at = (secondsAgo: number) =>
	new Date((now - secondsAgo) * 1000).toISOString();

let h: EngineHarness;
let settings: Record<string, unknown>;

beforeEach(async () => {
	h = await bootEngine("memory-admin-health");
	vi.useFakeTimers({ toFake: ["Date"], now: NOW.getTime() - 24 * HOUR * 1000 });
	settings = { hindsightWorkerEnabled: true, hindsightRestoreHold: false };
	const config = await import("$lib/server/config-store");
	const base = config.getConfig();
	vi.spyOn(config, "getConfig").mockImplementation(() => ({
		...base,
		...settings,
	}));
	// The worker has been on for a day.
	(await import("./worker-lanes")).memoryDeliveryEnabled();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

type Row = Record<string, string | number | null>;
function insert(table: string, row: Row): void {
	const columns = Object.keys(row);
	h.fixture.sqlite
		.prepare(
			`INSERT INTO ${table} (${columns.join()}) VALUES (${columns.map(() => "?").join()})`,
		)
		.run(...Object.values(row));
}

interface AccountSpec {
	/** `none`: no Memory account at all. */
	authority?: "hindsight" | "legacy" | "preparing" | "none";
	lifecycle?: string;
	/** Seconds since the person switched Memory off. */
	off?: number;
	/** Seconds since the worker was seen; null: never. */
	seen?: number | null;
	paused?: number;
	/** Seconds since its lane opened: made, resumed, or seen again after a break. */
	served?: number;
	/** The worker's switch. */
	workerOff?: boolean;
	madeAgo?: number;
	jobs?: JobSpec[];
	/** Chats repair set aside, seconds ago. */
	setAsides?: number[];
	/** What became of those chats since. Default: still set aside. */
	setAsideNow?: JobSpec;
}
interface JobSpec {
	/** Default `source`, a chat. */
	kind?: string;
	status?: "queued" | "running" | "failed" | "succeeded" | "cancelled";
	code?: string;
	action?: "add" | "edit" | "remove";
	cleanupPending?: boolean;
	/** The action's saved plan. */
	intent?: object;
	/** The message's state, or `gone`. Default `pending` for a chat. */
	source?: string;
	sent?: boolean;
	resent?: boolean;
	consent?: number;
	epoch?: number;
	repairTry?: unknown;
	/** How often it was reopened because Hindsight was out of reach. */
	outages?: number;
	retryable?: boolean;
	/** Its chat left a fact. */
	learned?: boolean;
	/** A repair that did set its chat aside. */
	settled?: boolean;
	/** A sent, unpublished note or replacement is held for it. */
	holds?: "note" | "replacement";
	/** A statement the person wrote themselves, moved from the old memory. */
	authored?: boolean;
	/** Seconds ago. */
	said?: number;
	made?: number;
	touched?: number;
	ended?: number;
	claimed?: number;
	/** When it was first tried, however often it was put back since. */
	began?: number;
	/** When Hindsight first failed it, with its code. */
	failing?: number;
	/** Seconds from now. */
	due?: number;
	attempts?: number;
	bank?: string;
}

function account(userId: string, spec: AccountSpec = {}): string {
	if (userId !== h.userId) h.fixture.seedUser(userId);
	const { authority = "hindsight", seen = 10 } = spec;
	if (spec.workerOff) settings.hindsightWorkerEnabled = false;
	if (authority !== "none")
		insert("memory_accounts", {
			user_id: userId,
			tenant_id: `tenant-${userId}`,
			authority,
			lifecycle_state: spec.lifecycle ?? "active",
			epoch: 1,
			control_revision: 1,
			created_at: now - (spec.madeAgo ?? 30 * 24 * HOUR),
		});
	if (spec.off !== undefined) {
		h.fixture.sqlite
			.prepare("UPDATE users SET memory_enabled = 0 WHERE id = ?")
			.run(userId);
		insert("memory_control_intervals", {
			id: `off-${userId}`,
			user_id: userId,
			enabled: 0,
			started_at: now - spec.off,
			epoch: 1,
		});
	}
	if (seen !== null || spec.paused !== undefined)
		insert("memory_worker_lanes", {
			user_id: userId,
			worker_id: seen === null ? null : "memory:host:42:0c4a-nonce",
			release: seen === null ? null : "1bcb4ba69",
			seen_at: seen === null ? null : now - seen,
			paused_at: spec.paused === undefined ? null : now - spec.paused,
			updated_at: now - (spec.served ?? spec.paused ?? 30 * 24 * HOUR),
		});
	insert("memory_banks", {
		id: `bank-${userId}`,
		user_id: userId,
		scope_key: "personal",
		epoch: 1,
	});
	for (const job of spec.jobs ?? []) addJob(userId, job);
	for (const ago of spec.setAsides ?? []) {
		const chat = addJob(
			userId,
			spec.setAsideNow ?? failedChat({ sent: false, resent: true, ended: ago }),
		);
		const repair = addJob(userId, {
			kind: "bank_repair",
			status: "succeeded",
			ended: ago,
			settled: true,
		});
		h.fixture.sqlite
			.prepare(
				`UPDATE memory_delivery_jobs SET request_id = 'bank-repair:' ||
					(SELECT source_id FROM memory_delivery_jobs WHERE id = ?) || ':0' WHERE id = ?`,
			)
			.run(chat, repair);
	}
	return userId;
}

function addSource(
	userId: string,
	bankId: string,
	row: {
		state: string;
		event: string;
		sent?: boolean;
		context?: string;
		consent?: number;
		epoch?: number;
		said?: number;
	},
): string {
	const id = randomUUID();
	insert("memory_source_revisions", {
		id,
		bank_id: bankId,
		user_id: userId,
		epoch: row.epoch ?? 1,
		event_id: row.event,
		lineage_id: id,
		text: "Synthetic",
		context: row.context ?? "",
		text_hash: "hash",
		asserted_at: now - (row.said ?? 0),
		state: row.state,
		native_submitted: row.sent ? 1 : 0,
		control_revision: row.consent ?? 1,
	});
	return id;
}

function addJob(userId: string, job: JobSpec): string {
	const id = randomUUID();
	const kind = job.kind ?? "source";
	const status = job.status ?? "queued";
	const bankId = job.bank ?? `bank-${userId}`;
	const state = job.source ?? (kind === "source" ? "pending" : undefined);
	const sourceId =
		state === undefined
			? null
			: state === "gone"
				? "no-such-message"
				: addSource(userId, bankId, {
						state,
						event: `message:${id}`,
						sent: job.sent,
						consent: job.consent,
						epoch: job.epoch,
						said: job.said,
						context: job.resent
							? JSON.stringify({ nativeRetainResentFrom: "operation" })
							: job.authored
								? JSON.stringify({ migrationAuthoredId: "synthetic" })
								: "",
					});
	const actionId = kind === "action" ? `action-${id}` : null;
	if (actionId)
		insert("memory_actions", {
			id: actionId,
			user_id: userId,
			bank_id: bankId,
			epoch: 1,
			request_id: actionId,
			kind: job.action ?? "edit",
			cleanup_pending: job.cleanupPending ? 1 : 0,
			intent_json: JSON.stringify(job.intent ?? {}),
		});
	if (job.holds)
		addSource(userId, bankId, {
			state: job.holds === "note" ? "pending" : "repair_held",
			event:
				job.holds === "note" ? `manual:${actionId}` : `dependency:${id}:one`,
			sent: true,
		});
	const made = job.made ?? 60;
	const attemptId = job.claimed === undefined ? null : randomUUID();
	insert("memory_delivery_jobs", {
		id,
		user_id: kind === "cleanup" ? `tenant-${userId}` : userId,
		bank_id: bankId,
		epoch: job.epoch ?? 1,
		control_revision: job.consent ?? 1,
		kind,
		status,
		source_id: sourceId,
		action_id: actionId,
		request_id: id,
		error_code: job.code ?? null,
		retry_state_json:
			job.repairTry === undefined &&
			job.outages === undefined &&
			job.code !== REFUSED
				? null
				: JSON.stringify({
						waits: 1,
						repair: {
							tried: job.repairTry,
							outages: job.outages,
							// This release marks what it refused for its content.
							judged: job.code === REFUSED ? 1 : 0,
						},
					}),
		retryable: job.retryable ? 1 : 0,
		cleanup_settled: job.settled ? 1 : 0,
		attempt_count: job.attempts ?? (status === "queued" ? 0 : 1),
		current_attempt_id: attemptId,
		run_after: job.due === undefined ? null : now + job.due,
		started_at:
			job.began !== undefined
				? now - job.began
				: status === "queued"
					? null
					: now - made,
		completed_at:
			status === "queued" || status === "running"
				? null
				: now - (job.ended ?? 30),
		created_at: now - made,
		updated_at: now - (job.touched ?? job.ended ?? made),
	});
	if (attemptId)
		insert("memory_delivery_attempts", {
			id: attemptId,
			job_id: id,
			attempt_number: 1,
			status: "running",
			claimed_at: now - (job.claimed ?? 0),
		});
	if (job.learned)
		h.fixture.sqlite
			.prepare(
				`UPDATE memory_source_revisions SET acknowledged_facts_json = '[{"id":"fact"}]' WHERE id = ?`,
			)
			.run(sourceId ?? "");
	if (job.failing !== undefined)
		insert("memory_delivery_attempts", {
			id: randomUUID(),
			job_id: id,
			attempt_number: 1,
			status: "failed",
			error_code: job.code ?? null,
			created_at: now - job.failing,
		});
	return id;
}

const health = () => import("./admin-health");
async function shown(userId: string) {
	const { readMemoryHealth } = await health();
	const found = readMemoryHealth().accounts.find(
		(row) => row.userId === userId,
	);
	if (!found) throw new Error("not listed");
	return found;
}

const BLOCKED = "memory_bank_unpublished_facts";
const REFUSED = "memory_dependency_check_rejected";
const failedChat = (more: JobSpec = {}): JobSpec => ({
	status: "failed",
	code: "memory_candidate_unaccepted",
	sent: true,
	ended: 3 * HOUR,
	...more,
});

/** Tried for the first time 30 hours ago, and put back by a person a minute ago. */
const RETRIED: JobSpec = {
	made: 31 * HOUR,
	began: 30 * HOUR,
	touched: MIN,
	attempts: 3,
};
/** A chat Hindsight failed, for a reason that may be Hindsight's own. */
const unanswered = (more: JobSpec): JobSpec =>
	failedChat({
		code: "native_operation_failed",
		made: 4 * HOUR,
		ended: MIN,
		...more,
	});
/** A deletion that ended on Hindsight a minute ago. */
/** What an ended Edit says when Hindsight does not delete a document. */
const KEPT = "memory_cleanup_incomplete";
/** An Edit that ended with part of it written: it holds its bank. */
const halfDoneEdit = (job: Partial<JobSpec> = {}): JobSpec => ({
	kind: "action",
	status: "failed",
	cleanupPending: false,
	code: "native_unavailable",
	ended: MIN,
	intent: { proposal: [] },
	...job,
});

const undone = (more: JobSpec): JobSpec => ({
	kind: "source_cleanup",
	source: "revoked",
	status: "failed",
	code: "native_unavailable",
	retryable: true,
	ended: MIN,
	...more,
});

type Case = [
	name: string,
	spec: AccountSpec,
	expected: {
		state: MemoryAccountState;
		reason?: string;
		/** Seconds ago; null: not known. */
		since: number | null;
		/** Where it is not the state's own (`ATTENTION`). */
		attention?: boolean;
	},
];
const ATTENTION: readonly MemoryAccountState[] = [
	"needs_look",
	"worker_missing",
	"stuck",
	"failed",
];

const DAY = 24 * HOUR;
const CASES: Case[] = [
	[
		"an account whose move to Hindsight was begun and left",
		{ authority: "preparing", seen: null, jobs: [{ made: 30 * DAY }] },
		{ state: "needs_look", reason: "move_unfinished", since: 30 * DAY },
	],
	[
		"an account being moved, with something done a minute ago",
		{
			authority: "preparing",
			jobs: [
				{ made: 30 * DAY },
				{ status: "succeeded", source: "accepted", ended: MIN },
			],
		},
		{ state: "not_on_hindsight", since: null },
	],
	[
		"an account whose way back to the old Memory was refused",
		{ lifecycle: "rollback_blocked" },
		{ state: "needs_look", reason: "move_unfinished", since: 30 * DAY },
	],
	[
		"a move that was left, with Memory switched off",
		{ authority: "preparing", off: 9 * HOUR },
		{ state: "not_on_hindsight", since: null },
	],
	[
		"a pause of three days, with chats waiting as long",
		{ paused: 3 * DAY, jobs: [{ made: 5 * DAY }] },
		{
			state: "paused",
			reason: "paused_too_long",
			since: 3 * DAY,
			attention: true,
		},
	],
	[
		"a pause of three days that holds a repair",
		{
			paused: 3 * DAY,
			jobs: [
				failedChat({ sent: false, resent: true }),
				failedChat({ made: 5 * DAY, ended: 4 * DAY }),
			],
		},
		{
			state: "paused",
			reason: "paused_too_long",
			since: 3 * DAY,
			attention: true,
		},
	],
	[
		"a pause of three days, with a chat of an hour ago",
		{ paused: 3 * DAY, jobs: [{ made: HOUR }] },
		{ state: "paused", since: 3 * DAY },
	],
	[
		"a pause of three days with nothing waiting",
		{ paused: 3 * DAY },
		{ state: "paused", since: 3 * DAY },
	],
	[
		"three chats left out over some weeks",
		{
			jobs: [20, 10, 5].map((days) =>
				failedChat({ sent: false, resent: true, ended: days * DAY }),
			),
		},
		{
			state: "set_aside",
			reason: "many_set_aside",
			since: 20 * DAY,
			attention: true,
		},
	],
	[
		"a deletion that waits since three hours, while others are learned",
		{
			jobs: [
				{ status: "running", claimed: 60 },
				{
					kind: "source_cleanup",
					source: "revoked",
					code: "native_unavailable",
					made: 3 * HOUR,
					touched: MIN,
				},
			],
		},
		{ state: "stuck", reason: "deletion_waiting", since: 3 * HOUR },
	],
	[
		"a deletion that waits since three hours, the worker back a minute ago",
		{
			served: MIN,
			jobs: [{ kind: "source_cleanup", source: "revoked", made: 3 * HOUR }],
		},
		{ state: "waiting", since: 3 * HOUR },
	],
	[
		"a Memory whose deletion has not finished for a day",
		{
			lifecycle: "erasing",
			jobs: [{ kind: "cleanup", made: DAY, touched: MIN, epoch: 0 }],
		},
		{ state: "stuck", reason: "deletion_waiting", since: DAY },
	],
	// Nothing puts these right by itself.
	[
		"a failed note still in Hindsight",
		{
			jobs: [
				{
					kind: "action",
					action: "add",
					status: "failed",
					holds: "note",
					ended: HOUR,
				},
			],
		},
		{ state: "needs_look", reason: "blocked_for_good", since: HOUR },
	],
	[
		"an edit whose row is damaged",
		{ jobs: [halfDoneEdit({ code: "memory_action_corrupt", ended: HOUR })] },
		{ state: "needs_look", reason: "blocked_for_good", since: HOUR },
	],
	[
		"a cancelled edit whose replacements are still in Hindsight",
		{
			jobs: [
				{
					kind: "action",
					status: "cancelled",
					holds: "replacement",
					ended: HOUR,
				},
			],
		},
		{ state: "needs_look", reason: "blocked_for_good", since: HOUR },
	],
	[
		"a statement the person wrote that repair already tried again",
		{ jobs: [failedChat({ authored: true, repairTry: 1 })] },
		{ state: "needs_look", reason: "blocked_for_good", since: 3 * HOUR },
	],
	[
		"three set-asides in a day, though the rest is being learned",
		{
			setAsides: [HOUR, 5 * HOUR, 23 * HOUR],
			jobs: [{ status: "running", claimed: 60 }],
		},
		{ state: "needs_look", reason: "repeated_set_asides", since: HOUR },
	],
	[
		"a fourth chat to set aside, with three learned since",
		{
			setAsides: [HOUR, 5 * HOUR, 23 * HOUR],
			setAsideNow: { status: "succeeded", source: "accepted", ended: HOUR },
			jobs: [failedChat({ repairTry: 1, ended: MIN })],
		},
		{ state: "needs_look", reason: "repeated_set_asides", since: HOUR },
	],
	[
		"three set-asides in a day, all taken up by a Retry since",
		{
			setAsides: [HOUR, 5 * HOUR, 23 * HOUR],
			setAsideNow: { resent: true, attempts: 3, made: 9 * HOUR, touched: MIN },
		},
		{ state: "waiting", since: 9 * HOUR },
	],
	[
		"a chat Hindsight has done nothing for, for three hours",
		{ jobs: [unanswered({ failing: 3 * HOUR })] },
		{ state: "needs_look", reason: "hindsight_away", since: 3 * HOUR },
	],
	[
		"the same, while that chat has its next try",
		{
			jobs: [
				unanswered({
					status: "queued",
					code: "native_retain_waiting",
					outages: 2,
					failing: 3 * HOUR,
				}),
			],
		},
		{ state: "needs_look", reason: "hindsight_away", since: 3 * HOUR },
	],
	[
		"the same for an hour",
		{ jobs: [unanswered({ failing: HOUR })] },
		{ state: "repairing", since: MIN },
	],
	[
		"the same for three hours, but another chat was learned since",
		{
			jobs: [
				unanswered({ failing: 3 * HOUR }),
				{
					status: "succeeded",
					source: "accepted",
					learned: true,
					claimed: 2.5 * HOUR,
					ended: 2 * HOUR,
				},
			],
		},
		{ state: "repairing", since: MIN },
	],
	[
		"a deletion Hindsight did not do an hour ago, tried again by itself",
		{ jobs: [undone({ made: HOUR })] },
		{ state: "repairing", since: MIN },
	],
	[
		"the same, asked for three hours ago",
		{ jobs: [undone({ made: 3 * HOUR })] },
		{ state: "stuck", reason: "deletion_waiting", since: 3 * HOUR },
	],
	[
		"the same, with Memory switched off and the lane paused",
		{ off: HOUR, paused: 3 * HOUR, jobs: [undone({ made: 3 * HOUR })] },
		{ state: "stuck", reason: "deletion_waiting", since: 3 * HOUR },
	],
	// An Edit is ended by the app itself, as a Remove is.
	[
		"a failed edit whose replacements are still in Hindsight",
		{
			jobs: [
				{ kind: "action", status: "failed", holds: "replacement", ended: HOUR },
			],
		},
		{ state: "repairing", since: HOUR },
	],
	[
		"an edit that ended half done, whatever it ended with",
		{ jobs: [halfDoneEdit({ code: "some new words", made: HOUR })] },
		{ state: "repairing", since: MIN },
	],
	[
		"the same, and Hindsight keeps a document",
		{ jobs: [halfDoneEdit({ code: KEPT, made: HOUR })] },
		{ state: "repairing", since: MIN },
	],
	[
		"an edit half done since three hours, with Hindsight away",
		{ jobs: [halfDoneEdit({ made: 3 * HOUR })] },
		{ state: "stuck", reason: "edit_waiting", since: 3 * HOUR },
	],
	[
		"the same, and Hindsight keeps a document",
		{ jobs: [halfDoneEdit({ code: KEPT, made: 3 * HOUR })] },
		{ state: "stuck", reason: "edit_held", since: 3 * HOUR },
	],
	[
		"the same, the worker back a minute ago",
		{ served: MIN, jobs: [halfDoneEdit({ made: 3 * HOUR })] },
		{ state: "repairing", since: MIN },
	],
	[
		"the same, while it has its next try",
		{
			jobs: [
				halfDoneEdit({
					status: "running",
					claimed: 60,
					code: undefined,
					made: 3 * HOUR,
					outages: 4,
				}),
			],
		},
		{ state: "stuck", reason: "edit_waiting", since: 3 * HOUR },
	],
	[
		"the same with the lane paused, which holds an edit",
		{ paused: 2 * HOUR, jobs: [halfDoneEdit({ made: 3 * HOUR })] },
		{ state: "paused", since: 2 * HOUR },
	],
	[
		"the same with Memory switched off",
		{ off: HOUR, jobs: [halfDoneEdit({ made: 3 * HOUR })] },
		{ state: "off", since: HOUR },
	],
	[
		"a deleted chat that could not be taken out: it goes on by itself",
		{
			jobs: [
				{
					kind: "source_cleanup",
					source: "revoked",
					status: "failed",
					ended: HOUR,
				},
			],
		},
		// Whatever it ended with (`deletionRetryAt`).
		{ state: "repairing", since: HOUR },
	],
	[
		"a failed Remove, with Memory switched off since: it goes on by itself",
		{
			off: HOUR,
			jobs: [
				{
					kind: "action",
					action: "remove",
					status: "failed",
					cleanupPending: true,
					ended: 2 * HOUR,
				},
			],
		},
		// It is tried again by itself, also with Memory off (`deletionRetryAt`).
		{ state: "repairing", since: 2 * HOUR },
	],
	[
		"an erased bank that could not be deleted",
		{
			lifecycle: "erasing",
			jobs: [{ kind: "cleanup", status: "failed", ended: HOUR, epoch: 0 }],
		},
		{ state: "needs_look", reason: "deletion_failed", since: HOUR },
	],

	// The worker.
	[
		"a worker not seen for four minutes, whatever failed before",
		{ seen: 4 * MIN, jobs: [failedChat()] },
		{ state: "worker_missing", since: 4 * MIN },
	],
	[
		"an old account no worker ever had",
		{ seen: null, madeAgo: HOUR },
		{ state: "worker_missing", since: HOUR },
	],
	[
		"an account made a minute ago, before its first tick",
		{ seen: null, madeAgo: MIN },
		{ state: "healthy", since: null },
	],

	// Far too long.
	[
		"an attempt of 46 minutes",
		{ jobs: [{ status: "running", claimed: 46 * MIN }] },
		{ state: "stuck", reason: "running_too_long", since: 46 * MIN },
	],
	[
		"an attempt of 44 minutes",
		{ jobs: [{ status: "running", claimed: 44 * MIN }] },
		{ state: "learning", since: 44 * MIN },
	],
	[
		"work due for over two hours with nothing moving",
		{ jobs: [{ made: 3 * HOUR }] },
		{ state: "stuck", reason: "waiting_too_long", since: 3 * HOUR },
	],
	[
		"the same, but another of its jobs ended an hour ago",
		{
			jobs: [
				{ made: 3 * HOUR },
				{ status: "succeeded", source: "accepted", ended: HOUR },
			],
		},
		{ state: "waiting", since: 3 * HOUR },
	],
	[
		"the same, resumed a minute ago after a pause of days",
		{ served: MIN, jobs: [{ made: 50 * HOUR }] },
		{ state: "waiting", since: 50 * HOUR },
	],
	[
		"the same, resumed over two hours ago",
		{ served: 2.5 * HOUR, jobs: [{ made: 50 * HOUR }] },
		{ state: "stuck", reason: "waiting_too_long", since: 2.5 * HOUR },
	],
	[
		"a failed chat that holds the bank, with a queue behind it",
		{ jobs: [failedChat(), { made: 4 * HOUR }] },
		{ state: "failed", reason: "blocked", since: 3 * HOUR },
	],
	[
		"the same, with a deletion that nothing takes up either",
		{
			jobs: [
				failedChat(),
				{ made: 4 * HOUR },
				{ kind: "source_cleanup", source: "revoked", made: 4 * HOUR },
			],
		},
		{ state: "stuck", reason: "deletion_waiting", since: 4 * HOUR },
	],
	[
		"an old job, never tried, that became due a minute ago",
		{ jobs: [{ made: 30 * HOUR, touched: MIN }] },
		{ state: "waiting", since: 30 * HOUR },
	],
	[
		"a chat that failed for a day, after a Retry a minute ago",
		{ jobs: [RETRIED] },
		{ state: "stuck", reason: "waiting_too_long", since: 30 * HOUR },
	],
	[
		"the same, while it runs",
		{ jobs: [{ ...RETRIED, status: "running", claimed: MIN }] },
		{ state: "stuck", reason: "waiting_too_long", since: 30 * HOUR },
	],
	[
		"the same, with a message that only waits, and one that was learned ten hours ago",
		{
			jobs: [
				RETRIED,
				{ made: MIN },
				{ status: "succeeded", source: "accepted", ended: 10 * HOUR },
			],
		},
		{ state: "stuck", reason: "waiting_too_long", since: 10 * HOUR },
	],
	[
		"the same, and something was cleaned up an hour ago",
		{
			jobs: [
				RETRIED,
				{
					kind: "source_cleanup",
					source: "revoked",
					status: "succeeded",
					ended: HOUR,
				},
			],
		},
		{ state: "waiting", since: 31 * HOUR },
	],
	[
		"the same, though a repair found nothing to do an hour ago",
		{
			jobs: [
				RETRIED,
				{ kind: "bank_repair", status: "succeeded", ended: HOUR },
			],
		},
		{ state: "stuck", reason: "waiting_too_long", since: 30 * HOUR },
	],
	[
		"a chat first tried under two hours ago that waits on Hindsight",
		{
			jobs: [
				{
					code: "native_consolidation_waiting",
					made: 5 * HOUR,
					began: 1.9 * HOUR,
					touched: MIN,
					attempts: 9,
				},
			],
		},
		{ state: "waiting", since: 5 * HOUR },
	],
	[
		"an old chat that self-repair took up again a minute ago",
		{ jobs: [{ ...RETRIED, outages: 2 }] },
		{ state: "waiting", since: 31 * HOUR },
	],
	[
		"a chat repair had set aside a day ago, after a Retry a minute ago",
		{ setAsides: [26 * HOUR], setAsideNow: { ...RETRIED, resent: true } },
		{ state: "waiting", since: 31 * HOUR },
	],
	[
		"a long import: one was tried hours ago, and they are learned one by one",
		{
			jobs: [
				{ ...RETRIED, code: "native_bank_busy_waiting" },
				...[1, 2, 3].map(() => ({ made: 40 * HOUR })),
				{ status: "succeeded", source: "accepted", ended: 20 * MIN },
			],
		},
		{ state: "waiting", since: 40 * HOUR },
	],
	[
		"a chat tried before a pause",
		{ paused: 5 * HOUR, jobs: [RETRIED] },
		{ state: "paused", since: 5 * HOUR },
	],
	[
		"the same, resumed an hour ago",
		{ served: HOUR, jobs: [RETRIED] },
		{ state: "waiting", since: 31 * HOUR },
	],
	[
		"a deletion of hours ago, after a Retry a minute ago",
		{
			jobs: [{ ...RETRIED, kind: "source_cleanup", source: "revoked" }],
		},
		{ state: "stuck", reason: "deletion_waiting", since: 31 * HOUR },
	],

	// Not learned.
	[
		"a chat that failed, and hours later nothing took it up",
		{ jobs: [failedChat(), failedChat({ ended: 2.5 * HOUR })] },
		{ state: "failed", since: 3 * HOUR },
	],
	[
		"chats behind one that could not be published, the same",
		{
			jobs: [
				failedChat(),
				{ status: "failed", code: BLOCKED, ended: 2.5 * HOUR },
			],
		},
		{ state: "failed", reason: "blocked", since: 3 * HOUR },
	],
	[
		"a chat never sent that failed on its own account",
		{ jobs: [{ status: "failed", code: "memory_edit_rejected", ended: MIN }] },
		{ state: "failed", since: MIN },
	],
	[
		"an outage of hours, though its chat is tried again every quarter hour",
		{
			jobs: [
				failedChat({
					code: "native_unavailable",
					retryable: true,
					outages: 12,
					made: 3 * HOUR,
					ended: MIN,
				}),
				{ status: "failed", code: BLOCKED, retryable: true, ended: MIN },
			],
		},
		{ state: "failed", since: 3 * HOUR },
	],
	[
		"the same, while the chat has its next try",
		{ jobs: [{ sent: true, outages: 12, made: 3 * HOUR, touched: MIN }] },
		{ state: "failed", since: 3 * HOUR },
	],
	[
		"a chat that failed and a worker that is off",
		{ workerOff: true, jobs: [failedChat({ ended: MIN })] },
		{ state: "failed", since: MIN },
	],
	[
		"a chat holding replacements before repair tried it again",
		{ jobs: [failedChat({ holds: "replacement" })] },
		{ state: "failed", since: 3 * HOUR },
	],
	[
		"a failed edit with something left to undo",
		{
			jobs: [
				{ kind: "action", status: "failed", cleanupPending: true, ended: HOUR },
			],
		},
		{ state: "failed", since: HOUR },
	],
	[
		"a failed bank setup",
		{ jobs: [{ kind: "provision", status: "failed", ended: HOUR }] },
		{ state: "failed", since: HOUR },
	],
	[
		"a failed repair",
		{ jobs: [{ kind: "bank_repair", status: "failed", ended: HOUR }] },
		{ state: "failed", since: HOUR },
	],
	[
		"two chats repair took out today",
		{ setAsides: [HOUR, 2 * HOUR] },
		{ state: "set_aside", since: 2 * HOUR },
	],
	[
		"a chat sent again by hand that then met a blocked bank",
		{ jobs: [failedChat({ sent: false, resent: true, code: BLOCKED })] },
		{ state: "failed", reason: "blocked", since: 3 * HOUR },
	],

	// Under way.
	[
		"a chat that failed just now, which self-repair sends once more",
		{ jobs: [failedChat({ ended: MIN })] },
		{ state: "repairing", since: MIN },
	],
	[
		"chats behind one that could not be published, which it frees",
		{
			jobs: [
				failedChat({ ended: HOUR }),
				{ status: "failed", code: BLOCKED, ended: MIN },
			],
		},
		{ state: "repairing", since: HOUR },
	],
	[
		"what self-repair takes up, resumed a minute ago after a long pause",
		{ served: MIN, jobs: [failedChat({ ended: 50 * HOUR })] },
		{ state: "repairing", since: 50 * HOUR },
	],
	[
		"an outage of a few minutes",
		{
			jobs: [
				failedChat({
					code: "native_unavailable",
					retryable: true,
					outages: 3,
					ended: MIN,
				}),
			],
		},
		{ state: "repairing", since: MIN },
	],
	[
		"a chat to be taken out, after its one more try",
		{ jobs: [failedChat({ repairTry: 1, ended: MIN })] },
		{ state: "repairing", since: MIN },
	],
	[
		"what self-repair would take up, held by a pause",
		{ paused: 5 * HOUR, jobs: [failedChat()] },
		{ state: "paused", since: 5 * HOUR },
	],
	[
		"a repair running, with the chats it is about still failed",
		{
			jobs: [
				failedChat(),
				{ status: "failed", code: BLOCKED },
				{ kind: "bank_repair", status: "running", claimed: 60, made: 2 * MIN },
			],
		},
		{ state: "repairing", since: 2 * MIN },
	],
	[
		"a chat repair is trying once more",
		{ jobs: [{ sent: true, repairTry: true, made: HOUR, touched: MIN }] },
		{ state: "repairing", since: MIN },
	],
	[
		"a paused lane, however long its work waits",
		{ paused: 5 * HOUR, jobs: [{ made: 4 * HOUR }] },
		{ state: "paused", since: 5 * HOUR },
	],
	[
		"a paused lane and an old deletion, with Memory switched off",
		{
			paused: 5 * HOUR,
			off: 9 * HOUR,
			jobs: [{ kind: "source_cleanup", source: "revoked", made: 4 * HOUR }],
		},
		{ state: "stuck", reason: "deletion_waiting", since: 4 * HOUR },
	],
	[
		"an erased bank's cleanup, which no pause holds",
		{ paused: 5 * HOUR, jobs: [{ kind: "cleanup", made: 4 * HOUR }] },
		{ state: "stuck", reason: "deletion_waiting", since: 4 * HOUR },
	],
	[
		"a pause, with Memory switched off and nothing left to do",
		{ paused: 5 * HOUR, off: 9 * HOUR },
		{ state: "off", since: 9 * HOUR },
	],
	[
		"a chat being learned while another waits",
		{ jobs: [{ status: "running", claimed: 90 }, { made: HOUR }] },
		{ state: "learning", since: 90 },
	],
	[
		"a chat waiting",
		{ jobs: [{ made: 5 * MIN }] },
		{ state: "waiting", since: 5 * MIN },
	],
	[
		"a chat waiting for Hindsight",
		{
			jobs: [
				{
					code: "native_retain_waiting",
					sent: true,
					attempts: 2,
					due: 5,
					made: 20 * MIN,
					touched: 10,
				},
			],
		},
		{ state: "waiting", since: 20 * MIN },
	],

	// Nothing to learn, or nothing left.
	[
		"Memory switched off, with an old failure",
		{ off: 9 * HOUR, seen: HOUR, jobs: [failedChat()] },
		{ state: "off", since: 9 * HOUR },
	],
	[
		"a Memory being deleted",
		{
			lifecycle: "erasing_account",
			jobs: [{ kind: "cleanup", status: "running", claimed: 60, epoch: 0 }],
		},
		{ state: "erasing", since: null },
	],
	[
		"an account on the old Memory",
		{ authority: "legacy" },
		{ state: "not_on_hindsight", since: null },
	],
	[
		"an account whose move began a moment ago, with queued work",
		{ authority: "preparing", madeAgo: MIN, jobs: [{ made: 30 * HOUR }] },
		{ state: "not_on_hindsight", since: null },
	],
	[
		"a person without a Memory account",
		{ authority: "none", seen: null },
		{ state: "not_on_hindsight", since: null },
	],
	["an account with nothing open", {}, { state: "healthy", since: null }],
	[
		"jobs that can change nothing any more",
		{
			jobs: [
				failedChat({ source: "revoked" }),
				failedChat({ source: "accepted" }),
				failedChat({ epoch: 0 }),
				{ source: "gone", made: 30 * HOUR },
				{ kind: "source_cleanup", source: "revoked", due: 29 * MIN },
				{ kind: "action", status: "failed" },
				{ kind: "something_new", status: "failed" },
			],
		},
		{ state: "healthy", since: null },
	],
];

describe("an account's state", () => {
	it.each(CASES)("%s", async (_name, spec, expected) => {
		account(h.userId, spec);
		expect(await shown(h.userId)).toMatchObject({
			state: expected.state,
			reason: expected.reason ?? null,
			since: expected.since === null ? null : at(expected.since),
			needsAttention: expected.attention ?? ATTENTION.includes(expected.state),
		});
	});

	it.each(CASES)(
		"is no success at the top without reason: %s",
		async (_name, spec) => {
			account(h.userId, spec);
			const { readMemoryHealth } = await health();
			const { tone } = healthHeadline(readMemoryHealth(), "ok");
			const learnsNothing =
				spec.off === undefined &&
				(spec.paused !== undefined ||
					spec.workerOff ||
					spec.lifecycle === "rollback_blocked" ||
					["legacy", "preparing"].includes(spec.authority ?? ""));
			const oldDeletion = (spec.jobs ?? []).some(
				(job) =>
					(job.kind === "cleanup" || job.kind === "source_cleanup") &&
					job.status !== "succeeded" &&
					(job.made ?? 0) > 2 * HOUR &&
					(spec.served ?? DAY) > 2 * HOUR,
			);
			if (learnsNothing || oldDeletion) expect(tone).not.toBe("success");
		},
	);

	it("covers every state", () => {
		expect(new Set(CASES.map(([, , { state }]) => state))).toEqual(
			new Set(MEMORY_ACCOUNT_STATES),
		);
	});

	it("blames neither a worker that is off nor a queue it cannot take", async () => {
		settings.hindsightWorkerEnabled = false;
		account(h.userId, { seen: 9 * HOUR, jobs: [{ made: 5 * HOUR }] });
		expect((await shown(h.userId)).state).toBe("waiting");
	});

	it("gives a worker that was just switched on, or started again, its time", async () => {
		settings.hindsightWorkerEnabled = false;
		account(h.userId, {
			seen: 72 * HOUR,
			jobs: [{ made: 60 * HOUR }, failedChat({ ended: 50 * HOUR })],
		});
		account("off", {
			seen: 72 * HOUR,
			off: 70 * HOUR,
			jobs: [{ kind: "source_cleanup", source: "revoked", made: 60 * HOUR }],
		});
		const { touchLanes } = await import("./worker-lanes");
		const later = (seconds: number) =>
			vi.setSystemTime(NOW.getTime() + seconds * 1000);
		const states = async () => [
			(await shown(h.userId)).state,
			(await shown("off")).state,
		];
		expect(await states()).toEqual(["failed", "off"]);
		settings.hindsightWorkerEnabled = true;
		// Before its first tick, and after.
		expect(await states()).toEqual(["repairing", "off"]);
		later(20);
		touchLanes("memory:host:43:0c4b");
		expect(await states()).toEqual(["repairing", "off"]);
		// It is there, but nothing moves.
		for (let seconds = 50; seconds < 2.2 * HOUR; seconds += 60) {
			later(seconds);
			touchLanes("memory:host:43:0c4b");
		}
		expect(await states()).toEqual(["failed", "stuck"]);
		// Counted from when the worker was back, said as long as it is.
		expect(await shown("off")).toMatchObject({
			reason: "deletion_waiting",
			since: at(60 * HOUR),
		});
	});

	it("still says that a worker which never comes is missing", async () => {
		settings.hindsightWorkerEnabled = false;
		account(h.userId, { seen: 72 * HOUR });
		await shown(h.userId);
		settings.hindsightWorkerEnabled = true;
		await shown(h.userId);
		vi.setSystemTime(NOW.getTime() + 4 * MIN * 1000);
		expect(await shown(h.userId)).toMatchObject({
			state: "worker_missing",
			since: at(72 * HOUR),
		});
	});

	it("does not call a queue stuck while a deploy drains", async () => {
		account(h.userId, { jobs: [{ made: 5 * HOUR }] });
		const { setDraining } = await import("../chat-turn/draining");
		setDraining(true);
		expect((await shown(h.userId)).state).toBe("waiting");
	});
});

describe("which jobs count", () => {
	it("agrees with the Memory page's own status line", async () => {
		account(h.userId);
		const { memoryBankStatus } = await import("./native-read");
		const { matters, readMemoryJobs } = await health();
		const sources = ["pending", "staged", "accepted", "revoked", "repair_held"];
		const specs: JobSpec[] = [
			"source",
			"source_cleanup",
			"provision",
			"quarantine_extract",
			"something_new",
		].flatMap((kind) =>
			(["queued", "running", "failed", "cancelled"] as const).flatMap(
				(status) => [
					...sources.map((source) => ({ kind, status, source })),
					{ kind, status },
				],
			),
		);
		for (const status of ["queued", "running", "failed", "cancelled"] as const)
			for (const action of ["add", "edit", "remove"] as const)
				for (const cleanupPending of [true, false])
					specs.push({ kind: "action", status, action, cleanupPending });
		for (const due of [MIN, 29 * MIN])
			specs.push({ kind: "source_cleanup", source: "revoked", due });
		for (const spec of specs) {
			const id = addJob(h.userId, spec);
			const counted = readMemoryJobs(h.userId).filter(matters).length > 0;
			expect(
				counted,
				`${JSON.stringify(spec)}: memoryBankStatus (native-read.ts) and matters (admin-health.ts) must count the same jobs`,
			).toBe(
				memoryBankStatus(h.userId, {
					id: `bank-${h.userId}`,
					epoch: 1,
				}) !== "ready",
			);
			h.fixture.sqlite
				.prepare("DELETE FROM memory_delivery_jobs WHERE id = ?")
				.run(id);
		}
	});

	it("leaves out a deleted project's bank, and counts a chat put off to later", async () => {
		account(h.userId);
		insert("memory_banks", {
			id: "retired",
			user_id: h.userId,
			scope_key: "project:1",
			epoch: 1,
			status: "retired",
		});
		addJob(h.userId, failedChat({ bank: "retired" }));
		addJob(h.userId, { due: HOUR, attempts: 1 });
		expect((await shown(h.userId)).counts).toEqual({
			waiting: 1,
			failed: 0,
			setAside: 0,
		});
	});
});

describe("counts, lanes and the overall numbers", () => {
	it("counts per account and in all, and lists the worst first", async () => {
		account(h.userId, {
			jobs: [
				{ made: 2 * HOUR },
				{ made: HOUR },
				{ status: "running", claimed: 60 },
				{ status: "succeeded", source: "accepted", ended: 7 * MIN },
				{ status: "succeeded", source: "revoked", ended: 5 * MIN },
				{ kind: "action", action: "add", status: "succeeded", ended: 1 },
			],
		});
		account("blocked", {
			jobs: [
				failedChat(),
				{ status: "failed", code: BLOCKED, ended: 3 * HOUR },
				failedChat({ sent: false, resent: true }),
			],
		});
		account("fine", { paused: undefined });
		account("gone", {
			jobs: [
				{ kind: "cleanup", epoch: 0 },
				{ kind: "cleanup", epoch: 0, status: "failed" },
				failedChat(),
			],
		});
		h.fixture.sqlite.prepare("DELETE FROM users WHERE id = 'gone'").run();
		h.fixture.seedUser("detached-shared-content-owner");

		const { readMemoryHealth } = await health();
		const report = readMemoryHealth();
		expect(report.accounts.map((row) => [row.userId, row.state])).toEqual([
			["blocked", "failed"],
			[h.userId, "learning"],
			["fine", "healthy"],
		]);
		expect(report.accounts[0].counts).toEqual({
			waiting: 0,
			failed: 2,
			setAside: 1,
		});
		expect(report.accounts[0].counts).not.toHaveProperty("repairing");
		expect(report.accounts[1]).toMatchObject({
			name: null,
			email: `${h.userId}@example.com`,
			lastLearnedAt: at(5 * MIN),
			oldestWaitingAt: at(2 * HOUR),
			counts: { waiting: 2, failed: 0, setAside: 0 },
			lane: {
				workerId: "memory:host:42:0c4a-nonce",
				release: "1bcb4ba69",
				seenAt: at(10),
				pausedAt: null,
			},
		});
		expect(report.overall).toEqual({
			needsAttention: 1,
			waiting: 2,
			failed: 2,
			setAside: 1,
			oldestWaitingAt: at(2 * HOUR),
			worker: { on: true, restoreHold: false, draining: false },
			notLearning: { paused: 0, notOnHindsight: 0 },
			deletedAccounts: { waiting: 1, late: 0, failed: 1 },
		});
	});

	it("counts who learns nothing, whatever else their state says", async () => {
		account(h.userId);
		account("paused", { paused: HOUR });
		account("paused-failed", {
			paused: HOUR,
			jobs: [{ status: "failed", code: "memory_edit_rejected", ended: MIN }],
		});
		account("paused-off", { paused: HOUR, off: HOUR });
		account("legacy", { authority: "legacy" });
		account("legacy-off", { authority: "legacy", off: HOUR });
		account("moving", { authority: "preparing" });
		// Never used Memory: the first message makes the account.
		account("nobody", { authority: "none", seen: null });
		const { readMemoryHealth } = await health();
		const counted = () => readMemoryHealth().overall.notLearning;
		settings.hindsightNewAccountsEnabled = true;
		expect(counted()).toEqual({ paused: 2, notOnHindsight: 2 });
		// Then that account would be on the old Memory.
		settings.hindsightNewAccountsEnabled = false;
		expect(counted()).toEqual({ paused: 2, notOnHindsight: 3 });
	});

	it("counts a deleted account's deletion as late after two hours of a worker at work", async () => {
		account(h.userId);
		const gone = (id: string, made: number) =>
			insert("memory_delivery_jobs", {
				id,
				user_id: "tenant-of-nobody",
				tenant_id: "tenant-of-nobody",
				bank_id: id,
				epoch: 0,
				kind: "cleanup",
				status: "queued",
				request_id: id,
				created_at: now - made,
				updated_at: now - MIN,
			});
		gone("old", 3 * HOUR);
		gone("new", HOUR);
		// One Hindsight did not do goes on by itself as well, and one that nothing
		// can mend does not.
		gone("undone", 4 * HOUR);
		gone("broken", HOUR);
		const failed = h.fixture.sqlite.prepare(
			"UPDATE memory_delivery_jobs SET status = 'failed', error_code = ?, retryable = ?, completed_at = ? WHERE id = ?",
		);
		failed.run("native_unavailable", 1, now - MIN, "undone");
		failed.run("memory_job_malformed", 0, now - MIN, "broken");
		const { readMemoryHealth } = await health();
		const counted = () => readMemoryHealth().overall.deletedAccounts;
		expect(counted()).toEqual({ waiting: 3, late: 2, failed: 1 });
		expect(healthHeadline(readMemoryHealth(), "ok")).toMatchObject({
			tone: "warning",
			title: "admin.memoryHealth.headline.deletedAccounts",
			count: 3,
		});
		// The worker is back since an hour: it had no time yet.
		h.fixture.sqlite
			.prepare("UPDATE memory_worker_lanes SET updated_at = ?")
			.run(now - HOUR);
		expect(counted()).toEqual({ waiting: 3, late: 0, failed: 1 });
		expect(healthHeadline(readMemoryHealth(), "ok").text).not.toBe(
			"admin.memoryHealth.headline.fineText",
		);
	});

	it("counts what goes on by itself apart from what failed", async () => {
		account(h.userId, {
			jobs: [
				failedChat({ ended: MIN }),
				{ status: "failed", code: BLOCKED, ended: MIN },
				{ status: "failed", code: "memory_edit_rejected", ended: MIN },
			],
		});
		const { readMemoryHealth, readMemoryAccountHealth } = await health();
		const counts = { waiting: 0, failed: 1, repairing: 2, setAside: 0 };
		expect((await shown(h.userId)).counts).toEqual(counts);
		expect(readMemoryHealth().overall).toMatchObject(counts);
		expect(
			readMemoryAccountHealth(h.userId)
				?.problems.map(({ status }) => status)
				.sort(),
		).toEqual(["failed", "retrying", "retrying"]);
	});

	it("says that the worker is off or held", async () => {
		settings.hindsightWorkerEnabled = false;
		settings.hindsightRestoreHold = true;
		const { readMemoryHealth } = await health();
		expect(readMemoryHealth().overall.worker).toEqual({
			on: false,
			restoreHold: true,
			draining: false,
		});
	});
});

describe("which actions apply", () => {
	const none = { retry: 0, repair: 0, clear: 0, pause: true, resume: false };
	it.each<[string, AccountSpec, Partial<typeof none>]>([
		["nothing open", {}, {}],
		[
			"a failed chat never sent, whatever its code",
			{ jobs: [{ status: "failed", code: "memory_edit_rejected" }] },
			{ retry: 1 },
		],
		[
			"a failed chat in Hindsight",
			{ jobs: [failedChat()] },
			{ retry: 1, repair: 1 },
		],
		[
			"a chat set aside",
			{ jobs: [failedChat({ sent: false, resent: true })] },
			{ retry: 1 },
		],
		[
			"a withdrawn, a learned and an old Memory's chat",
			{
				jobs: [
					failedChat({ source: "revoked" }),
					failedChat({ source: "accepted" }),
					failedChat({ epoch: 0 }),
				],
			},
			{},
		],
		[
			"a chat said before Memory was last switched off",
			{ jobs: [failedChat({ consent: 0 })] },
			{},
		],
		[
			"a chat whose own repair holds accepted ones",
			{ jobs: [failedChat({ holds: "replacement" })] },
			{ retry: 1, repair: 1 },
		],
		[
			"a statement the person wrote",
			{ jobs: [failedChat({ authored: true })] },
			{ retry: 1 },
		],
		[
			"a failed note that blocks",
			{
				jobs: [
					{ kind: "action", action: "add", status: "failed", holds: "note" },
				],
			},
			{ retry: 1 },
		],
		[
			"a failed edit that blocks nothing",
			{ jobs: [{ kind: "action", status: "failed", cleanupPending: true }] },
			{},
		],
		[
			"an edit the person cancelled",
			{ jobs: [{ kind: "action", status: "cancelled", holds: "replacement" }] },
			{},
		],
		[
			"a repair under way",
			{ jobs: [failedChat(), { kind: "bank_repair" }] },
			{ retry: 1 },
		],
		[
			"queued chats that are gone and never sent",
			{ jobs: [{ source: "gone" }, { source: "revoked" }] },
			{ clear: 2 },
		],
		[
			"queued work that is no dead chat",
			{
				jobs: [
					{ source: "revoked", sent: true },
					{ source: "pending" },
					{ source: "accepted" },
					{ kind: "source_cleanup", source: "revoked" },
					{ kind: "action", action: "remove" },
					{ kind: "cleanup" },
				],
			},
			{},
		],
		[
			"a paused lane",
			{ paused: HOUR, jobs: [failedChat()] },
			{ retry: 1, repair: 1, pause: false, resume: true },
		],
		[
			"Memory switched off",
			{ off: HOUR, jobs: [failedChat(), { source: "revoked" }] },
			{ clear: 1 },
		],
		[
			"an account being deleted",
			{ lifecycle: "erasing", jobs: [failedChat()] },
			{ pause: false },
		],
		[
			"the old Memory, paused in advance",
			{ authority: "legacy", paused: HOUR },
			{ pause: false, resume: true },
		],
	])("%s", async (_name, spec, expected) => {
		account(h.userId, spec);
		expect((await shown(h.userId)).actions).toEqual({ ...none, ...expected });
	});

	it("says of each job what it says of the account", async () => {
		account(h.userId, {
			jobs: [failedChat(), failedChat(), { source: "gone" }, {}],
		});
		const { readMemoryJobs } = await health();
		const jobs = readMemoryJobs(h.userId);
		const { actions } = await shown(h.userId);
		expect(jobs.filter((job) => job.retryNow)).toHaveLength(actions.retry);
		expect(jobs.filter((job) => job.repairNow)).toHaveLength(actions.repair);
		expect(jobs.filter((job) => job.clearNow)).toHaveLength(actions.clear);
		expect(actions).toMatchObject({ retry: 1, repair: 1, clear: 1 });
	});
});

describe("what the actions do", () => {
	const press = async (
		action: MemoryHealthAction,
		userId = h.userId,
	): Promise<MemoryHealthActionResponse> => {
		const { runMemoryHealthAction } = await import("./admin-health-actions");
		const answer = await runMemoryHealthAction({ userId, action, by: "admin" });
		if (!answer) throw new Error("no such account");
		return answer;
	};
	const jobRows = () =>
		h.fixture.sqlite
			.prepare(
				"SELECT id, status, error_code AS code, control_revision AS consent, retry_state_json AS state FROM memory_delivery_jobs",
			)
			.all() as {
			id: string;
			status: string;
			code: string | null;
			consent: number;
			state: string | null;
		}[];
	const status = (id: string) => jobRows().find((row) => row.id === id)?.status;

	/** One job of every kind there is a rule about, and what Retry does with it. */
	function mixed() {
		account(h.userId);
		insert("projects", { id: "garden", user_id: h.userId, name: "Garden" });
		insert("memory_banks", {
			id: "bank-garden",
			user_id: h.userId,
			scope_key: "project:garden",
			epoch: 1,
		});
		const add = (job: JobSpec) => addJob(h.userId, job);
		const failedAction = (job: JobSpec): JobSpec => ({
			kind: "action",
			status: "failed",
			...job,
		});
		return {
			taken: {
				erasedBank: add({ kind: "cleanup", status: "failed", epoch: 0 }),
				withdrawnChat: add({
					kind: "source_cleanup",
					source: "revoked",
					status: "failed",
				}),
				removal: add(failedAction({ action: "remove", cleanupPending: true })),
				cancelledRemoval: add(
					failedAction({
						action: "remove",
						cleanupPending: true,
						status: "cancelled",
						consent: 0,
					}),
				),
				note: add(
					failedAction({ action: "add", holds: "note", bank: "bank-garden" }),
				),
				halfDoneEdit: add(
					failedAction({ cleanupPending: true, intent: { proposal: [] } }),
				),
				undoneEdit: add(
					failedAction({
						status: "cancelled",
						consent: 0,
						intent: { proposal: [], rollbackPending: true },
					}),
				),
				firstSent: add(failedChat({ said: 9 })),
				neverSent: add({ status: "failed", code: BLOCKED }),
				setAside: add(failedChat({ sent: false, resent: true })),
				refusedEdit: add({ status: "failed", code: "memory_edit_rejected" }),
			},
			// Self-repair sends them again, or sets them aside: nobody is needed.
			byThemselves: {
				nextSent: add(failedChat({ said: 5 })),
				alreadyTried: add(failedChat({ repairTry: 1 })),
				// Behind the project bank's note.
				refused: add(
					failedChat({
						bank: "bank-garden",
						code: "memory_dependency_check_rejected",
					}),
				),
			},
			needRetry: {
				// Behind the half-done Edit.
				refusedUnsent: add(
					failedChat({ sent: false, code: "memory_dependency_check_rejected" }),
				),
			},
			left: {
				withdrawn: add(failedChat({ source: "revoked" })),
				learned: add(failedChat({ source: "accepted" })),
				beforeSwitchOff: add(failedChat({ consent: 0 })),
				cancelledEdit: add(
					failedAction({ status: "cancelled", holds: "replacement" }),
				),
				plainEdit: add(failedAction({})),
				// It met the half-done one; its person starts it again.
				editNotStarted: add(
					failedAction({ code: "memory_curation_publication_held" }),
				),
				setup: add({ kind: "provision", status: "failed" }),
				gone: add({ source: "gone" }),
				queued: add({}),
				learnedUnsent: add({ source: "accepted" }),
			},
		};
	}

	it("offers for Retry exactly what Retry takes up, whatever failed", async () => {
		const jobs = mixed();
		const { actions } = await shown(h.userId);
		const { readMemoryAccountHealth } = await health();
		const offered = readMemoryAccountHealth(h.userId)
			?.problems.filter((problem) => problem.retryable)
			.map((problem) => problem.jobId);
		const before = new Map(jobRows().map((row) => [row.id, row.status]));

		const answer = await press("retry");

		const taken = jobRows()
			.filter((row) => row.status !== before.get(row.id))
			.map((row) => row.id);
		expect(new Set(taken)).toEqual(new Set(Object.values(jobs.taken)));
		expect(new Set(offered)).toEqual(new Set(taken));
		expect(answer).toMatchObject({
			action: "retry",
			affected: taken.length,
			later: {
				byThemselves: Object.keys(jobs.byThemselves).length,
				needRetry: Object.keys(jobs.needRetry).length,
			},
		});
		expect(actions.retry).toBe(taken.length);
		// One truth: what follows by itself is not among the failed.
		const counts = answer.detail.account.counts;
		expect(counts.repairing).toBe(Object.keys(jobs.byThemselves).length);
		for (const id of taken)
			expect(jobRows().find((row) => row.id === id)).toMatchObject({
				status: "queued",
				code: null,
				state: expect.stringContaining('"waits":1'),
			});
		// Settings of before the last switch would refuse them again.
		for (const id of [jobs.taken.cancelledRemoval, jobs.taken.undoneEdit])
			expect(jobRows().find((row) => row.id === id)?.consent).toBe(1);
		expect(answer.detail.account).toEqual(await shown(h.userId));

		const after = jobRows();
		expect(answer.detail.account.actions.retry).toBe(0);
		expect(await press("retry")).toMatchObject({ affected: 0 });
		expect(jobRows()).toEqual(after);
	});

	it("agrees with the verdict of each job, asked one by one", async () => {
		const jobs = mixed();
		const { db } = await import("$lib/server/db");
		const rules = await import("./bank-repair-rules");
		const retry = await import("./bank-retry-rules");
		db.transaction((tx) => {
			const outlook = retry.readRepairOutlook(tx, h.userId);
			const planned = new Set(outlook.retry.map(({ jobId }) => jobId));
			// Only for want of its turn: the verdict of the job alone allows it,
			// or says that an Edit comes first.
			const later = new Set(outlook.left);
			const behindEdit = new Set<string>();
			for (const { id } of jobRows()) {
				const ask = { userId: h.userId, jobId: id };
				const verdicts = [
					rules.chatReopenVerdict(tx, ask),
					retry.ownerReopenVerdict(tx, ask),
				];
				if (verdicts.some((said) => !said.applies && said.why === "edit_first"))
					behindEdit.add(id);
				expect(
					verdicts.some(({ applies }) => applies) || behindEdit.has(id),
					id,
				).toBe(planned.has(id) || later.has(id));
			}
			expect(behindEdit).toEqual(new Set([jobs.needRetry.refusedUnsent]));
			// What a look says beforehand is what the Retry says afterwards.
			expect(new Set(outlook.following())).toEqual(
				new Set(Object.values(jobs.byThemselves)),
			);
		});
	});

	it("repairs one chat for each bank, and clears only what is dead", async () => {
		const jobs = mixed();
		const { actions } = await shown(h.userId);
		expect(actions).toMatchObject({ repair: 2, clear: 1 });

		const cleared = await press("clear");
		expect(cleared.affected).toBe(1);
		expect(status(jobs.left.gone)).toBe("cancelled");
		expect(status(jobs.left.queued)).toBe("queued");
		expect((await press("clear")).affected).toBe(0);

		const repaired = await press("repair");
		expect(repaired.affected).toBe(2);
		expect(repaired).not.toHaveProperty("later");
		expect(
			h.fixture.sqlite
				.prepare(
					"SELECT count(*) AS n FROM memory_delivery_jobs WHERE kind = 'bank_repair' AND status = 'queued'",
				)
				.get(),
		).toEqual({ n: 2 });
		expect(repaired.detail.account.actions.repair).toBe(0);
		expect((await press("repair")).affected).toBe(0);
	});

	it("retries deletions while the person's Memory is off, and nothing else", async () => {
		const jobs = mixed();
		h.fixture.sqlite.exec("UPDATE users SET memory_enabled = 0");
		expect((await shown(h.userId)).actions.retry).toBe(4);
		const answer = await press("retry");
		expect(answer.affected).toBe(4);
		const { erasedBank, withdrawnChat, removal, cancelledRemoval, ...rest } =
			jobs.taken;
		for (const id of [erasedBank, withdrawnChat, removal, cancelledRemoval])
			expect(status(id)).toBe("queued");
		for (const id of Object.values(rest)) expect(status(id)).not.toBe("queued");
	});

	it("retries the cleanup of a Memory being deleted, and nothing for a stranger", async () => {
		account("other", {
			jobs: [{ kind: "cleanup", status: "failed", epoch: 0 }],
		});
		account(h.userId, {
			lifecycle: "erasing",
			jobs: [
				{ kind: "cleanup", status: "failed", epoch: 0 },
				{ kind: "source_cleanup", source: "revoked", status: "failed" },
			],
		});
		expect((await shown(h.userId)).actions.retry).toBe(1);
		expect((await press("retry")).affected).toBe(1);
		expect((await shown("other")).actions.retry).toBe(1);
	});

	it("pauses and resumes the lane, never the person's Memory, and wakes the worker", async () => {
		account(h.userId);
		h.fixture.seedUser("admin");
		const jobs = await import("../jobs");
		const wake = vi.spyOn(jobs, "wake").mockImplementation(() => {});
		const paused = await press("pause");
		expect(paused).toMatchObject({
			affected: 1,
			detail: { account: { state: "paused", actions: { resume: true } } },
		});
		expect((await press("pause")).affected).toBe(0);
		expect(
			h.fixture.sqlite
				.prepare("SELECT paused_by AS by FROM memory_worker_lanes")
				.get(),
		).toEqual({ by: "admin" });
		expect(wake).not.toHaveBeenCalled();
		expect(await press("resume")).toMatchObject({
			affected: 1,
			detail: { account: { state: "healthy" } },
		});
		expect(wake).toHaveBeenCalledTimes(1);
		expect((await press("resume")).affected).toBe(0);
		expect(wake).toHaveBeenCalledTimes(1);
		expect(
			h.fixture.sqlite
				.prepare("SELECT memory_enabled AS on_ FROM users WHERE id = ?")
				.get(h.userId),
		).toEqual({ on_: 1 });
	});

	it("shows a failed repair no longer once its chat needs none", async () => {
		account(h.userId);
		const chat = addSource(h.userId, `bank-${h.userId}`, {
			state: "accepted",
			event: "message:chat",
			sent: true,
		});
		const repair = addJob(h.userId, { kind: "bank_repair", status: "failed" });
		const named = h.fixture.sqlite.prepare(
			"UPDATE memory_delivery_jobs SET request_id = ? WHERE id = ?",
		);
		named.run(`bank-repair:${chat}:0`, repair);
		expect((await shown(h.userId)).state).toBe("healthy");
		h.fixture.sqlite.exec(
			"UPDATE memory_source_revisions SET state = 'pending'",
		);
		expect((await shown(h.userId)).state).toBe("failed");
	});

	it("says that a bank a repair closed needs a look", async () => {
		account(h.userId);
		h.fixture.sqlite.exec("UPDATE memory_banks SET status = 'repair_blocked'");
		expect(await shown(h.userId)).toMatchObject({
			state: "needs_look",
			reason: "bank_closed",
			since: null,
		});
	});
});

describe("an Edit nobody can read", () => {
	it("is left to a person, and hides nobody else's", async () => {
		account(h.userId, { jobs: [halfDoneEdit({ made: 3 * HOUR })] });
		h.fixture.sqlite
			.prepare("UPDATE memory_actions SET intent_json = '{'")
			.run();
		account("somebody", { jobs: [halfDoneEdit()] });
		account("another", {
			jobs: [
				{
					kind: "action",
					action: "remove",
					status: "failed",
					cleanupPending: true,
				},
			],
		});
		expect(await shown(h.userId)).toMatchObject({
			state: "needs_look",
			reason: "blocked_for_good",
		});
		expect(await shown("somebody")).toMatchObject({ state: "repairing" });
		expect(await shown("another")).toMatchObject({ state: "repairing" });
	});
});

describe("one account's problems", () => {
	/** The one line of an account that needs a look though nothing failed. */
	const cause = async (spec: AccountSpec) => {
		account(h.userId, spec);
		const { readMemoryAccountHealth } = await health();
		const detail = readMemoryAccountHealth(h.userId);
		expect(detail?.account.needsAttention).toBe(true);
		expect(detail?.problemsTotal).toBe(detail?.problems.length);
		return detail?.problems.map(({ kind, status, waitsFor, since }) => [
			kind,
			status,
			waitsFor,
			since,
		]);
	};
	const old: JobSpec = { ...RETRIED, made: 50 * HOUR };
	it.each<[string, AccountSpec, string, string, number]>([
		[
			"work nobody took up",
			{ jobs: [{ made: 3 * HOUR }, { made: 4 * HOUR }] },
			"chat",
			"turn",
			4 * HOUR,
		],
		["a retried chat", { jobs: [old] }, "chat", "turn", 50 * HOUR],
		[
			"one behind other work of its Memory",
			{ jobs: [{ ...old, code: "native_bank_busy_waiting" }] },
			"chat",
			"other_work",
			50 * HOUR,
		],
		[
			"one behind a repair",
			{ jobs: [{ ...old, code: "native_bank_repair_waiting" }] },
			"chat",
			"repair",
			50 * HOUR,
		],
		[
			"one Hindsight still works on",
			{ jobs: [{ ...old, code: "native_retain_waiting" }] },
			"chat",
			"hindsight",
			50 * HOUR,
		],
		[
			"one that is being worked on",
			{ jobs: [{ ...old, status: "running", claimed: MIN }] },
			"chat",
			"running",
			50 * HOUR,
		],
		[
			"a pause of days",
			{ paused: 30 * HOUR, jobs: [{ made: 28 * HOUR }] },
			"chat",
			"resume",
			28 * HOUR,
		],
		[
			"a deletion, though a message waits longer",
			{
				jobs: [
					{ made: 60 * HOUR },
					{
						...old,
						kind: "source_cleanup",
						source: "revoked",
						code: "native_bank_busy_waiting",
					},
				],
			},
			"cleanup",
			"other_work",
			50 * HOUR,
		],
		[
			"a long outage, on its next try",
			{ jobs: [{ ...old, outages: 12 }] },
			"chat",
			"turn",
			50 * HOUR,
		],
		[
			"a chat on its next try after its own check",
			{
				jobs: [
					{ ...old, repairTry: 1 },
					{ made: 3 * HOUR, began: 3 * HOUR },
				],
			},
			"chat",
			"turn",
			50 * HOUR,
		],
	])(
		"name the oldest one waiting when nothing failed: %s",
		async (_name, spec, kind, waitsFor, since) => {
			expect(await cause(spec)).toEqual([
				[kind, "unfinished", waitsFor, at(since)],
			]);
		},
	);

	it("name nothing that waits where something failed, or nobody is asked to look", async () => {
		account(h.userId, { jobs: [failedChat(), { made: 4 * HOUR }] });
		account("fine", { jobs: [{ made: HOUR }] });
		const { readMemoryAccountHealth } = await health();
		expect(
			readMemoryAccountHealth(h.userId)?.problems.map(({ status }) => status),
		).toEqual(["failed"]);
		expect(readMemoryAccountHealth("fine")?.problems).toEqual([]);
	});

	it("lists each with its kind, group, tries and next try, and nothing that is normal", async () => {
		account("someone-else", { jobs: [failedChat()] });
		account(h.userId);
		const ids = {
			chat: addJob(
				h.userId,
				failedChat({ sent: false, attempts: 3, ended: 9 * HOUR }),
			),
			aside: addJob(
				h.userId,
				failedChat({ sent: false, resent: true, ended: 8 * HOUR }),
			),
			note: addJob(h.userId, {
				kind: "action",
				action: "add",
				status: "failed",
				cleanupPending: true,
				code: "memory_no_facts",
				ended: 7 * HOUR,
			}),
			edit: addJob(h.userId, {
				kind: "action",
				status: "failed",
				cleanupPending: true,
				code: "memory_edit_rejected",
				ended: 6 * HOUR,
			}),
			repair: addJob(h.userId, {
				kind: "bank_repair",
				status: "failed",
				ended: 3 * HOUR,
			}),
			setup: addJob(h.userId, {
				kind: "provision",
				status: "failed",
				code: "native_unauthorized",
				ended: 2 * HOUR,
			}),
			long: addJob(h.userId, {
				status: "running",
				claimed: HOUR,
				made: 5 * HOUR,
			}),
			retrying: addJob(h.userId, {
				code: "native_unavailable",
				attempts: 2,
				due: 30,
				made: 50 * MIN,
			}),
			// A deletion that is not done goes on by itself, whatever it ended with.
			removal: addJob(h.userId, {
				kind: "action",
				action: "remove",
				status: "failed",
				cleanupPending: true,
				code: "native_unavailable",
				ended: 5 * HOUR,
			}),
			cleanup: addJob(h.userId, {
				kind: "source_cleanup",
				source: "revoked",
				status: "failed",
				code: "some new words",
				ended: 4 * HOUR,
				made: 30,
			}),
		};
		// Normal: waiting for its turn, and for Hindsight.
		addJob(h.userId, {});
		addJob(h.userId, {
			code: "native_consolidation_waiting",
			sent: true,
			attempts: 4,
			due: 5,
		});

		const { readMemoryAccountHealth } = await health();
		const detail = readMemoryAccountHealth(h.userId);
		expect(detail?.account).toEqual(await shown(h.userId));
		expect(detail?.problemsTotal).toBe(10);
		const line = (id: string) => {
			const problem = detail?.problems.find((row) => row.jobId === id);
			return (
				problem && [
					problem.kind,
					problem.status,
					problem.group,
					problem.code,
					problem.retryable,
				]
			);
		};
		expect(detail?.problems.map((row) => row.jobId)).toEqual(
			Object.values(ids),
		);
		expect(line(ids.chat)).toEqual([
			"chat",
			"failed",
			"not_learned",
			"memory_candidate_unaccepted",
			true,
		]);
		expect(line(ids.aside)).toEqual([
			"chat",
			"set_aside",
			"not_learned",
			"memory_candidate_unaccepted",
			true,
		]);
		expect(line(ids.note)).toEqual([
			"note",
			"failed",
			"not_learned",
			"memory_no_facts",
			false,
		]);
		expect(line(ids.edit)).toEqual([
			"edit",
			"failed",
			"edit_refused",
			"memory_edit_rejected",
			false,
		]);
		expect(line(ids.removal)).toEqual([
			"removal",
			"retrying",
			"unreachable",
			"native_unavailable",
			true,
		]);
		expect(line(ids.cleanup)).toEqual([
			"cleanup",
			"retrying",
			"unknown",
			null,
			true,
		]);
		expect(line(ids.repair)).toEqual([
			"repair",
			"failed",
			"unknown",
			null,
			false,
		]);
		expect(line(ids.setup)).toEqual([
			"bank_setup",
			"failed",
			"setup",
			"native_unauthorized",
			false,
		]);
		expect(line(ids.long)).toEqual([
			"chat",
			"running_too_long",
			"unknown",
			null,
			false,
		]);
		expect(detail?.problems[0]).toMatchObject({
			attempts: 3,
			since: at(9 * HOUR),
			nextTryAt: null,
		});
		expect(
			detail?.problems.find(({ jobId }) => jobId === ids.retrying),
		).toMatchObject({
			status: "retrying",
			attempts: 2,
			since: at(50 * MIN),
			nextTryAt: at(-30),
		});
	});

	it("does not count attempts that only waited", async () => {
		account(h.userId);
		const id = addJob(h.userId, failedChat({ attempts: 9 }));
		h.fixture.sqlite
			.prepare(
				"UPDATE memory_delivery_jobs SET retry_state_json = ? WHERE id = ?",
			)
			.run(JSON.stringify({ waits: 7 }), id);
		const { readMemoryAccountHealth } = await health();
		expect(readMemoryAccountHealth(h.userId)?.problems[0].attempts).toBe(2);
	});

	it("lists 200 of many and says how many there are", async () => {
		account(h.userId);
		for (let i = 0; i < 205; i++) addJob(h.userId, failedChat());
		const { readMemoryAccountHealth } = await health();
		const detail = readMemoryAccountHealth(h.userId);
		expect(detail?.problems).toHaveLength(200);
		expect(detail?.problemsTotal).toBe(205);
	});

	it("knows no such account", async () => {
		const { readMemoryAccountHealth } = await health();
		expect(readMemoryAccountHealth("nobody")).toBeNull();
	});
});

it("reads 20 accounts and 20,000 jobs with a fixed number of queries for each bank that has failures", async () => {
	const users = Array.from({ length: 20 }, (_, i) => account(`many-${i}`));
	const states = [
		"queued",
		"failed",
		"succeeded",
		"succeeded",
		"succeeded",
	] as const;
	h.fixture.sqlite.transaction(() => {
		for (let i = 0; i < 20_000; i++) {
			const status = states[i % states.length];
			addJob(users[i % users.length], {
				status,
				source: status === "succeeded" ? "accepted" : "pending",
				sent: i % 3 === 0,
				code: status === "failed" ? BLOCKED : undefined,
			});
		}
	})();
	const { sqlite } = await import("$lib/server/db");
	const { readMemoryHealth, readMemoryAccountHealth } = await health();
	const prepare = vi.spyOn(sqlite, "prepare");
	const timed = (read: () => unknown) => {
		prepare.mockClear();
		const from = performance.now();
		read();
		return { ms: performance.now() - from, queries: prepare.mock.calls.length };
	};
	const runs = Array.from({ length: 5 }, () => timed(readMemoryHealth));
	const one = Array.from({ length: 5 }, () =>
		timed(() => readMemoryAccountHealth("many-0")),
	);
	if (process.env.MEMORY_HEALTH_TIMINGS)
		process.stdout.write(`${JSON.stringify({ runs, one })}\n`);
	// Four of the accounts have 1,000 failures each, the others none.
	for (const run of runs) expect(run.queries).toBeLessThan(7 + 4 * 45);
	// Four of them for all accounts at once: the deletions that go on by
	// themselves, the banks whose chat has its next try right now, and the
	// messages nobody owes, with the jobs that learn them again.
	for (const run of one) expect(run.queries).toBeLessThan(12);
	// Generous: it takes about 150 ms on a quiet machine (35 without a failure),
	// and gates share theirs.
	expect(Math.min(...runs.map((run) => run.ms))).toBeLessThan(1_500);
	expect(readMemoryHealth().overall).toMatchObject({
		waiting: 4_000,
		repairing: 4_000,
	});
}, 60_000);
