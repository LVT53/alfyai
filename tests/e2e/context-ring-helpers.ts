// A real conversation with the numbers the context ring is made of.
//
// The ring only renders once there is something to measure, so the specs of its
// popup seed a conversation plus its persisted context status and usage row and
// load the ordinary chat route: the popup under test is the production one, with
// production data.
import { expect } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../../src/lib/server/db";
import {
	contextCompressionSnapshots,
	conversationContextStatus,
	conversations,
	messages,
	usageEvents,
	users,
} from "../../src/lib/server/db/schema";

/**
 * Returns the e2e admin's id: the conversation is theirs, and a spec that adds to
 * it needs it. Without `usage` the conversation has its context numbers and no
 * cost: the card shows unavailable accounting.
 */
export async function seedConversationWithContext(
	id: string,
	title: string,
	options: {
		usage?: boolean;
		percent?: number;
		legacy?: boolean;
		summary?: string;
		projectId?: string;
		userId?: string;
	} = {},
): Promise<string> {
	const [admin] = await db
		.select()
		.from(users)
		.where(
			options.userId
				? eq(users.id, options.userId)
				: eq(users.email, "admin@local"),
		)
		.limit(1);
	expect(admin, "the e2e admin must exist").toBeTruthy();

	await db.delete(usageEvents).where(eq(usageEvents.conversationId, id));
	await db
		.delete(conversationContextStatus)
		.where(eq(conversationContextStatus.conversationId, id));
	await db.delete(messages).where(eq(messages.conversationId, id));
	await db.delete(conversations).where(eq(conversations.id, id));

	const now = new Date();
	const percent = options.percent ?? 64;
	await db.insert(conversations).values({
		id,
		userId: admin.id,
		projectId: options.projectId,
		title,
		createdAt: now,
		updatedAt: now,
	});
	await db.insert(messages).values([
		{
			id: `${id}-msg-1`,
			conversationId: id,
			messageSequence: 1,
			role: "user" as const,
			content: "Summarise what you know about this project.",
			createdAt: now,
		},
		{
			id: `${id}-msg-2`,
			conversationId: id,
			messageSequence: 2,
			role: "assistant" as const,
			content: "Here is the summary you asked for.",
			createdAt: now,
		},
	]);
	// Persist the same inputs that power the live card.
	await db.insert(conversationContextStatus).values({
		conversationId: id,
		userId: admin.id,
		estimatedTokens: 51200,
		promptTokens: percent * 1000,
		promptTokensSource: "provider",
		maxContextTokens: 100000,
		thresholdTokens: 209715,
		targetTokens: 157286,
		compactionMode: "none",
		recentTurnCount: 12,
		roomParts: options.legacy
			? null
			: {
					parts: [
						{ id: "you", share: 0.3 },
						{ id: "alfy", share: 0.2 },
						{ id: "docs", share: 0.2 },
						{ id: "files", share: 0.2 },
						{ id: "memory", share: 0.1 },
					],
				},
		updatedAt: now,
	});
	if (options.summary) {
		const messageIds = [`${id}-msg-1`, `${id}-msg-2`];
		await db.insert(contextCompressionSnapshots).values({
			id: `${id}-compaction`,
			conversationId: id,
			userId: admin.id,
			trigger: "automatic",
			status: "valid",
			modelId: "model1",
			sourceStartMessageId: messageIds[0],
			sourceEndMessageId: messageIds[1],
			sourceStartMessageSequence: 1,
			sourceEndMessageSequence: 2,
			snapshotJson: JSON.stringify({
				goal: options.summary,
				currentState: "The board asked for an update.",
				importantDecisions: [],
				importantFacts: [],
				openTasks: [],
				openQuestions: [],
				toolUseAndEvidenceRefs: [],
				sourceCoverage: { messageIds },
			}),
			sourceCoverageJson: JSON.stringify({ messageIds }),
			createdAt: now,
			updatedAt: now,
		});
	}
	if (options.usage === false) return admin.id;
	await db.insert(usageEvents).values({
		id: `${id}-usage-1`,
		userId: admin.id,
		conversationId: id,
		messageId: `${id}-msg-2`,
		modelId: "model1",
		promptTokens: 48000,
		completionTokens: 3200,
		totalTokens: 51200,
		billingMonth: "2026-09",
		costUsdMicros: 420000,
		createdAt: now,
	});
	return admin.id;
}
