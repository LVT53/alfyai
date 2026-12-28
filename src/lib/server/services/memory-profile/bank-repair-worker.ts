import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryActions,
	memoryDeliveryJobs,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { JobRunContext, Tx } from "../jobs/types";
import { chatToSetAside, repairedSourceId } from "./bank-repair-rules";
import { neverSentAgain } from "./bank-repair-steps";
import { NativeMemoryError } from "./contracts";
import { BANK_REPAIR_WAITING } from "./delivery-policy";
import { recordRefusedSourceEdit } from "./edited-resend";
import {
	forgottenLongEnough,
	learnsForgotten,
	recordForgotten,
} from "./forgotten-messages";
import type { HindsightClient } from "./hindsight-client";
import { parseJsonRecord } from "./internal-json";
import { retainEndRecorded } from "./revisions";

/** How soon a waiting set-aside looks again. */
const RECHECK_MS = 15_000;

/** Where a set-aside stands, in its job's checkpoint. */
interface SetAsideStep {
	/** The id the chat carries since this job made its document deletable. */
	operationId: string;
	/** The id the chat was last sent under. */
	sentAs: string | null;
	deleted: boolean;
}

function savedStep(checkpoint: string | null): SetAsideStep | null {
	const { operationId, sentAs, deleted } = parseJsonRecord(checkpoint);
	return typeof operationId === "string"
		? {
				operationId,
				sentAs: typeof sentAs === "string" ? sentAs : null,
				deleted: deleted === true,
			}
		: null;
}

/** Hands the job back until its next look. */
function stillWaiting(startedAt: number) {
	return new NativeMemoryError(BANK_REPAIR_WAITING, true, {
		retryAfterMs: RECHECK_MS,
		waitStartedAt: startedAt,
	});
}

/** The person's own Edit, Remove or deletion is half done in this bank. */
function changeUnderWay(tx: Tx, bankId: string) {
	return !!tx
		.select({ id: memoryDeliveryJobs.id })
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bankId),
				inArray(memoryDeliveryJobs.kind, ["action", "source_cleanup"]),
				eq(memoryDeliveryJobs.status, "queued"),
				isNotNull(memoryDeliveryJobs.startedAt),
				isNotNull(memoryDeliveryJobs.errorCode),
			),
		)
		.get();
}

/** Whether a changed message's edit of the version before it was planned in full and never ended. */
function halfWrittenEdit(tx: Tx, sourceId: string) {
	return !!tx
		.select({ id: memoryActions.id })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.requestId, sourceId),
				eq(memoryActions.kind, "source_edit"),
				sql`json_type(${memoryActions.intentJson}, '$.proposal') = 'array'`,
				sql`json_extract(${memoryActions.intentJson}, '$.outcome') IS NULL`,
			),
		)
		.get();
}

/**
 * The `bank_repair` job: takes one chat's document out of Hindsight and leaves
 * the chat as never sent, its delivery still failed, for a person to retry.
 * `bank-repair-rules.ts` says when one is queued.
 *
 * Each claim looks once and hands the job back while Hindsight is busy, so it
 * never holds the worker's slot. Before the delete goes out, the chat gets a new
 * operation id in the same write as the checkpoint. Whatever stops this job
 * from there on (a crash, an outage, its last attempt), the chat reads "sent
 * under an id Hindsight never heard of": a delivery that takes it up sends it
 * again, where one that found the old id would take the missing facts for a
 * chat with nothing to learn. Deleting twice is harmless.
 *
 * A chat the person deleted, edited or already had accepted is left alone:
 * the job then ends having settled nothing (`cleanupSettled` stays false).
 */
export async function runBankRepair(
	ctx: JobRunContext<typeof memoryDeliveryJobs>,
	client: HindsightClient,
): Promise<void> {
	const { row } = ctx;
	if (learnsForgotten(row)) return relearnForgotten(ctx, client);
	const sourceId = repairedSourceId(row);
	if (!sourceId) throw new NativeMemoryError("memory_source_missing", false);
	const startedAt = Date.now();
	const chat = (tx: Tx) => chatToSetAside(tx, row.userId, row.bankId, sourceId);
	const waitForHindsight = async () => {
		if ((await client.pendingOperations()).length)
			throw stillWaiting(startedAt);
	};

	let step = savedStep(row.checkpoint);
	const source = db.transaction(chat);
	// Once the document is gone the chat's row must say so, whatever the chat has
	// become since: only the last write decides then.
	if (!source && !step?.deleted) {
		await ctx.succeed();
		return;
	}
	if (
		source &&
		!source.nativeAcknowledged &&
		source.nativeOperationId &&
		source.nativeOperationId !== step?.operationId &&
		!retainEndRecorded(source)
	)
		await assertRetainEnded(client, source.nativeOperationId, startedAt);
	await waitForHindsight();

	if (!step?.deleted) {
		// The delete changes what a half-done Edit or Remove is checking.
		if (db.transaction((tx) => changeUnderWay(tx, row.bankId)))
			throw stillWaiting(startedAt);
		const operationId = randomUUID();
		let begun: SetAsideStep | undefined;
		const saved = await ctx.progress({
			prepareCheckpoint: (tx) => {
				const current = chat(tx);
				if (!current) return null;
				// Its edit of an accepted message was half written: nobody will
				// finish it, so it ends refused, and what it took away stays out.
				if (halfWrittenEdit(tx, current.id))
					recordRefusedSourceEdit(tx, current);
				begun = {
					operationId,
					sentAs:
						current.nativeOperationId === step?.operationId
							? (step?.sentAs ?? null)
							: current.nativeOperationId,
					deleted: false,
				};
				tx.update(memorySourceRevisions)
					.set({
						...neverSentAgain(current, operationId, begun.sentAs),
						// Its facts are still there: it goes on holding its bank.
						nativeSubmitted: true,
					})
					.where(eq(memorySourceRevisions.id, current.id))
					.run();
				return { ...begun };
			},
		});
		if (!saved) return;
		if (!begun) {
			await ctx.succeed();
			return;
		}
		ctx.signal.throwIfAborted();
		await client.deleteDocument(sourceId, () => {
			if (db.transaction(chat)?.nativeOperationId !== operationId)
				throw new NativeMemoryError("memory_source_control_changed", true);
		});
		step = { ...begun, deleted: true };
		if (!(await ctx.progress({ checkpoint: step }))) return;
	}
	// Hindsight drops every observation that rested on the chat's facts and
	// consolidates the other chats' again.
	await waitForHindsight();
	if (
		(await client.list()).some(
			(fact) =>
				fact.fact_type !== "observation" && fact.document_id === sourceId,
		)
	) {
		// Not gone after all: the next attempt deletes it again.
		await ctx.progress({ checkpoint: { ...step, deleted: false } });
		throw new NativeMemoryError("memory_cleanup_incomplete", true);
	}
	const { operationId, sentAs } = step;
	await ctx.succeed({
		apply: (tx) => {
			const current = tx
				.select()
				.from(memorySourceRevisions)
				.where(eq(memorySourceRevisions.id, sourceId))
				.get();
			// Withdrawn meanwhile: its own cleanup job takes it from here.
			if (
				!current ||
				current.nativeOperationId !== operationId ||
				!["pending", "staged"].includes(current.state)
			)
				return;
			tx.update(memorySourceRevisions)
				.set(neverSentAgain(current, randomUUID(), sentAs))
				.where(eq(memorySourceRevisions.id, sourceId))
				.run();
			tx.update(memoryDeliveryJobs)
				.set({ cleanupSettled: true })
				.where(eq(memoryDeliveryJobs.id, row.id))
				.run();
		},
	});
}

/**
 * The same job kind, for a bank's messages that nobody owes any more
 * (`forgotten-messages.ts`). It deletes whatever Hindsight may still hold of
 * them, and records them once more in its last write: also what one of them says
 * now that is on the page, when an earlier wording of it is held. Whatever stops it before that changes nothing they are found by, so the
 * next look finds them again. Something at work in the bank by then ends it.
 */
async function relearnForgotten(
	ctx: JobRunContext<typeof memoryDeliveryJobs>,
	client: HindsightClient,
) {
	const { row } = ctx;
	const startedAt = Date.now();
	const read = (tx: Tx) =>
		forgottenLongEnough(tx, row.userId, row.bankId, row.id, startedAt);
	const found = db.transaction(read);
	if (!found.length) {
		await ctx.succeed();
		return;
	}
	const ids = new Set(found.map(({ living }) => living.id));
	const still = (tx: Tx) => read(tx).filter(({ living }) => ids.has(living.id));
	// A retain still at work would write its facts after the delete.
	if ((await client.pendingOperations()).length) throw stillWaiting(startedAt);
	const documents = new Set(
		found.flatMap(({ lineage }) => lineage.map(({ id }) => id)),
	);
	for (const id of documents) {
		ctx.signal.throwIfAborted();
		await client.deleteDocument(id, () => {
			if (db.transaction(still).length !== ids.size)
				throw new NativeMemoryError("memory_source_control_changed", true);
		});
	}
	if ((await client.pendingOperations()).length) throw stillWaiting(startedAt);
	if (
		(await client.list()).some(({ document_id }) =>
			documents.has(document_id ?? ""),
		)
	)
		throw new NativeMemoryError("memory_cleanup_incomplete", true);
	await ctx.succeed({
		apply: (tx) => {
			const recorded = recordForgotten(tx, still(tx));
			console.warn("[MEMORY] Messages nobody owed are learned again", {
				bankId: row.bankId,
				count: recorded.length,
				sourceIds: recorded.map(({ id }) => id),
			});
		},
	});
}

/** A retain still at work would write its facts after the delete. */
async function assertRetainEnded(
	client: HindsightClient,
	operationId: string,
	startedAt: number,
) {
	let status = "not_found";
	try {
		status = (await client.operation(operationId)).status;
	} catch (error) {
		// Never arrived, or forgotten since.
		if (
			!(error instanceof NativeMemoryError && error.code === "native_not_found")
		)
			throw error;
	}
	if (status === "pending" || status === "processing")
		throw stillWaiting(startedAt);
}
