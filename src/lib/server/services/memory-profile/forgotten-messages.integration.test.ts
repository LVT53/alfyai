import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/** The net: a message that is off the page with nobody left to learn it again. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
let h: EngineHarness;
/** What the log was told of messages nobody owes. */
let told: unknown[][];
beforeEach(async () => {
	h = await bootEngine("memory-forgotten");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
	told = [];
	vi.spyOn(console, "warn").mockImplementation((...line) => {
		if (String(line[0]).includes("nobody owe")) told.push(line);
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

/** The worker's tick, `later` on, and what it set going. */
const tick = async (c: SteadyAccount, later: number) => {
	const { coordinateBankRepairs } = await import("./bank-repair-steps");
	const { retryDeletions } = await import("./deletion-retry");
	const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
		"./delivery-job"
	);
	const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
	vi.setSystemTime(Date.now() + later);
	await retryDeletions(queue);
	await coordinateBankRepairs(queue);
	await c.f.drain();
};
const ticks = async (c: SteadyAccount, count: number, later: number) => {
	for (let n = 0; n < count; n++) await tick(c, later);
};

const rows = (c: SteadyAccount) =>
	c.f.db.select().from(c.f.s.memorySourceRevisions).all();
const jobs = (c: SteadyAccount) =>
	c.f.db.select().from(c.f.s.memoryDeliveryJobs).all();
/** The latest revision of a message. */
const revision = (c: SteadyAccount, messageId: string) =>
	rows(c)
		.filter((row) => row.messageId === messageId)
		.at(-1) ?? expect.fail(`${messageId} is not on record`);
const patch = (
	c: SteadyAccount,
	messageId: string,
	values: Partial<ReturnType<typeof revision>>,
) => {
	const { memorySourceRevisions: sources } = c.f.s;
	c.f.db
		.update(sources)
		.set(values)
		.where(eq(sources.id, revision(c, messageId).id))
		.run();
};
const deliveryOf = (c: SteadyAccount, messageId: string) => {
	const { id } = revision(c, messageId);
	return (
		jobs(c).find((job) => job.kind === "source" && job.sourceId === id) ??
		expect.fail(`${messageId} has no delivery`)
	);
};
/** The cleanup of a deleted message. */
const deletionOf = (c: SteadyAccount, messageId: string) =>
	jobs(c).find(
		(job) =>
			job.kind === "source_cleanup" &&
			rows(c).find(({ id }) => id === job.sourceId)?.messageId === messageId,
	) ?? expect.fail(`${messageId} has no cleanup`);
const patchJob = (
	c: SteadyAccount,
	id: string,
	values: Partial<ReturnType<typeof deliveryOf>>,
) => {
	const { memoryDeliveryJobs } = c.f.s;
	c.f.db
		.update(memoryDeliveryJobs)
		.set(values)
		.where(eq(memoryDeliveryJobs.id, id))
		.run();
};
const netJobs = (c: SteadyAccount) =>
	jobs(c).filter(({ requestId }) => requestId.startsWith("bank-relearn:"));
/** How often a message was recorded once more. */
const timesRecorded = (c: SteadyAccount, messageId: string) =>
	rows(c).filter((row) => row.messageId === messageId).length - 1;

const account = async () => {
	const { readMemoryAccountHealth } = await import("./admin-health");
	const { touchLanes } = await import("./worker-lanes");
	touchLanes("memory:probe");
	const detail = readMemoryAccountHealth(h.userId);
	return {
		state: detail?.account.state,
		reason: detail?.account.reason,
		look: detail?.account.needsAttention,
	};
};

/** A change held this message, took it out of Hindsight, and nobody goes on. */
const forget = (c: SteadyAccount, messageId: string) => {
	const { id } = revision(c, messageId);
	const { hindsight } = c.f;
	for (const [fact, { document }] of hindsight.facts)
		if (document === id) hindsight.facts.delete(fact);
	hindsight.observations = hindsight.observations.filter(({ facts }) =>
		facts.every((fact) => hindsight.facts.has(fact)),
	);
	patch(c, messageId, { state: "repair_held" });
};

const learned = async () => {
	const c = await steadyAccount(h);
	await c.send("one", ["mug"]);
	await c.send("two", ["lamp", "vase"]);
	await c.send("three", ["drum"]);
	return c;
};
const forgotten = async () => {
	const c = await learned();
	forget(c, "two");
	expect(c.page()).toEqual(["drum", "mug"]);
	return c;
};

/** Whatever a delivery that says this does in Hindsight fails for something of its own. */
async function failsFor(c: SteadyAccount, value: string) {
	const { NativeMemoryError } = await import("./contracts");
	const failing = { on: true };
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const job = jobs(c).find(({ status }) => status === "running");
		const source = rows(c).find(({ id }) => id === job?.sourceId);
		if (
			failing.on &&
			source?.nativeSubmitted &&
			source.text.includes(value) &&
			String(url).includes("/memories/list")
		)
			throw new NativeMemoryError("memory_edit_readback_mismatch", false);
		return native?.(url, init) ?? new Response("{}");
	});
	return failing;
}

/** The delivery of a revision that was recorded once more since: nobody's any more. */
const ENDED_FAILURE = "source failed memory_edit_readback_mismatch";

describe("a message nobody owes", () => {
	it("is learned again after an hour, and the log says so in ids and counts", async () => {
		const c = await forgotten();
		expect(await account()).toEqual({
			state: "repairing",
			reason: null,
			look: false,
		});
		await tick(c, MINUTE);
		await ticks(c, 11, 5 * MINUTE);
		expect(netJobs(c)).toEqual([]);
		const { id } = revision(c, "two");
		await tick(c, 5 * MINUTE);
		await tick(c, MINUTE);
		await c.ended(["drum", "lamp", "mug", "vase"]);
		expect(timesRecorded(c, "two")).toBe(1);
		expect((await account()).state).toBe("healthy");
		expect(told).toHaveLength(2);
		expect(told[0][1]).toEqual({
			bankId: c.f.bank.id,
			count: 1,
			held: 1,
			sourceIds: [id],
			tries: 0,
		});
		expect(JSON.stringify(told)).not.toMatch(/lamp|vase|Owns/);
	});

	it("is learned again though Hindsight still holds the earlier document", async () => {
		const c = await learned();
		patch(c, "two", { state: "repair_held" });
		await ticks(c, 3, HOUR);
		await tick(c, MINUTE);
		await c.ended(["drum", "lamp", "mug", "vase"]);
	});

	it("is learned again with the others of its bank, in one go", async () => {
		const c = await learned();
		for (const id of ["one", "two", "three"]) forget(c, id);
		await ticks(c, 2, HOUR);
		await tick(c, MINUTE);
		expect(netJobs(c)).toHaveLength(1);
		await c.ended(["drum", "lamp", "mug", "vase"]);
	});

	it.each([["remove"], ["edit"]] as const)(
		"comes back without what the person took away by %s",
		async (kind) => {
			const c = await learned();
			await c.change(kind, "vase", "rug");
			forget(c, "two");
			expect(c.page()).not.toContain("lamp");
			await ticks(c, 3, HOUR);
			await tick(c, MINUTE);
			expect(c.page()).toEqual(
				["drum", "lamp", "mug", ...(kind === "edit" ? ["rug"] : [])].sort(),
			);
			expect(
				[...c.f.hindsight.facts.values()].filter(({ text }) =>
					text.includes("vase"),
				),
			).toEqual([]);
			expect(c.jobs()).toEqual([]);
		},
	);

	it("is learned though its first delivery failed twice for something of its own", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		const failing = await failsFor(c, "lamp");
		await c.send("two", ["lamp"]);
		await ticks(c, 2, MINUTE);
		expect(deliveryOf(c, "two").status).toBe("failed");
		failing.on = false;
		await ticks(c, 3, HOUR);
		await tick(c, MINUTE);
		await c.ended(["lamp", "mug"], [ENDED_FAILURE]);
		expect((await account()).state).toBe("healthy");
	});

	it("is tried three times, and then somebody is asked to look", async () => {
		const c = await forgotten();
		const failing = await failsFor(c, "lamp");
		const at: number[] = [];
		const looks = new Set<unknown>();
		const from = Date.now();
		for (let hour = 0; hour < 12 * 24; hour++) {
			const before = timesRecorded(c, "two");
			await tick(c, HOUR);
			if (timesRecorded(c, "two") > before)
				at.push(Math.round((Date.now() - from) / HOUR));
			if (at.length < 3) looks.add((await account()).look);
		}
		expect(at).toHaveLength(3);
		expect(at[0]).toBeLessThanOrEqual(3);
		expect(at[1] - at[0]).toBeGreaterThanOrEqual(24);
		expect(at[2] - at[1]).toBeGreaterThanOrEqual(72);
		expect([...looks]).toEqual([false]);
		expect(await account()).toEqual({
			state: "needs_look",
			reason: "message_left_out",
			look: true,
		});
		expect(c.page()).toEqual(["drum", "mug"]);
		// An administrator's Retry still takes it.
		failing.on = false;
		const { runMemoryHealthAction } = await import("./admin-health-actions");
		await runMemoryHealthAction({
			userId: h.userId,
			action: "retry",
			by: h.userId,
		});
		await c.f.drain();
		await c.ended(
			["drum", "lamp", "mug", "vase"],
			[ENDED_FAILURE, ENDED_FAILURE],
		);
		expect((await account()).state).toBe("healthy");
	}, 60_000);

	it("waits for Hindsight, which spends none of its tries", async () => {
		const c = await forgotten();
		const { NativeMemoryError } = await import("./contracts");
		const native = c.f.fetcher.getMockImplementation();
		let away = true;
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (away) throw new NativeMemoryError("native_unavailable", true);
			return native?.(url, init) ?? new Response("{}");
		});
		await ticks(c, 8, HOUR);
		expect(netJobs(c).map(({ status }) => status)).toEqual(["failed"]);
		expect(await account()).toMatchObject({ state: "repairing", look: false });
		expect(timesRecorded(c, "two")).toBe(0);
		away = false;
		await ticks(c, 2, HOUR);
		await tick(c, MINUTE);
		expect(timesRecorded(c, "two")).toBe(1);
		await c.ended(["drum", "lamp", "mug", "vase"]);
	});

	it("leaves the word to another cause that is true", async () => {
		const c = await forgotten();
		patch(c, "two", {
			context: JSON.stringify({ forgotten: { count: 3, at: Date.now() } }),
		});
		expect((await account()).reason).toBe("message_left_out");
		vi.setSystemTime(Date.now() + DAY);
		const { readMemoryAccountHealth } = await import("./admin-health");
		expect(readMemoryAccountHealth(h.userId)?.account.state).toBe(
			"worker_missing",
		);
		expect(c.page()).toEqual(["drum", "mug"]);
	});

	it("asks for a look when its own job fails each time", async () => {
		const c = await forgotten();
		const { NativeMemoryError } = await import("./contracts");
		const native = c.f.fetcher.getMockImplementation();
		let tries = 0;
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (init?.method === "DELETE") {
				tries++;
				throw new NativeMemoryError("memory_cleanup_incomplete", false);
			}
			return native?.(url, init) ?? new Response("{}");
		});
		await ticks(c, 3, HOUR);
		expect(tries).toBeGreaterThan(0);
		expect(await account()).toMatchObject({ state: "repairing", look: false });
		await ticks(c, 5, HOUR);
		// Listed as any job that failed, with its Retry.
		expect(await account()).toMatchObject({ state: "failed", look: true });
		const before = tries;
		await ticks(c, 48, HOUR);
		expect(tries - before).toBeLessThanOrEqual(2);
		c.f.fetcher.mockImplementation(
			async (url, init) => (await native?.(url, init)) ?? new Response("{}"),
		);
		await ticks(c, 26, HOUR);
		await c.ended(["drum", "lamp", "mug", "vase"]);
	});

	it("is not recorded when the person deletes it while it is taken out", async () => {
		const c = await forgotten();
		const native = c.f.fetcher.getMockImplementation();
		let done = false;
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (!done && init?.method === "DELETE") {
				done = true;
				await deleteMessage("two");
			}
			return native?.(url, init) ?? new Response("{}");
		});
		await ticks(c, 4, HOUR);
		expect(done).toBe(true);
		expect(timesRecorded(c, "two")).toBe(0);
		await c.ended(["drum", "mug"]);
	});
});

/** What each of these leaves is somebody's: the net has to wait, or stay away for good. */
type Arrange = (c: SteadyAccount) => unknown;

const newJob = (c: SteadyAccount, values: Record<string, unknown>) =>
	c.f.db
		.insert(c.f.s.memoryDeliveryJobs)
		.values({
			id: randomUUID(),
			userId: h.userId,
			bankId: c.f.bank.id,
			epoch: c.f.bank.epoch,
			kind: "source_cleanup",
			status: "queued",
			requestId: `made:${randomUUID()}`,
			...values,
		} as never)
		.run();
const newAction = (
	c: SteadyAccount,
	kind: "edit" | "remove" | "migration_remove",
	intent: Record<string, unknown>,
	cleanupPending = false,
) => {
	const requestId = randomUUID();
	c.f.db
		.insert(c.f.s.memoryActions)
		.values({
			id: randomUUID(),
			userId: h.userId,
			bankId: c.f.bank.id,
			epoch: c.f.bank.epoch,
			requestId,
			kind,
			cleanupPending,
			exclusionAcknowledged: cleanupPending,
			intentJson: JSON.stringify({
				request: {
					kind: kind === "edit" ? "edit" : "remove",
					requestId,
					ref: {
						scope: { kind: "personal" },
						generation: "earlier",
						rowId: "row",
					},
					...(kind === "edit" && { text: "Owns a harp" }),
				},
				before: "Owns a horn",
				sourceIds: [],
				facts: [],
				meaningCheck: { started: [], checked: [] },
				...intent,
			}),
		} as never)
		.run();
};
/** The same, with a job that failed: it is tried again by itself. */
const failedChange = (
	c: SteadyAccount,
	kind: "edit" | "remove",
	intent: Record<string, unknown>,
	errorCode = "memory_edit_readback_mismatch",
) => {
	newAction(c, kind, intent, kind === "remove");
	const action = c.f.db.select().from(c.f.s.memoryActions).all().at(-1);
	newJob(c, {
		kind: "action",
		status: "failed",
		actionId: action?.id,
		errorCode,
		completedAt: new Date(),
	});
};
const failedRemove = (c: SteadyAccount, intent: Record<string, unknown>) =>
	failedChange(c, "remove", intent);
const patchAccount = (c: SteadyAccount, values: Record<string, unknown>) =>
	c.f.db.update(c.f.s.memoryAccounts).set(values).run();
const retryState = async (values: { lost?: number }, repair = {}) => {
	const { deliveryRetryStateOf } = await import("./delivery-policy");
	const state = deliveryRetryStateOf(null);
	return JSON.stringify({
		...state,
		...values,
		repair: { ...state.repair, ...repair },
	});
};
/** Another message of the bank, whose delivery ended with this. */
const otherFailed = async (
	c: SteadyAccount,
	errorCode: string,
	sent = false,
	state: { lost?: number } = {},
) => {
	patchJob(c, deliveryOf(c, "three").id, {
		status: "failed",
		errorCode,
		completedAt: new Date(),
		retryState: await retryState(state),
	});
	patch(c, "three", {
		state: "pending",
		nativeSubmitted: sent,
		acceptedGeneration: null,
	});
};
/** This message was never learned: its delivery ended like this. */
const neverLearnedAs = async (
	c: SteadyAccount,
	messageId: string,
	job: Partial<ReturnType<typeof deliveryOf>> = {},
	source: Partial<ReturnType<typeof revision>> = {},
) => {
	patchJob(c, deliveryOf(c, messageId).id, {
		status: "failed",
		errorCode: "memory_edit_readback_mismatch",
		completedAt: new Date(),
		retryState: await retryState({}, { tried: 1 }),
		...job,
	});
	patch(c, messageId, {
		state: "pending",
		nativeSubmitted: false,
		acceptedGeneration: null,
		acknowledgedFactsJson: "[]",
		...source,
	});
};
/** The forgotten one itself. */
const neverLearned = (
	c: SteadyAccount,
	job?: Partial<ReturnType<typeof deliveryOf>>,
	source?: Partial<ReturnType<typeof revision>>,
) => neverLearnedAs(c, "two", job, source);
const health = async (action: "pause") => {
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	await runMemoryHealthAction({ userId: h.userId, action, by: h.userId });
};

/** Something unfinished names it: it waits for as long as that takes. */
const heldByJob = (c: SteadyAccount, values: Record<string, unknown>) => {
	const id = randomUUID();
	newJob(c, { id, status: "failed", ...values });
	patch(c, "two", { context: JSON.stringify({ heldBy: id }) });
};
const NAMED: Array<[string, Arrange]> = [
	[
		"a deletion holds it, and Hindsight refuses it",
		(c) => {
			patch(c, "one", { state: "revoked" });
			heldByJob(c, { sourceId: revision(c, "one").id });
		},
	],
	[
		"another chat's delivery holds it and is tried again",
		async (c) => {
			await otherFailed(c, "memory_edit_readback_mismatch", true);
			patch(c, "two", {
				context: JSON.stringify({ heldBy: deliveryOf(c, "three").id }),
			});
		},
	],
	[
		"a Remove names it",
		(c) => failedRemove(c, { sourceIds: [revision(c, "two").id] }),
	],
	[
		"a Remove names a fact of it",
		(c) => {
			const [fact] = JSON.parse(revision(c, "two").acknowledgedFactsJson);
			failedRemove(c, {
				facts: [{ ...fact, sourceId: revision(c, "two").id }],
			});
		},
	],
	[
		"an Edit names it",
		(c) =>
			failedChange(c, "edit", {
				proposal: [],
				sourceIds: [revision(c, "two").id],
			}),
	],
	[
		"it was changed, and self-repair will try that again",
		async (c) => {
			await c.write("two-2", ["lamp", "rug"], "two");
			patchJob(c, deliveryOf(c, "two-2").id, {
				status: "failed",
				errorCode: "memory_unchanged_source_unverified",
				completedAt: new Date(),
				retryState: await retryState({}, { tried: 1 }),
			});
		},
	],
	...(["begun", "cleared"] as const).map((when): [string, Arrange] => [
		`a way out is ${when}`,
		(c) =>
			newAction(c, "edit", {
				outcome: "rejected",
				wayOut: {
					begun: true,
					sourceIds: [revision(c, "two").id],
					...(when === "cleared" && { cleared: true }),
				},
			}),
	]),
	[
		"a deleted message's own row names it",
		(c) =>
			patch(c, "one", {
				state: "revoked",
				context: JSON.stringify({
					wayOut: { begun: true, sourceIds: [revision(c, "two").id] },
				}),
			}),
	],
];

/** It does not name the message, which it may still hold: that has a day to show. */
const UNFINISHED: Array<[string, Arrange]> = [
	[
		"a deleted message's cleanup failed",
		(c) => {
			patch(c, "one", { state: "revoked" });
			newJob(c, { status: "failed", sourceId: revision(c, "one").id });
		},
	],
	["a Remove is not done", (c) => newAction(c, "remove", {}, true)],
	[
		"an Edit is half written",
		(c) => newAction(c, "edit", { proposal: [], sourceIds: [] }),
	],
	[
		"an Edit is being undone",
		(c) =>
			newAction(c, "edit", {
				proposal: [],
				outcome: "rejected",
				rollbackPending: true,
			}),
	],
	["Hindsight is away", (c) => otherFailed(c, "native_unavailable")],
	["the judge is away", (c) => otherFailed(c, "memory_curation_unavailable")],
	[
		"a chat rests after its worker was lost",
		(c) => otherFailed(c, "memory_worker_lost", true, { lost: 9 }),
	],
	[
		"a chat waits for the bank",
		(c) => otherFailed(c, "memory_curation_publication_held"),
	],
	[
		"a chat is to be sent once more",
		(c) => otherFailed(c, "memory_edit_readback_mismatch", true),
	],
	[
		"an Edit cannot be read",
		(c) =>
			failedChange(
				c,
				"edit",
				{ proposal: [], sourceIds: [revision(c, "two").id] },
				"memory_action_corrupt",
			),
	],
];

/** Somebody decided about it, or nothing may be done at all. */
const SOMEBODYS: Array<[string, Arrange]> = [
	["a job of the bank is queued", (c) => newJob(c, {})],
	["one is running", (c) => newJob(c, { kind: "action", status: "running" })],
	[
		"a cleanup is put off, with a repair's plan in its checkpoint",
		(c) =>
			newJob(c, {
				runAfter: new Date(Date.now() + 9 * DAY),
				checkpoint: JSON.stringify({ dependencyRepair: { version: 1 } }),
			}),
	],
	[
		"the person switched Memory off",
		async () => {
			const { setMemoryEnabled } = await import("./migration-policy");
			await setMemoryEnabled(h.userId, false);
		},
	],
	["an administrator paused the account", () => health("pause")],
	[
		"the account is preparing",
		(c) => patchAccount(c, { authority: "preparing" }),
	],
	[
		"the account is being erased",
		(c) => patchAccount(c, { lifecycleState: "erasing" }),
	],
	[
		"a repair closed the bank",
		(c) =>
			c.f.db.update(c.f.s.memoryBanks).set({ status: "repair_blocked" }).run(),
	],
	["the message was deleted", () => deleteMessage("two")],
	[
		"the message was changed",
		(c) =>
			c.f.db
				.update(c.f.s.messages)
				.set({ content: "Owns a bell" })
				.where(eq(c.f.s.messages.id, "two"))
				.run(),
	],
	[
		"its chat is incognito now",
		(c) =>
			c.f.db.update(c.f.s.conversations).set({ memoryIncognito: true }).run(),
	],
	[
		"it was refused for its content",
		(c) => neverLearned(c, { errorCode: "memory_dependency_check_rejected" }),
	],
	[
		"it was tried by itself as often as it is",
		async (c) =>
			neverLearned(c, { retryState: await retryState({}, { alone: 3 }) }),
	],
	[
		"an administrator set it aside",
		async (c) => {
			await neverLearned(c);
			newJob(c, {
				kind: "bank_repair",
				status: "succeeded",
				cleanupSettled: true,
				completedAt: new Date(),
				requestId: `bank-repair:${revision(c, "two").id}:p0`,
			});
		},
	],
	[
		"an administrator cleared it",
		(c) => neverLearned(c, { status: "cancelled", errorCode: null }),
	],
	[
		"it was never learned before Memory was switched off",
		async (c) => {
			await neverLearned(c);
			patchAccount(c, {
				controlRevision: revision(c, "two").controlRevision + 1,
			});
		},
	],
	[
		"it was sent, failed, and is listed as that",
		(c) => neverLearned(c, {}, { nativeSubmitted: true }),
	],
	[
		"it was recorded and its delivery is not queued yet",
		(c) => {
			const { memoryDeliveryJobs } = c.f.s;
			const { id } = deliveryOf(c, "two");
			patch(c, "two", { state: "pending", acceptedGeneration: null });
			c.f.db
				.delete(memoryDeliveryJobs)
				.where(eq(memoryDeliveryJobs.id, id))
				.run();
		},
	],
];

describe("a message that is somebody's", () => {
	const found = async (c: SteadyAccount) => {
		const { forgottenMessages } = await import("./forgotten-messages");
		const look = c.f.db.transaction((tx) =>
			forgottenMessages(tx, h.userId, c.f.bank.id),
		);
		return look?.atWork ? [] : (look?.messages ?? []);
	};
	const looker = async (c: SteadyAccount) => {
		const { lookForForgotten } = await import("./forgotten-messages");
		return (later: number) => {
			vi.setSystemTime(Date.now() + later);
			return c.f.db.transaction((tx) => lookForForgotten(tx, Date.now()));
		};
	};

	it("is told from one that is nobody's", async () => {
		const c = await forgotten();
		expect(await found(c)).toHaveLength(1);
		// So is one whose own delivery ended for something of its own.
		await neverLearned(c);
		expect(await found(c)).toHaveLength(1);
		const look = await looker(c);
		expect(look(HOUR)).toEqual([]);
		expect(look(HOUR)).toHaveLength(1);
	});

	it.each([...SOMEBODYS, ...NAMED])(
		"is left alone for as long as that is so: %s",
		async (_, arrange) => {
			const c = await forgotten();
			await arrange(c);
			expect(await found(c)).toEqual([]);
			const look = await looker(c);
			for (let hour = 0; hour < 60; hour++) expect(look(HOUR)).toEqual([]);
		},
	);

	it.each(UNFINISHED)("is left alone for a day: %s", async (_, arrange) => {
		const c = await forgotten();
		await arrange(c);
		const look = await looker(c);
		for (let hour = 0; hour < 24; hour++) expect(look(HOUR)).toEqual([]);
		expect([...look(HOUR), ...look(HOUR), ...look(HOUR)]).not.toEqual([]);
	});

	it("comes back beside a deletion that Hindsight refuses for ever", async () => {
		const c = await learned();
		const native = c.f.fetcher.getMockImplementation();
		const { NativeMemoryError } = await import("./contracts");
		const refused = revision(c, "one").id;
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (init?.method === "DELETE" && String(url).includes(refused))
				throw new NativeMemoryError("memory_cleanup_incomplete", true);
			return native?.(url, init) ?? new Response("{}");
		});
		await deleteMessage("one");
		await ticks(c, 18, 10 * MINUTE);
		forget(c, "two");
		await ticks(c, 20 * 6, 10 * MINUTE);
		expect(timesRecorded(c, "two")).toBe(0);
		await ticks(c, 6 * 6, 10 * MINUTE);
		expect(deletionOf(c, "one").status).toBe("failed");
		expect(c.page()).toEqual(["drum", "lamp", "vase"]);
		expect(timesRecorded(c, "two")).toBe(1);
	});

	it("comes back in an account with removals a migration brought and old failures", async () => {
		const c = await forgotten();
		// As the migration writes them: done long ago, and nothing marks them so.
		for (let n = 0; n < 185; n++)
			newAction(
				c,
				"migration_remove",
				{
					sourceIds: [revision(c, n % 2 ? "one" : "two").id],
				},
				true,
			);
		await neverLearnedAs(c, "three", {
			errorCode: "memory_dependency_check_rejected",
		});
		for (let n = 0; n < 92; n++)
			newJob(c, {
				status: "failed",
				kind: "action",
				errorCode: "memory_candidate_unaccepted",
				completedAt: new Date(Date.now() - 30 * DAY),
			});
		await ticks(c, 3, HOUR);
		await tick(c, MINUTE);
		expect(timesRecorded(c, "two")).toBe(1);
		expect(c.page()).toEqual(["lamp", "mug", "vase"]);
	});

	it("comes back in an account that says something every four minutes", async () => {
		const c = await forgotten();
		for (let n = 0; n < 40 && !timesRecorded(c, "two"); n++) {
			await c.write(`chat-${n}`, ["bell"]);
			await tick(c, 4 * MINUTE);
		}
		expect(timesRecorded(c, "two")).toBe(1);
		await tick(c, MINUTE);
		expect([...new Set(c.page())]).toEqual([
			"bell",
			"drum",
			"lamp",
			"mug",
			"vase",
		]);
	});

	it("has its hour begin anew once what was at work is over", async () => {
		const c = await forgotten();
		const look = await looker(c);
		expect(look(MINUTE)).toEqual([]);
		newJob(c, { kind: "action", status: "running" });
		expect(look(60 * MINUTE)).toEqual([]);
		for (const { id, status } of jobs(c))
			if (status === "running") patchJob(c, id, { status: "succeeded" });
		expect(look(10 * MINUTE)).toEqual([]);
		expect(look(50 * MINUTE)).toEqual([]);
		expect(look(15 * MINUTE)).toHaveLength(1);
	});

	it("is not even looked for where all is well", async () => {
		const c = await learned();
		await c.change("edit", "vase", "rug");
		await c.change("remove", "mug");
		await c.send("three-2", ["drum", "bell"], "three");
		await deleteMessage("three-2");
		await ticks(c, 48, HOUR);
		expect(netJobs(c)).toEqual([]);
		expect(told).toEqual([]);
	});
});
