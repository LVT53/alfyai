import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	editedMemory,
	keepsEverything,
	LATE,
	type Payload,
	valid,
} from "./testing/edited-memory";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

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

describe("a value a chat replaced in an Edit, and another chat after that", () => {
	/** The boat is red in the Edit, then blue, then white: Hindsight has one entry about it. */
	const twice = async (more: string) => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		const [red, blue, white] = [1, 2, 3].map(() => c.claim("boat"));
		expect(await edit(c, "mug", `${red.text}${more}`)).toMatchObject(applied);
		await saysLater(c, blue, [red.value]);
		const said = () => c.f.shown().flatMap(c.valuesIn);
		return { c, red, blue, white, said };
	};

	it.each([
		["all of it", ""],
		["a part of it", "; Owns a drum"],
	])(
		"shows the last value only, when the first replaced %s",
		async (_part, more) => {
			const { c, red, blue, white, said } = await twice(more);
			expect(said()).toContain(blue.value);
			const chat = await saysLater(c, white, [red.value, blue.value]);
			const { recallMemory } = await import("../memory-context/native");
			const hold = async () => {
				expect(said()).toContain(white.value);
				expect(said()).not.toContain(red.value);
				expect(said()).not.toContain(blue.value);
				if (more) expect(said()).toContain("drum");
				const recalled = await recallMemory(h.userId, {
					conversationId: "garden-chat",
					query: "What is my boat",
					tokenBudget: 2000,
				});
				expect(
					recalled
						.flatMap(({ text }) => c.valuesIn(text))
						.filter((value) => [red.value, blue.value].includes(value)),
				).toEqual([]);
			};
			await hold();
			await c.send("more", ["rug"]);
			await hold();
			// With that chat gone, what it had replaced is so again, but not the Edit's.
			await c.f.forget(chat.source.id, () => {
				const hindsight = c.f.hindsight;
				hindsight.observations.push({
					id: "boat-again",
					text: blue.text,
					facts: [...hindsight.facts]
						.filter(([, { text }]) =>
							[red.value, blue.value].some((value) => text.includes(value)),
						)
						.map(([id]) => id),
				});
			});
			expect(said()).toContain(blue.value);
			expect(said()).not.toContain(red.value);
		},
	);

	it("stays on the page when Hindsight joins it with a later fact and leaves it out", async () => {
		const { c, red, blue, said } = await twice("");
		await saysLater(
			c,
			{ value: "rug", text: "Owns a rug" },
			[red.value, blue.value],
			"Owns a rug, goes sailing",
		);
		expect(said()).toContain(blue.value);
		await c.send("more", ["bell"]);
		expect(said()).toContain(blue.value);
		expect(said()).not.toContain(red.value);
	});

	it("stays on the page when the chat it shared its entry with is deleted", async () => {
		const { c, red, blue, said } = await twice("");
		const { hindsight } = c.f;
		await saysLater(c, { value: "rug", text: "Owns a rug" }, []);
		const chat = await saysLater(
			c,
			{ value: "bell", text: "Owns a bell" },
			[red.value, blue.value],
			`${blue.text}; Owns a bell`,
		);
		const [seen] = hindsight.observations.filter(({ text }) =>
			text.includes("rug"),
		);
		// Another entry has it too, and does not say it.
		const [id] =
			[...hindsight.facts].find(([, { text }]) => text === blue.text) ?? [];
		seen.facts.push(id ?? "");
		await c.send("more", ["vase"]);
		expect(said()).toContain(blue.value);
		await c.f.forget(chat.source.id);
		expect(said()).toContain(blue.value);
		expect(said()).not.toContain(red.value);
	});

	it("stays on the page when nobody can tell whether the later chat changed it", async () => {
		const { c, red, blue, white, said } = await twice("");
		const judge = c.f.model.getMockImplementation();
		let asked = 0;
		c.f.model.mockImplementation(async (prompt, payload) => {
			if (!(payload as { saved_facts?: unknown }).saved_facts)
				return judge?.(prompt, payload);
			asked++;
			return { replaced: [{ id: "1" }] };
		});
		await saysLater(c, white, [red.value, blue.value]);
		expect(asked).toBe(1);
		expect(said()).toEqual(expect.arrayContaining([blue.value, white.value]));
		expect(said()).not.toContain(red.value);
	});
});

describe("a judge that names the wrong fact of an Edit", () => {
	it.each(["another", "every"])(
		"ends only the one that has the old value, naming %s",
		async (named) => {
			const c = await steadyAccount(h);
			await c.send("one", ["mug"]);
			const [red, blue, oak] = [
				c.claim("boat"),
				c.claim("boat"),
				c.claim("tent"),
			];
			await edit(c, "mug", `${red.text}; ${oak.text}`);
			const judge = c.f.model.getMockImplementation();
			c.f.model.mockImplementation(async (prompt, payload) => {
				const answer = (await judge?.(prompt, payload)) as {
					replaced?: Array<{ id: string }>;
				};
				const { saved_facts } = payload as { saved_facts?: { id: string }[] };
				const [found] = answer?.replaced ?? [];
				return found && saved_facts
					? {
							replaced: (named === "every" ? saved_facts : [{ id: "2" }]).map(
								({ id }) => ({ ...found, id }),
							),
						}
					: answer;
			});
			await saysLater(c, blue, [red.value]);
			if (judge) c.f.model.mockImplementation(judge);
			await c.send("more", ["bell"]);
			const said = c.f.shown().flatMap(c.valuesIn);
			expect(said).toEqual(expect.arrayContaining([oak.value, blue.value]));
			expect(said.includes(red.value)).toBe(named === "another");
		},
	);
});

describe("an Edit of what Hindsight had joined with something whose Remove is not done", () => {
	it.each([
		["words it anew", "Has got a lamp"],
		["adds to it", "Owns a lamp; Owns a drum"],
	])("is on the page at once when it %s", async (_how, text) => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug"]);
		await c.f.say("lamp-chat", "Owns a lamp", LATE);
		c.join(["mug"], ["lamp"]);
		c.refuseResult.on = true;
		await c.change("remove", "mug");
		c.refuseResult.on = false;
		expect(c.jobs()).toEqual([
			"action failed memory_dependency_check_rejected",
		]);
		expect(await edit(c, "lamp", text)).toMatchObject(applied);
		expect(c.f.shown()).toContain(text);
		expect(c.page()).not.toContain("mug");
	});
});

describe("a message the person changes after they corrected what it said", () => {
	/** Memory had learned a mug from it; the person made it a vase on the page. */
	const corrected = async () => {
		const c = await steadyAccount(h);
		for (const value of ["mug", "vase", "bell"]) c.things.set(value, "cup");
		await c.send("zero", ["drum"]);
		await c.send("one", ["mug"]);
		expect(await edit(c, "mug", "Owns a vase")).toMatchObject(applied);
		return c;
	};
	/** From now on Hindsight joins these with the vase, and says only them. */
	const joinsVaseWith = (c: SteadyAccount, values: string[]) => {
		const { hindsight, fetcher } = c.f;
		const native = fetcher.getMockImplementation();
		fetcher.mockImplementation(async (url, init) => {
			const response = await native?.(url, init);
			const about = [...hindsight.facts].flatMap(([id, { text }]) =>
				c.valuesIn(text).some((value) => ["vase", ...values].includes(value))
					? [id]
					: [],
			);
			if (about.length > 1)
				hindsight.observations = [
					...hindsight.observations.filter(
						({ facts }) => !facts.some((id) => about.includes(id)),
					),
					{
						id: "cups",
						text: values.map((value) => `Owns a ${value}`).join("; "),
						facts: about,
					},
				];
			return response ?? new Response("{}");
		});
	};
	/** What the judge is told was said, wherever it is asked about an Edit. */
	const told = (c: SteadyAccount) =>
		c.payloads
			.map((payload) => JSON.parse(payload))
			.flatMap(({ newer_message, saved_memory }) =>
				saved_memory && newer_message ? [newer_message.text] : [],
			);
	const sendsLater = async (
		c: SteadyAccount,
		id: string,
		said: string[],
		replaces?: string,
	) => {
		// The account dates its messages ten hours back: this one is after the Edit.
		vi.setSystemTime(Date.now() + 11 * 3_600_000);
		c.payloads.length = 0;
		await c.send(id, said, replaces);
		return told(c);
	};
	const vase = (c: SteadyAccount) =>
		c.f.shown().filter((text) => text === "Owns a vase");

	it("does not end their Edit by the old sentence it still has", async () => {
		const c = await corrected();
		joinsVaseWith(c, ["lamp"]);
		// The judge is told what is new in it, not what was corrected before.
		expect(await sendsLater(c, "one-2", ["mug", "lamp"], "one")).toEqual([
			"Owns a lamp",
		]);
		expect(vase(c)).toHaveLength(1);
		await c.wait();
		await c.ended(["drum", "lamp", "vase"]);
	});

	it.each(["ask", "accepted_words_only"] as const)(
		"nor by that sentence learned once more in other words (%s)",
		async (rule) => {
			vi.doMock("./relearned-facts", async (original) => ({
				...(await original<typeof import("./relearned-facts")>()),
				RELEARNED_FACTS: rule,
			}));
			const c = await corrected();
			joinsVaseWith(c, ["mug", "lamp"]);
			const native = c.f.fetcher.getMockImplementation();
			c.f.fetcher.mockImplementation(
				async (url, init) =>
					(await native?.(
						url,
						init?.method === "POST" && String(url).endsWith("/memories")
							? {
									...init,
									body: String(init.body).replace(
										"Owns a lamp",
										"A mug is theirs. Owns a lamp",
									),
								}
							: init,
					)) ?? new Response("{}"),
			);
			const asked = await sendsLater(c, "one-2", ["mug", "lamp"], "one");
			vi.doUnmock("./relearned-facts");
			expect(asked).toEqual(["Owns a lamp"]);
			expect(vase(c)).toHaveLength(1);
			expect(c.page()).not.toContain("mug");
		},
	);

	it("nor when the change is refused and the message learned by itself", async () => {
		const c = await corrected();
		joinsVaseWith(c, ["mug", "lamp"]);
		c.refuseResult.on = true;
		await sendsLater(c, "one-2", ["mug", "lamp"], "one");
		c.refuseResult.on = false;
		c.payloads.length = 0;
		await c.wait();
		expect(told(c)).toEqual(["Owns a lamp"]);
		expect(vase(c)).toHaveLength(1);
		expect(c.page()).toEqual(["drum", "lamp", "vase"]);
	});

	it("nor when it is only sent again, or learned again without a neighbour", async () => {
		const c = await corrected();
		joinsVaseWith(c, ["mug"]);
		expect(await sendsLater(c, "one-2", ["mug"], "one")).toEqual([]);
		await deleteMessage("zero");
		c.payloads.length = 0;
		await c.f.drain();
		await c.wait();
		expect(told(c)).toEqual([]);
		await c.ended(["vase"]);
	});

	it("replaces it by what is new in it", async () => {
		const c = await corrected();
		joinsVaseWith(c, ["bell", "lamp"]);
		const [said] = await sendsLater(c, "one-2", ["bell", "lamp"], "one");
		expect(c.valuesIn(said).sort()).toEqual(["bell", "lamp"]);
		await c.ended(["bell", "drum", "lamp"]);
	});

	it("does not keep a new message from saying the old value again", async () => {
		const c = await corrected();
		c.payloads.length = 0;
		await saysLater(c, { value: "mug", text: "Owns a mug" }, ["vase"]);
		expect(told(c)).toEqual(["Owns a mug"]);
		await c.ended(["drum", "mug"]);
	});
});

describe("a fact two of the person's cards say", () => {
	/** The first leaves the kayak as it was, the second has it for its own. */
	const twoCards = async () => {
		const c = await steadyAccount(h);
		for (const value of ["purple", "bell"]) c.things.set(value, "kayak");
		expect(
			await edit(c, "purple", "The kayak is purple; Owns a lamp"),
		).toMatchObject(applied);
		await saysLater(
			c,
			{ value: "drum", text: "Owns a drum" },
			["purple"],
			"The kayak is purple; Owns a drum",
		);
		vi.setSystemTime(Date.now() + 3_600_000);
		expect(
			await edit(c, "drum", "My kayak is a purple one; My drum"),
		).toMatchObject(applied);
		expect(purple(c)).toHaveLength(2);
		return c;
	};
	const purple = (c: SteadyAccount) =>
		c.f.shown().filter((text) => text.includes("purple"));
	const nowBell = (c: SteadyAccount) =>
		saysLater(c, { value: "bell", text: "The kayak is bell" }, ["purple"]);

	it("is on neither once a newer chat replaced it, nor when that chat goes", async () => {
		const c = await twoCards();
		const chat = await nowBell(c);
		expect(c.f.shown()).toContain("The kayak is bell");
		expect(purple(c)).toEqual([]);
		expect(c.page()).toEqual(["bell", "drum", "lamp"]);
		await c.f.forget(chat.source.id);
		await c.f.drain();
		expect(purple(c)).toEqual([]);
		await c.ended(["drum", "lamp"]);
		expect(purple(c)).toEqual([]);
	});

	it("stays on both when the judge cannot tell", async () => {
		const c = await twoCards();
		const judge = c.f.model.getMockImplementation();
		c.f.model.mockImplementation(async (prompt, payload) =>
			(payload as { newer_message?: unknown }).newer_message
				? { replaced: [{ id: "1" }] }
				: judge?.(prompt, payload),
		);
		await nowBell(c);
		expect(c.f.shown()).toEqual(
			expect.arrayContaining([
				"The kayak is purple; Owns a lamp",
				"My kayak is a purple one; My drum",
				"The kayak is bell",
			]),
		);
	});
});
