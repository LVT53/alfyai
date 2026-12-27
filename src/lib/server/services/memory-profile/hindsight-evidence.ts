// Who failed: Hindsight, or this job? What self-repair (`bank-repair-rules.ts`)
// and the retry of deletions (`deletion-retry.ts`) ask before either of them
// gives anything up. Reads only.
//
// A code says who reported the failure, never whose fault it was: "Hindsight
// ended the operation as failed" is what a chat it cannot take and a model that
// is away both look like. So such a failure is held against nobody until
// another chat proves that Hindsight, and the model behind it, worked after it.
// Hindsight is one engine for everybody: any account's chat will do. That it
// answers a request proves nothing, since it answers without its model.
//
// The local model that judges for Memory is a third party: a chat that asked it
// something and got no answer is not to blame either, and a learned chat proves
// nothing about it, since most are learned without asking it (`judgeAway`).
//
// "Was it sent?" is two questions, and `nativeSubmitted` answers only the first:
// is a retain of it on its way or done? A chat to be sent again reads no, though
// it was sent before. "May Hindsight hold anything of it?" is no only after a
// DELETE that went through, or when nothing was ever sent (`neverHeld`); whoever
// deletes does not ask, and deletes.

import {
	type AnyColumn,
	and,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	lte,
	ne,
	or,
	sql,
} from "drizzle-orm";
import {
	type memoryBanks,
	memoryDeliveryAttempts,
	memoryDeliveryJobs,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { deliveryRetryStateOf, WORKER_LOST } from "./delivery-policy";
import { RETAIN_RESENT_FROM } from "./revisions";

/** The model that judges could not be reached, or is not set up. */
const JUDGE_AWAY = [
	"memory_curation_admission_required",
	"memory_curation_model_not_local",
	"memory_curation_model_unavailable",
	"memory_curation_model_unconfigured",
	"memory_curation_unavailable",
	"memory_label_unavailable",
];

/** Whether a job ended because the local model that judges gave no answer. */
export function judgeAway(code: string | null): boolean {
	return !!code && JUDGE_AWAY.includes(code);
}

/**
 * Whether a job ended for a reason outside itself, as far as its code tells:
 * something Hindsight said or did not say, a model that judges and gave no
 * answer, or a worker that went away.
 */
export function failedOutside(code: string | null): boolean {
	return (
		!!code &&
		(code.startsWith("native_") || code === WORKER_LOST || judgeAway(code))
	);
}

/** The first two of `failedOutside`, in SQL. */
function modelAwayIn(code: AnyColumn) {
	return or(sql`substr(${code}, 1, 7) = 'native_'`, inArray(code, JUDGE_AWAY));
}

/** `failedOutside`, in SQL. */
export function failedOutsideIn(code: AnyColumn) {
	return or(modelAwayIn(code), eq(code, WORKER_LOST));
}

/** Its retain ended badly with facts in Hindsight: every later try ends at once. */
export const RETAIN_LEFT_FACTS = "native_retain_left_facts";

/**
 * Whether the chat was really sent since its delivery was last reopened, or its
 * facts are there and only the rest was left. A run that met an outage before it
 * sent, or that only heard how an earlier operation had ended, says nothing
 * about the chat.
 */
export function sentSinceReopened(
	job: Pick<typeof memoryDeliveryJobs.$inferSelect, "errorCode" | "retryState">,
	chat: Pick<
		typeof memorySourceRevisions.$inferSelect,
		"nativeSubmitted" | "nativeAcknowledged" | "nativeOperationId"
	>,
	/** What its context has as `RETAIN_RESENT_FROM`. */
	resentFrom: unknown,
): boolean {
	const { reopened } = deliveryRetryStateOf(job.retryState);
	return (
		!reopened ||
		chat.nativeAcknowledged ||
		job.errorCode === RETAIN_LEFT_FACTS ||
		// Set aside since, it has another id again.
		chat.nativeOperationId !== reopened.operationId ||
		// Hindsight did not know the operation, so it was sent under the same id.
		(chat.nativeSubmitted && resentFrom === chat.nativeOperationId) ||
		(chat.nativeSubmitted && !reopened.sent)
	);
}

/** How many of the latest learned chats are looked at. */
const LATEST = 10;

/**
 * The chats learned last with something in them, by a run that sent them: when
 * each run began and ended, epoch ms. One whose facts were there already can be
 * published without the model. A time still to come is a clock that was wrong.
 */
function lastLearned(tx: Tx) {
	const now = Date.now();
	const state = memoryDeliveryJobs.retryState;
	return tx
		.select({
			state,
			startedAt: memoryDeliveryJobs.startedAt,
			endedAt: memoryDeliveryJobs.completedAt,
		})
		.from(memoryDeliveryJobs)
		.innerJoin(
			memorySourceRevisions,
			eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
		)
		.where(
			and(
				eq(memoryDeliveryJobs.kind, "source"),
				eq(memoryDeliveryJobs.status, "succeeded"),
				lte(memoryDeliveryJobs.completedAt, new Date(now)),
				sql`NOT coalesce(CASE WHEN json_valid(${state}) THEN
					json_extract(${state}, '$.reopened.sent') = 1
					AND json_extract(${state}, '$.reopened.operationId') = ${memorySourceRevisions.nativeOperationId} END, 0)`,
				// A chat that left nothing may never have reached the model.
				ne(memorySourceRevisions.acknowledgedFactsJson, "[]"),
			),
		)
		.orderBy(desc(memoryDeliveryJobs.completedAt))
		.limit(LATEST)
		.all()
		.map(({ state, startedAt, endedAt }) => ({
			// A run is everything since the job was first claimed, or reopened: it
			// may have sent the chat at any time in between.
			beganAt:
				deliveryRetryStateOf(state).reopened?.at ?? startedAt?.getTime() ?? 0,
			endedAt: endedAt?.getTime() ?? 0,
		}))
		.filter(({ beganAt }) => beganAt <= now);
}

/**
 * The latest moment, epoch ms, from which on Hindsight is known to have worked:
 * when the run began of a chat that was then learned with something in it. A
 * failure before it says nothing about today; 0 when there is no such chat. The
 * beginning, not the end: a chat whose facts were made before an outage can
 * still be published in the middle of it.
 */
export function hindsightWorkedSince(tx: Tx): number {
	return Math.max(0, ...lastLearned(tx).map(({ beganAt }) => beganAt));
}

/**
 * Since when, epoch ms, this bank's chats have been waiting for Hindsight or the
 * model that judges, or failing on them, with nothing learned anywhere since; null while they are not.
 * A chat that takes its time counts too: only how long this lasts tells the two
 * apart, and no chat waits for two hours while Hindsight works.
 */
export function hindsightAwaySince(tx: Tx, bankId: string): number | null {
	const learnedAt = lastLearned(tx)[0]?.endedAt ?? 0;
	return (
		tx
			.select({ at: memoryDeliveryAttempts.createdAt })
			.from(memoryDeliveryJobs)
			.innerJoin(
				memorySourceRevisions,
				eq(memorySourceRevisions.id, memoryDeliveryJobs.sourceId),
			)
			.innerJoin(
				memoryDeliveryAttempts,
				eq(memoryDeliveryAttempts.jobId, memoryDeliveryJobs.id),
			)
			.where(
				and(
					eq(memoryDeliveryJobs.bankId, bankId),
					eq(memoryDeliveryJobs.kind, "source"),
					inArray(memoryDeliveryJobs.status, ["failed", "queued", "running"]),
					inArray(memorySourceRevisions.state, ["pending", "staged"]),
					modelAwayIn(memoryDeliveryAttempts.errorCode),
					gte(memoryDeliveryAttempts.createdAt, new Date(learnedAt)),
				),
			)
			.orderBy(memoryDeliveryAttempts.createdAt)
			.limit(1)
			.get()
			?.at.getTime() ?? null
	);
}

/**
 * The same for the banks one of whose chats is on such a try right now, by
 * person. It is no failed one meanwhile, and a try can last over an hour.
 */
export function hindsightAwayDuringTries(
	tx: Tx,
): Array<{ userId: string; since: number }> {
	const state = memoryDeliveryJobs.retryState;
	return tx
		.selectDistinct({
			userId: memoryDeliveryJobs.userId,
			bankId: memoryDeliveryJobs.bankId,
		})
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.kind, "source"),
				inArray(memoryDeliveryJobs.status, ["queued", "running"]),
				sql`CASE WHEN json_valid(${state}) THEN
					json_extract(${state}, '$.repair.outages') > 0
					AND coalesce(json_extract(${state}, '$.repair.proven'), 0) = 0 END`,
			),
		)
		.all()
		.flatMap(({ userId, bankId }) => {
			const since = hindsightAwaySince(tx, bankId);
			return since === null ? [] : [{ userId, since }];
		});
}

/**
 * Whether nothing of this bank can be in Hindsight: nothing was published, and no
 * chat of it was ever sent, one that is to be sent again included. Only then does
 * a bank Hindsight does not know mean that nothing is there; one that may have
 * held something and is gone is an error.
 */
export function neverHeld(
	tx: Tx,
	bank: Pick<typeof memoryBanks.$inferSelect, "id" | "generation">,
): boolean {
	const { context } = memorySourceRevisions;
	return (
		!bank.generation &&
		!tx
			.select({ id: memorySourceRevisions.id })
			.from(memorySourceRevisions)
			.where(
				and(
					eq(memorySourceRevisions.bankId, bank.id),
					or(
						eq(memorySourceRevisions.nativeSubmitted, true),
						eq(memorySourceRevisions.nativeAcknowledged, true),
						isNotNull(memorySourceRevisions.acceptedGeneration),
						sql`CASE WHEN json_valid(${context}) THEN
							json_type(${context}, ${`$.${RETAIN_RESENT_FROM}`}) IS NOT NULL END`,
					),
				),
			)
			.limit(1)
			.get()
	);
}
