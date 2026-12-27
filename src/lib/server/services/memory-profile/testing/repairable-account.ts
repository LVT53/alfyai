import { eq } from "drizzle-orm";
import { expect, vi } from "vitest";
import type { EngineHarness } from "../../jobs/testing/harness";

interface Fact {
	id: string;
	bankId: string;
	document: string;
	text: string;
	at?: string;
}
interface Observation {
	id: string;
	bankId: string;
	facts: string[];
}

/**
 * An account whose bank is repaired end to end: the real worker, coordinator,
 * publication and claim rules against a Hindsight that keeps documents, facts
 * and merged observations, forgets nothing it was told once, and rebuilds what
 * is left after a delete. It can be out of reach, answer without its model, or
 * not hold a bank at all.
 */
export async function repairableAccount(h: EngineHarness) {
	const { db } = await import("$lib/server/db");
	const s = await import("$lib/server/db/schema");
	const rev = await import("../revisions");
	const pub = await import("../publication");
	const deletions = await import("../deletion-retry");
	const jobs = await import("../delivery-job");
	const repair = await import("../bank-repair");
	const rules = await import("../bank-repair-rules");
	const { internalsOf } = await import("../../jobs/define");
	const steps = await import("../bank-repair-steps");
	const policy = await import("../delivery-policy");
	const lanes = await import("../worker-lanes");
	const contracts = await import("../contracts");
	const clientModule = await import("../hindsight-client");
	const config = await import("$lib/server/config-store");
	const runner = await import("../curation-runner");
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(config, "getConfig").mockReturnValue({
		...config.getConfig(),
		hindsightWorkerEnabled: true,
		hindsightConcurrency: 1,
	});
	// A wait on Hindsight looks twice a second; here the clock is moved instead.
	const realTimeout = globalThis.setTimeout;
	vi.spyOn(globalThis, "setTimeout").mockImplementation(((
		run: () => void,
		ms?: number,
	) => realTimeout(run, ms === 500 ? 0 : ms)) as typeof setTimeout);
	const bank = rev.ensureMemoryBank(h.userId, { kind: "personal" });
	db.update(s.memoryAccounts).set({ authority: "hindsight" }).run();

	// SQL's own clock follows the faked one: a column's default is written by it.
	const { sqlite } = await import("$lib/server/db");
	sqlite.function("unixepoch", { varargs: true }, (...args: unknown[]) =>
		Math.floor(
			(args.length && args[0] !== "now"
				? Date.parse(String(args[0]))
				: Date.now()) / 1000,
		),
	);

	/** The banks of projects; every other one is somebody's personal bank. */
	const projects = {
		has: (bankId: string) =>
			db
				.select({ scope: s.memoryBanks.scopeKey })
				.from(s.memoryBanks)
				.where(eq(s.memoryBanks.id, bankId))
				.get()
				?.scope.startsWith("project:") ?? false,
	};
	const hindsight = {
		facts: [] as Fact[],
		/** What it was sent, by document, until its DELETE: also when it found no fact, or failed. */
		documents: new Map<string, { bankId: string; text: string }>(),
		observations: [] as Observation[],
		/** What an Edit or a Remove invalidated: it can be put back. */
		archived: new Map<string, Fact>(),
		operations: new Map([["rebuild", "completed"]]),
		/** Every retain that reached Hindsight, in order. */
		posted: [] as Array<{ operationId: string; document: string }>,
		deleted: [] as string[],
		/** How many more looks find the bank busy. */
		busyLooks: 0,
		/** How many looks a delete keeps the bank busy for. */
		busyAfterDelete: 1,
		down: false,
		/** Texts whose retain Hindsight answers with a 500, always. */
		poison: new Set<string>(),
		/** Banks Hindsight does not hold: 404 for everything until a PATCH /config makes them. */
		missing: new Set<string>(),
		/** It answers, takes the work and never gets to it: its model is away. */
		hang: false,
		/** It ends every new retain at once like this, its facts written first or not. */
		endsRetains: null as null | {
			as: "failed" | "cancelled";
			withFacts?: boolean;
		},
		/** A delete leaves the observations its facts were merged into. */
		keepsMerged: false,
		/** How long until it ends such work as failed; 0: never. */
		givesUpAfterMs: 0,
		/** What it took meanwhile; a consolidation has no document. */
		taken: [] as Array<{
			operationId: string;
			bankId: string;
			document?: string;
			text: string;
			saidAt?: string;
			at: number;
		}>,
		/** Any request matching answers 500. */
		fails: null as null | ((path: string, method: string) => boolean),
		/** true: a chat's words leave no fact. */
		silent: new Set<string>(),
		/** Runs before a delete goes out, right before (`-`) or after (`+`) it lands, or on a listing after one. */
		on: {} as Partial<
			Record<"dispatch" | "-delete" | "+delete" | "list", () => unknown>
		>,
		requests: 0,
		/** What happens to the worker or its request, right before or after one. */
		chaos: null as
			| null
			| ((
					when: "before" | "after",
					path: string,
					method: string,
			  ) => "die" | "zombie" | "timeout" | null),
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
	const learn = (
		bankId: string,
		document: string,
		said: string,
		at?: string,
	) => {
		// Of an Edit typed on the page, the words after it.
		const text = said.startsWith("{") ? JSON.parse(said).after : said;
		hindsight.facts = hindsight.facts.filter((f) => f.document !== document);
		if (!hindsight.silent.has(document))
			hindsight.facts.push({
				id: `fact-${++made}`,
				bankId,
				document,
				text,
				at,
			});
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
					projects.has(bankId) ? "project" : "personal",
				),
			};
		if (init?.method === "DELETE" && path.endsWith(`/${bankId}`)) {
			hindsight.facts = hindsight.facts.filter((f) => f.bankId !== bankId);
			observe(bankId);
			for (const [id, document] of hindsight.documents)
				if (document.bankId === bankId) hindsight.documents.delete(id);
			hindsight.missing.add(bankId);
			return {};
		}
		if (path.includes("/documents/") && init?.method === "DELETE") {
			const document = decodeURIComponent(path.split("/documents/")[1]);
			await hindsight.on["-delete"]?.();
			hindsight.deleted.push(document);
			hindsight.facts = hindsight.facts.filter((f) => f.document !== document);
			hindsight.documents.delete(document);
			if (!hindsight.keepsMerged) observe(bankId);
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
				hindsight.documents.set(item.document_id, {
					bankId,
					text: item.content,
				});
				const { endsRetains } = hindsight;
				if (endsRetains) {
					hindsight.operations.set(body.operation_id, endsRetains.as);
					if (endsRetains.withFacts)
						learn(bankId, item.document_id, item.content);
				} else if (hindsight.hang) {
					hindsight.operations.set(body.operation_id, "pending");
					hindsight.taken.push({
						operationId: body.operation_id,
						bankId,
						document: item.document_id,
						text: item.content,
						saidAt: item.timestamp,
						at: Date.now(),
					});
				} else {
					hindsight.operations.set(body.operation_id, "completed");
					learn(bankId, item.document_id, item.content, item.timestamp);
				}
			}
			return { operation_id: body.operation_id };
		}
		if (path.endsWith("/consolidate")) {
			const id = `consolidation-${++made}`;
			hindsight.operations.set(id, hindsight.hang ? "pending" : "completed");
			if (hindsight.hang)
				hindsight.taken.push({
					operationId: id,
					bankId,
					text: "",
					at: Date.now(),
				});
			return { operation_id: id };
		}
		if (
			path.includes("/operations?") &&
			hindsight.taken.some((t) => t.bankId === bankId)
		)
			return {
				operations: path.includes("status=pending")
					? hindsight.taken
							.filter((t) => t.bankId === bankId)
							.map((t) => ({ id: t.operationId, status: "pending" }))
					: [],
			};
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
		const factId = /\/memories\/([^/?]+)$/.exec(path)?.[1] ?? "";
		if (factId !== "list" && init?.method === "PATCH") {
			const patch = JSON.parse(String(init.body));
			const known = hindsight.facts.find(({ id }) => id === factId);
			const kept = hindsight.archived.get(factId);
			if (patch.state === "invalidated" && known) {
				hindsight.archived.set(factId, known);
				hindsight.facts = hindsight.facts.filter((f) => f !== known);
			} else if (patch.state === "valid" && kept) {
				hindsight.archived.delete(factId);
				hindsight.facts.push(kept);
			} else if (known && patch.text) known.text = patch.text;
			observe(bankId);
			return {};
		}
		if (hindsight.archived.has(factId)) {
			const fact = hindsight.archived.get(factId);
			return {
				id: factId,
				text: fact?.text,
				document_id: fact?.document,
				state: "invalidated",
				type: "world",
			};
		}
		if (path.includes("/memories/list")) {
			if (hindsight.deleted.length) await hindsight.on.list?.();
			const facts = hindsight.facts.filter((f) => f.bankId === bankId);
			const items = [
				...facts.map(({ id, text, document, at }) => ({
					id,
					text,
					...(at && { mentioned_at: at }),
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
		let dead = false;
		const act = (when: "before" | "after", url: string, method: string) => {
			const what = hindsight.chaos?.(when, url, method);
			if (!what) return;
			if (what === "timeout") throw new TypeError("timed out");
			takeBack();
			if (what === "die") {
				dead = true;
				throw new TypeError("process gone");
			}
		};
		const client = new clientModule.HindsightClient({
			baseUrl: "http://synthetic",
			apiKey: "synthetic",
			bankId,
			fetcher: async (url: RequestInfo | URL, init?: RequestInit) => {
				hindsight.requests += 1;
				const path = String(url);
				const method = init?.method ?? "GET";
				if (dead) throw new TypeError("process gone");
				act("before", path, method);
				if (hindsight.down) throw new TypeError("fetch failed");
				// A wait takes its time, which only a hung one has here.
				if (hindsight.hang) vi.setSystemTime(Date.now() + 100_000);
				if (hindsight.givesUpAfterMs)
					hindsight.taken = hindsight.taken.filter(({ operationId, at }) => {
						if (Date.now() - at <= hindsight.givesUpAfterMs) return true;
						hindsight.operations.set(operationId, "failed");
						return false;
					});
				if (hindsight.missing.has(bankId)) {
					if (method !== "PATCH") return new Response("{}", { status: 404 });
					hindsight.missing.delete(bankId);
				}
				if (
					hindsight.fails?.(path, method) ||
					(method === "POST" &&
						path.endsWith("/memories") &&
						[...hindsight.poison].some((word) =>
							String(init?.body).includes(word),
						))
				)
					return new Response("{}", { status: 500 });
				const answer = JSON.stringify(await respond(bankId, path, init));
				act("after", path, method);
				return new Response(answer);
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

	const epochOf = (bankId: string) =>
		db
			.select({ epoch: s.memoryBanks.epoch })
			.from(s.memoryBanks)
			.where(eq(s.memoryBanks.id, bankId))
			.get()?.epoch ?? 0;
	/** A chat of the bank with its delivery queued. */
	async function say(
		text: string,
		at: string,
		options: {
			bankId?: string;
			userId?: string;
			priority?: number;
			context?: object;
		} = {},
	) {
		const userId = options.userId ?? h.userId;
		const bankId = options.bankId ?? bank.id;
		const epoch = epochOf(bankId);
		const source = rev.recordMemorySource({
			userId,
			bankId,
			epoch,
			eventId: `event-${text}`,
			lineageId: `message-${text}`,
			text,
			context: JSON.stringify({ messages: [], ...options.context }),
			assertedAt: new Date(at),
		});
		const { row } = await jobs.enqueueMemoryDelivery({
			userId,
			bankId,
			epoch,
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
	const coordinate = async () => {
		const queue = {
			kind: jobs.memoryDeliveryJob,
			enqueue: jobs.enqueueMemoryMutation,
		};
		await deletions.retryDeletions(queue);
		await steps.coordinateBankRepairs(queue);
	};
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
	/** The worker's next `days`, its tick once an hour. */
	const quiet = async (days: number) => {
		for (let hour = 0; hour < days * 24; hour++) {
			vi.setSystemTime(Date.now() + 59 * 60_000);
			await pass();
		}
	};
	/** The person deletes a chat: withdrawn, and its cleanup queued with it. */
	const withdraw = (chat: Chat) =>
		jobs.enqueueMemoryMutation(() => {
			rev.revokeMemorySources(h.userId, [chat.id]);
			return [
				{
					userId: h.userId,
					bankId: source(chat.id)?.bankId ?? "",
					epoch: source(chat.id)?.epoch ?? 0,
					kind: "source_cleanup" as const,
					sourceId: chat.id,
					requestId: `source-cleanup:${chat.id}`,
				},
			];
		});
	const cleanupOf = (chat: Chat) =>
		db
			.select()
			.from(s.memoryDeliveryJobs)
			.where(eq(s.memoryDeliveryJobs.requestId, `source-cleanup:${chat.id}`))
			.get();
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
	/** Somebody else, whose chats may prove that Hindsight works. */
	const neighbour = () => {
		h.fixture.seedUser("neighbour");
		const theirs = rev.ensureMemoryBank("neighbour", { kind: "personal" });
		db.update(s.memoryAccounts).set({ authority: "hindsight" }).run();
		return (text: string, at: string) =>
			say(text, at, { userId: "neighbour", bankId: theirs.id });
	};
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
	/** Hindsight's model is back: what it took is done. */
	const unhang = () => {
		hindsight.hang = false;
		for (const t of hindsight.taken.splice(0)) {
			hindsight.operations.set(t.operationId, "completed");
			if (t.document) learn(t.bankId, t.document, t.text, t.saidAt);
		}
	};
	return {
		unhang,
		quiet,
		withdraw,
		cleanupOf,
		neighbour,
		pub,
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
export type Fixture = Awaited<ReturnType<typeof repairableAccount>>;
export type Chat = Awaited<ReturnType<Fixture["say"]>>;

export const accepted = (f: Fixture, ...chats: Chat[]) =>
	chats.map((chat) => f.source(chat.id)?.state);
export const status = (f: Fixture, chat: Chat) => {
	const row = f.job(chat.jobId);
	return `${row?.status} ${row?.errorCode ?? "-"}`;
};
/** No operation id reached Hindsight for two different deliveries. */
export const everyRetainWasNew = (f: Fixture) => {
	const ids = f.hindsight.posted.map(({ operationId }) => operationId);
	expect(new Set(ids).size).toBe(ids.length);
};
