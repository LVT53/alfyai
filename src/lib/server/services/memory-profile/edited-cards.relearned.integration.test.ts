import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { deleteMessage, steadyAccount } from "./testing/steady-account";

/**
 * An edited memory once its chat is learned again, which Hindsight does under
 * new ids and as a rule in other words, joining and splitting as it likes.
 */

const applied = { status: "applied", errorCode: null };

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("edited-cards-relearned");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

/**
 * An account whose second message says these things. Hindsight files them as
 * `filed` says, one list of things for each fact, and from `learnAgain` on as
 * that says, in other words. It shows each fact by itself, but the things of
 * one list of `joined` in one entry.
 */
async function account(
	said: string[],
	filed: string[][],
	joined: string[][] = [],
	earlier?: string,
) {
	const c = await steadyAccount(h);
	const { hindsight } = c.f;
	let now = filed;
	let word = (value: string) => `Owns a ${value}`;
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const before = new Set(hindsight.facts.keys());
		const response = (await native?.(url, init)) ?? new Response("{}");
		const learned = [...hindsight.facts].filter(([id]) => !before.has(id));
		if (learned.length === said.length && said.length > 1) {
			for (const [id] of learned) hindsight.facts.delete(id);
			for (const [index, values] of now.entries()) {
				const [id, fact] = learned[index];
				hindsight.facts.set(id, { ...fact, text: values.map(word).join("; ") });
			}
		}
		const facts = [...hindsight.facts];
		const groups = joined
			.map((values) =>
				facts.filter(([, { text }]) =>
					c.valuesIn(text).some((value) => values.includes(value)),
				),
			)
			.filter((group) => group.length > 1);
		const alone = facts.filter((fact) => !groups.flat().includes(fact));
		hindsight.observations = [...groups, ...alone.map((fact) => [fact])].map(
			(group) => ({
				id: `seen-${group.map(([id]) => id).join("-")}`,
				facts: group.map(([id]) => id),
				text: group.map(([, { text }]) => text).join("; "),
			}),
		);
		return response;
	});
	if (earlier) await c.send("earlier", [earlier]);
	await c.send("first", ["mug"]);
	await c.send("second", said);
	const edit = async (value: string, text: string) => {
		const row = c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find((entry) => c.valuesIn(entry.text).includes(value));
		const rowId = row?.nativeId ?? expect.fail(`no entry says ${value}`);
		expect(await c.f.act({ kind: "edit", rowId, text })).toMatchObject(applied);
		expect(c.f.shown()).toContain(text);
	};
	/** The first message's memory goes, and the second is learned without it. */
	const learnAgain = async (filedNow: string[][]) => {
		now = filedNow;
		word = (value) => `A ${value} is something they possess`;
		expect(await c.change("remove", "mug")).toMatchObject(applied);
	};
	/** The `earlier` message goes, and the others are learned as they were. */
	const learnAgainAsItWas = async () => {
		await deleteMessage("earlier");
		await c.f.drain();
	};
	/** What the page says of these messages: the account has a memory from before. */
	const shown = () =>
		c.f
			.shown()
			.filter((text) => /mug|vase|lamp|drum|rug|bell/.test(text))
			.sort();
	return { ...c, edit, learnAgain, learnAgainAsItWas, shown };
}

describe("an Edit that only took something away, its chat learned again", () => {
	it.each(["The lamp is owned", "Owns a lamp"])(
		"stays one card when what it left is filed by itself now (%s)",
		async (words) => {
			const c = await account(["vase", "lamp"], [["vase", "lamp"]]);
			await c.edit("lamp", words);
			await c.learnAgain([["vase"], ["lamp"]]);
			expect(c.shown()).toEqual([words]);
			await c.ended(["lamp"]);
			expect(c.shown()).toContain(words);
		},
	);

	it("stays when what it left was a fact of its own before too", async () => {
		const c = await account(["vase", "lamp"], [["vase", "lamp"]]);
		await c.edit("lamp", "The lamp is owned");
		await c.learnAgain([["vase"], ["lamp"]]);
		// And once more, now that nothing of it is reworded.
		await c.send("third", ["drum"]);
		await deleteMessage("first");
		await c.f.drain();
		expect(c.shown()).toEqual(["Owns a drum", "The lamp is owned"]);
	});

	it("knows its own fact when the chat was learned the same way in between", async () => {
		const c = await account(
			["vase", "lamp", "drum"],
			[["vase", "lamp"], ["drum"]],
			[],
			"rug",
		);
		await c.edit("lamp", "The lamp is owned");
		const ids = () =>
			[...c.f.hindsight.facts]
				.filter(([, { text }]) => /lamp|drum/.test(text))
				.map(([id]) => id);
		const before = ids();
		// New ids, the same words; then once more, in others.
		await c.learnAgainAsItWas();
		expect(ids().some((id) => before.includes(id))).toBe(false);
		expect(c.shown()).toEqual([
			"Owns a drum",
			"Owns a mug",
			"The lamp is owned",
		]);
		await c.learnAgain([["vase"], ["lamp"], ["drum"]]);
		expect(c.shown()).toEqual([
			"A drum is something they possess",
			"The lamp is owned",
		]);
	});

	it("leaves the chat's other facts on lines of their own", async () => {
		const c = await account(
			["vase", "lamp", "drum"],
			[["vase", "lamp"], ["drum"]],
		);
		await c.edit("lamp", "The lamp is owned");
		await c.learnAgain([["vase"], ["lamp"], ["drum"]]);
		expect(c.shown()).toEqual([
			"A drum is something they possess",
			"The lamp is owned",
		]);
	});

	it("stays in the person's words when nothing says clearly which fact is its own", async () => {
		const c = await account(
			["vase", "lamp", "drum"],
			[["vase", "lamp"], ["drum"]],
		);
		await c.edit("lamp", "The lamp is owned");
		await c.learnAgain([["vase"], ["lamp", "drum"]]);
		expect(c.shown()).toEqual([
			"A lamp is something they possess; A drum is something they possess",
			"The lamp is owned",
		]);
	});

	it("goes when that chat is deleted", async () => {
		const c = await account(["vase", "lamp"], [["vase", "lamp"]]);
		await c.edit("lamp", "The lamp is owned");
		await c.learnAgain([["vase"], ["lamp"]]);
		expect(c.shown()).toEqual(["The lamp is owned"]);
		await deleteMessage("second");
		expect(c.shown()).toEqual([]);
		await c.f.drain();
		await c.ended([]);
	});

	it("keeps two Edits of one chat apart", async () => {
		const c = await account(
			["vase", "lamp", "drum", "rug"],
			[
				["vase", "lamp"],
				["drum", "rug"],
			],
		);
		await c.edit("lamp", "The lamp is owned");
		await c.edit("rug", "The rug is owned");
		await c.learnAgain([["vase"], ["lamp"], ["drum"], ["rug"]]);
		expect(c.shown()).toEqual(["The lamp is owned", "The rug is owned"]);
		// Each is still its own to remove.
		expect(await c.change("remove", "lamp")).toMatchObject(applied);
		expect(c.shown()).toEqual(["The rug is owned"]);
	});

	it("ends when a newer chat says otherwise", async () => {
		const c = await account(["vase", "lamp"], [["vase", "lamp"]]);
		await c.edit("lamp", "The lamp is owned");
		await c.learnAgain([["vase"], ["lamp"]]);
		const judge = c.f.model.getMockImplementation();
		c.f.model.mockImplementation(async (prompt, payload) =>
			(payload as { newer_message?: unknown }).newer_message
				? {
						relation: "different_value",
						// Copied from the fact as it is worded now, as the question asks.
						saved_value: "lamp",
						new_value: "Owns a bell",
					}
				: judge?.(prompt, payload),
		);
		const { hindsight } = c.f;
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const response = await native?.(url, init);
			// Hindsight files the new one under what it is about.
			const [bell] = [...hindsight.facts].filter(([, { text }]) =>
				text.includes("bell"),
			);
			for (const seen of hindsight.observations)
				if (bell && seen.text.includes("lamp")) {
					seen.facts.push(bell[0]);
					seen.text = bell[1].text;
				}
			return response ?? new Response("{}");
		});
		// The next day, so it is newer than the Edit.
		vi.setSystemTime(Date.now() + 24 * 3_600_000);
		await c.send("third", ["bell"]);
		// Once where Hindsight put it, and once by itself.
		expect(c.shown()).toEqual(["Owns a bell", "Owns a bell"]);
	});
});

describe("an edited memory whose chat no longer has a fact that is clearly its own", () => {
	const joinedAnew = async () => {
		const c = await account(
			["vase", "lamp", "drum"],
			[["vase", "lamp"], ["drum"]],
		);
		await c.edit("lamp", "The lamp is owned");
		await c.learnAgain([["vase"], ["lamp", "drum"]]);
		expect(c.shown()).toContain("The lamp is owned");
		return c;
	};
	const card = (c: Awaited<ReturnType<typeof account>>) =>
		c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find(({ text }) => text === "The lamp is owned") ??
		expect.fail("no card");

	it("names its chat on its own page", async () => {
		const c = await joinedAnew();
		const { getMemoryDetail } = await import("./native-read");
		const row = card(c);
		const detail = getMemoryDetail(h.userId, {
			scope: { kind: "personal" },
			generation: row.generation,
			rowId: row.nativeId,
		});
		expect(detail.sources.map(({ messageId }) => messageId)).toEqual([
			"second",
		]);
	});

	it("goes on standing while other chats are learned, and goes with its own", async () => {
		const c = await joinedAnew();
		await c.send("third", ["bell"]);
		expect(c.shown()).toContain("The lamp is owned");
		await deleteMessage("second");
		expect(c.shown()).not.toContain("The lamp is owned");
		await c.f.drain();
		await c.ended(["bell"]);
	});

	it("can be removed, with what the chat says of it", async () => {
		const c = await joinedAnew();
		const { nativeId: rowId } = card(c);
		expect(await c.f.act({ kind: "remove", rowId })).toMatchObject(applied);
		expect(c.shown()).toEqual(["A drum is something they possess"]);
		await c.ended(["drum"]);
	});

	it("can be edited again", async () => {
		const c = await joinedAnew();
		const { nativeId: rowId } = card(c);
		expect(
			await c.f.act({ kind: "edit", rowId, text: "Owns a bell" }),
		).toMatchObject(applied);
		expect(c.shown()).toEqual([
			"A drum is something they possess",
			"Owns a bell",
		]);
		await c.ended(["bell", "drum"]);
	});
});

describe("an edited memory that also says a fact the person left as it was", () => {
	/** "Owns a vase and a bell", its lamp corrected, once the chat is learned in other words. */
	const corrected = async (joined: string[][]) => {
		const c = await account(
			["vase", "lamp", "drum"],
			[["vase"], ["lamp"], ["drum"]],
			joined,
		);
		await c.edit("lamp", "Owns a vase and a bell");
		await c.learnAgain([["vase"], ["lamp"], ["drum"]]);
		return c;
	};

	it("goes on saying all of it, beside a line of what is worded anew", async () => {
		const c = await corrected([["vase", "lamp", "bell"]]);
		expect(c.shown()).toEqual([
			"A drum is something they possess",
			// Nobody was asked whether these words say no more than the card's.
			"A vase is something they possess",
			"Owns a vase and a bell",
		]);
	});

	it("says no more what the person then takes away elsewhere", async () => {
		const c = await corrected([
			["vase", "lamp"],
			["vase", "drum"],
		]);
		expect(c.shown()).toEqual([
			"A vase is something they possess; A drum is something they possess",
			"Owns a vase and a bell",
		]);
		expect(await c.change("remove", "drum")).toMatchObject(applied);
		expect(c.shown()).toEqual(["Owns a bell"]);
		// Nor when that chat is learned once more.
		await deleteMessage("first");
		await c.f.drain();
		await c.wait();
		expect(c.shown()).toEqual(["Owns a bell"]);
	});
});
