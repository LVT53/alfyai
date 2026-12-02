import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "$lib/server/db";
import {
	atlasJobs,
	conversations,
	messages,
	projects,
} from "$lib/server/db/schema";
import type {
	AtlasJobStatus,
	AtlasProfile,
} from "$lib/server/services/atlas/public-types";
import type { PendingAttachment } from "$lib/server/services/knowledge/types";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import type { PendingSkillSelection } from "$lib/server/services/skills/types";
import type { ConversationBatchResult } from "$lib/shared/conversation-batch";
import { DEFAULT_CONVERSATION_TITLE } from "$lib/shared/conversation-title";
import { recordConversationAnalytics } from "./analytics";
// The store, not the chat-turn facade: the facade reaches this file through the
// turn's preflight, so importing it here would close a cycle.
import { listWaitingAskConversationIds } from "./chat-turn/ask-questions";
import type { ConversationForkListSummary } from "./conversation-forks";
import { getConversationForkSummaries } from "./conversation-forks";
import {
	prepareConversationMemoryMove,
	usesNativeMemory,
} from "./memory-profile/chat-delivery";
import { enqueueMemoryMutation } from "./memory-profile/delivery-job";

type CreateConversationOptions = {
	projectId?: string | null;
	/**
	 * Incognito, one-way: the ONLY place the flag can be set true from the
	 * outside without going through the empty-conversation PATCH guard. A
	 * landing-page arm-before-creation choice rides in on the same request
	 * that makes the conversation, so there is never a window where the
	 * conversation exists without it (see docs/plans/incognito-one-way-spec.md).
	 * `false`/absent both mean "not incognito" — there is no way to request
	 * `false` explicitly, because that is never a meaningful thing to ask for.
	 */
	memoryIncognito?: boolean;
};

function toConversation(row: typeof conversations.$inferSelect): Conversation {
	return {
		id: row.id,
		title: row.title,
		projectId: row.projectId ?? null,
		status: row.status as Conversation["status"],
		sealedAt: row.sealedAt ? row.sealedAt.getTime() / 1000 : null,
		sidebarPinned: row.sidebarPinned,
		sidebarSortOrder: row.sidebarSortOrder ?? null,
		memoryIncognito: row.memoryIncognito,
		createdAt: row.createdAt.getTime() / 1000,
		updatedAt: row.updatedAt.getTime() / 1000,
	};
}

function sortConversationList(
	items: ConversationListItem[],
): ConversationListItem[] {
	return items.sort((a, b) => {
		if (a.sidebarPinned !== b.sidebarPinned) {
			return a.sidebarPinned ? -1 : 1;
		}
		if (a.sidebarPinned) {
			return (
				(a.sidebarSortOrder ?? Number.MAX_SAFE_INTEGER) -
					(b.sidebarSortOrder ?? Number.MAX_SAFE_INTEGER) ||
				b.updatedAt - a.updatedAt
			);
		}
		return b.updatedAt - a.updatedAt;
	});
}

export async function createConversation(
	userId: string,
	title?: string,
	options: CreateConversationOptions = {},
): Promise<Conversation> {
	const id = randomUUID();
	const projectId = options.projectId ?? null;
	const [conversation] = await db
		.insert(conversations)
		.values({
			id,
			userId,
			title: title ?? DEFAULT_CONVERSATION_TITLE,
			projectId,
			...(options.memoryIncognito ? { memoryIncognito: true } : {}),
		})
		.returning();
	// Opportunistically flush any pending idle judge runs for this user now that
	// they have started a new conversation (prior conversation is likely idle).
	if (!usesNativeMemory(userId))
		void import("$lib/server/services/memory-judge/runner")
			.then(({ flushPendingJudgeRuns }) => flushPendingJudgeRuns(userId))
			.catch(() => {});
	recordConversationAnalytics({
		conversationId: conversation.id,
		userId,
		title: conversation.title,
		createdAt: conversation.createdAt,
	}).catch(() => undefined);

	return toConversation(conversation);
}

/**
 * Carry the owner's chat into an editable, unsent draft in the same project.
 * Compression must succeed before we create the destination.
 */
export async function carryOverConversation(input: {
	userId: string;
	conversationId: string;
	modelId: import("$lib/model-types").ModelId;
	signal: AbortSignal;
}): Promise<Conversation | null> {
	const source = await getConversation(input.userId, input.conversationId);
	if (!source || source.memoryIncognito) return null;
	const { getOrphanedStream } = await import("./chat-turn/active-streams");
	if (getOrphanedStream(input)) throw new Error("Chat is generating");

	const {
		formatContextCompressionSnapshotForPrompt,
		getLatestValidContextCompressionSnapshot,
		listContextCompressionSourceMessages,
		runContextCompression,
	} = await import("./context-compression");
	const [messages, priorSnapshot] = await Promise.all([
		listContextCompressionSourceMessages(source.id),
		getLatestValidContextCompressionSnapshot(input),
	]);
	const pending = messages.filter(
		(message) =>
			message.messageSequence > (priorSnapshot?.sourceEndMessageSequence ?? 0),
	);
	let snapshot = priorSnapshot;
	if (pending.length > 0) {
		const { sendJsonControlMessage } = await import(
			"./normal-chat-control-model"
		);
		const signal = AbortSignal.any([input.signal, AbortSignal.timeout(90_000)]);
		snapshot = await runContextCompression({
			conversationId: source.id,
			userId: input.userId,
			trigger: "manual",
			selectedModelId: input.modelId,
			controlMessageSender: (message, model, options) =>
				sendJsonControlMessage(message, model, { ...options, signal }),
			sourceMessages: pending,
			persist: false,
			priorSnapshot,
		});
	}
	if (snapshot?.status !== "valid") throw new Error("No usable chat summary");
	input.signal.throwIfAborted();

	const { upsertConversationDraft } = await import("./conversation-drafts");
	const draftText = formatContextCompressionSnapshotForPrompt(snapshot, false);
	const destination = await createConversation(input.userId, undefined, {
		projectId: source.projectId,
	});
	try {
		const draft = await upsertConversationDraft({
			userId: input.userId,
			conversationId: destination.id,
			draftText,
			selectedAttachmentIds: [],
		});
		if (!draft) throw new Error("Could not save chat summary");
		return destination;
	} catch (error) {
		await deleteConversation(input.userId, destination.id);
		throw error;
	}
}

export async function listConversations(
	userId: string,
): Promise<ConversationListItem[]> {
	const result = await db
		.select()
		.from(conversations)
		.where(eq(conversations.userId, userId))
		.orderBy(desc(conversations.updatedAt));

	if (result.length === 0) {
		return [];
	}

	const conversationIdsWithMessages = await db
		.selectDistinct({ conversationId: messages.conversationId })
		.from(messages)
		.where(
			inArray(
				messages.conversationId,
				result.map((conversation) => conversation.id),
			),
		);

	const visibleConversationIds = new Set(
		conversationIdsWithMessages.map((row) => row.conversationId),
	);

	const visibleConversations = sortConversationList(
		result
			.filter((conv) => visibleConversationIds.has(conv.id))
			.map((conv) => toConversation(conv)),
	);
	const forkSummaries = await getConversationForkSummaries(
		userId,
		visibleConversations.map((conversation) => conversation.id),
	);
	const completedAtlasRows = await db
		.select({
			id: atlasJobs.id,
			conversationId: atlasJobs.conversationId,
			title: atlasJobs.title,
			completedAt: atlasJobs.completedAt,
			updatedAt: atlasJobs.updatedAt,
		})
		.from(atlasJobs)
		.where(
			and(
				eq(atlasJobs.userId, userId),
				eq(atlasJobs.status, "succeeded"),
				inArray(
					atlasJobs.conversationId,
					visibleConversations.map((conversation) => conversation.id),
				),
			),
		)
		.orderBy(desc(atlasJobs.updatedAt));
	const atlasBadgeByConversation = new Map<
		string,
		ConversationListItem["atlasBadge"]
	>();
	for (const row of completedAtlasRows) {
		if (!atlasBadgeByConversation.has(row.conversationId)) {
			atlasBadgeByConversation.set(row.conversationId, {
				jobId: row.id,
				status: "succeeded",
				label: row.title,
				completedAt: row.completedAt ? row.completedAt.getTime() / 1000 : null,
				updatedAt: row.updatedAt.getTime() / 1000,
			});
		}
	}

	// "Ask me first": the chats whose saved reply asked a question that waits, in one
	// query over the visible chats.
	const waitingForAnswer = await listWaitingAskConversationIds({
		userId,
		conversationIds: visibleConversations.map(
			(conversation) => conversation.id,
		),
	});

	return visibleConversations.map((conversation) => {
		const forkSummary = forkSummaries.get(conversation.id);
		const atlasBadge = atlasBadgeByConversation.get(conversation.id) ?? null;
		return {
			...conversation,
			...(forkSummary ? { forkSummary } : {}),
			...(atlasBadge ? { atlasBadge } : {}),
			...(waitingForAnswer.has(conversation.id)
				? { waitingForAnswer: true as const }
				: {}),
		};
	});
}

export async function getConversation(
	userId: string,
	conversationId: string,
): Promise<Conversation | null> {
	const [conversation] = await db
		.select()
		.from(conversations)
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		);
	if (!conversation) {
		return null;
	}
	return toConversation(conversation);
}

export async function getConversationUserId(
	conversationId: string,
): Promise<string | null> {
	const [conversation] = await db
		.select({ userId: conversations.userId })
		.from(conversations)
		.where(eq(conversations.id, conversationId))
		.limit(1);

	return conversation?.userId ?? null;
}

// Whether a message id is actually part of a given conversation. Callers that
// accept a client-supplied messageId alongside a conversationId need this:
// the two are independent inputs, and a foreign-key check alone only proves
// the message exists SOMEWHERE, not that it belongs where the caller claims.
export async function messageBelongsToConversation(
	messageId: string,
	conversationId: string,
): Promise<boolean> {
	const [message] = await db
		.select({ id: messages.id })
		.from(messages)
		.where(
			and(
				eq(messages.id, messageId),
				eq(messages.conversationId, conversationId),
			),
		)
		.limit(1);

	return message !== undefined;
}

// Shared by every owned-conversation field update below (rename, touch,
// project move) so the auth-scoped update/where/returning shape lives once
// instead of being copy-pasted per field.
async function updateOwnedConversationFields(
	userId: string,
	conversationId: string,
	patch: Partial<typeof conversations.$inferInsert>,
): Promise<Conversation | null> {
	const [conversation] = await db
		.update(conversations)
		.set(patch)
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		)
		.returning();
	if (!conversation) {
		return null;
	}
	return toConversation(conversation);
}

// Renaming a conversation (manual rename, or the automatic title written after
// a turn, nameUntitledConversation below) is a label change, not conversation
// activity — it must not bump `updatedAt`, for the same reason a project-folder
// move must not (see moveConversationToProject below). Automatic title
// generation always runs after the turn that produced it has already called
// `touchConversation` (send/stream call it at real turn completion), so skipping
// the bump here does not hide a brand-new chat from the sidebar or the home
// "recent" rail — the turn's own touch already surfaced it.
export async function updateConversationTitle(
	userId: string,
	conversationId: string,
	title: string,
): Promise<Conversation | null> {
	return updateOwnedConversationFields(userId, conversationId, { title });
}

// A generated title takes a few seconds to arrive. Written with the check in
// the same statement, so a rename made in between stays: null means the
// conversation is not this person's, or something has already named it. Like
// a rename, it does not bump `updatedAt`.
export async function nameUntitledConversation(
	userId: string,
	conversationId: string,
	title: string,
): Promise<Conversation | null> {
	const [conversation] = await db
		.update(conversations)
		.set({ title })
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
				inArray(conversations.title, [DEFAULT_CONVERSATION_TITLE, ""]),
			),
		)
		.returning();
	return conversation ? toConversation(conversation) : null;
}

export async function deleteConversation(
	userId: string,
	conversationId: string,
): Promise<boolean> {
	const result = await db
		.delete(conversations)
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		)
		.returning();
	return result.length > 0;
}

export async function touchConversation(
	userId: string,
	conversationId: string,
): Promise<Conversation | null> {
	return updateOwnedConversationFields(userId, conversationId, {
		updatedAt: new Date(),
	});
}

export async function setConversationSidebarPinned(
	userId: string,
	conversationId: string,
	sidebarPinned: boolean,
): Promise<Conversation | null> {
	if (!sidebarPinned) {
		const [conversation] = await db
			.update(conversations)
			.set({ sidebarPinned: false, sidebarSortOrder: null })
			.where(
				and(
					eq(conversations.id, conversationId),
					eq(conversations.userId, userId),
				),
			)
			.returning();
		return conversation ? toConversation(conversation) : null;
	}

	const [currentTop] = await db
		.select({ sidebarSortOrder: conversations.sidebarSortOrder })
		.from(conversations)
		.where(
			and(
				eq(conversations.userId, userId),
				eq(conversations.sidebarPinned, true),
			),
		)
		.orderBy(asc(conversations.sidebarSortOrder))
		.limit(1);
	const nextSortOrder = (currentTop?.sidebarSortOrder ?? 1) - 1;
	const [conversation] = await db
		.update(conversations)
		.set({ sidebarPinned: true, sidebarSortOrder: nextSortOrder })
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		)
		.returning();
	return conversation ? toConversation(conversation) : null;
}

// One id's answer in a batch: the updated chat, or `not_found` when the update
// matched no row of this person's (someone else's chat reads as missing, and so
// does one that is already gone).
function toBatchResult(
	id: string,
	conversation: Conversation | null,
): ConversationBatchResult<Conversation> {
	return conversation
		? { id, ok: true, conversation }
		: { id, ok: false, error: "not_found" };
}

/**
 * Pins or unpins several chats, each exactly as `setConversationSidebarPinned`
 * does one, and answers per id in the order the ids came. Pinning puts a chat
 * on top of the Pinned list, so the chat pinned last ends up first: the ids
 * are walked backwards, and the first id ends on top with the rest below it in
 * the order given.
 */
export async function setConversationsSidebarPinned(
	userId: string,
	conversationIds: string[],
	sidebarPinned: boolean,
): Promise<ConversationBatchResult<Conversation>[]> {
	const order = conversationIds.map((id, index) => ({ id, index }));
	if (sidebarPinned) {
		order.reverse();
	}
	const results: ConversationBatchResult<Conversation>[] = [];
	for (const { id, index } of order) {
		results[index] = toBatchResult(
			id,
			await setConversationSidebarPinned(userId, id, sidebarPinned),
		);
	}
	return results;
}

/**
 * Incognito, one-way: arms the flag, and only that. It takes no value,
 * because `false` is never a legal write — the PATCH route refuses it with a
 * 409 (docs/plans/incognito-one-way-spec.md §1) and this is the only place
 * that writes the column, so a boolean parameter here would be nothing but
 * an invitation to make it legal again.
 */
export async function setConversationMemoryIncognito(
	userId: string,
	conversationId: string,
): Promise<Conversation | null> {
	const [conversation] = await db
		.update(conversations)
		.set({ memoryIncognito: true })
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		)
		.returning();
	return conversation ? toConversation(conversation) : null;
}

/**
 * True once anything has been sent in the conversation. The one-way incognito
 * guard in the PATCH route uses this to decide whether `memoryIncognito: true`
 * is still a legal write (see docs/plans/incognito-one-way-spec.md §1): a
 * message already sent through a normal conversation may have been learned
 * into memory before the flag flips, so arming incognito after the fact would
 * promise something it cannot make true retroactively.
 */
export async function conversationHasMessages(
	conversationId: string,
): Promise<boolean> {
	const [row] = await db
		.select({ id: messages.id })
		.from(messages)
		.where(eq(messages.conversationId, conversationId))
		.limit(1);
	return Boolean(row);
}

export async function savePinnedConversationSidebarOrder(
	userId: string,
	orderedIds: string[],
): Promise<void> {
	if (orderedIds.length === 0) return;
	if (new Set(orderedIds).size !== orderedIds.length) {
		throw new Error("orderedIds must not contain duplicates");
	}

	const rows = await db
		.select({
			id: conversations.id,
			sidebarPinned: conversations.sidebarPinned,
		})
		.from(conversations)
		.where(
			and(
				eq(conversations.userId, userId),
				inArray(conversations.id, orderedIds),
			),
		);

	if (
		rows.length !== orderedIds.length ||
		rows.some((row) => !row.sidebarPinned)
	) {
		throw new Error("orderedIds must contain only owned pinned conversations");
	}

	db.transaction((tx) => {
		for (const [index, conversationId] of orderedIds.entries()) {
			tx.update(conversations)
				.set({ sidebarSortOrder: index })
				.where(
					and(
						eq(conversations.id, conversationId),
						eq(conversations.userId, userId),
						eq(conversations.sidebarPinned, true),
					),
				)
				.run();
		}
	});
}

async function userOwnsProject(
	userId: string,
	projectId: string,
): Promise<boolean> {
	const [project] = await db
		.select({ id: projects.id })
		.from(projects)
		.where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
		.limit(1);
	return project !== undefined;
}

// The row update of every project move, single and bulk, so the rule below
// exists once. The caller has already checked that `projectId` is the person's
// own (or null); the update itself is scoped to the person's own chat.
//
// Moving a conversation into (or out of) a folder is an organizational
// change, not conversation activity — it must not bump `updatedAt`.
// `listConversations`'s sidebar sort and the home page's "recent" rail
// (home-summary.ts readRecent) both order by this column, and
// `touchConversation` (called at real turn completion in send/stream) is
// the sole intentional activity bump; a move must not duplicate it.
async function setOwnedConversationProject(
	userId: string,
	conversationId: string,
	projectId: string | null,
): Promise<Conversation | null> {
	let updated: typeof conversations.$inferSelect | undefined;
	await enqueueMemoryMutation((tx) => {
		const owned = and(
			eq(conversations.id, conversationId),
			eq(conversations.userId, userId),
		);
		const previous = tx.select().from(conversations).where(owned).get();
		if (!previous) return [];
		if (
			projectId !== null &&
			!tx
				.select({ id: projects.id })
				.from(projects)
				.where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
				.get()
		)
			return [];
		const jobs = prepareConversationMemoryMove(tx, previous, projectId);
		updated = tx
			.update(conversations)
			.set({ projectId })
			.where(owned)
			.returning()
			.get();
		return jobs;
	});
	return updated ? toConversation(updated) : null;
}

export async function moveConversationToProject(
	userId: string,
	conversationId: string,
	projectId: string | null,
): Promise<Conversation | null> {
	const [existingConversation] = await db
		.select({ projectId: conversations.projectId })
		.from(conversations)
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		)
		.limit(1);
	if (!existingConversation) return null;

	if (projectId !== null && !(await userOwnsProject(userId, projectId))) {
		return null;
	}

	return setOwnedConversationProject(userId, conversationId, projectId);
}

/**
 * Moves several chats into a project, or out of any (`projectId` null), each
 * exactly as `moveConversationToProject` moves one, and answers per id in the
 * order the ids came. The project is checked once: when it is not the
 * person's own the answer is `null` and no chat has changed.
 */
export async function moveConversationsToProject(
	userId: string,
	conversationIds: string[],
	projectId: string | null,
): Promise<ConversationBatchResult<Conversation>[] | null> {
	if (projectId !== null && !(await userOwnsProject(userId, projectId))) {
		return null;
	}

	const results: ConversationBatchResult<Conversation>[] = [];
	for (const id of conversationIds) {
		results.push(
			toBatchResult(
				id,
				await setOwnedConversationProject(userId, id, projectId),
			),
		);
	}
	return results;
}

// Relocated out of the former src/lib/types.ts god-module
// (architecture-deepening T1); these types carry no behavior change, only
// a new home next to the conversation service that owns them.

// Conversation interface: id, title, createdAt, updatedAt (Unix timestamps)
export interface Conversation {
	id: string;
	title: string;
	projectId?: string | null;
	status?: "open" | "sealed";
	sealedAt?: number | null;
	sidebarPinned: boolean;
	sidebarSortOrder: number | null;
	// Incognito: this conversation is excluded from the memory pipeline both
	// ways — nothing is learned from it and no memory/project context is
	// injected into its prompts. Optional in the type (older payloads omit it);
	// always present at runtime from toConversation(), defaulting to false.
	memoryIncognito?: boolean;
	createdAt: number; // Unix timestamp
	updatedAt: number; // Unix timestamp
}

// ConversationListItem interface: id, title, updatedAt
export interface ConversationListItem {
	id: string;
	title: string;
	updatedAt: number; // Unix timestamp
	projectId?: string | null;
	sidebarPinned: boolean;
	sidebarSortOrder: number | null;
	/** Memory is off for this conversation — the sidebar draws a mask. */
	memoryIncognito?: boolean;
	forkSummary?: ConversationForkListSummary;
	atlasBadge?: {
		jobId?: string;
		status: AtlasJobStatus;
		label?: string | null;
		completedAt?: number | null;
		updatedAt?: number;
	} | null;
	/**
	 * Alfy asked a question in this chat ("Ask me first") that waits for an answer
	 * (or whose answer did not go through): the sidebar marks the chat. Present only
	 * when true.
	 */
	waitingForAnswer?: true;
}

export interface ConversationDraft {
	conversationId: string;
	draftText: string;
	selectedAttachmentIds: string[];
	selectedAttachments: PendingAttachment[];
	selectedLinkedSources: LinkedContextSource[];
	pendingSkill: PendingSkillSelection | null;
	atlasMode?: boolean;
	atlasProfile?: AtlasProfile | null;
	clientAtlasTurnId?: string | null;
	updatedAt: number;
}
