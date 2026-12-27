import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
	h = await bootEngine("edited-questions");
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	h.cleanup();
});

type Edited = Awaited<ReturnType<typeof editedMemory>>;

/** Hindsight joins the chat it learns with the edited memory. */
const joins = (f: Edited, id: string, text: string) => () => {
	f.hindsight.observations[1] = {
		id: "o-kayak",
		text,
		facts: ["purple", id],
	};
};
/** Everybody learns on, and what was decided stays decided. */
const goesOn = async (f: Edited, shown: string[]) => {
	expect(f.shown()).toEqual([...shown].sort());
	f.answer(keepsEverything);
	await f.say("maps", "Collects maps", NEWER);
	expect(f.shown()).toEqual(["Collects maps", ...shown].sort());
};
const cutShort = () => {
	throw new SyntaxError("Unexpected end of JSON input");
};

describe("a newer chat Hindsight joined with an edited memory", () => {
	const values = { saved_value: "purple", new_value: "blue" };
	const replaced = (...answers: object[]) => ({
		replaced: answers.map((answer) => ({ id: "1", ...answer })),
	});
	const says = async (f: Edited, text: string) =>
		(await f.say("said", text, NEWER, joins(f, "said", text))).job();

	it.each([
		["none", { replaced: [] }],
		["replaced, naming no value", replaced({})],
		["replaced, naming one", replaced({ ...values, new_value: " " })],
		[
			"replaced, naming the same value twice",
			replaced({ saved_value: "Purple", new_value: "purple " }),
		],
		[
			"replaced, naming a value the memory has not",
			replaced({ ...values, saved_value: "tall" }),
		],
		["replaced, about no fact", { replaced: [values] }],
		["replaced, about another fact", { replaced: [{ id: "2", ...values }] }],
		[
			"replaced, by two values",
			replaced(values, { ...values, new_value: "red" }),
		],
		["replaced, with a fact and no list", { replaced: { id: "1", ...values } }],
		["the earlier question's", { relation: "different_value", ...values }],
		["a list", [{ id: "1", ...values }]],
		["nothing", null],
		["words", "replaced"],
		["half an answer", cutShort],
	])("stands beside it when the answer is %s", async (_, answer) => {
		const f = await editedMemory(h);
		vi.spyOn(await import("./curation"), "createCurationModel").mockReturnValue(
			f.model,
		);
		f.answer(() => (typeof answer === "function" ? answer() : answer));
		expect(await says(f, "The kayak is blue")).toMatchObject({
			status: "succeeded",
		});
		// What it costs: both lines stand until the person removes one.
		expect(f.model).toHaveBeenCalledTimes(1);
		await goesOn(f, [
			"Has a garden",
			"The kayak is blue",
			"The kayak is purple",
		]);
		await f.act({ kind: "remove", rowId: "stated:said" });
		expect(f.shown().join()).not.toContain("blue");
		expect(f.shown()).toContain("The kayak is purple");
	});

	it("stands beside it when no try reached the model", async () => {
		const f = await editedMemory(h);
		f.answer(() => {
			throw Error("connection refused");
		});
		expect(await says(f, "The kayak is blue")).toMatchObject({
			status: "succeeded",
		});
		expect(f.model).toHaveBeenCalledTimes(3);
		await goesOn(f, [
			"Has a garden",
			"The kayak is blue",
			"The kayak is purple",
		]);
	});

	it("takes its place when it clearly states another value", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await says(f, "The kayak is blue");
		await goesOn(f, ["Has a garden", "The kayak is blue"]);
	});

	it("takes a memory off the page when the judge is wrong, until the person says it again", async () => {
		const f = await editedMemory(h);
		f.answer(() => ({
			relation: "different_value",
			saved_value: "purple",
			new_value: "waxed",
		}));
		await says(f, "The kayak needs wax");
		await goesOn(f, ["Has a garden", "The kayak needs wax"]);
		// The cost of that mistake: they write the memory once more.
		await f.act({ kind: "add", text: "The kayak is purple" });
		expect(f.shown()).toContain("The kayak is purple");
		await f.say("chess", "Plays chess", NEWER);
		expect(f.shown()).toContain("The kayak is purple");
	});
});

describe("an older chat Hindsight joined with an edited memory", () => {
	const says = async (f: Edited, text: string) =>
		(await f.say("said", text, LATE, joins(f, "said", text))).job();
	const about = (relation: string) => ({ answers: [{ id: "said", relation }] });

	it.each([
		["not sure", about("unclear")],
		["both", about("both_true")],
		["another word", about("different_value")],
		[
			"about another fact",
			{ answers: [{ id: "x", relation: "corrected_value" }] },
		],
		["about none", { answers: [] }],
		[
			"yes and no",
			{
				answers: [
					{ id: "said", relation: "corrected_value" },
					{ id: "said", relation: "both_true" },
				],
			},
		],
		["nothing", null],
		["half an answer", cutShort],
	])("stands beside it when the answer is %s", async (_, answer) => {
		const f = await editedMemory(h);
		f.answer(() => (typeof answer === "function" ? answer() : answer));
		expect(await says(f, "The kayak is green")).toMatchObject({
			status: "succeeded",
		});
		expect(f.model).toHaveBeenCalledTimes(1);
		// What it costs: the old value stands beside the person's own words,
		// never instead of them, until they remove it.
		await goesOn(f, [
			"Has a garden",
			"The kayak is green",
			"The kayak is purple",
		]);
	});

	it("is not shown when it clearly states what was corrected", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await says(f, "The kayak is green");
		await goesOn(f, ["Has a garden", "The kayak is purple"]);
	});

	it("keeps something true off the page when the judge is wrong, until the person says it again", async () => {
		const f = await editedMemory(h);
		f.answer(() => about("corrected_value"));
		await says(f, "The kayak needs wax");
		await goesOn(f, ["Has a garden", "The kayak is purple"]);
		// The cost of that mistake: they say it once more. The Edit stands.
		await f.say("again", "The kayak needs wax", NEWER);
		expect(f.shown()).toContain("The kayak needs wax");
		expect(f.shown()).toContain("The kayak is purple");
	});

	it.each(["memory_curation_unavailable", "memory_label_unavailable"])(
		"waits out a model that cannot be reached, however long, and is never set aside (%s)",
		async (code) => {
			const f = await editedMemory(h);
			const { NativeMemoryError } = await import("./hindsight-client");
			f.answer(() => {
				throw code === "memory_curation_unavailable"
					? Error("connection refused")
					: new NativeMemoryError(code, true);
			});
			const chat = await f.say(
				"said",
				"The kayak is green",
				LATE,
				joins(f, "said", "The kayak is green"),
			);
			expect(chat.job()).toMatchObject({ status: "failed", errorCode: code });
			// Nothing unjudged is shown while it waits.
			expect(f.shown()).toEqual(["Has a garden", "The kayak is purple"]);

			const steps = await import("./bank-repair-steps");
			const jobs = await import("./delivery-job");
			vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
			const pass = async (minutes: number) => {
				for (let minute = 0; minute < minutes; minute += 5) {
					vi.setSystemTime(Date.now() + 300_000);
					await steps.coordinateBankRepairs({
						kind: jobs.memoryDeliveryJob,
						enqueue: jobs.enqueueMemoryMutation,
					});
					await f.drain();
				}
			};
			f.model.mockClear();
			await pass(6 * 60);
			const kinds = () =>
				f.db
					.select()
					.from(f.s.memoryDeliveryJobs)
					.all()
					.map(({ kind }) => kind);
			expect(kinds()).toEqual(["source"]);
			// Asked again after a quarter of an hour at most, not on every tick.
			expect(f.model.mock.calls.length).toBeGreaterThan(20);
			expect(f.model.mock.calls.length).toBeLessThan(100);
			expect(f.hindsight.facts.has("said")).toBe(true);

			f.answer(keepsEverything);
			await pass(20);
			expect(chat.job()).toMatchObject({ status: "succeeded" });
			expect(kinds()).toEqual(["source"]);
			await goesOn(f, ["Has a garden", "The kayak is purple"]);
		},
		30_000,
	);
});

describe("what an Edit left of its entry as it was", () => {
	const whole = "Owns a boat called Zebrine, moored in Graz";
	const name = "Owns a boat called Zebrine";
	/** An entry of two chats, whose person changed only where the boat is. */
	const edited = async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await f.say("boat", name, LATE);
		await f.say("moor", "Moors the boat in Vienna", LATE, () => {
			f.hindsight.observations.splice(2, 1, {
				id: "o-boat",
				text: "Owns a boat called Zebrine, moored in Vienna",
				facts: ["boat", "moor"],
			});
		});
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["in Graz"], preserve: [name] };
			if ("displayed_observations" in payload || "proposed_facts" in payload)
				return valid;
			return {
				facts: (payload.facts as Array<{ id: string; text: string }>).map(
					({ id, text }) => ({ id, text: text.replace("Vienna", "Graz") }),
				),
			};
		});
		f.hindsight.takes = () => "The boat is moored in Graz";
		await f.act({ kind: "edit", rowId: "o-boat", text: whole });
		// Hindsight shows the untouched fact by itself.
		f.hindsight.observations = f.hindsight.observations.filter(
			({ facts }) => !facts.includes("boat"),
		);
		f.hindsight.observations.push({
			id: "o-name",
			text: name,
			facts: ["boat"],
		});
		f.answer(keepsEverything);
		await f.say("tea", "Drinks green tea", NEWER);
		return f;
	};
	const others = ["Drinks green tea", "Has a garden", "The kayak is purple"];
	/** The Edit was made just now. */
	const afterwards = () => new Date(Date.now() + 60_000);
	const linz = "The boat is moored in Linz";
	const moves = (f: Edited) =>
		f.answer((payload: Payload) =>
			payload.new_assertion
				? {
						relation: "different_value",
						saved_value: "Graz",
						new_value: "Linz",
					}
				: valid,
		);

	it("is said by its card alone while the Edit stands", async () => {
		const f = await edited();
		expect(f.shown()).toEqual([...others, whole].sort());
	});

	it.each([true, false])(
		"is back on the page once a newer chat ended the Edit (Hindsight shows it: %s)",
		async (observed) => {
			const f = await edited();
			moves(f);
			await f.say("linz", linz, afterwards(), () => {
				f.hindsight.observations = f.hindsight.observations.filter(
					({ id, facts }) =>
						!facts.some((fact) => /corrected|moor/.test(fact)) &&
						(observed || id !== "o-name"),
				);
				f.hindsight.observations.push({
					id: "o-linz",
					text: linz,
					facts: [
						"linz",
						...[...f.hindsight.facts.keys()].filter((id) =>
							/corrected|moor/.test(id),
						),
					],
				});
			});
			// The fact nobody touched stays; what the person changed gave way.
			expect(f.shown()).toEqual([...others, linz, name].sort());
			await f.say("maps", "Collects maps", NEWER);
			expect(f.shown()).toEqual(
				["Collects maps", ...others, linz, name].sort(),
			);
		},
	);

	it("is no reason to end the Edit: the newer chat is compared with what they changed", async () => {
		const f = await edited();
		moves(f);
		f.model.mockClear();
		await f.say("linz", linz, afterwards(), () => {
			f.hindsight.observations.push({
				id: "o-linz",
				text: linz,
				facts: [
					"linz",
					...[...f.hindsight.facts.keys()].filter((id) =>
						id.startsWith("corrected"),
					),
				],
			});
		});
		const [asked] = f.model.mock.calls.map(
			([, payload]) =>
				(payload as { saved_facts: Array<{ text: string }> }).saved_facts,
		);
		expect(asked.map(({ text }) => text)).toEqual([
			"The boat is moored in Graz",
			"Moors the boat in Graz",
		]);
	});

	it("goes with the entry when the person removes it", async () => {
		const f = await edited();
		const list = (await import("./native-read")).listMemory(h.userId, {
			scope: { kind: "personal" },
		});
		const card = list.rows.find((row) => row.text === whole);
		await f.act({ kind: "remove", rowId: card?.ref.rowId ?? "" });
		expect(f.shown()).toEqual(others);
		await f.say("maps", "Collects maps", NEWER);
		expect(f.shown()).toEqual(["Collects maps", ...others]);
	});
});

describe("which facts of a changed message repeat what the person took away", () => {
	const facts = [
		{ id: "boat", text: "Owns a boat" },
		{ id: "drum", text: "Plays the drum" },
	];
	const left = async (answer: unknown) => {
		const { repeatsTakenAway } = await import("./curation");
		const found = await repeatsTakenAway(
			{ earlier: ["Owns a boat"], kept: [], now: "Plays the drum", facts },
			async () => (typeof answer === "function" ? answer() : answer),
		);
		return [...found].sort();
	};
	it("leaves out those the answer names", async () => {
		expect(await left({ repeated_fact_ids: ["boat"], unclear: false })).toEqual(
			["boat"],
		);
		expect(await left({ repeated_fact_ids: [], unclear: false })).toEqual([]);
	});
	// It protects a Remove: with no clear answer nothing asked about is learned,
	// which costs the person saying the new part once more.
	it.each([
		["not sure", { repeated_fact_ids: ["boat"], unclear: true }],
		["about another fact", { repeated_fact_ids: ["x"], unclear: false }],
		["without its verdict", { repeated_fact_ids: [] }],
		["nothing", null],
		["half an answer", cutShort],
	])("leaves out every one when the answer is %s", async (_, answer) => {
		expect(await left(answer)).toEqual(["boat", "drum"]);
	});
	it("is asked again when the model cannot be reached", async () => {
		await expect(
			left(() => {
				throw Error("connection refused");
			}),
		).rejects.toMatchObject({
			code: "memory_curation_unavailable",
			retryable: true,
		});
	});
});

describe("an Edit whose record was damaged", () => {
	it("costs only its card: the page, search and export go on without Hindsight's words for it", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await f.say("maps", "Collects maps", NEWER);
		await f.say("tea", "Drinks green tea", NEWER);
		f.db
			.update(f.s.memoryPublishedRows)
			.set({ text: "The kayak is zebrine", nativeText: "The kayak is zebrine" })
			.where(eq(f.s.memoryPublishedRows.nativeId, "o-kayak"))
			.run();
		f.db
			.update(f.s.memoryActions)
			.set({ intentJson: '{"outcome":"accepted","facts":7}' })
			.run();
		// The fact itself is accepted, so it is still said, in its own words.
		expect(f.shown()).toEqual([
			"Collects maps",
			"Drinks green tea",
			"Has a garden",
			"The kayak is purple",
		]);
		const read = await everyReader(h, f, ["kayak"]);
		expect(thatSay(read, "zebrine")).toEqual([]);
	});
});
