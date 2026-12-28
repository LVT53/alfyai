import { inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * A Remove or an Edit always ends, whatever became of the messages it has to
 * learn again.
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

const account = () => steadyAccount(h);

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

	it("of an entry resting on messages before and after a changed one", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["vase"]);
		await c.send("changed", ["drum"], "second");
		await c.send("third", ["lamp"]);
		c.join(["mug"], ["lamp"]);
		c.f.publish();
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["drum", ...now]);
	});

	it("of an entry resting on messages before and after one sent again", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["drum"]);
		await c.send("again", ["drum"], "second");
		await c.send("third", ["lamp"]);
		c.join(["mug"], ["lamp"]);
		c.f.publish();
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["drum", ...now]);
	});

	it("of an entry resting on what a changed message brought, too", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "vase"]);
		await c.send("changed", ["lamp", "drum"], "second");
		c.join(["mug"], ["drum"]);
		c.f.publish();
		expect((await c.change(kind, "mug")).status).toBe("applied");
		await c.ended(["lamp", ...now]);
	});

	it("of an entry resting on a message sent again as it was, too", async () => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["lamp", "drum"]);
		await c.send("again", ["lamp", "drum"], "second");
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

	it.each<[string, (c: SteadyAccount) => Promise<unknown>, string[]]>([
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

it.each([
	["leaves", "Owns a lamp", ["lamp"]],
	["replaces with something else", "Owns a bell", ["bell"]],
])(
	"an Edit of what two messages said together, both learned again, that %s",
	async (_what, text, left) => {
		const c = await account();
		await c.send("first", ["mug"]);
		await c.send("second", ["vase"]);
		await c.send("third", ["lamp"]);
		c.join(["vase"], ["lamp"]);
		await c.send("other", ["drum"]);
		const row = c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find((entry) => entry.text.includes("vase"));
		expect(row?.text).toContain("lamp");
		expect(
			await c.f.act({ kind: "edit", rowId: row?.nativeId ?? "", text }),
		).toMatchObject({ status: "applied" });
		expect(await c.change("remove", "mug")).toMatchObject({
			status: "applied",
		});
		await c.ended([...left, "drum"]);
	},
);
