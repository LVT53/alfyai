import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bootEngine, type EngineHarness } from "../jobs/testing/harness";
import rows from "./testing/live-stuck-rows.json";
import { type SteadyAccount, steadyAccount } from "./testing/steady-account";

/**
 * Accounts whose Remove or Edit the live release (665ff2985) left unfinished for
 * good: the rows its own code stored, and what its Hindsight held. After the
 * update each one ends without anybody's help.
 *
 * - `changed`: "mug" was taken out beneath a message that had been changed.
 * - `context`: "vase" was taken out of the message that an earlier Remove had
 *   taken "mug" out of, with later messages learned beside it ("drum" went
 *   with "mug": it stood in the same entry).
 * - `refused`: the judge refused what a Remove of "mug" left.
 */
let h: EngineHarness;
beforeEach(async () => {
	h = await bootEngine("memory-live-stuck");
	vi.useFakeTimers({
		toFake: ["Date"],
		now: new Date("2026-12-20T20:00:00Z"),
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	h.cleanup();
});

async function asLiveLeftIt(c: SteadyAccount, scenario: keyof typeof rows) {
	// Its messages have the first places in the chat.
	for (const id of ["a", "b", "c", "d"]) await c.send(id, ["rug"]);
	const { hindsight, bank } = c.f;
	const left = JSON.parse(
		JSON.stringify(rows[scenario])
			.replaceAll("USER", h.userId)
			.replaceAll("BANK", bank.id)
			// The fake counts from one here too.
			.replace(/\b(fact|seen)-(\d+)/g, "live-$1-$2"),
	) as {
		tables: Record<string, Array<Record<string, string | number>>>;
		facts: Array<[string, { text: string; document: string; at: string }]>;
		observations: typeof hindsight.observations;
	};
	h.sqlite.pragma("foreign_keys = OFF");
	for (const [table, stored] of Object.entries(left.tables)) {
		h.sqlite.prepare(`delete from ${table}`).run();
		for (const row of stored)
			h.sqlite
				.prepare(
					`insert into ${table} (${Object.keys(row)}) values (${Object.keys(row).map(() => "?")})`,
				)
				.run(...Object.values(row));
	}
	h.sqlite.pragma("foreign_keys = ON");
	hindsight.facts.clear();
	for (const [id, fact] of left.facts) hindsight.facts.set(id, fact);
	hindsight.observations = left.observations;
}

it.each<[keyof typeof rows, string[], string]>([
	["changed-remove", ["lamp", "drum"], "mug"],
	["context-remove", ["lamp"], "vase"],
	["refused-remove", ["lamp"], "mug"],
])("%s", async (scenario, left, taken) => {
	const c = await steadyAccount(h);
	await asLiveLeftIt(c, scenario);
	expect(c.jobs()).toHaveLength(1);
	await c.wait();
	expect(JSON.stringify([...c.f.hindsight.facts.values()])).not.toContain(
		taken,
	);
	await c.ended(left);
});

it.each<[keyof typeof rows, string[], string]>([
	["changed-edit", ["lamp", "drum"], "mug"],
	["context-edit", ["lamp"], "vase"],
])("%s", async (scenario, left, edited) => {
	const c = await steadyAccount(h);
	await asLiveLeftIt(c, scenario);
	expect(c.jobs()).toHaveLength(1);
	await c.wait();
	// Refused by then: the person's earlier words stand.
	await c.ended([...left, edited], c.jobs());
	expect(c.jobs()).toHaveLength(1);
});
