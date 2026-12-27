// An accepted Edit is one card, in the words the person saved. Those words are
// read from the Edit whenever the card is shown (`editedCards`), and one rule
// (`cardRule`) says what of Hindsight's own grouping may stand beside it:
//
// - a fact the Edit added or changed (`own`) is only ever shown by the card. No
//   observation holding one is shown, while the Edit stands or after it ended;
// - an observation resting only on facts the card states besides (`covered`) is
//   not shown next to it. Once the Edit ended they are ordinary facts again;
// - an older chat's fact found to state what the Edit corrected (`overruled`) is
//   never shown.
//
// Publication lays the rule over Hindsight's observations (`acceptedView`), and
// every reader lays it over the stored rows (`withEditedCards`), so a row the
// live release published reads the same way. A card's row keeps Hindsight's
// wording for that release to go on with; nothing here shows it.
//
// An Edit ends once and for good: by the person's next Edit of the entry, by
// their Remove of it, by a newer chat its question found to state a different
// value for the same thing, or because the live release, which records none of
// this, had already let it go. What that chat said instead stands on its own
// line until an entry over it says so (`replacementOf`, `statesValue`).

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
	memoryActions,
	type memoryBanks,
	type memoryPublishedRows,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import { foldForSearch } from "$lib/shared/workspace-search-text";
import type { Tx } from "../jobs/types";
import { mentionWords } from "../memory-context/earlier-mention";
import {
	type AcceptedFact,
	type AcknowledgedFact,
	acceptedFacts,
	factWords,
	isTakenIn,
	memorySupportFingerprint,
	publishedRowsForGeneration,
	readAcknowledgedFacts,
	readStoredFacts,
	type StoredFact,
} from "./accepted-facts";
import { type ActionIntentRecord, parseActionIntent } from "./curation-intent";
import { memorySaidAt, memorySourcePredecessors } from "./curation-lineage";
import { memoryTextHash } from "./revisions";

const STOOD_FOR = "stood-for:";

type Bank = typeof memoryBanks.$inferSelect;
type Row = typeof memoryPublishedRows.$inferSelect;
type Action = typeof memoryActions.$inferSelect;
export type EditEnd = NonNullable<ActionIntentRecord["ended"]>["by"];

export interface EditedCard {
	action: Action;
	intent: ActionIntentRecord;
	/** When the person edited it: what was said before never ends it. */
	editedAt: number;
	/** What the card says now. */
	words: string;
	/** Whether those are the Edit's whole words, not its own facts' alone. */
	whole: boolean;
	/**
	 * Whether every chat the entry came from still stands, and no Remove took
	 * anything of its facts: only then may what it said before be read.
	 */
	originsStand: boolean;
	/** What the entry said before, unless a chat it came from is gone. */
	before?: string;
	/** The accepted facts the Edit added or changed: the card stands on them. */
	own: AcceptedFact[];
	/** The accepted facts its words state besides, untouched by the Edit. */
	covered: AcceptedFact[];
	/** The accepted facts of older chats that state what it corrected. */
	overruled: string[];
	ended: EditEnd | null;
	/** What to record of its facts, once a chat learned again has them under other ids. */
	rebuiltFacts?: ActionIntentRecord["rebuiltFacts"];
}

/** A fact as an Edit recorded it. */
type RecordedFact = { id: string; text: string; sourceId?: string };

/** The Edit whose card a stored row is; none for any other row. */
export function cardActionId(
	row: Pick<Row, "sourceFingerprintsJson">,
): string | undefined {
	return readStoredFacts(row.sourceFingerprintsJson).find(({ edit }) => edit)
		?.edit;
}

/** The sources whose facts count: accepted, taken in now, and not withdrawn. */
function standingSources(tx: Tx, bank: Bank, staged: ReadonlySet<string>) {
	const withdrawn = new Set(
		tx
			.select({ id: memoryRevocations.sourceId })
			.from(memoryRevocations)
			.where(eq(memoryRevocations.bankId, bank.id))
			.all()
			.map(({ id }) => id),
	);
	return tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
			),
		)
		.all()
		.filter(
			(source) =>
				(source.state === "accepted" && !withdrawn.has(source.id)) ||
				(staged.has(source.id) && isTakenIn(source, withdrawn)),
		);
}

/**
 * The accepted Edits of a bank as cards. `pending` is an Edit judged or
 * published now, before its acceptance is recorded: it counts as accepted, and
 * ends the cards it edits. `rows` are the rows of the generation read or built
 * on: an Edit of the live release is known by them.
 */
export function editedCards(
	tx: Tx,
	bank: Bank,
	accepted: ReadonlyMap<string, AcceptedFact>,
	options: {
		pending?: { actionId: string; intent: ActionIntentRecord };
		staged?: ReadonlySet<string>;
		rows?: Row[];
	} = {},
): EditedCard[] {
	const { pending, staged = new Set<string>(), rows = [] } = options;
	const actions = tx
		.select()
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, bank.userId),
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "edit"),
				pending
					? sql`(json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted' or ${memoryActions.id} = ${pending.actionId})`
					: sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted'`,
			),
		)
		.orderBy(sql`rowid`)
		.all();
	if (!actions.length) return [];
	let standing: ReturnType<typeof standingSources> | undefined;
	const sources = () => (standing ??= standingSources(tx, bank, staged));
	/** Whether a source is `id`'s own text again: a repair's replacement, a message sent again unchanged. */
	const repeats = (
		source: typeof memorySourceRevisions.$inferSelect,
		id: string,
	) => {
		for (const previous of memorySourcePredecessors(tx, source)) {
			if (previous.textHash !== source.textHash) return false;
			if (previous.id === id) return true;
		}
		return false;
	};
	const sourceStands = (id: string) =>
		sources().some((source) => source.id === id || repeats(source, id));
	/**
	 * What became of a fact of an Edit: itself, or what its chat says instead once
	 * it was learned again. In the same words that is known; in others, it is each
	 * fact that reads more like it than like anything else the chat had said. When
	 * none does, the chat still stands for it, and so the person's words do
	 * (`standsBy`). Taken away or withdrawn, it is nothing.
	 */
	const resolve = (
		{ id, text, sourceId }: RecordedFact,
		group: RecordedFact[],
	): { facts: AcceptedFact[]; standsBy?: AcceptedFact } => {
		const fact = accepted.get(id);
		if (fact?.text === text) return { facts: [fact] };
		const source =
			sourceId &&
			sources()
				.filter((other) => other.id !== sourceId && repeats(other, sourceId))
				.at(-1);
		if (!source) return { facts: [] };
		const now = [...accepted.values()].filter(
			(other) => other.source.id === source.id,
		);
		const same = now.find((other) => other.text === text);
		if (same) return { facts: [same] };
		const said = isTakenAway(tx, bank, { id, text })
			? undefined
			: saidWith(tx, source, { id, text });
		if (!said) return { facts: [] };
		const others = said.filter(
			(other) => !group.some((fact) => fact.id === other.id),
		);
		return {
			facts: now.filter((other) => {
				const likeness = sharedWords(other.text, text);
				return (
					others.every(
						({ text }) => sharedWords(other.text, text) < likeness,
					) && likeness > 0
				);
			}),
			standsBy: {
				id: stoodForId(id),
				text,
				source,
				saidAt: memorySaidAt(tx, source).getTime(),
			},
		};
	};
	const removed = new Set(
		tx
			.select({ factId: memoryRevocations.nativeFactId })
			.from(memoryRevocations)
			.innerJoin(
				memoryActions,
				eq(memoryActions.id, memoryRevocations.actionId),
			)
			.where(
				and(
					eq(memoryRevocations.bankId, bank.id),
					eq(memoryRevocations.epoch, bank.epoch),
					inArray(memoryActions.kind, ["remove", "migration_remove"]),
				),
			)
			.all()
			.map(({ factId }) => factId),
	);
	const cards = actions.flatMap((action): EditedCard[] => {
		const intent =
			action.id === pending?.actionId ? pending.intent : readableIntent(action);
		if (!intent) return [];
		const recorded = editFacts(intent, rows);
		const own = resolveAll(recorded.own, resolve);
		const covered = resolveAll(recorded.covered, resolve);
		// A card always stands on something of its chat, until it ended.
		if (!own.found.length && !intent.ended) own.found = own.standsBy;
		const ownIds = new Set(own.found.map(({ id }) => id));
		const originsStand =
			(intent.resultOriginSourceIds ?? intent.sourceIds).every(sourceStands) &&
			![
				...entryOf(intent),
				...[...recorded.own, ...recorded.covered].map(({ id }) => id),
			].some((id) => removed.has(id));
		// The live release recorded no covered facts, only where they came from.
		const whole =
			!own.missing &&
			!covered.missing &&
			(!!intent.entryFactIds || originsStand);
		const card: EditedCard = {
			action,
			intent,
			editedAt: action.createdAt.getTime(),
			words: whole
				? (action.text ?? "")
				: own.found.map(factWords).filter(Boolean).join("; "),
			whole,
			originsStand,
			before: (originsStand && intent.before) || undefined,
			own: own.found,
			covered: covered.found.filter(({ id }) => !ownIds.has(id)),
			overruled: overruledNow(tx, intent, accepted, repeats),
			ended: intent.ended?.by ?? null,
			...((own.moved || covered.moved) && {
				rebuiltFacts: [
					...own.now,
					...covered.now.map((fact) => ({ ...fact, covered: true as const })),
				],
			}),
		};
		return [card];
	});
	const shown = new Set(
		rows.flatMap((row) =>
			readStoredFacts(row.sourceFingerprintsJson).map(({ id }) => id),
		),
	);
	cards.forEach((card, index) => {
		if (card.ended || card.action.id === pending?.actionId) return;
		// Recorded when the next Edit is accepted, so only one judged now or
		// accepted by the live release has still to say it.
		const edited = cards
			.slice(index + 1)
			.filter(({ intent, action }) =>
				action.id === pending?.actionId ? true : !intent.entryFactIds,
			)
			.some(({ intent }) => restsOn(card, entryOf(intent), rows));
		if (edited) card.ended = "edit";
		else if (
			rows.length &&
			card.intent.cardGeneration !== bank.generation &&
			rows[0].generation === bank.generation &&
			card.own.length &&
			card.own.every(
				({ id, source }) =>
					!shown.has(id) &&
					source.state === "accepted" &&
					source.acceptedGeneration === bank.generation,
			)
		)
			card.ended = "upgrade";
	});
	return cards;
}

/**
 * The facts that state what an Edit corrected: those an older chat's question
 * found, and what the same chat says instead once it was learned anew. In the
 * same words it is known by them. In other words, a judge was asked as it was
 * learned (`leaveOutTakenAway`), but not by every release. So whatever of it is
 * new is also held against the facts it no longer says: it stays out unless it
 * reads more like one the Edit had nothing against. A doubt costs a line of an
 * old chat, never the Edit.
 */
function overruledNow(
	tx: Tx,
	{ overruledFacts = [] }: ActionIntentRecord,
	accepted: ReadonlyMap<string, AcceptedFact>,
	repeats: (source: AcceptedFact["source"], id: string) => boolean,
): string[] {
	if (!overruledFacts.length) return [];
	const ids = new Set(overruledFacts.map(({ id }) => id));
	const hashes = new Set(overruledFacts.map(({ textHash }) => textHash));
	const said = new Map<string, AcceptedFact[]>();
	for (const fact of accepted.values()) {
		if (ids.has(fact.id)) continue;
		if (overruledFacts.some(({ sourceId }) => repeats(fact.source, sourceId)))
			said.set(fact.source.id, [...(said.get(fact.source.id) ?? []), fact]);
	}
	for (const facts of said.values()) {
		const isOverruled = ({ id, text }: { id: string; text: string }) =>
			ids.has(id) || hashes.has(memoryTextHash(text));
		// Back to the version that said it: one between may never have been
		// learned, or have been learned without it.
		const before: AcknowledgedFact[] = [];
		for (const previous of memorySourcePredecessors(tx, facts[0].source)) {
			if (previous.textHash !== facts[0].source.textHash) break;
			before.push(...readAcknowledgedFacts(previous.acknowledgedFactsJson));
			if (before.some(isOverruled)) break;
		}
		const texts = new Set(
			before.filter((fact) => !isOverruled(fact)).map(({ text }) => text),
		);
		const unsaid = before.filter(
			({ text }) => !facts.some((fact) => fact.text === text),
		);
		const likeness = (text: string, others: typeof unsaid) =>
			Math.max(0, ...others.map((other) => sharedWords(text, other.text)));
		const corrected = unsaid.filter(isOverruled);
		const others = unsaid.filter((fact) => !isOverruled(fact));
		for (const { id, text } of facts)
			if (
				hashes.has(memoryTextHash(text)) ||
				(!texts.has(text) &&
					// Nothing left to compare it with: all that is new stays out.
					(!before.some(isOverruled) ||
						(corrected.length > 0 &&
							likeness(text, others) <= likeness(text, corrected))))
			)
				ids.add(id);
	}
	return [...accepted.keys()].filter((id) => ids.has(id));
}

/** The id of a fact Hindsight has no more and its chat still stands for on a card. */
const stoodForId = (factId: string) => `${STOOD_FOR}${factId}`;
export const isStoodFor = (factId: string) => factId.startsWith(STOOD_FOR);

/** Whether something took this fact away since: a Remove, or an Edit of these words. */
function isTakenAway(tx: Tx, bank: Bank, { id, text }: AcknowledgedFact) {
	return tx
		.select({ hash: memoryRevocations.nativeTextHash })
		.from(memoryRevocations)
		.where(
			and(
				eq(memoryRevocations.bankId, bank.id),
				eq(memoryRevocations.epoch, bank.epoch),
				inArray(memoryRevocations.nativeFactId, [id, stoodForId(id)]),
			),
		)
		.all()
		.some(({ hash }) => hash === null || hash === memoryTextHash(text));
}

/** All that a chat said with this fact, the last time it was learned with it. */
function saidWith(
	tx: Tx,
	source: AcceptedFact["source"],
	{ id, text }: AcknowledgedFact,
) {
	for (const previous of memorySourcePredecessors(tx, source)) {
		if (previous.textHash !== source.textHash) return undefined;
		const facts = readAcknowledgedFacts(previous.acknowledgedFactsJson);
		if (facts.some((fact) => fact.id === id && fact.text === text))
			return facts;
	}
	return undefined;
}

/** How many significant words two texts share. */
function sharedWords(text: string, other: string) {
	const words = mentionWords(other);
	return mentionWords(text).filter((word) => words.includes(word)).length;
}

/** A record damaged by hand has no card, and never costs a person the whole page. */
function readableIntent(action: Action) {
	try {
		return parseActionIntent(action.intentJson);
	} catch {
		return null;
	}
}

/** The facts of the entry an Edit was made on; the live release kept only those it replaced. */
function entryOf({ entryFactIds, facts, proposal }: ActionIntentRecord) {
	return (
		entryFactIds ??
		facts.flatMap(({ id, text }) =>
			proposal?.some((fact) => fact.id === id && fact.text !== text)
				? [id]
				: [],
		)
	);
}

function resolveAll(
	recorded: RecordedFact[],
	resolve: (
		fact: RecordedFact,
		group: RecordedFact[],
	) => { facts: AcceptedFact[]; standsBy?: AcceptedFact },
) {
	const found = new Map<string, AcceptedFact>();
	const standsBy: AcceptedFact[] = [];
	const now = new Map<string, RecordedFact>();
	let missing = false;
	let moved = false;
	for (const fact of recorded) {
		const is = resolve(fact, recorded);
		for (const other of is.facts) {
			const { id, text, source } = other;
			found.set(id, other);
			now.set(id, { id, text, sourceId: source.id });
			moved ||= id !== fact.id;
		}
		if (is.facts.length) continue;
		now.set(fact.id, fact);
		if (is.standsBy) standsBy.push(is.standsBy);
		else missing = true;
	}
	return {
		found: [...found.values()],
		standsBy,
		missing,
		moved,
		now: [...now.values()],
	};
}

/** Whether a card's own facts, as recorded or as they are now, are among these. */
function restsOn(card: EditedCard, factIds: Iterable<string>, rows: Row[]) {
	const ids = new Set(factIds);
	return [...card.own, ...editFacts(card.intent, rows).own].some(({ id }) =>
		ids.has(id),
	);
}

/** A card's row id when the one it had is taken by an entry of its own. */
export const cardRowId = (actionId: string) => `edit:${actionId}`;

/**
 * The facts an Edit left as its own, and those of the entry it left as they
 * were, as recorded. An Edit that only took something away and reworded
 * nothing has what it left for its own. The live release recorded which facts
 * its result showed (`resultSupport`), not which the entry held: what else it
 * reworded in the same chat is no part of the card.
 */
export function editFacts(
	intent: ActionIntentRecord,
	rows: Row[],
): { own: RecordedFact[]; covered: RecordedFact[] } {
	if (intent.rebuiltFacts)
		return {
			own: intent.rebuiltFacts.filter(({ covered }) => !covered),
			covered: intent.rebuiltFacts.filter(({ covered }) => covered),
		};
	const before = new Map(intent.facts.map((fact) => [fact.id, fact]));
	const added = new Set(intent.nativeFacts?.map(({ id }) => id));
	const known: RecordedFact[] =
		(!intent.entryFactIds &&
			intent.resultSupport &&
			rows
				.map((row) => readStoredFacts(row.sourceFingerprintsJson))
				.find(
					(facts) => memorySupportFingerprint(facts) === intent.resultSupport,
				)
				?.map(({ id, text }) => ({
					id,
					text,
					sourceId: added.has(id)
						? intent.addedSourceId
						: before.get(id)?.sourceId,
				}))) ||
		[];
	const entry = new Set(intent.entryFactIds ?? known.map(({ id }) => id));
	const left = (intent.proposal ?? [])
		.filter(({ id, text }) => entry.has(id) && text.trim())
		.map(({ id, text }) => ({ id, text, sourceId: before.get(id)?.sourceId }));
	const isUnchanged = ({ id, text }: RecordedFact) =>
		before.get(id)?.text === text;
	const own: RecordedFact[] = [
		...(intent.nativeFacts ?? []).map(({ id, text }) => ({
			id,
			text,
			sourceId: intent.addedSourceId,
		})),
		...left.filter((fact) => !isUnchanged(fact)),
	];
	if (!own.length) return { own: left.length ? left : known, covered: [] };
	const ownIds = new Set(own.map(({ id }) => id));
	return {
		own,
		covered: (intent.entryFactIds ? left.filter(isUnchanged) : known).filter(
			({ id }) => !ownIds.has(id),
		),
	};
}

/**
 * The facts a standing Edit of the bank has for its own, by their recorded ids,
 * and not taken away since. What is left out because an observation joined it
 * with something the person took away never takes these along: no observation
 * that holds one is shown, only the person's words.
 */
export function factsOfStandingEdits(
	tx: Tx,
	bank: Pick<Bank, "id" | "userId" | "epoch">,
): ReadonlySet<string> {
	const own = new Set(
		tx
			.select()
			.from(memoryActions)
			.where(
				and(
					eq(memoryActions.userId, bank.userId),
					eq(memoryActions.bankId, bank.id),
					eq(memoryActions.epoch, bank.epoch),
					eq(memoryActions.kind, "edit"),
					sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted'`,
					sql`json_extract(${memoryActions.intentJson}, '$.ended') is null`,
				),
			)
			.all()
			.flatMap((action) => {
				const intent = readableIntent(action);
				return intent ? editFacts(intent, []).own.map(({ id }) => id) : [];
			}),
	);
	if (own.size)
		for (const { factId } of tx
			.select({ factId: memoryRevocations.nativeFactId })
			.from(memoryRevocations)
			.where(
				and(
					eq(memoryRevocations.bankId, bank.id),
					eq(memoryRevocations.epoch, bank.epoch),
					isNull(memoryRevocations.nativeTextHash),
				),
			)
			.all())
			if (factId) own.delete(factId);
	return own;
}

/** The facts a card's row is stored over: those its Edit's result is known by. */
export function cardRowFacts({ intent, own, covered }: EditedCard) {
	const both = [...own, ...covered];
	return memorySupportFingerprint(both) === intent.resultSupport ? both : own;
}

/**
 * The facts that say less than they once did: an Edit or a Remove took the rest.
 * An observation made of one before may still say it, and Hindsight does not
 * have to word it anew, so such a fact speaks in its own accepted words.
 */
export function partlyTakenFacts(
	tx: Tx,
	bank: Pick<Bank, "id" | "epoch">,
	accepted: ReadonlyMap<string, AcceptedFact>,
): ReadonlySet<string> {
	return new Set(
		tx
			.select({
				id: memoryRevocations.nativeFactId,
				hash: memoryRevocations.nativeTextHash,
			})
			.from(memoryRevocations)
			.where(
				and(
					eq(memoryRevocations.bankId, bank.id),
					eq(memoryRevocations.epoch, bank.epoch),
					isNotNull(memoryRevocations.nativeTextHash),
				),
			)
			.all()
			.flatMap(({ id, hash }) => {
				const text = id && accepted.get(id)?.text;
				return text && memoryTextHash(text) !== hash ? [id] : [];
			}),
	);
}

/**
 * What the cards leave of everything else a page would show, `rows` being those
 * of the generation read or built on.
 */
export function cardRule(cards: EditedCard[], rows: readonly Row[]) {
	const own = new Map<string, EditedCard>();
	const hidden = new Set<string>();
	const covered = new Set<string>();
	/** Facts only a card stated that states them no more. */
	const uncovered = new Set<string>();
	for (const card of cards) {
		for (const id of card.overruled) hidden.add(id);
		// What the person's next Edit left of an entry is that Edit's to state.
		if (card.ended === "edit") continue;
		for (const { id } of card.own) {
			if (card.ended) hidden.add(id);
			else own.set(id, card);
		}
		const states = !card.ended && card.whole && card.own.length > 0;
		for (const { id } of card.covered) (states ? covered : uncovered).add(id);
	}
	const standing = cards.filter((card) => !card.ended && card.own.length > 0);
	for (const id of [...own.keys(), ...hidden]) covered.delete(id);
	const beside = new Set(covered);
	// Hindsight can join a fact with an entry and not say it there. One the page
	// shows in another entry too is not the card's alone: it stays when Hindsight
	// shows it by itself, whether or not the card says it.
	const edited = new Set(
		cards.map(({ intent: { request } }) =>
			request.kind === "add" ? undefined : request.ref.rowId,
		),
	);
	for (const row of covered.size ? rows : []) {
		if (cardActionId(row) || edited.has(row.nativeId)) continue;
		const ids = readStoredFacts(row.sourceFingerprintsJson).map(({ id }) => id);
		if (!ids.some((id) => own.has(id) || hidden.has(id)))
			for (const id of ids) covered.delete(id);
	}
	return {
		standing,
		own,
		hidden,
		uncovered,
		/** Whether an entry over these facts is shown, left out, or already said by a card. */
		of(factIds: readonly string[]): "shown" | "left_out" | "covered" {
			if (factIds.some((id) => own.has(id) || hidden.has(id)))
				return "left_out";
			// Also with one another entry shows: that one stays by itself.
			return factIds.some((id) => covered.has(id)) &&
				factIds.every((id) => beside.has(id))
				? "covered"
				: "shown";
		},
		/** Whether a fact may stand on the page by itself. */
		isFree: (id: string) => !own.has(id) && !hidden.has(id) && !covered.has(id),
	};
}

/** A row as a reader gets it. `nativeText` is the shown text on a card. */
export type ShownRow = Row & {
	/** The Edit whose card this is. */
	editActionId?: string;
	/** The facts a card states besides those under it. */
	covered?: AcknowledgedFact[];
	/** What a chat stands for under a card without a fact of its own that says it. */
	stoodFor?: ActionIntentRecord["facts"];
};

/**
 * Stored rows as the page shows them: each card in the words its Edit has now,
 * whatever the row says, and nothing Hindsight made of a card's facts. A row
 * that joined them with others (the live release publishes such) gives way to
 * the card and to each other fact in its own accepted words, until the next
 * publication.
 */
export function withEditedCards(
	rows: Row[],
	cards: EditedCard[],
	accepted: ReadonlyMap<string, AcceptedFact>,
): ShownRow[] {
	if (!cards.length && !rows.some(cardActionId)) return rows;
	const rule = cardRule(cards, rows);
	const result: ShownRow[] = [];
	const seen = new Set<string>();
	const loose = new Set<string>();
	const grounds = new Map<EditedCard, Row>();
	for (const row of rows) {
		const facts = readStoredFacts(row.sourceFingerprintsJson);
		const ids = facts.map(({ id }) => id);
		const edit = cardActionId(row);
		const flagged = cards.find(({ action }) => action.id === edit);
		const verdict = edit ? "left_out" : rule.of(ids);
		if (verdict === "shown") {
			result.push(row);
			for (const id of ids) seen.add(id);
			continue;
		}
		// The card stands where its own row is, else where its facts were shown.
		if (flagged) grounds.set(flagged, row);
		for (const card of new Set(ids.flatMap((id) => rule.own.get(id) ?? [])))
			if (
				!grounds.has(card) ||
				(cardActionId(grounds.get(card) as Row) !== card.action.id &&
					ids.length === card.own.length)
			)
				grounds.set(card, row);
		// A row with a withdrawn fact is off the page whole, as any other.
		if (facts.every(({ id, text }) => accepted.get(id)?.text === text))
			for (const id of ids) loose.add(id);
	}
	const taken = new Set(result.map(({ nativeId }) => nativeId));
	for (const [card, row] of grounds) {
		for (const { id } of card.covered)
			if (rule.uncovered.has(id)) loose.add(id);
		if (!rule.standing.includes(card)) continue;
		const known = new Map(
			readStoredFacts(row.sourceFingerprintsJson).map((fact) => [
				fact.id,
				fact,
			]),
		);
		const nativeId = taken.has(row.nativeId)
			? cardRowId(card.action.id)
			: row.nativeId;
		taken.add(nativeId);
		result.push({
			...shownRow(
				row,
				nativeId === row.nativeId ? row.id : `${row.generation}:${nativeId}`,
				nativeId,
				card.words,
				card.own.map((fact) => ({ ...known.get(fact.id), ...stored(fact) })),
			),
			editActionId: card.action.id,
			covered: card.whole
				? card.covered.map(({ id, text }) => ({ id, text }))
				: [],
			stoodFor: card.own
				.filter(({ id }) => !accepted.has(id))
				.map(({ id, text, source }) => ({ id, text, sourceId: source.id })),
		});
	}
	const [anyRow] = rows;
	for (const id of loose) {
		const fact = accepted.get(id);
		if (!fact || seen.has(id) || !rule.isFree(id)) continue;
		const nativeId = `stated:${id}`;
		if (taken.has(nativeId)) continue;
		result.push(
			shownRow(
				anyRow,
				`${anyRow.generation}:${nativeId}`,
				nativeId,
				factWords(fact),
				[{ ...stored(fact), kept: true }],
			),
		);
	}
	return result;
}

function stored(fact: AcceptedFact): StoredFact {
	return {
		id: fact.id,
		text: fact.text,
		assertedAtMs: (
			fact.source.explicitEditAt ?? fact.source.assertedAt
		).getTime(),
	};
}

function shownRow(
	row: Row,
	id: string,
	nativeId: string,
	text: string,
	facts: StoredFact[],
): Row {
	return {
		...row,
		id,
		nativeId,
		text,
		nativeText: text,
		sourceIdsJson: JSON.stringify(facts.map((fact) => fact.id)),
		sourceFingerprintsJson: JSON.stringify(facts),
		updatedAt: new Date(
			Math.max(...facts.map(({ assertedAtMs }) => assertedAtMs ?? 0)),
		),
	};
}

/** Records on an Edit what became of it; never undoes an end once written. */
export function recordOnEdit(
	tx: Tx,
	actionId: string,
	change: Pick<ActionIntentRecord, "overruledFacts" | "replacedBy"> & {
		ended?: EditEnd;
	},
) {
	const action = tx
		.select()
		.from(memoryActions)
		.where(eq(memoryActions.id, actionId))
		.get();
	if (!action) return;
	const intent = parseActionIntent(action.intentJson);
	tx.update(memoryActions)
		.set({
			intentJson: JSON.stringify({
				...intent,
				...(change.ended && !intent.ended
					? {
							ended: { by: change.ended, at: Date.now() },
							...(change.replacedBy && { replacedBy: change.replacedBy }),
						}
					: {}),
				...(change.overruledFacts?.length
					? {
							overruledFacts: [
								...(intent.overruledFacts ?? []),
								...change.overruledFacts,
							],
						}
					: {}),
			} satisfies ActionIntentRecord),
		})
		.where(eq(memoryActions.id, actionId))
		.run();
}

const wordsOf = (text: string) =>
	foldForSearch(text)
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);

/**
 * What an Edit remembers of the newer chat that replaced it: the words by which
 * the fact that says so states the new `value`. Hashed, as the chat may be
 * deleted. None when no fact of it states the value in a word of the judge's.
 */
export function replacementOf(
	value: string,
	saved: string,
	source: Pick<AcceptedFact["source"], "lineageId">,
	facts: readonly AcceptedFact[],
): ActionIntentRecord["replacedBy"] {
	const old = new Set(wordsOf(saved));
	const telling = new Set([
		...mentionWords(value),
		...wordsOf(value).filter((word) => /\p{N}/u.test(word)),
	]);
	const now = [...new Set(wordsOf(value))].filter((word) => !old.has(word));
	const wanted = now.some((word) => telling.has(word))
		? now.filter((word) => telling.has(word))
		: now;
	// An answer that repeats more of the message than the value: the fact about
	// what the Edit was about says it.
	const [stating] = facts
		.map((fact) => {
			const said = new Set(wordsOf(factWords(fact)));
			return {
				words: wanted.filter((word) => said.has(word)),
				shared: sharedWords(factWords(fact), saved),
			};
		})
		.filter(({ words }) => words.length)
		.sort((a, b) => b.shared - a.shared || b.words.length - a.words.length);
	return (
		stating && {
			lineageId: source.lineageId,
			words: stating.words.map(memoryTextHash),
		}
	);
}

/** Whether a text states the value an Edit was replaced with (`replacementOf`). */
export function statesValue(text: string, words: readonly string[]) {
	const said = new Set(wordsOf(text).map(memoryTextHash));
	return words.length > 0 && words.every((word) => said.has(word));
}

/** Ends the Edits whose own facts the person's Remove of an entry takes away. */
export function endEditsOf(
	tx: Tx,
	bank: Bank,
	accepted: ReadonlyMap<string, AcceptedFact>,
	factIds: ReadonlySet<string>,
) {
	const rows = bank.generation
		? publishedRowsForGeneration(tx, bank.id, bank.epoch, bank.generation)
		: [];
	for (const card of editedCards(tx, bank, accepted, { rows }))
		if (!card.ended && restsOn(card, factIds, rows))
			recordOnEdit(tx, card.action.id, { ended: "remove" });
}

/**
 * The rows of a generation as they read (`withEditedCards`), also those a
 * withdrawal hides, whose words no reader may show, and the cards laid over
 * them. `withdrawn` are facts to read as if they still stood: those a Remove
 * has just taken away.
 */
export function shownRows(
	tx: Tx,
	bank: Bank,
	generation: string,
	options: {
		withdrawn?: ActionIntentRecord["facts"];
		mode?: "memory" | "owner-export";
	} = {},
): { rows: ShownRow[]; cards: EditedCard[] } {
	const rows = publishedRowsForGeneration(tx, bank.id, bank.epoch, generation);
	const accepted = acceptedFacts(tx, bank, new Map(), new Set(), options.mode);
	const sources = new Map(
		[...accepted.values()].map(({ source }) => [source.id, source]),
	);
	for (const { id, text, sourceId } of options.withdrawn ?? []) {
		const source =
			sources.get(sourceId) ??
			tx
				.select()
				.from(memorySourceRevisions)
				.where(eq(memorySourceRevisions.id, sourceId))
				.get();
		if (source && !accepted.has(id))
			accepted.set(id, { id, text, source, saidAt: 0 });
	}
	const cards = editedCards(tx, bank, accepted, { rows });
	return { rows: withEditedCards(rows, cards, accepted), cards };
}
