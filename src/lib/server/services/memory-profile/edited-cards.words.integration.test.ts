import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	keepsEverything,
	LATE,
	NEWER,
	type Payload,
	valid,
} from "./testing/edited-memory";
import { everyReader, thatSay } from "./testing/memory-readers";

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("edited-words");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});
type Edited = Awaited<ReturnType<typeof editedMemory>>;

/** Rewrites the facts of an entry as `rewrite` says; agrees with everything else. */
const rewriting = (f: Edited, rewrite: (text: string) => string) =>
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Record<string, unknown>;
		if (!("edit_plan" in payload))
			return { forget: ["it"], replace: ["that"], preserve: [] };
		if ("displayed_observations" in payload || "proposed_facts" in payload)
			return "newer_message" in payload || "older_message" in payload
				? keepsEverything(input as Payload)
				: valid;
		return {
			facts: (payload.facts as Array<{ id: string; text: string }>).map(
				({ id, text }) => ({ id, text: rewrite(text) }),
			),
		};
	});

/** One entry over two chats' facts, one of them also an entry of its own. */
const twoChats = async (first: string, second: string) => {
	const f = await editedMemory(h);
	f.answer(keepsEverything);
	const one = await f.say("one", first, LATE);
	const two = await f.say("two", second, LATE, () => {
		f.hindsight.observations.push(
			{ id: "o-both", text: `${first}; ${second}`, facts: ["one", "two"] },
			{ id: "o-first", text: "Owns a harp", facts: ["one"] },
		);
		f.hindsight.observations = f.hindsight.observations.filter(
			({ id }) => id !== "o-one",
		);
	});
	return { f, one, two };
};

it("does not say what a Remove took of a fact the card states besides", async () => {
	const { f } = await twoChats("Owns a boat and a harp", "Moors it in Vienna");
	rewriting(f, (text) => text.replace("in Vienna", "in Graz"));
	f.hindsight.takes = () => "It is moored in Graz";
	const whole = "Owns a boat and a harp; moors it in Graz";
	await f.act({ kind: "edit", rowId: "o-both", text: whole });
	expect(f.shown()).toContain(whole);
	expect(f.shown()).toContain("Owns a harp");
	rewriting(f, (text) => text.replace(" and a harp", ""));
	expect(await f.act({ kind: "remove", rowId: "o-first" })).toMatchObject({
		status: "applied",
	});
	expect(f.shown().join()).not.toContain("harp");
	expect(f.shown().join()).toContain("Graz");
	expect(thatSay(await everyReader(h, f, ["harp", "boat"]), "harp")).toEqual(
		[],
	);
});

it("does not say what a deleted chat said when the Edit had changed it too", async () => {
	const { f, one } = await twoChats(
		"Owns a boat called Zebrine",
		"Moors it in Vienna",
	);
	// Both chats' facts are the Edit's own now.
	rewriting(f, (text) =>
		text.replace("in Vienna", "in Graz").replace("a boat", "a yacht"),
	);
	f.hindsight.takes = () => "It is moored in Graz";
	const whole = "Owns a yacht called Zebrine, moored in Graz";
	await f.act({ kind: "edit", rowId: "o-both", text: whole });
	expect(f.shown()).toContain(whole);
	await f.forget(one.source.id);
	await f.say("tea", "Drinks green tea", NEWER);
	expect(f.shown().join()).not.toContain("Zebrine");
	expect(f.shown().join()).toContain("Graz");
});

it("says nothing any more that the person edited once more on the live release", async () => {
	const { f } = await twoChats(
		"Owns a boat called Zebrine",
		"Moors it in Vienna",
	);
	rewriting(f, (text) =>
		text.replace("in Vienna", "in Graz").replace("a boat", "a yacht"),
	);
	f.hindsight.takes = () => "It is moored in Graz";
	const first = "Owns a yacht called Zebrine, moored in Graz";
	await f.act({ kind: "edit", rowId: "o-both", text: first });
	const row = f.pub
		.readPublishedMemory(h.userId, f.bank.id)
		.find(({ text }) => text === first);
	rewriting(f, (text) => text.replace("in Graz", "in Linz"));
	f.hindsight.takes = () => "It is moored in Linz";
	const second = "Owns a yacht called Zebrine, moored in Linz";
	expect(
		await f.act({ kind: "edit", rowId: row?.nativeId ?? "", text: second }),
	).toMatchObject({ status: "applied" });
	// That release stores the row over all the entry's facts, knows the Edit by
	// them, and records neither the entry nor that an Edit ended.
	const { memorySupportFingerprint } = await import("./accepted-facts");
	const facts = [...f.hindsight.facts]
		.filter(([, { text }]) => /yacht|Linz/.test(text))
		.map(([id, { text }]) => ({ id, text }));
	for (const stored of f.db.select().from(f.s.memoryPublishedRows).all())
		if (stored.text.includes("Linz"))
			f.db
				.update(f.s.memoryPublishedRows)
				.set({ sourceFingerprintsJson: JSON.stringify(facts) })
				.where(eq(f.s.memoryPublishedRows.id, stored.id))
				.run();
	for (const { id, intentJson } of f.db
		.select()
		.from(f.s.memoryActions)
		.all()) {
		const intent = JSON.parse(intentJson ?? "{}");
		delete intent.ended;
		if (intent.request?.text === second) {
			delete intent.entryFactIds;
			intent.resultSupport = memorySupportFingerprint(facts);
		}
		f.db
			.update(f.s.memoryActions)
			.set({ intentJson: JSON.stringify(intent) })
			.where(eq(f.s.memoryActions.id, id))
			.run();
	}
	const yacht = () => f.shown().filter((text) => /yacht|Graz|Linz/.test(text));
	for (const tea of ["green", "black"]) {
		await f.say(tea, `Drinks ${tea} tea`, NEWER);
		expect(yacht().join()).toContain("Zebrine");
		expect(yacht().join()).toContain("Linz");
		expect(yacht().join()).not.toMatch(/Graz|Vienna/);
	}
});
