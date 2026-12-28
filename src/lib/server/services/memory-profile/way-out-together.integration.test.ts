import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import {
	deleteMessage,
	type SteadyAccount,
	steadyAccount,
} from "./testing/steady-account";

/**
 * Several Edits and Removes of one account that cannot finish, at once. Each is
 * ended another way (`action-way-out.ts`), and none waits for another that is
 * being ended too: once the chats it touched are out of Hindsight it holds
 * nobody's publication.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-way-out-together");
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

const OWN = "memory_edit_readback_mismatch";
const SAID = ["mug", "vase", "lamp", "drum"];
const NEW = ["cup", "jug", "pan"];
type Kind = "remove" | "edit";
interface Change {
	kind: Kind;
	value: string;
	/** The call its later tries stop at. Its first stops before it is planned. */
	step: number;
}

/** The changes the person made, in their order. */
const changesOf = (c: SteadyAccount) =>
	c.f.db
		.select()
		.from(c.f.s.memoryActions)
		.all()
		.filter(({ text }) => text !== "The kayak is purple")
		.map((action) => ({
			action,
			intent: JSON.parse(action.intentJson ?? "{}") as {
				outcome?: string;
				wayOut?: { cleared?: boolean };
			},
		}));
const inHindsight = (c: SteadyAccount) =>
	[...c.f.hindsight.facts.values()]
		.flatMap(({ text }) => c.valuesIn(text))
		.filter((value) => [...SAID, ...NEW].includes(value))
		.sort();

/**
 * An account whose changes stop at every try as they were meant, all but the
 * last one first for Hindsight, which was away: so each is asked for before the
 * one before it holds anything.
 */
async function stuck(
	changes: Change[],
	during: (index: number, path: string, method: string) => unknown = () => {},
) {
	const c = await steadyAccount(h);
	for (const value of NEW) c.things.set(value, null);
	await c.send("first", ["mug", "vase"]);
	await c.send("second", ["lamp"]);
	await c.send("third", ["drum"]);
	const { NativeMemoryError } = await import("./contracts");
	const seen = new Set<number>();
	let asking = true;
	let attempt = "";
	let calls = 0;
	const count = async (path: string, method: string) => {
		const job = c.f.db
			.select()
			.from(c.f.s.memoryDeliveryJobs)
			.all()
			.find(({ status }) => status === "running");
		if (job?.kind !== "action") return;
		const all = changesOf(c);
		const index = all.findIndex(({ action }) => action.id === job.actionId);
		if (index < 0) return;
		if (all[index].intent.wayOut) {
			seen.add(index);
			await during(index, path, method);
			return;
		}
		const now = `${job.id}:${job.attemptCount}`;
		if (now !== attempt) calls = 0;
		attempt = now;
		if (++calls < (asking ? 4 : (changes[index]?.step ?? 99))) return;
		throw new NativeMemoryError(asking ? "native_unavailable" : OWN, asking);
	};
	const native = c.f.fetcher.getMockImplementation();
	c.f.fetcher.mockImplementation(async (url, init) => {
		await count(String(url), init?.method ?? "GET");
		return native?.(url, init) ?? new Response("{}");
	});
	const judge = c.f.model.getMockImplementation();
	c.f.model.mockImplementation(async (prompt, payload) => {
		await count("", "");
		return judge?.(prompt, payload);
	});
	for (const [n, { kind, value }] of changes.entries())
		await c.change(kind, value, NEW[n]);
	asking = false;
	return { c, seen };
}

/** Every change ended, and only what each took away or put there is different. */
async function allEnded(c: SteadyAccount, changes: Change[]) {
	const wanted = new Set(SAID);
	for (const [n, { action, intent }] of changesOf(c).entries()) {
		const { kind, value } = changes[n];
		expect(action.cleanupPending).toBe(false);
		expect(intent.wayOut).toBeUndefined();
		if (kind === "remove") expect(intent.outcome).toBe("accepted");
		if (intent.outcome === "accepted") {
			wanted.delete(value);
			if (kind === "edit") wanted.add(NEW[n]);
		}
	}
	expect(new Set(c.page())).toEqual(
		new Set([...wanted].filter((value) => SAID.includes(value))),
	);
	expect(new Set(inHindsight(c))).toEqual(wanted);
	expect(c.f.shown().flatMap(c.valuesIn)).toEqual(
		expect.arrayContaining([...wanted]),
	);
	await c.send("one-more", ["rug"]);
	expect(c.page()).toContain("rug");
}

const KINDS: Kind[] = ["edit", "remove"];
const STEPS = [3, 6, 12, 30];
const PAIRS = KINDS.flatMap((a) => KINDS.map((b) => [a, b] as const));
const CHATS: Array<[string, string, string]> = [
	["one chat", "mug", "vase"],
	["two chats", "lamp", "mug"],
	["two chats, one between them", "drum", "mug"],
];
// A Remove takes what was learned beside it off the page while it waits, so the
// earlier of two chats comes first only where that one is edited.
const EARLIER_FIRST: (typeof CHATS)[number] = [
	"two chats, the earlier first",
	"mug",
	"lamp",
];

describe.each([...CHATS, EARLIER_FIRST])("on %s", (_where, first, second) => {
	describe.each(
		PAIRS.filter(
			([a]) =>
				a === "edit" ||
				first !== EARLIER_FIRST[1] ||
				second !== EARLIER_FIRST[2],
		),
	)("an %s and an %s", (a, b) => {
		it.each(STEPS.flatMap((x) => STEPS.map((y) => [x, y])))(
			"stopped at %i and %i",
			async (x, y) => {
				const changes: Change[] = [
					{ kind: a, value: first, step: x },
					{ kind: b, value: second, step: y },
				];
				const { c } = await stuck(changes);
				await c.wait();
				await c.wait();
				await c.wait();
				await allEnded(c, changes);
			},
		);
	});
});

const THREE = KINDS.flatMap((a) =>
	KINDS.flatMap((b) => KINDS.map((d) => [a, b, d] as const)),
);
it.each(
	THREE.flatMap((kinds) => STEPS.map((step) => [...kinds, step] as const)),
)("three together: %s, %s and %s, stopped at %i", async (a, b, d, step) => {
	const changes: Change[] = [
		{ kind: a, value: "lamp", step },
		{ kind: b, value: "mug", step: 30 },
		{ kind: d, value: "vase", step },
	];
	const { c } = await stuck(changes);
	for (let n = 0; n < 4; n++) await c.wait();
	await allEnded(c, changes);
});

/** Whether anything at all may be published now, by somebody else. */
async function held(c: SteadyAccount) {
	const { assertCurationPublication } = await import("./publication");
	try {
		c.f.db.transaction((tx) =>
			assertCurationPublication(tx, c.f.bank.id, c.f.bank.epoch),
		);
		return false;
	} catch {
		return true;
	}
}

describe.each<Kind>(KINDS)("an %s on its way out", (kind) => {
	const change: Change[] = [{ kind, value: "mug", step: 8 }];

	it("holds publication from its first DELETE until all it deleted is gone", async () => {
		const states: Array<[string, boolean]> = [];
		const { NativeMemoryError } = await import("./contracts");
		let away = true;
		let account: SteadyAccount | undefined;
		const { c } = await stuck(change, async (_index, path, method) => {
			if (account) states.push([`${method} ${path}`, await held(account)]);
			if (away && path.endsWith("/consolidate"))
				throw new NativeMemoryError("native_unavailable", true);
		});
		account = c;
		await c.wait();
		// Its job failed: the page may still not be written from what is left.
		expect(changesOf(c)[0].intent.wayOut?.cleared).toBeFalsy();
		expect(await held(c)).toBe(true);
		const deletes = states.filter(([call]) => call.startsWith("DELETE"));
		expect(deletes.length).toBeGreaterThan(0);
		expect(deletes.every(([, holds]) => holds)).toBe(true);
		away = false;
		await c.wait();
		await c.wait();
		await allEnded(c, change);
	});

	it("counts a document that is already gone as deleted", async () => {
		const { c } = await stuck(change);
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const response = (await native?.(url, init)) ?? new Response("{}");
			return init?.method === "DELETE"
				? new Response("{}", { status: 404 })
				: response;
		});
		await c.wait();
		await c.wait();
		await allEnded(c, change);
	});

	it("whose document Hindsight refuses to delete holds on, goes on, and is named", async () => {
		const { c } = await stuck(change);
		const native = c.f.fetcher.getMockImplementation();
		let refuses = true;
		c.f.fetcher.mockImplementation(async (url, init) => {
			if (refuses && init?.method === "DELETE" && changesOf(c)[0].intent.wayOut)
				return new Response("{}", { status: 409 });
			return native?.(url, init) ?? new Response("{}");
		});
		await c.wait();
		await c.wait();
		await c.wait();
		expect(changesOf(c)[0].intent.wayOut?.cleared).toBeFalsy();
		expect(await held(c)).toBe(true);
		expect(c.jobs()).toEqual(["action failed memory_cleanup_incomplete"]);
		const { readMemoryAccountHealth } = await import("./admin-health");
		const { touchLanes } = await import("./worker-lanes");
		// Nothing counts as late before the worker was there that long.
		for (let minute = 0; minute < 130; minute++) {
			vi.setSystemTime(Date.now() + 60_000);
			touchLanes("memory:probe");
		}
		const health = readMemoryAccountHealth(h.userId);
		expect(health?.account).toMatchObject(
			kind === "remove"
				? { state: "needs_look", reason: "deletion_failed" }
				: { state: "stuck", reason: "edit_held" },
		);
		expect(JSON.stringify(health?.problems)).toContain(
			"memory_cleanup_incomplete",
		);
		expect(health?.account.actions.retry).toBe(1);
		refuses = false;
		await c.wait();
		await c.wait();
		await allEnded(c, change);
	});

	it("waits for an entry Hindsight still shows of a fact that is gone", async () => {
		const { c } = await stuck(change);
		const native = c.f.fetcher.getMockImplementation();
		const { hindsight } = c.f;
		let late = true;
		c.f.fetcher.mockImplementation(async (url, init) => {
			const response = (await native?.(url, init)) ?? new Response("{}");
			if (
				late &&
				init?.method === "DELETE" &&
				!hindsight.observations.some(({ id }) => id === "late")
			)
				hindsight.observations.push({
					id: "late",
					facts: ["fact-that-is-gone"],
					text: "Owns a mug",
				});
			return response;
		});
		await c.wait();
		await c.wait();
		expect(changesOf(c)[0].intent.wayOut?.cleared).toBeFalsy();
		expect(c.jobs()).toEqual(["action failed native_consolidation_incomplete"]);
		const { readMemoryAccountHealth } = await import("./admin-health");
		expect(readMemoryAccountHealth(h.userId)?.account.state).not.toBe(
			"needs_look",
		);
		late = false;
		hindsight.observations = hindsight.observations.filter(
			({ id }) => id !== "late",
		);
		await c.wait();
		await c.wait();
		await allEnded(c, change);
	});
});

it.each<Kind>(KINDS)(
	"an %s on its way out waits for no deletion that cannot finish",
	async (kind) => {
		const { c } = await stuck([{ kind, value: "drum", step: 8 }]);
		const { NativeMemoryError } = await import("./contracts");
		let stops = true;
		const native = c.f.fetcher.getMockImplementation();
		c.f.fetcher.mockImplementation(async (url, init) => {
			const running = c.f.db
				.select()
				.from(c.f.s.memoryDeliveryJobs)
				.all()
				.find(({ status }) => status === "running");
			// It deletes the message, and stops before it learns "lamp" again.
			if (
				stops &&
				running?.kind === "source_cleanup" &&
				String(url).endsWith("/consolidate")
			)
				throw new NativeMemoryError("native_unavailable", true);
			return native?.(url, init) ?? new Response("{}");
		});
		await deleteMessage("first");
		await c.wait();
		await c.wait();
		const [{ action, intent }] = changesOf(c);
		expect(action.cleanupPending).toBe(false);
		expect(intent.wayOut).toBeUndefined();
		expect(c.jobs().filter((job) => job.startsWith("action"))).toEqual(
			kind === "edit" ? [expect.stringContaining("action failed")] : [],
		);
		expect(c.page()).not.toContain("mug");
		stops = false;
		await c.wait();
		await c.wait();
		const left = kind === "edit" ? ["drum", "lamp"] : ["lamp"];
		expect(c.page()).toEqual(left);
		expect(inHindsight(c)).toEqual(left);
	},
);
