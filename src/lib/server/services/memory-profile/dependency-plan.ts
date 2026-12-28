import { randomUUID } from "node:crypto";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
	memoryActions,
	memoryBanks,
	memoryRevocations,
	memorySourceRevisions,
	messages,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { NativeMemoryError } from "./contracts";
import {
	carriedMemorySources,
	hasExactCarryOwner,
	memorySourcePredecessors,
} from "./curation-lineage";
import { parseJsonRecord } from "./internal-json";

type Source = typeof memorySourceRevisions.$inferSelect;
const LIMIT = 64;
/** On a message held to be learned again: the job that does it (`markHeld`). Of that revision only. */
export const HELD_BY = "heldBy";

const sourceRow = (tx: Tx, id: string) =>
	tx
		.select()
		.from(memorySourceRevisions)
		.where(eq(memorySourceRevisions.id, id))
		.get();

/** A repair's rebuild of a message that nobody accepted yet. */
const isDraft = (source: Source) =>
	source.eventId.startsWith("dependency:") && !source.acceptedGeneration;

/**
 * The revision that holds what a message says now, for one that may be an
 * earlier version of it: changed or sent again since, or learned anew by
 * another repair. None once the message is gone, or while its new wording still
 * waits for a delivery of its own.
 */
export function livingRevision(tx: Tx, source: Source): Source | undefined {
	const said = (messageId: string | null) =>
		!messageId ||
		!!tx
			.select({ id: messages.id })
			.from(messages)
			.where(eq(messages.id, messageId))
			.get();
	if (source.state !== "revoked" && !isDraft(source) && said(source.messageId))
		return source;
	if (!source.conversationId) return undefined;
	const living = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, source.userId),
				eq(memorySourceRevisions.bankId, source.bankId),
				eq(memorySourceRevisions.epoch, source.epoch),
				eq(memorySourceRevisions.conversationId, source.conversationId),
				eq(memorySourceRevisions.lineageId, source.lineageId),
				inArray(memorySourceRevisions.state, [
					"accepted",
					"repair_held",
					"staged",
				]),
			),
		)
		.all()
		.filter((other) => !isDraft(other) && said(other.messageId));
	return living.length === 1 ? living[0] : undefined;
}

/**
 * What a repair learns anew for a document it takes out: `original` is the
 * document of the message as it reads now, `live` the revision its current chat
 * message has. A message sent again unchanged keeps its first document.
 */
export function relearnedRevision(tx: Tx, source: Source) {
	const live = livingRevision(tx, source);
	if (!live) return undefined;
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, live.bankId))
		.get();
	for (const original of memorySourcePredecessors(tx, live))
		if (
			bank &&
			original.state !== "revoked" &&
			hasExactCarryOwner(tx, live, bank, original)
		)
			return { original, live };
	return { original: live, live };
}

/**
 * The earlier wording of a message that Hindsight still holds, for one that was
 * changed and learned as a change of it: this one's own document has only what
 * the change added.
 */
export function standingWording(tx: Tx, source: Source): Source | undefined {
	for (const earlier of memorySourcePredecessors(tx, source))
		if (
			earlier.state === "accepted" &&
			earlier.nativeSubmitted &&
			earlier.textHash !== source.textHash
		)
			return earlier;
	return undefined;
}

/**
 * The revision to ask about what a dependent was learned beside: its context
 * names the one there was then. Withdrawn, once the message was deleted.
 */
export function presentRevisionId(tx: Tx, sourceId: string): string {
	const source = sourceRow(tx, sourceId);
	const living = source && livingRevision(tx, source);
	if (living || !source?.conversationId) return living?.id ?? sourceId;
	const withdrawn = tx
		.select({ id: memorySourceRevisions.id })
		.from(memorySourceRevisions)
		.innerJoin(
			memoryRevocations,
			eq(memoryRevocations.sourceId, memorySourceRevisions.id),
		)
		.where(
			and(
				eq(memorySourceRevisions.userId, source.userId),
				eq(memorySourceRevisions.bankId, source.bankId),
				eq(memorySourceRevisions.epoch, source.epoch),
				eq(memorySourceRevisions.conversationId, source.conversationId),
				eq(memorySourceRevisions.lineageId, source.lineageId),
				eq(memorySourceRevisions.state, "revoked"),
			),
		)
		.orderBy(sql`(${memorySourceRevisions.id} = ${source.id}) DESC`)
		.get();
	return withdrawn?.id ?? sourceId;
}

/** A revoked revision can also be a superseded repair. Require exact withdrawal authority. */
export function withdrawnDependencySourceId(
	tx: Tx,
	owner: Pick<Source, "userId" | "bankId" | "epoch">,
	sourceId: string,
) {
	const source = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.id, sourceId),
				eq(memorySourceRevisions.userId, owner.userId),
				eq(memorySourceRevisions.bankId, owner.bankId),
				eq(memorySourceRevisions.epoch, owner.epoch),
			),
		)
		.get();
	if (!source) return;
	const sourceIds = [source.id];
	if (
		source.predecessorSourceId &&
		source.eventId.startsWith("dependency:") &&
		source.state !== "accepted" &&
		source.acceptedGeneration === null
	)
		sourceIds.push(source.predecessorSourceId);
	const withdrawn = tx
		.select({ id: memorySourceRevisions.id })
		.from(memorySourceRevisions)
		.innerJoin(
			memoryRevocations,
			and(
				eq(memoryRevocations.sourceId, memorySourceRevisions.id),
				eq(memoryRevocations.userId, owner.userId),
				eq(memoryRevocations.bankId, owner.bankId),
				eq(memoryRevocations.epoch, owner.epoch),
			),
		)
		.where(
			and(
				inArray(memorySourceRevisions.id, sourceIds),
				eq(memorySourceRevisions.userId, owner.userId),
				eq(memorySourceRevisions.bankId, owner.bankId),
				eq(memorySourceRevisions.epoch, owner.epoch),
				eq(memorySourceRevisions.state, "revoked"),
				eq(memorySourceRevisions.lineageId, source.lineageId),
				eq(memorySourceRevisions.textHash, source.textHash),
				sql`${memorySourceRevisions.conversationId} IS ${source.conversationId}`,
				sql`${memorySourceRevisions.messageId} IS ${source.messageId}`,
			),
		)
		.get();
	return withdrawn?.id;
}

/** A staged repair of another planned reply contributes no separate assertion. */
export function unfinishedDependencyDraft(
	tx: Tx,
	owner: Pick<Source, "userId" | "bankId" | "epoch">,
	originalIds: ReadonlySet<string>,
	sourceId: string,
) {
	const source = tx
		.select()
		.from(memorySourceRevisions)
		.where(eq(memorySourceRevisions.id, sourceId))
		.get();
	if (
		!source ||
		source.acceptedGeneration ||
		!source.eventId.startsWith("dependency:") ||
		!source.predecessorSourceId ||
		!originalIds.has(source.predecessorSourceId)
	)
		return undefined;
	const predecessor = tx
		.select()
		.from(memorySourceRevisions)
		.where(eq(memorySourceRevisions.id, source.predecessorSourceId))
		.get();
	if (
		!predecessor ||
		source.userId !== owner.userId ||
		source.bankId !== owner.bankId ||
		source.epoch !== owner.epoch ||
		source.userId !== predecessor.userId ||
		source.bankId !== predecessor.bankId ||
		source.epoch !== predecessor.epoch ||
		source.conversationId !== predecessor.conversationId ||
		source.lineageId !== predecessor.lineageId ||
		source.textHash !== predecessor.textHash
	)
		throw new NativeMemoryError("memory_dependency_source_changed", true);
	return source;
}

/** Corrections saved after an exact resend are carried through accepted action receipts. */
function correctionCarriers(
	tx: Tx,
	userId: string,
	bankId: string,
	epoch: number,
	roots: string[],
) {
	const scoped = and(
		eq(memorySourceRevisions.userId, userId),
		eq(memorySourceRevisions.bankId, bankId),
		eq(memorySourceRevisions.epoch, epoch),
	);
	const corrections = new Set(
		tx
			.select({ id: memorySourceRevisions.id })
			.from(memorySourceRevisions)
			.innerJoin(
				memoryActions,
				and(
					eq(memoryActions.userId, userId),
					eq(memoryActions.bankId, bankId),
					eq(memoryActions.epoch, epoch),
					eq(memoryActions.kind, "edit"),
					sql`${memorySourceRevisions.eventId} = 'manual:' || ${memoryActions.id}`,
					sql`json_extract(${memoryActions.intentJson}, '$.addedSourceId') = ${memorySourceRevisions.id}`,
					sql`json_extract(${memoryActions.intentJson}, '$.outcome') = 'accepted'`,
				),
			)
			.where(and(scoped, inArray(memorySourceRevisions.id, roots)))
			.all()
			.map(({ id }) => id),
	);
	if (!corrections.size) return [];
	// Finding candidates by exact saved inputs keeps unrelated resends out of
	// the owner check. Walk across successive correction receipts as needed.
	const inputs = tx.all<{
		conversationId: string | null;
		lineageId: string | null;
	}>(
		sql`
			WITH RECURSIVE correction_inputs(id) AS (
				SELECT id FROM memory_source_revisions
				WHERE id IN (${sql.join(
					[...corrections].map((id) => sql`${id}`),
					sql`, `,
				)})
				UNION
				SELECT input.value
				FROM correction_inputs
				JOIN memory_source_revisions revision ON revision.id = correction_inputs.id
				JOIN memory_actions action ON action.id = substr(revision.event_id, 8)
				JOIN json_each(action.intent_json, '$.sourceIds') input
				WHERE revision.user_id = ${userId} AND revision.bank_id = ${bankId}
					AND revision.epoch = ${epoch} AND revision.event_id = 'manual:' || action.id
					AND action.user_id = ${userId} AND action.bank_id = ${bankId}
					AND action.epoch = ${epoch} AND action.kind = 'edit'
					AND json_extract(action.intent_json, '$.outcome') = 'accepted'
					AND json_extract(action.intent_json, '$.addedSourceId') = revision.id
				LIMIT ${LIMIT + 1}
			)
			SELECT revision.conversation_id AS conversationId, revision.lineage_id AS lineageId
			FROM correction_inputs
			LEFT JOIN memory_source_revisions revision ON revision.id = correction_inputs.id
				AND revision.user_id = ${userId} AND revision.bank_id = ${bankId} AND revision.epoch = ${epoch}
		`,
	);
	if (inputs.length > LIMIT)
		throw new NativeMemoryError("memory_dependency_limit", false);
	const lineages = inputs.flatMap(({ conversationId, lineageId }) =>
		conversationId && lineageId
			? [
					and(
						eq(memorySourceRevisions.conversationId, conversationId),
						eq(memorySourceRevisions.lineageId, lineageId),
					),
				]
			: [],
	);
	if (!lineages.length) return [];
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(
			and(
				eq(memoryBanks.id, bankId),
				eq(memoryBanks.userId, userId),
				eq(memoryBanks.epoch, epoch),
			),
		)
		.get();
	if (!bank?.generation) return [];
	const carriers = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				scoped,
				eq(memorySourceRevisions.state, "accepted"),
				eq(memorySourceRevisions.acceptedGeneration, bank.generation),
				sql`${memorySourceRevisions.predecessorSourceId} IS NOT NULL`,
				or(...lineages),
			),
		)
		.all();
	const result: string[] = [];
	for (const carrier of carriers) {
		if (
			carriedMemorySources(tx, carrier, bank)?.some(({ id }) =>
				corrections.has(id),
			)
		)
			result.push(carrier.id);
		if (result.length > LIMIT)
			throw new NativeMemoryError("memory_dependency_limit", false);
	}
	return result;
}

/**
 * The other revisions of the same chat messages: what was learned beside one of
 * them names the revision there was then, and a repair replaced it since.
 */
function otherRevisions(tx: Tx, ids: string[]): string[] {
	return tx
		.all<{ id: string }>(
			sql`
			SELECT other.id FROM memory_source_revisions source
			JOIN memory_source_revisions other
				ON other.user_id = source.user_id AND other.bank_id = source.bank_id
				AND other.epoch = source.epoch
				AND other.conversation_id = source.conversation_id
				AND other.lineage_id = source.lineage_id
			WHERE source.id IN ${ids} AND other.id NOT IN ${ids}`,
		)
		.map(({ id }) => id);
}

/**
 * Exact stored provenance only. Discovery is bounded before any mutation or
 * acknowledgement. `standing` are the messages the change itself rests on: it
 * finds them all as they were or does not finish, so none is held, however it
 * is reached, nor is another wording of one.
 */
export function holdExplicitDependents(
	tx: Tx,
	userId: string,
	bankId: string,
	epoch: number,
	roots: string[],
	standing: string[] = roots,
): Source[] {
	const seen = new Set(roots);
	const rootCount = seen.size;
	const rootIds = new Set([...roots, ...standing]);
	const isWordingOfRoot = (source: Source) => {
		const now = relearnedRevision(tx, source);
		return !!now && (rootIds.has(now.original.id) || rootIds.has(now.live.id));
	};
	const dependents = new Map<string, Source>();
	const lateCarriers = correctionCarriers(tx, userId, bankId, epoch, roots);
	for (const carrier of lateCarriers) seen.add(carrier);
	let frontier = [...seen];
	while (frontier.length) {
		const ids = sql.join(
			[...new Set([...frontier, ...otherRevisions(tx, frontier)])].map(
				(id) => sql`${id}`,
			),
			sql`, `,
		);
		const context = sql`CASE WHEN json_valid(${memorySourceRevisions.context}) THEN ${memorySourceRevisions.context} ELSE '{}' END`;
		const depends = sql<number>`EXISTS (
			SELECT 1 FROM json_each(${context}, '$.messages') dependency
			WHERE json_extract(dependency.value, '$.sourceId') IN (${ids})
		)`;
		// A physical owner can feed later replies through a logical chat
		// revision. Walk that edge without treating the carrier as a reply.
		const rows = tx
			.select({ source: memorySourceRevisions, depends })
			.from(memorySourceRevisions)
			.where(
				and(
					eq(memorySourceRevisions.userId, userId),
					eq(memorySourceRevisions.bankId, bankId),
					eq(memorySourceRevisions.epoch, epoch),
					inArray(memorySourceRevisions.state, [
						"pending",
						"staged",
						"accepted",
						"repair_held",
					]),
					sql`(${depends} OR (
						${memorySourceRevisions.acceptedGeneration} IS NOT NULL
						AND (
							EXISTS (
								SELECT 1 FROM json_each(${context}, '$.carriedSourceIds') owner
								WHERE owner.value IN (${ids})
							)
							OR EXISTS (
								SELECT 1 FROM memory_actions action
								JOIN json_each(action.intent_json, '$.sourceIds') owner
								WHERE action.kind = 'source_edit'
									AND action.request_id = ${memorySourceRevisions.id}
									AND action.user_id = ${memorySourceRevisions.userId}
									AND action.bank_id = ${memorySourceRevisions.bankId}
									AND action.epoch = ${memorySourceRevisions.epoch}
									AND json_extract(action.intent_json, '$.outcome') = 'accepted'
									AND owner.value IN (${ids})
							)
						)
					))`,
				),
			)
			.limit(LIMIT + 1)
			.all();
		frontier = [];
		for (const { source, depends } of rows) {
			if (depends && !rootIds.has(source.id) && !isWordingOfRoot(source))
				dependents.set(source.id, source);
			if (seen.has(source.id)) continue;
			seen.add(source.id);
			frontier.push(source.id);
		}
		if (rows.length > LIMIT || seen.size > rootCount + LIMIT)
			throw new NativeMemoryError("memory_dependency_limit", false);
	}
	// Queued unsent sources are handled by the final live-context resolver, never promoted into repair work.
	const submitted = [...dependents.values()].filter(
		(source) => source.nativeSubmitted,
	);
	const ordered = orderDependencySources(submitted);
	if (submitted.length)
		tx.update(memorySourceRevisions)
			.set({ state: "repair_held" })
			.where(
				inArray(
					memorySourceRevisions.id,
					submitted.map((s) => s.id),
				),
			)
			.run();
	return ordered;
}

export function orderDependencySources<
	T extends Pick<Source, "id" | "context">,
>(sources: T[]): T[] {
	if (sources.length > LIMIT)
		throw new NativeMemoryError("memory_dependency_limit", false);
	const ordered: T[] = [];
	const waiting = new Map(sources.map((source) => [source.id, source]));
	while (waiting.size) {
		const ready = [...waiting.values()].filter((source) => {
			const envelope = JSON.parse(source.context) as {
				messages?: Array<{ sourceId?: string }>;
			};
			return !(envelope.messages ?? []).some(
				(message) => message.sourceId && waiting.has(message.sourceId),
			);
		});
		if (!ready.length)
			throw new NativeMemoryError("memory_dependency_cycle", false);
		for (const source of ready) {
			ordered.push(source);
			waiting.delete(source.id);
		}
	}
	return ordered;
}
type RepairStep = {
	originalId: string;
	replacementId: string;
	operationId: string;
	deleted: boolean;
	submittedContext?: string;
	compensating?: boolean;
};
export type RepairPlan = {
	version: 1;
	bankId: string;
	epoch: number;
	revision: number;
	roots: string[];
	steps: RepairStep[];
	originalFacts: Array<{ id: string; text: string; sourceId: string }>;
};
export function createDependencyRepairPlan(
	tx: Tx,
	userId: string,
	bankId: string,
	epoch: number,
	roots: string[],
	standing: string[] = roots,
): RepairPlan {
	return planOf(
		{ bankId, epoch, roots },
		holdExplicitDependents(tx, userId, bankId, epoch, roots, standing),
	);
}

function planOf(
	{ bankId, epoch, roots }: Pick<RepairPlan, "bankId" | "epoch" | "roots">,
	sources: Source[],
): RepairPlan {
	return {
		version: 1,
		bankId,
		epoch,
		revision: 0,
		roots,
		steps: sources.map((s) => ({
			originalId: s.id,
			replacementId: randomUUID(),
			operationId: randomUUID(),
			deleted: false,
		})),
		originalFacts: sources.flatMap((s) =>
			(
				JSON.parse(s.acknowledgedFactsJson) as Array<{
					id: string;
					text: string;
				}>
			).map(({ id, text }) => ({ id, text, sourceId: s.id })),
		),
	};
}

/**
 * Writes on every message of a job's plan that this job holds it, in the write
 * that saves the plan. A plan goes with its try, and from what is changed the
 * next one may not find them all again: a later message can hang on it by an
 * earlier wording alone, which the first try has withdrawn.
 */
export function markHeld(tx: Tx, plan: RepairPlan, jobId: string) {
	for (const { originalId } of plan.steps) {
		const source = sourceRow(tx, originalId);
		if (source?.state !== "repair_held") continue;
		const context = parseJsonRecord(source.context);
		if (context[HELD_BY] === jobId) continue;
		tx.update(memorySourceRevisions)
			.set({ context: JSON.stringify({ ...context, [HELD_BY]: jobId }) })
			.where(eq(memorySourceRevisions.id, originalId))
			.run();
	}
}

/** The messages an earlier try of this job held and nobody has learned since. */
export function heldByJob(
	tx: Tx,
	owner: Pick<Source, "userId" | "bankId" | "epoch">,
	jobId: string,
): Source[] {
	return tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.userId, owner.userId),
				eq(memorySourceRevisions.bankId, owner.bankId),
				eq(memorySourceRevisions.epoch, owner.epoch),
				eq(memorySourceRevisions.state, "repair_held"),
			),
		)
		.all()
		.filter(
			(source) =>
				!isDraft(source) && parseJsonRecord(source.context)[HELD_BY] === jobId,
		);
}

/** A document of a plan with nothing left to learn again, and what is learned in its place. */
export interface SupersededStep {
	step: RepairStep;
	into?: string;
}

/**
 * Brings a plan up to date with the chats: a message that no longer exists in
 * the wording a step names has nothing to learn again. Its document only goes,
 * and what is learned is the message as it reads now, planned here if it was
 * not yet. Read on every run and never trusted from the saved plan, which may
 * be older than the change, or the live release's. `covered` are the originals
 * a repair before this one already learned without what this one takes out.
 */
export function followLivingMessages(
	tx: Tx,
	owner: Pick<Source, "userId" | "bankId" | "epoch">,
	plan: RepairPlan,
	jobId: string,
	covered: ReadonlySet<string>,
): SupersededStep[] {
	const ownDraft = `dependency:${jobId}:`;
	const isOwn = ({ originalId }: RepairStep) =>
		!!sourceRow(tx, originalId)?.eventId.startsWith(ownDraft);
	const add = (more: RepairPlan) => {
		const known = new Set(
			plan.steps.flatMap((step) => [step.originalId, step.replacementId]),
		);
		const steps = more.steps.filter(
			(step) => !known.has(step.originalId) && !isOwn(step),
		);
		const added = new Set(steps.map(({ originalId }) => originalId));
		plan.steps.push(...steps);
		plan.originalFacts.push(
			...more.originalFacts.filter(({ sourceId }) => added.has(sourceId)),
		);
	};
	plan.steps = plan.steps.filter((step) => !isOwn(step));
	add(planOf(plan, heldByJob(tx, owner, jobId)));
	const superseded: SupersededStep[] = [];
	// Grows while it is read: what is added may itself be an earlier version.
	for (const step of plan.steps) {
		const source = sourceRow(tx, step.originalId);
		if (
			!source ||
			covered.has(source.id) ||
			withdrawnDependencySourceId(tx, owner, source.id) ||
			unfinishedDependencyDraft(
				tx,
				owner,
				new Set(plan.steps.map(({ originalId }) => originalId)),
				source.id,
			)
		)
			continue;
		const now = relearnedRevision(tx, source)?.original;
		if (now?.id !== source.id) superseded.push({ step, into: now?.id });
		if (!now) continue;
		// Held already, but not by this plan: perhaps by an earlier try of this very
		// job, which had planned it and lost that with its checkpoint. Left out here,
		// it would be held for good with nobody to learn it again. If another job is
		// at it as well, whichever is second finds what the first one learned.
		tx.update(memorySourceRevisions)
			.set({ state: "repair_held" })
			.where(eq(memorySourceRevisions.id, now.id))
			.run();
		if (now.id === source.id) continue;
		add(planOf(plan, [{ ...now, state: "repair_held" }]));
		add(
			createDependencyRepairPlan(
				tx,
				owner.userId,
				owner.bankId,
				owner.epoch,
				[now.id],
				plan.roots,
			),
		);
		if (plan.steps.length > LIMIT)
			throw new NativeMemoryError("memory_dependency_limit", false);
	}
	// One rebuild of a message for one job: a plan made anew finds the last one.
	for (const step of plan.steps) {
		const draft = tx
			.select({ id: memorySourceRevisions.id })
			.from(memorySourceRevisions)
			.where(
				and(
					eq(memorySourceRevisions.userId, owner.userId),
					eq(
						memorySourceRevisions.eventId,
						`${ownDraft}${step.originalId}${step.compensating ? ":restore" : ""}`,
					),
				),
			)
			.get();
		if (draft) step.replacementId = draft.id;
	}
	return superseded;
}

/**
 * What an earlier wording of a message still held belongs to the wording the
 * chat has now: its facts, which that one is judged to keep, and what the
 * person's own Edits and Removes on the Memory page name it for, which is done
 * again on whatever that one teaches.
 */
export function giveToLivingWording(
	tx: Tx,
	plan: RepairPlan,
	earlierId: string,
	livingId: string,
) {
	const earlier = sourceRow(tx, earlierId);
	const living = sourceRow(tx, livingId);
	if (!earlier || !living || earlier.state !== "repair_held") return;
	const now = (id: string) => (id === earlierId ? livingId : id);
	const facts = new Map(
		[earlier, living].flatMap((source) =>
			(JSON.parse(source.acknowledgedFactsJson) as Array<{ id: string }>).map(
				(fact) => [fact.id, fact] as const,
			),
		),
	);
	tx.update(memorySourceRevisions)
		.set({ acknowledgedFactsJson: JSON.stringify([...facts.values()]) })
		.where(eq(memorySourceRevisions.id, livingId))
		.run();
	tx.update(memorySourceRevisions)
		.set({ acknowledgedFactsJson: "[]" })
		.where(eq(memorySourceRevisions.id, earlierId))
		.run();
	plan.originalFacts = plan.originalFacts.map((fact) => ({
		...fact,
		sourceId: now(fact.sourceId),
	}));
	for (const { id, kind, requestId, intentJson } of tx
		.select()
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, earlier.userId),
				eq(memoryActions.bankId, earlier.bankId),
				eq(memoryActions.epoch, earlier.epoch),
				sql`instr(${memoryActions.intentJson}, ${earlierId}) > 0`,
			),
		)
		.all()) {
		// How one earlier wording became another says nothing of this one.
		if (!intentJson || (kind === "source_edit" && requestId !== livingId))
			continue;
		const intent = JSON.parse(intentJson) as Record<string, unknown>;
		for (const key of ["sourceIds", "resultOriginSourceIds"]) {
			const ids = intent[key];
			if (Array.isArray(ids)) intent[key] = [...new Set(ids.map(now))];
		}
		for (const key of ["facts", "rebuiltFacts", "overruledFacts"]) {
			const list = intent[key];
			if (Array.isArray(list))
				intent[key] = list.map((fact) => ({
					...fact,
					sourceId: now(fact.sourceId),
					...(fact.replaces && { replaces: now(fact.replaces) }),
				}));
		}
		tx.update(memoryActions)
			.set({ intentJson: JSON.stringify(intent) })
			.where(eq(memoryActions.id, id))
			.run();
	}
}

/**
 * A message learned anew by one repair may be what an unfinished Remove of
 * another job is about. That Remove was just done again on it (the replay asks
 * every Remove the person made, ended or not), so what is left for its own job
 * is to find this and end: from here on it names the new document, with nothing
 * more to take out of it. Asking for the old one, it would never end.
 */
export function carryUnfinishedRemoves(
	tx: Tx,
	owner: Pick<Source, "userId" | "bankId" | "epoch">,
	ownActionId: string | null,
	replaced: ReadonlyMap<string, string>,
	factsOf: (sourceId: string) => Array<{ id: string; text: string }>,
) {
	for (const { id, intentJson } of tx
		.select({ id: memoryActions.id, intentJson: memoryActions.intentJson })
		.from(memoryActions)
		.where(
			and(
				eq(memoryActions.userId, owner.userId),
				eq(memoryActions.bankId, owner.bankId),
				eq(memoryActions.epoch, owner.epoch),
				eq(memoryActions.kind, "remove"),
				eq(memoryActions.cleanupPending, true),
			),
		)
		.all()) {
		if (!intentJson || id === ownActionId) continue;
		const intent = JSON.parse(intentJson) as {
			sourceIds?: string[];
			facts?: Array<{ id: string; text: string; sourceId: string }>;
			proposal?: Array<{ id: string; text: string }>;
		};
		const { sourceIds = [], facts = [], proposal } = intent;
		if (!sourceIds.some((sourceId) => replaced.has(sourceId))) continue;
		const now = [
			...new Set(sourceIds.map((from) => replaced.get(from) ?? from)),
		];
		const anew = new Set(replaced.values());
		const gone = new Set(
			facts
				.filter(({ sourceId }) => replaced.has(sourceId) || anew.has(sourceId))
				.map((fact) => fact.id),
		);
		const left = now
			.filter((sourceId) => anew.has(sourceId))
			.flatMap((sourceId) =>
				factsOf(sourceId).map((fact) => ({ ...fact, sourceId })),
			);
		tx.update(memoryActions)
			.set({
				intentJson: JSON.stringify({
					...intent,
					sourceIds: now,
					facts: [...facts.filter((fact) => !gone.has(fact.id)), ...left],
					...(proposal && {
						proposal: [
							...proposal.filter((fact) => !gone.has(fact.id)),
							...left.map(({ id: factId, text }) => ({ id: factId, text })),
						],
					}),
				}),
			})
			.where(eq(memoryActions.id, id))
			.run();
	}
}

export function readDependencyRepairPlan(
	json: string,
	owner: Pick<RepairPlan, "bankId" | "epoch">,
): RepairPlan | undefined {
	const parsed = JSON.parse(json) as {
		dependencyRepair?: RepairPlan;
	};
	const plan = parsed.dependencyRepair;
	if (
		plan &&
		(plan.version !== 1 ||
			plan.bankId !== owner.bankId ||
			plan.epoch !== owner.epoch ||
			!Array.isArray(plan.steps) ||
			plan.steps.length > LIMIT)
	)
		throw new NativeMemoryError("memory_dependency_plan_corrupt", false);
	return plan;
}
