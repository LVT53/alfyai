// What Administration says of deletions that wait for each other, before and
// after a Retry that changes nothing.

import { and, eq, ne } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { healthHeadline } from "../../../../routes/(app)/settings/_components/system/memory-health/memory-health-words";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { deleteMessage, steadyAccount } from "./testing/steady-account";

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-health-retried");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
	const { sqlite } = await import("$lib/server/db");
	sqlite.function("unixepoch", { varargs: true }, (...args: unknown[]) =>
		Math.floor(
			(args.length && args[0] !== "now"
				? Date.parse(String(args[0]))
				: Date.now()) / 1000,
		),
	);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

it("asks for a look and names a cause until the last deletion is done, Retry or not", async () => {
	const health = await import("./admin-health");
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	const { coordinateBankRepairs } = await import("./bank-repair-steps");
	const { retryDeletions } = await import("./deletion-retry");
	const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
		"./delivery-job"
	);
	const { touchLanes } = await import("./worker-lanes");
	const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
	const c = await steadyAccount(h);
	const jobs = c.f.s.memoryDeliveryJobs;
	const deletionsLeft = () =>
		c.f.db
			.select()
			.from(jobs)
			.where(and(eq(jobs.kind, "source_cleanup"), ne(jobs.status, "succeeded")))
			.all().length;
	const quarterHours = async (count: number, each = () => {}) => {
		for (let n = 0; n < count; n++) {
			for (let minute = 0; minute < 15; minute++) {
				vi.setSystemTime(Date.now() + 60_000);
				touchLanes("memory:probe");
			}
			await retryDeletions(queue);
			await coordinateBankRepairs(queue);
			await c.f.drain();
			each();
		}
	};
	const wrong: string[] = [];
	const look = () => {
		if (!deletionsLeft()) return;
		const report = health.readMemoryHealth();
		const detail = health.readMemoryAccountHealth(h.userId);
		if (healthHeadline(report, "ok").tone !== "warning")
			wrong.push(`${new Date().toISOString()} ${report.accounts[0].state}`);
		if (!detail?.problems.length)
			wrong.push(`${new Date().toISOString()} no cause`);
	};

	for (const [id, thing] of Object.entries({
		a: "mug",
		b: "lamp",
		c: "drum",
		d: "vase",
		e: "bell",
	}))
		await c.send(id, [thing]);
	await deleteMessage("c");
	await c.f.drain();
	await quarterHours(4);
	await deleteMessage("a");
	await deleteMessage("d");
	await c.f.drain();
	await quarterHours(12);
	look();
	await runMemoryHealthAction({
		userId: h.userId,
		action: "retry",
		by: h.userId,
	});
	look();
	await c.f.drain();
	look();
	await quarterHours(40, look);
	expect(wrong).toEqual([]);
}, 60_000);
