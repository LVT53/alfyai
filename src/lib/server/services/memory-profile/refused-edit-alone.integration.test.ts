import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

/** A changed message refused as an edit of what it said before, and nobody presses Retry. */

const DAY = 86_400_000;
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-refused-edit-alone");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

/** Runs `then` before the action's write number `count` reaches Hindsight. */
const atWrite = (
	c: SteadyAccount,
	count: number,
	then: () => Promise<unknown>,
) => {
	const native = c.f.fetcher.getMockImplementation();
	let left = count;
	c.f.fetcher.mockImplementation(async (url, init) => {
		const isAction = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.some(({ status, kind }) => status === "running" && kind === "action");
		const isWrite = ["POST", "PATCH", "DELETE"].includes(init?.method ?? "");
		if (isAction && isWrite && !String(url).endsWith("/recall") && --left === 0)
			await then();
		return (await native?.(url, init)) ?? new Response("{}");
	});
};

const findDelivery = (c: SteadyAccount, messageId: string) => {
	const source = c.f.db
		.select()
		.from(c.f.s.memorySourceRevisions)
		.all()
		.find((row) => row.messageId === messageId);
	const job = c.f.db
		.select()
		.from(c.f.s.memoryDeliveryJobs)
		.all()
		.find((row) => row.kind === "source" && row.sourceId === source?.id);
	return job;
};
const deliveryOf = (c: SteadyAccount, messageId: string) =>
	findDelivery(c, messageId) ?? expect.fail(`${messageId} has no delivery`);
const aloneTries = async (c: SteadyAccount, messageId: string) => {
	const { deliveryRetryStateOf } = await import("./delivery-policy");
	const job = findDelivery(c, messageId);
	return job ? (deliveryRetryStateOf(job.retryState).repair.alone ?? 0) : 0;
};
const account = async () => {
	const { readMemoryAccountHealth } = await import("./admin-health");
	const { touchLanes } = await import("./worker-lanes");
	touchLanes("memory:probe");
	const detail = readMemoryAccountHealth(h.userId);
	return {
		state: detail?.account.state,
		look: detail?.account.needsAttention,
		problems: detail?.problems.map(({ status }) => status),
	};
};

/** Whatever comes of a changed message is refused, as an edit and by itself, and of nothing else. */
const refusing = async () => {
	const c = await steadyAccount(h);
	const { NativeMemoryError } = await import("./contracts");
	const refuse = { on: true, asked: 0 };
	const changedRuns = () => {
		const { memoryDeliveryJobs: jobs, memorySourceRevisions: sources } = c.f.s;
		return c.f.db
			.select({ messageId: sources.messageId, sent: sources.nativeSubmitted })
			.from(jobs)
			.innerJoin(sources, eq(sources.id, jobs.sourceId))
			.where(and(eq(jobs.status, "running"), eq(jobs.kind, "source")))
			.all()
			.some(({ messageId, sent }) => sent && messageId?.endsWith("-2"));
	};
	const judged = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (prompt, payload) => {
		if (
			refuse.on &&
			changedRuns() &&
			(payload as { displayed_observations?: unknown }).displayed_observations
		) {
			refuse.asked++;
			return { valid: false, issues: ["refused"] };
		}
		return judged?.(prompt, payload);
	});
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		if (
			refuse.on &&
			(init?.method ?? "GET") === "GET" &&
			(await aloneTries(c, "one-2")) + (await aloneTries(c, "two-2")) > 0 &&
			changedRuns()
		) {
			refuse.asked++;
			throw new NativeMemoryError("memory_candidate_unaccepted", false);
		}
		return (await native?.(url, init)) ?? new Response("{}");
	});
	return { ...c, refuse };
};

/** "One" is changed, and the judge refuses it for good. */
const refusedChange = async () => {
	const c = await refusing();
	await c.send("one", ["mug", "lamp"]);
	await c.send("two", ["vase"]);
	await c.send("one-2", ["lamp", "rug"], "one");
	expect(deliveryOf(c, "one-2").status).toBe("failed");
	return c;
};

it.each(
	(["remove", "edit"] as const).flatMap((kind) =>
		[1, 2, 3, 4, 5].map((write) => [kind, write] as const),
	),
)(
	"the rest of a message changed during a %s, at write %i, comes back by itself",
	async (kind, write) => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug", "lamp"]);
		await c.send("two", ["vase"]);
		atWrite(c, write, () => c.write("one-2", ["mug", "lamp", "rug"], "one"));
		await c.change(kind, "mug", "drum");
		await c.f.drain();
		await c.wait();
		// An Edit that failed for the change changed nothing.
		const rest = ["lamp", "rug", "vase"];
		expect(c.page()).toEqual(
			kind === "remove" ? rest : ["lamp", "mug", "rug", "vase"],
		);
		expect(deliveryOf(c, "one-2").status).toBe("succeeded");
	},
);

it("is tried three times, further apart each time, and then leaves it out", async () => {
	const c = await refusedChange();
	const triedAt: number[] = [];
	const from = Date.now();
	for (let tries = 0, tick = 0; tick < 48; tick++) {
		await c.tick();
		const now = await aloneTries(c, "one-2");
		if (now > tries) triedAt.push(Date.now() - from);
		tries = now;
		expect(c.page()).not.toContain("mug");
		if (now < 3) expect(await account()).toMatchObject({ look: false });
	}
	expect(triedAt).toHaveLength(3);
	expect(triedAt[1] - triedAt[0]).toBeGreaterThanOrEqual(DAY);
	expect(triedAt[2] - triedAt[1]).toBeGreaterThanOrEqual(3 * DAY);
	expect(await account()).toEqual({
		state: "set_aside",
		look: false,
		problems: ["set_aside"],
	});
	const { asked } = c.refuse;
	for (let tick = 0; tick < 12; tick++) await c.tick();
	expect(c.refuse.asked).toBe(asked);
	// It holds nobody up, and the bank is as it should be without it.
	c.refuse.on = false;
	await c.send("three", ["bell"]);
	expect(c.page()).toContain("bell");
	const refusedId = deliveryOf(c, "one-2").sourceId;
	expect(
		[...c.f.hindsight.facts.values()].filter(
			({ document }) => document === refusedId,
		),
	).toEqual([]);
});

it("is learned at a later try, once the judge accepts it", async () => {
	const c = await refusedChange();
	await c.tick();
	await c.tick();
	expect(await aloneTries(c, "one-2")).toBe(1);
	c.refuse.on = false;
	await c.wait();
	await c.wait();
	expect(c.page()).toEqual(["lamp", "rug", "vase"]);
	expect(c.jobs()).toEqual([]);
	expect(await aloneTries(c, "one-2")).toBe(2);
});

it("is not tried while a Remove of the bank is unfinished", async () => {
	const c = await refusedChange();
	const { db, s } = c.f;
	const { randomUUID } = await import("node:crypto");
	const removal = randomUUID();
	db.insert(s.memoryActions)
		.values({
			id: removal,
			userId: h.userId,
			bankId: c.f.bank.id,
			epoch: c.f.bank.epoch,
			generation: c.f.bank.generation ?? "none",
			kind: "remove",
			requestId: removal,
			observationId: "",
			factId: "",
			cleanupPending: true,
			intentJson: "{}",
		} as typeof s.memoryActions.$inferInsert)
		.run();
	// What makes it unfinished is its job, which deletion-retry takes up again.
	db.insert(s.memoryDeliveryJobs)
		.values({
			id: randomUUID(),
			userId: h.userId,
			bankId: c.f.bank.id,
			epoch: c.f.bank.epoch,
			kind: "action",
			actionId: removal,
			requestId: `action:${removal}`,
			status: "failed",
			errorCode: "native_unavailable",
			completedAt: new Date(),
		})
		.run();
	const { planBankRepair } = await import("./bank-repair-rules");
	const later = () =>
		db.transaction((tx) =>
			planBankRepair(tx, h.userId, c.f.bank.id, Date.now() + DAY),
		);
	// Set aside first, as ever; then it waits for the Remove.
	db.update(s.memorySourceRevisions).set({ nativeSubmitted: false }).run();
	expect(later()).toMatchObject({
		step: { do: "wait" },
		goesOn: [deliveryOf(c, "one-2").id],
	});
	db.update(s.memoryActions)
		.set({ cleanupPending: false })
		.where(eq(s.memoryActions.id, removal))
		.run();
	expect(later().step).toMatchObject({ do: "reopen", why: "alone" });
});

it("two of them in a day do not stop repair, nor ask for a look", async () => {
	const c = await refusing();
	await c.send("one", ["mug", "lamp"]);
	await c.send("two", ["vase", "drum"]);
	await c.send("one-2", ["lamp", "rug"], "one");
	await c.send("two-2", ["vase", "bell"], "two");
	const { coordinateBankRepairs } = await import("./bank-repair-steps");
	const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
		"./delivery-job"
	);
	for (let tick = 0; tick < 12; tick++) {
		vi.setSystemTime(Date.now() + 10 * 60_000);
		await coordinateBankRepairs({
			kind: memoryDeliveryJob,
			enqueue: enqueueMemoryMutation,
		});
		await c.f.drain();
		expect(await account()).toMatchObject({ look: false });
	}
	const asides = c.f.db
		.select()
		.from(c.f.s.memoryDeliveryJobs)
		.all()
		.filter(({ kind }) => kind === "bank_repair");
	expect(asides.map(({ status }) => status)).toEqual(
		Array(4).fill("succeeded"),
	);
});

it("stays out once an administrator set it aside", async () => {
	const c = await refusedChange();
	const { requestBankRepair } = await import("./bank-repair");
	expect(
		await requestBankRepair({ userId: h.userId, bankId: c.f.bank.id }),
	).toMatchObject({ applies: true });
	await c.f.drain();
	for (let tick = 0; tick < 24; tick++) await c.tick();
	expect(await aloneTries(c, "one-2")).toBe(0);
	expect(c.jobs()).toHaveLength(1);
});

/**
 * A message changed while Hindsight or its judge is away. The edit was sent and
 * waited so long that the earlier version was cleaned up meanwhile, so it can
 * not go on as an edit any more.
 */
describe("a message changed during an outage", () => {
	type Away = "the judge" | "Hindsight, mid way" | "Hindsight, at the end";

	const outage = async (c: SteadyAccount, who: Away) => {
		const { NativeMemoryError } = await import("./contracts");
		const state = { on: true };
		const runningChat = () =>
			c.f.db
				.select()
				.from(c.f.s.memoryDeliveryJobs)
				.where(
					and(
						eq(c.f.s.memoryDeliveryJobs.status, "running"),
						eq(c.f.s.memoryDeliveryJobs.kind, "source"),
					),
				)
				.get();
		let attempt = "";
		let calls = 0;
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const job = state.on && who !== "the judge" ? runningChat() : undefined;
			if (job) {
				if (attempt !== `${job.id}:${job.attemptCount}`) calls = 0;
				attempt = `${job.id}:${job.attemptCount}`;
				if (++calls > (who === "Hindsight, mid way" ? 3 : 8))
					throw new NativeMemoryError("native_unavailable", true);
			}
			return (await native?.(url, init)) ?? new Response("{}");
		});
		const judged = c.f.model.getMockImplementation();
		c.f.model.mockImplementation(async (prompt, payload) => {
			if (state.on && who === "the judge" && runningChat())
				throw new NativeMemoryError("memory_curation_unavailable", true);
			return judged?.(prompt, payload);
		});
		return state;
	};
	/** The worker's tick, once a minute; how many it took until `done`. */
	const minutes = async (
		c: SteadyAccount,
		count: number,
		done: () => boolean = () => false,
	) => {
		const { coordinateBankRepairs } = await import("./bank-repair-steps");
		const { retryDeletions } = await import("./deletion-retry");
		const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
			"./delivery-job"
		);
		const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
		for (let minute = 1; minute <= count; minute++) {
			vi.setSystemTime(Date.now() + 60_000);
			await retryDeletions(queue);
			await coordinateBankRepairs(queue);
			await c.f.drain();
			if (done()) return minute;
		}
		return count;
	};

	it.each(
		(
			["the judge", "Hindsight, mid way", "Hindsight, at the end"] as const
		).flatMap((who) => [
			{ who, hours: 1, removed: false },
			{ who, hours: 1, removed: true },
			{ who, hours: 26, removed: false },
		]),
	)(
		"$who away for $hours h, a part removed before: $removed",
		async ({ who, hours, removed }) => {
			const c = await steadyAccount(h);
			await c.send("one", ["mug", "vase"]);
			await c.send("two", ["lamp"]);
			if (removed) await c.change("remove", "mug");
			const state = await outage(c, who);
			await c.send("one-2", ["mug", "vase", "drum"], "one");
			await minutes(c, hours * 60);
			// By itself it needs the judge only where something was taken away.
			if (who === "the judge" && !removed)
				expect(c.page()).toEqual(["drum", "lamp", "mug", "vase"]);
			else expect(c.page()).not.toContain("drum");
			// No try is spent on an outage, however long.
			expect(await aloneTries(c, "one-2")).toBeLessThanOrEqual(1);
			state.on = false;
			const took = await minutes(
				c,
				120,
				() => deliveryOf(c, "one-2").status === "succeeded",
			);
			expect(took).toBeLessThanOrEqual(30);
			await minutes(c, 5);
			expect(c.page()).toEqual([
				"drum",
				"lamp",
				...(removed ? [] : ["mug"]),
				"vase",
			]);
			expect(c.jobs()).toEqual([]);
			expect(await account()).toMatchObject({ look: false, problems: [] });
			expect(await aloneTries(c, "one-2")).toBeLessThanOrEqual(1);
		},
		60_000,
	);
});

/**
 * The same without an outage: the edit fails of its own before anything of it
 * is recorded, and the earlier version is cleaned up.
 */
describe("a changed message whose edit failed of its own", () => {
	/** Its delivery fails at this request to Hindsight, `times` runs over. */
	const failing = async (
		c: SteadyAccount,
		code: string,
		at: number,
		times: number,
	) => {
		const { NativeMemoryError } = await import("./contracts");
		const { memoryDeliveryJobs: jobs, memorySourceRevisions: sources } = c.f.s;
		const native = c.f.fetcher.getMockImplementation();
		const state = { runs: 0 };
		let calls = 0;
		let attempt = "";
		c.f.fetcher.mockImplementation(async (url, init) => {
			const job = c.f.db
				.select({ id: jobs.id, count: jobs.attemptCount })
				.from(jobs)
				.innerJoin(sources, eq(sources.id, jobs.sourceId))
				.where(
					and(
						eq(jobs.status, "running"),
						eq(jobs.kind, "source"),
						eq(sources.messageId, "two-2"),
					),
				)
				.get();
			if (job && state.runs < times) {
				if (attempt !== `${job.id}:${job.count}`) calls = 0;
				attempt = `${job.id}:${job.count}`;
				if (++calls === at) {
					state.runs++;
					throw new NativeMemoryError(code, false);
				}
			}
			return (await native?.(url, init)) ?? new Response("{}");
		});
		return state;
	};
	/** One entry rests on two messages, and one of them is changed. */
	const joined = async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug", "vase"]);
		await c.send("two", ["lamp"]);
		const { observations } = c.f.hindsight;
		const parts = observations.filter(({ text }) => /vase|lamp/.test(text));
		c.f.hindsight.observations = [
			...observations.filter((entry) => !parts.includes(entry)),
			{
				id: "joined",
				facts: parts.flatMap(({ facts }) => facts),
				text: parts.map(({ text }) => text).join("; "),
			},
		];
		await c.send("three", ["drum"]);
		return c;
	};

	it.each([
		["memory_edit_readback_mismatch", 16],
		["memory_edit_readback_mismatch", 18],
		["memory_edit_readback_mismatch", 20],
		["memory_edit_readback_mismatch", 22],
		["memory_curation_incomplete", 18],
		["memory_dependency_context_changed", 18],
		["memory_dependency_cleanup_incomplete", 18],
	] as const)("%s at request %i", async (code, at) => {
		const c = await joined();
		const state = await failing(c, code, at, 1);
		await c.send("two-2", ["bell"], "two");
		expect(state.runs).toBe(1);
		await c.wait();
		await c.wait();
		expect(c.page()).toEqual(["bell", "drum", "mug", "vase"]);
		expect(c.jobs()).toEqual([]);
		expect(await account()).toMatchObject({ look: false, problems: [] });
	});

	it("fails every time: it is left out after three tries by itself", async () => {
		const c = await joined();
		const state = await failing(
			c,
			"memory_edit_readback_mismatch",
			8,
			Number.POSITIVE_INFINITY,
		);
		await c.send("two-2", ["bell"], "two");
		for (let day = 0; day < 8; day++) await c.wait();
		expect(await aloneTries(c, "two-2")).toBe(3);
		const { runs } = state;
		for (let day = 0; day < 4; day++) await c.wait();
		expect(state.runs).toBe(runs);
		expect(await account()).toEqual({
			state: "set_aside",
			look: false,
			problems: ["set_aside"],
		});
		expect(c.page()).toEqual(["drum", "mug", "vase"]);
	});
});
