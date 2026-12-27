import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import {
	activityEvents,
	analyticsConversations,
	announcementCampaignEvents,
	announcementCampaignUserStates,
	artifactChunks,
	artifactComments,
	artifactLinks,
	artifacts,
	artifactTourStates,
	artifactVersions,
	askQuestions,
	atlasJobs,
	browserPushSubscriptions,
	campaignAssets,
	chatGeneratedFiles,
	connectionPendingWrites,
	contextCompressionSnapshots,
	conversationContextStatus,
	conversationDrafts,
	conversationForks,
	conversationMemoryWatermarks,
	conversationSummaries,
	conversations,
	conversationTaskStates,
	conversationWorkingSetItems,
	documentExtractionJobs,
	fileProductionJobs,
	imageCards,
	imageDescriptions,
	imageFiles,
	imageJobs,
	importJobs,
	memoryAccounts,
	memoryActions,
	memoryBanks,
	memoryConsolidationReports,
	memoryControlIntervals,
	memoryDeliveryJobs,
	memoryDirtyLedger,
	memoryEvents,
	memoryHistoryChoices,
	memoryMigrationManifests,
	memoryOverviews,
	memoryProfileItemProvenance,
	memoryProfileItems,
	memoryProjectionState,
	memoryQuarantineDrafts,
	memoryQuarantineSessions,
	memoryResetGenerations,
	memoryReviewItems,
	memoryReviewResolutions,
	memoryRevocations,
	memoryReworkTelemetry,
	memorySourceRevisions,
	memoryWorkerLanes,
	messageAnalytics,
	projectKnowledgeLinks,
	projects,
	readAloudVoices,
	semanticEmbeddings,
	sessions,
	signInChallenges,
	taskCheckpoints,
	taskStateEvidenceLinks,
	usageEvents,
	userBackupCodes,
	userConnections,
	userSecondFactors,
	userSkillDefinitions,
	videoJobs,
} from "$lib/server/db/schema";

/**
 * The two explicit-delete reset scopes that keep the `users` row (so they cannot
 * lean on the `ON DELETE CASCADE` from `users.id` and must delete rows directly):
 *
 * - `memory`    → "Clear Memory and Knowledge": wipes learned memory + knowledge
 *                 while keeping the account, chats, and generated chat outputs.
 * - `workspace` → "Clear Workspace Data": wipes conversations and their derived
 *                 state while keeping the account and historical analytics.
 */
export type UserScopedResetScope = "memory" | "workspace";

/**
 * How full Account Erasure removes a user-scoped table's rows:
 *
 * - `cascade` → the row is deleted automatically by the `ON DELETE CASCADE`
 *               foreign-key chain to `users.id` when the user row is deleted. This is
 *               the REAL erasure mechanism for the vast majority of tables.
 * - `explicit`→ the table has only a plain `user_id` column (NO foreign key to
 *               `users`), so the cascade never reaches it. Full erasure must
 *               delete these rows itself. Today only the analytics rollups
 *               (`usage_events`, `analytics_conversations`) are in this bucket.
 * - `detach`  → shared, deployment-level content authored by the user. Erasure
 *               reassigns/anonymizes authorship instead of deleting the row
 *               (ADR-0031). Handled by `detachSharedContentAuthorship`, NOT by a
 *               blanket delete — listed here only so the registry stays the one
 *               authoritative enumeration of every user-scoped table.
 */
export type UserScopedErasure = "cascade" | "explicit" | "detach";

export interface UserScopedTable {
	/** SQLite table name (stable identity for tests + docs). */
	readonly name: string;
	readonly table: SQLiteTable;
	/** The column that keys a row to a person (its `users.id`). */
	readonly userColumn: SQLiteColumn;
	readonly erasure: UserScopedErasure;
	/** Explicit-delete reset scopes that clear this table (empty for most). */
	readonly resets: readonly UserScopedResetScope[];
}

/**
 * THE single authoritative enumeration of the user-scoped tables that full
 * erasure and the memory/workspace resets act on — the one list that replaced
 * the two hand-maintained delete-lists (`purgeUserData` and
 * `clearMemoryAndKnowledgeForUser`) that used to shadow each other and the FK
 * cascade. Ordered children-before-parents within a scope so that filtering by a
 * reset scope yields an FK-safe delete order (e.g. `conversations` last).
 *
 * Scope note: this covers every table with a row-OWNING person key (`user_id`,
 * or `campaign_assets.uploaded_by_user_id`). A few tables carry only an
 * author-STAMP person column and are handled OUTSIDE this registry, by
 * `detachSharedContentAuthorship` (ADR-0031), so the shared row survives with
 * authorship removed: `admin_config.updated_by`,
 * `announcement_campaigns.{created_by,published_by}_user_id`, and
 * `announcement_campaign_snapshots.published_by_user_id`. They are deliberately
 * absent here and instead sit on the `NON_REGISTRY_PERSON_TABLES` allowlist in
 * `account-lifecycle.test.ts`.
 *
 * Adding a new user-scoped table? Register it here (and classify its erasure) —
 * or, if it is such an author-stamp-only case, allowlist it in that test. The
 * schema-derived completeness guard fails until one of the two happens.
 */
export const USER_SCOPED_TABLES: readonly UserScopedTable[] = [
	// Private review work expires on either reset and cascades through
	// session → Memory account → user. The ordinary archive does not read it.
	{
		name: "memory_quarantine_drafts",
		table: memoryQuarantineDrafts,
		userColumn: memoryQuarantineDrafts.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_quarantine_sessions",
		table: memoryQuarantineSessions,
		userColumn: memoryQuarantineSessions.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	// The Memory page's Overview: text written from the person's entries, gone
	// with them on either reset (its triggers also delete it on Clear Memory).
	{
		name: "memory_overviews",
		table: memoryOverviews,
		userColumn: memoryOverviews.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	// Native cleanup jobs use opaque tenant ownership and survive person erasure.
	{
		name: "memory_actions",
		table: memoryActions,
		userColumn: memoryActions.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_revocations",
		table: memoryRevocations,
		userColumn: memoryRevocations.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_source_revisions",
		table: memorySourceRevisions,
		userColumn: memorySourceRevisions.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_migration_manifests",
		table: memoryMigrationManifests,
		userColumn: memoryMigrationManifests.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_banks",
		table: memoryBanks,
		userColumn: memoryBanks.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_accounts",
		table: memoryAccounts,
		userColumn: memoryAccounts.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		// The lane belongs to the account, not to what it remembers: a reset keeps
		// it, and an operator's pause with it.
		name: "memory_worker_lanes",
		table: memoryWorkerLanes,
		userColumn: memoryWorkerLanes.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_control_intervals",
		table: memoryControlIntervals,
		userColumn: memoryControlIntervals.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_history_choices",
		table: memoryHistoryChoices,
		userColumn: memoryHistoryChoices.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_delivery_jobs",
		table: memoryDeliveryJobs,
		userColumn: memoryDeliveryJobs.userId,
		erasure: "explicit",
		resets: ["memory", "workspace"],
	},
	// --- Memory + task/context derived state (memory-scope + workspace-scope) ---
	{
		name: "task_state_evidence_links",
		table: taskStateEvidenceLinks,
		userColumn: taskStateEvidenceLinks.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "task_checkpoints",
		table: taskCheckpoints,
		userColumn: taskCheckpoints.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "conversation_task_states",
		table: conversationTaskStates,
		userColumn: conversationTaskStates.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_events",
		table: memoryEvents,
		userColumn: memoryEvents.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "semantic_embeddings",
		table: semanticEmbeddings,
		userColumn: semanticEmbeddings.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "conversation_working_set_items",
		table: conversationWorkingSetItems,
		userColumn: conversationWorkingSetItems.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "conversation_context_status",
		table: conversationContextStatus,
		userColumn: conversationContextStatus.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	// --- Memory-only (the durable Memory V2 profile + review substrate) ---
	{
		name: "memory_projection_state",
		table: memoryProjectionState,
		userColumn: memoryProjectionState.userId,
		erasure: "cascade",
		resets: ["memory"],
	},
	{
		name: "memory_review_items",
		table: memoryReviewItems,
		userColumn: memoryReviewItems.userId,
		erasure: "cascade",
		resets: ["memory"],
	},
	{
		name: "memory_dirty_ledger",
		table: memoryDirtyLedger,
		userColumn: memoryDirtyLedger.userId,
		erasure: "cascade",
		resets: ["memory"],
	},
	{
		name: "memory_rework_telemetry",
		table: memoryReworkTelemetry,
		userColumn: memoryReworkTelemetry.userId,
		erasure: "cascade",
		resets: ["memory"],
	},
	{
		name: "conversation_summaries",
		table: conversationSummaries,
		userColumn: conversationSummaries.userId,
		erasure: "cascade",
		resets: ["memory"],
	},
	// --- Workspace-only (chats + their sidecars, kept by Clear Memory) ---
	{
		name: "sessions",
		table: sessions,
		userColumn: sessions.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		name: "browser_push_subscriptions",
		table: browserPushSubscriptions,
		userColumn: browserPushSubscriptions.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		name: "chat_generated_files",
		table: chatGeneratedFiles,
		userColumn: chatGeneratedFiles.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		name: "conversation_drafts",
		table: conversationDrafts,
		userColumn: conversationDrafts.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	// The artifact family's history and threads (Feature 2). Workspace-scoped
	// only, deliberately NOT memory-scoped: Clear Memory keeps `generated_output`
	// artifacts (`clearMemoryAndKnowledgeForUser` deletes every other type), and
	// a memory entry here would strip the history and comments from an artifact
	// that survives. The artifacts Clear Memory DOES delete take their rows with
	// them through the `artifact_id` cascade. Both are children of `artifacts`
	// (not a workspace-scope table — `purgeUserData` hard-deletes it first) and
	// of `users`, so any position before `conversations` is FK-safe.
	//
	// `artifact_kv` is deliberately absent: it has no person column (a
	// key-value row is keyed to its artifact alone), so the schema-derived
	// completeness guard does not ask for it, and every path that removes an
	// artifact — erasure, both resets, conversation delete — takes its
	// key-value rows through the same `artifact_id` cascade.
	{
		name: "artifact_comments",
		table: artifactComments,
		userColumn: artifactComments.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		name: "artifact_versions",
		table: artifactVersions,
		userColumn: artifactVersions.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		// Which library documents a project knows about. A link row is a child of
		// BOTH the project and the document, so it goes before `projects` in the
		// workspace-scope delete order and cannot outlive either side.
		name: "project_knowledge_links",
		table: projectKnowledgeLinks,
		userColumn: projectKnowledgeLinks.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		name: "projects",
		table: projects,
		userColumn: projects.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	{
		// Deleting a conversation cascades a large subtree (messages, forks,
		// context-compression snapshots, watermarks, drafts, task states, …), so
		// it MUST come last in the workspace-scope delete order.
		name: "conversations",
		table: conversations,
		userColumn: conversations.userId,
		erasure: "cascade",
		resets: ["workspace"],
	},
	// --- Cascade-only user-scoped tables (no explicit reset clears them on their
	//     own; full erasure removes them via the users FK cascade) ---
	{
		name: "context_compression_snapshots",
		table: contextCompressionSnapshots,
		userColumn: contextCompressionSnapshots.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "conversation_forks",
		table: conversationForks,
		userColumn: conversationForks.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "artifacts",
		table: artifacts,
		userColumn: artifacts.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "artifact_chunks",
		table: artifactChunks,
		userColumn: artifactChunks.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "artifact_links",
		table: artifactLinks,
		userColumn: artifactLinks.userId,
		erasure: "cascade",
		resets: [],
	},
	// What a picture shows, written once for later turns (vision). It has no
	// reset scope because it belongs to its picture, not to a chat: Clear Memory
	// and Clear Workspace both hard-delete the artifact rows, and the
	// `artifact_id` cascade takes the description with them. Full erasure takes it
	// through the real `ON DELETE CASCADE` to `users.id`.
	{
		name: "image_descriptions",
		table: imageDescriptions,
		userColumn: imageDescriptions.userId,
		erasure: "cascade",
		resets: [],
	},
	// A picture's PNG on disk and the row that names it. Rows cascade with the
	// chat and with the person; the files on disk are removed by
	// `deleteImageFilesForUser` inside `purgeUserData` (Clear Workspace and
	// erasure). Clear Memory keeps chats, so it keeps their pictures.
	{
		name: "image_files",
		table: imageFiles,
		userColumn: imageFiles.userId,
		erasure: "cascade",
		resets: [],
	},
	// A card (one ask for pictures) and its takes (the image job kind's rows).
	// They belong to a chat and cascade with it and with the person; the takes
	// still running are cancelled by `quiesceUserWorkspace`, and the pictures'
	// files are removed with `deleteImageFilesForUser`.
	{
		name: "image_cards",
		table: imageCards,
		userColumn: imageCards.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "image_jobs",
		table: imageJobs,
		userColumn: imageJobs.userId,
		erasure: "cascade",
		resets: [],
	},
	// A video take (the video job kind's rows). It belongs to a chat and
	// cascades with it and with the person; the takes still running are
	// cancelled by `cancelVideoTakesForUser`, and the clip's files go with
	// `deleteImageFilesForUser`, which removes the chat's image-files directory
	// (the clip, its poster, its thumbnail and a generated GIF all live there).
	{
		name: "video_jobs",
		table: videoJobs,
		userColumn: videoJobs.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_reset_generations",
		table: memoryResetGenerations,
		userColumn: memoryResetGenerations.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "conversation_memory_watermarks",
		table: conversationMemoryWatermarks,
		userColumn: conversationMemoryWatermarks.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_consolidation_reports",
		table: memoryConsolidationReports,
		userColumn: memoryConsolidationReports.userId,
		erasure: "cascade",
		resets: ["memory", "workspace"],
	},
	{
		name: "memory_profile_items",
		table: memoryProfileItems,
		userColumn: memoryProfileItems.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_profile_item_provenance",
		table: memoryProfileItemProvenance,
		userColumn: memoryProfileItemProvenance.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "memory_review_resolutions",
		table: memoryReviewResolutions,
		userColumn: memoryReviewResolutions.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "import_jobs",
		table: importJobs,
		userColumn: importJobs.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "message_analytics",
		table: messageAnalytics,
		userColumn: messageAnalytics.userId,
		erasure: "cascade",
		resets: [],
	},
	// Analytics overhaul (backend half) — tool calls/skill use/composer
	// commands/follow-up clicks, one row per activity. Same
	// treatment as message_analytics/usage_events: historical activity
	// survives a memory/workspace reset, and only full erasure removes it
	// (via the real `ON DELETE CASCADE` to `users.id`).
	{
		name: "activity_events",
		table: activityEvents,
		userColumn: activityEvents.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "file_production_jobs",
		table: fileProductionJobs,
		userColumn: fileProductionJobs.userId,
		erasure: "cascade",
		resets: [],
	},
	// Document-extraction ledger. Like file production, the job row is
	// bookkeeping ABOUT a document rather than content of its own: it holds a
	// file name, a status and an error string, and the document itself lives in
	// `artifacts` / `chat_generated_files`. It therefore needs no reset scope of
	// its own — a job row cannot outlive the thing it describes, because both
	// `source_artifact_id` and `chat_generated_file_id` cascade, and whichever
	// reset removes the document removes the job with it. Full erasure reaches
	// it through the real `ON DELETE CASCADE` to `users.id`.
	{
		name: "document_extraction_jobs",
		table: documentExtractionJobs,
		userColumn: documentExtractionJobs.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "atlas_jobs",
		table: atlasJobs,
		userColumn: atlasJobs.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "announcement_campaign_user_states",
		table: announcementCampaignUserStates,
		userColumn: announcementCampaignUserStates.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "announcement_campaign_events",
		table: announcementCampaignEvents,
		userColumn: announcementCampaignEvents.userId,
		erasure: "cascade",
		resets: [],
	},
	// Slice 6 (first-open tours): "this kind's tour was completed/dismissed",
	// nothing about a chat. It has a real FK to `users.id`, so the cascade IS
	// the erasure mechanism, same as its campaign-family neighbors above. No
	// reset scope: a kind's tour is not conversation/knowledge state a user
	// would expect "Clear Memory" or "Clear Workspace" to touch.
	{
		name: "artifact_tour_states",
		table: artifactTourStates,
		userColumn: artifactTourStates.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "user_connections",
		table: userConnections,
		userColumn: userConnections.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "connection_pending_writes",
		table: connectionPendingWrites,
		userColumn: connectionPendingWrites.userId,
		erasure: "cascade",
		resets: [],
	},
	// "Ask me first": the questions a reply stopped to ask, with the answer and
	// what the resume needs. They belong to a chat, so they cascade with it, with
	// the asking message and with the person; no reset scope of their own, as for
	// the pending writes above (Clear Workspace deletes the chats they hang on).
	{
		name: "ask_questions",
		table: askQuestions,
		userColumn: askQuestions.userId,
		erasure: "cascade",
		resets: [],
	},
	// Read aloud: a person's own voices (Plan 3). They are account settings, like
	// the voice choice and Default speed that sit on the `users` row itself, so
	// full erasure takes them through the FK cascade and neither Clear Memory
	// nor Clear Workspace removes them.
	{
		name: "read_aloud_voices",
		table: readAloudVoices,
		userColumn: readAloudVoices.userId,
		erasure: "cascade",
		resets: [],
	},
	// --- Account security (two-step sign-in) ---
	// A factor, its one-time codes and a password-blessed sign-in attempt are
	// the account's own security state, not chat or knowledge data. Full
	// erasure takes them through the FK cascade; neither Clear Memory nor
	// Clear Workspace may turn a second factor off or leave a half-finished
	// sign-in attempt behind.
	{
		name: "sign_in_challenges",
		table: signInChallenges,
		userColumn: signInChallenges.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "user_backup_codes",
		table: userBackupCodes,
		userColumn: userBackupCodes.userId,
		erasure: "cascade",
		resets: [],
	},
	{
		name: "user_second_factors",
		table: userSecondFactors,
		userColumn: userSecondFactors.userId,
		erasure: "cascade",
		resets: [],
	},
	// --- Explicit (no FK cascade to users): analytics rollups keyed by a plain
	//     user_id text column. Full erasure deletes these itself. ---
	{
		name: "usage_events",
		table: usageEvents,
		userColumn: usageEvents.userId,
		erasure: "explicit",
		resets: [],
	},
	{
		name: "analytics_conversations",
		table: analyticsConversations,
		userColumn: analyticsConversations.userId,
		erasure: "explicit",
		resets: [],
	},
	// --- Detach (shared deployment content — reassigned, not deleted): the
	//     row-owner FK cascades, so authorship is detached BEFORE the user row is
	//     removed. See detachSharedContentAuthorship. ---
	{
		name: "campaign_assets",
		table: campaignAssets,
		userColumn: campaignAssets.uploadedByUserId,
		erasure: "detach",
		resets: [],
	},
	{
		// System-owned skill definitions are detached to the shared owner; user
		// (personal) skill definitions cascade-delete with the user row.
		name: "user_skill_definitions",
		table: userSkillDefinitions,
		userColumn: userSkillDefinitions.userId,
		erasure: "detach",
		resets: [],
	},
];

/** User-scoped tables an explicit reset scope must delete (FK-safe order). */
export function tablesForResetScope(
	scope: UserScopedResetScope,
): readonly UserScopedTable[] {
	return USER_SCOPED_TABLES.filter((entry) => entry.resets.includes(scope));
}

/**
 * User-scoped tables full erasure must delete itself because no `users` FK
 * cascade reaches them (the analytics rollups).
 */
export function explicitErasureTables(): readonly UserScopedTable[] {
	return USER_SCOPED_TABLES.filter((entry) => entry.erasure === "explicit");
}
