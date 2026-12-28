import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * An older chat gives the kayak a value the person corrected on their Memory
 * page. Learned again, by whichever way, it does not say so there: not under
 * new ids, nor in words the old ones do not resemble (`leaveOutTakenAway`,
 * `overruledNow`).
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-overruled-again");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const SAID = "Owns a vase. Owns a lamp. The kayak is olive";
const CARD = "The kayak is purple";
type Wording = (text: string) => string;
const olive =
	(now: string): Wording =>
	(text) =>
		text.includes("olive") ? now : text;

const WORDINGS: Array<[string, Wording]> = [
	["in the same words", (text) => text],
	["in words that share nothing", olive("Paddles something olive")],
	["in words more like the rest", olive("Owns something olive by the lamp")],
	[
		"reworded whole, more like the rest",
		(text) =>
			olive("Owns something olive by the lamp")(text).replace(
				/^Owns a lamp$/,
				"There is a lamp at home",
			),
	],
];

const rows = (c: SteadyAccount) =>
	c.f.db.select().from(c.f.s.memorySourceRevisions).all();
const actions = (c: SteadyAccount) =>
	c.f.db.select().from(c.f.s.memoryActions).all();
const cardOf = (c: SteadyAccount) =>
	actions(c).find(({ text }) => text === CARD) ?? expect.fail("no Edit");
const shown = (c: SteadyAccount) => c.f.shown().join("\n");

/** The older chat, learned after "Owns a mug", found to state what the Edit corrected. */
async function history() {
	const c = await steadyAccount(h);
	c.things.set("olive", "kayak");
	const { memoryTextHash } = await import("./revisions");
	await c.send("first", ["mug"]);
	await c.write("old", ["vase", "lamp"]);
	c.f.db
		.update(c.f.s.messages)
		.set({ content: SAID })
		.where(eq(c.f.s.messages.id, "old"))
		.run();
	c.f.db
		.update(c.f.s.memorySourceRevisions)
		.set({ text: SAID, textHash: memoryTextHash(SAID) })
		.where(eq(c.f.s.memorySourceRevisions.messageId, "old"))
		.run();
	c.f.db.update(c.f.s.memoryActions).set({ createdAt: new Date() }).run();
	// Hindsight joins the two as the older one arrives, so its Edit is asked.
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const response = (await native?.(url, init)) ?? new Response("{}");
		if (init?.method === "POST" && String(init.body).includes("olive"))
			c.join(["olive"], ["purple"]);
		return response;
	});
	await c.f.drain();
	if (native) c.f.fetcher.mockImplementation(native);
	await c.send("other", ["drum"]);
	expect(cardOf(c).intentJson).toContain("overruledFacts");
	expect(shown(c)).toContain(CARD);
	expect(shown(c)).not.toContain("olive");
	return c;
}

/** From now on Hindsight says what it learns so. */
function learnsAs(c: SteadyAccount, wording: Wording) {
	const native = c.f.fetcher.getMockImplementation();
	const learned: string[] = [];
	c.f.fetcher.mockImplementation(async (url, init) => {
		const before = new Set(c.f.hindsight.facts.keys());
		const response = (await native?.(url, init)) ?? new Response("{}");
		for (const [id, fact] of c.f.hindsight.facts)
			if (!before.has(id)) {
				fact.text = wording(fact.text);
				learned.push(fact.text);
			}
		for (const entry of c.f.hindsight.observations)
			if (entry.facts.some((id) => !before.has(id)))
				entry.text = entry.facts
					.map((id) => c.f.hindsight.facts.get(id)?.text)
					.join("; ");
		return response;
	});
	return learned;
}

/** Every try of what the person did stops after so many calls, until it is ended another way. */
async function stops(c: SteadyAccount, after = 24) {
	const { NativeMemoryError } = await import("./contracts");
	const native = c.f.fetcher.getMockImplementation();
	let run = "";
	let calls = 0;
	let began = false;
	c.f.fetcher.mockImplementation(async (url, init) => {
		const job = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find(({ status }) => status === "running");
		if (job?.kind === "action") {
			began ||= actions(c).some(({ intentJson }) =>
				intentJson?.includes("wayOut"),
			);
			const now = `${job.id}${job.attemptCount}`;
			if (now !== run) calls = 0;
			run = now;
			if (!began && ++calls > after)
				throw new NativeMemoryError("memory_edit_readback_mismatch", false);
		}
		return native?.(url, init) ?? new Response("{}");
	});
	return () => began;
}

type Way = (c: SteadyAccount) => Promise<void>;
const WAYS: Array<[string, Way, string[]]> = [
	[
		"by the repair of a Remove",
		async (c) => {
			expect((await c.change("remove", "mug")).status).toBe("applied");
			expect(
				rows(c).some(({ eventId }) => eventId.startsWith("dependency:")),
			).toBe(true);
		},
		["vase", "lamp", "drum"],
	],
	[
		"by the repair of an Edit",
		async (c) => {
			expect((await c.change("edit", "mug", "bell")).status).toBe("applied");
			expect(
				rows(c).some(({ eventId }) => eventId.startsWith("dependency:")),
			).toBe(true);
		},
		["bell", "vase", "lamp", "drum"],
	],
	[
		"because the message was changed, and Hindsight says all of it again",
		async (c) => {
			// Not only what is new, as it was asked to.
			const native = c.f.fetcher.getMockImplementation();
			c.f.fetcher.mockImplementation(async (url, init) => {
				const body = String(init?.body ?? "");
				if (
					init?.method !== "POST" ||
					!String(url).endsWith("/memories") ||
					!body.includes("source_edit")
				)
					return native?.(url, init) ?? new Response("{}");
				const { items, ...rest } = JSON.parse(body);
				const typed = JSON.parse(items[0].content);
				return (
					native?.(url, {
						...init,
						body: JSON.stringify({
							...rest,
							items: [{ ...items[0], content: `${typed.after}` }],
						}),
					}) ?? new Response("{}")
				);
			});
			await c.write("old-2", ["bell"], "old");
			const text = `${SAID}. Owns a bell`;
			const { memoryTextHash } = await import("./revisions");
			c.f.db
				.update(c.f.s.messages)
				.set({ content: text })
				.where(eq(c.f.s.messages.id, "old-2"))
				.run();
			c.f.db
				.update(c.f.s.memorySourceRevisions)
				.set({ text, textHash: memoryTextHash(text) })
				.where(eq(c.f.s.memorySourceRevisions.messageId, "old-2"))
				.run();
			await c.f.drain();
		},
		["mug", "vase", "lamp", "drum", "bell"],
	],
	[
		"by the way out of a stuck Remove",
		async (c) => {
			const began = await stops(c);
			await c.change("remove", "vase");
			await c.wait();
			expect(began()).toBe(true);
		},
		["mug", "lamp", "drum"],
	],
	[
		"by the way out, Memory switched off before it is learned",
		async (c) => {
			const began = await stops(c);
			const { setMemoryEnabled } = await import("./migration-policy");
			let off = false;
			const native = c.f.fetcher.getMockImplementation();
			c.f.fetcher.mockImplementation(async (url, init) => {
				if (
					began() &&
					!off &&
					init?.method === "POST" &&
					String(url).endsWith("/memories")
				) {
					off = true;
					await setMemoryEnabled(h.userId, false);
				}
				return native?.(url, init) ?? new Response("{}");
			});
			await c.change("remove", "vase");
			await c.wait();
			expect(off).toBe(true);
			await setMemoryEnabled(h.userId, true);
			await c.wait();
		},
		["mug", "lamp", "drum"],
	],
];

describe.each(WAYS)("learned again %s", (_way, again, left) => {
	it.each(WORDINGS)("%s", async (_what, wording) => {
		const c = await history();
		const learned = learnsAs(c, wording);
		await again(c);
		expect(learned.join()).toContain("olive");
		await c.send("last", ["rug"]);
		expect(shown(c)).toContain(CARD);
		expect(shown(c)).not.toContain("olive");
		expect(new Set(c.page())).toEqual(new Set([...left, "rug"]));
	});
});

/** What the judge says of what repeats something taken away. */
function judges(c: SteadyAccount, answer: (facts: string[]) => unknown) {
	const judge = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (prompt, payload) => {
		const { still_remembered: kept, proposed_facts: facts } = payload as {
			still_remembered?: string[];
			proposed_facts?: Array<{ id: string }>;
		};
		return kept
			? answer((facts ?? []).map(({ id }) => id))
			: judge?.(prompt, payload);
	});
}

it.each(WAYS.filter(([what]) => !what.includes("changed")))(
	"holds back words like none it knew, also when the judge misses them, %s",
	async (_way, again) => {
		const c = await history();
		judges(c, () => ({ repeated_fact_ids: [], unclear: false }));
		learnsAs(c, olive("Paddles something olive"));
		await again(c);
		await c.send("last", ["rug"]);
		expect(shown(c)).toContain(CARD);
		expect(shown(c)).not.toContain("olive");
	},
);

describe("a judge that gives no clear answer", () => {
	it.each([
		["unclear", () => ({ repeated_fact_ids: [], unclear: true })],
		["nonsense", () => "I would rather not say"],
		[
			"a fact nobody asked about",
			() => ({ repeated_fact_ids: ["x"], unclear: false }),
		],
	])(
		"%s: nothing doubtful is shown until it is said again",
		async (_what, answer) => {
			const c = await history();
			judges(c, answer);
			learnsAs(c, (text) =>
				olive("Paddles something olive")(text).replace(
					/^Owns a lamp$/,
					"There is a lamp at home",
				),
			);
			expect((await c.change("remove", "mug")).status).toBe("applied");
			expect(c.jobs()).toEqual([]);
			// In the words that are still remembered there was nothing to ask.
			expect(new Set(c.page())).toEqual(new Set(["vase", "drum"]));
			expect(shown(c)).not.toContain("olive");
			await c.send("last", ["lamp"]);
			expect(new Set(c.page())).toEqual(new Set(["vase", "drum", "lamp"]));
			expect(shown(c)).not.toContain("olive");
		},
	);

	/** Out of reach for this question alone, or for every one. */
	const away = async (c: SteadyAccount) => {
		const { NativeMemoryError } = await import("./contracts");
		const state = { away: true, asked: 0 };
		judges(c, () => {
			state.asked++;
			if (state.away)
				throw new NativeMemoryError("memory_curation_unavailable", true);
			return { repeated_fact_ids: [], unclear: false };
		});
		return state;
	};

	it("out of reach: a Remove is tried again, and what it holds comes back", async () => {
		const c = await history();
		const judge = await away(c);
		learnsAs(c, olive("Paddles something olive"));
		await c.change("remove", "mug");
		expect(judge.asked).toBeGreaterThan(0);
		expect(shown(c)).not.toContain("olive");
		expect(c.page()).not.toContain("mug");
		judge.away = false;
		await c.wait();
		expect(c.jobs()).toEqual([]);
		expect(rows(c).filter(({ state }) => state === "repair_held")).toEqual([]);
		expect(new Set(c.page())).toEqual(new Set(["vase", "lamp", "drum"]));
		expect(shown(c)).not.toContain("olive");
	});

	it("out of reach for days: the Remove ends, the chat waits, others are learned", async () => {
		const c = await history();
		const judge = await away(c);
		learnsAs(c, olive("Paddles something olive"));
		await c.change("remove", "mug");
		for (const id of ["a", "b", "c", "d", "e"]) {
			vi.setSystemTime(Date.now() + 60_000);
			await c.send(id, ["rug"]);
			await c.wait();
		}
		expect(new Set(c.page())).toEqual(new Set(["drum", "rug"]));
		expect(c.jobs()).toEqual(["source failed memory_curation_unavailable"]);
		expect(rows(c).filter(({ state }) => state === "repair_held")).toEqual([]);
		expect(shown(c)).not.toContain("olive");
		judge.away = false;
		await c.wait();
		await c.wait();
		expect(new Set(c.page())).toEqual(new Set(["vase", "lamp", "drum", "rug"]));
		expect(shown(c)).not.toContain("olive");
		expect(c.jobs()).toEqual([]);
	});

	it("out of reach as a chat is learned after the way out: others are learned", async () => {
		const c = await history();
		const began = await stops(c);
		const judge = await away(c);
		learnsAs(c, olive("Paddles something olive"));
		await c.change("remove", "vase");
		await c.wait();
		await c.send("last", ["rug"]);
		await c.wait();
		expect(began()).toBe(true);
		expect(judge.asked).toBeGreaterThan(0);
		expect(shown(c)).not.toContain("olive");
		expect(c.page()).toContain("rug");
		judge.away = false;
		await c.wait();
		await c.wait();
		expect(new Set(c.page())).toEqual(new Set(["mug", "lamp", "drum", "rug"]));
		expect(shown(c)).not.toContain("olive");
		expect(c.jobs()).toEqual([]);
	});

	/** The worker dies as it takes the waiting chat out of Hindsight. */
	const dies = async (when: "before" | "after", then = async () => {}) => {
		const c = await history();
		await stops(c);
		const judge = await away(c);
		learnsAs(c, olive("Paddles something olive"));
		const { memoryDeliveryJob } = await import("./delivery-job");
		const native = c.f.fetcher.getMockImplementation();
		const dead = { id: "", operation: "" };
		const deleted: string[] = [];
		const retained: string[] = [];
		c.f.fetcher.mockImplementation(async (url, init) => {
			const answer = async () => native?.(url, init) ?? new Response("{}");
			if (init?.method === "POST" && String(url).endsWith("/memories"))
				retained.push(JSON.parse(String(init.body)).operation_id);
			if (init?.method !== "DELETE") return answer();
			const id = String(url).split("/documents/")[1] ?? "";
			deleted.push(id);
			const row = rows(c).find((source) => source.id === id);
			if (
				dead.id ||
				!judge.asked ||
				row?.messageId !== "old" ||
				!row.nativeSubmitted ||
				row.state === "revoked"
			)
				return answer();
			dead.id = id;
			dead.operation = row.nativeOperationId ?? "";
			const response = when === "after" ? await answer() : null;
			// All it writes from here on is refused, as if it were gone.
			const { recovered } = await h.engine.recover(memoryDeliveryJob, {
				staleBefore: new Date(Date.now() + 60_000),
			});
			Object.assign(dead, {
				recovered,
				unheardOf: !retained.includes(dead.operation),
				submitted: rows(c).find((source) => source.id === id)?.nativeSubmitted,
			});
			deleted.length = 0;
			await then();
			Object.assign(dead, { gone: true });
			return response ?? new Response("{}", { status: 503 });
		});
		await c.change("remove", "vase");
		await c.wait();
		expect(dead).toMatchObject({
			recovered: 1,
			unheardOf: true,
			submitted: true,
			gone: true,
		});
		return { c, judge, dead, deleted, retained };
	};

	describe.each(["before", "after"] as const)(
		"out of reach, and the worker dies %s the chat is out of Hindsight",
		(when) => {
			it("sends it again", async () => {
				const { c, judge, dead, retained } = await dies(when);
				expect(retained).toContain(dead.operation);
				await c.send("last", ["rug"]);
				await c.wait();
				expect(c.page()).toContain("rug");
				expect(shown(c)).not.toContain("olive");
				judge.away = false;
				await c.wait();
				await c.wait();
				expect(new Set(c.page())).toEqual(
					new Set(["mug", "lamp", "drum", "rug"]),
				);
				expect(shown(c)).not.toContain("olive");
				expect(c.jobs()).toEqual([]);
			}, 60_000);

			it("still deletes it when the person deletes the message just then", async () => {
				const { c, dead, deleted, retained } = await dies(when, () =>
					deleteMessage("old"),
				);
				expect(deleted).toContain(dead.id);
				expect(retained).not.toContain(dead.operation);
				expect(rows(c).find(({ id }) => id === dead.id)?.state).toBe("revoked");
				// Its delivery counts as sent, so it is refused and not cancelled.
				await c.ended(["mug", "drum"], ["source failed memory_source_revoked"]);
			}, 60_000);
		},
	);
});

describe("an Edit that no longer stands", () => {
	it("because a newer chat says it is olive after all: that stays, the old one does not", async () => {
		const c = await history();
		await c.write("after-all", ["rug"]);
		const text = "The kayak is olive after all. Owns a rug";
		const { memoryTextHash } = await import("./revisions");
		c.f.db
			.update(c.f.s.messages)
			.set({ content: text, createdAt: new Date(Date.now() + 60_000) })
			.where(eq(c.f.s.messages.id, "after-all"))
			.run();
		c.f.db
			.update(c.f.s.memorySourceRevisions)
			.set({
				text,
				textHash: memoryTextHash(text),
				assertedAt: new Date(Date.now() + 60_000),
			})
			.where(eq(c.f.s.memorySourceRevisions.messageId, "after-all"))
			.run();
		vi.setSystemTime(Date.now() + 120_000);
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const response = (await native?.(url, init)) ?? new Response("{}");
			if (init?.method === "POST" && String(init.body).includes("after all"))
				c.join(["olive"], ["purple"]);
			return response;
		});
		await c.f.drain();
		if (native) c.f.fetcher.mockImplementation(native);
		expect(shown(c)).not.toContain(CARD);
		const says = () => c.f.shown().filter((line) => line.includes("olive"));
		expect(says()).toHaveLength(1);
		learnsAs(c, (line) =>
			line.includes("olive") ? "Paddles something olive" : line,
		);
		expect((await c.change("remove", "mug")).status).toBe("applied");
		await c.wait();
		expect(shown(c)).toContain("olive");
		expect(new Set(c.page())).toEqual(new Set(["vase", "lamp", "drum", "rug"]));
	});

	it("because it was removed: neither value is left", async () => {
		const c = await history();
		const row = c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find(({ text }) => text === CARD);
		expect(
			(await c.f.act({ kind: "remove", rowId: row?.nativeId ?? "" })).status,
		).toBe("applied");
		expect(shown(c)).not.toMatch(/purple|olive/);
		learnsAs(c, olive("Owns something olive by the lamp"));
		await c.change("remove", "mug");
		await c.wait();
		await c.send("last", ["rug"]);
		expect(shown(c)).not.toMatch(/purple|olive/);
		expect(new Set(c.page())).toEqual(new Set(["vase", "lamp", "drum", "rug"]));
	});

	it("because it was refused: what it was about stays, also learned again", async () => {
		const c = await history();
		c.refuseResult.on = true;
		await c.change("edit", "lamp", "bell").catch(() => {});
		c.refuseResult.on = false;
		await c.wait();
		learnsAs(c, (text) =>
			text === "Owns a lamp" ? "There is a lamp at home" : text,
		);
		await c.change("remove", "mug");
		await c.wait();
		expect(new Set(c.page())).toEqual(new Set(["vase", "lamp", "drum"]));
	});
});

it("does not take what a repair left behind for remembered", async () => {
	const c = await steadyAccount(h);
	await c.send("first", ["mug"]);
	await c.send("second", ["vase", "lamp"]);
	// The second is rebuilt, and then corrected: its first version still says "lamp".
	let lamp = "Keeps a lamp";
	learnsAs(c, (text) => text.replace(/^Owns a lamp$/, lamp));
	expect((await c.change("remove", "mug")).status).toBe("applied");
	expect((await c.change("edit", "lamp", "bell")).status).toBe("applied");
	const began = await stops(c, 8);
	lamp = "There is a lamp at home";
	await c.change("remove", "vase");
	await c.wait();
	expect(began()).toBe(true);
	expect(new Set(c.page())).toEqual(new Set(["bell"]));
});

it("is not what a later message is learned beside, while it waits for the judge", async () => {
	const c = await history();
	const began = await stops(c);
	const { NativeMemoryError } = await import("./contracts");
	judges(c, () => {
		throw new NativeMemoryError("memory_curation_unavailable", true);
	});
	learnsAs(c, olive("Paddles something olive"));
	const beside: string[] = [];
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const body = String(init?.body ?? "");
		if (began() && init?.method === "POST" && body.includes("Owns a drum"))
			beside.push(body);
		return native?.(url, init) ?? new Response("{}");
	});
	await c.change("remove", "mug");
	await c.wait();
	expect(beside.length).toBeGreaterThan(0);
	for (const body of beside) expect(body).not.toContain("olive");
});
