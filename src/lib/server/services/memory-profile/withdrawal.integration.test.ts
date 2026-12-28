import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { everyReader, thatSay } from "./testing/memory-readers";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * Deleting an earlier message of a chat costs only what rested on it. What was
 * learned beside it is learned again and back in one go, also of a message
 * something was removed from or corrected in, and with other deletions of the
 * account under way at the same time.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-withdrawal");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const CHATS = [
	["mug", "lamp", "vase"],
	["drum", "rug", "bell"],
	["cup", "jug", "pan"],
	["pot", "fan", "saw"],
] as const;
const GONE = CHATS.map(([first]) => first);
const KEPT = CHATS.map(([, kept]) => kept);
const TAKEN = CHATS.map(([, , taken]) => taken);
const ALL: string[] = CHATS.flat();

const deletions = (c: SteadyAccount) =>
	c.f.db
		.select()
		.from(c.f.s.memoryDeliveryJobs)
		.all()
		.filter(({ kind }) => kind === "source_cleanup");
const page = (c: SteadyAccount) =>
	c.f
		.shown()
		.flatMap(c.valuesIn)
		.filter((value) => ALL.includes(value))
		.sort();
const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()].flatMap(({ text }) => c.valuesIn(text));

/** Four chats of two messages; of each second one something was removed. */
async function chats(count: number = CHATS.length) {
	const c = await steadyAccount(h);
	for (const value of ALL) c.things.set(value, null);
	for (const [n, [first, ...second]] of CHATS.slice(0, count).entries()) {
		await c.send(`first-${n}`, [first], "", `chat-${n}`);
		await c.send(`second-${n}`, second, "", `chat-${n}`);
	}
	for (const taken of TAKEN.slice(0, count))
		expect(
			await c.f.act({ kind: "remove", rowId: c.rowOf(taken) }),
		).toMatchObject({ status: "applied" });
	return c;
}

describe("earlier messages of several chats deleted at once", () => {
	it("each is done in one go, and nobody is asked about the whole", async () => {
		const c = await chats();
		c.refuseResult.on = true;
		for (const n of CHATS.keys()) await deleteMessage(`first-${n}`);
		await c.f.drain();
		expect(
			deletions(c).map(({ status, attemptCount }) => [status, attemptCount]),
		).toEqual(CHATS.map(() => ["succeeded", 1]));
		expect(c.refuseResult.asked).toBe(0);
		expect(page(c)).toEqual([...KEPT].sort());
		expect(inHindsight(c)).toEqual(
			expect.not.arrayContaining([...GONE, ...TAKEN]),
		);
	});

	it("one that Hindsight does not carry out keeps only its own off the page, and brings it back itself", async () => {
		const c = await chats(2);
		const stuck = c.f.db
			.select()
			.from(c.f.s.memorySourceRevisions)
			.all()
			.filter(({ messageId }) => messageId === "first-0")
			.map(({ id }) => id);
		const { NativeMemoryError } = await import("./contracts");
		let away = true;
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (
				away &&
				init?.method === "DELETE" &&
				stuck.some((id) => String(url).includes(id))
			)
				throw new NativeMemoryError("native_rejected", false);
			return native?.(url, init) ?? new Response("{}");
		});
		await deleteMessage("first-0");
		await deleteMessage("first-1");
		await c.f.drain();
		expect(page(c)).toEqual([KEPT[1]]);
		await c.wait();
		expect(page(c)).toEqual([KEPT[1]]);
		expect(deletions(c).map(({ status }) => status)).toContain("succeeded");
		away = false;
		await c.wait();
		expect(deletions(c).map(({ status }) => status)).toEqual([
			"succeeded",
			"succeeded",
		]);
		expect(page(c)).toEqual(KEPT.slice(0, 2).sort());
	});

	it("with Memory switched off in between", async () => {
		const c = await chats(3);
		const { setMemoryEnabled } = await import("./migration-policy");
		for (const n of [0, 1, 2]) await deleteMessage(`first-${n}`);
		await setMemoryEnabled(h.userId, false);
		await c.f.drain();
		await c.wait();
		await setMemoryEnabled(h.userId, true);
		await c.wait();
		expect(page(c)).toEqual(KEPT.slice(0, 3).sort());
		expect(c.jobs()).toEqual([]);
	});
});

type Fault = "before" | "after";
/** Stops the `at`-th call Hindsight or the judge gets from now on, once. */
async function stopsAt(c: SteadyAccount, at: number, when: Fault) {
	const { NativeMemoryError } = await import("./contracts");
	let calls = 0;
	const fault = () => new NativeMemoryError("native_unavailable", true);
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const isIt = ++calls === at;
		if (isIt && when === "before") throw fault();
		const answer = (await native?.(url, init)) ?? new Response("{}");
		if (isIt) throw fault();
		return answer;
	});
	const judge = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (...args) => {
		if (++calls === at)
			throw new NativeMemoryError("memory_curation_unavailable", true);
		return judge?.(...args);
	});
	return () => calls;
}

describe("two deletions side by side, interrupted", () => {
	it.each(["before", "after"] as const)(
		"once at each call, %s it did its work",
		async (when) => {
			let total = Number.POSITIVE_INFINITY;
			for (let at = 1; at <= total; at++) {
				const c = await chats(2);
				const calls = await stopsAt(c, at, when);
				await deleteMessage("first-0");
				await deleteMessage("first-1");
				await c.f.drain();
				const first = calls();
				await c.wait();
				expect({ at, page: page(c), jobs: c.jobs() }).toEqual({
					at,
					page: KEPT.slice(0, 2).sort(),
					jobs: [],
				});
				expect(inHindsight(c)).toEqual(
					expect.not.arrayContaining([...GONE, ...TAKEN]),
				);
				total = Math.min(total, first);
				vi.restoreAllMocks();
				h.cleanup();
				vi.resetModules();
				h = await bootEngine("memory-withdrawal");
			}
			expect(total).toBeGreaterThan(20);
		},
		600_000,
	);
});

describe("two deletions that each left what they learned unpublished", () => {
	/** The first tries of these end once what they learned again is in Hindsight. */
	async function endingHalfway(c: SteadyAccount, count: number) {
		const { NativeMemoryError } = await import("./contracts");
		const left = new Set<string>();
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const job = deletions(c).find(({ status }) => status === "running");
			const learned = c.f.db
				.select()
				.from(c.f.s.memorySourceRevisions)
				.all()
				.some(
					({ eventId, nativeAcknowledged }) =>
						nativeAcknowledged && eventId.startsWith(`dependency:${job?.id}:`),
				);
			if (job && learned && !left.has(job.id) && left.size < count) {
				left.add(job.id);
				throw new NativeMemoryError("memory_edit_rejected", false);
			}
			return native?.(url, init) ?? new Response("{}");
		});
		return left;
	}

	it.each([1, 2])("%i of them: neither holds the other", async (count) => {
		const c = await chats(2);
		const left = await endingHalfway(c, count);
		await deleteMessage("first-0");
		await deleteMessage("first-1");
		await c.f.drain();
		expect(left.size).toBe(count);
		// The one that was not stopped is done, beside what the other left there.
		expect(deletions(c).map(({ status }) => status)).toEqual(
			count === 1 ? ["failed", "succeeded"] : ["failed", "failed"],
		);
		expect(page(c)).toEqual(count === 1 ? [KEPT[1]] : []);
		await c.tick();
		// Both as they were meant, on their second try.
		expect(
			deletions(c).map(({ status, attemptCount }) => [status, attemptCount]),
		).toEqual([
			["succeeded", 2],
			["succeeded", count],
		]);
		expect(page(c)).toEqual(KEPT.slice(0, 2).sort());
		expect(c.jobs()).toEqual([]);
		expect(inHindsight(c)).toEqual(
			expect.not.arrayContaining([...GONE, ...TAKEN]),
		);
	});

	it.each([
		["what the two learned", [KEPT[0], KEPT[1]]],
		["what one learned and an older message", [KEPT[0], "kite"]],
	])("with %s in one entry of Hindsight's", async (_, joined) => {
		const c = await chats(2);
		c.things.set("kite", null);
		await c.send("older", ["kite"], "", "chat-older");
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const answer = (await native?.(url, init)) ?? new Response("{}");
			const { hindsight } = c.f;
			const facts = [...hindsight.facts].flatMap(([id, { text }]) =>
				c.valuesIn(text).some((value) => joined.includes(value)) ? [id] : [],
			);
			// Whatever each was in goes: Hindsight shows one entry of them all.
			if (init?.method === "POST" && String(url).endsWith("/memories"))
				hindsight.observations = [
					...hindsight.observations.filter(
						(row) => !row.facts.some((id) => facts.includes(id)),
					),
					{
						id: `joined-${facts.join()}`,
						text: joined.map((value) => `Owns a ${value}`).join("; "),
						facts,
					},
				];
			return answer;
		});
		await endingHalfway(c, 1);
		await deleteMessage("first-0");
		await deleteMessage("first-1");
		await c.f.drain();
		await c.tick();
		expect(c.jobs()).toEqual([]);
		expect(new Set(page(c))).toEqual(new Set(KEPT.slice(0, 2)));
		expect(c.f.shown().flatMap(c.valuesIn)).toContain("kite");
	});

	it("four of one account, with new messages behind them, are done in minutes", async () => {
		const c = await chats();
		await endingHalfway(c, CHATS.length);
		const { coordinateBankRepairs } = await import("./bank-repair-steps");
		const { retryDeletions } = await import("./deletion-retry");
		const { memoryDeliveryJob: kind, enqueueMemoryMutation: enqueue } =
			await import("./delivery-job");
		for (const n of CHATS.keys()) await deleteMessage(`first-${n}`);
		await c.f.drain();
		expect(deletions(c).map(({ status }) => status)).toEqual(
			CHATS.map(() => "failed"),
		);
		c.things.set("kite", null);
		await c.write("new", ["kite"], "", "chat-new");
		// The clock as it runs, no wait cut short: the worker's tick each half minute.
		for (let n = 0; n < 6; n++) {
			vi.setSystemTime(Date.now() + 30_000);
			await retryDeletions({ kind, enqueue });
			await coordinateBankRepairs({ kind, enqueue });
			await h.engine.drain(kind);
		}
		expect(c.jobs()).toEqual([]);
		expect(page(c)).toEqual([...KEPT].sort());
		expect(c.f.shown().flatMap(c.valuesIn)).toContain("kite");
		expect(inHindsight(c)).toEqual(
			expect.not.arrayContaining([...GONE, ...TAKEN]),
		);
	});
});

describe("one earlier message deleted", () => {
	/** What Hindsight makes of a message from now on, and what the judge answers. */
	const relearns = (
		c: SteadyAccount,
		facts: string[],
		answer: (payload: {
			known_context?: string[];
			still_remembered?: string[];
			facts?: Array<{ id: string; text: string }>;
			proposed_facts?: Array<{ id: string; text: string }>;
		}) => unknown = () => undefined,
	) => {
		const native = c.f.fetcher.getMockImplementation();
		const change = { on: true };
		c.f.fetcher.mockImplementation(async (url, init) => {
			const before = new Set(c.f.hindsight.facts.keys());
			const response = (await native?.(url, init)) ?? new Response("{}");
			if (
				!change.on ||
				init?.method !== "POST" ||
				!String(url).endsWith("/memories")
			)
				return response;
			const made = [...c.f.hindsight.facts].filter(([id]) => !before.has(id));
			const [first] = made;
			if (!first) return response;
			for (const [id] of made) c.f.hindsight.facts.delete(id);
			c.f.hindsight.observations = c.f.hindsight.observations.filter((row) =>
				row.facts.every((id) => before.has(id)),
			);
			for (const [n, text] of facts.entries()) {
				const id = `${first[0]}-${n}`;
				c.f.hindsight.facts.set(id, { ...first[1], text });
				c.f.hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
			}
			return response;
		});
		const judge = c.f.model.getMockImplementation();
		c.f.model.mockImplementation(
			async (prompt, payload) =>
				answer(payload as Parameters<typeof answer>[0]) ??
				judge?.(prompt, payload),
		);
		return change;
	};
	const remove = async (c: SteadyAccount, learning: { on: boolean }) => {
		await deleteMessage("first");
		await c.f.drain();
		learning.on = false;
	};
	const shown = (c: SteadyAccount) => c.f.shown().join("\n");

	it("leaves out only the fact that rests on it", async () => {
		const c = await steadyAccount(h);
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		const learning = relearns(
			c,
			["Owns a lamp", "It is a vase"],
			({ known_context, facts }) =>
				known_context && {
					answers: facts?.map(({ id, text }) => ({
						id,
						known: !text.includes("vase"),
					})),
				},
		);
		await remove(c, learning);
		await c.ended(["lamp"]);
	});

	it.each([
		["nonsense", { answers: "I would rather not say" }],
		["nothing of them", { answers: [] }],
	])(
		"with %s for an answer only what the deleted one alone says goes",
		async (_what, answer) => {
			const c = await steadyAccount(h);
			await c.send("first", ["mug"]);
			await c.send("second", ["lamp", "vase"]);
			const learning = relearns(
				c,
				["Owns a lamp", "Has a vase beside the mug"],
				(payload) => (payload.known_context ? answer : undefined),
			);
			await remove(c, learning);
			await c.ended(["lamp"]);
		},
	);

	it.each([[true], [false]])(
		"keeps the remembered words of a fact that also tells what was removed (named by both questions: %s)",
		async (both) => {
			const c = await steadyAccount(h);
			await c.send("first", ["mug"]);
			await c.send("second", ["lamp", "vase"]);
			await c.change("remove", "vase");
			const learning = relearns(c, ["Owns a lamp and a vase"], (payload) => {
				// The Remove done over again overlooks it.
				if ("edit_plan" in payload && !payload.still_remembered)
					return payload.proposed_facts
						? { valid: true, issues: [] }
						: { facts: payload.facts };
				if (!payload.still_remembered) return undefined;
				const ids = payload.proposed_facts?.map(({ id }) => id) ?? [];
				return { repeated_fact_ids: both ? ids : [], unclear: !both };
			});
			await remove(c, learning);
			expect(c.jobs()).toEqual([]);
			expect(shown(c)).toContain("Owns a lamp");
			expect(shown(c)).not.toContain("vase");
			await c.f.drain();
			expect(c.jobs()).toEqual([]);
		},
	);

	it("never the words an Edit corrected", async () => {
		const c = await steadyAccount(h);
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp"]);
		await c.change("edit", "lamp", "bell");
		const learning = relearns(c, ["Owns a lamp and more"]);
		await remove(c, learning);
		await c.wait();
		expect(c.page()).toEqual(["bell"]);
	});

	it("learns a message once more that Hindsight found nothing in", async () => {
		const c = await steadyAccount(h);
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp"]);
		const learning = relearns(c, []);
		await remove(c, learning);
		expect(deletions(c)[0]).toMatchObject({
			status: "failed",
			errorCode: "memory_dependency_check_rejected",
		});
		await c.wait();
		await c.ended(["lamp"]);
	});
});

describe("a corrected message learned again in other words", () => {
	/**
	 * Hindsight learns `facts` of the message, and `again` once the one before it
	 * is deleted. The judge takes the old value out of a fact with `corrects`.
	 */
	async function corrected(told: {
		message: string;
		facts: string[];
		again: string[];
		edit: [from: string, to: string];
		corrects: (fact: string) => string;
	}) {
		const c = await steadyAccount(h);
		const { hindsight, fetcher, model } = c.f;
		let isAgain = false;
		let learned = 0;
		const native = fetcher.getMockImplementation();
		fetcher.mockImplementation(async (url, init) => {
			const response = (await native?.(url, init)) ?? new Response("{}");
			if (init?.method !== "POST" || !String(url).endsWith("/memories"))
				return response;
			const [{ document_id, content, timestamp }] = JSON.parse(
				String(init.body),
			).items;
			const texts = content.startsWith("{")
				? [JSON.parse(content).after]
				: content.includes(told.message)
					? isAgain
						? told.again
						: told.facts
					: [];
			const mine = [...hindsight.facts].filter(
				([, fact]) => fact.document === document_id,
			);
			if (!texts.length || mine.some(([id]) => id.startsWith("told-")))
				return response;
			for (const [id] of mine) hindsight.facts.delete(id);
			hindsight.observations = hindsight.observations.filter(({ facts }) =>
				facts.every((id) => hindsight.facts.has(id)),
			);
			for (const text of texts) {
				const id = `told-${++learned}`;
				hindsight.facts.set(id, {
					text,
					document: document_id,
					at: timestamp,
				});
				hindsight.observations.push({ id: `o-${id}`, text, facts: [id] });
			}
			return response;
		});
		const judge = model.getMockImplementation();
		model.mockImplementation(async (prompt, input) => {
			const payload = input as {
				edit_plan?: object;
				facts?: Array<{ id: string; text: string }>;
				displayed_before?: string;
				user_saved_after?: string;
				entry_facts?: Array<{ id: string }>;
			};
			if (payload.edit_plan && payload.facts)
				return {
					facts: payload.facts.map(({ id, text }) => ({
						id,
						text: corrects(text),
					})),
				};
			if (!payload.edit_plan && payload.displayed_before)
				return {
					forget: [payload.displayed_before],
					replace: payload.user_saved_after ? [payload.user_saved_after] : [],
					preserve: [],
					...(payload.entry_facts && {
						fully_said: [],
						not_said: payload.entry_facts.map(({ id }) => id),
					}),
				};
			return judge?.(prompt, input);
		});
		let corrects = told.corrects;
		const shown = () =>
			c.f
				.shown()
				.filter(
					(text) => !["Has a garden", "The kayak is purple"].includes(text),
				);
		const act = async (
			kind: "edit" | "remove",
			line: string,
			text = "",
			judged = corrects,
		) => {
			corrects = judged;
			const rowId =
				c.f.pub
					.readPublishedMemory(h.userId, c.f.bank.id)
					.find((row) => row.text === line)?.nativeId ??
				expect.fail(`no entry says ${line}`);
			expect(
				await c.f.act(
					kind === "edit" ? { kind, rowId, text } : { kind, rowId },
				),
			).toMatchObject({ status: "applied" });
		};
		await c.send("first", ["mug"]);
		await c.send("second", [told.message]);
		await act("edit", ...told.edit);
		isAgain = true;
		const forget = async (id = "first") => {
			await deleteMessage(id);
			await c.f.drain();
			await c.wait();
			expect(c.jobs()).toEqual([]);
		};
		return { c, shown, act, forget };
	}
	const LIDL = {
		message: "I work at Lidl and I have two sons.",
		facts: ["The user works at Lidl.", "The user has two sons."],
		again: ["The user works at Lidl and has two sons."],
		edit: ["The user works at Lidl.", "The user works at Aldi."] as [
			string,
			string,
		],
		corrects: (fact: string) => fact.replace("works at Lidl", "works"),
	};

	const HUNGARIAN = {
		message: "A Lidlben dolgozom, és két fiam van.",
		facts: [
			"A felhasználó a Lidlben dolgozik.",
			"A felhasználónak két fia van.",
		],
		again: ["A felhasználó a Lidlben dolgozik, és két fia van."],
		edit: [
			"A felhasználó a Lidlben dolgozik.",
			"A felhasználó az Aldiban dolgozik.",
		] as [string, string],
		corrects: (fact: string) => fact.replace("a Lidlben", "az Aldiban"),
	};

	it.each([
		["English", LIDL, "The user works and has two sons.", "sons"],
		[
			"Hungarian",
			HUNGARIAN,
			"A felhasználó az Aldiban dolgozik, és két fia van.",
			"fia",
		],
	])(
		"still shows what else one fact tells now (%s)",
		async (_language, told, line, other) => {
			const { c, shown, forget } = await corrected(told);
			expect(shown()).toEqual(
				expect.arrayContaining([told.edit[1], told.facts[1]]),
			);
			await forget();
			expect(shown()).toEqual([told.edit[1], line].sort());
			const read = await everyReader(h, c.f, [other, "Lidl"]);
			expect(thatSay(read, other)).toEqual(
				expect.arrayContaining(["list", "filtered", "search", "recall"]),
			);
			// Its details quote the person's message and the card's earlier version.
			expect(thatSay(read, "Lidl")).toEqual(["details"]);
		},
	);

	it.each([
		["the same words", "The user works at Lidl."],
		["others", "The user is employed by Lidl."],
	])(
		"shows the card alone when there was nothing else, learned in %s",
		async (_words, again) => {
			const { shown, forget } = await corrected({
				...LIDL,
				message: "I work at Lidl.",
				facts: [LIDL.facts[0]],
				again: [again],
				corrects: (fact) => fact.replace(/ (at|by) Lidl/, ""),
			});
			await forget();
			expect(shown()).toEqual(["The user works at Aldi."]);
		},
	);

	it.each([
		[
			"what the Edit took away",
			{
				...LIDL,
				facts: LIDL.again,
				edit: [LIDL.again[0], LIDL.edit[1]] as [string, string],
				corrects: (fact: string) =>
					fact === LIDL.again[0] ? "The user works." : fact.replace("Lidl", ""),
				again: ["The user has two sons and works at Lidl."],
			},
			"sons",
		],
		[
			"an old value the judge overlooked",
			{
				...LIDL,
				corrects: (fact: string) =>
					fact === LIDL.again[0]
						? "The user has two sons and works at Lidl."
						: LIDL.corrects(fact),
			},
			"Lidl",
		],
	])("gives no line to %s", async (_what, told, taken) => {
		const { shown, forget } = await corrected(told);
		await forget();
		expect(shown()).toEqual(["The user works at Aldi."]);
		expect(shown().join()).not.toContain(taken);
	});
});

describe("a deletion the release before left unfinished", () => {
	/** That release's last check: the whole result, refused with these codes. */
	async function refusing(code: string, retryable: boolean) {
		const runner = await import("./curation-runner");
		const { NativeMemoryError } = await import("./contracts");
		return vi
			.spyOn(runner, "checkDeletedSourceRepair")
			.mockImplementation(() => {
				throw new NativeMemoryError(code, retryable);
			});
	}
	it.each([
		["memory_dependency_check_rejected", true],
		["memory_candidate_unaccepted", false],
	] as const)("failed with %s: goes on by itself", async (code, retry) => {
		const c = await chats(2);
		const old = await refusing(code, retry);
		await deleteMessage("first-0");
		await deleteMessage("first-1");
		await c.f.drain();
		expect(old).toHaveBeenCalled();
		expect(c.jobs()).toEqual([0, 1].map(() => `source_cleanup failed ${code}`));
		expect(page(c)).toEqual([]);
		old.mockRestore();
		await c.wait();
		expect(page(c)).toEqual(KEPT.slice(0, 2).sort());
		expect(c.jobs()).toEqual([]);
		expect(inHindsight(c)).toEqual(
			expect.not.arrayContaining([...GONE, ...TAKEN]),
		);
	});

	it("queued for its next try, with what it learned again already there", async () => {
		const c = await chats(2);
		const old = await refusing("memory_dependency_check_rejected", true);
		await deleteMessage("first-0");
		await deleteMessage("first-1");
		const { memoryDeliveryJob } = await import("./delivery-job");
		await h.engine.drain(memoryDeliveryJob);
		expect(deletions(c).map(({ status }) => status)).toContain("queued");
		expect(inHindsight(c)).toContain(KEPT[0]);
		old.mockRestore();
		await c.f.drain();
		await c.wait();
		expect(page(c)).toEqual(KEPT.slice(0, 2).sort());
		expect(c.jobs()).toEqual([]);
	});
});
