import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	keepsEverything,
	LATE,
	NEWER,
	valid,
} from "./testing/edited-memory";

/**
 * Which facts of an entry the text the person saved says: the judge's answer,
 * asked with the Edit's plan and recorded with it.
 */

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-edit-stated");
});
afterEach(() => {
	vi.restoreAllMocks();
	h.cleanup();
});

const applied = { status: "applied" };
const after = () => new Date(Date.now() + 60_000);

interface EntryFact {
	id: string;
	text: string;
}
type Answer = (facts: EntryFact[]) => Record<string, unknown>;
/** By their texts, which the saved text says; it says nothing of the others. */
const says =
	(...texts: string[]): Answer =>
	(facts) => {
		const idsOf = (said: boolean) =>
			facts
				.filter(({ text }) => texts.includes(text) === said)
				.map(({ id }) => id);
		return { fully_said: idsOf(true), not_said: idsOf(false) };
	};
const noAnswer: Answer = () => ({ fully_said: null });

interface Entry {
	/** What the entry says, which is all it says of its two facts. */
	own: string;
	/** What it holds besides. */
	other: string;
	/** What the person makes of it, and what that teaches Hindsight. */
	card: string;
	adds: string;
}
const garden: Entry = {
	own: "Has a shed",
	other: "Owns a cat",
	card: "Has a big shed",
	adds: "The shed is big",
};
const bell: Entry = {
	own: "Has a shed; Owns a bell",
	other: "Was given a bell at work",
	card: "Has a big shed; Owns a bell",
	adds: "The shed is big",
};

/** An entry over two chats' facts, `own` and `other`, that the person edits. */
async function edited({ own, other, card, adds }: Entry, answer: Answer) {
	const f = await editedMemory(h);
	f.answer(keepsEverything);
	const first = await f.say("own", own.split("; ")[0], LATE);
	const second = await f.say("other", other, LATE);
	await f.say("tea", "Drinks green tea", NEWER, () => {
		f.hindsight.observations = f.hindsight.observations.filter(
			({ id }) => id !== "o-own" && id !== "o-other",
		);
		f.hindsight.observations.push(
			{ id: "o-both", text: own, facts: ["own", "other"] },
			{ id: "o-tea", text: "Drinks green tea", facts: ["tea"] },
		);
	});
	f.hindsight.takes = () => adds;
	const asked: EntryFact[][] = [];
	/** The judge changes the facts named, by id, to this, and finds it right. */
	const change = (
		facts: Record<string, string>,
		plan: { forget?: string[]; replace?: string[] },
		says = answer,
	) =>
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as {
				entry_facts?: EntryFact[];
				facts: EntryFact[];
			};
			if (!("edit_plan" in payload)) {
				const { entry_facts } = payload;
				if (entry_facts) asked.push(entry_facts);
				return {
					forget: [],
					replace: [],
					preserve: [],
					...plan,
					...(entry_facts && says(entry_facts)),
				};
			}
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: {
						facts: payload.facts.map(({ id, text }) => ({
							id,
							text: facts[id] ?? text,
						})),
					};
		});
	change({}, { replace: [adds] });
	const rowOf = (words: string) =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.find((row) => row.text === words)?.nativeId ??
		expect.fail(`no line ${words}`);
	const edit = (words: string, text: string) =>
		f.act({ kind: "edit", rowId: rowOf(words), text });
	const remove = (words: string) =>
		f.act({ kind: "remove", rowId: rowOf(words) });
	expect(await edit(own, card)).toMatchObject(applied);
	/** Hindsight shows each fact by itself from now on, as another chat arrives. */
	const splitUp = async () => {
		f.answer(keepsEverything);
		await f.say("maps", "Collects maps", after(), () => {
			f.hindsight.observations = f.hindsight.observations.filter(
				({ facts }) => !facts.includes("own") && !facts.includes("other"),
			);
			f.hindsight.observations.push(
				{ id: "o-own2", text: own, facts: ["own"] },
				{ id: "o-other2", text: other, facts: ["other"] },
				{ id: "o-maps", text: "Collects maps", facts: ["maps"] },
			);
		});
	};
	/** The page without what no test here is about. */
	const page = () =>
		f
			.shown()
			.filter(
				(text) =>
					![
						"Has a garden",
						"The kayak is purple",
						"Drinks green tea",
						"Collects maps",
					].includes(text),
			);
	/** Whether this page or the one before still says it. */
	const isSaid = (word: string) => {
		const bank = f.db.select().from(f.s.memoryBanks).get();
		return [bank?.generation, bank?.previousGeneration]
			.flatMap((generation) =>
				generation
					? f.pub.readPublishedMemory(h.userId, f.bank.id, generation)
					: [],
			)
			.some((row) => row.text.includes(word));
	};
	return {
		f,
		first,
		second,
		asked,
		change,
		edit,
		remove,
		splitUp,
		page,
		isSaid,
	};
}

/** Pairs that words cannot tell apart. */
const ALIKE: Array<[string, Entry]> = [
	[
		"a name",
		{
			own: "Anna is five",
			other: "Anna is allergic to nuts",
			card: "Anna is five and likes horses",
			adds: "Anna likes horses",
		},
	],
	[
		"a place, and a verb that says little",
		{
			own: "Lives in Vienna",
			other: "Works in Vienna",
			card: "Lives in Vienna since 2019",
			adds: "Lives there since 2019",
		},
	],
	[
		"a thing",
		{
			own: "Paul has a tennis racket",
			other: "Paula plays tennis",
			card: "Paul has a new tennis racket",
			adds: "The racket is new",
		},
	],
	[
		"all but the ending of a name",
		{
			own: "Martin lives in Graz",
			other: "Martina lives in Graz",
			card: "Martin lives in Graz, in Lend",
			adds: "It is in Lend",
		},
	],
	[
		"all but a digit",
		{
			own: "The flat costs 120000",
			other: "The car costs 120005",
			card: "The flat costs 120000 and is by the car park",
			adds: "It is by the car park",
		},
	],
	[
		"a possession",
		{
			own: "Has a shed",
			other: "Grows tomatoes in the shed",
			card: "Has a big shed",
			adds: "It is big",
		},
	],
];

describe("a fact the entry held and the saved text does not say", () => {
	it.each(ALIKE)(
		"shares %s with it and keeps its line, also when the card is removed",
		async (_shared, entry) => {
			const c = await edited(entry, says(entry.own));
			const both = [entry.card, entry.other].sort();
			expect(c.page()).toEqual(both);
			await c.splitUp();
			expect(c.page()).toEqual(both);
			c.change({ own: "" }, { forget: ["it"] });
			expect(await c.remove(entry.card)).toMatchObject(applied);
			expect(c.page()).toEqual([entry.other]);
			c.f.answer(keepsEverything);
			await c.f.say("last", "Sings", after());
			expect(c.page()).toEqual([entry.other, "Sings"].sort());
		},
	);

	it("leaves the card's words as they are when its chat is deleted", async () => {
		const c = await edited(garden, says(garden.own));
		expect(c.page()).toEqual([garden.card, garden.other]);
		await c.f.forget(c.second.source.id);
		expect(c.page()).toEqual([garden.card]);
		expect(c.isSaid("cat")).toBe(false);
	});

	it("stays when the person edits the card again", async () => {
		const c = await edited(garden, says(garden.own));
		c.change({}, { replace: ["red"] }, says(garden.own, garden.adds));
		c.f.hindsight.takes = () => "The shed is red";
		expect(await c.edit(garden.card, "Has a big red shed")).toMatchObject(
			applied,
		);
		// Its text might have said it.
		expect(c.asked[1].map(({ text }) => text).sort()).toEqual(
			[garden.adds, garden.other, garden.own].sort(),
		);
		expect(c.page()).toEqual(["Has a big red shed", garden.other]);
	});
});

describe("an Edit that only words the entry differently", () => {
	it.each([
		["denies", says(garden.own)],
		[
			"leaves out",
			(facts: EntryFact[]) => ({ ...says(garden.own)(facts), not_said: [] }),
		],
	] as Array<[string, Answer]>)(
		"keeps the line of a fact the judge %s, however Hindsight files it",
		async (_answer, answer) => {
			const reworded = { ...garden, card: "There is a shed", adds: "" };
			const { page, splitUp, change, remove } = await edited(reworded, answer);
			expect(page()).toEqual([garden.other, "There is a shed"]);
			await splitUp();
			expect(page()).toEqual([garden.other, "There is a shed"]);
			change({ own: "" }, { forget: ["shed"] });
			expect(await remove("There is a shed")).toMatchObject(applied);
			expect(page()).toEqual([garden.other]);
		},
	);

	it("holds all it was made on when the judge says none of it is said", async () => {
		const reworded = { ...garden, card: "There is a shed", adds: "" };
		const { page, first, f } = await edited(reworded, () => ({
			fully_said: [],
			not_said: [],
		}));
		expect(page()).toContain("There is a shed");
		await f.forget(first.source.id);
		expect(page().join()).not.toContain("shed");
	});
});

describe("a fact the card says in part, of which the judge says it does not", () => {
	const bela: Entry = {
		own: "Has a shed",
		other: "Owns a cat called Bela",
		card: "Has a big shed and a cat",
		adds: "The shed is big",
	};

	it("leaves the page whole when its chat is deleted", async () => {
		const c = await edited(bela, says(bela.own));
		expect(c.page()).toEqual([bela.card, bela.other]);
		await c.f.forget(c.second.source.id);
		expect(c.page()).toEqual([bela.own, bela.adds].sort());
		expect(c.isSaid("cat")).toBe(false);
	});

	it("leaves the page whole when the person removes its line", async () => {
		const c = await edited(bela, says(bela.own));
		c.change({ other: "" }, { forget: ["it"] });
		expect(await c.remove(bela.other)).toMatchObject(applied);
		expect(c.page()).toEqual([bela.own, bela.adds].sort());
		c.f.answer(keepsEverything);
		await c.f.say("last", "Sings", after());
		expect(c.isSaid("cat")).toBe(false);
	});
});

describe("the answer about an entry's facts", () => {
	it("is asked for once, with the plan, by short ids", async () => {
		const c = await edited(garden, says(garden.own));
		expect(c.asked).toHaveLength(1);
		expect(c.asked[0].map(({ id }) => id)).toEqual(["1", "2"]);
		expect(c.asked[0].map(({ text }) => text).sort()).toEqual(
			[garden.other, garden.own].sort(),
		);
		await c.splitUp();
		expect(c.asked).toHaveLength(1);
	});

	it("leaves a fact on its line while it is missing, whatever else Hindsight files it under", async () => {
		const c = await edited(garden, noAnswer);
		const lines = [garden.card, garden.other, garden.own].sort();
		expect(c.page()).toEqual(lines);
		c.f.answer(keepsEverything);
		const files = (id: string, text: string, ...words: string[]) =>
			c.f.say(id, text, after(), () => {
				c.f.hindsight.observations = c.f.hindsight.observations.filter(
					({ facts }) => !facts.includes("other"),
				);
				c.f.hindsight.observations.push({
					id: "o-filed",
					text: [text, ...words].join("; "),
					facts: [id, "other"],
				});
			});
		// Not said there, the person could not know that it is still remembered.
		await files("flute", "Plays the flute");
		expect(c.page()).toEqual([...lines, "Plays the flute"].sort());
		await c.f.forget(c.first.source.id);
		expect(c.page()).toContain(garden.other);
		await files("harp", "Plays the harp", garden.other);
		expect(c.page()).toContain(`Plays the harp; ${garden.other}`);
		expect(c.page()).not.toContain(garden.other);
	});

	it.each<[string, Answer]>([
		["is missing", noAnswer],
		["names neither", () => ({ fully_said: [], not_said: [] })],
		[
			"names ids nobody asked about",
			() => ({
				fully_said: ["3", "own", 1],
				not_said: ["0"],
			}),
		],
		[
			"says both of each",
			(facts) => ({
				fully_said: facts.map(({ id }) => id),
				not_said: facts.map(({ id }) => id),
			}),
		],
	])("leaves each its own line when it %s", async (_how, answer) => {
		const c = await edited(garden, answer);
		// The line of what the card does say is there twice: nobody can tell.
		const all = [garden.card, garden.other, garden.own].sort();
		expect(c.page()).toEqual(all);
		await c.splitUp();
		expect(c.page()).toEqual(all);
	});

	it("does not hide a fact the saved text shares no word with, whatever it says", async () => {
		const c = await edited(garden, says(garden.own, garden.other));
		expect(c.page()).toEqual([garden.card, garden.other]);
		await c.splitUp();
		expect(c.page()).toEqual([garden.card, garden.other]);
	});

	it("is not needed for a fact whose very words stand in the saved text", async () => {
		const c = await edited(
			{ ...garden, card: "Has a shed. It is big." },
			noAnswer,
		);
		expect(c.page()).toEqual(["Has a shed. It is big.", garden.other]);
	});

	it("leaves what it says is not there its line when only the wording changed", async () => {
		// Unclear about the shed, clear about the cat, which the entry never said.
		const card = "There is a shed";
		const c = await edited({ ...garden, card, adds: "" }, (facts) => ({
			fully_said: [],
			not_said: facts
				.filter(({ text }) => text === garden.other)
				.map(({ id }) => id),
		}));
		expect(c.page()).toEqual([garden.other, card]);
		await c.splitUp();
		expect(c.page()).toEqual([garden.other, card]);
	});

	it("is asked for again when nothing of it was kept", async () => {
		const f = await editedMemory(h);
		f.hindsight.takes = () => "The garden is big";
		let tries = 0;
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as { facts: EntryFact[] };
			if (!("edit_plan" in payload)) {
				if (!tries++) throw Error("the worker stopped");
				return {
					forget: [],
					replace: ["big"],
					preserve: [],
					fully_said: ["1"],
					not_said: [],
				};
			}
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: { facts: payload.facts };
		});
		expect(
			await f.act({
				kind: "edit",
				rowId: "o-garden",
				text: "Has a big garden",
			}),
		).toMatchObject(applied);
		expect(tries).toBe(2);
		expect(f.shown()).toEqual(["Has a big garden", "The kayak is purple"]);
	});

	it("is kept when what comes after it has to be tried again", async () => {
		const f = await editedMemory(h);
		f.hindsight.takes = () => "The garden is big";
		let [asked, tries] = [0, 0];
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as { facts: EntryFact[] };
			if (!("edit_plan" in payload)) {
				// Another answer than the first would show that it was asked again.
				return {
					forget: [],
					replace: ["big"],
					preserve: [],
					fully_said: asked++ ? [] : ["1"],
					not_said: [],
				};
			}
			if ("proposed_facts" in payload || "displayed_observations" in payload)
				return valid;
			if (!tries++) throw Error("the worker stopped");
			return { facts: payload.facts };
		});
		expect(
			await f.act({
				kind: "edit",
				rowId: "o-garden",
				text: "Has a big garden",
			}),
		).toMatchObject(applied);
		expect([asked, tries]).toEqual([1, 2]);
		expect(f.shown()).toEqual(["Has a big garden", "The kayak is purple"]);
	});
});

describe("a fact the card may say in other words", () => {
	it("is said nowhere once its chat is deleted", async () => {
		const c = await edited(bell, noAnswer);
		expect(c.page()).toContain(bell.card);
		expect(c.page()).toContain(bell.other);
		await c.f.forget(c.second.source.id);
		expect(c.isSaid("bell")).toBe(false);
		expect(c.f.shown().join()).toContain("shed is big");
	});

	it("is not gone from a card whose judge denies what all its words say", async () => {
		const c = await edited(
			{
				...bell,
				other: "Owns the bell",
				card: "Has a big shed and owns a bell",
			},
			says(),
		);
		expect(c.page()).toContain("Owns the bell");
		await c.f.forget(c.second.source.id);
		expect(c.isSaid("bell")).toBe(false);
	});

	it("keeps its line when the person removes the card", async () => {
		const c = await edited(bell, noAnswer);
		c.change({ own: "" }, { forget: ["shed"] });
		expect(await c.remove(bell.card)).toMatchObject(applied);
		// Nobody could tell that of the other either: Hindsight's entry of both.
		expect(c.page()).toEqual([bell.own]);
	});

	it("takes the card's words along when the person removes it by itself", async () => {
		const c = await edited(bell, noAnswer);
		c.change({ other: "" }, { forget: ["bell"] });
		expect(await c.remove(bell.other)).toMatchObject(applied);
		expect(c.isSaid("bell")).toBe(false);
		expect(c.f.shown().join()).toContain("shed is big");
	});

	it("is asked about again with the person's next Edit, which leaves its line", async () => {
		const c = await edited(bell, noAnswer);
		const text = "Has a big red shed";
		c.change({}, { forget: ["bell"], replace: ["red"] }, says("Has a shed"));
		c.f.hindsight.takes = () => "The shed is red";
		expect(await c.edit(bell.card, text)).toMatchObject(applied);
		expect(c.asked[1].map((fact) => fact.text).sort()).toEqual(
			["Has a shed", bell.adds, bell.other].sort(),
		);
		expect(c.page()).toEqual(expect.arrayContaining([text, bell.other]));
		// The new words say nothing of it, and stay without it.
		await c.f.forget(c.second.source.id);
		expect(c.page()).toContain(text);
		expect(c.isSaid("bell")).toBe(false);
	});
});
