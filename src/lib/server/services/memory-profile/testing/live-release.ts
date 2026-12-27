import type { EngineHarness } from "../../jobs/testing/harness";
import type { editedMemory } from "./edited-memory";
import rows from "./live-release-rows.json";

/**
 * Puts what the release before this one (665ff2985) stored in place of the
 * account's own rows: its published rows, sources and actions, as its code
 * wrote them, and the facts and observations its Hindsight held. It recorded
 * nothing of `edited-cards.ts` on an Edit. `madeHere` are Edits of this release
 * that one published over, after a rollback.
 *
 * - `replaced`: a newer chat it accepted took an edited memory's place.
 * - `joined`: an older chat's value stands in an observation over the Edit.
 * - `edited`: an entry of two chats ("Zebrine", "Vienna") edited to "Graz".
 * - `refused`: it refused a chat Hindsight had joined with an edited memory.
 */
export function asLiveReleaseLeftIt(
	h: EngineHarness,
	f: Awaited<ReturnType<typeof editedMemory>>,
	scenario: keyof typeof rows,
	{ madeHere = false } = {},
) {
	const left = JSON.parse(
		JSON.stringify(rows[scenario])
			.replaceAll("USER", h.userId)
			.replaceAll("BANK", f.bank.id),
	) as {
		tables: Record<string, Array<Record<string, string | number>>>;
		facts: Array<[string, { text: string; document: string; at: string }]>;
		observations: typeof f.hindsight.observations;
	};
	h.sqlite.pragma("foreign_keys = OFF");
	for (const [table, stored] of Object.entries(left.tables)) {
		h.sqlite.prepare(`delete from ${table}`).run();
		for (const row of stored) {
			const columns = Object.keys(row);
			h.sqlite
				.prepare(
					`insert into ${table} (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
				)
				.run(...Object.values(row));
		}
	}
	h.sqlite.pragma("foreign_keys = ON");
	if (madeHere)
		h.sqlite
			.prepare(
				"update memory_actions set intent_json = json_set(intent_json, '$.entryFactIds', json('[]'))",
			)
			.run();
	f.hindsight.facts.clear();
	for (const [id, fact] of left.facts) f.hindsight.facts.set(id, fact);
	f.hindsight.observations = left.observations;
	const sourceOf = (text: string) => {
		const source = f.db
			.select()
			.from(f.s.memorySourceRevisions)
			.all()
			.find((row) => row.text === text);
		if (!source) throw Error(`no chat said: ${text}`);
		return source;
	};
	return { sourceOf };
}
