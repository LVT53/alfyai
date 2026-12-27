// What a publication shows of Hindsight's snapshot, and what has to be asked
// about first. Hindsight decides how it groups and words its observations and
// nobody checks that; the person's Edits are cards (`edited-cards.ts`) and
// withdrawn things stay out, whatever it did.

import { inArray } from "drizzle-orm";
import {
	type memoryBanks,
	type memoryPublishedRows,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { mentionsMemoryEntry } from "../memory-context/earlier-mention";
import {
	type AcceptedFact,
	type AcknowledgedFact,
	acceptedFacts,
	factWords,
	isKeptRow,
	isStillTheirs,
	memoryPresentationFingerprint,
	memorySupportFingerprint,
	publishedRowsForGeneration,
	readAcknowledgedFacts,
} from "./accepted-facts";
import type { NativeMemory } from "./contracts";
import type { ActionIntentRecord } from "./curation-intent";
import {
	cardActionId,
	cardRowFacts,
	cardRowId,
	cardRule,
	type EditedCard,
	editedCards,
	partlyTakenFacts,
	statesValue,
} from "./edited-cards";
import {
	excludedNativeEvidence,
	withoutExcludedEvidence,
} from "./excluded-evidence";
import { splitNativeNotes } from "./presentation";
import { memoryTextHash } from "./revisions";

type Bank = typeof memoryBanks.$inferSelect;

export function prepareNativeSnapshot(memories: NativeMemory[]) {
	const ids = new Set<string>();
	for (const memory of memories) {
		if (ids.has(memory.id)) throw new Error("memory_candidate_duplicate");
		ids.add(memory.id);
		if (
			memory.fact_type !== "observation" &&
			(!memory.consolidated_at || memory.consolidation_failed_at)
		)
			throw new Error("memory_consolidation_incomplete");
	}
	const byId = new Map(memories.map((m) => [m.id, m]));
	return new Map(
		memories
			.filter((m) => m.fact_type === "observation")
			.map((row) => [
				row.id,
				splitNativeNotes(
					row,
					(row.source_memory_ids ?? []).flatMap((id) => {
						const source = byId.get(id);
						return source ? [source] : [];
					}),
				),
			]),
	);
}

/** One entry as the page shows it, with the accepted facts under it. */
export interface AcceptedEntry {
	id: string;
	text: string;
	nativeText: string;
	facts: AcknowledgedFact[];
	/** The published row it is; none when it is a fact in its own accepted words. */
	row?: typeof memoryPublishedRows.$inferSelect;
}

/**
 * The rows of the current generation, those that say least first: when several
 * could stand for a fact, the one that repeats least does, and always the same.
 */
export function publishedEntries(tx: Tx, bank: Bank) {
	return (
		bank.generation
			? publishedRowsForGeneration(tx, bank.id, bank.epoch, bank.generation)
			: []
	)
		.map((row) => ({
			id: row.nativeId,
			text: row.text,
			nativeText: row.nativeText,
			facts: readAcknowledgedFacts(row.sourceFingerprintsJson),
			row,
		}))
		.sort((a, b) => a.facts.length - b.facts.length || (a.id < b.id ? -1 : 1));
}

export interface AcceptedViewOptions {
	prepared?: ReadonlyMap<string, string>;
	excluded?: ReturnType<typeof excludedNativeEvidence>;
	/** Sources this publication accepts, or a check reads as if it did. */
	stagedSourceIds?: ReadonlySet<string>;
	/** The Edit being judged or published, not recorded as accepted yet. */
	pending?: { actionId: string; intent: ActionIntentRecord };
	/** What that Edit has rewritten in Hindsight, before its result is recorded. */
	rewritten?: Parameters<typeof acceptedFacts>[5];
	mode?: "memory" | "owner-export";
}

/** What the view and the questions about it both stand on. */
function groundOf(
	tx: Tx,
	bank: Bank,
	live: NativeMemory[],
	options: AcceptedViewOptions,
) {
	const excluded = options.excluded ?? excludedNativeEvidence(tx, bank);
	const staged = options.stagedSourceIds ?? new Set<string>();
	const included = withoutExcludedEvidence(live, excluded);
	const raw = new Map(
		included.filter((m) => m.fact_type !== "observation").map((m) => [m.id, m]),
	);
	const accepted = acceptedFacts(
		tx,
		bank,
		raw,
		staged,
		options.mode,
		options.rewritten,
	);
	for (const [id, { source }] of accepted)
		if (excluded.factIds.has(id) || excluded.sourceIds.has(source.id))
			accepted.delete(id);
	const published = publishedEntries(tx, bank);
	const cards = editedCards(tx, bank, accepted, {
		pending: options.pending,
		staged,
		rows: published.map(({ row }) => row),
	});
	return { included, raw, accepted, published, cards };
}

function citingObservations(live: NativeMemory[], own: ReadonlySet<string>) {
	return live.filter(
		({ fact_type, source_memory_ids: ids = [] }) =>
			fact_type === "observation" && ids.some((id) => own.has(id)),
	);
}

/**
 * Hindsight's snapshot as publication shows it: every standing Edit as its
 * card, and of Hindsight's observations those the cards leave (`cardRule`).
 *
 * What our own rules take off the page does not take accepted facts with it:
 * an observation left out for a card, or because it rests on something
 * excluded, and an entry whose other facts were withdrawn. Such a fact is shown
 * again unless an observation still shows it: as the entry it was, or in its
 * own accepted words. A kept row stays until Hindsight shows its facts again or
 * they are withdrawn. A fact Hindsight itself shows nowhere, with no rule of
 * ours in play, stays off the page.
 */
export function acceptedView(
	tx: Tx,
	bank: Bank,
	live: NativeMemory[],
	options: AcceptedViewOptions = {},
) {
	const { included, raw, accepted, published, cards } = groundOf(
		tx,
		bank,
		live,
		options,
	);
	const prepared = new Map(options.prepared ?? prepareNativeSnapshot(included));
	const rule = cardRule(
		cards,
		published.flatMap(({ row }) => (row ? [row] : [])),
	);
	const partlyTaken = partlyTakenFacts(tx, bank, accepted);
	/** Whether these words may still say what was taken of a fact under them. */
	const isOutdated = (ids: readonly string[], text = "") => {
		const [fact] = ids.map((id) => accepted.get(id));
		return (
			ids.some((id) => partlyTaken.has(id)) &&
			!(ids.length === 1 && fact && factWords(fact) === text)
		);
	};
	/** Accepted, not left out, and in Hindsight exactly as it was accepted. */
	const stands = (id: string, text = accepted.get(id)?.text) =>
		text !== undefined &&
		accepted.get(id)?.text === text &&
		raw.get(id)?.text === text &&
		raw.get(id)?.document_id === accepted.get(id)?.source.id;
	const idsOf = ({ facts }: AcceptedEntry) => facts.map(({ id }) => id);
	const shown = new Set<string>();
	/** Facts an observation or an entry stopped showing by a rule of ours. */
	const takenOff = new Set(rule.uncovered);
	const visible = new Set(included.map(({ id }) => id));
	for (const memory of live)
		if (memory.fact_type === "observation" && !visible.has(memory.id))
			for (const id of memory.source_memory_ids ?? []) takenOff.add(id);
	const intact = (entry: AcceptedEntry) =>
		entry.facts.length > 0 &&
		entry.facts.every(({ id, text }) => stands(id, text)) &&
		!isOutdated(idsOf(entry), entry.text) &&
		rule.of(idsOf(entry)) === "shown";
	for (const entry of published)
		if (isKeptRow(entry.row) || !intact(entry))
			for (const id of idsOf(entry)) takenOff.add(id);

	const memories = included.filter((memory) => {
		if (memory.fact_type !== "observation") return true;
		const ids = memory.source_memory_ids ?? [];
		const isShown =
			rule.of(ids) === "shown" && !isOutdated(ids, prepared.get(memory.id));
		for (const id of ids) (isShown ? shown : takenOff).add(id);
		return isShown;
	});
	const taken = new Set(memories.map(({ id }) => id));
	const add = (id: string, entry: Omit<AcceptedEntry, "id">) => {
		taken.add(id);
		prepared.set(id, entry.text);
		memories.push({
			id,
			text: entry.nativeText,
			fact_type: "observation",
			source_memory_ids: entry.facts.map((fact) => fact.id),
		});
		for (const fact of entry.facts) shown.add(fact.id);
	};

	/** Which card each added row is. */
	const cardRows = new Map<string, EditedCard>();
	/** Rows Hindsight itself shows nothing of. */
	const kept = new Set<string>();
	for (const card of rule.standing) {
		const facts = cardRowFacts(card);
		const support = memorySupportFingerprint(facts);
		const own = new Set(card.own.map(({ id }) => id));
		const citing = citingObservations(live, own);
		const isPending = card.action.id === options.pending?.actionId;
		const before = isPending
			? undefined
			: (published.find(({ row }) => cardActionId(row) === card.action.id) ??
				published.find(
					(entry) =>
						memorySupportFingerprint(entry.facts) === support &&
						(!card.intent.resultPresentation ||
							memoryPresentationFingerprint(entry.text, entry.nativeText) ===
								card.intent.resultPresentation),
				));
		const sole =
			isPending &&
			citing.length === 1 &&
			citing[0].source_memory_ids?.length === facts.length &&
			facts.every(({ id }) => citing[0].source_memory_ids?.includes(id))
				? {
						text: prepared.get(citing[0].id) ?? citing[0].text,
						nativeText: citing[0].text,
					}
				: undefined;
		// Hindsight's wording of the Edit's own facts, as the Edit's check read
		// it, for the live release to go on with; never the Edit's words once
		// they say more than its own facts do.
		const wording =
			sole ??
			(before &&
			memorySupportFingerprint(before.facts) === support &&
			(card.whole || before.text !== card.action.text)
				? before
				: { text: card.words, nativeText: card.words });
		const wanted =
			before?.id ??
			(sole && citing[0].id) ??
			published.find((entry) => idsOf(entry).some((id) => own.has(id)))?.id ??
			citing.map(({ id }) => id).sort()[0] ??
			card.action.resultRowId ??
			cardRowId(card.action.id);
		const id = taken.has(wanted) ? cardRowId(card.action.id) : wanted;
		add(id, { ...wording, facts });
		cardRows.set(id, card);
		if (!citing.length) kept.add(id);
	}

	const liveIds = new Set(live.map(({ id }) => id));
	const show = (entry: AcceptedEntry) => {
		const id = entry.row && liveIds.has(entry.id) ? entry.row.id : entry.id;
		if (taken.has(id)) return;
		add(id, entry);
		kept.add(id);
	};
	const isShowable = ({ id, source }: AcceptedFact) =>
		stands(id) &&
		rule.isFree(id) &&
		// What a publication takes in now was checked by whoever brings it.
		(options.stagedSourceIds?.has(source.id) ||
			isStillTheirs(tx, bank, source, options.stagedSourceIds));
	const returns = (id: string) => {
		const fact = accepted.get(id);
		return !!fact && takenOff.has(id) && !shown.has(id) && isShowable(fact);
	};
	for (const entry of published)
		if (
			!cardActionId(entry.row) &&
			intact(entry) &&
			idsOf(entry).every(returns)
		)
			show(entry);
	for (const id of takenOff) {
		const fact = accepted.get(id);
		if (!fact || !returns(id)) continue;
		const text = factWords(fact);
		show({ id: `stated:${id}`, text, nativeText: text, facts: [fact] });
	}
	// What ended an Edit took its card off the page. Until an entry over it says
	// the value, it does so itself: Hindsight may file a fact where nobody reads it.
	for (const { ended, intent } of cards) {
		if (ended !== "chat" || !intent.replacedBy) continue;
		const { lineageId, words } = intent.replacedBy;
		const stating = [...accepted.values()]
			.filter(
				(fact) =>
					fact.source.lineageId === lineageId &&
					statesValue(factWords(fact), words) &&
					isShowable(fact),
			)
			.sort((a, b) => (a.id < b.id ? -1 : 1));
		const said = memories.some(
			({ id, fact_type, source_memory_ids: ids = [] }) =>
				fact_type === "observation" &&
				stating.some((fact) => ids.includes(fact.id)) &&
				statesValue(prepared.get(id) ?? "", words),
		);
		const [fact] = stating;
		if (!fact || said) continue;
		const text = factWords(fact);
		show({ id: `stated:${fact.id}`, text, nativeText: text, facts: [fact] });
	}
	return { memories, prepared, kept, cards, cardRows };
}

/** One Edit something the person said may change, and what they said. */
export interface EditQuestion {
	card: EditedCard;
	source: typeof memorySourceRevisions.$inferSelect;
	saidAt: number;
	/** Said after the Edit: it may have replaced it. Else it may repeat what the Edit corrected. */
	newer: boolean;
	/** The facts asked about: all it said, or for an older one those Hindsight joined. */
	facts: AcceptedFact[];
}

/**
 * The Edits an arriving chat, note or changed message has to be asked about:
 * those Hindsight joined it with, and, when it is newer, those Hindsight stopped
 * citing as it arrived or already did not cite and it mentions. A message sent
 * again unchanged was accepted before and says nothing new, and neither does a
 * repair's replacement (`dependency:`). What that repeats of a chat already
 * overruled is so too (`EditedCard.overruled`); `overruled` are those of them
 * their Edits have yet to record.
 */
export function editQuestions(
	tx: Tx,
	bank: Bank,
	live: NativeMemory[],
	options: AcceptedViewOptions,
) {
	const questions: EditQuestion[] = [];
	const overruled: Array<{ card: EditedCard; fact: AcceptedFact }> = [];
	const staged = [...(options.stagedSourceIds ?? [])];
	if (!staged.length) return { questions, overruled };
	const { accepted, published, cards } = groundOf(tx, bank, live, options);
	for (const card of cards)
		for (const id of card.overruled) {
			const fact = accepted.get(id);
			if (fact && !card.intent.overruledFacts?.some((old) => old.id === id))
				overruled.push({ card, fact });
		}
	const { standing } = cardRule(cards, []);
	if (options.pending || !standing.length) return { questions, overruled };
	for (const source of tx
		.select()
		.from(memorySourceRevisions)
		.where(inArray(memorySourceRevisions.id, staged))
		.all()) {
		const said = [...accepted.values()].filter(
			(fact) => fact.source.id === source.id,
		);
		const [{ saidAt } = { saidAt: 0 }] = said;
		if (
			!said.length ||
			source.acceptedGeneration ||
			source.eventId.startsWith("dependency:")
		)
			continue;
		for (const card of standing) {
			const own = new Set(card.own.map(({ id }) => id));
			if (said.some(({ id }) => own.has(id))) continue;
			const newer = saidAt > card.editedAt;
			const citing = citingObservations(live, own);
			const joined = said.filter(({ id }) =>
				citing.some(({ source_memory_ids: ids }) => ids?.includes(id)),
			);
			const stoppedCiting =
				!citing.length &&
				published.some(
					(entry) =>
						!isKeptRow(entry.row) && entry.facts.some(({ id }) => own.has(id)),
				);
			if (
				joined.length ||
				(newer &&
					!citing.length &&
					(stoppedCiting ||
						mentionsMemoryEntry(
							[source.text, ...said.map(factWords)].join("\n"),
							card.words,
						)))
			)
				questions.push({
					card,
					source,
					saidAt,
					newer,
					facts: newer ? said : joined,
				});
		}
	}
	return { questions, overruled };
}

/** What the questions about arriving chats found, for one generation of a bank. */
export interface EditVerdicts {
	generation: string | null;
	/** Each question answered (`editQuestionKey`). */
	answered: ReadonlySet<string>;
	/** The Edits a newer chat replaced, each with what it says instead. */
	replaced: ReadonlyMap<string, ActionIntentRecord["replacedBy"]>;
	/** By Edit, the facts of older chats that state what it corrected. */
	overruled: ReadonlyMap<
		string,
		NonNullable<ActionIntentRecord["overruledFacts"]>
	>;
}

/** What a question asked, so publication can tell it is the same one. */
export function editQuestionKey({ card, source, newer, facts }: EditQuestion) {
	return memoryTextHash(
		JSON.stringify([
			card.action.id,
			source.id,
			newer,
			facts.map(({ id, text }) => [id, text]).sort(),
		]),
	);
}

/** An overruled fact as an Edit records it (`ActionIntentRecord.overruledFacts`). */
export const overruledFact = ({ id, text, source }: AcceptedFact) => ({
	id,
	sourceId: source.id,
	textHash: memoryTextHash(text),
});
