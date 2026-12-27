// What an administrator's Retry takes up, and what is wrong with an account's
// banks: read once, for the counts Administration shows (`admin-health.ts`) and
// for the action itself (`admin-health-actions.ts`), so the two cannot differ.
// Reads only; `bank-repair.ts` acts, and asks the same verdicts again inside
// its write.

import { and, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import {
	memoryAccounts,
	memoryActions,
	memoryBanks,
	memoryDeliveryJobs,
	users,
} from "$lib/server/db/schema";
import type { Tx } from "../jobs/types";
import {
	type BankBlocker,
	type BankChatReading,
	bankRepairVerdict,
	chatReopenVerdict,
	type FailedChat,
	learningBank,
	owningJob,
	planBankRepair,
	readBankChats,
	refusedBehindEdit,
	repairedSourceId,
	saidAt,
	sentAgainByRepair,
} from "./bank-repair-rules";
import {
	readDependencyRepairPlan,
	unfinishedDependencyDraft,
	withdrawnDependencySourceId,
} from "./dependency-plan";
import { parseJsonRecord } from "./internal-json";
import { assertMemoryDependencySourceCurrent } from "./revisions";

type Job = typeof memoryDeliveryJobs.$inferSelect;
type Account = typeof memoryAccounts.$inferSelect;

/** Whether the job behind something unfinished may be reopened, and if not, why. */
export type OwnerVerdict =
	| {
			applies: true;
			jobId: string;
			/** Whose job it is to the engine: an erased bank's belongs to the tenant. */
			ownerId: string;
			/** The account's settings as they are now, for the job to carry. */
			controlRevision: number;
			/** Replacements already written for it, which have to carry them too. */
			replacementIds: string[];
	  }
	| { applies: false; why: string };

/** The jobs a Retry may name: the person's, and the cleanups of their erased banks. */
const ownedBy = (account: Account) =>
	or(
		eq(memoryDeliveryJobs.userId, account.userId),
		and(
			eq(memoryDeliveryJobs.userId, account.tenantId),
			eq(memoryDeliveryJobs.kind, "cleanup"),
		),
	);

function accountOf(tx: Tx, userId: string) {
	return tx
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, userId))
		.get();
}

/**
 * Whether an admin's Retry may reopen a job that is no chat's
 * (`reopenOwningJob`), whatever it ended with, "not retryable" included. Two
 * kinds of job, and no others:
 *
 * - a deletion: an erased bank's cleanup, a withdrawn chat's, and a Remove that
 *   still has something to take out. Also while the person's Memory is off,
 *   since nothing is learned by it;
 * - the owner of what holds a bank, exactly as `readBankBlockers` names it: a
 *   note's Add or Edit, a replacement's job, and an Edit that ended half done.
 *   An Edit that ended before it changed anything holds nothing and is its
 *   person's: once another has ended, the page it was made on is out of date.
 *
 * It reads only.
 */
export function ownerReopenVerdict(
	tx: Tx,
	input: { userId: string; jobId: string },
	blockers?: readonly BankBlocker[],
): OwnerVerdict {
	const refuse = (why: string) => ({ applies: false as const, why });
	const account = accountOf(tx, input.userId);
	const job =
		account &&
		tx
			.select()
			.from(memoryDeliveryJobs)
			.where(and(eq(memoryDeliveryJobs.id, input.jobId), ownedBy(account)))
			.get();
	if (!account || !job) return refuse("job_not_found");
	if (job.status !== "failed" && job.status !== "cancelled")
		return refuse(`job_${job.status}`);
	const go = (replacementIds: string[] = []): OwnerVerdict => ({
		applies: true,
		jobId: job.id,
		ownerId: job.userId,
		controlRevision:
			job.kind === "cleanup" ? job.controlRevision : account.controlRevision,
		replacementIds,
	});
	if (job.kind === "cleanup")
		return job.status === "failed" ? go() : refuse("job_cancelled");
	if (job.kind !== "source_cleanup" && job.kind !== "action")
		return refuse("not_an_owner");
	if (account.lifecycleState !== "active" || account.authority !== "hindsight")
		return refuse("memory_not_learning");
	const bank = tx
		.select()
		.from(memoryBanks)
		.where(eq(memoryBanks.id, job.bankId))
		.get();
	if (
		job.epoch !== account.epoch ||
		bank?.userId !== account.userId ||
		bank.epoch !== account.epoch ||
		bank.status !== "ready"
	)
		return refuse("no_longer_wanted");
	const action = job.actionId
		? tx
				.select()
				.from(memoryActions)
				.where(eq(memoryActions.id, job.actionId))
				.get()
		: undefined;
	const deletion =
		job.kind === "source_cleanup" ||
		(action?.kind === "remove" && action.cleanupPending);
	if (job.kind === "source_cleanup" && job.status !== "failed")
		return refuse("job_cancelled");
	if (!deletion) {
		// Anything but a deletion goes on only while the person has Memory on.
		if (!learningBank(tx, input.userId, bank.id))
			return refuse("memory_not_learning");
		const named =
			blockers ?? planBankRepair(tx, input.userId, bank.id).blockers;
		if (!named.some(({ jobId }) => jobId === job.id))
			return refuse("holds_nothing");
		// Switching Memory off cancels an Edit. What it asked for is not written
		// any more, not even once Memory is on again; only its undoing goes on.
		if (
			(job.status === "cancelled" ||
				job.controlRevision !== account.controlRevision) &&
			parseJsonRecord(action?.intentJson ?? null).rollbackPending !== true
		)
			return refuse("no_longer_wanted");
	}
	const replacements = staleReplacements(tx, account, job, action?.intentJson);
	return replacements ? go(replacements) : refuse("changed_since");
}

/**
 * The replacements an earlier try saved, when the account's settings moved on
 * since: `resumeDependencyRepairs`'s rule, which renews them when the person
 * switches Memory on. Null when one of the chats behind them changed.
 */
function staleReplacements(
	tx: Tx,
	account: Account,
	job: Job,
	intentJson: string | null | undefined,
): string[] | null {
	if (job.controlRevision === account.controlRevision) return [];
	const learning = learningBank(tx, account.userId, job.bankId);
	// With Memory off nothing is written again, only taken out.
	if (!learning) return [];
	try {
		const steps =
			readDependencyRepairPlan(job.checkpoint ?? intentJson ?? "{}", job)
				?.steps ?? [];
		const originals = new Set(steps.map(({ originalId }) => originalId));
		const kept = steps.filter(
			({ originalId }) =>
				!withdrawnDependencySourceId(tx, job, originalId) &&
				!unfinishedDependencyDraft(tx, job, originals, originalId),
		);
		for (const { originalId } of kept)
			assertMemoryDependencySourceCurrent(tx, originalId, learning.bank);
		return kept.map(({ replacementId }) => replacementId);
	} catch {
		return null;
	}
}

export interface RetryTarget {
	jobId: string;
	/** `reopenChatDelivery` takes a chat, `reopenOwningJob` anything else. */
	is: "chat" | "owner";
}

/** What is wrong with one account's Memory, and what may be done about it. */
export interface AccountRepairOutlook {
	/** What Retry takes up now, in this order. */
	retry: RetryTarget[];
	/** Failed chats Retry cannot take up yet, and self-repair sends again in their turn. */
	following: string[];
	/** Failed chats Retry cannot take up yet, and that need another Retry afterwards. */
	remaining: string[];
	/** The chat Repair takes out of Hindsight, one for each bank it can work in. */
	repair: Array<{ bankId: string; jobId: string }>;
	/** What holds a bank and does not end by itself (`readBankBlockers`). */
	blockers: BankBlocker[];
	/** Failed jobs that are taken up again without anybody's help. */
	goesOn: string[];
}

/**
 * Reads one account's banks. Only a bank something failed in is looked at, with
 * a handful of queries, whatever the number of its jobs.
 *
 * Retry goes in this order: deletions; then the owners of what holds a bank;
 * then chats, the oldest first. A chat already sent waits while another writer
 * of its bank is on its way, and the ones before it in this list will be. One
 * refused for its content waits for a half-done Edit, and needs another Retry.
 */
export function readRepairOutlook(
	tx: Tx,
	userId: string,
): AccountRepairOutlook {
	const outlook: AccountRepairOutlook = {
		retry: [],
		following: [],
		remaining: [],
		repair: [],
		blockers: [],
		goesOn: [],
	};
	const account = accountOf(tx, userId);
	if (!account) return outlook;
	const taken = new Set<string>();
	const take = (jobId: string, is: RetryTarget["is"]) => {
		taken.add(jobId);
		outlook.retry.push({ jobId, is });
	};
	for (const { id } of endedDeletions(tx, account))
		if (ownerReopenVerdict(tx, { userId, jobId: id }).applies)
			take(id, "owner");

	const banks: BankChats[] = [];
	for (const bank of banksWithFailures(tx, account)) {
		if (bank.status === "repair_blocked") {
			outlook.blockers.push({
				bankId: bank.id,
				why: "bank_closed",
				jobId: null,
				jobKind: null,
				code: null,
				retryable: false,
			});
			continue;
		}
		if (!learningBank(tx, userId, bank.id)) continue;
		const reading = readBankChats(tx, bank);
		const plan = planBankRepair(tx, userId, bank.id, Date.now(), reading);
		outlook.blockers.push(...plan.blockers);
		outlook.goesOn.push(...plan.goesOn);
		const repair = bankRepairVerdict(tx, { userId, bankId: bank.id }, reading);
		if (repair.applies)
			outlook.repair.push({ bankId: bank.id, jobId: repair.jobId });
		for (const { jobId, jobKind } of plan.blockers)
			if (
				jobId &&
				jobKind !== "source" &&
				!taken.has(jobId) &&
				ownerReopenVerdict(tx, { userId, jobId }, plan.blockers).applies
			)
				take(jobId, "owner");
		const of = bankChats(tx, account, bank, reading, taken);
		banks.push(of);
		// A chat whose delivery was cancelled is no failed one, but it holds the
		// bank all the same.
		const failed = new Set(of.chats.map(({ job }) => job.id));
		for (const { jobId, jobKind } of plan.blockers)
			if (
				jobId &&
				jobKind === "source" &&
				!failed.has(jobId) &&
				!taken.has(jobId) &&
				!of.busy &&
				chatReopenVerdict(tx, { userId, jobId }).applies
			) {
				take(jobId, "chat");
				of.busy = true;
			}
	}

	const waiting = banks
		.flatMap((bank) => bank.chats.map((chat) => ({ bank, chat })))
		.sort((a, b) => saidAt(a.chat.source) - saidAt(b.chat.source));
	for (const { bank, chat } of waiting) {
		const { job, source } = chat;
		if (bank.settingAside.has(source.id) || bank.behindEdit.has(source.id))
			outlook.remaining.push(job.id);
		else if (source.nativeSubmitted && bank.busy) bank.later.push(chat);
		else {
			take(job.id, "chat");
			if (source.nativeSubmitted || bank.writerJobs.has(job.id))
				bank.busy = true;
		}
	}
	for (const { later } of banks) {
		const again = sentAgainByRepair(tx, later);
		for (const { job, source } of later)
			(again.has(source.id) ? outlook.following : outlook.remaining).push(
				job.id,
			);
	}
	return outlook;
}

interface BankChats {
	/** The failed chats still wanted, as `chatReopenVerdict` sees them. */
	chats: FailedChat[];
	/** The chats a set-aside is under way for. */
	settingAside: Set<string>;
	/** Refused chats that wait for a half-done Edit. */
	behindEdit: ReadonlySet<string>;
	/** The jobs that own a note or a replacement, sent and unpublished. */
	writerJobs: Set<string>;
	/** One of those is on its way, or will be with what Retry takes up. */
	busy: boolean;
	/** Sent chats that have to wait for the busy bank. */
	later: FailedChat[];
}

function bankChats(
	tx: Tx,
	account: Account,
	bank: typeof memoryBanks.$inferSelect,
	{ failed, writers }: BankChatReading,
	taken: ReadonlySet<string>,
): BankChats {
	const writerJobs = new Set(
		writers
			// A chat's own delivery is told by the chat having been sent.
			.filter(({ live, kind }) => !live && kind !== "chat")
			.flatMap(({ id }) => owningJob(tx, id)?.id ?? []),
	);
	const own = tx
		.select({
			id: memoryDeliveryJobs.id,
			kind: memoryDeliveryJobs.kind,
			requestId: memoryDeliveryJobs.requestId,
		})
		.from(memoryDeliveryJobs)
		.where(
			and(
				eq(memoryDeliveryJobs.bankId, bank.id),
				or(
					and(
						eq(memoryDeliveryJobs.kind, "bank_repair"),
						inArray(memoryDeliveryJobs.status, ["queued", "running"]),
					),
					// Its job belongs to earlier settings: no Retry takes it.
					and(
						eq(memoryDeliveryJobs.kind, "source"),
						eq(memoryDeliveryJobs.status, "failed"),
						or(
							ne(memoryDeliveryJobs.epoch, account.epoch),
							ne(memoryDeliveryJobs.controlRevision, account.controlRevision),
						),
					),
				),
			),
		)
		.all();
	const settingAside = new Set(
		own.flatMap((job) =>
			job.kind === "bank_repair" ? (repairedSourceId(job) ?? []) : [],
		),
	);
	const outdated = new Set(
		own.filter(({ kind }) => kind === "source").map(({ id }) => id),
	);
	return {
		chats: failed.filter(({ job }) => !outdated.has(job.id)),
		settingAside,
		behindEdit: refusedBehindEdit(tx, bank, failed),
		writerJobs,
		busy:
			writers.some(({ live }) => live) ||
			[...writerJobs].some((id) => taken.has(id)),
		later: [],
	};
}

/** The deletions that ended without having taken everything out, the oldest first. */
function endedDeletions(tx: Tx, account: Account) {
	return tx
		.select({ id: memoryDeliveryJobs.id })
		.from(memoryDeliveryJobs)
		.leftJoin(memoryActions, eq(memoryActions.id, memoryDeliveryJobs.actionId))
		.where(
			and(
				ownedBy(account),
				or(
					and(
						inArray(memoryDeliveryJobs.kind, ["cleanup", "source_cleanup"]),
						eq(memoryDeliveryJobs.status, "failed"),
					),
					and(
						eq(memoryDeliveryJobs.kind, "action"),
						inArray(memoryDeliveryJobs.status, ["failed", "cancelled"]),
						eq(memoryActions.kind, "remove"),
						eq(memoryActions.cleanupPending, true),
					),
				),
			),
		)
		.orderBy(asc(memoryDeliveryJobs.createdAt), asc(memoryDeliveryJobs.id))
		.all();
}

/** The current banks with a job that ended, and any bank a repair closed. */
function banksWithFailures(tx: Tx, account: Account) {
	const memoryOn = tx
		.select({ on: users.memoryEnabled })
		.from(users)
		.where(eq(users.id, account.userId))
		.get()?.on;
	if (
		!memoryOn ||
		account.authority !== "hindsight" ||
		account.lifecycleState !== "active"
	)
		return [];
	return tx
		.select()
		.from(memoryBanks)
		.where(
			and(
				eq(memoryBanks.userId, account.userId),
				eq(memoryBanks.epoch, account.epoch),
				or(
					eq(memoryBanks.status, "repair_blocked"),
					inArray(
						memoryBanks.id,
						tx
							.select({ id: memoryDeliveryJobs.bankId })
							.from(memoryDeliveryJobs)
							.where(
								and(eq(memoryDeliveryJobs.userId, account.userId), endedJob),
							),
					),
				),
			),
		)
		.orderBy(asc(memoryBanks.scopeKey), asc(memoryBanks.id))
		.all();
}

/**
 * A job an account is looked at for: failed, or a cancelled one that may have
 * left something in Hindsight (an Edit's or a Remove's writes, a sent chat).
 */
const endedJob = sql`(${memoryDeliveryJobs.status} = 'failed' OR (
	${memoryDeliveryJobs.status} = 'cancelled' AND (${memoryDeliveryJobs.kind} = 'action'
		OR (${memoryDeliveryJobs.kind} = 'source' AND EXISTS (
			SELECT 1 FROM memory_source_revisions sent WHERE sent.id = ${memoryDeliveryJobs.sourceId}
				AND sent.native_submitted = 1 AND sent.state IN ('pending', 'staged'))))))`;

/** The people whose banks are worth looking at, out of everybody or of one. */
export function peopleWithFailures(
	reader: Pick<Tx, "all">,
	userId: string | null,
): string[] {
	return reader
		.all<{ userId: string }>(sql`
			SELECT ${memoryAccounts.userId} AS userId FROM ${memoryAccounts}
			WHERE ${userId === null ? sql`1` : eq(memoryAccounts.userId, userId)} AND (
				${memoryAccounts.userId} IN (
					SELECT ${memoryDeliveryJobs.userId} FROM ${memoryDeliveryJobs} WHERE ${endedJob})
				OR ${memoryAccounts.tenantId} IN (
					SELECT ${memoryDeliveryJobs.userId} FROM ${memoryDeliveryJobs}
					WHERE ${memoryDeliveryJobs.status} = 'failed' AND ${memoryDeliveryJobs.kind} = 'cleanup')
				OR ${memoryAccounts.userId} IN (
					SELECT ${memoryBanks.userId} FROM ${memoryBanks}
					WHERE ${memoryBanks.status} = 'repair_blocked'))
			ORDER BY userId`)
		.map((row) => row.userId);
}
