import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getMemoryNativeWaits } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import {
	memoryAccounts,
	memoryBanks,
	memoryDeliveryJobs,
	memorySourceRevisions,
} from "$lib/server/db/schema";
import { drainUser, recover, reopen, retry } from "../jobs";
import type { Tx } from "../jobs/types";
import { memoryLanePaused, refusedBehindEdit } from "./bank-repair-rules";
import { neverSentAgain } from "./bank-repair-worker";
import { memoryDeliveryEnabled, memoryDeliveryJob } from "./delivery-job";
import { freshDeliveryAttempts } from "./delivery-policy";
import {
	configuredNativeBinding,
	type HindsightClient,
	NativeMemoryError,
	nativeMemoryClient,
} from "./hindsight-client";
import { parseJsonRecord } from "./internal-json";
import {
	MEMORY_MIGRATION_EXCLUDED,
	memoryMigrationGuard,
} from "./migration-guard";
import { RETAIN_ENDED } from "./revisions";

/**
 * The canonical operator tools for what the Hindsight rollout ran by hand
 * (`scripts/memory-*.ts` are their command lines). Each is a dry run unless
 * told to execute, asks the permanent tester rule's guard before it acts on an
 * account, and reports every step it took, so a failure names its step.
 * Reports hold counts, ids and status words only, never memory text.
 */
export type OperatorTool =
	| "resend"
	| "reattach"
	| "recover-consolidation"
	| "drain";

/** A job the drain did not finish, and why: its status and its error code. */
export interface SkippedJob {
	id: string;
	kind: string;
	status: string;
	code: string | null;
}

export interface OperatorStep {
	step: string;
	ok: boolean;
	/** Why a step refused or failed. */
	code?: string;
	/** A content-free word the step read (an operation's status). */
	detail?: string;
	counts?: Record<string, number>;
	ids?: string[];
	skipped?: SkippedJob[];
}

export interface OperatorReport {
	tool: OperatorTool;
	userId: string;
	execute: boolean;
	/** done: it acted; dry_run: it only looked; refused: a check said no; failed: a step broke. */
	outcome: "done" | "dry_run" | "refused" | "failed";
	steps: OperatorStep[];
}

/** A check that says no: the tool stops, and the report names the step. */
class Refusal extends Error {
	constructor(
		public code: string,
		public extra: Omit<OperatorStep, "step" | "ok" | "code"> = {},
	) {
		super(code);
	}
}

function codeOf(error: unknown): string {
	if (error instanceof Refusal || error instanceof NativeMemoryError)
		return error.code;
	if (error instanceof Error && /^[a-z][a-z0-9_]*$/.test(error.message))
		return error.message;
	return "unexpected_error";
}

type Step = <T>(
	name: string,
	run: () => Promise<T> | T,
	describe?: (value: T) => Omit<OperatorStep, "step" | "ok">,
) => Promise<T>;

async function runTool(
	tool: OperatorTool,
	userId: string,
	execute: boolean,
	body: (step: Step) => Promise<"done" | "dry_run">,
): Promise<OperatorReport> {
	const report: OperatorReport = {
		tool,
		userId,
		execute,
		outcome: "failed",
		steps: [],
	};
	const step: Step = async (name, run, describe) => {
		try {
			const value = await run();
			report.steps.push({ step: name, ok: true, ...describe?.(value) });
			return value;
		} catch (error) {
			report.steps.push({
				step: name,
				ok: false,
				code: codeOf(error),
				...(error instanceof Refusal ? error.extra : {}),
			});
			throw error;
		}
	};
	try {
		report.outcome = await body(step);
	} catch (error) {
		report.outcome = error instanceof Refusal ? "refused" : "failed";
	}
	return report;
}

/** The permanent tester rule, always every tool's first step. */
function guard(step: Step, userId: string) {
	return step("guard", () => {
		const verdict = memoryMigrationGuard(userId);
		if (!verdict.allowed)
			throw new Refusal(
				verdict.reason === "excluded"
					? MEMORY_MIGRATION_EXCLUDED
					: "unknown_account",
			);
	});
}

type Bank = typeof memoryBanks.$inferSelect;
type Account = typeof memoryAccounts.$inferSelect;
type SourceRevision = typeof memorySourceRevisions.$inferSelect;

function clientFor(bank: Bank, account: Account): HindsightClient {
	return nativeMemoryClient(
		bank.id,
		account.tenantId,
		undefined,
		bank.nativeBaseUrl && bank.nativeCredentialHash
			? {
					baseUrl: bank.nativeBaseUrl,
					credentialHash: bank.nativeCredentialHash,
				}
			: configuredNativeBinding(account.tenantId),
	);
}

/** This user's live bank and Memory account, or a refusal. */
function liveBank(userId: string, bankId: string) {
	const bank = db
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, bankId))
		.get();
	if (!bank || bank.userId !== userId) throw new Refusal("bank_not_found");
	if (bank.status !== "ready") throw new Refusal(`bank_${bank.status}`);
	const account = db
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, userId))
		.get();
	if (!account || account.epoch !== bank.epoch)
		throw new Refusal("bank_not_current");
	return { bank, account };
}

/** A failed delivery of one of this user's chats, its source and bank, or a refusal. */
function failedSourceDelivery(userId: string, jobId: string) {
	const job = db
		.select()
		.from(memoryDeliveryJobs)
		.where(eq(memoryDeliveryJobs.id, jobId))
		.get();
	// Another user's job is not this tool's to see.
	if (!job || job.userId !== userId) throw new Refusal("job_not_found");
	if (job.kind !== "source") throw new Refusal("job_not_a_chat_delivery");
	if (job.status !== "failed") throw new Refusal(`job_${job.status}`);
	const source = job.sourceId
		? db
				.select()
				.from(memorySourceRevisions)
				.where(eq(memorySourceRevisions.id, job.sourceId))
				.get()
		: undefined;
	if (!source || source.userId !== userId || source.bankId !== job.bankId)
		throw new Refusal("source_missing");
	if (source.state !== "pending" && source.state !== "staged")
		throw new Refusal(`source_${source.state}`);
	if (!source.nativeOperationId || !source.nativeSubmitted)
		throw new Refusal("source_never_sent");
	const live = liveBank(userId, job.bankId);
	if (db.transaction((tx) => behindEdit(tx, live.bank, job.id, source)))
		throw new Refusal(EDIT_FIRST);
	return { job, source, ...live };
}

const EDIT_FIRST = "edit_first";

/**
 * Whether this chat has to wait for a half-done Edit of its bank, as every
 * other Retry of it does (`refusedBehindEdit`). Asked at the first look, before
 * anything is deleted, and in the write that reopens the job.
 */
function behindEdit(
	tx: Tx,
	bank: Pick<Bank, "id" | "epoch">,
	jobId: string,
	source: Pick<SourceRevision, "id" | "userId">,
) {
	const job = tx
		.select({ errorCode: memoryDeliveryJobs.errorCode })
		.from(memoryDeliveryJobs)
		.where(eq(memoryDeliveryJobs.id, jobId))
		.get();
	return !!job && refusedBehindEdit(tx, bank, [{ job, source }]).size > 0;
}

/** Still the revision the checks read: same operation, still sent, still awaiting its end. */
function unchanged(current: SourceRevision | undefined, seen: SourceRevision) {
	return (
		!!current &&
		current.nativeOperationId === seen.nativeOperationId &&
		current.nativeSubmitted === seen.nativeSubmitted &&
		current.nativeAcknowledged === seen.nativeAcknowledged &&
		(current.state === "pending" || current.state === "staged")
	);
}

async function operationStatus(client: HindsightClient, id: string) {
	try {
		return (await client.operation(id)).status;
	} catch (error) {
		if (error instanceof NativeMemoryError && error.code === "native_not_found")
			return "not_found";
		throw error;
	}
}

function quietBank(step: Step, client: HindsightClient) {
	return step(
		"bank_quiet",
		async () => {
			const pending = (await client.pendingOperations()).length;
			if (pending) throw new Refusal("bank_busy", { counts: { pending } });
			return pending;
		},
		(pending) => ({ counts: { pending } }),
	);
}

/** How many raw facts Hindsight holds under the source's document. */
async function documentFacts(client: HindsightClient, sourceId: string) {
	return (await client.list()).filter(
		(fact) => fact.fact_type !== "observation" && fact.document_id === sourceId,
	).length;
}

/**
 * Resends one chat's delivery under a new operation: for a failed delivery
 * whose retain never landed (Hindsight reports it failed, cancelled or unknown,
 * holds no fact under its document, and the bank is quiet). The revision gets
 * a fresh operation ID, written as not yet sent so nothing polls it before the
 * job sends it, its retain bookkeeping is cleared and the old ID is kept as
 * `nativeRetainResentFrom`; the job is reopened with its whole attempt limit.
 *
 * With `deleteLanded` it also takes a chat whose retain did land (its
 * operation completed, its document holds facts, the revision may be
 * acknowledged): the repair of a bank those facts hold up. It deletes the
 * document in Hindsight, waits until the bank is quiet again (Hindsight then
 * consolidates what is left afresh), checks that no fact remains under the
 * document, and writes the revision as never sent and never acknowledged
 * before it reopens the job. The checks that come first are the same, so a
 * busy bank or a retain still running refuses before anything is deleted.
 */
export function resendDelivery(input: {
	userId: string;
	jobId: string;
	execute: boolean;
	deleteLanded?: boolean;
	clock?: OperatorClock;
}): Promise<OperatorReport> {
	const clock = input.clock ?? realClock;
	const deleteLanded = input.deleteLanded === true;
	return runTool("resend", input.userId, input.execute, async (step) => {
		await guard(step, input.userId);
		const found = await step(
			"job",
			() => {
				const delivery = failedSourceDelivery(input.userId, input.jobId);
				if (delivery.source.nativeAcknowledged && !deleteLanded)
					throw new Refusal("retain_already_acknowledged");
				return delivery;
			},
			({ job, source }) => ({
				ids: [job.id, source.id],
				counts: {
					attempts: job.attemptCount,
					...(deleteLanded
						? { acknowledged: source.nativeAcknowledged ? 1 : 0 }
						: {}),
				},
			}),
		);
		const { job, source } = found;
		const client = clientFor(found.bank, found.account);
		const endedOperation = deleteLanded
			? ["completed", "failed", "cancelled", "not_found"]
			: ["failed", "cancelled", "not_found"];
		await step(
			"operation",
			async () => {
				const status = await operationStatus(
					client,
					source.nativeOperationId as string,
				);
				if (!endedOperation.includes(status))
					throw new Refusal(`operation_${status}`, { detail: status });
				return status;
			},
			(status) => ({ detail: status }),
		);
		await quietBank(step, client);
		const facts = await step(
			"document",
			async () => {
				const facts = await documentFacts(client, source.id);
				if (facts && !deleteLanded)
					throw new Refusal("facts_under_document", { counts: { facts } });
				return facts;
			},
			(facts) => ({ counts: { facts } }),
		);
		if (!input.execute) return "dry_run";
		if (deleteLanded && facts > 0) {
			await step(
				"delete_document",
				async () => {
					let refused = false;
					try {
						await client.deleteDocument(source.id, () => {
							refused = db.transaction((tx) =>
								behindEdit(tx, found.bank, job.id, source),
							);
							if (refused) throw new Refusal(EDIT_FIRST);
						});
					} catch (error) {
						// The client has its own word for what stopped a request.
						throw refused ? new Refusal(EDIT_FIRST) : error;
					}
				},
				() => ({ ids: [source.id] }),
			);
			// Hindsight drops every observation that cited the document's facts and
			// consolidates the rest again: the resend must not meet that half done.
			await step(
				"bank_settled",
				async () => {
					const pending = await waitForQuietBank(
						client,
						getMemoryNativeWaits().consolidationMs,
						clock,
					);
					if (pending) throw new Refusal("bank_busy", { counts: { pending } });
					return pending;
				},
				(pending) => ({ counts: { pending } }),
			);
			await step(
				"document_after",
				async () => {
					const left = await documentFacts(client, source.id);
					if (left)
						throw new Refusal("facts_remain", { counts: { facts: left } });
					return left;
				},
				(left) => ({ counts: { facts: left } }),
			);
		}
		const freshId = randomUUID();
		await step(
			"resend",
			async () => {
				let refusal = "reopen_refused";
				const reopened = await reopen(memoryDeliveryJob, job.id, {
					userId: input.userId,
					from: ["failed"],
					allow: (tx) => {
						const current = tx
							.select()
							.from(memorySourceRevisions)
							.where(eq(memorySourceRevisions.id, source.id))
							.get();
						if (!unchanged(current, source) || !current) return false;
						if (behindEdit(tx, found.bank, job.id, source)) {
							refusal = EDIT_FIRST;
							return false;
						}
						// A chat that had landed starts over: its delivery acknowledged
						// facts that are gone now.
						tx.update(memorySourceRevisions)
							.set(neverSentAgain(current, freshId, source.nativeOperationId))
							.where(eq(memorySourceRevisions.id, source.id))
							.run();
						return true;
					},
					retryState: (state) => freshDeliveryAttempts(state, job.attemptCount),
				});
				if (!reopened) throw new Refusal(refusal);
			},
			() => ({ ids: [job.id, freshId] }),
		);
		return "done";
	});
}

/**
 * Reattaches a delivered document to its job: for a failed delivery whose
 * retain did land (Hindsight holds facts under its document and the bank is
 * quiet). The revision is marked sent and acknowledged and its recorded end
 * cleared, and the job is reopened with its whole attempt limit, so it goes
 * on to consolidation and publication without sending the retain again.
 */
export function reattachDelivery(input: {
	userId: string;
	jobId: string;
	execute: boolean;
}): Promise<OperatorReport> {
	return runTool("reattach", input.userId, input.execute, async (step) => {
		await guard(step, input.userId);
		const found = await step(
			"job",
			() => failedSourceDelivery(input.userId, input.jobId),
			({ job, source }) => ({
				ids: [job.id, source.id],
				counts: {
					attempts: job.attemptCount,
					acknowledged: source.nativeAcknowledged ? 1 : 0,
				},
			}),
		);
		const { job, source } = found;
		const client = clientFor(found.bank, found.account);
		await quietBank(step, client);
		await step(
			"document",
			async () => {
				const facts = await documentFacts(client, source.id);
				if (!facts)
					throw new Refusal("document_not_delivered", { counts: { facts } });
				return facts;
			},
			(facts) => ({ counts: { facts } }),
		);
		if (!input.execute) return "dry_run";
		await step(
			"reattach",
			async () => {
				let refusal = "reopen_refused";
				const reopened = await reopen(memoryDeliveryJob, job.id, {
					userId: input.userId,
					from: ["failed"],
					allow: (tx) => {
						const current = tx
							.select()
							.from(memorySourceRevisions)
							.where(eq(memorySourceRevisions.id, source.id))
							.get();
						if (!unchanged(current, source) || !current) return false;
						if (behindEdit(tx, found.bank, job.id, source)) {
							refusal = EDIT_FIRST;
							return false;
						}
						const { [RETAIN_ENDED]: ended, ...envelope } = parseJsonRecord(
							current.context,
						);
						tx.update(memorySourceRevisions)
							.set({
								nativeSubmitted: true,
								nativeAcknowledged: true,
								// The document is delivered: a recorded end no longer applies.
								...(ended === undefined
									? {}
									: { context: JSON.stringify(envelope) }),
							})
							.where(eq(memorySourceRevisions.id, source.id))
							.run();
						return true;
					},
					retryState: (state) => freshDeliveryAttempts(state, job.attemptCount),
				});
				if (!reopened) throw new Refusal(refusal);
			},
			() => ({ ids: [job.id] }),
		);
		return "done";
	});
}

/** Polls a native operation until it ends, for at most `waitMs`. */
async function waitForOperation(
	client: HindsightClient,
	id: string,
	waitMs: number,
	clock: OperatorClock,
): Promise<string> {
	const deadline = clock.now() + waitMs;
	for (;;) {
		const status = await operationStatus(client, id);
		if (["completed", "failed", "cancelled", "not_found"].includes(status))
			return status;
		if (clock.now() >= deadline) return status;
		await clock.sleep(2_000);
	}
}

/**
 * Polls until Hindsight holds no pending or processing operation of the bank,
 * for at most `waitMs`. Returns how many were left at the last look.
 */
async function waitForQuietBank(
	client: HindsightClient,
	waitMs: number,
	clock: OperatorClock,
): Promise<number> {
	const deadline = clock.now() + waitMs;
	for (;;) {
		const pending = (await client.pendingOperations()).length;
		if (!pending || clock.now() >= deadline) return pending;
		await clock.sleep(2_000);
	}
}

/** Time for the tools that wait; tests hand in their own. */
export interface OperatorClock {
	now(): number;
	sleep(ms: number): Promise<void>;
}
const realClock: OperatorClock = {
	now: () => Date.now(),
	sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Resets the facts of one bank that Hindsight marked failed in consolidation
 * (`POST …/consolidation/recover`), runs one consolidation and waits for it,
 * then counts the failed facts again. Only when the bank is quiet.
 */
export function recoverConsolidation(input: {
	userId: string;
	bankId: string;
	execute: boolean;
	clock?: OperatorClock;
}): Promise<OperatorReport> {
	const clock = input.clock ?? realClock;
	return runTool(
		"recover-consolidation",
		input.userId,
		input.execute,
		async (step) => {
			await guard(step, input.userId);
			const { bank, account } = await step(
				"bank",
				() => liveBank(input.userId, input.bankId),
				({ bank }) => ({ ids: [bank.id] }),
			);
			const client = clientFor(bank, account);
			const countFailed = async () => {
				const raw = (await client.list()).filter(
					(fact) => fact.fact_type !== "observation",
				);
				return {
					failed: raw.filter((fact) => fact.consolidation_failed_at).length,
					unconsolidated: raw.filter((fact) => !fact.consolidated_at).length,
				};
			};
			const before = await step("failed_facts", countFailed, (counts) => ({
				counts,
			}));
			if (!before.failed) return input.execute ? "done" : "dry_run";
			await quietBank(step, client);
			if (!input.execute) return "dry_run";
			await step(
				"recover",
				() => client.recoverConsolidation(),
				(answer) => ({
					counts: Object.fromEntries(
						Object.entries(answer).filter(
							(entry): entry is [string, number] =>
								typeof entry[1] === "number",
						),
					),
				}),
			);
			const operation = await step(
				"consolidate",
				() => client.consolidate(),
				(id) => ({ ids: [id] }),
			);
			await step(
				"consolidation_settled",
				async () => {
					const status = await waitForOperation(
						client,
						operation,
						getMemoryNativeWaits().consolidationMs,
						clock,
					);
					if (status !== "completed")
						throw new Refusal(`consolidation_${status}`, { detail: status });
					return status;
				},
				(status) => ({ detail: status }),
			);
			await step(
				"failed_facts_after",
				async () => {
					const after = await countFailed();
					if (after.failed)
						throw new Refusal("facts_still_failed", { counts: after });
					return after;
				},
				(counts) => ({ counts }),
			);
			return "done";
		},
	);
}

function userJobs(userId: string) {
	return db
		.select()
		.from(memoryDeliveryJobs)
		.where(eq(memoryDeliveryJobs.userId, userId))
		.all();
}

type DeliveryJob = typeof memoryDeliveryJobs.$inferSelect;

/**
 * Work an attempt began and the failure policy put back (a wait on Hindsight, a
 * counted retry, a lost worker): `drainUser`'s `resumeOnly` claims exactly
 * these. A job a person or an operator reopened has no error and is not one.
 */
function putBack(job: DeliveryJob) {
	return (
		job.status === "queued" && job.startedAt !== null && job.errorCode !== null
	);
}

/** What a drain past its time limit still waits for: a job put back, or one that runs. */
function inFlight(job: DeliveryJob) {
	return job.status === "running" || putBack(job);
}

/** How long the drain waits before it looks again at a job it could not run now. */
const DRAIN_RECHECK_MS = 5_000;

/**
 * Before each of its claims the drain gives way to every other account's due
 * Memory job that became due less than this long ago (`drainUser`'s
 * `giveWayForMs`): one Memory job runs box-wide, and a drain that claimed
 * again the moment a job ended held everyone else's new memories behind the
 * whole account (a 2,000-message import: two days). Their workers look every
 * 30 seconds; a due job none of them takes up within this long holds it no
 * longer. A job of its own that was put back is resumed first, without giving
 * way.
 */
const DRAIN_GIVE_WAY_MS = 5 * 60_000;

function countByStatus(jobs: Array<{ status: string }>) {
	const counts: Record<string, number> = {};
	for (const job of jobs) counts[job.status] = (counts[job.status] ?? 0) + 1;
	return counts;
}

/**
 * Drains one account's Memory jobs to the end, from an operator's process.
 * It first takes back this account's own jobs whose worker died (a drain
 * stopped mid-attempt leaves one `running` and holding the box's one Memory
 * slot), retries each failed job whose failure is retryable once (the person's
 * own Retry, under the job's own attempt limit), then runs the account's
 * claimable jobs (`drainUser`), waiting for each job put back behind a delay (a
 * hold, a wait on Hindsight) instead of stopping, for at most `maxMinutes`.
 * Before each claim of new work it gives way to other accounts' due jobs
 * (`DRAIN_GIVE_WAY_MS`).
 *
 * `maxMinutes` ends the starting of work, not the finishing of it: past it the
 * drain starts no job that was never attempted, but keeps resuming the jobs it
 * put back and waits for one that runs (`resumeOnly`), because a job left
 * put back mid-flight would hold its bank until the next drain. That tail is
 * bounded by both of Hindsight's waits together (`getMemoryNativeWaits`), the
 * longest a job the failure policy keeps waiting can last, so a job that never
 * becomes claimable cannot keep the drain for ever.
 *
 * An account whose lane is paused is refused before anything is looked at, and
 * a drain stops when its lane is paused while it runs: nothing it could claim
 * is left, and it would wait until its deadline.
 *
 * It never stops at a failed or held job, and ends with every job it did not
 * finish: its id, kind, status and error code.
 */
export function drainMemory(input: {
	userId: string;
	execute: boolean;
	maxMinutes?: number;
	clock?: OperatorClock;
}): Promise<OperatorReport> {
	const clock = input.clock ?? realClock;
	const maxMs = Math.max(1, input.maxMinutes ?? 60) * 60_000;
	return runTool("drain", input.userId, input.execute, async (step) => {
		await guard(step, input.userId);
		if (memoryLanePaused(input.userId))
			await step("lane", () => {
				throw new Refusal("lane_paused");
			});
		await step(
			"jobs",
			() => userJobs(input.userId),
			(jobs) => ({ counts: countByStatus(jobs) }),
		);
		if (!input.execute) return "dry_run";
		await step("worker_enabled", () => {
			if (!memoryDeliveryEnabled()) throw new Refusal("memory_worker_disabled");
		});
		// Only rows whose lease is stale: a job another process is running and
		// beating on is left alone.
		await step(
			"recover_stale",
			async () =>
				(
					await recover(memoryDeliveryJob, {
						where: (jobs) => eq(jobs.userId, input.userId),
					})
				).recovered,
			(recovered) => ({ counts: { recovered } }),
		);
		await step(
			"retry_failed",
			async () => {
				const retried: string[] = [];
				// Read after the recovery: it may have settled a job as failed.
				for (const job of userJobs(input.userId))
					if (
						job.status === "failed" &&
						job.retryable &&
						(await retry(memoryDeliveryJob, job.id, { userId: input.userId }))
					)
						retried.push(job.id);
				return retried;
			},
			(retried) => ({ ids: retried, counts: { retried: retried.length } }),
		);
		const deadline = clock.now() + maxMs;
		const drained = await step(
			"drain",
			async () => {
				const waits = getMemoryNativeWaits();
				const tailMs = waits.retainMs + waits.consolidationMs;
				const tail = { since: null as number | null, carried: [] as string[] };
				/** Whether the time limit has passed; the first look past it names what is in flight. */
				const pastLimit = () => {
					if (tail.since === null && clock.now() >= deadline) {
						tail.since = clock.now();
						tail.carried = userJobs(input.userId)
							.filter(inFlight)
							.map((job) => job.id);
					}
					return tail.since !== null;
				};
				let rounds = 0;
				let left = 0;
				for (;;) {
					if (memoryLanePaused(input.userId)) throw new Refusal("lane_paused");
					rounds += 1;
					await drainUser(
						memoryDeliveryJob,
						input.userId,
						pastLimit()
							? { resumeOnly: true, clock }
							: { giveWayForMs: DRAIN_GIVE_WAY_MS, clock },
					);
					const late = pastLimit();
					const open = userJobs(input.userId).filter(
						late
							? inFlight
							: (job) => job.status === "queued" || job.status === "running",
					);
					const until = late ? (tail.since as number) + tailMs : deadline;
					left = open.length;
					if (!open.length || (late && clock.now() >= until)) break;
					// Wait for the first job put back behind a delay. One another
					// process is running, or one already due that this drain could
					// not claim (another process holds its bank, its account's turn
					// or the one slot), is looked at again after a pause.
					const now = clock.now();
					const next = Math.min(
						...open.map((job) =>
							job.status === "queued" &&
							job.runAfter &&
							job.runAfter.getTime() > now
								? job.runAfter.getTime()
								: now + DRAIN_RECHECK_MS,
						),
					);
					await clock.sleep(
						Math.max(500, Math.min(next, until) - clock.now() + 1_000),
					);
				}
				const finished = new Set(
					userJobs(input.userId)
						.filter(
							(job) => job.status !== "queued" && job.status !== "running",
						)
						.map((job) => job.id),
				);
				return {
					rounds,
					finishedAfterDeadline: tail.carried.filter((id) => finished.has(id))
						.length,
					leftInFlight: left,
				};
			},
			({ rounds, finishedAfterDeadline, leftInFlight }) => ({
				counts: { rounds, finishedAfterDeadline, leftInFlight },
			}),
		);
		await step(
			"summary",
			() => {
				const after = userJobs(input.userId);
				return {
					counts: countByStatus(after),
					skipped: after
						.filter((job) => job.status !== "succeeded")
						.map((job) => ({
							id: job.id,
							kind: job.kind,
							status: job.status,
							code: job.errorCode,
						})),
				};
			},
			(summary) => ({
				...summary,
				counts: { ...summary.counts, rounds: drained.rounds },
			}),
		);
		return "done";
	});
}
