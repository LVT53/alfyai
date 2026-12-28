import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * A deleted message leaves Memory, and what was learned beside it is learned
 * again: also when that cannot be done as it was meant (`action-way-out.ts`),
 * whatever interrupts it.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-deletion-way-out");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()].flatMap(({ text }) => c.valuesIn(text));

describe("messages of one chat deleted one after the other", () => {
	it.each([
		["c", ["a", "d"]],
		["d", ["a", "c"]],
	])("%s, then %j at once", async (first, then) => {
		const c = await steadyAccount(h);
		const said = { a: "mug", b: "lamp", c: "drum", d: "vase", e: "bell" };
		for (const [id, value] of Object.entries(said)) await c.send(id, [value]);
		await deleteMessage(first);
		await c.f.drain();
		await c.wait();
		for (const id of then) await deleteMessage(id);
		await c.f.drain();
		await c.wait();
		expect(c.page()).toEqual(["bell", "lamp"]);
		expect(inHindsight(c).sort()).toEqual(
			expect.not.arrayContaining(["mug", "drum", "vase"]),
		);
		expect(c.jobs()).toEqual([]);
	});
});

const OWN = "memory_edit_readback_mismatch";
const rows = (c: SteadyAccount) =>
	c.f.db.select().from(c.f.s.memorySourceRevisions).all();
/** What the deletion of a message owes, once it is ended another way. */
const debtOf = (c: SteadyAccount, gone = "second") =>
	rows(c)
		.filter(({ messageId, state }) => messageId === gone && state === "revoked")
		.map(({ context }) => JSON.parse(context).wayOut)
		.find(Boolean) as { sourceIds: string[]; cleared?: true } | undefined;
const memory = async (on: boolean) => {
	const { setMemoryEnabled } = await import("./migration-policy");
	await setMemoryEnabled(h.userId, on);
};
const administrator = async (
	c: SteadyAccount,
	action: "pause" | "resume" | "retry" | "clear",
) => {
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	await runMemoryHealthAction({ userId: h.userId, action, by: h.userId });
	await c.f.drain();
};

/**
 * "lamp" is said and deleted, and every try to learn the rest again as it was
 * meant is stopped. "cup" was removed on the page before, from a message that is
 * learned again, and Hindsight finds other words each time. `during` is told of
 * each call once the deletion is ended the other way.
 */
async function stuck(
	during: (call: number, path: string, method: string) => unknown = () => {},
	gone: "second" | "third" = "second",
) {
	const { NativeMemoryError } = await import("./contracts");
	const c = await steadyAccount(h);
	c.things.set("cup", null);
	await c.send("first", ["mug"]);
	await c.send("second", ["lamp"]);
	await c.send("third", ["drum", "cup"]);
	await c.send("fourth", ["vase"]);
	await c.change("remove", "cup");
	const own = { out: 0, stopped: true };
	const deletes: string[] = [];
	/** All that was on the page at any call of the deletion. */
	const shown: string[] = [];
	const isDeleting = () =>
		c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.some(
				({ kind, status }) => kind === "source_cleanup" && status === "running",
			);
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const path = String(url);
		const method = init?.method ?? "GET";
		if (isDeleting()) {
			if (method === "DELETE") deletes.push(path.split("/").at(-1) ?? "");
			if (c.f.db.select().from(c.f.s.users).get()?.memoryEnabled)
				shown.push(...c.page());
			if (debtOf(c, gone)) await during(++own.out, path, method);
			else if (own.stopped && method === "POST" && path.endsWith("/memories"))
				throw new NativeMemoryError(OWN, false);
		}
		const before = new Set(c.f.hindsight.facts.keys());
		const response = (await native?.(url, init)) ?? new Response("{}");
		for (const [id, fact] of c.f.hindsight.facts) {
			if (before.has(id)) continue;
			fact.text = fact.text.replace(
				/Owns a (\w+)/g,
				"There is a $1 among their things",
			);
			for (const row of c.f.hindsight.observations)
				if (row.facts.includes(id)) row.text = fact.text;
		}
		return response;
	});
	const remove = async () => {
		await deleteMessage(gone);
		await c.f.drain();
	};
	/** Everything ended, and only what the person still wants is anywhere. */
	const ends = async (wanted = ["drum", "mug", "vase"]) => {
		expect(shown.length).toBeGreaterThan(0);
		expect(shown).not.toContain(gone === "second" ? "lamp" : "drum");
		expect(shown).not.toContain("cup");
		expect(debtOf(c, gone)).toBeUndefined();
		expect(new Set(c.page())).toEqual(new Set(wanted));
		expect(
			[...new Set(inHindsight(c))]
				.filter((value) => ["lamp", "drum", "cup", ...wanted].includes(value))
				.sort(),
		).toEqual([...wanted].sort());
		await c.ended(c.page());
	};
	return { c, own, deletes, remove, ends };
}

describe("a deletion that cannot learn the rest again", () => {
	// "third" is learned again before, when "mug" is removed ahead of it.
	it.each([
		["second", ["drum", "mug", "vase"]],
		["third", ["lamp", "vase"]],
	] as const)(
		"ends another way: %s first, and never owed",
		async (gone, wanted) => {
			const owed: string[][] = [];
			const { c, own, deletes, remove, ends } = await stuck(() => {
				owed.push(debtOf(c, gone)?.sourceIds ?? []);
			}, gone);
			if (gone === "third") await c.change("remove", "mug");
			const its = new Set(
				rows(c).flatMap(({ id, messageId }) =>
					messageId === gone ? [id] : [],
				),
			);
			expect(its.size).toBeGreaterThan(gone === "third" ? 1 : 0);
			await remove();
			await c.wait();
			expect(own.out).toBeGreaterThan(0);
			expect(its).toContain(deletes[0]);
			expect(owed[0].length).toBeGreaterThan(0);
			expect(owed.flat().filter((id) => its.has(id))).toEqual([]);
			await ends([...wanted]);
		},
	);

	it("is ended by the tick only after a try as it was meant", async () => {
		const { c, own, remove, ends } = await stuck();
		await remove();
		expect(own.out).toBe(0);
		await c.tick();
		expect(own.out).toBe(0);
		await c.tick();
		expect(own.out).toBeGreaterThan(0);
		await c.wait();
		await ends();
	});

	it("does not take it while only Hindsight is away", async () => {
		const { c, own, remove, ends } = await stuck();
		own.stopped = false;
		const { NativeMemoryError } = await import("./contracts");
		const native = c.f.fetcher.getMockImplementation();
		let away = true;
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (away) throw new NativeMemoryError("native_unavailable", true);
			return native?.(url, init) ?? new Response("{}");
		});
		await remove();
		for (let n = 0; n < 4; n++) await c.wait();
		away = false;
		await c.wait();
		expect(own.out).toBe(0);
		await ends();
	});

	it("says so while Hindsight will not let go of a document", async () => {
		let refuses = true;
		const { NativeMemoryError } = await import("./contracts");
		const { c, deletes, remove, ends } = await stuck((_call, path, method) => {
			if (refuses && method === "DELETE" && !path.endsWith(deletes[0]))
				throw new NativeMemoryError("native_unavailable", false);
		});
		await remove();
		await c.wait();
		expect(c.jobs()).toEqual([
			"source_cleanup failed memory_cleanup_incomplete",
		]);
		expect(debtOf(c)?.cleared).toBeUndefined();
		const { deletionsGoingOn } = await import("./deletion-retry");
		expect(c.f.db.transaction(deletionsGoingOn)).toEqual([]);
		refuses = false;
		await c.wait();
		await ends();
	});
});

describe("a deletion that is being ended another way", () => {
	const CALLS = Array.from({ length: 16 }, (_, n) => n + 1);

	it.each(CALLS)("the worker lost at call %i", async (at) => {
		const { NativeMemoryError } = await import("./contracts");
		const { c, own, remove, ends } = await stuck((call) => {
			if (call === at) throw new NativeMemoryError(OWN, false);
		});
		await remove();
		await c.wait();
		await c.wait();
		expect(own.out).toBeGreaterThan(0);
		await ends();
	});

	it.each(CALLS)(
		"stopped at call %i, and a chat learned before it goes on",
		async (at) => {
			const { NativeMemoryError } = await import("./contracts");
			const { c, remove, ends } = await stuck((call) => {
				if (call === at) throw new NativeMemoryError(OWN, false);
			});
			await remove();
			await c.tick();
			await c.tick();
			await c.send("fifth", ["bell"]);
			expect(c.page()).not.toContain("lamp");
			expect(c.page()).not.toContain("cup");
			await c.wait();
			await c.wait();
			await ends(["bell", "drum", "mug", "vase"]);
		},
	);

	it.each(CALLS)("Memory off at call %i, and on days later", async (at) => {
		const { c, remove, ends } = await stuck(async (call) => {
			if (call === at) await memory(false);
		});
		await remove();
		await c.wait();
		await memory(false);
		await c.wait();
		await memory(true);
		await c.wait();
		await c.wait();
		await ends();
	});

	it.each(CALLS)("Memory off and on again during call %i", async (at) => {
		const { c, remove, ends } = await stuck(async (call) => {
			if (call !== at) return;
			await memory(false);
			await memory(true);
		});
		await remove();
		await c.wait();
		await c.wait();
		await ends();
	});

	it.each(CALLS)("another message deleted during call %i", async (at) => {
		const { c, remove, ends } = await stuck(async (call) => {
			if (call === at) await deleteMessage("fourth");
		});
		await remove();
		await c.wait();
		if (
			rows(c).some(
				(row) => row.messageId === "fourth" && row.state !== "revoked",
			)
		)
			await deleteMessage("fourth");
		await c.wait();
		await ends(["drum", "mug"]);
	});

	it.each(CALLS)("a chat written during call %i", async (at) => {
		const { c, own, remove, ends } = await stuck(async (call) => {
			if (call === at) await c.write("fifth", ["bell"]);
		});
		await remove();
		await c.wait();
		if (own.out < at) await c.write("fifth", ["bell"]);
		await c.wait();
		await ends(["bell", "drum", "mug", "vase"]);
	});
});

describe("a deletion that owes the rest while", () => {
	/** All is deleted, and Hindsight goes away before the end. */
	const halfWay = async () => {
		const { NativeMemoryError } = await import("./contracts");
		let away = true;
		const it = await stuck((_call, path) => {
			if (away && path.endsWith("/consolidate"))
				throw new NativeMemoryError("native_unavailable", true);
		});
		await it.remove();
		await it.c.wait();
		expect(debtOf(it.c)?.sourceIds.length).toBeGreaterThan(0);
		const back = async () => {
			away = false;
			await it.c.wait();
			await it.c.wait();
		};
		return { ...it, back };
	};

	it("Memory is off: deletes, and learns nothing until it is on", async () => {
		const { c, back, ends } = await halfWay();
		await memory(false);
		await back();
		expect(debtOf(c)?.cleared).toBe(true);
		expect(inHindsight(c)).not.toEqual(expect.arrayContaining(["drum"]));
		expect(inHindsight(c)).not.toContain("lamp");
		await memory(true);
		await c.wait();
		await ends();
	});

	it("the lane is paused: loses none", async () => {
		const { c, back, ends } = await halfWay();
		await administrator(c, "pause");
		await back();
		expect(c.page()).not.toContain("lamp");
		await administrator(c, "resume");
		await c.wait();
		await ends();
	});

	it.each(["retry", "clear"] as const)("%s is pressed", async (what) => {
		const { c, back, ends } = await halfWay();
		await administrator(c, what);
		await back();
		await ends();
	});

	it("a release that knows none of this runs: loses none", async () => {
		const { c, own, back, ends } = await halfWay();
		const out = await import("./action-way-out");
		const spy = vi.spyOn(out, "endStuckDeletion").mockResolvedValue(false);
		own.stopped = false;
		await administrator(c, "retry");
		await c.wait();
		expect(spy).toHaveBeenCalled();
		spy.mockRestore();
		await back();
		await ends();
	});

	it("Memory is erased: ends, and learns nothing", async () => {
		const { c, back } = await halfWay();
		const { prepareNativeMemoryErasure } = await import("./delivery-job");
		await prepareNativeMemoryErasure(h.userId);
		await back();
		expect(
			c.f.fetcher.mock.calls.some(
				([url, init]) =>
					init?.method === "DELETE" && !String(url).includes("/documents/"),
			),
		).toBe(true);
		expect(
			c.f.db
				.select()
				.from(c.f.s.memoryDeliveryJobs)
				.all()
				.filter(({ kind }) => kind === "source"),
		).toEqual([]);
	});
});
