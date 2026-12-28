import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { everyReader, thatSay } from "./testing/memory-readers";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

/**
 * What other chats said, where Hindsight held it in one entry with the text of a
 * message whose change was refused for good.
 */

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-refused-change-companions");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

/** Another chat says it, `ago` minutes ago. */
const chat = (c: SteadyAccount, id: string, value: string, ago = 1_000) =>
	c.f.say(id, `Owns a ${value}`, new Date(Date.now() - ago * 60_000));

/** The person changes a message and the judge refuses the result, every time. */
const refused = async (
	c: SteadyAccount,
	id: string,
	said: string[],
	replaces: string,
) => {
	c.refuseResult.on = true;
	await c.send(id, said, replaces);
	c.refuseResult.on = false;
	expect(c.refuseResult.asked).toBeGreaterThan(0);
	expect(refusal(c)?.intent.outcome).toBe("rejected");
};

const refusal = (c: SteadyAccount) =>
	c.f.db
		.select()
		.from(c.f.s.memoryActions)
		.all()
		.filter(({ kind }) => kind === "source_edit")
		.map(({ id, intentJson }) => ({
			id,
			intent: JSON.parse(intentJson ?? "{}"),
		}))
		.at(0);

/** Records the refusal in another way, as something else may have written it. */
const rewrite = (c: SteadyAccount, change: (intent: object) => object) => {
	const found = refusal(c);
	if (!found) throw Error("no refused change");
	c.f.db
		.update(c.f.s.memoryActions)
		.set({ intentJson: JSON.stringify(change(found.intent)) })
		.where(eq(c.f.s.memoryActions.id, found.id))
		.run();
};

/** "mug" was said in the message, "lamp" in another chat, and stood with it. */
const joined = async () => {
	const c = await steadyAccount(h);
	const { source } = await chat(c, "lamp-chat", "lamp");
	await c.send("one", ["mug"]);
	c.join(["mug"], ["lamp"]);
	await chat(c, "rug-chat", "rug", 900);
	expect(c.f.shown()).toContain("Owns a mug; Owns a lamp");
	return { ...c, lampChat: source.id };
};

describe("a chat whose fact stood in one entry with a message changed since", () => {
	it("goes on being remembered, in its own words", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		expect(c.f.shown()).toContain("Owns a lamp");
		expect(c.page()).toEqual(["lamp", "rug"]);
		await c.wait();
		expect(c.f.shown()).toContain("Owns a lamp");
		expect(c.page()).toEqual(["lamp", "rug", "vase"]);
	});

	it("comes back where the live release left it out", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		// What it records of a change refused before its proposal was saved.
		rewrite(c, (intent) => ({ ...intent, proposal: undefined }));
		await chat(c, "drum-chat", "drum", 800);
		expect(c.f.shown()).toContain("Owns a lamp");
		expect(c.page()).toEqual(["drum", "lamp", "rug"]);
	});

	it.each([24, 34])(
		"also when the change failed once, at call %i, and no judge refused it",
		async (at) => {
			const c = await joined();
			const { NativeMemoryError } = await import("./contracts");
			const native = c.f.fetcher.getMockImplementation();
			let calls = 0;
			c.f.fetcher.mockImplementation(async (url, init) => {
				const isChange = c.f.db
					.select()
					.from(c.f.s.memoryDeliveryJobs)
					.all()
					.some(
						({ status, kind }) => status === "running" && kind === "source",
					);
				if (isChange && ++calls === at)
					throw new NativeMemoryError("memory_edit_readback_mismatch", false);
				return native?.(url, init) ?? new Response("{}");
			});
			await c.send("one-2", ["vase"], "one");
			expect(refusal(c)?.intent.outcome).toBe("rejected");
			expect(c.page()).toEqual(["lamp", "rug"]);
			await c.wait();
			expect(c.page()).toEqual(["lamp", "rug", "vase"]);
		},
	);

	it("is never shown as Hindsight words it from then on", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		const { hindsight } = c.f;
		const [lamp] = [...hindsight.facts].flatMap(([id, { text }]) =>
			text.includes("lamp") ? [id] : [],
		);
		hindsight.observations = [
			...hindsight.observations.filter(({ facts }) => !facts.includes(lamp)),
			{ id: "rebuilt", facts: [lamp], text: "Owns a lamp and once a mug" },
		];
		await chat(c, "drum-chat", "drum", 800);
		expect(c.f.shown()).toContain("Owns a lamp");
		expect(c.page()).toEqual(["drum", "lamp", "rug"]);
		const read = await everyReader(h, c.f, ["lamp", "mug"]);
		expect(thatSay(read, "Owns a lamp")).toEqual(
			expect.arrayContaining(["list", "search", "recall", "export", "judged"]),
		);
		expect(thatSay(read, "once a mug")).toEqual([]);
		expect(thatSay(read, "Owns a mug")).toEqual([]);
	});

	it("gets no line in words Hindsight changed", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		for (const fact of c.f.hindsight.facts.values())
			if (fact.text.includes("lamp")) fact.text = "Owns a lamp, not a mug";
		await chat(c, "drum-chat", "drum", 800).catch(() => {});
		expect(c.f.shown().join()).not.toContain("mug");
	});

	it.each([
		["edit", ["bell", "rug"]],
		["remove", ["rug"]],
	] as const)("can still be changed by the person (%s)", async (how, left) => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		const sent = c.payloads.length;
		expect(await c.change(how, "lamp")).toMatchObject({ status: "applied" });
		expect(c.page()).toEqual(left);
		// Nobody is told of the taken text again for it.
		expect(c.payloads.length).toBeGreaterThan(sent);
		expect(c.payloads.slice(sent).join()).toContain("Owns a lamp");
		expect(c.payloads.slice(sent).join()).not.toContain("mug");
		await c.wait();
		expect(c.page()).toEqual([...left, "vase"]);
	});

	it("has its own words also where Hindsight had its own entry for it", async () => {
		const c = await steadyAccount(h);
		await chat(c, "lamp-chat", "lamp");
		await c.send("one", ["mug"]);
		for (const entry of c.f.hindsight.observations)
			if (entry.text.includes("lamp")) entry.text = "Seems to own a lamp";
		await chat(c, "rug-chat", "rug", 900);
		expect(c.f.shown()).toContain("Seems to own a lamp");
		await refused(c, "one-2", ["vase"], "one");
		// Hindsight had joined them only when the change was refused.
		const [lamp] = [...c.f.hindsight.facts].flatMap(([id, { text }]) =>
			text.includes("lamp") ? [id] : [],
		);
		rewrite(c, (intent) => ({ ...intent, excludedFactIds: [lamp] }));
		await chat(c, "drum-chat", "drum", 800);
		expect(c.f.shown()).toContain("Owns a lamp");
		expect(c.f.shown()).not.toContain("Seems to own a lamp");
	});

	it("keeps no word of Hindsight's in a card the person only words anew", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		for (const entry of c.f.hindsight.observations)
			if (entry.text === "Owns a lamp")
				entry.text = "Owns a lamp and once a mug";
		expect(
			await c.f.act({
				kind: "edit",
				rowId: c.rowOf("lamp"),
				text: "There is a lamp",
			}),
		).toMatchObject({ status: "applied" });
		expect(c.f.shown()).toContain("There is a lamp");
		expect(JSON.stringify(c.f.hindsight.observations)).toContain("once a mug");
		expect(
			JSON.stringify(c.f.db.select().from(c.f.s.memoryPublishedRows).all()),
		).not.toContain("once a mug");
	});

	it("goes when that chat is deleted", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		await c.f.forget(c.lampChat);
		expect(c.page()).toEqual(["rug"]);
	});
});

describe("what the changed message can still be behind", () => {
	type Row = SteadyAccount["f"]["s"]["memorySourceRevisions"]["$inferSelect"];
	/** Whether "lamp" may have its line, its source being as `set` says. */
	const hasLine = async (
		c: SteadyAccount,
		messageId: string | null,
		set: Partial<Row>,
	) => {
		const sources = c.f.s.memorySourceRevisions;
		const said = c.f.db
			.select()
			.from(sources)
			.all()
			.filter(
				(row) =>
					row.messageId === messageId &&
					// As it was when Hindsight joined them, not as learned again since.
					!row.eventId.startsWith("dependency:") &&
					row.acknowledgedFactsJson.includes("lamp"),
			);
		for (const { id } of said)
			c.f.db.update(sources).set(set).where(eq(sources.id, id)).run();
		const lamp = said.flatMap(({ acknowledgedFactsJson }) =>
			JSON.parse(acknowledgedFactsJson).flatMap(
				({ id, text }: { id: string; text: string }) =>
					text.includes("lamp") ? [id] : [],
			),
		);
		const { excludedNativeEvidence } = await import("./excluded-evidence");
		const { aloneIds, factIds } = c.f.db.transaction((tx) =>
			excludedNativeEvidence(tx, c.f.bank),
		);
		expect(lamp).toHaveLength(1);
		// Left out or alone, and never both.
		expect(factIds.has(lamp[0])).toBe(!aloneIds.has(lamp[0]));
		return aloneIds.has(lamp[0]);
	};

	it("nothing where another chat said it, and the chat stands", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		const as = (set: Partial<Row>) => hasLine(c, null, set);
		expect(await as({ state: "accepted" })).toBe(true);
		const [message] = c.f.db
			.select()
			.from(c.f.s.memorySourceRevisions)
			.all()
			.filter(({ messageId }) => messageId === "one-2");
		const { conversationId } = message;
		const { EXPLICIT_EDIT_RETENTION_GUIDANCE } = await import("./contracts");
		// An imported chat, of which nobody knows what Hindsight read beside it.
		const imported = JSON.stringify({ migrationDefaultHistory: true });
		expect(await as({ context: imported })).toBe(true);
		expect(await as({ context: imported, conversationId })).toBe(false);
		expect(await as({ context: "User statement" })).toBe(true);
		// The text of an Edit, learned beside the entry as it was.
		expect(await as({ context: EXPLICIT_EDIT_RETENTION_GUIDANCE })).toBe(false);
		expect(await as({ context: "User statement", state: "revoked" })).toBe(
			false,
		);
		// Rewritten by an Edit whose result is being published, or never accepted.
		expect(await as({ state: "staged" })).toBe(true);
		expect(await as({ state: "staged", acceptedGeneration: null })).toBe(false);
		expect(await as({ state: "accepted" })).toBe(true);
		const [action] = c.f.db.select().from(c.f.s.memoryActions).all();
		const [lamp] = [...c.f.hindsight.facts].flatMap(([id, { text }]) =>
			text.includes("lamp") ? [id] : [],
		);
		c.f.db
			.insert(c.f.s.memoryRevocations)
			.values({
				id: "taken",
				userId: h.userId,
				bankId: c.f.bank.id,
				epoch: 0,
				nativeFactId: lamp,
				actionId: action.id,
			})
			.run();
		expect(await as({ state: "accepted" })).toBe(false);
	});

	it("a version of it", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug", "lamp"]);
		c.join(["mug"], ["lamp"]);
		await chat(c, "rug-chat", "rug", 900);
		await refused(c, "one-2", ["vase", "lamp"], "one");
		// Also where nothing recorded what the change would have rewritten.
		rewrite(c, (intent) => ({ ...intent, facts: [], proposal: [] }));
		expect(await hasLine(c, "one", { state: "accepted" })).toBe(false);
	});

	it.each([
		["at once", ["one", "two"]],
		["through another", ["one", "two", "three", "four", "five", "six"]],
	])("a later message that read it %s", async (_, ids) => {
		const c = await steadyAccount(h);
		const last = ids.at(-1) ?? "";
		const others = ["drum", "rug", "vase", "bell"];
		for (const id of ids)
			await c.send(id, [
				id === "one" ? "mug" : id === last ? "lamp" : (others.shift() ?? ""),
			]);
		c.join(["mug"], ["lamp"]);
		await chat(c, "other-chat", "rug", 900);
		c.things.set("cup", null);
		await refused(c, "one-2", ["cup"], "one");
		// The message before the last one is read through, held for its repair or not.
		expect(await hasLine(c, last, { state: "accepted" })).toBe(false);
		// Learned again without it, it stands for itself.
		const context = JSON.stringify({ messages: [] });
		expect(await hasLine(c, last, { state: "accepted", context })).toBe(true);
	});

	it("a fact of its own earlier version gets no line", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug", "lamp"]);
		c.join(["mug"], ["lamp"]);
		await refused(c, "one-2", ["vase", "lamp"], "one");
		expect(c.page()).toEqual([]);
		await c.wait();
		expect(c.page()).toEqual(["lamp", "vase"]);
	});

	it("a later message that was learned with it has none until it is learned again", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		await c.send("two", ["lamp"]);
		await c.send("three", ["drum"]);
		c.join(["mug"], ["lamp"]);
		await chat(c, "rug-chat", "rug", 900);
		await refused(c, "one-2", ["vase"], "one");
		expect(c.page()).not.toContain("lamp");
		await c.wait();
		expect(c.page()).toEqual(["drum", "lamp", "rug", "vase"]);
	});

	it("neither has one that was learned with that later message", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		for (const [id, value] of [
			["two", "lamp"],
			["three", "drum"],
			["four", "rug"],
			["five", "vase"],
			["six", "bell"],
		])
			await c.send(id, [value]);
		const sources = c.f.db.select().from(c.f.s.memorySourceRevisions).all();
		const [one, six] = ["one", "six"].map((id) =>
			sources.find(({ messageId }) => messageId === id),
		);
		expect(six?.context).not.toContain(one?.id);
		c.join(["mug"], ["bell"]);
		await chat(c, "other-chat", "rug", 900);
		c.things.set("cup", null);
		await refused(c, "one-2", ["cup"], "one");
		expect(c.f.shown().join()).not.toContain("bell");
		await c.wait();
		expect(c.f.shown().join()).toContain("bell");
	});

	it("a chat the refused change had rewritten gets no line", async () => {
		const c = await joined();
		await refused(c, "one-2", ["vase"], "one");
		const lamp = c.f.db
			.select()
			.from(c.f.s.memorySourceRevisions)
			.all()
			.filter(({ id }) => id === c.lampChat)
			.flatMap(({ id, acknowledgedFactsJson }) =>
				JSON.parse(acknowledgedFactsJson).map(
					(fact: { id: string; text: string }) => ({ ...fact, sourceId: id }),
				),
			)[0];
		rewrite(c, (intent) => {
			const { facts, proposal } = intent as Record<string, object[]>;
			return {
				...intent,
				facts: [...facts, lamp],
				proposal: [...proposal, { id: lamp.id, text: "Owns a lamp and a mug" }],
			};
		});
		await chat(c, "drum-chat", "drum", 800);
		expect(c.page()).toEqual(["drum", "rug"]);
	});

	it("an earlier message of the same conversation keeps its own", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["lamp"]);
		await c.send("two", ["mug"]);
		c.join(["mug"], ["lamp"]);
		await chat(c, "rug-chat", "rug", 900);
		await refused(c, "two-2", ["vase"], "two");
		expect(c.page()).toEqual(["lamp", "rug"]);
	});
});
