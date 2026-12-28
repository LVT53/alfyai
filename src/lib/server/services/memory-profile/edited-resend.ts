import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
	memoryActions,
	memoryBanks,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import {
	publishedRowsForGeneration,
	readAcknowledgedFacts,
} from "./accepted-facts";
import {
	parseActionIntent,
	sourceEditChangedFacts,
	sourceEditTakenFacts,
} from "./curation-intent";
import {
	isEditResendWithdrawal,
	memorySourcePredecessors,
} from "./curation-lineage";
import { parseJsonRecord } from "./internal-json";
import { revokeMemorySources } from "./revisions";

type Source = typeof memorySourceRevisions.$inferSelect;
/** The Memory queue's own enqueue, handed in by the job that runs. */
export type EnqueueCleanups = (
	prepare: (tx: Tx) => Array<
		Pick<Source, "userId" | "bankId" | "epoch"> & {
			kind: "source_cleanup";
			sourceId: string;
			requestId: string;
		}
	>,
) => Promise<unknown>;

/** In a resend's context: it was sent as a message of its own, so a retry goes on so. */
export const RESEND_STANDS_ALONE = "resendStandsAlone";

/**
 * Whether a resend is learned whole, like a message said for the first time,
 * because it has no earlier version left to edit:
 *
 * - the earlier version was never accepted, is no longer on record, or was
 *   withdrawn for good (its cleanup takes it out of Hindsight);
 * - or this one was refused as an edit of it, which no retry would change.
 *
 * Returns the never accepted versions whose withdrawal it ends, or null.
 *
 * What the person took away from an earlier version on their Memory page must
 * not come back with it: `leaveOutTakenAway` (`curation-runner.ts`) sees to
 * that before anything is published. Never beside another resend of the same
 * version that was accepted, and never for one already sent as an edit: that
 * one is set aside first (`bank-repair-rules.ts`).
 */
export function resendStandsAlone(tx: Tx, source: Source): Source[] | null {
	if (
		!source.eventId.startsWith("message:") ||
		!source.predecessorSourceId ||
		(source.nativeSubmitted &&
			parseJsonRecord(source.context)[RESEND_STANDS_ALONE] !== true)
	)
		return null;
	const unaccepted: Source[] = [];
	const superseded: string[] = [];
	let alone = wasRefusedAsEdit(tx, source);
	let accepted = false;
	for (const previous of memorySourcePredecessors(tx, source)) {
		if (previous.state !== "revoked") return null;
		superseded.push(previous.id);
		if (!isEditResendWithdrawal(previous)) {
			alone = true;
			break;
		}
		accepted =
			!!previous.acceptedGeneration ||
			previous.acknowledgedFactsJson !== "[]" ||
			parseJsonRecord(previous.context).carriedSourceIds !== undefined;
		if (accepted) break;
		unaccepted.push(previous);
		if (previous.textHash !== source.textHash) {
			alone = true;
			break;
		}
	}
	// Nothing of it was learned before. Whether it was sent is not asked: one to
	// be sent again reads as not sent, and Hindsight may still hold it.
	if (!accepted) alone = true;
	return alone && !acceptedSibling(tx, source, superseded) ? unaccepted : null;
}

/**
 * Withdraws the accepted versions a message learned on its own has replaced: a
 * refused edit had left standing what it did not take away, and no later
 * version could reach that. The message now says all that is left of them, so
 * nothing of them stays, and nothing they share with it is there twice.
 */
export async function withdrawEarlierVersions(
	source: Source,
	assertCurrent: (tx: Tx) => unknown,
	enqueue: EnqueueCleanups,
): Promise<void> {
	await enqueue((tx) => {
		assertCurrent(tx);
		const ids = [...memorySourcePredecessors(tx, source)].flatMap((earlier) =>
			earlier.state === "accepted" && earlier.eventId.startsWith("message:")
				? [earlier.id]
				: [],
		);
		revokeMemorySources(source.userId, ids);
		return ids.map((sourceId) => ({
			userId: source.userId,
			bankId: source.bankId,
			epoch: source.epoch,
			kind: "source_cleanup",
			sourceId,
			requestId: `source-replaced-cleanup:${sourceId}`,
		}));
	});
}

function wasRefusedAsEdit(tx: Tx, source: Source): boolean {
	return !!tx
		.select({ id: memoryActions.id })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, source.userId),
				eq(memoryActions.requestId, source.id),
				eq(memoryActions.kind, "source_edit"),
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'rejected'`,
			),
		)
		.get();
}

/** Another resend of one of these versions was accepted in this one's place. */
function acceptedSibling(tx: Tx, source: Source, superseded: string[]) {
	const own = new Set([source.id, ...superseded]);
	if (!superseded.length) return false;
	return tx
		.select({
			id: memorySourceRevisions.id,
			state: memorySourceRevisions.state,
			acceptedGeneration: memorySourceRevisions.acceptedGeneration,
		})
		.from(memorySourceRevisions)
		.where(inArray(memorySourceRevisions.predecessorSourceId, superseded))
		.all()
		.some(
			(other) =>
				!own.has(other.id) &&
				(other.acceptedGeneration !== null ||
					(other.state !== "pending" && other.state !== "revoked")),
		);
}

/**
 * Records that a changed message was refused for good as an edit of its earlier
 * version, with what stays out for it (`excludeRefusedSourceEdit`): the facts
 * its edit took away, and every fact shown together with one of them, of which
 * those another chat said still get their own line (`saidElsewhere`). Returns
 * what the refused edit changed and took away, or null when there is nothing to
 * record: it was accepted, never written, or refused before this rule.
 */
export function recordRefusedSourceEdit(tx: Tx, source: Source) {
	const action = tx
		.select()
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, source.userId),
				eq(memoryActions.requestId, source.id),
				eq(memoryActions.kind, "source_edit"),
			),
		)
		.get();
	if (!action) return null;
	const intent = parseActionIntent(action.intentJson);
	if (
		intent.outcome === "accepted" ||
		(intent.outcome === "rejected" && !intent.excludedFactIds)
	)
		return null;
	const protectedSources = new Set(
		(intent.sourceIds.length
			? tx
					.select({
						id: memorySourceRevisions.id,
						eventId: memorySourceRevisions.eventId,
					})
					.from(memorySourceRevisions)
					.where(
						and(
							eq(memorySourceRevisions.bankId, action.bankId),
							inArray(memorySourceRevisions.id, intent.sourceIds),
						),
					)
					.all()
			: []
		)
			.filter(({ eventId }) => eventId.startsWith("manual:"))
			.map(({ id }) => id),
	);
	const taken = sourceEditTakenFacts(intent, protectedSources);
	const takenIds = new Set(taken.map(({ id }) => id));
	const family = new Set(takenIds);
	const generation = tx
		.select({ generation: memoryBanks.generation })
		.from(memoryBanks)
		.where(eq(memoryBanks.id, action.bankId))
		.get()?.generation;
	if (takenIds.size && generation)
		for (const row of publishedRowsForGeneration(
			tx,
			action.bankId,
			action.epoch,
			generation,
		)) {
			const ids = readAcknowledgedFacts(row.sourceFingerprintsJson).map(
				({ id }) => id,
			);
			if (ids.some((id) => takenIds.has(id)))
				for (const id of ids) family.add(id);
		}
	tx.update(memoryActions)
		.set({
			intentJson: JSON.stringify({
				...intent,
				outcome: "rejected",
				excludedFactIds: [
					...new Set([...(intent.excludedFactIds ?? []), ...family]),
				],
			}),
		})
		.where(eq(memoryActions.id, action.id))
		.run();
	const revoked = new Set(
		tx
			.select({ factId: memoryRevocations.nativeFactId })
			.from(memoryRevocations)
			.where(
				and(
					eq(memoryRevocations.bankId, action.bankId),
					eq(memoryRevocations.epoch, action.epoch),
					eq(memoryRevocations.actionId, action.id),
					isNull(memoryRevocations.nativeTextHash),
				),
			)
			.all()
			.map(({ factId }) => factId),
	);
	for (const id of takenIds)
		if (!revoked.has(id))
			tx.insert(memoryRevocations)
				.values({
					id: randomUUID(),
					userId: action.userId,
					bankId: action.bankId,
					epoch: action.epoch,
					nativeFactId: id,
					actionId: action.id,
				})
				.run();
	return { changed: sourceEditChangedFacts(intent), taken };
}
