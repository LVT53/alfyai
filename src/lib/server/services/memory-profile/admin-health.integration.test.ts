// The administrator's view of everybody's Memory, read from real rows.

import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryAccountState } from "$lib/memory-health-types";
import { MEMORY_ACCOUNT_STATES } from "$lib/memory-health-types";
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
	vi.useFakeTimers({ toFake: ["Date"], now: NOW });
	settings = { hindsightWorkerEnabled: true, hindsightRestoreHold: false };
	const config = await import("$lib/server/config-store");
	const base = config.getConfig();
	vi.spyOn(config, "getConfig").mockImplementation(() => ({
		...base,
		...settings,
	}));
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
	madeAgo?: number;
	jobs?: JobSpec[];
	/** Chats repair set aside, seconds ago. */
	setAsides?: number[];
}
interface JobSpec {
	/** Default `source`, a chat. */
	kind?: string;
	status?: "queued" | "running" | "failed" | "succeeded" | "cancelled";
	code?: string;
	action?: "add" | "edit" | "remove";
	cleanupPending?: boolean;
	/** The message's state, or `gone`. Default `pending` for a chat. */
	source?: string;
	sent?: boolean;
	resent?: boolean;
	consent?: number;
	epoch?: number;
	repairTry?: unknown;
	/** A sent, unpublished note or replacement is held for it. */
	holds?: "note" | "replacement";
	/** Seconds ago. */
	made?: number;
	touched?: number;
	ended?: number;
	claimed?: number;
	/** Seconds from now. */
	due?: number;
	attempts?: number;
	bank?: string;
}

function account(userId: string, spec: AccountSpec = {}): string {
	if (userId !== h.userId) h.fixture.seedUser(userId);
	const { authority = "hindsight", seen = 10 } = spec;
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
		});
	insert("memory_banks", {
		id: `bank-${userId}`,
		user_id: userId,
		scope_key: "personal",
		epoch: 1,
	});
	for (const job of spec.jobs ?? []) addJob(userId, job);
	for (const ago of spec.setAsides ?? []) {
		const id = addJob(userId, { kind: "bank_repair", status: "succeeded" });
		insert("memory_delivery_attempts", {
			id: randomUUID(),
			job_id: id,
			attempt_number: 1,
			status: "succeeded",
			finished_at: now - ago,
		});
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
	},
): string {
	const id = randomUUID();
	insert("memory_source_revisions", {
		id,
		bank_id: bankId,
		user_id: userId,
		epoch: 1,
		event_id: row.event,
		lineage_id: id,
		text: "Synthetic",
		context: row.context ?? "",
		text_hash: "hash",
		asserted_at: now,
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
						context: job.resent
							? JSON.stringify({ nativeRetainResentFrom: "operation" })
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
		kind,
		status,
		source_id: sourceId,
		action_id: actionId,
		request_id: id,
		error_code: job.code ?? null,
		retry_state_json:
			job.repairTry === undefined
				? null
				: JSON.stringify({ waits: 1, repairTry: job.repairTry }),
		attempt_count: job.attempts ?? (status === "queued" ? 0 : 1),
		current_attempt_id: attemptId,
		run_after: job.due === undefined ? null : now + job.due,
		started_at: status === "queued" ? null : now - made,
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
const failedChat = (more: JobSpec = {}): JobSpec => ({
	status: "failed",
	code: "memory_candidate_unaccepted",
	sent: true,
	ended: 3 * HOUR,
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
	},
];
const ATTENTION: readonly MemoryAccountState[] = [
	"needs_look",
	"worker_missing",
	"stuck",
	"failed",
];

const CASES: Case[] = [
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
		"a failed edit whose replacements are still in Hindsight",
		{
			jobs: [
				{ kind: "action", status: "failed", holds: "replacement", ended: HOUR },
			],
		},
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
		"a chat holding replacements that repair already tried again",
		{ jobs: [failedChat({ holds: "replacement", repairTry: 1 })] },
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
		"a deleted chat that could not be taken out",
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
		{ state: "needs_look", reason: "deletion_failed", since: HOUR },
	],
	[
		"a failed Remove, with Memory switched off since",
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
		{ state: "needs_look", reason: "deletion_failed", since: 2 * HOUR },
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
		"an old job reopened a minute ago",
		{ jobs: [{ made: 30 * HOUR, touched: MIN }] },
		{ state: "waiting", since: 30 * HOUR },
	],

	// Not learned.
	[
		"a chat that failed",
		{ jobs: [failedChat(), failedChat({ ended: HOUR })] },
		{ state: "failed", since: 3 * HOUR },
	],
	[
		"chats behind one that could not be published",
		{ jobs: [failedChat(), { status: "failed", code: BLOCKED, ended: HOUR }] },
		{ state: "failed", reason: "blocked", since: 3 * HOUR },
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
		"a chat repair took out, with two set-asides today",
		{
			setAsides: [HOUR, 2 * HOUR],
			jobs: [failedChat({ sent: false, resent: true })],
		},
		{ state: "set_aside", since: 3 * HOUR },
	],
	[
		"a chat sent again by hand that then met a blocked bank",
		{ jobs: [failedChat({ sent: false, resent: true, code: BLOCKED })] },
		{ state: "failed", reason: "blocked", since: 3 * HOUR },
	],

	// Under way.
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
		"a paused lane that holds up a deletion, with Memory switched off",
		{
			paused: 5 * HOUR,
			off: 9 * HOUR,
			jobs: [{ kind: "source_cleanup", source: "revoked", made: 4 * HOUR }],
		},
		{ state: "paused", since: 5 * HOUR },
	],
	[
		"an erased bank's cleanup, which no pause holds",
		{ paused: 5 * HOUR, jobs: [{ kind: "cleanup", made: 4 * HOUR }] },
		{ state: "stuck", reason: "waiting_too_long", since: 4 * HOUR },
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
		"an account being moved, with queued work",
		{ authority: "preparing", jobs: [{ made: 30 * HOUR }] },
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
			needsAttention: ATTENTION.includes(expected.state),
		});
	});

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
				{ status: "failed", code: BLOCKED },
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
			deletedAccounts: { waiting: 1, failed: 1 },
		});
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
			"a chat that holds accepted ones",
			{ jobs: [failedChat({ holds: "replacement" })] },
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

	it("reads the same facts inside a write", async () => {
		account(h.userId, { jobs: [failedChat(), { source: "gone" }] });
		const { db } = await import("$lib/server/db");
		const rules = await health();
		db.transaction((tx) => {
			const [facts] = rules.readMemoryAccounts(tx, h.userId);
			const jobs = rules.readMemoryJobs(h.userId, tx);
			expect(jobs.filter((job) => rules.canRetry(facts, job))).toHaveLength(1);
			expect(jobs.filter(rules.canClear)).toHaveLength(1);
		});
	});
});

describe("one account's problems", () => {
	it("lists each with its kind, group, tries and next try, and nothing that is normal", async () => {
		account("someone-else", { jobs: [failedChat()] });
		account(h.userId);
		const ids = {
			chat: addJob(h.userId, failedChat({ attempts: 3, ended: 9 * HOUR })),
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
			"failed",
			"unreachable",
			"native_unavailable",
			false,
		]);
		expect(line(ids.cleanup)).toEqual([
			"cleanup",
			"failed",
			"unknown",
			null,
			false,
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
		expect(detail?.problems.at(-1)).toMatchObject({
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

it("reads 20 accounts and 20,000 jobs with a fixed handful of queries", async () => {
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
	for (const run of runs) expect(run.queries).toBe(5);
	for (const run of one) expect(run.queries).toBe(6);
	// Generous: it takes about 30 ms on a quiet machine, and gates share theirs.
	expect(Math.min(...runs.map((run) => run.ms))).toBeLessThan(1_500);
	expect(readMemoryHealth().overall).toMatchObject({
		waiting: 4_000,
		failed: 4_000,
	});
}, 60_000);
