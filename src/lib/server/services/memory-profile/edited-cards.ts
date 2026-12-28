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
// every reader lays it over the stored rows (`withEditedCards`).
//
// Only an Edit that recorded the entry it was made on has a card
// (`entryFactIds`). The release before cards did not: the facts of its Edits are
// ordinary facts, and nothing is guessed about them.
//
// A newer chat its question found to state a different value for the same thing
// replaces the facts of the Edit it contradicts, for good (`replaced`). The card
// goes on with the others, in their accepted words. Hindsight's own entry over a
// replaced fact may be shown when it rests on what replaced it too and does not
// say the old value alone. What that chat said instead stands on its own line
// until an entry over it says so (`replacementOf`, `statesValue`).
//
// An Edit ends once and for good: by the person's next Edit of the entry, by
// their Remove of it, or when newer chats replaced all of it.

import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
	memoryActions,
	memoryBanks,
	type memoryPublishedRows,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { mentionWords } from "../memory-context/earlier-mention";
import {
	type AcceptedFact,
	type AcknowledgedFact,
	acceptedFacts,
	factWords,
	isTakenIn,
	publishedRowsForGeneration,
	readAcknowledgedFacts,
	readStoredFacts,
	type StoredFact,
} from "./accepted-facts";
import type { ReplacedValue } from "./curation";
import {
	type ActionIntentRecord,
	parseActionIntent,
	type Replacement,
} from "./curation-intent";
import { memorySaidAt, memorySourcePredecessors } from "./curation-lineage";
import { memoryTextHash } from "./revisions";
import { standsIn, tellingWords, tellsAll, wordsOf } from "./telling-words";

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
	/** Those of the entry it does not state, or not for sure: they are shown beside it. */
	beside: AcceptedFact[];
	/** All of the entry that the Edit left as it was, whatever its words state. */
	entry: string[];
	/** The accepted facts of older chats that state what it corrected. */
	overruled: string[];
	/** Those of its facts a newer chat stated otherwise. */
	replaced: ReplacedFact[];
	ended: EditEnd | null;
	/** Every fact it has, under the id it has now, as it is to be recorded. */
	facts: RecordedFact[];
	/** Whether a chat learned again has some of them under other ids. */
	moved: boolean;
}

/** A fact of an Edit that is no longer so. */
export interface ReplacedFact {
	by: Replacement;
	/** The accepted facts that still state it. */
	factIds: string[];
	/** The accepted facts of the newer chat that state the new value. */
	newerIds: string[];
	/** The ids it has among the card's `facts`. */
	recordedIds: string[];
}

/** A fact as an Edit recorded it. */
type RecordedFact = NonNullable<ActionIntentRecord["rebuiltFacts"]>[number];
type ReplacedRecord = RecordedFact & { replaced: Replacement };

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
 * Whether the words an Edit stored, before it and after, may still be read: they
 * can repeat what a chat said that was deleted since, or what a Remove took. So
 * every chat they may be from has to stand, also that of a fact the entry only
 * may have said (`besideFacts`).
 */
function originsOf(tx: Tx, bank: Bank, staged: ReadonlySet<string>) {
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
	const sourceStands = (id: string) =>
		sources().some((source) => source.id === id || repeats(source, id));
	const stands = (fact: { id: string; sourceId: string }) =>
		!removed.has(fact.id) && sourceStands(fact.sourceId);
	const originsStand = (intent: ActionIntentRecord, factIds: string[]) =>
		(intent.resultOriginSourceIds ?? intent.sourceIds).every(sourceStands) &&
		!factIds.some((id) => removed.has(id)) &&
		(intent.besideFacts ?? []).every(stands);
	return { sources, repeats, stands, originsStand };
}

/**
 * The accepted Edits of a bank as cards. `pending` is an Edit judged or
 * published now, before its acceptance is recorded: it counts as accepted, and
 * ends the cards it edits.
 */
export function editedCards(
	tx: Tx,
	bank: Bank,
	accepted: ReadonlyMap<string, AcceptedFact>,
	options: {
		pending?: { actionId: string; intent: ActionIntentRecord };
		staged?: ReadonlySet<string>;
	} = {},
): EditedCard[] {
	const { pending, staged = new Set<string>() } = options;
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
	const {
		sources,
		repeats,
		originsStand: mayBeRead,
	} = originsOf(tx, bank, staged);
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
	): Resolved => {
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
		if (!said) return { facts: [], learned: now };
		// What the chat had said besides, in these very words, is not this one.
		const news = now.filter(
			(other) =>
				!said.some((fact) => fact.id !== id && fact.text === other.text),
		);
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
			learned: news,
			standsBy: {
				id: stoodForId(id),
				text,
				source,
				saidAt: memorySaidAt(tx, source).getTime(),
			},
		};
	};
	/** What states a replaced fact still, also once its chat was learned again. */
	const tellingStill = (fact: ReplacedRecord, group: RecordedFact[]) => {
		const { facts, learned = [] } = resolve(fact, group);
		const now = accepted.get(fact.id);
		return new Map(
			[
				...facts,
				...[...learned, ...(now ? [now] : [])].filter((other) =>
					statesValue(factWords(other), fact.replaced.old),
				),
			].map((other) => [other.id, other]),
		);
	};
	/** The accepted facts that state what replaced one. */
	const newerThan = ({ lineageId, words }: Replacement) =>
		[...accepted.values()].flatMap((fact) =>
			fact.source.lineageId === lineageId &&
			(!words.length || statesValue(factWords(fact), words))
				? [fact.id]
				: [],
		);
	const cards = actions.flatMap((action): EditedCard[] => {
		const intent =
			action.id === pending?.actionId ? pending.intent : readableIntent(action);
		if (!intent?.entryFactIds) return [];
		const recorded = editFacts(intent);
		const all = [...recorded.own, ...recorded.replaced];
		const replaced = recorded.replaced.map((fact) => ({
			fact,
			found: tellingStill(fact, all),
		}));
		// A build that recorded only that a chat ended it: what of it the chat
		// replaced is not known, and nothing is left out for a guess.
		const own = resolveAll(
			intent.ended?.by === "chat" ? [] : recorded.own,
			all,
			resolve,
		);
		const [stated, unsaid, unclear] = (["yes", "no", undefined] as const).map(
			(said) =>
				resolveAll(
					recorded.covered.filter((fact) => fact.said === said),
					recorded.covered,
					resolve,
				),
		);
		// Learned again in other words, a fact may say more than the card.
		const statedTexts = new Set(
			recorded.covered.flatMap(({ said, text }) =>
				said === "yes" ? [text] : [],
			),
		);
		const left = {
			found: [...stated.found, ...unsaid.found, ...unclear.found],
			now: [
				...stated.now.map((fact) =>
					statedTexts.has(fact.text) ? fact : { ...fact, said: undefined },
				),
				...unsaid.now,
				...unclear.now,
			],
			moved: stated.moved || unsaid.moved || unclear.moved,
		};
		const saidIds = new Set(
			left.now.flatMap(({ id, said }) => (said === "yes" ? [id] : [])),
		);
		// A card always stands on something of its chat, until it ended.
		if (!own.found.length && !intent.ended) own.found = own.standsBy;
		const ownIds = new Set(own.found.map(({ id }) => id));
		const originsStand = mayBeRead(intent, [
			...intent.entryFactIds,
			...[...all, ...recorded.covered].map(({ id }) => id),
		]);
		// Also when one it may say is gone: its words could still tell it.
		const whole =
			!own.missing && !stated.missing && !unclear.missing && !replaced.length;
		const words = whole
			? (action.text ?? "")
			: own.found.map(factWords).filter(Boolean).join("; ");
		const card: EditedCard = {
			action,
			intent,
			editedAt: action.createdAt.getTime(),
			words,
			whole,
			originsStand,
			before: (originsStand && intent.before) || undefined,
			own: own.found,
			covered: left.found.filter(
				({ id }) => saidIds.has(id) && !ownIds.has(id),
			),
			beside: left.found.filter(
				({ id }) => !saidIds.has(id) && !ownIds.has(id),
			),
			entry: left.found.map(({ id }) => id),
			overruled: overruledNow(tx, intent, accepted, repeats),
			replaced: replaced.map(({ fact, found }) => ({
				by: fact.replaced,
				factIds: [...found.keys()],
				newerIds: newerThan(fact.replaced),
				recordedIds: found.size ? [...found.keys()] : [fact.id],
			})),
			ended: intent.ended?.by ?? null,
			facts: [
				...own.now,
				...replaced.flatMap(({ fact, found }) =>
					found.size
						? [...found.values()].map(({ id, text, source }) => ({
								...fact,
								id,
								text,
								sourceId: source.id,
							}))
						: [fact],
				),
				...left.now,
			],
			moved:
				own.moved ||
				left.moved ||
				replaced.some(
					({ fact, found }) => found.size > 0 && !found.has(fact.id),
				),
		};
		return [card];
	});
	dropRestated(cards);
	// The person's next Edit can be made on what is left of a replaced fact. Its
	// own words do not say the rest, so what stands in for them must not either.
	const outdated = new Set(
		cards.flatMap(({ replaced }) => replaced.flatMap(({ factIds }) => factIds)),
	);
	// Nor is it on another card of theirs, which left it as it was: that speaks
	// in its own facts' words then, and what else it says has lines of its own.
	for (const card of cards) {
		const mayTell = card.facts.some(
			({ id, covered, said }) => covered && said !== "no" && outdated.has(id),
		);
		if (mayTell) card.whole = false;
		if (mayTell || (!card.whole && card.own.some(({ id }) => outdated.has(id))))
			card.words = card.own
				.filter(({ id }) => !outdated.has(id))
				.map(factWords)
				.filter(Boolean)
				.join("; ");
	}
	// Recorded when the next Edit is accepted, so only one judged now has still
	// to say it.
	if (pending)
		for (const card of cards)
			if (
				!card.ended &&
				card.action.id !== pending.actionId &&
				restsOn(card, pending.intent.entryFactIds ?? [])
			)
				card.ended = "edit";
	return cards;
}

/**
 * The person's newest text is the newest word on a fact: once a later Edit
 * changed it or recorded that its text says it, what replaced it in an earlier
 * one counts no more. An Edit that is unclear about it, or that stands on nothing
 * since its chat is gone, says nothing, so there the old value stays away. A
 * Remove took of the facts what the card said; what it left has a line of its
 * own. Where the later Edit's own word for the same value was replaced since, the
 * fact tells an old value again, by what replaced that.
 */
function dropRestated(cards: EditedCard[]) {
	/** The last Edit that knew each fact, and whether it says it. */
	const newest = new Map<string, { by: EditedCard; says: boolean }>();
	for (const card of cards.toReversed()) {
		const replaced: ReplacedFact[] = [];
		for (const old of card.replaced) {
			const factIds = old.factIds.filter((id) => !newest.get(id)?.says);
			for (const id of old.factIds) {
				const later = newest.get(id);
				if (!later?.says) continue;
				for (const now of later.by.replaced)
					if (
						!now.factIds.includes(id) &&
						now.by.old.some((word) => old.by.old.includes(word))
					)
						now.factIds.push(id);
			}
			if (factIds.length || !old.factIds.length)
				replaced.push({ ...old, factIds });
		}
		card.replaced = replaced;
		const stands =
			card.ended === "remove" ||
			card.own.length > 0 ||
			card.replaced.some((fact) => fact.factIds.length);
		for (const { id, covered, said } of card.facts)
			if (!newest.has(id))
				newest.set(id, {
					by: card,
					says: stands && (!covered || said === "yes"),
				});
	}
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

/**
 * Whether words speak against what the judge answered of a fact, that a text
 * says it or that it does not: they have no telling word in common, or they
 * have one. The answer is then as good as none: a text that says a part of a
 * fact must not go on saying it once the fact is gone.
 */
export function isDoubtful(text: string, fact: string, isSaid: boolean) {
	const telling = tellingWords(fact);
	return !telling.length || telling.some(standsIn(text)) !== isSaid;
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

/** What became of a fact of an Edit (`resolve` in `editedCards`). */
interface Resolved {
	facts: AcceptedFact[];
	standsBy?: AcceptedFact;
	/** All its chat says now, once it was learned again. */
	learned?: AcceptedFact[];
}

/** What became of these, `group` being all their chats had said for the Edit. */
function resolveAll(
	recorded: RecordedFact[],
	group: RecordedFact[],
	resolve: (fact: RecordedFact, group: RecordedFact[]) => Resolved,
) {
	const found = new Map<string, AcceptedFact>();
	const standsBy: AcceptedFact[] = [];
	const now = new Map<string, RecordedFact>();
	let missing = false;
	let moved = false;
	for (const fact of recorded) {
		const is = resolve(fact, group);
		for (const other of is.facts) {
			const { id, text, source } = other;
			found.set(id, other);
			now.set(id, { ...fact, id, text, sourceId: source.id });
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

/**
 * Whether a card's own facts, as recorded or as they are now, are among these.
 * One that has a line of its own too is that line's, while the card has others.
 */
function restsOn(card: EditedCard, factIds: Iterable<string>) {
	const ids = new Set(factIds);
	const recorded = editFacts(card.intent).own;
	const shared = new Set(
		[...card.facts, ...recorded].flatMap((fact) =>
			fact.shared ? [fact.id] : [],
		),
	);
	const own = [...card.own, ...recorded];
	const alone = own.filter(({ id }) => !shared.has(id));
	return (alone.length ? alone : own).some(({ id }) => ids.has(id));
}

/** A card's row id when the one it had is taken by an entry of its own. */
export const cardRowId = (actionId: string) => `edit:${actionId}`;

/**
 * The facts an Edit left as its own, and those of the entry it left as they
 * were (`covered`), as recorded. Hindsight can file a fact under an entry that
 * never says it, so the judge was asked, with the Edit's plan, which of them the
 * saved text says (`said`). One it does not clearly say stays an ordinary fact
 * and is shown, since a doubled line is better than a missing one. An Edit that
 * only took something away, or only worded the entry anew, has for its own what
 * the saved text still says of it.
 */
export function editFacts(intent: ActionIntentRecord): {
	own: RecordedFact[];
	covered: RecordedFact[];
	replaced: ReplacedRecord[];
} {
	if (intent.rebuiltFacts)
		return {
			own: intent.rebuiltFacts.filter(
				({ covered, replaced }) => !covered && !replaced,
			),
			covered: intent.rebuiltFacts.filter(({ covered }) => covered),
			replaced: intent.rebuiltFacts.filter(
				(fact): fact is ReplacedRecord => !!fact.replaced,
			),
		};
	const before = new Map(intent.facts.map((fact) => [fact.id, fact]));
	const entry = new Set(intent.entryFactIds);
	const left = (intent.proposal ?? [])
		.filter(({ id, text }) => entry.has(id) && text.trim())
		.map(({ id, text }) => ({ id, text, sourceId: before.get(id)?.sourceId }));
	const isUnchanged = ({ id, text }: RecordedFact) =>
		before.get(id)?.text === text;
	const made: RecordedFact[] = [
		...(intent.nativeFacts ?? []).map(({ id, text }) => ({
			id,
			text,
			sourceId: intent.addedSourceId,
		})),
		...left.filter((fact) => !isUnchanged(fact)),
	];
	const { said = [], unsaid = [] } = intent.statedFacts ?? {};
	const isStated = (id: string) =>
		said.includes(id) ? "yes" : unsaid.includes(id) ? "no" : undefined;
	const proposed = new Map(intent.proposal?.map(({ id, text }) => [id, text]));
	const beside = (intent.besideFacts ?? [])
		.map((fact) => ({ ...fact, text: proposed.get(fact.id) ?? fact.text }))
		.filter(({ id, text }) => !entry.has(id) && text.trim());
	// An Edit that only takes away or words anew has for its own what it still
	// says, or else what it may say, and only if it says nothing of the entry all
	// it was made on.
	const stated = left.filter(({ id }) => isStated(id) === "yes");
	const mayStand = left.filter(({ id }) => isStated(id) !== "no");
	const own = [made, stated, mayStand].find((facts) => facts.length) ?? left;
	const shared = new Set(intent.sharedFactIds);
	return {
		// What the Edit left as it was, the judge was asked about (`said`).
		own: own.map((fact) =>
			shared.has(fact.id) && !isUnchanged(fact)
				? { ...fact, shared: true as const }
				: fact,
		),
		covered: [...left.filter((fact) => !own.includes(fact)), ...beside].map(
			(fact) => ({ ...fact, covered: true as const, said: isStated(fact.id) }),
		),
		replaced: [],
	};
}

/**
 * The facts a standing Edit of the bank has for its own, by their recorded ids,
 * and not taken away since. What is left out because an observation joined it
 * with something the person took away never takes these along: no observation
 * that holds one is shown, only the person's words. `pendingId` is the Edit
 * being judged and published now, which is to stand as well.
 */
export function factsOfStandingEdits(
	tx: Tx,
	bank: Pick<Bank, "id" | "userId" | "epoch">,
	pendingId?: string,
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
					or(
						sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted'`,
						pendingId ? eq(memoryActions.id, pendingId) : undefined,
					),
					sql`json_extract(${memoryActions.intentJson}, '$.ended') is null`,
				),
			)
			.all()
			.flatMap((action) => {
				const intent = readableIntent(action);
				return intent?.entryFactIds
					? editFacts(intent).own.map(({ id }) => id)
					: [];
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

/**
 * The facts that say less than they once did, and the words an Edit or a Remove
 * took of them, where those are known: a Remove keeps none. An observation made
 * of one before may still say them, and Hindsight does not have to word it anew,
 * so such a fact speaks in its own accepted words. Once a newer chat replaced
 * the fact as well, an entry over both may tell it (`isRetold`).
 */
export function partlyTakenFacts(
	tx: Tx,
	bank: Pick<Bank, "id" | "epoch">,
	accepted: ReadonlyMap<string, AcceptedFact>,
): ReadonlyMap<string, readonly string[] | null> {
	const taken = new Map<string, readonly string[] | null>();
	for (const { id, hash, action } of tx
		.select({
			id: memoryRevocations.nativeFactId,
			hash: memoryRevocations.nativeTextHash,
			action: memoryActions,
		})
		.from(memoryRevocations)
		.leftJoin(memoryActions, eq(memoryActions.id, memoryRevocations.actionId))
		.where(
			and(
				eq(memoryRevocations.bankId, bank.id),
				eq(memoryRevocations.epoch, bank.epoch),
				isNotNull(memoryRevocations.nativeTextHash),
			),
		)
		.all()) {
		const text = id && accepted.get(id)?.text;
		if (!text || memoryTextHash(text) === hash) continue;
		const before =
			action?.kind === "edit"
				? readableIntent(action)?.facts.find(
						(fact) => fact.id === id && memoryTextHash(fact.text) === hash,
					)
				: undefined;
		const words = before ? wordsOfItsOwn(before.text, text) : [];
		const known = taken.get(id);
		taken.set(
			id,
			words.length && known !== null ? [...(known ?? []), ...words] : null,
		);
	}
	return taken;
}

/**
 * Whether an entry over a partly taken fact tells what a newer chat made of it:
 * it rests on that chat too, and says none of the words the person took away.
 */
export function isRetold(
	cards: readonly EditedCard[],
	id: string,
	taken: readonly string[] | null,
	factIds: readonly string[],
	text: string,
) {
	return (
		!!taken?.length &&
		!taken.some(standsIn(text)) &&
		cards.some(({ replaced }) =>
			replaced.some(
				(fact) =>
					fact.factIds.includes(id) &&
					fact.newerIds.some((newer) => factIds.includes(newer)),
			),
		)
	);
}

/**
 * The facts of an Edit another line had rested on, which say more than their cards.
 * The person changed one entry: what the page said of such a fact besides has to
 * stay there. The fact says it in the words the Edit left of it, for any other
 * could still tell what the person took away.
 */
function saidBesides(
	{ ended, facts, own }: EditedCard,
	cards: readonly EditedCard[],
) {
	if (ended) return [];
	const shared = new Set(
		facts.flatMap((fact) =>
			fact.shared && !fact.covered && !fact.replaced ? [fact.id] : [],
		),
	);
	return own.filter(
		(fact) =>
			shared.has(fact.id) &&
			!cards.some(
				(card) =>
					!card.ended &&
					card.own.some(({ id }) => id === fact.id) &&
					tellsAll(card.words, factWords(fact)),
			),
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
	const replaced = new Map<string, ReplacedFact[]>();
	/** Own facts of a card that say more than it does, by the words left of them. */
	const besides = new Map<string, string>();
	/** What the edited entries held, their Edits standing. */
	const within = new Set<string>();
	for (const card of cards) {
		if (!card.ended && card.own.length)
			for (const id of card.entry) within.add(id);
		for (const id of card.overruled) hidden.add(id);
		for (const fact of card.replaced)
			for (const id of fact.factIds)
				replaced.set(id, [...(replaced.get(id) ?? []), fact]);
		// What the person's next Edit left of an entry is that Edit's to state.
		if (card.ended === "edit") continue;
		for (const { id } of card.own) {
			if (card.ended) hidden.add(id);
			else own.set(id, card);
		}
		for (const fact of saidBesides(card, cards))
			besides.set(fact.id, factWords(fact));
		const states = !card.ended && card.whole && card.own.length > 0;
		for (const { id } of card.covered)
			if (states) covered.add(id);
			else uncovered.add(id);
	}
	const standing = cards.filter(
		(card) => !card.ended && card.own.length > 0 && card.words,
	);
	for (const id of [...own.keys(), ...hidden, ...replaced.keys()])
		covered.delete(id);
	for (const id of [...hidden, ...replaced.keys()]) besides.delete(id);
	/** Whether an entry over a replaced fact may say the old value as if it held. */
	const isOutdated = (factIds: readonly string[], text: string) =>
		factIds
			.flatMap((id) => replaced.get(id) ?? [])
			.some(
				({ by, newerIds }) =>
					!newerIds.some((id) => factIds.includes(id)) ||
					(statesValue(text, by.old) && !statesValue(text, by.words)),
			);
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
		of(
			factIds: readonly string[],
			text: string,
		): "shown" | "left_out" | "covered" {
			if (factIds.length === 1 && besides.get(factIds[0]) === text)
				return "shown";
			if (
				factIds.some((id) => own.has(id) || hidden.has(id)) ||
				isOutdated(factIds, text)
			)
				return "left_out";
			// What Hindsight makes of an edited entry's facts alone is that entry
			// again. The card is it now, and what that does not say has a line of its
			// own: an entry over several facts need not say each.
			return factIds.every((id) => within.has(id)) &&
				(factIds.length > 1 || factIds.some((id) => covered.has(id)))
				? "covered"
				: "shown";
		},
		/** Whether a fact may stand on the page by itself. */
		isFree: (id: string) =>
			besides.has(id) ||
			(!own.has(id) &&
				!hidden.has(id) &&
				!covered.has(id) &&
				!replaced.has(id)),
	};
}

/** A row as a reader gets it. `nativeText` is the shown text on a card. */
export type ShownRow = Row & {
	/** The Edit whose card this is. */
	editActionId?: string;
	/** The facts a card states besides those under it. */
	covered?: AcknowledgedFact[];
	/** Those of its entry it does not state, or not for sure: other lines do. */
	beside?: ActionIntentRecord["facts"];
	/** What a chat stands for under a card without a fact of its own that says it. */
	stoodFor?: ActionIntentRecord["facts"];
};

/**
 * Stored rows as the page shows them: each card in the words its Edit has now,
 * whatever the row says, and nothing Hindsight made of a card's facts. A row
 * that joined them with others (as the release before publishes) gives way to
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
		const verdict = edit ? "left_out" : rule.of(ids, row.text);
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
			beside: card.beside.map(({ id, text, source }) => ({
				id,
				text,
				sourceId: source.id,
			})),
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
	change: Pick<ActionIntentRecord, "overruledFacts" | "rebuiltFacts"> & {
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
				...(change.rebuiltFacts && { rebuiltFacts: change.rebuiltFacts }),
				...(change.ended &&
					!intent.ended && {
						ended: { by: change.ended, at: Date.now() },
					}),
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

/** The words a value has and another text has not: the telling ones, if any is. */
function wordsOfItsOwn(value: string, other: string) {
	const shared = new Set(wordsOf(other));
	const telling = new Set(tellingWords(value));
	const words = [...new Set(wordsOf(value))].filter(
		(word) => !shared.has(word),
	);
	return words.some((word) => telling.has(word))
		? words.filter((word) => telling.has(word))
		: words;
}

/**
 * What an Edit remembers of the newer chat that replaced a fact of it, `saved`:
 * the words by which that chat's fact states the new value (none when no fact of
 * it does in a word of the judge's), and those by which `saved` stated the old
 * one. Nothing unless `saved` has every word that tells the old value from the
 * new: the answer is about another fact.
 */
export function replacementOf(
	value: ReplacedValue,
	saved: string,
	source: Pick<AcceptedFact["source"], "lineageId">,
	facts: readonly AcceptedFact[],
): Replacement | undefined {
	const savedWords = new Set(wordsOf(saved));
	const old = wordsOfItsOwn(value.saved, value.now);
	const telling = old.length ? old : wordsOf(value.saved);
	if (!telling.length || !telling.every((word) => savedWords.has(word)))
		return undefined;
	const wanted = wordsOfItsOwn(value.now, saved);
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
	return {
		lineageId: source.lineageId,
		words: (stating?.words ?? []).map(memoryTextHash),
		old: old.map(memoryTextHash),
	};
}

/** What to record of an Edit whose own facts, by the ids its card has, were replaced. */
export function withReplaced(
	{ facts, own }: EditedCard,
	found: ReadonlyMap<string, Replacement>,
) {
	return {
		facts: facts.map((fact) => {
			const replaced = fact.covered
				? undefined
				: (found.get(fact.id) ?? found.get(stoodForId(fact.id)));
			return replaced ? { ...fact, replaced } : fact;
		}),
		isAll: own.every(({ id }) => found.has(id)),
	};
}

/**
 * The accepted facts beside an Edit that one of these entries holds at most
 * without saying it, and that have to say it themselves, each group being one:
 * what replaced a fact of the Edit, what nobody can tell whether its text says,
 * and what another line said of a fact it changed (`saidBesides`). A person who
 * removes the card must see that this is still remembered.
 */
export function unsaidFacts(
	cards: readonly EditedCard[],
	entries: ReadonlyArray<{ factIds: readonly string[]; text: string }>,
) {
	const isSaid = (ids: readonly string[], states: (text: string) => boolean) =>
		entries.some(
			({ factIds, text }) =>
				ids.some((id) => factIds.includes(id)) && states(text),
		);
	return cards.flatMap((card) => {
		const { replaced, ended, own, facts } = card;
		return [
			...replaced.flatMap(({ by, newerIds }) =>
				by.words.length > 0 &&
				newerIds.length > 0 &&
				!isSaid(newerIds, (text) => statesValue(text, by.words))
					? [newerIds]
					: [],
			),
			...(!ended && own.length ? facts : []).flatMap(
				({ id, text, covered, said }) =>
					covered && !said && !isSaid([id], (entry) => tellsAll(entry, text))
						? [[id]]
						: [],
			),
			...saidBesides(card, cards).flatMap((fact) =>
				isSaid([fact.id], (entry) => entry === factWords(fact))
					? []
					: [[fact.id]],
			),
		];
	});
}

/** Whether a text states the value these words tell (`replacementOf`). */
function statesValue(text: string, words: readonly string[]) {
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
	for (const card of editedCards(tx, bank, accepted))
		if (!card.ended && restsOn(card, factIds))
			recordOnEdit(tx, card.action.id, { ended: "remove" });
}

/**
 * What these Edits still say, for a question to the judge. The text a person
 * saved can repeat a chat they deleted since, which is told no one: then it is
 * the words of the Edit's own facts that stand, as on the page. So it is for an
 * Edit without a card too (`entryFactIds`), since nobody can tell.
 */
export function wordsOfEdits(
	tx: Tx,
	bankId: string,
	edits: Array<{ action: Action; intent: ActionIntentRecord }>,
): string[] {
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, bankId))
		.get();
	if (!bank || !edits.length) return [];
	const accepted = acceptedFacts(tx, bank, new Map(), new Set());
	const cards = new Map(
		editedCards(tx, bank, accepted).map((card) => [card.action.id, card]),
	);
	return edits.flatMap(({ action, intent }) => {
		const card = cards.get(action.id);
		if (card) return card.words ? [card.words] : [];
		return ownWords(intent, accepted);
	});
}

/**
 * An accepted Edit in the words a question may name it by: its saved ones while
 * every fact that may be behind them stands, else what it was made of and made,
 * without what only the gone fact said. A gone fact the entry was sure to say
 * keeps the Edit out of the question altogether.
 */
export function askedWords(
	tx: Tx,
	bank: Bank,
	action: Action,
	intent: ActionIntentRecord,
	plan: NonNullable<ActionIntentRecord["plan"]>,
) {
	const { stands } = originsOf(tx, bank, new Set());
	const gone = (intent.besideFacts ?? []).filter((fact) => !stands(fact));
	if (!gone.length)
		return { before: intent.before, after: action.text ?? "", intent: plan };
	const entry = new Set(intent.entryFactIds);
	const isEntry = ({ id }: { id: string }) => entry.has(id);
	const before = intent.facts.filter(isEntry).map(factWords);
	const after = [
		...(intent.proposal ?? []).filter(isEntry),
		...(intent.nativeFacts ?? []),
	].map(factWords);
	const kept = standsIn([...before, ...after].join(" "));
	const taken = gone
		.flatMap((fact) => tellingWords(factWords(fact)))
		.filter((word) => !kept(word));
	const isFree = (part: string) => !taken.some(standsIn(part));
	return {
		before: before.join("; "),
		after: after.filter(Boolean).join("; "),
		intent: {
			forget: plan.forget.filter(isFree),
			replace: plan.replace.filter(isFree),
			preserve: plan.preserve.filter(isFree),
		},
	};
}

/** What an Edit without a card still says: what it added or changed. */
function ownWords(
	intent: ActionIntentRecord,
	accepted: ReadonlyMap<string, AcceptedFact>,
) {
	const before = new Map(intent.facts.map(({ id, text }) => [id, text]));
	return [...(intent.nativeFacts ?? []), ...(intent.proposal ?? [])].flatMap(
		({ id, text }) => {
			const fact = accepted.get(id);
			return fact && before.get(id) !== text ? [factWords(fact)] : [];
		},
	);
}

/**
 * An action as its entry's history may tell it, on the detail page and in the
 * owner's export alike. An Edit made before cards has none, so its stored words
 * are read only while all it was made on stands.
 */
export function toldInHistory(
	tx: Tx,
	bank: Bank,
	{ accepted, cards }: Pick<ReturnType<typeof shownRows>, "accepted" | "cards">,
) {
	const byAction = new Map(cards.map((card) => [card.action.id, card]));
	const { originsStand } = originsOf(tx, bank, new Set());
	return (action: Action): Action => {
		const card = byAction.get(action.id);
		if (card)
			return {
				...action,
				text: card.ended && card.originsStand ? action.text : card.words,
				previousText: card.originsStand ? action.previousText : null,
			};
		if (action.kind !== "edit") return action;
		const intent = readableIntent(action);
		if (
			intent &&
			originsStand(intent, [
				...intent.facts.map(({ id }) => id),
				...(intent.nativeFacts ?? []).map(({ id }) => id),
			])
		)
			return action;
		return {
			...action,
			text: intent ? ownWords(intent, accepted).join("; ") || null : null,
			previousText: null,
		};
	};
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
): {
	rows: ShownRow[];
	cards: EditedCard[];
	accepted: ReadonlyMap<string, AcceptedFact>;
} {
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
	const cards = editedCards(tx, bank, accepted);
	return { rows: withEditedCards(rows, cards, accepted), cards, accepted };
}
