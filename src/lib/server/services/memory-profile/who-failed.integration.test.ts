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

/** What Administration says of the person. */
async function page(f: Fixture) {
	const { readMemoryAccountHealth } = await import("./admin-health");
	f.lanes.touchLanes("memory:probe");
	return readMemoryAccountHealth(h.userId)?.account;
}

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

	it.each([
		"published in the outage, its facts there before it",
		"learned while the clock was a day ahead",
	])("a chat %s proves nothing", async (how) => {
		const f = await setup();
		const said = f.neighbour();
		const early = await said("canoe is blue", "2026-12-03T10:00:00Z");
		if (how.startsWith("learned")) {
			vi.setSystemTime(START + 24 * HOUR);
			await f.drain();
			vi.setSystemTime(START);
		} else f.landed(early, "memory_candidate_unaccepted");
		f.hindsight.endsRetains = { as: "failed" };
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.failed(chat, "native_unavailable", true);
		// Its own next try is not due for a quarter of an hour.
		f.setJob(chat.jobId, {
			retryState: JSON.stringify({ waits: 0, repair: { outages: 9 } }),
			completedAt: new Date(),
		});
		await f.pass(30);
		expect(accepted(f, early)).toEqual(["accepted"]);
		expect(f.tries(chat.jobId)).toMatchObject({ proven: 0 });
		expect(f.plan().hindsightSince).not.toBeNull();
	});
});

describe("a try with Hindsight at work", () => {
	/** Its chat was sent again once already and that ended as failed, before anybody wrote it down. */
	async function askedInVain(f: Fixture, as: "failed" | "cancelled") {
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.hindsight.operations.set(f.source(chat.id)?.nativeOperationId ?? "", as);
		f.setSource(chat.id, {
			nativeSubmitted: true,
			context: JSON.stringify({
				messages: [],
				...(as === "failed" && { nativeRetainResubmittedFrom: "older" }),
			}),
		});
		return chat;
	}
	const sentTimes = (f: Fixture, chat: Chat) =>
		f.hindsight.posted.filter(({ document }) => document === chat.id).length;

	it.each([
		"native_unavailable",
		"native_operation_timeout",
		"memory_worker_lost",
	])(
		"sends a chat whose old operation died in the outage: %s",
		async (code) => {
			const f = await setup();
			const said = f.neighbour();
			const chat = await askedInVain(f, "failed");
			f.failed(chat, code, true);
			f.setJob(chat.jobId, {
				retryState: JSON.stringify({ waits: 0, repair: { proven: 1 } }),
				completedAt: new Date(START - 25 * HOUR),
			});
			vi.setSystemTime(Date.now() + 60_000);
			await said("canoe is blue", "2026-12-02T10:00:00Z");
			await f.drain();
			await f.pass(3);
			expect(accepted(f, chat)).toEqual(["accepted"]);
			expect(sentTimes(f, chat)).toBe(1);
			everyRetainWasNew(f);
		},
	);

	it("does not count one that only heard how the old operation ended, nor one that met an outage first", async () => {
		const f = await setup();
		const said = f.neighbour();
		const chat = await askedInVain(f, "cancelled");
		f.failed(chat, "native_operation_timeout", true);
		await said("canoe is blue", "2026-12-02T10:00:00Z");
		await f.drain();
		await f.coordinate();
		await f.drain();
		expect(status(f, chat)).toBe("failed native_retain_cancelled");
		expect(sentTimes(f, chat)).toBe(0);
		expect(f.tries(chat.jobId)).toMatchObject({ proven: 1 });

		// The next one is a day later, and Hindsight is away just then.
		for (let day = 0; day < 2; day++) {
			vi.setSystemTime(Date.now() + 24 * HOUR);
			await said(`canoe${day} is blue`, "2026-12-03T10:00:00Z");
			await f.drain();
			f.hindsight.down = true;
			await f.coordinate();
			for (let n = 0; n < 5; n++) {
				vi.setSystemTime(Date.now() + 60_000);
				await f.drain();
			}
			f.hindsight.down = false;
			expect(status(f, chat)).toBe("failed native_unavailable");
		}
		expect(sentTimes(f, chat)).toBe(0);
		expect(f.tries(chat.jobId)).toMatchObject({ proven: 1, idle: 2 });
		expect(f.plan().goesOn).toEqual([chat.jobId]);
		await f.quiet(1);
		expect(accepted(f, chat)).toEqual(["accepted"]);
	});

	it.each([
		["sent it twice", { proven: 2 }, true, false],
		[
			"sent it once and could not seven times",
			{ proven: 1, idle: 7 },
			false,
			false,
		],
		[
			"could not seven times, and sent it since",
			{ proven: 1, idle: 7 },
			true,
			true,
		],
		["could not six times", { proven: 1, idle: 6 }, false, true],
		["could not, the second time", { proven: 2 }, false, true],
	])("%s: whether there is another", async (_name, repair, sent, another) => {
		const f = await setup();
		const said = f.neighbour();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.failed(chat, "native_unavailable", true);
		f.setSource(chat.id, { nativeSubmitted: sent });
		f.setJob(chat.jobId, {
			retryState: JSON.stringify({
				waits: 0,
				repair,
				reopened: {
					at: START - 26 * HOUR,
					operationId: f.source(chat.id)?.nativeOperationId,
					sent: false,
				},
			}),
			completedAt: new Date(START - 25 * HOUR),
		});
		await said("canoe is blue", "2026-12-02T10:00:00Z");
		await f.drain();
		expect(f.plan().goesOn).toEqual(another ? [chat.jobId] : []);
		await f.coordinate();
		expect(f.job(chat.jobId)?.status).toBe(another ? "queued" : "failed");
	});

	it("that meets an outage does not forget that the retain left facts behind", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.hindsight.endsRetains = { as: "failed", withFacts: true };
		await f.drain();
		vi.setSystemTime(Date.now() + 60_000);
		await f.drain();
		expect(status(f, chat)).toBe("failed native_retain_left_facts");
		f.hindsight.endsRetains = null;
		// Asked for once more, its run met an outage before it could say so again.
		f.setJob(chat.jobId, {
			errorCode: "native_unavailable",
			retryable: true,
			completedAt: new Date(START - 2 * HOUR),
		});
		await f.coordinate();
		expect(f.job(chat.jobId)?.status).toBe("queued");
		expect(f.source(chat.id)?.nativeSubmitted).toBe(true);
		const later = await f.say("tent is blue", "2026-12-20T10:00:00Z");
		await f.pass(30);
		expect(accepted(f, chat, later)).toEqual(["accepted", "accepted"]);
		expect(f.tries(later.jobId)).toMatchObject({ tried: 0 });
	});

	it.each(["failed", "cancelled"] as const)(
		"is not made while facts of its %s retain are there",
		async (as) => {
			const f = await setup();
			const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
			f.hindsight.endsRetains = { as, withFacts: true };
			await f.drain();
			vi.setSystemTime(Date.now() + 60_000);
			await f.drain();
			expect(status(f, chat)).toBe("failed native_retain_left_facts");
			f.hindsight.endsRetains = null;
			await f.pass(1);
			expect(f.hindsight.deleted).toEqual([chat.id]);
			await f.quiet(1);
			expect(accepted(f, chat)).toEqual(["accepted"]);
		},
	);

	it("given up, it is learned by Retry", async () => {
		const f = await setup();
		const said = f.neighbour();
		const chat = await askedInVain(f, "failed");
		f.failed(chat, "native_unavailable", true);
		f.setJob(chat.jobId, {
			retryState: JSON.stringify({ waits: 0, repair: { proven: 2 } }),
		});
		await said("canoe is blue", "2026-12-02T10:00:00Z");
		await f.quiet(3);
		expect(f.plan().goesOn).toEqual([]);
		expect(accepted(f, chat)).toEqual(["pending"]);
		const { retryFailedMemory } = await import("./admin-health-actions");
		await retryFailedMemory(h.userId);
		await f.pass(3);
		expect(accepted(f, chat)).toEqual(["accepted"]);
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

	it("Clear Memory that meets an outage waits, for all the page says, and has not failed", async () => {
		const f = await setup();
		await learned(f);
		f.hindsight.down = true;
		const { clearMemoryAndKnowledgeForUser } = await import(
			"../account-lifecycle"
		);
		await clearMemoryAndKnowledgeForUser(h.userId);
		for (let minute = 0; minute < 180; minute++) {
			f.lanes.touchLanes("memory:probe");
			await f.pass(1);
		}
		expect(await page(f)).toMatchObject({
			state: "stuck",
			reason: "deletion_waiting",
		});
	});

	/** Sent, ended without being learned, and queued to be sent again: its row reads "not sent". */
	async function toBeSentAgain(
		f: Fixture,
		endsRetains: Fixture["hindsight"]["endsRetains"],
		then: "outage" | "pause",
	) {
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.hindsight.endsRetains = endsRetains;
		for (let n = 0; n < 30 && f.job(chat.jobId)?.status !== "failed"; n++) {
			vi.setSystemTime(Date.now() + 60_000);
			await f.drain();
		}
		expect(f.hindsight.documents.has(chat.id)).toBe(true);
		f.hindsight.endsRetains = null;
		if (then === "outage") f.hindsight.down = true;
		for (let n = 0; n < 5; n++) {
			vi.setSystemTime(Date.now() + 60_000);
			await f.coordinate();
			if (then === "pause") f.lanes.pauseLane(h.userId, null);
			else await f.drain();
		}
		return chat;
	}

	it.each(
		(["failed", "cancelled"] as const).flatMap((as) =>
			[true, false].flatMap((withFacts) =>
				(["outage", "pause"] as const).map(
					(then) => [as, withFacts, then] as const,
				),
			),
		),
	)(
		"of a chat to be sent again takes its document out: retain %s, facts there %s, then %s",
		async (as, withFacts, then) => {
			const f = await setup();
			const chat = await toBeSentAgain(f, { as, withFacts }, then);
			if (!withFacts) expect(f.source(chat.id)?.nativeSubmitted).toBe(false);
			await f.withdraw(chat);
			await f.pass(5);
			f.hindsight.down = false;
			f.lanes.resumeLane(h.userId);
			const later = await f.say("tent is blue", "2026-12-20T10:00:00Z");
			await f.quiet(1);
			expect(f.hindsight.documents.has(chat.id)).toBe(false);
			expect(f.hindsight.facts.map(({ document }) => document)).toEqual([
				later.id,
			]);
			expect(f.cleanupOf(chat)?.status).toBe("succeeded");
			expect(accepted(f, later)).toEqual(["accepted"]);
		},
	);

	it("of a chat to be sent again never hides that Hindsight lost the bank", async () => {
		const f = await setup();
		const chat = await toBeSentAgain(f, { as: "failed" }, "pause");
		expect(f.source(chat.id)?.nativeSubmitted).toBe(false);
		await f.withdraw(chat);
		f.hindsight.missing.add(f.bank.id);
		await f.pass(1);
		expect(f.cleanupOf(chat)).toMatchObject({
			status: "failed",
			errorCode: "native_not_found",
		});
	});

	it("of a chat an earlier release called unsent, its facts there, holds up no other chat meanwhile", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "native_retain_cancelled");
		f.setSource(chat.id, { nativeSubmitted: false, nativeAcknowledged: false });
		const later = await f.say("kayak is wide", "2026-12-20T10:00:00Z");
		f.rev.revokeMemorySources(h.userId, [chat.id]);
		await f.drain();
		expect(accepted(f, later)).toEqual(["accepted"]);
		expect(f.shown().join()).not.toContain("green");
	});

	describe("with Memory off, of a chat another one was merged with", () => {
		async function merged(f: Fixture) {
			const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
			const other = await f.say("kayak is wide", "2026-12-02T10:00:00Z");
			await f.pass(3);
			expect(f.shown()).toEqual(["kayak is green / kayak is wide"]);
			f.db
				.insert(f.s.memoryOverviews)
				.values({
					bankId: f.bank.id,
					userId: h.userId,
					language: "en",
					text: "A green kayak",
					entriesHash: "synthetic",
					writtenFrom: 1,
					currentCount: 1,
				})
				.run();
			const { setMemoryEnabled } = await import("./migration-policy");
			await setMemoryEnabled(h.userId, false);
			await f.withdraw(chat);
			const wait = async (hours: number) => {
				for (let n = 0; n < hours * 60; n++) {
					f.lanes.touchLanes("memory:probe");
					await f.pass(1);
				}
			};
			return { chat, other, wait, setMemoryEnabled };
		}

		it("nothing of it is left to read, nobody is asked to look, and it is finished with Memory on", async () => {
			const f = await setup();
			const { chat, other, wait, setMemoryEnabled } = await merged(f);
			await wait(5);
			// In Hindsight: the document, its facts, and what they were merged into.
			expect(f.hindsight.documents.has(chat.id)).toBe(false);
			expect(f.hindsight.facts.map(({ text }) => text)).toEqual([
				"kayak is wide",
			]);
			const facts = f.hindsight.facts.map(({ id }) => id);
			expect(f.hindsight.observations.map((o) => o.facts)).toEqual([facts]);
			// In the app: the page and recall read nothing with Memory off, the
			// person's export no such entry, in either generation; nor the Overview.
			const bank = f.db.select().from(f.s.memoryBanks).get();
			for (const generation of [bank?.generation, bank?.previousGeneration])
				if (generation)
					expect(
						f.pub
							.readPublishedMemory(
								h.userId,
								f.bank.id,
								generation,
								undefined,
								"owner-export",
							)
							.filter(({ text }) => text.includes("green")),
					).toEqual([]);
			expect(() => f.shown()).toThrow("memory_fence_stale");
			expect(f.db.select().from(f.s.memoryOverviews).all()).toEqual([]);

			expect(status(f, { ...chat, jobId: f.cleanupOf(chat)?.id ?? "" })).toBe(
				"failed memory_dependency_paused",
			);
			expect(await page(f)).toMatchObject({
				state: "off",
				needsAttention: false,
				counts: { failed: 0 },
			});
			const { requests } = f.hindsight;
			await wait(2);
			expect(f.hindsight.requests).toBe(requests);

			await setMemoryEnabled(h.userId, true);
			await f.pass(3);
			expect(f.cleanupOf(chat)?.status).toBe("succeeded");
			expect(accepted(f, other)).toEqual(["accepted"]);
			expect(f.shown()).toEqual(["kayak is wide"]);
		}, 30_000);

		it("it is not done while Hindsight keeps what the two were merged into, and the page says so", async () => {
			const f = await setup();
			f.hindsight.keepsMerged = true;
			const { chat, wait } = await merged(f);
			await wait(3);
			// The chat's own document is gone: Hindsight is not done with the rest.
			expect(f.cleanupOf(chat)?.errorCode).toBe(
				"native_consolidation_incomplete",
			);
			expect(await page(f)).toMatchObject({
				state: "stuck",
				reason: "deletion_waiting",
				needsAttention: true,
			});
			f.hindsight.keepsMerged = false;
			await wait(2);
			expect(await page(f)).toMatchObject({ state: "off" });
		}, 30_000);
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
