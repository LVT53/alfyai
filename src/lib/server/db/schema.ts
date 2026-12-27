import { sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import {
	index,
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type {
	NormalChatCompletion,
	NormalChatStopCause,
} from "$lib/shared/normal-chat-completion";
import {
	jobAttemptColumns,
	jobAttemptIndexes,
	jobColumns,
	liveClaimIndex,
} from "../services/jobs/columns";

export const users = sqliteTable("users", {
	id: text("id").primaryKey(),
	email: text("email").notNull().unique(),
	passwordHash: text("password_hash").notNull(),
	name: text("name"),
	owntracksUser: text("owntracks_user"),
	role: text("role").notNull().default("user"),
	preferredModel: text("preferred_model").notNull().default("model1"),
	modelPreferenceMode: text("model_preference_mode"),
	translationEnabled: integer("translation_enabled").notNull().default(0),
	theme: text("theme").notNull().default("system"),
	titleLanguage: text("title_language").notNull().default("auto"),
	uiLanguage: text("ui_language").notNull().default("en"),
	// The person's IANA time zone ("Europe/Budapest"): saved by the browser that
	// detects it, changed in Settings, and told to the model as their local
	// clock (normal-chat-context.ts's buildTimeContextLine). NULL until a
	// browser has saved one; the model is then given the server's date and told
	// the zone is unknown. Every write goes through shared/time-zone.ts's
	// isValidTimeZone.
	timeZone: text("time_zone"),
	preferredPersonalityId: text("preferred_personality_id"),
	avatarId: integer("avatar_id"),
	profilePicture: text("profile_picture"),
	sidebarProjectsExpanded: integer("sidebar_projects_expanded", {
		mode: "boolean",
	})
		.notNull()
		.default(true),
	sidebarChatsExpanded: integer("sidebar_chats_expanded", { mode: "boolean" })
		.notNull()
		.default(true),
	// When false, the memory pipeline (judge intake + consolidation) skips this
	// user entirely: existing facts are kept but no new ones are formed.
	memoryEnabled: integer("memory_enabled", { mode: "boolean" })
		.notNull()
		.default(true),
	// The permanent tester rule: true keeps every migration of existing Memory
	// data (the label migration, the operator tools) away from this account.
	// Set once for the tester's address by migration 141 and read by id through
	// memoryMigrationGuard (memory-profile/migration-guard.ts) only. Ordinary
	// operation (delivery, curation, recall) never reads it.
	memoryMigrationExcluded: integer("memory_migration_excluded", {
		mode: "boolean",
	})
		.notNull()
		.default(false),
	// "Pictures and videos" (Settings > Profile), the person's own switch. When
	// false, that person's turns are not offered make_image or make_video, and
	// the turn guidance tells the model it is switched off and where to switch
	// it on (images/picture-making.ts). Pictures and videos already made stay
	// viewable; attaching photos and the model seeing them are separate.
	picturesAndVideosEnabled: integer("pictures_and_videos_enabled", {
		mode: "boolean",
	})
		.notNull()
		.default(true),
	// "Send with Enter" (Settings > Profile, Preferences), the person's own
	// switch for the message box's keys. Off, Enter writes a new line and
	// Ctrl/Cmd+Enter sends, the keys every account had before the switch; on,
	// Enter sends and Shift+Enter writes the new line. A touch-only screen keeps
	// Enter for new lines either way (components/chat/composer-keys.ts). The
	// shell hands it to the browser's `sendWithEnter` store (app-shell.ts).
	sendWithEnter: integer("send_with_enter", { mode: "boolean" })
		.notNull()
		.default(false),
	// True once the user has acknowledged the "connector data is sent to a
	// third-party cloud model" warning at least once (Option C in the
	// connections locality guard). Sticky — never reset back to false.
	connectionCloudAck: integer("connection_cloud_ack", { mode: "boolean" })
		.notNull()
		.default(false),
	// Drizzle enables private processing for new accounts. Existing accounts
	// keep their stored choice, including the legacy false default.
	connectionLocalDistill: integer("connection_local_distill", {
		mode: "boolean",
	})
		.notNull()
		.$defaultFn(() => true),
	// Free-text standing guidance the user typed, followed in every chat
	// (hence the system message, not the turn packet). NULL and '' are the
	// same stored state: the settings API normalises whitespace-only input to
	// NULL. Capped at INSTRUCTIONS_MAX_CHARS code points by
	// src/lib/shared/instructions.ts, checked in the dialog and on the server
	// through the same function.
	personalInstructions: text("personal_instructions"),
	// An admin exempted this person from the explicit-picture filter (Users
	// pane). False for everyone by default: the filter is on unless an admin
	// turns it off for the install (IMAGE_EXPLICIT_FILTER_ENABLED) or here.
	explicitPictureFilterExempt: integer("explicit_picture_filter_exempt", {
		mode: "boolean",
	})
		.notNull()
		.default(false),
	// When set, the home-screen "memories need review" notice is hidden until a
	// newer open review item appears (created after this timestamp). Null means
	// never dismissed. See home-summary.ts.
	homeMemoryReviewDismissedAt: integer("home_memory_review_dismissed_at", {
		mode: "timestamp",
	}),
	// Read aloud (spec §6.5): the voice each language reads with, as a built-in
	// voice key or the id of one of this person's own voices
	// (`read_aloud_voices`); NULL means the language's default. A value that is
	// not the person's, not of that language or not a voice any more reads as
	// the default (services/read-aloud/personal-voices.ts).
	readAloudEnVoice: text("read_aloud_en_voice"),
	readAloudHuVoice: text("read_aloud_hu_voice"),
	// The speed every reading starts at: one of 0.75, 1, 1.25, 1.5, 1.75, 2.
	readAloudSpeed: real("read_aloud_speed").notNull().default(1),
	lastSeenAt: integer("last_seen_at", { mode: "timestamp" }),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const sessions = sqliteTable("sessions", {
	id: text("id").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => users.id, { onDelete: "cascade" }),
	expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
});

/**
 * A person's second factors. Version 1 writes only `kind = "totp"`; the
 * column (and the nullable label) is what a passkey will use later without a
 * second table. `secret_*` is the TOTP secret through the connector vault
 * (`services/connections/vault.ts`), so the database alone cannot mint codes.
 *
 * `last_used_step` is the replay guard: the step of the last accepted code.
 * `confirmed_at` is NULL while setup is incomplete (step 2 has not proved an
 * authenticator works); two-step sign-in is ON only when a confirmed factor
 * exists, so an abandoned setup asks nobody for a code.
 */
export const userSecondFactors = sqliteTable(
	"user_second_factors",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		kind: text("kind").notNull().default("totp"),
		label: text("label"),
		secretCiphertext: text("secret_ciphertext").notNull(),
		secretIv: text("secret_iv").notNull(),
		secretAuthTag: text("secret_auth_tag").notNull(),
		lastUsedStep: integer("last_used_step"),
		confirmedAt: integer("confirmed_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		// One factor of each kind per person in version 1. The service
		// replaces an unconfirmed TOTP row, and this makes a double setup
		// request unable to leave two behind.
		uniqueIndex("user_second_factors_user_kind_unique_idx").on(
			table.userId,
			table.kind,
		),
		index("user_second_factors_user_idx").on(table.userId),
	],
);

/**
 * The ten one-time codes shown once at setup. `code_hash` is HMAC-SHA256
 * under a key derived from SESSION_SECRET (`two-step/codes.ts`), so a copy of
 * this table cannot be tested against guesses. A row is spent by setting
 * `used_at`, guarded in SQL so two racing requests cannot both spend it.
 */
export const userBackupCodes = sqliteTable(
	"user_backup_codes",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		codeHash: text("code_hash").notNull(),
		usedAt: integer("used_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		uniqueIndex("user_backup_codes_code_hash_unique_idx").on(table.codeHash),
		index("user_backup_codes_user_idx").on(table.userId),
	],
);

/**
 * A correct password, waiting for its second step. The row's id is the
 * SHA-256 of the token in the `signin_attempt` cookie, so the database holds
 * no value anyone could present. It expires after five minutes and is
 * deleted after five wrong codes; only a consumed attempt creates a session.
 */
export const signInChallenges = sqliteTable(
	"sign_in_challenges",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		rememberMe: integer("remember_me", { mode: "boolean" })
			.notNull()
			.default(false),
		attempts: integer("attempts").notNull().default(0),
		expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		index("sign_in_challenges_user_idx").on(table.userId),
		index("sign_in_challenges_expires_idx").on(table.expiresAt),
	],
);

export const browserPushSubscriptions = sqliteTable(
	"browser_push_subscriptions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		endpoint: text("endpoint").notNull(),
		p256dh: text("p256dh").notNull(),
		auth: text("auth").notNull(),
		userAgent: text("user_agent"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		lastFailureAt: integer("last_failure_at", { mode: "timestamp" }),
	},
	(table) => [
		uniqueIndex("browser_push_subscriptions_endpoint_unique_idx").on(
			table.endpoint,
		),
		index("browser_push_subscriptions_user_updated_idx").on(
			table.userId,
			table.updatedAt,
		),
	],
);

export const conversations = sqliteTable(
	"conversations",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		projectId: text("project_id"),
		status: text("status").notNull().default("open"),
		sealedAt: integer("sealed_at", { mode: "timestamp" }),
		sidebarPinned: integer("sidebar_pinned", { mode: "boolean" })
			.notNull()
			.default(false),
		// Incognito: when true, this conversation is never fed to the memory
		// pipeline (no judge intake, excluded from the nightly sweep).
		memoryIncognito: integer("memory_incognito", { mode: "boolean" })
			.notNull()
			.default(false),
		sidebarSortOrder: integer("sidebar_sort_order"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userStatusIdx: index("conversations_user_status_idx").on(
			table.userId,
			table.status,
			table.updatedAt,
		),
		userSidebarIdx: index("conversations_user_sidebar_idx").on(
			table.userId,
			table.sidebarPinned,
			table.sidebarSortOrder,
		),
	}),
);

export const conversationSummaries = sqliteTable(
	"conversation_summaries",
	{
		conversationId: text("conversation_id")
			.primaryKey()
			.references(() => conversations.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		summary: text("summary").notNull(),
		source: text("source").notNull().default("deterministic"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userUpdatedIdx: index("conversation_summaries_user_updated_idx").on(
			table.userId,
			table.updatedAt,
		),
	}),
);

export const messages = sqliteTable(
	"messages",
	{
		id: text("id").primaryKey(),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		messageSequence: integer("message_sequence"),
		role: text("role").notNull(),
		content: text("content").notNull(),
		thinking: text("thinking"),
		toolCalls: text("tool_calls"),
		metadataJson: text("metadata_json"),
		importSource: text("import_source"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		conversationSequenceUniqueIdx: uniqueIndex(
			"messages_conversation_sequence_unique_idx",
		)
			.on(table.conversationId, table.messageSequence)
			.where(sql`${table.messageSequence} IS NOT NULL`),
		conversationOrderIdx: index("messages_conversation_order_idx").on(
			table.conversationId,
			table.messageSequence,
			table.createdAt,
		),
		// The home screen's weekly bars count the user's OWN messages over a
		// trailing twelve-week window, per conversation. `conversationOrderIdx`
		// leads with the same column but puts `message_sequence` second, so the
		// role filter and the date range both fell out of the index; this one
		// makes the whole predicate an index range.
		conversationRoleCreatedIdx: index(
			"messages_conversation_role_created_idx",
		).on(table.conversationId, table.role, table.createdAt),
	}),
);

export const contextCompressionSnapshots = sqliteTable(
	"context_compression_snapshots",
	{
		id: text("id").primaryKey(),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		trigger: text("trigger").notNull(),
		status: text("status").notNull().default("running"),
		modelId: text("model_id").notNull(),
		sourceStartMessageId: text("source_start_message_id")
			.notNull()
			.references(() => messages.id, { onDelete: "cascade" }),
		sourceEndMessageId: text("source_end_message_id")
			.notNull()
			.references(() => messages.id, { onDelete: "cascade" }),
		sourceStartMessageSequence: integer(
			"source_start_message_sequence",
		).notNull(),
		sourceEndMessageSequence: integer("source_end_message_sequence").notNull(),
		snapshotJson: text("snapshot_json").notNull().default("{}"),
		sourceCoverageJson: text("source_coverage_json").notNull().default("{}"),
		sourceRefsJson: text("source_refs_json").notNull().default("[]"),
		estimatedTokens: integer("estimated_tokens").notNull().default(0),
		sourceTokenEstimate: integer("source_token_estimate").notNull().default(0),
		failureReason: text("failure_reason"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		conversationCreatedIdx: index(
			"context_compression_snapshots_conversation_created_idx",
		).on(table.conversationId, table.createdAt),
		conversationStatusIdx: index(
			"context_compression_snapshots_conversation_status_idx",
		).on(table.conversationId, table.status, table.updatedAt),
		conversationSourceEndIdx: index(
			"context_compression_snapshots_conversation_source_end_idx",
		).on(table.conversationId, table.sourceEndMessageSequence),
		userConversationIdx: index(
			"context_compression_snapshots_user_conversation_idx",
		).on(table.userId, table.conversationId),
	}),
);

export const conversationForks = sqliteTable(
	"conversation_forks",
	{
		id: text("id").primaryKey(),
		forkConversationId: text("fork_conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		sourceConversationId: text("source_conversation_id").references(
			() => conversations.id,
			{
				onDelete: "set null",
			},
		),
		sourceConversationIdSnapshot: text(
			"source_conversation_id_snapshot",
		).notNull(),
		sourceAssistantMessageId: text("source_assistant_message_id").references(
			() => messages.id,
			{
				onDelete: "set null",
			},
		),
		sourceAssistantMessageIdSnapshot: text(
			"source_assistant_message_id_snapshot",
		).notNull(),
		copiedForkPointMessageId: text("copied_fork_point_message_id")
			.notNull()
			.references(() => messages.id, { onDelete: "cascade" }),
		sourceTitle: text("source_title").notNull(),
		forkSequence: integer("fork_sequence").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		forkConversationUniqueIdx: uniqueIndex(
			"conversation_forks_fork_conversation_unique_idx",
		).on(table.forkConversationId),
		sourceAssistantIdx: index("conversation_forks_source_assistant_idx").on(
			table.sourceAssistantMessageIdSnapshot,
			table.forkSequence,
		),
		userSourceAssistantSequenceUniqueIdx: uniqueIndex(
			"conversation_forks_user_source_assistant_sequence_unique_idx",
		).on(
			table.userId,
			table.sourceAssistantMessageIdSnapshot,
			table.forkSequence,
		),
		sourceConversationIdx: index(
			"conversation_forks_source_conversation_idx",
		).on(table.sourceConversationIdSnapshot, table.forkSequence),
		userCreatedIdx: index("conversation_forks_user_created_idx").on(
			table.userId,
			table.createdAt,
		),
	}),
);

export const artifacts = sqliteTable(
	"artifacts",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id").references(() => conversations.id, {
			onDelete: "set null",
		}),
		type: text("type").notNull(),
		retrievalClass: text("retrieval_class").notNull().default("durable"),
		name: text("name").notNull(),
		mimeType: text("mime_type"),
		extension: text("extension"),
		sizeBytes: integer("size_bytes"),
		binaryHash: text("binary_hash"),
		storagePath: text("storage_path"),
		contentText: text("content_text"),
		summary: text("summary"),
		metadataJson: text("metadata_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userBinaryHashIdx: index("artifacts_user_binary_hash_idx").on(
			table.userId,
			table.binaryHash,
		),
		userSizeIdx: index("artifacts_user_size_idx").on(
			table.userId,
			table.sizeBytes,
		),
		// Auto-rename collision checks query (user_id, name) with a LIKE prefix;
		// without this index every collision was a full per-user artifact scan.
		userNameIdx: index("artifacts_user_name_idx").on(table.userId, table.name),
	}),
);

export const artifactChunks = sqliteTable(
	"artifact_chunks",
	{
		id: text("id").primaryKey(),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id").references(() => conversations.id, {
			onDelete: "cascade",
		}),
		chunkIndex: integer("chunk_index").notNull(),
		contentText: text("content_text").notNull(),
		tokenEstimate: integer("token_estimate").notNull().default(0),
		/**
		 * 1-based inclusive page the chunk starts on. NULL for direct-text and
		 * for every row written before structure-aware chunking existed, which
		 * is why both columns are nullable and neither is indexed: every read of
		 * them already carries `artifact_id`.
		 */
		pageStart: integer("page_start"),
		/** 1-based inclusive page the chunk ends on. NULL when pageStart is NULL. */
		pageEnd: integer("page_end"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		artifactIdx: index("artifact_chunks_artifact_idx").on(
			table.artifactId,
			table.chunkIndex,
		),
		userConversationIdx: index("artifact_chunks_user_conversation_idx").on(
			table.userId,
			table.conversationId,
		),
	}),
);

export const artifactLinks = sqliteTable("artifact_links", {
	id: text("id").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => users.id, { onDelete: "cascade" }),
	artifactId: text("artifact_id")
		.notNull()
		.references(() => artifacts.id, { onDelete: "cascade" }),
	relatedArtifactId: text("related_artifact_id").references(
		() => artifacts.id,
		{ onDelete: "cascade" },
	),
	conversationId: text("conversation_id").references(() => conversations.id, {
		onDelete: "cascade",
	}),
	messageId: text("message_id").references(() => messages.id, {
		onDelete: "cascade",
	}),
	linkType: text("link_type").notNull(),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

/**
 * What a picture shows, in a few words, written once by the model that was
 * shown it (`vision/describe.ts`), so a later turn carries the words in its
 * history instead of the pixels. Keyed by the artifact and by nothing else:
 * uploads are deduplicated per person by hash, so one artifact can appear in
 * several chats (an incognito one among them), and the description is of the
 * image alone, never of a chat. `modelName` records which model wrote it.
 * It leaves with its artifact and with its person.
 */
export const imageDescriptions = sqliteTable(
	"image_descriptions",
	{
		artifactId: text("artifact_id")
			.primaryKey()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		description: text("description").notNull(),
		modelName: text("model_name").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [index("image_descriptions_user_idx").on(table.userId)],
);

/**
 * A picture file Alfy keeps for a chat (docs/plans/image-generation, part 2):
 * the uploaded picture a change started from, a take a render produced, or a
 * marked copy the person drew on. One PNG per row on disk under
 * `data/image-files/<conversation_id>/`, with a thumbnail beside it.
 * A video take (docs/plans/ltx-video, slice 2) is one row in the same table: an
 * `<id>.mp4` with a `.poster.webp` and a `.thumb.webp` beside it, and its
 * length in `duration_ms`; a picture's `duration_ms` is null.
 * `created_at` is unix seconds, like every table. `artifact_id` is the Image
 * item the file belongs to once a take is kept, and clears (not deletes) when
 * that item goes; the file then goes with its chat. The rows leave with the
 * chat and with the person; the files on disk are removed by
 * `services/images/files.ts` (a picture) or `services/images/video-files.ts`
 * (a clip).
 */
export const imageFiles = sqliteTable(
	"image_files",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		artifactId: text("artifact_id").references(() => artifacts.id, {
			onDelete: "set null",
		}),
		role: text("role").notNull(),
		width: integer("width").notNull(),
		height: integer("height").notNull(),
		hasAlpha: integer("has_alpha").notNull().default(0),
		sizeBytes: integer("size_bytes").notNull(),
		/**
		 * A video's length in milliseconds; null for a picture. The clip's row is
		 * the only one that carries it, and the poster and thumbnail are derived
		 * paths beside `<id>.mp4`, so the table stores nothing else new.
		 */
		durationMs: integer("duration_ms"),
		storagePath: text("storage_path").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		index("image_files_conversation_created_idx").on(
			table.conversationId,
			table.createdAt,
		),
		index("image_files_artifact_idx").on(table.artifactId),
		index("image_files_user_idx").on(table.userId),
	],
);

/**
 * A card: one ask for pictures in one turn (design 5.1). It groups the takes
 * that answer it; its timestamps are unix seconds like every table's.
 * `picked_take_id` has no foreign key (the take points back at the card).
 */
export const imageCards = sqliteTable(
	"image_cards",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		turnId: text("turn_id").notNull(),
		artifactId: text("artifact_id").references(() => artifacts.id, {
			onDelete: "set null",
		}),
		title: text("title").notNull(),
		// words | photo | pictures | change
		madeFrom: text("made_from").notNull(),
		sourceCount: integer("source_count").notNull().default(0),
		pickedTakeId: text("picked_take_id"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		index("image_cards_conversation_created_idx").on(
			table.conversationId,
			table.createdAt,
		),
	],
);

/**
 * A take: one render of a card, a job of the image kind on the job engine
 * (services/jobs). The engine's lifecycle columns come from `jobColumns`;
 * everything below is the image kind's own. `held_until` and `phase_at` are
 * milliseconds (a take's own clock for display); every `mode: "timestamp"`
 * column is unix seconds.
 */
export const imageJobs = sqliteTable(
	"image_jobs",
	{
		...jobColumns({ userId: () => users.id }),
		cardId: text("card_id")
			.notNull()
			.references(() => imageCards.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		toolCallId: text("tool_call_id"),
		// turn | retry | auto_retry | another (auto_retry: the server's own held
		// retry of a clear miss, folded into its first take's slot on the card)
		origin: text("origin").notNull(),
		retryOf: text("retry_of"),
		requestJson: text("request_json").notNull(),
		seed: integer("seed").notNull(),
		heldUntil: integer("held_until"),
		hidden: integer("hidden").notNull().default(0),
		phaseAt: integer("phase_at"),
		queueAhead: integer("queue_ahead"),
		progressPercent: integer("progress_percent"),
		// Milliseconds: when the take is expected to be done (`take-eta.ts`); it
		// only ever moves earlier. The older `eta_seconds` column is unused.
		etaAt: integer("eta_at"),
		resultFileId: text("result_file_id").references(() => imageFiles.id, {
			onDelete: "set null",
		}),
		measuresJson: text("measures_json"),
		retried: integer("retried").notNull().default(0),
		versionNumber: integer("version_number"),
		// 1 = a cancel may interrupt our own running prompt (the card's Stop);
		// 0 = it may only delete a pending one (the composer's Stop).
		cancelInterrupt: integer("cancel_interrupt").notNull().default(1),
	},
	(table) => [
		liveClaimIndex("image_jobs_live_claim_idx", table),
		index("image_jobs_card_created_idx").on(table.cardId, table.createdAt),
	],
);

export const imageJobAttempts = sqliteTable(
	"image_job_attempts",
	{
		...jobAttemptColumns({ jobId: () => imageJobs.id }),
	},
	(table) => ({ ...jobAttemptIndexes("image_job_attempts", table) }),
);

/**
 * A video take: one render of a clip (docs/plans/ltx-video, slice 4), a job of
 * the `video` kind on the job engine (services/jobs). Its own table, not a
 * flag on `image_jobs`: the video kind has its own engine, its own limits (one
 * at a time, because LTX and H3 cannot be resident together) and its own
 * deadline. The engine's lifecycle columns come from `jobColumns`; everything
 * below is the video kind's own. `phase_at` is milliseconds (the take's own
 * clock for display); every `mode: "timestamp"` column is unix seconds.
 *
 * There is no card here: a take makes a `video` artifact, or appends a version
 * to the one `artifact_id` names. `checkpoint_json` holds the prompt being
 * rendered and, once finished, its saved clip, so a restart follows a prompt
 * instead of rendering it again.
 */
export const videoJobs = sqliteTable(
	"video_jobs",
	{
		...jobColumns({ userId: () => users.id }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		artifactId: text("artifact_id").references(() => artifacts.id, {
			onDelete: "set null",
		}),
		/**
		 * The Video item this take CREATED, written in the engine's fenced write
		 * as soon as the item exists and before the take settles. A worker lost
		 * between creating the item and settling would otherwise make a second
		 * item on its retry; the retry appends to this id instead. No foreign key
		 * on purpose: an item the person deletes mid-take must read as gone
		 * (`video_item_deleted`), not be recreated from a nulled reference.
		 */
		createdArtifactId: text("created_artifact_id"),
		toolCallId: text("tool_call_id"),
		// turn | retry | another
		origin: text("origin").notNull(),
		retryOf: text("retry_of"),
		requestJson: text("request_json").notNull(),
		seed: integer("seed").notNull(),
		phaseAt: integer("phase_at"),
		queueAhead: integer("queue_ahead"),
		progressPercent: integer("progress_percent"),
		// Milliseconds: when the take is expected to be done (`take-eta.ts`); it
		// only ever moves earlier. The older `eta_seconds` column is unused.
		etaAt: integer("eta_at"),
		resultFileId: text("result_file_id").references(() => imageFiles.id, {
			onDelete: "set null",
		}),
		// 1 = a cancel may interrupt our own running prompt (the card's Stop);
		// 0 = it may only delete a pending one (the composer's Stop).
		cancelInterrupt: integer("cancel_interrupt").notNull().default(1),
	},
	(table) => [
		liveClaimIndex("video_jobs_live_claim_idx", table),
		index("video_jobs_conversation_created_idx").on(
			table.conversationId,
			table.createdAt,
		),
	],
);

export const videoJobAttempts = sqliteTable(
	"video_job_attempts",
	{
		...jobAttemptColumns({ jobId: () => videoJobs.id }),
	},
	(table) => ({ ...jobAttemptIndexes("video_job_attempts", table) }),
);

/**
 * One saved state of an artifact-family row (Feature 2, ADR-0066): the whole
 * serialised artifact at that point, who made it, and a one-line summary.
 * `versionNumber` is the ordering authority — `createdAt` is second-resolution,
 * so two versions in the same second would be order-ambiguous by time — and
 * the unique index makes a doubled number a constraint violation.
 */
export const artifactVersions = sqliteTable(
	"artifact_versions",
	{
		id: text("id").primaryKey(),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		versionNumber: integer("version_number").notNull(),
		author: text("author").notNull(),
		summary: text("summary").notNull(),
		body: text("body").notNull(),
		bodyHash: text("body_hash").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		/**
		 * A typing burst's FIRST save. `createdAt` moves with every coalesced save
		 * (ruling 47), so this is the only record of when a burst began; NULL on
		 * rows written before the column existed.
		 */
		startedAt: integer("started_at", { mode: "timestamp" }),
		/** The reader's name for this version (<= 60 chars), or NULL. A named version is never coalesced into. */
		label: text("label"),
	},
	(table) => [
		uniqueIndex("artifact_versions_number_unique_idx").on(
			table.artifactId,
			table.versionNumber,
		),
		index("artifact_versions_artifact_idx").on(
			table.artifactId,
			table.createdAt,
		),
	],
);

/**
 * One comment thread entry on an artifact. A root comment carries an anchor
 * (`text` / `node` / `point`, see `src/lib/shared/artifacts/anchor.ts`); a
 * reply carries `parentId` and a NULL anchor — it is anchored to its parent.
 * `anchorJson` is nullable so an anchor that no longer parses survives as an
 * orphan rather than being dropped or faked.
 */
export const artifactComments = sqliteTable(
	"artifact_comments",
	{
		id: text("id").primaryKey(),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		parentId: text("parent_id").references(
			(): AnySQLiteColumn => artifactComments.id,
			{ onDelete: "cascade" },
		),
		anchorJson: text("anchor_json"),
		author: text("author").notNull(),
		body: text("body").notNull(),
		status: text("status").notNull().default("open"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		index("artifact_comments_artifact_idx").on(
			table.artifactId,
			table.createdAt,
		),
	],
);

/**
 * An App's stored state (`window.alfy.storage`), one row per key.
 *
 * A surrogate `id` with the (artifact, key) pair unique — the house idiom; this
 * schema declares no composite primary key anywhere.
 */
export const artifactKv = sqliteTable(
	"artifact_kv",
	{
		id: text("id").primaryKey(),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		key: text("key").notNull(),
		valueJson: text("value_json").notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		uniqueIndex("artifact_kv_artifact_key_unique_idx").on(
			table.artifactId,
			table.key,
		),
		// No user column on purpose: a key-value row is reachable only through
		// a scoped read of its artifact. See services/artifacts/kv.ts and the
		// containment guard's key-value rule.
	],
);

export const conversationContextStatus = sqliteTable(
	"conversation_context_status",
	{
		conversationId: text("conversation_id")
			.primaryKey()
			.references(() => conversations.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		estimatedTokens: integer("estimated_tokens").notNull().default(0),
		// Best-known prompt size for the last completed turn: the provider's
		// reported input tokens when available, otherwise a system-prompt +
		// packet + tool-schema estimate (see chat-turn/context-usage.ts).
		promptTokens: integer("prompt_tokens").notNull().default(0),
		promptTokensSource: text("prompt_tokens_source")
			.notNull()
			.default("estimated"),
		roomParts: text("room_parts", { mode: "json" }).$type<
			Pick<
				import("$lib/server/services/knowledge/context-types").ConversationContextStatus,
				"parts" | "summedMessageCount"
			>
		>(),
		maxContextTokens: integer("max_context_tokens").notNull().default(262144),
		thresholdTokens: integer("threshold_tokens").notNull().default(209715),
		// 0.9 x 262144 — matches DEFAULT_TARGET_CONSTRUCTED_CONTEXT_RATIO.
		targetTokens: integer("target_tokens").notNull().default(235929),
		compactionApplied: integer("compaction_applied").notNull().default(0),
		compactionMode: text("compaction_mode").notNull().default("none"),
		routingStage: text("routing_stage").notNull().default("deterministic"),
		routingConfidence: integer("routing_confidence").notNull().default(0),
		verificationStatus: text("verification_status")
			.notNull()
			.default("skipped"),
		layersUsedJson: text("layers_used_json"),
		workingSetCount: integer("working_set_count").notNull().default(0),
		workingSetArtifactIdsJson: text("working_set_artifact_ids_json"),
		workingSetApplied: integer("working_set_applied").notNull().default(0),
		taskStateApplied: integer("task_state_applied").notNull().default(0),
		promptArtifactCount: integer("prompt_artifact_count").notNull().default(0),
		recentTurnCount: integer("recent_turn_count").notNull().default(0),
		summary: text("summary"),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
);

export const conversationTaskStates = sqliteTable(
	"conversation_task_states",
	{
		taskId: text("task_id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		status: text("status").notNull().default("active"),
		objective: text("objective").notNull(),
		confidence: integer("confidence").notNull().default(0),
		locked: integer("locked").notNull().default(0),
		lastConfirmedTurnMessageId: text("last_confirmed_turn_message_id"),
		constraintsJson: text("constraints_json"),
		factsToPreserveJson: text("facts_to_preserve_json"),
		decisionsJson: text("decisions_json"),
		openQuestionsJson: text("open_questions_json"),
		activeArtifactIdsJson: text("active_artifact_ids_json"),
		nextStepsJson: text("next_steps_json"),
		lastCheckpointAt: integer("last_checkpoint_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		conversationIdx: index("conversation_task_states_conversation_idx").on(
			table.conversationId,
			table.updatedAt,
		),
	}),
);

export const taskStateEvidenceLinks = sqliteTable(
	"task_state_evidence_links",
	{
		id: text("id").primaryKey(),
		taskId: text("task_id")
			.notNull()
			.references(() => conversationTaskStates.taskId, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		chunkIndex: integer("chunk_index"),
		role: text("role").notNull(),
		origin: text("origin").notNull().default("system"),
		confidence: integer("confidence").notNull().default(0),
		reason: text("reason"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		taskIdx: index("task_state_evidence_links_task_idx").on(
			table.taskId,
			table.role,
			table.updatedAt,
		),
	}),
);

export const taskCheckpoints = sqliteTable(
	"task_checkpoints",
	{
		id: text("id").primaryKey(),
		taskId: text("task_id")
			.notNull()
			.references(() => conversationTaskStates.taskId, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		checkpointType: text("checkpoint_type").notNull(),
		content: text("content").notNull(),
		sourceTurnRange: text("source_turn_range"),
		sourceEvidenceIdsJson: text("source_evidence_ids_json"),
		verificationStatus: text("verification_status")
			.notNull()
			.default("skipped"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		taskIdx: index("task_checkpoints_task_idx").on(
			table.taskId,
			table.checkpointType,
			table.updatedAt,
		),
	}),
);

export const conversationWorkingSetItems = sqliteTable(
	"conversation_working_set_items",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		artifactType: text("artifact_type").notNull(),
		score: integer("score").notNull().default(0),
		state: text("state").notNull().default("cooling"),
		reasonCodesJson: text("reason_codes_json"),
		lastActivatedAt: integer("last_activated_at", { mode: "timestamp" }),
		lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
);

export const semanticEmbeddings = sqliteTable(
	"semantic_embeddings",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		subjectType: text("subject_type").notNull(),
		subjectId: text("subject_id").notNull(),
		modelName: text("model_name").notNull(),
		sourceTextHash: text("source_text_hash").notNull(),
		dimensions: integer("dimensions").notNull().default(0),
		embeddingJson: text("embedding_json").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		subjectUniqueIdx: uniqueIndex("semantic_embeddings_subject_unique_idx").on(
			table.userId,
			table.subjectType,
			table.subjectId,
			table.modelName,
		),
		userSubjectIdx: index("semantic_embeddings_user_subject_idx").on(
			table.userId,
			table.subjectType,
			table.updatedAt,
		),
	}),
);

export const memoryEvents = sqliteTable(
	"memory_events",
	{
		id: text("id").primaryKey(),
		eventKey: text("event_key").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id").references(() => conversations.id, {
			onDelete: "set null",
		}),
		messageId: text("message_id").references(() => messages.id, {
			onDelete: "set null",
		}),
		domain: text("domain").notNull(),
		eventType: text("event_type").notNull(),
		subjectId: text("subject_id"),
		relatedId: text("related_id"),
		observedAt: integer("observed_at", { mode: "timestamp" }).notNull(),
		payloadJson: text("payload_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		eventKeyIdx: uniqueIndex("memory_events_event_key_idx").on(table.eventKey),
		userObservedIdx: index("memory_events_user_observed_idx").on(
			table.userId,
			table.domain,
			table.observedAt,
		),
		userTypeIdx: index("memory_events_user_type_idx").on(
			table.userId,
			table.eventType,
			table.observedAt,
		),
	}),
);

export const memoryResetGenerations = sqliteTable("memory_reset_generations", {
	userId: text("user_id")
		.primaryKey()
		.references(() => users.id, { onDelete: "cascade" }),
	resetGeneration: integer("reset_generation").notNull().default(0),
	advancedAt: integer("advanced_at", { mode: "timestamp" }),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const memoryProjectionState = sqliteTable(
	"memory_projection_state",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		scopeType: text("scope_type").notNull().default("global"),
		scopeId: text("scope_id").notNull().default(""),
		revision: integer("revision").notNull().default(0),
		status: text("status").notNull().default("ready"),
		lastRefreshedAt: integer("last_refreshed_at", { mode: "timestamp" }),
		metadataJson: text("metadata_json").notNull().default("{}"),
		personaSummaryText: text("persona_summary_text"),
		personaSummaryLinksJson: text("persona_summary_links_json")
			.notNull()
			.default("[]"),
		personaSummaryUpdatedAt: integer("persona_summary_updated_at", {
			mode: "timestamp",
		}),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userGenerationScopeIdx: uniqueIndex(
			"memory_projection_state_user_generation_scope_idx",
		).on(table.userId, table.resetGeneration, table.scopeType, table.scopeId),
		userUpdatedIdx: index("memory_projection_state_user_updated_idx").on(
			table.userId,
			table.updatedAt,
		),
	}),
);

export const conversationMemoryWatermarks = sqliteTable(
	"conversation_memory_watermarks",
	{
		conversationId: text("conversation_id")
			.primaryKey()
			.references(() => conversations.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		lastJudgedSequence: integer("last_judged_sequence").notNull().default(0),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
);

export const memoryConsolidationReports = sqliteTable(
	"memory_consolidation_reports",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		status: text("status").notNull(), // "succeeded" | "failed"
		summaryText: text("summary_text").notNull(),
		actionsJson: text("actions_json").notNull().default("[]"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userCreatedIdx: index("memory_consolidation_reports_user_created_idx").on(
			table.userId,
			table.createdAt,
		),
	}),
);

export const memoryProfileItems = sqliteTable(
	"memory_profile_items",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		projectionStateId: text("projection_state_id")
			.notNull()
			.references(() => memoryProjectionState.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		itemKey: text("item_key").notNull(),
		category: text("category").notNull(),
		scopeType: text("scope_type").notNull().default("global"),
		scopeId: text("scope_id").notNull().default(""),
		statement: text("statement").notNull(),
		status: text("status").notNull().default("active"),
		revision: integer("revision").notNull().default(0),
		expiresAt: integer("expires_at", { mode: "timestamp" }),
		deletedAt: integer("deleted_at", { mode: "timestamp" }),
		suppressedAt: integer("suppressed_at", { mode: "timestamp" }),
		metadataJson: text("metadata_json").notNull().default("{}"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userGenerationStatusIdx: index(
			"memory_profile_items_user_generation_status_idx",
		).on(table.userId, table.resetGeneration, table.status, table.updatedAt),
		userGenerationItemKeyIdx: uniqueIndex(
			"memory_profile_items_user_generation_item_key_idx",
		).on(table.userId, table.resetGeneration, table.itemKey),
		userCategoryIdx: index("memory_profile_items_user_category_idx").on(
			table.userId,
			table.category,
			table.updatedAt,
		),
	}),
);

export const memoryProfileItemProvenance = sqliteTable(
	"memory_profile_item_provenance",
	{
		id: text("id").primaryKey(),
		itemId: text("item_id")
			.notNull()
			.references(() => memoryProfileItems.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		sourceType: text("source_type").notNull(),
		sourceId: text("source_id"),
		label: text("label").notNull(),
		summary: text("summary"),
		metadataJson: text("metadata_json").notNull().default("{}"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		itemCreatedIdx: index("memory_profile_item_provenance_item_created_idx").on(
			table.itemId,
			table.createdAt,
		),
		userGenerationIdx: index(
			"memory_profile_item_provenance_user_generation_idx",
		).on(table.userId, table.resetGeneration),
	}),
);

export const memoryReviewItems = sqliteTable(
	"memory_review_items",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		subjectKey: text("subject_key").notNull(),
		subjectLabel: text("subject_label").notNull(),
		question: text("question").notNull(),
		reason: text("reason").notNull(),
		status: text("status").notNull().default("open"),
		affectedItemIdsJson: text("affected_item_ids_json").notNull().default("[]"),
		evidenceJson: text("evidence_json").notNull().default("[]"),
		metadataJson: text("metadata_json").notNull().default("{}"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		resolvedAt: integer("resolved_at", { mode: "timestamp" }),
	},
	(table) => ({
		openSubjectIdx: uniqueIndex("memory_review_items_open_subject_idx")
			.on(table.userId, table.resetGeneration, table.subjectKey)
			.where(sql`${table.status} = 'open'`),
		userStatusIdx: index("memory_review_items_user_status_idx").on(
			table.userId,
			table.resetGeneration,
			table.status,
			table.updatedAt,
		),
	}),
);

export const memoryReviewResolutions = sqliteTable(
	"memory_review_resolutions",
	{
		id: text("id").primaryKey(),
		reviewItemId: text("review_item_id")
			.notNull()
			.references(() => memoryReviewItems.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		resolutionType: text("resolution_type").notNull(),
		editedStatement: text("edited_statement"),
		metadataJson: text("metadata_json").notNull().default("{}"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		reviewUniqueIdx: uniqueIndex("memory_review_resolutions_review_idx").on(
			table.reviewItemId,
		),
		userGenerationIdx: index(
			"memory_review_resolutions_user_generation_idx",
		).on(table.userId, table.resetGeneration),
	}),
);

export const memoryDirtyLedger = sqliteTable(
	"memory_dirty_ledger",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		scopeType: text("scope_type").notNull().default("global"),
		scopeId: text("scope_id").notNull().default(""),
		reason: text("reason").notNull(),
		status: text("status").notNull().default("pending"),
		count: integer("count").notNull().default(1),
		reasonMetadataJson: text("reason_metadata_json").notNull().default("{}"),
		firstMarkedAt: integer("first_marked_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		lastMarkedAt: integer("last_marked_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		claimedAt: integer("claimed_at", { mode: "timestamp" }),
		completedAt: integer("completed_at", { mode: "timestamp" }),
	},
	(table) => ({
		pendingUniqueIdx: uniqueIndex("memory_dirty_ledger_pending_unique_idx")
			.on(
				table.userId,
				table.resetGeneration,
				table.scopeType,
				table.scopeId,
				table.reason,
			)
			.where(sql`${table.status} = 'pending'`),
		userStatusIdx: index("memory_dirty_ledger_user_status_idx").on(
			table.userId,
			table.resetGeneration,
			table.status,
			table.lastMarkedAt,
		),
	}),
);

export const memoryReworkTelemetry = sqliteTable(
	"memory_rework_telemetry",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		resetGeneration: integer("reset_generation").notNull().default(0),
		eventFamily: text("event_family").notNull(),
		eventName: text("event_name").notNull(),
		category: text("category"),
		reason: text("reason"),
		status: text("status"),
		count: integer("count"),
		durationMs: integer("duration_ms"),
		subjectId: text("subject_id"),
		metadataJson: text("metadata_json").notNull().default("{}"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userFamilyCreatedIdx: index(
			"memory_rework_telemetry_user_family_created_idx",
		).on(table.userId, table.eventFamily, table.createdAt),
	}),
);

export const conversationDrafts = sqliteTable(
	"conversation_drafts",
	{
		conversationId: text("conversation_id")
			.primaryKey()
			.references(() => conversations.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		draftText: text("draft_text").notNull().default(""),
		selectedAttachmentIdsJson: text("selected_attachment_ids_json"),
		selectedLinkedSourcesJson: text("selected_linked_sources_json"),
		pendingSkillJson: text("pending_skill_json"),
		atlasMode: integer("atlas_mode", { mode: "boolean" })
			.notNull()
			.default(false),
		atlasProfile: text("atlas_profile"),
		clientAtlasTurnId: text("client_atlas_turn_id"),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userUpdatedIdx: index("conversation_drafts_user_updated_idx").on(
			table.userId,
			table.updatedAt,
		),
	}),
);

export const adminConfig = sqliteTable("admin_config", {
	key: text("key").primaryKey(),
	value: text("value").notNull(),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedBy: text("updated_by").notNull(),
});

export const userSkillDefinitions = sqliteTable(
	"user_skill_definitions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		ownership: text("ownership").notNull().default("user"),
		skillKind: text("skill_kind").notNull().default("user_skill"),
		baseSkillId: text("base_skill_id"),
		baseSkillVersion: integer("base_skill_version"),
		displayName: text("display_name").notNull(),
		description: text("description").notNull().default(""),
		instructions: text("instructions").notNull(),
		activationExamplesJson: text("activation_examples_json")
			.notNull()
			.default("[]"),
		resourceMetadataJson: text("resource_metadata_json"),
		enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
		published: integer("published", { mode: "boolean" })
			.notNull()
			.default(false),
		durationPolicy: text("duration_policy").notNull().default("next_message"),
		questionPolicy: text("question_policy").notNull().default("none"),
		notesPolicy: text("notes_policy").notNull().default("none"),
		sourceScope: text("source_scope").notNull().default("current_conversation"),
		creationSource: text("creation_source").notNull().default("user_created"),
		version: integer("version").notNull().default(1),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userUpdatedIdx: index("user_skill_definitions_user_updated_idx").on(
			table.userId,
			table.updatedAt,
		),
		userNameIdx: index("user_skill_definitions_user_name_idx").on(
			table.userId,
			table.displayName,
		),
		skillKindIdx: index("user_skill_definitions_skill_kind_idx").on(
			table.skillKind,
		),
		baseSkillIdx: index("user_skill_definitions_base_skill_idx").on(
			table.baseSkillId,
		),
		userEnabledIdx: index("user_skill_definitions_user_enabled_idx").on(
			table.userId,
			table.enabled,
			table.displayName,
		),
	}),
);

export const providers = sqliteTable("providers", {
	id: text("id").primaryKey(),
	name: text("name").notNull().unique(),
	displayName: text("display_name").notNull(),
	baseUrl: text("base_url").notNull(),
	apiKeyEncrypted: text("api_key_encrypted").notNull(),
	apiKeyIv: text("api_key_iv").notNull(),
	iconAssetId: text("icon_asset_id").references(
		(): AnySQLiteColumn => campaignAssets.id,
		{ onDelete: "set null" },
	),
	processingRegionCode: text("processing_region_code"),
	privacyPolicyUrl: text("privacy_policy_url"),
	keepsNoData: integer("keeps_no_data", { mode: "boolean" })
		.notNull()
		.default(false),
	rateLimitFallbackEnabled: integer("rate_limit_fallback_enabled")
		.notNull()
		.default(0),
	rateLimitFallbackBaseUrl: text("rate_limit_fallback_base_url"),
	rateLimitFallbackApiKeyEncrypted: text(
		"rate_limit_fallback_api_key_encrypted",
	),
	rateLimitFallbackApiKeyIv: text("rate_limit_fallback_api_key_iv"),
	rateLimitFallbackModelName: text("rate_limit_fallback_model_name"),
	rateLimitFallbackTimeoutMs: integer("rate_limit_fallback_timeout_ms")
		.notNull()
		.default(10000),
	sortOrder: integer("sort_order").notNull().default(0),
	enabled: integer("enabled").notNull().default(1),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const providerModels = sqliteTable(
	"provider_models",
	{
		id: text("id").primaryKey(),
		providerId: text("provider_id")
			.notNull()
			.references(() => providers.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		displayName: text("display_name").notNull(),
		iconAssetId: text("icon_asset_id").references(
			(): AnySQLiteColumn => campaignAssets.id,
			{ onDelete: "set null" },
		),
		guideNoteEn: text("guide_note_en"),
		guideNoteHu: text("guide_note_hu"),
		guideBadge: text("guide_badge", { enum: ["intelligent", "simple"] }),
		guideNoCost: integer("guide_no_cost").notNull().default(0),
		estimatedTokensPerSecond: integer("estimated_tokens_per_second"),
		fallbackProviderModelId: text("fallback_provider_model_id").references(
			(): AnySQLiteColumn => providerModels.id,
			{ onDelete: "set null" },
		),
		maxModelContext: integer("max_model_context"),
		compactionUiThreshold: integer("compaction_ui_threshold"),
		targetConstructedContext: integer("target_constructed_context"),
		maxMessageLength: integer("max_message_length"),
		maxTokens: integer("max_tokens"),
		reasoningEffort: text("reasoning_effort", {
			enum: ["none", "minimal", "low", "medium", "high", "max", "xhigh"],
		}),
		thinkingType: text("thinking_type", { enum: ["enabled", "disabled"] }),
		aliasesJson: text("aliases_json").notNull().default("[]"),
		capabilitiesJson: text("capabilities_json").notNull().default("{}"),
		inputUsdMicrosPer1m: integer("input_usd_micros_per_1m")
			.notNull()
			.default(0),
		cachedInputUsdMicrosPer1m: integer("cached_input_usd_micros_per_1m")
			.notNull()
			.default(0),
		cacheHitUsdMicrosPer1m: integer("cache_hit_usd_micros_per_1m")
			.notNull()
			.default(0),
		cacheMissUsdMicrosPer1m: integer("cache_miss_usd_micros_per_1m")
			.notNull()
			.default(0),
		outputUsdMicrosPer1m: integer("output_usd_micros_per_1m")
			.notNull()
			.default(0),
		enabled: integer("enabled").notNull().default(1),
		sortOrder: integer("sort_order").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		providerModelUniqueIdx: uniqueIndex(
			"provider_models_provider_id_name_unique",
		).on(table.providerId, table.name),
	}),
);

// Optional per-provider-model schedule of price windows that OVERRIDE the flat
// provider_models rates while active (DeepSeek-style peak/off-peak). Windows are
// defined in UTC; a null rate column inherits the base rate. When no window is
// active the flat rates apply. See resolveEffectivePriceRule in analytics.ts.
export const providerModelPriceWindows = sqliteTable(
	"provider_model_price_windows",
	{
		id: text("id").primaryKey(),
		providerModelId: text("provider_model_id")
			.notNull()
			.references(() => providerModels.id, { onDelete: "cascade" }),
		label: text("label").notNull(),
		// Subset of 0..6 (0=Sunday, UTC) the window applies to; "0123456" = every day.
		daysOfWeek: text("days_of_week").notNull().default("0123456"),
		// Minutes from UTC midnight. start is inclusive (0..1439), end is exclusive
		// (0..1440); when end <= start the window wraps past midnight into next day.
		startMinute: integer("start_minute").notNull(),
		endMinute: integer("end_minute").notNull(),
		inputUsdMicrosPer1m: integer("input_usd_micros_per_1m"),
		cachedInputUsdMicrosPer1m: integer("cached_input_usd_micros_per_1m"),
		cacheHitUsdMicrosPer1m: integer("cache_hit_usd_micros_per_1m"),
		cacheMissUsdMicrosPer1m: integer("cache_miss_usd_micros_per_1m"),
		outputUsdMicrosPer1m: integer("output_usd_micros_per_1m"),
		enabled: integer("enabled").notNull().default(1),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		providerModelIdx: index("provider_model_price_windows_model_idx").on(
			table.providerModelId,
		),
	}),
);

export const importJobs = sqliteTable(
	"import_jobs",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		status: text("status").notNull().default("pending"),
		totalConversations: integer("total_conversations").notNull().default(0),
		processedConversations: integer("processed_conversations")
			.notNull()
			.default(0),
		errorLog: text("error_log"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userStatusIdx: index("import_jobs_user_status_idx").on(
			table.userId,
			table.status,
			table.updatedAt,
		),
	}),
);

export const projects = sqliteTable(
	"projects",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		color: text("color"),
		// Standing guidance for every chat in the project (Workspaces feature 1,
		// Slice D). It lives on the project row rather than in a side table so
		// deleting the project takes it with it, and it is never listed: the
		// sidebar/shell payloads carry only the derived `hasInstructions` flag.
		instructions: text("instructions"),
		sidebarPinned: integer("sidebar_pinned", { mode: "boolean" })
			.notNull()
			.default(false),
		sortOrder: integer("sort_order").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userSidebarIdx: index("projects_user_sidebar_idx").on(
			table.userId,
			table.sidebarPinned,
			table.sortOrder,
		),
	}),
);

/**
 * A library document a project knows about (Workspaces feature 1, Slice E).
 *
 * Deliberately NOT `artifact_links`: that table's `conversation_id` and
 * `message_id` are the whole point of its shape and every read of it filters on
 * them, and a project link has neither. A `project_id` column on `artifacts`
 * was rejected too — one document may be linked to several projects, and
 * `artifacts` stays project-agnostic.
 *
 * A link is a link: inserting one copies nothing, and deleting one deletes
 * nothing but the row. Both foreign keys cascade, so deleting either the
 * project or the document takes the row with it and no dangling link survives.
 */
export const projectKnowledgeLinks = sqliteTable(
	"project_knowledge_links",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		projectId: text("project_id")
			.notNull()
			.references(() => projects.id, { onDelete: "cascade" }),
		artifactId: text("artifact_id")
			.notNull()
			.references(() => artifacts.id, { onDelete: "cascade" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		projectArtifactUnique: uniqueIndex(
			"project_knowledge_links_project_artifact_unique",
		).on(table.projectId, table.artifactId),
		userProjectIdx: index("project_knowledge_links_user_project_idx").on(
			table.userId,
			table.projectId,
		),
	}),
);

// One searched picture selected in the final reply, independent of browser visits.
export const imageSearchDisplays = sqliteTable(
	"image_search_displays",
	{
		messageId: text("message_id")
			.notNull()
			.references(() => messages.id, { onDelete: "cascade" }),
		imageKey: text("image_key").notNull(),
		month: text("month").notNull(),
		outcome: text("outcome", { enum: ["loaded", "failed"] }),
	},
	(table) => [
		primaryKey({ columns: [table.messageId, table.imageKey] }),
		index("image_search_displays_month_idx").on(table.month),
	],
);

export const messageAnalytics = sqliteTable(
	"message_analytics",
	{
		id: text("id").primaryKey(),
		messageId: text("message_id")
			.notNull()
			.references(() => messages.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		model: text("model").notNull(),
		promptTokens: integer("prompt_tokens"),
		completionTokens: integer("completion_tokens"),
		reasoningTokens: integer("reasoning_tokens"),
		generationTimeMs: integer("generation_time_ms"),
		// ADR-0042 amendment (server stream-timeline marks) — ms elapsed since
		// turn start on the SERVER, not browser-network-inclusive. Nullable: a
		// turn with no reasoning has no firstThinkingMs, a stopped/errored turn
		// may only have reached some of these marks.
		firstByteMs: integer("first_byte_ms"),
		firstThinkingMs: integer("first_thinking_ms"),
		firstTokenMs: integer("first_token_ms"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		messageUniqueIdx: uniqueIndex("message_analytics_message_unique_idx").on(
			table.messageId,
		),
	}),
);

export const analyticsConversations = sqliteTable(
	"analytics_conversations",
	{
		id: text("id").primaryKey(),
		conversationId: text("conversation_id").notNull(),
		userId: text("user_id").notNull(),
		title: text("title"),
		source: text("source").notNull().default("live"),
		billingMonth: text("billing_month").notNull(),
		conversationCreatedAt: integer("conversation_created_at", {
			mode: "timestamp",
		}),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		conversationUniqueIdx: uniqueIndex(
			"analytics_conversations_conversation_unique_idx",
		).on(table.conversationId),
		userMonthIdx: index("analytics_conversations_user_month_idx").on(
			table.userId,
			table.billingMonth,
		),
	}),
);

export const usageEvents = sqliteTable(
	"usage_events",
	{
		id: text("id").primaryKey(),
		userId: text("user_id").notNull(),
		conversationId: text("conversation_id").notNull(),
		// Scrubbed when the chat is deleted or becomes incognito.
		conversationTitle: text("conversation_title"),
		messageId: text("message_id").notNull(),
		modelId: text("model_id").notNull(),
		modelDisplayName: text("model_display_name"),
		providerId: text("provider_id"),
		providerDisplayName: text("provider_display_name"),
		providerBaseUrl: text("provider_base_url"),
		providerModelName: text("provider_model_name"),
		promptTokens: integer("prompt_tokens").notNull().default(0),
		cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
		cacheHitTokens: integer("cache_hit_tokens").notNull().default(0),
		cacheMissTokens: integer("cache_miss_tokens").notNull().default(0),
		completionTokens: integer("completion_tokens").notNull().default(0),
		reasoningTokens: integer("reasoning_tokens").notNull().default(0),
		totalTokens: integer("total_tokens").notNull().default(0),
		usageSource: text("usage_source").notNull().default("estimated"),
		generationTimeMs: integer("generation_time_ms"),
		billingMonth: text("billing_month").notNull(),
		costUsdMicros: integer("cost_usd_micros").notNull().default(0),
		priceRuleId: text("price_rule_id"),
		// Kept with the bill when a tracked conversation is deleted. Older and
		// untracked calls have no first/follow-up classification.
		parallelImageExtra: integer("parallel_image_extra", { mode: "boolean" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		// Supports the migration-owned privacy triggers on chat deletion and privacy changes.
		titledConversationIdx: index("usage_events_titled_conversation_idx")
			.on(table.conversationId)
			.where(sql`conversation_title IS NOT NULL`),
		messageUniqueIdx: uniqueIndex("usage_events_message_unique_idx").on(
			table.messageId,
		),
		userMonthIdx: index("usage_events_user_month_idx").on(
			table.userId,
			table.billingMonth,
		),
		modelMonthIdx: index("usage_events_model_month_idx").on(
			table.modelId,
			table.billingMonth,
		),
		// The chat home's twelve weekly bars count one row per user turn over a
		// rolling ~12-week window. `billing_month` cannot serve that query (the
		// window straddles month boundaries and ISO weeks do not align to
		// months), so the scan needs its own (user, created_at) index.
		userCreatedIdx: index("usage_events_user_created_idx").on(
			table.userId,
			table.createdAt,
		),
	}),
);

// Analytics overhaul (backend half) — one row per user-visible "activity":
// a tool call, a skill applied (forced `$` selection or an active skill
// session), a composer command chosen, or a follow-up click.
// Recorded at turn completion for the first two kinds (server-observed) and
// via POST /api/analytics/activity for the client-observed last three.
// Deliberately separate from usage_events (billed model calls) and
// message_analytics (per-message latency marks) — this table has no cost
// and is never joined into pricing.
export const activityEvents = sqliteTable(
	"activity_events",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		messageId: text("message_id").references(() => messages.id, {
			onDelete: "cascade",
		}),
		kind: text("kind", {
			enum: [
				"tool_call",
				"skill_use",
				"composer_command",
				"follow_up_click",
				// Gap 2 — server-observed like tool_call/skill_use (never accepted
				// from the client's own POST /api/analytics/activity): one row per
				// completed Regenerate-button turn (chat-turn/retry.ts) and per
				// edit-and-resend, from the turn's turnOrigin — see
				// $lib/chat-turn-origin.ts. The best proxy this table has for
				// "the answer was wrong".
				"regenerate",
				"edit_resend",
			],
		}).notNull(),
		// Tool/skill/command name. Client-submitted kinds cap this at 64 chars
		// at the API boundary (src/routes/api/analytics/activity/+server.ts).
		name: text("name").notNull(),
		status: text("status", { enum: ["done", "failed", "cached"] })
			.notNull()
			.default("done"),
		durationMs: integer("duration_ms"),
		modelId: text("model_id"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userCreatedIdx: index("activity_events_user_created_idx").on(
			table.userId,
			table.createdAt,
		),
		kindNameCreatedIdx: index("activity_events_kind_name_created_idx").on(
			table.kind,
			table.name,
			table.createdAt,
		),
	}),
);

export const chatGeneratedFiles = sqliteTable(
	"chat_generated_files",
	{
		id: text("id").primaryKey(),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		assistantMessageId: text("assistant_message_id").references(
			() => messages.id,
			{ onDelete: "cascade" },
		),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		filename: text("filename").notNull(),
		mimeType: text("mime_type"),
		sizeBytes: integer("size_bytes").notNull().default(0),
		storagePath: text("storage_path").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		assistantMessageIdx: index("chat_generated_files_assistant_message_idx").on(
			table.assistantMessageId,
			table.createdAt,
		),
		conversationIdx: index("chat_generated_files_conversation_idx").on(
			table.conversationId,
			table.createdAt,
		),
		userIdx: index("chat_generated_files_user_idx").on(
			table.userId,
			table.createdAt,
		),
	}),
);

export const fileProductionJobs = sqliteTable(
	"file_production_jobs",
	{
		// The job engine's lifecycle columns (services/jobs/columns.ts): id, user,
		// status, phase, priority, run_after, attempt_count, current_attempt_id,
		// retryable, error_code, error_message, checkpoint, retry_state,
		// cancel_requested_at, started_at, completed_at, created_at, updated_at.
		// File production keeps the SQL name it already had for one of them: `phase`
		// is `stage` (a card's `stage`; nothing sets one today). It never backs off
		// or checkpoints (ADR-0005: a failed job waits for the person's Retry), so
		// `run_after`, `checkpoint_json` and `retry_state_json` stay empty. The
		// default status stays `succeeded`, for the rows that predate the ledger.
		// Everything below is the kind's own.
		...jobColumns({
			userId: () => users.id,
			sqlNames: { phase: "stage" },
			statusDefault: "succeeded",
		}),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		assistantMessageId: text("assistant_message_id").references(
			() => messages.id,
			{
				onDelete: "set null",
			},
		),
		title: text("title").notNull(),
		origin: text("origin").notNull().default("legacy_generated_file"),
		dismissed: integer("dismissed", { mode: "boolean" })
			.notNull()
			.default(false),
		idempotencyKey: text("idempotency_key"),
		requestJson: text("request_json"),
		sourceMode: text("source_mode"),
		documentIntent: text("document_intent"),
	},
	(table) => ({
		conversationIdx: index("file_production_jobs_conversation_idx").on(
			table.conversationId,
			table.createdAt,
		),
		assistantMessageIdx: index("file_production_jobs_assistant_message_idx").on(
			table.assistantMessageId,
			table.createdAt,
		),
		userIdx: index("file_production_jobs_user_idx").on(
			table.userId,
			table.createdAt,
		),
		idempotencyUniqueIdx: uniqueIndex(
			"file_production_jobs_idempotency_unique_idx",
		)
			.on(table.userId, table.conversationId, table.idempotencyKey)
			.where(sql`${table.idempotencyKey} IS NOT NULL`),
		sourceModeIdx: index("file_production_jobs_source_mode_idx").on(
			table.sourceMode,
			table.createdAt,
		),
		// The claim and the idle tick, and nothing else: the engine's live partial
		// index over (status, priority, created_at) (see `liveClaimIndex` for why it
		// is spelled with `or`). It was (status, created_at) before the engine.
		liveClaimIdx: liveClaimIndex("file_production_jobs_live_claim_idx", table),
	}),
);

// One row per claim of a file-production job: the fencing token every write a run
// makes is checked against (services/jobs). The columns after the engine's own are
// file production's: the claim inserts the attempt without them, so they are
// nullable (nothing writes them today).
export const fileProductionJobAttempts = sqliteTable(
	"file_production_job_attempts",
	{
		...jobAttemptColumns({
			jobId: () => fileProductionJobs.id,
			sqlNames: { phase: "stage" },
		}),
		mode: text("mode"),
		renderer: text("renderer"),
		runtime: text("runtime"),
	},
	(table) => ({
		...jobAttemptIndexes("file_production_job_attempts", table),
	}),
);

export const fileProductionJobFiles = sqliteTable(
	"file_production_job_files",
	{
		id: text("id").primaryKey(),
		jobId: text("job_id")
			.notNull()
			.references(() => fileProductionJobs.id, { onDelete: "cascade" }),
		chatGeneratedFileId: text("chat_generated_file_id")
			.notNull()
			.references(() => chatGeneratedFiles.id, { onDelete: "cascade" }),
		sortOrder: integer("sort_order").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		chatFileUniqueIdx: uniqueIndex(
			"file_production_job_files_chat_file_unique_idx",
		).on(table.chatGeneratedFileId),
		jobOrderIdx: index("file_production_job_files_job_order_idx").on(
			table.jobId,
			table.sortOrder,
		),
	}),
);

// Document-extraction ledger (Phase 3 / ADR-0005 patterns, not ADR-0005 rows).
//
// Deliberately NOT rows in `file_production_jobs`: that ledger's
// `conversation_id` is NOT NULL and FK-bound to `conversations`, and a
// Knowledge-page upload has no conversation at all. The claim/heartbeat/attempt
// shape is the job engine's (services/jobs); the table is not shared.
export const documentExtractionJobs = sqliteTable(
	"document_extraction_jobs",
	{
		// The job engine's lifecycle columns (services/jobs/columns.ts): id, user,
		// status, phase, priority, run_after, attempt_count, current_attempt_id,
		// retryable, error_code, error_message, checkpoint, retry_state,
		// cancel_requested_at, started_at, completed_at, created_at, updated_at.
		// Extraction keeps the SQL names it already had for two of them: `runAfter`
		// is `next_attempt_at` (the backoff gate: claim ignores queued rows whose
		// gate is in the future) and `checkpoint` is `remote_handle_json` (the
		// opaque resumable ExtractionHandle JSON, which survives attempts). The
		// engine's `status` is queued | running | succeeded | failed | cancelled;
		// the word an active job used to carry (uploading | parsing | downloading |
		// indexing) is its `phase`, and the retry policy's outage counter is its
		// `retryState` (it used to ride in `hints_json` under `$outage`).
		...jobColumns({
			userId: () => users.id,
			sqlNames: {
				runAfter: "next_attempt_at",
				checkpoint: "remote_handle_json",
			},
		}),
		// Nullable: Knowledge-page uploads have no conversation.
		conversationId: text("conversation_id").references(() => conversations.id, {
			onDelete: "set null",
		}),
		// Exactly one of sourceArtifactId / chatGeneratedFileId is set.
		sourceArtifactId: text("source_artifact_id").references(
			() => artifacts.id,
			{
				onDelete: "cascade",
			},
		),
		chatGeneratedFileId: text("chat_generated_file_id").references(
			() => chatGeneratedFiles.id,
			{ onDelete: "cascade" },
		),
		// CASCADE, not SET NULL: a `succeeded` job whose result artifact was
		// deleted ("Forget all results", or any delete of a normalized_document)
		// would otherwise be a job pointing at nothing that can never be
		// re-enqueued (the partial UNIQUE index makes a fresh enqueue reuse it)
		// and never retried (retry is legal only from failed/cancelled). The
		// result and the record of producing it are deleted together, which lets
		// the read model fall back to a synthesised legacy status and lets Retry
		// re-extract the source.
		normalizedArtifactId: text("normalized_artifact_id").references(
			() => artifacts.id,
			{ onDelete: "cascade" },
		),
		/** "upload" | "generated_file_readback" */
		origin: text("origin").notNull().default("upload"),
		/** Shared file-type registry verdict, stamped at enqueue: "direct-text" | "mineru". */
		intakeRoute: text("intake_route").notNull(),
		fileName: text("file_name").notNull(),
		mimeType: text("mime_type"),
		sizeBytes: integer("size_bytes").notNull().default(0),
		/**
		 * Opaque, caller-supplied extraction hints (a tier, the re-extract marker).
		 * The engine never inspects them; the retry policy's own counter is
		 * `retry_state_json`, not a key in here.
		 */
		hintsJson: text("hints_json"),
		/**
		 * Who/what asked for this row, beyond the normal upload/re-extract paths.
		 * Null for everything the app itself creates. `scripts/backfill-extractions.ts`
		 * is the one writer today, stamping `"backfill"` AFTER materializing/requeuing
		 * through the normal service functions — never inspected by the engine or the
		 * handler, and deliberately NOT cleared on success the way `hints_json` is,
		 * because it has to survive success: it is what lets the script tell its own
		 * rows apart from an organic upload or a user's own re-extraction on a later,
		 * resumed run.
		 */
		requestedBy: text("requested_by"),
	},
	(table) => ({
		sourceArtifactUniqueIdx: uniqueIndex(
			"document_extraction_jobs_source_artifact_unique_idx",
		)
			.on(table.sourceArtifactId)
			.where(sql`${table.sourceArtifactId} IS NOT NULL`),
		chatFileUniqueIdx: uniqueIndex(
			"document_extraction_jobs_chat_file_unique_idx",
		)
			.on(table.chatGeneratedFileId)
			.where(sql`${table.chatGeneratedFileId} IS NOT NULL`),
		// The previous release's claim scan. The engine reads the live partial
		// index below instead; this one stays until a later cleanup, because a
		// previous-release process keeps claiming for up to two minutes after
		// `db:prepare`.
		claimIdx: index("document_extraction_jobs_claim_idx").on(
			table.status,
			table.priority,
			table.createdAt,
		),
		liveClaimIdx: liveClaimIndex(
			"document_extraction_jobs_live_claim_idx",
			table,
		),
		userStatusIdx: index("document_extraction_jobs_user_status_idx").on(
			table.userId,
			table.status,
		),
		conversationIdx: index("document_extraction_jobs_conversation_idx").on(
			table.conversationId,
			table.createdAt,
		),
	}),
);

// One row per claim of an extraction job: the fencing token every write a run
// makes is checked against (services/jobs). The columns after the engine's own
// are extraction's: they are written inside the `apply` of the handler's
// `ctx.write` and `ctx.succeed`, and the claim inserts the attempt without them.
export const documentExtractionJobAttempts = sqliteTable(
	"document_extraction_job_attempts",
	{
		...jobAttemptColumns({ jobId: () => documentExtractionJobs.id }),
		/** DocumentExtractor.name, e.g. "direct-text" | "mineru4". */
		extractor: text("extractor"),
		/** true when this attempt resumed a handle instead of submitting fresh. */
		resumed: integer("resumed", { mode: "boolean" }).notNull().default(false),
		/** Written by the previous release; the job's checkpoint holds the handle now. */
		remoteHandleJson: text("remote_handle_json"),
		textLength: integer("text_length"),
		pageCount: integer("page_count"),
	},
	(table) => ({
		...jobAttemptIndexes("document_extraction_job_attempts", table),
	}),
);

export const atlasJobs = sqliteTable(
	"atlas_jobs",
	{
		// The job engine's lifecycle columns (services/jobs/columns.ts): id, user,
		// status, phase, priority, run_after, attempt_count, current_attempt_id,
		// retryable, error_code, error_message, checkpoint, retry_state,
		// cancel_requested_at, started_at, completed_at, created_at, updated_at.
		// Atlas keeps the SQL name it already had for one of them: `retryable` is
		// `error_retryable`. Everything below is the kind's own.
		...jobColumns({
			userId: () => users.id,
			sqlNames: { retryable: "error_retryable" },
		}),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		assistantMessageId: text("assistant_message_id").references(
			() => messages.id,
			{
				onDelete: "set null",
			},
		),
		action: text("action").notNull(),
		parentAtlasJobId: text("parent_atlas_job_id").references(
			(): AnySQLiteColumn => atlasJobs.id,
			{
				onDelete: "set null",
			},
		),
		profile: text("profile").notNull(),
		// ADR 0062/0063: which Atlas content pipeline produced this job. Every
		// job is stamped 3 at kickoff and restamped 3 at claim (v1/v2 were
		// deleted in the v3-only consolidation); 1 and 2 survive only on old
		// rows. The DEFAULT stays 1 because rebuilding the table is not worth it.
		pipelineVersion: integer("pipeline_version").notNull().default(1),
		normalizedQueryHash: text("normalized_query_hash").notNull(),
		clientAtlasTurnId: text("client_atlas_turn_id").notNull(),
		idempotencyKey: text("idempotency_key").notNull(),
		title: text("title").notNull(),
		// The card's own words for where the run is (queued, ask, research, ...).
		// The engine's `phase` is not used by Atlas: its handler reports through
		// `ctx.write`, which moves these three.
		stage: text("stage").notNull().default("queued"),
		progressPercent: integer("progress_percent").notNull().default(0),
		progressDetailsJson: text("progress_details_json").notNull().default("{}"),
		// The job-level fence and liveness stamp of the release before the engine.
		// Nothing reads them and the engine does not write them: the kind clears
		// `worker_id` and sets `heartbeat_at` to the time of the transition on every
		// transition (atlas/research-job.ts `onTransition`), so a process still
		// running the old ledger can never write through its fence, and that
		// release's boot recovery still finds a row left running after a rollback
		// (docs/plans/jobs-merge/rollback-atlas.md). They go in a later cleanup,
		// once production has run this release.
		workerId: text("worker_id"),
		heartbeatAt: integer("heartbeat_at", { mode: "timestamp" }),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		totalTokens: integer("total_tokens").notNull().default(0),
		costUsdMicros: integer("cost_usd_micros").notNull().default(0),
		localSourceCount: integer("local_source_count").notNull().default(0),
		webSourceCount: integer("web_source_count").notNull().default(0),
		acceptedSourceCount: integer("accepted_source_count").notNull().default(0),
		rejectedSourceCount: integer("rejected_source_count").notNull().default(0),
		fileProductionJobId: text("file_production_job_id").references(
			() => fileProductionJobs.id,
			{
				onDelete: "set null",
			},
		),
		htmlChatGeneratedFileId: text("html_chat_generated_file_id").references(
			() => chatGeneratedFiles.id,
			{
				onDelete: "set null",
			},
		),
		pdfChatGeneratedFileId: text("pdf_chat_generated_file_id").references(
			() => chatGeneratedFiles.id,
			{
				onDelete: "set null",
			},
		),
		markdownChatGeneratedFileId: text(
			"markdown_chat_generated_file_id",
		).references(() => chatGeneratedFiles.id, {
			onDelete: "set null",
		}),
		failureMetadataJson: text("failure_metadata_json"),
	},
	(table) => [
		uniqueIndex("atlas_jobs_idempotency_unique_idx").on(table.idempotencyKey),
		index("atlas_jobs_user_status_created_idx").on(
			table.userId,
			table.status,
			table.createdAt,
		),
		index("atlas_jobs_conversation_status_updated_idx").on(
			table.conversationId,
			table.status,
			table.updatedAt,
		),
		index("atlas_jobs_parent_idx").on(table.parentAtlasJobId, table.createdAt),
		index("atlas_jobs_assistant_message_idx").on(table.assistantMessageId),
		liveClaimIndex("atlas_jobs_live_claim_idx", table),
	],
);

// One row per claim of an Atlas job: the fencing token every write a run makes
// is checked against (services/jobs). Atlas has no attempt columns of its own.
export const atlasJobAttempts = sqliteTable(
	"atlas_job_attempts",
	{
		...jobAttemptColumns({ jobId: () => atlasJobs.id }),
	},
	(table) => ({
		...jobAttemptIndexes("atlas_job_attempts", table),
	}),
);

export const atlasRoundCheckpoints = sqliteTable(
	"atlas_round_checkpoints",
	{
		id: text("id").primaryKey(),
		jobId: text("job_id")
			.notNull()
			.references(() => atlasJobs.id, { onDelete: "cascade" }),
		roundNumber: integer("round_number").notNull(),
		checkpointVersion: integer("checkpoint_version").notNull().default(1),
		stage: text("stage").notNull(),
		checkpointJson: text("checkpoint_json").notNull().default("{}"),
		curatedSourcePoolJson: text("curated_source_pool_json")
			.notNull()
			.default("[]"),
		compressedFindingsJson: text("compressed_findings_json")
			.notNull()
			.default("{}"),
		usageJson: text("usage_json").notNull().default("{}"),
		qualityDiagnosticsJson: text("quality_diagnostics_json")
			.notNull()
			.default("{}"),
		documentSourceSummaryJson: text("document_source_summary_json")
			.notNull()
			.default("{}"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		uniqueIndex("atlas_round_checkpoints_job_round_unique_idx").on(
			table.jobId,
			table.roundNumber,
		),
		index("atlas_round_checkpoints_job_created_idx").on(
			table.jobId,
			table.createdAt,
		),
	],
);

export const campaignAssets = sqliteTable(
	"campaign_assets",
	{
		id: text("id").primaryKey(),
		uploadedByUserId: text("uploaded_by_user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		sourceAssetId: text("source_asset_id").references(
			(): AnySQLiteColumn => campaignAssets.id,
			{
				onDelete: "set null",
			},
		),
		assetKind: text("asset_kind").notNull(),
		variant: text("variant"),
		status: text("status").notNull().default("draft"),
		originalFilename: text("original_filename").notNull(),
		mimeType: text("mime_type").notNull(),
		sizeBytes: integer("size_bytes").notNull().default(0),
		storagePath: text("storage_path").notNull(),
		width: integer("width"),
		height: integer("height"),
		cropX: real("crop_x"),
		cropY: real("crop_y"),
		cropWidth: real("crop_width"),
		cropHeight: real("crop_height"),
		zoom: real("zoom"),
		cropMetadataJson: text("crop_metadata_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		statusIdx: index("campaign_assets_status_idx").on(
			table.status,
			table.createdAt,
		),
		uploadedByIdx: index("campaign_assets_uploaded_by_idx").on(
			table.uploadedByUserId,
			table.createdAt,
		),
		sourceIdx: index("campaign_assets_source_idx").on(
			table.sourceAssetId,
			table.variant,
		),
	}),
);

export const announcementCampaigns = sqliteTable(
	"announcement_campaigns",
	{
		id: text("id").primaryKey(),
		type: text("type").notNull(),
		status: text("status").notNull().default("draft"),
		identityKey: text("identity_key").notNull().unique(),
		name: text("name").notNull(),
		campaignVersion: text("campaign_version").notNull(),
		revision: integer("revision").notNull(),
		releaseVersion: text("release_version"),
		audience: text("audience").notNull().default("all"),
		createdByUserId: text("created_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		publishedByUserId: text("published_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		publishedSnapshotId: text("published_snapshot_id"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		publishedAt: integer("published_at", { mode: "timestamp" }),
		archivedAt: integer("archived_at", { mode: "timestamp" }),
	},
	(table) => ({
		typeStatusIdx: index("announcement_campaigns_type_status_idx").on(
			table.type,
			table.status,
			table.publishedAt,
		),
		versionRevisionUniqueIdx: uniqueIndex(
			"announcement_campaigns_version_revision_unique_idx",
		).on(table.type, table.campaignVersion, table.revision),
		statusUpdatedIdx: index("announcement_campaigns_status_updated_idx").on(
			table.status,
			table.updatedAt,
		),
	}),
);

export const announcementCampaignSlides = sqliteTable(
	"announcement_campaign_slides",
	{
		id: text("id").primaryKey(),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => announcementCampaigns.id, { onDelete: "cascade" }),
		layoutType: text("layout_type").notNull(),
		semanticRole: text("semantic_role").notNull().default("feature"),
		sortOrder: integer("sort_order").notNull(),
		titleEn: text("title_en").notNull().default(""),
		titleHu: text("title_hu").notNull().default(""),
		bodyEn: text("body_en").notNull().default(""),
		bodyHu: text("body_hu").notNull().default(""),
		actionLabelEn: text("action_label_en"),
		actionLabelHu: text("action_label_hu"),
		altTextEn: text("alt_text_en").notNull().default(""),
		altTextHu: text("alt_text_hu").notNull().default(""),
		desktopCropAssetId: text("desktop_crop_asset_id").references(
			() => campaignAssets.id,
			{
				onDelete: "set null",
			},
		),
		mobileCropAssetId: text("mobile_crop_asset_id").references(
			() => campaignAssets.id,
			{
				onDelete: "set null",
			},
		),
		actionDestination: text("action_destination"),
		setupControlsJson: text("setup_controls_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		campaignOrderIdx: index(
			"announcement_campaign_slides_campaign_order_idx",
		).on(table.campaignId, table.sortOrder),
		campaignOrderUniqueIdx: uniqueIndex(
			"announcement_campaign_slides_campaign_order_unique_idx",
		).on(table.campaignId, table.sortOrder),
	}),
);

export const announcementCampaignSnapshots = sqliteTable(
	"announcement_campaign_snapshots",
	{
		id: text("id").primaryKey(),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => announcementCampaigns.id, { onDelete: "cascade" }),
		identityKey: text("identity_key").notNull().unique(),
		type: text("type").notNull(),
		name: text("name").notNull(),
		campaignVersion: text("campaign_version").notNull(),
		revision: integer("revision").notNull(),
		releaseVersion: text("release_version"),
		audience: text("audience").notNull().default("all"),
		publishedByUserId: text("published_by_user_id").references(() => users.id, {
			onDelete: "set null",
		}),
		publishedAt: integer("published_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		archivedAt: integer("archived_at", { mode: "timestamp" }),
	},
	(table) => ({
		campaignIdx: index("announcement_campaign_snapshots_campaign_idx").on(
			table.campaignId,
		),
		typePublishedIdx: index(
			"announcement_campaign_snapshots_type_published_idx",
		).on(table.type, table.publishedAt),
	}),
);

export const announcementCampaignSnapshotSlides = sqliteTable(
	"announcement_campaign_snapshot_slides",
	{
		id: text("id").primaryKey(),
		snapshotId: text("snapshot_id")
			.notNull()
			.references(() => announcementCampaignSnapshots.id, {
				onDelete: "cascade",
			}),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => announcementCampaigns.id, { onDelete: "cascade" }),
		draftSlideId: text("draft_slide_id"),
		layoutType: text("layout_type").notNull(),
		semanticRole: text("semantic_role").notNull().default("feature"),
		sortOrder: integer("sort_order").notNull(),
		titleEn: text("title_en").notNull(),
		titleHu: text("title_hu").notNull(),
		bodyEn: text("body_en").notNull(),
		bodyHu: text("body_hu").notNull(),
		actionLabelEn: text("action_label_en"),
		actionLabelHu: text("action_label_hu"),
		altTextEn: text("alt_text_en").notNull(),
		altTextHu: text("alt_text_hu").notNull(),
		desktopCropAssetId: text("desktop_crop_asset_id").references(
			() => campaignAssets.id,
			{
				onDelete: "set null",
			},
		),
		mobileCropAssetId: text("mobile_crop_asset_id").references(
			() => campaignAssets.id,
			{
				onDelete: "set null",
			},
		),
		actionDestination: text("action_destination"),
		setupControlsJson: text("setup_controls_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		snapshotOrderIdx: index(
			"announcement_campaign_snapshot_slides_order_idx",
		).on(table.snapshotId, table.sortOrder),
		campaignOrderIdx: index(
			"announcement_campaign_snapshot_slides_campaign_idx",
		).on(table.campaignId, table.sortOrder),
	}),
);

export const announcementCampaignUserStates = sqliteTable(
	"announcement_campaign_user_states",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => announcementCampaigns.id, { onDelete: "cascade" }),
		snapshotId: text("snapshot_id")
			.notNull()
			.references(() => announcementCampaignSnapshots.id, {
				onDelete: "cascade",
			}),
		status: text("status").notNull(),
		reason: text("reason").notNull(),
		completedAt: integer("completed_at", { mode: "timestamp" }),
		dismissedAt: integer("dismissed_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userSnapshotUniqueIdx: uniqueIndex(
			"announcement_campaign_user_states_user_snapshot_unique_idx",
		).on(table.userId, table.snapshotId),
		userCampaignIdx: index(
			"announcement_campaign_user_states_user_campaign_idx",
		).on(table.userId, table.campaignId),
	}),
);

export const announcementCampaignEvents = sqliteTable(
	"announcement_campaign_events",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		campaignId: text("campaign_id")
			.notNull()
			.references(() => announcementCampaigns.id, { onDelete: "cascade" }),
		snapshotId: text("snapshot_id")
			.notNull()
			.references(() => announcementCampaignSnapshots.id, {
				onDelete: "cascade",
			}),
		eventType: text("event_type").notNull(),
		slideId: text("slide_id").references(
			() => announcementCampaignSnapshotSlides.id,
			{
				onDelete: "set null",
			},
		),
		metadataJson: text("metadata_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		campaignEventIdx: index(
			"announcement_campaign_events_campaign_event_idx",
		).on(table.campaignId, table.eventType, table.createdAt),
		userCampaignEventIdx: index(
			"announcement_campaign_events_user_campaign_event_idx",
		).on(table.userId, table.campaignId, table.eventType),
		slideIdx: index("announcement_campaign_events_slide_idx").on(table.slideId),
	}),
);

/**
 * Slice 6 (first-open tours): one row per (user, kind, content) once that
 * kind's tour is completed or dismissed. No `conversation_id` and no
 * `artifact_id` on purpose — the row records that a KIND of thing was
 * explained, never where or in which chat, so it can never become a trace of
 * a conversation (decisions.md ruling 33). An incognito chat shows no tour at
 * all, so no row is ever written from one. `content_key` is part of the
 * unique index so publishing a new campaign snapshot re-shows the tour once
 * (a new key) while an ordinary reopen does not.
 */
export const artifactTourStates = sqliteTable(
	"artifact_tour_states",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		artifactType: text("artifact_type").notNull(),
		contentKey: text("content_key").notNull(),
		status: text("status").notNull(),
		slideCount: integer("slide_count").notNull(),
		lastSlide: integer("last_slide").notNull().default(0),
		completedAt: integer("completed_at", { mode: "timestamp" }),
		dismissedAt: integer("dismissed_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userTypeContentUniqueIdx: uniqueIndex(
			"artifact_tour_states_user_type_content_unique_idx",
		).on(table.userId, table.artifactType, table.contentKey),
		userTypeIdx: index("artifact_tour_states_user_type_idx").on(
			table.userId,
			table.artifactType,
		),
	}),
);

export const personalityProfiles = sqliteTable("personality_profiles", {
	id: text("id").primaryKey(),
	name: text("name").notNull().unique(),
	description: text("description").notNull().default(""),
	promptText: text("prompt_text").notNull().default(""),
	isBuiltIn: integer("is_built_in").notNull().default(0),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

// External accounts a user privately connects to AlfyAI (Google, Apple,
// Nextcloud, Immich, email, Plex, OwnTracks, contacts). Secrets are stored
// encrypted (see connections service, issue 1.2); this table only holds the
// ciphertext + metadata needed to manage the connection.
export const CONNECTION_PROVIDERS = [
	"nextcloud",
	"immich",
	"imap",
	"google",
	"apple",
	"plex",
	"bosch",
	"owntracks",
	"contacts",
	"github",
	"onedrive",
	"caldav",
] as const;

export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

export const userConnections = sqliteTable(
	"user_connections",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		provider: text("provider").notNull(),
		label: text("label").notNull(),
		accountIdentifier: text("account_identifier").notNull().default(""),
		status: text("status").notNull().default("disconnected"),
		statusDetail: text("status_detail"),
		defaultOn: integer("default_on", { mode: "boolean" })
			.notNull()
			.default(false),
		allowWrites: integer("allow_writes", { mode: "boolean" })
			.notNull()
			.default(false),
		writeAllowlistJson: text("write_allowlist_json").notNull().default("[]"),
		capabilitiesJson: text("capabilities_json").notNull().default("[]"),
		configJson: text("config_json").notNull().default("{}"),
		secretCiphertext: text("secret_ciphertext"),
		secretIv: text("secret_iv"),
		secretAuthTag: text("secret_auth_tag"),
		// A SEPARATE, write-scoped secret (Issue 6.4) — distinct columns (never
		// reusing secretCiphertext/secretIv/secretAuthTag above) so a provider
		// that mints two differently-scoped keys (Immich: a read-only key from
		// 5.5's connect flow, plus an optional write-scoped key from 6.4's
		// enable-writes flow) can hold both at once. Nullable: most connections
		// never populate this. Never exposed on ConnectionPublic — only a
		// derived `hasWriteSecret` boolean is (see store.ts's toPublic).
		writeSecretCiphertext: text("write_secret_ciphertext"),
		writeSecretIv: text("write_secret_iv"),
		writeSecretAuthTag: text("write_secret_auth_tag"),
		oauthScopesJson: text("oauth_scopes_json").notNull().default("[]"),
		tokenExpiresAt: integer("token_expires_at", { mode: "timestamp" }),
		// Connections redesign — the two timestamps the Connections tab's status
		// sentence ("Last used 12 minutes ago", "Google stopped accepting the
		// saved permission on 8 September") needs. Both nullable: an existing
		// row has neither until a tool actually reads through the connection
		// (lastUsedAt, stamped by withCapabilityConnection) or its status
		// genuinely changes (statusChangedAt, stamped by updateConnection). They
		// exist BECAUSE `updatedAt` cannot answer either question — it also moves
		// for a capability toggle or an allowlist edit.
		lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
		statusChangedAt: integer("status_changed_at", { mode: "timestamp" }),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => ({
		userProviderAccountUniqueIdx: uniqueIndex(
			"user_connections_user_provider_account_unique",
		).on(table.userId, table.provider, table.accountIdentifier),
		owntracksDeviceUniqueIdx: uniqueIndex(
			"user_connections_owntracks_device_unique",
		)
			.on(table.accountIdentifier)
			.where(
				sql`provider = 'owntracks' AND json_extract(config_json, '$.bindingVerified') = 1`,
			),
		userIdx: index("user_connections_user_idx").on(table.userId),
	}),
);

// Explicit-confirm write flow (4.3): a tool's "save" action creates a row
// here (never executes) and the confirm/cancel API is the only path that can
// move it onward. Status lifecycle: `pending` -> (claimed atomically by a
// confirm) -> `executing` -> `executed` | `failed`, or `pending` -> `cancelled`.
// The `pending` -> `executing` transition is a single conditional UPDATE
// (claimPendingWrite in pending-writes.ts) that happens BEFORE the real
// Nextcloud call — this is what makes "executes exactly once" hold under
// concurrent confirms (4.3 review Important finding); everything past that
// point is one specific confirm's row to finish. `opJson` bundles the
// serialized WriteOperation (write-guard, 4.1) plus the text payload the
// assistant produced — TEXT only, no binary payloads are supported through
// this table.
export const connectionPendingWrites = sqliteTable(
	"connection_pending_writes",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		connectionId: text("connection_id").notNull(),
		provider: text("provider").notNull(),
		opJson: text("op_json").notNull(),
		idempotencyKey: text("idempotency_key").notNull(),
		status: text("status").notNull().default("pending"),
		previewJson: text("preview_json").notNull(),
		// Populated once a "put" actually executes successfully — lets a
		// later, already-executed confirm return the same etag instead of
		// only the confirm call that ran the write ever seeing it (4.3
		// review Minor #1).
		etag: text("etag"),
		// Issue 7.5 — nullable, indexed association to the conversation/
		// assistant message that proposed this write, so the client can
		// render an inline write-confirm card on reload without any
		// server-side session state. Mirrors file_production_jobs'
		// conversationId/assistantMessageId columns (schema.ts ~1628/1631)
		// exactly: conversationId is threaded in at creation time (the
		// write tool already has it via ctx), while assistantMessageId is
		// unknown until the turn finalizes and is backfilled then (see
		// assignPendingWritesToAssistantMessage in pending-writes.ts).
		conversationId: text("conversation_id").references(() => conversations.id, {
			onDelete: "cascade",
		}),
		assistantMessageId: text("assistant_message_id").references(
			() => messages.id,
			{ onDelete: "set null" },
		),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		// Fix 1 (write-safety hardening) — TTL for the confirm chokepoint.
		// Nullable so existing rows (created before this column existed)
		// migrate in as NULL, which confirmPendingWrite treats as "no expiry,
		// never expired" (backward-compatible — see pending-writes.ts's
		// isPendingWriteExpired). Every NEW row created via createPendingWrite
		// always sets this to `now + PENDING_WRITE_TTL_MS`, so only pre-
		// migration rows can ever be NULL here.
		expiresAt: integer("expires_at", { mode: "timestamp" }),
	},
	(table) => ({
		userStatusIdx: index("connection_pending_writes_user_status_idx").on(
			table.userId,
			table.status,
		),
		conversationIdx: index("connection_pending_writes_conversation_idx").on(
			table.conversationId,
			table.createdAt,
		),
		assistantMessageIdx: index(
			"connection_pending_writes_assistant_message_idx",
		).on(table.assistantMessageId, table.createdAt),
	}),
);

// "Ask me first" (docs/plans/ask-me-first, design 5.4): the questions a reply
// stopped to ask. One row per `ask_user` call that paused a reply. Status
// lifecycle: `waiting` -> (claimed atomically by an answer) -> `answering` ->
// `answered` | `closed`; `answering` -> `waiting` again when the resume did not
// land (the answer is kept); `waiting` -> `discarded` for a question that was
// never saved with its reply. `assistantMessageId` is null until the asking
// segment is saved, and only a row with one can be claimed. `resumeJson` is
// what the resume needs to carry the same reply on (`AskResumeCapture` in
// chat-turn/ask-questions.ts), written in the same UPDATE that stamps the
// message id and cleared when the question settles or is discarded. The rows
// go with the chat, with the asking message and with the person.
export const askQuestions = sqliteTable(
	"ask_questions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		assistantMessageId: text("assistant_message_id").references(
			() => messages.id,
			{ onDelete: "cascade" },
		),
		toolCallId: text("tool_call_id").notNull(),
		questionsJson: text("questions_json").notNull(),
		// The enum narrows the TypeScript type only; the column holds any text.
		status: text("status", {
			enum: ["waiting", "answering", "answered", "closed", "discarded"],
		})
			.notNull()
			.default("waiting"),
		answerJson: text("answer_json"),
		resumeJson: text("resume_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		answeredAt: integer("answered_at", { mode: "timestamp" }),
		settledAt: integer("settled_at", { mode: "timestamp" }),
	},
	(table) => ({
		conversationCreatedIdx: index("ask_questions_conversation_created_idx").on(
			table.conversationId,
			table.createdAt,
		),
		assistantMessageIdx: index("ask_questions_assistant_message_idx").on(
			table.assistantMessageId,
		),
		userStatusIdx: index("ask_questions_user_status_idx").on(
			table.userId,
			table.status,
		),
	}),
);

// On-demand routing coverage (map_route). One row per Geofabrik extract the
// region manager knows about: the legacy fixed ORS instance (managed = false,
// never started/stopped by the app) and every region downloaded and built on
// demand into its own OpenRouteService container.
export const routingRegions = sqliteTable(
	"routing_regions",
	{
		// Geofabrik region id, e.g. "hungary" or "bayern".
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		slug: text("slug").notNull(),
		pbfUrl: text("pbf_url").notNull(),
		// queued | downloading | building | ready | error
		status: text("status").notNull().default("queued"),
		managed: integer("managed", { mode: "boolean" }).notNull().default(true),
		baseUrl: text("base_url"),
		hostPort: integer("host_port"),
		containerName: text("container_name"),
		pbfSizeBytes: integer("pbf_size_bytes"),
		// none | queued | importing | ready | error
		geocoderStatus: text("geocoder_status").notNull().default("none"),
		// Host that actually served the extract ("download.geofabrik.de" or a
		// mirror). Null until a download has started.
		extractSource: text("extract_source"),
		// Consecutive failed build attempts and the earliest time the job loop
		// may pick this row up again (transient-failure backoff).
		attempts: integer("attempts").notNull().default(0),
		nextAttemptAt: integer("next_attempt_at", { mode: "timestamp" }),
		// Resident regions are kept running: the idle sweep never stops them and
		// they are re-queued on start (ROUTING_RESIDENT_REGION_IDS).
		resident: integer("resident", { mode: "boolean" }).notNull().default(false),
		// Public-transport (GTFS) timetable coverage for this region. A region
		// carries MANY feeds (ORS's gtfs_file is comma-split by GraphHopper), so
		// `gtfsUrl` is only a fingerprint of the configured set — used to notice
		// a config change — while `gtfsFeeds` holds the per-feed state. The
		// size/timestamp summarise the last successful downloads (total bytes,
		// newest download) so the admin table has something to show at a glance.
		gtfsUrl: text("gtfs_url"),
		gtfsSizeBytes: integer("gtfs_size_bytes"),
		gtfsDownloadedAt: integer("gtfs_downloaded_at", { mode: "timestamp" }),
		// JSON array of per-feed state: { id, url, bytes, downloadedAt, etag,
		// lastModified, error }. A JSON column rather than a table because it is
		// only ever read and written whole, with the row that owns it.
		gtfsFeeds: text("gtfs_feeds"),
		// When the public-transport graph last finished building. A feed
		// downloaded after this is not in the running graph yet, which is what
		// schedules the next nightly rebuild.
		transitBuiltAt: integer("transit_built_at", { mode: "timestamp" }),
		// none | queued | building | ready | error. Tracked SEPARATELY from
		// `status`: a region routes cars the moment its road graph is ready, long
		// before (or entirely without) a public-transport graph.
		transitStatus: text("transit_status").notNull().default("none"),
		// IANA timezone of the region, used to turn "now" into the LOCAL
		// date-time ORS's public-transport `departure`/`arrival` parameters
		// expect. Derived once from the Geofabrik id / bounding box.
		timezone: text("timezone"),
		error: text("error"),
		requestedBy: text("requested_by"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
		readyAt: integer("ready_at", { mode: "timestamp" }),
	},
	(table) => [
		uniqueIndex("routing_regions_slug_unique").on(table.slug),
		index("routing_regions_status_idx").on(table.status),
		index("routing_regions_transit_status_idx").on(table.transitStatus),
	],
);

// Content-free completion/accounting audit. No continuation, prompt or evidence.
export const imageSearchMeasurement = sqliteTable("image_search_measurement", {
	id: integer("id").primaryKey(),
	startedAt: integer("started_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});

export const imageSearchAttempts = sqliteTable(
	"image_search_attempts",
	{
		id: text("id").primaryKey(),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		turnId: text("turn_id").notNull(),
		isExtra: integer("is_extra", { mode: "boolean" }).notNull(),
		status: text("status", { enum: ["pending", "done", "failed"] })
			.notNull()
			.default("pending"),
		candidateCount: integer("candidate_count").notNull().default(0),
		startedAt: integer("started_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => ({
		turnIdx: index("image_search_attempts_turn_idx").on(
			t.conversationId,
			t.turnId,
		),
	}),
);

export const normalChatTurns = sqliteTable(
	"normal_chat_turns",
	{
		segmentId: text("segment_id").primaryKey(),
		turnId: text("turn_id").notNull(),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		ownerId: text("owner_id").notNull(),
		// Deliberately not an FK: a terminal result outlives deletion of its reply.
		messageId: text("message_id"),
		phase: text("phase").$type<NormalChatCompletion["phase"]>(),
		closingAttempted: integer("closing_attempted", { mode: "boolean" })
			.notNull()
			.default(false),
		outcome: text("outcome").$type<NormalChatCompletion["outcome"]>(),
		stopCause: text("stop_cause").$type<NormalChatStopCause>(),
		workingStopCause: text("working_stop_cause").$type<NormalChatStopCause>(),
		recoveryCount: integer("recovery_count").notNull().default(0),
		// Null while open, immutable sorted ID manifest once terminal.
		attemptIdsJson: text("attempt_ids_json"),
		accountingStatus: text("accounting_status", { enum: ["pending", "ready"] })
			.notNull()
			.default("pending"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		settledAt: integer("settled_at", { mode: "timestamp" }),
	},
	(t) => ({
		scopeIdx: index("normal_chat_turns_scope_idx").on(
			t.conversationId,
			t.turnId,
		),
		messageIdx: uniqueIndex("normal_chat_turns_message_idx").on(t.messageId),
	}),
);

export const normalChatAttempts = sqliteTable(
	"normal_chat_attempts",
	{
		attemptId: text("attempt_id").primaryKey(),
		segmentId: text("segment_id")
			.notNull()
			.references(() => normalChatTurns.segmentId, { onDelete: "cascade" }),
		phase: text("phase", { enum: ["working", "closing"] }).notNull(),
		providerId: text("provider_id"),
		modelId: text("model_id").notNull(),
		providerModelName: text("provider_model_name").notNull(),
		safeStopCause: text("safe_stop_cause").$type<NormalChatStopCause>(),
		outcome: text("outcome").$type<NormalChatCompletion["outcome"]>(),
		inputTokens: integer("input_tokens"),
		outputTokens: integer("output_tokens"),
		totalTokens: integer("total_tokens"),
		cachedInputTokens: integer("cached_input_tokens"),
		cacheHitTokens: integer("cache_hit_tokens"),
		cacheMissTokens: integer("cache_miss_tokens"),
		reasoningTokens: integer("reasoning_tokens"),
		usageFinal: integer("usage_final", { mode: "boolean" })
			.notNull()
			.default(false),
		costUsdMicros: integer("cost_usd_micros"),
		priceRuleId: text("price_rule_id"),
		generationTimeMs: integer("generation_time_ms"),
		startedAt: integer("started_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => ({
		segmentIdx: index("normal_chat_attempts_segment_idx").on(t.segmentId),
	}),
);

// One anonymous, content-free record per Normal Chat model run, written by
// `services/chat-turn/run-log.ts` so that a model failure is known whatever
// happens to the chat afterwards. Deliberately no foreign keys and no user,
// conversation or message id: it survives the deletion of its conversation,
// its message and its person, and it covers runs of incognito chats, which have
// no ledger rows (an untracked run has no segment id and no attempt ids, so it
// cannot be joined to anything). `settled_at` stays null for a run that never
// reported an end. `attempts_json` is one entry per attempt.
export const normalChatRunLog = sqliteTable(
	"normal_chat_run_log",
	{
		id: text("id").primaryKey(),
		tracked: integer("tracked", { mode: "boolean" }).notNull(),
		segmentId: text("segment_id"),
		startedAt: integer("started_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		settledAt: integer("settled_at", { mode: "timestamp" }),
		outcome: text("outcome").$type<NormalChatCompletion["outcome"]>(),
		stopCause: text("stop_cause").$type<NormalChatStopCause>(),
		workingStopCause: text("working_stop_cause").$type<NormalChatStopCause>(),
		phase: text("phase").$type<NormalChatCompletion["phase"]>(),
		closingAttempted: integer("closing_attempted", { mode: "boolean" })
			.notNull()
			.default(false),
		recoveryCount: integer("recovery_count").notNull().default(0),
		saved: integer("saved", { mode: "boolean" }).notNull().default(false),
		firstByteMs: integer("first_byte_ms"),
		firstThinkingMs: integer("first_thinking_ms"),
		firstTokenMs: integer("first_token_ms"),
		generationTimeMs: integer("generation_time_ms"),
		attemptsJson: text("attempts_json").notNull().default("[]"),
	},
	(t) => ({
		segmentIdx: uniqueIndex("normal_chat_run_log_segment_idx").on(t.segmentId),
	}),
);

/**
 * A person's own voices for read aloud (spec §4.6 and §6.5): a built-in voice
 * plus five knob values and a name. Private to its maker: every query filters
 * by `user_id`, and the rows go with the person (cascade). `language` is the
 * base voice's language when the voice was saved, so a voice whose base was
 * taken out of the list still knows which picker it belongs to. The knob
 * values are slider values (pace -2…2 and so on); a Zonos control is made from
 * them only when a reading or a preview is made, by `knobsToControls`
 * (`$lib/shared/read-aloud/voice-knobs`). Nothing about audio is stored.
 */
export const readAloudVoices = sqliteTable(
	"read_aloud_voices",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		baseVoice: text("base_voice").notNull(),
		language: text("language").notNull(),
		pace: real("pace").notNull().default(0),
		pitch: real("pitch").notNull().default(0),
		depth: real("depth").notNull().default(0),
		energy: real("energy").notNull().default(0),
		projection: real("projection").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [
		index("read_aloud_voices_user_created_idx").on(
			table.userId,
			table.createdAt,
		),
	],
);

// Native Hindsight replacement. Legacy tables coexist until explicit per-user cutover.
export const memoryAccounts = sqliteTable("memory_accounts", {
	lifecycleState: text("lifecycle_state").notNull().default("active"),
	erasureToken: text("erasure_token"),
	controlRevision: integer("control_revision").notNull().default(0),
	userId: text("user_id")
		.primaryKey()
		.references(() => users.id, { onDelete: "cascade" }),
	tenantId: text("tenant_id").notNull().unique(),
	authority: text("authority").notNull().default("legacy"),
	epoch: integer("epoch").notNull().default(0),
	historyChoice: text("history_choice"),
	historyCutoff: integer("history_cutoff", { mode: "timestamp" }),
	historyDecidedAt: integer("history_decided_at", { mode: "timestamp" }),
	historyPolicyVersion: text("history_policy_version").notNull().default("1"),
	historyStatus: text("history_status").notNull().default("not_requested"),
	/**
	 * The epoch whose banks may hold facts from before bank config 2 (Memory
	 * part 3): until the label migration clears it, the account keeps today's
	 * Memory page. Read through `memory-profile/labels-verified.ts` only.
	 */
	labelsUnverifiedEpoch: integer("labels_unverified_epoch"),
	/**
	 * The epoch the label migration last verified. A verified epoch sticks: the
	 * in-place upgrade of a config-1 bank does not mark it again, because every
	 * fact in such a bank predates the upgrade. A bank the previous release
	 * created, or a restore to config 1, forgets it (labels-verified.ts).
	 */
	labelsVerifiedEpoch: integer("labels_verified_epoch"),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});
/**
 * One account's lane through the app's Memory worker: which worker last had it,
 * and whether an operator paused it. Times, ids and nothing a person wrote.
 * Read and written through `memory-profile/worker-lanes.ts` only.
 */
export const memoryWorkerLanes = sqliteTable("memory_worker_lanes", {
	userId: text("user_id")
		.primaryKey()
		.references(() => users.id, { onDelete: "cascade" }),
	/** The worker process that last served the lane. Null: none has yet. */
	workerId: text("worker_id"),
	release: text("release"),
	seenAt: integer("seen_at", { mode: "timestamp" }),
	/** Set: the lane is paused. The person's own Memory switch is another thing. */
	pausedAt: integer("paused_at", { mode: "timestamp" }),
	pausedBy: text("paused_by").references(() => users.id, {
		onDelete: "set null",
	}),
	createdAt: integer("created_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.default(sql`(unixepoch())`),
});
export const memoryBanks = sqliteTable(
	"memory_banks",
	{
		previousGeneration: text("previous_generation"),
		nativeBaseUrl: text("native_base_url"),
		nativeCredentialHash: text("native_credential_hash"),
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		scopeKey: text("scope_key").notNull(),
		epoch: integer("epoch").notNull(),
		generation: text("generation"),
		revision: integer("revision").notNull().default(0),
		status: text("status").notNull().default("ready"),
		nativeConfigVersion: text("native_config_version"),
	},
	(t) => ({
		scope: uniqueIndex("memory_banks_scope_idx").on(
			t.userId,
			t.scopeKey,
			t.epoch,
		),
	}),
);
export const memorySourceRevisions = sqliteTable(
	"memory_source_revisions",
	{
		acceptedGeneration: text("accepted_generation"),
		nativeAcknowledged: integer("native_acknowledged", { mode: "boolean" })
			.notNull()
			.default(false),
		nativeSubmitted: integer("native_submitted", { mode: "boolean" })
			.notNull()
			.default(false),
		predecessorSourceId: text("predecessor_source_id"),
		nativeOperationId: text("native_operation_id"),
		controlRevision: integer("control_revision").notNull().default(0),
		id: text("id").primaryKey(),
		bankId: text("bank_id")
			.notNull()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		epoch: integer("epoch").notNull(),
		eventId: text("event_id").notNull(),
		lineageId: text("lineage_id").notNull(),
		conversationId: text("conversation_id"),
		messageId: text("message_id"),
		text: text("text").notNull(),
		context: text("context").notNull(),
		textHash: text("text_hash").notNull(),
		assertedAt: integer("asserted_at", { mode: "timestamp" }).notNull(),
		explicitEditAt: integer("explicit_edit_at", { mode: "timestamp" }),
		acknowledgedFactsJson: text("acknowledged_facts_json")
			.notNull()
			.default("[]"),
		state: text("state").notNull().default("pending"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => ({
		event: uniqueIndex("memory_source_event_idx").on(t.userId, t.eventId),
		bank: index("memory_source_bank_idx").on(t.bankId, t.state),
		message: index("memory_source_context_message_idx").on(
			t.bankId,
			t.epoch,
			t.messageId,
		),
	}),
);
export const memoryPublishedRows = sqliteTable(
	"memory_published_rows",
	{
		id: text("id").primaryKey(),
		bankId: text("bank_id")
			.notNull()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		generation: text("generation").notNull(),
		epoch: integer("epoch").notNull(),
		nativeId: text("native_id").notNull(),
		text: text("text").notNull(),
		nativeText: text("native_text").notNull(),
		sourceIdsJson: text("source_ids_json").notNull(),
		sourceFingerprintsJson: text("source_fingerprints_json").notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
	},
	(t) => ({
		generation: index("memory_published_generation_idx").on(
			t.bankId,
			t.generation,
		),
	}),
);
/**
 * The Memory page's Overview (Memory part 3): one paragraph per bank, written
 * by the local model when the person opens it, from the entries the page shows
 * as current. One row per bank, no history. Triggers (migration 144) delete it
 * whenever the bank's entries can change; only `memory-profile/overview.ts`
 * reads it, so it never reaches a chat.
 */
export const memoryOverviews = sqliteTable(
	"memory_overviews",
	{
		bankId: text("bank_id")
			.primaryKey()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		language: text("language").notNull(),
		text: text("text").notNull(),
		entriesHash: text("entries_hash").notNull(),
		writtenFrom: integer("written_from").notNull(),
		currentCount: integer("current_count").notNull(),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => ({ user: index("memory_overviews_user_idx").on(t.userId) }),
);
/**
 * A native fact's kind and subject, and the date of its event (Memory part 2).
 * Keyed by bank and Hindsight fact id, so it goes with its bank. Publication
 * copies the labels Hindsight's extraction wrote into a fact's tags; the
 * classifier (the label migration, the fallback) writes the rest. Recall and
 * the Memory page read labels here and nowhere else.
 */
export const memoryFactLabels = sqliteTable(
	"memory_fact_labels",
	{
		bankId: text("bank_id")
			.notNull()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		nativeFactId: text("native_fact_id").notNull(),
		kind: text("kind"),
		subject: text("subject"),
		origin: text("origin", { enum: ["extraction", "classifier"] }).notNull(),
		eventAt: integer("event_at", { mode: "timestamp_ms" }),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [primaryKey({ columns: [table.bankId, table.nativeFactId] })],
);
/**
 * What the label relabel looked at and changed (Memory config 3): one row per
 * fact whose temporary label it re-classified, with the label the fact held
 * before, so it is not asked again and a rollback restores exactly what the
 * relabel changed. Keyed by bank and Hindsight fact id like the labels, so it
 * goes with its bank. Only `label-relabel.ts` reads or writes it.
 */
export const memoryLabelRelabels = sqliteTable(
	"memory_label_relabels",
	{
		bankId: text("bank_id")
			.notNull()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		nativeFactId: text("native_fact_id").notNull(),
		previousKind: text("previous_kind"),
		previousSubject: text("previous_subject"),
		previousOrigin: text("previous_origin", {
			enum: ["extraction", "classifier"],
		}).notNull(),
		/** The label the relabel wrote (when `changed`), or the one it left. */
		kind: text("kind"),
		subject: text("subject"),
		/** Whether the relabel wrote a new label: false when the fact stayed temporary. */
		changed: integer("changed", { mode: "boolean" }).notNull(),
		relabelledAt: integer("relabelled_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(table) => [primaryKey({ columns: [table.bankId, table.nativeFactId] })],
);
export const memoryRevocations = sqliteTable(
	"memory_revocations",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		bankId: text("bank_id")
			.notNull()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		epoch: integer("epoch").notNull(),
		sourceId: text("source_id"),
		nativeFactId: text("native_fact_id"),
		nativeTextHash: text("native_text_hash"),
		actionId: text("action_id"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => ({ bank: index("memory_revocations_bank_idx").on(t.bankId, t.epoch) }),
);
export const memoryActions = sqliteTable(
	"memory_actions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		bankId: text("bank_id")
			.notNull()
			.references(() => memoryBanks.id, { onDelete: "cascade" }),
		epoch: integer("epoch").notNull(),
		requestId: text("request_id").notNull(),
		kind: text("kind").notNull(),
		generation: text("generation"),
		rowId: text("row_id"),
		text: text("text"),
		intentJson: text("intent_json"),
		previousText: text("previous_text"),
		resultRowId: text("result_row_id"),
		exclusionAcknowledged: integer("exclusion_acknowledged", {
			mode: "boolean",
		})
			.notNull()
			.default(false),
		cleanupPending: integer("cleanup_pending", { mode: "boolean" })
			.notNull()
			.default(false),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
	(t) => ({
		request: uniqueIndex("memory_actions_request_idx").on(
			t.userId,
			t.requestId,
		),
	}),
);
export const memoryControlIntervals = sqliteTable("memory_control_intervals", {
	id: text("id").primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => users.id, { onDelete: "cascade" }),
	enabled: integer("enabled", { mode: "boolean" }).notNull(),
	startedAt: integer("started_at", { mode: "timestamp" }).notNull(),
	endedAt: integer("ended_at", { mode: "timestamp" }),
	epoch: integer("epoch").notNull(),
});
export const memoryMigrationManifests = sqliteTable(
	"memory_migration_manifests",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		epoch: integer("epoch").notNull(),
		status: text("status").notNull(),
		manifestJson: text("manifest_json").notNull(),
		checkpointJson: text("checkpoint_json"),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.default(sql`(unixepoch())`),
	},
);
export const memoryDeliveryJobs = sqliteTable(
	"memory_delivery_jobs",
	{
		cleanupSettled: integer("cleanup_settled", { mode: "boolean" })
			.notNull()
			.default(false),
		nativeOperationIdsJson: text("native_operation_ids_json")
			.notNull()
			.default("[]"),
		nativeBaseUrl: text("native_base_url"),
		nativeCredentialHash: text("native_credential_hash"),
		controlRevision: integer("control_revision").notNull().default(0),
		...jobColumns(),
		bankId: text("bank_id").notNull(),
		tenantId: text("tenant_id"),
		epoch: integer("epoch").notNull(),
		kind: text("kind").notNull(),
		sourceId: text("source_id"),
		actionId: text("action_id"),
		requestId: text("request_id").notNull(),
	},
	(t) => ({
		live: liveClaimIndex("memory_delivery_jobs_live_claim_idx", t),
		request: uniqueIndex("memory_delivery_jobs_request_idx").on(
			t.userId,
			t.requestId,
		),
	}),
);
export const memoryDeliveryAttempts = sqliteTable(
	"memory_delivery_attempts",
	{
		...jobAttemptColumns({ jobId: () => memoryDeliveryJobs.id }),
	},
	(t) => ({ ...jobAttemptIndexes("memory_delivery_attempts", t) }),
);

export const memoryHistoryChoices = sqliteTable(
	"memory_history_choices",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		requestId: text("request_id").notNull(),
		choice: text("choice").notNull(),
		cutoff: integer("cutoff", { mode: "timestamp" }).notNull(),
		decidedAt: integer("decided_at", { mode: "timestamp" }).notNull(),
		policyVersion: text("policy_version").notNull(),
		epoch: integer("epoch").notNull(),
	},
	(t) => ({
		request: uniqueIndex("memory_history_choices_request_idx").on(
			t.userId,
			t.requestId,
		),
	}),
);

/** Content-free foreground admission leases; no user/source identifiers. */
export const memoryForegroundLeases = sqliteTable(
	"memory_foreground_leases",
	{
		id: text("id").primaryKey(),
		expiresAt: integer("expires_at").notNull(),
	},
	(table) => ({
		expiryIdx: index("memory_foreground_expiry_idx").on(table.expiresAt),
	}),
);

/** Exact, operator-authorized historical cohort. Starting it is a separate owner choice. */
export const memoryQuarantineSessions = sqliteTable(
	"memory_quarantine_sessions",
	{
		userId: text("user_id")
			.primaryKey()
			.references(() => memoryAccounts.userId, { onDelete: "cascade" }),
		manifestId: text("manifest_id")
			.notNull()
			.references(() => memoryMigrationManifests.id, { onDelete: "cascade" }),
		epoch: integer("epoch").notNull(),
		controlRevision: integer("control_revision").notNull(),
		cutoff: integer("cutoff", { mode: "timestamp" }).notNull(),
		policyVersion: text("policy_version").notNull(),
		cohortHash: text("cohort_hash").notNull(),
		manifestHash: text("manifest_hash").notNull(),
		allowedCohortHash: text("allowed_cohort_hash").notNull(),
		deniedSourceIdsJson: text("denied_source_ids_json").notNull(),
		cohortCount: integer("cohort_count").notNull(),
		startRequestId: text("start_request_id"),
		startedAt: integer("started_at", { mode: "timestamp" }),
		reviewPolicyVersion: text("review_policy_version").notNull(),
	},
);

/** Owner review data has no embeddings, normal Memory support or native fact reference. */
export const memoryQuarantineDrafts = sqliteTable(
	"memory_quarantine_drafts",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => memoryQuarantineSessions.userId, {
				onDelete: "cascade",
			}),
		messageId: text("message_id").references(() => messages.id, {
			onDelete: "set null",
		}),
		scopeKey: text("scope_key").notNull(),
		textHash: text("text_hash").notNull(),
		assertedAt: integer("asserted_at", { mode: "timestamp" }).notNull(),
		ordinal: integer("ordinal").notNull(),
		text: text("text"),
		decision: text("decision", { enum: ["keep", "discard"] }),
		decisionRequestId: text("decision_request_id"),
		decisionTextHash: text("decision_text_hash"),
	},
	(table) => ({
		byText: uniqueIndex("memory_quarantine_draft_text_idx").on(
			table.userId,
			table.scopeKey,
			table.textHash,
		),
		sourceOrdinal: uniqueIndex("memory_quarantine_draft_ordinal_idx").on(
			table.userId,
			table.messageId,
			table.ordinal,
		),
		decisionRequest: uniqueIndex("memory_quarantine_draft_request_idx").on(
			table.userId,
			table.decisionRequestId,
		),
	}),
);
