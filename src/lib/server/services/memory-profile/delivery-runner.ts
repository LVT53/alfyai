import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { getMemoryNativeWaits } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryBanks,
	memoryDeliveryJobs,
	memorySourceRevisions,
	users,
} from "$lib/server/db/schema";
import type { JobRunContext, Tx } from "../jobs/types";
import {
	ensureConfiguredBank,
	verifySubmittedBankConfig,
} from "./bank-configuration";
import {
	EXPLICIT_EDIT_RETENTION_GUIDANCE,
	NATIVE_BANK_CONFIG_LEGACY_UNKNOWN,
	NATIVE_BANK_CONFIG_PENDING,
	NATIVE_DELIVERY_ATTEMPT_LIMIT,
	type NativeMemory,
	type NativeOperation,
} from "./contracts";
import {
	memoryResendTransitions,
	memorySourcePredecessors,
} from "./curation-lineage";
import { errorClass, memoryDeliveryFailure } from "./delivery-errors";
import {
	countedDeliveryAttempt,
	deliveryRetryStateOf,
	type NativeWaitKind,
	REFUSED_BY_CHECK,
} from "./delivery-policy";
import { runDependencyRepair } from "./dependency-repair";
import {
	type EnqueueCleanups,
	RESEND_STANDS_ALONE,
	resendStandsAlone,
	withdrawEarlierVersions,
} from "./edited-resend";
import {
	configuredNativeBinding,
	type HindsightClient,
	NativeMemoryError,
	nativeMemoryClient,
} from "./hindsight-client";
import { neverHeld } from "./hindsight-evidence";
import { parseJsonRecord } from "./internal-json";
import {
	assertDefaultHistoryWithdrawalBoundary,
	assertHistoryPreservesAuthoredObservations,
	reconnectVerifiedObservations,
} from "./migration-observation-proof";
import {
	inspectMemoryMigration,
	latestManifest,
	meaningCheckPending,
	settleMemoryMigration,
} from "./migration-progress";
import {
	admittedNativeFacts,
	approvedMigrationObservationWording,
	assertCurationPublication,
	deleteWithdrawnRows,
	keepPublishedGeneration,
	landedChats,
	learnedByOtherDeletions,
	prepareNativeSnapshot,
	publishNativeSnapshot,
	readAcknowledgedFacts,
	readPublishedMemory,
	unpublishedChats,
	unpublishedChatsError,
	verifiedSourceCleanupSnapshot,
} from "./publication";
import {
	assertMemoryBankFence,
	assertMemorySourceCurrent,
	isEditResendWithdrawal,
	RETAIN_ENDED,
	RETAIN_RESENT_FROM,
	RETAIN_RESUBMITTED_FROM,
	resolveMemorySourceContext,
	retainEndRecorded,
} from "./revisions";

async function pause(signal: AbortSignal) {
	signal.throwIfAborted();
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(done, 500);
		function done() {
			signal.removeEventListener("abort", abort);
			resolve();
		}
		function abort() {
			clearTimeout(timer);
			reject(new NativeMemoryError("native_cancelled", false));
		}
		signal.addEventListener("abort", abort, { once: true });
	});
}
const ENDED = ["completed", "failed", "cancelled"];
const ENDED_BADLY = ["failed", "cancelled"];
/** What a cleanup wait reads for an operation Hindsight no longer knows. */
const FORGOTTEN = "forgotten";
/**
 * The longest one attempt waits on Hindsight before it hands the job back.
 * Hindsight finishes on its own clock (minutes per retain under one local
 * model), so a wait is cut into slices: at a slice's end, with Hindsight still
 * working, the attempt ends under a waiting code that the job's failure policy
 * requeues without counting, until that kind's whole wait from config-store
 * has passed (`delivery-policy.ts`). Between slices the job's claim is free,
 * so a restart or a cancel never finds it holding a worker for an hour.
 */
export const NATIVE_WAIT_SLICE_MS = 300_000;
/** One wait on Hindsight: its kind, when it began, and when this slice ends. */
interface NativeWait {
	kind: NativeWaitKind;
	startedAt: number;
	deadline: number;
}
function beginWait(kind: NativeWaitKind): NativeWait {
	const waits = getMemoryNativeWaits();
	const startedAt = Date.now();
	return {
		kind,
		startedAt,
		deadline:
			startedAt +
			Math.min(
				NATIVE_WAIT_SLICE_MS,
				kind === "retain" ? waits.retainMs : waits.consolidationMs,
			),
	};
}
/** Hindsight is still working when the slice ends: hand the job back, not a failure. */
function stillWaiting(wait: NativeWait) {
	return new NativeMemoryError(`native_${wait.kind}_waiting`, true, {
		waitStartedAt: wait.startedAt,
	});
}
/**
 * Polls until every operation has ended or, with `stopOnBadEnd`, until one has
 * failed or been cancelled. Returns the statuses it read last. At the end of
 * the wait's slice it throws its waiting code.
 *
 * A cleanup wait (without `stopOnBadEnd`) only has to know that nothing still
 * runs before it deletes or sends. Hindsight forgets an ended operation's
 * receipt in time, so an operation it no longer knows (a 404, or a `not_found`
 * status) reads as ended there, once the bank itself answers; a bank that is
 * gone fails as before. Every other wait still fails on it.
 */
async function pollOperations(
	client: HindsightClient,
	ids: string[],
	signal: AbortSignal,
	stopOnBadEnd: boolean,
	wait: NativeWait,
): Promise<NativeOperation[]> {
	let bankAnswers: Promise<boolean> | undefined;
	const forgotten = async (id: string, error: NativeMemoryError) => {
		if (stopOnBadEnd) throw error;
		bankAnswers ??= client.bankExists();
		if (!(await bankAnswers)) throw error;
		return { id, status: FORGOTTEN };
	};
	const read = async (id: string): Promise<NativeOperation> => {
		let op: NativeOperation;
		try {
			op = await client.operation(id);
		} catch (error) {
			if (
				error instanceof NativeMemoryError &&
				error.code === "native_not_found"
			)
				return forgotten(id, error);
			throw error;
		}
		return op.status === "not_found"
			? forgotten(
					id,
					new NativeMemoryError("native_acknowledgement_unknown", true),
				)
			: op;
	};
	while (Date.now() < wait.deadline) {
		signal.throwIfAborted();
		const ops = await Promise.all(ids.map(read));
		if (stopOnBadEnd && ops.some((o) => ENDED_BADLY.includes(o.status)))
			return ops;
		if (ops.every((o) => ENDED.includes(o.status) || o.status === FORGOTTEN))
			return ops;
		await pause(signal);
	}
	throw stillWaiting(wait);
}
/**
 * Waits until the operations end. `wait` is the kind of wait they get, so each
 * waits as long as its own setting allows: "retain" for a retain's operation,
 * "consolidation", the default, for everything else; or a wait already begun,
 * whose slice they share.
 */
async function settle(
	client: HindsightClient,
	ids: string[],
	signal: AbortSignal,
	cleanup = false,
	wait: NativeWait | NativeWaitKind = "consolidation",
) {
	const ops = await pollOperations(
		client,
		ids,
		signal,
		!cleanup,
		typeof wait === "string" ? beginWait(wait) : wait,
	);
	if (!cleanup && ops.some((o) => ENDED_BADLY.includes(o.status)))
		throw new NativeMemoryError("native_operation_failed", false);
}
/** How a retain ended, once Hindsight reports it no longer running. */
type RetainOutcome = "completed" | "failed" | "cancelled";
/** `settle` for a retain: how it ended, failed and cancelled included. */
async function settleRetain(
	client: HindsightClient,
	ids: string[],
	signal: AbortSignal,
): Promise<RetainOutcome> {
	const ops = await pollOperations(
		client,
		ids,
		signal,
		true,
		beginWait("retain"),
	);
	if (ops.some((o) => o.status === "cancelled")) return "cancelled";
	if (ops.some((o) => o.status === "failed")) return "failed";
	return "completed";
}
/** What Hindsight says of an operation: `not_found` for one it has never heard of (or forgot). */
async function operationStatus(
	client: HindsightClient,
	id: string,
): Promise<string> {
	try {
		return (await client.operation(id)).status;
	} catch (error) {
		if (error instanceof NativeMemoryError && error.code === "native_not_found")
			return "not_found";
		throw error;
	}
}
/**
 * Where a source's one resubmission is recorded: a key on its revision's
 * `context`, which already holds its other per-source flags and commits in the
 * same transaction as the new operation ID. The value is the failed operation's
 * ID, for whoever reads Hindsight's error for it. Context resolution reads only
 * the envelope's messages, so no bookkeeping key ever reaches Hindsight, and
 * dependency repair leaves these keys out of a replacement's context.
 */
function retainResubmitted(source: typeof memorySourceRevisions.$inferSelect) {
	return (
		typeof parseJsonRecord(source.context)[RETAIN_RESUBMITTED_FROM] === "string"
	);
}
/**
 * Where a retain's terminal end is recorded (S2): `{ operationId, reason }` on
 * the revision's context, written before the delivery fails for good. An
 * attempt that finds it for the source's current operation ends at once and
 * asks Hindsight nothing, so a forgotten operation can never be sent again.
 * Only the operator's resend (a new operation ID) moves past it.
 */
type RetainEndReason = "resubmit_failed" | "cancelled" | "facts_left_behind";
/**
 * Each terminal end of a retain has its own code (N1), apart from
 * `native_operation_failed`, which a failed consolidation, a repair and every
 * Add or Edit retain also end with.
 */
const RETAIN_END_CODES: Readonly<Record<RetainEndReason, string>> = {
	resubmit_failed: "native_retain_resubmit_failed",
	cancelled: "native_retain_cancelled",
	facts_left_behind: "native_retain_left_facts",
};
function retainEnd(
	source: typeof memorySourceRevisions.$inferSelect,
): { operationId: string; reason: RetainEndReason } | null {
	const value = parseJsonRecord(source.context)[RETAIN_ENDED];
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	const { operationId, reason } = value as Record<string, unknown>;
	return typeof operationId === "string" &&
		typeof reason === "string" &&
		reason in RETAIN_END_CODES
		? { operationId, reason: reason as RetainEndReason }
		: null;
}
/** How long a failed retain is held back before its one resubmission (S1). */
const RETAIN_RESUBMIT_DELAY_MS = 60_000;
/** Waits until the bank has no pending operation, chained consolidation rounds included. */
async function drainNative(client: HindsightClient, signal: AbortSignal) {
	const wait = beginWait("consolidation");
	while (Date.now() < wait.deadline) {
		const pending = await client.pendingOperations();
		if (!pending.length) return;
		await settle(
			client,
			pending.map((o) => o.id),
			signal,
			true,
			wait,
		);
		await pause(signal);
	}
	throw stillWaiting(wait);
}
/** Two identical complete captures bracketed by bank quiescence, including chained consolidation rounds. */
export async function captureSettledNative(
	client: HindsightClient,
	signal: AbortSignal,
): Promise<NativeMemory[]> {
	await drainNative(client, signal);
	const first = await client.list();
	await drainNative(client, signal);
	const second = await client.list();
	if ((await client.pendingOperations()).length)
		throw new NativeMemoryError("native_capture_unstable", true);
	const canonical = (rows: NativeMemory[]) =>
		JSON.stringify([...rows].sort((a, b) => a.id.localeCompare(b.id)));
	if (canonical(first) !== canonical(second))
		throw new NativeMemoryError("native_capture_unstable", true);
	if (
		second.some(
			(f) =>
				f.fact_type !== "observation" &&
				(!f.consolidated_at || f.consolidation_failed_at),
		)
	)
		throw new NativeMemoryError("native_consolidation_incomplete", true);
	return second;
}
/**
 * Before a chat's first send: refuses while another chat of the bank, sent and
 * never published (`unpublishedChats`), has facts in Hindsight, waiting while
 * that chat's delivery is live and ending retryable for the operator's repair
 * once it is not, so nothing more lands in a bank that cannot publish. The
 * bank is quiet here (the caller drained it). Returns the unpublished chats
 * that hold no fact there, for the fenced write to check again.
 */
async function chatsClearedForSend(
	client: HindsightClient,
	row: typeof memoryDeliveryJobs.$inferSelect,
	bank: typeof memoryBanks.$inferSelect,
): Promise<Set<string>> {
	const found = db.transaction((tx) =>
		unpublishedChats(tx, bank, row.sourceId ? [row.sourceId] : [], row.id),
	);
	if (!found.chats.length) return new Set();
	// Nothing of this chat is in Hindsight yet: it may wait for a live one.
	const blocking = landedChats(found, await client.list());
	if (blocking.length) throw unpublishedChatsError(blocking, "wait");
	return new Set(found.chats.map((chat) => chat.id));
}
/**
 * Before a dependency repair writes replacements: refuses while another
 * writer's unpublished facts are in the snapshot, waiting for a live one and
 * ending retryable for a chat whose delivery ended, since replacements
 * written now would sit unpublished beside them, each refusing the other's
 * publication. A note or a replacement whose job ended (a cancelled Edit's)
 * is left to the repair, which may be what settles it.
 */
function assertNoUnpublishedChatFacts(
	row: typeof memoryDeliveryJobs.$inferSelect,
	bank: typeof memoryBanks.$inferSelect,
	except: string[],
	memories: NativeMemory[],
) {
	const blocking = landedChats(
		db.transaction((tx) => unpublishedChats(tx, bank, except, row.id)),
		memories,
	).filter((writer) => writer.live || writer.kind === "chat");
	if (blocking.length) throw unpublishedChatsError(blocking, "wait");
}
/**
 * Whether Memory learned a version of this message already. The move's inventory
 * says which earlier messages the move may take, and leaves out each one
 * something was ever removed from or corrected in. Asked of one that is learned
 * again, it took away all else that message says. Such a one goes by the rule
 * for every earlier message, which `assertMemorySourceCurrent` has just applied.
 */
function learnedBefore(
	tx: Tx,
	source: typeof memorySourceRevisions.$inferSelect,
) {
	for (const previous of memorySourcePredecessors(tx, source))
		if (previous.nativeAcknowledged && previous.acceptedGeneration) return true;
	return false;
}

function assertDelivery(tx: Tx, row: typeof memoryDeliveryJobs.$inferSelect) {
	const bank = assertMemoryBankFence(tx, row.userId, row.bankId, row.epoch);
	const account = tx
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, row.userId))
		.get();
	if (account?.controlRevision !== row.controlRevision)
		throw new NativeMemoryError("memory_control_changed", false);
	if (!row.sourceId)
		throw new NativeMemoryError("memory_source_missing", false);
	const source = assertMemorySourceCurrent(
		tx,
		row.sourceId,
		row.userId,
		row.bankId,
	);
	if (
		source.state === "repair_held" ||
		source.controlRevision !== row.controlRevision ||
		source.epoch !== row.epoch
	)
		throw new NativeMemoryError("memory_source_control_changed", false);
	if (
		parseJsonRecord(source.context).migrationDefaultHistory === true &&
		!(account.authority === "hindsight" && learnedBefore(tx, source))
	) {
		const intended = inspectMemoryMigration(row.userId).sources.find(
			({ id }) => id === source.messageId,
		);
		if (intended?.eligibility !== "eligible" || !intended.defaultHistory)
			throw new NativeMemoryError(
				"memory_historical_permission_changed",
				false,
			);
	}
	const unaccepted = resendStandsAlone(tx, source);
	// Sent as a message of its own, it can only go on so: a retry that finds an
	// earlier version accepted or curated meanwhile has nothing to check it with.
	if (
		!unaccepted &&
		parseJsonRecord(source.context)[RESEND_STANDS_ALONE] === true
	)
		throw new NativeMemoryError("memory_predecessor_invalid", false);
	return {
		bank,
		source,
		standsAlone: unaccepted !== null,
		transitions: unaccepted ?? memoryResendTransitions(tx, source),
	};
}

function finishEditResend(
	tx: Tx,
	previous: typeof memorySourceRevisions.$inferSelect,
) {
	if (isEditResendWithdrawal(previous))
		tx.update(memorySourceRevisions)
			.set({
				context: JSON.stringify({
					...parseJsonRecord(previous.context),
					editResendWithdrawal: false,
				}),
			})
			.where(eq(memorySourceRevisions.id, previous.id))
			.run();
}
/** What a source edit's refusal looks like, as opposed to a wait, a fence or a lost context. */
const SOURCE_EDIT_REFUSALS = new Set([
	"memory_action_corrupt",
	"memory_action_missing",
	"memory_candidate_unaccepted",
	"memory_dependency_cycle",
	"memory_dependency_default_history",
	"memory_dependency_plan_corrupt",
	"memory_dependency_source_missing",
	"memory_edit_invalid",
	"memory_edit_readback_mismatch",
	"memory_edit_rejected",
	"memory_edit_source_withdrawn",
	"memory_edit_too_large",
	"memory_predecessor_invalid",
	"memory_source_edit_protected_fact",
]);

/**
 * Whether a failure ends a changed resend for good as an edit of its earlier
 * version: any end no retry can change (each would find the same saved plan,
 * half written perhaps), or the final check's refusal on its last counted
 * attempt. Recorded as the edit's outcome, it holds nothing up: self-repair
 * sets the message aside, and a Retry or a later version is learned as a
 * message of its own (`resendStandsAlone`).
 */
function refusedForGood(
	error: unknown,
	row: typeof memoryDeliveryJobs.$inferSelect,
	attemptNumber: number,
) {
	const failure = memoryDeliveryFailure(error);
	return failure.code === REFUSED_BY_CHECK
		? !failure.retryable ||
				countedDeliveryAttempt(row, attemptNumber) >=
					NATIVE_DELIVERY_ATTEMPT_LIMIT
		: !failure.retryable && SOURCE_EDIT_REFUSALS.has(failure.code);
}

/**
 * The failure to store: its code from the closed list, with its retry rule
 * (`delivery-errors.ts`). An account still preparing keeps the one code for
 * every plain error: its operator's recovery (`migration-recovery.ts`) takes
 * up only failures stored under it. What the stored code does not say is
 * logged: the error's class, the step, and the code when it has one.
 */
function storedFailure(
	error: unknown,
	row: typeof memoryDeliveryJobs.$inferSelect,
	step: string,
): NativeMemoryError {
	const failure = memoryDeliveryFailure(error);
	const preparing =
		!(error instanceof NativeMemoryError) &&
		db
			.select({ authority: memoryAccounts.authority })
			.from(memoryAccounts)
			.where(eq(memoryAccounts.userId, row.userId))
			.get()?.authority === "preparing";
	if (preparing || failure.code === "memory_preparation_failed")
		console.error("[MEMORY] Delivery failed", {
			error: errorClass(error),
			step: `${row.kind}:${step}`,
			code: failure.code,
		});
	return preparing
		? new NativeMemoryError("memory_preparation_failed", false)
		: failure;
}

export async function runMemoryDelivery(
	ctx: JobRunContext<typeof memoryDeliveryJobs>,
	enqueueCleanups: EnqueueCleanups,
): Promise<void> {
	let excludeRefusedEdit: (() => Promise<void>) | undefined;
	/** Where the attempt is, for the log line of a failure no code names. */
	let step = "prepare";
	try {
		const row = ctx.row;
		const account = db
			.select()
			.from(memoryAccounts)
			.where(eq(memoryAccounts.userId, row.userId))
			.get();
		const tenant = row.kind === "cleanup" ? row.tenantId : account?.tenantId;
		if (!tenant) throw new NativeMemoryError("memory_account_missing", false);
		if (row.kind === "cleanup") {
			// A restart and a later erasure can each queue a cleanup for the same
			// retired bank. Once one has deleted it and confirmed it gone, the
			// other has nothing left to settle there.
			if (
				db
					.select({ id: memoryDeliveryJobs.id })
					.from(memoryDeliveryJobs)
					.where(
						and(
							eq(memoryDeliveryJobs.userId, row.userId),
							eq(memoryDeliveryJobs.kind, "cleanup"),
							eq(memoryDeliveryJobs.bankId, row.bankId),
							eq(memoryDeliveryJobs.status, "succeeded"),
							ne(memoryDeliveryJobs.id, row.id),
						),
					)
					.get()
			) {
				await ctx.succeed();
				return;
			}
			if (!row.nativeBaseUrl || !row.nativeCredentialHash)
				throw new NativeMemoryError("memory_cleanup_corrupt", false);
			const client = nativeMemoryClient(row.bankId, tenant, ctx.signal, {
				baseUrl: row.nativeBaseUrl,
				credentialHash: row.nativeCredentialHash,
			});
			const ids: unknown = JSON.parse(row.nativeOperationIdsJson);
			if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string"))
				throw new NativeMemoryError("memory_cleanup_corrupt", false);
			const legacyConfigUnknown = ids.includes(
				NATIVE_BANK_CONFIG_LEGACY_UNKNOWN,
			);
			if (legacyConfigUnknown)
				throw new NativeMemoryError("native_config_unconfirmed", true);
			const pendingConfig = ids.includes(NATIVE_BANK_CONFIG_PENDING);
			if (ids.length === 0 && !(await client.bankExists())) {
				await ctx.succeed();
				return;
			}
			if (!row.cleanupSettled) {
				if (pendingConfig) await verifySubmittedBankConfig(client);
				await settle(
					client,
					ids.filter((id) => id !== NATIVE_BANK_CONFIG_PENDING),
					ctx.signal,
					true,
					"retain",
				);
				await drainNative(client, ctx.signal);
				if (
					!(await ctx.write((tx) => {
						tx.update(memoryDeliveryJobs)
							.set({ cleanupSettled: true })
							.where(eq(memoryDeliveryJobs.id, row.id))
							.run();
					}))
				)
					return;
			}
			await client.deleteBank();
			if (await client.bankExists())
				throw new NativeMemoryError("memory_cleanup_incomplete", true);
			await ctx.succeed();
			return;
		}
		const bank = db
			.select()
			.from(memoryBanks)
			.where(eq(memoryBanks.id, row.bankId))
			.get();
		if (!bank || bank.userId !== row.userId)
			throw new NativeMemoryError("memory_bank_missing", false);
		const binding =
			bank.nativeBaseUrl && bank.nativeCredentialHash
				? {
						baseUrl: bank.nativeBaseUrl,
						credentialHash: bank.nativeCredentialHash,
					}
				: configuredNativeBinding(tenant);
		const client = nativeMemoryClient(row.bankId, tenant, ctx.signal, binding);
		if (row.kind === "quarantine_extract") {
			if (!bank.nativeBaseUrl || !bank.nativeCredentialHash)
				throw new NativeMemoryError("native_config_unconfirmed", false);
			const { runMemoryQuarantineExtraction } = await import(
				"./quarantine-worker"
			);
			await runMemoryQuarantineExtraction(ctx, (input, beforeDispatch) =>
				client.extractDrafts(input, beforeDispatch),
			);
			return;
		}
		if (row.kind === "bank_repair") {
			const { runBankRepair } = await import("./bank-repair-worker");
			await runBankRepair(ctx, client);
			return;
		}
		if (row.kind === "provision") {
			const fence = (tx: Tx) => {
				const fenced = assertMemoryBankFence(
					tx,
					row.userId,
					row.bankId,
					row.epoch,
				);
				const current = tx
					.select()
					.from(memoryAccounts)
					.where(eq(memoryAccounts.userId, row.userId))
					.get();
				if (current?.controlRevision !== row.controlRevision)
					throw new NativeMemoryError("memory_control_changed", false);
				return fenced;
			};
			await ensureConfiguredBank(ctx, client, binding, fence);
			await ctx.succeed({ apply: fence });
			return;
		}
		if (row.kind === "source_cleanup") {
			const source = row.sourceId
				? db
						.select()
						.from(memorySourceRevisions)
						.where(eq(memorySourceRevisions.id, row.sourceId))
						.get()
				: null;
			if (!source || source.bankId !== bank.id)
				throw new NativeMemoryError("memory_source_missing", false);
			if (source.state === "accepted") {
				await ctx.succeed();
				return;
			}
			// A queued successor has claim priority over this cleanup. Once cleanup
			// is claimed, close the transition before removing its native evidence.
			if (
				isEditResendWithdrawal(source) &&
				!(await ctx.write((tx) => finishEditResend(tx, source)))
			)
				return;
			if (
				db.transaction((tx) => neverHeld(tx, bank)) &&
				!(await client.bankExists())
			) {
				await ctx.succeed();
				return;
			}
			if (
				source.nativeSubmitted &&
				!source.nativeAcknowledged &&
				source.nativeOperationId &&
				!retainEndRecorded(source)
			)
				await settle(
					client,
					[source.nativeOperationId],
					ctx.signal,
					true,
					"retain",
				);
			await drainNative(client, ctx.signal);
			// Whatever its row says: one to be sent again was sent before, and
			// Hindsight keeps a document it found no fact in.
			await client.deleteDocument(source.id);
			const { endStuckDeletion } = await import("./action-way-out");
			if (
				await endStuckDeletion(
					ctx,
					client,
					{ capture: captureSettledNative, settle },
					source.id,
				)
			)
				return;
			// The withdrawn chat is out of Hindsight. Its repair waits while
			// another chat is in flight (a DELETE of a missing document is a
			// no-op, so the retry deletes again harmlessly), and never writes into
			// a bank holding another chat's unpublished facts.
			// Except another deletion's, which is left out (`learnedByOtherDeletions`).
			const othersLearned = (tx: Tx) =>
				learnedByOtherDeletions(tx, bank, row.id);
			const liveChats = db
				.transaction((tx) =>
					unpublishedChats(tx, bank, othersLearned(tx), row.id),
				)
				.chats.filter((chat) => chat.live);
			if (liveChats.length) throw unpublishedChatsError(liveChats, "wait");
			const memories = await captureSettledNative(client, ctx.signal);
			// An observation resting on a fact that is gone may still say it.
			const held = new Set(memories.map((f) => f.id));
			if (
				memories.some(
					(f) =>
						f.document_id === source.id ||
						f.source_memory_ids?.some((id) => !held.has(id)),
				)
			)
				throw new NativeMemoryError("memory_cleanup_incomplete", true);
			assertNoUnpublishedChatFacts(
				row,
				bank,
				db.transaction(othersLearned),
				memories,
			);
			const { checkDeletedSourceRepair, replaySourceCuration } = await import(
				"./curation-runner"
			);
			const repair = await runDependencyRepair(
				ctx,
				client,
				{ capture: captureSettledNative, settle },
				{
					rootSourceIds: [source.id],
					memories,
					verify: (result) => checkDeletedSourceRepair(ctx, result),
					replay: (replacement, original, learnedWith) =>
						replaySourceCuration(ctx, client, replacement, undefined, {
							replacesSourceId: original.id,
							learnedWith,
						}),
				},
			);
			const recoveryInput = {
				userId: row.userId,
				bankId: row.bankId,
				epoch: row.epoch,
				expectedRevision: bank.revision,
				memories: repair.memories,
			};
			const assertPublicationCurrent = (tx: Tx) => {
				assertMemoryBankFence(tx, row.userId, row.bankId, row.epoch);
				const account = tx
					.select({ revision: memoryAccounts.controlRevision })
					.from(memoryAccounts)
					.where(eq(memoryAccounts.userId, row.userId))
					.get();
				const job = tx
					.select({ revision: memoryDeliveryJobs.controlRevision })
					.from(memoryDeliveryJobs)
					.where(eq(memoryDeliveryJobs.id, row.id))
					.get();
				if (!account || account.revision !== job?.revision)
					throw new NativeMemoryError("memory_control_changed", true);
			};
			await ctx.succeed({
				apply: (tx) => {
					repair.assertContextCurrent?.(tx);
					repair.apply(tx);
					// Whatever is published, no generation kept says its words again.
					const forgetRows = () =>
						deleteWithdrawnRows(
							tx,
							bank.id,
							readAcknowledgedFacts(source.acknowledgedFactsJson).map(
								({ id }) => id,
							),
						);
					if (repair.sourceIds.length) {
						publishNativeSnapshot(tx, {
							userId: row.userId,
							bankId: row.bankId,
							epoch: row.epoch,
							expectedRevision: bank.revision,
							memories: repair.memories,
							checkedActionIds: repair.replays.map((r) => r.actionId),
							sourceIds: repair.sourceIds,
							onUnpublishedChat: "wait",
							leftOutSourceIds: othersLearned(tx),
						});
						forgetRows();
						return;
					}
					const user = tx
						.select({ learningEnabled: users.memoryEnabled })
						.from(users)
						.where(eq(users.id, row.userId))
						.get();
					const learningEnabled = !!user?.learningEnabled;
					const recovery = verifiedSourceCleanupSnapshot(tx, {
						...recoveryInput,
						learningEnabled,
					});
					if (!recovery) {
						forgetRows();
						return;
					}
					if (!learningEnabled)
						throw new NativeMemoryError("memory_dependency_paused", true);
					assertPublicationCurrent(tx);
					if (recovery.kind !== "exact")
						throw new NativeMemoryError(
							"memory_cleanup_publication_unverified",
							true,
						);
					publishNativeSnapshot(tx, {
						...recoveryInput,
						memories: recovery.memories,
						prepared: recovery.prepared,
						onUnpublishedChat: "wait",
						leftOutSourceIds: othersLearned(tx),
					});
					forgetRows();
				},
			});
			return;
		}
		if (row.kind === "action") {
			const { runMemoryAction } = await import("./curation-runner");
			await runMemoryAction(
				ctx,
				client,
				{
					capture: captureSettledNative,
					settle,
				},
				binding,
			);
			return;
		}
		await ensureConfiguredBank(
			ctx,
			client,
			binding,
			(tx) => assertDelivery(tx, row).bank,
		);
		// Wait for any remote work left by an earlier cancelled/failed local attempt before a new write.
		const outstanding = db
			.select()
			.from(memorySourceRevisions)
			.where(eq(memorySourceRevisions.bankId, bank.id))
			.all()
			.filter(
				(s) =>
					s.nativeSubmitted &&
					!s.nativeAcknowledged &&
					s.state !== "accepted" &&
					s.id !== row.sourceId &&
					s.nativeOperationId &&
					// An ended retain is never sent again and its end is known.
					!retainEndRecorded(s),
			);
		await settle(
			client,
			outstanding.map((s) => s.nativeOperationId as string),
			ctx.signal,
			true,
			"retain",
		);
		await drainNative(client, ctx.signal);
		const delivery = db.transaction((tx) => assertDelivery(tx, row));
		let source = delivery.source;
		const migrationContext = parseJsonRecord(source.context);
		if (
			account?.authority === "preparing" &&
			source.state === "accepted" &&
			source.nativeAcknowledged &&
			source.acceptedGeneration === bank.generation &&
			(migrationContext.migrationDefaultHistory === true ||
				typeof migrationContext.migrationAuthoredId === "string")
		) {
			const manifest = latestManifest(row.userId);
			const checkpoint = parseJsonRecord(manifest?.checkpointJson ?? null);
			if (
				!source.nativeOperationId ||
				!Array.isArray(checkpoint.requestIds) ||
				!checkpoint.requestIds.includes(row.requestId) ||
				!Array.isArray(checkpoint.sourceIds) ||
				!checkpoint.sourceIds.includes(source.id)
			)
				throw new NativeMemoryError(
					"memory_migration_recovery_unverified",
					false,
				);
			// An accepted chat an approved unlocated removal covers must have
			// passed its own forget step; nothing here can run it now.
			if (
				db.transaction((tx) =>
					meaningCheckPending(tx, inspectMemoryMigration(row.userId), source),
				)
			)
				throw new NativeMemoryError("memory_meaning_check_missing", false);
			const replaySnapshot = await captureSettledNative(client, ctx.signal);
			const raw = replaySnapshot.filter(
				(fact) =>
					fact.fact_type !== "observation" && fact.document_id === source.id,
			);
			const expected = readAcknowledgedFacts(source.acknowledgedFactsJson);
			if (
				expected.length !== raw.length ||
				expected.some(
					(fact) =>
						!raw.some((live) => live.id === fact.id && live.text === fact.text),
				)
			)
				throw new NativeMemoryError(
					"memory_migration_recovery_unverified",
					false,
				);
			await ctx.succeed({
				apply: (tx) => {
					const current = assertDelivery(tx, row);
					assertCurationPublication(tx, bank.id, bank.epoch);
					if (
						current.bank.revision !== bank.revision ||
						current.source.state !== "accepted" ||
						current.source.acceptedGeneration !== bank.generation ||
						current.source.acknowledgedFactsJson !==
							source.acknowledgedFactsJson
					)
						throw Error("memory_migration_recovery_unverified");
					if (
						typeof migrationContext.migrationSelectiveArchivedHash === "string"
					) {
						const prior = readPublishedMemory(
							row.userId,
							bank.id,
							undefined,
							tx,
						);
						const expectedFacts = admittedNativeFacts(row.userId, bank.id, tx);
						const rawRows = replaySnapshot.filter(
							(fact) => fact.fact_type !== "observation",
						);
						if (
							rawRows.length !== expectedFacts.length ||
							expectedFacts.some(
								(fact) =>
									!rawRows.some(
										(live) =>
											live.id === fact.id &&
											live.text === fact.text &&
											live.document_id === fact.source.id,
									),
							)
						)
							throw Error("memory_migration_recovery_unverified");
						assertDefaultHistoryWithdrawalBoundary(
							tx,
							row.userId,
							bank.id,
							bank.scopeKey,
							replaySnapshot,
						);
						const prepared = reconnectVerifiedObservations(
							prior,
							replaySnapshot,
							approvedMigrationObservationWording(
								tx,
								row.userId,
								bank.id,
								prior,
								true,
							),
						);
						if (
							!prepared ||
							prepared.size !== replaySnapshot.length - rawRows.length
						)
							throw Error("memory_migration_recovery_unverified");
						if (
							prior.some(
								(previous) =>
									!replaySnapshot.some(
										(next) =>
											next.fact_type === "observation" &&
											next.id === previous.nativeId &&
											next.text === previous.nativeText,
									),
							)
						)
							publishNativeSnapshot(tx, {
								userId: row.userId,
								bankId: bank.id,
								epoch: bank.epoch,
								expectedRevision: bank.revision,
								memories: replaySnapshot,
								prepared,
							});
					}
				},
			});
			return;
		}
		if (!source.nativeOperationId)
			throw new NativeMemoryError("memory_operation_identity_missing", false);
		const { standsAlone } = delivery;
		const predecessor =
			source.predecessorSourceId && !standsAlone
				? db
						.select()
						.from(memorySourceRevisions)
						.where(eq(memorySourceRevisions.id, source.predecessorSourceId))
						.get()
				: null;
		// Backfill can carry an existing edited revision into an empty bank.
		// Its immutable dates and persisted message are fenced by assertDelivery.
		if (
			source.explicitEditAt &&
			!predecessor &&
			!standsAlone &&
			parseJsonRecord(source.context).migration !== true
		)
			throw new NativeMemoryError("memory_predecessor_missing", false);
		if (
			predecessor &&
			(predecessor.userId !== source.userId ||
				predecessor.bankId !== source.bankId ||
				predecessor.epoch !== source.epoch ||
				predecessor.lineageId !== source.lineageId ||
				predecessor.conversationId !== source.conversationId ||
				(!source.explicitEditAt && predecessor.textHash !== source.textHash))
		)
			throw new NativeMemoryError("memory_predecessor_invalid", false);
		const unchanged =
			predecessor?.textHash === source.textHash
				? (delivery.transitions.at(-1) ?? predecessor)
				: null;
		const unchangedRoots = unchanged
			? delivery.transitions.length
				? delivery.transitions.map(({ id }) => id)
				: [unchanged.id]
			: [];
		const {
			replaySourceCuration,
			prepareSourceCuration,
			prepareUnchangedSourceCuration,
			unchangedSourceInventory,
			checkSourceDependencyCuration,
			excludeRefusedSourceEdit,
			leaveOutTakenAway,
			askAboutEdits,
		} = await import("./curation-runner");
		const checkPendingCuration = (tx: Tx) =>
			assertCurationPublication(tx, bank.id, bank.epoch, {
				replaySourceIds: unchanged ? undefined : [source.id],
			});
		const accepted = unchanged
			? db.transaction((tx) => {
					checkPendingCuration(tx);
					return unchangedSourceInventory(tx, source, unchanged);
				})
			: null;
		if (unchanged && accepted) {
			const replayed = prepareUnchangedSourceCuration(
				ctx,
				source,
				unchanged,
				accepted,
			);
			// An ended retain is never sent again and its end is known.
			if (
				source.nativeSubmitted &&
				!source.nativeAcknowledged &&
				!retainEndRecorded(source)
			)
				await settle(
					client,
					[source.nativeOperationId],
					ctx.signal,
					true,
					"retain",
				);
			db.transaction((tx) => assertDelivery(tx, row));
			// Also when its row says it was not sent: it may have been, before.
			await client.deleteDocument(source.id);
			const memories = await captureSettledNative(client, ctx.signal);
			if (memories.some((fact) => fact.document_id === source.id))
				throw new NativeMemoryError("memory_cleanup_incomplete", true);
			replayed.verify(memories);
			// Its repair writes replacements: never beside another chat's
			// unpublished facts.
			assertNoUnpublishedChatFacts(row, bank, [source.id], memories);
			const repair = await runDependencyRepair(
				ctx,
				client,
				{ capture: captureSettledNative, settle },
				{
					rootSourceIds: unchangedRoots,
					verifiedRoots: new Map(
						unchangedRoots.map((id) => [id, replayed.sourceIds]),
					),
					assertVerifiedRoots: (tx) => {
						assertDelivery(tx, row);
						replayed.assertCurrent(tx);
					},
					memories,
					replay: (replacement, original, learnedWith) =>
						replaySourceCuration(ctx, client, replacement, undefined, {
							replacesSourceId: original.id,
							learnedWith,
						}),
				},
			);
			const { keepGeneration } = await replayed.verifyDependencies(repair);
			await ctx.succeed({
				apply: (tx) => {
					const { transitions } = assertDelivery(tx, row);
					repair.assertContextCurrent?.(tx);
					replayed.apply(tx, repair.memories);
					repair.apply(tx);
					for (const previous of transitions) finishEditResend(tx, previous);
					tx.update(memorySourceRevisions)
						.set({
							state: "staged",
							explicitEditAt: unchanged.explicitEditAt,
							nativeSubmitted: false,
							nativeAcknowledged: false,
							acknowledgedFactsJson: "[]",
						})
						.where(eq(memorySourceRevisions.id, source.id))
						.run();
					const sourceIds = [
						...new Set([source.id, ...replayed.sourceIds, ...repair.sourceIds]),
					];
					// Hindsight's display could not be verified: nothing new is
					// published, and the rows the person saw stay published.
					if (keepGeneration)
						keepPublishedGeneration(tx, {
							userId: row.userId,
							bankId: row.bankId,
							epoch: row.epoch,
							expectedRevision: bank.revision,
							sourceIds,
						});
					else
						publishNativeSnapshot(tx, {
							userId: row.userId,
							bankId: row.bankId,
							epoch: row.epoch,
							expectedRevision: bank.revision,
							memories: repair.memories,
							sourceIds,
							checkedActionIds: [...replayed.checks, ...repair.replays].map(
								(entry) => entry.actionId,
							),
							onUnpublishedChat: "end",
						});
				},
			});
			return;
		}
		const assertedAt =
			unchanged?.explicitEditAt ?? source.explicitEditAt ?? source.assertedAt;
		// A chat never sent is not sent while another chat's facts sit in
		// Hindsight unpublished: each would refuse the other's publication
		// (`unpublishedChats`). The chats found without facts there are checked
		// again in the fenced write that marks this one sent.
		step = "retain";
		const clearedChats = source.nativeSubmitted
			? null
			: await chatsClearedForSend(client, row, bank);
		if (standsAlone && !source.nativeSubmitted)
			// A withdrawn version nobody accepted: Hindsight would merge it with this one.
			for (const previous of delivery.transitions)
				await client.deleteDocument(previous.id);
		// A retain an earlier attempt saw finish is never sent or asked about again.
		// A job requeued while it waits on Hindsight comes back here, and Hindsight
		// forgets an operation's receipt in time: a POST of the same ID then would
		// retain the source anew, regenerating its facts under new IDs.
		if (!(source.nativeSubmitted && source.nativeAcknowledged)) {
			if (
				!(await ctx.write((tx) => {
					const current = assertDelivery(tx, row);
					if (current.standsAlone !== standsAlone)
						throw new NativeMemoryError("memory_predecessor_invalid", true);
					source = current.source;
					checkPendingCuration(tx);
					if (clearedChats) {
						const unchecked = unpublishedChats(
							tx,
							bank,
							[source.id],
							row.id,
						).chats.filter((chat) => !clearedChats.has(chat.id));
						if (unchecked.length)
							throw unpublishedChatsError(unchecked, "wait");
					}
					tx.update(memorySourceRevisions)
						.set({
							nativeSubmitted: true,
							...(standsAlone && {
								context: JSON.stringify({
									...parseJsonRecord(source.context),
									[RESEND_STANDS_ALONE]: true,
								}),
							}),
						})
						.where(eq(memorySourceRevisions.id, source.id))
						.run();
				}))
			)
				return;
			// What an earlier attempt may have sent and never saw complete.
			const sent =
				source.nativeSubmitted && !source.nativeAcknowledged
					? source.nativeOperationId
					: null;
			// S2: a retain whose end was recorded ends here, asking Hindsight nothing.
			const recordedEnd = retainEnd(source);
			if (recordedEnd && recordedEnd.operationId === source.nativeOperationId)
				throw new NativeMemoryError(
					RETAIN_END_CODES[recordedEnd.reason],
					false,
				);
			const sendRetain = async () => {
				// Recheck admission and certified facts immediately before making the retain call.
				ctx.signal.throwIfAborted();
				const context = db.transaction((tx) => {
					checkPendingCuration(tx);
					source = assertDelivery(tx, row).source;
					if (
						unchanged &&
						unchangedSourceInventory(tx, source, unchanged) !== null
					)
						throw new NativeMemoryError(
							"memory_unchanged_source_unverified",
							true,
						);
					return resolveMemorySourceContext(tx, source);
				});
				if (!source.nativeOperationId)
					throw new NativeMemoryError(
						"memory_operation_identity_missing",
						false,
					);
				const explicitEditAt =
					predecessor && !unchanged ? source.explicitEditAt : null;
				const content =
					predecessor && explicitEditAt
						? JSON.stringify({
								kind: "source_edit",
								before: predecessor.text,
								after: source.text,
								original_asserted_at: source.assertedAt.toISOString(),
								explicit_edit_at: explicitEditAt.toISOString(),
							})
						: source.text;
				return client.retain(
					{
						content,
						context: explicitEditAt
							? JSON.stringify({
									...parseJsonRecord(context),
									edit_guidance: EXPLICIT_EDIT_RETENTION_GUIDANCE,
								})
							: context,
						timestamp: assertedAt.toISOString(),
						document_id: source.id,
						tags: [source.id],
						metadata: { source_revision: source.id, lineage: source.lineageId },
					},
					source.nativeOperationId,
				);
			};
			/**
			 * Records the retain's terminal end on the revision (S2), fenced, and
			 * gives back the error the delivery fails with.
			 */
			const endRetain = async (operationId: string, ended: RetainEndReason) => {
				// However it ended, it may have written facts first: the one end after
				// which the chat is not simply sent again.
				const reason = (await client.list()).some(
					(fact) => fact.document_id === source.id,
				)
					? "facts_left_behind"
					: ended;
				await ctx.write((tx) => {
					const current = assertDelivery(tx, row).source;
					tx.update(memorySourceRevisions)
						.set({
							context: JSON.stringify({
								...parseJsonRecord(current.context),
								[RETAIN_ENDED]: { operationId, reason },
							}),
						})
						.where(eq(memorySourceRevisions.id, current.id))
						.run();
				});
				return new NativeMemoryError(RETAIN_END_CODES[reason], false);
			};
			/**
			 * Hindsight reported the retain failed and does not retry it: record the
			 * source's one resubmission, a new operation ID and the marker, in one
			 * fenced write before the new call goes out. False: the attempt no
			 * longer owns the job.
			 */
			const recordResubmission = async (failedOperationId: string) => {
				// The first resubmission committed its marker before it sent, so an attempt
				// that finds the new operation failed too ends here.
				if (retainResubmitted(source))
					throw await endRetain(failedOperationId, "resubmit_failed");
				ctx.signal.throwIfAborted();
				// A fact under this document would be replaced by the new retain, and
				// nobody has checked what the failed one left.
				if (
					(await client.list()).some((fact) => fact.document_id === source.id)
				)
					throw await endRetain(failedOperationId, "facts_left_behind");
				const freshId = randomUUID();
				// Committed before the new call goes out: a crash after this write can only
				// retry the new operation, never resubmit a second time.
				return ctx.write((tx) => {
					const current = assertDelivery(tx, row).source;
					checkPendingCuration(tx);
					tx.update(memorySourceRevisions)
						.set({
							nativeOperationId: freshId,
							context: JSON.stringify({
								...parseJsonRecord(current.context),
								[RETAIN_RESUBMITTED_FROM]: failedOperationId,
							}),
						})
						.where(eq(memorySourceRevisions.id, current.id))
						.run();
				});
			};
			// Hindsight answers a POST of an ID it holds with that operation, whatever
			// became of it: ask first about a retain an earlier attempt sent, and act on
			// the answer (N3). One it never heard of, or has forgotten, is sent again
			// under its own ID; one still running is waited for.
			ctx.signal.throwIfAborted();
			const earlier = sent ? await operationStatus(client, sent) : null;
			if (
				sent &&
				deliveryRetryStateOf(row.retryState).reopened &&
				![...ENDED, "pending", "processing"].includes(earlier ?? "") &&
				!(await ctx.write((tx) => {
					const current = assertDelivery(tx, row).source;
					// For whoever counts the chat's tries: this one sends it.
					tx.update(memorySourceRevisions)
						.set({
							context: JSON.stringify({
								...parseJsonRecord(current.context),
								[RETAIN_RESENT_FROM]: sent,
							}),
						})
						.where(eq(memorySourceRevisions.id, current.id))
						.run();
				}))
			)
				return;
			let outcome: RetainOutcome =
				earlier === "completed" ||
				earlier === "failed" ||
				earlier === "cancelled"
					? earlier
					: sent && (earlier === "pending" || earlier === "processing")
						? await settleRetain(client, [sent], ctx.signal)
						: await settleRetain(client, await sendRetain(), ctx.signal);
			if (outcome === "cancelled")
				throw await endRetain(source.nativeOperationId as string, "cancelled");
			if (outcome === "failed") {
				const failedOperationId = source.nativeOperationId as string;
				// S1: a retain this attempt saw fail is held back a minute before its one
				// resubmission, so the refusal that failed it has passed. The hold-back is
				// a wait, not an attempt, and nothing is rotated yet: the next attempt
				// finds the operation failed and records and sends the new one together.
				if (earlier !== "failed" && !retainResubmitted(source))
					throw new NativeMemoryError("native_retain_resubmit_due", true, {
						retryAfterMs: RETAIN_RESUBMIT_DELAY_MS,
						waitStartedAt: Date.now(),
					});
				if (!(await recordResubmission(failedOperationId))) return;
				outcome = await settleRetain(client, await sendRetain(), ctx.signal);
				if (outcome === "cancelled")
					throw await endRetain(
						source.nativeOperationId as string,
						"cancelled",
					);
				if (outcome === "failed")
					throw await endRetain(
						source.nativeOperationId as string,
						"resubmit_failed",
					);
			}
			// Remote receipt TTL must not erase our knowledge that this retain finished.
			if (
				!(await ctx.write((tx) => {
					tx.update(memorySourceRevisions)
						.set({ nativeAcknowledged: true })
						.where(eq(memorySourceRevisions.id, source.id))
						.run();
				}))
			)
				return;
		}
		step = "consolidate";
		const consolidation = await client.consolidate();
		await settle(client, [consolidation], ctx.signal);
		let memories = await captureSettledNative(client, ctx.signal);
		if (source.predecessorSourceId)
			await leaveOutTakenAway(
				ctx,
				client,
				{ capture: captureSettledNative, settle },
				source,
				standsAlone,
			);
		if (standsAlone)
			await withdrawEarlierVersions(
				source,
				(tx) => assertDelivery(tx, row),
				enqueueCleanups,
			);
		step = "replay";
		const replayed = await replaySourceCuration(ctx, client, source);
		if (replayed.sourceIds.length)
			await settle(client, [await client.consolidate()], ctx.signal);
		memories = await captureSettledNative(client, ctx.signal);

		// A changed resend refused for good excludes what its edit took away
		// from the chats it carried before the delivery fails (the catch).
		if (predecessor && !unchanged) {
			const edited = source;
			excludeRefusedEdit = () =>
				excludeRefusedSourceEdit(
					ctx,
					client,
					{ capture: captureSettledNative, settle },
					edited,
				);
		}
		step = "edit";
		const curated =
			predecessor && !unchanged
				? await prepareSourceCuration(ctx, client, source, predecessor, {
						capture: captureSettledNative,
						settle,
					})
				: null;
		if (curated) memories = curated.memories;
		step = "repair";
		const repair = await runDependencyRepair(
			ctx,
			client,
			{ capture: captureSettledNative, settle },
			{
				rootSourceIds: curated?.sourceIds ?? [
					...new Set([...unchangedRoots, ...replayed.sourceIds]),
				],
				verifiedRoots:
					curated?.verifiedRoots ??
					new Map([
						...replayed.sourceIds.map((id) => [id, id] as const),
						...unchangedRoots.map((id) => [id, source.id] as const),
					]),
				memories,
				replay: (replacement, original, learnedWith) =>
					replaySourceCuration(ctx, client, replacement, undefined, {
						replacesSourceId: original.id,
						learnedWith,
					}),
			},
		);
		if (curated) await checkSourceDependencyCuration(ctx, source, repair);
		else await replayed.verifyDependencies(repair);
		memories = repair.memories;
		const acknowledged = memories
			.filter(
				(m) => m.fact_type !== "observation" && m.document_id === source.id,
			)
			.map(({ id, text }) => ({ id, text }));
		// Nothing to learn: the chat left no fact, and nothing else came of it.
		const nothingLearned =
			!acknowledged.length &&
			!predecessor &&
			!replayed.checks.length &&
			account?.authority === "hindsight";
		step = "check";
		const prepared = prepareNativeSnapshot(memories);
		const sourceIds = [
			...new Set([
				...(curated?.sourceIds ?? [source.id]),
				...repair.sourceIds,
				...replayed.sourceIds,
			]),
		];
		const editVerdicts = nothingLearned
			? undefined
			: await askAboutEdits(ctx, sourceIds, memories, prepared);
		step = "publish";
		await ctx.succeed({
			apply: (tx) => {
				const { transitions } = assertDelivery(tx, row);
				const defaultHistory =
					migrationContext.migrationDefaultHistory === true;
				if (account?.authority === "preparing") {
					if (
						defaultHistory ||
						migrationContext.migration === true ||
						typeof migrationContext.migrationAuthoredId === "string"
					)
						assertDefaultHistoryWithdrawalBoundary(
							tx,
							row.userId,
							row.bankId,
							bank.scopeKey,
							memories,
							defaultHistory,
							{ sourceId: source.id },
						);
					if (defaultHistory)
						assertHistoryPreservesAuthoredObservations(
							tx,
							row.userId,
							row.bankId,
							memories,
							{ sourceId: source.id, scopeKey: bank.scopeKey },
						);
				}
				editVerdicts?.assertCurrent(tx);
				repair.assertContextCurrent?.(tx);
				replayed.apply(tx, memories);
				curated?.apply(tx);
				repair.apply(tx);
				for (const previous of transitions) finishEditResend(tx, previous);
				tx.update(memorySourceRevisions)
					.set({
						state: "staged",
						...(unchanged ? { explicitEditAt: unchanged.explicitEditAt } : {}),
						acknowledgedFactsJson: JSON.stringify(acknowledged),
					})
					.where(eq(memorySourceRevisions.id, source.id))
					.run();
				// It changes nothing the person sees, so it publishes nothing: what
				// the rest of the bank holds in Hindsight (a withdrawn chat not
				// cleaned up yet, another chat's unpublished facts) is not its to
				// answer for and never fails it. A bank that never published holds
				// no accepted fact, so its first generation is empty.
				if (nothingLearned) {
					const settled = {
						userId: row.userId,
						bankId: row.bankId,
						epoch: row.epoch,
						expectedRevision: bank.revision,
						sourceIds: [source.id],
					};
					if (bank.generation) keepPublishedGeneration(tx, settled);
					else publishNativeSnapshot(tx, { ...settled, memories: [] });
					return;
				}
				publishNativeSnapshot(tx, {
					userId: row.userId,
					bankId: row.bankId,
					epoch: row.epoch,
					expectedRevision: bank.revision,
					memories,
					prepared,
					editVerdicts,
					onUnpublishedChat: "end",
					checkedActionIds: [...replayed.checks, ...repair.replays].map(
						(r) => r.actionId,
					),
					sourceIds,
				});
			},
		});
	} catch (error) {
		if (ctx.signal.aborted) return;
		let native = storedFailure(error, ctx.row, step);
		if (
			excludeRefusedEdit &&
			refusedForGood(error, ctx.row, ctx.attempt.number)
		) {
			try {
				await excludeRefusedEdit();
			} catch (exclusion) {
				// Not finished in Hindsight: the delivery stays retryable so the next
				// attempt finishes invalidating what the edit took away (its
				// exclusion is recorded before any native call).
				if (exclusion instanceof NativeMemoryError && exclusion.retryable)
					native = exclusion;
			}
		}
		await ctx.fail({
			code: native.code,
			message: "Memory preparation could not complete.",
			retryable: native.retryable,
			retryAfterMs: native.details.retryAfterMs,
			diagnostics:
				native.details.waitStartedAt === undefined
					? undefined
					: { waitStartedAt: native.details.waitStartedAt },
		});
	} finally {
		// The job engine remains the lifecycle owner; manifests only summarize settled delivery.
		if (ctx.row.kind !== "quarantine_extract")
			settleMemoryMigration(ctx.row.userId);
	}
}
