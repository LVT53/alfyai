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
import type { NativeMemory } from "./contracts";
import { type ActionIntentRecord, parseActionIntent } from "./curation-intent";
import {
	isEditResendWithdrawal,
	memorySaidAt,
	repeatsSource,
} from "./curation-lineage";
import { BANK_BUSY_WAITING, UNPUBLISHED_CHAT_FACTS } from "./delivery-policy";
import { recordNativeFactLabels } from "./fact-labels";
import { NativeMemoryError } from "./hindsight-client";
import { parseJsonRecord } from "./internal-json";
import { splitNativeNotes } from "./presentation";
import {
	assertMemoryActionOriginCurrent,
	assertMemoryBankAccess,
	assertMemoryBankFence,
	assertMemoryCurationSourceCurrent,
	assertMemorySourceCurrent,
	memoryTextHash,
} from "./revisions";
import { parseMemoryItemMetadata } from "./types";
export interface AcknowledgedFact {
	id: string;
	text: string;
	mentionedAt?: string | null;
	assertedAtMs?: number;
}
type StoredFact = AcknowledgedFact & {
	/** A display receipt older versions stored beside a fact; nothing reads it. */
	admittedObservation?: unknown;
	/** On a published row's facts: publication kept the row (`isKeptRow`). */
	kept?: true;
	/**
	 * On a published row's facts: a newer chat had replaced the Edit this fact
	 * is from, so the row was shown without a check for that Edit.
	 */
	replaced?: true;
};

function readStoredFacts(json: string): StoredFact[] {
	const value: unknown = JSON.parse(json);
	if (
		!Array.isArray(value) ||
		value.some(
			(v) => !v || typeof v.id !== "string" || typeof v.text !== "string",
		)
	)
		throw new Error("memory_source_corrupt");
	return value;
}

export function readAcknowledgedFacts(json: string): AcknowledgedFact[] {
	return readStoredFacts(json).map(
		({ admittedObservation: _, kept: __, replaced: ___, ...fact }) => fact,
	);
}

export function memorySupportFingerprint(facts: AcknowledgedFact[]): string {
	return memoryTextHash(
		JSON.stringify(
			facts
				.map(({ id, text }) => [id, text])
				.sort(([a], [b]) => a.localeCompare(b)),
		),
	);
}

export function memoryPresentationFingerprint(
	text: string,
	nativeText: string,
): string {
	return memoryTextHash(JSON.stringify([text, nativeText]));
}

export function publishedRowsForGeneration(
	database: Pick<DatabaseInstance, "select">,
	bankId: string,
	epoch: number,
	generation: string,
) {
	return database
		.select()
		.from(memoryPublishedRows)
		.where(
			and(
				eq(memoryPublishedRows.bankId, bankId),
				eq(memoryPublishedRows.epoch, epoch),
				eq(memoryPublishedRows.generation, generation),
			),
		)
		.all();
}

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

/** Link a durable Edit only to the uniquely supported result of that explicit action. */
export function publishedEditResult(
	tx: Tx,
	action: typeof memoryActions.$inferSelect,
	intent: ActionIntentRecord,
	generation: string,
) {
	if (!action.generation || !action.rowId) return null;
	const row = tx
		.select({ facts: memoryPublishedRows.sourceFingerprintsJson })
		.from(memoryPublishedRows)
		.where(
			and(
				eq(memoryPublishedRows.bankId, action.bankId),
				eq(memoryPublishedRows.epoch, action.epoch),
				eq(memoryPublishedRows.generation, action.generation),
				eq(memoryPublishedRows.nativeId, action.rowId),
			),
		)
		.get();
	if (!row) return null;
	const original = readAcknowledgedFacts(row.facts);
	const originalById = new Map(original.map((fact) => [fact.id, fact.text]));
	const resultFacts = intent.nativeFacts?.length
		? intent.nativeFacts
		: (intent.proposal ?? []).filter(
				(fact) => fact.text.trim() && originalById.has(fact.id),
			);
	if (!resultFacts.length) return null;
	const support = memorySupportFingerprint(resultFacts);
	const ids = new Set(resultFacts.map((fact) => fact.id));
	const matches = tx
		.select()
		.from(memoryPublishedRows)
		.where(
			and(
				eq(memoryPublishedRows.bankId, action.bankId),
				eq(memoryPublishedRows.epoch, action.epoch),
				eq(memoryPublishedRows.generation, generation),
			),
		)
		.all()
		.filter((candidate) =>
			readAcknowledgedFacts(candidate.sourceFingerprintsJson).some((fact) =>
				ids.has(fact.id),
			),
		);
	const match = matches.length === 1 ? matches[0] : undefined;
	if (
		!match ||
		memorySupportFingerprint(
			readAcknowledgedFacts(match.sourceFingerprintsJson),
		) !== support
	)
		return null;
	return {
		rowId: match.nativeId,
		support,
		presentation: memoryPresentationFingerprint(match.text, match.nativeText),
		originSourceIds: [
			...new Set(
				intent.facts
					.filter((fact) => originalById.get(fact.id) === fact.text)
					.map((fact) => fact.sourceId),
			),
		],
	};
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
	const accepted = readPublishedMemory(
		input.userId,
		input.bankId,
		input.generation,
		tx,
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
 * for it here, and comes with the next one's publication. Nothing when no
 * accepted fact went missing; "unverified" while Hindsight no longer holds one
 * of them as it was accepted.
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
	const standing = new Set(
		raw
			.filter(
				({ id, text, document_id }) =>
					accepted.get(id)?.text === text &&
					accepted.get(id)?.source.id === document_id,
			)
			.map(({ id }) => id),
	);
	const captured = publishedEntries(tx, bank);
	// The deleted chat may have been what replaced an Edit: that Edit holds again.
	const holding = new Set(
		acceptedEdits(tx, bank, accepted, captured)
			.filter(({ replaced }) => !replaced)
			.flatMap(({ own }) => [...own]),
	);
	const readable = captured.filter(
		(entry) =>
			!wasUnchecked(entry, holding) &&
			entry.facts.every(({ id, text }) => accepted.get(id)?.text === text),
	);
	const shown = new Set(
		readable.flatMap(({ facts }) => facts.map(({ id }) => id)),
	);
	const excluded = unpublishableEvidence(tx, bank);
	const missing = new Set(
		[
			...captured.flatMap(({ facts }) => facts.map(({ id }) => id)),
			...[...holding].filter((id) => standing.has(id)),
		].filter((id) => {
			const source = accepted.get(id)?.source;
			return (
				source &&
				!shown.has(id) &&
				!excluded.factIds.has(id) &&
				!excluded.sourceIds.has(source.id) &&
				(!input.learningEnabled || isStillTheirs(tx, bank, source))
			);
		}),
	);
	if (!missing.size) return;
	if ([...missing].some((id) => !standing.has(id)))
		return { kind: "unverified" };
	// A kept row comes back by the rule that kept it, so it stays marked.
	const page = readable.filter(({ row }) => row && !isKeptRow(row));
	return {
		kind: "exact",
		memories: [
			...raw,
			...page.map(({ id, nativeText, facts }) => ({
				id,
				text: nativeText,
				fact_type: "observation",
				source_memory_ids: facts.map(({ id }) => id),
			})),
		],
		prepared: new Map(page.map(({ id, text }) => [id, text])),
	};
}

/**
 * Whether a source may still show its facts in this bank: its chat is there, in
 * the same scope and unchanged. Withdrawing the rest is its own job's work;
 * nothing brings one of its facts back meanwhile.
 */
function isStillTheirs(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
	source: typeof memorySourceRevisions.$inferSelect,
) {
	try {
		if (source.eventId === `manual:${source.lineageId}`)
			assertMemoryActionOriginCurrent(tx, bank, source.conversationId);
		else assertMemoryCurationSourceCurrent(tx, source, bank);
		return true;
	} catch {
		return false;
	}
}

export function admittedNativeFacts(
	userId: string,
	bankId: string,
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
		const revoked = tx
			.select()
			.from(memoryRevocations)
			.where(eq(memoryRevocations.bankId, bankId))
			.all();
		return tx
			.select()
			.from(memorySourceRevisions)
			.where(
				and(
					eq(memorySourceRevisions.bankId, bankId),
					eq(memorySourceRevisions.state, "accepted"),
				),
			)
			.all()
			.flatMap((source) =>
				revoked.some((r) => r.sourceId === source.id)
					? []
					: readAcknowledgedFacts(source.acknowledgedFactsJson)
							.filter(
								(f) =>
									!revoked.some(
										(r) =>
											r.nativeFactId === f.id &&
											(r.nativeTextHash === null ||
												r.nativeTextHash === memoryTextHash(f.text)),
									),
							)
							.map((f) => ({ ...f, source })),
			);
	});
}
/**
 * When each admitted fact was last said, in milliseconds: the newest of its
 * sources' dates, where an explicit edit counts as the day it was said again.
 * A fact several sources acknowledge has the newest of them.
 */
export function factSaidTimes(
	facts: ReadonlyArray<{
		id: string;
		source: { assertedAt: Date; explicitEditAt: Date | null };
	}>,
): Map<string, number> {
	const times = new Map<string, number>();
	for (const fact of facts) {
		const said = (
			fact.source.explicitEditAt ?? fact.source.assertedAt
		).getTime();
		const known = times.get(fact.id);
		if (known === undefined || said > known) times.set(fact.id, said);
	}
	return times;
}

/**
 * When the person last said an entry, as an ISO date: the newest of its
 * facts' times (`factSaidTimes`), null when none of them is admitted. Recall
 * puts it after each entry, and Workspace Search shows it on a memory row, so
 * both give one answer.
 */
export function entryLastSaidAt(
	sourceFactIds: readonly string[],
	saidAt: ReadonlyMap<string, number>,
): string | null {
	let newest: number | null = null;
	for (const id of sourceFactIds) {
		const said = saidAt.get(id);
		if (said !== undefined && (newest === null || said > newest)) newest = said;
	}
	return newest === null ? null : new Date(newest).toISOString();
}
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

/** The repair steps a delivery's checkpoint records, or none when it records none. */
function heldRepairSteps(
	checkpoint: string | null,
): Array<{ originalId: string; replacementId: string }> {
	const plan = parseJsonRecord(checkpoint).dependencyRepair;
	if (!plan || typeof plan !== "object" || !("steps" in plan)) return [];
	const steps = (plan as { steps: unknown }).steps;
	return Array.isArray(steps)
		? steps.filter(
				(step): step is { originalId: string; replacementId: string } =>
					typeof step?.originalId === "string" &&
					typeof step?.replacementId === "string",
			)
		: [];
}

/** The code a source delivery ends with when its own final check refused it. */
const HELD_SOURCE_REFUSAL = "memory_dependency_check_rejected";

/**
 * What publication leaves out for good instead of waiting on it, so a
 * refused item does not hold the bank's later learning.
 *
 * Every Remove the person asked for that has not applied keeps its
 * exclusion here, whether its job has ended, is queued again or runs, so
 * the exclusion never lapses between a check and a publication; only the
 * Remove's own job (`ownActionId`), which judges its own candidate, sees
 * past it. It covers the facts the Remove revoked, by id whatever their
 * native text is now; the dependents it held for repair (`repair_held`
 * sources and their replacements, whose extraction read the removed chat);
 * and, once its proposal was saved (its native write may have run before the
 * final check refused the result), the facts that shared an observation with
 * the targeted facts (`familyFactIds`) and the facts its proposal changed:
 * Hindsight rebuilt their observations and nobody approved them. A changed
 * resend refused for good leaves out, whatever its job is doing, every fact
 * its edit took away from the chats it carried, as its refusal recorded
 * them (`excludedFactIds`, the owner's privacy-first rule): a retry never
 * writes its proposal again.
 * A source refused for its content (its delivery failed
 * `memory_dependency_check_rejected`, or its changed resend's source edit was
 * refused for good) never published, and its native facts are left out with
 * it. A source still queued or running is not here: it is waited for, as
 * before.
 */
export function excludedNativeEvidence(
	tx: Tx,
	bank: { id: string; userId: string; epoch: number },
	ownActionId?: string,
) {
	const factIds = new Set<string>();
	const sourceIds = new Set<string>();
	const removals = tx
		.select({ id: memoryActions.id, intentJson: memoryActions.intentJson })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, bank.userId),
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "remove"),
				eq(memoryActions.exclusionAcknowledged, true),
				sql`coalesce(json_extract(${memoryActions.intentJson}, '$.outcome'), '') <> 'accepted'`,
			),
		)
		.all()
		.filter(({ id }) => id !== ownActionId);
	if (removals.length) {
		for (const revocation of tx
			.select({ factId: memoryRevocations.nativeFactId })
			.from(memoryRevocations)
			.where(
				and(
					eq(memoryRevocations.bankId, bank.id),
					eq(memoryRevocations.epoch, bank.epoch),
					inArray(
						memoryRevocations.actionId,
						removals.map(({ id }) => id),
					),
				),
			)
			.all())
			if (revocation.factId) factIds.add(revocation.factId);
		for (const removal of removals) {
			const intent = parseActionIntent(removal.intentJson);
			for (const step of intent.dependencyRepair?.steps ?? []) {
				sourceIds.add(step.originalId);
				sourceIds.add(step.replacementId);
			}
			if (!intent.proposal) continue;
			const original = new Map(intent.facts.map(({ id, text }) => [id, text]));
			for (const id of intent.familyFactIds ?? [...original.keys()])
				factIds.add(id);
			for (const fact of intent.proposal)
				if (original.get(fact.id) !== fact.text) factIds.add(fact.id);
		}
	}
	for (const edit of tx
		.select({ intentJson: memoryActions.intentJson })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, bank.userId),
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "source_edit"),
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'rejected'`,
			),
		)
		.all())
		for (const id of parseActionIntent(edit.intentJson).excludedFactIds ?? [])
			factIds.add(id);
	const sources = tx
		.select({
			id: memorySourceRevisions.id,
			status: memoryDeliveryJobs.status,
			errorCode: memoryDeliveryJobs.errorCode,
			checkpoint: memoryDeliveryJobs.checkpoint,
		})
		.from(memorySourceRevisions)
		.innerJoin(
			memoryDeliveryJobs,
			and(
				eq(memoryDeliveryJobs.sourceId, memorySourceRevisions.id),
				eq(memoryDeliveryJobs.kind, "source"),
			),
		)
		.where(
			and(
				eq(memorySourceRevisions.userId, bank.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				inArray(memorySourceRevisions.state, ["pending", "staged"]),
			),
		)
		.all();
	const waiting = new Set(
		sources
			.filter(({ status }) => status === "queued" || status === "running")
			.map(({ id }) => id),
	);
	// Only a source refused for its content is held: its own final check
	// refused it, or its changed resend's source edit was refused for good
	// (`excludeRefusedSourceEdit` records that as the edit's outcome). A
	// source that failed for another reason (a wait, a hold, a migration step)
	// may still be recovered and published, and is waited for.
	const stopped = sources.filter(
		({ id, status }) =>
			(status === "failed" || status === "cancelled") && !waiting.has(id),
	);
	const refusedEdits = new Set(
		stopped.length
			? tx
					.select({ requestId: memoryActions.requestId })
					.from(memoryActions)
					.where(
						and(
							eq(memoryActions.userId, bank.userId),
							eq(memoryActions.bankId, bank.id),
							eq(memoryActions.epoch, bank.epoch),
							eq(memoryActions.kind, "source_edit"),
							inArray(
								memoryActions.requestId,
								stopped.map(({ id }) => id),
							),
							sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'rejected'`,
						),
					)
					.all()
					.map(({ requestId }) => requestId)
			: [],
	);
	for (const { id, status, errorCode, checkpoint } of stopped) {
		if (
			!(status === "failed" && errorCode === HELD_SOURCE_REFUSAL) &&
			!refusedEdits.has(id)
		)
			continue;
		sourceIds.add(id);
		// The later messages its own dependency repair held, and their
		// replacements: their extraction read the refused resend.
		for (const step of heldRepairSteps(checkpoint)) {
			sourceIds.add(step.originalId);
			sourceIds.add(step.replacementId);
		}
	}
	return { factIds, sourceIds };
}

/**
 * What a publication leaves out (`excludedNativeEvidence`), and with it every
 * withdrawn chat whose document Hindsight still holds. Its own cleanup deletes
 * it, but can come after another chat's delivery: failing that delivery for
 * good left its facts unpublished in Hindsight, which then ended the cleanup,
 * each blocking the other. What Hindsight merged with a withdrawn fact stays
 * out too, until a publication after the cleanup.
 */
export function unpublishableEvidence(
	tx: Tx,
	bank: { id: string; userId: string; epoch: number },
	ownActionId?: string,
) {
	const { factIds, sourceIds } = excludedNativeEvidence(tx, bank, ownActionId);
	for (const { id } of tx
		.select({ id: memorySourceRevisions.id })
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, bank.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				// Sent or not: one that was to be sent again was sent before.
				eq(memorySourceRevisions.state, "revoked"),
			),
		)
		.all())
		sourceIds.add(id);
	return { factIds, sourceIds };
}

/**
 * Hindsight's snapshot without the excluded raw facts and without every
 * observation that rests on one of them, even in part: an observation is the
 * smallest thing publication shows.
 */
export function withoutExcludedEvidence(
	memories: NativeMemory[],
	excluded: {
		factIds: ReadonlySet<string>;
		sourceIds: ReadonlySet<string>;
	},
) {
	if (!excluded.factIds.size && !excluded.sourceIds.size) return memories;
	const dropped = new Set(excluded.factIds);
	for (const memory of memories)
		if (
			memory.fact_type !== "observation" &&
			memory.document_id &&
			excluded.sourceIds.has(memory.document_id)
		)
			dropped.add(memory.id);
	return memories.filter((memory) =>
		memory.fact_type === "observation"
			? !(memory.source_memory_ids ?? []).some((id) => dropped.has(id))
			: !dropped.has(memory.id),
	);
}

/**
 * A writer of the bank whose facts Hindsight may hold unpublished
 * (`unpublishedChats`): a chat, a person's note or a repair's replacement.
 */
export interface UnpublishedChat {
	/** Its source revision, which is also its document in Hindsight. */
	id: string;
	kind: "chat" | "note" | "replacement";
	/** The job that sends and publishes it is queued or running: it will publish or end. */
	live: boolean;
}

/** The owner of a note (`manual:<action id>`) or a replacement (`dependency:<job id>:…`). */
function writerOwner(
	eventId: string,
): { actionId: string } | { jobId: string } | null {
	if (eventId.startsWith("manual:"))
		return { actionId: eventId.slice("manual:".length) };
	const [prefix, jobId] = eventId.split(":");
	return prefix === "dependency" && jobId ? { jobId } : null;
}

/**
 * The bank's writers (source revisions) whose facts Hindsight may hold while
 * nothing published them: sent, not yet published or withdrawn, and not left
 * out for good (`excludedNativeEvidence`). Publication refuses any
 * observation resting on such a fact, so while one is there no other chat,
 * action or cleanup of the bank can publish, and a writer sent meanwhile adds
 * facts that refuse that one's publication in turn (an import, 2026-11-25:
 * one delivery waited on Hindsight, the next was sent, both failed, and so
 * did every later one of the bank). Three kinds: a chat, pending or staged,
 * which its own `source` job sends; a person's note (`manual:<action id>`),
 * pending or staged, which its action's job sends (a failed action takes its
 * note out of Hindsight itself); and a dependency repair's replacement
 * (`repair_held`, `dependency:<job id>:…`), which the repairing job sends. A
 * writer is live while a job that owns it is queued or running, and left out
 * once one succeeded; `ownJobId`'s own writers are never the asker's
 * obstacle. Whether its facts did land is Hindsight's to say: a writer sent
 * whose retain failed holds none.
 */
export function unpublishedChats(
	tx: Tx,
	bank: { id: string; userId: string; epoch: number },
	except: readonly string[] = [],
	ownJobId?: string,
): {
	chats: UnpublishedChat[];
	/** What publication leaves out anyway (`excludedNativeEvidence`): it holds nothing. */
	excluded: ReturnType<typeof excludedNativeEvidence>;
} {
	const revisions = tx
		.select({
			id: memorySourceRevisions.id,
			eventId: memorySourceRevisions.eventId,
			state: memorySourceRevisions.state,
		})
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, bank.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				eq(memorySourceRevisions.nativeSubmitted, true),
				inArray(memorySourceRevisions.state, [
					"pending",
					"staged",
					"repair_held",
				]),
			),
		)
		.all();
	// Nothing listed, nothing to judge: the exclusion read is skipped.
	if (!revisions.length)
		return {
			chats: [],
			excluded: { factIds: new Set<string>(), sourceIds: new Set<string>() },
		};
	const excluded = excludedNativeEvidence(tx, bank);
	const left = new Set([...except, ...excluded.sourceIds]);
	const candidates = revisions.filter(({ id }) => !left.has(id));
	// Each writer's jobs: a chat's own `source` jobs, a note's action jobs, a
	// replacement's repairing job.
	const sourceJobs = tx
		.select({
			id: memoryDeliveryJobs.id,
			sourceId: memoryDeliveryJobs.sourceId,
			status: memoryDeliveryJobs.status,
		})
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.kind, "source"),
				inArray(
					memoryDeliveryJobs.sourceId,
					candidates.map(({ id }) => id),
				),
			),
		)
		.all();
	const owners = candidates.map(({ eventId }) => writerOwner(eventId));
	const actionIds = owners.flatMap((owner) =>
		owner && "actionId" in owner ? [owner.actionId] : [],
	);
	const jobIds = owners.flatMap((owner) =>
		owner && "jobId" in owner ? [owner.jobId] : [],
	);
	const ownerJobs =
		actionIds.length || jobIds.length
			? tx
					.select({
						id: memoryDeliveryJobs.id,
						actionId: memoryDeliveryJobs.actionId,
						status: memoryDeliveryJobs.status,
					})
					.from(memoryDeliveryJobs)
					.where(
						or(
							actionIds.length
								? and(
										eq(memoryDeliveryJobs.kind, "action"),
										inArray(memoryDeliveryJobs.actionId, actionIds),
									)
								: undefined,
							jobIds.length
								? inArray(memoryDeliveryJobs.id, jobIds)
								: undefined,
						),
					)
					.all()
			: [];
	const chats: UnpublishedChat[] = [];
	candidates.forEach(({ id, state }, index) => {
		const owner = owners[index];
		const jobs = sourceJobs.some((job) => job.sourceId === id)
			? state === "repair_held"
				? []
				: sourceJobs.filter((job) => job.sourceId === id)
			: owner && "actionId" in owner && state !== "repair_held"
				? ownerJobs.filter((job) => job.actionId === owner.actionId)
				: owner && "jobId" in owner && state === "repair_held"
					? ownerJobs.filter((job) => job.id === owner.jobId)
					: [];
		// A revision no job of these sends (an original held for its own
		// repair) is that repair's to settle, not a writer here.
		if (!jobs.length) return;
		if (ownJobId && jobs.some((job) => job.id === ownJobId)) return;
		if (jobs.some((job) => job.status === "succeeded")) return;
		chats.push({
			id,
			kind: sourceJobs.some((job) => job.sourceId === id)
				? "chat"
				: state === "repair_held"
					? "replacement"
					: "note",
			live: jobs.some(
				(job) => job.status === "queued" || job.status === "running",
			),
		});
	});
	return { chats, excluded };
}

/**
 * The unpublished writers (`unpublishedChats`) whose facts in this snapshot
 * publication would refuse: a fact an observation rests on, once what
 * publication leaves out anyway is gone with every observation resting on it
 * (`withoutExcludedEvidence`), or one not consolidated yet, which the next
 * consolidation (the asker's own included) will put under an observation. A
 * consolidated fact no observation rests on refuses nothing: publication
 * judges observations.
 */
export function landedChats(
	found: ReturnType<typeof unpublishedChats>,
	memories: NativeMemory[],
): UnpublishedChat[] {
	if (!found.chats.length) return [];
	const judged = withoutExcludedEvidence(memories, found.excluded);
	const cited = new Set(
		judged.flatMap((memory) =>
			memory.fact_type === "observation"
				? (memory.source_memory_ids ?? [])
				: [],
		),
	);
	const landed = new Set<string>();
	for (const fact of judged)
		if (
			fact.fact_type !== "observation" &&
			fact.document_id &&
			(cited.has(fact.id) ||
				!fact.consolidated_at ||
				fact.consolidation_failed_at)
		)
			landed.add(fact.document_id);
	return found.chats.filter((chat) => landed.has(chat.id));
}

/** How soon a job waiting for another chat's delivery looks again. */
const BANK_BUSY_RECHECK_MS = 30_000;

/**
 * What a job does about another chat's unpublished facts: `wait` while that
 * chat's delivery is live (a chat not yet sent, a source cleanup: neither
 * holds that delivery back), `end` at once, retryable, either way (a chat
 * whose own facts are in Hindsight: the claim holds the other behind it, so
 * waiting would hold both). Ending leaves both for the operator's repair
 * (`delivery-policy.ts`).
 */
export type UnpublishedChatAnswer = "wait" | "end";

/** Why a job may not go on while these chats' facts sit unpublished. */
export function unpublishedChatsError(
	chats: UnpublishedChat[],
	answer: UnpublishedChatAnswer,
) {
	return answer === "wait" && chats.some((chat) => chat.live)
		? new NativeMemoryError(BANK_BUSY_WAITING, true, {
				retryAfterMs: BANK_BUSY_RECHECK_MS,
				waitStartedAt: Date.now(),
			})
		: new NativeMemoryError(UNPUBLISHED_CHAT_FACTS, true);
}

/**
 * Keep another delivery from adopting or adding to an unresolved manual
 * candidate. A Remove holds the bank only while its job may still run: once
 * it ended without applying, its exclusion stays (`excludedNativeEvidence`)
 * and the bank learns again.
 */
export function assertCurationPublication(
	tx: Tx,
	bankId: string,
	epoch: number,
	options: { checkedActionIds?: string[]; replaySourceIds?: string[] } = {},
) {
	const replaySources = options.replaySourceIds ?? [];
	const outstanding = tx
		.select({ id: memoryActions.id, kind: memoryActions.kind })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.bankId, bankId),
				eq(memoryActions.epoch, epoch),
				notInArray(memoryActions.id, options.checkedActionIds ?? []),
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
		outstanding.filter(({ kind }) => kind === "remove").map(({ id }) => id),
	);
	if (outstanding.some(({ id, kind }) => kind !== "remove" || !ended.has(id)))
		throw new NativeMemoryError("memory_curation_publication_held", true);
}

/** Accepted edit support cannot authorize a new observation from an unrelated publication. */
function acceptedEditPresentations(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
) {
	const known: Array<{
		row: typeof memoryPublishedRows.$inferSelect;
		facts: AcknowledgedFact[];
	}> = [];
	if (!bank.generation) return known;
	const edits = tx
		.select({
			rowId: memoryActions.resultRowId,
			intentJson: memoryActions.intentJson,
		})
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, bank.userId),
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "edit"),
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted'`,
			),
		)
		.all();
	if (!edits.length) return known;
	const receipts = edits.flatMap(({ rowId, intentJson }) => {
		const intent = parseActionIntent(intentJson);
		return rowId && intent.resultSupport ? [{ rowId, intent }] : [];
	});
	for (const row of publishedRowsForGeneration(
		tx,
		bank.id,
		bank.epoch,
		bank.generation,
	)) {
		const facts = readAcknowledgedFacts(row.sourceFingerprintsJson);
		const support = memorySupportFingerprint(facts);
		const presentation = memoryPresentationFingerprint(
			row.text,
			row.nativeText,
		);
		if (
			!receipts.some(
				({ rowId, intent }) =>
					intent.resultSupport === support &&
					(intent.resultPresentation === presentation ||
						(!intent.resultPresentation &&
							intent.resultGeneration === row.generation &&
							rowId === row.nativeId)),
			)
		)
			continue;
		known.push({ row, facts });
	}
	return known;
}

/** A native rank can select an already approved row through its complete, uniquely captured support. */
export function curatedNativeRankKeys(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
) {
	const keys = new Map<string, string>();
	if (!bank.generation) return keys;

	const captured = publishedRowsForGeneration(
		tx,
		bank.id,
		bank.epoch,
		bank.generation,
	);
	const edited = new Set(
		acceptedEditPresentations(tx, bank).map(({ row }) => row.id),
	);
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
		authored = new Map();
	}
	if (!edited.size && !authored.size) return keys;
	for (const { row, facts } of uniquePublishedSupport(captured)) {
		if (!edited.has(row.id) && authored.get(row.nativeId) !== row.text)
			continue;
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
export function publishedSupportRankKeys(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
) {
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
 * A memory the person edited. What protects it is the accepted Edit itself and
 * the facts that Edit left, for as long as those stand: never what the last
 * generation happened to show, which a deletion, a resend or another chat's
 * publication changes.
 */
export interface AcceptedEdit {
	actionId: string;
	/** When the person edited it: what was said before never overrules it. */
	editedAt: number;
	/** The facts the edit left. A later Edit or Remove of one takes it out. */
	own: ReadonlySet<string>;
	/** What stands for it now: the page's entries that rest on `own`, else its own words. */
	entries: AcceptedEntry[];
}

type AcceptedFact = AcknowledgedFact & {
	source: typeof memorySourceRevisions.$inferSelect;
	/** When the person said it; an unchanged resend keeps the date it repeats. */
	saidAt: number;
};

/** A fact as the person reads it: Hindsight's extraction adds labels after " | ". */
const factWords = ({ text }: { text: string }) => text.split(" | ")[0].trim();

/** Whether publication kept a row that Hindsight itself does not show (`acceptedView`). */
export function isKeptRow(
	row: Pick<typeof memoryPublishedRows.$inferSelect, "sourceFingerprintsJson">,
) {
	return readStoredFacts(row.sourceFingerprintsJson).some(({ kept }) => kept);
}

/**
 * The page as the current generation shows it, the entries that say least
 * first: when several could stand for a fact, the one that repeats least does,
 * and always the same one.
 */
function publishedEntries(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
): AcceptedEntry[] {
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

/**
 * Whether a row was shown while a newer chat replaced an Edit that holds again
 * now (`holding`, the facts such Edits left): what it says of that Edit was
 * never checked, so it is not an accepted entry any more.
 */
function wasUnchecked({ row }: AcceptedEntry, holding: ReadonlySet<string>) {
	return readStoredFacts(row?.sourceFingerprintsJson ?? "[]").some(
		({ id, replaced }) => replaced && holding.has(id),
	);
}

/** The accepted, unrevoked facts, and those of the sources a publication takes in now. */
function acceptedFacts(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
	raw: ReadonlyMap<string, NativeMemory>,
	stagedSourceIds: ReadonlySet<string>,
	mode?: "memory" | "owner-export",
) {
	const facts = new Map<string, AcceptedFact>();
	for (const { source, ...fact } of admittedNativeFacts(
		bank.userId,
		bank.id,
		tx,
		mode,
	))
		facts.set(fact.id, {
			...fact,
			source,
			saidAt: memorySaidAt(tx, source).getTime(),
		});
	if (!stagedSourceIds.size) return facts;
	const revoked = tx
		.select()
		.from(memoryRevocations)
		.where(eq(memoryRevocations.bankId, bank.id))
		.all();
	for (const source of tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				inArray(memorySourceRevisions.id, [...stagedSourceIds]),
				not(inArray(memorySourceRevisions.state, ["accepted", "revoked"])),
			),
		)
		.all()) {
		const acknowledged = readAcknowledgedFacts(source.acknowledgedFactsJson);
		// Before its publication, only Hindsight says what a chat became.
		const own = acknowledged.length
			? acknowledged
			: [...raw.values()].filter((fact) => fact.document_id === source.id);
		for (const { id, text } of own)
			if (
				!revoked.some(
					(row) =>
						row.sourceId === source.id ||
						(row.nativeFactId === id &&
							(row.nativeTextHash === null ||
								row.nativeTextHash === memoryTextHash(text))),
				)
			)
				facts.set(id, {
					id,
					text,
					source,
					saidAt: memorySaidAt(tx, source).getTime(),
				});
	}
	return facts;
}

/** The accepted Edits that still hold, each with the accepted facts it left. */
function acceptedEdits(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
	accepted: ReadonlyMap<string, AcceptedFact>,
	rows: AcceptedEntry[],
) {
	const standing = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				not(eq(memorySourceRevisions.state, "revoked")),
			),
		)
		.all();
	/** Whether a chat was not deleted; one sent again unchanged stands in the resend. */
	const stands = (id: string) =>
		standing.some(
			(source) => source.id === id || repeatsSource(tx, source, id),
		);
	return tx
		.select()
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, bank.userId),
				eq(memoryActions.bankId, bank.id),
				eq(memoryActions.epoch, bank.epoch),
				eq(memoryActions.kind, "edit"),
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted'`,
			),
		)
		.all()
		.map((action) => {
			const intent = parseActionIntent(action.intentJson);
			const before = new Map(intent.facts.map(({ id, text }) => [id, text]));
			const left = (intent.proposal ?? []).filter(({ text }) => text.trim());
			const added = [...accepted.values()].filter(
				(fact) => fact.source.id === intent.addedSourceId,
			);
			let facts: Array<{ id: string; text: string }> = added.length
				? [...added, ...left.filter(({ id, text }) => before.get(id) !== text)]
				: left;
			// An edit recorded before its facts were: the entry it is known by.
			if (!facts.length)
				facts =
					rows.find(
						(row) =>
							memorySupportFingerprint(row.facts) === intent.resultSupport,
					)?.facts ?? [];
			return {
				actionId: action.id,
				editedAt: action.createdAt.getTime(),
				own: new Set(
					facts.flatMap(({ id, text }) =>
						accepted.get(id)?.text === text ? [id] : [],
					),
				),
				/** A newer chat its check found to replace it, while that chat stands. */
				replaced: (intent.supersededBySourceIds ?? []).some(stands),
			};
		});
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

/** What an arriving chat or note's own facts turned one observation into. */
export interface CuratedChange {
	observation: NativeMemory;
	text: string;
	facts: NativeMemory[];
	/** The edited memories this observation would change. */
	edits: AcceptedEdit[];
	/** One of them was edited after the arriving chat was said. */
	late: boolean;
	/** Hindsight also put in something older that the page showed apart from the edit. */
	mixed: boolean;
}

/**
 * Hindsight's snapshot as publication shows it. Hindsight decides how it
 * groups and words its observations, and nobody checks that; two rules hold
 * whatever it did.
 *
 * What rests on an edited memory (`AcceptedEdit`) is shown only as it was
 * accepted. Over the same evidence the accepted words stay. An observation
 * that brings in anything said before the edit is left out: Hindsight may
 * have worded it by the older value. What an arriving source changes is listed
 * (`changes`) and needs its check; only what was said after the edit may join
 * it unchecked later.
 *
 * What our own rules take off the page does not take accepted facts with it:
 * an observation left out here, or because it rests on something excluded,
 * and an entry whose other facts were withdrawn. Such a fact, and every fact
 * an edit left, is shown again unless an observation still shows it: as the
 * entry it was, or in its own accepted words. A kept row stays until
 * Hindsight shows its facts again or they are withdrawn. A fact Hindsight
 * itself shows nowhere, with no rule of ours in play, stays off the page.
 */
export function acceptedView(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
	live: NativeMemory[],
	options: {
		prepared?: ReadonlyMap<string, string>;
		excluded?: ReturnType<typeof excludedNativeEvidence>;
		/** Sources this publication accepts, or a check reads as if it did. */
		stagedSourceIds?: ReadonlySet<string>;
		/** A check of their own judged what those sources change. */
		stagedChecked?: boolean;
		/** What the check of an arriving source decided. */
		review?: Pick<NewAssertionReview, "replacedActionIds" | "setAside">;
		mode?: "memory" | "owner-export";
	} = {},
) {
	const excluded = options.excluded ?? excludedNativeEvidence(tx, bank);
	const staged = options.stagedSourceIds ?? new Set<string>();
	const included = withoutExcludedEvidence(live, excluded);
	const prepared = new Map(options.prepared ?? prepareNativeSnapshot(included));
	const raw = new Map(
		included.filter((m) => m.fact_type !== "observation").map((m) => [m.id, m]),
	);
	const accepted = acceptedFacts(tx, bank, raw, staged, options.mode);
	/** Accepted, not left out, and in Hindsight exactly as it was accepted. */
	const stands = (id: string, text = accepted.get(id)?.text) =>
		text !== undefined &&
		accepted.get(id)?.text === text &&
		raw.get(id)?.text === text &&
		raw.get(id)?.document_id === accepted.get(id)?.source.id;
	const published = publishedEntries(tx, bank);
	const intact = ({ facts }: AcceptedEntry) =>
		facts.length > 0 && facts.every(({ id, text }) => stands(id, text));
	const inOwnWords = (id: string): AcceptedEntry[] => {
		const fact = accepted.get(id);
		if (!fact) return [];
		const text = factWords(fact);
		return [{ id: `stated:${id}`, text, nativeText: text, facts: [fact] }];
	};

	/** Edits the page shows whose facts Hindsight no longer holds as accepted. */
	const lost: AcceptedEdit[] = [];
	const edits: AcceptedEdit[] = [];
	const everyEdit = acceptedEdits(tx, bank, accepted, published);
	const holdingEdits = everyEdit.filter(
		({ actionId, replaced }) =>
			!replaced && !options.review?.replacedActionIds.has(actionId),
	);
	const holding = new Set(holdingEdits.flatMap(({ own }) => [...own]));
	const replacedFacts = new Set(
		everyEdit.flatMap(({ own }) => [...own]).filter((id) => !holding.has(id)),
	);
	const rows = published.filter((entry) => !wasUnchecked(entry, holding));
	for (const { replaced: _, ...edit } of holdingEdits) {
		const shown = rows.filter(({ facts }) =>
			facts.some(({ id }) => edit.own.has(id)),
		);
		const gone = [...edit.own].filter((id) => {
			const owner = accepted.get(id)?.source.id ?? "";
			return (
				!stands(id) &&
				!excluded.factIds.has(id) &&
				!excluded.sourceIds.has(owner) &&
				!staged.has(owner)
			);
		});
		if (
			gone.length &&
			shown.some(({ facts }) => facts.every(({ id }) => edit.own.has(id)))
		)
			lost.push({ ...edit, entries: shown });
		const own = new Set([...edit.own].filter((id) => stands(id)));
		if (!own.size) continue;
		const entries = shown.filter(intact);
		edits.push({
			...edit,
			own,
			entries: entries.length ? entries : [...own].flatMap(inOwnWords),
		});
	}

	const editRows = new Set(edits.flatMap(({ entries }) => entries));
	const reworded = soleObservations(
		[...editRows].flatMap(({ row }) => (row ? [row] : [])),
		rows.flatMap((entry) =>
			entry.row && !editRows.has(entry) ? [entry.row] : [],
		),
		included,
		raw,
	);
	const incoming = options.stagedChecked
		? new Set<string>()
		: sayingSomethingNew(tx, staged);
	const changes: CuratedChange[] = [];
	const shown = new Set<string>();
	/** Facts an observation or an entry stopped showing by a rule of ours. */
	const takenOff = new Set<string>();
	const kept = new Set<string>();
	const cited = new Set(
		live.flatMap((memory) => memory.source_memory_ids ?? []),
	);
	const visible = new Set(included.map(({ id }) => id));
	for (const memory of live)
		if (memory.fact_type === "observation" && !visible.has(memory.id))
			for (const id of memory.source_memory_ids ?? []) takenOff.add(id);
	for (const entry of published)
		if (
			!rows.includes(entry) ||
			(entry.row && isKeptRow(entry.row)) ||
			!intact(entry)
		)
			for (const { id } of entry.facts) takenOff.add(id);

	const memories = included.flatMap((memory) => {
		if (memory.fact_type !== "observation") return [memory];
		const ids = memory.source_memory_ids ?? [];
		const keep = (observation = memory) => {
			for (const id of ids) shown.add(id);
			return [observation];
		};
		const leaveOut = () => {
			for (const id of ids) takenOff.add(id);
			return [];
		};
		const same = reworded.get(memory.id);
		if (same) {
			prepared.set(memory.id, same.text);
			return keep({ ...memory, text: same.nativeText });
		}
		const facts = ids.flatMap((id) => raw.get(id) ?? []);
		const holds = (sourceIds: ReadonlySet<string>) =>
			facts.some((fact) => sourceIds.has(fact.document_id ?? ""));
		if (options.stagedChecked && holds(staged)) return keep();
		const text = prepared.get(memory.id) ?? memory.text;
		const touched = edits.filter(
			({ own, entries }) =>
				ids.some((id) => own.has(id)) &&
				!entries.some(
					(entry) => entry.text === text && entry.nativeText === memory.text,
				),
		);
		const older = ({ own, editedAt }: AcceptedEdit) =>
			ids.filter(
				(id) =>
					!own.has(id) && (accepted.get(id)?.saidAt ?? Infinity) <= editedAt,
			);
		const isIncoming = (id: string) =>
			incoming.has(raw.get(id)?.document_id ?? "");
		if (!holds(incoming))
			return touched.some((edit) => older(edit).length) ? leaveOut() : keep();
		const change: CuratedChange = {
			observation: memory,
			text,
			facts,
			edits: touched,
			late: touched.some((edit) => older(edit).some(isIncoming)),
			mixed: touched.some((edit) =>
				older(edit).some(
					(id) =>
						!isIncoming(id) &&
						!edit.entries.some((entry) =>
							entry.facts.some((fact) => fact.id === id),
						),
				),
			),
		};
		if (options.review?.setAside.has(curatedChangeProof(bank, change)))
			return leaveOut();
		changes.push(change);
		return keep();
	});

	const taken = new Set(live.map(({ id }) => id));
	const show = (entry: AcceptedEntry) => {
		const id = entry.row && taken.has(entry.id) ? entry.row.id : entry.id;
		if (taken.has(id)) return;
		taken.add(id);
		kept.add(id);
		prepared.set(id, entry.text);
		memories.push({
			id,
			text: entry.nativeText,
			fact_type: "observation",
			source_memory_ids: entry.facts.map((fact) => fact.id),
		});
		for (const fact of entry.facts) shown.add(fact.id);
	};
	/** Edits no observation of Hindsight's rests on, not even one left out. */
	const uncited = edits.filter(({ own }) =>
		[...own].some((id) => !cited.has(id)),
	);
	/** Edits whose accepted entry Hindsight now rests on the newer chat alone, by Edit. */
	const supersededBy = new Map<string, string[]>();
	for (const { actionId, editedAt, own, entries } of edits)
		for (const entry of entries) {
			if (!entry.facts.some(({ id }) => own.has(id) && !shown.has(id)))
				continue;
			const rest = entry.facts.filter(({ id }) => !own.has(id));
			const newer = memories.find(
				({ id, fact_type, source_memory_ids: ids = [] }) =>
					fact_type === "observation" &&
					prepared.get(id) === entry.text &&
					ids.length > 0 &&
					ids.every(
						(id) =>
							rest.some((fact) => fact.id === id) &&
							(accepted.get(id)?.saidAt ?? 0) > editedAt,
					),
			);
			if (newer) {
				for (const id of own) replacedFacts.add(id);
				supersededBy.set(
					actionId,
					(newer.source_memory_ids ?? []).flatMap(
						(id) => accepted.get(id)?.source.id ?? [],
					),
				);
			} else show(entry);
		}
	const returns = (id: string) => {
		const fact = accepted.get(id);
		return (
			!!fact &&
			stands(id) &&
			!shown.has(id) &&
			!replacedFacts.has(id) &&
			isStillTheirs(tx, bank, fact.source)
		);
	};
	for (const entry of rows)
		if (
			intact(entry) &&
			entry.facts.every(({ id }) => takenOff.has(id) && returns(id))
		)
			show(entry);
	for (const id of new Set([
		...edits.flatMap(({ own }) => [...own]),
		...takenOff,
	]))
		if (returns(id)) for (const entry of inOwnWords(id)) show(entry);
	return {
		memories,
		prepared,
		kept,
		replacedFacts,
		supersededBy,
		changes,
		uncited,
		lost,
	};
}

/**
 * Of `sourceIds`, those that say something new. A message sent again unchanged
 * was accepted before, and a repair's replacement (`dependency:`) only repeats
 * an accepted chat.
 */
function sayingSomethingNew(tx: Tx, sourceIds: ReadonlySet<string>) {
	if (!sourceIds.size) return new Set<string>();
	return new Set(
		tx
			.select()
			.from(memorySourceRevisions)
			.where(inArray(memorySourceRevisions.id, [...sourceIds]))
			.all()
			.flatMap((source) =>
				source.acceptedGeneration || source.eventId.startsWith("dependency:")
					? []
					: [source.id],
			),
	);
}

/** What a check of `change` judged, so publication can tell it is the same. */
export function curatedChangeProof(
	bank: Pick<typeof memoryBanks.$inferSelect, "generation">,
	{ observation, text, facts, edits }: CuratedChange,
) {
	return memoryTextHash(
		JSON.stringify({
			generation: bank.generation,
			previous: edits
				.flatMap(({ entries }) => entries.map((entry) => entry.id))
				.sort(),
			id: observation.id,
			text,
			nativeText: observation.text,
			facts: facts.map(({ id, text, document_id, mentioned_at }) => [
				id,
				text,
				document_id,
				mentioned_at,
			]),
		}),
	);
}

/** What `verifyNewAssertionCuration` found for one arriving chat or note. */
export interface NewAssertionReview {
	sourceId: string;
	/** The changes that passed their check (`curatedChangeProof`). */
	proofs: ReadonlySet<string>;
	/** The changes left out instead: the arriving chat did not cause them. */
	setAside: ReadonlySet<string>;
	/** The Edits the arriving chat replaced, recorded with its publication. */
	replacedActionIds: ReadonlySet<string>;
}

/** An Edit a newer chat replaced stays replaced for as long as that chat stands. */
function recordReplacedEdits(
	tx: Tx,
	replaced: ReadonlyMap<string, readonly string[]>,
) {
	for (const [actionId, sourceIds] of replaced) {
		const action = tx
			.select()
			.from(memoryActions)
			.where(eq(memoryActions.id, actionId))
			.get();
		if (!action) continue;
		const intent = parseActionIntent(action.intentJson);
		tx.update(memoryActions)
			.set({
				intentJson: JSON.stringify({
					...intent,
					supersededBySourceIds: [
						...new Set([...(intent.supersededBySourceIds ?? []), ...sourceIds]),
					],
				} satisfies ActionIntentRecord),
			})
			.where(eq(memoryActions.id, actionId))
			.run();
	}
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
		verifiedCuratedChanges?: boolean;
		verifiedCuratedDiff?: NewAssertionReview;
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
	// A refused item is left out for good instead of holding the bank, and a
	// memory the person edited stays shown whatever Hindsight did around it.
	const view = acceptedView(tx, bank, input.memories, {
		prepared: snapshot,
		excluded: unpublishableEvidence(tx, bank, input.ownActionId),
		stagedSourceIds: new Set(input.sourceIds),
		stagedChecked: input.verifiedCuratedChanges,
		review: input.verifiedCuratedDiff,
	});
	const { memories, prepared } = view;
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
		const prior = readPublishedMemory(
			input.userId,
			bank.id,
			bank.generation,
			tx,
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
	// What arrives now may only change an edited memory as its check approved.
	// Hindsight regrouping accepted facts on its own needs no approval.
	if (
		!input.verifiedCuratedChanges &&
		(view.lost.length ||
			view.changes.some(
				(change) =>
					change.edits.length &&
					!input.verifiedCuratedDiff?.proofs.has(
						curatedChangeProof(bank, change),
					),
			))
	)
		throw new NativeMemoryError("memory_candidate_curation_drift", true);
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
	const unaccepted = (id: string) => {
		const a = acknowledged.get(id);
		return (
			!a ||
			raw.get(id)?.text !== a.text ||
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
		const failing = ids.filter(unaccepted);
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
	for (const { observation, text } of withoutTwinObservations(
		checked,
		acknowledged,
		bank.generation
			? publishedRowsForGeneration(tx, bank.id, bank.epoch, bank.generation)
			: [],
	)) {
		const ids = observation.source_memory_ids ?? [];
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
						mentionedAt: raw.get(id)?.mentioned_at ?? null,
						assertedAtMs: dates[index],
						...(view.kept.has(observation.id) && { kept: true }),
						...(view.replacedFacts.has(id) && { replaced: true }),
					})),
				),
				updatedAt: new Date(Math.max(...dates)),
			})
			.run();
	}
	const { sourceId, replacedActionIds } = input.verifiedCuratedDiff ?? {};
	recordReplacedEdits(
		tx,
		new Map([
			...view.supersededBy,
			...[...(replacedActionIds ?? [])].map(
				(id) => [id, sourceId ? [sourceId] : []] as const,
			),
		]),
	);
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

/** Revocations are read on every page/detail/recall, including old generation references. */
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
		const admitted = new Map(
			admittedNativeFacts(userId, bankId, database, mode).map((f) => [f.id, f]),
		);
		if (
			generation &&
			generation !== bank.generation &&
			generation !== bank.previousGeneration
		)
			throw new Error("memory_generation_stale");
		const selected = generation ?? bank.generation;
		if (!selected) return [];
		return publishedRowsForGeneration(tx, bankId, bank.epoch, selected).filter(
			(row) => {
				const facts = readAcknowledgedFacts(row.sourceFingerprintsJson);
				return (
					facts.length > 0 &&
					facts.every((f) => admitted.get(f.id)?.text === f.text)
				);
			},
		);
	});
}
