import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

/** What may be accepted of a message that is learned again (`relearned-facts.ts`). */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-relearned-facts");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.doUnmock("./relearned-facts");
	vi.restoreAllMocks();
	h.cleanup();
});

const OWN = "memory_edit_readback_mismatch";
const versionsOf = (c: SteadyAccount, messageId: string) =>
	c.f.db
		.select()
		.from(c.f.s.memorySourceRevisions)
		.where(eq(c.f.s.memorySourceRevisions.messageId, messageId))
		.all();
const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()].flatMap(({ text }) => c.valuesIn(text));
const actionOf = (c: SteadyAccount, id: string | null) => {
	const row = c.f.db
		.select()
		.from(c.f.s.memoryActions)
		.where(eq(c.f.s.memoryActions.id, id ?? ""))
		.get();
	return row && { row, intent: JSON.parse(row.intentJson ?? "{}") };
};
/** Each call of a running action, to Hindsight or the judge, before it is made. */
function eachCall(
	c: SteadyAccount,
	then: (call: { actionId: string; path: string; method: string }) => unknown,
) {
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const job = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find(({ status }) => status === "running");
		if (job?.actionId)
			await then({
				actionId: job.actionId,
				path: String(url),
				method: init?.method ?? "GET",
			});
		return native?.(url, init) ?? new Response("{}");
	});
}

it("does not go by an older version once the person removed all the newest said", async () => {
	const c = await steadyAccount(h);
	await c.send("first", ["mug", "bell"]);
	await c.send("second", ["vase"]);
	const native = c.f.fetcher.getMockImplementation();
	// Hindsight words it anew the first time it is learned again.
	let reworded = false;
	c.f.fetcher.mockImplementation(async (url, init) => {
		const response = (await native?.(url, init)) ?? new Response("{}");
		if (
			!reworded &&
			init?.method === "POST" &&
			String(url).endsWith("/memories")
		)
			for (const [id, fact] of c.f.hindsight.facts) {
				if (fact.text !== "Owns a vase" || fact.document === secondId) continue;
				reworded = true;
				fact.text = "There is a vase among their things";
				for (const row of c.f.hindsight.observations)
					if (row.facts.includes(id)) row.text = fact.text;
			}
		return response;
	});
	const secondId = versionsOf(c, "second")[0].id;
	await c.change("remove", "mug");
	await c.wait();
	expect(reworded).toBe(true);
	expect(c.page()).toEqual(["bell", "vase"]);
	await c.change("remove", "vase");
	await c.wait();
	expect(c.page()).toEqual(["bell"]);
	const versions = versionsOf(c, "second").length;
	await c.change("remove", "bell");
	await c.wait();
	expect(versionsOf(c, "second").length).toBeGreaterThan(versions);
	expect(c.page()).toEqual([]);
	expect(inHindsight(c)).not.toContain("vase");
});

describe("a changed message that says again what it had said", () => {
	it.each([true, false])(
		"is not refused for leaving out what the person took away (removed: %s)",
		async (removed) => {
			const c = await steadyAccount(h);
			await c.send("first", ["mug", "drum"]);
			if (removed) await c.change("remove", "drum");
			/** Whether each check of the change was told so. */
			const told: boolean[] = [];
			const judged = c.f.model.getMockImplementation();
			c.f.model.mockImplementation(async (prompt, input) => {
				const payload = input as {
					original_facts?: unknown;
					proposed_facts?: Array<{ text: string }>;
				};
				if (payload.original_facts && payload.proposed_facts) {
					told.push(prompt.includes("was taken away by the person"));
					// Both messages say it, and no fact does.
					const said = payload.proposed_facts.flatMap(({ text }) =>
						c.valuesIn(text),
					);
					if (!told.at(-1) && !["mug", "drum"].every((v) => said.includes(v)))
						return { valid: false, issues: ["missing"] };
				}
				return judged?.(prompt, input);
			});
			await c.send("again", ["drum", "mug", "bell"], "first");
			expect(c.jobs()).toEqual([]);
			expect(told.length).toBeGreaterThan(1);
			expect(new Set(told)).toEqual(new Set([removed]));
			expect(c.page()).toEqual(
				removed ? ["bell", "mug"] : ["bell", "drum", "mug"],
			);
		},
	);
});

describe("a changed message that says nothing else of the person", () => {
	/** Every question of the change, by what it asks. */
	async function changed(said: string[]) {
		const c = await steadyAccount(h);
		await c.send("first", ["mug", "drum"]);
		const asked: Array<{ prompt: string; about: string }> = [];
		const judged = c.f.model.getMockImplementation();
		c.f.model.mockImplementation(async (prompt, input) => {
			const payload = input as Record<string, unknown>;
			asked.push({
				prompt,
				about: payload.facts
					? "facts"
					: payload.displayed_observations
						? "page"
						: payload.proposed_facts
							? "result"
							: "plan",
			});
			return judged?.(prompt, input);
		});
		await c.send("again", said, "first");
		return { c, asked };
	}

	it("keeps its facts as they are without asking, when no word is gone", async () => {
		const { c, asked } = await changed(["mug, by the way", "drum"]);
		expect(asked.map(({ about }) => about)).toEqual(["plan", "page"]);
		expect(c.jobs()).toEqual([]);
		expect(c.page()).toEqual(["drum", "mug"]);
	});

	it("is asked about by what it says of the person, at every step", async () => {
		const { c, asked } = await changed(["drum", "mug, any tips"]);
		expect(asked.map(({ about }) => about)).toEqual([
			"plan",
			"facts",
			"result",
			"page",
		]);
		for (const { prompt } of asked)
			expect(prompt).toContain("How something is said is no information");
		expect(c.jobs()).toEqual([]);
		expect(c.page()).toEqual(["drum", "mug"]);
	});
});

describe("a draft of another Remove that a way out deletes", () => {
	it("is learned anew by its owner, not accepted as saying nothing", async () => {
		const { NativeMemoryError } = await import("./contracts");
		const publication = await import("./publication");
		const c = await steadyAccount(h);
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		await c.send("third", ["drum"]);
		let first = "";
		let second = "";
		let cleared = false;
		let calls = 0;
		/** Whether the second Remove knows it has learned the message again. */
		const hasLearned = (is: "queued" | "running") =>
			c.f.db
				.select()
				.from(c.f.s.memoryDeliveryJobs)
				.all()
				.some(
					({ actionId, status, checkpoint }) =>
						actionId === second &&
						status === is &&
						checkpoint?.includes("submittedContext"),
				) &&
			versionsOf(c, "second").some(
				({ eventId, acknowledgedFactsJson }) =>
					eventId.startsWith("dependency:") && acknowledgedFactsJson !== "[]",
			);
		eachCall(c, ({ actionId, path, method }) => {
			first ||= actionId;
			if (actionId !== first) second ||= actionId;
			if (actionId === first) {
				if (!actionOf(c, first)?.intent.wayOut) {
					// Never ends as it was meant.
					if (++calls > 5) throw new NativeMemoryError(OWN, false);
				} else if (!cleared && !hasLearned("queued"))
					throw new NativeMemoryError("native_unavailable", true);
				return;
			}
			if (
				!cleared &&
				method === "GET" &&
				path.includes("/memories/list") &&
				hasLearned("running")
			)
				throw new NativeMemoryError("native_consolidation_incomplete", true);
		});
		// The way out has deleted all, and does not get to end the Remove before
		// the other one is done.
		const publish = publication.publishNativeSnapshot;
		vi.spyOn(publication, "publishNativeSnapshot").mockImplementation(
			(tx, input) => {
				if (
					input.ownActionId === first &&
					actionOf(c, second)?.row.cleanupPending !== false
				) {
					cleared = true;
					throw new NativeMemoryError("native_unavailable", true);
				}
				return publish(tx, input);
			},
		);
		await c.change("remove", "lamp");
		await c.change("remove", "mug");
		await c.wait();
		await c.wait();
		expect(cleared).toBe(true);
		expect(
			versionsOf(c, "second").filter(
				({ acceptedGeneration, acknowledgedFactsJson }) =>
					acceptedGeneration && acknowledgedFactsJson === "[]",
			),
		).toEqual([]);
		expect(c.page()).toEqual(["drum", "vase"]);
		expect(inHindsight(c)).not.toContain("lamp");
	});
});

describe("a message a page change rests on reaches acceptance", () => {
	/** "lamp" was removed from the message, and a new version of it waits to be accepted. */
	async function staged() {
		const { memoryTextHash } = await import("./revisions");
		const c = await steadyAccount(h);
		await c.send("first", ["mug", "vase"]);
		await c.send("second", ["lamp", "drum"]);
		await c.change("remove", "lamp");
		const [said] = versionsOf(c, "second");
		const { recordMemorySource } = await import("./revisions");
		const again = recordMemorySource({
			userId: said.userId,
			bankId: said.bankId,
			epoch: said.epoch,
			eventId: "message:second:again",
			lineageId: said.lineageId,
			text: said.text,
			context: said.context,
			assertedAt: said.assertedAt,
			conversationId: said.conversationId,
			messageId: said.messageId,
			predecessorSourceId: said.id,
		});
		const facts = [
			{ id: "again-1", text: "Owns a drum" },
			{ id: "again-2", text: "There is a lamp among their things" },
		];
		const stage = (letIn?: unknown) =>
			c.f.db
				.update(c.f.s.memorySourceRevisions)
				.set({
					state: "staged",
					nativeSubmitted: true,
					nativeAcknowledged: true,
					acknowledgedFactsJson: JSON.stringify(facts),
					context: JSON.stringify({ relearnedFactsLetIn: letIn }),
				})
				.where(eq(c.f.s.memorySourceRevisions.id, again.id))
				.run();
		stage();
		const publication = await import("./publication");
		const accept = (how: "published" | "kept") => {
			const bank = c.f.db.select().from(c.f.s.memoryBanks).get();
			const input = {
				userId: h.userId,
				bankId: c.f.bank.id,
				epoch: bank?.epoch ?? 0,
				expectedRevision: bank?.revision ?? -1,
				sourceIds: [again.id],
			};
			c.f.db.transaction((tx) => {
				if (how === "kept") publication.keepPublishedGeneration(tx, input);
				else
					publication.publishNativeSnapshot(tx, {
						...input,
						memories: [
							...[...c.f.hindsight.facts].map(([id, { text, document }]) => ({
								id,
								text,
								fact_type: "world",
								consolidated_at: "2026-12-22T00:00:00Z",
								document_id: document,
							})),
							...facts.map((fact) => ({
								...fact,
								fact_type: "world",
								consolidated_at: "2026-12-22T00:00:00Z",
								document_id: again.id,
							})),
						],
					});
			});
		};
		const change = c.f.db
			.select()
			.from(c.f.s.memoryActions)
			.all()
			.find(({ kind }) => kind === "remove");
		return { c, accept, stage, facts, change, again, memoryTextHash };
	}

	it.each(["published", "kept"] as const)(
		"%s without having been asked about: refused",
		async (how) => {
			const { c, accept, again } = await staged();
			expect(() => accept(how)).toThrow("memory_relearned_fact_unasked");
			expect(
				versionsOf(c, "second").find(({ id }) => id === again.id)?.state,
			).toBe("staged");
			expect(c.page()).toEqual(["drum", "mug", "vase"]);
		},
	);

	it("with another fact than those let in, or asked before the change: refused", async () => {
		const { accept, stage, facts, change, memoryTextHash } = await staged();
		const letIn = facts.map(({ id, text }) => [id, memoryTextHash(text)]);
		const asked = { changes: [change?.id], facts: letIn };
		stage({ ...asked, facts: letIn.slice(0, 1) });
		expect(() => accept("kept")).toThrow("memory_relearned_fact_unasked");
		stage({ ...asked, facts: [letIn[0], ["again-2", "other words"]] });
		expect(() => accept("kept")).toThrow("memory_relearned_fact_unasked");
		stage({ ...asked, changes: [] });
		expect(() => accept("kept")).toThrow("memory_relearned_fact_unasked");
		stage(asked);
		expect(() => accept("kept")).not.toThrow();
	});
});

describe.each(["ask", "accepted_words_only"] as const)(
	"in words nobody accepted before, by the rule %s",
	(rule) => {
		/** "lamp" removed from the second message, and Hindsight words anew what it learns again. */
		const reworded = async () => {
			vi.doMock("./relearned-facts", async (original) => ({
				...(await original<typeof import("./relearned-facts")>()),
				RELEARNED_FACTS: rule,
			}));
			const c = await steadyAccount(h);
			await c.send("first", ["mug", "bell"]);
			await c.send("second", ["lamp", "vase"]);
			await c.change("remove", "lamp");
			const asked: string[][] = [];
			const judge = c.f.model.getMockImplementation();
			c.f.model.mockImplementation(async (prompt, payload) => {
				const { still_remembered, proposed_facts } = payload as {
					still_remembered?: string[];
					proposed_facts?: Array<{ text: string }>;
				};
				if (still_remembered)
					asked.push((proposed_facts ?? []).map(({ text }) => text));
				return judge?.(prompt, payload);
			});
			const native = c.f.fetcher.getMockImplementation();
			c.f.fetcher.mockImplementation(async (url, init) => {
				const before = new Set(c.f.hindsight.facts.keys());
				const response = (await native?.(url, init)) ?? new Response("{}");
				if (init?.method !== "POST" || !String(url).endsWith("/memories"))
					return response;
				for (const [id, fact] of c.f.hindsight.facts) {
					if (before.has(id)) continue;
					const was = fact.text;
					fact.text = was.replace(
						/Owns a (\w+)/g,
						"There is a $1 among their things",
					);
					for (const row of c.f.hindsight.observations)
						if (row.facts.includes(id)) row.text = fact.text;
				}
				return response;
			});
			return { c, asked };
		};

		it("what an unchanged message says", async () => {
			const { c, asked } = await reworded();
			await c.change("remove", "mug");
			await c.wait();
			expect(inHindsight(c)).not.toContain("lamp");
			if (rule === "ask") {
				expect(asked.flat().join()).toContain("vase");
				expect(c.page()).toEqual(["bell", "vase"]);
			} else {
				expect(asked).toEqual([]);
				expect(c.page()).toEqual(["bell"]);
				await c.send("later", ["vase"]);
				expect(c.page()).toEqual(["bell", "vase"]);
			}
		});

		it("what is new in a message the person changed", async () => {
			const { c, asked } = await reworded();
			await c.send("second-now", ["lamp", "vase", "drum"], "second");
			await c.wait();
			expect(asked.flat().join()).toContain("drum");
			expect(inHindsight(c)).not.toContain("lamp");
			expect(c.page()).toEqual(["bell", "drum", "mug", "vase"]);
		});
	},
);
