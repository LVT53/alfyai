import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

// An Edit, a Remove and a deletion each hold the messages that were learned
// beside what they change, and learn them again. Each may end a try at any call,
// with Memory switched off, or behind another change that has learned the same
// messages anew meanwhile. None of them may stay held with nobody to learn it.

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-held-messages");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const KINDS = ["remove", "edit", "deletion"] as const;
type Kind = (typeof KINDS)[number];

const memory = async (on: boolean) => {
	const { setMemoryEnabled } = await import("./migration-policy");
	await setMemoryEnabled(h.userId, on);
};

/** "lamp" is changed, and that stops at its first try's `step`. */
async function stoppedOnce(kind: Kind, step: number) {
	const c = await steadyAccount(h);
	const { NativeMemoryError } = await import("./contracts");
	for (const value of ["cup", "jug"]) c.things.set(value, null);
	for (const [id, value] of [
		["one", "mug"],
		["two", "lamp"],
		["three", "drum"],
		["four", "cup"],
	])
		await c.send(id, [value]);
	const now = { attempt: "", calls: 0, stop: true, own: "" };
	/** Told of each call of the job that changes "lamp", once it stopped. */
	const on = { call: async (_call: number) => {} };
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const job = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find(({ status }) => status === "running");
		if (
			job &&
			job.kind === (kind === "deletion" ? "source_cleanup" : "action")
		) {
			now.own ||= job.id;
			if (job.id === now.own) {
				const attempt = `${job.id}:${job.attemptCount}`;
				if (attempt !== now.attempt) now.calls = 0;
				now.attempt = attempt;
				now.calls++;
				if (now.stop && now.calls >= step) {
					now.stop = false;
					throw new NativeMemoryError("memory_edit_readback_mismatch", false);
				}
				if (!now.stop) await on.call(now.calls);
			}
		}
		return native?.(url, init) ?? new Response("{}");
	});
	if (kind === "deletion") {
		await deleteMessage("two");
		await c.f.drain();
	} else await c.change(kind, "lamp", "bell");
	expect(now.stop).toBe(false);
	return { c, on };
}

async function endsWith(c: SteadyAccount, kind: Kind) {
	for (let day = 0; day < 4; day++) await c.wait();
	const wanted = ["cup", "drum", "jug", ...(kind === "edit" ? ["bell"] : [])];
	const shown = () =>
		c.f
			.shown()
			.flatMap(c.valuesIn)
			.filter((value) => !["garden", "purple"].includes(value))
			.sort();
	const lamp = shown().includes("lamp") && kind === "edit" ? "lamp" : "bell";
	expect(shown()).toEqual(wanted.map((v) => (v === "bell" ? lamp : v)).sort());
	const { memorySourceRevisions } = c.f.s;
	expect(
		c.f.db
			.select()
			.from(memorySourceRevisions)
			.all()
			.filter(({ state }) => state === "repair_held"),
	).toEqual([]);
	await c.send("one-more", ["rug"]);
	expect(shown()).toContain("rug");
}

describe.each(KINDS)(
	"a stopped %s behind an Edit that learned the same messages",
	(kind) => {
		it.each(
			[3, 8, 14, 30].flatMap((step) =>
				["off", "twice"].map((how) => [step, how] as const),
			),
		)("stopped at %i, %s", async (step, how) => {
			const { c } = await stoppedOnce(kind, step);
			await c.change("edit", "mug", "jug");
			await memory(false);
			await c.wait();
			if (how === "twice") {
				await memory(true);
				await memory(false);
				await c.wait();
			}
			await memory(true);
			await c.f.drain();
			await endsWith(c, kind);
		});
		it.each(
			[8].flatMap((step) =>
				[1, 6, 15, 30, 45, 60, 80].flatMap((at) =>
					["off", "away"].map((how) => [step, at, how] as const),
				),
			),
		)("stopped at %i, then at call %i %s", async (step, at, how) => {
			const { c, on } = await stoppedOnce(kind, step);
			const { NativeMemoryError } = await import("./contracts");
			await c.change("edit", "mug", "jug");
			let left = how === "off" ? 1 : 3;
			on.call = async (call) => {
				if (!left || call < at) return;
				left--;
				if (how === "off") await memory(false);
				else throw new NativeMemoryError("native_unavailable", true);
			};
			await c.wait();
			if (how === "off" && !left) {
				await c.wait();
				await memory(true);
				await c.f.drain();
			}
			await endsWith(c, kind);
		});
	},
);

describe("the deletion of a message, once a later one was sent again beside it", () => {
	// What was sent instead of "three" never read "two": only the wording before
	// it did, and that is gone from Hindsight once the first try has seen it.
	it.each(
		[1, 2, 4, 8, 12, 16, 20, 25, 30, 40].flatMap((at) =>
			(["off", "away"] as const).map((how) => [at, how] as const),
		),
	)("still learns that one, stopped at call %i, %s", async (at, how) => {
		const c = await steadyAccount(h);
		const { NativeMemoryError } = await import("./contracts");
		c.things.set("cup", null);
		await c.send("one", ["mug"]);
		await c.send("two", ["lamp"]);
		await c.send("three", ["drum"]);
		const now = { attempt: "", calls: 0, at: 9, times: 99, how: "own" };
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const job = c.f.db
				.select()
				.from(c.f.s.memoryDeliveryJobs)
				.all()
				.find(({ status }) => status === "running");
			if (job?.kind === "source_cleanup") {
				const attempt = `${job.id}:${job.attemptCount}`;
				if (attempt !== now.attempt) now.calls = 0;
				now.attempt = attempt;
				if (++now.calls >= now.at && now.times > 0) {
					now.times--;
					if (now.how === "off") await memory(false);
					else
						throw new NativeMemoryError(
							now.how === "away"
								? "native_unavailable"
								: "memory_edit_readback_mismatch",
							now.how === "away",
						);
				}
			}
			return native?.(url, init) ?? new Response("{}");
		});
		await deleteMessage("two");
		await c.f.drain();
		await c.send("four", ["cup"], "three");
		Object.assign(now, { at, how, times: how === "away" ? 3 : 1 });
		await c.wait();
		if (how === "off") {
			await c.wait();
			await memory(true);
			await c.f.drain();
		}
		for (let day = 0; day < 4; day++) await c.wait();
		const shown = c.f.shown().flatMap(c.valuesIn);
		expect(shown).toContain("cup");
		expect(shown).toContain("mug");
		expect(shown).not.toContain("lamp");
		expect(shown).not.toContain("drum");
	});
});
