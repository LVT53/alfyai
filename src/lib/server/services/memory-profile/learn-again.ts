// Learning a message anew that had been learned before, without what the person
// took away of it since. It is recorded once more, as a revision of its own whose
// earlier ones are withdrawn, so it is learned whole by the ordinary delivery
// (`resendStandsAlone`), which leaves out what the person took away or corrected
// (`leaveOutTakenAway`), and self-repair, Retry and Administration know it as
// they know any chat.

import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryDeliveryJobs,
	memorySourceRevisions,
	users,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import type { MemoryQueue } from "./bank-repair-steps";
import { isEditResendWithdrawal, memorySaidAt } from "./curation-lineage";
import { livingRevision } from "./dependency-plan";
import { parseJsonRecord } from "./internal-json";
import {
	assertMemoryActionOriginCurrent,
	assertMemoryBankFence,
	assertMemorySourceCurrent,
	recordMemorySource,
	withoutRetainBookkeeping,
} from "./revisions";

type Source = typeof memorySourceRevisions.$inferSelect;

/** Something the person wrote on their Memory page: no message says it. */
export const isNote = (source: Source) => !source.messageId;

/** Every revision of a message, or the note alone. */
export function lineageOf(tx: Tx, source: Source): Source[] {
	if (isNote(source) || !source.conversationId) return [source];
	return tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, source.userId),
				eq(memorySourceRevisions.bankId, source.bankId),
				eq(memorySourceRevisions.epoch, source.epoch),
				eq(memorySourceRevisions.conversationId, source.conversationId),
				eq(memorySourceRevisions.lineageId, source.lineageId),
			),
		)
		.all();
}

/** A wording of the person's that its own delivery has still to learn. */
export const awaitsDelivery = (source: Source) =>
	source.state === "pending" &&
	!source.acceptedGeneration &&
	!source.eventId.startsWith("dependency:");

/**
 * Records each of these messages once more, if it still says what was learned of
 * it and may still be learned here. A message that was changed has a delivery of
 * its own, and one that is gone has nothing to learn. All that was recorded of
 * them before is withdrawn. Their deliveries are `deliverRecorded`'s.
 */
export function recordAnew(tx: Tx, messages: Source[][]) {
	const again = messages.flatMap((lineage) => {
		const live = lineage
			.flatMap((source) => livingRevision(tx, source) ?? [])
			.find((source) => !awaitsDelivery(source) && stillSaid(tx, source));
		return live ? [live] : [];
	});
	for (const source of messages.flat())
		tx.update(memorySourceRevisions)
			.set({
				state: "revoked",
				// Nothing of it is left in Hindsight for a newer wording to edit.
				...(isEditResendWithdrawal(source) && {
					context: JSON.stringify({
						...parseJsonRecord(source.context),
						editResendWithdrawal: false,
					}),
				}),
			})
			.where(eq(memorySourceRevisions.id, source.id))
			.run();
	recordOnceMore(tx, again);
}

/** A new revision of each, as of when it was said, the earliest first. */
function recordOnceMore(tx: Tx, sources: Source[]): Source[] {
	const unsaid = messagesTakenFrom(tx, sources);
	const recorded = new Map<string, Source>();
	for (const { live, saidAt } of sources
		.map((live) => ({ live, saidAt: memorySaidAt(tx, live) }))
		.sort((a, b) => a.saidAt.getTime() - b.saidAt.getTime())) {
		const {
			carriedSourceIds: _carried,
			withdrawnSourceIds: _withdrawn,
			editResendWithdrawal: _resent,
			resendStandsAlone: _alone,
			...context
		} = withoutRetainBookkeeping(parseJsonRecord(live.context));
		recorded.set(
			live.lineageId,
			recordMemorySource({
				userId: live.userId,
				bankId: live.bankId,
				epoch: live.epoch,
				// Its first one is taken: the same words were recorded before.
				eventId: `${messageEvent(live)}:${live.id}`,
				lineageId: live.lineageId,
				text: live.text,
				context: JSON.stringify({
					...context,
					...(Array.isArray(context.messages) && {
						messages: context.messages.flatMap((message) => {
							const parent = revisionOf(tx, message?.sourceId, live);
							// Its words, and what was answered to them, still say it.
							if (parent && unsaid.has(parent.lineageId)) return [];
							const now = parent && recorded.get(parent.lineageId);
							return [now ? { ...message, sourceId: now.id } : message];
						}),
					}),
				}),
				assertedAt: live.assertedAt,
				explicitEditAt:
					saidAt.getTime() === live.assertedAt.getTime() ? undefined : saidAt,
				conversationId: live.conversationId,
				messageId: live.messageId,
				predecessorSourceId: live.id,
			}),
		);
	}
	return [...recorded.values()];
}

/** How a message's words are recorded the first time (`chat-delivery.ts`). */
const messageEvent = ({ messageId, textHash }: Source) =>
	`message:${messageId}:${textHash}`;

/** The rows `recordOnceMore` wrote that were never learned: each names the one it was recorded after. */
const recordedOnceMore = and(
	isNull(memorySourceRevisions.acceptedGeneration),
	sql`${memorySourceRevisions.eventId} = 'message:' || ${memorySourceRevisions.messageId} || ':' || ${memorySourceRevisions.textHash} || ':' || ${memorySourceRevisions.predecessorSourceId}`,
);

/**
 * On the worker's tick: queues what was recorded once more and has no delivery
 * yet. Also what was withdrawn before it was learned because the person switched
 * Memory off: it had been learned before, so once Memory is on it is recorded
 * again, if nothing else of it stands.
 */
export async function deliverRecorded(
	enqueue: MemoryQueue["enqueue"],
): Promise<void> {
	const found = db.transaction((tx) => [
		...undelivered(tx),
		...withdrawnByPause(tx),
	]);
	if (!found.length) return;
	await enqueue((tx) => {
		const paused = Map.groupBy(withdrawnByPause(tx), ({ bankId }) => bankId);
		for (const sources of paused.values()) recordOnceMore(tx, sources);
		return undelivered(tx).map((source) => ({
			userId: source.userId,
			bankId: source.bankId,
			epoch: source.epoch,
			kind: "source" as const,
			sourceId: source.id,
			requestId: `source:${source.id}`,
		}));
	});
}

function undelivered(tx: Tx): Source[] {
	return tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.state, "pending"),
				recordedOnceMore,
				sql`NOT EXISTS (SELECT 1 FROM ${memoryDeliveryJobs} WHERE ${memoryDeliveryJobs.sourceId} = ${memorySourceRevisions.id})`,
			),
		)
		.orderBy(asc(memorySourceRevisions.assertedAt))
		.all()
		.filter((source) => stillSaid(tx, source));
}

function withdrawnByPause(tx: Tx): Source[] {
	return tx
		.select({ source: memorySourceRevisions })
		.from(memorySourceRevisions)
		.innerJoin(users, eq(users.id, memorySourceRevisions.userId))
		.innerJoin(
			memoryAccounts,
			eq(memoryAccounts.userId, memorySourceRevisions.userId),
		)
		.where(
			and(
				eq(memorySourceRevisions.state, "revoked"),
				recordedOnceMore,
				eq(users.memoryEnabled, true),
				// The switch was used since. Any other withdrawal stands.
				ne(
					memorySourceRevisions.controlRevision,
					memoryAccounts.controlRevision,
				),
			),
		)
		.all()
		.map(({ source }) => source)
		.filter(
			(source) =>
				lineageOf(tx, source).every(
					(other) =>
						other.state === "revoked" &&
						other.predecessorSourceId !== source.id,
				) && stillSaid(tx, source),
		);
}

/** The revision an entry of a message's context names. */
function revisionOf(tx: Tx, sourceId: unknown, own: Source) {
	if (sourceId === "$current") return own;
	return typeof sourceId === "string"
		? tx
				.select()
				.from(memorySourceRevisions)
				.where(eq(memorySourceRevisions.id, sourceId))
				.get()
		: undefined;
}

/**
 * The messages of these that the person took something away from or corrected on
 * their Memory page, there or in what another chat said. Learned again they are
 * left out of what is learned beside the others: until their own delivery ends
 * nothing tells which of their words that was, and the answer to them may
 * repeat it.
 */
function messagesTakenFrom(tx: Tx, sources: Source[]) {
	const [first] = sources;
	if (!first) return new Set<string>();
	const lineages = sql.join(
		sources.map(({ lineageId }) => sql`${lineageId}`),
		sql`, `,
	);
	return new Set(
		tx
			.all<{ lineageId: string }>(
				sql`
				SELECT DISTINCT source.lineage_id AS lineageId
				FROM memory_actions action
				JOIN (SELECT '$.facts' AS path UNION ALL SELECT '$.overruledFacts') list
				JOIN json_each(action.intent_json, list.path) fact
				JOIN memory_source_revisions source
					ON source.id = json_extract(fact.value, '$.sourceId')
				WHERE action.user_id = ${first.userId} AND action.bank_id = ${first.bankId}
					AND action.epoch = ${first.epoch}
					AND (action.exclusion_acknowledged = 1
						OR (action.kind = 'edit'
							AND json_extract(action.intent_json, '$.outcome') = 'accepted'))
					AND source.lineage_id IN (${lineages})`,
			)
			.map(({ lineageId }) => lineageId),
	);
}

/**
 * Whether the message is still there in these words, in a chat of this bank
 * that Memory may read. A chat that moved is not learned anew where it was.
 */
function stillSaid(tx: Tx, live: Source) {
	if (!live.messageId) return false;
	const setState = (state: Source["state"]) =>
		tx
			.update(memorySourceRevisions)
			.set({ state })
			.where(eq(memorySourceRevisions.id, live.id))
			.run();
	try {
		// Asked of one that was withdrawn as if it stood.
		if (live.state === "revoked") setState("pending");
		assertMemorySourceCurrent(tx, live.id, live.userId, live.bankId);
		const bank = assertMemoryBankFence(
			tx,
			live.userId,
			live.bankId,
			live.epoch,
		);
		assertMemoryActionOriginCurrent(tx, bank, live.conversationId);
		return true;
	} catch {
		return false;
	} finally {
		if (live.state === "revoked") setState("revoked");
	}
}
