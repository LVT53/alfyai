import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	accepted,
	type Chat,
	everyRetainWasNew,
	type Fixture,
	repairableAccount,
	status,
} from "./testing/repairable-account";

/**
 * Hindsight or its model is away, or one chat breaks it: nothing is given up
 * before Hindsight is known to have worked, and nothing holds a bank for ever.
 */
let h: EngineHarness;
const START = Date.parse("2026-12-27T08:00:00Z");
const HOUR = 3_600_000;
beforeEach(async () => {
	h = await bootEngine("memory-who-failed");
	vi.useFakeTimers({ toFake: ["Date"], now: START });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});
const setup = () => repairableAccount(h);

async function oars(f: Fixture, count: number, from = 1) {
	const chats: Chat[] = [];
	for (let n = from; n < from + count; n++)
		chats.push(
			await f.say(
				`oar${n} is red`,
				`2026-12-${String(n).padStart(2, "0")}T10:00:00Z`,
			),
		);
	return chats;
}
const until = async (f: Fixture, at: number) => {
	while (Date.now() < at) await f.pass(1);
};

describe("Hindsight answers without its model", () => {
	it("operations that never end, for 14 hours: every chat is learned after it, none is set aside, and the bank says since when", async () => {
		const f = await setup();
		f.hindsight.hang = true;
		const chats = await oars(f, 5);
		const since: Array<number | null> = [];
		while (Date.now() < START + 14 * HOUR) {
			await f.pass(1);
			if (Date.now() > START + 2 * HOUR) since.push(f.plan().hindsightSince);
		}
		expect(f.repairs()).toEqual([]);
		expect(f.hindsight.deleted).toEqual([]);
		// The same moment all the time, a few minutes after it began at most.
		expect(new Set(since).size).toBe(1);
		expect(since[0]).toBeGreaterThanOrEqual(START);
		expect(since[0]).toBeLessThan(START + HOUR / 2);

		f.unhang();
		await f.quiet(1);
		expect(accepted(f, ...chats)).toEqual(Array(5).fill("accepted"));
		expect(f.plan().hindsightSince).toBeNull();
		everyRetainWasNew(f);
	}, 60_000);

	it.each([3, 8])(
		"operations given up after 35 minutes, for %i hours: every chat is learned after it, with few tries",
		async (away) => {
			const f = await setup();
			f.hindsight.hang = true;
			f.hindsight.givesUpAfterMs = 35 * 60_000;
			const chats = await oars(f, 5);
			await until(f, START + away * HOUR);
			expect(f.hindsight.deleted).toEqual([]);
			expect(f.hindsight.posted.length).toBeLessThan(6 * away);

			f.hindsight.givesUpAfterMs = 0;
			f.unhang();
			await f.quiet(3);
			expect(accepted(f, ...chats)).toEqual(Array(5).fill("accepted"));
			expect(f.repairs()).toEqual([]);
		},
		60_000,
	);

	it("a chat it fails is tried as soon as anybody's chat proves that it works", async () => {
		const f = await setup();
		const said = f.neighbour();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "native_operation_failed");
		f.setJob(chat.jobId, { completedAt: new Date() });
		expect(f.plan()).toMatchObject({
			step: { do: "wait" },
			holdsAfter: 0,
			goesOn: [chat.jobId],
		});

		vi.setSystemTime(Date.now() + 5_000);
		// One that left nothing may never have reached the model.
		const silent = await said("hello", "2026-12-02T10:00:00Z");
		f.hindsight.silent.add(silent.id);
		await f.drain();
		expect(accepted(f, silent)).toEqual(["accepted"]);
		expect(f.plan().step).toEqual({ do: "wait" });

		vi.setSystemTime(Date.now() + 5_000);
		await said("canoe is blue", "2026-12-03T10:00:00Z");
		await f.drain();
		expect(f.plan().step).toEqual({
			do: "reopen",
			why: "proven",
			jobIds: [chat.jobId],
		});
	});

	it("a chat learned during the outage, though its run began before it, proves nothing about it", async () => {
		const f = await setup();
		const said = f.neighbour();
		const early = await said("canoe is blue", "2026-12-03T10:00:00Z");
		await f.drain();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "native_operation_failed");
		const failedAt = Date.now();
		f.setJob(chat.jobId, { completedAt: new Date(failedAt) });
		const run = f.job(early.jobId);
		f.setJob(early.jobId, { completedAt: new Date(failedAt + 1_000) });
		f.db
			.update(f.s.memoryDeliveryAttempts)
			.set({ createdAt: new Date(failedAt - 60_000) })
			.where(eq(f.s.memoryDeliveryAttempts.id, run?.currentAttemptId ?? ""))
			.run();
		expect(f.plan().step).toEqual({ do: "wait" });
	});
});

describe("one chat Hindsight cannot take", () => {
	it("holds nobody without facts there: never set aside, no other chat waits for it, and given up after two tries with Hindsight at work", async () => {
		const f = await setup();
		f.hindsight.poison.add("poisoned");
		const bad = await f.say("poisoned words", "2026-12-01T10:00:00Z");
		const good = await oars(f, 3, 2);
		await f.quiet(4);
		expect(accepted(f, ...good)).toEqual(Array(3).fill("accepted"));
		expect(f.tries(bad.jobId).proven).toBe(1);
		// Each new chat is learned at once, and proves Hindsight anew.
		for (const chat of await oars(f, 3, 5)) {
			await f.pass(1);
			expect(accepted(f, chat)).toEqual(["accepted"]);
			await f.quiet(1);
		}
		expect(f.repairs()).toEqual([]);
		expect(f.tries(bad.jobId).proven).toBe(2);
		const { requests } = f.hindsight;
		await f.quiet(2);
		expect(f.hindsight.requests).toBe(requests);
		expect(status(f, bad)).toBe("failed native_unavailable");
		expect(f.plan()).toMatchObject({ goesOn: [], hindsightSince: null });
	}, 60_000);

	it("its facts there, and nobody else active: set aside, tried again once Hindsight worked, and then for good", async () => {
		const f = await setup();
		const bad = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		// Its own facts are what breaks the consolidation.
		f.hindsight.fails = (path) =>
			path.endsWith("/consolidate") &&
			f.hindsight.facts.some((fact) => fact.document === bad.id);
		const good = await oars(f, 3, 2);
		await until(f, START + 12 * HOUR);
		expect(accepted(f, ...good)).toEqual(Array(3).fill("accepted"));
		await f.quiet(4);
		expect(accepted(f, bad)).toEqual(["pending"]);
		// A chat now and then: the bad one never holds one back for long.
		for (const later of await oars(f, 4, 5)) {
			await f.quiet(2);
			expect(accepted(f, later)).toEqual(["accepted"]);
		}
		expect(f.source(bad.id)?.nativeSubmitted).toBe(false);
		expect(f.tries(bad.jobId).proven).toBe(2);
		const deletes = f.hindsight.deleted.length;
		expect(deletes).toBeLessThanOrEqual(5);
		const [last] = await oars(f, 1, 9);
		await f.quiet(3);
		expect(accepted(f, last)).toEqual(["accepted"]);
		expect(f.hindsight.deleted).toHaveLength(deletes);
	}, 60_000);

	it("set aside by an administrator, it is not taken up again by itself", async () => {
		const f = await setup();
		const bad = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(bad, "native_unavailable", true);
		f.hindsight.fails = (path) =>
			path.endsWith("/consolidate") &&
			f.hindsight.facts.some((fact) => fact.document === bad.id);
		const input = { userId: h.userId, bankId: f.bank.id };
		expect(await f.repair.requestBankRepair(input)).toMatchObject({
			applies: true,
		});
		const good = await oars(f, 3, 2);
		await f.quiet(3);
		expect(accepted(f, ...good)).toEqual(Array(3).fill("accepted"));
		expect(f.hindsight.deleted).toEqual([bad.id]);
		expect(f.repairs()).toHaveLength(1);
		expect(f.plan().goesOn).toEqual([]);

		// Only a person takes it up, and then it has its tries again.
		f.hindsight.fails = null;
		await f.repair.reopenChatDelivery({ userId: h.userId, jobId: bad.jobId });
		await f.pass(3);
		expect(accepted(f, bad)).toEqual(["accepted"]);
	}, 60_000);

	it("takes up an unsent chat whose worker was lost, three times with a day between without proof", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		let times = 0;
		// Its first run: five forgiven, then the whole limit.
		let lost = 8;
		for (let hour = 0; hour < 10 * 24; hour++) {
			if (f.job(chat.jobId)?.status === "queued") {
				f.setJob(chat.jobId, {
					status: "failed",
					errorCode: "memory_worker_lost",
					retryable: true,
					completedAt: new Date(),
					retryState: JSON.stringify({
						waits: 5,
						lost,
						repair: f.tries(chat.jobId),
					}),
				});
				lost += 3;
			}
			vi.setSystemTime(Date.now() + HOUR);
			await f.coordinate();
			if (f.job(chat.jobId)?.status === "queued") times += 1;
			if (hour === 20) expect(times).toBe(1);
		}
		expect(times).toBe(3);
		// Somebody's chat proves that Hindsight works, and it is learned.
		const said = f.neighbour();
		await said("canoe is blue", "2026-12-03T10:00:00Z");
		await f.pass(3);
		expect(accepted(f, chat)).toEqual(["accepted"]);
	});
});

describe("the model that judges gives no answer", () => {
	it.each(["memory_curation_unavailable", "memory_label_unavailable"])(
		"%s for 30 hours while everybody else learns: tried ever more seldom, never set aside, learned after it",
		async (code) => {
			const f = await setup();
			const said = f.neighbour();
			const [asks, ...behind] = await oars(f, 4);
			f.refuses.set(asks.id, { code, times: Number.POSITIVE_INFINITY });
			for (let hour = 1; hour <= 30; hour++) {
				// Learned without asking it anything, which says nothing about it.
				await said(`canoe${hour} is blue`, "2026-12-03T10:00:00Z");
				await until(f, START + hour * HOUR);
			}
			expect(f.repairs()).toEqual([]);
			expect(f.hindsight.deleted).toEqual([]);
			expect(f.tries(asks.jobId)).toMatchObject({ tried: 0, proven: 0 });
			// Each quarter of an hour once the delay has grown.
			expect(f.job(asks.jobId)?.attemptCount).toBeGreaterThan(30);
			expect(f.job(asks.jobId)?.attemptCount).toBeLessThan(130);
			for (const chat of behind)
				expect(f.job(chat.jobId)?.attemptCount).toBeLessThan(130);
			expect(f.plan().goesOn).toContain(asks.jobId);

			f.refuses.clear();
			await f.pass(20);
			expect(accepted(f, asks, ...behind)).toEqual(Array(4).fill("accepted"));
			everyRetainWasNew(f);
		},
		60_000,
	);

	it("goes on being asked though Hindsight failed the chat twice before", async () => {
		const f = await setup();
		const said = f.neighbour();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "memory_curation_unavailable", true);
		f.setJob(chat.jobId, {
			retryState: JSON.stringify({ waits: 3, repair: { proven: 2 } }),
		});
		await said("canoe is blue", "2026-12-03T10:00:00Z");
		expect(f.plan().goesOn).toEqual([chat.jobId]);
		await f.pass(20);
		expect(accepted(f, chat)).toEqual(["accepted"]);
	});

	it("takes up a chat it kept from being sent at all", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.failed(chat, "memory_label_unavailable", true);
		await f.pass(20);
		expect(accepted(f, chat)).toEqual(["accepted"]);
	});
});

describe("a person's deletion", () => {
	const jobsOf = (f: Fixture, kind: "cleanup" | "source_cleanup") =>
		f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.where(eq(f.s.memoryDeliveryJobs.kind, kind))
			.all();
	const learned = async (f: Fixture) => {
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		await f.pass(1);
		expect(accepted(f, chat)).toEqual(["accepted"]);
		return chat;
	};

	it.each(["on", "off", "paused"])(
		"that met an outage is finished by itself after it (Memory or its lane: %s)",
		async (memory) => {
			const f = await setup();
			const chat = await learned(f);
			f.hindsight.down = true;
			await f.withdraw(chat);
			await f.pass(5);
			if (memory === "off")
				f.db.update(f.s.users).set({ memoryEnabled: false }).run();
			if (memory === "paused") f.lanes.pauseLane(h.userId, null);
			const { requests } = f.hindsight;
			await f.quiet(2);
			// An hour apart at last, three attempts each time.
			expect(f.hindsight.requests - requests).toBeLessThan(48 * 3 * 3);
			f.hindsight.down = false;
			await f.quiet(1);
			expect(f.hindsight.facts).toEqual([]);
			if (memory !== "off") expect(f.cleanupOf(chat)?.status).toBe("succeeded");
		},
		60_000,
	);

	it("that waited for the bank is finished once the bank is free", async () => {
		const f = await setup();
		const chat = await learned(f);
		await f.withdraw(chat);
		const job = f.cleanupOf(chat);
		f.setJob(job?.id ?? "", {
			status: "failed",
			errorCode: "memory_bank_unpublished_facts",
			retryable: true,
			completedAt: new Date(),
		});
		await f.pass(3);
		expect(f.cleanupOf(chat)?.status).toBe("succeeded");
		expect(f.hindsight.facts).toEqual([]);
	});

	it("never takes away what is wanted again", async () => {
		const f = await setup();
		const chat = await learned(f);
		f.hindsight.down = true;
		await f.withdraw(chat);
		await f.pass(5);
		f.setSource(chat.id, { state: "accepted" });
		f.setJob(f.cleanupOf(chat)?.id ?? "", {
			status: "failed",
			errorCode: "native_unavailable",
			retryable: true,
			completedAt: new Date(),
		});
		f.hindsight.down = false;
		await f.quiet(2);
		expect(f.hindsight.deleted).toEqual([]);
		expect(f.cleanupOf(chat)?.status).toBe("failed");
	});

	it("Clear Memory that met an outage is finished after it, and never the bank the person has now", async () => {
		const f = await setup();
		await learned(f);
		f.hindsight.down = true;
		const { clearMemoryAndKnowledgeForUser } = await import(
			"../account-lifecycle"
		);
		await clearMemoryAndKnowledgeForUser(h.userId);
		await f.pass(5);
		f.hindsight.down = false;
		await f.quiet(1);
		expect(jobsOf(f, "cleanup").map(({ status }) => status)).toEqual([
			"succeeded",
		]);
		expect(f.hindsight.facts).toEqual([]);
	});

	it("of a whole account is finished though the account is gone, and nobody else's bank is touched", async () => {
		const f = await setup();
		const said = f.neighbour();
		await learned(f);
		const theirs = await said("canoe is blue", "2026-12-03T10:00:00Z");
		await f.pass(1);
		const { enqueueAtomic } = await import("../jobs");
		const failedCleanup = async (userId: string) => {
			await enqueueAtomic(f.jobs.memoryDeliveryJob, (tx) => {
				const account = tx
					.select()
					.from(f.s.memoryAccounts)
					.where(eq(f.s.memoryAccounts.userId, userId))
					.get();
				const banks = tx
					.select()
					.from(f.s.memoryBanks)
					.where(eq(f.s.memoryBanks.userId, userId))
					.all();
				return account ? f.jobs.bankCleanupInputs(tx, account, banks) : [];
			});
			const job = jobsOf(f, "cleanup").at(-1);
			f.setJob(job?.id ?? "", {
				status: "failed",
				errorCode: "native_unavailable",
				retryable: true,
				completedAt: new Date(),
			});
			return job?.id ?? "";
		};
		const gone = await failedCleanup(h.userId);
		// A damaged row that names a bank somebody still uses.
		const wrong = await failedCleanup("neighbour");
		f.db.delete(f.s.users).where(eq(f.s.users.id, h.userId)).run();
		await f.quiet(1);
		expect(f.job(gone)?.status).toBe("succeeded");
		expect(f.job(wrong)?.status).toBe("failed");
		expect(f.hindsight.facts.map(({ document }) => document)).toEqual([
			theirs.id,
		]);
	});

	it("of a chat never sent, in a bank Hindsight does not hold, has nothing to do; an old failed one ends by itself", async () => {
		const f = await setup();
		f.hindsight.missing.add(f.bank.id);
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		await f.withdraw(chat);
		await f.pass(1);
		expect(f.cleanupOf(chat)?.status).toBe("succeeded");

		f.setJob(f.cleanupOf(chat)?.id ?? "", {
			status: "failed",
			errorCode: "native_not_found",
			retryable: false,
			completedAt: new Date(),
		});
		await f.pass(3);
		expect(f.cleanupOf(chat)?.status).toBe("succeeded");
	});

	it.each([
		"another chat of the bank was learned",
		"another chat of the bank was taken",
		"another chat of the bank was sent",
	])("in a bank Hindsight lost stays an error: %s", async (held) => {
		const f = await setup();
		const other = await learned(f);
		if (!held.endsWith("learned")) {
			f.setSource(other.id, {
				state: "pending",
				acceptedGeneration: null,
				nativeAcknowledged: held.endsWith("taken"),
			});
			f.db.update(f.s.memoryBanks).set({ generation: null }).run();
		}
		const chat = await f.say("oar is red", "2026-12-02T10:00:00Z");
		await f.withdraw(chat);
		f.hindsight.missing.add(f.bank.id);
		await f.pass(1);
		expect(f.cleanupOf(chat)).toMatchObject({
			status: "failed",
			errorCode: "native_not_found",
		});
	});
});

it("frees a whole batch with one plan, and lets a request in between two banks", async () => {
	const f = await setup();
	const said = f.neighbour();
	const chats = [
		...(await oars(f, 25)),
		await said("canoe is blue", "2026-12-03T10:00:00Z"),
	];
	for (const chat of chats)
		f.failed(chat, "memory_bank_unpublished_facts", true);
	const plans = vi.spyOn(f.rules, "planBankRepair");
	let seenBetween = -1;
	setImmediate(() => {
		seenBetween = chats.filter(
			(chat) => f.job(chat.jobId)?.status === "queued",
		).length;
	});
	await f.coordinate();
	expect(plans).toHaveBeenCalledTimes(2);
	expect(chats.map((chat) => f.job(chat.jobId)?.status)).toEqual(
		Array(26).fill("queued"),
	);
	expect([1, 25]).toContain(seenBetween);
});
