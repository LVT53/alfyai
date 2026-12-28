import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

/** A message the person changes while the app still works on their Remove or Edit of it. */

let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-resend-meanwhile");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

/** Runs `then` before the action's write number `count` reaches Hindsight. */
const atWrite = (
	c: SteadyAccount,
	count: number,
	then: () => Promise<unknown>,
) => {
	const native = c.f.fetcher.getMockImplementation();
	let left = count;
	c.f.fetcher.mockImplementation(async (url, init) => {
		const isAction = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.some(({ status, kind }) => status === "running" && kind === "action");
		const isWrite = ["POST", "PATCH", "DELETE"].includes(init?.method ?? "");
		if (isAction && isWrite && !String(url).endsWith("/recall") && --left === 0)
			await then();
		return (await native?.(url, init)) ?? new Response("{}");
	});
};

/** Retry on Administration's page, until there is nothing it takes. */
const retry = async (c: SteadyAccount) => {
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	for (let press = 0; press < 3; press++) {
		await runMemoryHealthAction({
			userId: h.userId,
			action: "retry",
			by: h.userId,
		});
		await c.f.drain();
		await c.wait();
	}
};

it.each([
	[1, "once"],
	[3, "once"],
	[5, "once"],
	[1, "and then again"],
	[3, "and then again"],
] as const)(
	"a Remove takes only its own part, the message changed at write %i, %s",
	async (write, times) => {
		const c = await steadyAccount(h);
		await c.send("one", ["mug", "lamp"]);
		await c.send("two", ["vase"]);
		atWrite(c, write, () => c.write("one-2", ["mug", "lamp", "rug"], "one"));
		await c.change("remove", "mug");
		await c.f.drain();
		await c.wait();
		const said = ["lamp", "rug", "vase"];
		if (times === "and then again") {
			await c.send("one-3", ["mug", "lamp", "rug", "bell"], "one-2");
			said.unshift("bell");
		}
		await retry(c);
		expect(c.page()).toEqual(said);
		// A version set aside keeps its failed job when the next one takes its place.
		if (times === "once") expect(c.jobs()).toEqual([]);
	},
);

it("an Edit that failed for it changes nothing", async () => {
	const c = await steadyAccount(h);
	await c.send("one", ["mug", "lamp"]);
	atWrite(c, 3, () => c.write("one-2", ["mug", "lamp", "rug"], "one"));
	expect(await c.change("edit", "mug", "drum")).toMatchObject({
		status: "failed",
		retryable: false,
	});
	await retry(c);
	expect(c.page()).toEqual(["lamp", "mug", "rug"]);
});

describe("a change of an earlier message, a later one sent again unchanged and then changed", () => {
	it.each(["edit", "remove", "delete"] as const)(
		"goes through (%s)",
		async (how) => {
			const c = await steadyAccount(h);
			await c.send("first", ["mug", "vase"]);
			await c.send("second", ["lamp"]);
			await c.send("again", ["lamp"], "second");
			await c.send("changed", ["lamp", "drum"], "again");
			expect(c.page()).toEqual(["drum", "lamp", "mug", "vase"]);
			if (how === "delete") {
				const { revokeDeletedMemoryMessages } = await import("./chat-delivery");
				const { deleteMessages } = await import("../messages");
				await revokeDeletedMemoryMessages(["first"]);
				await deleteMessages(["first", "first-reply"]);
				await c.f.drain();
			} else
				expect(await c.change(how, "mug")).toMatchObject({ status: "applied" });
			expect(c.jobs()).toEqual([]);
			expect(c.page()).toEqual(
				{
					edit: ["bell", "drum", "lamp", "vase"],
					remove: ["drum", "lamp", "vase"],
					delete: ["drum", "lamp"],
				}[how],
			);
		},
	);
});
