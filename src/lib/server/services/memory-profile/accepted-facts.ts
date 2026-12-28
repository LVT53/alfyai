import { and, eq, inArray, not, or } from "drizzle-orm";
import { type DatabaseInstance, db } from "$lib/server/db";
import {
	type memoryActions,
	memoryBanks,
	memoryPublishedRows,
	memoryRevocations,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import type { NativeMemory } from "./contracts";
import type { ActionIntentRecord } from "./curation-intent";
import {
	carriedMemorySources,
	isEditResendWithdrawal,
	memorySaidAt,
} from "./curation-lineage";
import {
	assertMemoryActionOriginCurrent,
	assertMemoryBankAccess,
	assertMemoryCurationSourceCurrent,
	assertMemorySourceCurrent,
	memoryTextHash,
} from "./revisions";

export interface AcknowledgedFact {
	id: string;
	text: string;
	mentionedAt?: string | null;
	assertedAtMs?: number;
}

export type StoredFact = AcknowledgedFact & {
	/** A display receipt older versions stored beside a fact; nothing reads it. */
	admittedObservation?: unknown;
	/** On a published row's facts: publication kept the row (`isKeptRow`). */
	kept?: true;
	/** On a published row's facts: the Edit whose card the row is (`edited-cards.ts`). */
	edit?: string;
};

export function readStoredFacts(json: string): StoredFact[] {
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
		({ admittedObservation: _, kept: __, edit: ___, ...fact }) => fact,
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

/**
 * The facts of the entry an action was made on. The release before cards
 * recorded only its row, beside every fact of the messages it rests on: then
 * that row says, or, once its page is no longer kept, what a Remove revoked
 * when it was asked for. After that only more is known than the entry, its
 * neighbours too (`familyFactIds`). Undefined when nothing says it: all facts of
 * those messages would be more than the person pointed at.
 *
 * None of them may be left among `facts`: another repair has then learned the
 * message anew without them (`carryUnfinishedRemoves`), and nothing is to be
 * taken out of what it has now.
 */
export function entryOfAction(
	database: Pick<DatabaseInstance, "select">,
	action: typeof memoryActions.$inferSelect,
	intent: Pick<ActionIntentRecord, "entryFactIds" | "familyFactIds">,
): string[] | undefined {
	if (intent.entryFactIds) return intent.entryFactIds;
	const row = publishedRowsForGeneration(
		database,
		action.bankId,
		action.epoch,
		action.generation ?? "",
	).find(({ nativeId }) => nativeId === action.rowId);
	const known = [
		() =>
			row
				? readAcknowledgedFacts(row.sourceFingerprintsJson).map(({ id }) => id)
				: [],
		() =>
			action.kind === "remove"
				? database
						.select({ id: memoryRevocations.nativeFactId })
						.from(memoryRevocations)
						.where(eq(memoryRevocations.actionId, action.id))
						.all()
						.flatMap(({ id }) => id ?? [])
				: [],
		() => intent.familyFactIds ?? [],
	];
	for (const read of known) {
		const entry = [...new Set(read())];
		if (entry.length) return entry;
	}
	return undefined;
}

/** Whether publication kept a row that Hindsight itself does not show (`acceptedView`). */
export function isKeptRow(
	row: Pick<typeof memoryPublishedRows.$inferSelect, "sourceFingerprintsJson">,
) {
	return readStoredFacts(row.sourceFingerprintsJson).some(({ kept }) => kept);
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

export type AcceptedFact = AcknowledgedFact & {
	source: typeof memorySourceRevisions.$inferSelect;
	/** When the person said it; an unchanged resend keeps the date it repeats. */
	saidAt: number;
};

/** A fact as the person reads it: Hindsight's extraction adds labels after " | ". */
export const factWords = ({ text }: { text: string }) =>
	text.split(" | ")[0].trim();

/**
 * Whether a source a publication or its check takes in may be: never one that
 * was withdrawn, except the message a resend carries on, which is withdrawn
 * only until then.
 */
export function isTakenIn(
	source: typeof memorySourceRevisions.$inferSelect,
	withdrawn: ReadonlySet<string | null>,
) {
	return source.state === "revoked"
		? isEditResendWithdrawal(source)
		: !withdrawn.has(source.id);
}

/**
 * The accepted, unrevoked facts, and those of the sources a publication takes
 * in now. A source an Edit has rewritten in Hindsight, whose result is only
 * being judged (`rewritten`), has what Hindsight holds of it, and those of its
 * facts Hindsight had already lost.
 */
export function acceptedFacts(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
	raw: ReadonlyMap<string, NativeMemory>,
	stagedSourceIds: ReadonlySet<string>,
	mode?: "memory" | "owner-export",
	rewritten?: {
		sourceIds: ReadonlySet<string>;
		lostFactIds: ReadonlySet<string>;
	},
) {
	const facts = new Map<string, AcceptedFact>();
	for (const { source, ...fact } of admittedNativeFacts(
		bank.userId,
		bank.id,
		tx,
		mode,
	)) {
		const held = raw.get(fact.id)?.text;
		const isRewritten = rewritten?.sourceIds.has(source.id);
		if (isRewritten && !held && !rewritten?.lostFactIds.has(fact.id)) continue;
		facts.set(fact.id, {
			...fact,
			...(isRewritten && held ? { text: held } : {}),
			source,
			saidAt: memorySaidAt(tx, source).getTime(),
		});
	}
	if (!stagedSourceIds.size) return facts;
	const revoked = tx
		.select()
		.from(memoryRevocations)
		.where(eq(memoryRevocations.bankId, bank.id))
		.all();
	const withdrawn = new Set(revoked.map(({ sourceId }) => sourceId));
	for (const source of tx
		.select()
		.from(memorySourceRevisions)
		.where(
			and(
				eq(memorySourceRevisions.bankId, bank.id),
				inArray(memorySourceRevisions.id, [...stagedSourceIds]),
				not(eq(memorySourceRevisions.state, "accepted")),
			),
		)
		.all()) {
		if (!isTakenIn(source, withdrawn)) continue;
		const acknowledged =
			source.state === "revoked"
				? []
				: readAcknowledgedFacts(source.acknowledgedFactsJson);
		// Before its publication, only Hindsight says what a chat became.
		const own = acknowledged.length
			? acknowledged
			: [...raw.values()].filter((fact) => fact.document_id === source.id);
		for (const { id, text } of own)
			if (
				!revoked.some(
					(row) =>
						row.nativeFactId === id &&
						(row.nativeTextHash === null ||
							row.nativeTextHash === memoryTextHash(text)),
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

/**
 * Whether a source may still show its facts in this bank: its chat is there, in
 * the same scope and unchanged. Withdrawing the rest is its own job's work;
 * nothing brings one of its facts back meanwhile. A changed message still shows
 * what it carries of its earlier version (`carriedMemorySources`), also in the
 * publication that is taking the changed one in, or another version it carries
 * (`staged`).
 */
export function isStillTheirs(
	tx: Tx,
	bank: typeof memoryBanks.$inferSelect,
	source: typeof memorySourceRevisions.$inferSelect,
	staged: ReadonlySet<string> = new Set(),
) {
	const holds = (check: () => unknown) => {
		try {
			return check() !== false;
		} catch {
			return false;
		}
	};
	if (source.eventId === `manual:${source.lineageId}`)
		return holds(() =>
			assertMemoryActionOriginCurrent(tx, bank, source.conversationId),
		);
	return (
		holds(() => assertMemoryCurationSourceCurrent(tx, source, bank)) ||
		(staged.size > 0 &&
			tx
				.select()
				.from(memorySourceRevisions)
				.where(
					and(
						or(
							inArray(memorySourceRevisions.id, [...staged]),
							eq(memorySourceRevisions.state, "accepted"),
						),
						eq(memorySourceRevisions.bankId, bank.id),
						eq(memorySourceRevisions.lineageId, source.lineageId),
					),
				)
				.all()
				.some((tip) =>
					holds(() => {
						assertMemorySourceCurrent(tx, tip.id, bank.userId, bank.id);
						return (
							carriedMemorySources(
								tx,
								// Accepted before: its generation says so, or this throws.
								{ ...tip, state: "accepted" },
								bank,
								staged,
							)?.some(({ id }) => id === source.id) ?? false
						);
					}),
				))
	);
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
