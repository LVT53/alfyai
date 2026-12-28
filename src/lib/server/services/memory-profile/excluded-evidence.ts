import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import {
	memoryActions,
	memoryDeliveryJobs,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import { readAcknowledgedFacts } from "./accepted-facts";
import {
	EXPLICIT_EDIT_RETENTION_GUIDANCE,
	type NativeMemory,
} from "./contracts";
import {
	type ActionIntentRecord,
	parseActionIntent,
	sourceEditChangedFacts,
} from "./curation-intent";
import {
	BANK_BUSY_WAITING,
	REFUSED_BY_CHECK,
	UNPUBLISHED_CHAT_FACTS,
} from "./delivery-policy";
import { factsOfStandingEdits } from "./edited-cards";
import { NativeMemoryError } from "./hindsight-client";
import { parseJsonRecord } from "./internal-json";
import { memoryTextHash, RETAIN_RESENT_FROM } from "./revisions";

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

/**
 * The later messages a chat that ended had held for its own repair, and their
 * replacements: their extraction read a message nobody will publish. The
 * cleanup of the version it was to change rebuilds them; until then they are
 * nobody's to publish. A failed job keeps no checkpoint, so they are known by
 * the replacements that carry its id, and by being held with no job at work and
 * no change of the person's holding them.
 */
function heldByEnded(
	tx: Tx,
	bank: { id: string; epoch: number },
	jobIds: ReadonlySet<string>,
): string[] {
	const held = tx
		.select({
			id: memorySourceRevisions.id,
			eventId: memorySourceRevisions.eventId,
			originalId: memorySourceRevisions.predecessorSourceId,
		})
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				eq(memorySourceRevisions.state, "repair_held"),
			),
		)
		.all();
	if (!held.length) return [];
	const jobOf = (eventId: string) => {
		const [prefix, jobId] = eventId.split(":");
		return prefix === "dependency" ? jobId : undefined;
	};
	const ended = held.filter(({ eventId }) => jobIds.has(jobOf(eventId) ?? ""));
	const ids = new Set(
		ended.flatMap(({ id, originalId }) =>
			originalId ? [id, originalId] : [id],
		),
	);
	const kept = new Set([
		...held
			.filter(({ id }) => !ids.has(id))
			.flatMap(({ originalId }) => (originalId ? [originalId] : [])),
		...tx
			.select({ checkpoint: memoryDeliveryJobs.checkpoint })
			.from(memoryDeliveryJobs)
			.where(
				and(
					eq(memoryDeliveryJobs.bankId, bank.id),
					inArray(memoryDeliveryJobs.status, ["queued", "running"]),
				),
			)
			.all()
			.flatMap(({ checkpoint }) => heldRepairSteps(checkpoint))
			.flatMap(({ originalId, replacementId }) => [originalId, replacementId]),
		...tx
			.select({ intentJson: memoryActions.intentJson })
			.from(memoryActions)
			.where(
				and(
					eq(memoryActions.bankId, bank.id),
					eq(memoryActions.epoch, bank.epoch),
					sql`json_type(${memoryActions.intentJson}, '$.dependencyRepair') = 'object'`,
				),
			)
			.all()
			.flatMap(
				({ intentJson }) =>
					parseActionIntent(intentJson).dependencyRepair?.steps ?? [],
			)
			.flatMap(({ originalId, replacementId }) => [originalId, replacementId]),
	]);
	for (const { id, eventId } of held)
		if (!jobOf(eventId) && !kept.has(id)) ids.add(id);
	return [...ids];
}

/** What publication leaves out of Hindsight's snapshot. */
export interface ExcludedEvidence {
	/** Facts left out, with every observation resting on one. */
	factIds: Set<string>;
	/** Sources left out with all their facts. */
	sourceIds: Set<string>;
	/** Facts that stand, in their own accepted words: only the observations resting on one are left out. */
	aloneIds: Set<string>;
}

/**
 * Of the facts that stood in one entry with the earlier text of a message whose
 * change was refused for good (`excludedFactIds`), those another chat said. The
 * person took nothing of that chat away, so its fact goes on being remembered.
 * But Hindsight rebuilt that entry, and its words can still carry what was
 * taken, so only the words the fact was accepted with are shown
 * (`acceptedView`), never an observation resting on it.
 *
 * It goes by the sources and not by the saved proposal, which the release
 * before this one did not always record. Not among them, and left out for good:
 * a fact of any version of that message, of a chat the refused change had
 * rewritten, and of a message learned with that message in its context, directly
 * or through another one: its words can be the message's. Once that one is
 * learned again without it, its facts are new ones.
 */
function saidElsewhere(
	tx: Tx,
	bank: { id: string; epoch: number },
	edit: { id: string; requestId: string; intent: ActionIntentRecord },
	factIds: ReadonlySet<string>,
): string[] {
	const sources = tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
			),
		)
		.all();
	const changed = sources.find(({ id }) => id === edit.requestId);
	if (!changed) return [];
	const { intent } = edit;
	const rewritten = new Set(
		intent.proposal
			? sourceEditChangedFacts(intent).map(({ sourceId }) => sourceId)
			: [...intent.sourceIds, ...intent.facts.map(({ sourceId }) => sourceId)],
	);
	const tainted = new Set(
		sources
			.filter(
				({ id, lineageId, context }) =>
					lineageId === changed.lineageId ||
					rewritten.has(id) ||
					// An Edit's text is learned beside the entry it was made on.
					context === EXPLICIT_EDIT_RETENTION_GUIDANCE,
			)
			.map(({ id }) => id),
	);
	const readTainted = (context: string) => {
		const { messages, migrationDefaultHistory } = parseJsonRecord(context);
		return (
			// What Hindsight itself read beside it is not recorded.
			migrationDefaultHistory === true ||
			(Array.isArray(messages) &&
				messages.some((message) => tainted.has(message?.sourceId)))
		);
	};
	const conversation = sources.filter(
		({ conversationId }) =>
			conversationId && conversationId === changed.conversationId,
	);
	for (let before = -1; before !== tainted.size; ) {
		before = tainted.size;
		for (const { id, context } of conversation)
			if (!tainted.has(id) && readTainted(context)) tainted.add(id);
	}
	const revoked = tx
		.select()
		.from(memoryRevocations)
		.where(
			and(
				eq(memoryRevocations.bankId, bank.id),
				eq(memoryRevocations.epoch, bank.epoch),
				inArray(memoryRevocations.nativeFactId, [...factIds]),
			),
		)
		.all();
	return sources
		.filter(
			({ id, state, acceptedGeneration }) =>
				// An Edit stages the chats it rewrote while its result is published.
				(state === "accepted" || (state === "staged" && acceptedGeneration)) &&
				!tainted.has(id),
		)
		.flatMap(({ acknowledgedFactsJson }) =>
			readAcknowledgedFacts(acknowledgedFactsJson),
		)
		.filter(
			({ id, text }) =>
				factIds.has(id) &&
				!revoked.some(
					({ nativeFactId, nativeTextHash }) =>
						nativeFactId === id &&
						(nativeTextHash === null ||
							nativeTextHash === memoryTextHash(text)),
				),
		)
		.map(({ id }) => id);
}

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
 * writes its proposal again. What another chat said in one entry with them
 * stands alone (`aloneIds`, `saidElsewhere`).
 * What an accepted Edit of the person's states is never left out for the
 * company Hindsight put it in (`factsOfStandingEdits`).
 * A source refused for its content (its delivery failed
 * `memory_dependency_check_rejected`, or its changed resend's source edit was
 * refused for good) never published, and its native facts are left out with
 * it, as is one self-repair set aside; so is what it had held for its repair
 * (`heldByEnded`). A source still queued or running is not here: it is waited for, as
 * before.
 */
export function excludedNativeEvidence(
	tx: Tx,
	bank: { id: string; userId: string; epoch: number },
	ownActionId?: string,
): ExcludedEvidence {
	const factIds = new Set<string>();
	const sourceIds = new Set<string>();
	const aloneIds = new Set<string>();
	const stated = factsOfStandingEdits(tx, bank);
	/** Leaves out what an observation joined with something taken away. */
	const addFamily = (ids: Iterable<string>) => {
		for (const id of ids) if (!stated.has(id)) factIds.add(id);
	};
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
			addFamily(intent.familyFactIds ?? original.keys());
			for (const fact of intent.proposal)
				if (original.get(fact.id) !== fact.text) factIds.add(fact.id);
		}
	}
	for (const edit of tx
		.select({
			id: memoryActions.id,
			requestId: memoryActions.requestId,
			intentJson: memoryActions.intentJson,
		})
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
		.all()) {
		const intent = parseActionIntent(edit.intentJson);
		const family = new Set(intent.excludedFactIds);
		if (!family.size) continue;
		for (const id of saidElsewhere(tx, bank, { ...edit, intent }, family)) {
			family.delete(id);
			aloneIds.add(id);
		}
		addFamily(family);
	}
	const sources = tx
		.select({
			id: memorySourceRevisions.id,
			status: memoryDeliveryJobs.status,
			errorCode: memoryDeliveryJobs.errorCode,
			jobId: memoryDeliveryJobs.id,
			checkpoint: memoryDeliveryJobs.checkpoint,
			submitted: memorySourceRevisions.nativeSubmitted,
			context: memorySourceRevisions.context,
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
	const ended = stopped.filter(
		({ id, status, errorCode, submitted, context }) =>
			(status === "failed" && errorCode === REFUSED_BY_CHECK) ||
			refusedEdits.has(id) ||
			(!submitted &&
				parseJsonRecord(context)[RETAIN_RESENT_FROM] !== undefined),
	);
	for (const { id, checkpoint } of ended) {
		sourceIds.add(id);
		for (const step of heldRepairSteps(checkpoint)) {
			sourceIds.add(step.originalId);
			sourceIds.add(step.replacementId);
		}
	}
	if (ended.length)
		for (const id of heldByEnded(
			tx,
			bank,
			new Set(ended.map(({ jobId }) => jobId)),
		))
			sourceIds.add(id);
	return { factIds, sourceIds, aloneIds };
}

/**
 * The facts the person took away with an entry that was read without them, and
 * Hindsight still holds: a Remove takes every fact under its entry, and its
 * proposal keeps those the entry did not say. They stay off the page with it.
 * Publication used to refuse them instead, and with them every later delivery
 * of the account. `ownActionId` is the action being judged: what it takes away
 * is still to be judged.
 */
export function factsTakenWithTheirEntry(
	tx: Tx,
	bank: { id: string; epoch: number },
	ownActionId?: string,
): string[] {
	const taken = new Map<string, Array<string | null>>();
	for (const { factId, hash } of tx
		.select({
			factId: memoryRevocations.nativeFactId,
			hash: memoryRevocations.nativeTextHash,
		})
		.from(memoryRevocations)
		.innerJoin(memoryActions, eq(memoryActions.id, memoryRevocations.actionId))
		.where(
			and(
				eq(memoryRevocations.bankId, bank.id),
				eq(memoryRevocations.epoch, bank.epoch),
				eq(memoryActions.kind, "remove"),
				ownActionId ? ne(memoryActions.id, ownActionId) : undefined,
			),
		)
		.all())
		if (factId) taken.set(factId, [...(taken.get(factId) ?? []), hash]);
	if (!taken.size) return [];
	return tx
		.select({ facts: memorySourceRevisions.acknowledgedFactsJson })
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				eq(memorySourceRevisions.epoch, bank.epoch),
				inArray(memorySourceRevisions.state, ["accepted", "staged"]),
			),
		)
		.all()
		.flatMap(({ facts }) => readAcknowledgedFacts(facts))
		.filter(({ id, text }) =>
			taken
				.get(id)
				?.some((hash) => hash === null || hash === memoryTextHash(text)),
		)
		.map(({ id }) => id);
}

/**
 * What a publication leaves out (`excludedNativeEvidence`), and with it what a
 * Remove took away with its entry (`factsTakenWithTheirEntry`) and every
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
): ExcludedEvidence {
	const excluded = excludedNativeEvidence(tx, bank, ownActionId);
	const { factIds, sourceIds } = excluded;
	for (const id of factsTakenWithTheirEntry(tx, bank, ownActionId))
		factIds.add(id);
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
	return excluded;
}

/**
 * Hindsight's snapshot without the excluded raw facts and without every
 * observation that rests on one of them, or on a fact that stands alone, even
 * in part: an observation is the smallest thing publication shows.
 */
export function withoutExcludedEvidence(
	memories: NativeMemory[],
	excluded: ExcludedEvidence,
) {
	const { factIds, sourceIds, aloneIds } = excluded;
	if (!factIds.size && !sourceIds.size && !aloneIds.size) return memories;
	const dropped = new Set(factIds);
	for (const memory of memories)
		if (
			memory.fact_type !== "observation" &&
			memory.document_id &&
			sourceIds.has(memory.document_id)
		)
			dropped.add(memory.id);
	return memories.filter((memory) =>
		memory.fact_type === "observation"
			? !(memory.source_memory_ids ?? []).some(
					(id) => dropped.has(id) || aloneIds.has(id),
				)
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

/**
 * Every writer nothing was published of, sent or not: what an Edit being undone
 * leaves out. A chat to be sent again reads as not sent and may still have facts
 * in Hindsight, and the undoing must not wait for it.
 */
export function neverPublished(
	tx: Tx,
	bank: { id: string; userId: string; epoch: number },
	except: string[],
): string[] {
	return [
		...unpublishedChats(tx, bank, except).chats.map(({ id }) => id),
		...tx
			.select({ id: memorySourceRevisions.id })
			.from(memorySourceRevisions)
			.where(
				and(
					eq(memorySourceRevisions.userId, bank.userId),
					eq(memorySourceRevisions.bankId, bank.id),
					eq(memorySourceRevisions.epoch, bank.epoch),
					eq(memorySourceRevisions.state, "pending"),
				),
			)
			.all()
			.flatMap(({ id }) => (except.includes(id) ? [] : [id])),
	];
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
	excluded: ExcludedEvidence;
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
			excluded: {
				factIds: new Set(),
				sourceIds: new Set(),
				aloneIds: new Set(),
			},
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
