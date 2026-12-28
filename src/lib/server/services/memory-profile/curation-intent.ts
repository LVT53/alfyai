import type { MemoryAction } from "$lib/memory-types";
import type { Tx } from "../jobs/types";
import type { EditedFact } from "./curation";
import type { RepairPlan } from "./dependency-plan";
import { isJsonRecord } from "./internal-json";
import { parseMemoryAction } from "./memory-request";

/**
 * What a newer chat replaced a fact of an Edit with: the chat, and the words by
 * which it states the new value and the fact the old one. Hashed, as the chat
 * may be deleted.
 */
export interface Replacement {
	lineageId: string;
	words: string[];
	old: string[];
}

export interface ActionIntentRecord {
	request: MemoryAction;
	revision?: number;
	/** Local replay of an earlier accepted action, with the original ledger ordering. */
	replayOriginActionId?: string;
	replayOrder?: number;
	/** Local corrected facts already identified by the bounded replay check. */
	replayFactDates?: Array<{ id: string; sourceId: string; textHash: string }>;
	dependencyRepair?: RepairPlan;
	outcome?: "accepted" | "rejected";
	originConversationId?: string;
	before: string;
	sourceIds: string[];
	facts: Array<{ id: string; text: string; sourceId: string }>;
	/**
	 * A Remove's targeted facts and every fact that shared a published row
	 * with one of them when the person asked: what stays left out if the
	 * Remove ends unapplied after its native write (`excludedNativeEvidence`).
	 */
	familyFactIds?: string[];
	/**
	 * A changed resend refused for good: the facts of the chats it carried
	 * that its refusal excludes the way a Remove excludes its facts, recorded
	 * once with the `rejected` outcome (`excludeRefusedSourceEdit`) and read by
	 * `excludedNativeEvidence`. Empty when the edit only added sentences;
	 * absent on an edit refused and put back before this rule, which excludes
	 * nothing later.
	 */
	excludedFactIds?: string[];
	plan?: { forget: string[]; replace: string[]; preserve: string[] };
	removalOnly?: boolean;
	/** A settled Remove kept its provenance, IDs and hashes, but no text to replay semantically. */
	redactedRemoval?: boolean;
	removedBefore?: { hash: string; length: number };
	removedPhrases?: Array<{ hash: string; length: number }>;
	omissionEarlierFingerprint?: string;
	proposal?: Array<{ id: string; text: string }>;
	resultGeneration?: string;
	resultSupport?: string;
	resultPresentation?: string;
	resultOriginSourceIds?: string[];
	previousResultActionId?: string;
	addedSourceId?: string;
	/**
	 * How an accepted Edit stands with what is shown (`edited-cards.ts`): the
	 * facts of the entry the person edited; the facts a rebuild of one of its
	 * chats wrote for it, each with the chat it replaces; the facts of older
	 * chats found to state what it corrected, each with its chat; and how it
	 * ended, once it did.
	 */
	entryFactIds?: string[];
	/**
	 * Of the facts of that entry, what the text the person saved says in full and
	 * what it says nothing of, by id, as the judge answered when it was planned.
	 * One in neither list is unclear.
	 */
	statedFacts?: { said: string[]; unsaid: string[] };
	/**
	 * What the page showed beside the card this Edit was made on, of the entry
	 * that card had come from. The Edit does not change it, but is asked about it
	 * too: its text may say it, and Hindsight may still have it in that entry.
	 */
	besideFacts?: ActionIntentRecord["facts"];
	/**
	 * Those of the entry's facts that another line of the page rested on too: what
	 * the Edit leaves of one it changes is not only its card's to say (`cardRule`).
	 */
	sharedFactIds?: string[];
	/** Of the facts this action read, those Hindsight no longer held. */
	lostFactIds?: string[];
	/**
	 * Once a chat of the Edit was learned again, or a newer one replaced part of
	 * it: all the facts it stands on now, those it left as they were (`covered`,
	 * with `said` as in `statedFacts`) and those that are no longer so
	 * (`replaced`), in place of those it recorded.
	 */
	rebuiltFacts?: Array<{
		id: string;
		text: string;
		sourceId?: string;
		covered?: true;
		said?: "yes" | "no";
		/** As in `sharedFactIds`. */
		shared?: true;
		replaced?: Replacement;
	}>;
	overruledFacts?: Array<{ id: string; sourceId: string; textHash: string }>;
	ended?: { by: "edit" | "remove" | "chat"; at: number };
	nativeFacts?: EditedFact[];
	/** A possibly submitted, one-time targeted consolidation retry. */
	observationResetFactId?: string;
	rejectionCode?: string;
	rollbackPending?: boolean;
	/**
	 * It is being ended another way (`action-way-out.ts`), and Hindsight may
	 * already have lost what it touched: every chat to be learned again. Written
	 * before the first is deleted, and gone only once each is recorded to be
	 * learned, so nothing that stops the job in between forgets one. `cleared`:
	 * Hindsight holds nothing of them any more, so it still owes them and holds
	 * nobody's publication (`assertCurationPublication`).
	 */
	wayOut?: { begun: true; sourceIds?: string[]; cleared?: true };
	/**
	 * A per-chat forget step for an approved unlocated removal (migration.ts):
	 * the chat revisions whose native facts it began to edit, those whose
	 * latest edit then passed the final review, and for each edited revision
	 * the facts it had before the edit and the facts the edit was to leave.
	 */
	meaningCheck?: {
		started: string[];
		checked: string[];
		edits?: Array<{
			sourceId: string;
			baseline: Array<{ id: string; text: string; sourceId: string }>;
			proposal: Array<{ id: string; text: string }>;
		}>;
	};
}

function isStatedFacts(value: unknown) {
	return (
		isJsonRecord(value) &&
		[value.said, value.unsaid].every(
			(ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string"),
		)
	);
}

function isReplacement(value: unknown) {
	return (
		isJsonRecord(value) &&
		typeof value.lineageId === "string" &&
		[value.words, value.old].every(
			(words) =>
				Array.isArray(words) && words.every((word) => typeof word === "string"),
		)
	);
}

function validMeaningCheck(value: unknown) {
	const facts = (list: unknown, owned: boolean) =>
		Array.isArray(list) &&
		list.every(
			(fact) =>
				isJsonRecord(fact) &&
				typeof fact.id === "string" &&
				typeof fact.text === "string" &&
				(!owned || typeof fact.sourceId === "string"),
		);
	return (
		isJsonRecord(value) &&
		[value.started, value.checked].every(
			(ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string"),
		) &&
		(value.edits === undefined ||
			(Array.isArray(value.edits) &&
				value.edits.every(
					(edit) =>
						isJsonRecord(edit) &&
						typeof edit.sourceId === "string" &&
						facts(edit.baseline, true) &&
						facts(edit.proposal, false),
				)))
	);
}

function isRemovalReceipt(
	value: unknown,
): value is { hash: string; length: number } {
	return (
		isJsonRecord(value) &&
		typeof value.hash === "string" &&
		/^[0-9a-f]{64}$/.test(value.hash) &&
		typeof value.length === "number" &&
		Number.isInteger(value.length) &&
		value.length > 0
	);
}

export function parseActionIntent(json: string | null): ActionIntentRecord {
	if (!json) throw Error("memory_action_corrupt");
	const value: unknown = JSON.parse(json);
	if (
		!isJsonRecord(value) ||
		typeof value.before !== "string" ||
		(value.redactedRemoval !== undefined &&
			typeof value.redactedRemoval !== "boolean") ||
		(value.removedBefore !== undefined &&
			!isRemovalReceipt(value.removedBefore)) ||
		(value.removedPhrases !== undefined &&
			(!Array.isArray(value.removedPhrases) ||
				!value.removedPhrases.every(isRemovalReceipt))) ||
		!Array.isArray(value.sourceIds) ||
		value.sourceIds.some((x) => typeof x !== "string") ||
		!Array.isArray(value.facts) ||
		value.facts.some(
			(f) =>
				!isJsonRecord(f) ||
				typeof f.id !== "string" ||
				typeof f.text !== "string" ||
				typeof f.sourceId !== "string",
		) ||
		(value.replayFactDates !== undefined &&
			(!Array.isArray(value.replayFactDates) ||
				value.replayFactDates.some(
					(fact) =>
						!isJsonRecord(fact) ||
						typeof fact.id !== "string" ||
						typeof fact.sourceId !== "string" ||
						typeof fact.textHash !== "string",
				))) ||
		(value.observationResetFactId !== undefined &&
			(typeof value.observationResetFactId !== "string" ||
				!value.observationResetFactId)) ||
		(value.omissionEarlierFingerprint !== undefined &&
			typeof value.omissionEarlierFingerprint !== "string") ||
		(value.familyFactIds !== undefined &&
			(!Array.isArray(value.familyFactIds) ||
				value.familyFactIds.some((id) => typeof id !== "string"))) ||
		[value.entryFactIds, value.lostFactIds, value.sharedFactIds].some(
			(ids) =>
				ids !== undefined &&
				(!Array.isArray(ids) || ids.some((id) => typeof id !== "string")),
		) ||
		(value.statedFacts !== undefined && !isStatedFacts(value.statedFacts)) ||
		[value.rebuiltFacts, value.overruledFacts, value.besideFacts].some(
			(facts) =>
				facts !== undefined &&
				(!Array.isArray(facts) ||
					!facts.every(isJsonRecord) ||
					!facts.every(
						({ replaced }) => replaced === undefined || isReplacement(replaced),
					)),
		) ||
		(value.ended !== undefined && !isJsonRecord(value.ended)) ||
		(value.excludedFactIds !== undefined &&
			(!Array.isArray(value.excludedFactIds) ||
				value.excludedFactIds.some((id) => typeof id !== "string"))) ||
		(value.meaningCheck !== undefined && !validMeaningCheck(value.meaningCheck))
	)
		throw Error("memory_action_corrupt");
	parseMemoryAction(value.request);
	return value as unknown as ActionIntentRecord;
}

/**
 * What the person did before Hindsight, as `migration.ts` writes it down. It has
 * no job: the first delivery of each message it names carries it out, and
 * nothing marks it as done (`cleanupPending` stays, with no outcome). So it
 * counts wherever a message is learned again, and must not be looked for where
 * a change is unfinished, holds a publication, or is ended, retried or shown.
 */
export const MIGRATED_CHANGES = ["migration_edit", "migration_remove"];
export const isMigratedChange = (kind: string) =>
	MIGRATED_CHANGES.includes(kind);

/**
 * The messages and notes a change made on the Memory page rests on, for as long
 * as it stands: an accepted Edit, or a Remove from the moment it was asked for.
 * This is the one answer to "did the person take something away from this
 * message?". Not only by the facts it names: a Remove whose message another one
 * rebuilt first ends with none left to take, and a message found to state what
 * an Edit corrected is in its `overruledFacts` alone. Each may be an earlier
 * version of the message, so whoever asks goes by its lineage. The steps of a
 * repair are not among them: those messages were only learned beside these.
 */
export function sourcesOfPageChange(
	action: { kind: string; exclusionAcknowledged: boolean },
	intent: Pick<
		ActionIntentRecord,
		"outcome" | "sourceIds" | "facts" | "overruledFacts"
	>,
): ReadonlySet<string> {
	const stands =
		action.exclusionAcknowledged ||
		(action.kind === "edit" && intent.outcome === "accepted");
	return new Set(
		stands
			? [
					...intent.sourceIds,
					...[...intent.facts, ...(intent.overruledFacts ?? [])].map(
						({ sourceId }) => sourceId,
					),
				]
			: [],
	);
}

/**
 * A message's sentences and lines, each with its spacing folded and its
 * closing mark dropped, with how many times each occurs.
 */
function sentenceCounts(text: string) {
	const counts = new Map<string, number>();
	for (const line of text.normalize("NFC").split(/\r?\n/u))
		for (const part of line.split(/(?<=[.!?…])\s+/u)) {
			const sentence = part
				.replace(/\s+/gu, " ")
				.replace(/[.!?…]+$/u, "")
				.trim();
			if (sentence) counts.set(sentence, (counts.get(sentence) ?? 0) + 1);
		}
	return counts;
}

/**
 * Whether the person's edit of their message took anything away: a sentence
 * (or line) of the message before, counted, that the message after no longer
 * has word for word, or a saved plan of the edit that forgets or replaces
 * something (an appended retraction: "forget my address"). An edit that only
 * added sentences, anywhere, took nothing away; any change inside a sentence,
 * even of one letter, counts as taking it away.
 */
export function sourceEditTookAway(intent: ActionIntentRecord) {
	if (intent.request.kind !== "edit") return true;
	if (intent.plan && (intent.plan.forget.length || intent.plan.replace.length))
		return true;
	const after = sentenceCounts(intent.request.text);
	for (const [sentence, count] of sentenceCounts(intent.before))
		if ((after.get(sentence) ?? 0) < count) return true;
	return false;
}

/**
 * The facts of the chats a changed resend carried whose text its saved
 * proposal changed, rewritten or invalidated, each with the text and chat it
 * had: what a refused resend's proposal wrote.
 */
export function sourceEditChangedFacts(intent: ActionIntentRecord) {
	const proposed = new Map(
		(intent.proposal ?? []).map(({ id, text }) => [id, text]),
	);
	return [
		...new Map(
			intent.facts
				.filter(
					(fact) =>
						proposed.has(fact.id) && proposed.get(fact.id) !== fact.text,
				)
				.map((fact) => [fact.id, fact]),
		).values(),
	];
}

export type ReplayCheck = {
	actionId: string;
	revision: number;
	actionAt?: number;
	actionOrder?: number;
	replayOrder?: number;
	sources: string[];
	originals: ActionIntentRecord["facts"];
	before: string;
	after: string;
	intent: NonNullable<ActionIntentRecord["plan"]>;
	chatRevision?: boolean;
	assertProvenance?: (tx: Tx) => void;
	/** A per-chat forget step for an approved unlocated removal. */
	meaningCheck?: true;
};

/** A text's words, lowercased, with how many times each occurs. */
function wordCounts(text: string) {
	const counts = new Map<string, number>();
	for (const word of text
		.toLowerCase()
		.normalize("NFC")
		.match(/[\p{L}\p{N}]+/gu) ?? [])
		counts.set(word, (counts.get(word) ?? 0) + 1);
	return counts;
}

/**
 * What a refused changed resend's edit took away from the chats it carried,
 * none when the edit took nothing away (`sourceEditTookAway`). With a saved
 * proposal, each fact it invalidated or rewrote without keeping every word of
 * it; a rewrite that keeps every word and adds some re-asserts something (the
 * proposal's own mistake) and goes back to the wording the person saw. With no
 * proposal saved (the edit was refused before one), every fact of the chats it
 * carried but those of the person's own notes (`protectedSourceIds`): nothing
 * tells which of them the edit took away.
 */
export function sourceEditTakenFacts(
	intent: ActionIntentRecord,
	protectedSourceIds: ReadonlySet<string>,
) {
	if (!sourceEditTookAway(intent)) return [];
	if (!intent.proposal)
		return [
			...new Map(
				intent.facts
					.filter(({ sourceId }) => !protectedSourceIds.has(sourceId))
					.map((fact) => [fact.id, fact]),
			).values(),
		];
	const proposed = new Map(intent.proposal.map(({ id, text }) => [id, text]));
	return sourceEditChangedFacts(intent).filter((fact) => {
		const after = wordCounts(proposed.get(fact.id) ?? "");
		return [...wordCounts(fact.text)].some(
			([word, count]) => (after.get(word) ?? 0) < count,
		);
	});
}
