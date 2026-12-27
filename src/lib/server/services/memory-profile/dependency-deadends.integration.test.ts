import { inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { randomAccount } from "./testing/random-account";

/**
 * A Remove or an Edit always ends, whatever became of the messages it has to
 * learn again. The account is the random histories' own, with nothing left to
 * chance: Hindsight shows one entry for each thing said and the judge is right.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-deadends");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const VALUES = ["mug", "lamp", "vase", "drum", "rug", "bell"];

async function account() {
	const c = await randomAccount(h, {
		chance: () => false,
		pick: ([first]) => first,
	});
	c.settle(true);
	const { f } = c;
	for (const value of VALUES) c.things.set(value, null);
	f.db
		.update(f.s.memoryControlIntervals)
		.set({ startedAt: new Date(Date.now() - 86_400_000) })
		.run();
	let minutes = 600;
	/** The person sends a message; the ones before it are its context. */
	const write = async (id: string, said: string[], replaces = "") => {
		await c.write(
			id,
			said.map((value) => `Owns a ${value}`).join(". "),
			replaces,
		);
		// The fake writes them in the future, where nothing is anything's context.
		const at = new Date(Date.now() - --minutes * 60_000);
		f.db
			.update(f.s.messages)
			.set({ createdAt: at })
			.where(inArray(f.s.messages.id, [id, `${id}-reply`]))
			.run();
		f.db
			.update(f.s.memorySourceRevisions)
			.set({ assertedAt: at })
			.where(inArray(f.s.memorySourceRevisions.messageId, [id]))
			.run();
	};
	const send = async (id: string, said: string[], replaces = "") => {
		await write(id, said, replaces);
		await f.drain();
	};
	const page = () =>
		f
			.shown()
			.flatMap(c.valuesIn)
			.filter((value) => VALUES.includes(value))
			.sort();
	const rowOf = (value: string) =>
		f.pub
			.readPublishedMemory(h.userId, f.bank.id)
			.find(({ text }) => c.valuesIn(text).includes(value))?.nativeId ??
		expect.fail(`no entry says ${value}`);
	const change = (kind: "remove" | "edit", value: string, now = "bell") =>
		f.act(
			kind === "remove"
				? { kind, rowId: rowOf(value) }
				: { kind, rowId: rowOf(value), text: `Owns a ${now}` },
		);
	const jobs = () =>
		f.db
			.select()
			.from(f.s.memoryDeliveryJobs)
			.all()
			.filter(({ status }) => status !== "succeeded")
			.map(({ kind, status, errorCode }) => `${kind} ${status} ${errorCode}`);
	/** What Hindsight holds of documents no accepted message or note owns. */
	const leftovers = () => {
		const owned = new Set(
			f.db
				.select()
				.from(f.s.memorySourceRevisions)
				.all()
				.filter(({ state }) => state === "accepted")
				.map(({ id }) => id),
		);
		return [...f.hindsight.facts.values()]
			.filter(({ document }) => !owned.has(document))
			.map(({ text }) => text);
	};
	/** What goes on by itself for a day. */
	const wait = async () => {
		const { coordinateBankRepairs } = await import("./bank-repair-steps");
		const { retryDeletions } = await import("./deletion-retry");
		const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
			"./delivery-job"
		);
		const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
		for (let n = 0; n < 4; n++) {
			vi.setSystemTime(Date.now() + 6 * 3_600_000);
			await retryDeletions(queue);
			await coordinateBankRepairs(queue);
			await f.drain();
		}
	};
	/** The judge refuses the finished result, not the change itself, while it is on. */
	const refuseResult = { on: false, asked: 0 };
	const judged = f.model.getMockImplementation();
	f.model.mockImplementation(async (prompt, payload) => {
		if (
			refuseResult.on &&
			(payload as { displayed_observations?: unknown }).displayed_observations
		) {
			refuseResult.asked++;
			return { valid: false, issues: ["refused"] };
		}
		return judged?.(prompt, payload);
	});
	/** Once, while Hindsight learns something of these words. */
	const whileLearning = (value: string, then: () => Promise<unknown>) => {
		const native = f.fetcher.getMockImplementation();
		let done = false;
		f.fetcher.mockImplementation(async (url, init) => {
			if (
				!done &&
				init?.method === "POST" &&
				String(url).endsWith("/memories") &&
				String(init.body).includes(value)
			) {
				done = true;
				await then();
			}
			return native?.(url, init) ?? new Response("{}");
		});
		return () => done;
	};
	/** Everything ended, only what is owned is left, and new chats are learned. */
	const ended = async (shown: string[]) => {
		expect(jobs()).toEqual([]);
		expect(page()).toEqual([...shown].sort());
		expect(leftovers()).toEqual([]);
		await send("one-more", ["rug"]);
		expect(jobs()).toEqual([]);
		expect(page()).toEqual([...shown, "rug"].sort());
	};
	return {
		...c,
		refuseResult,
		whileLearning,
		write,
		send,
		page,
		change,
		jobs,
		wait,
		ended,
	};
}
type Account = Awaited<ReturnType<typeof account>>;

const deleteMessage = async (id: string) => {
	const { deleteMessages } = await import("../messages");
	await deleteMessages([id, `${id}-reply`]);
};

describe.each(["remove", "edit"] as const)("%s", (kind) => {
	const now = kind === "edit" ? ["bell"] : [];

	it("beneath a message that was changed since", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		await c.send("changed", ["lamp", "drum"], "second");
		expect(c.page()).toEqual(["drum", "lamp", "mug"]);
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["lamp", "drum", ...now]);
	});

	it("beneath a message sent again as it was", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp"]);
		await c.send("again", ["lamp"], "second");
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["lamp", ...now]);
	});

	it("beneath a changed message of which something was removed", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		await c.send("changed", ["lamp", "drum"], "second");
		expect((await c.change("remove", "lamp")).status).toBe("applied");
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["drum", ...now]);
	});

	it("of an entry resting on what a changed message kept, too", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		await c.send("changed", ["lamp", "drum"], "second");
		c.join(["mug"], ["lamp"]);
		c.f.publish();
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["drum", ...now]);
	});

	it("beneath a message whose context was learned again before", async () => {
		const c = await account();
		await c.send("first", ["mug", "vase"]);
		await c.send("second", ["lamp"]);
		await c.send("third", ["drum"]);
		c.join(["mug"], ["drum"]);
		c.f.publish();
		expect((await c.change("remove", "mug")).status).toBe("applied");
		expect(c.page()).toEqual(["lamp", "vase"]);
		expect((await c.change(kind, "vase")).status).toBe("applied");
		await c.ended(["lamp", ...now]);
	});

	it.each<[string, (c: Account) => Promise<unknown>, string[]]>([
		[
			"changed",
			(c) => c.write("changed", ["lamp", "drum"], "second"),
			["lamp", "drum"],
		],
		[
			"sent again as it was",
			(c) => c.write("again", ["lamp", "vase"], "second"),
			["lamp", "vase"],
		],
		["deleted", () => deleteMessage("second"), []],
	])("while a message it learns again is %s", async (_what, then, left) => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		const happened = c.whileLearning("lamp", () => then(c));
		await c.change(kind, "mug");
		expect(happened()).toBe(true);
		await c.wait();
		// An Edit the person's own change came between may be undone, never half.
		const mug = c.page().includes("mug");
		if (kind === "remove") expect(mug).toBe(false);
		await c.ended([...left, ...(mug ? ["mug"] : now)]);
	});
});

it("a Remove refused while it learned a later message again", async () => {
	const c = await account();
	await c.send("first", ["mug"]);
	await c.send("second", ["lamp"]);
	c.refuseResult.on = true;
	await c.change("remove", "mug");
	expect(c.refuseResult.asked).toBeGreaterThan(0);
	expect(c.page()).toEqual([]);
	c.refuseResult.on = false;
	await c.wait();
	await c.ended(["lamp"]);
});

it("takes out what it learned again, whatever the row says of having sent it", async () => {
	const c = await account();
	await c.send("first", ["mug"]);
	await c.send("second", ["lamp"]);
	c.refuseResult.on = true;
	await c.change("remove", "mug");
	c.f.db
		.update(c.f.s.memorySourceRevisions)
		.set({ nativeSubmitted: false, nativeAcknowledged: false })
		.where(
			inArray(c.f.s.memorySourceRevisions.state, ["staged", "repair_held"]),
		)
		.run();
	await deleteMessage("second");
	c.refuseResult.on = false;
	await c.wait();
	await c.ended([]);
});

it("two Removes that learn the same message again", async () => {
	const c = await account();
	await c.send("first", ["mug"]);
	await c.send("second", ["vase"]);
	await c.send("third", ["lamp"]);
	c.refuseResult.on = true;
	await c.change("remove", "vase");
	expect(c.page()).toEqual(["mug"]);
	c.refuseResult.on = false;
	await c.change("remove", "mug");
	await c.wait();
	await c.ended(["lamp"]);
});

it("a deleted message whose cleanup was refused", async () => {
	const c = await account();
	await c.send("first", ["mug"]);
	await c.send("second", ["lamp"]);
	c.refuseResult.on = true;
	await deleteMessage("first");
	await c.f.drain();
	expect(c.refuseResult.asked).toBeGreaterThan(0);
	c.refuseResult.on = false;
	await c.wait();
	await c.ended(["lamp"]);
});
