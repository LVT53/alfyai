// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
import Database from "better-sqlite3";
import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "$lib/server/db/schema";
import {
	explicitErasureTables,
	tablesForResetScope,
	USER_SCOPED_TABLES,
} from "./user-scoped-tables";

// A column name that directly keys a row to a person (holds a `users.id` value).
// Covers the plain `user_id` column, the `admin_config.updated_by` author stamp
// (which stores a userId or the literal "detached"), and every `*_by_user_id`
// authorship column (uploaded_by / created_by / published_by).
function isPersonKeyingColumnName(name: string): boolean {
	return (
		name === "user_id" || name === "updated_by" || name.endsWith("_by_user_id")
	);
}

// Tables that DO carry a person-keying column but are intentionally NOT in
// USER_SCOPED_TABLES because full erasure handles them outside the per-user
// explicit-delete / cascade paths — their authorship is detached or nulled by
// detachSharedContentAuthorship (ADR-0031), leaving the shared row intact. Each
// entry documents why it is safe to omit from the registry.
const NON_REGISTRY_PERSON_TABLES: Record<string, string> = {
	admin_config:
		"author stamp only (updated_by); reset to 'detached' by detachSharedContentAuthorship",
	announcement_campaigns:
		"author stamps only (created_by_user_id / published_by_user_id); set null by detachSharedContentAuthorship",
	announcement_campaign_snapshots:
		"author stamp only (published_by_user_id); set null by detachSharedContentAuthorship",
};

// Enumerate every SQLite table in schema.ts that keys rows to a person.
function schemaTablesWithPersonColumn(): string[] {
	const names: string[] = [];
	for (const value of Object.values(schema)) {
		if (!is(value, SQLiteTable)) continue;
		const columns = getTableColumns(value);
		const hasPersonColumn = Object.values(columns).some((column) =>
			isPersonKeyingColumnName(column.name),
		);
		if (hasPersonColumn) names.push(getTableName(value));
	}
	return names;
}

const {
	mockQuiesceUserMemoryMaintenance,
	mockRequestActiveChatStreamsStopForUser,
} = vi.hoisted(() => ({
	mockQuiesceUserMemoryMaintenance: vi.fn(),
	mockRequestActiveChatStreamsStopForUser: vi.fn(),
}));

vi.mock("../memory-maintenance", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../memory-maintenance")>();
	return {
		...actual,
		quiesceUserMemoryMaintenance: mockQuiesceUserMemoryMaintenance,
	};
});

vi.mock("../chat-turn/active-streams", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../chat-turn/active-streams")>();
	return {
		...actual,
		requestActiveChatStreamsStopForUser:
			mockRequestActiveChatStreamsStopForUser,
	};
});

let dbPath: string;

function openMigratedDb() {
	const sqlite = new Database(dbPath);
	sqlite.pragma("foreign_keys = ON");
	const db = drizzle(sqlite, { schema });
	migrate(db, { migrationsFolder: "./drizzle" });
	return { sqlite, db };
}

/**
 * A message and an extracted text, both holding a word no other row holds, and
 * filler that keeps the person's share of the index small (so no automatic
 * merge removes their rows before the erasure's own compaction would).
 */
function seedSearchableWords(userId: string, keeperId: string) {
	const { sqlite } = openMigratedDb();
	const at = new Date("2026-06-15T10:00:00.000Z").getTime() / 1000;
	sqlite
		.prepare(
			"INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)",
		)
		.run(`${userId}-search-msg`, `${userId}-conv`, "qxzvbn is the secret", at);
	sqlite
		.prepare(
			"INSERT INTO artifacts (id, user_id, type, name, content_text, created_at, updated_at) VALUES (?, ?, 'normalized_document', 'notes.md', ?, ?, ?)",
		)
		.run(`${userId}-search-text`, userId, "the qxzvbn plan", at, at);
	for (let index = 0; index < 40; index++) {
		sqlite
			.prepare(
				"INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)",
			)
			.run(
				`${keeperId}-filler-${index}`,
				`${keeperId}-conv`,
				`ordinary words ${index}`,
				at,
			);
		sqlite
			.prepare(
				"INSERT INTO artifacts (id, user_id, type, name, content_text, created_at, updated_at) VALUES (?, ?, 'normalized_document', ?, ?, ?, ?)",
			)
			.run(
				`${keeperId}-filler-${index}`,
				keeperId,
				`filler-${index}.md`,
				`ordinary text ${index}`,
				at,
				at,
			);
	}
	sqlite.close();
}

/** Pages of the search indexes whose bytes still hold `trigram`, deleted rows' included. */
function searchIndexPagesHolding(
	trigram: string,
	indexes: readonly string[] = ["messages_fts", "artifacts_fts"],
): number {
	const sqlite = new Database(dbPath);
	try {
		return indexes.reduce(
			(total, index) =>
				total +
				(sqlite
					.prepare(
						`SELECT count(*) FROM ${index}_data WHERE instr(block, CAST(? AS BLOB)) > 0`,
					)
					.pluck()
					.get(trigram) as number),
			0,
		);
	} finally {
		sqlite.close();
	}
}

// Seed one row keyed to `userId` in EVERY user-scoped table (plus the required
// FK parents). Used to prove full erasure leaves zero survivors anywhere.
function seedEveryUserScopedTable(userId: string) {
	const { sqlite, db } = openMigratedDb();
	const now = new Date("2026-06-15T10:00:00.000Z");
	const p = (suffix: string) => `${userId}-${suffix}`;

	db.insert(schema.users)
		.values({
			id: userId,
			email: `${userId}@example.com`,
			name: `Person ${userId}`,
			passwordHash: "hash",
			role: "admin",
			createdAt: now,
			updatedAt: now,
		})
		.run();

	// --- Parents ---
	db.insert(schema.conversations)
		.values([
			{ id: p("conv"), userId, title: "Chat", createdAt: now, updatedAt: now },
			{
				id: p("conv-fork"),
				userId,
				title: "Fork",
				createdAt: now,
				updatedAt: now,
			},
		])
		.run();
	db.insert(schema.projects)
		.values({
			id: p("proj"),
			userId,
			name: "Project",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.artifacts)
		.values({
			id: p("art"),
			userId,
			type: "source_document",
			name: "Doc",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.messages)
		.values({
			id: p("msg"),
			conversationId: p("conv"),
			messageSequence: 1,
			role: "assistant",
			content: "Answer",
			metadataJson: JSON.stringify({
				evidenceStatus: "ready",
				evidenceSummary: { groups: [] },
			}),
			createdAt: now,
		})
		.run();
	db.insert(schema.announcementCampaigns)
		.values({
			id: p("campaign"),
			type: "feature",
			status: "published",
			identityKey: p("feature"),
			name: "Campaign",
			campaignVersion: p("2026.06"),
			revision: 1,
			createdByUserId: userId,
			publishedByUserId: userId,
			createdAt: now,
			updatedAt: now,
			publishedAt: now,
		})
		.run();
	db.insert(schema.announcementCampaignSnapshots)
		.values({
			id: p("snapshot"),
			campaignId: p("campaign"),
			identityKey: p("feature-published"),
			type: "feature",
			name: "Campaign",
			campaignVersion: p("2026.06"),
			revision: 1,
			publishedByUserId: userId,
			publishedAt: now,
		})
		.run();

	// --- Every user-scoped table ---
	db.insert(schema.sessions)
		.values({ id: p("session"), userId, expiresAt: now })
		.run();
	// Account security (two-step sign-in): one confirmed factor, one unused
	// backup code and one password-blessed attempt waiting for its code.
	db.insert(schema.userSecondFactors)
		.values({
			id: p("factor"),
			userId,
			kind: "totp",
			secretCiphertext: "ciphertext",
			secretIv: "iv",
			secretAuthTag: "tag",
			confirmedAt: now,
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.userBackupCodes)
		.values({
			id: p("backup-code"),
			userId,
			codeHash: p("backup-code-hash"),
			createdAt: now,
		})
		.run();
	db.insert(schema.signInChallenges)
		.values({
			id: p("challenge"),
			userId,
			rememberMe: false,
			attempts: 0,
			expiresAt: now,
			createdAt: now,
		})
		.run();
	// Read aloud: one personal voice. It goes with the person (cascade).
	db.insert(schema.readAloudVoices)
		.values({
			id: p("read-aloud-voice"),
			userId,
			name: "Test Voice",
			baseVoice: "imogen",
			language: "en",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.browserPushSubscriptions)
		.values({
			id: p("push"),
			userId,
			endpoint: p("endpoint"),
			p256dh: "k",
			auth: "a",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.conversationSummaries)
		.values({
			conversationId: p("conv"),
			userId,
			summary: "Summary",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.contextCompressionSnapshots)
		.values({
			id: p("ccs"),
			conversationId: p("conv"),
			userId,
			trigger: "manual",
			modelId: "model1",
			sourceStartMessageId: p("msg"),
			sourceEndMessageId: p("msg"),
			sourceStartMessageSequence: 1,
			sourceEndMessageSequence: 1,
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.conversationForks)
		.values({
			id: p("fork"),
			forkConversationId: p("conv-fork"),
			userId,
			sourceConversationIdSnapshot: p("conv"),
			sourceAssistantMessageIdSnapshot: p("msg"),
			copiedForkPointMessageId: p("msg"),
			sourceTitle: "Chat",
			forkSequence: 1,
			createdAt: now,
		})
		.run();
	db.insert(schema.artifactChunks)
		.values({
			id: p("chunk"),
			artifactId: p("art"),
			userId,
			chunkIndex: 0,
			contentText: "chunk",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.artifactLinks)
		.values({
			id: p("link"),
			userId,
			artifactId: p("art"),
			linkType: "related",
			createdAt: now,
		})
		.run();
	// What a picture shows, written once for later turns (vision): keyed to the
	// artifact it describes, so it leaves with it.
	db.insert(schema.imageDescriptions)
		.values({
			artifactId: p("art"),
			userId,
			description: "A small white kitchen with a window.",
			modelName: "qwen3-8-flash-next",
			createdAt: now,
		})
		.run();
	// The artifact family's three child tables (Feature 2): a version, a
	// root comment with one reply, and an App key-value row. The key-value row
	// has no person column of its own — it is removed only through the
	// artifact it hangs off, and the transitive check below asserts that.
	db.insert(schema.artifactVersions)
		.values({
			id: p("artifact-version"),
			artifactId: p("art"),
			userId,
			versionNumber: 1,
			author: "alfy",
			summary: "Alfy wrote the first draft",
			body: "Body",
			bodyHash: "hash",
			createdAt: now,
		})
		.run();
	db.insert(schema.artifactComments)
		.values([
			{
				id: p("artifact-comment"),
				artifactId: p("art"),
				userId,
				anchorJson: JSON.stringify({ kind: "point", x: 1, y: 2 }),
				author: "user",
				body: "Comment",
				createdAt: now,
			},
			{
				id: p("artifact-comment-reply"),
				artifactId: p("art"),
				userId,
				parentId: p("artifact-comment"),
				author: "alfy",
				body: "Reply",
				createdAt: now,
			},
		])
		.run();
	db.insert(schema.artifactKv)
		.values({
			id: p("artifact-kv"),
			artifactId: p("art"),
			key: "expenses",
			valueJson: "[42]",
			updatedAt: now,
		})
		.run();
	db.insert(schema.projectKnowledgeLinks)
		.values({
			id: p("project-file"),
			userId,
			projectId: p("proj"),
			artifactId: p("art"),
			createdAt: now,
		})
		.run();
	db.insert(schema.conversationContextStatus)
		.values({ conversationId: p("conv"), userId, updatedAt: now })
		.run();
	db.insert(schema.conversationTaskStates)
		.values({
			taskId: p("task"),
			userId,
			conversationId: p("conv"),
			objective: "Goal",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.taskStateEvidenceLinks)
		.values({
			id: p("evidence"),
			taskId: p("task"),
			userId,
			conversationId: p("conv"),
			artifactId: p("art"),
			role: "supporting",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.taskCheckpoints)
		.values({
			id: p("checkpoint"),
			taskId: p("task"),
			userId,
			conversationId: p("conv"),
			checkpointType: "stable",
			content: "checkpoint",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.conversationWorkingSetItems)
		.values({
			id: p("working"),
			userId,
			conversationId: p("conv"),
			artifactId: p("art"),
			artifactType: "source_document",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.semanticEmbeddings)
		.values({
			id: p("embedding"),
			userId,
			subjectType: "artifact",
			subjectId: p("art"),
			modelName: "tei",
			sourceTextHash: "hash",
			dimensions: 1,
			embeddingJson: "[0.1]",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.memoryEvents)
		.values({
			id: p("mem-event"),
			eventKey: p("mem-event"),
			userId,
			conversationId: p("conv"),
			messageId: p("msg"),
			domain: "task",
			eventType: "remembered",
			observedAt: now,
			createdAt: now,
		})
		.run();
	db.insert(schema.memoryResetGenerations)
		.values({ userId, resetGeneration: 0, createdAt: now, updatedAt: now })
		.run();
	db.insert(schema.memoryProjectionState)
		.values({
			id: p("projection"),
			userId,
			resetGeneration: 0,
			revision: 1,
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.conversationMemoryWatermarks)
		.values({ conversationId: p("conv"), userId, updatedAt: now })
		.run();
	db.insert(schema.memoryConsolidationReports)
		.values({
			id: p("consolidation"),
			userId,
			status: "succeeded",
			summaryText: "report",
			createdAt: now,
		})
		.run();
	db.insert(schema.memoryProfileItems)
		.values({
			id: p("profile-item"),
			userId,
			projectionStateId: p("projection"),
			resetGeneration: 0,
			itemKey: p("item-key"),
			category: "about_you",
			statement: "Fact.",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.memoryProfileItemProvenance)
		.values({
			id: p("provenance"),
			itemId: p("profile-item"),
			userId,
			resetGeneration: 0,
			sourceType: "user_statement",
			label: "Chat",
			createdAt: now,
		})
		.run();
	db.insert(schema.memoryReviewItems)
		.values({
			id: p("review"),
			userId,
			resetGeneration: 0,
			subjectKey: "subject",
			subjectLabel: "subject",
			question: "Q?",
			reason: "reason",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.memoryReviewResolutions)
		.values({
			id: p("resolution"),
			reviewItemId: p("review"),
			userId,
			resetGeneration: 0,
			resolutionType: "use_fact",
			createdAt: now,
		})
		.run();
	db.insert(schema.memoryDirtyLedger)
		.values({
			id: p("dirty"),
			userId,
			resetGeneration: 0,
			reason: "possible_conflict",
			firstMarkedAt: now,
			lastMarkedAt: now,
		})
		.run();
	db.insert(schema.memoryReworkTelemetry)
		.values({
			id: p("telemetry"),
			userId,
			resetGeneration: 0,
			eventFamily: "guided_review",
			eventName: "created",
			createdAt: now,
		})
		.run();
	db.insert(schema.conversationDrafts)
		.values({
			conversationId: p("conv"),
			userId,
			draftText: "draft",
			updatedAt: now,
		})
		.run();
	db.insert(schema.userSkillDefinitions)
		.values([
			{
				id: p("skill-user"),
				userId,
				ownership: "user",
				displayName: "User Skill",
				instructions: "Do work.",
				createdAt: now,
				updatedAt: now,
			},
			{
				id: p("skill-system"),
				userId,
				ownership: "system",
				displayName: "System Skill",
				instructions: "Shared.",
				createdAt: now,
				updatedAt: now,
			},
		])
		.run();
	db.insert(schema.importJobs)
		.values({ id: p("import"), userId, createdAt: now, updatedAt: now })
		.run();
	db.insert(schema.messageAnalytics)
		.values({
			id: p("msg-analytics"),
			messageId: p("msg"),
			userId,
			model: "model1",
			createdAt: now,
		})
		.run();
	db.insert(schema.activityEvents)
		.values({
			id: p("activity"),
			userId,
			conversationId: p("conv"),
			messageId: p("msg"),
			kind: "tool_call",
			name: "research_web",
			createdAt: now,
		})
		.run();
	db.insert(schema.chatGeneratedFiles)
		.values({
			id: p("file"),
			conversationId: p("conv"),
			assistantMessageId: p("msg"),
			userId,
			filename: "report.pdf",
			storagePath: "data/generated/report.pdf",
			createdAt: now,
		})
		.run();
	db.insert(schema.imageFiles)
		.values({
			id: p("picture"),
			userId,
			conversationId: p("conv"),
			role: "take",
			width: 16,
			height: 16,
			sizeBytes: 100,
			storagePath: `data/image-files/${p("conv")}/${p("picture")}.png`,
			createdAt: now,
		})
		.run();
	db.insert(schema.imageCards)
		.values({
			id: p("image-card"),
			userId,
			conversationId: p("conv"),
			turnId: p("turn"),
			title: "Cosy room",
			madeFrom: "words",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.imageJobs)
		.values({
			id: p("image-take"),
			userId,
			cardId: p("image-card"),
			conversationId: p("conv"),
			origin: "turn",
			requestJson: "{}",
			seed: 7,
			createdAt: now,
			updatedAt: now,
		})
		.run();
	// A video take: no card of its own (a clip makes or appends to an artifact),
	// so the conversation and the person are its only parents.
	db.insert(schema.videoJobs)
		.values({
			id: p("video-take"),
			userId,
			conversationId: p("conv"),
			origin: "turn",
			requestJson: "{}",
			seed: 11,
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.fileProductionJobs)
		.values({
			id: p("file-job"),
			conversationId: p("conv"),
			assistantMessageId: p("msg"),
			userId,
			title: "File",
			status: "succeeded",
			origin: "produce_file",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	// Transitive-cascade grandchild: no user_id of its own, removed only via
	// file_production_jobs -> users cascade.
	db.insert(schema.fileProductionJobAttempts)
		.values({
			id: p("file-attempt"),
			jobId: p("file-job"),
			attemptNumber: 1,
			status: "succeeded",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.documentExtractionJobs)
		.values({
			id: p("extraction-job"),
			userId,
			conversationId: p("conv"),
			sourceArtifactId: p("art"),
			intakeRoute: "mineru",
			fileName: "report.pdf",
			status: "succeeded",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	// Transitive-cascade grandchild: no user_id of its own, removed only via
	// document_extraction_jobs -> users cascade.
	db.insert(schema.documentExtractionJobAttempts)
		.values({
			id: p("extraction-attempt"),
			jobId: p("extraction-job"),
			attemptNumber: 1,
			status: "succeeded",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.atlasJobs)
		.values({
			id: p("atlas"),
			userId,
			conversationId: p("conv"),
			assistantMessageId: p("msg"),
			action: "create",
			profile: "overview",
			normalizedQueryHash: "hash",
			clientAtlasTurnId: p("atlas-turn"),
			idempotencyKey: p("atlas-idem"),
			title: "Atlas",
			status: "succeeded",
			stage: "complete",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	// Transitive-cascade grandchildren: no user_id of their own, removed only via
	// atlas_jobs -> users cascade. The attempt is the job engine's fencing row.
	db.insert(schema.atlasJobAttempts)
		.values({
			id: p("atlas-attempt"),
			jobId: p("atlas"),
			attemptNumber: 1,
			status: "succeeded",
			workerId: "atlas:test-host:1:nonce",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.atlasRoundCheckpoints)
		.values({
			id: p("atlas-checkpoint"),
			jobId: p("atlas"),
			roundNumber: 1,
			stage: "synthesize",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.announcementCampaignUserStates)
		.values({
			id: p("campaign-state"),
			userId,
			campaignId: p("campaign"),
			snapshotId: p("snapshot"),
			status: "seen",
			reason: "eligible",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.announcementCampaignEvents)
		.values({
			id: p("campaign-event"),
			userId,
			campaignId: p("campaign"),
			snapshotId: p("snapshot"),
			eventType: "viewed",
			createdAt: now,
		})
		.run();
	db.insert(schema.artifactTourStates)
		.values({
			id: p("tour-state"),
			userId,
			artifactType: "canvas",
			contentKey: "default:1",
			status: "completed",
			slideCount: 3,
			lastSlide: 2,
			completedAt: now,
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.userConnections)
		.values({
			id: p("connection"),
			userId,
			provider: "nextcloud",
			label: "Nextcloud",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.connectionPendingWrites)
		.values({
			id: p("pending-write"),
			userId,
			connectionId: p("connection"),
			provider: "nextcloud",
			opJson: "{}",
			idempotencyKey: p("write-idem"),
			previewJson: "{}",
			createdAt: now,
		})
		.run();
	db.insert(schema.askQuestions)
		.values({
			id: p("ask-question"),
			userId,
			conversationId: p("conv"),
			assistantMessageId: p("msg"),
			toolCallId: p("ask-call"),
			questionsJson: "[]",
			createdAt: now,
		})
		.run();
	db.insert(schema.campaignAssets)
		.values({
			id: p("asset"),
			uploadedByUserId: userId,
			assetKind: "image",
			status: "ready",
			originalFilename: "hero.png",
			mimeType: "image/png",
			sizeBytes: 10,
			storagePath: "data/campaign-assets/hero.png",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	db.insert(schema.usageEvents)
		.values({
			id: p("usage"),
			userId,
			conversationId: p("conv"),
			conversationTitle: "Chat",
			messageId: p("msg"),
			modelId: "model1",
			billingMonth: "2026-06",
			createdAt: now,
		})
		.run();
	db.insert(schema.analyticsConversations)
		.values({
			id: p("analytics-conv"),
			conversationId: p("conv"),
			userId,
			title: "Chat",
			billingMonth: "2026-06",
			conversationCreatedAt: now,
			createdAt: now,
		})
		.run();

	db.insert(schema.memoryAccounts)
		.values({ userId, tenantId: p("tenant"), authority: "hindsight" })
		.run();
	db.insert(schema.memoryWorkerLanes)
		.values({
			userId,
			workerId: "memory:host:1:abc",
			seenAt: now,
			pausedAt: now,
			pausedBy: userId,
		})
		.run();
	db.insert(schema.memoryBanks)
		.values({
			id: p("native-bank"),
			userId,
			scopeKey: "personal",
			epoch: 0,
			generation: "g",
		})
		.run();
	db.insert(schema.memorySourceRevisions)
		.values({
			id: p("native-source"),
			userId,
			bankId: p("native-bank"),
			epoch: 0,
			eventId: "e",
			lineageId: "l",
			text: "Native source",
			context: "",
			textHash: "h",
			assertedAt: now,
		})
		.run();
	db.insert(schema.memoryActions)
		.values({
			id: p("native-action"),
			userId,
			bankId: p("native-bank"),
			epoch: 0,
			requestId: "r",
			kind: "add",
			text: "Native source",
		})
		.run();
	db.insert(schema.memoryRevocations)
		.values({
			id: p("native-revocation"),
			userId,
			bankId: p("native-bank"),
			epoch: 0,
			sourceId: p("native-source"),
		})
		.run();
	db.insert(schema.memoryControlIntervals)
		.values({
			id: p("native-interval"),
			userId,
			epoch: 0,
			enabled: true,
			startedAt: now,
		})
		.run();
	db.insert(schema.memoryHistoryChoices)
		.values({
			id: p("native-choice"),
			userId,
			epoch: 0,
			choice: "decline",
			requestId: "choice",
			cutoff: now,
			decidedAt: now,
			policyVersion: "1",
		})
		.run();
	db.insert(schema.memoryMigrationManifests)
		.values({
			id: p("native-manifest"),
			userId,
			epoch: 0,
			status: "held",
			manifestJson: "{}",
		})
		.run();
	db.insert(schema.memoryQuarantineSessions)
		.values({
			userId,
			manifestId: p("native-manifest"),
			epoch: 0,
			controlRevision: 0,
			cutoff: now,
			policyVersion: "1",
			reviewPolicyVersion: "1",
			cohortHash: "cohort",
			cohortCount: 1,
			manifestHash: "manifest",
			allowedCohortHash: "allowed",
			deniedSourceIdsJson: "[]",
			startRequestId: "review",
			startedAt: now,
		})
		.run();
	db.insert(schema.memoryQuarantineDrafts)
		.values({
			id: p("quarantine-draft"),
			userId,
			messageId: p("msg"),
			ordinal: 0,
			scopeKey: "personal",
			textHash: "draft-hash",
			assertedAt: now,
			text: "Private unapproved draft",
		})
		.run();
	db.insert(schema.memoryDeliveryJobs)
		.values({
			id: p("native-job"),
			userId,
			bankId: p("native-bank"),
			epoch: 0,
			kind: "source",
			requestId: "r",
			status: "queued",
		})
		.run();

	// Last: the Overview's triggers delete it whenever its bank's entries change,
	// so it is written after everything else of the bank.
	db.insert(schema.memoryOverviews)
		.values({
			bankId: p("native-bank"),
			userId,
			language: "en",
			text: "Synthetic overview.",
			entriesHash: "h",
			writtenFrom: 1,
			currentCount: 1,
		})
		.run();

	sqlite.close();
}

async function countRowsForUser(
	userColumn: (typeof USER_SCOPED_TABLES)[number]["userColumn"],
	table: (typeof USER_SCOPED_TABLES)[number]["table"],
	userId: string,
): Promise<number> {
	const { db } = await import("$lib/server/db");
	const [row] = await db
		.select({ count: sql<number>`count(*)` })
		.from(table)
		.where(sql`${userColumn} = ${userId}`);
	return Number(row?.count ?? 0);
}

describe("account-lifecycle user-scoped-table registry", () => {
	it("classifies exactly the known set of user-scoped tables", () => {
		const names = USER_SCOPED_TABLES.map((entry) => entry.name).sort();
		expect(names).toEqual(
			[
				"activity_events",
				"analytics_conversations",
				"announcement_campaign_events",
				"announcement_campaign_user_states",
				"artifact_chunks",
				"artifact_comments",
				"artifact_links",
				"artifact_tour_states",
				"artifact_versions",
				"artifacts",
				"ask_questions",
				"atlas_jobs",
				"browser_push_subscriptions",
				"campaign_assets",
				"chat_generated_files",
				"connection_pending_writes",
				"context_compression_snapshots",
				"conversation_context_status",
				"conversation_drafts",
				"conversation_forks",
				"conversation_memory_watermarks",
				"conversation_summaries",
				"conversation_task_states",
				"conversation_working_set_items",
				"conversations",
				"document_extraction_jobs",
				"file_production_jobs",
				"image_descriptions",
				"image_cards",
				"image_files",
				"image_jobs",
				"import_jobs",
				"memory_accounts",
				"memory_worker_lanes",
				"memory_banks",
				"memory_source_revisions",
				"memory_actions",
				"memory_revocations",
				"memory_control_intervals",
				"memory_history_choices",
				"memory_migration_manifests",
				"memory_overviews",
				"memory_quarantine_drafts",
				"memory_quarantine_sessions",
				"memory_delivery_jobs",
				"memory_consolidation_reports",
				"memory_dirty_ledger",
				"memory_events",
				"memory_profile_item_provenance",
				"memory_profile_items",
				"memory_projection_state",
				"memory_reset_generations",
				"memory_review_items",
				"memory_review_resolutions",
				"memory_rework_telemetry",
				"message_analytics",
				"project_knowledge_links",
				"projects",
				"read_aloud_voices",
				"semantic_embeddings",
				"sessions",
				"sign_in_challenges",
				"task_checkpoints",
				"task_state_evidence_links",
				"usage_events",
				"user_backup_codes",
				"user_connections",
				"user_second_factors",
				"user_skill_definitions",
				"video_jobs",
			].sort(),
		);
	});

	it("registers (or explicitly allowlists) every schema table that keys rows to a person", () => {
		// Schema-derived completeness guard: a NEW user-scoped table added to
		// schema.ts that is neither registered in USER_SCOPED_TABLES nor documented
		// on NON_REGISTRY_PERSON_TABLES fails this test — which is exactly the
		// guarantee the registry comment promises. This does not rely on a
		// hand-maintained name list.
		const registered = new Set(USER_SCOPED_TABLES.map((entry) => entry.name));
		const unclassified = schemaTablesWithPersonColumn().filter(
			(name) => !registered.has(name) && !(name in NON_REGISTRY_PERSON_TABLES),
		);
		expect(unclassified).toEqual([]);
	});

	it("keeps the non-registry allowlist minimal and mutually exclusive with the registry", () => {
		const registered = new Set(USER_SCOPED_TABLES.map((entry) => entry.name));
		// Every allowlisted table really has a person column (otherwise it should
		// not be on the list at all)...
		const personTables = new Set(schemaTablesWithPersonColumn());
		for (const name of Object.keys(NON_REGISTRY_PERSON_TABLES)) {
			expect(
				personTables.has(name),
				`${name} should have a person column`,
			).toBe(true);
			// ...and is not ALSO in the registry (a table is handled one way).
			expect(
				registered.has(name),
				`${name} must not be double-classified`,
			).toBe(false);
		}
	});

	it("explicitly deletes analytics and person-owned delivery jobs, preserving opaque cleanup ownership", () => {
		expect(
			explicitErasureTables()
				.map((entry) => entry.name)
				.sort(),
		).toEqual([
			"analytics_conversations",
			"memory_delivery_jobs",
			"usage_events",
		]);
	});

	it("keeps memory and workspace reset scopes as documented subsets", () => {
		expect(tablesForResetScope("memory").map((entry) => entry.name)).toEqual([
			"memory_quarantine_drafts",
			"memory_quarantine_sessions",
			"memory_overviews",
			"memory_actions",
			"memory_revocations",
			"memory_source_revisions",
			"memory_migration_manifests",
			"memory_banks",
			"memory_delivery_jobs",

			"task_state_evidence_links",
			"task_checkpoints",
			"conversation_task_states",
			"memory_events",
			"semantic_embeddings",
			"conversation_working_set_items",
			"conversation_context_status",
			"memory_projection_state",
			"memory_review_items",
			"memory_dirty_ledger",
			"memory_rework_telemetry",
			"conversation_summaries",
			"memory_consolidation_reports",
		]);
		expect(tablesForResetScope("workspace").map((entry) => entry.name)).toEqual(
			[
				"memory_quarantine_drafts",
				"memory_quarantine_sessions",
				"memory_overviews",
				"memory_actions",
				"memory_revocations",
				"memory_source_revisions",
				"memory_migration_manifests",
				"memory_banks",
				"memory_delivery_jobs",

				"task_state_evidence_links",
				"task_checkpoints",
				"conversation_task_states",
				"memory_events",
				"semantic_embeddings",
				"conversation_working_set_items",
				"conversation_context_status",
				"sessions",
				"browser_push_subscriptions",
				"chat_generated_files",
				"conversation_drafts",
				"artifact_comments",
				"artifact_versions",
				"project_knowledge_links",
				"projects",
				"conversations",
				"memory_consolidation_reports",
			],
		);
	});
});

describe("full account erasure leaves no person-linked survivor", () => {
	beforeEach(() => {
		dbPath = `/tmp/alfyai-account-lifecycle-${randomUUID()}.db`;
		process.env.DATABASE_PATH = dbPath;
		vi.resetModules();
		vi.clearAllMocks();
		mockQuiesceUserMemoryMaintenance.mockResolvedValue(undefined);
		mockRequestActiveChatStreamsStopForUser.mockReturnValue({ stopped: 0 });
	});

	afterEach(async () => {
		try {
			const { sqlite } = await import("$lib/server/db");
			sqlite.close();
		} catch {
			// DB may not have been imported.
		}
		try {
			unlinkSync(dbPath);
		} catch {
			// Best-effort.
		}
	});

	it("erases every user-scoped table for the target user while sparing another user", async () => {
		seedEveryUserScopedTable("erase-me");
		seedEveryUserScopedTable("keep-me");

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		// Load-bearing guarantee: ZERO rows keyed to the erased user survive in ANY
		// user-scoped table (cascade, explicit, or detach — detach reassigns
		// authorship so it is no longer keyed to the erased user either).
		for (const entry of USER_SCOPED_TABLES) {
			const survivors = await countRowsForUser(
				entry.userColumn,
				entry.table,
				"erase-me",
			);
			expect(
				survivors,
				`expected 0 rows keyed to erased user in ${entry.name}, found ${survivors}`,
			).toBe(0);
		}

		const { db } = await import("$lib/server/db");

		// Transitive-cascade coverage: rows with no user_id of their own are still
		// removed because their parent chain terminates at the erased users row.
		// messages: conversations -> users. file_production_job_attempts:
		// file_production_jobs -> users. atlas_job_attempts and
		// atlas_round_checkpoints: atlas_jobs -> users.
		const transitiveSurvivors = {
			messages: (
				await db
					.select({ id: schema.messages.id })
					.from(schema.messages)
					.where(sql`${schema.messages.conversationId} = 'erase-me-conv'`)
			).length,
			fileProductionJobAttempts: (
				await db
					.select({ id: schema.fileProductionJobAttempts.id })
					.from(schema.fileProductionJobAttempts)
					.where(
						sql`${schema.fileProductionJobAttempts.id} = 'erase-me-file-attempt'`,
					)
			).length,
			atlasJobAttempts: (
				await db
					.select({ id: schema.atlasJobAttempts.id })
					.from(schema.atlasJobAttempts)
					.where(sql`${schema.atlasJobAttempts.id} = 'erase-me-atlas-attempt'`)
			).length,
			atlasRoundCheckpoints: (
				await db
					.select({ id: schema.atlasRoundCheckpoints.id })
					.from(schema.atlasRoundCheckpoints)
					.where(
						sql`${schema.atlasRoundCheckpoints.id} = 'erase-me-atlas-checkpoint'`,
					)
			).length,
			// F18: seeded since the ledger landed but never asserted, so the
			// document_extraction_jobs -> users cascade was untested.
			documentExtractionJobAttempts: (
				await db
					.select({ id: schema.documentExtractionJobAttempts.id })
					.from(schema.documentExtractionJobAttempts)
					.where(
						sql`${schema.documentExtractionJobAttempts.id} = 'erase-me-extraction-attempt'`,
					)
			).length,
			// artifact_kv: artifacts -> users. No user column, so no registry
			// entry — the artifact cascade is the only thing that removes it.
			artifactKv: (
				await db
					.select({ id: schema.artifactKv.id })
					.from(schema.artifactKv)
					.where(sql`${schema.artifactKv.id} = 'erase-me-artifact-kv'`)
			).length,
		};
		expect(transitiveSurvivors).toEqual({
			messages: 0,
			fileProductionJobAttempts: 0,
			atlasJobAttempts: 0,
			atlasRoundCheckpoints: 0,
			documentExtractionJobAttempts: 0,
			artifactKv: 0,
		});

		// The erased users row itself is gone.
		const remainingUsers = await db
			.select({ id: schema.users.id })
			.from(schema.users);
		const ids = remainingUsers.map((row) => row.id);
		expect(ids).not.toContain("erase-me");
		expect(ids).toContain("keep-me");
		expect(ids).toContain("detached-shared-content-owner");

		// The other user keeps a full complement of rows (no collateral deletion).
		for (const entry of USER_SCOPED_TABLES) {
			if (entry.erasure === "detach") continue;
			const kept = await countRowsForUser(
				entry.userColumn,
				entry.table,
				"keep-me",
			);
			expect(
				kept,
				`expected keep-me rows to survive in ${entry.name}`,
			).toBeGreaterThan(0);
		}
		// …including the key-value row, which the registry cannot name.
		expect(
			(
				await db
					.select({ id: schema.artifactKv.id })
					.from(schema.artifactKv)
					.where(sql`${schema.artifactKv.id} = 'keep-me-artifact-kv'`)
			).length,
		).toBe(1);

		// ADR-0031: the erased user's shared content is detached, not destroyed.
		const detachedAssets = await db
			.select({ id: schema.campaignAssets.id })
			.from(schema.campaignAssets)
			.where(
				sql`${schema.campaignAssets.uploadedByUserId} = 'detached-shared-content-owner'`,
			);
		expect(detachedAssets.map((row) => row.id)).toContain("erase-me-asset");
		expect(mockQuiesceUserMemoryMaintenance).toHaveBeenCalledWith("erase-me");
		expect(mockRequestActiveChatStreamsStopForUser).toHaveBeenCalledWith(
			"erase-me",
		);
	});

	// The link table is the only place a project's file list lives, and it is a
	// child of BOTH sides of that list: the project and the document. Erasure
	// has to leave no row behind keyed to the person, and no row that still
	// points at the deleted project or document — a stale row would either
	// resurrect a file list for a project that no longer exists or, worse, show
	// up under a re-created id.
	it("leaves none of the person's words in the search index", async () => {
		seedEveryUserScopedTable("erase-me");
		seedEveryUserScopedTable("keep-me");
		seedSearchableWords("erase-me", "keep-me");
		expect(searchIndexPagesHolding("qxz")).toBeGreaterThan(0);

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		expect(searchIndexPagesHolding("qxz")).toBe(0);
		expect(searchIndexPagesHolding("ord")).toBeGreaterThan(0);
	});

	it("leaves no project_knowledge_links row behind after erasure", async () => {
		seedEveryUserScopedTable("erase-me");
		seedEveryUserScopedTable("keep-me");

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		const { db } = await import("$lib/server/db");
		const rows = await db
			.select({
				id: schema.projectKnowledgeLinks.id,
				userId: schema.projectKnowledgeLinks.userId,
				projectId: schema.projectKnowledgeLinks.projectId,
				artifactId: schema.projectKnowledgeLinks.artifactId,
			})
			.from(schema.projectKnowledgeLinks);

		expect(rows.filter((row) => row.userId === "erase-me")).toEqual([]);
		expect(rows.filter((row) => row.projectId === "erase-me-proj")).toEqual([]);
		expect(rows.filter((row) => row.artifactId === "erase-me-art")).toEqual([]);
		// And no collateral damage: the other user's project keeps its file.
		expect(rows.filter((row) => row.userId === "keep-me")).toHaveLength(1);
	});

	// Slice 6 (ruling 33): the seen state of a first-open tour is the USER's
	// data — it follows them across devices, so it is in their export, and it
	// leaves with them. Read back through the resolver the panel reads, not just
	// counted: an account that comes back (the same id, or a person who signs
	// up again) must be shown the tours again, not told it has seen them.
	it("forgets who paused another account's Memory lane, and leaves the lane paused", async () => {
		seedEveryUserScopedTable("erase-me");
		seedEveryUserScopedTable("keep-me");
		const { db } = await import("$lib/server/db");
		db.update(schema.memoryWorkerLanes).set({ pausedBy: "erase-me" }).run();

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		expect(db.select().from(schema.memoryWorkerLanes).all()).toEqual([
			expect.objectContaining({
				userId: "keep-me",
				pausedAt: expect.any(Date),
				pausedBy: null,
			}),
		]);
	});

	it("erases a user's seen tours with the account, spares another user's, and shows an erased user the tours again", async () => {
		seedEveryUserScopedTable("erase-me");
		seedEveryUserScopedTable("keep-me");
		const { getArtifactTour } = await import(
			"$lib/server/services/artifact-tours"
		);
		const seenBefore = async (userId: string) =>
			(await getArtifactTour({ userId, artifactType: "canvas" }))?.seen;
		// The seeded row is the one the resolver reads, so a "not seen" afterwards
		// means the row went, not that the seed missed.
		expect(await seenBefore("erase-me")).toBe(true);
		expect(await seenBefore("keep-me")).toBe(true);

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		const { db } = await import("$lib/server/db");
		const rows = await db
			.select({
				id: schema.artifactTourStates.id,
				userId: schema.artifactTourStates.userId,
			})
			.from(schema.artifactTourStates);
		expect(rows.filter((row) => row.userId === "erase-me")).toEqual([]);
		expect(rows.filter((row) => row.userId === "keep-me")).toHaveLength(1);
		expect(await seenBefore("erase-me")).toBe(false);
		expect(await seenBefore("keep-me")).toBe(true);
	});

	// F17. The quiesce stopped Atlas and file production but not extraction, so
	// a document being parsed when erasure started kept running and wrote a
	// normalized artifact and its chunk rows into an account that had asked to
	// be forgotten.
	it("cancels the user's extraction jobs before deletion, sparing another user's", async () => {
		seedEveryUserScopedTable("quiesce-me");
		seedEveryUserScopedTable("keep-me");

		const { sqlite } = openMigratedDb();
		// The seeded extraction job is `succeeded`; both users get a live one
		// with a running attempt, which is the state that matters.
		for (const owner of ["quiesce-me", "keep-me"]) {
			sqlite
				.prepare(
					`UPDATE document_extraction_jobs
					 SET status = 'running', phase = 'parsing', current_attempt_id = ?
					 WHERE user_id = ?`,
				)
				.run(`${owner}-extraction-attempt`, owner);
		}
		sqlite
			.prepare("UPDATE document_extraction_job_attempts SET status = 'running'")
			.run();
		sqlite.close();

		const { quiesceUserWorkspace } = await import("./index");
		await quiesceUserWorkspace("quiesce-me");

		const { db: appDb } = await import("$lib/server/db");
		const jobs = await appDb
			.select({
				id: schema.documentExtractionJobs.id,
				userId: schema.documentExtractionJobs.userId,
				status: schema.documentExtractionJobs.status,
				cancelRequestedAt: schema.documentExtractionJobs.cancelRequestedAt,
			})
			.from(schema.documentExtractionJobs);
		const mine = jobs.find((row) => row.userId === "quiesce-me");
		const theirs = jobs.find((row) => row.userId === "keep-me");
		expect(mine?.status).toBe("cancelled");
		expect(mine?.cancelRequestedAt).not.toBeNull();
		// Through the job engine's `cancelAll`, so a run this process has going is
		// told at once (its signal aborts) instead of finishing its write.
		expect(theirs?.status).toBe("running");

		const attempts = await appDb
			.select({
				id: schema.documentExtractionJobAttempts.id,
				status: schema.documentExtractionJobAttempts.status,
			})
			.from(schema.documentExtractionJobAttempts);
		expect(
			attempts.find((row) => row.id === "quiesce-me-extraction-attempt")
				?.status,
		).toBe("cancelled");
		expect(
			attempts.find((row) => row.id === "keep-me-extraction-attempt")?.status,
		).toBe("running");
	});

	// Picture takes (the image kind) are on the engine too: a take rendering when
	// erasure started must stop, not store a picture into the account.
	it("cancels the user's picture takes before deletion, sparing another user's", async () => {
		seedEveryUserScopedTable("quiesce-me");
		seedEveryUserScopedTable("keep-me");

		const { sqlite } = openMigratedDb();
		sqlite.prepare("UPDATE image_jobs SET status = 'queued'").run();
		sqlite.close();

		const { quiesceUserWorkspace } = await import("./index");
		await quiesceUserWorkspace("quiesce-me");

		const { db: appDb } = await import("$lib/server/db");
		const jobs = await appDb
			.select({
				userId: schema.imageJobs.userId,
				status: schema.imageJobs.status,
			})
			.from(schema.imageJobs);
		expect(jobs.find((row) => row.userId === "quiesce-me")?.status).toBe(
			"cancelled",
		);
		expect(jobs.find((row) => row.userId === "keep-me")?.status).toBe("queued");
	});

	// Video takes are on their own kind, but the same rule holds: a clip being
	// rendered when erasure started must stop, not store a clip or its item into
	// the account.
	it("cancels the user's video takes before deletion, sparing another user's", async () => {
		seedEveryUserScopedTable("quiesce-me");
		seedEveryUserScopedTable("keep-me");

		const { sqlite } = openMigratedDb();
		sqlite.prepare("UPDATE video_jobs SET status = 'queued'").run();
		sqlite.close();

		const { quiesceUserWorkspace } = await import("./index");
		await quiesceUserWorkspace("quiesce-me");

		const { db: appDb } = await import("$lib/server/db");
		const jobs = await appDb
			.select({
				userId: schema.videoJobs.userId,
				status: schema.videoJobs.status,
			})
			.from(schema.videoJobs);
		expect(jobs.find((row) => row.userId === "quiesce-me")?.status).toBe(
			"cancelled",
		);
		expect(jobs.find((row) => row.userId === "keep-me")?.status).toBe("queued");
	});

	// File production is on the job engine as well: the quiesce used to write the
	// cancelled state with SQL of its own, which a run this process had going could
	// not see, so a file could still be stored into an account being erased.
	it("cancels the user's file-production jobs before deletion, sparing another user's", async () => {
		seedEveryUserScopedTable("quiesce-me");
		seedEveryUserScopedTable("keep-me");

		const { sqlite } = openMigratedDb();
		// Both users get a live job with a running attempt, which is the state that
		// matters.
		for (const owner of ["quiesce-me", "keep-me"]) {
			sqlite
				.prepare(
					`UPDATE file_production_jobs
					 SET status = 'running', current_attempt_id = ?
					 WHERE user_id = ?`,
				)
				.run(`${owner}-file-attempt`, owner);
		}
		sqlite
			.prepare("UPDATE file_production_job_attempts SET status = 'running'")
			.run();
		sqlite.close();

		const { quiesceUserWorkspace } = await import("./index");
		await quiesceUserWorkspace("quiesce-me");

		const { db: appDb } = await import("$lib/server/db");
		const jobs = await appDb
			.select({
				userId: schema.fileProductionJobs.userId,
				status: schema.fileProductionJobs.status,
				cancelRequestedAt: schema.fileProductionJobs.cancelRequestedAt,
				errorCode: schema.fileProductionJobs.errorCode,
			})
			.from(schema.fileProductionJobs);
		const mine = jobs.find((row) => row.userId === "quiesce-me");
		const theirs = jobs.find((row) => row.userId === "keep-me");
		expect(mine?.status).toBe("cancelled");
		expect(mine?.cancelRequestedAt).not.toBeNull();
		expect(mine?.errorCode).toBeNull();
		expect(theirs?.status).toBe("running");

		const attempts = await appDb
			.select({
				id: schema.fileProductionJobAttempts.id,
				status: schema.fileProductionJobAttempts.status,
			})
			.from(schema.fileProductionJobAttempts);
		expect(
			attempts.find((row) => row.id === "quiesce-me-file-attempt")?.status,
		).toBe("cancelled");
		expect(
			attempts.find((row) => row.id === "keep-me-file-attempt")?.status,
		).toBe("running");
	});
});

describe("clear memory and knowledge keeps the account and chats", () => {
	beforeEach(() => {
		dbPath = `/tmp/alfyai-account-lifecycle-clear-${randomUUID()}.db`;
		process.env.DATABASE_PATH = dbPath;
		vi.resetModules();
		vi.clearAllMocks();
		mockQuiesceUserMemoryMaintenance.mockResolvedValue(undefined);
		mockRequestActiveChatStreamsStopForUser.mockReturnValue({ stopped: 0 });
	});

	afterEach(async () => {
		try {
			const { sqlite } = await import("$lib/server/db");
			sqlite.close();
		} catch {
			// noop
		}
		try {
			unlinkSync(dbPath);
		} catch {
			// noop
		}
	});

	it("leaves none of the cleared knowledge's words in the search index", async () => {
		seedEveryUserScopedTable("clear-me");
		seedEveryUserScopedTable("keep-me");
		seedSearchableWords("clear-me", "keep-me");
		expect(searchIndexPagesHolding("qxz", ["artifacts_fts"])).toBe(1);

		const { clearMemoryAndKnowledgeForUser } = await import("./index");
		await clearMemoryAndKnowledgeForUser("clear-me");

		expect(searchIndexPagesHolding("qxz", ["artifacts_fts"])).toBe(0);
		// The chats stay, so their words stay findable.
		expect(searchIndexPagesHolding("qxz", ["messages_fts"])).toBe(1);
	});

	it("clears memory + knowledge but preserves the user, chats, and analytics", async () => {
		seedEveryUserScopedTable("clear-me");

		const { clearMemoryAndKnowledgeForUser } = await import("./index");
		await clearMemoryAndKnowledgeForUser("clear-me");

		const { db } = await import("$lib/server/db");

		// Memory-scope tables are cleared.
		for (const entry of tablesForResetScope("memory")) {
			const survivors = await countRowsForUser(
				entry.userColumn,
				entry.table,
				"clear-me",
			);
			expect(survivors, `memory table ${entry.name} should be cleared`).toBe(0);
		}
		// Durable Memory V2 profile is cleared via the projection-state cascade.
		const profileItems = await countRowsForUser(
			schema.memoryProfileItems.userId,
			schema.memoryProfileItems,
			"clear-me",
		);
		expect(profileItems).toBe(0);

		await expectLaneStillPaused("clear-me");
		// The account, chats, and historical analytics remain.
		const users = await db.select({ id: schema.users.id }).from(schema.users);
		expect(users.map((row) => row.id)).toContain("clear-me");
		const conversations = await countRowsForUser(
			schema.conversations.userId,
			schema.conversations,
			"clear-me",
		);
		expect(conversations).toBeGreaterThan(0);
		const usage = await countRowsForUser(
			schema.usageEvents.userId,
			schema.usageEvents,
			"clear-me",
		);
		expect(usage).toBeGreaterThan(0);
	});
});

/** A pause is the operator's: a person clearing their data must not lift it. */
async function expectLaneStillPaused(userId: string) {
	const { db } = await import("$lib/server/db");
	expect(
		db
			.select()
			.from(schema.memoryWorkerLanes)
			.where(sql`${schema.memoryWorkerLanes.userId} = ${userId}`)
			.all(),
	).toEqual([expect.objectContaining({ userId, pausedAt: expect.any(Date) })]);
}

describe("clear workspace data keeps the account and its personal instructions", () => {
	beforeEach(() => {
		dbPath = `/tmp/alfyai-account-lifecycle-workspace-${randomUUID()}.db`;
		process.env.DATABASE_PATH = dbPath;
		vi.resetModules();
		vi.clearAllMocks();
		mockQuiesceUserMemoryMaintenance.mockResolvedValue(undefined);
		mockRequestActiveChatStreamsStopForUser.mockReturnValue({ stopped: 0 });
	});

	afterEach(async () => {
		try {
			const { sqlite } = await import("$lib/server/db");
			sqlite.close();
		} catch {
			// noop
		}
		try {
			unlinkSync(dbPath);
		} catch {
			// noop
		}
	});

	it("leaves no project_knowledge_links row behind after clearing workspace data", async () => {
		seedEveryUserScopedTable("purge-me");
		seedEveryUserScopedTable("keep-me");

		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");

		const { db } = await import("$lib/server/db");
		const rows = await db
			.select({
				id: schema.projectKnowledgeLinks.id,
				userId: schema.projectKnowledgeLinks.userId,
				projectId: schema.projectKnowledgeLinks.projectId,
			})
			.from(schema.projectKnowledgeLinks);

		// The user row survives this operation, so the FK cascade never fires:
		// these deletes are the reset scope's own job.
		expect(rows.filter((row) => row.userId === "purge-me")).toEqual([]);
		expect(rows.filter((row) => row.projectId === "purge-me-proj")).toEqual([]);
		expect(rows.filter((row) => row.userId === "keep-me")).toHaveLength(1);
	});

	// A project is a folder the user made and its instructions are text they
	// wrote about their own work, so both belong to the workspace. Personal
	// instructions are the same kind of text one level UP — about the assistant
	// itself, not about a folder of chats — and they live on the account, which
	// this operation keeps. Dropping them here would silently rewrite how the
	// assistant behaves for every future chat, which is not what "clear my
	// workspace" asks for.
	it("clears retained usage titles for the cleared workspace only", async () => {
		seedEveryUserScopedTable("purge-me");
		seedEveryUserScopedTable("keep-me");
		const { db } = await import("$lib/server/db");
		db.update(schema.usageEvents)
			.set({ conversationTitle: "Sensitive title" })
			.run();
		db.update(schema.analyticsConversations)
			.set({ title: "Sensitive title" })
			.run();
		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");
		await expectLaneStillPaused("purge-me");
		for (const rows of [
			db
				.select({
					user: schema.usageEvents.userId,
					title: schema.usageEvents.conversationTitle,
				})
				.from(schema.usageEvents)
				.all(),
			db
				.select({
					user: schema.analyticsConversations.userId,
					title: schema.analyticsConversations.title,
				})
				.from(schema.analyticsConversations)
				.all(),
		]) {
			expect(rows).toEqual(
				expect.arrayContaining([
					{ user: "purge-me", title: null },
					{ user: "keep-me", title: "Sensitive title" },
				]),
			);
		}
	});

	it("leaves none of the person's words in the search index", async () => {
		seedEveryUserScopedTable("purge-me");
		seedEveryUserScopedTable("keep-me");
		seedSearchableWords("purge-me", "keep-me");
		expect(searchIndexPagesHolding("qxz")).toBeGreaterThan(0);

		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");

		expect(searchIndexPagesHolding("qxz")).toBe(0);
		expect(searchIndexPagesHolding("ord")).toBeGreaterThan(0);
	});

	it("keeps personal instructions but drops project knowledge on clear workspace data", async () => {
		seedEveryUserScopedTable("purge-me");
		const { sqlite } = openMigratedDb();
		sqlite
			.prepare("UPDATE users SET personal_instructions = ? WHERE id = ?")
			.run("Always answer in Hungarian.", "purge-me");
		sqlite.close();

		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");

		const { db } = await import("$lib/server/db");
		const [user] = await db
			.select({
				id: schema.users.id,
				personalInstructions: schema.users.personalInstructions,
			})
			.from(schema.users)
			.where(sql`${schema.users.id} = 'purge-me'`);
		expect(user?.personalInstructions).toBe("Always answer in Hungarian.");

		// The project and its instructions are workspace data, and so is the file
		// list it held. (A *project delete* is a different operation and keeps the
		// library documents — this one wipes the knowledge base by design.)
		expect(
			await countRowsForUser(
				schema.projects.userId,
				schema.projects,
				"purge-me",
			),
		).toBe(0);
		expect(
			await countRowsForUser(
				schema.projectKnowledgeLinks.userId,
				schema.projectKnowledgeLinks,
				"purge-me",
			),
		).toBe(0);

		// Chats go with the workspace; historical analytics stay with the account.
		expect(
			await countRowsForUser(
				schema.conversations.userId,
				schema.conversations,
				"purge-me",
			),
		).toBe(0);
		expect(
			await countRowsForUser(
				schema.usageEvents.userId,
				schema.usageEvents,
				"purge-me",
			),
		).toBeGreaterThan(0);
	});
});

// The artifact family (Feature 2) across the three destructive operations.
//
// Each operation removes the ARTIFACT row by its own rule, and the three child
// tables — versions, comments and the App key-value store — must go with it
// through the `artifact_id` cascade. Clear Memory is the interesting one: it
// keeps produced files (`generated_output`) and deletes everything else, so a
// kept File must keep its history while a deleted Document takes its own with
// it. That split is plan decision 19, written down here so it cannot drift.
describe("the artifact family across erasure and the resets", () => {
	beforeEach(() => {
		dbPath = `/tmp/alfyai-account-lifecycle-family-${randomUUID()}.db`;
		process.env.DATABASE_PATH = dbPath;
		vi.resetModules();
		vi.clearAllMocks();
		mockQuiesceUserMemoryMaintenance.mockResolvedValue(undefined);
		mockRequestActiveChatStreamsStopForUser.mockReturnValue({ stopped: 0 });
	});

	afterEach(async () => {
		try {
			const { sqlite } = await import("$lib/server/db");
			sqlite.close();
		} catch {
			// noop
		}
		try {
			unlinkSync(dbPath);
		} catch {
			// noop
		}
	});

	/**
	 * A File (a produced file's `generated_output` artifact) and a Document
	 * (`type: "artifact"`), each with one version, one comment and one
	 * key-value row.
	 */
	function seedArtifactFamily(userId: string) {
		const { sqlite, db } = openMigratedDb();
		const now = new Date("2026-09-25T10:00:00.000Z");
		const p = (suffix: string) => `${userId}-${suffix}`;
		db.insert(schema.users)
			.values({
				id: userId,
				email: `${userId}@example.com`,
				passwordHash: "hash",
				createdAt: now,
				updatedAt: now,
			})
			.run();
		db.insert(schema.conversations)
			.values({
				id: p("conv"),
				userId,
				title: "Chat",
				createdAt: now,
				updatedAt: now,
			})
			.run();
		db.insert(schema.artifacts)
			.values([
				{
					id: p("file"),
					userId,
					conversationId: p("conv"),
					type: "generated_output",
					name: "summary.pdf",
					contentText: "Generated file: summary.pdf",
					createdAt: now,
					updatedAt: now,
				},
				{
					id: p("document"),
					userId,
					conversationId: p("conv"),
					type: "artifact",
					name: "Saturday plan",
					contentText: "- [ ] Tickets",
					metadataJson: JSON.stringify({
						artifactType: "document",
						title: "Saturday plan",
					}),
					createdAt: now,
					updatedAt: now,
				},
			])
			.run();
		for (const artifact of ["file", "document"]) {
			db.insert(schema.artifactVersions)
				.values({
					id: p(`${artifact}-version`),
					artifactId: p(artifact),
					userId,
					versionNumber: 1,
					author: "alfy",
					summary: "First",
					body: "Body",
					bodyHash: "hash",
					createdAt: now,
				})
				.run();
			db.insert(schema.artifactComments)
				.values({
					id: p(`${artifact}-comment`),
					artifactId: p(artifact),
					userId,
					anchorJson: JSON.stringify({ kind: "node", nodeId: "n" }),
					author: "user",
					body: "Comment",
					createdAt: now,
				})
				.run();
			db.insert(schema.artifactKv)
				.values({
					id: p(`${artifact}-kv`),
					artifactId: p(artifact),
					key: "k",
					valueJson: "1",
					updatedAt: now,
				})
				.run();
		}
		sqlite.close();
	}

	async function familyRowIds() {
		const { db } = await import("$lib/server/db");
		const ids = async (
			table:
				| typeof schema.artifacts
				| typeof schema.artifactVersions
				| typeof schema.artifactComments
				| typeof schema.artifactKv,
		) =>
			(await db.select({ id: table.id }).from(table))
				.map((row) => row.id)
				.sort();
		return {
			artifacts: await ids(schema.artifacts),
			versions: await ids(schema.artifactVersions),
			comments: await ids(schema.artifactComments),
			kv: await ids(schema.artifactKv),
		};
	}

	it("leaves no artifact, version, comment or key-value row behind after erasure, and spares another user", async () => {
		seedArtifactFamily("erase-me");
		seedArtifactFamily("keep-me");

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		const remaining = await familyRowIds();
		for (const ids of Object.values(remaining)) {
			expect(ids.filter((id) => id.startsWith("erase-me-"))).toEqual([]);
			expect(ids.filter((id) => id.startsWith("keep-me-"))).toHaveLength(2);
		}
	});

	it("Clear Memory deletes a Document with its history and keeps a File with its own", async () => {
		seedArtifactFamily("clear-me");

		const { clearMemoryAndKnowledgeForUser } = await import("./index");
		await clearMemoryAndKnowledgeForUser("clear-me");

		expect(await familyRowIds()).toEqual({
			artifacts: ["clear-me-file"],
			versions: ["clear-me-file-version"],
			comments: ["clear-me-file-comment"],
			kv: ["clear-me-file-kv"],
		});
	});

	it("Clear Workspace removes the whole family", async () => {
		seedArtifactFamily("purge-me");
		seedArtifactFamily("keep-me");

		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");

		const remaining = await familyRowIds();
		for (const ids of Object.values(remaining)) {
			expect(ids.filter((id) => id.startsWith("purge-me-"))).toEqual([]);
			expect(ids.filter((id) => id.startsWith("keep-me-"))).toHaveLength(2);
		}
	});

	// The Canvas (slice 3): a board is a `type: "artifact"` row like a Document,
	// with a JSON body, versions of it and comment threads anchored to its
	// blocks. None of the three resets asks what KIND an artifact is — they walk
	// the family's tables — so a board must go the way a Document goes; written
	// down here so a kind-specific rule cannot slip in unnoticed.
	function seedCanvasBoard(userId: string) {
		const { sqlite, db } = openMigratedDb();
		const now = new Date("2026-09-25T10:00:00.000Z");
		const p = (suffix: string) => `${userId}-${suffix}`;
		const board = JSON.stringify({
			version: 1,
			nodes: [
				{
					id: "note-1",
					type: "sticky",
					position: { x: 0, y: 0 },
					data: { kind: "sticky", text: "Tickets", tone: "yellow" },
				},
			],
			edges: [],
			viewport: { x: 0, y: 0, zoom: 1 },
			annotations: [],
		});
		db.insert(schema.users)
			.values({
				id: userId,
				email: `${userId}@example.com`,
				passwordHash: "hash",
				createdAt: now,
				updatedAt: now,
			})
			.run();
		db.insert(schema.conversations)
			.values({
				id: p("conv"),
				userId,
				title: "Chat",
				createdAt: now,
				updatedAt: now,
			})
			.run();
		db.insert(schema.artifacts)
			.values({
				id: p("board"),
				userId,
				conversationId: p("conv"),
				type: "artifact",
				name: "Saturday board",
				contentText: board,
				metadataJson: JSON.stringify({
					artifactType: "canvas",
					title: "Saturday board",
				}),
				createdAt: now,
				updatedAt: now,
			})
			.run();
		for (const number of [1, 2]) {
			db.insert(schema.artifactVersions)
				.values({
					id: p(`board-version-${number}`),
					artifactId: p("board"),
					userId,
					versionNumber: number,
					author: number === 1 ? "alfy" : "user",
					summary: "Saved",
					body: board,
					bodyHash: `hash-${number}`,
					createdAt: now,
				})
				.run();
		}
		db.insert(schema.artifactComments)
			.values({
				id: p("board-comment"),
				artifactId: p("board"),
				userId,
				anchorJson: JSON.stringify({ kind: "node", nodeId: "note-1" }),
				author: "user",
				body: "Comment",
				createdAt: now,
			})
			.run();
		sqlite.close();
	}

	it("removes a Canvas board with its versions and comments on erasure, and spares another user's", async () => {
		seedCanvasBoard("erase-me");
		seedCanvasBoard("keep-me");

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		expect(await familyRowIds()).toEqual({
			artifacts: ["keep-me-board"],
			versions: ["keep-me-board-version-1", "keep-me-board-version-2"],
			comments: ["keep-me-board-comment"],
			kv: [],
		});
	});

	it("Clear Memory deletes a Canvas board with its history, as it does a Document", async () => {
		seedCanvasBoard("clear-me");
		seedCanvasBoard("keep-me");

		const { clearMemoryAndKnowledgeForUser } = await import("./index");
		await clearMemoryAndKnowledgeForUser("clear-me");

		expect(await familyRowIds()).toEqual({
			artifacts: ["keep-me-board"],
			versions: ["keep-me-board-version-1", "keep-me-board-version-2"],
			comments: ["keep-me-board-comment"],
			kv: [],
		});
	});

	it("Clear Workspace removes a Canvas board with its history, and spares another user's", async () => {
		seedCanvasBoard("purge-me");
		seedCanvasBoard("keep-me");

		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");

		expect(await familyRowIds()).toEqual({
			artifacts: ["keep-me-board"],
			versions: ["keep-me-board-version-1", "keep-me-board-version-2"],
			comments: ["keep-me-board-comment"],
			kv: [],
		});
	});
});

// What a picture shows is stored once, against the picture (vision). It has no
// reset scope of its own: both resets hard-delete the artifact rows, and the
// `artifact_id` cascade takes the description with them; full erasure takes it
// through the person. Written down here so a reset that kept the picture's
// description after the picture was gone cannot slip in unnoticed.
describe("a picture's description follows its picture", () => {
	beforeEach(() => {
		dbPath = `/tmp/alfyai-account-lifecycle-described-${randomUUID()}.db`;
		process.env.DATABASE_PATH = dbPath;
		vi.resetModules();
		vi.clearAllMocks();
		mockQuiesceUserMemoryMaintenance.mockResolvedValue(undefined);
		mockRequestActiveChatStreamsStopForUser.mockReturnValue({ stopped: 0 });
	});

	afterEach(async () => {
		try {
			const { sqlite } = await import("$lib/server/db");
			sqlite.close();
		} catch {
			// noop
		}
		try {
			unlinkSync(dbPath);
		} catch {
			// noop
		}
	});

	function seedDescribedPictures(userId: string) {
		const { sqlite, db } = openMigratedDb();
		const now = new Date("2026-10-26T10:00:00.000Z");
		const p = (suffix: string) => `${userId}-${suffix}`;
		db.insert(schema.users)
			.values({
				id: userId,
				email: `${userId}@example.com`,
				passwordHash: "hash",
				createdAt: now,
				updatedAt: now,
			})
			.run();
		for (const name of ["kitchen", "garden"]) {
			db.insert(schema.artifacts)
				.values({
					id: p(name),
					userId,
					type: "source_document",
					name: `${name}.jpg`,
					mimeType: "image/jpeg",
					createdAt: now,
					updatedAt: now,
				})
				.run();
			db.insert(schema.imageDescriptions)
				.values({
					artifactId: p(name),
					userId,
					description: `A picture of a ${name}.`,
					modelName: "qwen3-8-flash-next",
					createdAt: now,
				})
				.run();
		}
		sqlite.close();
	}

	async function describedArtifactIds(): Promise<string[]> {
		const { db } = await import("$lib/server/db");
		return (
			await db
				.select({ id: schema.imageDescriptions.artifactId })
				.from(schema.imageDescriptions)
		)
			.map((row) => row.id)
			.sort();
	}

	it("leaves no description behind after erasure, and spares another user's", async () => {
		seedDescribedPictures("erase-me");
		seedDescribedPictures("keep-me");

		const { eraseUserAccountData } = await import("./index");
		await eraseUserAccountData("erase-me");

		expect(await describedArtifactIds()).toEqual([
			"keep-me-garden",
			"keep-me-kitchen",
		]);
	});

	it("Clear Memory deletes the pictures and their descriptions", async () => {
		seedDescribedPictures("clear-me");
		seedDescribedPictures("keep-me");

		const { clearMemoryAndKnowledgeForUser } = await import("./index");
		await clearMemoryAndKnowledgeForUser("clear-me");

		expect(await describedArtifactIds()).toEqual([
			"keep-me-garden",
			"keep-me-kitchen",
		]);
	});

	it("Clear Workspace deletes the pictures and their descriptions", async () => {
		seedDescribedPictures("purge-me");
		seedDescribedPictures("keep-me");

		const { purgeUserData } = await import("./index");
		await purgeUserData("purge-me");

		expect(await describedArtifactIds()).toEqual([
			"keep-me-garden",
			"keep-me-kitchen",
		]);
	});

	describe("picture files", () => {
		let workdir: string;

		beforeEach(async () => {
			const { mkdtemp } = await import("node:fs/promises");
			const { tmpdir } = await import("node:os");
			const { join } = await import("node:path");
			workdir = await mkdtemp(join(tmpdir(), "lifecycle-images-"));
			vi.spyOn(process, "cwd").mockReturnValue(workdir);
		});

		afterEach(async () => {
			const { rm } = await import("node:fs/promises");
			await rm(workdir, { recursive: true, force: true });
		});

		async function seedPictureFile(userId: string): Promise<string> {
			const sharp = (await import("sharp")).default;
			const { sqlite, db } = openMigratedDb();
			const now = new Date("2026-10-26T10:00:00.000Z");
			db.insert(schema.users)
				.values({
					id: userId,
					email: `${userId}@example.com`,
					passwordHash: "hash",
					createdAt: now,
					updatedAt: now,
				})
				.run();
			db.insert(schema.conversations)
				.values({
					id: `${userId}-chat`,
					userId,
					title: "Chat",
					createdAt: now,
					updatedAt: now,
				})
				.run();
			sqlite.close();
			const png = await sharp({
				create: { width: 16, height: 16, channels: 3, background: "#fff" },
			})
				.png()
				.toBuffer();
			const { storeImageFile } = await import("../images/files");
			const file = await storeImageFile({
				userId,
				conversationId: `${userId}-chat`,
				role: "take",
				png: new Uint8Array(png),
			});
			return file.id;
		}

		async function pictureDirs(): Promise<string[]> {
			const { readdir } = await import("node:fs/promises");
			const { join } = await import("node:path");
			try {
				return (await readdir(join(workdir, "data", "image-files"))).sort();
			} catch {
				return [];
			}
		}

		it("Clear Workspace removes the person's picture files and spares another's", async () => {
			await seedPictureFile("purge-me");
			await seedPictureFile("keep-me");
			const { purgeUserData } = await import("./index");
			await purgeUserData("purge-me");
			expect(await pictureDirs()).toEqual(["keep-me-chat"]);
		});

		it("erasure removes the person's picture files and spares another's", async () => {
			await seedPictureFile("erase-me");
			await seedPictureFile("keep-me");
			const { eraseUserAccountData } = await import("./index");
			await eraseUserAccountData("erase-me");
			expect(await pictureDirs()).toEqual(["keep-me-chat"]);
		});

		it("Clear Memory keeps the pictures of chats that stay", async () => {
			await seedPictureFile("clear-me");
			const { clearMemoryAndKnowledgeForUser } = await import("./index");
			await clearMemoryAndKnowledgeForUser("clear-me");
			expect(await pictureDirs()).toEqual(["clear-me-chat"]);
		});
	});
});
