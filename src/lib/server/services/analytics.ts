import * as crypto from "node:crypto";
import {
	and,
	asc,
	count,
	eq,
	gte,
	inArray,
	like,
	lt,
	notInArray,
	sql,
} from "drizzle-orm";
import { getProviderIdFromModelId, isProviderModelId } from "$lib/model-types";
import type { SessionUser } from "$lib/server/services/auth-types";
import { getConfig, getParallelFreeMonthlyUsd } from "../config-store";
import { db } from "../db";
import {
	activityEvents,
	analyticsConversations,
	conversations,
	imageSearchAttempts,
	messageAnalytics,
	messages,
	normalChatAttempts,
	normalChatTurns,
	providerModelPriceWindows,
	providerModels,
	providers,
	usageEvents,
	users,
} from "../db/schema";
import {
	TurnLedgerConflictError,
	TurnLedgerScopeError,
	withTurnLedgerStorage,
} from "./chat-turn/turn-ledger-errors";
import {
	getPictureAnalytics,
	type PictureSearchMonth,
} from "./image-search-analytics/monthly";

export type UsageSource = "provider" | "estimated" | "legacy_estimate";

export interface ProviderUsageSnapshot {
	promptTokens?: number;
	cachedInputTokens?: number;
	cacheHitTokens?: number;
	cacheMissTokens?: number;
	completionTokens?: number;
	reasoningTokens?: number;
	totalTokens?: number;
	// Input tokens of the LAST model step only (promptTokens sums every step
	// of a multi-step tool loop). This is the size of the prompt the model
	// actually saw at the end of the turn, which is what the context usage
	// ring reports. Not billed separately.
	lastStepPromptTokens?: number;
	source?: UsageSource;
}

export interface AnalyticsParams {
	/** Completion-ledger identity. Association/order are owned here, not by callers. */
	turnSegmentId?: string;
	messageId: string;
	conversationId: string;
	userId: string;
	model: string;
	modelDisplayName?: string | null;
	promptTokens?: number;
	completionTokens?: number;
	reasoningTokens?: number;
	generationTimeMs?: number;
	// ADR-0042 amendment — server stream-timeline marks (ms elapsed since turn
	// start, measured server-side; NOT browser-network-inclusive). Optional:
	// a turn with no reasoning has no firstThinkingMs, and a stopped/errored
	// turn only carries whichever marks it reached before it ended.
	firstByteMs?: number;
	firstThinkingMs?: number;
	firstTokenMs?: number;
	providerUsage?: ProviderUsageSnapshot | null;
}

type UsageRow = typeof usageEvents.$inferSelect & {
	// Read-only association, derived inside analytics. Billing identity stays put.
	ledgerLinkedMessage?: boolean;
};

/** Keep billing at attempt grain and project saved-message joins at read time. */
async function loadDashboardUsageRows(): Promise<UsageRow[]> {
	const associations = db
		.select({ eventId: usageEvents.id, messageId: normalChatTurns.messageId })
		.from(normalChatAttempts)
		.innerJoin(
			normalChatTurns,
			eq(normalChatTurns.segmentId, normalChatAttempts.segmentId),
		)
		.innerJoin(
			usageEvents,
			and(
				eq(
					usageEvents.id,
					sql<string>`'turn-attempt:' || ${normalChatAttempts.attemptId}`,
				),
				eq(usageEvents.conversationId, normalChatTurns.conversationId),
			),
		)
		.innerJoin(
			conversations,
			and(
				eq(conversations.id, normalChatTurns.conversationId),
				eq(conversations.userId, usageEvents.userId),
			),
		)
		.all();
	const messageByEvent = new Map(
		associations.map((row) => [row.eventId, row.messageId]),
	);
	return db
		.select()
		.from(usageEvents)
		.all()
		.map((row) => {
			const messageId = messageByEvent.get(row.id);
			return messageId ? { ...row, messageId, ledgerLinkedMessage: true } : row;
		});
}

/** A saved turn contributes one duration, regardless of its billed children. */
function generationDurations(
	rows: UsageRow[],
	context: AnalyticsQueryContext,
): number[] {
	const durations: number[] = [];
	const linked = new Map<string, number>();
	for (const row of rows) {
		if (row.ledgerLinkedMessage) {
			linked.set(
				row.messageId,
				(linked.get(row.messageId) ?? 0) + (row.generationTimeMs ?? 0),
			);
		} else {
			durations.push(row.generationTimeMs ?? 0);
		}
	}
	for (const [messageId, attemptsDuration] of linked) {
		durations.push(
			context.messageAnalyticsById.get(messageId)?.generationTimeMs ??
				attemptsDuration,
		);
	}
	return durations;
}

type AnalyticsUser = Pick<SessionUser, "id" | "role">;

export type AnalyticsTimelineGranularity = "weekly" | "monthly" | "yearly";

export interface AnalyticsDashboardReadParams {
	user: AnalyticsUser;
	mock?: boolean;
	historicalTimeline?: boolean;
	month?: string | null;
	systemMonth?: string | null;
	timeline?: string | null;
	excludedUserIds?: string[];
	// Analytics overhaul (backend half) — admin-only narrowing filters over
	// the system/tools/commandsAndSkills/latencyByPromptBucket sections.
	// Ignored for a non-admin caller (only their own personal section is ever
	// returned regardless).
	userId?: string | null;
	modelId?: string | null;
	providerId?: string | null;
}

// A modelId that no longer resolves to an enabled providers/provider_models
// pair — the model was deleted (or its provider was) since the calls that
// reference it were recorded — surfaces as "removed" rather than silently
// dropping from the breakdown. "disabled" is a model/provider that still
// exists but is turned off. Built-in "model1"/"model2" are always "active"
// (they're config-driven, not rows in provider_models).
export type ModelAvailability = "active" | "disabled" | "removed";

interface AnalyticsByModelRow {
	model: string;
	displayName?: string;
	providerDisplayName?: string | null;
	msgCount: number;
	promptTokens?: number;
	cachedInputTokens?: number;
	outputTokens?: number;
	reasoningTokens?: number;
	totalTokens?: number;
	totalCostUsd: number;
	// Analytics overhaul (backend half) — resolved against the CURRENT
	// providers/provider_models tables at read time, so an admin can tell a
	// still-billable model apart from one that only appears because of
	// historical usage_events rows.
	availability?: ModelAvailability;
	// Average reasoning-token count and first-token/generation-time
	// percentiles for this model's messages, joined from message_analytics
	// by message_id. Undefined fields mean no message_analytics rows joined
	// (e.g. every call predates the ADR-0042 timing marks); a present field
	// with value `null` means rows joined but none carried that mark.
	avgReasoningTokens?: number;
	firstTokenP50Ms?: number | null;
	firstTokenP90Ms?: number | null;
	generationP50Ms?: number | null;
}

export interface ToolActivitySummary {
	name: string;
	calls: number;
	failed: number;
	cached: number;
	p50DurationMs: number | null;
}

export type CommandOrSkillActivityKind = Exclude<
	(typeof activityEvents.$inferSelect)["kind"],
	"tool_call"
>;

export interface CommandOrSkillActivitySummary {
	kind: CommandOrSkillActivityKind;
	name: string;
	count: number;
}

export const PROMPT_TOKEN_BUCKETS = [
	"<10k",
	"10-30k",
	"30-60k",
	"60-120k",
	">120k",
] as const;
export type PromptTokenBucket = (typeof PROMPT_TOKEN_BUCKETS)[number];

export interface LatencyPromptBucketSummary {
	bucket: PromptTokenBucket;
	n: number;
	firstTokenP50Ms: number | null;
	firstTokenP90Ms: number | null;
	reasoningTokensMedian: number | null;
}

interface AnalyticsByProviderRow {
	providerId: string | null;
	displayName: string;
	msgCount: number;
	promptTokens?: number;
	cachedInputTokens?: number;
	outputTokens?: number;
	reasoningTokens?: number;
	totalTokens?: number;
	totalCostUsd: number;
}

interface MonthlyAnalyticsRow {
	month: string;
	// Billed model calls in that month, not messages anybody wrote: this row
	// is a cost series, so it is allowed to count usage_events wholesale — it
	// just may not call itself "messages" while doing it.
	modelCalls: number;
	promptTokens?: number;
	cachedInputTokens?: number;
	outputTokens?: number;
	reasoningTokens?: number;
	totalTokens: number;
	totalCostUsd: number;
}

interface PersonalAnalytics {
	byModel: AnalyticsByModelRow[];
	byProvider: AnalyticsByProviderRow[];
	// USER-AUTHORED messages (rows in `messages` with role = 'user'), NOT
	// billed model calls — see the "User-authored message counts" section
	// below for why the two are different numbers and which one each figure
	// is allowed to use.
	totalMessages: number;
	// Billed model calls (rows in usage_events) in the same scope: the
	// call-based sibling of totalMessages, kept separate so a surface that
	// means "calls" can say "calls" instead of borrowing the message count.
	modelCalls: number;
	avgGenerationMs: number;
	promptTokens: number;
	cachedInputTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	totalTokens: number;
	totalCostUsd: number;
	favoriteModel: string | null;
	chatCount: number;
	monthly: MonthlyAnalyticsRow[];
}

export interface ParallelAllowanceView {
	/** Admin-configured allowance in micros. */
	allowanceMicros: number;
	/** List-price micros for the current calendar month. */
	monthListMicros: number;
	/** Billed (counted-as-cost) micros for the current calendar month. */
	monthBilledMicros: number;
	/** Billing month the meter describes, "YYYY-MM". */
	month: string;
}

export interface ParallelMonthRow {
	month: string; // "YYYY-MM"
	calls: number;
	listMicros: number;
	freeMicros: number; // listMicros - billedMicros
	billedMicros: number;
}

export interface ParallelUsageBreakdown {
	pictureMonths?: PictureSearchMonth[];
	pictureTrackingSince?: string;
	monthly: Array<{
		month: string;
		turboCalls: number;
		extractCalls: number;
		imageCalls: number;
		costUsd: number;
	}>;
	totalTurboCalls: number;
	totalExtractCalls: number;
	totalImageCalls: number;
	totalCostUsd: number;
	// The whole server's free monthly allowance, and where the current calendar
	// month stands under it. The list price is never stored (only the billed
	// cost is), so the meter's "used" figure is derived from the call count.
	allowance: ParallelAllowanceView;
	// One row per month that holds Parallel calls: at list price, free, and
	// counted as cost.
	monthRows: ParallelMonthRow[];
}

interface SystemAnalytics {
	byModel: AnalyticsByModelRow[];
	byProvider: AnalyticsByProviderRow[];
	/** USER-AUTHORED messages across the users in scope. */
	totalMessages: number;
	/** Billed model calls across the users in scope. */
	modelCalls: number;
	avgGenerationMs: number;
	promptTokens: number;
	cachedInputTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	totalTokens: number;
	totalCostUsd: number;
	totalUsers: number;
	totalConversations: number;
	monthly?: MonthlyAnalyticsRow[];
	history?: {
		cost: MonthlyAnalyticsRow[];
		parallel: Pick<ParallelUsageBreakdown, "monthly" | "monthRows">;
	};
	favoriteModel?: string | null;
	chatCount?: number;
	// Admin-only rollup of Parallel API usage (web search, extraction and image search),
	// derived from usage_events rows whose modelId starts with "parallel:".
	parallel?: ParallelUsageBreakdown;
}

interface PerUserAnalytics {
	userId: string;
	displayName: string;
	email: string;
	/** USER-AUTHORED messages this person wrote in scope. */
	messageCount: number;
	/** Billed model calls booked against this person in scope. */
	modelCalls: number;
	avgGenerationMs: number;
	totalTokens: number;
	promptTokens: number;
	cachedInputTokens?: number;
	outputTokens: number;
	reasoningTokens: number;
	totalCostUsd: number;
	favoriteModel: string | null;
	conversationCount: number;
}

export interface AnalyticsUserSummary {
	userId: string;
	email: string | null;
	name: string | null;
}

export interface AnalyticsDashboardReadModel {
	personal: PersonalAnalytics;
	system?: SystemAnalytics;
	perUser?: PerUserAnalytics[];
	availableMonths?: string[];
	systemAvailableMonths?: string[];
	previousMonthCostUsd?: number;
	timeline?: Array<{ label: string; tokens: number }>;
	analyticsUsers?: AnalyticsUserSummary[];
	// Analytics overhaul (backend half) — admin-only, alongside `system`.
	// Honour the same month/userId/modelId/providerId/excludedUserIds
	// filters as `system` does.
	tools?: ToolActivitySummary[];
	commandsAndSkills?: CommandOrSkillActivitySummary[];
	latencyByPromptBucket?: LatencyPromptBucketSummary[];
}

const MOCK_ANALYTICS: AnalyticsDashboardReadModel = {
	personal: {
		byModel: [
			{
				model: "model1",
				displayName: "Model 1",
				msgCount: 87,
				totalCostUsd: 1.42,
			},
			{
				model: "model2",
				displayName: "Model 2",
				msgCount: 34,
				totalCostUsd: 0.94,
			},
		],
		byProvider: [
			{
				providerId: null,
				displayName: "Native Model",
				msgCount: 87,
				totalCostUsd: 1.42,
			},
			{
				providerId: "provider-abc",
				displayName: "OpenRouter",
				msgCount: 34,
				totalCostUsd: 0.94,
			},
		],
		totalMessages: 62,
		modelCalls: 121,
		avgGenerationMs: 2340,
		promptTokens: 35800,
		cachedInputTokens: 5100,
		outputTokens: 48200,
		reasoningTokens: 12400,
		totalTokens: 96400,
		totalCostUsd: 2.36,
		favoriteModel: "model1",
		chatCount: 18,
		monthly: [
			{
				month: "2026-04",
				modelCalls: 121,
				totalTokens: 96400,
				totalCostUsd: 2.36,
			},
		],
	},
	system: {
		byModel: [
			{
				model: "model1",
				displayName: "Model 1",
				msgCount: 310,
				totalCostUsd: 6.1,
			},
			{
				model: "model2",
				displayName: "Model 2",
				msgCount: 120,
				totalCostUsd: 3.7,
			},
		],
		byProvider: [
			{
				providerId: null,
				displayName: "Native Model",
				msgCount: 310,
				totalCostUsd: 6.1,
			},
			{
				providerId: "provider-abc",
				displayName: "OpenRouter",
				msgCount: 120,
				totalCostUsd: 3.7,
			},
		],
		totalMessages: 214,
		modelCalls: 430,
		avgGenerationMs: 2100,
		promptTokens: 132000,
		cachedInputTokens: 18800,
		outputTokens: 176000,
		reasoningTokens: 44000,
		totalTokens: 352000,
		totalCostUsd: 9.8,
		totalUsers: 5,
		totalConversations: 60,
		monthly: [
			{
				month: "2026-04",
				modelCalls: 430,
				totalTokens: 352000,
				totalCostUsd: 9.8,
			},
		],
	},
	systemAvailableMonths: ["2026-04"],
	perUser: [
		{
			userId: "1",
			displayName: "Admin",
			email: "admin@demo.com",
			messageCount: 62,
			modelCalls: 121,
			avgGenerationMs: 2340,
			totalTokens: 96400,
			promptTokens: 35800,
			outputTokens: 48200,
			reasoningTokens: 12400,
			totalCostUsd: 2.36,
			favoriteModel: "model1",
			conversationCount: 18,
		},
		{
			userId: "2",
			displayName: "Alice",
			email: "alice@demo.com",
			messageCount: 48,
			modelCalls: 95,
			avgGenerationMs: 1980,
			totalTokens: 75200,
			promptTokens: 27600,
			outputTokens: 38100,
			reasoningTokens: 9500,
			totalCostUsd: 1.9,
			favoriteModel: "model1",
			conversationCount: 12,
		},
	],
};

function usd(micros: number): number {
	return Math.round((micros / 1_000_000) * 10000) / 10000;
}

function fallbackModelDisplayName(modelId: string): string {
	const config = getConfig();
	if (modelId === "model1") return config.model1.displayName;
	if (modelId === "model2") return config.model2.displayName;
	return modelId;
}

function average(values: number[]): number {
	const present = values.filter((value) => Number.isFinite(value) && value > 0);
	if (present.length === 0) return 0;
	return present.reduce((sum, value) => sum + value, 0) / present.length;
}

// Nearest-rank percentile over an ALREADY ascending-sorted array. Returns
// null for an empty input (no data to report) rather than 0, which would
// misleadingly read as "measured, and it's instant".
function percentile(sortedAscending: number[], p: number): number | null {
	if (sortedAscending.length === 0) return null;
	const rank = Math.ceil((p / 100) * sortedAscending.length);
	const index = Math.min(sortedAscending.length - 1, Math.max(0, rank - 1));
	return sortedAscending[index];
}

function sortedNumbers(values: number[]): number[] {
	return [...values].sort((left, right) => left - right);
}

// Parses the provider/model ids out of a "provider:<providerId>:<modelUuid>"
// (current) or legacy "provider:<providerId>" modelId. Distinct from
// model-types.ts's getProviderIdFromModelId, which — despite its name —
// returns the MODEL uuid (parts[2]) for the 3-part form; this helper is the
// one both availability resolution and providerId filtering need.
function parseProviderModelId(
	modelId: string,
): { providerId: string; modelUuid: string | null } | null {
	if (!modelId.startsWith("provider:")) return null;
	const parts = modelId.slice("provider:".length).split(":");
	if (parts.length >= 2 && parts[0] && parts[1]) {
		return { providerId: parts[0], modelUuid: parts[1] };
	}
	if (parts.length === 1 && parts[0]) {
		return { providerId: parts[0], modelUuid: null };
	}
	return null;
}

interface AvailabilityContext {
	providersById: Map<string, typeof providers.$inferSelect>;
	providerModelsById: Map<string, typeof providerModels.$inferSelect>;
}

async function loadAvailabilityContext(): Promise<AvailabilityContext> {
	const [providerRows, providerModelRows] = await Promise.all([
		db.select().from(providers),
		db.select().from(providerModels),
	]);
	return {
		providersById: new Map(providerRows.map((row) => [row.id, row])),
		providerModelsById: new Map(providerModelRows.map((row) => [row.id, row])),
	};
}

function resolveModelAvailability(
	modelId: string,
	context: AvailabilityContext,
): ModelAvailability {
	if (modelId === "model1" || modelId === "model2") return "active";
	const parsed = parseProviderModelId(modelId);
	if (!parsed) return "active";

	if (parsed.modelUuid) {
		const modelRow = context.providerModelsById.get(parsed.modelUuid);
		if (!modelRow) return "removed";
		const providerRow = context.providersById.get(parsed.providerId);
		if (providerRow?.enabled !== 1 || modelRow.enabled !== 1) {
			return "disabled";
		}
		return "active";
	}

	// Legacy 2-part id, predating per-model rows: only the provider can be
	// checked.
	const providerRow = context.providersById.get(parsed.providerId);
	if (!providerRow) return "removed";
	return providerRow.enabled === 1 ? "active" : "disabled";
}

type MessageAnalyticsRow = typeof messageAnalytics.$inferSelect;

// SQLite's compiled bound-parameter ceiling is well above this, but a single
// enormous IN list is slower to plan than a handful of smaller ones.
const MESSAGE_ANALYTICS_ID_CHUNK = 400;
// Past this many ids the id list has stopped being a narrowing (it is most of
// the table), so one sequential scan beats N indexed lookups.
const MESSAGE_ANALYTICS_FULL_SCAN_THRESHOLD = 4_000;

// message_analytics is joined to usage_events by message_id, so the only rows
// this read model can ever use are the ones belonging to the usage rows that
// survived the month window (and the admin user/model/provider filters). Push
// that set into the WHERE instead of reading the whole table on every GET —
// the id set IS the month window, expressed exactly, and does not rely on
// message_analytics.created_at agreeing with usage_events.billing_month.
// `null` means "no narrowing available"; fall back to the whole table.
async function loadMessageAnalyticsById(
	messageIds: string[] | null,
): Promise<Map<string, MessageAnalyticsRow>> {
	if (messageIds !== null && messageIds.length === 0) return new Map();

	const rows: MessageAnalyticsRow[] = [];
	if (
		messageIds === null ||
		messageIds.length > MESSAGE_ANALYTICS_FULL_SCAN_THRESHOLD
	) {
		rows.push(...(await db.select().from(messageAnalytics)));
	} else {
		for (
			let offset = 0;
			offset < messageIds.length;
			offset += MESSAGE_ANALYTICS_ID_CHUNK
		) {
			const chunk = messageIds.slice(
				offset,
				offset + MESSAGE_ANALYTICS_ID_CHUNK,
			);
			rows.push(
				...(await db
					.select()
					.from(messageAnalytics)
					.where(inArray(messageAnalytics.messageId, chunk))),
			);
		}
	}
	return new Map(rows.map((row) => [row.messageId, row]));
}

// The UTC half-open range covering a "YYYY-MM" billing month, matching
// toBillingMonth (which slices a UTC ISO string). Returns null for anything
// that is not a well-formed month, so a garbage filter narrows to nothing
// rather than silently widening to everything.
function billingMonthRange(month: string): { start: Date; end: Date } | null {
	const match = /^(\d{4})-(\d{2})$/.exec(month);
	if (!match) return null;
	const year = Number(match[1]);
	const monthIndex = Number(match[2]) - 1;
	if (monthIndex < 0 || monthIndex > 11) return null;
	return {
		start: new Date(Date.UTC(year, monthIndex, 1)),
		end: new Date(Date.UTC(year, monthIndex + 1, 1)),
	};
}

// ===========================================================================
// User-authored message counts
// ===========================================================================
//
// usage_events holds ONE ROW PER BILLED MODEL CALL. That includes every call
// made on a person's behalf in the background — title generation, the
// thought-step classifier, memory maintenance, each Atlas stage, every
// Parallel search — none of which a person would describe as a message they
// sent. Reading it as a message count is how the product came to tell a user
// who had typed a couple of dozen things that they had sent 249 messages.
//
// The rule this module follows: a figure is allowed to count usage_events
// wholesale only when the figure is ABOUT COST (tokens, spend, cache hits,
// latency, the per-model call tables). Anything labelled "messages" counts
// rows in `messages` with role = 'user'; "conversations" counts the
// conversations carrying at least one such row.
//
// Scoping matches the usage-side scoping exactly:
//   * a message is attributed to a person through conversations.user_id
//     (`messages` itself has no user column);
//   * incognito conversations are excluded, because chat-turn finalization
//     already refuses to write usage_events for them — counting their
//     messages would make analytics report activity the user switched
//     tracking off for;
//   * the month window is the same UTC half-open range billingMonthRange
//     derives for usage_events.billing_month.

const USER_MESSAGE_ROLE = "user";
const ASSISTANT_MESSAGE_ROLE = "assistant";

export interface UserMessageTotals {
	/** Rows in `messages` with role = 'user'. */
	messages: number;
	/** Conversations carrying at least one user message. */
	conversations: number;
}

const EMPTY_USER_MESSAGE_TOTALS: UserMessageTotals = {
	messages: 0,
	conversations: 0,
};

type UserMessageTotalsByUser = Map<string, UserMessageTotals>;

function userMessageTotalsFor(
	totals: UserMessageTotalsByUser,
	userId: string,
): UserMessageTotals {
	return totals.get(userId) ?? EMPTY_USER_MESSAGE_TOTALS;
}

/** Distinct conversations across every user in the map. Conversations have a
 *  single owner, so summing the per-user distinct counts IS the distinct
 *  total — no second query needed. */
function totalConversationsIn(totals: UserMessageTotalsByUser): number {
	let sum = 0;
	for (const entry of totals.values()) sum += entry.conversations;
	return sum;
}

/**
 * Per-user counts of user-authored messages and of the conversations that
 * carry at least one. Both aggregates come back from ONE grouped query rather
 * than reading message rows into the process — this is the only part of the
 * read model that touches `messages`, and it is the hot one.
 *
 * `userIds` narrows to those people (`null`/omitted = everyone); an empty
 * array means "nobody", which is a real narrowing and returns an empty map
 * rather than silently widening.
 */
async function loadUserMessageTotals(params: {
	userIds?: string[] | null;
	range: { start: Date; end: Date } | null;
}): Promise<UserMessageTotalsByUser> {
	const userIds = params.userIds ?? null;
	if (userIds !== null && userIds.length === 0) return new Map();

	const conditions = [
		eq(messages.role, USER_MESSAGE_ROLE),
		eq(conversations.memoryIncognito, false),
	];
	if (params.range) {
		conditions.push(gte(messages.createdAt, params.range.start));
		conditions.push(lt(messages.createdAt, params.range.end));
	}
	if (userIds !== null) {
		conditions.push(inArray(conversations.userId, userIds));
	}

	const rows = await db
		.select({
			userId: conversations.userId,
			messageCount: sql<number>`count(${messages.id})`,
			conversationCount: sql<number>`count(distinct ${messages.conversationId})`,
		})
		.from(messages)
		.innerJoin(conversations, eq(messages.conversationId, conversations.id))
		.where(and(...conditions))
		.groupBy(conversations.userId);

	return new Map(
		rows.map((row) => [
			row.userId,
			{
				messages: Number(row.messageCount ?? 0),
				conversations: Number(row.conversationCount ?? 0),
			},
		]),
	);
}

type OrderedMessageRow = {
	id: string;
	conversationId: string;
	messageSequence: number | null;
	createdAt: Date;
};

// messageSequence is the authoritative order, but it is nullable (legacy
// imports predate it) and created_at only has second resolution, so a turn's
// user and assistant rows can share a timestamp. Compare sequences when both
// rows have one, and fall back to the clock otherwise.
function compareInConversation(
	left: OrderedMessageRow,
	right: OrderedMessageRow,
): number {
	if (left.messageSequence !== null && right.messageSequence !== null) {
		return left.messageSequence - right.messageSequence;
	}
	return left.createdAt.getTime() - right.createdAt.getTime();
}

const MESSAGE_ID_CHUNK = 400;

async function selectMessagesByIds(
	ids: string[],
): Promise<Array<OrderedMessageRow & { role: string }>> {
	const rows: Array<OrderedMessageRow & { role: string }> = [];
	for (let offset = 0; offset < ids.length; offset += MESSAGE_ID_CHUNK) {
		const chunk = ids.slice(offset, offset + MESSAGE_ID_CHUNK);
		rows.push(
			...(await db
				.select({
					id: messages.id,
					conversationId: messages.conversationId,
					messageSequence: messages.messageSequence,
					createdAt: messages.createdAt,
					role: messages.role,
				})
				.from(messages)
				.where(inArray(messages.id, chunk))),
		);
	}
	return rows;
}

/**
 * User-message totals for a set of usage rows that has ALREADY been narrowed
 * by a model or provider filter.
 *
 * `messages` stores no model on a user turn, so "which model answered this
 * message" is not a stored fact — but it is a derivable one: a usage_events
 * row's message_id is the id of the assistant message that answered, and the
 * user message it answered is the last user row before it in the same
 * conversation. That derivation is what this function does, so an admin who
 * filters the system view by model sees the messages that model actually
 * answered instead of every message the person ever wrote.
 *
 * Usage rows with a synthetic message_id — Atlas jobs, Parallel calls,
 * control-model calls, all of which are prefixed or job-scoped and match no
 * `messages` row — attribute to nothing, which is the honest outcome: no
 * person typed them.
 */
async function loadAttributedUserMessageTotals(
	usageRows: UsageRow[],
): Promise<UserMessageTotalsByUser> {
	const answeringIds = [...new Set(usageRows.map((row) => row.messageId))];
	if (answeringIds.length === 0) return new Map();

	const answering = (await selectMessagesByIds(answeringIds)).filter(
		(row) => row.role === ASSISTANT_MESSAGE_ROLE,
	);
	if (answering.length === 0) return new Map();

	const conversationIds = [
		...new Set(answering.map((row) => row.conversationId)),
	];
	const userMessageRows: Array<OrderedMessageRow & { userId: string }> = [];
	for (
		let offset = 0;
		offset < conversationIds.length;
		offset += MESSAGE_ID_CHUNK
	) {
		const chunk = conversationIds.slice(offset, offset + MESSAGE_ID_CHUNK);
		userMessageRows.push(
			...(await db
				.select({
					id: messages.id,
					conversationId: messages.conversationId,
					messageSequence: messages.messageSequence,
					createdAt: messages.createdAt,
					userId: conversations.userId,
				})
				.from(messages)
				.innerJoin(conversations, eq(messages.conversationId, conversations.id))
				.where(
					and(
						eq(messages.role, USER_MESSAGE_ROLE),
						eq(conversations.memoryIncognito, false),
						inArray(messages.conversationId, chunk),
					),
				)),
		);
	}

	const byConversation = new Map<
		string,
		Array<OrderedMessageRow & { userId: string }>
	>();
	for (const row of userMessageRows) {
		const bucket = byConversation.get(row.conversationId) ?? [];
		bucket.push(row);
		byConversation.set(row.conversationId, bucket);
	}
	for (const bucket of byConversation.values()) {
		bucket.sort(compareInConversation);
	}

	// A user message counts once even when several filtered calls answered it
	// (a multi-step turn books more than one usage row), hence the id sets.
	const attributed = new Map<
		string,
		{ messages: Set<string>; conversations: Set<string> }
	>();
	for (const answer of answering) {
		const candidates = byConversation.get(answer.conversationId);
		if (!candidates) continue;
		let asked: (OrderedMessageRow & { userId: string }) | null = null;
		for (const candidate of candidates) {
			if (compareInConversation(candidate, answer) < 0) asked = candidate;
			else break;
		}
		if (!asked) continue;
		const bucket = attributed.get(asked.userId) ?? {
			messages: new Set<string>(),
			conversations: new Set<string>(),
		};
		bucket.messages.add(asked.id);
		bucket.conversations.add(asked.conversationId);
		attributed.set(asked.userId, bucket);
	}

	return new Map(
		[...attributed].map(([userId, bucket]) => [
			userId,
			{
				messages: bucket.messages.size,
				conversations: bucket.conversations.size,
			},
		]),
	);
}

// activity_events feeds ONLY the admin-only tools/commandsAndSkills sections,
// so a non-admin caller never queries it at all (see the call site). For an
// admin the month window and the userId filter are pushed into the WHERE
// rather than applied to a whole-table read; the remaining narrowings
// (excluded users, modelId, providerId) stay in memory because they need the
// alias→provider resolution below.
async function loadActivityEventRows(params: {
	month: string | null;
	userId: string | null;
}): Promise<ActivityEventRow[]> {
	// Older databases can contain kinds that have been retired.
	const conditions = [
		inArray(activityEvents.kind, activityEvents.kind.enumValues),
	];
	if (params.month) {
		const range = billingMonthRange(params.month);
		if (!range) return [];
		conditions.push(
			gte(activityEvents.createdAt, range.start),
			lt(activityEvents.createdAt, range.end),
		);
	}
	if (params.userId) {
		conditions.push(eq(activityEvents.userId, params.userId));
	}
	// Incognito conversations are saved-but-untracked. The writers in
	// activity-events.ts drop their rows, but tool_call/skill_use rows were
	// written for them before that rule existed — excluded here too, the same
	// read-side rule the user-message counts above follow.
	conditions.push(
		notInArray(
			activityEvents.conversationId,
			db
				.select({ id: conversations.id })
				.from(conversations)
				.where(eq(conversations.memoryIncognito, true)),
		),
	);
	return db
		.select()
		.from(activityEvents)
		.where(and(...conditions));
}

// The built-in "model1"/"model2" aliases are config-driven rather than rows in
// provider_models, so an activity row recorded against one carries no provider
// in its modelId and a naive parse drops it from every provider-filtered view.
// Resolve them against the same providers/provider_models tables the read
// model already loads for `availability`: match the alias's configured model
// name to a provider_models row, preferring the provider whose baseUrl the
// alias actually points at when several serve the same name.
function resolveAliasProviderId(
	alias: "model1" | "model2",
	context: AvailabilityContext,
): string | null {
	const config = getConfig();
	const modelConfig = alias === "model1" ? config.model1 : config.model2;
	const name = modelConfig?.modelName?.trim().toLowerCase() ?? "";
	if (!name) return null;
	const matches = [...context.providerModelsById.values()].filter(
		(row) => row.name.trim().toLowerCase() === name,
	);
	if (matches.length === 0) return null;
	if (matches.length === 1) return matches[0].providerId;
	const aliasBaseUrl = normalizeBaseUrl(modelConfig.baseUrl);
	const byBaseUrl = matches.find(
		(row) =>
			normalizeBaseUrl(context.providersById.get(row.providerId)?.baseUrl) ===
			aliasBaseUrl,
	);
	return (byBaseUrl ?? matches[0]).providerId;
}

function normalizeBaseUrl(value: string | null | undefined): string {
	return (value ?? "").trim().replace(/\/+$/, "").toLowerCase();
}

// The providerId an activity event should be filed under: the provider parsed
// out of a "provider:<providerId>:<modelUuid>" id, or the alias mapping above
// for "model1"/"model2". null means the event carries no model attribution at
// all (every client-observed kind).
function resolveActivityProviderId(
	modelId: string | null,
	context: AvailabilityContext,
): string | null {
	if (!modelId) return null;
	if (modelId === "model1" || modelId === "model2") {
		return resolveAliasProviderId(modelId, context);
	}
	return parseProviderModelId(modelId)?.providerId ?? null;
}

interface AnalyticsQueryContext {
	messageAnalyticsById: Map<string, MessageAnalyticsRow>;
	availability: AvailabilityContext;
}

type UsageAccumulator = {
	promptTokens: number;
	cachedInputTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	totalTokens: number;
	totalCostMicros: number;
};

function createUsageAccumulator(): UsageAccumulator {
	return {
		promptTokens: 0,
		cachedInputTokens: 0,
		outputTokens: 0,
		reasoningTokens: 0,
		totalTokens: 0,
		totalCostMicros: 0,
	};
}

function addUsageRowUsage(rowAccumulator: UsageAccumulator, row: UsageRow) {
	rowAccumulator.promptTokens += row.promptTokens;
	rowAccumulator.cachedInputTokens += row.cachedInputTokens;
	rowAccumulator.outputTokens += row.completionTokens;
	rowAccumulator.reasoningTokens += row.reasoningTokens;
	rowAccumulator.totalTokens += row.totalTokens;
	rowAccumulator.totalCostMicros += row.costUsdMicros;
}

function materializeUsageBreakdown<T extends { totalCostMicros: number }>(
	grouped: Map<string, T>,
	sort: (
		left: T & { totalCostUsd: number },
		right: T & { totalCostUsd: number },
	) => number,
) {
	return [...grouped.values()]
		.map((row) => ({ ...row, totalCostUsd: usd(row.totalCostMicros) }))
		.sort(sort);
}

const STORED_NAME_FIELDS = [
	"modelDisplayName",
	"providerDisplayName",
	"providerModelName",
] as const;
type StoredNameField = (typeof STORED_NAME_FIELDS)[number];

async function modelBreakdown(
	rows: UsageRow[],
	context: AnalyticsQueryContext,
) {
	const grouped = new Map<
		string,
		{
			model: string;
			displayName: string;
			providerDisplayName: string | null;
			msgCount: number;
			promptTokens: number;
			cachedInputTokens: number;
			outputTokens: number;
			reasoningTokens: number;
			totalTokens: number;
			totalCostMicros: number;
		}
	>();

	const providerIds = new Set<string>();
	for (const row of rows) {
		if (!row.modelDisplayName && isProviderModelId(row.modelId)) {
			const providerId = getProviderIdFromModelId(row.modelId);
			if (providerId) providerIds.add(providerId);
		}
	}

	const providerNames = new Map<string, string>();
	if (providerIds.size > 0) {
		const providerRows = await db
			.select({ id: providers.id, displayName: providers.displayName })
			.from(providers)
			.where(inArray(providers.id, [...providerIds]));
		for (const provider of providerRows) {
			providerNames.set(provider.id, provider.displayName);
		}
	}

	// A group's names are facts about its model, not about whichever of its rows
	// comes first: a row written before names were stored has none, and a model
	// can have been labelled differently over time. Each name is the newest one
	// any row of the group stored (ties by id), so no order of rows changes it.
	const newestRow = new Map<
		string,
		Partial<Record<StoredNameField, UsageRow>>
	>();
	for (const row of rows) {
		const group = newestRow.get(row.modelId) ?? {};
		for (const field of STORED_NAME_FIELDS) {
			const best = group[field];
			if (
				row[field] &&
				(!best ||
					row.createdAt > best.createdAt ||
					(row.createdAt.getTime() === best.createdAt.getTime() &&
						row.id > best.id))
			)
				group[field] = row;
		}
		newestRow.set(row.modelId, group);
	}
	const storedName = (modelId: string, field: StoredNameField) =>
		newestRow.get(modelId)?.[field]?.[field] ?? null;

	for (const row of rows) {
		const key = row.modelId;
		const providerId = isProviderModelId(row.modelId)
			? getProviderIdFromModelId(row.modelId)
			: null;
		// With no stored label a provider model is named after the model itself
		// (its row, while it exists, else the name its attempts ran under). The
		// provider's name stands in only for the older `provider:<provider>` id,
		// which names no model at all.
		const modelUuid = parseProviderModelId(row.modelId)?.modelUuid;
		const resolvedName =
			storedName(key, "modelDisplayName") ??
			(modelUuid
				? context.availability.providerModelsById.get(modelUuid)?.displayName
				: null) ??
			(providerId ? providerNames.get(providerId) : null) ??
			storedName(key, "providerModelName") ??
			fallbackModelDisplayName(row.modelId);
		const current = grouped.get(key) ?? {
			model: row.modelId,
			displayName: resolvedName,
			providerDisplayName: storedName(key, "providerDisplayName"),
			msgCount: 0,
			...createUsageAccumulator(),
		};
		current.msgCount += 1;
		addUsageRowUsage(current, row);
		grouped.set(key, current);
	}

	// Analytics overhaul (backend half) — availability + latency/reasoning
	// stats, joined by message_id from message_analytics and batched per
	// model rather than per row.
	const latencyByModel = new Map<
		string,
		{
			firstTokenMs: number[];
			generationMs: number[];
			reasoningTokens: number[];
		}
	>();
	const measured = new Map<string, Set<string>>();
	for (const row of rows) {
		const messageAnalyticsRow = context.messageAnalyticsById.get(row.messageId);
		if (!messageAnalyticsRow) continue;
		const modelMessages = measured.get(row.modelId) ?? new Set<string>();
		if (modelMessages.has(row.messageId)) continue;
		modelMessages.add(row.messageId);
		measured.set(row.modelId, modelMessages);

		const bucket = latencyByModel.get(row.modelId) ?? {
			firstTokenMs: [],
			generationMs: [],
			reasoningTokens: [],
		};
		if (typeof messageAnalyticsRow.firstTokenMs === "number") {
			bucket.firstTokenMs.push(messageAnalyticsRow.firstTokenMs);
		}
		if (typeof messageAnalyticsRow.generationTimeMs === "number") {
			bucket.generationMs.push(messageAnalyticsRow.generationTimeMs);
		}
		if (typeof messageAnalyticsRow.reasoningTokens === "number") {
			bucket.reasoningTokens.push(messageAnalyticsRow.reasoningTokens);
		}
		latencyByModel.set(row.modelId, bucket);
	}

	return materializeUsageBreakdown(
		grouped,
		(left, right) => right.msgCount - left.msgCount,
	).map((entry) => {
		const latency = latencyByModel.get(entry.model);
		return {
			...entry,
			availability: resolveModelAvailability(entry.model, context.availability),
			// Undefined (not 0) when no message_analytics row joined for this
			// model at all — the documented contract on AnalyticsByModelRow, so
			// the admin table blanks the cell instead of printing a zero that
			// reads as "measured, and it's none".
			avgReasoningTokens:
				latency && latency.reasoningTokens.length > 0
					? average(latency.reasoningTokens)
					: undefined,
			firstTokenP50Ms: percentile(
				sortedNumbers(latency?.firstTokenMs ?? []),
				50,
			),
			firstTokenP90Ms: percentile(
				sortedNumbers(latency?.firstTokenMs ?? []),
				90,
			),
			generationP50Ms: percentile(
				sortedNumbers(latency?.generationMs ?? []),
				50,
			),
		};
	});
}

// The groups the provider breakdown keeps apart that have no provider row: the
// built-in model (usage rows with a null providerId) and the Parallel API
// (synthetic `parallel:*` model rows, which also carry a null providerId).
const NATIVE_PROVIDER_KEY = "__native__";
const NATIVE_PROVIDER_NAME = "Native Model";
const PARALLEL_PROVIDER_KEY = "__parallel__";
const PARALLEL_PROVIDER_NAME = "Parallel";

/** Whether a usage row's model id is one of the synthetic Parallel API rows. */
function isParallelModelId(modelId: string): boolean {
	return modelId.startsWith("parallel:");
}

async function providerBreakdown(rows: UsageRow[]) {
	const grouped = new Map<
		string,
		{
			providerId: string | null;
			displayName: string;
			msgCount: number;
			promptTokens: number;
			cachedInputTokens: number;
			outputTokens: number;
			reasoningTokens: number;
			totalTokens: number;
			totalCostMicros: number;
		}
	>();

	const providerIds = new Set<string>();
	for (const row of rows) {
		if (row.providerId) providerIds.add(row.providerId);
	}

	const providerNames = new Map<string, string>();
	if (providerIds.size > 0) {
		const providerRows = await db
			.select({ id: providers.id, displayName: providers.displayName })
			.from(providers)
			.where(inArray(providers.id, [...providerIds]));
		for (const provider of providerRows) {
			providerNames.set(provider.id, provider.displayName);
		}
	}

	for (const row of rows) {
		// A Parallel call books no provider (providerId is null, like the
		// built-in model's), so keyed on the provider alone it would fall into the
		// native-model group: counted there, costed there, and named by whichever
		// of the two came first. It is its own provider here, always.
		const parallel = isParallelModelId(row.modelId);
		const key = parallel
			? PARALLEL_PROVIDER_KEY
			: (row.providerId ?? NATIVE_PROVIDER_KEY);
		const resolvedName = parallel
			? PARALLEL_PROVIDER_NAME
			: (row.providerDisplayName ??
				providerNames.get(row.providerId ?? "") ??
				row.providerId ??
				NATIVE_PROVIDER_NAME);

		const current = grouped.get(key) ?? {
			providerId: row.providerId,
			displayName: resolvedName,
			msgCount: 0,
			...createUsageAccumulator(),
		};
		current.msgCount += 1;
		addUsageRowUsage(current, row);
		if (current.providerId === null && row.providerId) {
			current.providerId = row.providerId;
		}
		grouped.set(key, current);
	}

	return materializeUsageBreakdown(
		grouped,
		(left, right) => right.totalCostMicros - left.totalCostMicros,
	);
}

function monthlyBreakdown(rows: UsageRow[]) {
	const grouped = new Map<
		string,
		{
			month: string;
			modelCalls: number;
			promptTokens: number;
			cachedInputTokens: number;
			outputTokens: number;
			reasoningTokens: number;
			totalTokens: number;
			totalCostMicros: number;
		}
	>();

	for (const row of rows) {
		const current = grouped.get(row.billingMonth) ?? {
			month: row.billingMonth,
			modelCalls: 0,
			...createUsageAccumulator(),
		};
		current.modelCalls += 1;
		addUsageRowUsage(current, row);
		grouped.set(row.billingMonth, current);
	}

	return materializeUsageBreakdown(grouped, (left, right) =>
		left.month.localeCompare(right.month),
	);
}

// Group the metered Parallel tools by billing month and sum their billed cost.
export function parallelBreakdown(events: UsageRow[]): ParallelUsageBreakdown {
	const grouped = new Map<
		string,
		{
			month: string;
			turboCalls: number;
			extractCalls: number;
			imageCalls: number;
			costMicros: number;
		}
	>();
	let totalTurboCalls = 0;
	let totalExtractCalls = 0;
	let totalImageCalls = 0;
	let totalCostMicros = 0;

	for (const row of events) {
		if (!isParallelModelId(row.modelId)) continue;
		const current = grouped.get(row.billingMonth) ?? {
			month: row.billingMonth,
			turboCalls: 0,
			extractCalls: 0,
			imageCalls: 0,
			costMicros: 0,
		};
		if (row.modelId === PARALLEL_TOOL_MODEL.research_web.modelId) {
			current.turboCalls += 1;
			totalTurboCalls += 1;
		} else if (row.modelId === PARALLEL_TOOL_MODEL.fetch_url.modelId) {
			current.extractCalls += 1;
			totalExtractCalls += 1;
		} else if (row.modelId === PARALLEL_TOOL_MODEL.image_search.modelId) {
			current.imageCalls += 1;
			totalImageCalls += 1;
		}
		current.costMicros += row.costUsdMicros;
		totalCostMicros += row.costUsdMicros;
		grouped.set(row.billingMonth, current);
	}

	const monthly = [...grouped.values()]
		.map(({ costMicros, ...rest }) => ({ ...rest, costUsd: usd(costMicros) }))
		.sort((left, right) => left.month.localeCompare(right.month));

	// The allowance rows come out of the same walk, so a month's list price is
	// always `calls × price` and its free part is whatever the billed cost did
	// not consume. No second query and no stored list price.
	const monthRows: ParallelMonthRow[] = [...grouped.values()]
		.map(({ month, turboCalls, extractCalls, imageCalls, costMicros }) => {
			const calls = turboCalls + extractCalls + imageCalls;
			const listMicros = parallelListMicrosForCalls(calls);
			return {
				month,
				calls,
				listMicros,
				freeMicros: listMicros - costMicros,
				billedMicros: costMicros,
			};
		})
		.sort((left, right) => left.month.localeCompare(right.month));

	// The meter describes the current calendar month — the one the record path
	// is booking into right now. An admin who narrowed the query to an older
	// month leaves the current one out of the rows, and it reads as an
	// untouched allowance rather than borrowing the older month's numbers.
	const month = toBillingMonth(new Date());
	const currentMonth = monthRows.find((row) => row.month === month);
	const allowance: ParallelAllowanceView = {
		allowanceMicros: Math.round(getParallelFreeMonthlyUsd() * 1_000_000),
		monthListMicros: currentMonth?.listMicros ?? 0,
		monthBilledMicros: currentMonth?.billedMicros ?? 0,
		month,
	};

	return {
		monthly,
		totalTurboCalls,
		totalExtractCalls,
		totalImageCalls,
		totalCostUsd: usd(totalCostMicros),
		allowance,
		monthRows,
	};
}

function computeTimeline(rows: UsageRow[], granularity: string) {
	const grouped = new Map<string, { label: string; tokens: number }>();

	for (const row of rows) {
		const date =
			row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
		let key: string;
		let label: string;

		if (granularity === "weekly") {
			const startOfYear = new Date(date.getFullYear(), 0, 1);
			const days = Math.floor(
				(date.getTime() - startOfYear.getTime()) / 86400000,
			);
			const weekNum = Math.ceil((days + startOfYear.getDay() + 1) / 7);
			key = `${date.getFullYear()}-W${String(weekNum).padStart(2, "0")}`;
			label = key;
		} else if (granularity === "monthly") {
			key = row.billingMonth;
			label = key;
		} else {
			key = row.billingMonth.slice(0, 4);
			label = key;
		}

		const current = grouped.get(key) ?? { label, tokens: 0 };
		current.tokens += row.totalTokens;
		grouped.set(key, current);
	}

	return [...grouped.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The model a person actually talks to most, which is NOT the model with the
 * most usage_events rows: background calls (the thought-step classifier above
 * all) outnumber answering calls, so a wholesale ranking crowns whatever runs
 * on the user's behalf rather than whatever answers them.
 *
 * message_analytics is written only by recordMessageAnalytics — the
 * foreground turn path — while the Atlas, Parallel and control-model writers
 * touch usage_events alone. So "this usage row joined a message_analytics
 * row" is exactly "this call answered a persisted assistant message", and the
 * vote is restricted to those. A scope where nothing joins (an old dataset
 * predating the table) falls back to the wholesale ranking rather than
 * reporting no favourite at all.
 */
function favoriteModelFrom(
	rows: UsageRow[],
	byModel: AnalyticsByModelRow[],
	context: AnalyticsQueryContext,
): string | null {
	const votes = new Map<string, number>();
	const voted = new Set<string>();
	for (const row of rows) {
		const foreground = context.messageAnalyticsById.get(row.messageId);
		if (!foreground) continue;
		if (row.ledgerLinkedMessage && foreground.model !== row.modelId) continue;
		const key = JSON.stringify([row.modelId, row.messageId]);
		if (voted.has(key)) continue;
		voted.add(key);
		votes.set(row.modelId, (votes.get(row.modelId) ?? 0) + 1);
	}
	if (votes.size === 0) return byModel[0]?.model ?? null;
	return [...votes].sort(
		(left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
	)[0][0];
}

async function summarize(
	rows: UsageRow[],
	messageTotals: UserMessageTotals,
	context: AnalyticsQueryContext,
): Promise<PersonalAnalytics> {
	const [byModel, byProvider] = await Promise.all([
		modelBreakdown(rows, context),
		providerBreakdown(rows),
	]);
	const promptTokens = rows.reduce((sum, row) => sum + row.promptTokens, 0);
	const cachedInputTokens = rows.reduce(
		(sum, row) => sum + row.cachedInputTokens,
		0,
	);
	const outputTokens = rows.reduce((sum, row) => sum + row.completionTokens, 0);
	const reasoningTokens = rows.reduce(
		(sum, row) => sum + row.reasoningTokens,
		0,
	);
	const totalTokens = rows.reduce((sum, row) => sum + row.totalTokens, 0);
	const totalCostMicros = rows.reduce((sum, row) => sum + row.costUsdMicros, 0);

	return {
		byModel,
		byProvider,
		// Messages the person wrote; calls the platform billed. Two different
		// questions, two different numbers — see the "User-authored message
		// counts" section.
		totalMessages: messageTotals.messages,
		modelCalls: rows.length,
		avgGenerationMs: average(generationDurations(rows, context)),
		promptTokens,
		cachedInputTokens,
		outputTokens,
		reasoningTokens,
		totalTokens,
		totalCostUsd: usd(totalCostMicros),
		favoriteModel: favoriteModelFrom(rows, byModel, context),
		chatCount: messageTotals.conversations,
		monthly: monthlyBreakdown(rows),
	};
}

type ActivityEventRow = typeof activityEvents.$inferSelect;

// Analytics overhaul (backend half) — per-tool call/failure/cache counts and
// duration percentile, from activity_events rows already narrowed to the
// caller's filters.
function buildToolsSummary(rows: ActivityEventRow[]): ToolActivitySummary[] {
	const grouped = new Map<
		string,
		{ calls: number; failed: number; cached: number; durations: number[] }
	>();
	for (const row of rows) {
		if (row.kind !== "tool_call") continue;
		const current = grouped.get(row.name) ?? {
			calls: 0,
			failed: 0,
			cached: 0,
			durations: [],
		};
		current.calls += 1;
		if (row.status === "failed") current.failed += 1;
		if (row.status === "cached") current.cached += 1;
		// A cache hit short-circuits the tool, so its (envelope-measured)
		// duration is a lookup, not the tool's latency: kept out of the p50,
		// which would otherwise fall as the cache hit rate rises. It still
		// counts as a call; `cached` reports it separately.
		else if (typeof row.durationMs === "number")
			current.durations.push(row.durationMs);
		grouped.set(row.name, current);
	}
	return [...grouped.entries()]
		.map(([name, stats]) => ({
			name,
			calls: stats.calls,
			failed: stats.failed,
			cached: stats.cached,
			p50DurationMs: percentile(sortedNumbers(stats.durations), 50),
		}))
		.sort((left, right) => right.calls - left.calls);
}

// Per (kind, name) counts for non-tool activity.
function buildCommandsAndSkillsSummary(
	rows: ActivityEventRow[],
): CommandOrSkillActivitySummary[] {
	const grouped = new Map<
		string,
		{ kind: CommandOrSkillActivityKind; name: string; count: number }
	>();
	for (const row of rows) {
		if (row.kind === "tool_call") continue;
		const { kind } = row;
		const key = `${kind}:${row.name}`;
		const current = grouped.get(key) ?? { kind, name: row.name, count: 0 };
		current.count += 1;
		grouped.set(key, current);
	}
	return [...grouped.values()].sort((left, right) => right.count - left.count);
}

const PROMPT_TOKEN_BUCKET_BOUNDS: Array<{
	bucket: PromptTokenBucket;
	min: number;
	max: number | null;
}> = [
	{ bucket: "<10k", min: 0, max: 10_000 },
	{ bucket: "10-30k", min: 10_000, max: 30_000 },
	{ bucket: "30-60k", min: 30_000, max: 60_000 },
	{ bucket: "60-120k", min: 60_000, max: 120_000 },
	{ bucket: ">120k", min: 120_000, max: null },
];

function promptTokenBucketFor(promptTokens: number): PromptTokenBucket {
	for (const bound of PROMPT_TOKEN_BUCKET_BOUNDS) {
		if (
			promptTokens >= bound.min &&
			(bound.max === null || promptTokens < bound.max)
		) {
			return bound.bucket;
		}
	}
	return PROMPT_TOKEN_BUCKET_BOUNDS[PROMPT_TOKEN_BUCKET_BOUNDS.length - 1]
		.bucket;
}

// Analytics overhaul (backend half) — latency/reasoning stats bucketed by
// each message's prompt-token count (from message_analytics), for the
// usage_events rows the caller has already filtered down to.
function buildLatencyByPromptBucket(
	usageRows: UsageRow[],
	messageAnalyticsById: Map<string, MessageAnalyticsRow>,
): LatencyPromptBucketSummary[] {
	const buckets = new Map<
		PromptTokenBucket,
		{ n: number; firstTokenMs: number[]; reasoningTokens: number[] }
	>();
	const measuredMessages = new Set<string>();
	for (const row of usageRows) {
		const messageAnalyticsRow = messageAnalyticsById.get(row.messageId);
		if (
			!messageAnalyticsRow ||
			typeof messageAnalyticsRow.promptTokens !== "number"
		) {
			continue;
		}
		if (measuredMessages.has(row.messageId)) continue;
		measuredMessages.add(row.messageId);

		const bucketId = promptTokenBucketFor(messageAnalyticsRow.promptTokens);
		const bucket = buckets.get(bucketId) ?? {
			n: 0,
			firstTokenMs: [],
			reasoningTokens: [],
		};
		bucket.n += 1;
		if (typeof messageAnalyticsRow.firstTokenMs === "number") {
			bucket.firstTokenMs.push(messageAnalyticsRow.firstTokenMs);
		}
		if (typeof messageAnalyticsRow.reasoningTokens === "number") {
			bucket.reasoningTokens.push(messageAnalyticsRow.reasoningTokens);
		}
		buckets.set(bucketId, bucket);
	}

	return PROMPT_TOKEN_BUCKET_BOUNDS.map(({ bucket: bucketId }) => {
		const bucket = buckets.get(bucketId);
		return {
			bucket: bucketId,
			n: bucket?.n ?? 0,
			firstTokenP50Ms: percentile(
				sortedNumbers(bucket?.firstTokenMs ?? []),
				50,
			),
			firstTokenP90Ms: percentile(
				sortedNumbers(bucket?.firstTokenMs ?? []),
				90,
			),
			reasoningTokensMedian: percentile(
				sortedNumbers(bucket?.reasoningTokens ?? []),
				50,
			),
		};
	});
}

export async function getAnalyticsDashboardReadModel({
	user,
	mock = false,
	historicalTimeline = false,
	month = null,
	systemMonth = null,
	timeline = null,
	excludedUserIds = [],
	userId: userIdFilter = null,
	modelId: modelIdFilter = null,
	providerId: providerIdFilter = null,
}: AnalyticsDashboardReadParams): Promise<AnalyticsDashboardReadModel> {
	const isAdmin = user.role === "admin";

	if (mock) {
		return isAdmin ? MOCK_ANALYTICS : { personal: MOCK_ANALYTICS.personal };
	}

	const systemMonthParam = isAdmin ? (systemMonth ?? month) : null;

	const [usageRows, conversationRows, activityRows, availability] =
		await Promise.all([
			loadDashboardUsageRows(),
			db.select().from(analyticsConversations),
			// activity_events only ever feeds admin-only sections, and its
			// month/user narrowing is done in SQL — a non-admin request does not
			// touch the table at all.
			isAdmin
				? loadActivityEventRows({
						month: systemMonthParam,
						userId: userIdFilter,
					})
				: Promise.resolve<ActivityEventRow[]>([]),
			loadAvailabilityContext(),
		]);

	const filteredUsage = month
		? usageRows.filter((row) => row.billingMonth === month)
		: usageRows;
	const personalUsageRows = filteredUsage.filter(
		(row) => row.userId === user.id,
	);
	const personalHistory = usageRows.filter((row) => row.userId === user.id);
	const personalMonths = monthlyBreakdown(personalHistory);
	const availableMonths = personalMonths.map((row) => row.month);
	const previousDate =
		month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
			? new Date(`${month}-01T00:00:00Z`)
			: null;
	if (previousDate) previousDate.setUTCMonth(previousDate.getUTCMonth() - 1);
	const previousMonth = previousDate && toBillingMonth(previousDate);
	const previousMonthCostUsd = personalMonths.find(
		(row) => row.month === previousMonth,
	)?.totalCostUsd;

	const excludedSet = new Set(excludedUserIds);
	let systemFilteredUsage = usageRows;
	let systemFilteredConversations = systemMonthParam
		? conversationRows.filter((row) => row.billingMonth === systemMonthParam)
		: conversationRows;
	// The month window and the userId filter were already applied in SQL by
	// loadActivityEventRows; only the narrowings that need in-process
	// resolution are left below.
	let systemFilteredActivity = activityRows;

	if (isAdmin && excludedSet.size > 0) {
		systemFilteredUsage = systemFilteredUsage.filter(
			(row) => !excludedSet.has(row.userId),
		);
		systemFilteredConversations = systemFilteredConversations.filter(
			(row) => !excludedSet.has(row.userId),
		);
		systemFilteredActivity = systemFilteredActivity.filter(
			(row) => !excludedSet.has(row.userId),
		);
	}

	// Admin-only narrowing filters (Analytics overhaul, backend half). A
	// non-admin caller never sees the system/tools/commandsAndSkills/
	// latencyByPromptBucket sections at all, so these are no-ops for them.
	if (isAdmin && userIdFilter) {
		systemFilteredUsage = systemFilteredUsage.filter(
			(row) => row.userId === userIdFilter,
		);
		systemFilteredConversations = systemFilteredConversations.filter(
			(row) => row.userId === userIdFilter,
		);
	}
	if (isAdmin && modelIdFilter) {
		systemFilteredUsage = systemFilteredUsage.filter(
			(row) => row.modelId === modelIdFilter,
		);
		systemFilteredActivity = systemFilteredActivity.filter(
			(row) => row.modelId === modelIdFilter,
		);
	}
	if (isAdmin && providerIdFilter) {
		systemFilteredUsage = systemFilteredUsage.filter(
			(row) => row.providerId === providerIdFilter,
		);
		// An activity row's provider is resolved through the alias→provider
		// mapping (so tool calls recorded against the built-in "model1"/"model2"
		// aliases are not silently dropped), memoized per modelId.
		const activityProviderIds = new Map<string, string | null>();
		systemFilteredActivity = systemFilteredActivity.filter((row) => {
			// KNOWN LIMITATION, documented rather than guessed: a client-observed
			// event (composer_command / follow_up_click) carries no
			// modelId — it is a UI action, not a model call. The only way to
			// attribute one to a provider would be to infer it from the
			// surrounding turns of its conversation, which is both ambiguous (a
			// conversation freely mixes providers) and unavailable here (the event
			// is not turn-scoped). Such events are therefore INCLUDED under a
			// provider filter rather than silently dropped, so the
			// commandsAndSkills counts stay honest.
			if (!row.modelId) return true;
			if (!activityProviderIds.has(row.modelId)) {
				activityProviderIds.set(
					row.modelId,
					resolveActivityProviderId(row.modelId, availability),
				);
			}
			return activityProviderIds.get(row.modelId) === providerIdFilter;
		});
	}

	// Keep the same account and model scope for the trend as for the selected
	// period. The current month's tiles still read the selected window only.
	const systemHistoryUsage = systemFilteredUsage;
	if (systemMonthParam) {
		systemFilteredUsage = systemFilteredUsage.filter(
			(row) => row.billingMonth === systemMonthParam,
		);
	}

	// Only the usage rows that survived the filters above can ever join
	// message_analytics, so the id set is loaded now that they are known —
	// instead of reading the whole table before any narrowing exists.
	const neededMessageIds = new Set(
		personalUsageRows.map((row) => row.messageId),
	);
	if (isAdmin) {
		for (const row of systemFilteredUsage) neededMessageIds.add(row.messageId);
	}
	const queryContext: AnalyticsQueryContext = {
		messageAnalyticsById: await loadMessageAnalyticsById([...neededMessageIds]),
		availability,
	};

	// --- user-authored message counts -------------------------------------
	// A malformed `month` narrows to nothing rather than widening to
	// everything, matching the usage side (which compares billing_month by
	// exact string and therefore also matches no row).
	const personalRange = month ? billingMonthRange(month) : null;
	const personalMessageTotals =
		month && !personalRange
			? new Map<string, UserMessageTotals>()
			: await loadUserMessageTotals({
					userIds: [user.id],
					range: personalRange,
				});

	const systemAvailableMonths = isAdmin
		? monthlyBreakdown(usageRows).map((row) => row.month)
		: undefined;
	const personal = await summarize(
		personalUsageRows,
		userMessageTotalsFor(personalMessageTotals, user.id),
		queryContext,
	);
	let timelineRows: Array<{ label: string; tokens: number }> | null = null;

	if (timeline) {
		const timelineUsage = historicalTimeline
			? personalHistory
			: personalUsageRows;
		if (timelineUsage.length)
			timelineRows = computeTimeline(timelineUsage, timeline);
	}

	if (!isAdmin) {
		return {
			personal,
			availableMonths,
			...(previousMonthCostUsd === undefined ? {} : { previousMonthCostUsd }),
			...(timelineRows ? { timeline: timelineRows } : {}),
		};
	}

	// A model or provider filter changes the question from "what did these
	// people write" to "what did this model answer", which `messages` does not
	// store and loadAttributedUserMessageTotals therefore derives. Without
	// such a filter the grouped count is both cheaper and exact.
	const systemRange = systemMonthParam
		? billingMonthRange(systemMonthParam)
		: null;
	const systemMessageTotalsRaw =
		modelIdFilter || providerIdFilter
			? await loadAttributedUserMessageTotals(systemFilteredUsage)
			: systemMonthParam && !systemRange
				? new Map<string, UserMessageTotals>()
				: await loadUserMessageTotals({
						userIds: userIdFilter ? [userIdFilter] : null,
						range: systemRange,
					});
	// The excluded-accounts toggle drops people from every system figure, so
	// it has to drop them here too — the attributed path narrows by model, not
	// by person, and the grouped path only knows about `userIdFilter`.
	const systemMessageTotals: UserMessageTotalsByUser = new Map(
		[...systemMessageTotalsRaw].filter(
			([userId]) =>
				!excludedSet.has(userId) && (!userIdFilter || userId === userIdFilter),
		),
	);

	const systemSummary = await summarize(
		systemFilteredUsage,
		{
			messages: [...systemMessageTotals.values()].reduce(
				(sum, entry) => sum + entry.messages,
				0,
			),
			conversations: totalConversationsIn(systemMessageTotals),
		},
		queryContext,
	);
	const parallel = parallelBreakdown(systemFilteredUsage);
	const pictures = await getPictureAnalytics(usageRows, {
		month: systemMonthParam,
		userId: userIdFilter,
		excludedUserIds,
		imageModelId: PARALLEL_TOOL_MODEL.image_search.modelId,
		priceMicros: PARALLEL_COST_USD_MICROS,
	});
	const currentCredit = pictures.pictureMonths.find(
		(row) => row.month === parallel.allowance.month,
	);
	if (currentCredit) {
		parallel.allowance.monthListMicros = currentCredit.sharedListMicros;
		parallel.allowance.monthBilledMicros = currentCredit.sharedBilledMicros;
	}
	const historicalParallel = systemMonthParam
		? parallelBreakdown(systemHistoryUsage)
		: parallel;

	const system: SystemAnalytics = {
		...systemSummary,
		totalUsers: new Set([
			...systemFilteredUsage.map((row) => row.userId),
			...systemFilteredConversations.map((row) => row.userId),
		]).size,
		// Conversations carrying at least one user message, not every
		// conversation an analytics snapshot was ever written for.
		totalConversations: totalConversationsIn(systemMessageTotals),
		history: {
			cost: systemMonthParam
				? monthlyBreakdown(systemHistoryUsage)
				: (systemSummary.monthly ?? []),
			parallel: {
				monthly: historicalParallel.monthly,
				monthRows: historicalParallel.monthRows,
			},
		},
		parallel: { ...parallel, ...pictures },
	};
	const tools = buildToolsSummary(systemFilteredActivity);
	const commandsAndSkills = buildCommandsAndSkillsSummary(
		systemFilteredActivity,
	);
	const latencyByPromptBucket = buildLatencyByPromptBucket(
		systemFilteredUsage,
		queryContext.messageAnalyticsById,
	);

	const userIds = new Set([
		...systemFilteredUsage.map((row) => row.userId),
		...systemFilteredConversations.map((row) => row.userId),
		// Someone who wrote messages in scope belongs in the per-user table
		// even if no billed call was booked against them (a turn that failed
		// before the model answered leaves the message and no usage row).
		...systemMessageTotals.keys(),
	]);
	// Identity is resolved from `users` at READ time (not denormalized onto the
	// analytics rows), so an erased user — whose `users` row is gone — surfaces
	// anonymously (its opaque userId, no email/name) instead of via a frozen
	// person-linked snapshot. Strengthens ADR-0029.
	const userIdentities = await loadUserIdentities([
		...usageRows.map((row) => row.userId),
		...conversationRows.map((row) => row.userId),
	]);
	const perUser = (
		await Promise.all(
			[...userIds].map(async (userId) => {
				const rows = systemFilteredUsage.filter((row) => row.userId === userId);
				const summary = await summarize(
					rows,
					userMessageTotalsFor(systemMessageTotals, userId),
					queryContext,
				);
				const identity = userIdentities.get(userId) ?? null;
				return {
					userId,
					displayName: identity?.name ?? identity?.email ?? userId,
					email: identity?.email ?? "",
					messageCount: summary.totalMessages,
					modelCalls: summary.modelCalls,
					avgGenerationMs: summary.avgGenerationMs,
					totalTokens: summary.totalTokens,
					promptTokens: summary.promptTokens,
					cachedInputTokens: summary.cachedInputTokens,
					outputTokens: summary.outputTokens,
					reasoningTokens: summary.reasoningTokens,
					totalCostUsd: summary.totalCostUsd,
					favoriteModel: summary.favoriteModel,
					conversationCount: summary.chatCount,
				};
			}),
		)
	).sort((left, right) => right.messageCount - left.messageCount);

	const analyticsUsers: AnalyticsUserSummary[] = [
		...new Map(
			usageRows.map((row) => {
				const identity = userIdentities.get(row.userId) ?? null;
				return [
					row.userId,
					{
						userId: row.userId,
						email: identity?.email ?? null,
						name: identity?.name ?? null,
					},
				];
			}),
		).values(),
	].sort((left, right) => {
		const leftName = left.name ?? left.email ?? left.userId;
		const rightName = right.name ?? right.email ?? right.userId;
		return leftName.localeCompare(rightName);
	});

	return {
		personal,
		system,
		perUser,
		availableMonths,
		...(previousMonthCostUsd === undefined ? {} : { previousMonthCostUsd }),
		systemAvailableMonths,
		analyticsUsers: isAdmin ? analyticsUsers : undefined,
		tools,
		commandsAndSkills,
		latencyByPromptBucket,
		...(timelineRows ? { timeline: timelineRows } : {}),
	};
}

// Exported so callers that need to name a month for a replay (the admin config
// write) use the same calendar as the rows it replays, rather than slicing an
// ISO string a second time.
export function toBillingMonth(date = new Date()): string {
	return date.toISOString().slice(0, 7);
}

function normalizeCount(value: unknown): number {
	const parsed = typeof value === "number" ? value : Number(value);
	return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

// ADR-0042 amendment — a stream-timeline mark is observability, never a turn
// input: any non-finite/negative/non-number value degrades to null (the
// column is nullable) instead of throwing or coercing to a misleading 0.
function normalizeTimingMs(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
		return null;
	}
	return Math.round(value);
}

function microsToUsd(value: number): number {
	return value / 1_000_000;
}

// Resolve display identity for a set of userIds from the `users` table at read
// time. A userId with no matching row (e.g. an erased account) is simply absent
// from the map, so callers render it anonymously.
async function loadUserIdentities(
	userIds: string[],
): Promise<Map<string, { email: string | null; name: string | null }>> {
	const uniqueIds = [...new Set(userIds)];
	if (uniqueIds.length === 0) return new Map();
	const rows = await db
		.select({ id: users.id, email: users.email, name: users.name })
		.from(users)
		.where(inArray(users.id, uniqueIds));
	return new Map(
		rows.map((row) => [row.id, { email: row.email, name: row.name }]),
	);
}

async function getConversationSnapshot(userId: string, conversationId: string) {
	const [row] = await db
		.select({
			id: conversations.id,
			createdAt: conversations.createdAt,
		})
		.from(conversations)
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
			),
		)
		.limit(1);
	return row ?? { id: conversationId, createdAt: new Date() };
}

// Read the title as part of the billing INSERT. A cost writer can finish
// after its chat was deleted or made incognito, so a prior snapshot is unsafe.
function titleForAccounting(userId: string, conversationId: string) {
	return sql<string | null>`(
		SELECT ${conversations.title} FROM ${conversations}
		WHERE ${conversations.id} = ${conversationId}
		  AND ${conversations.userId} = ${userId}
		  AND ${conversations.memoryIncognito} = 0
	)`;
}

// The two built-in aliases are config-driven, so their snapshot needs no
// lookup and no await. Shared by `getModelSnapshot` and by the accounting
// transaction's name read below: one rule for what a built-in model is.
function builtinModelSnapshot(
	modelId: string,
	fallbackDisplayName?: string | null,
) {
	if (modelId !== "model1" && modelId !== "model2") return null;
	const model = getConfig()[modelId];
	return {
		modelDisplayName: fallbackDisplayName ?? model.displayName,
		providerId: null,
		providerDisplayName: null,
		providerBaseUrl: model.baseUrl,
		providerModelName: model.modelName,
	};
}

// `provider:<provider>:<model>`, the older `provider:<provider>` and a bare
// provider id all name their provider first. Shared like the helper above.
function splitModelId(modelId: string): {
	providerId: string;
	providerModelId: string | null;
} {
	const rawId = modelId.startsWith("provider:")
		? modelId.slice("provider:".length)
		: modelId;
	const [providerId, providerModelId] = rawId.split(":");
	return { providerId, providerModelId: providerModelId || null };
}

async function getModelSnapshot(
	modelId: string,
	fallbackDisplayName?: string | null,
) {
	const builtin = builtinModelSnapshot(modelId, fallbackDisplayName);
	if (builtin) return builtin;

	const { providerId } = splitModelId(modelId);
	try {
		const [{ getProviderWithSecrets }, { listEnabledProviderModels }] =
			await Promise.all([import("./providers"), import("./provider-models")]);
		const provider = await getProviderWithSecrets(providerId).catch(() => null);
		if (provider) {
			const models = await listEnabledProviderModels(providerId).catch(
				() => [],
			);
			const primaryModel = models[0];
			return {
				modelDisplayName:
					fallbackDisplayName ?? provider.displayName ?? modelId,
				providerId,
				providerDisplayName:
					provider.displayName ?? fallbackDisplayName ?? null,
				providerBaseUrl: provider.baseUrl ?? null,
				providerModelName: primaryModel?.name ?? null,
			};
		}
	} catch {}

	return {
		modelDisplayName: fallbackDisplayName ?? modelId,
		providerId: null,
		providerDisplayName: null,
		providerBaseUrl: null,
		providerModelName: null,
	};
}

export async function findPriceRule(params: {
	modelId: string;
	providerId: string | null;
	providerModelName: string | null;
}) {
	const enabledRows = await db
		.select()
		.from(providerModels)
		.where(eq(providerModels.enabled, 1));

	const normalizedModelName =
		params.providerModelName?.trim().toLowerCase() ?? "";
	const normalizedModelId = params.modelId.trim().toLowerCase();
	const normalizedProviderId = params.providerId?.trim().toLowerCase() ?? "";

	if (!normalizedModelName) return null;

	// Tier 1: modelId match for built-in models ("model1" / "model2")
	if (normalizedModelId === "model1" || normalizedModelId === "model2") {
		const match = enabledRows.find(
			(rule) => rule.name.toLowerCase() === normalizedModelName,
		);
		if (match) return match;
	}

	// Tier 2: providerId + modelName match
	if (normalizedProviderId) {
		const match = enabledRows.find(
			(rule) =>
				rule.providerId.toLowerCase() === normalizedProviderId &&
				rule.name.toLowerCase() === normalizedModelName,
		);
		if (match) return match;
	}

	// Tier 3: modelName-only match (fallback)
	return (
		enabledRows.find(
			(rule) => rule.name.toLowerCase() === normalizedModelName,
		) ?? null
	);
}

// Resolve the enabled price rule that applies to a configured model id
// ("model1"/"model2" or "provider:<uuid>:<uuid>"). Thin wrapper over
// getModelSnapshot + findPriceRule so callers outside analytics can price a
// call without reimplementing the snapshot/rule resolution.
export async function resolveModelPriceRule(
	modelId: string,
): Promise<typeof providerModels.$inferSelect | null> {
	const snapshot = await getModelSnapshot(modelId);
	return findPriceRule({
		modelId,
		providerId: snapshot.providerId,
		providerModelName: snapshot.providerModelName,
	});
}

export function calculateCostUsdMicros(
	rule: typeof providerModels.$inferSelect | null,
	usage: {
		promptTokens: number;
		cachedInputTokens: number;
		cacheHitTokens: number;
		cacheMissTokens: number;
		completionTokens: number;
		reasoningTokens: number;
	},
): number {
	if (!rule) return 0;

	const cacheHitTokens = usage.cacheHitTokens || usage.cachedInputTokens;
	const cacheMissTokens = usage.cacheMissTokens;
	const cacheAccounted = cacheHitTokens + cacheMissTokens;
	const regularInputTokens = Math.max(0, usage.promptTokens - cacheAccounted);
	const outputTokens = usage.completionTokens || usage.reasoningTokens;

	const inputCost = (regularInputTokens * rule.inputUsdMicrosPer1m) / 1_000_000;
	const cacheHitRate =
		rule.cacheHitUsdMicrosPer1m ||
		rule.cachedInputUsdMicrosPer1m ||
		rule.inputUsdMicrosPer1m;
	const cacheMissRate =
		rule.cacheMissUsdMicrosPer1m || rule.inputUsdMicrosPer1m;
	const cacheHitCost = (cacheHitTokens * cacheHitRate) / 1_000_000;
	const cacheMissCost = (cacheMissTokens * cacheMissRate) / 1_000_000;
	const outputCost = (outputTokens * rule.outputUsdMicrosPer1m) / 1_000_000;

	return Math.round(inputCost + cacheHitCost + cacheMissCost + outputCost);
}

// The subset of a provider_model_price_windows row the resolver needs. The rate
// columns are nullable — null means "inherit the base provider_models rate".
export interface EffectivePriceWindow {
	id: string;
	// Subset of "0123456" (0=Sunday, UTC) the window's START day applies to.
	daysOfWeek: string;
	// Minutes from UTC midnight. start inclusive, end exclusive; when
	// end <= start the window wraps past midnight into the next day.
	startMinute: number;
	endMinute: number;
	inputUsdMicrosPer1m: number | null;
	cachedInputUsdMicrosPer1m: number | null;
	cacheHitUsdMicrosPer1m: number | null;
	cacheMissUsdMicrosPer1m: number | null;
	outputUsdMicrosPer1m: number | null;
	enabled: boolean;
}

function priceWindowSortKey(a: EffectivePriceWindow, b: EffectivePriceWindow) {
	if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function priceWindowCoversDay(window: EffectivePriceWindow, day: number) {
	return window.daysOfWeek.includes(String(day));
}

// Whether `window` is active at the given UTC weekday (0=Sunday) + minute-of-day.
// Non-wrapping windows (end > start) match [start, end) on their own day.
// Wrapping windows (end <= start) run from `start` on their START day through
// `end` on the following day, so the early-morning tail belongs to the window
// that STARTED the previous day — days_of_week is checked against that day.
function priceWindowActiveAt(
	window: EffectivePriceWindow,
	weekday: number,
	minuteOfDay: number,
): boolean {
	if (!window.enabled) return false;
	if (window.endMinute > window.startMinute) {
		return (
			priceWindowCoversDay(window, weekday) &&
			minuteOfDay >= window.startMinute &&
			minuteOfDay < window.endMinute
		);
	}
	// Wraparound: today's leading portion, or yesterday's spilled tail.
	if (
		minuteOfDay >= window.startMinute &&
		priceWindowCoversDay(window, weekday)
	) {
		return true;
	}
	const previousDay = (weekday + 6) % 7;
	return (
		minuteOfDay < window.endMinute && priceWindowCoversDay(window, previousDay)
	);
}

// Find the FIRST active window for `now`, ordered by start_minute then id so
// overlapping windows resolve to a stable, documented winner (earliest start,
// then lexicographically smallest id).
export function findActivePriceWindow(
	windows: readonly EffectivePriceWindow[],
	now: Date,
): EffectivePriceWindow | null {
	const weekday = now.getUTCDay();
	const minuteOfDay = now.getUTCHours() * 60 + now.getUTCMinutes();
	const ordered = [...windows].sort(priceWindowSortKey);
	for (const window of ordered) {
		if (priceWindowActiveAt(window, weekday, minuteOfDay)) return window;
	}
	return null;
}

// Given the base provider_models rule and its enabled windows, return a
// shallow-cloned rule with each non-null rate of the first active window
// overriding the base. With no windows (or none active) the base rule is
// returned unchanged.
export function resolveEffectivePriceRule(
	rule: typeof providerModels.$inferSelect | null,
	windows: readonly EffectivePriceWindow[],
	now: Date,
): typeof providerModels.$inferSelect | null {
	if (!rule || windows.length === 0) return rule;
	const active = findActivePriceWindow(windows, now);
	if (!active) return rule;
	return {
		...rule,
		inputUsdMicrosPer1m: active.inputUsdMicrosPer1m ?? rule.inputUsdMicrosPer1m,
		cachedInputUsdMicrosPer1m:
			active.cachedInputUsdMicrosPer1m ?? rule.cachedInputUsdMicrosPer1m,
		cacheHitUsdMicrosPer1m:
			active.cacheHitUsdMicrosPer1m ?? rule.cacheHitUsdMicrosPer1m,
		cacheMissUsdMicrosPer1m:
			active.cacheMissUsdMicrosPer1m ?? rule.cacheMissUsdMicrosPer1m,
		outputUsdMicrosPer1m:
			active.outputUsdMicrosPer1m ?? rule.outputUsdMicrosPer1m,
	};
}

// Load the ENABLED price windows for a provider model, shaped for
// resolveEffectivePriceRule. Returns [] for models without any window rows so
// callers stay a no-op in the common (flat-rate) case.
export async function listPriceWindowsForModel(
	providerModelId: string,
): Promise<EffectivePriceWindow[]> {
	const rows = await db
		.select()
		.from(providerModelPriceWindows)
		.where(
			and(
				eq(providerModelPriceWindows.providerModelId, providerModelId),
				eq(providerModelPriceWindows.enabled, 1),
			),
		);
	return rows.map((row) => ({
		id: row.id,
		daysOfWeek: row.daysOfWeek,
		startMinute: row.startMinute,
		endMinute: row.endMinute,
		inputUsdMicrosPer1m: row.inputUsdMicrosPer1m,
		cachedInputUsdMicrosPer1m: row.cachedInputUsdMicrosPer1m,
		cacheHitUsdMicrosPer1m: row.cacheHitUsdMicrosPer1m,
		cacheMissUsdMicrosPer1m: row.cacheMissUsdMicrosPer1m,
		outputUsdMicrosPer1m: row.outputUsdMicrosPer1m,
		enabled: row.enabled === 1,
	}));
}

export async function recordConversationAnalytics(params: {
	conversationId: string;
	userId: string;
	createdAt?: Date | null;
	source?: "live" | "legacy_estimate";
}): Promise<void> {
	const createdAt =
		params.createdAt ??
		(await getConversationSnapshot(params.userId, params.conversationId))
			.createdAt;

	await db
		.insert(analyticsConversations)
		.values({
			id: crypto.randomUUID(),
			conversationId: params.conversationId,
			userId: params.userId,
			title: titleForAccounting(params.userId, params.conversationId),
			source: params.source ?? "live",
			billingMonth: toBillingMonth(createdAt),
			conversationCreatedAt: createdAt,
		})
		.onConflictDoNothing();
}

export async function recordMessageAnalytics(
	params: AnalyticsParams,
): Promise<void> {
	const turnSegmentId = params.turnSegmentId;
	if (turnSegmentId) {
		withTurnLedgerStorage(() =>
			db.transaction((tx) =>
				linkNormalChatMessageAccounting(tx, {
					userId: params.userId,
					conversationId: params.conversationId,
					segmentId: turnSegmentId,
					messageId: params.messageId,
				}),
			),
		);
	}
	const providerUsage = params.providerUsage ?? null;
	const promptTokens = normalizeCount(
		providerUsage?.promptTokens ?? params.promptTokens,
	);
	const cachedInputTokens = normalizeCount(providerUsage?.cachedInputTokens);
	const cacheHitTokens = normalizeCount(providerUsage?.cacheHitTokens);
	const cacheMissTokens = normalizeCount(providerUsage?.cacheMissTokens);
	const completionTokens = normalizeCount(
		providerUsage?.completionTokens ?? params.completionTokens,
	);
	const reasoningTokens = normalizeCount(
		providerUsage?.reasoningTokens ?? params.reasoningTokens,
	);
	// Provider-reported completion tokens already include reasoning: the AI
	// SDK's `usage.outputTokens` is "the number of total output (completion)
	// tokens" and `outputTokenDetails.reasoningTokens` is a breakdown of that
	// figure (normal-chat-model/index.ts maps outputTokens -> completionTokens
	// and never reports reasoningTokens separately). So when the provider gave
	// a completion count, total = prompt + completion. Reasoning is only added
	// on top when completionTokens is our own visible-text estimate, which
	// excludes the thinking stream (stream-completion.ts counts the two
	// separately), or when the provider explicitly reported reasoning tokens
	// alongside an estimated completion count.
	const completionIncludesReasoning =
		typeof providerUsage?.completionTokens === "number";
	const totalTokens =
		normalizeCount(providerUsage?.totalTokens) ||
		promptTokens +
			completionTokens +
			(completionIncludesReasoning ? 0 : reasoningTokens);
	const usageSource: UsageSource = providerUsage?.source ?? "estimated";

	await db
		.insert(messageAnalytics)
		.values({
			id: crypto.randomUUID(),
			messageId: params.messageId,
			userId: params.userId,
			model: params.model,
			promptTokens: promptTokens || null,
			completionTokens: completionTokens || null,
			reasoningTokens: reasoningTokens || null,
			generationTimeMs: params.generationTimeMs ?? null,
			// ADR-0042 amendment — observability only: a missing/invalid mark
			// degrades to null rather than throwing or blocking this insert.
			firstByteMs: normalizeTimingMs(params.firstByteMs),
			firstThinkingMs: normalizeTimingMs(params.firstThinkingMs),
			firstTokenMs: normalizeTimingMs(params.firstTokenMs),
		})
		.onConflictDoNothing();

	// Linked completion-ledger messages are billed per actual attempt. Never
	// also emit the legacy winning-model aggregate (including on replay).
	if (
		db
			.select()
			.from(normalChatTurns)
			.where(
				and(
					eq(normalChatTurns.messageId, params.messageId),
					eq(normalChatTurns.conversationId, params.conversationId),
				),
			)
			.get()
	)
		return;

	const [conversation, model] = await Promise.all([
		getConversationSnapshot(params.userId, params.conversationId),
		getModelSnapshot(params.model, params.modelDisplayName),
	]);
	await recordConversationAnalytics({
		conversationId: params.conversationId,
		userId: params.userId,
		createdAt: conversation.createdAt,
	}).catch(() => undefined);

	const basePriceRule = await findPriceRule({
		modelId: params.model,
		providerId: model.providerId,
		providerModelName: model.providerModelName,
	});
	// Price at the rate active at call time: a time-slot window overrides the
	// flat rate while active, otherwise the base rule is used unchanged.
	const priceRule = basePriceRule
		? resolveEffectivePriceRule(
				basePriceRule,
				await listPriceWindowsForModel(basePriceRule.id),
				new Date(),
			)
		: basePriceRule;
	const costUsdMicros = calculateCostUsdMicros(priceRule, {
		promptTokens,
		cachedInputTokens,
		cacheHitTokens,
		cacheMissTokens,
		completionTokens,
		reasoningTokens,
	});

	db.transaction((tx) => {
		if (
			tx
				.select()
				.from(normalChatTurns)
				.where(
					and(
						eq(normalChatTurns.messageId, params.messageId),
						eq(normalChatTurns.conversationId, params.conversationId),
					),
				)
				.get()
		)
			return;

		return tx
			.insert(usageEvents)
			.values({
				id: crypto.randomUUID(),
				userId: params.userId,
				conversationId: params.conversationId,
				conversationTitle: titleForAccounting(
					params.userId,
					params.conversationId,
				),
				messageId: params.messageId,
				modelId: params.model,
				modelDisplayName: model.modelDisplayName,
				providerId: model.providerId,
				providerDisplayName: model.providerDisplayName,
				providerBaseUrl: model.providerBaseUrl,
				providerModelName: model.providerModelName,
				promptTokens,
				cachedInputTokens,
				cacheHitTokens,
				cacheMissTokens,
				completionTokens,
				reasoningTokens,
				totalTokens,
				usageSource,
				generationTimeMs: params.generationTimeMs ?? null,
				billingMonth: toBillingMonth(),
				costUsdMicros,
				priceRuleId: priceRule?.id ?? null,
			})
			.onConflictDoNothing()
			.run();
	});

	console.info("[ANALYTICS] Recorded usage event", {
		userId: params.userId,
		conversationId: params.conversationId,
		messageId: params.messageId,
		modelId: params.model,
		usageSource,
		totalTokens,
		costUsd: microsToUsd(costUsdMicros),
		providerId: isProviderModelId(params.model) ? model.providerId : null,
	});
}

export async function recordAtlasJobAnalytics(params: {
	userId: string;
	conversationId: string;
	atlasJobId: string;
	assistantMessageId: string | null;
	profile: string;
	inputTokens: number;
	outputTokens: number;
	totalTokens: number;
	costUsdMicros: number;
}): Promise<void> {
	const conversation = await getConversationSnapshot(
		params.userId,
		params.conversationId,
	);
	const billingMonth = new Date().toISOString().slice(0, 7);
	const modelDisplayName = `Atlas (${params.profile})`;
	await db
		.insert(usageEvents)
		.values({
			id: crypto.randomUUID(),
			userId: params.userId,
			conversationId: params.conversationId,
			conversationTitle: titleForAccounting(
				params.userId,
				params.conversationId,
			),
			messageId: params.atlasJobId,
			modelId: "atlas",
			modelDisplayName,
			providerId: null,
			providerDisplayName: null,
			providerBaseUrl: null,
			providerModelName: null,
			promptTokens: params.inputTokens,
			cachedInputTokens: 0,
			cacheHitTokens: 0,
			cacheMissTokens: 0,
			completionTokens: params.outputTokens,
			reasoningTokens: 0,
			totalTokens: params.totalTokens,
			usageSource: "estimated",
			generationTimeMs: null,
			billingMonth,
			costUsdMicros: params.costUsdMicros,
			priceRuleId: null,
		})
		.onConflictDoNothing();
	await recordConversationAnalytics({
		conversationId: params.conversationId,
		userId: params.userId,
		createdAt: conversation.createdAt,
	}).catch(() => undefined);
}

// Flat cost booked per Parallel API call: $1 per 1,000 calls = 1,000 micros.
const PARALLEL_COST_USD_MICROS = 1000;

const PARALLEL_TOOL_MODEL = {
	image_search: {
		modelId: "parallel:images-fast",
		modelDisplayName: "Parallel Images Fast",
	},
	research_web: {
		modelId: "parallel:turbo",
		modelDisplayName: "Parallel Turbo",
	},
	fetch_url: {
		modelId: "parallel:extract",
		modelDisplayName: "Parallel Extract",
	},
} as const;

// The list price of a month's Parallel calls before any free allowance. The
// list cost is always derivable from the call count, which is why the allowance
// needs no column of its own: `cost_usd_micros` stays the only billed figure
// every total in the app already sums.
export function parallelListMicrosForCalls(calls: number): number {
	return Math.max(0, Math.floor(calls)) * PARALLEL_COST_USD_MICROS;
}

// What one Parallel call is charged, given the month's list-price spend before
// and after it (spec rule: max(0, after − allowance) − max(0, before −
// allowance), clamped to [0, 1000]). Only the part of a call above the line is
// billed, so at an allowance worth two and a half calls the third call costs
// 500 micros — not 1,000, and not 0.
//
// Integer-only on purpose: the USD → micros conversion happens once, at the
// call site, so no float rounding can make two consecutive calls book a total
// that differs from the sum of the two.
export function parallelBilledMicros(
	listBeforeMicros: number,
	listAfterMicros: number,
	allowanceMicros: number,
): number {
	const before = Math.max(0, listBeforeMicros - allowanceMicros);
	const after = Math.max(0, listAfterMicros - allowanceMicros);
	return Math.min(PARALLEL_COST_USD_MICROS, Math.max(0, after - before));
}

// The billed micros of each call in a month of `calls` calls, in call order.
// Used by the replay script and the admin by-month projection, which both need
// the whole series rather than one call's step.
export function parallelBilledSeries(
	calls: number,
	allowanceMicros: number,
): number[] {
	const series: number[] = [];
	for (let index = 0; index < Math.max(0, Math.floor(calls)); index++) {
		series.push(
			parallelBilledMicros(
				parallelListMicrosForCalls(index),
				parallelListMicrosForCalls(index + 1),
				allowanceMicros,
			),
		);
	}
	return series;
}

// Every billing month that holds at least one Parallel call, oldest first. The
// replay script walks these in order, so a month is never replayed out of
// sequence with the running total it belongs to.
export function listParallelBillingMonths(): string[] {
	return db
		.selectDistinct({ billingMonth: usageEvents.billingMonth })
		.from(usageEvents)
		.where(like(usageEvents.modelId, "parallel:%"))
		.orderBy(asc(usageEvents.billingMonth))
		.all()
		.map((row) => row.billingMonth);
}

export interface ParallelBillingRecompute {
	/** The month the run looked at, "YYYY-MM". */
	month: string;
	/** How many `parallel:*` calls that month holds. */
	calls: number;
	/**
	 * How many rows hold a different cost than the allowance says they should.
	 * A dry run reports this without writing: it is what the run WOULD rewrite.
	 */
	changed: number;
	/** The month's billed total before the run. */
	previousMicros: number;
	/** The month's billed total the run computes (and writes, when applying). */
	billedMicros: number;
	/** False for a dry run — nothing was written. */
	applied: boolean;
}

// Replay one month's Parallel billing under an allowance. Used by the admin
// config write (the running month, when the allowance moves) and by the
// one-off `scripts/recompute-parallel-billing.ts`, which both need the same
// arithmetic the record path uses. Rows are replayed in call order, because
// which row pays the crossing remainder follows from that order.
export async function recomputeParallelBillingForMonth(
	billingMonth: string,
	allowanceUsd: number,
	options: { apply: boolean },
): Promise<ParallelBillingRecompute> {
	const allowanceMicros = Math.round(
		Math.max(0, Number.isFinite(allowanceUsd) ? allowanceUsd : 0) * 1_000_000,
	);
	const rows = db
		.select({
			id: usageEvents.id,
			costUsdMicros: usageEvents.costUsdMicros,
		})
		.from(usageEvents)
		.where(
			and(
				eq(usageEvents.billingMonth, billingMonth),
				like(usageEvents.modelId, "parallel:%"),
			),
		)
		.orderBy(asc(usageEvents.createdAt), asc(usageEvents.id))
		.all();

	const series = parallelBilledSeries(rows.length, allowanceMicros);
	const writes = rows
		.map((row, index) => ({
			id: row.id,
			costUsdMicros: series[index] ?? 0,
			previousMicros: row.costUsdMicros,
		}))
		.filter((write) => write.costUsdMicros !== write.previousMicros);

	if (options.apply && writes.length > 0) {
		db.transaction((tx) => {
			for (const write of writes) {
				tx.update(usageEvents)
					.set({ costUsdMicros: write.costUsdMicros })
					.where(eq(usageEvents.id, write.id))
					.run();
			}
		});
	}

	return {
		month: billingMonth,
		calls: rows.length,
		changed: writes.length,
		previousMicros: rows.reduce((sum, row) => sum + row.costUsdMicros, 0),
		billedMicros: series.reduce((sum, value) => sum + value, 0),
		applied: options.apply,
	};
}

// Record a single Parallel API call (web search, extraction or image search) as a
// usage_events row so its cost folds into the model breakdown automatically and
// the admin dashboard can chart Parallel usage. Best-effort: like the other
// analytics writers it never throws into the caller. The synthetic messageId is
// unique per call so it never collides with a real message row or another
// Parallel call under the messageId unique index.
//
// The free allowance is applied here, at record time, because the month's
// running total is server-wide: it counts every user's `parallel:*` rows, not
// this user's. The count and the insert share one transaction so two calls
// landing together cannot both read "under the allowance" and both book $0.
export async function recordParallelUsage(input: {
	userId: string;
	conversationId?: string | null;
	tool: keyof typeof PARALLEL_TOOL_MODEL;
	eventId?: string;
}): Promise<void> {
	if (!input.userId) return;
	try {
		const model = PARALLEL_TOOL_MODEL[input.tool];
		const billingMonth = toBillingMonth(new Date());
		// Converted once, here: the rule and everything it feeds stay integers.
		const allowanceMicros = Math.round(getParallelFreeMonthlyUsd() * 1_000_000);
		db.transaction((tx) => {
			const [row] = tx
				.select({ calls: count() })
				.from(usageEvents)
				.where(
					and(
						eq(usageEvents.billingMonth, billingMonth),
						like(usageEvents.modelId, "parallel:%"),
					),
				)
				.all();
			const calls = row?.calls ?? 0;
			const attempt =
				input.eventId && input.tool === "image_search"
					? tx
							.select({ extra: imageSearchAttempts.isExtra })
							.from(imageSearchAttempts)
							.where(eq(imageSearchAttempts.id, input.eventId))
							.get()
					: undefined;
			tx.insert(usageEvents)
				.values({
					id: input.eventId ?? crypto.randomUUID(),
					userId: input.userId,
					conversationId: input.conversationId ?? "",
					conversationTitle: null,
					messageId: `parallel:${crypto.randomUUID()}`,
					modelId: model.modelId,
					modelDisplayName: model.modelDisplayName,
					providerId: null,
					providerDisplayName: PARALLEL_PROVIDER_NAME,
					providerBaseUrl: null,
					providerModelName: null,
					promptTokens: 0,
					cachedInputTokens: 0,
					cacheHitTokens: 0,
					cacheMissTokens: 0,
					completionTokens: 0,
					reasoningTokens: 0,
					totalTokens: 0,
					usageSource: "provider",
					generationTimeMs: null,
					billingMonth,
					costUsdMicros: parallelBilledMicros(
						parallelListMicrosForCalls(calls),
						parallelListMicrosForCalls(calls + 1),
						allowanceMicros,
					),
					priceRuleId: null,
					parallelImageExtra: attempt?.extra ?? null,
				})
				.onConflictDoNothing()
				.run();
		});
	} catch (error) {
		console.error("[ANALYTICS] Failed to record Parallel usage", error);
	}
}

// P2 (ADR-0056) — spend for an auxiliary chat-turn control-model call (the
// instant-acknowledgment classifier; any future classifier sharing this
// shape, e.g. P3's, reuses this same function). These calls are not the
// turn's main model run and are not tied to a persisted assistant message,
// so — mirroring recordParallelUsage above — they get a synthetic,
// feature-prefixed messageId, unique per call, which can never collide with
// a real message row or another control-model call under the messageId
// unique index. Priced through the exact same resolver
// (findPriceRule/resolveEffectivePriceRule/calculateCostUsdMicros) as every
// other model call (ADR-0047). Best-effort: pricing/lookup failures are
// swallowed rather than surfaced, exactly like every other analytics writer
// here — never let cost accounting fail a turn.
export async function recordControlModelUsage(params: {
	userId: string;
	conversationId?: string | null;
	/** Cost-attribution tag folded into the synthetic messageId, e.g. "turn_acknowledgment". */
	feature: string;
	modelId: string;
	modelDisplayName?: string | null;
	promptTokens?: number;
	completionTokens?: number;
	totalTokens?: number;
	cachedInputTokens?: number;
	cacheHitTokens?: number;
	cacheMissTokens?: number;
}): Promise<void> {
	if (!params.userId) return;
	try {
		const promptTokens = normalizeCount(params.promptTokens);
		const completionTokens = normalizeCount(params.completionTokens);
		const cachedInputTokens = normalizeCount(params.cachedInputTokens);
		const cacheHitTokens = normalizeCount(params.cacheHitTokens);
		const cacheMissTokens = normalizeCount(params.cacheMissTokens);
		const totalTokens =
			normalizeCount(params.totalTokens) || promptTokens + completionTokens;

		const model = await getModelSnapshot(
			params.modelId,
			params.modelDisplayName,
		);
		const basePriceRule = await findPriceRule({
			modelId: params.modelId,
			providerId: model.providerId,
			providerModelName: model.providerModelName,
		});
		const priceRule = basePriceRule
			? resolveEffectivePriceRule(
					basePriceRule,
					await listPriceWindowsForModel(basePriceRule.id),
					new Date(),
				)
			: basePriceRule;
		const costUsdMicros = calculateCostUsdMicros(priceRule, {
			promptTokens,
			cachedInputTokens,
			cacheHitTokens,
			cacheMissTokens,
			completionTokens,
			reasoningTokens: 0,
		});

		await db
			.insert(usageEvents)
			.values({
				id: crypto.randomUUID(),
				userId: params.userId,
				conversationId: params.conversationId ?? "",
				conversationTitle: params.conversationId
					? titleForAccounting(params.userId, params.conversationId)
					: null,
				messageId: `control:${params.feature}:${crypto.randomUUID()}`,
				modelId: params.modelId,
				modelDisplayName: model.modelDisplayName,
				providerId: model.providerId,
				providerDisplayName: model.providerDisplayName,
				providerBaseUrl: model.providerBaseUrl,
				providerModelName: model.providerModelName,
				promptTokens,
				cachedInputTokens,
				cacheHitTokens,
				cacheMissTokens,
				completionTokens,
				reasoningTokens: 0,
				totalTokens,
				usageSource: "provider",
				generationTimeMs: null,
				billingMonth: toBillingMonth(),
				costUsdMicros,
				priceRuleId: priceRule?.id ?? null,
			})
			.onConflictDoNothing();
	} catch (error) {
		console.error("[ANALYTICS] Failed to record control-model usage", error);
	}
}

export interface ConversationCostSummary {
	totalCostUsdMicros: number;
	totalTokens: number;
}

export async function getConversationCostSummary(
	conversationId: string,
): Promise<ConversationCostSummary> {
	const [row] = await db
		.select({
			totalCostUsdMicros: sql<number>`COALESCE(SUM(${usageEvents.costUsdMicros}), 0)`,
			totalTokens: sql<number>`COALESCE(SUM(${usageEvents.totalTokens}), 0)`,
		})
		.from(usageEvents)
		.innerJoin(
			conversations,
			and(
				eq(conversations.id, usageEvents.conversationId),
				eq(conversations.userId, usageEvents.userId),
			),
		)
		.where(
			and(
				eq(usageEvents.conversationId, conversationId),
				eq(conversations.memoryIncognito, false),
			),
		);

	return {
		totalCostUsdMicros: row?.totalCostUsdMicros ?? 0,
		totalTokens: row?.totalTokens ?? 0,
	};
}

export type MessageUsageState =
	| { status: "pending" | "untracked" }
	| ({
			status: "ready";
			costUsd: number;
			generationDurationMs: number | null;
	  } & ConversationCostSummary);

/**
 * Saved-reply projection only: billing stays at actual-attempt grain. A map
 * entry (including pending) takes precedence over legacy message analytics.
 */
export async function getNormalChatMessageUsageProjections(
	conversationId: string,
	messageIds: readonly string[],
): Promise<
	Map<
		string,
		{
			status: "pending" | "ready";
			costUsdMicros: number | null;
			generationTimeMs: number | null;
			completionTokens: number | null;
			reasoningTokens: number | null;
			totalTokens: number | null;
		}
	>
> {
	const projections: Awaited<
		ReturnType<typeof getNormalChatMessageUsageProjections>
	> = new Map();
	const ids = [...new Set(messageIds)];
	// Stay below SQLite's parameter limit even for full-history callers. Each
	// message belongs to one batch, and each batch reads status + sums in one
	// SQL snapshot; a late reconciliation cannot produce a torn ready total.
	for (let offset = 0; offset < ids.length; offset += 500) {
		const rows = db
			.select({
				messageId: messages.id,
				status: normalChatTurns.accountingStatus,
				costUsdMicros: sql<number>`coalesce(sum(${normalChatAttempts.costUsdMicros}), 0)`,
				generationTimeMs: sql<number | null>`case
					when count(${normalChatAttempts.attemptId}) = count(${normalChatAttempts.generationTimeMs})
					then coalesce(sum(${normalChatAttempts.generationTimeMs}), 0) end`,
				completionTokens: sql<number | null>`case
					when count(${normalChatAttempts.attemptId}) = count(${normalChatAttempts.outputTokens})
					then sum(${normalChatAttempts.outputTokens}) end`,
				reasoningTokens: sql<number | null>`case
					when count(${normalChatAttempts.attemptId}) = count(${normalChatAttempts.reasoningTokens})
					then sum(${normalChatAttempts.reasoningTokens}) end`,
				totalTokens: sql<number | null>`case
					when count(${normalChatAttempts.attemptId}) = count(${normalChatAttempts.totalTokens})
					then sum(${normalChatAttempts.totalTokens}) end`,
			})
			.from(normalChatTurns)
			.innerJoin(
				messages,
				and(
					eq(messages.id, normalChatTurns.messageId),
					eq(messages.conversationId, normalChatTurns.conversationId),
				),
			)
			.innerJoin(conversations, eq(conversations.id, messages.conversationId))
			.leftJoin(
				normalChatAttempts,
				eq(normalChatAttempts.segmentId, normalChatTurns.segmentId),
			)
			.where(
				and(
					eq(normalChatTurns.conversationId, conversationId),
					eq(messages.role, "assistant"),
					eq(conversations.memoryIncognito, false),
					inArray(messages.id, ids.slice(offset, offset + 500)),
				),
			)
			.groupBy(normalChatTurns.segmentId)
			.all();
		for (const row of rows) {
			const ready = row.status === "ready";
			projections.set(row.messageId, {
				status: row.status,
				costUsdMicros: ready ? row.costUsdMicros : null,
				generationTimeMs: ready ? row.generationTimeMs : null,
				completionTokens: ready ? row.completionTokens : null,
				reasoningTokens: ready ? row.reasoningTokens : null,
				totalTokens: ready ? row.totalTokens : null,
			});
		}
	}
	return projections;
}

type MessageReadUsageProjection = {
	status: "ready" | "pending" | "legacy" | "untracked";
	costUsdMicros?: number | null;
	generationTimeMs?: number | null;
	completionTokens?: number | null;
	reasoningTokens?: number | null;
	totalTokens?: number | null;
	modelId?: string | null;
	modelDisplayName?: string | null;
};

type MessageReadUsageResult =
	| {
			availability: "resolved";
			projections: Map<string, MessageReadUsageProjection>;
	  }
	| { availability: "unavailable" };

/**
 * Optional history enrichment. Privacy is mandatory; accounting is published
 * only after every required batch succeeds. Strict financial readers keep
 * using the ledger/summary interfaces directly.
 */
export async function getMessageReadUsageProjections(
	conversationId: string,
	messageIds: readonly string[],
): Promise<MessageReadUsageResult> {
	const ids = [...new Set(messageIds)];
	const projections = new Map<string, MessageReadUsageProjection>();
	if (ids.length === 0) return { availability: "resolved", projections };
	// A failed privacy read must reject, whereas successful absence (including
	// deletion after core selection) simply leaves those selected rows unenriched.
	const privacy = db
		.select({ incognito: conversations.memoryIncognito })
		.from(conversations)
		.where(eq(conversations.id, conversationId))
		.get();
	if (!privacy) return { availability: "unavailable" };
	if (privacy.incognito) {
		for (const id of ids) projections.set(id, { status: "untracked" });
		return { availability: "resolved", projections };
	}
	try {
		const ledger = await getNormalChatMessageUsageProjections(
			conversationId,
			ids,
		);
		for (const [id, projection] of ledger) projections.set(id, projection);
		// Observed historical identity is needed for ledger-backed rows too.
		// Reading it does not make those rows eligible for legacy numeric usage.
		for (let offset = 0; offset < ids.length; offset += 500) {
			const rows = db
				.select({
					messageId: messages.id,
					modelId: usageEvents.modelId,
					legacyModel: messageAnalytics.model,
					modelDisplayName: usageEvents.modelDisplayName,
					generationTimeMs: usageEvents.generationTimeMs,
					legacyGenerationTimeMs: messageAnalytics.generationTimeMs,
					costUsdMicros: usageEvents.costUsdMicros,
					completionTokens: usageEvents.completionTokens,
					reasoningTokens: usageEvents.reasoningTokens,
					totalTokens: usageEvents.totalTokens,
				})
				.from(messages)
				.innerJoin(conversations, eq(conversations.id, messages.conversationId))
				.leftJoin(
					usageEvents,
					and(
						eq(usageEvents.messageId, messages.id),
						eq(usageEvents.conversationId, conversationId),
					),
				)
				.leftJoin(
					messageAnalytics,
					and(
						eq(messageAnalytics.messageId, messages.id),
						eq(messageAnalytics.userId, conversations.userId),
					),
				)
				.where(
					and(
						eq(messages.conversationId, conversationId),
						eq(messages.role, "assistant"),
						inArray(messages.id, ids.slice(offset, offset + 500)),
					),
				)
				.all();
			for (const row of rows) {
				const fromLedger = ledger.get(row.messageId);
				// A saved ledger turn shows the number its person saw live: the time its
				// message recorded when the reply was saved, as the usage read gives it.
				// With no such time there is none, never the attempts' sum (which is
				// shorter by the context preparation).
				const usage: MessageReadUsageProjection = fromLedger
					? {
							...fromLedger,
							generationTimeMs:
								fromLedger.status === "ready"
									? row.legacyGenerationTimeMs
									: null,
						}
					: {
							status: "legacy",
							generationTimeMs:
								row.generationTimeMs ?? row.legacyGenerationTimeMs,
							costUsdMicros: row.costUsdMicros,
							completionTokens: row.completionTokens,
							reasoningTokens: row.reasoningTokens,
							totalTokens: row.totalTokens,
						};
				projections.set(row.messageId, {
					...usage,
					modelId: row.modelId ?? row.legacyModel,
					modelDisplayName: row.modelDisplayName,
				});
			}
		}
		return { availability: "resolved", projections };
	} catch {
		// Neither a partial ledger sum nor stale legacy data is authoritative
		// after any required accounting lookup fails.
		console.warn("[ANALYTICS] Optional message accounting unavailable", {
			messageCount: ids.length,
		});
		return { availability: "unavailable" };
	}
}

/**
 * The time a message's own analytics row recorded when its reply was saved
 * (request start to save, context preparation included), or null when the row
 * is not there yet or recorded none. A message has one row
 * (`message_analytics_message_unique_idx`, migration 132, which kept the last of
 * the duplicates a replayed save used to leave).
 */
async function readRecordedGenerationTimeMs(
	userId: string,
	messageId: string,
): Promise<number | null> {
	const [row] = await db
		.select({ generationTimeMs: messageAnalytics.generationTimeMs })
		.from(messageAnalytics)
		.where(
			and(
				eq(messageAnalytics.messageId, messageId),
				eq(messageAnalytics.userId, userId),
			),
		)
		.limit(1);
	return row?.generationTimeMs ?? null;
}

/** Read accounting independently of the slower turn/evidence projection. */
export async function getMessageUsageState(
	userId: string,
	conversationId: string,
	messageId: string,
): Promise<MessageUsageState | null> {
	const [row] = await db
		.select({
			incognito: conversations.memoryIncognito,
			usageId: usageEvents.id,
			costUsdMicros: usageEvents.costUsdMicros,
			generationTimeMs: usageEvents.generationTimeMs,
		})
		.from(messages)
		.innerJoin(conversations, eq(conversations.id, messages.conversationId))
		.leftJoin(
			usageEvents,
			and(
				eq(usageEvents.messageId, messages.id),
				eq(usageEvents.conversationId, conversationId),
				eq(usageEvents.userId, userId),
			),
		)
		.where(
			and(
				eq(conversations.userId, userId),
				eq(messages.conversationId, conversationId),
				eq(messages.id, messageId),
				eq(messages.role, "assistant"),
			),
		)
		.limit(1);
	if (!row) return null;
	if (row.incognito) return { status: "untracked" };
	const ledger = (
		await getNormalChatMessageUsageProjections(conversationId, [messageId])
	).get(messageId);
	if (ledger) {
		if (ledger.status !== "ready") return { status: "pending" };
		return {
			status: "ready",
			costUsd: (ledger.costUsdMicros ?? 0) / 1_000_000,
			// Never the attempts' sum: it is shorter than the time the page was told
			// at the end of the stream. The message's own row is written after that
			// end frame is sent (the deferred post-turn projection), so a read that
			// comes first finds none and answers null, and the page keeps its time.
			generationDurationMs: await readRecordedGenerationTimeMs(
				userId,
				messageId,
			),
			...(await getConversationCostSummary(conversationId)),
		};
	}
	if (!row.usageId) return { status: "pending" };
	return {
		status: "ready",
		costUsd: (row.costUsdMicros ?? 0) / 1_000_000,
		generationDurationMs: row.generationTimeMs,
		...(await getConversationCostSummary(conversationId)),
	};
}

/** Actual-attempt pricing: no winning-model lookup or cross-provider fallback. */
export async function priceNormalChatAttempt(
	input: {
		modelId: string;
		providerId: string | null;
		providerModelName: string;
		inputTokens: number | null;
		outputTokens: number | null;
		totalTokens: number | null;
		cachedInputTokens?: number | null;
		cacheHitTokens?: number | null;
		cacheMissTokens?: number | null;
		reasoningTokens?: number | null;
	},
	startedAt: Date,
): Promise<{ costUsdMicros: number | null; priceRuleId: string | null }> {
	const builtin = input.modelId === "model1" || input.modelId === "model2";
	const base = await findPriceRule({
		...input,
		providerId: builtin ? null : input.providerId,
	});
	// The legacy resolver permits name-only fallback. Actual provider identity
	// is authoritative for the ledger; a different provider's rate is unknown.
	if (
		!base ||
		(!builtin &&
			(input.providerId === null || base.providerId !== input.providerId))
	) {
		return { costUsdMicros: null, priceRuleId: null };
	}
	if (
		input.inputTokens === null ||
		input.outputTokens === null ||
		input.totalTokens === null
	) {
		return { costUsdMicros: null, priceRuleId: base.id };
	}
	const rule = resolveEffectivePriceRule(
		base,
		await listPriceWindowsForModel(base.id),
		startedAt,
	);
	return {
		priceRuleId: base.id,
		costUsdMicros: calculateCostUsdMicros(rule, {
			promptTokens: input.inputTokens,
			completionTokens: input.outputTokens,
			cachedInputTokens: input.cachedInputTokens ?? 0,
			cacheHitTokens: input.cacheHitTokens ?? 0,
			cacheMissTokens: input.cacheMissTokens ?? 0,
			reasoningTokens: input.reasoningTokens ?? 0,
		}),
	};
}

type AccountingTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** @internal Ledger/message association: both terminal and analytics use the same policy. */
export function linkNormalChatMessageAccounting(
	tx: AccountingTx,
	input: {
		userId: string;
		conversationId: string;
		segmentId: string;
		messageId: string;
	},
): void {
	const row = tx
		.select({
			turn: normalChatTurns,
			userId: conversations.userId,
			incognito: conversations.memoryIncognito,
		})
		.from(normalChatTurns)
		.innerJoin(
			conversations,
			eq(conversations.id, normalChatTurns.conversationId),
		)
		.where(
			and(
				eq(normalChatTurns.segmentId, input.segmentId),
				eq(normalChatTurns.conversationId, input.conversationId),
				eq(conversations.userId, input.userId),
			),
		)
		.get();
	if (!row || row.incognito)
		throw new TurnLedgerScopeError("Message scope denied");
	if (row.turn.messageId === input.messageId) return;
	if (row.turn.messageId)
		throw new TurnLedgerConflictError("Message link conflict");
	const message = tx
		.select()
		.from(messages)
		.where(
			and(
				eq(messages.id, input.messageId),
				eq(messages.conversationId, input.conversationId),
				eq(messages.role, "assistant"),
			),
		)
		.get();
	if (!message) throw new TurnLedgerScopeError("Message scope denied");
	if (
		tx
			.select()
			.from(usageEvents)
			.where(eq(usageEvents.messageId, input.messageId))
			.get()
	)
		throw new TurnLedgerConflictError("Legacy message already accounted");
	if (
		tx
			.select()
			.from(normalChatTurns)
			.where(eq(normalChatTurns.messageId, input.messageId))
			.get()
	)
		throw new TurnLedgerConflictError("Message link conflict");
	tx.update(normalChatTurns)
		.set({ messageId: input.messageId })
		.where(eq(normalChatTurns.segmentId, input.segmentId))
		.run();
}

/**
 * The names a billing row keeps for the model ONE attempt ran on (after a
 * failover that is the fallback, not the model the person picked), read inside
 * the accounting transaction.
 *
 * `getModelSnapshot` owns these rules for the per-message writer, but it is
 * async (it loads the provider through the secret-decrypting provider services)
 * and a transaction on this driver is synchronous, so the three display facts
 * are read straight from the tables here. What can be shared is shared: the
 * built-in branch and the reading of a model id. A lookup that finds nothing
 * leaves its field null, and no failure of it may fail the accounting.
 */
function readAttemptModelNames(tx: AccountingTx, modelId: string) {
	const unknown = {
		modelDisplayName: null,
		providerDisplayName: null,
		providerBaseUrl: null,
	};
	try {
		const builtin = builtinModelSnapshot(modelId);
		if (builtin) return builtin;
		const { providerId, providerModelId } = splitModelId(modelId);
		const provider = tx
			.select({
				displayName: providers.displayName,
				baseUrl: providers.baseUrl,
			})
			.from(providers)
			.where(eq(providers.id, providerId))
			.get();
		if (!provider) return unknown;
		const model = providerModelId
			? tx
					.select({ displayName: providerModels.displayName })
					.from(providerModels)
					.where(
						and(
							eq(providerModels.id, providerModelId),
							eq(providerModels.providerId, providerId),
						),
					)
					.get()
			: undefined;
		return {
			modelDisplayName: model?.displayName ?? null,
			providerDisplayName: provider.displayName,
			providerBaseUrl: provider.baseUrl,
		};
	} catch {
		return unknown;
	}
}

/** @internal Analytics owns the only billing write, atomic with its ledger snapshot. */
export function recordNormalChatAttemptAccounting(
	tx: AccountingTx,
	scope: {
		userId: string;
		conversationId: string;
	},
	attempt: typeof normalChatAttempts.$inferSelect,
): void {
	if (attempt.costUsdMicros === null || !attempt.usageFinal) return;
	const chat = tx
		.select()
		.from(conversations)
		.where(
			and(
				eq(conversations.id, scope.conversationId),
				eq(conversations.userId, scope.userId),
			),
		)
		.get();
	if (!chat || chat.memoryIncognito)
		throw new TurnLedgerScopeError("Accounting scope denied");
	const names = readAttemptModelNames(tx, attempt.modelId);
	tx.insert(usageEvents)
		.values({
			id: `turn-attempt:${attempt.attemptId}`,
			messageId: `turn-attempt:${attempt.attemptId}`,
			userId: scope.userId,
			conversationId: scope.conversationId,
			conversationTitle: chat.title,
			modelId: attempt.modelId,
			modelDisplayName: names.modelDisplayName,
			providerDisplayName: names.providerDisplayName,
			providerBaseUrl: names.providerBaseUrl,
			providerId:
				attempt.modelId === "model1" || attempt.modelId === "model2"
					? null
					: attempt.providerId,
			providerModelName: attempt.providerModelName,
			promptTokens: attempt.inputTokens ?? 0,
			completionTokens: attempt.outputTokens ?? 0,
			totalTokens: attempt.totalTokens ?? 0,
			cachedInputTokens: attempt.cachedInputTokens ?? 0,
			cacheHitTokens: attempt.cacheHitTokens ?? 0,
			cacheMissTokens: attempt.cacheMissTokens ?? 0,
			reasoningTokens: attempt.reasoningTokens ?? 0,
			usageSource: "provider",
			generationTimeMs: attempt.generationTimeMs,
			billingMonth: attempt.startedAt.toISOString().slice(0, 7),
			createdAt: attempt.startedAt,
			costUsdMicros: attempt.costUsdMicros,
			priceRuleId: attempt.priceRuleId,
		})
		.onConflictDoNothing()
		.run();
}
