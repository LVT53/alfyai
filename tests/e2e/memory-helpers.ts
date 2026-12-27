import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	memoryAccounts,
	memoryBanks,
	memoryDeliveryAttempts,
	memoryDeliveryJobs,
	memorySourceRevisions,
	users,
} from "../../src/lib/server/db/schema";

/** What a planted chat's delivery is, as the worker and the person left it. */
export type PlantedChat =
	/** Learned already. */
	| "learned"
	/** Reached Hindsight, and publication refused it: every later chat waits. */
	| "blocking"
	/** Waits for its turn. */
	| "waiting"
	/** Waits, though the person deleted the message before it was ever sent. */
	| "withdrawn";

export type PlantedMemory = { userId: string; name: string };

/**
 * A member on Hindsight whose chats stand as `chats` says, oldest first, a
 * minute apart. The rows are the ones the app writes; the text in them is made
 * up. The e2e servers keep the worker off, so they stay as they are until the
 * test acts. Take the account away with `removeMemoryAccounts`.
 */
export function plantMemoryAccount(
	name: string,
	chats: PlantedChat[],
): PlantedMemory {
	const userId = randomUUID();
	const bankId = randomUUID();
	const firstAt = Date.now() - (chats.length + 1) * 60_000;
	db.transaction((tx) => {
		tx.insert(users)
			.values({
				id: userId,
				email: `memory-${userId.slice(0, 8)}@local`,
				// No password signs in to it.
				passwordHash: "planted",
				name,
			})
			.run();
		tx.insert(memoryAccounts)
			.values({ userId, tenantId: randomUUID(), authority: "hindsight" })
			.run();
		tx.insert(memoryBanks)
			.values({ id: bankId, userId, scopeKey: "personal", epoch: 0 })
			.run();
		for (const [index, chat] of chats.entries()) {
			const saidAt = new Date(firstAt + index * 60_000);
			const sourceId = randomUUID();
			const jobId = randomUUID();
			const attemptId = randomUUID();
			const ended = chat === "learned" || chat === "blocking";
			tx.insert(memorySourceRevisions)
				.values({
					id: sourceId,
					bankId,
					userId,
					epoch: 0,
					eventId: `message:${sourceId}`,
					lineageId: sourceId,
					text: `A made-up message, number ${index + 1}.`,
					context: "{}",
					textHash: sourceId,
					assertedAt: saidAt,
					createdAt: saidAt,
					state: {
						learned: "accepted",
						blocking: "staged",
						waiting: "pending",
						withdrawn: "revoked",
					}[chat],
					nativeSubmitted: ended,
					nativeAcknowledged: ended,
					nativeOperationId: ended ? randomUUID() : null,
				})
				.run();
			tx.insert(memoryDeliveryJobs)
				.values({
					id: jobId,
					userId,
					bankId,
					epoch: 0,
					kind: "source",
					sourceId,
					requestId: `source:${sourceId}`,
					status: {
						learned: "succeeded",
						blocking: "failed",
						waiting: "queued",
						withdrawn: "queued",
					}[chat],
					createdAt: saidAt,
					updatedAt: saidAt,
					...(ended && {
						errorCode:
							chat === "blocking" ? "memory_candidate_unaccepted" : null,
						attemptCount: 1,
						currentAttemptId: attemptId,
						startedAt: saidAt,
						completedAt: saidAt,
					}),
				})
				.run();
			if (ended)
				tx.insert(memoryDeliveryAttempts)
					.values({
						id: attemptId,
						jobId,
						attemptNumber: 1,
						status: chat === "blocking" ? "failed" : "succeeded",
						createdAt: saidAt,
						finishedAt: saidAt,
					})
					.run();
		}
	});
	return { userId, name };
}

/** The accounts, and their deliveries, which no foreign key takes with them. */
export function removeMemoryAccounts(userIds: string[]): void {
	db.transaction((tx) => {
		tx.delete(memoryDeliveryJobs)
			.where(inArray(memoryDeliveryJobs.userId, userIds))
			.run();
		tx.delete(users).where(inArray(users.id, userIds)).run();
	});
}

/**
 * The e2e admin's Memory shows the subject index (Memory part 3), whether its
 * account is there or not. A spec of today's list keeps the admin on it by
 * marking its labels unverified, and puts the account back as it found it with
 * the returned undo.
 */
export function keepAdminOnTodaysMemoryPage(): () => void {
	const admin = db
		.select({ id: users.id })
		.from(users)
		.where(eq(users.email, "admin@local"))
		.get();
	if (!admin) throw new Error("the e2e admin is missing");
	const before = db
		.select()
		.from(memoryAccounts)
		.where(eq(memoryAccounts.userId, admin.id))
		.get();
	if (before)
		db.update(memoryAccounts)
			.set({ labelsUnverifiedEpoch: before.epoch })
			.where(eq(memoryAccounts.userId, admin.id))
			.run();
	else
		db.insert(memoryAccounts)
			.values({
				userId: admin.id,
				tenantId: `e2e-today-${admin.id}`,
				labelsUnverifiedEpoch: 0,
			})
			.run();
	return () => {
		if (before)
			db.update(memoryAccounts)
				.set({ labelsUnverifiedEpoch: before.labelsUnverifiedEpoch })
				.where(eq(memoryAccounts.userId, admin.id))
				.run();
		else
			db.delete(memoryAccounts)
				.where(eq(memoryAccounts.userId, admin.id))
				.run();
	};
}
