// @vitest-environment jsdom
import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryHealthOverall } from "$lib/memory-health-types";

type Overall = Partial<Omit<MemoryHealthOverall, "worker">> & {
	worker?: Partial<MemoryHealthOverall["worker"]>;
};
const overall = ({ worker, ...over }: Overall = {}): MemoryHealthOverall => ({
	needsAttention: 0,
	waiting: 0,
	failed: 0,
	setAside: 0,
	oldestWaitingAt: null,
	notLearning: { paused: 0, notOnHindsight: 0 },
	deletedAccounts: { waiting: 0, late: 0, failed: 0 },
	...over,
	worker: { on: true, restoreHold: false, draining: false, ...worker },
});
const OFF = { waiting: 3, worker: { on: false } };
const HELD = { waiting: 3, worker: { on: false, restoreHold: true } };
const DELETIONS = { deletedAccounts: { waiting: 1, late: 1, failed: 1 } };

/** The store as a fresh page load has it; the session's own storage stays. */
async function load() {
	vi.resetModules();
	const store = await import("./memory-attention");
	return {
		note: (state?: Overall) => store.noteMemoryHealth(overall(state)),
		troubles: () => get(store.memoryTroubles).map(({ kind }) => kind),
		band: () => get(store.memoryBand)?.kind,
		dismiss: () => {
			const shown = get(store.memoryBand);
			if (shown) store.dismissMemoryTrouble(shown);
		},
	};
}
let store: Awaited<ReturnType<typeof load>>;

beforeEach(async () => {
	sessionStorage.clear();
	store = await load();
});

describe("what an administrator is told of", () => {
	it.each([
		["nothing is known", undefined, []],
		["all is well", {}, []],
		[
			"a fresh install, switched off with nothing waiting",
			{ worker: { on: false } },
			[],
		],
		[
			"a restore hold with nothing waiting",
			{ worker: { restoreHold: true } },
			[],
		],
		[
			"the app is about to restart",
			{ waiting: 3, worker: { draining: true } },
			[],
		],
		["work waits while learning is on", { waiting: 3 }, []],
		["work waits and nobody learns", OFF, ["off"]],
		["a restore hold, whatever the setting says", HELD, ["hold"]],
		["accounts in trouble", { needsAttention: 2 }, ["accounts"]],
		["deletions that did not finish", DELETIONS, ["deletions"]],
		[
			"everything at once, what stops everybody first",
			{ ...OFF, ...DELETIONS, needsAttention: 2 },
			["off", "accounts", "deletions"],
		],
	] as const)("%s", (_, state, kinds) => {
		if (state) store.note(state);
		expect(store.troubles()).toEqual(kinds);
		expect(store.band()).toBe(kinds[0]);
	});
});

describe("dismissing", () => {
	it("hides that message and never a different one", () => {
		store.note(OFF);
		store.dismiss();
		expect(store.band()).toBeUndefined();
		// More people write meanwhile: the same message.
		store.note({ ...OFF, waiting: 40 });
		expect(store.band()).toBeUndefined();
		store.note({ ...OFF, needsAttention: 1 });
		expect(store.band()).toBe("accounts");
		store.dismiss();
		store.note({ ...HELD, needsAttention: 1 });
		expect(store.band()).toBe("hold");
		store.note({ needsAttention: 1, ...DELETIONS });
		expect(store.band()).toBe("deletions");
	});

	it.each([
		["off", OFF],
		["accounts", { needsAttention: 2 }],
		["deletions", DELETIONS],
	] as const)(
		"%s: comes back when the trouble went away and returned",
		(kind, state) => {
			store.note(state);
			store.dismiss();
			store.note({});
			store.note(state);
			expect(store.band()).toBe(kind);
		},
	);

	it("comes back for one more account, counted from the fewest since", () => {
		store.note({ needsAttention: 3 });
		store.dismiss();
		store.note({ needsAttention: 1 });
		expect(store.band()).toBeUndefined();
		store.note({ needsAttention: 2 });
		expect(store.band()).toBe("accounts");
	});

	it("lasts for the session, over a reload", async () => {
		store.note(OFF);
		store.dismiss();
		store = await load();
		store.note(OFF);
		expect(store.band()).toBeUndefined();
	});

	it("holds without session storage", () => {
		const broken = vi
			.spyOn(Storage.prototype, "setItem")
			.mockImplementation(() => {
				throw new Error("full");
			});
		store.note(OFF);
		store.dismiss();
		store.note(OFF);
		expect(store.band()).toBeUndefined();
		broken.mockRestore();
	});

	it("shows again when what was stored is not what it should be", async () => {
		sessionStorage.setItem(
			"alfyai:degraded-capabilities:dismissed:memory",
			"2",
		);
		store = await load();
		store.note(OFF);
		expect(store.band()).toBe("off");
	});
});
