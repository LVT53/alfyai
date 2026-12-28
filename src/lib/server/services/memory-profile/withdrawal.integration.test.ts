import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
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
