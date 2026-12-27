// The Memory worker's lanes: one row per account, a pause that holds one
// account, a drain that holds them all, and what no pause may hold. The engine
// and the database are real; the delivery itself is a stand-in that only says
// which job ran.

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type BootedProcess,
	bootEngine,
	type EngineHarness,
} from "../jobs/testing/harness";
import type { JobRunContext } from "../jobs/types";

type Run = (
	ctx: JobRunContext<typeof import("$lib/server/db/schema").memoryDeliveryJobs>,
) => Promise<void>;

/** The worker's idle tick: twice its 15 s heartbeat. */
const TICK_MS = 30_000;

let h: EngineHarness;
let ran: string[];
let runDelivery: Run;
let workerOn: boolean;

beforeEach(async () => {
	ran = [];
	workerOn = true;
	runDelivery = async (ctx) => {
		ran.push(ctx.row.id);
		await ctx.succeed();
	};
	vi.doMock("./delivery-runner", () => ({
		runMemoryDelivery: (ctx: Parameters<Run>[0]) => runDelivery(ctx),
	}));
	h = await bootEngine("memory-lanes");
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
	h.engine.stopJobs();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.doUnmock("./delivery-runner");
	h.cleanup();
});

/** This process's modules, on production's settings: one Memory job at a time. */
async function load() {
	const config = await import("$lib/server/config-store");
	const base = config.getConfig();
	vi.spyOn(config, "getConfig").mockImplementation(() => ({
		...base,
		hindsightWorkerEnabled: workerOn,
		hindsightRestoreHold: false,
		hindsightConcurrency: 1,
	}));
	return {
		db: (await import("$lib/server/db")).db,
		schema: await import("$lib/server/db/schema"),
		jobs: await import("./delivery-job"),
		lanes: await import("./worker-lanes"),
		draining: await import("../chat-turn/draining"),
	};
}

type Loaded = Awaited<ReturnType<typeof load>>;

/** An account on Hindsight, as a new account starts. */
function native(f: Loaded, userId: string): string {
	f.db
		.insert(f.schema.memoryAccounts)
		.values({ userId, tenantId: `tenant-${userId}`, authority: "hindsight" })
		.run();
	return userId;
}

type Kind = (typeof KINDS)[number];
const KINDS = [
	"source",
	"action",
	"provision",
	"quarantine_extract",
	"source_cleanup",
	"cleanup",
] as const;

let made = 0;
async function enqueue(
	f: Loaded,
	userId: string,
	kind: Kind = "source",
	action?: "remove" | "edit" | "add",
): Promise<string> {
	const n = ++made;
	const bankId = `bank-${n}`;
	f.db
		.insert(f.schema.memoryBanks)
		.values({ id: bankId, userId, scopeKey: `project:${n}`, epoch: 0 })
		.run();
	if (action)
		f.db
			.insert(f.schema.memoryActions)
			.values({
				id: `action-${n}`,
				userId,
				bankId,
				epoch: 0,
				kind: action,
				requestId: `action-request-${n}`,
			})
			.run();
	const job = await f.jobs.enqueueMemoryDelivery({
		userId,
		bankId,
		epoch: 0,
		kind,
		...(action ? { actionId: `action-${n}` } : {}),
		requestId: `request-${n}`,
	});
	return job.row.id;
}

const laneRow = (f: Loaded, userId: string) =>
	f.db
		.select()
		.from(f.schema.memoryWorkerLanes)
		.where(eq(f.schema.memoryWorkerLanes.userId, userId))
		.get();

const jobRow = (f: Loaded, id: string) =>
	f.db
		.select()
		.from(f.schema.memoryDeliveryJobs)
		.where(eq(f.schema.memoryDeliveryJobs.id, id))
		.get();

/** The app starts its worker, on a fake clock. */
async function startWorker(f: Loaded) {
	if (!vi.isFakeTimers()) vi.useFakeTimers();
	await h.engine.startJobs([f.jobs.memoryDeliveryJob], {
		startInNonServingContextForTests: true,
		isProcessAlive: () => false,
	});
	await vi.advanceTimersByTimeAsync(10);
}
const tick = () => vi.advanceTimersByTimeAsync(TICK_MS);

describe("one Memory job at a time", () => {
	it("holds across two processes on one database, for the same account and for another", async () => {
		const f = await load();
		native(f, h.userId);
		native(f, h.fixture.seedUser("user-2"));
		await enqueue(f, h.userId);
		await enqueue(f, "user-2");
		await enqueue(f, h.userId);
		const claim = (process: BootedProcess, loaded: Loaded, workerId: string) =>
			process.ledger.claimNext(loaded.jobs.memoryDeliveryJob, { workerId });

		const second = await h.bootSecondProcess();
		const g = await load();
		expect(g.jobs.memoryDeliveryJob).not.toBe(f.jobs.memoryDeliveryJob);

		const first = claim(h, f, "one");
		expect(first).not.toBeNull();
		expect(claim(second, g, "two")).toBeNull();
		expect(claim(h, f, "one")).toBeNull();

		// The other process takes the next one only once this one is done.
		if (!first) throw new Error("nothing claimed");
		h.ledger.succeed(f.jobs.memoryDeliveryJob, {
			jobId: first.row.id,
			attemptId: first.attempt.id,
			workerId: "one",
		});
		expect(claim(second, g, "two")).not.toBeNull();
		expect(claim(h, f, "one")).toBeNull();
	});
});

describe("an account's lane", () => {
	it("is written for every account on Hindsight at start, and an account made later has its own within a tick", async () => {
		const f = await load();
		native(f, h.userId);
		const legacy = h.fixture.seedUser("user-legacy");
		f.db
			.insert(f.schema.memoryAccounts)
			.values({ userId: legacy, tenantId: "t-legacy", authority: "legacy" })
			.run();
		const erasing = h.fixture.seedUser("user-erasing");
		f.db
			.insert(f.schema.memoryAccounts)
			.values({
				userId: erasing,
				tenantId: "t-erasing",
				authority: "hindsight",
				lifecycleState: "erasing",
			})
			.run();

		await startWorker(f);
		expect(laneRow(f, h.userId)).toMatchObject({
			workerId: expect.stringMatching(/^memory:/),
			seenAt: expect.any(Date),
			pausedAt: null,
		});
		expect(laneRow(f, legacy)).toBeUndefined();
		expect(laneRow(f, erasing)).toBeUndefined();

		const later = native(f, h.fixture.seedUser("user-later"));
		expect(laneRow(f, later)).toBeUndefined();
		await tick();
		expect(laneRow(f, later)?.seenAt).toEqual(expect.any(Date));
	});

	it("is seen again on every tick, with nothing to do", async () => {
		const f = await load();
		native(f, h.userId);
		await startWorker(f);
		const first = laneRow(f, h.userId)?.seenAt?.getTime() ?? 0;
		await tick();
		await tick();
		expect(laneRow(f, h.userId)?.seenAt?.getTime()).toBe(first + 2 * TICK_MS);
	});

	it("says since when it is served without a break: a tick keeps that, a gap, a pause and a resume do not", async () => {
		const f = await load();
		native(f, h.userId);
		await startWorker(f);
		const since = () => laneRow(f, h.userId)?.updatedAt.getTime() ?? 0;
		const now = () => Math.floor(Date.now() / 1000) * 1000;
		const made = since();
		// Rows keep whole seconds, and a tick writes a few milliseconds before `now`
		// is read: both must fall into the same second, so the clock is put mid-second.
		vi.setSystemTime(Math.ceil(Date.now() / 1000) * 1000 + 500);
		for (let n = 0; n < 8; n++) await tick();
		expect(since()).toBe(made);

		// A restart is no gap; the worker switched off for longer is one.
		vi.setSystemTime(Date.now() + 100_000);
		await tick();
		expect(since()).toBe(made);
		workerOn = false;
		for (let n = 0; n < 8; n++) await tick();
		expect(since()).toBe(made);
		workerOn = true;
		await tick();
		expect(since()).toBe(now());

		for (const change of [
			() => f.lanes.pauseLane(h.userId, null),
			() => f.lanes.resumeLane(h.userId),
		]) {
			for (let n = 0; n < 3; n++) await tick();
			expect(since()).toBeLessThan(now());
			change();
			const changed = now();
			expect(since()).toBe(changed);
			await tick();
			expect(since()).toBe(changed);
		}
	});

	it("is not seen while the worker is switched off", async () => {
		const f = await load();
		native(f, h.userId);
		workerOn = false;
		await startWorker(f);
		await tick();
		expect(laneRow(f, h.userId)).toBeUndefined();
	});

	it("goes with its account", async () => {
		const f = await load();
		native(f, h.userId);
		f.lanes.pauseLane(h.userId, null);
		f.db.delete(f.schema.users).where(eq(f.schema.users.id, h.userId)).run();
		expect(f.db.select().from(f.schema.memoryWorkerLanes).all()).toEqual([]);
	});

	it("that cannot be written keeps no job waiting, and is logged by class only", async () => {
		const f = await load();
		native(f, h.userId);
		const job = await enqueue(f, h.userId);
		h.sqlite.exec(
			"CREATE TRIGGER lanes_refuse BEFORE INSERT ON memory_worker_lanes BEGIN SELECT RAISE(ABORT, 'synthetic secret text'); END",
		);
		const warn = vi.mocked(console.warn);
		await startWorker(f);
		expect(jobRow(f, job)?.status).toBe("succeeded");
		expect(warn).toHaveBeenCalledWith("[MEMORY] Tick step failed", {
			step: "lanes",
			error: "DrizzleError",
		});
		expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
	});
});

describe("the worker's tick", () => {
	it("runs each step on its own: one that throws, rejects or never ends holds up no other", async () => {
		const f = await load();
		const good = vi.fn();
		const hung = vi.fn(() => new Promise<void>(() => {}));
		const steps = {
			throws: () => {
				throw new TypeError("synthetic secret text");
			},
			rejects: async () => {
				throw new RangeError("synthetic secret text");
			},
			hung,
			good,
		};
		for (let i = 0; i < 3; i++) {
			f.lanes.runTickSteps(steps, "worker");
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
		expect(good.mock.calls).toEqual([["worker"], ["worker"], ["worker"]]);
		// The hung one only silences itself.
		expect(hung).toHaveBeenCalledTimes(1);
		const warn = vi.mocked(console.warn);
		expect(warn).toHaveBeenCalledWith("[MEMORY] Tick step failed", {
			step: "throws",
			error: "TypeError",
		});
		expect(warn).toHaveBeenCalledWith("[MEMORY] Tick step failed", {
			step: "rejects",
			error: "RangeError",
		});
		expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
	});
});

describe("a paused lane", () => {
	it("holds that account's jobs only, and still shows its worker alive", async () => {
		const f = await load();
		native(f, h.userId);
		native(f, h.fixture.seedUser("user-2"));
		const held = await enqueue(f, h.userId);
		const free = await enqueue(f, "user-2");
		f.lanes.pauseLane(h.userId, "user-2");

		await startWorker(f);
		await tick();
		expect(ran).toEqual([free]);
		expect(jobRow(f, held)).toMatchObject({
			status: "queued",
			attemptCount: 0,
		});
		expect(laneRow(f, h.userId)).toMatchObject({
			seenAt: expect.any(Date),
			pausedAt: expect.any(Date),
			pausedBy: "user-2",
		});

		f.lanes.resumeLane(h.userId);
		await tick();
		expect(ran).toEqual([free, held]);
		expect(laneRow(f, h.userId)).toMatchObject({
			pausedAt: null,
			pausedBy: null,
		});
	});

	it("holds when it was set before any worker ever ran", async () => {
		const f = await load();
		native(f, h.userId);
		const held = await enqueue(f, h.userId);
		workerOn = false;
		expect(f.lanes.pauseLane(h.userId, null)).toBe(true);
		expect(laneRow(f, h.userId)).toMatchObject({
			workerId: null,
			seenAt: null,
			pausedAt: expect.any(Date),
		});

		workerOn = true;
		await startWorker(f);
		await tick();
		expect(ran).toEqual([]);
		expect(jobRow(f, held)?.status).toBe("queued");
	});

	it("lets the person's own deletions through and holds every other kind", async () => {
		const f = await load();
		native(f, h.userId);
		const held = [
			await enqueue(f, h.userId, "source"),
			await enqueue(f, h.userId, "provision"),
			await enqueue(f, h.userId, "quarantine_extract"),
			await enqueue(f, h.userId, "action", "edit"),
			await enqueue(f, h.userId, "action", "add"),
			// A kind the worker does not have yet.
			await enqueue(f, h.userId, "bank_repair" as Kind),
		];
		const free = [
			await enqueue(f, h.userId, "action", "remove"),
			await enqueue(f, h.userId, "source_cleanup"),
			await enqueue(f, h.userId, "cleanup"),
		];
		f.lanes.pauseLane(h.userId, null);
		await h.engine.drain(f.jobs.memoryDeliveryJob);
		expect(new Set(ran)).toEqual(new Set(free));
		expect(held.map((id) => jobRow(f, id)?.status)).toEqual(
			held.map(() => "queued"),
		);
	});

	it("lets the job already running finish", async () => {
		const f = await load();
		native(f, h.userId);
		const running = await enqueue(f, h.userId);
		const next = await enqueue(f, h.userId);
		runDelivery = async (ctx) => {
			ran.push(ctx.row.id);
			f.lanes.pauseLane(h.userId, null);
			await ctx.succeed();
		};
		await h.engine.drain(f.jobs.memoryDeliveryJob);
		expect(jobRow(f, running)?.status).toBe("succeeded");
		expect(jobRow(f, next)?.status).toBe("queued");
	});

	it("keeps the first pause when it is paused again, and refuses an account that does not exist", async () => {
		const f = await load();
		native(f, h.userId);
		h.fixture.seedUser("admin-1");
		h.fixture.seedUser("admin-2");
		vi.useFakeTimers({ toFake: ["Date"] });
		f.lanes.pauseLane(h.userId, "admin-1");
		const first = laneRow(f, h.userId);
		vi.setSystemTime(Date.now() + 60_000);
		f.lanes.pauseLane(h.userId, "admin-2");
		expect(laneRow(f, h.userId)).toMatchObject({
			pausedAt: first?.pausedAt,
			pausedBy: "admin-1",
		});
		expect(f.lanes.pauseLane("nobody", null)).toBe(false);
		expect(f.lanes.resumeLane("nobody")).toBe(false);
	});
});

describe("a draining process", () => {
	it("starts no Memory job, lets the running one finish, and goes on when the drain is undone", async () => {
		const f = await load();
		native(f, h.userId);
		const running = await enqueue(f, h.userId);
		const next = await enqueue(f, h.userId);
		// Not even a deletion: the process is about to stop.
		const removal = await enqueue(f, h.userId, "action", "remove");
		let finish = () => {};
		runDelivery = async (ctx) => {
			ran.push(ctx.row.id);
			if (ctx.row.id === running)
				await new Promise<void>((resolve) => {
					finish = resolve;
				});
			await ctx.succeed();
		};
		await startWorker(f);
		expect(ran).toEqual([running]);

		f.draining.setDraining(true);
		await tick();
		finish();
		await tick();
		await tick();
		expect(jobRow(f, running)?.status).toBe("succeeded");
		expect(ran).toEqual([running]);
		// Nothing was spent on the ones that wait, and the worker is still seen.
		expect(jobRow(f, next)).toMatchObject({
			status: "queued",
			attemptCount: 0,
		});
		expect(laneRow(f, h.userId)?.seenAt?.getTime()).toBeGreaterThan(
			Date.now() - TICK_MS,
		);

		f.draining.setDraining(false);
		await tick();
		expect(new Set(ran)).toEqual(new Set([running, next, removal]));
	});
});

describe("the worker's status", () => {
	it("says for each lane who served it and when, and whether this process works or drains", async () => {
		const f = await load();
		native(f, h.userId);
		native(f, h.fixture.seedUser("user-2"));
		h.fixture.seedUser("user-legacy");
		const pausedLegacy = h.fixture.seedUser("user-legacy-paused");
		f.lanes.pauseLane(pausedLegacy, null);
		workerOn = false;
		expect(f.lanes.readWorkerStatus()).toEqual({
			workerEnabled: false,
			switchedOnAt: null,
			draining: false,
			workerId: null,
			release: null,
			lanes: [
				...[h.userId, "user-2"].map((userId) => ({
					userId,
					served: true,
					workerId: null,
					release: null,
					seenAt: null,
					sameSince: null,
					pausedAt: null,
					pausedBy: null,
				})),
				{
					userId: pausedLegacy,
					served: false,
					workerId: null,
					release: null,
					seenAt: null,
					sameSince: expect.any(Date),
					pausedAt: expect.any(Date),
					pausedBy: null,
				},
			],
		});

		workerOn = true;
		await startWorker(f);
		f.draining.setDraining(true);
		const status = f.lanes.readWorkerStatus();
		expect(status).toMatchObject({
			workerEnabled: true,
			draining: true,
			workerId: expect.stringMatching(/^memory:/),
		});
		expect(status.lanes[0]).toMatchObject({
			workerId: status.workerId,
			seenAt: expect.any(Date),
		});
	});

	it("names the release by the folder a deploy runs from, and nothing for any other", async () => {
		const f = await load();
		native(f, h.userId);
		const releaseIn = async (directory: string) => {
			vi.resetModules();
			const cwd = vi.spyOn(process, "cwd").mockReturnValue(directory);
			const lanes = await import("./worker-lanes");
			cwd.mockRestore();
			lanes.touchLanes("memory:host:1:x");
			const { sqlite } = await import("$lib/server/db");
			sqlite.close();
			return laneRow(f, h.userId)?.release;
		};
		expect(await releaseIn("/srv/alfyai/releases/0a1b2c3")).toBe("0a1b2c3");
		expect(await releaseIn("/Users/someone/alfyai")).toBeNull();
	});
});

describe("a try lost with its worker", () => {
	it("is free five times, over a wait and an operator's reopen, and the sixth counts", async () => {
		const f = await load();
		native(f, h.userId);
		const id = await enqueue(f, h.userId);
		const kind = f.jobs.memoryDeliveryJob;
		vi.useFakeTimers({ toFake: ["Date"] });
		const { countedDeliveryAttempt, freshDeliveryAttempts } = await import(
			"./delivery-policy"
		);
		/** Claims the job as a worker that then dies, and lets the sweep take it back. */
		const lose = () => {
			vi.setSystemTime(Date.now() + 61_000);
			const claimed = h.ledger.claimNext(kind, { workerId: "gone" });
			expect(claimed?.row.id).toBe(id);
			vi.setSystemTime(Date.now() + 200_000);
			h.recovery.recover(kind, {});
			return claimed;
		};
		/** What the next attempt would count as. */
		const nextTry = () => {
			const row = jobRow(f, id);
			if (!row) throw new Error("no job");
			return countedDeliveryAttempt(row, row.attemptCount + 1);
		};
		lose();
		lose();
		expect(jobRow(f, id)).toMatchObject({
			status: "queued",
			errorCode: "memory_worker_lost",
			attemptCount: 2,
		});
		expect(nextTry()).toBe(1);

		// It waits on Hindsight in between.
		vi.setSystemTime(Date.now() + 61_000);
		runDelivery = async (ctx) => {
			await ctx.fail({
				code: "native_retain_waiting",
				message: "x",
				retryable: true,
			});
		};
		await h.engine.drain(kind);
		expect(jobRow(f, id)?.errorCode).toBe("native_retain_waiting");
		lose();

		// It fails for good, and an operator's tool reopens it.
		vi.setSystemTime(Date.now() + 61_000);
		runDelivery = async (ctx) => {
			await ctx.fail({ code: "native_x", message: "x", retryable: false });
		};
		await h.engine.drain(kind);
		const failed = jobRow(f, id);
		expect(failed?.status).toBe("failed");
		await h.engine.reopen(kind, id, {
			from: ["failed"],
			userId: h.userId,
			retryState: (state) =>
				freshDeliveryAttempts(state, failed?.attemptCount ?? 0),
		});
		lose();
		lose();
		expect(nextTry()).toBe(1);
		lose();
		expect(jobRow(f, id)?.status).toBe("queued");
		expect(nextTry()).toBe(2);
		lose();
		lose();
		expect(jobRow(f, id)).toMatchObject({
			status: "failed",
			errorCode: "memory_worker_lost",
			retryable: true,
		});
		expect(JSON.parse(jobRow(f, id)?.retryState ?? "null").lost).toBe(8);

		// The person's Retry gives one more try, and forgets none of it.
		await h.engine.retry(kind, id, { userId: h.userId });
		lose();
		expect(jobRow(f, id)?.status).toBe("failed");
	});
});

describe("a delivery that throws past its own handling", () => {
	it.each([
		[
			"in the run",
			() => {
				runDelivery = async () => {
					throw new TypeError("synthetic secret text");
				};
			},
		],
		[
			"because its code cannot be loaded",
			() => {
				vi.doMock("./delivery-runner", () => {
					throw new TypeError("synthetic secret text");
				});
			},
		],
	])("keeps none of the error's words: %s", async (_, breakIt) => {
		const f = await load();
		native(f, h.userId);
		breakIt();
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const id = await enqueue(f, h.userId);
		await h.engine.drain(f.jobs.memoryDeliveryJob);
		expect(jobRow(f, id)).toMatchObject({
			errorCode: "job_failed",
			errorMessage: "Memory preparation could not complete.",
		});
		expect(
			JSON.stringify([
				h.fixture.sqlite.prepare("SELECT * FROM memory_delivery_jobs").all(),
				h.fixture.sqlite
					.prepare("SELECT * FROM memory_delivery_attempts")
					.all(),
				logged.mock.calls,
				vi.mocked(console.warn).mock.calls,
			]),
		).not.toContain("secret");
		expect(logged).toHaveBeenCalledWith("[MEMORY] Delivery threw", {
			error: expect.any(String),
		});
	});
});

describe("an erasure for a person with no Memory account yet", () => {
	it.each([
		[true, "hindsight"],
		[false, "legacy"],
	])(
		"opens the account as a new one starts (native accounts %s)",
		async (on, authority) => {
			const f = await load();
			const config = await import("$lib/server/config-store");
			vi.spyOn(config, "getConfig").mockReturnValue({
				...config.getConfig(),
				hindsightNewAccountsEnabled: on,
			});
			await f.jobs.prepareNativeMemoryErasure(h.userId);
			expect(f.db.select().from(f.schema.memoryAccounts).get()).toMatchObject({
				userId: h.userId,
				authority,
			});
		},
	);
});
