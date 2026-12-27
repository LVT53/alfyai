// The operator's tools over accounts, on real rows. What they queue is
// delivered in `bank-repair.integration.test.ts` and `bank-configuration`'s
// own tests; here it is which jobs they touch.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	NATIVE_BANK_CONFIG_1_VERSION,
	NATIVE_BANK_CONFIG_2_VERSION,
	NATIVE_BANK_CONFIG_VERSION,
} from "./contracts";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const now = Math.floor(NOW.getTime() / 1000);
let h: EngineHarness;
let workerOn: boolean;

beforeEach(async () => {
	h = await bootEngine("memory-operator-accounts");
	vi.useFakeTimers({ toFake: ["Date"], now: NOW });
	workerOn = true;
	const config = await import("$lib/server/config-store");
	const base = config.getConfig();
	vi.spyOn(config, "getConfig").mockImplementation(() => ({
		...base,
		hindsightWorkerEnabled: workerOn,
		hindsightRestoreHold: false,
	}));
	account(h.userId);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

type Value = string | number | null;
function insert(table: string, row: Record<string, Value>): void {
	const columns = Object.keys(row);
	h.fixture.sqlite
		.prepare(
			`INSERT INTO ${table} (${columns.join()}) VALUES (${columns.map(() => "?").join()})`,
		)
		.run(...Object.values(row));
}
const run = (query: string, ...values: Value[]) =>
	h.fixture.sqlite.prepare(query).run(...values);
const jobs = () =>
	h.fixture.sqlite
		.prepare(
			"SELECT id, status, kind, bank_id AS bank, control_revision AS consent FROM memory_delivery_jobs ORDER BY id",
		)
		.all() as Array<{
		id: string;
		status: string;
		kind: string;
		bank: string;
		consent: number;
	}>;
const statusOf = (id: string) => jobs().find((job) => job.id === id)?.status;

function account(id: string, row: Record<string, Value> = {}) {
	if (id !== h.userId) h.fixture.seedUser(id);
	insert("memory_accounts", {
		user_id: id,
		tenant_id: `tenant-${id}`,
		authority: "hindsight",
		control_revision: 1,
		...row,
	});
	insert("memory_banks", {
		id: `bank-${id}`,
		user_id: id,
		scope_key: "personal",
		epoch: Number(row.epoch ?? 0),
		native_config_version: NATIVE_BANK_CONFIG_VERSION,
	});
}
function chat(
	id: string,
	{ chat: state = {}, job = {}, user = h.userId } = {} as {
		chat?: Record<string, Value>;
		job?: Record<string, Value>;
		user?: string;
	},
) {
	insert("memory_source_revisions", {
		id: `chat-${id}`,
		bank_id: `bank-${user}`,
		user_id: user,
		epoch: 0,
		event_id: `message:${id}`,
		lineage_id: id,
		text: "kayak",
		context: "{}",
		text_hash: "h",
		asserted_at: now,
		control_revision: 1,
		...state,
	});
	insert("memory_delivery_jobs", {
		id,
		user_id: user,
		bank_id: `bank-${user}`,
		epoch: 0,
		kind: "source",
		source_id: `chat-${id}`,
		request_id: id,
		control_revision: 1,
		...job,
	});
	return id;
}
const tools = () => import("./operator-accounts");

describe("settle dead", () => {
	/** Every kind of job there is a rule about. */
	function seed() {
		chat("withdrawn", { chat: { state: "revoked" } });
		chat("learned-unsent", { chat: { state: "accepted" } });
		chat("wanted");
		chat("withdrawn-sent", { chat: { state: "revoked", native_submitted: 1 } });
		chat("learned", { chat: { state: "accepted", native_submitted: 1 } });
		chat("mid-repair", {
			chat: { state: "accepted" },
			job: { checkpoint_json: '{"dependencyRepair":{}}' },
		});
		chat("running", {
			chat: { state: "revoked" },
			job: { status: "running" },
		});
		chat("failed", { chat: { state: "revoked" }, job: { status: "failed" } });
		chat("gone", { job: { source_id: "nowhere" } });
		chat("cleanup", {
			chat: { state: "revoked" },
			job: { kind: "source_cleanup" },
		});
	}

	it("names by reason what it would cancel, cancels just that, and then nothing", async () => {
		seed();
		const { settleDeadTool } = await tools();
		expect(settleDeadTool.accounts()).toEqual([h.userId]);
		const before = jobs();
		const look = settleDeadTool.look(h.userId);
		expect(look.counts).toEqual({ dead: 3, withdrawn: 1, gone: 1, learned: 1 });
		expect(jobs()).toEqual(before);

		const done = await settleDeadTool.act(h.userId, look);
		expect(done.counts).toEqual({ cancelled: 3, dead_now: 0 });
		expect(done.ids.sort()).toEqual(["gone", "learned-unsent", "withdrawn"]);
		expect(
			jobs()
				.filter((job) => job.status === "cancelled")
				.map((job) => job.id),
		).toEqual(["gone", "learned-unsent", "withdrawn"]);
		const after = jobs();
		expect((await settleDeadTool.act(h.userId, look)).counts).toEqual({
			cancelled: 0,
			dead_now: 0,
		});
		expect(jobs()).toEqual(after);
		expect(settleDeadTool.accounts()).toEqual([]);
	});

	it("leaves what died after the look, and what came to life", async () => {
		const { settleDeadTool } = await tools();
		chat("first", { chat: { state: "revoked" } });
		chat("second", { chat: { state: "revoked" } });
		const look = settleDeadTool.look(h.userId);
		run(
			"UPDATE memory_delivery_jobs SET status = 'running' WHERE id = 'first'",
		);
		chat("later", { chat: { state: "revoked" } });
		expect((await settleDeadTool.act(h.userId, look)).counts).toEqual({
			cancelled: 1,
			dead_now: 1,
		});
		expect(statusOf("first")).toBe("running");
		expect(statusOf("later")).toBe("queued");
	});

	it("leaves the tester's account to its fresh start", async () => {
		run("UPDATE users SET memory_migration_excluded = 1");
		chat("withdrawn", { chat: { state: "revoked" } });
		const { settleDeadTool } = await tools();
		expect(settleDeadTool.look(h.userId)).toMatchObject({
			refused: "memory_migration_excluded",
			ids: [],
		});
		expect(settleDeadTool.look("nobody").refused).toBe("unknown_account");
	});
});

describe("retry failed", () => {
	const failed = { status: "failed", completed_at: now - 60 };

	it("does what Administration's Retry does, and gives a reason for each job left", async () => {
		chat("never-sent", {
			job: { ...failed, error_code: "memory_bank_unpublished_facts" },
		});
		chat("withdrawn", { chat: { state: "revoked" }, job: failed });
		chat("learned", { chat: { state: "accepted" }, job: failed });
		chat("setup", {
			job: {
				...failed,
				kind: "provision",
				source_id: null,
				error_code: "native_unavailable",
			},
		});
		const sent = {
			...failed,
			error_code: "memory_preparation_failed",
		};
		chat("sent-1", {
			chat: { native_submitted: 1, asserted_at: now - 9 },
			job: sent,
		});
		chat("sent-2", {
			chat: { native_submitted: 1, asserted_at: now - 5 },
			job: sent,
		});
		account("fine");
		const { retryFailedTool } = await tools();
		expect(retryFailedTool.accounts()).toEqual([h.userId]);
		const look = retryFailedTool.look(h.userId);
		expect(look).toMatchObject({
			counts: { retry: 2, by_themselves: 1, need_retry: 0 },
			ids: ["sent-1", "never-sent"],
			notes: [],
		});
		const left = [
			{ id: "learned", kind: "source", why: "learned" },
			{ id: "sent-2", kind: "source", why: "goes_on_by_itself" },
			{ id: "setup", kind: "provision", why: "native_unavailable" },
			{ id: "withdrawn", kind: "source", why: "withdrawn" },
		];
		const sorted = (rows: typeof left) =>
			[...rows].sort((a, b) => a.id.localeCompare(b.id));
		expect(sorted(look.left)).toEqual(left);
		expect(jobs().every((job) => job.status === "failed")).toBe(true);

		const done = await retryFailedTool.act(h.userId, look);
		expect(done).toMatchObject({
			counts: { retried: 2, by_themselves: 1, need_retry: 0 },
			ids: ["sent-1", "never-sent"],
		});
		expect(sorted(done.left)).toEqual(left);
		expect(statusOf("sent-1")).toBe("queued");
		expect((await retryFailedTool.act(h.userId, look)).ids).toEqual([]);
	});

	it("says what will keep the work from starting", async () => {
		workerOn = false;
		const { pauseLane } = await import("./worker-lanes");
		pauseLane(h.userId, null);
		chat("never-sent", { job: failed });
		const { retryFailedTool } = await tools();
		expect(retryFailedTool.look(h.userId).notes).toEqual([
			"worker_off",
			"lane_paused",
		]);
	});
});

describe("upgrade banks", () => {
	const toConfig1 = () =>
		run(
			"UPDATE memory_banks SET native_config_version = ?",
			NATIVE_BANK_CONFIG_1_VERSION,
		);

	it("queues one job for each older bank, once, and takes up one that failed", async () => {
		const { upgradeBanksTool } = await tools();
		expect(upgradeBanksTool.accounts()).toEqual([]);
		toConfig1();
		for (const [id, version, status, epoch] of [
			["project", NATIVE_BANK_CONFIG_2_VERSION, "ready", 0],
			["closed", NATIVE_BANK_CONFIG_1_VERSION, "repair_blocked", 0],
			["retired", NATIVE_BANK_CONFIG_1_VERSION, "retired", 0],
			["earlier", NATIVE_BANK_CONFIG_1_VERSION, "ready", 7],
		] as const)
			insert("memory_banks", {
				id,
				user_id: h.userId,
				scope_key: `project:${id}`,
				epoch,
				status,
				native_config_version: version,
			});
		expect(upgradeBanksTool.accounts()).toEqual([h.userId]);
		const look = upgradeBanksTool.look(h.userId);
		expect(look).toMatchObject({
			counts: { upgrade: 2, config_1: 2, config_2: 1 },
			ids: ["bank-user-1", "project"],
			left: [{ id: "closed", kind: "bank", why: "bank_repair_blocked" }],
		});
		expect(jobs()).toEqual([]);

		expect(await upgradeBanksTool.act(h.userId, look)).toMatchObject({
			counts: { queued: 2 },
			ids: ["bank-user-1", "project"],
		});
		const queued = jobs();
		expect(queued).toHaveLength(2);
		for (const job of queued)
			expect(job).toMatchObject({
				kind: "provision",
				status: "queued",
				consent: 1,
			});
		expect((await upgradeBanksTool.act(h.userId, look)).ids).toEqual([]);
		expect(upgradeBanksTool.look(h.userId).left).toContainEqual({
			id: "project",
			kind: "bank",
			why: "already_queued",
		});
		expect(jobs()).toEqual(queued);

		// It failed; Memory was switched off and on since.
		run("UPDATE memory_delivery_jobs SET status = 'failed'");
		run("UPDATE memory_accounts SET control_revision = 3");
		expect((await upgradeBanksTool.act(h.userId, look)).ids).toHaveLength(2);
		for (const job of jobs())
			expect(job).toMatchObject({ status: "queued", consent: 3 });
		expect(jobs()).toHaveLength(2);
	});

	it.each([
		[
			"labels not verified for the epoch",
			"labels_not_verified",
			"UPDATE memory_accounts SET labels_unverified_epoch = 0",
		],
		[
			"an account that is not on Hindsight",
			"not_on_hindsight",
			"UPDATE memory_accounts SET authority = 'preparing'",
		],
		[
			"an account being erased",
			"account_erasing",
			"UPDATE memory_accounts SET lifecycle_state = 'erasing'",
		],
		["Memory off", "memory_off", "UPDATE users SET memory_enabled = 0"],
		[
			"the tester",
			"memory_migration_excluded",
			"UPDATE users SET memory_migration_excluded = 1",
		],
	])(
		"refuses %s, also when it came after the look",
		async (_, code, change) => {
			toConfig1();
			const { upgradeBanksTool } = await tools();
			const look = upgradeBanksTool.look(h.userId);
			expect(look.ids).toHaveLength(1);
			run(change);
			expect(upgradeBanksTool.look(h.userId).refused).toBe(code);
			expect((await upgradeBanksTool.act(h.userId, look)).refused).toBe(code);
			expect(jobs()).toEqual([]);
		},
	);

	it("takes labels verified before for this epoch, and not another epoch's mark", async () => {
		toConfig1();
		run("UPDATE memory_accounts SET labels_unverified_epoch = 5");
		const { upgradeBanksTool } = await tools();
		expect(upgradeBanksTool.look(h.userId).counts.upgrade).toBe(1);
	});
});

describe("lanes", () => {
	it("lists every served account before the worker was ever on, pauses and resumes", async () => {
		workerOn = false;
		account("second");
		account("preparing", { authority: "preparing" });
		h.fixture.seedUser("nobody");
		const { laneTools } = await tools();
		expect(laneTools.list.accounts()).toEqual(["second", h.userId]);
		expect(laneTools.list.look(h.userId).notes).toEqual([
			"served",
			"open",
			"seen_at=never",
			"release=none",
		]);

		const { pause, resume } = laneTools;
		for (const id of pause.accounts())
			expect(await pause.act(id, pause.look(id))).toMatchObject({
				counts: { changed: 1 },
				ids: [id],
			});
		expect(pause.look(h.userId).ids).toEqual([]);
		expect(pause.look(h.userId).notes[1]).toBe(
			`paused_at=${NOW.toISOString()}`,
		);
		expect((await pause.act(h.userId, pause.look(h.userId))).ids).toEqual([]);

		expect(resume.look("second").ids).toEqual(["second"]);
		await resume.act("second", resume.look("second"));
		expect(resume.look("second").ids).toEqual([]);
		expect(resume.look(h.userId).ids).toEqual([h.userId]);
		expect(pause.look("preparing").refused).toBe("not_served");
		expect(pause.look("missing").refused).toBe("unknown_account");
		expect(
			h.fixture.sqlite
				.prepare("SELECT count(*) AS n FROM users WHERE memory_enabled = 0")
				.get(),
		).toEqual({ n: 0 });
	});
});
