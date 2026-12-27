import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	editedMemoryChat,
	keepsEverything,
	LATE,
	NEWER,
	type Payload,
	refused,
	valid,
} from "./testing/edited-memory";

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

const setup = () => editedMemory(h);
const chatting = () => editedMemoryChat(h);

describe("a memory the person edited, once Hindsight changed what shows it", () => {
	it.each([
		"Has a garden and a purple kayak",
		"Has a garden, and the kayak is green",
	])(
		"shows it apart from an older fact a deletion regrouped it with, and goes on learning (%s)",
		async (text) => {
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
						text,
						facts: ["garden", "purple"],
					},
				];
			});
			await f.threeUnrelatedChats();
			expect(f.shown()).toEqual([
				"Collects maps",
				"Drinks green tea",
				"Has a garden",
				"Plays chess",
				"The kayak is purple",
			]);
			expect(f.model).not.toHaveBeenCalled();
		},
	);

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

	it("goes on showing it as the person wrote it when a late chat merged into it, whose old value is never shown", async () => {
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
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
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
		expect(said.job()).toMatchObject({ status: "succeeded", errorCode: null });
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
	});

	it("never shows what a late chat says against it, and learns that chat and others", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		const said = await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is green",
				facts: ["purple", "green"],
			};
		});
		expect(said.job()).toMatchObject({ status: "succeeded", errorCode: null });
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
		expect(f.shown()).not.toContain("The kayak is green");
	});

	it("still protects it from a second late chat after a first one joined it", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		const page = ["Has a garden", "The kayak is purple"];
		await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is purple; it was green before",
				facts: ["purple", "green"],
			};
		});
		expect(f.shown()).toEqual(page);
		const second = await f.say("red", "The kayak is red", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is red",
				facts: ["purple", "green", "red"],
			};
		});
		expect(second.job()).toMatchObject({ status: "succeeded" });
		expect(f.shown()).toEqual(page);
		await f.threeUnrelatedChats();
		expect(f.shown()).toEqual(expect.arrayContaining(page));
		expect(f.shown()).not.toContain("The kayak is red");
	});

	it("learns a new chat beside it, not the wording Hindsight joined the two in", async () => {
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
		expect(said.job()).toMatchObject({ status: "succeeded" });
		expect(f.shown()).toEqual([
			"Has a garden",
			"Paddles in green water",
			"The kayak is purple",
		]);
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
		expect(f.shown()).not.toContain("The kayak is green");
	});

	it("never refuses a chat for an edit its own facts do not touch", async () => {
		const f = await setup();
		f.answer(() => refused);
		f.hindsight.observations.splice(1, 1);
		await f.threeUnrelatedChats();
		// Asked once: Hindsight stopped citing it as the first of them arrived.
		expect(f.model).toHaveBeenCalledTimes(1);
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

	it("adds the person's own note beside it, not the wording Hindsight joined the two in", async () => {
		const f = await setup();
		f.answer(keepsEverything);
		f.joinNext("o-kayak", "The kayak is green");
		const operation = await f.act({ kind: "add", text: "Paints things green" });
		expect(operation).toMatchObject({ status: "applied", errorCode: null });
		expect(f.shown()).toEqual([
			"Has a garden",
			"Paints things green",
			"The kayak is purple",
		]);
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

	it("cannot be started again while another Edit is half done, so neither holds the other", async () => {
		const f = await setup();
		const jobs = await import("./delivery-job");
		let model: "down" | "refuses" | "agrees" = "down";
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Partial<Payload> & { facts?: { id: string }[] };
			if (model === "down") throw Error("down");
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["new"], preserve: [] };
			if (payload.facts)
				return { facts: payload.facts.map(({ id }) => ({ id, text: "" })) };
			return payload.displayed_observations && model === "refuses"
				? refused
				: valid;
		});
		const edit = async (rowId: string, text: string) =>
			(await f.act({ kind: "edit", rowId, text }))?.id;
		const retry = async (actionId?: string) => {
			const job = () =>
				f.db
					.select()
					.from(f.s.memoryDeliveryJobs)
					.all()
					.find((row) => row.actionId === actionId);
			await h.engine.retry(jobs.memoryDeliveryJob, job()?.id ?? "", {
				userId: h.userId,
			});
			await f.drain();
			return job();
		};
		const garden = await edit("o-garden", "Has a terrace");
		model = "refuses";
		const kayak = await edit("o-kayak", "The kayak is orange");
		model = "agrees";
		expect(await retry(garden)).toMatchObject({
			status: "failed",
			errorCode: "memory_curation_publication_held",
		});
		await retry(kayak);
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

	it.each([
		["", { nativeSubmitted: true, nativeAcknowledged: true }],
		[
			", and was to be sent again",
			{
				nativeSubmitted: false,
				context: JSON.stringify({
					messages: [],
					nativeRetainResentFrom: "older",
				}),
			},
		],
	])(
		"is learned when its first version reached Hindsight but was never accepted%s",
		async (_name, sent) => {
			const c = await chatting();
			const first = await c.write("first", BEFORE);
			// Its delivery ended after Hindsight had learned it.
			first.learn();
			c.f.db
				.update(c.f.s.memorySourceRevisions)
				.set(sent)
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
			expect(c.f.shown()).toEqual([
				"Has a garden",
				AFTER,
				"The kayak is purple",
			]);
			expect(c.f.hindsight.facts.has("first")).toBe(false);
			// Whole, not as a change to a message nobody learned.
			expect(c.sent(second.source.id)).toEqual([AFTER]);
			// And after the first is gone: Hindsight would merge the two.
			const calls = c.f.fetcher.mock.calls.map(([url, init]) => [
				init?.method,
				String(url),
				String(init?.body),
			]);
			const deleted = calls.findIndex(
				([method, url]) =>
					method === "DELETE" && url?.endsWith(first.source.id),
			);
			const sentAt = calls.findIndex(
				([method, url, body]) =>
					method === "POST" &&
					url?.endsWith("/memories") &&
					body?.includes(second.source.id),
			);
			expect(deleted).toBeGreaterThan(-1);
			expect(deleted).toBeLessThan(sentAt);
		},
	);

	// Its row says it was not sent, since it is to be sent again; Hindsight still
	// has the text, and no cleanup of a version sent again comes later.
	it.each([
		["the first version, sent again unchanged", false, BEFORE],
		["a changed version, sent again unchanged", true, AFTER],
		["a changed version, changed once more", true, "Owns a drum"],
	])(
		"takes out of Hindsight what was to be sent again: %s",
		async (_name, accepted, text) => {
			const c = await chatting();
			const first = await c.write("first", BEFORE);
			if (accepted) await c.f.drain();
			const waiting = accepted
				? await c.write("second", AFTER, "first")
				: first;
			c.f.db
				.update(c.f.s.memorySourceRevisions)
				.set({
					nativeSubmitted: false,
					context: JSON.stringify({
						messages: [],
						nativeRetainResentFrom: "older",
					}),
				})
				.where(eq(c.f.s.memorySourceRevisions.id, waiting.source.id))
				.run();
			c.f.db
				.update(c.f.s.memoryDeliveryJobs)
				.set({ status: "failed", errorCode: "native_retain_failed" })
				.where(eq(c.f.s.memoryDeliveryJobs.sourceId, waiting.source.id))
				.run();
			c.f.answer(() => ({ forget: [BEFORE], replace: [text], preserve: [] }));
			const last = await c.write("last", text, accepted ? "second" : "first");
			await c.f.drain();
			expect(c.jobOf(last.source.id)).toMatchObject({ status: "succeeded" });
			expect(
				c.f.fetcher.mock.calls.filter(
					([url, init]) =>
						init?.method === "DELETE" &&
						String(url).endsWith(waiting.source.id),
				),
			).not.toEqual([]);
		},
	);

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

	it("is learned without what the person removed from its first version", async () => {
		const c = await chatting();
		const first = await c.write("first", BEFORE);
		await c.f.drain();
		c.f.answer((payload) => {
			if (!("edit_plan" in payload))
				return { forget: [BEFORE], replace: [], preserve: [] };
			// "Whether it repeats what they removed" too: AFTER does not.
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
			status: "succeeded",
			errorCode: null,
		});
		expect(c.f.shown()).toEqual(["Has a garden", AFTER, "The kayak is purple"]);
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
