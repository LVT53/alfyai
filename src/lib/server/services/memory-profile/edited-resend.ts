import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import {
	memoryActions,
	memoryDeliveryJobs,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import {
	isEditResendWithdrawal,
	memorySourcePredecessors,
} from "./curation-lineage";
import { parseJsonRecord } from "./internal-json";
import { readAcknowledgedFacts } from "./publication";
import { memoryTextHash } from "./revisions";

type Source = typeof memorySourceRevisions.$inferSelect;

/** In a resend's context: it was sent as a message of its own, so a retry goes on so. */
export const RESEND_STANDS_ALONE = "resendStandsAlone";

/**
 * Whether a resend has no earlier version left to edit, so that it is learned
 * whole, like a message said for the first time: the earlier version was never
 * accepted, or its cleanup took it out of Hindsight before this one was sent.
 * Returns the never accepted versions whose withdrawal it ends, or null.
 *
 * Never when anything the person did on the Memory page, or a removal, rests
 * on an earlier version: learning the whole message again could bring back
 * what it took away, and nothing here can check that. Never beside another
 * resend of the same version that was accepted, and never for one already sent
 * as an edit.
 */
export function resendStandsAlone(tx: Tx, source: Source): Source[] | null {
	if (
		!source.eventId.startsWith("message:") ||
		!source.predecessorSourceId ||
		(source.nativeSubmitted &&
			parseJsonRecord(source.context)[RESEND_STANDS_ALONE] !== true)
	)
		return null;
	const lineage = [...memorySourcePredecessors(tx, source)];
	const unaccepted: Source[] = [];
	const superseded: string[] = [];
	let alone = false;
	for (const previous of lineage) {
		if (previous.state !== "revoked") return null;
		superseded.push(previous.id);
		if (!isEditResendWithdrawal(previous)) {
			alone = cleanupBegan(tx, previous);
			break;
		}
		if (
			previous.acceptedGeneration ||
			previous.acknowledgedFactsJson !== "[]" ||
			parseJsonRecord(previous.context).carriedSourceIds !== undefined
		)
			return null;
		unaccepted.push(previous);
		if (previous.textHash !== source.textHash) {
			alone = true;
			break;
		}
		// Sent unchanged again: what its first sending left is checked as before.
		if (previous.nativeSubmitted) return null;
	}
	if (
		!alone ||
		acceptedSibling(tx, source, superseded) ||
		lineageCurated(tx, source, lineage)
	)
		return null;
	return unaccepted;
}

function cleanupBegan(tx: Tx, source: Source): boolean {
	return !!tx
		.select({ id: memoryDeliveryJobs.id })
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.sourceId, source.id),
				eq(memoryDeliveryJobs.kind, "source_cleanup"),
				isNotNull(memoryDeliveryJobs.startedAt),
			),
		)
		.get();
}

/** Another resend of one of these versions was accepted in this one's place. */
function acceptedSibling(tx: Tx, source: Source, superseded: string[]) {
	const own = new Set([source.id, ...superseded]);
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

/** Whether a Remove, an Edit or any other correction rests on one of these versions. */
function lineageCurated(tx: Tx, source: Source, lineage: Source[]): boolean {
	const cited = tx
		.select({ id: memoryActions.id })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.bankId, source.bankId),
				eq(memoryActions.epoch, source.epoch),
				or(
					eq(memoryActions.requestId, source.id),
					...lineage.map(
						({ id }) => sql`instr(${memoryActions.intentJson}, ${id}) > 0`,
					),
				),
				// The message's own earlier, accepted edits take nothing else away.
				sql`NOT (${memoryActions.kind} = 'source_edit'
					AND ${memoryActions.requestId} <> ${source.id}
					AND coalesce(json_extract(${memoryActions.intentJson}, '$.outcome'), '') = 'accepted')`,
			),
		)
		.get();
	if (cited) return true;
	const facts = new Map(
		lineage.flatMap((previous) =>
			readAcknowledgedFacts(previous.acknowledgedFactsJson).map(
				({ id, text }) => [id, memoryTextHash(text)] as const,
			),
		),
	);
	return (
		facts.size > 0 &&
		tx
			.select()
			.from(memoryRevocations)
			.where(
				and(
					eq(memoryRevocations.bankId, source.bankId),
					eq(memoryRevocations.epoch, source.epoch),
					inArray(memoryRevocations.nativeFactId, [...facts.keys()]),
				),
			)
			.all()
			.some(
				({ nativeFactId, nativeTextHash }) =>
					!nativeTextHash || facts.get(nativeFactId ?? "") === nativeTextHash,
			)
	);
}
