import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * A Remove or an Edit that cannot finish is brought to an end, wherever it
 * stopped and whatever stopped it (`action-way-out.ts`).
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-way-out");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

type Kind = "remove" | "edit";

const intentOf = (c: SteadyAccount, kind: Kind) => {
	const action = c.f.db
		.select()
		.from(c.f.s.memoryActions)
		.all()
		.find((row) => row.kind === kind && row.text !== "The kayak is purple");
	return {
		action,
		intent: JSON.parse(action?.intentJson ?? "{}") as {
			outcome?: string;
			wayOut?: unknown;
			rollbackPending?: boolean;
		},
	};
};

/**
 * Every try of the action, as it was meant, stops at this call to Hindsight or
 * to the judge, counted from its beginning. Says whether it was ended another
 * way after that.
 */
async function stopAtStep(
	c: SteadyAccount,
	kind: Kind,
	step: number,
	code: string,
) {
	const { NativeMemoryError } = await import("./contracts");
	let attempt = "";
	let calls = 0;
	let began = false;
	const count = () => {
		const running = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find((job) => job.status === "running");
		if (running?.kind !== "action") return;
		if (intentOf(c, kind).intent.wayOut) began = true;
		if (began) return;
		const now = `${running.id}:${running.attemptCount}`;
		if (now !== attempt) calls = 0;
		attempt = now;
		if (++calls < step) return;
		throw new NativeMemoryError(code, false);
	};
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		count();
		return native?.(url, init) ?? new Response("{}");
	});
	const judge = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (prompt, payload) => {
		count();
		return judge?.(prompt, payload);
	});
	return () => began;
}

/** "mug" and "drum" in one entry, "vase" said with it, "lamp" said after it. */
async function history() {
	const c = await steadyAccount(h);
	await c.send("first", ["mug", "vase"]);
	await c.send("second", ["lamp"]);
	await c.send("third", ["drum"]);
	return c;
}

const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()].flatMap(({ text }) => c.valuesIn(text));

describe.each<Kind>(["remove", "edit"])("%s stopped at every try", (kind) => {
	it.each(Array.from({ length: 70 }, (_, n) => n + 1))(
		"by its own check, at step %i",
		async (step) => {
			const c = await history();
			await stopAtStep(c, kind, step, "memory_edit_readback_mismatch");
			await c.change(kind, "mug");
			await c.wait();
			const { action, intent } = intentOf(c, kind);
			expect(action?.cleanupPending).toBe(false);
			expect(intent.wayOut).toBeUndefined();
			expect(intent.rollbackPending ?? false).toBe(false);
			if (kind === "remove") expect(inHindsight(c)).not.toContain("mug");
			// The refused Edit's own job says so; nothing else is left failed.
			const refused = kind === "edit" && intent.outcome !== "accepted";
			const failed = refused ? c.jobs().splice(0, 1) : [];
			expect(failed).toHaveLength(refused ? 1 : 0);
			await c.ended(
				["vase", "lamp", "drum"].concat(
					kind === "remove" ? [] : refused ? ["mug"] : ["bell"],
				),
				failed,
			);
		},
	);
});

/** Late in what it does: half of it is written. */
const HALFWAY = 30;
const OWN = "memory_edit_readback_mismatch";

const messageRows = (c: SteadyAccount) =>
	c.f.db
		.select()
		.from(c.f.s.memorySourceRevisions)
		.all()
		.filter(({ messageId }) => messageId && messageId !== "garden-message");

/** Runs `then` before each call to Hindsight the way out makes, numbered from 1. */
function duringWayOut(
	c: SteadyAccount,
	kind: Kind,
	then: (call: number, path: string, method: string) => unknown,
) {
	const native = c.f.fetcher.getMockImplementation();
	let call = 0;
	c.f.fetcher.mockImplementation(async (url, init) => {
		if (intentOf(c, kind).intent.wayOut)
			await then(++call, String(url), init?.method ?? "GET");
		return native?.(url, init) ?? new Response("{}");
	});
	return () => call;
}

/** From now on Hindsight says it otherwise, and puts all it learned in one entry. */
const learnsOtherwise = (c: SteadyAccount) => {
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const before = new Set(c.f.hindsight.facts.keys());
		const response = (await native?.(url, init)) ?? new Response("{}");
		if (init?.method !== "POST" || !String(url).endsWith("/memories"))
			return response;
		for (const [id, fact] of c.f.hindsight.facts)
			if (!before.has(id))
				fact.text = fact.text.replace(
					/Owns a (\w+)/g,
					"There is a $1 among their things",
				);
		const held = [...c.f.hindsight.facts].filter(([, { text }]) =>
			/Owns|among/.test(text),
		);
		c.f.hindsight.observations = [
			...c.f.hindsight.observations.filter(
				({ facts }) => !facts.some((id) => held.some(([own]) => own === id)),
			),
			{
				id: `all-${held.length}-${before.size}`,
				facts: held.map(([id]) => id),
				text: held.map(([, { text }]) => text).join(" and "),
			},
		];
		return response;
	});
};

describe("what was taken away stays away once its message is learned again", () => {
	const recalled = async () => {
		const { recallMemory } = await import("../memory-context/native");
		return JSON.stringify(
			await recallMemory(h.userId, {
				conversationId: "garden-chat",
				query: "mug vase lamp drum bell",
				tokenBudget: 2_000,
				core: true,
			}),
		);
	};

	it("by a Remove", async () => {
		const c = await history();
		const began = await stopAtStep(c, "remove", HALFWAY, OWN);
		learnsOtherwise(c);
		await c.change("remove", "mug");
		await c.wait();
		expect(began()).toBe(true);
		expect(intentOf(c, "remove").intent.outcome).toBe("accepted");
		expect(inHindsight(c)).not.toContain("mug");
		expect([...new Set(c.page())]).toEqual(["drum", "lamp", "vase"]);
		const recall = await recalled();
		expect(recall).toContain("vase");
		expect(recall).not.toContain("mug");
	});

	it.each<Kind>(["remove", "edit"])(
		"by an earlier Edit, when a later %s ends so",
		async (kind) => {
			const c = await history();
			expect((await c.change("edit", "mug", "bell")).status).toBe("applied");
			const { action: earlier } = intentOf(c, "edit");
			const { NativeMemoryError } = await import("./contracts");
			const native = c.f.fetcher.getMockImplementation();
			let calls = 0;
			let run = "";
			const later = () =>
				c.f.db
					.select()
					.from(c.f.s.memoryActions)
					.all()
					.find(
						({ id, text }) =>
							id !== earlier?.id && text !== "The kayak is purple",
					);
			c.f.fetcher.mockImplementation(async (url, init) => {
				const job = c.f.db
					.select()
					.from(c.f.s.memoryDeliveryJobs)
					.all()
					.find(({ status }) => status === "running");
				const now = `${job?.id}${job?.attemptCount}`;
				if (now !== run) calls = 0;
				run = now;
				if (
					job?.kind === "action" &&
					!later()?.intentJson?.includes("wayOut") &&
					++calls > 24
				)
					throw new NativeMemoryError(OWN, false);
				return native?.(url, init) ?? new Response("{}");
			});
			learnsOtherwise(c);
			await c.change(kind, "vase", "rug");
			await c.wait();
			expect(later()?.cleanupPending).toBe(false);
			expect(later()?.intentJson).toContain(
				kind === "remove" ? '"accepted"' : '"rejected"',
			);
			expect(inHindsight(c)).not.toContain("mug");
			const shown = [...new Set(c.page())];
			expect(shown).toEqual(
				["bell", "drum", "lamp", ...(kind === "edit" ? ["vase"] : [])].sort(),
			);
			const recall = await recalled();
			expect(recall).toContain("bell");
			expect(recall).not.toContain("mug");
		},
	);

	it("also from what is learned beside it", async () => {
		const c = await steadyAccount(h);
		await c.write("first", ["mug", "vase"]);
		c.f.db
			.update(c.f.s.messages)
			.set({ content: "A mug, how nice." })
			.where(eq(c.f.s.messages.id, "first-reply"))
			.run();
		await c.f.drain();
		await c.send("second", ["lamp"]);
		const began = await stopAtStep(c, "remove", HALFWAY, OWN);
		const sent: string[] = [];
		duringRetains(c, (body) => sent.push(body));
		await c.change("remove", "mug");
		sent.length = 0;
		await c.wait();
		expect(began()).toBe(true);
		const second = sent.filter((body) => body.includes("Owns a lamp"));
		expect(second.length).toBeGreaterThan(0);
		for (const body of second) expect(body).not.toContain("mug");
		await c.ended(["vase", "lamp"]);
	});
});

function duringRetains(c: SteadyAccount, seen: (body: string) => unknown) {
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		if (init?.method === "POST" && String(url).endsWith("/memories"))
			await seen(String(init.body));
		return native?.(url, init) ?? new Response("{}");
	});
}

it("counts as done only once Hindsight holds nothing of it", async () => {
	const c = await history();
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	const native = c.f.fetcher.getMockImplementation();
	let refuses = true;
	const asked = new Set<string>();
	c.f.fetcher.mockImplementation(async (url, init) => {
		if (init?.method === "DELETE" && intentOf(c, "remove").intent.wayOut) {
			asked.add(String(url).split("/documents/")[1]);
			// It says yes and keeps the document.
			if (refuses) return new Response("{}");
		}
		return native?.(url, init) ?? new Response("{}");
	});
	await c.change("remove", "mug");
	c.f.db
		.update(c.f.s.memorySourceRevisions)
		.set({ nativeSubmitted: false, nativeAcknowledged: false })
		.run();
	await c.wait();
	const { action, intent } = intentOf(c, "remove");
	expect(action?.cleanupPending).toBe(true);
	expect(intent.outcome).toBeUndefined();
	expect(c.jobs()).toEqual(["action failed memory_cleanup_incomplete"]);
	expect(c.page()).not.toContain("mug");
	for (const { id, state } of messageRows(c))
		if (state !== "pending") expect(asked).toContain(id);
	refuses = false;
	await c.wait();
	expect(began()).toBe(true);
	await c.ended(["vase", "lamp", "drum"]);
});

it("does not begin to delete while Hindsight is away", async () => {
	const c = await history();
	const { NativeMemoryError } = await import("./contracts");
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	let away = true;
	const deletes: string[] = [];
	duringWayOut(c, "remove", (_call, path, method) => {
		if (method === "DELETE") deletes.push(path);
		if (away) throw new NativeMemoryError("native_unavailable", true);
	});
	await c.change("remove", "mug");
	await c.wait();
	expect(deletes).toEqual([]);
	away = false;
	await c.wait();
	expect(began()).toBe(true);
	await c.ended(["vase", "lamp", "drum"]);
});

describe("with Memory switched off", () => {
	it.each<Kind>(["remove", "edit"])(
		"before %s is ended: the rest is learned once it is on again",
		async (kind) => {
			const c = await history();
			const { setMemoryEnabled } = await import("./migration-policy");
			const began = await stopAtStep(c, kind, HALFWAY, OWN);
			await c.change(kind, "mug");
			await setMemoryEnabled(h.userId, false);
			const learned: string[] = [];
			duringRetains(c, (body) => learned.push(body));
			await c.wait();
			expect(learned).toEqual([]);
			if (kind === "remove") expect(inHindsight(c)).not.toContain("mug");
			await setMemoryEnabled(h.userId, true);
			await c.wait();
			expect(began()).toBe(true);
			await c.ended(
				["vase", "lamp", "drum", ...(kind === "edit" ? ["mug"] : [])],
				c.jobs(),
			);
			expect(c.jobs().length).toBe(kind === "edit" ? 1 : 0);
		},
	);

	it("while the deletion that goes on without Memory cannot end either", async () => {
		const c = await history();
		const { setMemoryEnabled } = await import("./migration-policy");
		const began = await stopAtStep(c, "remove", 2, OWN);
		await c.change("remove", "mug");
		expect(inHindsight(c)).toContain("mug");
		await setMemoryEnabled(h.userId, false);
		await c.wait();
		expect(began()).toBe(true);
		expect(inHindsight(c)).not.toContain("mug");
		await setMemoryEnabled(h.userId, true);
		await c.wait();
		await c.ended(["vase", "lamp", "drum"]);
	});
});

describe("a worker lost while it ends a Remove", () => {
	it.each(Array.from({ length: 24 }, (_, n) => n + 1))(
		"at its call %i",
		async (at) => {
			const c = await history();
			const began = await stopAtStep(c, "remove", HALFWAY, OWN);
			const { NativeMemoryError } = await import("./contracts");
			duringWayOut(c, "remove", (call) => {
				if (call === at) throw new NativeMemoryError(OWN, false);
			});
			await c.change("remove", "mug");
			await c.wait();
			expect(began()).toBe(true);
			await c.ended(["vase", "lamp", "drum"]);
			expectRecordedOnce(c);
		},
	);

	it.each([1, 2, 3])("while it records message %i of three", async (at) => {
		const c = await history();
		const revisions = await import("./revisions");
		const began = await stopAtStep(c, "remove", HALFWAY, OWN);
		const record = revisions.recordMemorySource;
		let calls = 0;
		const spy = vi
			.spyOn(revisions, "recordMemorySource")
			.mockImplementation((input) => {
				if (intentOf(c, "remove").intent.wayOut === undefined && ++calls === at)
					throw Error("the database is gone");
				return record(input);
			});
		await c.change("remove", "mug");
		await c.wait();
		expect(began()).toBe(true);
		expect(calls).toBeGreaterThan(at);
		spy.mockRestore();
		await c.ended(["vase", "lamp", "drum"]);
		expectRecordedOnce(c);
	});
});

/** Each message has one revision that counts, with one delivery. */
function expectRecordedOnce(c: SteadyAccount) {
	const living = messageRows(c).filter(({ state }) => state !== "revoked");
	expect(living.map(({ messageId }) => messageId).sort()).toEqual([
		"first",
		"one-more",
		"second",
		"third",
	]);
	const deliveries = c.f.db
		.select()
		.from(c.f.s.memoryDeliveryJobs)
		.all()
		.filter(({ kind }) => kind === "source");
	for (const { id } of living)
		expect(deliveries.filter(({ sourceId }) => sourceId === id)).toHaveLength(
			1,
		);
}

it("keeps what an untouched chat says of an entry it had joined", async () => {
	const c = await history();
	c.join(["garden"], ["mug"]);
	c.f.publish();
	expect(c.f.shown()).toContain("Has a garden; Owns a mug");
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	const row = c.f.pub
		.readPublishedMemory(h.userId, c.f.bank.id)
		.find(({ text }) => text === "Owns a vase");
	await c.f.act({ kind: "remove", rowId: row?.nativeId ?? "" });
	await c.wait();
	expect(began()).toBe(true);
	expect(c.f.shown().join()).toContain("Has a garden");
	await c.ended(["mug", "lamp", "drum"]);
});

describe("a message that is not to be learned again", () => {
	const cases: Array<
		[string, (c: SteadyAccount) => Promise<unknown> | unknown, string[]]
	> = [
		["deleted", () => deleteMessage("second"), ["vase", "drum"]],
		[
			"changed",
			(c) => c.write("changed", ["rug"], "second"),
			["vase", "drum", "rug"],
		],
		[
			"in a chat that moved to a project",
			async (c) => {
				c.f.db
					.insert(c.f.s.projects)
					.values({ id: "boats", userId: h.userId, name: "Boats" })
					.run();
				const { moveConversationToProject } = await import("../conversations");
				await moveConversationToProject(h.userId, "boat-chat", "boats");
			},
			[],
		],
		[
			"in a chat made incognito",
			(c) =>
				c.f.db
					.update(c.f.s.conversations)
					.set({ memoryIncognito: true })
					.where(eq(c.f.s.conversations.id, "boat-chat"))
					.run(),
			[],
		],
	];
	it.each(cases)("%s before it", async (_what, then, left) => {
		const c = await history();
		const began = await stopAtStep(c, "remove", HALFWAY, OWN);
		await c.change("remove", "mug");
		await then(c);
		await c.wait();
		expect(began()).toBe(true);
		expect(c.jobs()).toEqual([]);
		expect(c.page()).toEqual([...left].sort());
		expect(inHindsight(c)).not.toContain("mug");
	});
	it.each(cases)("%s while it runs", async (_what, then, left) => {
		const c = await history();
		const began = await stopAtStep(c, "remove", HALFWAY, OWN);
		duringWayOut(c, "remove", (call) => call === 6 && then(c));
		await c.change("remove", "mug");
		await c.wait();
		expect(began()).toBe(true);
		expect(c.jobs()).toEqual([]);
		expect(c.page()).toEqual([...left].sort());
		expect(inHindsight(c)).not.toContain("mug");
	});
});

it("learns a message again as of when it was said, beneath a newer Edit", async () => {
	const c = await history();
	c.things.set("kayak", null);
	await c.f.act({
		kind: "edit",
		rowId:
			c.f.pub
				.readPublishedMemory(h.userId, c.f.bank.id)
				.find(({ text }) => text === "Owns a drum")?.nativeId ?? "",
		text: "Owns a bell",
	});
	const dates = () =>
		new Map(
			messageRows(c)
				.filter(({ state }) => state !== "revoked")
				.map((row) => [
					row.messageId,
					[row.assertedAt.getTime(), row.explicitEditAt?.getTime() ?? null],
				]),
		);
	const before = dates();
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	await c.change("remove", "mug");
	await c.wait();
	expect(began()).toBe(true);
	expect(dates()).toEqual(before);
	await c.ended(["vase", "lamp", "bell"]);
});

it("says a refused Edit was refused, as any other", async () => {
	const c = await history();
	const began = await stopAtStep(c, "edit", HALFWAY, OWN);
	const { id } = await c.change("edit", "mug");
	await c.wait();
	expect(began()).toBe(true);
	const { getMemoryOperation } = await import("./curation-actions");
	expect(getMemoryOperation(h.userId, { id })).toMatchObject({
		status: "failed",
		retryable: false,
		errorCode: OWN,
		cleanupPending: false,
	});
});

it("leaves out a chat the person's history choice leaves out", async () => {
	const c = await history();
	const [second] = messageRows(c).filter(
		({ messageId }) => messageId === "second",
	);
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	await c.change("remove", "mug");
	// Learned from the time before Memory, in which it was off, as it turns out.
	c.f.db
		.update(c.f.s.memorySourceRevisions)
		.set({
			context: JSON.stringify({
				...JSON.parse(second.context),
				migration: true,
				migrationMessageAt: second.assertedAt.toISOString(),
			}),
		})
		.where(eq(c.f.s.memorySourceRevisions.lineageId, second.lineageId))
		.run();
	c.f.db
		.insert(c.f.s.memoryControlIntervals)
		.values({
			id: "off-then",
			userId: h.userId,
			epoch: 0,
			enabled: false,
			startedAt: new Date(second.assertedAt.getTime() - 1_000),
			endedAt: new Date(second.assertedAt.getTime() + 1_000),
		})
		.run();
	await c.wait();
	expect(began()).toBe(true);
	await c.ended(["vase", "drum"]);
});

it("hands a message that cannot be learned again to the ordinary repair", async () => {
	const c = await history();
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	const { NativeMemoryError } = await import("./contracts");
	let refuses = true;
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		const running = c.f.db
			.select({ text: c.f.s.memorySourceRevisions.text })
			.from(c.f.s.memoryDeliveryJobs)
			.innerJoin(
				c.f.s.memorySourceRevisions,
				eq(c.f.s.memorySourceRevisions.id, c.f.s.memoryDeliveryJobs.sourceId),
			)
			.where(eq(c.f.s.memoryDeliveryJobs.status, "running"))
			.get();
		if (
			refuses &&
			running?.text === "Owns a lamp" &&
			String(url).endsWith("/consolidate")
		)
			throw new NativeMemoryError(OWN, false);
		return native?.(url, init) ?? new Response("{}");
	});

	await c.change("remove", "mug");
	await c.wait();
	// A day for the Remove, the next for the message.
	await c.wait();
	expect(began()).toBe(true);
	expect(intentOf(c, "remove").intent.outcome).toBe("accepted");
	// The second is the net's try (`forgotten-messages.ts`), of a new revision.
	const failures = [`source failed ${OWN}`, `source failed ${OWN}`];
	expect(c.jobs()).toEqual(failures);
	expect(c.page()).toEqual(["drum", "vase"]);
	// Self-repair's second try of that one is still to come; then it is set aside.
	await c.tick();
	await c.tick();
	const { readMemoryAccountHealth } = await import("./admin-health");
	expect(readMemoryAccountHealth(h.userId)?.problems).toMatchObject([
		{ kind: "chat", status: "set_aside", retryable: true },
	]);
	refuses = false;
	const { runMemoryHealthAction } = await import("./admin-health-actions");
	await runMemoryHealthAction({
		userId: h.userId,
		action: "retry",
		by: h.userId,
	});
	await c.f.drain();
	const { memoryDeliveryJobs: jobs, memorySourceRevisions: sources } = c.f.s;
	const revisions = c.f.db
		.select({ state: sources.state, status: jobs.status })
		.from(sources)
		.leftJoin(jobs, eq(jobs.sourceId, sources.id))
		.where(eq(sources.text, "Owns a lamp"))
		.all();
	// What is left of the failures belongs to revisions that were replaced.
	expect(
		c.f.db
			.select({ state: sources.state })
			.from(jobs)
			.innerJoin(sources, eq(sources.id, jobs.sourceId))
			.where(and(eq(jobs.kind, "source"), eq(jobs.status, "failed")))
			.all(),
	).toEqual([{ state: "revoked" }]);
	expect(revisions.filter(({ state }) => state !== "revoked")).toEqual([
		{ state: "accepted", status: "succeeded" },
	]);
	await c.ended(["vase", "lamp", "drum"], [`source failed ${OWN}`]);
	// It lives through several days.
}, 20_000);

describe("stopped by a Hindsight that is away", () => {
	it.each<Kind>(["remove", "edit"])(
		"%s goes on as it was meant while nothing says that it is back",
		async (kind) => {
			const c = await history();
			const began = await stopAtStep(c, kind, HALFWAY, "native_unavailable");
			await c.change(kind, "mug");
			await c.wait();
			await c.wait();
			expect(began()).toBe(false);
			expect(c.jobs()).toEqual(["action failed native_unavailable"]);
		},
	);
	it("a Remove is ended once others were learned after each of its tries", async () => {
		const c = await history();
		const began = await stopAtStep(c, "remove", HALFWAY, "native_unavailable");
		await c.change("remove", "mug");
		for (const id of ["a", "b", "c", "d"]) {
			vi.setSystemTime(Date.now() + 60_000);
			await c.send(id, ["rug"]);
			await c.wait();
		}
		expect(began()).toBe(true);
		expect(new Set(c.page())).toEqual(new Set(["vase", "lamp", "drum", "rug"]));
		expect(c.jobs()).toEqual([]);
	});
});

it("learns what it recorded also when Memory is switched off before that", async () => {
	const c = await history();
	const began = await stopAtStep(c, "remove", HALFWAY, OWN);
	const { setMemoryEnabled } = await import("./migration-policy");
	let done = false;
	duringRetains(c, async () => {
		if (!began() || done) return;
		done = true;
		await setMemoryEnabled(h.userId, false);
	});
	await c.change("remove", "mug");
	await c.wait();
	expect(done).toBe(true);
	await setMemoryEnabled(h.userId, true);
	await c.wait();
	await c.ended(["vase", "lamp", "drum"], c.jobs());
	expect(new Set(c.jobs())).toEqual(new Set(["source cancelled null"]));
	expectRecordedOnce(c);
});

it("learns what it recorded also when Memory is switched off before it is queued", async () => {
	const c = await history();
	await stopAtStep(c, "remove", HALFWAY, OWN);
	const { setMemoryEnabled } = await import("./migration-policy");
	await c.change("remove", "mug");
	for (let n = 0; n < 4 && !intentOf(c, "remove").intent.outcome; n++)
		await c.tick();
	expect(intentOf(c, "remove").intent.outcome).toBe("accepted");
	expect(c.page()).toEqual([]);
	await setMemoryEnabled(h.userId, false);
	await c.wait();
	await setMemoryEnabled(h.userId, true);
	await c.wait();
	await c.ended(["vase", "lamp", "drum"]);
	expectRecordedOnce(c);
});

it("records nothing of an account that began anew since", async () => {
	const c = await history();
	await stopAtStep(c, "remove", HALFWAY, OWN);
	await c.change("remove", "mug");
	for (let n = 0; n < 4 && !intentOf(c, "remove").intent.outcome; n++)
		await c.tick();
	const recorded = messageRows(c).length;
	const { setMemoryEnabled } = await import("./migration-policy");
	await setMemoryEnabled(h.userId, false);
	await setMemoryEnabled(h.userId, true);
	c.f.db.update(c.f.s.memoryAccounts).set({ epoch: 1 }).run();
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	await c.tick();
	expect(messageRows(c)).toHaveLength(recorded);
	expect(error).not.toHaveBeenCalled();
});

/**
 * Every try of any action, as it was meant, stops at call `at.step` while that
 * is set, and `during` is told of each call once the action ends another way.
 */
async function stopEach(
	c: SteadyAccount,
	at: { step: number; code: string },
	during: (call: number) => unknown = () => {},
) {
	const { NativeMemoryError } = await import("./contracts");
	let attempt = "";
	let calls = 0;
	let after = 0;
	const count = async () => {
		const running = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find((job) => job.status === "running");
		if (running?.kind !== "action") return;
		const action = c.f.db
			.select()
			.from(c.f.s.memoryActions)
			.where(eq(c.f.s.memoryActions.id, running.actionId ?? ""))
			.get();
		if (JSON.parse(action?.intentJson ?? "{}").wayOut) {
			await during(++after);
			return;
		}
		const now = `${running.id}:${running.attemptCount}`;
		if (now !== attempt) calls = 0;
		attempt = now;
		if (at.step && ++calls >= at.step)
			throw new NativeMemoryError(at.code, at.code.startsWith("native_"));
	};
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		await count();
		return native?.(url, init) ?? new Response("{}");
	});
	const judge = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (prompt, payload) => {
		await count();
		return judge?.(prompt, payload);
	});
	return () => after;
}

describe.each<[string, string[]]>([
	["which said nothing else", []],
	["which said more", ["bell"]],
])(
	"what a Remove took of a message another one rebuilt first, %s",
	(_what, more) => {
		it.each(Array.from({ length: 40 }, (_, n) => n + 1))(
			"stopped at step %i",
			async (step) => {
				const c = await steadyAccount(h);
				await c.send("first", ["mug", "vase"]);
				await c.send("second", ["lamp", ...more]);
				await c.send("third", ["drum"]);
				const at = { step, code: "native_consolidation_incomplete" };
				const outs = await stopEach(c, at);
				await c.change("remove", "lamp");
				at.step = 0;
				expect((await c.change("remove", "mug")).status).toBe("applied");
				await c.wait();
				expect(c.jobs()).toEqual([]);
				expect(new Set(c.page())).toEqual(new Set(["vase", "drum", ...more]));
				Object.assign(at, { step: 2, code: OWN });
				await c.change("remove", "vase");
				await c.wait();
				expect(outs()).toBeGreaterThan(0);
				expect(inHindsight(c)).not.toContain("lamp");
				await c.ended(["drum", ...more]);
			},
		);
	},
);

describe("an entry of five messages", () => {
	const TAKEN = ["cup", "jug", "pan", "pot", "tray"];
	const LEFT = ["bed", "desk", "sofa", "shelf", "chair"];
	const values = (c: SteadyAccount, texts: string[]) =>
		new Set(
			texts
				.flatMap(c.valuesIn)
				.filter((value) => [...TAKEN, ...LEFT].includes(value)),
		);
	/** Each says one thing of the entry and one of its own; learned again, in other words. */
	const five = async () => {
		const c = await steadyAccount(h);
		for (const value of [...TAKEN, ...LEFT]) c.things.set(value, null);
		for (const [n, value] of TAKEN.entries())
			await c.send(`chat-${n}`, [value, LEFT[n]]);
		c.join(TAKEN.slice(1), TAKEN.slice(0, 1));
		await c.send("last", ["rug"]);
		const row = c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find(({ text }) => text.includes("cup"));
		expect(values(c, [row?.text ?? ""])).toEqual(new Set(TAKEN));
		return { c, rowId: row?.nativeId ?? "" };
	};

	it("a Remove leaves out of each what it took, and nothing else", async () => {
		const { c, rowId } = await five();
		const outs = await stopEach(c, { step: HALFWAY, code: OWN });
		learnsOtherwise(c);
		await c.f.act({ kind: "remove", rowId });
		await c.wait();
		await c.wait();
		expect(outs()).toBeGreaterThan(0);
		expect(c.jobs()).toEqual([]);
		expect(values(c, c.f.shown())).toEqual(new Set(LEFT));
		expect(
			values(
				c,
				[...c.f.hindsight.facts.values()].map(({ text }) => text),
			),
		).toEqual(new Set(LEFT));
	});

	it("an Edit that took one of them away leaves out that one only", async () => {
		const { c, rowId } = await five();
		const now = TAKEN.slice(1).map((value) => `Owns a ${value}`);
		expect(
			(await c.f.act({ kind: "edit", rowId, text: now.join("; ") })).status,
		).toBe("applied");
		const outs = await stopEach(c, { step: 4, code: OWN });
		learnsOtherwise(c);
		await c.change("remove", "rug");
		const bed = c.f.pub
			.readPublishedMemory(h.userId, c.f.bank.id)
			.find(({ text }) => text.includes("bed"));
		await c.f.act({ kind: "remove", rowId: bed?.nativeId ?? "" });
		await c.wait();
		await c.wait();
		expect(outs()).toBeGreaterThan(0);
		expect(c.jobs()).toEqual([]);
		expect(values(c, c.f.shown())).toEqual(
			new Set([...TAKEN.slice(1), ...LEFT.slice(1)]),
		);
	});
});

describe("the same without the way out: what a Remove took stays away once its message", () => {
	/** "lamp" is taken away by a Remove that another one overtook, and nothing else was said there. */
	const overtaken = async () => {
		const c = await history();
		const at = { step: HALFWAY, code: "native_consolidation_incomplete" };
		await stopEach(c, at);
		await c.change("remove", "lamp");
		at.step = 0;
		await c.change("remove", "mug");
		await c.wait();
		expect(new Set(c.page())).toEqual(new Set(["vase", "drum"]));
		learnsOtherwise(c);
		return { c, at };
	};
	const gone = (c: SteadyAccount, left: string[]) => {
		expect(inHindsight(c)).not.toContain("lamp");
		expect(new Set(c.page())).toEqual(new Set(left));
	};

	it("is learned beside another Remove", async () => {
		const { c } = await overtaken();
		expect((await c.change("remove", "vase")).status).toBe("applied");
		gone(c, ["drum"]);
	});

	it("is changed", async () => {
		const { c } = await overtaken();
		await c.write("changed", ["lamp", "bell"], "second");
		await c.wait();
		gone(c, ["vase", "bell", "drum"]);
	});

	it.each(["tick", "retry", "repair"] as const)(
		"is changed twice, the first time in vain, and %s takes it up",
		async (what) => {
			const { c } = await overtaken();
			const judge = c.f.model.getMockImplementation();
			c.f.model.mockRejectedValue(new Error("away"));
			await c.write("changed", ["lamp"], "second");
			await c.f.drain();
			await c.write("again", ["lamp", "bell"], "changed");
			await c.f.drain();
			c.f.model.mockImplementation(async (...asked) => judge?.(...asked));
			if (what !== "tick") {
				const { runMemoryHealthAction } = await import(
					"./admin-health-actions"
				);
				await runMemoryHealthAction({
					userId: h.userId,
					action: what,
					by: h.userId,
				});
				await c.f.drain();
			}
			await c.wait();
			gone(c, ["vase", "bell", "drum"]);
		},
	);
});

describe("what a Remove took stays away when its message, learned again, is rebuilt", () => {
	it.each<[string, (c: SteadyAccount) => Promise<unknown>, string[]]>([
		["by another Remove", (c) => c.change("remove", "vase"), ["mug", "drum"]],
		["by an Edit", (c) => c.change("edit", "mug"), ["bell", "vase", "drum"]],
		[
			"by the deletion of a message before it",
			async () => {
				await deleteMessage("first");
			},
			["drum"],
		],
	])("%s", async (_what, then, left) => {
		const c = await history();
		const at = { step: HALFWAY, code: OWN };
		const after = await stopEach(c, at);
		await c.change("remove", "lamp");
		await c.wait();
		expect(after()).toBeGreaterThan(0);
		at.step = 0;
		learnsOtherwise(c);
		// Each of these learns anew what was learned beside what it changes.
		await then(c);
		await c.f.drain();
		await c.wait();
		expect(inHindsight(c)).not.toContain("lamp");
		expect(new Set(c.page())).toEqual(new Set(left));
	});
});

it("does a standing Edit again when its message, learned again, is rebuilt", async () => {
	const c = await history();
	expect((await c.change("edit", "lamp", "bell")).status).toBe("applied");
	const at = { step: HALFWAY, code: OWN };
	const after = await stopEach(c, at);
	await c.change("remove", "mug");
	await c.wait();
	expect(after()).toBeGreaterThan(0);
	at.step = 0;
	expect(new Set(c.page())).toEqual(new Set(["bell", "vase", "drum"]));
	learnsOtherwise(c);
	await c.change("remove", "vase");
	await c.wait();
	expect(inHindsight(c)).not.toContain("lamp");
	expect(new Set(c.page())).toEqual(new Set(["bell", "drum"]));
});

describe("messages Memory was moved over with", () => {
	/** Without context a change has fewer calls to be stopped at. */
	const EARLY = 8;
	/** As the move recorded them: without context, from before Memory's switch. */
	async function moved() {
		const c = await history();
		c.f.db
			.update(c.f.s.memoryControlIntervals)
			.set({ startedAt: new Date() })
			.run();
		for (const { id, context } of messageRows(c))
			c.f.db
				.update(c.f.s.memorySourceRevisions)
				.set({
					context: JSON.stringify({
						...JSON.parse(context || "{}"),
						messages: [],
						migration: true,
						migrationDefaultHistory: true,
					}),
				})
				.where(eq(c.f.s.memorySourceRevisions.id, id))
				.run();
		return c;
	}

	it.each<Kind>(["remove", "edit"])(
		"are learned again after a %s, which the move itself would leave out",
		async (kind) => {
			const c = await moved();
			const began = await stopAtStep(c, kind, EARLY, OWN);
			await c.change(kind, "mug");
			await c.wait();
			expect(began()).toBe(true);
			// A refused Edit is listed as refused.
			expect(c.jobs().filter((job) => !job.startsWith("action"))).toEqual([]);
			expect([...new Set(c.page())]).toEqual(
				kind === "remove"
					? ["drum", "lamp", "vase"]
					: ["drum", "lamp", "mug", "vase"],
			);
		},
	);

	it("without what the person had removed before the move", async () => {
		const c = await moved();
		expect((await c.change("remove", "vase")).status).toBe("applied");
		// As the move wrote such a Remove down: no job, and never marked as done.
		const { memoryActions } = c.f.s;
		const removed = intentOf(c, "remove");
		const { outcome: _, ...intent } = removed.intent;
		c.f.db
			.update(memoryActions)
			.set({
				kind: "migration_remove",
				cleanupPending: true,
				intentJson: JSON.stringify(intent),
			})
			.where(eq(memoryActions.id, removed.action?.id ?? ""))
			.run();
		const began = await stopAtStep(c, "remove", EARLY, OWN);
		learnsOtherwise(c);
		await c.change("remove", "mug");
		await c.wait();
		expect(began()).toBe(true);
		expect(inHindsight(c)).not.toContain("vase");
		expect(c.page()).not.toContain("vase");
		expect(c.page()).toEqual(expect.arrayContaining(["drum", "lamp"]));
	});

	it("are not learned again once the person declined to have earlier chats learned", async () => {
		const c = await moved();
		const began = await stopAtStep(c, "remove", EARLY, OWN);
		await c.change("remove", "mug");
		c.f.db
			.update(c.f.s.memoryAccounts)
			.set({ historyChoice: "decline", historyCutoff: new Date() })
			.run();
		await c.wait();
		expect(began()).toBe(true);
		// What the others were learned with is the choice's own to take back.
		expect(c.page()).toEqual(["drum", "lamp"]);
	});
});
