// What may be accepted of a message that is learned again.
//
// Hindsight learns a message anew in words of its own and under new ids. If the
// person removed or corrected something that rested on it, nothing but its
// meaning tells whether a new fact says that again. So every such fact is
// decided on in one place (`leaveOutTakenAway`), which writes down what it let
// in, and publication accepts no other (`assertRelearnedFactsAsked`). No caller
// says for itself that something else has looked already.

import { and, eq, inArray } from "drizzle-orm";
import { memoryActions, memorySourceRevisions } from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { readAcknowledgedFacts } from "./accepted-facts";
import {
	MIGRATED_CHANGES,
	parseActionIntent,
	sourcesOfPageChange,
} from "./curation-intent";
import { memorySourcePredecessors } from "./curation-lineage";
import { NativeMemoryError } from "./hindsight-client";
import { parseJsonRecord } from "./internal-json";
import { memoryTextHash, RELEARNED_FACTS_LET_IN } from "./revisions";

type Source = typeof memorySourceRevisions.$inferSelect;

/**
 * What happens to a fact in words nobody accepted before:
 *
 * - `ask`: the judge is asked, and only a clear "this repeats nothing that was
 *   taken away" lets it in;
 * - `accepted_words_only`: it stays out, and nobody is asked. What Hindsight
 *   only worded otherwise is then gone until the person says it again. A
 *   message the person changed is the person saying something: what is new in
 *   it is asked about in either case.
 */
export const RELEARNED_FACTS = "ask" as "ask" | "accepted_words_only";

/** Whether a message is learned again in the words it was last accepted in. */
export function isLearnedAgainUnchanged(tx: Tx, source: Source): boolean {
	for (const previous of memorySourcePredecessors(tx, source))
		if (previous.acceptedGeneration)
			return previous.textHash === source.textHash;
	return false;
}

/**
 * The person's Edits and Removes on the Memory page that rest on one of these,
 * those of before Hindsight too.
 */
export function pageChangesOn(
	tx: Tx,
	bank: { id: string; epoch: number },
	sourceIds: ReadonlySet<string>,
) {
	return tx
		.select()
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				inArray(memoryActions.kind, ["edit", "remove", ...MIGRATED_CHANGES]),
			),
		)
		.all()
		.flatMap((action) => {
			const intent = parseActionIntent(action.intentJson);
			return [...sourcesOfPageChange(action, intent)].some((id) =>
				sourceIds.has(id),
			)
				? [{ action, intent }]
				: [];
		});
}

/** What is written down of a message learned again: hashes, and none of its words. */
interface LetIn {
	/** The page changes that rested on it. */
	changes: string[];
	facts: Array<[id: string, textHash: string]>;
}

/** Writes down which facts of a message were let in, and after which changes. */
export function recordRelearnedFacts(
	tx: Tx,
	sourceId: string,
	changeIds: string[],
	facts: Array<{ id: string; text: string }>,
) {
	const letIn: LetIn = {
		changes: changeIds,
		facts: facts.map(({ id, text }) => [id, memoryTextHash(text)]),
	};
	const source = tx
		.select({ context: memorySourceRevisions.context })
		.from(memorySourceRevisions)
		.where(eq(memorySourceRevisions.id, sourceId))
		.get();
	tx.update(memorySourceRevisions)
		.set({
			context: JSON.stringify({
				...parseJsonRecord(source?.context ?? null),
				[RELEARNED_FACTS_LET_IN]: letIn,
			}),
		})
		.where(eq(memorySourceRevisions.id, sourceId))
		.run();
}

/**
 * Before these messages are accepted. One that was accepted before keeps what
 * it had, and one without an earlier version was not learned again. Of any other
 * that a page change rests on, by an earlier version or by itself, every fact
 * has to be one that was let in after that change.
 */
export function assertRelearnedFactsAsked(
	tx: Tx,
	bank: { id: string; epoch: number },
	sourceIds: readonly string[],
) {
	if (!sourceIds.length) return;
	for (const source of tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				eq(memorySourceRevisions.state, "staged"),
				inArray(memorySourceRevisions.id, [...sourceIds]),
			),
		)
		.all())
		if (!source.acceptedGeneration && !wasAsked(tx, bank, source))
			throw new NativeMemoryError("memory_relearned_fact_unasked", true);
}

function wasAsked(
	tx: Tx,
	bank: { id: string; epoch: number },
	source: Source,
): boolean {
	const facts = readAcknowledgedFacts(source.acknowledgedFactsJson);
	const earlier = [...memorySourcePredecessors(tx, source)];
	if (!facts.length || !earlier.length) return true;
	const changes = pageChangesOn(
		tx,
		bank,
		new Set([source.id, ...earlier.map(({ id }) => id)]),
	);
	if (!changes.length) return true;
	const letIn = parseJsonRecord(source.context)[RELEARNED_FACTS_LET_IN] as
		| LetIn
		| undefined;
	const hashes = new Map(letIn?.facts);
	return (
		!!letIn &&
		changes.every(({ action }) => letIn.changes.includes(action.id)) &&
		facts.every(({ id, text }) => hashes.get(id) === memoryTextHash(text))
	);
}
