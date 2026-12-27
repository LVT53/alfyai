import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { withDatedNativeFacts } from "./curation.test-support";

/**
 * What publication does with a memory the person edited once Hindsight merges,
 * regroups or stops showing its evidence. The fake Hindsight holds exactly the
 * facts and observations a test gives it, so each test says what Hindsight did.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-edits");
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

type Observation = { id: string; text: string; facts: string[] };
type Payload = {
	new_assertion?: { text: string };
	older_assertion?: { text: string };
	displayed_observations: Array<{ text: string }>;
	previous_displayed_observations: Array<{ text: string }>;
};

const EDITED_AT = new Date("2026-12-20T10:00:00Z");
const LATE = new Date("2026-12-10T10:00:00Z");
const NEWER = new Date("2026-12-22T10:00:00Z");
const valid = { valid: true, issues: [] };
const refused = { valid: false, issues: ["refused"] };

/** An account whose person corrected their kayak to purple, beside another chat's fact. */
async function setup() {
	const { db } = await import("$lib/server/db");
	const s = await import("$lib/server/db/schema");
	const rev = await import("./revisions");
	const pub = await import("./publication");
	const jobs = await import("./delivery-job");
	const contracts = await import("./contracts");
	const clientModule = await import("./hindsight-client");
	const config = await import("$lib/server/config-store");
	const curation = await import("./curation");
	vi.spyOn(config, "getConfig").mockReturnValue({
		...config.getConfig(),
		hindsightWorkerEnabled: true,
		hindsightConcurrency: 1,
	});
	const bank = rev.ensureMemoryBank(h.userId, { kind: "personal" });
	db.update(s.memoryAccounts).set({ authority: "hindsight" }).run();

	const hindsight = {
		facts: new Map<string, { text: string; document: string; at: string }>(),
		observations: [] as Observation[],
		/** What a chat's text becomes once retained. */
		learns: new Map<string, () => void>(),
	};
	let joining: { id: string; text: string } | undefined;
	/** What the person types next joins this observation, reworded. */
	const joinNext = (id: string, text: string) => {
		joining = { id, text };
	};
	const archived = new Map<
		string,
		{ text: string; document: string; at: string }
	>();
	const items = () => [
		...[...hindsight.facts].map(([id, fact]) => ({
			id,
			text: fact.text,
			fact_type: "world",
			document_id: fact.document,
			mentioned_at: fact.at,
			consolidated_at: "2026-12-22T00:00:00Z",
		})),
		...hindsight.observations.map(({ id, text, facts }) => ({
			id,
			text,
			fact_type: "observation",
			source_memory_ids: facts,
		})),
	];
	const fetcher = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
		const path = String(url);
		let data: unknown = {};
		if (path.endsWith("/config"))
			data = { config: contracts.nativeBankConfig("personal") };
		else if (path.endsWith("/memories") && init?.method === "POST") {
			const body = JSON.parse(String(init.body));
			const [item] = body.items;
			const learn = hindsight.learns.get(item.document_id);
			if (learn) learn();
			else {
				// What the person typed on the Memory page.
				const after = item.content.startsWith("{")
					? JSON.parse(item.content).after
					: item.content;
				const id = `corrected-${hindsight.facts.size}`;
				hindsight.facts.set(id, {
					text: after,
					document: item.document_id,
					at: item.timestamp,
				});
				const joined = hindsight.observations.find(
					(row) => row.id === joining?.id,
				);
				if (joined && joining) {
					joined.text = joining.text;
					joined.facts = [...joined.facts, id];
					joining = undefined;
				} else
					hindsight.observations.push({
						id: `o-${id}`,
						text: after,
						facts: [id],
					});
			}
			data = { operation_id: body.operation_id };
		} else if (path.endsWith("/consolidate"))
			data = { operation_id: "consolidation" };
		else if (path.includes("/operations?")) data = { operations: [] };
		else if (path.includes("/operations/")) data = { status: "completed" };
		else if (path.includes("/documents/") && init?.method === "DELETE") {
			const document = decodeURIComponent(path.split("/documents/")[1]);
			const gone = new Set(
				[...hindsight.facts]
					.filter(([, fact]) => fact.document === document)
					.map(([id]) => id),
			);
			for (const id of gone) hindsight.facts.delete(id);
			hindsight.observations = hindsight.observations.filter(
				(row) => !row.facts.some((id) => gone.has(id)),
			);
			hindsight.learns.get(document)?.();
		} else if (path.includes("/memories/") && init?.method === "PATCH") {
			const id = path.split("/").at(-1) ?? "";
			const patch = JSON.parse(String(init.body));
			const fact = hindsight.facts.get(id) ?? archived.get(id);
			if (patch.state === "invalidated" && fact) {
				archived.set(id, fact);
				hindsight.facts.delete(id);
				hindsight.observations = hindsight.observations.filter(
					(row) => !row.facts.includes(id),
				);
			} else if (patch.state === "valid" && fact) {
				// Hindsight does not have to observe a fact it gets back.
				archived.delete(id);
				hindsight.facts.set(id, fact);
			} else if (fact) fact.text = patch.text;
		} else if (/\/memories\/[^/?]+$/.test(path) && archived.size) {
			const id = path.split("/").at(-1) ?? "";
			const fact = archived.get(id);
			data = {
				id,
				text: fact?.text,
				document_id: fact?.document,
				state: "invalidated",
				type: "world",
			};
		} else if (path.includes("/memories/list")) {
			const rows = items();
			data = { items: rows, total: rows.length, offset: 0 };
		}
		return new Response(JSON.stringify(data));
	});
	vi.spyOn(clientModule, "configuredNativeBinding").mockReturnValue({
		baseUrl: "http://synthetic",
		credentialHash: "key-hash",
	});
	vi.spyOn(clientModule, "nativeMemoryClient").mockImplementation(
		() =>
			new clientModule.HindsightClient({
				baseUrl: "http://synthetic",
				apiKey: "key",
				bankId: bank.id,
				fetcher,
			}),
	);
	const model = vi.fn(
		async (_prompt: string, _payload: unknown): Promise<unknown> => {
			throw Error("unexpected model call");
		},
	);
	vi.spyOn(curation, "createCurationModel").mockReturnValue(
		withDatedNativeFacts(model),
	);

	const publish = (sourceIds: string[] = []) =>
		db.transaction((tx) =>
			pub.publishNativeSnapshot(tx, {
				userId: h.userId,
				bankId: bank.id,
				epoch: 0,
				expectedRevision: tx.select().from(s.memoryBanks).get()?.revision ?? -1,
				memories: items(),
				sourceIds,
			}),
		);
	/** A chat Hindsight already learned and the page shows. */
	const learned = (
		id: string,
		text: string,
		at: Date,
		eventId = `event-${id}`,
	) => {
		const source = rev.recordMemorySource({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			eventId,
			lineageId: eventId.startsWith("manual:") ? eventId.slice(7) : id,
			text,
			context: "User statement",
			assertedAt: at,
		});
		hindsight.facts.set(id, {
			text,
			document: source.id,
			at: at.toISOString(),
		});
		db.update(s.memorySourceRevisions)
			.set({
				state: "staged",
				nativeSubmitted: true,
				nativeAcknowledged: true,
				acknowledgedFactsJson: JSON.stringify([{ id, text }]),
			})
			.where(eq(s.memorySourceRevisions.id, source.id))
			.run();
		return source;
	};
	const actionId = randomUUID();
	const gardenAt = new Date("2026-11-01");
	db.insert(s.conversations)
		.values({ id: "garden-chat", userId: h.userId, title: "Garden" })
		.run();
	db.insert(s.messages)
		.values({
			id: "garden-message",
			conversationId: "garden-chat",
			role: "user",
			content: "Has a garden",
			createdAt: gardenAt,
		})
		.run();
	const garden = learned("garden", "Has a garden", gardenAt);
	db.update(s.memorySourceRevisions)
		.set({ conversationId: "garden-chat", messageId: "garden-message" })
		.where(eq(s.memorySourceRevisions.id, garden.id))
		.run();
	const edit = learned(
		"purple",
		"The kayak is purple",
		EDITED_AT,
		`manual:${actionId}`,
	);
	hindsight.observations = [
		{ id: "o-garden", text: "Has a garden", facts: ["garden"] },
		{ id: "o-kayak", text: "The kayak is purple", facts: ["purple"] },
	];
	const generation = publish([garden.id, edit.id]);
	db.insert(s.memoryActions)
		.values({
			id: actionId,
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			kind: "edit",
			requestId: randomUUID(),
			requestHash: "hash",
			rowId: "o-old",
			resultRowId: "o-kayak",
			text: "The kayak is purple",
			exclusionAcknowledged: true,
			createdAt: EDITED_AT,
			intentJson: JSON.stringify({
				request: {
					kind: "edit",
					ref: {
						scope: { kind: "personal" },
						generation: "before",
						rowId: "o-old",
					},
					text: "The kayak is purple",
					requestId: actionId,
				},
				before: "The kayak is green",
				sourceIds: [],
				facts: [],
				plan: { forget: [], replace: ["The kayak is purple"], preserve: [] },
				proposal: [],
				nativeFacts: [{ id: "purple", text: "The kayak is purple" }],
				addedSourceId: edit.id,
				outcome: "accepted",
				resultGeneration: generation,
				resultSupport: pub.memorySupportFingerprint([
					{ id: "purple", text: "The kayak is purple" },
				]),
				resultPresentation: pub.memoryPresentationFingerprint(
					"The kayak is purple",
					"The kayak is purple",
				),
			}),
		} as typeof s.memoryActions.$inferInsert)
		.run();

	/**
	 * The person says something: its chat is delivered, and Hindsight then
	 * holds the fact `id` and whatever `then` makes of the observations
	 * (default: one of its own).
	 */
	const say = async (id: string, text: string, at: Date, then?: () => void) => {
		const source = rev.recordMemorySource({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			eventId: `event-${id}`,
			lineageId: id,
			text,
			context: "User statement",
			assertedAt: at,
		});
		hindsight.learns.set(source.id, () => {
			hindsight.facts.set(id, {
				text,
				document: source.id,
				at: at.toISOString(),
			});
			if (then) then();
			else hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
		});
		const { row } = await jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			kind: "source",
			sourceId: source.id,
			requestId: `request-${id}`,
		});
		await drain();
		return { source, job: () => job(row.id) };
	};
	const job = (id: string) =>
		db
			.select()
			.from(s.memoryDeliveryJobs)
			.where(eq(s.memoryDeliveryJobs.id, id))
			.get();
	/** Runs every job until each succeeded or used up its tries. */
	const drain = async () => {
		for (let round = 0; round < 6; round++) {
			db.update(s.memoryDeliveryJobs)
				.set({ runAfter: null })
				.where(eq(s.memoryDeliveryJobs.status, "queued"))
				.run();
			await h.engine.drain(jobs.memoryDeliveryJob);
		}
	};
	/** The person deletes a chat; `then` is what Hindsight makes of what is left. */
	const forget = async (sourceId: string, then?: () => void) => {
		rev.revokeMemorySources(h.userId, [sourceId]);
		if (then) hindsight.learns.set(sourceId, then);
		else hindsight.learns.delete(sourceId);
		const { row } = await jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: bank.id,
			epoch: 0,
			kind: "source_cleanup",
			sourceId,
			requestId: `cleanup-${sourceId}`,
		});
		await drain();
		return () => job(row.id);
	};
	const shown = () =>
		pub
			.readPublishedMemory(h.userId, bank.id)
			.map((row) => row.text)
			.sort();
	const act = async (
		input:
			| { kind: "add"; text: string }
			| { kind: "remove"; rowId: string }
			| { kind: "edit"; rowId: string; text: string },
	) => {
		const actions = await import("./curation-actions");
		const generation = db.select().from(s.memoryBanks).get()?.generation;
		const requestId = randomUUID();
		const scope = { kind: "personal" as const };
		const ref = (rowId: string) => ({
			scope,
			generation: generation ?? "",
			rowId,
		});
		const { id } = await actions.submitMemoryAction(
			h.userId,
			input.kind === "add"
				? { kind: "add", scope, text: input.text, requestId }
				: input.kind === "edit"
					? {
							kind: "edit",
							ref: ref(input.rowId),
							text: input.text,
							requestId,
						}
					: { kind: "remove", ref: ref(input.rowId), requestId },
		);
		await drain();
		return actions.getMemoryOperation(h.userId, { id });
	};
	const threeUnrelatedChats = async () => {
		for (const [id, text] of [
			["maps", "Collects maps"],
			["tea", "Drinks green tea"],
			["chess", "Plays chess"],
		]) {
			const said = await say(id, text, NEWER);
			expect(said.job()).toMatchObject({
				status: "succeeded",
				errorCode: null,
			});
			expect(shown()).toContain(text);
		}
	};
	const answer = (judge: (payload: Payload, prompt: string) => unknown) =>
		model.mockImplementation(async (prompt, payload) =>
			judge(payload as Payload, prompt),
		);
	return {
		db,
		s,
		pub,
		bank,
		hindsight,
		model,
		answer,
		learned,
		publish,
		say,
		forget,
		shown,
		threeUnrelatedChats,
		act,
		joinNext,
		drain,
		fetcher,
		garden,
		edit,
	};
}

/** Whether every previous entry's words are still somewhere in what is shown. */
const keepsEverything = ({
	displayed_observations,
	previous_displayed_observations,
}: Payload) =>
	previous_displayed_observations.every((previous) =>
		displayed_observations.some((row) => row.text.includes(previous.text)),
	)
		? valid
		: refused;

describe("a memory the person edited, once Hindsight changed what shows it", () => {
	it("lets a deletion regroup it with other accepted facts, and goes on learning", async () => {
		const f = await setup();
		const chat = f.learned("oar", "Owns an oar", new Date("2026-11-02"));
		f.hindsight.observations.push({
			id: "o-oar",
			text: "Owns an oar",
			facts: ["oar"],
		});
		f.publish([chat.id]);
		await f.forget(chat.id, () => {
			f.hindsight.observations = [
				{
					id: "o-both",
					text: "Has a garden and a purple kayak",
					facts: ["garden", "purple"],
				},
			];
		});
		await f.threeUnrelatedChats();
		expect(f.shown()).toEqual([
			"Collects maps",
			"Drinks green tea",
			"Has a garden and a purple kayak",
			"Plays chess",
		]);
		expect(f.model).not.toHaveBeenCalled();
	});

	it("keeps showing it when Hindsight rewords it over the same evidence", async () => {
		const f = await setup();
		f.hindsight.observations[1] = {
			id: "o-rebuilt",
			text: "The kayak is green",
			facts: ["purple"],
		};
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
		expect(f.shown()).not.toContain("The kayak is green");
		expect(f.model).not.toHaveBeenCalled();
	});

	it("keeps showing it when a deletion leaves it without an observation, and a cleanup and later chats publish", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		const oar = f.learned("oar", "Owns an oar", new Date("2026-11-02"));
		const shed = f.learned("shed", "Owns a shed", new Date("2026-11-03"));
		f.hindsight.observations.push({
			id: "o-oar",
			text: "Owns an oar",
			facts: ["oar"],
		});
		f.publish([oar.id]);
		f.hindsight.observations.push({
			id: "o-shed",
			text: "Owns a shed and has a garden",
			facts: ["shed", "garden"],
		});
		f.hindsight.observations.splice(0, 1);
		f.publish([shed.id]);
		// The first deletion takes the kayak's only observation with it.
		await f.forget(oar.id, () => {
			f.hindsight.observations = f.hindsight.observations.filter(
				({ id }) => id !== "o-kayak",
			);
		});
		// The second uncovers the garden again, which its cleanup publishes.
		const cleanup = await f.forget(shed.id, () => {
			f.hindsight.observations.push({
				id: "o-garden",
				text: "Has a garden",
				facts: ["garden"],
			});
		});
		expect(cleanup()).toMatchObject({
			status: "succeeded",
			errorCode: null,
		});
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
		await f.threeUnrelatedChats();
		expect(f.shown()).toEqual([
			"Collects maps",
			"Drinks green tea",
			"Has a garden",
			"Plays chess",
			"The kayak is purple",
		]);
	});

	it("gives way to a newer chat that replaced it, once the check agrees", async () => {
		const f = await setup();
		f.answer(() => valid);
		const said = await f.say("blue", "The kayak is blue now", NEWER, () => {
			f.hindsight.observations = [
				f.hindsight.observations[0],
				{ id: "o-blue", text: "The kayak is blue", facts: ["blue"] },
			];
		});
		expect(said.job()).toMatchObject({
			status: "succeeded",
			errorCode: null,
		});
		expect(f.shown()).toEqual(["Has a garden", "The kayak is blue"]);
		await f.threeUnrelatedChats();
		expect(f.shown()).not.toContain("The kayak is purple");
	});

	it("learns a late chat that merged into it, once the check finds the edit still current", async () => {
		const f = await setup();
		f.answer((payload) => {
			expect(payload.new_assertion).toBeUndefined();
			expect(payload.older_assertion).toMatchObject({
				text: "The kayak is green",
			});
			return keepsEverything(payload);
		});
		const said = await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is purple; it was green before",
				facts: ["purple", "green"],
			};
		});
		expect(said.job()).toMatchObject({
			status: "succeeded",
			errorCode: null,
		});
		expect(f.model).toHaveBeenCalledTimes(1);
		expect(f.shown()).toEqual([
			"Has a garden",
			"The kayak is purple; it was green before",
		]);
	});

	it("counts a chat as late by when the person edited, not by the date of the facts the edit left", async () => {
		const f = await setup();
		// An edit that only takes something out keeps its facts' own dates.
		f.db
			.update(f.s.memoryActions)
			.set({ createdAt: new Date("2026-12-24T10:00:00Z") })
			.run();
		f.answer((payload) => {
			expect(payload.new_assertion).toBeUndefined();
			return keepsEverything(payload);
		});
		const said = await f.say("green", "The kayak is green", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is green",
				facts: ["purple", "green"],
			};
		});
		expect(said.job()?.errorCode).toBe("memory_dependency_check_rejected");
		expect(f.shown()).toContain("The kayak is purple");
	});

	it("refuses a late chat that contradicts it, and keeps showing it while others learn", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		const said = await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is green",
				facts: ["purple", "green"],
			};
		});
		expect(said.job()).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
		expect(f.shown()).not.toContain("The kayak is green");
	});

	it("still protects it from a second late chat after a first one joined it", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		const both = "The kayak is purple; it was green before";
		await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: both,
				facts: ["purple", "green"],
			};
		});
		expect(f.shown()).toContain(both);
		const second = await f.say("red", "The kayak is red", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is red",
				facts: ["purple", "green", "red"],
			};
		});
		expect(second.job()).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain(both);
		expect(f.shown()).not.toContain("The kayak is red");
	});

	it("refuses a new chat that contradicts it without support, and only that chat", async () => {
		const f = await setup();
		f.answer((payload) => {
			if (payload.new_assertion?.text === "Paddles in green water")
				expect(payload.older_assertion).toBeUndefined();
			return keepsEverything(payload);
		});
		const said = await f.say("water", "Paddles in green water", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is green",
				facts: ["purple", "water"],
			};
		});
		expect(said.job()).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
		expect(f.shown()).not.toContain("The kayak is green");
	});

	it("never refuses a chat for an edit its own facts do not touch", async () => {
		const f = await setup();
		f.answer(() => refused);
		f.hindsight.observations.splice(1, 1);
		await f.threeUnrelatedChats();
		// Refused with the missing edit, then nothing of its own left to check.
		expect(f.model).toHaveBeenCalledTimes(3);
		expect(f.shown()).toContain("The kayak is purple");
	});

	it("does not refuse the removal of another memory because Hindsight stopped citing it", async () => {
		const f = await setup();
		f.hindsight.observations.splice(1, 1);
		const removing: Array<{ id: string; text: string }> = [];
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Partial<Payload> & { edit_plan?: unknown };
			const [target] = removing;
			if (payload.displayed_observations) {
				const shown = payload.displayed_observations.map(({ text }) => text);
				return (payload.previous_displayed_observations ?? []).every(
					({ text }) => text === target.text || shown.includes(text),
				)
					? valid
					: refused;
			}
			if (!payload.edit_plan)
				return { forget: [target.text], replace: [], preserve: [] };
			return "proposed_facts" in payload
				? valid
				: { facts: [{ id: target.id, text: "" }] };
		});
		removing.unshift({ id: "garden", text: "Has a garden" });
		expect(await f.act({ kind: "remove", rowId: "o-garden" })).toMatchObject({
			status: "applied",
		});
		expect(f.shown()).toEqual(["The kayak is purple"]);
		// Removing the edit itself, shown without an observation, works too.
		removing.unshift({ id: "purple", text: "The kayak is purple" });
		expect(await f.act({ kind: "remove", rowId: "o-kayak" })).toMatchObject({
			status: "applied",
		});
		expect(f.shown()).toEqual([]);
	});

	it.each([true, false])(
		"can be edited again while Hindsight does not cite it (accepted: %s)",
		async (accepted) => {
			const f = await setup();
			f.hindsight.observations.splice(1, 1);
			f.model.mockImplementation(async (_prompt, input) => {
				const payload = input as Partial<Payload> & {
					edit_plan?: { replace: string[] };
				};
				if (!payload.edit_plan)
					return { forget: [], replace: ["orange"], preserve: [] };
				if (!("proposed_facts" in payload))
					return { facts: [{ id: "purple", text: "" }] };
				if (!payload.displayed_observations) return valid;
				return payload.edit_plan.replace.length
					? accepted
						? valid
						: refused
					: keepsEverything(payload as Payload);
			});
			const operation = await f.act({
				kind: "edit",
				rowId: "o-kayak",
				text: "The kayak is orange",
			});
			expect(operation).toMatchObject({
				status: accepted ? "applied" : "failed",
				cleanupPending: false,
			});
			expect(f.shown()).toEqual([
				"Has a garden",
				accepted ? "The kayak is orange" : "The kayak is purple",
			]);
			f.answer(keepsEverything);
			await f.threeUnrelatedChats();
			expect(f.shown()).toContain(
				accepted ? "The kayak is orange" : "The kayak is purple",
			);
		},
	);

	it("never shows it again from a fact the person removed", async () => {
		const f = await setup();
		f.hindsight.observations.splice(1, 1);
		f.db
			.insert(f.s.memoryRevocations)
			.values({
				id: randomUUID(),
				userId: h.userId,
				bankId: f.bank.id,
				epoch: 0,
				nativeFactId: "purple",
			})
			.run();
		await f.threeUnrelatedChats();
		expect(f.shown()).not.toContain("The kayak is purple");
	});

	it("lets the bank learn on after the person's own note is refused", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		f.joinNext("o-kayak", "The kayak is green");
		const operation = await f.act({ kind: "add", text: "Paints things green" });
		expect(operation).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
	});

	it("takes a note that can never publish out of Hindsight again", async () => {
		const f = await setup();
		f.hindsight.facts.set("ghost", {
			text: "Nobody accepted this",
			document: "unknown-document",
			at: NEWER.toISOString(),
		});
		f.hindsight.observations.push({
			id: "o-ghost",
			text: "Nobody accepted this",
			facts: ["ghost"],
		});
		const operation = await f.act({ kind: "add", text: "Paints things" });
		expect(operation).toMatchObject({
			status: "failed",
			errorCode: "memory_candidate_unaccepted",
		});
		expect([...f.hindsight.facts.keys()]).toEqual([
			"garden",
			"purple",
			"ghost",
		]);
	});
});

describe("an Edit whose attempt fails with a plain error", () => {
	/** Edits the kayak to orange; `atCheck` runs whenever its final check is asked. */
	async function editing(
		atCheck: (f: Awaited<ReturnType<typeof setup>>) => void,
		before?: (f: Awaited<ReturnType<typeof setup>>) => void,
	) {
		const f = await setup();
		before?.(f);
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Partial<Payload> & {
				edit_plan?: { replace: string[] };
			};
			if (!payload.edit_plan)
				return { forget: [], replace: ["orange"], preserve: [] };
			if (!("proposed_facts" in payload))
				return { facts: [{ id: "purple", text: "" }] };
			if (!payload.displayed_observations) return valid;
			if (!payload.edit_plan.replace.length)
				return keepsEverything(payload as Payload);
			atCheck(f);
			return valid;
		});
		return {
			f,
			operation: await f.act({
				kind: "edit",
				rowId: "o-kayak",
				text: "The kayak is orange",
			}),
		};
	}
	const moveOn = ({ db, s }: Awaited<ReturnType<typeof setup>>) => {
		const revision = db.select().from(s.memoryBanks).get()?.revision ?? 0;
		db.update(s.memoryBanks)
			.set({ revision: revision + 1 })
			.run();
	};

	it("tries again when only its snapshot was outdated", async () => {
		let failures = 1;
		const { f, operation } = await editing((f) => {
			if (failures-- > 0) moveOn(f);
		});
		expect(operation).toMatchObject({ status: "applied" });
		expect(f.shown()).toEqual(["Has a garden", "The kayak is orange"]);
	});

	it("is not judged on a withdrawn chat Hindsight still holds, nor shows it", async () => {
		const judged: string[] = [];
		const { f, operation } = await editing(
			(f) => {
				const [, payload] = f.model.mock.calls.at(-1) ?? [];
				judged.push(
					...(payload as Payload).displayed_observations.map(
						({ text }) => text,
					),
				);
			},
			(f) => {
				const oar = f.learned("oar", "Owns an oar", NEWER);
				f.hindsight.observations.push({
					id: "o-oar",
					text: "Owns an oar",
					facts: ["oar"],
				});
				f.db
					.update(f.s.memorySourceRevisions)
					.set({ state: "revoked" })
					.where(eq(f.s.memorySourceRevisions.id, oar.id))
					.run();
			},
		);
		expect(operation).toMatchObject({ status: "applied" });
		expect(judged).toEqual(["The kayak is orange"]);
		expect(f.shown()).toEqual(["Has a garden", "The kayak is orange"]);
	});

	it("puts the memory back once its tries are used up, so the bank learns on", async () => {
		const { f, operation } = await editing(moveOn);
		expect(operation).toMatchObject({
			status: "failed",
			errorCode: "memory_publication_stale",
			cleanupPending: false,
		});
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
		await f.threeUnrelatedChats();
	});

	it("leaves a Remove that met the same its Retry, and the memory hidden", async () => {
		const f = await setup();
		f.answer((payload) => {
			if (!("edit_plan" in payload))
				return {
					forget: ["The kayak is purple"],
					replace: [],
					preserve: [],
				};
			if (!("proposed_facts" in payload) && !payload.displayed_observations)
				return { facts: [{ id: "purple", text: "" }] };
			moveOn(f);
			return valid;
		});
		await f.act({ kind: "remove", rowId: "o-kayak" });
		const job = f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.all()
			.find(({ kind }) => kind === "action");
		expect(job).toMatchObject({
			status: "failed",
			errorCode: "memory_publication_stale",
			retryable: true,
		});
		expect(f.shown()).toEqual(["Has a garden"]);
	});

	it("records a listed code, never the error's own words", async () => {
		const { f, operation } = await editing(({ pub }) => {
			vi.spyOn(pub, "publishedEditResult").mockImplementation(() => {
				throw new Error("The kayak is orange, unexpectedly");
			});
		});
		expect(operation).toMatchObject({
			status: "failed",
			errorCode: "memory_preparation_failed",
		});
		const stored = f.db
			.select()
			.from(f.s.memoryActions)
			.all()
			.map(({ intentJson }) => JSON.parse(intentJson ?? "{}").rejectionCode);
		expect(stored).toContain("memory_preparation_failed");
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
	});
});

describe("a message the person edited and sent again", () => {
	const BEFORE = "Owns a green boat and a drum";
	const AFTER = "Owns a red boat and a drum";
	/** A chat whose messages reach Memory the way the app delivers them. */
	async function chatting() {
		const f = await setup();
		const chat = await import("./chat-delivery");
		const { deleteMessages } = await import("../messages");
		const jobs = await import("./delivery-job");
		f.db
			.insert(f.s.memoryControlIntervals)
			.values({
				id: randomUUID(),
				userId: h.userId,
				epoch: 0,
				enabled: true,
				startedAt: new Date(Date.now() - 60_000),
			})
			.run();
		f.db
			.insert(f.s.conversations)
			.values({ id: "boat-chat", userId: h.userId, title: "Boat" })
			.run();
		let sequence = 0;
		/** Writes a message, `replaces` being the one it edits, and queues its delivery. */
		const write = async (id: string, text: string, replaces?: string) => {
			if (replaces)
				await deleteMessages([replaces, `${replaces}-reply`], {
					editSourceMessageId: replaces,
				});
			const memoryAcceptance = chat.captureMemoryTurnAcceptance(
				h.userId,
				"boat-chat",
			);
			const createdAt = new Date(Date.now() + ++sequence * 10_000);
			for (const role of ["user", "assistant"] as const)
				f.db
					.insert(f.s.messages)
					.values({
						id: role === "user" ? id : `${id}-reply`,
						conversationId: "boat-chat",
						role,
						content: role === "user" ? text : "Understood.",
						messageSequence: sequence * 2 + (role === "user" ? 0 : 1),
						createdAt,
					})
					.run();
			await chat.deliverCompletedMemoryTurn({
				memoryAcceptance,
				userId: h.userId,
				conversationId: "boat-chat",
				userMessageId: id,
				assistantMessageId: `${id}-reply`,
				...(replaces && {
					turnOrigin: "edit_resend",
					editSourceMessageId: replaces,
				}),
			});
			const source = f.db
				.select()
				.from(f.s.memorySourceRevisions)
				.where(eq(f.s.memorySourceRevisions.messageId, id))
				.get();
			if (!source) throw Error("missing recorded source");
			const learn = () => {
				f.hindsight.learns.delete(source.id);
				f.hindsight.facts.set(id, {
					text,
					document: source.id,
					at: createdAt.toISOString(),
				});
				f.hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
			};
			f.hindsight.learns.set(source.id, learn);
			return { source, learn };
		};
		const jobOf = (sourceId: string, kind = "source") =>
			f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.all()
				.find((job) => job.sourceId === sourceId && job.kind === kind);
		const retryJob = async (id = "") => {
			await h.engine.retry(jobs.memoryDeliveryJob, id, { userId: h.userId });
			await f.drain();
		};
		const retry = (sourceId: string) => retryJob(jobOf(sourceId)?.id);
		/** What was sent to Hindsight for a chat. */
		const sent = (sourceId: string) =>
			f.fetcher.mock.calls.flatMap(([url, init]) =>
				String(url).endsWith("/memories") && init?.method === "POST"
					? JSON.parse(String(init.body))
							.items.filter(
								(item: { document_id: string }) =>
									item.document_id === sourceId,
							)
							.map((item: { content: string }) => item.content)
					: [],
			);
		return { f, write, jobOf, retry, retryJob, sent };
	}
	type Chatting = Awaited<ReturnType<typeof chatting>>;
	/** Another chat whose facts sit in Hindsight unpublished: the bank takes in no chat. */
	const block = async ({ f }: Chatting) => {
		const stuck = f.learned("stuck", "Has a kite", NEWER);
		f.hindsight.observations.push({
			id: "o-stuck",
			text: "Has a kite",
			facts: ["stuck"],
		});
		f.db
			.update(f.s.memorySourceRevisions)
			.set({ state: "pending", acknowledgedFactsJson: "[]" })
			.where(eq(f.s.memorySourceRevisions.id, stuck.id))
			.run();
		const jobs = await import("./delivery-job");
		const { row } = await jobs.enqueueMemoryDelivery({
			userId: h.userId,
			bankId: f.bank.id,
			epoch: 0,
			kind: "source",
			sourceId: stuck.id,
			requestId: "request-stuck",
		});
		f.db
			.update(f.s.memoryDeliveryJobs)
			.set({
				status: "failed",
				errorCode: "memory_preparation_failed",
				startedAt: new Date(),
			})
			.where(eq(f.s.memoryDeliveryJobs.id, row.id))
			.run();
		return () => {
			f.hindsight.facts.delete("stuck");
			f.hindsight.observations = f.hindsight.observations.filter(
				({ id }) => id !== "o-stuck",
			);
		};
	};

	it("is learned when its first version reached Hindsight but was never accepted", async () => {
		const c = await chatting();
		const first = await c.write("first", BEFORE);
		// Its delivery ended after Hindsight had learned it.
		first.learn();
		c.f.db
			.update(c.f.s.memorySourceRevisions)
			.set({ nativeSubmitted: true, nativeAcknowledged: true })
			.where(eq(c.f.s.memorySourceRevisions.id, first.source.id))
			.run();
		c.f.db
			.update(c.f.s.memoryDeliveryJobs)
			.set({ status: "failed", errorCode: "memory_preparation_failed" })
			.where(eq(c.f.s.memoryDeliveryJobs.sourceId, first.source.id))
			.run();
		c.f.answer(() => ({ forget: [], replace: [AFTER], preserve: [] }));

		const second = await c.write("second", AFTER, "first");
		await c.f.drain();
		expect(c.jobOf(second.source.id)).toMatchObject({
			status: "succeeded",
			errorCode: null,
		});
		expect(c.f.shown()).toEqual(["Has a garden", AFTER, "The kayak is purple"]);
		expect(c.f.hindsight.facts.has("first")).toBe(false);
		// Whole, not as a change to a message nobody learned.
		expect(c.sent(second.source.id)).toEqual([AFTER]);
	});

	it.each([
		["changed", AFTER],
		["unchanged", BEFORE],
	])(
		"is learned on a retry after its first version was cleaned up before it was ever sent (%s)",
		async (_name, text) => {
			const c = await chatting();
			const first = await c.write("first", BEFORE);
			await c.f.drain();
			expect(c.f.shown()).toContain(BEFORE);

			const unblock = await block(c);
			const second = await c.write("second", text, "first");
			await c.f.drain();
			expect(c.jobOf(second.source.id)).toMatchObject({
				status: "failed",
				errorCode: "memory_bank_unpublished_facts",
			});
			expect(c.sent(second.source.id)).toEqual([]);
			unblock();
			const cleanup = c.jobOf(first.source.id, "source_cleanup");
			if (cleanup?.status === "failed") await c.retryJob(cleanup.id);
			expect(c.jobOf(first.source.id, "source_cleanup")?.status).toBe(
				"succeeded",
			);
			expect(c.f.hindsight.facts.has("first")).toBe(false);

			await c.retry(second.source.id);
			expect(c.jobOf(second.source.id)).toMatchObject({
				status: "succeeded",
				errorCode: null,
			});
			expect(c.sent(second.source.id)).toEqual([text]);
			expect(c.f.shown()).toEqual(
				["Has a garden", text, "The kayak is purple"].sort(),
			);
		},
	);

	it("is not learned whole when the person removed a memory of its first version", async () => {
		const c = await chatting();
		const first = await c.write("first", BEFORE);
		await c.f.drain();
		c.f.answer((payload) => {
			if (!("edit_plan" in payload))
				return { forget: [BEFORE], replace: [], preserve: [] };
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: { facts: [{ id: "first", text: "" }] };
		});
		expect(await c.f.act({ kind: "remove", rowId: "o-first" })).toMatchObject({
			status: "applied",
		});
		expect(c.f.shown()).not.toContain(BEFORE);

		const unblock = await block(c);
		const second = await c.write("second", AFTER, "first");
		await c.f.drain();
		unblock();
		const cleanup = c.jobOf(first.source.id, "source_cleanup");
		if (cleanup?.status === "failed") await c.retryJob(cleanup.id);
		expect(c.jobOf(first.source.id, "source_cleanup")?.status).toBe(
			"succeeded",
		);
		await c.retry(second.source.id);
		expect(c.jobOf(second.source.id)).toMatchObject({
			status: "failed",
			errorCode: "memory_predecessor_invalid",
		});
		expect(c.sent(second.source.id)).toEqual([]);
		expect(c.f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
	});

	it("is learned whole when it was edited twice before anything was sent, and leaves with its message", async () => {
		const c = await chatting();
		await c.write("first", BEFORE);
		await c.f.drain();
		await c.write("second", "Owns a blue boat and a drum", "first");
		const third = await c.write("third", AFTER, "second");
		await c.f.drain();
		expect(c.jobOf(third.source.id)?.status).toBe("succeeded");
		expect(c.sent(third.source.id)).toEqual([AFTER]);
		expect(c.f.shown()).toEqual(["Has a garden", AFTER, "The kayak is purple"]);

		const { deleteMessages } = await import("../messages");
		await deleteMessages(["third"]);
		expect(c.f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
		await c.f.drain();
		expect([...c.f.hindsight.facts.keys()]).toEqual(["garden", "purple"]);
	});
});
