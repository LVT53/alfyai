import { randomUUID } from "node:crypto";
import { and, eq, inArray, not, notInArray, or, sql } from "drizzle-orm";
import { type DatabaseInstance, db } from "$lib/server/db";
import {
	memoryActions,
	memoryBanks,
	memoryDeliveryJobs,
	memoryProfileItems,
	memoryPublishedRows,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import {
	type AcknowledgedFact,
	acceptedFacts,
	admittedNativeFacts,
	isKeptRow,
	isStillTheirs,
	memoryPresentationFingerprint,
	memorySupportFingerprint,
	publishedRowsForGeneration,
	readAcknowledgedFacts,
} from "./accepted-facts";
import {
	type AcceptedViewOptions,
	acceptedView,
	type EditVerdicts,
	editQuestionKey,
	editQuestions,
	overruledFact,
	prepareNativeSnapshot,
	publishedEntries,
} from "./accepted-view";
import type { NativeMemory } from "./contracts";
import { type ActionIntentRecord, parseActionIntent } from "./curation-intent";
import { isEditResendWithdrawal } from "./curation-lineage";
import {
	cardActionId,
	cardRule,
	type EditedCard,
	editedCards,
	recordOnEdit,
	unsaidFacts,
	withEditedCards,
} from "./edited-cards";
import {
	factsTakenWithTheirEntry,
	neverPublished,
	type UnpublishedChat,
	type UnpublishedChatAnswer,
	unpublishableEvidence,
	unpublishedChats,
	unpublishedChatsError,
} from "./excluded-evidence";
import { recordNativeFactLabels } from "./fact-labels";
import { NativeMemoryError } from "./hindsight-client";
import { parseJsonRecord } from "./internal-json";
import { splitNativeNotes } from "./presentation";
import { assertRelearnedFactsAsked } from "./relearned-facts";
import {
	assertMemoryBankAccess,
	assertMemoryBankFence,
	assertMemorySourceCurrent,
	memoryTextHash,
} from "./revisions";
import { parseMemoryItemMetadata } from "./types";

export {
	type AcknowledgedFact,
	admittedNativeFacts,
	entryLastSaidAt,
	factSaidTimes,
	isKeptRow,
	memoryPresentationFingerprint,
	memorySupportFingerprint,
	publishedRowsForGeneration,
	readAcknowledgedFacts,
} from "./accepted-facts";
export {
	excludedNativeEvidence,
	landedChats,
	learnedByOtherDeletions,
	neverPublished,
	type UnpublishedChat,
	type UnpublishedChatAnswer,
	unpublishableEvidence,
	unpublishedChats,
	unpublishedChatsError,
	withoutExcludedEvidence,
} from "./excluded-evidence";
export { acceptedView, prepareNativeSnapshot };

type Bank = typeof memoryBanks.$inferSelect;

export function uniquePublishedSupport(
	rows: Array<typeof memoryPublishedRows.$inferSelect>,
) {
	const counts = new Map<string, number>();
	const captured = rows.map((row) => {
		const facts = readAcknowledgedFacts(row.sourceFingerprintsJson);
		for (const { id } of facts) counts.set(id, (counts.get(id) ?? 0) + 1);
		return { row, facts };
	});
	return captured.filter(
		({ facts }) =>
			facts.length && facts.every(({ id }) => counts.get(id) === 1),
	);
}

export function nativeRankSupportKey(ids: string[]) {
	return ids.length && new Set(ids).size === ids.length
		? JSON.stringify([...ids].sort())
		: null;
}

/**
 * How an accepted Edit is known by its row, for the page's history and for the
 * live release, which protects an Edit by nothing else.
 */
export function publishedEditResult(
	tx: Tx,
	bank: Bank,
	actionId: string,
	generation: string,
) {
	const row = publishedRowsForGeneration(
		tx,
		bank.id,
		bank.epoch,
		generation,
	).find((row) => cardActionId(row) === actionId);
	return row
		? {
				rowId: row.nativeId,
				support: memorySupportFingerprint(
					readAcknowledgedFacts(row.sourceFingerprintsJson),
				),
				presentation: memoryPresentationFingerprint(row.text, row.nativeText),
			}
		: null;
}

/**
 * The rows as they are stored, those with a withdrawn fact left out: only to
 * compare with what Hindsight holds. Nobody reads their words (`readPublishedMemory`).
 */
function storedRows(
	tx: Tx,
	bank: Pick<Bank, "id" | "epoch">,
	generation: string,
	admitted: ReadonlyArray<AcknowledgedFact>,
) {
	const words = new Map(admitted.map(({ id, text }) => [id, text]));
	return publishedRowsForGeneration(tx, bank.id, bank.epoch, generation).filter(
		(row) => {
			const facts = readAcknowledgedFacts(row.sourceFingerprintsJson);
			return (
				facts.length > 0 &&
				facts.every(({ id, text }) => words.get(id) === text)
			);
		},
	);
}

/** A rejected draft can make native consolidation regenerate row IDs without changing accepted evidence. */
export function republishRenumberedNativeObservations(
	tx: Tx,
	input: {
		userId: string;
		bankId: string;
		epoch: number;
		expectedRevision: number;
		generation: string;
		actionId: string;
		memories: NativeMemory[];
	},
) {
	const admitted = admittedNativeFacts(input.userId, input.bankId, tx);
	const accepted = storedRows(
		tx,
		{ id: input.bankId, epoch: input.epoch },
		input.generation,
		admitted,
	);
	const match = matchAcceptedSnapshot(
		input.memories,
		admitted,
		accepted.map(snapshotObservationProof),
	);
	if (match?.renumbered)
		publishNativeSnapshot(tx, {
			...input,
			prepared: match.prepared,
			checkedActionIds: [input.actionId],
		});
}

function snapshotObservationProof(
	row: typeof memoryPublishedRows.$inferSelect,
) {
	const facts = readAcknowledgedFacts(row.sourceFingerprintsJson);
	return {
		id: row.nativeId,
		support: memorySupportFingerprint(facts),
		presentation: memoryPresentationFingerprint(row.text, row.nativeText),
		facts,
	};
}

function matchAcceptedSnapshot(
	memories: NativeMemory[],
	admitted: ReturnType<typeof admittedNativeFacts>,
	accepted: ReturnType<typeof snapshotObservationProof>[],
) {
	const prepared = prepareNativeSnapshot(memories);
	const raw = new Map(
		memories
			.filter((memory) => memory.fact_type !== "observation")
			.map((memory) => [memory.id, memory]),
	);
	if (
		raw.size !== admitted.length ||
		admitted.some(
			(fact) =>
				raw.get(fact.id)?.text !== fact.text ||
				raw.get(fact.id)?.document_id !== fact.source.id,
		)
	)
		return;

	const observations = memories.filter(
		(memory) => memory.fact_type === "observation",
	);
	if (accepted.length !== observations.length) return;
	const key = (presentation: string, support: string) =>
		JSON.stringify([presentation, support]);
	const priorRows = new Map(
		accepted.map((row) => [key(row.presentation, row.support), row.id]),
	);
	if (priorRows.size !== accepted.length) return;
	for (const row of accepted)
		if (
			row.facts.some(
				(fact) =>
					fact.mentionedAt !== undefined &&
					fact.mentionedAt !== (raw.get(fact.id)?.mentioned_at ?? null),
			)
		)
			return;

	let renumbered = false;
	for (const observation of observations) {
		const ids = observation.source_memory_ids ?? [];
		if (
			!ids.length ||
			new Set(ids).size !== ids.length ||
			ids.some((id) => !raw.has(id))
		)
			return;
		const signature = key(
			memoryPresentationFingerprint(
				prepared.get(observation.id) ?? observation.text,
				observation.text,
			),
			memorySupportFingerprint(
				ids.map((id) => ({ id, text: raw.get(id)?.text ?? "" })),
			),
		);
		const oldId = priorRows.get(signature);
		if (!oldId) return;
		priorRows.delete(signature);
		if (oldId !== observation.id) renumbered = true;
	}
	return { prepared, renumbered };
}

/**
 * What a deletion's cleanup publishes. An entry that rested on the deleted chat
 * left the page with it, and so did whatever else it held. This is the page as
 * it stands with those accepted facts on it again (`acceptedView`), in words
 * already accepted: what Hindsight made of them meanwhile has no chat to answer
 * for it here, and comes with the next one's publication. What stands beside
 * an Edit is missing too when only that entry said it (`unsaidFacts`). Nothing
 * when no accepted fact went missing; "unverified" while Hindsight no longer
 * holds one of them as it was accepted.
 */
export function verifiedSourceCleanupSnapshot(
	tx: Tx,
	input: {
		userId: string;
		bankId: string;
		epoch: number;
		expectedRevision: number;
		memories: NativeMemory[];
		/** Off, nothing is published, and a chat's permission says nothing yet. */
		learningEnabled: boolean;
	},
):
	| {
			kind: "exact";
			memories: NativeMemory[];
			prepared: ReadonlyMap<string, string>;
	  }
	| { kind: "unverified" }
	| undefined {
	const mode = "owner-export";
	const bank = assertMemoryBankAccess(
		tx,
		input.userId,
		input.bankId,
		input.epoch,
		mode,
	);
	if (!bank.generation || bank.revision !== input.expectedRevision) return;
	const raw = input.memories.filter(
		(memory) => memory.fact_type !== "observation",
	);
	const accepted = acceptedFacts(tx, bank, new Map(), new Set(), mode);
	const excluded = unpublishableEvidence(tx, bank);
	for (const [id, { source }] of accepted)
		if (excluded.factIds.has(id) || excluded.sourceIds.has(source.id))
			accepted.delete(id);
	const captured = publishedEntries(tx, bank);
	const cards = editedCards(tx, bank, accepted);
	const rule = cardRule(
		cards,
		captured.map(({ row }) => row),
	);
	const readable = captured.filter(({ facts }) =>
		facts.every(({ id, text }) => accepted.get(id)?.text === text),
	);
	const page = readable.filter(
		({ facts, text }) =>
			rule.of(
				facts.map(({ id }) => id),
				text,
			) === "shown",
	);
	const shown = new Set(
		[
			...page,
			// An edited memory's row, unless it lost a fact it was stored over.
			...readable.filter(({ row }) => cardActionId(row)),
		].flatMap(({ facts }) => facts.map(({ id }) => id)),
	);
	const unsaid = new Set(
		unsaidFacts(
			cards,
			page.map(({ facts, text }) => ({
				factIds: facts.map(({ id }) => id),
				text,
			})),
		).flat(),
	);
	const missing = new Set(
		[
			...unsaid,
			...captured.flatMap(({ facts }) => facts.map(({ id }) => id)),
			...rule.own.keys(),
			...rule.uncovered,
		].filter((id) => {
			const source = accepted.get(id)?.source;
			return (
				source &&
				(!shown.has(id) || unsaid.has(id)) &&
				(rule.own.has(id) || rule.isFree(id)) &&
				(!input.learningEnabled || isStillTheirs(tx, bank, source))
			);
		}),
	);
	// A card's row still says what a withdrawn chat said besides the Edit.
	const isStale = captured.some(
		({ row, text }) =>
			cardActionId(row) !== undefined &&
			cards.some(
				({ action, whole, words, ended }) =>
					action.id === cardActionId(row) &&
					!ended &&
					!whole &&
					text === action.text &&
					text !== words,
			),
	);
	if (!missing.size && !isStale) return;
	const held = new Map(raw.map((memory) => [memory.id, memory]));
	if (
		[...missing].some((id) => {
			const fact = accepted.get(id);
			// An edited memory stands on what was accepted, whatever Hindsight lost.
			return (
				!rule.own.has(id) &&
				(held.get(id)?.text !== fact?.text ||
					held.get(id)?.document_id !== fact?.source.id)
			);
		})
	)
		return { kind: "unverified" };
	// A kept row comes back by the rule that kept it, so it stays marked.
	const rows = page.filter(({ row }) => !isKeptRow(row));
	return {
		kind: "exact",
		memories: [
			...raw,
			// What Hindsight makes of an edited memory's facts is never shown; that
			// it still cites them is what the next chat's question goes by.
			...input.memories.filter(
				({ fact_type, source_memory_ids: ids = [] }) =>
					fact_type === "observation" && ids.some((id) => rule.own.has(id)),
			),
			...rows.map(({ id, nativeText, facts }) => ({
				id,
				text: nativeText,
				fact_type: "observation",
				source_memory_ids: facts.map(({ id }) => id),
			})),
		],
		prepared: new Map(rows.map(({ id, text }) => [id, text])),
	};
}

/**
 * The actions among `actionIds` whose delivery ended without running again:
 * a job failed or cancelled, and none queued or running. An action with no
 * job row has not ended.
 */
function endedActionIds(tx: Tx, actionIds: string[]) {
	const ended = new Set<string>();
	if (!actionIds.length) return ended;
	const running = new Set<string>();
	for (const job of tx
		.select({
			actionId: memoryDeliveryJobs.actionId,
			status: memoryDeliveryJobs.status,
		})
		.from(memoryDeliveryJobs)
		.where(inArray(memoryDeliveryJobs.actionId, actionIds))
		.all()) {
		if (!job.actionId) continue;
		if (job.status === "queued" || job.status === "running")
			running.add(job.actionId);
		else if (job.status === "failed" || job.status === "cancelled")
			ended.add(job.actionId);
	}
	for (const id of running) ended.delete(id);
	return ended;
}

/**
 * Keep another delivery from adopting or adding to an unresolved manual
 * candidate. A Remove holds the bank only while its job may still run: once
 * it ended without applying, its exclusion stays (`excludedNativeEvidence`)
 * and the bank learns again.
 *
 * One that is ended another way (`action-way-out.ts`) holds it from its first
 * DELETE until Hindsight is seen to hold nothing it deleted, whatever became of
 * its job, and nobody after that. Getting there needs no publication, so none of
 * several waits for another. A person who asks for a change meanwhile publishes
 * nothing yet (`onlyAsks`): behind a Remove they may, as behind any that ended.
 */
export function assertCurationPublication(
	tx: Tx,
	bankId: string,
	epoch: number,
	options: {
		checkedActionIds?: string[];
		replaySourceIds?: string[];
		onlyAsks?: boolean;
	} = {},
) {
	const replaySources = options.replaySourceIds ?? [];
	const outstanding = tx
		.select({
			id: memoryActions.id,
			kind: memoryActions.kind,
			deletes: sql<number>`json_type(${memoryActions.intentJson}, '$.wayOut') IS NOT NULL`,
		})
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.bankId, bankId),
				eq(memoryActions.epoch, epoch),
				notInArray(memoryActions.id, options.checkedActionIds ?? []),
				sql`json_extract(${memoryActions.intentJson}, '$.wayOut.cleared') IS NULL`,
				or(
					and(
						eq(memoryActions.kind, "remove"),
						eq(memoryActions.exclusionAcknowledged, true),
						eq(memoryActions.cleanupPending, true),
						replaySources.length
							? not(sql`exists (
						select 1 from json_each(${memoryActions.intentJson}, '$.sourceIds')
						where value in ${replaySources}
					)`)
							: undefined,
					),
					and(
						eq(memoryActions.kind, "edit"),
						or(
							sql`json_extract(${memoryActions.intentJson}, '$.rollbackPending') = 1`,
							and(
								sql`json_type(${memoryActions.intentJson}, '$.proposal') = 'array'`,
								sql`json_extract(${memoryActions.intentJson}, '$.outcome') IS NULL`,
							),
						),
					),
				),
			),
		)
		.all();
	if (!outstanding.length) return;
	const ended = endedActionIds(
		tx,
		outstanding
			.filter(
				({ kind, deletes }) =>
					kind === "remove" && (options.onlyAsks || !deletes),
			)
			.map(({ id }) => id),
	);
	if (outstanding.some(({ id }) => !ended.has(id)))
		throw new NativeMemoryError("memory_curation_publication_held", true);
}

/** A native rank can select a pinned statement through its complete, uniquely captured support. */
export function curatedNativeRankKeys(tx: Tx, bank: Bank) {
	const keys = new Map<string, string>();
	if (!bank.generation) return keys;
	let authored: ReadonlyMap<string, string>;
	try {
		authored = approvedMigrationObservationWording(
			tx,
			bank.userId,
			bank.id,
			readPublishedMemory(bank.userId, bank.id, bank.generation, tx),
			true,
		);
	} catch {
		return keys;
	}
	if (!authored.size) return keys;
	for (const { row, facts } of uniquePublishedSupport(
		publishedRowsForGeneration(tx, bank.id, bank.epoch, bank.generation),
	)) {
		if (authored.get(row.nativeId) !== row.text) continue;
		const support = nativeRankSupportKey(facts.map(({ id }) => id));
		if (support) keys.set(support, row.nativeId);
	}
	return keys;
}

/**
 * A native rank can reach any published row through its complete, unique
 * support. Hindsight can rebuild an observation under a new id or in new
 * words over exactly the same facts (a refused correction's staged draft
 * deleted, a consolidation after a cleanup) while the page keeps showing the
 * published card until the next publication. Keys each row of the current
 * generation whose facts no other row of it holds (hidden rows counted) to the
 * row's native id. Recall confirms every such rank against Hindsight's live
 * list before it orders the row, and only ever shows the row's own wording.
 */
export function publishedSupportRankKeys(tx: Tx, bank: Bank) {
	const keys = new Map<string, string>();
	if (!bank.generation) return keys;
	for (const { row, facts } of uniquePublishedSupport(
		publishedRowsForGeneration(tx, bank.id, bank.epoch, bank.generation),
	)) {
		const support = nativeRankSupportKey(facts.map(({ id }) => id));
		if (support) keys.set(support, row.nativeId);
	}
	return keys;
}

/**
 * The one observation that rests on exactly the evidence each of `rows` had,
 * with the observations that still show one of `others` unchanged set aside.
 * None when Hindsight merged, split or dated that evidence anew.
 */
function soleObservations(
	rows: Array<typeof memoryPublishedRows.$inferSelect>,
	others: Array<typeof memoryPublishedRows.$inferSelect>,
	memories: NativeMemory[],
	raw: ReadonlyMap<string, NativeMemory>,
) {
	const found = new Map<string, typeof memoryPublishedRows.$inferSelect>();
	const open = new Set(
		memories.filter(
			(memory) =>
				memory.fact_type === "observation" &&
				!others.some((row) => samePriorObservation(row, memory, raw)),
		),
	);
	for (const row of rows) {
		const [match, ambiguous] = [...open].filter((memory) =>
			sameSupport(row, memory, raw),
		);
		if (!match || ambiguous) continue;
		open.delete(match);
		found.set(match.id, row);
	}
	return found;
}

/** Called only inside the engine's fenced synchronous write. Capturing all pages happens before this transaction. */
export function verifiedMigrationAuthoredWording(
	tx: Tx,
	source: typeof memorySourceRevisions.$inferSelect,
	requiresPin: boolean,
) {
	const context = parseJsonRecord(source.context);
	if (
		source.messageId ||
		source.predecessorSourceId ||
		source.explicitEditAt ||
		typeof context.migrationAuthoredId !== "string" ||
		context.migrationAuthoredId !== source.lineageId
	)
		return undefined;
	if (
		requiresPin &&
		context.migrationExactWording !== true &&
		typeof context.legacyReviewResolutionId !== "string"
	) {
		const item =
			typeof context.legacyItemId === "string"
				? tx
						.select({ metadata: memoryProfileItems.metadataJson })
						.from(memoryProfileItems)
						.where(
							and(
								eq(memoryProfileItems.userId, source.userId),
								eq(memoryProfileItems.id, context.legacyItemId),
							),
						)
						.get()
				: undefined;
		if (parseMemoryItemMetadata(item?.metadata).reviewResolution !== "edited")
			return undefined;
	}
	const action = tx
		.select({ id: memoryActions.id })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, source.userId),
				eq(memoryActions.bankId, source.bankId),
				eq(memoryActions.epoch, source.epoch),
				inArray(memoryActions.kind, [
					"edit",
					"remove",
					"migration_edit",
					"migration_remove",
				]),
				sql`exists (select 1 from json_each(${memoryActions.intentJson}, '$.sourceIds') where value = ${source.id})`,
			),
		)
		.get();
	if (action) return undefined;
	assertMemorySourceCurrent(tx, source.id, source.userId, source.bankId);
	return source.text;
}

export function sameSupport(
	prior: typeof memoryPublishedRows.$inferSelect,
	observed: NativeMemory,
	raw: ReadonlyMap<string, NativeMemory>,
) {
	if (observed.fact_type !== "observation") return false;
	const support = readAcknowledgedFacts(prior.sourceFingerprintsJson);
	const ids = new Set(observed.source_memory_ids ?? []);
	return (
		support.length > 0 &&
		ids.size === support.length &&
		observed.source_memory_ids?.length === support.length &&
		support.every((fact) => {
			const live = raw.get(fact.id);
			return (
				ids.has(fact.id) &&
				live?.text === fact.text &&
				(live.mentioned_at ?? null) === (fact.mentionedAt ?? null)
			);
		})
	);
}

export function samePriorObservation(
	prior: typeof memoryPublishedRows.$inferSelect,
	observed: NativeMemory,
	raw: ReadonlyMap<string, NativeMemory>,
) {
	return (
		observed.text === prior.nativeText &&
		sameSupport(prior, observed, raw) &&
		splitNativeNotes(
			observed,
			(observed.source_memory_ids ?? []).flatMap((id) => {
				const fact = raw.get(id);
				return fact ? [fact] : [];
			}),
		) === prior.text
	);
}

/**
 * Reconnect only a unique, complete support match. An ordinary observation
 * must retain its full previous presentation. A current approved authored
 * statement may keep its own wording above that same underlying evidence.
 * No other observation may present the prior rows' raw facts; `guarded`
 * narrows that to the given facts (default: all of the prior rows' facts).
 */
export function matchVerifiedObservationRows(
	prior: Array<typeof memoryPublishedRows.$inferSelect>,
	memories: NativeMemory[],
	approved: ReadonlyMap<string, string>,
	guarded?: ReadonlySet<string>,
) {
	const raw = new Map(
		memories
			.filter((row) => row.fact_type !== "observation")
			.map((row) => [row.id, row]),
	);
	const observations = memories.filter(
		(row) => row.fact_type === "observation",
	);
	if (new Set(memories.map((row) => row.id)).size !== memories.length)
		return null;
	const matched = new Map<
		string,
		{ prior: (typeof prior)[number]; text: string }
	>();
	const sequence = [
		...prior.filter((old) => !approved.has(old.nativeId)),
		...prior.filter((old) => approved.has(old.nativeId)),
	];
	for (const old of sequence) {
		const wording = approved.get(old.nativeId);
		const candidates = observations.filter((row) =>
			wording
				? !matched.has(row.id) && sameSupport(old, row, raw)
				: samePriorObservation(old, row, raw),
		);
		if (candidates.length !== 1 || matched.has(candidates[0].id)) return null;
		matched.set(candidates[0].id, { prior: old, text: wording ?? old.text });
	}
	const priorRaw =
		guarded ??
		new Set(
			prior.flatMap((row) =>
				readAcknowledgedFacts(row.sourceFingerprintsJson).map(
					(fact) => fact.id,
				),
			),
		);
	if (
		observations.some(
			(row) =>
				!matched.has(row.id) &&
				row.source_memory_ids?.some((id) => priorRaw.has(id)),
		)
	)
		return null;
	return matched;
}

export function reconnectVerifiedObservations(
	prior: Array<typeof memoryPublishedRows.$inferSelect>,
	memories: NativeMemory[],
	approved: ReadonlyMap<string, string>,
	guarded?: ReadonlySet<string>,
) {
	const matches = matchVerifiedObservationRows(
		prior,
		memories,
		approved,
		guarded,
	);
	return (
		matches && new Map([...matches].map(([id, match]) => [id, match.text]))
	);
}

export function approvedMigrationObservationWording(
	tx: Tx,
	userId: string,
	bankId: string,
	prior: Array<typeof memoryPublishedRows.$inferSelect>,
	requiresPin = false,
) {
	const admitted = new Map(
		admittedNativeFacts(userId, bankId, tx).map((f) => [f.id, f]),
	);
	const result = new Map<string, string>();
	for (const old of prior) {
		const facts = readAcknowledgedFacts(old.sourceFingerprintsJson);
		const source = admitted.get(facts[0]?.id)?.source;
		if (
			!source ||
			!facts.every(
				(fact) =>
					admitted.get(fact.id)?.source.id === source.id &&
					admitted.get(fact.id)?.text === fact.text &&
					fact.assertedAtMs === source.assertedAt.getTime(),
			)
		)
			continue;
		const sourceFacts = readAcknowledgedFacts(source.acknowledgedFactsJson);
		if (sourceFacts.length !== facts.length) continue;
		const text = verifiedMigrationAuthoredWording(tx, source, requiresPin);
		if (
			text &&
			(!requiresPin ||
				parseJsonRecord(source.context).migrationExactWordingFamily !== true ||
				old.text === text)
		)
			result.set(old.nativeId, text);
	}
	return result;
}

/** Companions share the source, but only the exact original edit is pinned. */
export function approvedMigrationRankFamily(
	tx: Tx,
	userId: string,
	bankId: string,
	prior: Array<typeof memoryPublishedRows.$inferSelect>,
) {
	const marked = new Set(
		admittedNativeFacts(userId, bankId, tx)
			.filter(
				({ source }) =>
					parseJsonRecord(source.context).migrationExactWordingFamily === true,
			)
			.map(({ id }) => id),
	);
	if (!marked.size) return undefined;
	const rows = prior.filter((row) =>
		readAcknowledgedFacts(row.sourceFingerprintsJson).some((f) =>
			marked.has(f.id),
		),
	);
	if (!rows.length) return undefined;
	const approved = approvedMigrationObservationWording(
		tx,
		userId,
		bankId,
		rows,
		true,
	);
	const ids = new Set(
		rows.flatMap((row) =>
			readAcknowledgedFacts(row.sourceFingerprintsJson).map((f) => f.id),
		),
	);
	return { rows, approved, ids };
}

/**
 * Records what arriving chats did to the Edits, as their questions found, and
 * refuses to publish past a question nobody asked: the snapshot or the page
 * moved on since, and the next attempt asks about it as it is now. The person's
 * own Edit has nothing to ask.
 */
function recordEditVerdicts(
	tx: Tx,
	bank: Bank,
	memories: NativeMemory[],
	options: AcceptedViewOptions,
	verdicts?: EditVerdicts,
) {
	const { questions, overruled } = editQuestions(tx, bank, memories, options);
	for (const question of questions)
		if (
			verdicts?.generation !== bank.generation ||
			!verdicts.answered.has(editQuestionKey(question))
		)
			throw new NativeMemoryError("memory_candidate_curation_drift", true);
	for (const [id, { facts, isAll }] of verdicts?.replaced ?? [])
		recordOnEdit(tx, id, {
			rebuiltFacts: facts,
			...(isAll && { ended: "chat" as const }),
		});
	for (const [id, overruledFacts] of verdicts?.overruled ?? [])
		recordOnEdit(tx, id, { overruledFacts });
	for (const { card, fact } of overruled)
		recordOnEdit(tx, card.action.id, { overruledFacts: [overruledFact(fact)] });
}

/**
 * Records on the accepted Edits the row each is known by now and its facts, and
 * ends those the Edit published here was made on.
 */
function recordCardGeneration(
	tx: Tx,
	bank: Bank,
	cards: EditedCard[],
	generation: string,
) {
	for (const card of cards) {
		const { action, ended, intent } = card;
		if (intent.ended || intent.outcome !== "accepted") continue;
		if (ended) {
			recordOnEdit(tx, action.id, { ended });
			continue;
		}
		const result = publishedEditResult(tx, bank, action.id, generation);
		tx.update(memoryActions)
			.set({
				...(result && { resultRowId: result.rowId }),
				intentJson: JSON.stringify({
					...intent,
					...(card.moved && { rebuiltFacts: card.facts }),
					...(result && {
						resultSupport: result.support,
						resultPresentation: result.presentation,
					}),
				} satisfies ActionIntentRecord),
			})
			.where(eq(memoryActions.id, action.id))
			.run();
	}
}

/**
 * Deletes, in every generation kept, what a deleted chat left in the rows: each
 * row that holds one of its facts, and each earlier row of an edited memory
 * that still says more than its card does now.
 */
export function deleteWithdrawnRows(tx: Tx, bankId: string, factIds: string[]) {
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, bankId))
		.get();
	if (!bank) return;
	const gone = new Set(factIds);
	const rows = tx
		.select()
		.from(memoryPublishedRows)
		.where(eq(memoryPublishedRows.bankId, bankId))
		.all();
	const cards = new Map(
		editedCards(
			tx,
			bank,
			acceptedFacts(tx, bank, new Map(), new Set(), "owner-export"),
		).map((card) => [card.action.id, card]),
	);
	const stale = rows.filter((row) => {
		const card = cards.get(cardActionId(row) ?? "");
		return (
			readAcknowledgedFacts(row.sourceFingerprintsJson).some(({ id }) =>
				gone.has(id),
			) ||
			(row.generation !== bank.generation &&
				!!card &&
				!card.whole &&
				row.text === card.action.text)
		);
	});
	if (stale.length)
		tx.delete(memoryPublishedRows)
			.where(
				inArray(
					memoryPublishedRows.id,
					stale.map(({ id }) => id),
				),
			)
			.run();
}

/**
 * One row for observations Hindsight wrote twice: the same wording over the
 * same supporting facts (an engine merge it dropped after a deleted
 * document's re-consolidation). Every observation was checked before; this
 * only leaves out exact twins, keeping the one the current generation
 * already shows, else the smallest id. A row whose wording or support differs
 * in any way is kept.
 */
function withoutTwinObservations(
	checked: Array<{ observation: NativeMemory; text: string }>,
	acknowledged: ReadonlyMap<string, AcknowledgedFact>,
	shown: Array<typeof memoryPublishedRows.$inferSelect>,
) {
	const published = new Set(shown.map(({ nativeId }) => nativeId));
	const kept = new Map<string, (typeof checked)[number]>();
	for (const entry of checked) {
		const ids = entry.observation.source_memory_ids ?? [];
		const key =
			new Set(ids).size === ids.length
				? JSON.stringify([
						memoryPresentationFingerprint(entry.text, entry.observation.text),
						memorySupportFingerprint(
							ids.map((id) => ({ id, text: acknowledged.get(id)?.text ?? "" })),
						),
					])
				: `observation:${entry.observation.id}`;
		const twin = kept.get(key);
		const preferred =
			!twin ||
			(published.has(entry.observation.id) &&
				!published.has(twin.observation.id)) ||
			(published.has(entry.observation.id) ===
				published.has(twin.observation.id) &&
				entry.observation.id < twin.observation.id);
		if (preferred) kept.set(key, entry);
	}
	const chosen = new Set([...kept.values()]);
	return checked.filter((entry) => chosen.has(entry));
}

export function publishNativeSnapshot(
	tx: Tx,
	input: {
		userId: string;
		bankId: string;
		epoch: number;
		expectedRevision: number;
		memories: NativeMemory[];
		sourceIds?: string[];
		prepared?: ReadonlyMap<string, string>;
		checkedActionIds?: string[];
		/** What the questions about these sources' own words found (`editQuestions`). */
		editVerdicts?: EditVerdicts;
		/** The Edit this publishes the result of. */
		pendingEdit?: AcceptedViewOptions["pending"];
		/** The publishing Remove itself: its own exclusion does not apply to its own result. */
		ownActionId?: string;
		/**
		 * A chat delivery (`end`) or a source cleanup (`wait`): another chat's
		 * facts, sent and never published, make it wait or end retryable
		 * (`unpublishedChats`, `UnpublishedChatAnswer`) instead of failing for
		 * good. A person's action keeps the plain refusal: a pending Remove or
		 * Edit holds the chats' publications, so it must never wait on a chat.
		 */
		onUnpublishedChat?: UnpublishedChatAnswer;
		/**
		 * Undoing an Edit: it only puts back what was accepted, so another chat's
		 * unpublished facts are left out of it, not a reason to refuse it. That
		 * chat waits for the undoing, which would otherwise wait for it for ever.
		 */
		leaveOutUnpublished?: boolean;
		/** Of a deletion: what the others learned again (`learnedByOtherDeletions`). */
		leftOutSourceIds?: string[];
	},
) {
	const snapshot = input.prepared ?? prepareNativeSnapshot(input.memories);
	const bank = assertMemoryBankFence(
		tx,
		input.userId,
		input.bankId,
		input.epoch,
	);
	if (bank.revision !== input.expectedRevision)
		throw new Error("memory_publication_stale");
	assertCurationPublication(tx, bank.id, bank.epoch, input);
	// Before what this publication itself finds: an Edit that a chat arriving now
	// contradicts holds its facts back as it is shown (`recordEditVerdicts`).
	assertRelearnedFactsAsked(tx, bank, input.sourceIds ?? []);
	// A refused item is left out for good instead of holding the bank, and a
	// memory the person edited stays shown whatever Hindsight did around it.
	const excluded = unpublishableEvidence(tx, bank, input.ownActionId);
	if (input.leaveOutUnpublished)
		for (const id of neverPublished(tx, bank, input.sourceIds ?? []))
			excluded.sourceIds.add(id);
	for (const id of input.leftOutSourceIds ?? []) excluded.sourceIds.add(id);
	for (const id of factsTakenWithTheirEntry(tx, bank)) excluded.factIds.add(id);
	const options = {
		prepared: snapshot,
		excluded,
		stagedSourceIds: new Set(input.sourceIds),
		pending: input.pendingEdit,
	};
	recordEditVerdicts(tx, bank, input.memories, options, input.editVerdicts);
	const view = acceptedView(tx, bank, input.memories, options);
	const { memories, prepared, cardRows } = view;
	const sources = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				inArray(memorySourceRevisions.state, ["accepted", "staged"]),
			),
		)
		.all()
		.filter(
			(source) =>
				source.state === "accepted" ||
				(input.sourceIds ?? []).includes(source.id),
		);
	const revoked = tx
		.select()
		.from(memoryRevocations)
		.where(eq(memoryRevocations.bankId, bank.id))
		.all();
	const acknowledged = new Map(
		sources.flatMap((source) =>
			readAcknowledgedFacts(source.acknowledgedFactsJson).map(
				(f) => [f.id, { ...f, source }] as const,
			),
		),
	);
	// What a chat stands for on a card was accepted, whatever it is filed as now.
	for (const { own } of cardRows.values())
		for (const fact of own)
			if (!acknowledged.has(fact.id)) acknowledged.set(fact.id, fact);
	const raw = new Map(
		memories.filter((m) => m.fact_type !== "observation").map((m) => [m.id, m]),
	);
	const selectivelyArchived = new Map(
		sources.flatMap((source) => {
			const hash = parseJsonRecord(
				source.context,
			).migrationSelectiveArchivedHash;
			return typeof hash === "string" ? [[source.id, hash] as const] : [];
		}),
	);
	if (
		selectivelyArchived.size &&
		[...raw.values()].some(
			(fact) =>
				fact.document_id &&
				selectivelyArchived.get(fact.document_id) === memoryTextHash(fact.text),
		)
	)
		throw Error("memory_candidate_unaccepted");

	// A pinned statement keeps its exact words while one observation rests on
	// exactly the evidence it had. This only chooses the wording: once Hindsight
	// merged, split or dated that evidence anew, its own wording shows, and the
	// check below still decides what may be shown at all.
	if (bank.generation) {
		const prior = storedRows(
			tx,
			bank,
			bank.generation,
			admittedNativeFacts(input.userId, bank.id, tx),
		);
		const approved = approvedMigrationObservationWording(
			tx,
			input.userId,
			bank.id,
			prior,
			true,
		);
		if (approved.size) {
			const [pinned, companions] = [true, false].map((pin) =>
				prior.filter((row) => approved.has(row.nativeId) === pin),
			);
			for (const [id, row] of soleObservations(
				pinned.filter((row) =>
					readAcknowledgedFacts(row.sourceFingerprintsJson).every((fact) => {
						const source = acknowledged.get(fact.id)?.source;
						return (
							source &&
							raw.get(fact.id)?.document_id === source.id &&
							fact.assertedAtMs ===
								(source.explicitEditAt ?? source.assertedAt).getTime()
						);
					}),
				),
				companions,
				memories,
				raw,
			))
				prepared.set(id, approved.get(row.nativeId) ?? row.text);
		}
	}

	// A complete standalone authored statement is its own approved display.
	// Never project it onto a mixed-support or ambiguous derived observation.
	for (const source of sources) {
		const facts = readAcknowledgedFacts(source.acknowledgedFactsJson);
		const ids = new Set(facts.map((fact) => fact.id));
		if (!ids.size || ids.size !== facts.length) continue;
		if (
			facts.some(
				(fact) =>
					raw.get(fact.id)?.document_id !== source.id ||
					raw.get(fact.id)?.text !== fact.text,
			)
		)
			continue;
		const candidates = memories.filter(
			(row) =>
				row.fact_type === "observation" &&
				row.source_memory_ids?.some((id) => ids.has(id)),
		);
		const [candidate] = candidates;
		if (
			candidates.length !== 1 ||
			candidate.source_memory_ids?.length !== ids.size ||
			new Set(candidate.source_memory_ids).size !== ids.size ||
			!candidate.source_memory_ids.every((id) => ids.has(id))
		)
			continue;
		const wording = verifiedMigrationAuthoredWording(tx, source, true);
		if (wording) prepared.set(candidate.id, wording);
	}

	const correctionDates = new Map<string, number>();
	const replayEdits = tx
		.select()
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, bank.userId),
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "migration_edit"),
			),
		)
		.all();
	for (const edit of replayEdits) {
		const intent = parseActionIntent(edit.intentJson);
		if (!intent.replayOriginActionId || intent.outcome !== "accepted") continue;
		for (const receipt of intent.replayFactDates ?? []) {
			const fact = raw.get(receipt.id);
			const accepted = acknowledged.get(receipt.id);
			if (
				fact?.document_id !== receipt.sourceId ||
				accepted?.source.id !== receipt.sourceId ||
				accepted.text !== fact.text ||
				memoryTextHash(fact.text) !== receipt.textHash
			)
				continue;
			const time = edit.createdAt.getTime();
			correctionDates.set(
				receipt.id,
				Math.max(time, correctionDates.get(receipt.id) ?? time),
			);
		}
	}
	for (const [id, date] of correctionDates)
		if (Date.parse(raw.get(id)?.mentioned_at ?? "") !== date)
			throw new Error("memory_candidate_correction_date");
	const generation = randomUUID();
	const checked: Array<{ observation: NativeMemory; text: string }> = [];
	let unpublished: Map<string, UnpublishedChat> | undefined;
	/** The other chat, sent and never published, whose fact this is. */
	const unpublishedChatOf = (factId: string) => {
		const documentId = raw.get(factId)?.document_id;
		if (!input.onUnpublishedChat || !documentId) return [];
		unpublished ??= new Map(
			unpublishedChats(tx, bank, input.sourceIds).chats.map((chat) => [
				chat.id,
				chat,
			]),
		);
		const chat = unpublished.get(documentId);
		return chat ? [chat] : [];
	};
	/** An unrecognized, changed or revoked supporting fact. */
	const unaccepted = (id: string, isCard: boolean) => {
		const a = acknowledged.get(id);
		return (
			!a ||
			// An edited memory stands on what was accepted, also once Hindsight
			// lost it.
			(raw.has(id) || !isCard ? raw.get(id)?.text !== a.text : false) ||
			revoked.some(
				(r) =>
					r.sourceId === a.source.id ||
					(r.nativeFactId === id &&
						(r.nativeTextHash === null ||
							r.nativeTextHash === memoryTextHash(a.text))),
			)
		);
	};
	for (const observation of memories.filter(
		(m) => m.fact_type === "observation",
	)) {
		const ids = observation.source_memory_ids ?? [];
		// Any unrecognized, changed or revoked supporting fact quarantines the whole candidate row.
		const isCard = cardRows.has(observation.id);
		const failing = ids.filter((id) => unaccepted(id, isCard));
		if (!ids.length || failing.length) {
			// Another chat's facts, sent and not yet published: nothing here is
			// wrong, so a chat delivery or a cleanup waits for that chat, or,
			// when its delivery has ended, stays retryable for the operator's
			// repair, instead of failing for good. Only when every failing
			// fact is such a chat's: a changed or revoked one is still refused.
			const waitingFor = failing.map((id) =>
				acknowledged.has(id) ? [] : unpublishedChatOf(id),
			);
			if (
				input.onUnpublishedChat &&
				failing.length &&
				waitingFor.every((chats) => chats.length)
			)
				throw unpublishedChatsError(waitingFor.flat(), input.onUnpublishedChat);
			throw new Error("memory_candidate_unaccepted");
		}
		checked.push({
			observation,
			text: prepared.get(observation.id) ?? observation.text,
		});
	}
	const shownBefore = bank.generation
		? publishedRowsForGeneration(tx, bank.id, bank.epoch, bank.generation)
		: [];
	const mentionedBefore = new Map(
		shownBefore.flatMap((row) =>
			readAcknowledgedFacts(row.sourceFingerprintsJson).map(
				(fact) => [fact.id, fact.mentionedAt] as const,
			),
		),
	);
	for (const { observation, text } of withoutTwinObservations(
		checked,
		acknowledged,
		shownBefore,
	)) {
		const ids = observation.source_memory_ids ?? [];
		const card = cardRows.get(observation.id);
		const dates = ids.map(
			(id) =>
				correctionDates.get(id) ??
				(
					acknowledged.get(id)?.source.explicitEditAt ??
					acknowledged.get(id)?.source.assertedAt
				)?.getTime() ??
				0,
		);
		tx.insert(memoryPublishedRows)
			.values({
				id: randomUUID(),
				bankId: bank.id,
				generation,
				epoch: bank.epoch,
				nativeId: observation.id,
				text,
				nativeText: observation.text,
				sourceIdsJson: JSON.stringify(ids),
				sourceFingerprintsJson: JSON.stringify(
					ids.map((id, index) => ({
						id,
						text: acknowledged.get(id)?.text,
						mentionedAt:
							raw.get(id)?.mentioned_at ?? mentionedBefore.get(id) ?? null,
						assertedAtMs: dates[index],
						...(view.kept.has(observation.id) && { kept: true }),
						...(card && { edit: card.action.id }),
					})),
				),
				updatedAt: new Date(Math.max(...dates)),
			})
			.run();
	}
	recordCardGeneration(tx, bank, view.cards, generation);
	// A message withdrawn only until its resend is delivered was accepted here
	// too: the resend proves what it carries by this generation, however many
	// other chats publish before it.
	const resending = bank.generation
		? tx
				.select()
				.from(memorySourceRevisions)
				.where(
					and(
						eq(memorySourceRevisions.userId, input.userId),
						eq(memorySourceRevisions.bankId, bank.id),
						eq(memorySourceRevisions.epoch, bank.epoch),
						eq(memorySourceRevisions.state, "revoked"),
						eq(memorySourceRevisions.acceptedGeneration, bank.generation),
					),
				)
				.all()
				.filter(isEditResendWithdrawal)
		: [];
	if (resending.length)
		tx.update(memorySourceRevisions)
			.set({ acceptedGeneration: generation })
			.where(
				inArray(
					memorySourceRevisions.id,
					resending.map(({ id }) => id),
				),
			)
			.run();
	tx.update(memorySourceRevisions)
		.set({ state: "accepted", acceptedGeneration: generation })
		.where(
			and(
				eq(memorySourceRevisions.userId, input.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				or(
					eq(memorySourceRevisions.state, "accepted"),
					and(
						eq(memorySourceRevisions.state, "staged"),
						inArray(memorySourceRevisions.id, input.sourceIds ?? []),
					),
				),
			),
		)
		.run();
	tx.update(memoryBanks)
		.set({
			generation,
			previousGeneration: bank.generation,
			revision: bank.revision + 1,
			status: "ready",
		})
		.where(eq(memoryBanks.id, bank.id))
		.run();
	tx.delete(memoryPublishedRows)
		.where(
			and(
				eq(memoryPublishedRows.bankId, bank.id),
				notInArray(memoryPublishedRows.generation, [
					generation,
					...(bank.generation ? [bank.generation] : []),
				]),
			),
		)
		.run();
	// The labels Hindsight's extraction wrote, and each fact's event date,
	// go where recall and the page read them.
	recordNativeFactLabels(
		tx,
		bank.id,
		bank.scopeKey === "personal" ? "personal" : "project",
		memories,
	);
	return generation;
}
/**
 * Accepts an unchanged resend into the generation the person already sees,
 * publishing nothing new: used when Hindsight's display for its facts cannot
 * be verified (re-rendered, renumbered, an unchecked extra observation or a
 * moved date), so the reviewed rows stay as they were instead of the chat's
 * facts going unpublished. Fenced and held exactly like a publication.
 */
export function keepPublishedGeneration(
	tx: Tx,
	input: {
		userId: string;
		bankId: string;
		epoch: number;
		expectedRevision: number;
		sourceIds: string[];
	},
) {
	const bank = assertMemoryBankFence(
		tx,
		input.userId,
		input.bankId,
		input.epoch,
	);
	if (bank.revision !== input.expectedRevision)
		throw new Error("memory_publication_stale");
	if (!bank.generation) throw new Error("memory_generation_missing");
	assertCurationPublication(tx, bank.id, bank.epoch);
	assertRelearnedFactsAsked(tx, bank, input.sourceIds);
	tx.update(memorySourceRevisions)
		.set({ state: "accepted", acceptedGeneration: bank.generation })
		.where(
			and(
				eq(memorySourceRevisions.userId, input.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				eq(memorySourceRevisions.state, "staged"),
				inArray(memorySourceRevisions.id, input.sourceIds),
			),
		)
		.run();
	return bank.generation;
}

/**
 * The entries as anyone reads them: the page, recall, the export, a check. Every
 * edited memory in its Edit's own words (`withEditedCards`), and nothing that
 * was withdrawn, also in an older generation still referred to.
 */
export function readPublishedMemory(
	userId: string,
	bankId: string,
	generation?: string,
	database: DatabaseInstance | Tx = db,
	mode: "memory" | "owner-export" = "memory",
) {
	return database.transaction((tx) => {
		const bank = tx
			.select()
			.from(memoryBanks)
			.where(and(eq(memoryBanks.id, bankId), eq(memoryBanks.userId, userId)))
			.get();
		if (!bank) return [];
		assertMemoryBankAccess(tx, userId, bankId, bank.epoch, mode);
		if (
			generation &&
			generation !== bank.generation &&
			generation !== bank.previousGeneration
		)
			throw new Error("memory_generation_stale");
		const selected = generation ?? bank.generation;
		if (!selected) return [];
		const rows = publishedRowsForGeneration(tx, bankId, bank.epoch, selected);
		const accepted = acceptedFacts(tx, bank, new Map(), new Set(), mode);
		return withEditedCards(
			rows,
			editedCards(tx, bank, accepted),
			accepted,
		).filter((row) => {
			const facts = readAcknowledgedFacts(row.sourceFingerprintsJson);
			// A card's facts are those that stand (`editedCards`).
			return (
				!!row.editActionId ||
				(facts.length > 0 &&
					facts.every((f) => accepted.get(f.id)?.text === f.text))
			);
		});
	});
}
