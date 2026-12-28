import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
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
 * What the page keeps when chats, resends, deletions and actions meet in the
 * queue and Hindsight groups their facts another way (`acceptedView`).
 * `accepted-view.random.integration.test.ts` looks for the sequences nobody
 * thought of.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-view");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

type Edited = Awaited<ReturnType<typeof editedMemory>>;
const BEFORE = "Owns a green boat and a drum";
const AFTER = "Owns a red boat and a drum";
const BOAT = "Owns a boat";

/** A model that lets a changed message take its earlier version's facts away. */
const editsMessages = ({ f }: Awaited<ReturnType<typeof editedMemoryChat>>) =>
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Record<string, unknown>;
		if (!("edit_plan" in payload))
			return { forget: [], replace: ["boat"], preserve: [] };
		if ("proposed_facts" in payload || "displayed_observations" in payload)
			return valid;
		return {
			facts: ((payload.facts ?? []) as Array<{ id: string }>).map(({ id }) => ({
				id,
				text: "",
			})),
		};
	});

describe("a message sent again while other chats publish", () => {
	it.each([0, 1, 2])(
		"keeps its memory when nothing in it changed (%s others)",
		async (others) => {
			const c = await editedMemoryChat(h);
			await c.write("first", BEFORE);
			await c.f.drain();
			expect(c.f.shown()).toContain(BEFORE);
			for (const [id, text] of [
				["maps", "Collects maps"],
				["tea", "Drinks green tea"],
			].slice(0, others))
				await c.f.say(id, text, NEWER, undefined, true);
			const second = await c.write("second", BEFORE, "first");
			await c.f.drain();
			expect(c.jobOf(second.source.id)).toMatchObject({ status: "succeeded" });
			expect(c.f.shown()).toContain(BEFORE);
		},
	);
	it("keeps what it added once when Hindsight says nothing of it any more", async () => {
		const c = await editedMemoryChat(h);
		const { hindsight } = c.f;
		// The changed message adds something and takes nothing away.
		c.f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["maps"], preserve: ["boat"] };
			if ("proposed_facts" in payload || "displayed_observations" in payload)
				return valid;
			return {
				facts: (
					(payload.facts ?? []) as Array<{ id: string; text: string }>
				).map(({ id, text }) => ({ id, text })),
			};
		});
		await c.write("first", BOAT);
		await c.f.drain();
		const both = `${BOAT}. Collects maps`;
		const second = await c.write("second", both, "first");
		hindsight.learns.set(second.source.id, () => {
			hindsight.learns.delete(second.source.id);
			hindsight.facts.set("second", {
				text: "Collects maps",
				document: second.source.id,
				at: second.source.assertedAt.toISOString(),
			});
			hindsight.observations.push({
				id: "o-second",
				text: "Collects maps",
				facts: ["second"],
			});
		});
		await c.f.drain();
		expect(c.f.shown()).toEqual(
			expect.arrayContaining([BOAT, "Collects maps"]),
		);
		// Another chat publishes while the message is withdrawn, and Hindsight
		// writes what is left of it anew.
		await c.f.say(
			"tea",
			"Drinks green tea",
			NEWER,
			() => {
				hindsight.observations = [
					...hindsight.observations.filter(
						({ facts }) =>
							!facts.includes("first") && !facts.includes("second"),
					),
					{
						id: "o-tea",
						text: `${BOAT}; Drinks green tea`,
						facts: ["first", "tea"],
					},
				];
			},
			true,
		);
		const third = await c.write("third", both, "second");
		hindsight.learns.set(third.source.id, () => {
			for (const row of hindsight.observations)
				if (row.id === "o-tea") row.text = `Drinks green tea; ${BOAT}`;
		});
		await c.f.drain();
		expect(c.jobOf(third.source.id)).toMatchObject({ status: "succeeded" });
		expect(c.f.shown().join("; ")).toContain("Collects maps");
	});
	it.each([0, 1, 2])(
		"is learned when an edited message changes once more (%s others)",
		async (others) => {
			const c = await editedMemoryChat(h);
			editsMessages(c);
			await c.write("first", BEFORE);
			await c.f.drain();
			await c.write("second", AFTER, "first");
			await c.f.drain();
			expect(c.f.shown()).toContain(AFTER);
			for (const [id, text] of [
				["maps", "Collects maps"],
				["tea", "Drinks green tea"],
			].slice(0, others))
				await c.f.say(id, text, NEWER, undefined, true);
			const third = await c.write(
				"third",
				"Owns a blue boat and a drum",
				"second",
			);
			await c.f.drain();
			expect(c.jobOf(third.source.id)).toMatchObject({ status: "succeeded" });
		},
	);
});

it("keeps what a changed message left as it was when the person edits what it changed", async () => {
	const c = await editedMemoryChat(h);
	const { f } = c;
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Record<string, unknown>;
		if (!("edit_plan" in payload))
			return { forget: ["flute"], replace: ["tent"], preserve: [] };
		if ("proposed_facts" in payload || "displayed_observations" in payload)
			return valid;
		return {
			facts: ((payload.facts ?? []) as Array<{ id: string; text: string }>).map(
				({ id, text }) => ({ id, text: text.includes("dory") ? text : "" }),
			),
		};
	});
	const learns = (source: { id: string }, texts: Record<string, string>) =>
		f.hindsight.learns.set(source.id, () => {
			f.hindsight.learns.delete(source.id);
			for (const [id, text] of Object.entries(texts)) {
				f.hindsight.facts.set(id, {
					text,
					document: source.id,
					at: new Date().toISOString(),
				});
				f.hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
			}
		});
	const first = await c.write("first", "Owns a dory and a flute");
	learns(first.source, { dory: "Owns a dory", flute: "Owns a flute" });
	await f.drain();
	const second = await c.write(
		"second",
		"Owns a dory. The tent is red",
		"first",
	);
	learns(second.source, { tent: "The tent is red" });
	await f.drain();
	const others = ["Has a garden", "The kayak is purple"];
	expect(f.shown().sort()).toEqual(
		[...others, "Owns a dory", "The tent is red"].sort(),
	);
	// Hindsight joins the edit with what the first version had said.
	f.joinNext("o-dory", "Owns a dory and a blue tent");
	await f.act({ kind: "edit", rowId: "o-tent", text: "The tent is blue" });
	expect(f.shown().sort()).toEqual(
		[...others, "Owns a dory", "The tent is blue"].sort(),
	);
});

it.each(["edit", "remove"] as const)(
	"keeps what a message sent again carries when the person changes something else it said (%s)",
	async (kind) => {
		const c = await editedMemoryChat(h);
		const { f } = c;
		let removing = false;
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return removing
					? { forget: ["boat"], replace: [], preserve: [] }
					: { forget: [], replace: ["lute"], preserve: [] };
			if ("proposed_facts" in payload || "displayed_observations" in payload)
				return valid;
			return {
				facts: (
					(payload.facts ?? []) as Array<{ id: string; text: string }>
				).map(({ id, text }) => ({ id, text: removing ? "" : text })),
			};
		});
		await c.write("first", "Rows a boat");
		await f.drain();
		const changed = await c.write(
			"second",
			"Rows a boat. Owns a tent",
			"first",
		);
		f.hindsight.learns.set(changed.source.id, () => {
			f.hindsight.learns.delete(changed.source.id);
			f.hindsight.facts.set("second", {
				text: "Owns a tent",
				document: changed.source.id,
				at: NEWER.toISOString(),
			});
			f.hindsight.observations.push({
				id: "o-second",
				text: "Owns a tent",
				facts: ["second"],
			});
		});
		await f.drain();
		await c.write("third", "Rows a boat. Owns a tent", "second");
		await f.drain();
		expect(f.shown()).toEqual(
			expect.arrayContaining(["Rows a boat", "Owns a tent"]),
		);
		if (kind === "edit") f.joinNext("o-second", "Owns a tent");
		else {
			removing = true;
			const tent = f.hindsight.observations.find(({ id }) => id === "o-second");
			// No observation of what an Edit states is shown: the tent speaks alone.
			tent?.facts.push("purple");
		}
		const operation = await f.act(
			kind === "edit"
				? { kind, rowId: "o-first", text: "Rows a boat; owns a lute" }
				: { kind, rowId: "o-first" },
		);
		expect(operation.status).toBe("applied");
		expect(f.shown()).toContain("Owns a tent");
		expect(f.shown()).not.toContain("Rows a boat");
	},
);
it("lets three unrelated chats be learned after a message sent again unchanged behind two others", async () => {
	const c = await editedMemoryChat(h);
	await c.write("first", BEFORE);
	await c.f.drain();
	await c.f.say("harp", "Plays the harp", NEWER, undefined, true);
	await c.f.say("drum", "Plays the drum", NEWER, undefined, true);
	await c.write("second", BEFORE, "first");
	await c.f.drain();
	await c.f.threeUnrelatedChats();
	expect(c.f.shown()).toEqual(
		expect.arrayContaining([BEFORE, "Plays the harp", "Plays the drum"]),
	);
});

it("is learned again unchanged while a Remove of its memory waits for the model, which stays removed", async () => {
	const c = await editedMemoryChat(h);
	await c.write("first", BEFORE);
	await c.f.drain();
	c.f.model.mockRejectedValue(new Error("connection refused"));
	await c.f.act({ kind: "remove", rowId: "o-first" });
	expect(c.f.shown()).not.toContain(BEFORE);
	const second = await c.write("second", BEFORE, "first");
	await c.f.drain();
	// It failed for good on the Remove's missing plan, and nothing took it up again.
	expect(c.jobOf(second.source.id)).toMatchObject({ status: "succeeded" });
	expect(c.f.shown()).not.toContain(BEFORE);
	editsMessages(c);
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	await runMemoryHealthAction({
		userId: h.userId,
		action: "retry",
		by: h.userId,
	});
	await c.f.drain();
	await c.f.threeUnrelatedChats();
	expect(c.f.shown()).not.toContain(BEFORE);
	expect(
		c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.filter(({ status }) => status !== "succeeded")
			.map(({ kind, errorCode }) => `${kind} ${errorCode}`),
	).toEqual([]);
});

describe("a deleted chat Hindsight had merged with another", () => {
	it.each([false, true])(
		"leaves the other's memory on the page (another chat publishes first: %s)",
		async (between) => {
			const f = await editedMemory(h);
			const oar = f.learned("oar", "Owns an oar", new Date("2026-11-02"));
			f.hindsight.observations[0] = {
				id: "o-both",
				text: "Has a garden and an oar",
				facts: ["garden", "oar"],
			};
			f.publish([oar.id]);
			if (between) await f.say("maps", "Collects maps", NEWER, undefined, true);
			await f.forget(oar.id, () => {
				f.hindsight.observations.push({
					id: "o-garden2",
					text: "Has a garden",
					facts: ["garden"],
				});
			});
			expect(f.shown()).toContain("Has a garden");
		},
	);
});

describe("an older chat beside a memory the person edited", () => {
	it("does not overrule it when Hindsight merges the two later", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		// Learned late, beside the edit: nothing to check, shown as Hindsight dated it.
		const green = await f.say("green", "The kayak was green in spring", LATE);
		expect(green.job()).toMatchObject({ status: "succeeded" });
		expect(f.shown()).toContain("The kayak is purple");
		// Any later consolidation joins them the wrong way round.
		await f.say("maps", "Collects maps", NEWER, () => {
			f.hindsight.observations = [
				f.hindsight.observations[0],
				{
					id: "o-kayak",
					text: "The kayak is green",
					facts: ["purple", "green"],
				},
				{ id: "o-maps", text: "Collects maps", facts: ["maps"] },
			];
		});
		expect(f.shown()).not.toContain("The kayak is green");
		expect(f.shown().some((t) => t.includes("purple"))).toBe(true);
	});
	it("does not overrule it once another that had joined it was deleted", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		const both = "The kayak is purple; it was green before";
		const green = await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: both,
				facts: ["purple", "green"],
			};
		});
		// The card says what the person wrote; the old value is not shown.
		expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);
		await f.say(
			"red",
			"The kayak is red",
			LATE,
			() => {
				f.hindsight.observations = f.hindsight.observations.filter(
					(o) => o.id !== "o-red",
				);
				f.hindsight.observations.push({
					id: "o-red",
					text: "The kayak is red",
					facts: ["purple", "red"],
				});
			},
			true,
		);
		await f.forget(green.source.id);
		await f.say("maps", "Collects maps", NEWER);
		expect(f.shown()).not.toContain("The kayak is red");
		expect(f.shown().some((t) => t.includes("purple"))).toBe(true);
	});
	it("leaves it on the page when it joined it and was deleted", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		const green = await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is purple; it was green before",
				facts: ["purple", "green"],
			};
		});
		await f.forget(green.source.id); // Hindsight leaves the edit uncited
		await f.threeUnrelatedChats();
		expect(f.shown()).toContain("The kayak is purple");
	});
});

describe("what a publication shows", () => {
	it("is not turned back to an older value by a newer unrelated chat", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is purple; it was green before",
				facts: ["purple", "green"],
			};
		});
		await f.say("water", "Paddles on Sundays", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is green, paddled on Sundays",
				facts: ["purple", "green", "water"],
			};
		});
		expect(f.shown().join()).not.toContain("The kayak is green,");
	});
	it("is not turned back to an older value by a deletion", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		const oar = f.learned("oar", "Owns an oar", new Date("2026-12-21"));
		f.hindsight.observations.push({
			id: "o-oar",
			text: "Owns an oar",
			facts: ["oar"],
		});
		f.publish([oar.id]);
		await f.say("green", "The kayak was green in spring", LATE);
		await f.forget(oar.id, () => {
			f.hindsight.observations = [
				f.hindsight.observations[0],
				{
					id: "o-kayak2",
					text: "The kayak is green",
					facts: ["green", "purple"],
				},
			];
		});
		await f.say("maps", "Collects maps", NEWER);
		expect(f.shown()).not.toContain("The kayak is green");
		expect(f.shown().join()).toContain("purple");
	});
	it("goes on for the next chat after an edited message changed once more behind two chats", async () => {
		const c = await editedMemoryChat(h);
		editsMessages(c);
		await c.write("first", BEFORE);
		await c.f.drain();
		await c.write("second", AFTER, "first");
		await c.f.drain();
		for (const [id, text] of [
			["maps", "Collects maps"],
			["tea", "Drinks green tea"],
		])
			await c.f.say(id, text, NEWER, undefined, true);
		await c.write("third", "Owns a blue boat and a drum", "second");
		await c.f.drain();
		const later = await c.f.say("chess", "Plays chess", NEWER);
		expect(later.job()).toMatchObject({ status: "succeeded" });
	});
	it("keeps a message being sent again unchanged when a note publishes first", async () => {
		const c = await editedMemoryChat(h);
		await c.write("first", BEFORE);
		await c.f.drain();
		await c.write("second", BEFORE, "first");
		// the Add is claimed first
		c.f.db
			.update(c.f.s.memoryDeliveryJobs)
			.set({ runAfter: new Date(Date.now() + 3_600_000) })
			.where(sql`status = 'queued'`)
			.run();
		const actions = await import("./curation-actions");
		await actions.submitMemoryAction(h.userId, {
			kind: "add",
			scope: { kind: "personal" },
			text: "Likes tea",
			requestId: randomUUID(),
		});
		const jobs = await import("./delivery-job");
		await h.engine.drain(jobs.memoryDeliveryJob);
		await c.f.drain();
		expect(c.f.shown()).toContain(BEFORE);
	});
	it("counts a message sent again unchanged from when its text was written", async () => {
		const c = await editedMemoryChat(h);
		await c.write("first", "Paddles a lot");
		await c.f.drain();
		await c.write("second", "The kayak is blue now", "first");
		const third = await c.write("third", "The kayak is blue now", "second");
		c.f.db
			.update(c.f.s.memorySourceRevisions)
			.set({ assertedAt: LATE })
			.where(eq(c.f.s.memorySourceRevisions.conversationId, "boat-chat"))
			.run();
		c.f.hindsight.learns.set(third.source.id, () => {
			c.f.hindsight.facts.set("third", {
				text: "The kayak is blue now",
				document: third.source.id,
				at: NEWER.toISOString(),
			});
			c.f.hindsight.observations = c.f.hindsight.observations.filter(
				(o) => o.id !== "o-kayak",
			);
			c.f.hindsight.observations.push({
				id: "o-kayak",
				text: "The kayak is blue",
				facts: ["purple", "third"],
			});
		});
		const kinds: string[] = [];
		c.f.answer((p) => {
			kinds.push(p.older_assertion ? "older" : p.new_assertion ? "newer" : "?");
			return valid;
		});
		await c.f.drain();
		expect(kinds).toEqual(["newer"]);
	});
	it.each([
		// No observation cites it: the message's own words find it.
		{ left: "nothing", query: "what colour is my kayak", core: false },
		// Nothing in the message does, but it belongs to the basics.
		{ left: "nothing", query: "good morning", core: true },
		// The observation left out for it is what the search finds.
		{ left: "green", query: "what should I repaint", core: false },
	])(
		"reaches the model also for an edit Hindsight shows with $left (core: $core)",
		async ({ left, query, core }) => {
			const f = await editedMemory(h);
			f.answer(() => refused);
			if (left === "green")
				await f.say("green", "The kayak was green in spring", LATE);
			f.hindsight.observations.splice(1);
			if (left === "green")
				f.hindsight.observations.push({
					id: "o-both",
					text: "The kayak is green",
					facts: ["purple", "green"],
				});
			await f.say("maps", "Collects maps", NEWER);
			expect(f.shown()).toContain("The kayak is purple");
			const original = f.fetcher.getMockImplementation();
			if (!original) throw Error("missing fake Hindsight");
			f.fetcher.mockImplementation(async (url, init) =>
				String(url).endsWith("/memories/recall")
					? new Response(
							JSON.stringify({
								results: f.hindsight.observations.map((o) => ({
									id: o.id,
									text: o.text,
									type: "observation",
									source_fact_ids: o.facts,
								})),
							}),
						)
					: original(url, init),
			);
			const { recallMemory } = await import("../memory-context/native");
			const got = await recallMemory(h.userId, {
				conversationId: "garden-chat",
				query,
				tokenBudget: 500,
				core,
			});
			const texts = got.map(({ text }) => text);
			expect(texts).toContain("The kayak is purple");
			// Never in the words of the observation that was left out.
			expect(texts).toHaveLength(f.shown().length);
			expect(f.shown()).toEqual(expect.arrayContaining(texts));
		},
	);
});

describe("a chat, a resend or a Remove that met another", () => {
	it("is learned when a plain message changes behind two chats", async () => {
		const c = await editedMemoryChat(h);
		editsMessages(c);
		await c.write("first", BEFORE);
		await c.f.drain();
		for (const [id, text] of [
			["maps", "Collects maps"],
			["tea", "Drinks green tea"],
		])
			await c.f.say(id, text, NEWER, undefined, true);
		const second = await c.write("second", AFTER, "first");
		await c.f.drain();
		expect(c.jobOf(second.source.id)).toMatchObject({ status: "succeeded" });
	});
	it("leaves an edit on the page when a message that joined it is sent again", async () => {
		const c = await editedMemoryChat(h);
		c.f.answer(keepsEverything);
		const first = await c.write("first", BEFORE);
		c.f.hindsight.learns.set(first.source.id, () => {
			c.f.hindsight.facts.set("first", {
				text: BEFORE,
				document: first.source.id,
				at: NEWER.toISOString(),
			});
			c.f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is purple, and owns a green boat",
				facts: ["purple", "first"],
			};
		});
		await c.f.drain();
		// Each in its own words, not in the ones Hindsight joined them in.
		expect(c.f.shown()).toEqual([
			"Has a garden",
			BEFORE,
			"The kayak is purple",
		]);
		await c.f.say("maps", "Collects maps", NEWER, undefined, true);
		await c.write("second", BEFORE, "first");
		await c.f.drain();
		expect(c.f.shown()).toEqual([
			"Collects maps",
			"Has a garden",
			BEFORE,
			"The kayak is purple",
		]);
	});
	it("does not send a later Edit's model what a failed Remove hid", async () => {
		const f = await editedMemory(h);
		f.model.mockImplementation(async () => {
			throw new Error("down");
		});
		await f.act({ kind: "remove", rowId: "o-garden" });
		const seen: string[] = [];
		f.model.mockImplementation(async (_p, input) => {
			seen.push(JSON.stringify(input));
			const p = input as Partial<Payload> & {
				edit_plan?: { replace: string[] };
			};
			if (!p.edit_plan)
				return { forget: [], replace: ["orange"], preserve: [] };
			if (!("proposed_facts" in p))
				return { facts: [{ id: "purple", text: "" }] };
			return valid;
		});
		await f.act({
			kind: "edit",
			rowId: "o-kayak",
			text: "The kayak is orange",
		});
		expect(seen.join()).not.toContain("garden");
	});
	it("shows a chat merged with a withdrawn one once the cleanup ended", async () => {
		const f = await editedMemory(h);
		const oar = f.learned("oar", "Owns an oar", new Date("2026-11-02"));
		f.hindsight.observations.push({
			id: "o-oar",
			text: "Owns an oar",
			facts: ["oar"],
		});
		f.publish([oar.id]);
		await f.say(
			"maps",
			"Collects maps",
			NEWER,
			() => {
				f.hindsight.observations[2] = {
					id: "o-oar",
					text: "Owns an oar and collects maps",
					facts: ["oar", "maps"],
				};
			},
			true,
		);
		await f.forget(oar.id, () => {
			f.hindsight.observations.push({
				id: "o-maps",
				text: "Collects maps",
				facts: ["maps"],
			});
		});
		expect(f.shown()).toContain("Collects maps");
	});
});

describe("a newer chat about a memory the person edited", () => {
	const blue = (f: Edited) =>
		f.say("blue", "The kayak is blue", NEWER, () => {
			f.hindsight.observations[1] = {
				id: "o-kayak",
				text: "The kayak is blue",
				facts: ["purple", "blue"],
			};
		});
	it("replaces it for good, also once that chat is deleted", async () => {
		const f = await editedMemory(h);
		f.answer(() => valid);
		const chat = await blue(f);
		expect(f.shown()).toEqual(["Has a garden", "The kayak is blue"]);
		// Hindsight goes back to showing the edit by its own.
		f.hindsight.observations[1] = {
			id: "o-blue",
			text: "The kayak is blue",
			facts: ["blue"],
		};
		await f.threeUnrelatedChats();
		expect(f.shown()).toEqual([
			"Collects maps",
			"Drinks green tea",
			"Has a garden",
			"Plays chess",
			"The kayak is blue",
		]);
		await f.forget(chat.source.id);
		await f.say("oars", "Owns two oars", NEWER);
		expect(f.shown().join()).not.toContain("kayak");
	});

	it.each(["edited", "removed"])(
		"still replaces it once the person %s what it says, also when that chat goes",
		async (change) => {
			const f = await editedMemory(h);
			f.answer(() => valid);
			const chat = await blue(f);
			f.model.mockImplementation(async (_prompt, input) => {
				const payload = input as Record<string, unknown>;
				if (!("edit_plan" in payload))
					return { forget: [], replace: ["teal"], preserve: [] };
				return "facts" in payload
					? {
							facts: (payload.facts as Array<{ id: string }>).map(({ id }) => ({
								id,
								text: "",
							})),
						}
					: valid;
			});
			f.hindsight.observations[1] = {
				id: "o-blue",
				text: "The kayak is blue",
				facts: ["blue"],
			};
			await f.say("maps", "Collects maps", NEWER);
			expect(f.shown()).toContain("The kayak is blue");
			await f.act(
				change === "edited"
					? { kind: "edit", rowId: "o-blue", text: "The kayak is teal" }
					: { kind: "remove", rowId: "o-blue" },
			);
			const now = change === "edited" ? ["The kayak is teal"] : [];
			const about = () => f.shown().filter((text) => text.includes("kayak"));
			expect(about()).toEqual(now);
			await f.say("tea", "Drinks green tea", NEWER);
			expect(about()).toEqual(now);
			await f.forget(chat.source.id);
			expect(about()).toEqual(now);
		},
	);

	it("goes on showing what Hindsight groups with it, but never it, once that chat goes", async () => {
		const f = await editedMemory(h);
		f.answer(() => valid);
		const chat = await blue(f);
		f.hindsight.observations[1] = {
			id: "o-blue",
			text: "The kayak is blue",
			facts: ["blue"],
		};
		await f.say("tea", "Drinks green tea", NEWER);
		await f.say("wax", "Bought wax in spring", LATE, () => {
			f.hindsight.observations.push({
				id: "o-wax",
				text: "Bought wax in spring",
				facts: ["wax", "purple"],
			});
		});
		expect(f.shown()).toContain("Bought wax in spring");
		const page = ["Bought wax in spring", "Drinks green tea", "Has a garden"];
		await f.forget(chat.source.id);
		expect(f.shown()).toEqual(page);
		await f.say("maps", "Collects maps", NEWER);
		expect(f.shown()).toEqual([page[0], "Collects maps", ...page.slice(1)]);
	});

	it.each(["refused", "down"])(
		"is learned without an observation that also holds an older one, when the check is %s, and that is asked once",
		async (check) => {
			const f = await editedMemory(h);
			await f.say("green", "The kayak was green in spring", LATE);
			f.answer(() => {
				if (check === "down") throw Error("down");
				return refused;
			});
			const water = await f.say("water", "The kayak needs wax", NEWER, () => {
				f.hindsight.observations = [
					f.hindsight.observations[0],
					{
						id: "o-kayak",
						text: "The kayak is green and needs wax",
						facts: ["purple", "green", "water"],
					},
				];
			});
			expect(water.job()).toMatchObject({ status: "succeeded" });
			const page = [
				"Has a garden",
				"The kayak is purple",
				"The kayak needs wax",
				"The kayak was green in spring",
			];
			expect(f.shown()).toEqual(page);
			f.model.mockClear();
			await f.threeUnrelatedChats();
			expect(f.shown()).toEqual(expect.arrayContaining(page));
			expect(f.model).not.toHaveBeenCalled();
		},
	);
});

it("learns a chat that touches no edit while the model is down", async () => {
	const f = await editedMemory(h);
	f.answer(() => {
		throw Error("down");
	});
	f.hindsight.observations.splice(1, 1);
	await f.threeUnrelatedChats();
	expect(f.shown()).toEqual([
		"Collects maps",
		"Drinks green tea",
		"Has a garden",
		"Plays chess",
		"The kayak is purple",
	]);
	// Asked only for the chat at whose arrival Hindsight stopped citing the
	// edit, on each of its three tries.
	expect(f.model).toHaveBeenCalledTimes(3);
	for (const [, payload] of f.model.mock.calls)
		expect(JSON.stringify(payload)).toContain("Collects maps");
});

describe("an accepted fact no entry holds", () => {
	const recalls = async (f: Edited, query: string) => {
		const native = f.fetcher.getMockImplementation() as NonNullable<
			ReturnType<typeof f.fetcher.getMockImplementation>
		>;
		f.fetcher.mockImplementation(async (url, init) =>
			String(url).endsWith("/memories/recall")
				? new Response(
						JSON.stringify({
							results: f.hindsight.observations.map(({ id, text, facts }) => ({
								id,
								text,
								type: "observation",
								source_fact_ids: facts,
							})),
						}),
					)
				: native(url, init),
		);
		const { recallMemory } = await import("../memory-context/native");
		const got = await recallMemory(h.userId, {
			conversationId: "garden-chat",
			query,
			tokenBudget: 2000,
		});
		return got.map(({ text }) => text);
	};
	const exported = async (f: Edited) =>
		f.pub
			.readPublishedMemory(
				h.userId,
				f.bank.id,
				undefined,
				undefined,
				"owner-export",
			)
			.map(({ text }) => text)
			.sort();
	const rowsOf = (f: Edited, text: string) =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.filter((row) => row.text === text)
			.map(({ nativeId }) => nativeId);

	it("has its own line until an observation takes it up, and then does not come and go", async () => {
		const f = await editedMemory(h);
		f.answer(() => valid);
		await f.say("maps", "Collects maps", NEWER, () => {});
		expect(rowsOf(f, "Collects maps")).toEqual(["stated:maps"]);
		expect(await recalls(f, "Which maps do I collect")).toContain(
			"Collects maps",
		);
		expect(await exported(f)).toEqual(f.shown());
		await f.say("tea", "Drinks green tea", NEWER);
		expect(rowsOf(f, "Collects maps")).toEqual(["stated:maps"]);
		f.hindsight.observations.push({
			id: "o-maps",
			text: "Collects maps",
			facts: ["maps"],
		});
		await f.say("chess", "Plays chess", NEWER);
		expect(rowsOf(f, "Collects maps")).toEqual(["o-maps"]);
		// Hindsight drops it again and again: the line stays the one it was.
		f.hindsight.observations.pop();
		f.hindsight.observations = f.hindsight.observations.filter(
			({ id }) => id !== "o-maps",
		);
		for (const id of ["harp", "drum"]) {
			await f.say(id, `Owns a ${id}`, NEWER);
			expect(rowsOf(f, "Collects maps")).toEqual(["o-maps"]);
		}
	});

	it("gets it with the first publication after the update, and nobody is asked about it", async () => {
		const f = await editedMemory(h);
		f.answer(() => valid);
		await f.say("maps", "Collects maps", NEWER, () => {});
		// The release before this one left it out.
		f.db
			.delete(f.s.memoryPublishedRows)
			.where(eq(f.s.memoryPublishedRows.nativeId, "stated:maps"))
			.run();
		expect(f.shown()).not.toContain("Collects maps");
		f.model.mockClear();
		await f.say("tea", "Drinks green tea", NEWER);
		expect(f.shown()).toEqual([
			"Collects maps",
			"Drinks green tea",
			"Has a garden",
			"The kayak is purple",
		]);
		expect(JSON.stringify(f.model.mock.calls)).not.toContain("maps");
	});

	it("does not before its chat is accepted, nor once it is gone", async () => {
		const f = await editedMemory(h);
		f.answer(() => valid);
		const waiting = await f.say("maps", "Collects maps", NEWER, () => {}, true);
		expect(f.shown().join()).not.toContain("maps");
		await f.drain();
		expect(f.shown()).toContain("Collects maps");
		await f.forget(waiting.source.id);
		expect(f.shown().join()).not.toContain("maps");
		await f.say("tea", "Drinks green tea", NEWER);
		expect(f.shown().join()).not.toContain("maps");
	});
});
