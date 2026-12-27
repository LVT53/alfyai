// `onTick`: a kind's sign of life. It runs when the kind starts and on every
// idle tick while the kind is enabled, with work or without, and nothing it does
// (throwing, rejecting, hanging) changes how jobs are claimed.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "./testing/harness";
import { parseWorkerId } from "./worker-identity";

const START = new Date("2026-03-01T12:00:00.000Z");
/** A 1 s heartbeat is a 5 s idle tick (the floor). */
const IDLE_TICK_MS = 5_000;

let h: EngineHarness;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
	h = await bootEngine("on-tick");
	vi.useFakeTimers();
	vi.setSystemTime(START);
	vi.spyOn(console, "info").mockImplementation(() => {});
	warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
	h.engine.stopJobs();
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

async function boot(): Promise<void> {
	await h.engine.startJobs([h.control.kind], {
		startInNonServingContextForTests: true,
		isProcessAlive: () => false,
	});
	await vi.advanceTimersByTimeAsync(0);
}

const tick = () => vi.advanceTimersByTimeAsync(IDLE_TICK_MS);

const enqueue = () =>
	h.engine.enqueue(h.control.kind, { values: { userId: h.userId } });

const status = (jobId: string) => h.fixture.readJob(jobId)?.status;

describe("onTick", () => {
	it("runs at start and on every idle tick, with nothing queued", async () => {
		const onTick = vi.fn();
		h.control.definition.onTick = onTick;

		await boot();
		expect(onTick).toHaveBeenCalledTimes(1);
		const [info] = onTick.mock.calls[0];
		expect(parseWorkerId(info.workerId)?.slice).toBe("test");

		await tick();
		await tick();
		expect(onTick).toHaveBeenCalledTimes(3);
	});

	it("never runs while the kind is disabled, and runs again once it is on", async () => {
		const onTick = vi.fn();
		h.control.definition.onTick = onTick;
		h.control.config.enabled = false;

		await boot();
		await tick();
		expect(onTick).not.toHaveBeenCalled();

		h.control.config.enabled = true;
		await tick();
		expect(onTick).toHaveBeenCalledTimes(1);

		h.control.config.enabled = false;
		await tick();
		await tick();
		expect(onTick).toHaveBeenCalledTimes(1);

		h.control.config.enabled = true;
		await tick();
		expect(onTick).toHaveBeenCalledTimes(2);
	});

	it("runs after a wake that starts a paused kind", async () => {
		const onTick = vi.fn();
		h.control.definition.onTick = onTick;
		await boot();
		h.control.config.enabled = false;
		await tick();
		h.control.config.enabled = true;

		h.engine.wake(h.control.kind);
		await vi.advanceTimersByTimeAsync(0);

		expect(onTick).toHaveBeenCalledTimes(2);
	});

	it.each([
		[
			"throws",
			() => {
				throw new TypeError("secret text of a memory");
			},
		],
		[
			"rejects",
			async () => {
				throw new TypeError("secret text of a memory");
			},
		],
	])(
		"that %s is logged by class only and changes nothing else",
		async (_, hook) => {
			const onTick = vi.fn(hook);
			h.control.definition.onTick = onTick;

			await boot();
			const queued = await enqueue();
			await vi.advanceTimersByTimeAsync(0);
			await tick();

			expect(status(queued.row.id)).toBe("succeeded");
			expect(onTick).toHaveBeenCalledTimes(2);
			expect(warn).toHaveBeenCalledWith("[TEST] onTick failed", {
				error: "TypeError",
			});
			expect(JSON.stringify(warn.mock.calls)).not.toContain("secret text");
			expect(h.engine.inspectJobsForTests().test.idleTickArmed).toBe(true);
		},
	);

	it("does not run beside itself, and a slow one holds up no claim", async () => {
		let release: () => void = () => {};
		const onTick = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);
		h.control.definition.onTick = onTick;

		await boot();
		const queued = await enqueue();
		await vi.advanceTimersByTimeAsync(0);
		await tick();
		await tick();

		expect(status(queued.row.id)).toBe("succeeded");
		expect(onTick).toHaveBeenCalledTimes(1);

		release();
		await tick();
		expect(onTick).toHaveBeenCalledTimes(2);
	});

	it("has a job it enqueues claimed at once, at start and on a tick", async () => {
		const made: string[] = [];
		let wanted = 1;
		h.control.definition.onTick = async () => {
			if (made.length >= wanted) return;
			made.push((await enqueue()).row.id);
		};

		await boot();
		expect(made).toHaveLength(1);
		expect(status(made[0])).toBe("succeeded");

		wanted = 2;
		await tick();
		expect(made).toHaveLength(2);
		expect(status(made[1])).toBe("succeeded");
	});

	it("has a job it reopens claimed at once", async () => {
		const jobId = h.fixture.seedJob({ userId: h.userId, status: "failed" });
		let reopen = false;
		h.control.definition.onTick = async () => {
			if (!reopen) return;
			reopen = false;
			await h.engine.reopen(h.control.kind, jobId, {
				userId: h.userId,
				from: ["failed"],
			});
		};

		await boot();
		reopen = true;
		await tick();

		expect(status(jobId)).toBe("succeeded");
	});

	it("is not run by an explicit drain, or after stopJobs", async () => {
		const onTick = vi.fn();
		h.control.definition.onTick = onTick;

		await h.engine.drain(h.control.kind);
		expect(onTick).not.toHaveBeenCalled();

		await boot();
		h.engine.stopJobs();
		await tick();
		expect(onTick).toHaveBeenCalledTimes(1);
	});
});
