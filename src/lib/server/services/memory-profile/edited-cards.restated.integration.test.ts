import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { editedMemory, keepsEverything, valid } from "./testing/edited-memory";

/**
 * The person corrects a memory, a chat says otherwise, and the person corrects
 * it back: their newest text is the newest word on what an earlier Edit's fact
 * says, for as long as it stands.
 */

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-edit-restated");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const applied = { status: "applied" };
const BACK = "The kayak is green and has a lamp";
const wordsOf = (text: string) =>
	text
		.toLowerCase()
		.split(/[^a-z]+/)
		.filter(Boolean);
const later = () => {
	vi.setSystemTime(Date.now() + 3_600_000);
	return new Date();
};

type Named = { id: string; text: string };
interface Asked {
	saved_facts?: Named[];
	newer_message?: unknown;
	entry_facts?: Named[];
	facts?: Named[];
	user_saved_after?: string;
}
interface Judge {
	/** What it makes of a fact, by the fact's text. */
	changes?: Record<string, string>;
	replace?: string[];
	forget?: string[];
	/** A value, and what a newer chat says instead. */
	swaps?: [string, string];
	/** Whether it answers which facts the saved text says. */
	isVague?: boolean;
}

/** Green with a lamp in one fact; a chat then says blue, and the page follows. */
async function contradicted() {
	const f = await editedMemory(h);
	const judge = ({
		changes = {},
		replace = [],
		forget = [],
		swaps,
		isVague,
	}: Judge) =>
		f.model.mockImplementation(async (_prompt, input) => {
			const asked = input as Asked;
			if (asked.saved_facts)
				return {
					replaced: asked.saved_facts.flatMap(({ id, text }) =>
						swaps &&
						wordsOf(text).includes(swaps[0]) &&
						JSON.stringify(asked.newer_message).includes(swaps[1])
							? [{ id, saved_value: swaps[0], new_value: swaps[1] }]
							: [],
					),
				};
			if ("proposed_facts" in asked || "displayed_observations" in asked)
				return valid;
			if ("edit_plan" in asked)
				return {
					facts: asked.facts?.map(({ id, text }) => ({
						id,
						text: changes[text] ?? text,
					})),
				};
			const after = wordsOf(asked.user_saved_after ?? "");
			const said = (asked.entry_facts ?? []).filter(({ text }) =>
				wordsOf(text).every((word) => after.includes(word)),
			);
			return {
				forget,
				replace,
				preserve: [],
				...(!isVague && {
					fully_said: said.map(({ id }) => id),
					not_said: (asked.entry_facts ?? [])
						.filter((fact) => !said.includes(fact))
						.map(({ id }) => id),
				}),
			};
		});
	/** Hindsight has one entry over the kayak's facts, in these words. */
	const oneEntry = (text: string) => {
		const facts = [...f.hindsight.facts]
			.filter(([, fact]) => wordsOf(fact.text).includes("kayak"))
			.map(([id]) => id);
		f.hindsight.observations = f.hindsight.observations.filter((row) =>
			row.facts.every((id) => !facts.includes(id)),
		);
		if (text) f.hindsight.observations.push({ id: `o-${text}`, text, facts });
	};
	const edit = (word: string, text: string) =>
		f.act({ kind: "edit", rowId: rowOf(word), text });
	const rowOf = (word: string) =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.find(({ text }) => wordsOf(text).includes(word))?.nativeId ??
		expect.fail(`no line says ${word}`);
	/** What page and recall say of these words. */
	const said = async (...asked: string[]) => {
		const { recallMemory } = await import("../memory-context/native");
		const recalled = await recallMemory(h.userId, {
			conversationId: "garden-chat",
			query: "What about my kayak",
			tokenBudget: 2_000,
		});
		const page = f.shown();
		for (const { text } of recalled) expect(page).toContain(text);
		return asked.filter((word) => wordsOf(page.join(" ")).includes(word));
	};
	judge({
		changes: { "The kayak is purple": "" },
		forget: ["purple"],
		replace: ["green", "lamp"],
	});
	f.hindsight.takes = () => BACK;
	expect(await edit("kayak", BACK)).toMatchObject(applied);
	judge({ swaps: ["green", "blue"] });
	const blue = await f.say("blue", "The kayak is blue", later(), () =>
		oneEntry("The kayak is blue and has a lamp"),
	);
	expect(await said("green", "blue", "lamp")).toEqual(["blue", "lamp"]);
	later();
	return { f, blue, judge, oneEntry, edit, rowOf, said };
}

/** The person puts the colour back; Hindsight learns it once more, or not. */
async function correctedBack({ learns = true, isVague = false } = {}) {
	const c = await contradicted();
	c.judge({
		changes: { "The kayak is blue": "The kayak is green" },
		replace: ["blue -> green"],
		isVague,
	});
	c.f.hindsight.takes = () => "The kayak is green";
	if (!learns)
		vi.spyOn(c.f.hindsight.learns, "get").mockReturnValueOnce(() => {});
	expect(await c.edit("blue", BACK)).toMatchObject(applied);
	expect(c.f.shown()).toContain(BACK);
	expect(await c.said("blue")).toEqual([]);
	return c;
}

describe("a value the person put back after a chat had replaced it", () => {
	it("goes when a later chat replaces it again, and what was said with it stays", async () => {
		const c = await correctedBack();
		c.judge({ swaps: ["green", "white"] });
		await c.f.say("white", "The kayak is white now", later(), () =>
			c.oneEntry("The kayak is white and has a lamp"),
		);
		expect(await c.said("green", "blue", "white", "lamp")).toEqual([
			"white",
			"lamp",
		]);
		c.f.answer(keepsEverything);
		await c.f.say("maps", "Collects maps", later());
		expect(await c.said("green", "blue", "white", "lamp")).toEqual([
			"white",
			"lamp",
		]);
	});

	it.each([
		["shows only the newer chat's", ""],
		["still words them by the old value", BACK],
	])(
		"does not come back by a fact that says more when Hindsight %s",
		async (_, entry) => {
			const c = await correctedBack();
			c.judge({ swaps: ["green", "white"] });
			await c.f.say("white", "The kayak is white now", later(), () =>
				c.oneEntry(entry),
			);
			c.f.answer(keepsEverything);
			await c.f.say("maps", "Collects maps", later());
			expect(await c.said("green", "blue", "white")).toEqual(["white"]);
		},
	);

	it.each([
		["joins them", "The kayak is green, has a lamp and a keel"],
		["does not", ""],
	])(
		"stays with what was said with it when a chat changes something else and Hindsight %s",
		async (_, entry) => {
			const c = await contradicted();
			c.judge({
				changes: { "The kayak is blue": "" },
				forget: ["blue"],
				replace: ["blue -> green", "mast"],
			});
			c.f.hindsight.takes = () => "The kayak has a mast";
			expect(await c.edit("blue", `${BACK}, and a mast`)).toMatchObject(
				applied,
			);
			c.judge({ swaps: ["mast", "keel"] });
			await c.f.say("keel", "The kayak has a keel, no sail", later(), () =>
				c.oneEntry(entry),
			);
			c.f.answer(keepsEverything);
			await c.f.say("maps", "Collects maps", later());
			expect(await c.said("green", "lamp", "keel", "blue", "mast")).toEqual([
				"green",
				"lamp",
				"keel",
			]);
		},
	);

	it("never brings back what the person corrected, in an entry that says it", async () => {
		const c = await correctedBack();
		c.judge({ swaps: ["green", "white"] });
		await c.f.say("white", "The kayak is white now", later(), () =>
			c.oneEntry("The kayak was blue, is white now and has a lamp"),
		);
		expect(await c.said("green", "blue", "white")).toEqual(["white"]);
	});

	it("stays with what was said with it when the chat they corrected is deleted", async () => {
		const c = await correctedBack();
		c.f.answer(keepsEverything);
		await c.f.forget(c.blue.source.id);
		expect(await c.said("green", "blue", "lamp")).toEqual(["green", "lamp"]);
		await c.f.say("maps", "Collects maps", later());
		expect(await c.said("green", "blue", "lamp")).toEqual(["green", "lamp"]);
	});

	it("goes with the card when the person removes it", async () => {
		const c = await correctedBack();
		c.judge({
			changes: { [BACK]: "", "The kayak is green": "" },
			forget: ["it"],
		});
		expect(
			await c.f.act({ kind: "remove", rowId: c.rowOf("green") }),
		).toMatchObject(applied);
		c.f.answer(keepsEverything);
		for (const id of ["maps", "tea"]) {
			expect(await c.said("green", "blue", "lamp")).toEqual([]);
			await c.f.say(id, `Likes ${id}`, later(), () =>
				c.oneEntry("The kayak is green and has a lamp"),
			);
		}
		expect(await c.said("green", "blue", "lamp")).toEqual([]);
	});

	it("stays on its own line when the person removes the card, which says it no more", async () => {
		const c = await correctedBack();
		c.f.answer(keepsEverything);
		// Without that chat the card says only what the edit added.
		await c.f.forget(c.blue.source.id);
		expect(c.f.shown()).toEqual(
			expect.arrayContaining(["The kayak is green", BACK]),
		);
		c.judge({ changes: { "The kayak is green": "" }, forget: ["it"] });
		const card = c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find(({ text }) => text === "The kayak is green");
		expect(
			await c.f.act({ kind: "remove", rowId: card?.nativeId ?? "" }),
		).toMatchObject(applied);
		expect(c.f.shown()).toContain(BACK);
		c.f.answer(keepsEverything);
		await c.f.say("maps", "Collects maps", later());
		expect(c.f.shown()).toContain(BACK);
	});

	it("goes with the chat its edit stood on, as nothing says any more that it was put back", async () => {
		const c = await correctedBack({ learns: false });
		c.f.answer(keepsEverything);
		await c.f.forget(c.blue.source.id, () =>
			c.oneEntry("The kayak is green and has a lamp"),
		);
		expect(await c.said("green", "blue")).toEqual([]);
		await c.f.say("maps", "Collects maps", later());
		expect(await c.said("green", "blue")).toEqual([]);
	});

	it("does not count as put back when the judge could not tell", async () => {
		const c = await correctedBack({ isVague: true });
		c.judge({ swaps: ["green", "white"] });
		await c.f.say("white", "The kayak is white now", later(), () =>
			c.oneEntry(""),
		);
		expect(await c.said("green", "blue", "white")).toEqual(["white"]);
	});
});
