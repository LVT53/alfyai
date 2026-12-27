import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	keepsEverything,
	LATE,
	type Payload,
	valid,
} from "./testing/edited-memory";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

/** An Edit that says more than one thing, and a newer chat that is about one of them. */

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-edit-parts");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const applied = { status: "applied" };

/** The person's Edit of the entry that says `value`. */
const edit = (c: SteadyAccount, value: string, text: string) =>
	c.f.act({ kind: "edit", rowId: c.rowOf(value), text });

/** Said an hour later; Hindsight then joins what it taught with what says `others`, in `text`. */
const saysLater = async (
	c: SteadyAccount,
	said: { value: string; text: string },
	others: string[],
	text = said.text,
) => {
	vi.setSystemTime(Date.now() + 3_600_000);
	const { hindsight, fetcher } = c.f;
	const native = fetcher.getMockImplementation();
	fetcher.mockImplementation(async (url, init) => {
		const response = await native?.(url, init);
		if (init?.method === "POST" && String(url).endsWith("/memories")) {
			const about = [...hindsight.facts].flatMap(([id, fact]) =>
				c
					.valuesIn(fact.text)
					.some((value) => [said.value, ...others].includes(value))
					? [id]
					: [],
			);
			hindsight.observations = [
				...hindsight.observations.filter(
					({ facts }) => !facts.some((id) => about.includes(id)),
				),
				{ id: `about-${said.value}`, text, facts: about },
			];
		}
		return response ?? new Response("{}");
	});
	const chat = await c.f.say(
		`chat-${said.value}`,
		said.text,
		new Date(Date.now()),
	);
	if (native) fetcher.mockImplementation(native);
	return chat;
};

describe("an Edit that says two things, one of which a newer chat replaced", () => {
	const twoThings = async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		const [red, blue] = [c.claim("boat"), c.claim("boat")];
		const text = `${red.text}; Owns a drum`;
		expect(await edit(c, "mug", text)).toMatchObject(applied);
		expect(c.f.shown()).toContain(text);
		const chat = await saysLater(c, blue, [red.value]);
		const said = () => c.f.shown().flatMap(c.valuesIn).sort();
		/** What is on the page of all this, now and after one more chat. */
		const shows = async (values: string[]) => {
			const all = ["garden", "purple", ...values].sort();
			expect(said()).toEqual(all);
			await c.send(`more-${Math.random()}`, ["rug"]);
			expect(said().filter((value) => value !== "rug")).toEqual(all);
		};
		return { c, red, blue, chat, said, shows };
	};

	it("goes on saying the other", async () => {
		const { c, blue, shows } = await twoThings();
		await shows(["drum", blue.value]);
		expect(c.f.shown()).toContain("Owns a drum");
	});

	it("asks about each of its facts, and names it once", async () => {
		const { c, red, blue } = await twoThings();
		const asked = c.payloads
			.map((payload) => JSON.parse(payload))
			.filter((payload) => payload.newer_message);
		expect(asked).toHaveLength(1);
		expect(asked).toMatchObject([
			{
				saved_memory: `${red.text}; Owns a drum`,
				saved_at: expect.any(String),
				saved_facts: [
					{ id: "1", text: red.text },
					{ id: "2", text: "Owns a drum" },
				],
				newer_message: { text: blue.text, said_at: expect.any(String) },
				learned_facts: [blue.text],
			},
		]);
	});

	it("still says it once the newer chat is deleted, and not the old value", async () => {
		const { c, chat, shows } = await twoThings();
		await c.f.forget(chat.source.id);
		await shows(["drum"]);
	});

	it("does not say the old value again when Hindsight makes a new entry of it", async () => {
		const { c, red, blue, shows } = await twoThings();
		const [old] = [...c.f.hindsight.facts].find(([, { text }]) =>
			text.includes(red.value),
		) ?? [""];
		c.f.hindsight.observations.push({
			id: "again",
			text: red.text,
			facts: [old],
		});
		await shows(["drum", blue.value]);
	});

	it("is over once a second newer chat replaced the rest", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		const [red, blue] = [c.claim("boat"), c.claim("boat")];
		const [oak, ash] = [c.claim("tent"), c.claim("tent")];
		await edit(c, "mug", `${red.text}; ${oak.text}`);
		await saysLater(c, blue, [red.value]);
		expect(c.f.shown()).toContain(oak.text);
		await saysLater(c, ash, [oak.value]);
		expect(c.f.shown()).toEqual(
			["Has a garden", "The kayak is purple", blue.text, ash.text].sort(),
		);
	});

	it("does not lose what is left to an older chat learned late", async () => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		const [red, blue] = [c.claim("boat"), c.claim("boat")];
		const [oak, elm] = [c.claim("tent"), c.claim("tent")];
		await edit(c, "mug", `${red.text}; ${oak.text}`);
		await saysLater(c, blue, [red.value]);
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const response = await native?.(url, init);
			const about = [...c.f.hindsight.facts].flatMap(([id, { text }]) =>
				[oak.value, elm.value].some((value) => text.includes(value))
					? [id]
					: [],
			);
			c.f.hindsight.observations = [
				...c.f.hindsight.observations.filter(
					({ facts }) => !facts.some((id) => about.includes(id)),
				),
				{ id: "tents", text: elm.text, facts: about },
			];
			return response ?? new Response("{}");
		});
		await c.f.say("late", elm.text, LATE);
		expect(c.f.shown().join()).not.toContain(elm.value);
		expect(c.f.shown()).toContain(oak.text);
	});

	it("can be edited again: what was replaced stays so", async () => {
		const { c, blue, shows } = await twoThings();
		expect(await edit(c, "drum", "Owns a lamp")).toMatchObject(applied);
		await shows(["lamp", blue.value]);
		expect(c.f.shown()).toContain("Owns a lamp");
	});

	it("can have the rest removed: what was replaced stays so", async () => {
		const { c, blue, shows } = await twoThings();
		expect(await c.change("remove", "drum")).toMatchObject(applied);
		await shows([blue.value]);
	});

	it("tells Hindsight's own story of both values, and never the old one alone", async () => {
		const { c, red, blue } = await twoThings();
		const story = `The boat was ${red.value} and is ${blue.value} now`;
		const [entry] = c.f.hindsight.observations.filter(
			({ id }) => id === `about-${blue.value}`,
		);
		entry.text = story;
		await c.send("two", ["rug"]);
		expect(c.f.shown()).toContain(story);
		entry.text = red.text;
		await c.send("three", ["bell"]);
		expect(c.f.shown().join()).not.toContain(red.value);
		expect(c.f.shown()).toContain(blue.text);
	});
});

describe("an Edit whose one fact a newer chat replaced in part", () => {
	const whole = "Anna is five and goes to school in Utrecht";
	const six = "Anna is six and goes to school in Utrecht";
	/** `joined` is how Hindsight words the two together, if it joins them. */
	const saidSix = async (joined?: string) => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await f.say("anna", "Anna is five", LATE);
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["school"], preserve: ["five"] };
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: {
						facts: (payload.facts as Array<{ id: string }>).map(({ id }) => ({
							id,
							text: "",
						})),
					};
		});
		await f.act({ kind: "edit", rowId: "o-anna", text: whole });
		expect(f.shown()).toContain(whole);
		f.answer((payload: Payload) =>
			payload.new_assertion
				? {
						relation: "different_value",
						saved_value: "five",
						new_value: "six",
					}
				: valid,
		);
		vi.setSystemTime(Date.now() + 60_000);
		const chat = await f.say("six", "Anna is six", new Date(), () => {
			const own = f.hindsight.observations.find(({ facts }) =>
				facts.some((id) => id.startsWith("corrected")),
			);
			if (joined && own) {
				own.text = joined;
				own.facts = [...own.facts, "six"];
			} else
				f.hindsight.observations = [
					...f.hindsight.observations.filter((other) => other !== own),
					{ id: "o-six", text: "Anna is six", facts: ["six"] },
				];
		});
		f.answer(keepsEverything);
		const anna = () => f.shown().filter((text) => text.includes("Anna"));
		return { f, chat, anna };
	};

	it("shows Hindsight's entry over both, which has the rest", async () => {
		const { f, chat, anna } = await saidSix(six);
		expect(anna()).toEqual([six]);
		await f.say("maps", "Collects maps", new Date());
		expect(anna()).toEqual([six]);
		// The rest goes with that entry: nobody else says it without the old value.
		await f.forget(chat.source.id);
		await f.say("tea", "Drinks green tea", new Date());
		expect(anna()).toEqual([]);
	});

	it.each([
		["shows only the newer", undefined],
		["words them by the old value", whole],
	])("shows the new value alone when Hindsight %s", async (_, joined) => {
		const { f, anna } = await saidSix(joined);
		expect(anna()).toEqual(["Anna is six"]);
		await f.say("maps", "Collects maps", new Date());
		expect(anna()).toEqual(["Anna is six"]);
	});
});

describe("an Edit the judge has no reason to refuse", () => {
	it.each([
		["adds one thing", ["mug"], "Owns a mug; Owns a lamp"],
		["adds two things", ["mug"], "Owns a mug; Owns a lamp; Owns a vase"],
		["replaces it all", ["mug"], "Owns a lamp"],
		["rewords it", ["mug"], "Has got a mug"],
		["corrects one of two", ["mug", "bell"], "Owns a mug; Owns a lamp"],
		["takes one of two away", ["mug", "bell"], "Owns a mug"],
		["adds one to two", ["mug", "bell"], "Owns a mug; Owns a bell; Owns a rug"],
		[
			"replaces one and adds another",
			["mug", "bell"],
			"Owns a mug; Owns a lamp; Owns a rug",
		],
	])("is applied when it %s", async (_, said, text) => {
		for (const later of [false, true]) {
			const c = await steadyAccount(h);
			await c.send(`one-${later}`, said);
			if (said.length > 1) {
				const facts = [...c.f.hindsight.facts.keys()].filter((id) =>
					said.some((value) =>
						c.f.hindsight.facts.get(id)?.text.includes(value),
					),
				);
				c.f.hindsight.observations = c.f.hindsight.observations.filter(
					({ facts: [id] }) => !facts.includes(id),
				);
				c.f.hindsight.observations.push({
					id: `both-${later}`,
					text: said.map((value) => `Owns a ${value}`).join("; "),
					facts,
				});
				await c.send(`joined-${later}`, ["drum"]);
			}
			if (later) await c.send("two", ["drum"]);
			expect(await edit(c, said[0], text)).toMatchObject(applied);
			expect(c.f.shown()).toContain(text);
			h.cleanup();
			h = await bootEngine("memory-edit-parts");
		}
	});
});

describe("a fact Hindsight filed under an entry that never said it", () => {
	it("is on the page beside an Edit of that entry", async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		await f.say("cat", "Owns a cat", LATE);
		await f.say("tea", "Drinks green tea", LATE, () => {
			f.hindsight.observations = [
				{ id: "o-garden", text: "Has a garden", facts: ["garden", "cat"] },
				{ id: "o-kayak", text: "The kayak is purple", facts: ["purple"] },
				{ id: "o-tea", text: "Drinks green tea", facts: ["tea"] },
			];
		});
		f.hindsight.takes = () => "The garden is big";
		f.model.mockImplementation(async (_prompt, input) => {
			const payload = input as Record<string, unknown>;
			if (!("edit_plan" in payload))
				return { forget: [], replace: ["big"], preserve: [] };
			return "proposed_facts" in payload || "displayed_observations" in payload
				? valid
				: { facts: payload.facts };
		});
		const text = "Has a big garden";
		expect(
			await f.act({ kind: "edit", rowId: "o-garden", text }),
		).toMatchObject(applied);
		const shown = [
			"Drinks green tea",
			text,
			"Owns a cat",
			"The kayak is purple",
		];
		expect(f.shown()).toEqual([...shown].sort());
		f.answer(keepsEverything);
		await f.say("maps", "Collects maps", LATE, () => {
			f.hindsight.observations.push(
				{ id: "o-cat", text: "Owns a cat", facts: ["cat"] },
				{ id: "o-maps", text: "Collects maps", facts: ["maps"] },
			);
		});
		expect(f.shown()).toEqual(["Collects maps", ...shown].sort());
		// It is no part of the Edit: removing that leaves it.
		const card = f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.find((row) => row.text === text);
		await f.act({ kind: "remove", rowId: card?.nativeId ?? "" });
		expect(f.shown()).toEqual(
			["Collects maps", ...shown.filter((other) => other !== text)].sort(),
		);
	});
});

describe("a fact an edited entry may say in other words", () => {
	const text = "Has a big garden; Owns a bell";
	const line = "Was given a bell at work";
	const besideCard = async () => {
		const f = await editedMemory(h);
		f.answer(keepsEverything);
		const chat = await f.say("bell", line, LATE, () => {
			f.hindsight.observations = [
				{
					id: "o-garden",
					text: "Has a garden; Owns a bell",
					facts: ["garden", "bell"],
				},
				{ id: "o-kayak", text: "The kayak is purple", facts: ["purple"] },
			];
		});
		f.hindsight.takes = () => "The garden is big";
		/** The judge has the facts named changed to this. */
		const change = (
			facts: Record<string, string>,
			plan: { forget?: string[]; replace?: string[] },
		) =>
			f.model.mockImplementation(async (_prompt, input) => {
				const payload = input as Record<string, unknown>;
				if (!("edit_plan" in payload))
					return { forget: [], replace: [], preserve: [], ...plan };
				return "proposed_facts" in payload ||
					"displayed_observations" in payload
					? valid
					: {
							facts: (payload.facts as Array<{ id: string; text: string }>).map(
								({ id, text }) => ({ id, text: facts[id] ?? text }),
							),
						};
			});
		change({}, { replace: ["big"] });
		expect(
			await f.act({ kind: "edit", rowId: "o-garden", text }),
		).toMatchObject(applied);
		// Nobody can tell that both say the same.
		expect(f.shown()).toEqual([text, "The kayak is purple", line].sort());
		const rowOf = (words: string) =>
			f.pub
				.readPublishedMemory(h.userId, f.bank.id)
				.find((row) => row.text === words)?.nativeId ?? "";
		const saysBell = () => {
			const bank = f.db.select().from(f.s.memoryBanks).get();
			return [bank?.generation, bank?.previousGeneration]
				.flatMap((generation) =>
					generation
						? f.pub.readPublishedMemory(h.userId, f.bank.id, generation)
						: [],
				)
				.some((row) => row.text.includes("bell"));
		};
		return { f, chat, change, rowOf, saysBell };
	};

	it("is said nowhere once its chat is deleted", async () => {
		const { f, chat, saysBell } = await besideCard();
		await f.forget(chat.source.id);
		expect(saysBell()).toBe(false);
		expect(f.shown().join()).toContain("garden is big");
	});

	it("goes with the card when the person removes that", async () => {
		const { f, change, rowOf, saysBell } = await besideCard();
		change({ garden: "", bell: "" }, { forget: ["garden", "bell"] });
		expect(await f.act({ kind: "remove", rowId: rowOf(text) })).toMatchObject(
			applied,
		);
		expect(saysBell()).toBe(false);
	});

	it("is changed with the card", async () => {
		const { f, change, rowOf } = await besideCard();
		change({ bell: "" }, { forget: ["bell"] });
		const without = "Has a big garden";
		expect(
			await f.act({ kind: "edit", rowId: rowOf(text), text: without }),
		).toMatchObject(applied);
		expect(f.shown()).toEqual([without, "The kayak is purple"]);
	});

	it("takes the card's words along when the person removes it by itself", async () => {
		const { f, change, rowOf, saysBell } = await besideCard();
		change({ bell: "" }, { forget: ["bell"] });
		expect(await f.act({ kind: "remove", rowId: rowOf(line) })).toMatchObject(
			applied,
		);
		expect(saysBell()).toBe(false);
		expect(f.shown().join()).toContain("garden is big");
	});
});
