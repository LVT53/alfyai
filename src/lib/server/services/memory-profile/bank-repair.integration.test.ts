import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryHealthAction } from "$lib/memory-health-types";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";

/**
 * Self-repair end to end: the real worker, coordinator, publication and claim
 * rules against a Hindsight that keeps documents, facts and merged
 * observations, forgets nothing it was told once, and rebuilds what is left
 * after a delete.
 */
let h: EngineHarness;
const START = Date.parse("2026-12-27T08:00:00Z");
beforeEach(async () => {
	h = await bootEngine("memory-bank-repair");
	vi.useFakeTimers({ toFake: ["Date"], now: START });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

interface Fact {
	id: string;
	bankId: string;
	document: string;
	text: string;
}
interface Observation {
	id: string;
	bankId: string;
	facts: string[];
}

async function setup() {
	const { db } = await import("$lib/server/db");
	const s = await import("$lib/server/db/schema");
	const rev = await import("./revisions");
	const pub = await import("./publication");
	const jobs = await import("./delivery-job");
	const repair = await import("./bank-repair");
	const rules = await import("./bank-repair-rules");
	const { internalsOf } = await import("../jobs/define");
	const steps = await import("./bank-repair-steps");
	const policy = await import("./delivery-policy");
	const lanes = await import("./worker-lanes");
	const contracts = await import("./contracts");
	const clientModule = await import("./hindsight-client");
	const config = await import("$lib/server/config-store");
	const runner = await import("./curation-runner");
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(config, "getConfig").mockReturnValue({
		...config.getConfig(),
		hindsightWorkerEnabled: true,
		hindsightConcurrency: 1,
	});
	const bank = rev.ensureMemoryBank(h.userId, { kind: "personal" });
	db.update(s.memoryAccounts).set({ authority: "hindsight" }).run();

	const hindsight = {
		facts: [] as Fact[],
		observations: [] as Observation[],
		operations: new Map([["rebuild", "completed"]]),
		/** Every retain that reached Hindsight, in order. */
		posted: [] as Array<{ operationId: string; document: string }>,
		deleted: [] as string[],
		/** How many more looks find the bank busy. */
		busyLooks: 0,
		/** How many looks a delete keeps the bank busy for. */
		busyAfterDelete: 1,
		down: false,
		/** true: a chat's words leave no fact. */
		silent: new Set<string>(),
		/** Runs before a delete goes out, right before (`-`) or after (`+`) it lands, or on a listing after one. */
		on: {} as Partial<
			Record<"dispatch" | "-delete" | "+delete" | "list", () => unknown>
		>,
		requests: 0,
	};
	let made = 0;
	/** The facts said about one topic (the text's first word) share an observation. */
	const observe = (bankId: string) => {
		const topics = new Map<string, string[]>();
		for (const fact of hindsight.facts)
			if (fact.bankId === bankId) {
				const topic = fact.text.split(" ")[0];
				topics.set(topic, [...(topics.get(topic) ?? []), fact.id]);
			}
		const before = hindsight.observations.filter((o) => o.bankId === bankId);
		hindsight.observations = [
			...hindsight.observations.filter((o) => o.bankId !== bankId),
			...[...topics.values()].map((facts) => {
				// It grows under its id; one that lost a fact was dropped and rebuilt.
				const known = before.find((o) =>
					o.facts.every((id) => facts.includes(id)),
				);
				return { id: known?.id ?? `observation-${++made}`, bankId, facts };
			}),
		];
	};
	const learn = (bankId: string, document: string, text: string) => {
		hindsight.facts = hindsight.facts.filter((f) => f.document !== document);
		if (!hindsight.silent.has(document))
			hindsight.facts.push({ id: `fact-${++made}`, bankId, document, text });
		observe(bankId);
	};
	const respond = async (
		bankId: string,
		path: string,
		init?: RequestInit,
	): Promise<unknown> => {
		if (path.endsWith("/config"))
			return {
				config: contracts.nativeBankConfig(
					bankId === bank.id ? "personal" : "project",
				),
			};
		if (path.includes("/documents/") && init?.method === "DELETE") {
			const document = decodeURIComponent(path.split("/documents/")[1]);
			await hindsight.on["-delete"]?.();
			hindsight.deleted.push(document);
			hindsight.facts = hindsight.facts.filter((f) => f.document !== document);
			observe(bankId);
			hindsight.busyLooks = hindsight.busyAfterDelete;
			await hindsight.on["+delete"]?.();
			return {};
		}
		if (path.endsWith("/memories") && init?.method === "POST") {
			const body = JSON.parse(String(init.body));
			const [item] = body.items;
			hindsight.posted.push({
				operationId: body.operation_id,
				document: item.document_id,
			});
			// Hindsight answers an id it knows with that old operation.
			if (!hindsight.operations.has(body.operation_id)) {
				hindsight.operations.set(body.operation_id, "completed");
				learn(bankId, item.document_id, item.content);
			}
			return { operation_id: body.operation_id };
		}
		if (path.endsWith("/consolidate")) {
			const id = `consolidation-${++made}`;
			hindsight.operations.set(id, "completed");
			return { operation_id: id };
		}
		if (path.includes("/operations?")) {
			if (!path.includes("status=pending") || hindsight.busyLooks <= 0)
				return { operations: [] };
			hindsight.busyLooks -= 1;
			return { operations: [{ id: "rebuild", status: "pending" }] };
		}
		if (path.includes("/operations/")) {
			const id = decodeURIComponent(path.split("/operations/")[1]);
			return { status: hindsight.operations.get(id) ?? "not_found" };
		}
		if (path.includes("/memories/list")) {
			if (hindsight.deleted.length) await hindsight.on.list?.();
			const facts = hindsight.facts.filter((f) => f.bankId === bankId);
			const items = [
				...facts.map(({ id, text, document }) => ({
					id,
					text,
					fact_type: "world",
					document_id: document,
					consolidated_at: "2026-12-27T00:00:00Z",
				})),
				...hindsight.observations
					.filter((o) => o.bankId === bankId)
					.map((o) => ({
						id: o.id,
						text: facts
							.filter((f) => o.facts.includes(f.id))
							.map((f) => f.text)
							.join(" / "),
						fact_type: "observation",
						source_memory_ids: o.facts,
					})),
			];
			return { total: items.length, offset: 0, items };
		}
		return {};
	};
	vi.spyOn(clientModule, "configuredNativeBinding").mockReturnValue({
		baseUrl: "http://synthetic",
		credentialHash: "synthetic-hash",
	});
	vi.spyOn(clientModule, "nativeMemoryClient").mockImplementation((bankId) => {
		const client = new clientModule.HindsightClient({
			baseUrl: "http://synthetic",
			apiKey: "synthetic",
			bankId,
			fetcher: async (url: RequestInfo | URL, init?: RequestInit) => {
				hindsight.requests += 1;
				if (hindsight.down) throw new TypeError("fetch failed");
				return new Response(
					JSON.stringify(await respond(bankId, String(url), init)),
				);
			},
		});
		const remove = client.deleteDocument.bind(client);
		client.deleteDocument = async (id, beforeDispatch) => {
			await hindsight.on.dispatch?.();
			return remove(id, beforeDispatch);
		};
		return client;
	});
	/** Chats whose own check fails after their facts landed: the code, and how often. */
	const refuses = new Map<string, { code: string; times: number }>();
	const check = runner.askAboutEdits;
	vi.spyOn(runner, "askAboutEdits").mockImplementation(async (...args) => {
		const refusal = args[1].flatMap((id) => refuses.get(id) ?? [])[0];
		if (refusal && refusal.times > 0) {
			refusal.times -= 1;
			throw new contracts.NativeMemoryError(refusal.code, false);
		}
		return check(...args);
	});

	/** A chat of the bank with its delivery queued. */
	async function say(
		text: string,
		at: string,
		options: { bankId?: string; priority?: number; context?: object } = {},
	) {
		const source = rev.recordMemorySource({
			userId: h.userId,
			bankId: options.bankId ?? bank.id,
			epoch: 0,
			eventId: `event-${text}`,
			lineageId: `message-${text}`,
			text,
			context: JSON.stringify({ messages: [], ...options.context }),
			assertedAt: new Date(at),
		});
		const { row } = await jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: source.bankId,
			epoch: 0,
			kind: "source",
			sourceId: source.id,
			requestId: `source:${source.id}`,
			priority: options.priority,
		});
		return { id: source.id, jobId: row.id, text };
	}
	type Chat = Awaited<ReturnType<typeof say>>;
	const job = (id: string) =>
		db
			.select()
			.from(s.memoryDeliveryJobs)
			.where(eq(s.memoryDeliveryJobs.id, id))
			.get();
	const source = (id: string) =>
		db
			.select()
			.from(s.memorySourceRevisions)
			.where(eq(s.memorySourceRevisions.id, id))
			.get();
	const setJob = (
		id: string,
		values: Partial<typeof s.memoryDeliveryJobs.$inferInsert>,
	) =>
		db
			.update(s.memoryDeliveryJobs)
			.set(values)
			.where(eq(s.memoryDeliveryJobs.id, id))
			.run();
	const setSource = (
		id: string,
		values: Partial<typeof s.memorySourceRevisions.$inferInsert>,
	) =>
		db
			.update(s.memorySourceRevisions)
			.set(values)
			.where(eq(s.memorySourceRevisions.id, id))
			.run();
	/**
	 * Failed for good, nothing about repair on it. A chat refused for its
	 * content is marked as this release marks it; with `judged` false, as the
	 * release before it left it.
	 */
	const failed = (
		chat: Chat,
		code: string,
		retryable = false,
		judged = code === "memory_dependency_check_rejected",
	) =>
		setJob(chat.jobId, {
			retryState: judged
				? JSON.stringify({ waits: 1, repair: { judged: 1 } })
				: null,
			status: "failed",
			errorCode: code,
			retryable,
			attemptCount: 3,
			startedAt: new Date(Date.now() - 600_000),
			completedAt: new Date(Date.now() - 600_000),
		});
	/** Sent, its facts in Hindsight, and its delivery failed. */
	const landed = (
		chat: Chat,
		code: string,
		retryable = false,
		judged?: boolean,
	) => {
		const row = source(chat.id);
		if (!row?.nativeOperationId) throw new Error("no operation id");
		hindsight.operations.set(row.nativeOperationId, "completed");
		learn(row.bankId, chat.id, chat.text);
		setSource(chat.id, { nativeSubmitted: true, nativeAcknowledged: true });
		failed(chat, code, retryable, judged);
	};
	const drain = () => h.engine.drain(jobs.memoryDeliveryJob);
	/** The coordinator's part of the worker's tick, until it is done. */
	const coordinate = () =>
		steps.coordinateBankRepairs({
			kind: jobs.memoryDeliveryJob,
			enqueue: jobs.enqueueMemoryMutation,
		});
	/** The worker's whole tick, as the engine calls it. */
	const tick = () =>
		internalsOf(jobs.memoryDeliveryJob).definition.onTick?.({
			workerId: "memory:probe",
		});
	/** The worker's next `minutes` minutes, its tick once in each. */
	const pass = async (minutes = 1) => {
		for (let minute = 0; minute < minutes; minute++) {
			vi.setSystemTime(Date.now() + 60_000);
			await coordinate();
			await drain();
		}
	};
	const repairs = () =>
		db
			.select()
			.from(s.memoryDeliveryJobs)
			.where(eq(s.memoryDeliveryJobs.kind, "bank_repair"))
			.all();
	const tries = (id: string) =>
		policy.parseDeliveryRetryState(JSON.parse(job(id)?.retryState ?? "null"))
			.repair;
	const shown = (bankId = bank.id) =>
		pub
			.readPublishedMemory(h.userId, bankId)
			.map((row) => row.text)
			.sort();
	/** The chats retained, in order, by what was said. */
	const sentInOrder = () =>
		hindsight.posted.map(({ document }) => source(document)?.text);
	const plan = (bankId = bank.id) =>
		db.transaction((tx) => rules.planBankRepair(tx, h.userId, bankId));
	/** The worker died: its job is taken back while the dead attempt runs on. */
	const takeBack = () =>
		h.engine.recover(jobs.memoryDeliveryJob, {
			staleBefore: new Date(Date.now() + 60_000),
		});
	/** Everything a person could lose or gain, and every write to Hindsight. */
	const written = () =>
		JSON.stringify([
			db.select().from(s.memoryDeliveryJobs).all(),
			db.select().from(s.memorySourceRevisions).all(),
			db.select().from(s.memoryBanks).all(),
			hindsight.posted,
			hindsight.deleted,
		]);
	return {
		db,
		s,
		rev,
		jobs,
		repair,
		rules,
		policy,
		lanes,
		bank,
		hindsight,
		refuses,
		say,
		job,
		source,
		setJob,
		setSource,
		failed,
		landed,
		drain,
		coordinate,
		tick,
		pass,
		repairs,
		tries,
		shown,
		sentInOrder,
		plan,
		takeBack,
		written,
	};
}
type Fixture = Awaited<ReturnType<typeof setup>>;
type Chat = Awaited<ReturnType<Fixture["say"]>>;

const accepted = (f: Fixture, ...chats: Chat[]) =>
	chats.map((chat) => f.source(chat.id)?.state);
const status = (f: Fixture, chat: Chat) => {
	const row = f.job(chat.jobId);
	return `${row?.status} ${row?.errorCode ?? "-"}`;
};
/** No operation id reached Hindsight for two different deliveries. */
const everyRetainWasNew = (f: Fixture) => {
	const ids = f.hindsight.posted.map(({ operationId }) => operationId);
	expect(new Set(ids).size).toBe(ids.length);
};

describe("self-repair of a blocked bank", () => {
	it("publishes account 2's blocking chat on its retry, then the chats it held, oldest first, with nothing set aside", async () => {
		const f = await setup();
		const behind: Chat[] = [];
		for (let n = 1; n <= 5; n++)
			behind.push(await f.say(`oar${n} is red`, `2026-12-0${n}T10:00:00Z`));
		const blocking = await f.say("kayak is green", "2026-12-03T12:00:00Z");
		f.landed(blocking, "memory_preparation_failed");
		for (const chat of behind)
			f.failed(chat, "memory_bank_unpublished_facts", true);

		await f.pass(3);

		expect(accepted(f, blocking, ...behind)).toEqual(Array(6).fill("accepted"));
		expect(f.sentInOrder()).toEqual(behind.map(({ text }) => text));
		expect(f.hindsight.deleted).toEqual([]);
		expect(f.repairs()).toEqual([]);
		expect(f.plan().step).toEqual({ do: "nothing" });
	});

	it("learns a live chat that blocked and the older imported chats that failed behind it", async () => {
		const f = await setup();
		const live = await f.say("kayak is green", "2026-12-20T10:00:00Z");
		const imported = [
			await f.say("oar is red", "2024-01-01T10:00:00Z", { priority: 10 }),
			await f.say("tent is blue", "2024-01-02T10:00:00Z", { priority: 10 }),
		];
		f.refuses.set(live.id, {
			code: "memory_candidate_curation_drift",
			times: 1,
		});
		await f.drain();
		expect(status(f, live)).toBe("failed memory_candidate_curation_drift");
		// The next one keeps its place behind the older one that waits.
		expect(imported.map((chat) => status(f, chat))).toEqual([
			"failed memory_bank_unpublished_facts",
			"queued -",
		]);

		await f.pass(3);

		expect(accepted(f, live, ...imported)).toEqual(Array(3).fill("accepted"));
		expect(f.hindsight.deleted).toEqual([]);
	});

	it.each([
		"memory_candidate_curation_drift",
		"memory_unchanged_source_unverified",
		"memory_preparation_failed",
		"memory_edit_readback_mismatch",
	])(
		"sets a chat aside that fails twice with %s, learns the rest oldest first, and learns it too once retried",
		async (code) => {
			const f = await setup();
			const blocking = await f.say("kayak is green", "2026-12-01T10:00:00Z");
			const behind = [
				await f.say("oar is red", "2026-12-02T10:00:00Z"),
				await f.say("tent is blue", "2026-12-03T10:00:00Z"),
			];
			f.refuses.set(blocking.id, { code, times: 2 });
			await f.drain();
			const firstOperation = f.source(blocking.id)?.nativeOperationId;
			await f.pass(6);

			expect(f.hindsight.deleted).toEqual([blocking.id]);
			expect(f.repairs()).toMatchObject([
				{ status: "succeeded", cleanupSettled: true, sourceId: null },
			]);
			expect(status(f, blocking)).toBe(`failed ${code}`);
			expect(f.source(blocking.id)).toMatchObject({
				state: "pending",
				text: "kayak is green",
				nativeSubmitted: false,
				nativeAcknowledged: false,
				acknowledgedFactsJson: "[]",
			});
			expect(JSON.parse(f.source(blocking.id)?.context ?? "")).toMatchObject({
				nativeRetainResentFrom: firstOperation,
			});
			expect(accepted(f, ...behind)).toEqual(["accepted", "accepted"]);
			expect(f.sentInOrder()).toEqual([
				"kayak is green",
				"oar is red",
				"tent is blue",
			]);
			// It stays set aside: nothing takes it up again by itself.
			const settled = f.written();
			await f.pass(5);
			expect(f.written()).toBe(settled);

			// Administration's Retry: extracted again, under a new operation.
			const retry = { userId: h.userId, jobId: blocking.jobId };
			expect(await f.repair.reopenChatDelivery(retry)).toMatchObject({
				applies: true,
			});
			expect(f.tries(blocking.jobId)).toEqual(f.policy.NO_REPAIR_TRIES);
			expect(await f.repair.reopenChatDelivery(retry)).toEqual({
				applies: false,
				why: "job_queued",
			});
			await f.pass(1);
			expect(accepted(f, blocking)).toEqual(["accepted"]);
			expect(f.shown()).toEqual([
				"kayak is green",
				"oar is red",
				"tent is blue",
			]);
			everyRetainWasNew(f);
		},
	);

	it("frees one blocking chat at a time, oldest first, and learns both", async () => {
		const f = await setup();
		const first = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		const second = await f.say("oar is red", "2026-12-02T10:00:00Z");
		const behind = await f.say("tent is blue", "2026-12-03T10:00:00Z");
		f.landed(first, "memory_preparation_failed");
		f.landed(second, "memory_preparation_failed");
		f.failed(behind, "memory_bank_unpublished_facts", true);

		expect(f.plan().step).toEqual({
			do: "reopen",
			why: "try",
			jobIds: [first.jobId],
		});
		await f.pass(10);

		expect(accepted(f, first, second, behind)).toEqual(
			Array(3).fill("accepted"),
		);
		// Each refuses the other's facts, so the older one had to make room.
		expect(f.hindsight.deleted).toEqual([first.id]);
		everyRetainWasNew(f);
	});

	it("never deletes for an outage, however long, and learns the chat when Hindsight is back", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		const unsent = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.landed(chat, "native_unavailable", true);
		f.failed(unsent, "memory_bank_unpublished_facts", true);
		f.hindsight.down = true;
		const requests = f.hindsight.requests;
		await f.pass(300);
		expect(status(f, chat)).toMatch(/native_unavailable$/);
		expect(f.tries(chat.jobId).outages).toBeGreaterThan(6);
		expect(f.tries(chat.jobId).tried).toBe(0);
		// Three tries at most each quarter of an hour, not on every tick.
		expect(f.hindsight.requests - requests).toBeLessThan(120);
		expect(f.repairs()).toEqual([]);

		f.hindsight.down = false;
		await f.pass(18);
		expect(accepted(f, chat, unsent)).toEqual(["accepted", "accepted"]);
		expect(f.hindsight.deleted).toEqual([]);
	});

	it("takes up a chat an outage kept from being sent at all", async () => {
		const f = await setup();
		f.hindsight.down = true;
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		await f.pass(20);
		expect(f.source(chat.id)?.nativeSubmitted).toBe(false);
		f.hindsight.down = false;
		await f.pass(18);
		expect(accepted(f, chat)).toEqual(["accepted"]);
	});

	it("spends the tries of two chats on an outage, not of the whole queue, and learns them all in order after it", async () => {
		const f = await setup();
		const chats: Chat[] = [];
		for (let n = 1; n <= 12; n++)
			chats.push(
				await f.say(
					`oar${n} is red`,
					`2026-12-${String(n).padStart(2, "0")}T10:00:00Z`,
				),
			);
		f.hindsight.down = true;
		// The first minutes as the worker sees them, a drain every five seconds.
		for (let step = 0; step < 60; step++) {
			await f.drain();
			if (step % 6 === 0) await f.coordinate();
			vi.setSystemTime(Date.now() + 5_000);
		}
		expect(chats.map((chat) => f.job(chat.jobId)?.attemptCount)).toEqual([
			expect.any(Number),
			expect.any(Number),
			...Array(10).fill(0),
		]);
		f.hindsight.down = false;
		await f.pass(20);
		expect(accepted(f, ...chats)).toEqual(Array(12).fill("accepted"));
		expect(f.sentInOrder()).toEqual(chats.map(({ text }) => text));
	});

	it("counts a refused request as a failure like any other, not as an outage", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "native_unavailable", false);
		expect(f.plan().step).toMatchObject({ do: "reopen", why: "try" });
	});

	it("takes up a wait that ran out three times, then tries it once, then sets it aside", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "native_operation_timeout", true);
		const steps: string[] = [];
		for (let round = 0; round < 6; round++) {
			vi.setSystemTime(Date.now() + 20 * 60_000);
			const { step } = f.plan();
			steps.push(step.do === "reopen" ? step.why : step.do);
			await f.coordinate();
			// Hindsight never ends its work: the wait runs out again.
			if (step.do === "reopen")
				f.setJob(chat.jobId, {
					status: "failed",
					errorCode: "native_operation_timeout",
					retryable: true,
					completedAt: new Date(),
				});
		}
		expect(steps).toEqual([
			"timeout",
			"timeout",
			"timeout",
			"try",
			"set_aside",
			"wait",
		]);
	});

	it("ends a chat that takes its worker down every time: set aside, not retried for ever", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "memory_worker_lost", true);
		let crashes = 0;
		for (let round = 0; round < 40 && !f.repairs().length; round++) {
			vi.setSystemTime(Date.now() + 60_000);
			await f.coordinate();
			if (f.job(chat.jobId)?.status !== "queued") continue;
			crashes += 1;
			const attemptId = randomUUID();
			const attemptNumber = (f.job(chat.jobId)?.attemptCount ?? 0) + 1;
			f.setJob(chat.jobId, {
				status: "running",
				currentAttemptId: attemptId,
				attemptCount: attemptNumber,
			});
			f.db
				.insert(f.s.memoryDeliveryAttempts)
				.values({
					id: attemptId,
					jobId: chat.jobId,
					attemptNumber,
					status: "running",
					workerId: "memory:gone:1:dead",
					claimedAt: new Date(),
					heartbeatAt: new Date(),
					startedAt: new Date(),
				})
				.run();
			await f.takeBack();
		}
		// Five forgiven once in its life, then the whole limit, once.
		expect(crashes).toBe(8);
		expect(f.repairs()).toHaveLength(1);
		await f.pass(4);
		expect(f.hindsight.deleted).toEqual([chat.id]);
		expect(status(f, chat)).toBe("failed memory_worker_lost");
	});

	it("keeps the one try through waits, failures and a restart", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "memory_preparation_failed");
		f.refuses.set(chat.id, {
			code: "memory_preparation_failed",
			times: Number.POSITIVE_INFINITY,
		});
		f.hindsight.busyAfterDelete = 0;
		vi.setSystemTime(Date.now() + 60_000);
		await f.coordinate();
		expect(f.tries(chat.jobId).tried).toBe(1);
		await f.drain();
		expect(status(f, chat)).toBe("failed memory_preparation_failed");
		expect(f.tries(chat.jobId).tried).toBe(1);

		await h.bootSecondProcess();
		const rules = await import("./bank-repair-rules");
		const { db } = await import("$lib/server/db");
		expect(
			db.transaction((tx) => rules.planBankRepair(tx, h.userId, f.bank.id))
				.step,
		).toEqual({ do: "set_aside", sourceId: chat.id });
	});

	it("goes on past a sent chat that left no facts", async () => {
		const f = await setup();
		const leftover = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		const behind = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.hindsight.silent.add(leftover.id);
		f.landed(leftover, "memory_preparation_failed");
		f.failed(behind, "memory_bank_unpublished_facts", true);
		await f.pass(3);
		expect(accepted(f, leftover, behind)).toEqual(["accepted", "accepted"]);
		expect(f.hindsight.deleted).toEqual([]);
	});

	it("stops after three set-asides in a day, says so, and goes on the next day", async () => {
		const f = await setup();
		const chats: Chat[] = [];
		for (let n = 1; n <= 5; n++) {
			const chat = await f.say(`oar${n} is red`, `2026-12-0${n}T10:00:00Z`);
			f.refuses.set(chat.id, {
				code: "memory_candidate_curation_drift",
				times: Number.POSITIVE_INFINITY,
			});
			chats.push(chat);
		}
		await f.pass(60);
		expect(f.hindsight.deleted).toEqual(chats.slice(0, 3).map(({ id }) => id));
		expect(f.rules.readBankBlockers(h.userId)).toEqual([
			{
				bankId: f.bank.id,
				why: "set_aside_limit",
				jobId: chats[3].jobId,
				jobKind: "source",
				code: "memory_candidate_curation_drift",
				retryable: false,
			},
		]);
		const settled = f.written();
		await f.pass(30);
		expect(f.written()).toBe(settled);

		vi.setSystemTime(Date.now() + 86_400_000);
		await f.pass(20);
		expect(f.hindsight.deleted).toEqual(chats.map(({ id }) => id));
		expect(f.rules.readBankBlockers(h.userId)).toEqual([]);
	});

	it("sets a chat refused for its content aside at once, and never hides the memory it was merged into", async () => {
		const f = await setup();
		const known = await f.say("kayak is purple", "2026-12-01T10:00:00Z");
		await f.drain();
		expect(f.shown()).toEqual(["kayak is purple"]);
		const refused = await f.say("kayak is green", "2026-12-02T10:00:00Z");
		f.refuses.set(refused.id, {
			code: "memory_dependency_check_rejected",
			times: 9,
		});
		await f.drain();
		const next = await f.say("oar is red", "2026-12-03T10:00:00Z");
		await f.drain();
		// Hindsight merged the refused words into the known memory: publication
		// leaves that observation out, and shows the known memory as it was.
		expect(accepted(f, next)).toEqual(["accepted"]);
		expect(f.shown()).toEqual(["kayak is purple", "oar is red"]);

		await f.pass(3);
		expect(f.hindsight.deleted).toEqual([refused.id]);
		expect(f.tries(refused.jobId).tried).toBe(0);
		await f.say("tent is blue", "2026-12-04T10:00:00Z");
		await f.pass(1);
		expect(f.shown()).toEqual([
			"kayak is purple",
			"oar is red",
			"tent is blue",
		]);
		expect(accepted(f, known)).toEqual(["accepted"]);
	});

	it("brings back a memory the person edited, once the refused chat Hindsight merged into it is set aside", async () => {
		const f = await setup();
		const pub = await import("./publication");
		const note = await f.say("kayak is purple", "2026-12-01T10:00:00Z");
		await f.drain();
		const [row] = pub.readPublishedMemory(h.userId, f.bank.id);
		const [fact] = f.hindsight.facts;
		const evidence = [{ id: fact.id, text: fact.text }];
		// The note is what an accepted Edit left, as `curation-runner` records it.
		const edit = randomUUID();
		f.setSource(note.id, { eventId: `manual:${edit}`, lineageId: edit });
		f.db
			.insert(f.s.memoryActions)
			.values({
				id: edit,
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				kind: "edit",
				requestId: randomUUID(),
				rowId: "before",
				resultRowId: row.id,
				text: note.text,
				exclusionAcknowledged: true,
				createdAt: new Date("2026-12-01T10:00:00Z"),
				intentJson: JSON.stringify({
					request: {
						kind: "edit",
						ref: {
							scope: { kind: "personal" },
							generation: "before",
							rowId: "before",
						},
						text: note.text,
						requestId: edit,
					},
					before: "kayak is blue",
					sourceIds: [],
					facts: [],
					plan: { forget: [], replace: [note.text], preserve: [] },
					proposal: [],
					nativeFacts: evidence,
					addedSourceId: note.id,
					outcome: "accepted",
					resultGeneration: f.db.select().from(f.s.memoryBanks).get()
						?.generation,
					resultSupport: pub.memorySupportFingerprint(evidence),
					resultPresentation: pub.memoryPresentationFingerprint(
						note.text,
						note.text,
					),
				}),
			})
			.run();
		const refused = await f.say("kayak is green", "2026-12-02T10:00:00Z");
		f.refuses.set(refused.id, {
			code: "memory_dependency_check_rejected",
			times: 9,
		});
		await f.drain();
		expect(status(f, refused)).toBe("failed memory_dependency_check_rejected");

		await f.pass(3);
		expect(f.hindsight.deleted).toEqual([refused.id]);
		const next = await f.say("oar is red", "2026-12-03T10:00:00Z");
		await f.pass(1);
		expect(accepted(f, note, next)).toEqual(["accepted", "accepted"]);
		expect(f.shown()).toEqual(["kayak is purple", "oar is red"]);
		// The edit still stands behind it: the same words, on its own evidence.
		expect(f.hindsight.facts).toContainEqual(fact);
	});

	it("rebuilds what other accepted chats shared with it, and nothing a person withdrew", async () => {
		const f = await setup();
		await f.say("kayak is long", "2026-12-01T10:00:00Z");
		const gone = await f.say("kayak is rented", "2026-12-01T11:00:00Z");
		await f.drain();
		const blocking = await f.say("kayak is green", "2026-12-02T10:00:00Z");
		f.refuses.set(blocking.id, { code: "memory_preparation_failed", times: 9 });
		await f.drain();
		f.rev.revokeMemorySources(h.userId, [gone.id]);
		await f.jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "source_cleanup",
			sourceId: gone.id,
			requestId: `source-cleanup:${gone.id}`,
		});
		await f.pass(8);
		await f.say("oar is red", "2026-12-03T10:00:00Z");
		await f.pass(2);
		expect(f.shown()).toEqual(["kayak is long", "oar is red"]);
		expect(new Set(f.hindsight.deleted)).toEqual(
			new Set([gone.id, blocking.id]),
		);
	});
});

describe("a set-aside that is interrupted", () => {
	/** A chat that had its try, right before the coordinator sets it aside. */
	async function aboutToSetAside() {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.refuses.set(chat.id, { code: "memory_preparation_failed", times: 2 });
		await f.drain();
		await f.pass(1);
		expect(f.plan().step).toEqual({ do: "set_aside", sourceId: chat.id });
		return { f, chat };
	}
	/** Set aside, and learned in full once retried, under ids never used twice. */
	async function endsSetAsideAndLearnable(f: Fixture, chat: Chat) {
		await f.pass(20);
		expect(f.source(chat.id)).toMatchObject({
			state: "pending",
			nativeSubmitted: false,
		});
		expect(f.hindsight.facts).toEqual([]);
		await f.repair.reopenChatDelivery({ userId: h.userId, jobId: chat.jobId });
		await f.pass(1);
		expect(f.shown()).toEqual(["kayak is green"]);
		everyRetainWasNew(f);
	}

	it.each(["-delete", "+delete", "list"] as const)(
		"resumes after a crash at %s",
		async (at) => {
			const { f, chat } = await aboutToSetAside();
			let crashes = 0;
			f.hindsight.on[at] = async () => {
				if (crashes++) return;
				await f.takeBack();
			};
			await endsSetAsideAndLearnable(f, chat);
			expect(crashes).toBeGreaterThan(0);
			expect(f.repairs()).toMatchObject([{ status: "succeeded" }]);
		},
	);

	it("never takes a chat whose document is gone for one with nothing to learn", async () => {
		const { f, chat } = await aboutToSetAside();
		// Hindsight goes away right after the delete, for longer than all tries.
		f.hindsight.on["+delete"] = () => {
			f.hindsight.down = true;
		};
		await f.pass(3);
		expect(f.repairs()).toMatchObject([
			{ status: "failed", errorCode: "native_unavailable" },
		]);
		expect(f.hindsight.facts).toEqual([]);
		// The person's own Retry gets there before the repair does.
		f.hindsight.down = false;
		f.hindsight.on = {};
		f.setJob(chat.jobId, { status: "queued", runAfter: null });
		await f.drain();
		expect(f.shown()).toEqual(["kayak is green"]);
		everyRetainWasNew(f);
	});

	it("waits out an outage with a growing delay and finishes under the same job", async () => {
		const { f, chat } = await aboutToSetAside();
		f.hindsight.down = true;
		const requests = f.hindsight.requests;
		await f.pass(120);
		expect(f.hindsight.requests - requests).toBeLessThan(60);
		f.hindsight.down = false;
		await endsSetAsideAndLearnable(f, chat);
		expect(f.repairs()).toHaveLength(1);
	});

	it("deletes again when Hindsight still lists the facts", async () => {
		const { f, chat } = await aboutToSetAside();
		const kept = [...f.hindsight.facts];
		let once = false;
		f.hindsight.on["+delete"] = () => {
			if (!once) f.hindsight.facts = kept;
			once = true;
		};
		await endsSetAsideAndLearnable(f, chat);
		expect(f.hindsight.deleted).toEqual([chat.id, chat.id]);
	});

	it("hands itself back while Hindsight consolidates, lets a Remove of the bank through, and holds its chats", async () => {
		const { f, chat } = await aboutToSetAside();
		f.hindsight.busyLooks = 9;
		await f.pass(1);
		const [job] = f.repairs();
		expect(job).toMatchObject({
			status: "queued",
			errorCode: "native_bank_repair_waiting",
		});
		const newer = await f.say("oar is red", "2026-12-05T10:00:00Z");
		f.db
			.insert(f.s.memoryActions)
			.values({
				id: "remove",
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				requestId: "remove",
				kind: "remove",
			})
			.run();
		const { row: remove } = await f.jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "action",
			actionId: "remove",
			requestId: "action:remove",
		});
		const claim = () =>
			h.ledger.claimNext(f.jobs.memoryDeliveryJob, { workerId: "probe" })?.row
				.id ?? null;
		expect(claim()).toBe(remove.id);
		// Half done, it goes first: the repair waits for it before its next step.
		f.setJob(remove.id, {
			status: "queued",
			errorCode: "native_consolidation_waiting",
			startedAt: new Date(),
			runAfter: new Date(Date.now() + 3 * 60_000),
			currentAttemptId: null,
		});
		f.hindsight.busyLooks = 0;
		await f.pass(1);
		expect(f.repairs()).toMatchObject([
			{ status: "queued", errorCode: "native_bank_repair_waiting" },
		]);
		expect(f.hindsight.deleted).toEqual([]);
		expect(status(f, newer)).toBe("queued -");
		f.setJob(remove.id, { status: "succeeded" });
		await f.pass(2);
		expect(f.repairs()).toMatchObject([{ status: "succeeded" }]);
		expect(accepted(f, newer)).toEqual(["accepted"]);
		expect(f.source(chat.id)?.nativeSubmitted).toBe(false);
	});

	it("gives way when the person retries another chat that holds the bank", async () => {
		const { f, chat } = await aboutToSetAside();
		f.hindsight.busyLooks = 9;
		const other = await f.say("oar is red", "2026-12-02T10:00:00Z");
		await f.pass(1);
		f.landed(other, "memory_preparation_failed");
		f.setJob(other.jobId, { status: "queued" });
		f.hindsight.busyLooks = 0;
		await f.pass(1);
		expect(f.repairs()).toMatchObject([
			{ status: "succeeded", cleanupSettled: false },
		]);
		await f.pass(10);
		expect(accepted(f, other)).toEqual(["accepted"]);
		expect(f.hindsight.deleted).toEqual([chat.id]);
	});

	it.each(["-delete", "+delete"] as const)(
		"leaves a chat the person deletes (%s) to its own cleanup and never sends it again",
		async (at) => {
			const { f, chat } = await aboutToSetAside();
			const sent = f.hindsight.posted.length;
			f.hindsight.on[at] = async () => {
				f.hindsight.on = {};
				f.rev.revokeMemorySources(h.userId, [chat.id]);
				await f.jobs.enqueueMemoryDelivery({
					userId: h.userId,
					bankId: f.bank.id,
					epoch: 0,
					kind: "source_cleanup",
					sourceId: chat.id,
					requestId: `source-cleanup:${chat.id}`,
				});
			};
			await f.pass(10);
			expect(f.source(chat.id)?.state).toBe("revoked");
			expect(f.hindsight.facts).toEqual([]);
			expect(f.hindsight.posted).toHaveLength(sent);
			expect(f.repairs()).toMatchObject([
				{ status: "succeeded", cleanupSettled: false },
			]);
			expect(
				await f.repair.reopenChatDelivery({
					userId: h.userId,
					jobId: chat.jobId,
				}),
			).toEqual({ applies: false, why: "no_longer_wanted" });
		},
	);

	it.each(["-delete", "+delete"] as const)(
		"gives way to Memory switched off (%s), and off and on again starts nothing",
		async (at) => {
			const { f, chat } = await aboutToSetAside();
			const { setMemoryEnabled } = await import("./migration-policy");
			const sent = f.hindsight.posted.length;
			f.hindsight.on[at] = async () => {
				f.hindsight.on = {};
				await setMemoryEnabled(h.userId, false);
			};
			await f.pass(5);
			await setMemoryEnabled(h.userId, true);
			await f.pass(5);
			expect(f.source(chat.id)?.state).toBe("revoked");
			expect(f.repairs()).toMatchObject([{ status: "cancelled" }]);
			expect(f.hindsight.facts).toEqual([]);
			expect(f.hindsight.posted).toHaveLength(sent);
		},
	);

	it("gives way to an account being erased", async () => {
		const { f, chat } = await aboutToSetAside();
		const before = f.source(chat.id);
		f.hindsight.on["-delete"] = async () => {
			f.hindsight.on = {};
			await f.jobs.prepareNativeMemoryErasure(h.userId, "erasing_account");
		};
		await f.pass(5);
		expect(f.repairs()).toEqual([]);
		expect(f.source(chat.id)?.text).toBe(before?.text);
		expect(f.plan().step).toEqual({ do: "nothing" });
	});
});

describe("a step whose reason went away before its write", () => {
	const changes: Record<string, (f: Fixture, chat: Chat) => unknown> = {
		"the person deleted the chat": (f, chat) =>
			f.rev.revokeMemorySources(h.userId, [chat.id]),
		"the person retried it": (f, chat) =>
			f.setJob(chat.jobId, { status: "queued" }),
		"it was accepted": (f, chat) => f.setSource(chat.id, { state: "accepted" }),
		"Memory was switched off": (f) =>
			f.db.update(f.s.users).set({ memoryEnabled: false }).run(),
		"the lane was paused": (f) => f.lanes.pauseLane(h.userId, null),
		"the account is being erased": (f) =>
			f.db
				.update(f.s.memoryAccounts)
				.set({ lifecycleState: "erasing_account" })
				.run(),
	};
	it.each(
		Object.keys(changes).flatMap((change) => [
			[change, "reopen"] as const,
			[change, "set_aside"] as const,
		]),
	)("%s: nothing is written (%s)", async (change, step) => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(
			chat,
			step === "reopen"
				? "memory_preparation_failed"
				: "memory_dependency_check_rejected",
		);
		const real = f.rules.planBankRepair;
		let after = "";
		vi.spyOn(f.rules, "planBankRepair").mockImplementationOnce((...args) => {
			const plan = real(...args);
			expect(plan.step.do).toBe(step);
			changes[change](f, chat);
			after = f.written();
			return plan;
		});
		await f.coordinate();
		expect(after).not.toBe("");
		expect(f.written()).toBe(after);
	});

	it.each(["it was accepted", "the person retried it"])(
		"%s: the delete never goes out",
		async (change) => {
			const f = await setup();
			const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
			f.landed(chat, "memory_dependency_check_rejected");
			f.hindsight.on.dispatch = () => {
				f.hindsight.on = {};
				changes[change](f, chat);
			};
			await f.pass(1);
			expect(f.hindsight.deleted).toEqual([]);
			await f.pass(4);
			expect(f.hindsight.deleted).toEqual([]);
			expect(accepted(f, chat)).toEqual(["accepted"]);
			expect(f.repairs()).toMatchObject([
				{ status: "succeeded", cleanupSettled: false },
			]);
		},
	);
});

describe("what self-repair leaves alone", () => {
	it("a paused lane, a switched-off Memory, an account being erased and one on the old memory", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "memory_preparation_failed");
		const nothing = async () => {
			const before = f.written();
			await f.pass(3);
			expect(f.written()).toBe(before);
		};
		f.lanes.pauseLane(h.userId, null);
		await nothing();
		f.lanes.resumeLane(h.userId);
		f.db.update(f.s.users).set({ memoryEnabled: false }).run();
		await nothing();
		f.db.update(f.s.users).set({ memoryEnabled: true }).run();
		f.db
			.update(f.s.memoryAccounts)
			.set({ lifecycleState: "erasing_account" })
			.run();
		await nothing();
		f.db
			.update(f.s.memoryAccounts)
			.set({ lifecycleState: "active", authority: "preparing" })
			.run();
		await nothing();
	});

	it("only a statement the person wrote: one try, then shown; a chat whose own repair holds others, or whose edit is half written, is set aside", async () => {
		const f = await setup();
		const kept: Record<string, Chat> = {
			repair: await f.say("kayak is green", "2026-12-01T10:00:00Z"),
			edit: await f.say("oar is red", "2026-12-02T10:00:00Z"),
			own: await f.say("tent is blue", "2026-12-03T10:00:00Z", {
				context: { migrationAuthoredId: "synthetic" },
			}),
		};
		const held = f.rev.recordMemorySource({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			eventId: `dependency:${kept.repair.jobId}:original`,
			lineageId: "held",
			text: "boat is old",
			context: "{}",
			assertedAt: new Date("2026-11-01"),
		});
		f.setSource(held.id, { state: "repair_held", nativeSubmitted: true });
		f.db
			.insert(f.s.memoryActions)
			.values({
				id: "half-written",
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				requestId: kept.edit.id,
				kind: "source_edit",
				intentJson: JSON.stringify({
					request: {
						kind: "edit",
						requestId: randomUUID(),
						ref: {
							scope: { kind: "personal" },
							generation: "none",
							rowId: "earlier-version",
						},
						text: "oar is red",
					},
					before: "oar is blue",
					proposal: [],
					facts: [],
					sourceIds: [],
				}),
			})
			.run();
		f.landed(kept.repair, "memory_dependency_check_rejected");
		f.landed(kept.edit, "memory_preparation_failed");
		f.landed(kept.own, "memory_preparation_failed");
		for (const { id } of [kept.edit, kept.own])
			f.refuses.set(id, {
				code: "memory_preparation_failed",
				times: Number.POSITIVE_INFINITY,
			});
		await f.pass(20);
		expect(
			Object.values(kept).map(({ jobId }) => f.tries(jobId).tried),
		).toEqual([0, 1, 1]);
		const reopened = [kept.own.jobId];
		for (const { id } of [kept.repair, kept.edit])
			expect(f.source(id)?.nativeSubmitted).toBe(false);
		// Its half-written edit ends as refused, so what it took away stays out.
		expect(
			JSON.parse(
				f.db
					.select()
					.from(f.s.memoryActions)
					.where(eq(f.s.memoryActions.id, "half-written"))
					.get()?.intentJson ?? "{}",
			),
		).toMatchObject({ outcome: "rejected" });
		expect(
			f.rules
				.readBankBlockers(h.userId)
				.filter(({ why }) => why === "cannot_set_aside")
				.map(({ jobId }) => jobId),
		).toEqual(reopened);
		expect(
			await f.repair.requestBankRepair({
				userId: h.userId,
				bankId: f.bank.id,
			}),
		).toEqual({ applies: false, why: "cannot_set_aside" });
	});

	it("a note, another job's replacement and a dead Edit: listed with the job to retry, and the bank tested now and then", async () => {
		const f = await setup();
		const waiting = [
			await f.say("kayak is green", "2026-12-01T10:00:00Z"),
			await f.say("oar is red", "2026-12-02T10:00:00Z"),
		];
		for (const chat of waiting)
			f.failed(chat, "memory_bank_unpublished_facts", true);
		const owner = async (id: string, kind: "action" | "source_cleanup") => {
			if (kind === "action")
				f.db
					.insert(f.s.memoryActions)
					.values({
						id,
						userId: h.userId,
						bankId: f.bank.id,
						epoch: 0,
						requestId: id,
						kind: "add",
					})
					.run();
			const { row } = await f.jobs.enqueueMemoryDelivery({
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				kind,
				...(kind === "action" ? { actionId: id } : { sourceId: id }),
				requestId: `owner:${id}`,
			});
			f.setJob(row.id, {
				status: "failed",
				errorCode: "native_operation_failed",
				retryable: true,
				completedAt: new Date(),
			});
			return row.id;
		};
		const writer = (eventId: string, state: string) => {
			const row = f.rev.recordMemorySource({
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				eventId,
				lineageId: eventId,
				text: `boat ${eventId}`,
				context: "{}",
				assertedAt: new Date("2026-11-01"),
			});
			f.setSource(row.id, { state, nativeSubmitted: true });
			return row.id;
		};
		const add = await owner("add", "action");
		writer("manual:add", "pending");
		const cleanup = await owner("withdrawn", "source_cleanup");
		writer(`dependency:${cleanup}:original`, "repair_held");

		expect(
			f.rules
				.readBankBlockers(h.userId)
				.map(({ why, jobId, jobKind, retryable }) => ({
					why,
					jobId,
					jobKind,
					retryable,
				})),
		).toEqual([
			{ why: "note", jobId: add, jobKind: "action", retryable: true },
			{
				why: "replacement",
				jobId: cleanup,
				jobKind: "source_cleanup",
				retryable: true,
			},
		]);

		// Hindsight holds nothing of either, whatever the rows say: the test
		// chat is learned, and the rest follow at once.
		await f.pass(1);
		expect(accepted(f, ...waiting)).toEqual(["accepted", "pending"]);
		await f.pass(1);
		expect(accepted(f, ...waiting)).toEqual(["accepted", "accepted"]);
		expect(f.hindsight.deleted).toEqual([]);

		// A dead Edit refuses everything for certain: no test, only shown.
		const late = await f.say("tent is blue", "2026-12-03T10:00:00Z");
		f.failed(late, "memory_curation_publication_held", true);
		const edit = await owner("edit", "action");
		f.db
			.update(f.s.memoryActions)
			.set({ kind: "edit", intentJson: '{"rollbackPending":true}' })
			.where(eq(f.s.memoryActions.id, "edit"))
			.run();
		expect(f.plan().step).toEqual({ do: "nothing" });
		expect(f.rules.readBankBlockers(h.userId)).toContainEqual(
			expect.objectContaining({ why: "unfinished_change", jobId: edit }),
		);
		// Its owner retried it, and its undo is done.
		f.db
			.delete(f.s.memoryActions)
			.where(eq(f.s.memoryActions.id, "edit"))
			.run();
		await f.pass(1);
		expect(accepted(f, late)).toEqual(["accepted"]);
	});

	it("tests a bank that stays blocked less and less often", async () => {
		const f = await setup();
		const waiting = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.failed(waiting, "memory_bank_unpublished_facts", true);
		const { row } = await f.jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "source_cleanup",
			sourceId: "withdrawn",
			requestId: "owner",
		});
		f.setJob(row.id, { status: "failed" });
		const held = f.rev.recordMemorySource({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			eventId: `dependency:${row.id}:original`,
			lineageId: "held",
			text: "boat is old",
			context: "{}",
			assertedAt: new Date("2026-11-01"),
		});
		f.setSource(held.id, { state: "repair_held", nativeSubmitted: true });
		f.hindsight.facts.push({
			id: "held-fact",
			bankId: f.bank.id,
			document: held.id,
			text: "boat is old",
		});
		f.hindsight.observations.push({
			id: "held-observation",
			bankId: f.bank.id,
			facts: ["held-fact"],
		});
		await f.pass(60);
		// After 5, 10, 20 and 40 minutes, not on each of 60 ticks.
		expect(f.tries(waiting.jobId).tests).toBeGreaterThan(1);
		expect(f.tries(waiting.jobId).tests).toBeLessThan(6);
		expect(f.hindsight.posted).toEqual([]);
	});
});

describe("the order of a bank's chats around a repair", () => {
	const claimed = (f: Fixture) =>
		h.ledger.claimNext(f.jobs.memoryDeliveryJob, { workerId: "probe" })?.row
			.id ?? null;

	it("holds a newer chat while an older one waits for the bank, never the blocker, and nothing once a person has to look", async () => {
		const f = await setup();
		const older = await f.say("oar is red", "2026-12-01T10:00:00Z");
		const blocking = await f.say("kayak is green", "2026-12-20T10:00:00Z");
		const newer = await f.say("tent is blue", "2026-12-21T10:00:00Z");
		f.landed(blocking, "memory_preparation_failed");
		f.failed(older, "memory_bank_unpublished_facts", true);
		expect(claimed(f)).toBeNull();
		await f.coordinate();
		// Newer than the one that waits, but it is the one that blocks.
		expect(claimed(f)).toBe(blocking.jobId);

		f.setJob(blocking.jobId, {
			status: "cancelled",
			currentAttemptId: null,
		});
		expect(f.rules.readBankBlockers(h.userId)).toMatchObject([
			{ why: "not_wanted", jobId: blocking.jobId },
		]);
		expect(claimed(f)).toBe(newer.jobId);
	});

	it("starts no chat of the bank while one is set aside, and goes on in another bank of the person", async () => {
		const f = await setup();
		f.db
			.insert(f.s.projects)
			.values({ id: "garden", userId: h.userId, name: "Garden" })
			.run();
		const project = f.rev.ensureMemoryBank(h.userId, {
			kind: "project",
			projectId: "garden",
		});
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.refuses.set(chat.id, { code: "memory_preparation_failed", times: 9 });
		await f.drain();
		await f.pass(1);
		f.hindsight.busyAfterDelete = 4;
		await f.pass(1);
		expect(f.repairs()).toMatchObject([{ status: "queued" }]);
		const here = await f.say("oar is red", "2026-12-02T10:00:00Z");
		const there = await f.say("tent is blue", "2026-12-02T10:00:00Z", {
			bankId: project.id,
		});
		expect(claimed(f)).toBe(there.jobId);
		f.setJob(there.jobId, { status: "queued", currentAttemptId: null });
		await f.pass(8);
		expect(accepted(f, here, there)).toEqual(["accepted", "accepted"]);
	});
});

describe("the deliberate actions", () => {
	it("set aside the oldest blocking chat on request, once, without waiting for its try", async () => {
		const f = await setup();
		const ask = { userId: h.userId, bankId: f.bank.id };
		expect(await f.repair.requestBankRepair(ask)).toEqual({
			applies: false,
			why: "nothing_to_set_aside",
		});
		const first = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		const second = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.landed(second, "memory_preparation_failed");
		f.landed(first, "memory_preparation_failed");
		const requests = f.hindsight.requests;
		const looked = f.written();
		expect(
			f.db.transaction((tx) => f.rules.bankRepairVerdict(tx, ask)),
		).toEqual({ applies: true, sourceId: first.id, jobId: first.jobId });
		expect(f.written()).toBe(looked);
		expect(await f.repair.requestBankRepair(ask)).toMatchObject({
			applies: true,
			sourceId: first.id,
		});
		expect(await f.repair.requestBankRepair(ask)).toEqual({
			applies: false,
			why: "being_set_aside",
		});
		expect(
			await f.repair.reopenChatDelivery({
				userId: h.userId,
				jobId: first.jobId,
			}),
		).toEqual({ applies: false, why: "being_set_aside" });
		expect(f.hindsight.requests).toBe(requests);
		expect(f.repairs()).toHaveLength(1);
		expect(
			await f.repair.requestBankRepair({ ...ask, userId: "somebody-else" }),
		).toEqual({ applies: false, why: "memory_not_learning" });
	});

	it("reopen any failed chat still wanted, sent or not, but not two that would refuse each other", async () => {
		const f = await setup();
		const unsent = await f.say("tent is blue", "2026-12-03T10:00:00Z");
		const first = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		const second = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.failed(unsent, "memory_predecessor_invalid");
		f.landed(first, "memory_dependency_check_rejected");
		f.landed(second, "memory_preparation_failed");
		const reopen = (chat: Chat, userId = h.userId) =>
			f.repair.reopenChatDelivery({ userId, jobId: chat.jobId });
		expect(await reopen(unsent, "somebody-else")).toEqual({
			applies: false,
			why: "job_not_found",
		});
		expect(await reopen(first)).toMatchObject({ applies: true });
		expect(await reopen(second)).toEqual({
			applies: false,
			why: "another_chat_first",
		});
		expect(await reopen(unsent)).toMatchObject({ applies: true });
		await f.pass(10);
		expect(accepted(f, unsent, first, second)).toEqual(
			Array(3).fill("accepted"),
		);
		expect(await reopen(first)).toEqual({
			applies: false,
			why: "job_succeeded",
		});
		everyRetainWasNew(f);
	});
});

describe("a chat refused for its content while an Edit is half done", () => {
	const REFUSED = "memory_dependency_check_rejected";
	const INTENT = {
		before: "",
		facts: [],
		sourceIds: [],
		request: {
			kind: "add",
			scope: { kind: "personal" },
			text: "synthetic",
			requestId: "00000000-0000-4000-8000-000000000001",
		},
	};
	/** An Edit of the bank with its job, as a run left it. */
	async function edit(
		f: Fixture,
		id: string,
		intent: Record<string, unknown>,
		job: Parameters<Fixture["setJob"]>[1],
	) {
		f.db
			.insert(f.s.memoryActions)
			.values({
				id,
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				requestId: id,
				kind: "edit",
				intentJson: JSON.stringify({ ...INTENT, ...intent }),
			})
			.run();
		const { row } = await f.jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "action",
			actionId: id,
			requestId: `action:${id}`,
		});
		f.setJob(row.id, job);
		return row.id;
	}
	const ended = {
		status: "failed",
		errorCode: "memory_curation_unavailable",
		retryable: true,
		completedAt: new Date(START),
	} as const;
	const reopen = (f: Fixture, chat: Chat) =>
		f.repair.reopenChatDelivery({ userId: h.userId, jobId: chat.jobId });
	const waits = { applies: false, why: "edit_first" };

	it("is not retried, whether the Edit is writing or being undone, at work or dead", async () => {
		const f = await setup();
		const refused = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(refused, REFUSED);
		const resent = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.landed(resent, "memory_edit_rejected");
		f.db
			.insert(f.s.memoryActions)
			.values({
				id: "resend",
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				requestId: resent.id,
				kind: "source_edit",
				intentJson: JSON.stringify({ ...INTENT, outcome: "rejected" }),
			})
			.run();
		const job = await edit(f, "edit", { proposal: [] }, { status: "queued" });
		for (const [intent, state] of [
			[{ proposal: [] }, { status: "queued" }],
			[{ proposal: [], rollbackPending: true }, { status: "queued" }],
			[{ proposal: [], rollbackPending: true }, ended],
		] as const) {
			f.db
				.update(f.s.memoryActions)
				.set({ intentJson: JSON.stringify({ ...INTENT, ...intent }) })
				.where(eq(f.s.memoryActions.id, "edit"))
				.run();
			f.setJob(job, state);
			expect(await reopen(f, refused)).toEqual(waits);
			expect(await reopen(f, resent)).toEqual(waits);
		}
		// Any other failure is no part of it: publication waits for that chat.
		f.setJob(refused.jobId, { errorCode: "memory_preparation_failed" });
		expect(await reopen(f, refused)).toMatchObject({ applies: true });
		f.setJob(refused.jobId, { status: "failed", errorCode: REFUSED });

		f.db
			.update(f.s.memoryActions)
			.set({
				intentJson: JSON.stringify({ ...INTENT, outcome: "accepted" }),
			})
			.where(eq(f.s.memoryActions.id, "edit"))
			.run();
		expect(await reopen(f, refused)).toMatchObject({ applies: true });
	});

	it("is not sent again by self-repair either: it waits for the Edit, or for a person", async () => {
		const f = await setup();
		// Two that self-repair would send again though they were refused: one it
		// may not set aside, and one whose last try met an outage.
		const own = await f.say("kayak is green", "2026-12-01T10:00:00Z", {
			context: { migrationAuthoredId: "synthetic" },
		});
		f.landed(own, REFUSED);
		const again = { do: "reopen", why: "try", jobIds: [own.jobId] };
		expect(f.plan().step).toEqual(again);
		const job = await edit(
			f,
			"edit",
			{ proposal: [], rollbackPending: true },
			{ status: "queued" },
		);
		expect(f.plan()).toMatchObject({ step: { do: "wait" }, automatic: true });
		f.setJob(job, ended);
		expect(f.plan()).toMatchObject({
			step: { do: "nothing" },
			automatic: false,
			goesOn: [],
			blockers: [{ why: "unfinished_change", jobId: job }],
		});
		await f.coordinate();
		expect(f.job(own.jobId)?.status).toBe("failed");

		f.db
			.insert(f.s.memoryActions)
			.values({
				id: "resend",
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				requestId: own.id,
				kind: "source_edit",
				intentJson: JSON.stringify({ ...INTENT, outcome: "rejected" }),
			})
			.run();
		f.setJob(own.jobId, { errorCode: "native_unavailable", retryable: true });
		vi.setSystemTime(Date.now() + 20 * 60_000);
		expect(f.plan().step).toEqual({ do: "nothing" });

		f.db
			.delete(f.s.memoryActions)
			.where(eq(f.s.memoryActions.id, "edit"))
			.run();
		expect(f.plan().step).toEqual({ ...again, why: "outage" });
	});
});

describe("what an administrator sees and does", () => {
	/** The worker is alive, and the account is read as the page reads it. */
	async function seen(f: Fixture) {
		f.lanes.touchLanes("memory:probe");
		const { readMemoryHealth } = await import("./admin-health");
		const [account] = readMemoryHealth().accounts;
		return account;
	}
	const press = async (action: MemoryHealthAction) => {
		const { runMemoryHealthAction } = await import("./admin-health-actions");
		const answer = await runMemoryHealthAction({
			userId: h.userId,
			action,
			by: h.userId,
		});
		if (!answer) throw new Error("no account");
		return answer;
	};

	it("shows a chat the worker really set aside, and learns it after Retry", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		const behind = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.refuses.set(chat.id, {
			code: "memory_candidate_curation_drift",
			times: 2,
		});
		await f.drain();
		expect(await seen(f)).toMatchObject({
			state: "repairing",
			needsAttention: false,
			counts: { failed: 0, repairing: 2 },
		});
		await f.pass(6);
		expect(f.hindsight.deleted).toEqual([chat.id]);
		expect(accepted(f, behind)).toEqual(["accepted"]);
		expect(await seen(f)).toMatchObject({
			state: "set_aside",
			needsAttention: false,
			counts: { waiting: 0, failed: 0, setAside: 1 },
			actions: { retry: 1, repair: 0 },
		});

		const requests = f.hindsight.requests;
		expect(await press("retry")).toMatchObject({
			affected: 1,
			detail: { account: { counts: { waiting: 1, setAside: 0 } } },
		});
		expect(await press("retry")).toMatchObject({ affected: 0 });
		expect(f.hindsight.requests).toBe(requests);
		await f.pass(1);
		expect(accepted(f, chat)).toEqual(["accepted"]);
		expect(f.shown()).toEqual(["kayak is green", "oar is red"]);
		expect(await seen(f)).toMatchObject({
			state: "healthy",
			actions: { retry: 0 },
		});
		everyRetainWasNew(f);
	});

	it("asks for a look after three real set-asides in a day", async () => {
		const f = await setup();
		for (let n = 1; n <= 4; n++) {
			const chat = await f.say(`oar${n} is red`, `2026-12-0${n}T10:00:00Z`);
			f.refuses.set(chat.id, {
				code: "memory_candidate_curation_drift",
				times: Number.POSITIVE_INFINITY,
			});
		}
		await f.pass(60);
		expect(f.hindsight.deleted).toHaveLength(3);
		expect(await seen(f)).toMatchObject({
			state: "needs_look",
			reason: "repeated_set_asides",
			needsAttention: true,
			counts: { failed: 1, setAside: 3 },
			// The three were taken out; the fourth is still in Hindsight.
			actions: { retry: 4, repair: 1 },
		});
	});

	it("learns everything of an account with one blocking chat and 35 behind it, with one Retry", async () => {
		const f = await setup();
		const day = (n: number) => new Date(Date.parse("2026-10-01") + n * 864e5);
		const chats: Chat[] = [];
		for (let n = 0; n < 36; n++)
			chats.push(await f.say(`oar${n} is red`, day(n).toISOString()));
		const blocking = chats[7];
		f.landed(blocking, "memory_preparation_failed");
		// Self-repair had its try with it already, so only Retry is left.
		f.setJob(blocking.jobId, {
			retryState: JSON.stringify({ waits: 3, repair: { tried: 1 } }),
		});
		for (const chat of chats)
			if (chat !== blocking)
				f.failed(chat, "memory_bank_unpublished_facts", true);

		expect((await seen(f)).actions.retry).toBe(36);
		const answer = await press("retry");
		expect(answer.affected).toBe(36);
		expect(answer).not.toHaveProperty("later");
		await f.pass(5);

		expect(accepted(f, ...chats)).toEqual(Array(36).fill("accepted"));
		expect(f.hindsight.deleted).toEqual([]);
		// The blocking one was sent long ago; the rest go out oldest first.
		expect(f.sentInOrder()).toEqual(
			chats.filter((chat) => chat !== blocking).map(({ text }) => text),
		);
		expect((await seen(f)).state).toBe("healthy");
	});

	it("takes up one of three sent chats, says the others need nobody now, and they do not", async () => {
		const f = await setup();
		const chats = [
			await f.say("kayak is green", "2026-12-01T10:00:00Z"),
			await f.say("oar is red", "2026-12-02T10:00:00Z"),
			await f.say("tent is blue", "2026-12-03T10:00:00Z"),
		];
		f.hindsight.silent.add(chats[0].id);
		f.landed(chats[0], "memory_preparation_failed");
		f.landed(chats[1], "memory_dependency_check_rejected");
		f.landed(chats[2], "memory_preparation_failed");
		expect((await seen(f)).actions.retry).toBe(1);
		const answer = await press("retry");
		expect(answer).toMatchObject({
			affected: 1,
			later: { byThemselves: 2, needRetry: 0 },
		});
		await f.pass(12);
		expect(accepted(f, chats[0], chats[2])).toEqual(["accepted", "accepted"]);
		// Refused for its content, it was set aside, as the answer said.
		expect(f.source(chats[1].id)?.nativeSubmitted).toBe(false);
		await press("retry");
		await f.pass(1);
		expect(accepted(f, ...chats)).toEqual(Array(3).fill("accepted"));
	});

	it("finishes a refused note that still held the bank, though its job ended not retryable", async () => {
		const f = await setup();
		const behind = await f.say("oar is red", "2026-12-02T10:00:00Z");
		f.failed(behind, "memory_bank_unpublished_facts", true);
		const note = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(note, "memory_preparation_failed");
		f.db
			.insert(f.s.memoryActions)
			.values({
				id: "add",
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				requestId: "add",
				kind: "add",
				cleanupPending: true,
				intentJson: JSON.stringify({
					before: "",
					request: {
						kind: "add",
						scope: { kind: "personal" },
						text: note.text,
						requestId: "00000000-0000-4000-8000-000000000001",
					},
					facts: [],
					sourceIds: [],
					addedSourceId: note.id,
					outcome: "rejected",
					rejectionCode: "memory_no_facts",
				}),
			})
			.run();
		f.setSource(note.id, { eventId: "manual:add" });
		f.setJob(note.jobId, { kind: "action", actionId: "add", sourceId: null });
		const refused = await f.repair.reopenOwningJob({
			userId: "somebody-else",
			jobId: note.jobId,
		});
		expect(refused).toEqual({ applies: false, why: "job_not_found" });
		expect(await seen(f)).toMatchObject({
			state: "needs_look",
			reason: "blocked_for_good",
			actions: { retry: 2 },
		});

		expect((await press("retry")).affected).toBe(2);
		expect(
			await f.repair.reopenOwningJob({ userId: h.userId, jobId: note.jobId }),
		).toEqual({ applies: false, why: "job_queued" });
		await f.pass(8);

		expect(f.hindsight.deleted).toEqual([note.id]);
		expect(f.source(note.id)?.state).toBe("revoked");
		expect(accepted(f, behind)).toEqual(["accepted"]);
		expect(f.rules.readBankBlockers(h.userId)).toEqual([]);
		expect(f.shown()).toEqual(["oar is red"]);
	});

	it("takes a withdrawn chat out of Hindsight at last, with the person's Memory off", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "memory_preparation_failed");
		f.setSource(chat.id, { state: "revoked" });
		const { row } = await f.jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "source_cleanup",
			sourceId: chat.id,
			requestId: `source-cleanup:${chat.id}`,
		});
		f.hindsight.down = true;
		await f.pass(5);
		f.hindsight.down = false;
		expect(f.job(row.id)?.status).toBe("failed");
		f.db.update(f.s.users).set({ memoryEnabled: false }).run();
		await f.pass(5);
		expect(await seen(f)).toMatchObject({
			state: "needs_look",
			reason: "deletion_failed",
			actions: { retry: 1 },
		});
		expect((await press("retry")).affected).toBe(1);
		await f.pass(3);
		expect(f.hindsight.deleted).toEqual([chat.id]);
		expect(f.job(row.id)?.status).toBe("succeeded");
		expect((await seen(f)).state).toBe("off");
	});

	it("moves an older bank to today's configuration through the operator's tool", async () => {
		const f = await setup();
		const contracts = await import("./contracts");
		const { upgradeBanksTool } = await import("./operator-accounts");
		f.db
			.update(f.s.memoryBanks)
			.set({
				nativeBaseUrl: "http://synthetic",
				nativeCredentialHash: "synthetic-hash",
				nativeConfigVersion: contracts.NATIVE_BANK_CONFIG_1_VERSION,
			})
			.run();
		const look = upgradeBanksTool.look(h.userId);
		expect((await upgradeBanksTool.act(h.userId, look)).ids).toEqual([
			f.bank.id,
		]);
		expect(f.hindsight.requests).toBe(0);
		await f.pass(1);
		expect(f.db.select().from(f.s.memoryBanks).get()?.nativeConfigVersion).toBe(
			contracts.NATIVE_BANK_CONFIG_VERSION,
		);
		expect(upgradeBanksTool.accounts()).toEqual([]);
	});

	it("calls an outage a repair at first, and asks for a look once it lasts for hours", async () => {
		const f = await setup();
		const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
		f.landed(chat, "native_unavailable", true);
		f.hindsight.down = true;
		await f.pass(30);
		const early = await seen(f);
		expect(early.needsAttention).toBe(false);
		await f.pass(150);
		for (let minute = 0; minute < 20; minute++) {
			await f.pass(1);
			expect(await seen(f)).toMatchObject({
				state: "failed",
				needsAttention: true,
			});
		}
		f.hindsight.down = false;
		await f.pass(18);
		expect((await seen(f)).state).toBe("healthy");
		expect(accepted(f, chat)).toEqual(["accepted"]);
	});
});

describe("what a job's retry state says of self-repair", () => {
	const waits = { retainMs: 1_000, consolidationMs: 1_000 };
	const repair = { tried: 1, outages: 2, timeouts: 3, tests: 4 };

	it.each([
		["native_retain_waiting", true, 0],
		["native_bank_repair_waiting", true, 0],
		["native_retain_waiting", true, 5_000],
		["memory_bank_unpublished_facts", true, 0],
		["memory_worker_lost", true, 0],
		["native_unavailable", true, 0],
		["memory_preparation_failed", false, 0],
	])(
		"is carried through %s (retryable %s, %i ms into its wait)",
		async (code, retryable, waited) => {
			const policy = await import("./delivery-policy");
			const decision = policy.decideMemoryDeliveryFailure(
				{ code, message: "", retryable },
				{
					attempts: 1,
					nowMs: START,
					state: {
						waits: 0,
						lost: 0,
						waiting: "retain",
						since: START - waited,
						firstWaitAt: START - waited,
						repair,
					},
				},
				waits,
			);
			expect(decision.state).toMatchObject({ repair });
		},
	);

	it("reads a row an older release wrote, or a damaged one, as nothing done yet", async () => {
		const policy = await import("./delivery-policy");
		for (const state of [
			null,
			{ waits: 2, lost: 1 },
			{ waits: 2, repair: "x" },
			{ waits: 2, repair: { tried: -1, tests: "4" } },
		])
			expect(policy.parseDeliveryRetryState(state).repair).toEqual(
				policy.NO_REPAIR_TRIES,
			);
		// A deliberate reopen starts over, but keeps what was lost with workers.
		expect(
			policy.freshDeliveryAttempts({ waits: 1, lost: 6, repair }, 4),
		).toMatchObject({ waits: 4, lost: 6, repair: policy.NO_REPAIR_TRIES });
	});
});

it("runs on the worker's tick", async () => {
	const f = await setup();
	const chat = await f.say("kayak is green", "2026-12-01T10:00:00Z");
	f.landed(chat, "memory_preparation_failed");
	f.tick();
	await vi.waitFor(() => expect(f.job(chat.jobId)?.status).toBe("queued"));
	expect(f.tries(chat.jobId).tried).toBe(1);
});

describe("the coordinator's cost", () => {
	it("does nothing on a healthy database and stays cheap with 20,000 jobs", async () => {
		const f = await setup();
		const { sqlite } = await import("$lib/server/db");
		sqlite.exec(`
			WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
			INSERT INTO memory_source_revisions
				(id, bank_id, user_id, epoch, event_id, lineage_id, text, context, text_hash,
				 asserted_at, state, native_submitted, native_acknowledged, accepted_generation)
			SELECT 'chat-' || i, '${f.bank.id}', '${h.userId}', 0, 'bulk-' || i, 'bulk-' || i,
				'synthetic', '{}', 'hash', 1700000000 + i,
				CASE WHEN i % 4 = 0 THEN 'pending' ELSE 'accepted' END, i % 4 <> 0, i % 4 <> 0,
				CASE WHEN i % 4 = 0 THEN NULL ELSE 'generation' END
			FROM n;
			WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
			INSERT INTO memory_delivery_jobs
				(id, user_id, bank_id, epoch, kind, source_id, request_id, status)
			SELECT 'job-' || i, '${h.userId}', '${f.bank.id}', 0, 'source', 'chat-' || i,
				'source:chat-' || i, CASE WHEN i % 4 = 0 THEN 'queued' ELSE 'succeeded' END
			FROM n;`);
		const time = async (run: () => unknown) => {
			const started = performance.now();
			await run();
			return performance.now() - started;
		};
		const before = f.written();
		const healthy = await time(() => f.coordinate());
		expect(f.written()).toBe(before);
		expect(f.hindsight.requests).toBe(0);

		sqlite.exec(`
			UPDATE memory_delivery_jobs SET status = 'failed', retryable = 1,
				error_code = 'memory_bank_unpublished_facts', completed_at = 1700000000
			WHERE status = 'queued';`);
		f.setSource("chat-4", { nativeSubmitted: true });
		f.setJob("job-4", { errorCode: "memory_preparation_failed" });
		const plan = await time(() => f.plan());
		const step = await time(() => f.coordinate());
		expect(f.job("job-4")?.status).toBe("queued");
		f.setJob("job-4", { status: "succeeded" });
		f.setSource("chat-4", { state: "accepted" });
		const freed = await time(() => f.coordinate());
		expect(
			f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.where(
					and(
						eq(f.s.memoryDeliveryJobs.status, "queued"),
						eq(f.s.memoryDeliveryJobs.kind, "source"),
					),
				)
				.all(),
		).toHaveLength(25);
		console.log(`coordinator ms ${[healthy, plan, step, freed].join(" ")}`);
		// Generous: a shared machine, and a tick comes every 30 seconds.
		expect(healthy).toBeLessThan(100);
		expect(step).toBeLessThan(1_000);
		expect(freed).toBeLessThan(5_000);
	});
});
