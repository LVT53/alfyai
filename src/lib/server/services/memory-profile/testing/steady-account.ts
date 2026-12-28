import { and, inArray, isNotNull } from "drizzle-orm";
import { expect, vi } from "vitest";
import type { EngineHarness } from "../../jobs/testing/harness";
import { randomAccount } from "./random-account";

const VALUES = ["mug", "lamp", "vase", "drum", "rug", "bell"];

/**
 * The random histories' account with nothing left to chance: Hindsight shows one
 * entry for each thing said, and the judge is right.
 */
export async function steadyAccount(h: EngineHarness) {
	const c = await randomAccount(h, {
		chance: () => false,
		pick: ([first]) => first,
	});
	c.settle(true);
	const { f } = c;
	for (const value of VALUES) c.things.set(value, null);
	// Hindsight runs an operation once, however often it is asked for, and knows
	// none it was never sent.
	const asked = new Set<string>();
	const hindsight = f.fetcher.getMockImplementation();
	f.fetcher.mockImplementation(async (url, init) => {
		if (init?.method === "POST" && String(url).endsWith("/memories")) {
			const { operation_id } = JSON.parse(String(init.body));
			if (asked.has(operation_id))
				return new Response(JSON.stringify({ operation_id }));
			asked.add(operation_id);
		}
		const operation = String(url).split("/operations/")[1];
		if (operation && operation !== "consolidation" && !asked.has(operation))
			return new Response("{}", { status: 404 });
		// What it made of a fact's old words goes with them, and is made anew.
		if (init?.method === "PATCH" && JSON.parse(String(init.body)).text) {
			const id = String(url).split("/").at(-1) ?? "";
			f.hindsight.observations = f.hindsight.observations.filter(
				({ facts }) => !facts.includes(id),
			);
		}
		return hindsight?.(url, init) ?? new Response("{}");
	});
	f.db
		.update(f.s.memoryControlIntervals)
		.set({ startedAt: new Date(Date.now() - 86_400_000) })
		.run();
	let minutes = 600;
	/**
	 * The person sends a message, of the things they own or of whole sentences;
	 * the ones before it are its context.
	 */
	const write = async (
		id: string,
		said: string[],
		replaces = "",
		chat?: string,
	) => {
		await c.write(
			id,
			said
				.map((value) => (/^\p{Lu}.* /u.test(value) ? value : `Owns a ${value}`))
				.join(". "),
			replaces,
			chat,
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
		// A changed one as well: the messages after it know it too.
		f.db
			.update(f.s.memorySourceRevisions)
			.set({ explicitEditAt: at })
			.where(
				and(
					inArray(f.s.memorySourceRevisions.messageId, [id]),
					isNotNull(f.s.memorySourceRevisions.explicitEditAt),
				),
			)
			.run();
	};
	const send = async (
		id: string,
		said: string[],
		replaces = "",
		chat?: string,
	) => {
		await write(id, said, replaces, chat);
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
	/** The worker's tick, six hours on, and what it set going. */
	const tick = async () => {
		const { coordinateBankRepairs } = await import("../bank-repair-steps");
		const { retryDeletions } = await import("../deletion-retry");
		const { memoryDeliveryJob, enqueueMemoryMutation } = await import(
			"../delivery-job"
		);
		const queue = { kind: memoryDeliveryJob, enqueue: enqueueMemoryMutation };
		vi.setSystemTime(Date.now() + 6 * 3_600_000);
		await retryDeletions(queue);
		await coordinateBankRepairs(queue);
		await f.drain();
	};
	/** What goes on by itself for a day. */
	const wait = async () => {
		for (let n = 0; n < 4; n++) await tick();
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
	/**
	 * Everything ended but these refused jobs, only what is owned is left, and
	 * new chats are learned.
	 */
	const ended = async (shown: string[], refused: string[] = []) => {
		expect(jobs()).toEqual(refused);
		expect(page()).toEqual([...shown].sort());
		expect(leftovers()).toEqual([]);
		await send("one-more", ["rug"]);
		expect(jobs()).toEqual(refused);
		expect(page()).toEqual([...shown, "rug"].sort());
	};
	return {
		...c,
		refuseResult,
		whileLearning,
		write,
		send,
		page,
		rowOf,
		change,
		jobs,
		tick,
		wait,
		ended,
	};
}
export type SteadyAccount = Awaited<ReturnType<typeof steadyAccount>>;

export const deleteMessage = async (id: string) => {
	const { deleteMessages } = await import("../../messages");
	await deleteMessages([id, `${id}-reply`]);
};
