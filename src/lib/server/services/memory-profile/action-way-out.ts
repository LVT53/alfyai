// The end of an Edit or a Remove that could not finish, however it got there.
//
// Both change Hindsight in many steps, and each step expects the chats to be as
// the one before left them. So there is no end to the ways one can stop, and a
// Remove or an Edit left half done holds its account's learning. Once its tries
// are used up (`wayOutIsDue`), its job no longer goes on from what it had
// planned. It takes the chats it touched out of Hindsight, asks no judge, and
// ends: a Remove is done, an Edit is refused, and the person's earlier words
// stand. Every message that still says what was learned of it is recorded once
// more, as a message of its own, and learned by the ordinary delivery. That one
// leaves out what the person took away or corrected, by its meaning
// (`leaveOutTakenAway`), and self-repair, Retry and Administration know it.
//
// Until those are learned again their entries are off the page. The deletes come
// first and may be repeated; ending the action and recording the messages are
// one write, and the worker's tick queues what was recorded
// (`deliverRecorded`), so a crash loses none and doubles none.
//
// What has to be learned again is a debt from before the first DELETE: the
// action's own row says which messages (`wayOut`), and an Edit's also that it is
// refused and being undone. Memory switched off, a pause, a restart, a Retry or
// a release that knows none of this may stop the job in between. None ends the
// debt: only recording the messages does, or the person deleting them.
//
// It has two states there. Begun, it holds the bank's publications: what it is
// deleting may still be in Hindsight. Cleared, once a list shows that nothing of
// it is, it holds nobody. Several being ended at once each reach the second
// without a publication, so none waits for another. A document Hindsight will
// not let go of keeps it in the first: it is tried for ever, an hour apart, and
// Administration says so (`deletionsGoingOn`).

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, like, ne, or } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	memoryActions,
	type memoryBanks,
	type memoryDeliveryJobs,
	memoryRevocations,
	memorySourceRevisions,
	users,
} from "$lib/server/db/schema";
import type { JobRunContext, Tx } from "../jobs/types";
import { readAcknowledgedFacts } from "./accepted-facts";
import { NativeMemoryError } from "./contracts";
import { type ActionIntentRecord, parseActionIntent } from "./curation-intent";
import { deliveryRetryStateOf, type RepairTries } from "./delivery-policy";
import {
	holdExplicitDependents,
	readDependencyRepairPlan,
} from "./dependency-plan";
import type { NativeSettlement } from "./dependency-repair";
import type { HindsightClient } from "./hindsight-client";
import { awaitsDelivery, isNote, lineageOf, recordAnew } from "./learn-again";
import { publishNativeSnapshot } from "./publication";
import { assertMemoryBankAccess, memoryTextHash } from "./revisions";

type Source = typeof memorySourceRevisions.$inferSelect;
type Action = typeof memoryActions.$inferSelect;
type Context = JobRunContext<typeof memoryDeliveryJobs>;

/** Its own failures: one more try as it was meant, like a chat's. */
const OWN_TRIES = 1;
/** Failures of Hindsight's, each after Hindsight was known to have worked again. */
const PROVEN_TRIES = 2;

/** Hindsight answers, and does not let go of a document. */
export const WILL_NOT_LEAVE = "memory_cleanup_incomplete";

/** Hindsight said no to a request, rather than nothing. */
const isRefusal = (error: unknown) =>
	error instanceof NativeMemoryError &&
	error.code === "native_unavailable" &&
	!error.retryable;

/** Whether an Edit or Remove reopened with these tries takes the way out. */
export function wayOutIsDue({ tried, proven }: Readonly<RepairTries>) {
	return tried > OWN_TRIES || proven > PROVEN_TRIES;
}

/** What was learned beside these, held until it is learned again. */
function heldBeside(tx: Tx, ctx: Context, sourceIds: string[]) {
	try {
		return holdExplicitDependents(
			tx,
			ctx.row.userId,
			ctx.row.bankId,
			ctx.row.epoch,
			sourceIds,
		);
	} catch (error) {
		// Too many for one repair, or in a circle: those the action had planned
		// itself are known without it.
		if (
			error instanceof NativeMemoryError &&
			["memory_dependency_limit", "memory_dependency_cycle"].includes(
				error.code,
			)
		)
			return [];
		throw error;
	}
}

/** The notes and messages an action touched or was about to, one list of revisions each. */
function touched(
	tx: Tx,
	ctx: Context,
	action: Action,
	intent: ActionIntentRecord,
) {
	const plan = readDependencyRepairPlan(
		ctx.row.checkpoint ?? action.intentJson ?? "{}",
		ctx.row,
	);
	const held = heldBeside(tx, ctx, intent.sourceIds);
	const ids = [
		...intent.sourceIds,
		// Those an earlier run deleted: a job loses its checkpoint when it fails.
		...(intent.wayOut?.sourceIds ?? []),
		...intent.facts.map(({ sourceId }) => sourceId),
		...(plan?.steps ?? []).flatMap((step) => [
			step.originalId,
			step.replacementId,
		]),
		...held.map(({ id }) => id),
	];
	const found = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, ctx.row.userId),
				eq(memorySourceRevisions.bankId, ctx.row.bankId),
				eq(memorySourceRevisions.epoch, ctx.row.epoch),
				or(
					inArray(memorySourceRevisions.id, [...new Set(ids)]),
					like(memorySourceRevisions.eventId, `dependency:${ctx.row.id}:%`),
				),
				ne(memorySourceRevisions.id, intent.addedSourceId ?? ""),
			),
		)
		.all();
	const seen = new Set<string>();
	const messages: Source[][] = [];
	for (const source of found.filter((row) => !isNote(row))) {
		if (seen.has(source.id)) continue;
		const lineage = lineageOf(tx, source);
		for (const { id } of lineage) seen.add(id);
		messages.push(lineage.filter((row) => !awaitsDelivery(row)));
	}
	return { messages, notes: found.filter(isNote) };
}

/** What a Remove takes out of each fact, and an Edit had changed of it. */
function factsAfter(action: Action, intent: ActionIntentRecord) {
	const entry = new Set(
		intent.entryFactIds ?? intent.facts.map(({ id }) => id),
	);
	const proposed = new Map(
		(intent.proposal ?? []).map(({ id, text }) => [id, text]),
	);
	return intent.facts.flatMap((fact) => {
		// Never planned: nobody said which part of a fact the entry was.
		const now = intent.proposal
			? (proposed.get(fact.id) ?? fact.text)
			: entry.has(fact.id)
				? ""
				: fact.text;
		return now === fact.text
			? []
			: [{ ...fact, now: action.kind === "remove" ? now : fact.text }];
	});
}

/** Facts of an Edit that something else took away meanwhile: not to be put back. */
function takenByOthers(action: Action, intent: ActionIntentRecord) {
	const texts = new Map(intent.facts.map(({ id, text }) => [id, text]));
	return new Set(
		db
			.select()
			.from(memoryRevocations)
			.where(
				and(
					eq(memoryRevocations.bankId, action.bankId),
					eq(memoryRevocations.epoch, action.epoch),
					inArray(memoryRevocations.nativeFactId, [...texts.keys()]),
				),
			)
			.all()
			.filter(
				({ nativeFactId, nativeTextHash }) =>
					!nativeTextHash ||
					nativeTextHash ===
						memoryTextHash(texts.get(nativeFactId ?? "") ?? ""),
			)
			.map(({ nativeFactId }) => nativeFactId),
	);
}

/**
 * Ends this Edit or Remove if its tries are used up. False: it is not due, and
 * the job goes on as it was meant.
 */
export async function endStuckAction(
	ctx: Context,
	client: HindsightClient,
	native: NativeSettlement,
): Promise<boolean> {
	const actionId = ctx.row.actionId ?? "";
	const read = (tx: Tx) => {
		const action = tx
			.select()
			.from(memoryActions)
			.where(eq(memoryActions.id, actionId))
			.get();
		if (!action || (action.kind !== "edit" && action.kind !== "remove"))
			return undefined;
		const intent = parseActionIntent(action.intentJson);
		const isOpen =
			action.kind === "remove"
				? action.cleanupPending && intent.outcome !== "accepted"
				: intent.outcome === undefined ||
					intent.rollbackPending === true ||
					(intent.outcome === "rejected" && action.cleanupPending);
		return isOpen ? { action, intent } : undefined;
	};
	const stuck = db.transaction(read);
	if (
		!stuck ||
		!(
			stuck.intent.wayOut ||
			wayOutIsDue(deliveryRetryStateOf(ctx.row.retryState).repair)
		)
	)
		return false;
	const { action } = stuck;
	const fence = (tx: Tx) => {
		const bank = assertMemoryBankAccess(
			tx,
			ctx.row.userId,
			ctx.row.bankId,
			ctx.row.epoch,
			"owner-export",
		);
		const now = read(tx);
		if (!now) throw new NativeMemoryError("memory_cancelled", false);
		return { bank, ...now };
	};
	const isOn = (tx: Tx) =>
		!!tx
			.select({ on: users.memoryEnabled })
			.from(users)
			.where(eq(users.id, ctx.row.userId))
			.get()?.on;

	let work: ReturnType<typeof touched> | undefined;
	if (
		!(await ctx.write((tx) => {
			const { action, intent } = fence(tx);
			work = touched(tx, ctx, action, intent);
			const owed = [...work.messages.flat(), ...work.notes].map(({ id }) => id);
			// Another repair may have learned one of these messages again and go on
			// from that: it has to find that this is gone, and learn it anew.
			tx.update(memorySourceRevisions)
				.set({ state: "revoked" })
				.where(
					and(
						inArray(memorySourceRevisions.id, owed),
						eq(memorySourceRevisions.state, "repair_held"),
						isNull(memorySourceRevisions.acceptedGeneration),
						like(memorySourceRevisions.eventId, "dependency:%"),
					),
				)
				.run();
			const known = new Set(intent.wayOut?.sourceIds);
			const begun: ActionIntentRecord = {
				...intent,
				wayOut: {
					begun: true,
					sourceIds: owed,
					// Still true of these, unless one was learned anew since.
					...(intent.wayOut?.cleared &&
						owed.every((id) => known.has(id)) && { cleared: true }),
				},
				// From here on an Edit is refused and being undone, and whatever knows
				// that of any other knows it of this one: Memory off and on again,
				// Retry, and the publications that wait for it.
				...(action.kind === "edit" && {
					outcome: "rejected",
					rejectionCode: intent.rejectionCode ?? "memory_edit_rejected",
					rollbackPending: true,
				}),
			};
			tx.update(memoryActions)
				.set({ cleanupPending: true, intentJson: JSON.stringify(begun) })
				.where(eq(memoryActions.id, actionId))
				.run();
		})) ||
		!work
	)
		return true;
	const { messages, notes } = work;
	const { addedSourceId } = stuck.intent;
	const documents = [
		...messages.flat().map(({ id }) => id),
		...(addedSourceId ? [addedSourceId] : []),
	];
	const operations = db
		.select()
		.from(memorySourceRevisions)
		.where(inArray(memorySourceRevisions.id, documents))
		.all()
		.flatMap((row) =>
			row.nativeSubmitted && !row.nativeAcknowledged && row.nativeOperationId
				? [row.nativeOperationId]
				: [],
		);
	// Looks before it deletes anything: a Hindsight that is away throws here.
	await client.list();
	// A retain still at work would write its facts after the delete.
	if (operations.length)
		await native.settle(client, operations, ctx.signal, true, "retain");
	// Whatever a row says of having been sent. One that is gone already counts as
	// deleted; one Hindsight refuses to delete does not keep the others there.
	let refused = false;
	for (const id of documents) {
		ctx.signal.throwIfAborted();
		try {
			await client.deleteDocument(id, () => db.transaction(fence));
		} catch (error) {
			if (!isRefusal(error)) throw error;
			refused = true;
		}
	}

	// A note is the person's own words and has no message to learn it from
	// again: only what this action changes of it is changed, or put back.
	const isRemove = action.kind === "remove";
	const noteIds = new Set(notes.map(({ id }) => id));
	const taken = isRemove ? new Set() : takenByOthers(action, stuck.intent);
	const changes = factsAfter(action, stuck.intent).filter(
		({ id }) => !taken.has(id),
	);
	for (const fact of changes) {
		if (!noteIds.has(fact.sourceId)) continue;
		const live = (await client.list()).find(({ id }) => id === fact.id);
		if (live ? live.text === fact.now : isRemove) continue;
		ctx.signal.throwIfAborted();
		try {
			await client.editFact(
				fact.id,
				fact.now.trim()
					? live
						? { text: fact.now }
						: { state: "valid" }
					: {
							state: "invalidated",
							reason: "Explicit user memory removal",
							text: "[removed]",
							context: "",
							entities: [],
						},
				() => db.transaction(fence),
			);
		} catch (error) {
			// Hindsight lost it: there is nothing left to put back.
			if (
				!(
					error instanceof NativeMemoryError &&
					error.code === "native_not_found"
				)
			)
				throw error;
		}
	}
	await native.settle(client, [await client.consolidate()], ctx.signal);
	const memories = await native.capture(client, ctx.signal);
	const held = new Set(memories.map(({ id }) => id));
	const gone = new Set(documents);
	if (
		refused ||
		memories.some(({ document_id }) => gone.has(document_id ?? ""))
	)
		throw new NativeMemoryError(WILL_NOT_LEAVE, true);
	// An entry may still say what the fact said that it rested on. Hindsight is
	// not done with it: that is waited for, as any of its work is.
	if (
		memories.some(({ source_memory_ids }) =>
			source_memory_ids?.some((id) => !held.has(id)),
		)
	)
		throw new NativeMemoryError("native_consolidation_incomplete", true);
	if (
		!(await ctx.write((tx) => {
			const { intent } = fence(tx);
			if (!intent.wayOut) return;
			tx.update(memoryActions)
				.set({
					intentJson: JSON.stringify({
						...intent,
						wayOut: { ...intent.wayOut, cleared: true },
					}),
				})
				.where(eq(memoryActions.id, actionId))
				.run();
		}))
	)
		return true;
	// All is out. The messages are learned again only while Memory is on, so the
	// rest waits for that, as every deletion's last part does.
	if (!db.transaction(isOn))
		throw new NativeMemoryError("memory_dependency_paused", true);

	const settle = (tx: Tx) => {
		const { bank, action, intent } = fence(tx);
		const now = touched(tx, ctx, action, intent);
		if (now.messages.flat().some(({ id }) => !gone.has(id)))
			throw new NativeMemoryError("memory_dependency_source_changed", true);
		if (isRemove) takeOutOfRecords(tx, action, changes, bank);
		if (addedSourceId)
			tx.update(memorySourceRevisions)
				.set({ state: "revoked", acknowledgedFactsJson: "[]" })
				.where(eq(memorySourceRevisions.id, addedSourceId))
				.run();
		const { wayOut: _, ...rest } = intent;
		tx.update(memoryActions)
			.set({
				cleanupPending: false,
				...(isRemove ? { previousText: null } : {}),
				intentJson: JSON.stringify(
					isRemove
						? withoutItsWords(rest)
						: { ...rest, rollbackPending: false, outcome: "rejected" },
				),
			})
			.where(eq(memoryActions.id, actionId))
			.run();
		recordAnew(tx, now.messages);
		publishNativeSnapshot(tx, {
			userId: ctx.row.userId,
			bankId: bank.id,
			epoch: bank.epoch,
			expectedRevision: bank.revision,
			memories,
			checkedActionIds: [actionId],
			ownActionId: actionId,
			leaveOutUnpublished: true,
		});
	};
	if (isRemove) await ctx.succeed({ apply: settle });
	else
		await ctx.fail(
			{
				code: stuck.intent.rejectionCode ?? "memory_edit_rejected",
				message: "The edit did not complete and prior Memory was restored.",
				retryable: false,
			},
			{ apply: settle },
		);
	return true;
}

/** What a Remove took away is on record as taken away, whatever learns it again. */
function takeOutOfRecords(
	tx: Tx,
	action: Action,
	changes: ReturnType<typeof factsAfter>,
	bank: typeof memoryBanks.$inferSelect,
) {
	const now = new Map(changes.map((fact) => [fact.id, fact.now]));
	const sources = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, action.userId),
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				ne(memorySourceRevisions.acknowledgedFactsJson, "[]"),
			),
		)
		.all();
	for (const source of sources) {
		const facts = readAcknowledgedFacts(source.acknowledgedFactsJson);
		if (!facts.some(({ id }) => now.has(id))) continue;
		tx.update(memorySourceRevisions)
			.set({
				acknowledgedFactsJson: JSON.stringify(
					facts.flatMap((fact) => {
						const text = now.get(fact.id) ?? fact.text;
						return text.trim() ? [{ ...fact, text }] : [];
					}),
				),
			})
			.where(eq(memorySourceRevisions.id, source.id))
			.run();
	}
	for (const { id, text } of changes)
		tx.insert(memoryRevocations)
			.values({
				id: randomUUID(),
				userId: action.userId,
				bankId: bank.id,
				epoch: bank.epoch,
				nativeFactId: id,
				nativeTextHash: memoryTextHash(text),
				actionId: action.id,
			})
			.run();
}

/** A Remove that is done keeps which facts it was about, and none of their words. */
function withoutItsWords(intent: ActionIntentRecord): ActionIntentRecord {
	return {
		request: intent.request,
		revision: intent.revision,
		replayOrder: intent.replayOrder,
		replayOriginActionId: intent.replayOriginActionId,
		sourceIds: intent.sourceIds,
		familyFactIds: intent.familyFactIds,
		before: "",
		facts: intent.facts.map(({ id, sourceId }) => ({ id, sourceId, text: "" })),
		plan: { forget: [], replace: [], preserve: [] },
		redactedRemoval: true,
		removedBefore: intent.before
			? { hash: memoryTextHash(intent.before), length: intent.before.length }
			: undefined,
		removedPhrases: intent.plan?.forget.filter(Boolean).map((text) => ({
			hash: memoryTextHash(text),
			length: text.length,
		})),
		outcome: "accepted",
	};
}
