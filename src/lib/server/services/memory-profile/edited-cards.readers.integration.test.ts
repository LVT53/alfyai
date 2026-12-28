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
	valid,
} from "./testing/edited-memory";
import { asLiveReleaseLeftIt } from "./testing/live-release";
import { everyReader, thatSay } from "./testing/memory-readers";

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("edited-readers");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

type Edited = Awaited<ReturnType<typeof editedMemory>>;

/** Corrects `from` to `to` in the facts of an entry and leaves the others. */
const correcting = (f: Edited, from: string, to: string) =>
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Record<string, unknown>;
		if (!("edit_plan" in payload))
			return { forget: [], replace: [to], preserve: [] };
		if ("displayed_observations" in payload || "proposed_facts" in payload)
			return "newer_message" in payload || "older_message" in payload
				? keepsEverything(input as Payload)
				: valid;
		return {
			facts: (payload.facts as Array<{ id: string; text: string }>).map(
				({ id, text }) => ({ id, text: text.replace(from, to) }),
			),
		};
	});
const modelRead = (f: Edited) => JSON.stringify(f.model.mock.calls);
const stored = (f: Edited) =>
	JSON.stringify(f.db.select().from(f.s.memoryPublishedRows).all());

describe("the words of an edited memory's stored row", () => {
	it("are given by no reader, only the person's", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		// Two publications, so an open page has a previous generation.
		await f.say("maps", "Collects maps", NEWER);
		await f.say("tea", "Drinks green tea", NEWER);
		for (const row of f.db.select().from(f.s.memoryPublishedRows).all())
			if (row.sourceIdsJson.includes('"purple"'))
				f.db
					.update(f.s.memoryPublishedRows)
					.set({
						text: "The kayak is zebrine",
						nativeText: "The kayak is zebrine, was ochre",
					})
					.where(eq(f.s.memoryPublishedRows.id, row.id))
					.run();
		f.hindsight.observations[1].text = "The kayak is zebrine";
		expect(stored(f)).toContain("zebrine");

		const read = await everyReader(h, f, ["kayak", "zebrine"]);
		for (const word of ["is zebrine", "ochre"])
			expect(thatSay(read, word)).toEqual([]);
		// The index previews only the entry said last of each subject.
		expect(thatSay(read, "The kayak is purple").sort()).toEqual(
			Object.keys(read)
				.filter((name) => name !== "index")
				.sort(),
		);

		// Nor what the checks of the next note and the next Edit are sent.
		correcting(f, "garden", "terrace");
		f.model.mockClear();
		await f.act({ kind: "edit", rowId: "o-garden", text: "Has a terrace" });
		await f.say("green", "The kayak is green", LATE, () => {
			f.hindsight.observations.push({
				id: "o-green",
				text: "The kayak is zebrine",
				facts: ["purple", "green"],
			});
		});
		expect(f.shown()).toContain("Has a terrace");
		expect(modelRead(f)).toContain("The kayak is purple");
		expect(modelRead(f)).not.toContain("zebrine");
	});

	it("are not what a row the live release joined with others gives", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		asLiveReleaseLeftIt(h, f, "joined", { madeHere: true });
		expect(stored(f)).toContain("The kayak is green and needs wax");
		const said = [
			"Has a garden",
			"The kayak is green",
			"The kayak is purple",
			"The kayak needs wax",
		];
		expect(f.shown()).toEqual(said);
		const before = await everyReader(h, f, ["kayak"]);
		expect(thatSay(before, "green and needs wax")).toEqual([]);
		expect(thatSay(before, "The kayak is purple")).toContain("recall");
		await f.say("tea", "Drinks green tea", NEWER);
		expect(f.shown()).toEqual(["Drinks green tea", ...said]);
		expect(
			thatSay(await everyReader(h, f, ["kayak"]), "green and needs wax"),
		).toEqual([]);
	});
});

it("goes by what the live release shows of an Edit made there", async () => {
	const f = await editedMemory(h);
	f.answer(keepsEverything);
	const { sourceOf } = asLiveReleaseLeftIt(h, f, "joined");
	const joined = "The kayak is green and needs wax";
	expect(f.shown()).toEqual(["Has a garden", joined]);
	f.model.mockClear();
	await f.say("tea", "Drinks green tea", NEWER);
	expect(f.shown()).toEqual(["Drinks green tea", "Has a garden", joined]);
	// Nothing is asked for an Edit that has no card.
	expect(f.model).not.toHaveBeenCalled();
	// Edited here, it is an Edit like any other.
	correcting(f, "green", "red");
	const now = "The kayak is red and needs wax";
	f.hindsight.takes = () => "The kayak is red";
	expect(
		await f.act({ kind: "edit", rowId: "o-kayak", text: now }),
	).toMatchObject({ status: "applied" });
	// The first Edit was filed under that entry, which never said it.
	expect(f.shown()).toEqual([
		"Drinks green tea",
		"Has a garden",
		"The kayak is purple",
		now,
	]);
	await f.forget(sourceOf("The kayak needs wax").id);
	expect(f.shown().join()).not.toMatch(/green$|wax/);
	expect(f.shown().join()).toContain("red");
});

describe("the words of an Edit that repeat a chat the person then deletes", () => {
	/** "Zebrine" was said in the chat that goes; "Graz" is what they corrected. */
	const whole = "Owns a boat called Zebrine, moored in Graz";
	const chats = {
		"this release": async () => {
			const f = await editedMemory(h);
			f.answer(keepsEverything);
			const boat = await f.say("boat", "Owns a boat called Zebrine", LATE);
			await f.say("moor", "Moors the boat in Vienna", LATE, () => {
				f.hindsight.observations.splice(2, 1, {
					id: "o-boat",
					text: "Owns a boat called Zebrine, moored in Vienna",
					facts: ["boat", "moor"],
				});
			});
			correcting(f, "in Vienna", "in Graz");
			// Of the person's own words Hindsight takes what is new in them.
			f.hindsight.takes = () => "The boat is moored in Graz";
			await f.act({ kind: "edit", rowId: "o-boat", text: whole });
			return { f, sourceId: boat.source.id };
		},
		"the live release": async () => {
			const f = await editedMemory(h);
			f.answer(keepsEverything);
			const { sourceOf } = asLiveReleaseLeftIt(h, f, "edited");
			// As that release shows it, until this one publishes.
			expect(f.shown()).toContain(whole);
			return { f, sourceId: sourceOf("Owns a boat called Zebrine").id };
		},
	};

	it.each(["this release", "the live release"] as const)(
		"are read nowhere from the moment it is deleted (edited on %s)",
		async (release) => {
			const { f, sourceId } = await chats[release]();
			await f.say("maps", "Collects maps", NEWER);
			// Without a card its facts speak for themselves, and not of Vienna.
			expect(f.shown()).toEqual(
				expect.arrayContaining(
					release === "this release"
						? [whole]
						: ["Owns a boat called Zebrine", "The boat is moored in Graz"],
				),
			);
			expect(f.shown().join()).not.toContain("Vienna");
			const before = await everyReader(h, f, ["boat"]);
			expect(thatSay(before, "Zebrine")).toEqual(
				expect.arrayContaining([
					"list",
					"details",
					"previousGeneration",
					"subjects",
					"judged",
					"overview",
					"search",
					"export",
					"recall",
				]),
			);

			const revisions = await import("./revisions");
			f.answer(keepsEverything);
			f.model.mockClear();
			// Deleted, and nothing has run yet: the rows still hold the words.
			revisions.revokeMemorySources(h.userId, [sourceId]);
			expect(stored(f)).toContain("Zebrine");
			const at = await everyReader(h, f, ["boat", "zebrine"]);
			expect(thatSay(at, "Zebrine, moored")).toEqual([]);
			expect(thatSay(at, "called Zebrine")).toEqual([]);
			expect(f.shown().join()).toContain("Graz");

			await f.forget(sourceId);
			expect(f.shown().join()).toContain("Graz");
			await f.say("graz", "Moors the boat in Linz", LATE, () => {
				f.hindsight.observations.push({
					id: "o-late",
					text: "The boat is moored in Linz",
					facts: [
						"graz",
						...[...f.hindsight.facts.keys()].filter((id) =>
							id.startsWith("corrected"),
						),
					],
				});
			});
			await f.say("tea", "Drinks green tea", NEWER);
			const after = await everyReader(h, f, ["boat", "zebrine"]);
			expect(thatSay(after, "called Zebrine")).toEqual([]);
			expect(f.shown().join()).toContain("Graz");
			// The question about the late chat was asked, without them.
			if (release === "this release") expect(modelRead(f)).toContain("Graz");
			expect(modelRead(f)).not.toContain("Zebrine");
			expect(stored(f)).not.toContain("Zebrine");
		},
	);
});

describe("what the live release left behind", () => {
	it("shows an edited memory a newer chat replaced there as any fact it accepted", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		const { sourceOf } = asLiveReleaseLeftIt(h, f, "replaced");
		expect(f.shown()).toEqual(["Has a garden", "The kayak is blue"]);
		await f.say("tea", "Drinks green tea", NEWER);
		expect(f.shown()).toEqual([
			"Drinks green tea",
			"Has a garden",
			"The kayak is blue",
			"The kayak is purple",
		]);
		await f.forget(sourceOf("The kayak is blue").id);
		await f.say("maps", "Collects maps", NEWER);
		expect(f.shown()).toEqual([
			"Collects maps",
			"Drinks green tea",
			"Has a garden",
			"The kayak is purple",
		]);
	});

	it("learns a chat it refused for an edited memory's sake, by itself, once", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		const { sourceOf } = asLiveReleaseLeftIt(h, f, "refused");
		const { id } = sourceOf("The kayak is blue");
		const steps = await import("./bank-repair-steps");
		const jobs = await import("./delivery-job");
		vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
		for (let minute = 0; minute < 5; minute++) {
			vi.setSystemTime(Date.now() + 60_000);
			await steps.coordinateBankRepairs({
				kind: jobs.memoryDeliveryJob,
				enqueue: jobs.enqueueMemoryMutation,
			});
			await f.drain();
		}
		vi.useRealTimers();
		expect(
			f.db
				.select()
				.from(f.s.memoryDeliveryJobs)
				.where(eq(f.s.memoryDeliveryJobs.sourceId, id))
				.all()
				.map(({ kind, status }) => [kind, status]),
		).toEqual([["source", "succeeded"]]);
		// Whatever Hindsight makes of the two, as that release would show it.
		expect(f.shown()).toEqual(["Has a garden", "The kayak is blue"]);
	});
});

it("reads a message's edited memory in the person's words, also after the message changed", async () => {
	const c = await editedMemoryChat(h);
	correcting(c.f, "green", "red");
	await c.write("boat", "Owns a green boat");
	await c.f.drain();
	await c.f.act({ kind: "edit", rowId: "o-boat", text: "Owns a red boat" });
	expect(c.f.shown()).toContain("Owns a red boat");
	const read = await everyReader(h, c.f, ["boat"]);
	expect(thatSay(read, "Owns a red boat")).toEqual(
		expect.arrayContaining(["list", "search", "export", "recall"]),
	);
	expect(thatSay(read, "green boat")).toEqual(["details"]);
});

it("asks about a changed message without what an Edit said of a deleted chat", async () => {
	const { f, write } = await editedMemoryChat(h);
	await write("harp", "Owns a harp");
	await f.drain();
	await f.say("boat", "The boat is zebrine", LATE, () => {
		f.hindsight.observations = f.hindsight.observations.filter(
			({ id }) => id !== "o-harp",
		);
		f.hindsight.observations.push({
			id: "o-both",
			text: "Owns a harp. The boat is zebrine",
			facts: ["harp", "boat"],
		});
	});
	const text = "Owns a harp. The boat is zebrine. Plays a drum";
	const payloads: Array<Record<string, unknown>> = [];
	f.model.mockImplementation(async (_prompt, input) => {
		const payload = input as Record<string, unknown>;
		payloads.push(payload);
		if ("still_remembered" in payload)
			return { repeated_fact_ids: [], unclear: false };
		if (!("edit_plan" in payload))
			return {
				forget: [],
				replace: [payload.user_saved_after === text ? "drum" : "lute"],
				preserve: [],
				fully_said: ((payload.entry_facts ?? []) as Array<{ id: string }>).map(
					({ id }) => id,
				),
				not_said: [],
			};
		if ("proposed_facts" in payload || "displayed_observations" in payload)
			return valid;
		return { facts: payload.facts };
	});
	f.hindsight.takes = () => "Plays a drum";
	expect(await f.act({ kind: "edit", rowId: "o-both", text })).toMatchObject({
		status: "applied",
	});
	expect(f.shown()).toContain(text);
	const boat = [...f.hindsight.facts.values()].find(({ text }) =>
		text.includes("zebrine"),
	);
	await f.forget(boat?.document ?? "");
	expect(f.shown().join()).not.toContain("zebrine");
	payloads.length = 0;
	await write("lute", "Owns a harp. Owns a lute", "harp");
	await f.drain();
	expect(payloads.some((payload) => "still_remembered" in payload)).toBe(true);
	expect(JSON.stringify(payloads)).not.toContain("zebrine");
	expect(JSON.stringify(payloads)).toContain("Plays a drum");
});
