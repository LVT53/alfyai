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
	memorySupportFingerprint,
	publishedRowsForGeneration,
	readAcknowledgedFacts,
} from "./accepted-facts";
import type { NativeMemory } from "./contracts";
import type { ActionIntentRecord } from "./curation-intent";
import {
	cardActionId,
	cardRowId,
	cardRule,
	type EditedCard,
	editedCards,
	isRetold,
	partlyTakenFacts,
	type ReplacedFact,
	unsaidFacts,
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
 * No accepted fact leaves the page by itself. One that still stands and that no
 * shown entry rests on is shown as the entry it was, or on its own line in its
 * accepted words, until an observation takes it up or it is withdrawn. Why
 * nothing shows it, a rule of ours or Hindsight, is not asked.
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
			ids.some(
				(id) =>
					partlyTaken.has(id) &&
					!isRetold(cards, id, partlyTaken.get(id) ?? null, ids, text),
			) && !(ids.length === 1 && fact && factWords(fact) === text)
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
	const intact = (entry: AcceptedEntry) =>
		entry.facts.length > 0 &&
		entry.facts.every(({ id, text }) => stands(id, text)) &&
		!isOutdated(idsOf(entry), entry.text) &&
		rule.of(idsOf(entry), entry.text) === "shown";

	const memories = included.filter((memory) => {
		if (memory.fact_type !== "observation") return true;
		const ids = memory.source_memory_ids ?? [];
		const text = prepared.get(memory.id) ?? memory.text;
		const isShown = rule.of(ids, text) === "shown" && !isOutdated(ids, text);
		if (isShown) for (const id of ids) shown.add(id);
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
		const facts = card.own;
		const support = memorySupportFingerprint(facts);
		const own = new Set(card.own.map(({ id }) => id));
		const citing = citingObservations(live, own);
		const isPending = card.action.id === options.pending?.actionId;
		const before = isPending
			? undefined
			: published.find(({ row }) => cardActionId(row) === card.action.id);
		const sole =
			isPending &&
			citing.length === 1 &&
			citing[0].source_memory_ids?.length === facts.length &&
			facts.every(({ id }) => citing[0].source_memory_ids?.includes(id))
				? citing[0]
				: undefined;
		// The row keeps what it was first stored with, for the live release to go
		// on with; never the Edit's words once they say more than its facts do.
		const wording =
			before &&
			memorySupportFingerprint(before.facts) === support &&
			(card.whole || before.text !== card.action.text)
				? before
				: { text: card.words, nativeText: sole?.text ?? card.words };
		const wanted =
			before?.id ??
			sole?.id ??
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
	const isUnheld = (id: string) => {
		const fact = accepted.get(id);
		return !!fact && !shown.has(id) && isShowable(fact);
	};
	for (const entry of published)
		if (
			!cardActionId(entry.row) &&
			intact(entry) &&
			idsOf(entry).every(isUnheld)
		)
			show(entry);
	for (const [id, fact] of accepted) {
		if (!isUnheld(id)) continue;
		const text = factWords(fact);
		show({ id: `stated:${id}`, text, nativeText: text, facts: [fact] });
	}
	// Hindsight may file a fact where nobody reads it. What an Edit made the page
	// say no more, or perhaps no more, has a line until an entry says it.
	const entries = memories.flatMap(
		({ id, fact_type, source_memory_ids: ids }) =>
			fact_type === "observation"
				? [{ factIds: ids ?? [], text: prepared.get(id) ?? "" }]
				: [],
	);
	for (const ids of unsaidFacts(cards, entries)) {
		const [fact] = ids
			.flatMap((id) => accepted.get(id) ?? [])
			.filter(isShowable)
			.sort((a, b) => (a.id < b.id ? -1 : 1));
		if (!fact) continue;
		const text = factWords(fact);
		show({ id: `stated:${fact.id}`, text, nativeText: text, facts: [fact] });
	}
	return { memories, prepared, kept, cards, cardRows };
}

/** One Edit something the person said may change, and what they said. */
export interface EditQuestion {
	card: EditedCard;
	/** What it may change: the Edit's own facts, or what replaced one of them (`since`). */
	saved: AcceptedFact[];
	/** The fact of the Edit another chat replaced before, whose new value this may change again. */
	since?: ReplacedFact;
	source: typeof memorySourceRevisions.$inferSelect;
	/**
	 * What was said. Of a message changed or learned again only what was learned
	 * from it since: an older sentence it still has may be what the Edit corrected.
	 */
	said: string;
	saidAt: number;
	/** Said after the Edit: it may have replaced it. Else it may repeat what the Edit corrected. */
	newer: boolean;
	/** The facts asked about: all it said, or for an older one those Hindsight joined. */
	facts: AcceptedFact[];
	/** What the message says in all: a changed one teaches only what is new in it. */
	message: AcceptedFact[];
}

/**
 * The Edits an arriving chat, note or changed message has to be asked about:
 * those Hindsight joined it with, and, when it is newer, those Hindsight stopped
 * citing as it arrived or already did not cite and it mentions. A message sent
 * again unchanged was accepted before and says nothing new, and neither does a
 * repair's replacement (`dependency:`). What that repeats of a chat already
 * overruled is so too (`EditedCard.overruled`); `overruled` are those of them
 * their Edits have yet to record.
 *
 * What replaced a fact of an Edit has a line of its own until an entry says it
 * (`acceptedView`), so a still newer chat is asked about that value too, or it
 * would stay on the page after Hindsight moved on to the next one.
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
	const changed = cards.flatMap((card) =>
		card.replaced.flatMap((since) => {
			const saved = since.by.words.length
				? since.newerIds.flatMap((id) => accepted.get(id) ?? [])
				: [];
			return saved.length ? [{ card, since, saved }] : [];
		}),
	);
	if (options.pending || !(standing.length || changed.length))
		return { questions, overruled };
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
		const message = [...accepted.values()].filter(
			(fact) => fact.source.lineageId === source.lineageId,
		);
		/** What of it Hindsight joined with one of these facts, and whether it mentions them. */
		const joinedWith = (citing: NativeMemory[]) =>
			said.filter(({ id }) =>
				citing.some(({ source_memory_ids: ids }) => ids?.includes(id)),
			);
		const saidSince = (at: number) =>
			source.predecessorSourceId
				? message
						.filter((fact) => fact.saidAt > at || fact.source.id === source.id)
						.map(factWords)
						.join("; ")
				: source.text;
		const mentions = (text: string, words: string) =>
			mentionsMemoryEntry([text, ...said.map(factWords)].join("\n"), words);
		for (const { card, since, saved } of changed) {
			const text = saidSince(Math.max(...saved.map((fact) => fact.saidAt)));
			if (
				since.by.lineageId !== source.lineageId &&
				saved.every((fact) => fact.saidAt < saidAt) &&
				(joinedWith(
					citingObservations(live, new Set(saved.map(({ id }) => id))),
				).length ||
					saved.some((fact) => mentions(text, factWords(fact))))
			)
				questions.push({
					card,
					saved,
					since,
					source,
					said: text,
					saidAt,
					newer: true,
					facts: said,
					message,
				});
		}
		for (const card of standing) {
			const own = new Set(card.own.map(({ id }) => id));
			if (said.some(({ id }) => own.has(id))) continue;
			const newer = saidAt > card.editedAt;
			const text = saidSince(card.editedAt);
			const citing = citingObservations(live, own);
			const joined = joinedWith(citing);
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
					(stoppedCiting || mentions(text, card.words)))
			)
				questions.push({
					card,
					saved: card.own,
					source,
					said: text,
					saidAt,
					newer,
					facts: newer ? said : joined,
					message,
				});
		}
	}
	// Of two values that arrive together, the later one counts.
	questions.sort((a, b) => a.saidAt - b.saidAt);
	return { questions, overruled };
}

/** What the questions about arriving chats found, for one generation of a bank. */
export interface EditVerdicts {
	generation: string | null;
	/** Each question answered (`editQuestionKey`). */
	answered: ReadonlySet<string>;
	/** The Edits newer chats replaced facts of: what to record, and whether that is all of it. */
	replaced: ReadonlyMap<string, { facts: EditedCard["facts"]; isAll: boolean }>;
	/** By Edit, the facts of older chats that state what it corrected. */
	overruled: ReadonlyMap<
		string,
		NonNullable<ActionIntentRecord["overruledFacts"]>
	>;
}

/** What a question asked, so publication can tell it is the same one. */
export function editQuestionKey({
	card,
	saved,
	source,
	newer,
	facts,
}: EditQuestion) {
	return memoryTextHash(
		JSON.stringify([
			card.action.id,
			source.id,
			newer,
			facts.map(({ id, text }) => [id, text]).sort(),
			saved.map(({ id, text }) => [id, text]).sort(),
		]),
	);
}

/** An overruled fact as an Edit records it (`ActionIntentRecord.overruledFacts`). */
export const overruledFact = ({ id, text, source }: AcceptedFact) => ({
	id,
	sourceId: source.id,
	textHash: memoryTextHash(text),
});
