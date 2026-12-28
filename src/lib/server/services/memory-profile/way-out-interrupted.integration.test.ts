import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * Once an Edit or a Remove is being ended another way (`action-way-out.ts`),
 * Hindsight may have lost chats the person still wants. What is to be learned
 * again is written down first, and nothing that can end, cancel, replace or skip
 * the job in between ends that debt.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-way-out-interrupted");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const OWN = "memory_edit_readback_mismatch";
const VALUES = ["mug", "vase", "lamp", "drum", "bell", "cup"];

/** The first action of the account that is not the one it starts with. */
const intentOf = (c: SteadyAccount) => {
	const action = c.f.db
		.select()
		.from(c.f.s.memoryActions)
		.all()
		.find(({ text }) => text !== "The kayak is purple");
	return {
		action,
		intent: JSON.parse(action?.intentJson ?? "{}") as {
			outcome?: string;
			proposal?: unknown;
			wayOut?: { sourceIds: string[] };
		},
	};
};
const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()]
		.flatMap(({ text }) => c.valuesIn(text))
		.filter((value) => VALUES.includes(value))
		.sort();
const messageJobs = (c: SteadyAccount) =>
	c.f.db
		.select()
		.from(c.f.s.memoryDeliveryJobs)
		.all()
		.filter(({ kind }) => kind === "source");
const memory = async (on: boolean) => {
	const { setMemoryEnabled } = await import("./migration-policy");
	await setMemoryEnabled(h.userId, on);
};
const administrator = async (
	c: SteadyAccount,
	action: "pause" | "resume" | "retry" | "repair" | "clear",
) => {
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	await runMemoryHealthAction({ userId: h.userId, action, by: h.userId });
	await c.f.drain();
};

type Which = readonly [string, "edit" | "remove", number];
const KINDS: readonly Which[] = [
	["a Remove", "remove", 8],
	["an Edit not planned yet", "edit", 8],
	["an Edit half written", "edit", 30],
];

/**
 * "mug" is changed, and every try as it was meant stops at `step`. Ended the
 * other way, `during` is told of each call.
 */
async function stuck(
	[, kind, step]: Which,
	during: (call: number, path: string) => unknown,
) {
	const c = await steadyAccount(h);
	c.things.set("cup", null);
	await c.send("first", ["mug", "vase"]);
	await c.send("second", ["lamp"]);
	await c.send("third", ["drum"]);
	const { NativeMemoryError } = await import("./contracts");
	const own = { stopped: true, attempt: "", calls: 0, out: 0 };
	const count = async (path: string) => {
		const job = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find(({ status }) => status === "running");
		const { action, intent } = intentOf(c);
		if (job?.kind !== "action" || job.actionId !== action?.id) return;
		if (intent.wayOut) {
			await during(++own.out, path);
			return;
		}
		const now = `${job.id}:${job.attemptCount}`;
		if (now !== own.attempt) own.calls = 0;
		own.attempt = now;
		if (own.stopped && ++own.calls >= step)
			throw new NativeMemoryError(OWN, false);
	};
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		await count(String(url));
		return native?.(url, init) ?? new Response("{}");
	});
	const judge = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (prompt, payload) => {
		await count("");
		return judge?.(prompt, payload);
	});
	return {
		c,
		own,
		change: () => c.change(kind, "mug", "cup"),
		/** What the person still wants of it all, whichever way "mug" ended. */
		wanted: (mug: string[] = kind === "remove" ? [] : ["mug"]) => [
			...mug,
			"vase",
			"lamp",
			"drum",
		],
	};
}

/** The same, once its chats are deleted and Hindsight went away before the end. */
async function halfWayOut(which: Which) {
	const { NativeMemoryError } = await import("./contracts");
	let away = true;
	const it = await stuck(which, (_call, path) => {
		if (away && path.endsWith("/consolidate"))
			throw new NativeMemoryError("native_unavailable", true);
	});
	await it.change();
	await it.c.wait();
	expect(inHindsight(it.c)).toEqual([]);
	const { intent } = intentOf(it.c);
	if (which[1] === "edit") expect(!!intent.proposal).toBe(which[2] === 30);
	expect(intent.wayOut?.sourceIds.length).toBeGreaterThanOrEqual(3);
	const back = async () => {
		away = false;
		await it.c.wait();
		await it.c.wait();
	};
	return { ...it, back };
}

async function endsWith(c: SteadyAccount, wanted: string[]) {
	expect(new Set(c.page())).toEqual(new Set(wanted));
	expect(inHindsight(c)).toEqual([...wanted].sort());
	expect(intentOf(c).intent.wayOut).toBeUndefined();
	expect(intentOf(c).action?.cleanupPending).toBe(false);
	await c.send("one-more", ["rug"]);
	expect(new Set(c.page())).toEqual(new Set([...wanted, "rug"]));
}

describe.each(KINDS)("%s, once its chats are deleted", (...which) => {
	it.each<[string, (c: SteadyAccount) => Promise<unknown>]>([
		["nothing else", async () => {}],
		[
			"Memory off and on",
			async () => {
				await memory(false);
				await memory(true);
			},
		],
		[
			"Memory off for days, and on",
			async (c) => {
				await memory(false);
				await c.wait();
				await c.wait();
				expect(inHindsight(c)).toEqual([]);
				await memory(true);
			},
		],
		[
			"Memory off and on twice",
			async (c) => {
				for (let n = 0; n < 2; n++) {
					await memory(false);
					await c.f.drain();
					await memory(true);
					await c.f.drain();
				}
			},
		],
		[
			"a pause",
			async (c) => {
				await administrator(c, "pause");
				await c.wait();
				await administrator(c, "resume");
			},
		],
		["Retry", (c) => administrator(c, "retry")],
		["Clear", (c) => administrator(c, "clear")],
		["Repair", (c) => administrator(c, "repair")],
		[
			"Memory off, then Clear, Retry and Repair, and on",
			async (c) => {
				await memory(false);
				await administrator(c, "clear");
				await administrator(c, "retry");
				await administrator(c, "repair");
				await memory(true);
			},
		],
	])("%s loses none", async (_what, then) => {
		const { c, back, wanted } = await halfWayOut(which);
		await then(c);
		await back();
		await endsWith(c, wanted());
	});

	it("a self-repair of the same bank loses none", async () => {
		const { c, back, wanted } = await halfWayOut(which);
		const judge = c.f.model.getMockImplementation();
		c.f.model.mockRejectedValue(new Error("away"));
		await c.send("between", ["bell"]);
		await administrator(c, "repair");
		await c.wait();
		c.f.model.mockImplementation(async (...asked) => judge?.(...asked));
		await back();
		await endsWith(c, [...wanted(), "bell"]);
	});

	it("a chat learned meanwhile loses none", async () => {
		const { c, back, wanted } = await halfWayOut(which);
		await c.send("between", ["bell"]);
		await back();
		await endsWith(c, [...wanted(), "bell"]);
	});

	it("a release that knows none of this loses none", async () => {
		const { c, own, back, wanted } = await halfWayOut(which);
		const out = await import("./action-way-out");
		// It does the action as it was meant, whatever was deleted.
		const spy = vi.spyOn(out, "endStuckAction").mockResolvedValue(false);
		own.stopped = false;
		await administrator(c, "retry");
		await c.wait();
		await memory(false);
		await memory(true);
		await c.wait();
		expect(spy).toHaveBeenCalled();
		spy.mockRestore();
		await back();
		await endsWith(c, wanted());
	});

	// A Remove's entry is off the page already: what was said with it is changed.
	// Behind an Edit that is being undone any change waits, as it always did.
	const entry = which[1] === "remove" ? "vase" : "mug";
	it.each(["edit", "remove"] as const)(
		`another %s, of "${entry}", loses none`,
		async (kind) => {
			const { c, back, wanted } = await halfWayOut(which);
			let next: Awaited<ReturnType<typeof c.change>> | undefined;
			if (which[1] === "remove") next = await c.change(kind, entry);
			else
				await expect(c.change(kind, entry)).rejects.toThrow(
					"memory_action_pending",
				);
			await back();
			next ??= await c.change(kind, entry);
			const { getMemoryOperation } = await import("./curation-actions");
			const ended = getMemoryOperation(h.userId, { id: next.id });
			expect(ended.cleanupPending).toBe(false);
			expect(ended.exclusionAcknowledged).toBe(kind === "remove");
			const left = wanted().filter((value) => value !== entry);
			if (kind === "edit")
				left.push(ended.status === "applied" ? "bell" : entry);
			await endsWith(c, left);
		},
	);

	it("a chat the person deletes is owed no more, the others are", async () => {
		const { c, back, wanted } = await halfWayOut(which);
		await deleteMessage("second");
		await memory(false);
		await memory(true);
		await back();
		await endsWith(
			c,
			wanted().filter((value) => value !== "lamp"),
		);
	});

	it("erasing Memory ends it", async () => {
		const { c, back } = await halfWayOut(which);
		const { prepareNativeMemoryErasure } = await import("./delivery-job");
		await prepareNativeMemoryErasure(h.userId);
		await back();
		const deleted = c.f.fetcher.mock.calls.filter(
			([url, init]) =>
				init?.method === "DELETE" && !String(url).includes("/documents/"),
		);
		expect(deleted.length).toBeGreaterThan(0);
		expect(messageJobs(c)).toEqual([]);
	});
});

describe.each(KINDS)(
	"%s, at each call while it ends the other way",
	(...which) => {
		const CALLS = Array.from({ length: 20 }, (_, n) => n + 1);

		it.each(CALLS)("Memory off at call %i, then on", async (at) => {
			const { c, own, change, wanted } = await stuck(which, async (call) => {
				if (call === at) await memory(false);
			});
			await change();
			await c.wait();
			await memory(true);
			await c.wait();
			await c.wait();
			expect(own.out).toBeGreaterThan(0);
			await endsWith(c, wanted());
		});

		it.each(CALLS)("Memory off and on again during call %i", async (at) => {
			const { c, change, wanted } = await stuck(which, async (call) => {
				if (call !== at) return;
				await memory(false);
				await memory(true);
			});
			await change();
			await c.wait();
			await c.wait();
			await endsWith(c, wanted());
		});

		it.each(CALLS)(
			"the worker lost at call %i, then Memory off and on",
			async (at) => {
				const { NativeMemoryError } = await import("./contracts");
				const { c, change, wanted } = await stuck(which, (call) => {
					if (call === at) throw new NativeMemoryError(OWN, false);
				});
				await change();
				for (let n = 0; n < 3; n++) await c.tick();
				await memory(false);
				await memory(true);
				await c.wait();
				await c.wait();
				await endsWith(c, wanted());
			},
		);
	},
);

/**
 * The release before this one recorded every fact of the messages an entry
 * rests on, and not which of them the entry was. "mug" is one of two things its
 * message says.
 */
describe.each([
	["a Remove", "remove", 1],
	["an Edit", "edit", 8],
] as const)("%s of the release before, never planned", (...which) => {
	it.each([
		["with the page it was asked on", {}],
		["once that page is gone", { page: true }],
		[
			"once the record of what it took is gone too",
			{ page: true, taken: true },
		],
		[
			"once another repair has learned its message without it",
			{ page: true, carried: true },
		],
		[
			"once nothing says which entry it was",
			{ page: true, taken: true, family: true },
		],
	])(
		"never takes more than its own entry, %s",
		async (_name, gone: {
			page?: boolean;
			taken?: boolean;
			family?: boolean;
			carried?: boolean;
		}) => {
			const { c, own, change, wanted } = await stuck(which, () => {});
			await change();
			const { action, intent } = intentOf(c);
			const {
				entryFactIds,
				plan: _,
				...asLeft
			} = intent as typeof intent & {
				entryFactIds?: string[];
				familyFactIds?: string[];
				facts: { id: string }[];
				plan?: unknown;
			};
			expect(entryFactIds).toHaveLength(1);
			expect(asLeft.facts).toHaveLength(2);
			expect(asLeft.proposal).toBeUndefined();
			if (gone.family) delete asLeft.familyFactIds;
			if (gone.carried)
				asLeft.facts = asLeft.facts.filter(
					({ id }) => !entryFactIds?.includes(id),
				);
			const { memoryActions, memoryRevocations } = c.f.s;
			c.f.db
				.update(memoryActions)
				.set({
					intentJson: JSON.stringify(asLeft),
					...(gone.page && { generation: "no-longer-kept" }),
				})
				.where(eq(memoryActions.id, action?.id ?? ""))
				.run();
			if (gone.taken)
				c.f.db
					.delete(memoryRevocations)
					.where(eq(memoryRevocations.actionId, action?.id ?? ""))
					.run();
			await c.wait();
			await c.wait();
			if (gone.family && which[1] === "remove") {
				// Nobody guesses: nothing is deleted, and somebody has to look.
				const { readMemoryAccountHealth } = await import("./admin-health");
				expect(own.out).toBe(0);
				expect(inHindsight(c)).toEqual([...wanted(), "mug"].sort());
				expect(intentOf(c).action?.cleanupPending).toBe(true);
				expect(intentOf(c).intent.wayOut).toBeUndefined();
				expect(readMemoryAccountHealth(h.userId)?.account).toMatchObject({
					state: "needs_look",
					reason: "deletion_failed",
				});
				return;
			}
			expect(own.out).toBeGreaterThan(0);
			await endsWith(c, wanted());
		},
	);
});

/** What Administration says of the account, tick by tick, each state once. */
async function administrationSays(c: SteadyAccount, hours: number) {
	const { coordinateBankRepairs } = await import("./bank-repair-steps");
	const { retryDeletions } = await import("./deletion-retry");
	const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
		"./delivery-job"
	);
	const { readMemoryAccountHealth } = await import("./admin-health");
	const { touchLanes } = await import("./worker-lanes");
	const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
	const from = Date.now();
	const said: { at: number; is: string; attention?: boolean }[] = [];
	const say = () => {
		const found = readMemoryAccountHealth(h.userId)?.account;
		const is = [found?.state, found?.reason].filter(Boolean).join(" ");
		if (said.at(-1)?.is !== is)
			said.push({
				at: (Date.now() - from) / 60_000,
				is,
				attention: found?.needsAttention,
			});
	};
	say();
	while (Date.now() < from + hours * 3_600_000) {
		vi.setSystemTime(Date.now() + 30_000);
		touchLanes("memory:probe");
		// The worker is there all the time; between what is to change, every tenth
		// of its ticks is enough.
		const minute = (Date.now() - from) / 60_000;
		if (minute > 10 && (minute < 115 || minute > 125) && minute % 5) continue;
		await retryDeletions(queue);
		await coordinateBankRepairs(queue);
		await c.f.drain();
		say();
	}
	return said;
}

describe.each(KINDS)("%s in Administration", (...which) => {
	const isEdit = which[1] === "edit";
	// The first tick after them.
	const twoHours = 120.5;

	it("is being repaired until it ends, and nobody is asked to look", async () => {
		const { c, change, wanted } = await stuck(which, () => {});
		await change();
		const said = await administrationSays(c, 0.5);
		expect(said.map(({ is }) => is)).toEqual(["repairing", "healthy"]);
		expect(said.some(({ attention }) => attention)).toBe(false);
		expect(said[1].at).toBeLessThanOrEqual(5);
		await endsWith(c, wanted());
	});

	it("is late after two hours of Hindsight being away", async () => {
		const { NativeMemoryError } = await import("./contracts");
		const { c, own, change, wanted } = await stuck(which, () => {});
		own.stopped = false;
		let away = 0;
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (++away > 6) throw new NativeMemoryError("native_unavailable", true);
			return native?.(url, init) ?? new Response("{}");
		});
		await change();
		expect(await administrationSays(c, 3)).toEqual([
			{ at: 0, is: "repairing", attention: false },
			{
				at: twoHours,
				is: isEdit ? "stuck edit_waiting" : "stuck deletion_waiting",
				attention: true,
			},
		]);
		away = Number.NEGATIVE_INFINITY;
		await c.wait();
		expect(c.jobs()).toEqual([]);
		const ends = wanted(isEdit ? ["cup"] : undefined).sort();
		expect(inHindsight(c)).toEqual(ends);
		// Not `page()`, which knows nothing of "cup".
		expect(
			c.f
				.shown()
				.flatMap(c.valuesIn)
				.filter((value) => VALUES.includes(value))
				.sort(),
		).toEqual(ends);
	});

	it("says so when Hindsight keeps a document it is told to delete", async () => {
		const { NativeMemoryError } = await import("./contracts");
		let keeps = true;
		const { c, change, wanted } = await stuck(which, (_call, path) => {
			if (keeps && path.includes("/documents/"))
				throw new NativeMemoryError("native_unavailable", false);
		});
		await change();
		const said = await administrationSays(c, 3);
		// What the person took back is still there: that is said at once.
		expect(said).toEqual([
			{ at: 0, is: "repairing", attention: false },
			isEdit
				? { at: twoHours, is: "stuck edit_held", attention: true }
				: {
						at: 3,
						is: "needs_look deletion_failed",
						attention: true,
					},
		]);
		keeps = false;
		await c.wait();
		await endsWith(c, wanted());
	});
});

describe("Memory switched off for an Edit that sent its text and was never planned", () => {
	it.each(Array.from({ length: 12 }, (_, n) => n + 1))(
		"takes that text out of Hindsight and ends the Edit, stopped at step %i",
		async (step) => {
			const { c, own, change, wanted } = await stuck(
				["", "edit", step],
				() => {},
			);
			await change();
			await memory(false);
			await c.f.drain();
			await c.wait();
			expect(inHindsight(c)).toEqual(wanted(["mug"]).sort());
			expect(c.f.hindsight.facts.size).toBeGreaterThan(0);
			await memory(true);
			await c.wait();
			expect(own.out).toBe(0);
			await endsWith(c, wanted(["mug"]));
		},
	);
});
