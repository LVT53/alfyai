import { randomUUID } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { ModelId } from "$lib/model-types";
import type { ThinkingMode } from "$lib/reasoning-depth-types";
import { db } from "$lib/server/db";
import { contextCompressionSnapshots, messages } from "$lib/server/db/schema";
import { estimateTokenCount } from "$lib/utils/tokens";
import { storedToolCallDigests } from "./chat-turn/conversation-history";
import { errorLabelForLog } from "./error-cause";
import { messageOrderAsc } from "./message-ordering";
import { parseModelJsonObject } from "./model-json";

export type ContextCompressionSnapshotTrigger = "manual" | "automatic";
export type ContextCompressionSnapshotStatus = "running" | "valid" | "failed";
export type ContextCompressionSnapshotJson = Record<string, unknown>;

export type ContextCompressionSourceRef = Record<string, unknown>;

export type ContextCompressionSourceMessage = {
	id: string;
	role: string;
	content: string;
	messageSequence: number;
	thinking?: string | null;
	toolCalls?: unknown;
};

export type ContextCompressionSourceRange = {
	startMessageId: string;
	endMessageId: string;
	startMessageSequence?: number;
	endMessageSequence?: number;
};

export type ContextCompressionSnapshot = {
	id: string;
	conversationId: string;
	userId: string;
	trigger: ContextCompressionSnapshotTrigger;
	status: ContextCompressionSnapshotStatus;
	modelId: string;
	sourceStartMessageId: string;
	sourceEndMessageId: string;
	sourceStartMessageSequence: number;
	sourceEndMessageSequence: number;
	snapshot: ContextCompressionSnapshotJson;
	sourceCoverage: ContextCompressionSnapshotJson;
	sourceRefs: ContextCompressionSourceRef[];
	estimatedTokens: number;
	sourceTokenEstimate: number;
	failureReason: string | null;
	createdAt: Date;
	updatedAt: Date;
};

export type ContextCompressionJsonSchema = {
	name: string;
	schema: Record<string, unknown>;
	strict?: boolean;
};

export type ContextCompressionControlSender = (
	message: string,
	modelId: ModelId | undefined,
	options: {
		systemPrompt: string;
		localOnly?: "summary-fallback";
		thinkingMode?: ThinkingMode;
		maxTokens?: number;
		temperature?: number;
		signal?: AbortSignal;
		jsonSchema?: ContextCompressionJsonSchema;
		allowReasoningFallback?: boolean;
	},
) => Promise<{ text: string }>;

export type CreateContextCompressionSnapshotInput = {
	conversationId: string;
	userId: string;
	trigger: ContextCompressionSnapshotTrigger;
	status?: ContextCompressionSnapshotStatus;
	modelId: string;
	sourceStartMessageId: string;
	sourceEndMessageId: string;
	sourceStartMessageSequence: number;
	sourceEndMessageSequence: number;
	snapshot?: ContextCompressionSnapshotJson;
	sourceCoverage?: ContextCompressionSnapshotJson;
	sourceRefs?: ContextCompressionSourceRef[];
	estimatedTokens?: number;
	sourceTokenEstimate?: number;
	failureReason?: string | null;
};

export type UpdateContextCompressionSnapshotStatusInput = {
	id: string;
	status: ContextCompressionSnapshotStatus;
	snapshot?: ContextCompressionSnapshotJson;
	sourceCoverage?: ContextCompressionSnapshotJson;
	sourceRefs?: ContextCompressionSourceRef[];
	estimatedTokens?: number;
	sourceTokenEstimate?: number;
	failureReason?: string | null;
};

export type RunContextCompressionInput = {
	conversationId: string;
	userId: string;
	trigger: ContextCompressionSnapshotTrigger;
	selectedModelId: ModelId;
	controlMessageSender: ContextCompressionControlSender;
	sourceMessages: ContextCompressionSourceMessage[];
	priorSnapshot?: ContextCompressionSnapshot | null;
	persist?: boolean;
	sourceRanges?: ContextCompressionSourceRange[];
	sourceTokenEstimate?: number;
	targetTokenEstimate?: number;
	budget?: {
		maxModelContext?: number;
		targetConstructedContext?: number;
	};
};

const compressionSnapshotSchema = z.strictObject({
	goal: z.string().trim().min(1),
	currentState: z.string().trim().min(1),
	importantDecisions: z.array(z.string().trim().min(1)),
	importantFacts: z.array(z.string().trim().min(1)),
	openTasks: z.array(z.string().trim().min(1)),
	openQuestions: z.array(z.string().trim().min(1)),
	toolUseAndEvidenceRefs: z.array(
		z.strictObject({
			kind: z.string().trim().min(1),
			label: z.string().trim().min(1),
			messageIds: z.array(z.string().trim().min(1)).optional(),
			detail: z.string().trim().min(1).optional(),
		}),
	),
	sourceCoverage: z.strictObject({
		messageIds: z.array(z.string().trim().min(1)).min(1),
		ranges: z
			.array(
				z.strictObject({
					startMessageId: z.string().trim().min(1),
					endMessageId: z.string().trim().min(1),
				}),
			)
			.optional(),
	}),
});

const SCHEMA_TEMPLATE_PLACEHOLDERS = new Set([
	"all covered source message ids",
	"every sourcemessages id",
	"id",
	"message-id",
	"message id",
	"source message id",
	"string",
	"tool|evidence|source",
]);

function normalizePlaceholderCandidate(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function isSchemaTemplatePlaceholder(value: string): boolean {
	return SCHEMA_TEMPLATE_PLACEHOLDERS.has(normalizePlaceholderCandidate(value));
}

function addPlaceholderIssue(
	ctx: z.RefinementCtx,
	path: (string | number)[],
	value: string,
) {
	ctx.addIssue({
		code: "custom",
		path,
		message: `Context compression snapshot contained schema placeholder value: ${value}.`,
	});
}

function checkPlaceholderString(
	ctx: z.RefinementCtx,
	path: (string | number)[],
	value: string,
) {
	if (isSchemaTemplatePlaceholder(value)) {
		addPlaceholderIssue(ctx, path, value);
	}
}

const semanticCompressionSnapshotSchema = compressionSnapshotSchema.superRefine(
	(snapshot, ctx) => {
		checkPlaceholderString(ctx, ["goal"], snapshot.goal);
		checkPlaceholderString(ctx, ["currentState"], snapshot.currentState);

		for (const [field, values] of [
			["importantDecisions", snapshot.importantDecisions],
			["importantFacts", snapshot.importantFacts],
			["openTasks", snapshot.openTasks],
			["openQuestions", snapshot.openQuestions],
		] as const) {
			values.forEach((value, index) => {
				checkPlaceholderString(ctx, [field, index], value);
			});
		}

		snapshot.toolUseAndEvidenceRefs.forEach((ref, index) => {
			checkPlaceholderString(
				ctx,
				["toolUseAndEvidenceRefs", index, "kind"],
				ref.kind,
			);
			checkPlaceholderString(
				ctx,
				["toolUseAndEvidenceRefs", index, "label"],
				ref.label,
			);
			if (ref.detail) {
				checkPlaceholderString(
					ctx,
					["toolUseAndEvidenceRefs", index, "detail"],
					ref.detail,
				);
			}
			ref.messageIds?.forEach((messageId, messageIdIndex) => {
				checkPlaceholderString(
					ctx,
					["toolUseAndEvidenceRefs", index, "messageIds", messageIdIndex],
					messageId,
				);
			});
		});

		snapshot.sourceCoverage.messageIds.forEach((messageId, index) => {
			checkPlaceholderString(
				ctx,
				["sourceCoverage", "messageIds", index],
				messageId,
			);
		});
		snapshot.sourceCoverage.ranges?.forEach((range, index) => {
			checkPlaceholderString(
				ctx,
				["sourceCoverage", "ranges", index, "startMessageId"],
				range.startMessageId,
			);
			checkPlaceholderString(
				ctx,
				["sourceCoverage", "ranges", index, "endMessageId"],
				range.endMessageId,
			);
		});
	},
);

const CONTEXT_COMPRESSION_CONTROL_MAX_TOKENS = 8192;
const CONTEXT_COMPRESSION_CONTROL_MAX_ATTEMPTS = 4;

const compressionSnapshotJsonSchema = {
	type: "object",
	additionalProperties: false,
	properties: {
		goal: { type: "string", minLength: 1 },
		currentState: { type: "string", minLength: 1 },
		importantDecisions: {
			type: "array",
			items: { type: "string", minLength: 1 },
		},
		importantFacts: {
			type: "array",
			items: { type: "string", minLength: 1 },
		},
		openTasks: {
			type: "array",
			items: { type: "string", minLength: 1 },
		},
		openQuestions: {
			type: "array",
			items: { type: "string", minLength: 1 },
		},
		toolUseAndEvidenceRefs: {
			type: "array",
			items: {
				type: "object",
				additionalProperties: false,
				properties: {
					kind: { type: "string", minLength: 1 },
					label: { type: "string", minLength: 1 },
					messageIds: {
						type: "array",
						items: { type: "string", minLength: 1 },
					},
					detail: { type: "string", minLength: 1 },
				},
				required: ["kind", "label"],
			},
		},
		sourceCoverage: {
			type: "object",
			additionalProperties: false,
			properties: {
				messageIds: {
					type: "array",
					items: { type: "string", minLength: 1 },
					minItems: 1,
				},
				ranges: {
					type: "array",
					items: {
						type: "object",
						additionalProperties: false,
						properties: {
							startMessageId: { type: "string", minLength: 1 },
							endMessageId: { type: "string", minLength: 1 },
						},
						required: ["startMessageId", "endMessageId"],
					},
				},
			},
			required: ["messageIds"],
		},
	},
	required: [
		"goal",
		"currentState",
		"importantDecisions",
		"importantFacts",
		"openTasks",
		"openQuestions",
		"toolUseAndEvidenceRefs",
		"sourceCoverage",
	],
} satisfies Record<string, unknown>;

export type ContextCompressionStructuredSnapshot = z.infer<
	typeof compressionSnapshotSchema
>;

export const CONTEXT_COMPRESSION_SYSTEM_APPENDIX = `Context compression task.
Return only valid JSON. Do not include markdown, prose, XML tags, or <thinking> blocks.
The JSON shape must be:
{
  "goal": "string",
  "currentState": "string",
  "importantDecisions": ["string"],
  "importantFacts": ["string"],
  "openTasks": ["string"],
  "openQuestions": ["string"],
  "toolUseAndEvidenceRefs": [{"kind":"tool|evidence|source","label":"string","messageIds":["message-id"],"detail":"string"}],
  "sourceCoverage": {"messageIds":["every sourceMessages id"],"ranges":[{"startMessageId":"id","endMessageId":"id"}]}
}
sourceCoverage.messageIds lists the id of every message in sourceMessages. The priorSnapshot's coverage is carried over by the app; do not repeat it.
Compress semantics, decisions, facts, open work, tool outputs, and useful evidence references. Preserve enough detail for future prompt assembly, but do not copy raw chat transcript.`;

function parseObjectJson(value: string): ContextCompressionSnapshotJson {
	try {
		const parsed = JSON.parse(value) as unknown;
		return parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as ContextCompressionSnapshotJson)
			: {};
	} catch {
		return {};
	}
}

function parseSourceRefsJson(value: string): ContextCompressionSourceRef[] {
	try {
		const parsed = JSON.parse(value) as unknown;
		return Array.isArray(parsed)
			? parsed.filter(
					(ref): ref is ContextCompressionSourceRef =>
						Boolean(ref) && typeof ref === "object" && !Array.isArray(ref),
				)
			: [];
	} catch {
		return [];
	}
}

function mapSnapshotRow(
	row: typeof contextCompressionSnapshots.$inferSelect,
): ContextCompressionSnapshot {
	return {
		id: row.id,
		conversationId: row.conversationId,
		userId: row.userId,
		trigger: row.trigger as ContextCompressionSnapshotTrigger,
		status: row.status as ContextCompressionSnapshotStatus,
		modelId: row.modelId,
		sourceStartMessageId: row.sourceStartMessageId,
		sourceEndMessageId: row.sourceEndMessageId,
		sourceStartMessageSequence: row.sourceStartMessageSequence,
		sourceEndMessageSequence: row.sourceEndMessageSequence,
		snapshot: parseObjectJson(row.snapshotJson),
		sourceCoverage: parseObjectJson(row.sourceCoverageJson),
		sourceRefs: parseSourceRefsJson(row.sourceRefsJson),
		estimatedTokens: row.estimatedTokens,
		sourceTokenEstimate: row.sourceTokenEstimate,
		failureReason: row.failureReason,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

export async function createContextCompressionSnapshot(
	input: CreateContextCompressionSnapshotInput,
	persist = true,
): Promise<ContextCompressionSnapshot> {
	const now = new Date();
	const values = {
		id: randomUUID(),
		conversationId: input.conversationId,
		userId: input.userId,
		trigger: input.trigger,
		status: input.status ?? "running",
		modelId: input.modelId,
		sourceStartMessageId: input.sourceStartMessageId,
		sourceEndMessageId: input.sourceEndMessageId,
		sourceStartMessageSequence: input.sourceStartMessageSequence,
		sourceEndMessageSequence: input.sourceEndMessageSequence,
		snapshotJson: JSON.stringify(input.snapshot ?? {}),
		sourceCoverageJson: JSON.stringify(input.sourceCoverage ?? {}),
		sourceRefsJson: JSON.stringify(input.sourceRefs ?? []),
		estimatedTokens: input.estimatedTokens ?? 0,
		sourceTokenEstimate: input.sourceTokenEstimate ?? 0,
		failureReason: input.failureReason ?? null,
		createdAt: now,
		updatedAt: now,
	};
	const row = persist
		? db.insert(contextCompressionSnapshots).values(values).returning().get()
		: values;

	return mapSnapshotRow(row);
}

export async function listContextCompressionSnapshots(
	conversationId: string,
): Promise<ContextCompressionSnapshot[]> {
	const rows = db
		.select()
		.from(contextCompressionSnapshots)
		.where(eq(contextCompressionSnapshots.conversationId, conversationId))
		.orderBy(asc(contextCompressionSnapshots.createdAt))
		.all();

	return rows.map(mapSnapshotRow);
}

export async function listValidContextCompressionSnapshots(
	conversationId: string,
): Promise<ContextCompressionSnapshot[]> {
	const rows = db
		.select()
		.from(contextCompressionSnapshots)
		.where(eq(contextCompressionSnapshots.conversationId, conversationId))
		.orderBy(asc(contextCompressionSnapshots.createdAt))
		.all();

	return rows
		.map(mapSnapshotRow)
		.filter((snapshot) => snapshot.status === "valid");
}

export async function getLatestValidContextCompressionSnapshot(input: {
	conversationId: string;
	userId: string;
}): Promise<ContextCompressionSnapshot | null> {
	const row = db
		.select()
		.from(contextCompressionSnapshots)
		.where(
			and(
				eq(contextCompressionSnapshots.conversationId, input.conversationId),
				eq(contextCompressionSnapshots.userId, input.userId),
				eq(contextCompressionSnapshots.status, "valid"),
			),
		)
		.orderBy(
			desc(contextCompressionSnapshots.updatedAt),
			desc(contextCompressionSnapshots.createdAt),
			desc(contextCompressionSnapshots.sourceEndMessageSequence),
		)
		.limit(1)
		.get();

	return row ? mapSnapshotRow(row) : null;
}

export async function listContextCompressionSourceMessages(
	conversationId: string,
): Promise<ContextCompressionSourceMessage[]> {
	return db
		.select({
			id: messages.id,
			role: messages.role,
			content: messages.content,
			thinking: messages.thinking,
			toolCalls: messages.toolCalls,
			messageSequence: messages.messageSequence,
		})
		.from(messages)
		.where(eq(messages.conversationId, conversationId))
		.orderBy(...messageOrderAsc())
		.all()
		.filter((message) => message.messageSequence != null)
		.map((message) => ({
			id: message.id,
			role: message.role,
			content: message.content,
			thinking: message.thinking,
			toolCalls: message.toolCalls,
			messageSequence: message.messageSequence ?? 0,
		}));
}

function readSnapshotString(
	value: ContextCompressionSnapshotJson,
	key: string,
): string | null {
	const field = value[key];
	return typeof field === "string" && field.trim() ? field.trim() : null;
}

function readSnapshotStringList(
	value: ContextCompressionSnapshotJson,
	key: string,
): string[] {
	const field = value[key];
	return Array.isArray(field)
		? field
				.filter(
					(item): item is string =>
						typeof item === "string" && item.trim().length > 0,
				)
				.map((item) => item.trim())
		: [];
}

function formatSnapshotList(label: string, values: string[]): string | null {
	if (values.length === 0) return null;
	return [`${label}:`, ...values.map((value) => `- ${value}`)].join("\n");
}

function formatSnapshotRefs(
	value: ContextCompressionSnapshotJson,
): string | null {
	const refs = value.toolUseAndEvidenceRefs;
	if (!Array.isArray(refs) || refs.length === 0) return null;

	const formatted = refs
		.map((ref) => {
			if (!ref || typeof ref !== "object" || Array.isArray(ref)) {
				return null;
			}
			const record = ref as Record<string, unknown>;
			const kind = typeof record.kind === "string" ? record.kind.trim() : "";
			const label = typeof record.label === "string" ? record.label.trim() : "";
			const detail =
				typeof record.detail === "string" ? record.detail.trim() : "";
			const main = [kind, label].filter(Boolean).join(": ");
			if (!main && !detail) return null;
			return detail ? `- ${main || "Reference"} - ${detail}` : `- ${main}`;
		})
		.filter((item): item is string => Boolean(item));

	return formatted.length > 0
		? ["Tool Use And Evidence References:", ...formatted].join("\n")
		: null;
}

export function formatContextCompressionSnapshotForPrompt(
	snapshot: ContextCompressionSnapshot,
	includeSourceDetails = true,
): string {
	const parts = [
		readSnapshotString(snapshot.snapshot, "goal")
			? `Goal: ${readSnapshotString(snapshot.snapshot, "goal")}`
			: null,
		readSnapshotString(snapshot.snapshot, "currentState")
			? `Current State: ${readSnapshotString(snapshot.snapshot, "currentState")}`
			: null,
		formatSnapshotList(
			"Important Decisions",
			readSnapshotStringList(snapshot.snapshot, "importantDecisions"),
		),
		formatSnapshotList(
			"Important Facts",
			readSnapshotStringList(snapshot.snapshot, "importantFacts"),
		),
		formatSnapshotList(
			"Open Tasks",
			readSnapshotStringList(snapshot.snapshot, "openTasks"),
		),
		formatSnapshotList(
			"Open Questions",
			readSnapshotStringList(snapshot.snapshot, "openQuestions"),
		),
		includeSourceDetails ? formatSnapshotRefs(snapshot.snapshot) : null,
		includeSourceDetails
			? [
					`Source Coverage: messages #${snapshot.sourceStartMessageSequence} through #${snapshot.sourceEndMessageSequence}`,
					`Snapshot Created: ${snapshot.createdAt.toISOString()}`,
				].join("\n")
			: null,
	].filter((part): part is string => Boolean(part?.trim()));

	if (parts.length > (includeSourceDetails ? 1 : 0)) {
		return parts.join("\n\n");
	}

	return [
		JSON.stringify(snapshot.snapshot, null, 2),
		`Source Coverage: messages #${snapshot.sourceStartMessageSequence} through #${snapshot.sourceEndMessageSequence}`,
	].join("\n\n");
}

export function serializeContextCompressionSnapshot(
	snapshot: ContextCompressionSnapshot,
): ContextCompressionMarker {
	const marker: ContextCompressionMarker = {
		id: snapshot.id,
		trigger: snapshot.trigger,
		status: snapshot.status,
		sourceEndMessageId: snapshot.sourceEndMessageId,
		createdAt: snapshot.createdAt.getTime(),
		updatedAt: snapshot.updatedAt.getTime(),
		estimatedTokens: snapshot.estimatedTokens,
		sourceTokenEstimate: snapshot.sourceTokenEstimate,
	};

	// Only `valid` snapshots carry a usable summary. The summary lives inside
	// the parsed `snapshot` field (validated by compressionSnapshotSchema),
	// NOT in the top-level sourceCoverage column. Expose a bounded excerpt +
	// authoritative count; the raw structured summary stays server-internal.
	if (snapshot.status === "valid") {
		const sourceMessageCount = countSnapshotSourceMessages(snapshot.snapshot);
		if (sourceMessageCount > 0) {
			marker.sourceMessageCount = sourceMessageCount;
		}
		const summaryExcerpt = buildSummaryExcerpt(snapshot.snapshot);
		if (summaryExcerpt) {
			marker.summaryExcerpt = summaryExcerpt;
		}
	}

	return marker;
}

/**
 * Reads the authoritative compacted-message count from the snapshot's
 * `sourceCoverage.messageIds` array. Returns 0 when absent/malformed.
 */
function countSnapshotSourceMessages(
	snapshot: ContextCompressionSnapshotJson,
): number {
	const sourceCoverage = snapshot.sourceCoverage;
	if (!sourceCoverage || typeof sourceCoverage !== "object") return 0;
	const messageIds = (sourceCoverage as Record<string, unknown>).messageIds;
	if (!Array.isArray(messageIds)) return 0;
	return messageIds.filter((id): id is string => typeof id === "string").length;
}

/**
 * Builds a short, human-readable excerpt from the snapshot's `goal` +
 * `currentState`, optionally prefixed/extended with the first important fact.
 * Capped at SUMMARY_EXCERPT_MAX_CHARS so it can't bloat the conversation-detail
 * payload. Returns null when there is nothing meaningful to show.
 */
const SUMMARY_EXCERPT_MAX_CHARS = 400;

function buildSummaryExcerpt(
	snapshot: ContextCompressionSnapshotJson,
): string | null {
	const parts: string[] = [];
	const goal = readSnapshotString(snapshot, "goal");
	if (goal) parts.push(goal);
	const currentState = readSnapshotString(snapshot, "currentState");
	if (currentState) parts.push(currentState);
	const importantFacts = readSnapshotStringList(snapshot, "importantFacts");
	if (importantFacts.length > 0) parts.push(importantFacts[0]);

	const excerpt = parts.join(" ").replace(/\s+/g, " ").trim();
	if (!excerpt) return null;
	if (excerpt.length <= SUMMARY_EXCERPT_MAX_CHARS) return excerpt;
	return `${excerpt.slice(0, SUMMARY_EXCERPT_MAX_CHARS - 1).trimEnd()}…`;
}

export async function updateContextCompressionSnapshotStatus(
	input: UpdateContextCompressionSnapshotStatusInput,
): Promise<ContextCompressionSnapshot | null> {
	const values: Partial<typeof contextCompressionSnapshots.$inferInsert> = {
		status: input.status,
		updatedAt: new Date(),
	};

	if (input.snapshot !== undefined) {
		values.snapshotJson = JSON.stringify(input.snapshot);
	}
	if (input.sourceCoverage !== undefined) {
		values.sourceCoverageJson = JSON.stringify(input.sourceCoverage);
	}
	if (input.sourceRefs !== undefined) {
		values.sourceRefsJson = JSON.stringify(input.sourceRefs);
	}
	if (input.estimatedTokens !== undefined) {
		values.estimatedTokens = input.estimatedTokens;
	}
	if (input.sourceTokenEstimate !== undefined) {
		values.sourceTokenEstimate = input.sourceTokenEstimate;
	}
	if (input.failureReason !== undefined || input.status !== "failed") {
		values.failureReason = input.failureReason ?? null;
	}

	const row = db
		.update(contextCompressionSnapshots)
		.set(values)
		.where(eq(contextCompressionSnapshots.id, input.id))
		.returning()
		.get();

	return row ? mapSnapshotRow(row) : null;
}

function requireSourceMessages(
	messages: ContextCompressionSourceMessage[],
): [ContextCompressionSourceMessage, ...ContextCompressionSourceMessage[]] {
	if (messages.length === 0) {
		throw new Error("Cannot run context compression without source messages.");
	}

	return messages as [
		ContextCompressionSourceMessage,
		...ContextCompressionSourceMessage[],
	];
}

function defaultSourceRanges(
	messages: [
		ContextCompressionSourceMessage,
		...ContextCompressionSourceMessage[],
	],
	priorSnapshot?: ContextCompressionSnapshot | null,
): ContextCompressionSourceRange[] {
	const first = messages[0];
	const last = messages[messages.length - 1];
	return [
		{
			startMessageId: priorSnapshot?.sourceStartMessageId ?? first.id,
			endMessageId: last.id,
			startMessageSequence:
				priorSnapshot?.sourceStartMessageSequence ?? first.messageSequence,
			endMessageSequence: last.messageSequence,
		},
	];
}

function sourceTextEstimate(params: {
	messages: ContextCompressionSourceMessage[];
	priorSnapshot?: ContextCompressionSnapshot | null;
}): number {
	const priorSnapshotText = params.priorSnapshot
		? formatContextCompressionSnapshotForPrompt(params.priorSnapshot)
		: "";
	const sourceText = params.messages
		.map(
			(message) =>
				`${message.role} ${message.id} #${message.messageSequence}\n${message.content}`,
		)
		.join("\n\n");
	return estimateTokenCount(
		[priorSnapshotText, sourceText].filter(Boolean).join("\n\n"),
	);
}

function snapshotCoverageMessageIds(
	snapshot: ContextCompressionSnapshot | null | undefined,
): string[] {
	const messageIds = snapshot?.sourceCoverage.messageIds;
	return Array.isArray(messageIds)
		? messageIds.filter(
				(id): id is string => typeof id === "string" && id.trim().length > 0,
			)
		: [];
}

function requiredCoverageMessageIds(params: {
	sourceMessages: ContextCompressionSourceMessage[];
	priorSnapshot?: ContextCompressionSnapshot | null;
}): string[] {
	return Array.from(
		new Set([
			...snapshotCoverageMessageIds(params.priorSnapshot),
			...params.sourceMessages.map((message) => message.id),
		]),
	);
}

function stripReasoningEnvelope(output: string): string {
	let remaining = output.trim();
	let changed = true;
	while (changed) {
		changed = false;
		remaining = remaining
			.replace(/^\s*<thinking>[\s\S]*?<\/thinking>\s*/i, () => {
				changed = true;
				return "";
			})
			.replace(/\s*<thinking>[\s\S]*?<\/thinking>\s*$/i, () => {
				changed = true;
				return "";
			})
			.trim();
	}
	return remaining;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function trimmedString(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0
		? value.trim()
		: null;
}

function firstTrimmedString(
	value: Record<string, unknown>,
	keys: string[],
): string | null {
	for (const key of keys) {
		const field = trimmedString(value[key]);
		if (field) return field;
	}
	return null;
}

function firstStringList(
	value: Record<string, unknown>,
	keys: string[],
): string[] {
	for (const key of keys) {
		const field = value[key];
		if (Array.isArray(field)) {
			return field
				.map((item) => trimmedString(item))
				.filter((item): item is string => Boolean(item));
		}
	}
	return [];
}

function firstRecordArray(
	value: Record<string, unknown>,
	keys: string[],
): Record<string, unknown>[] {
	for (const key of keys) {
		const field = value[key];
		if (Array.isArray(field)) {
			return field.filter(isRecord);
		}
	}
	return [];
}

function normalizeEvidenceMessageIds(value: unknown): string[] {
	return Array.isArray(value)
		? value
				.map((item) => trimmedString(item))
				.filter((item): item is string => Boolean(item))
		: [];
}

function normalizeCompressionEvidenceRefs(
	value: Record<string, unknown>,
): ContextCompressionStructuredSnapshot["toolUseAndEvidenceRefs"] {
	return firstRecordArray(value, [
		"toolUseAndEvidenceRefs",
		"evidenceRefs",
		"sourceRefs",
		"references",
	])
		.map((ref) => {
			const detail = firstTrimmedString(ref, [
				"detail",
				"description",
				"summary",
			]);
			const messageIds = normalizeEvidenceMessageIds(
				ref.messageIds ?? ref.messages,
			);
			const label =
				firstTrimmedString(ref, ["label", "title", "name"]) ??
				detail ??
				(messageIds.length > 0
					? `Referenced messages: ${messageIds.join(", ")}`
					: null);
			const kind =
				firstTrimmedString(ref, ["kind", "type"]) ??
				(messageIds.length > 0 ? "source" : "evidence");

			if (!label) return null;

			return {
				kind,
				label,
				...(messageIds.length > 0 ? { messageIds } : {}),
				...(detail ? { detail } : {}),
			};
		})
		.filter(
			(
				ref,
			): ref is ContextCompressionStructuredSnapshot["toolUseAndEvidenceRefs"][number] =>
				Boolean(ref),
		);
}

function normalizeSourceCoverage(params: {
	parsed: ContextCompressionSnapshotJson;
	requiredMessageIds: string[];
	sourceRanges: ContextCompressionSourceRange[];
}): ContextCompressionStructuredSnapshot["sourceCoverage"] {
	const parsedCoverage = params.parsed.sourceCoverage;
	if (isRecord(parsedCoverage)) {
		const messageIds = normalizeEvidenceMessageIds(parsedCoverage.messageIds);
		const ranges = firstRecordArray(parsedCoverage, ["ranges"])
			.map((range) => ({
				startMessageId: trimmedString(range.startMessageId) ?? "",
				endMessageId: trimmedString(range.endMessageId) ?? "",
			}))
			.filter((range) => range.startMessageId && range.endMessageId);

		return {
			messageIds,
			...(ranges.length > 0 ? { ranges } : {}),
		};
	}

	const ranges = params.sourceRanges
		.map((range) => ({
			startMessageId: range.startMessageId,
			endMessageId: range.endMessageId,
		}))
		.filter((range) => range.startMessageId && range.endMessageId);

	return {
		messageIds: params.requiredMessageIds,
		...(ranges.length > 0 ? { ranges } : {}),
	};
}

function normalizeCompressionSnapshotInput(params: {
	parsed: ContextCompressionSnapshotJson;
	requiredMessageIds: string[];
	sourceRanges: ContextCompressionSourceRange[];
}): ContextCompressionSnapshotJson {
	const importantDecisions = firstStringList(params.parsed, [
		"importantDecisions",
		"decisions",
	]);
	const importantFacts = firstStringList(params.parsed, [
		"importantFacts",
		"facts",
	]);
	const openTasks = firstStringList(params.parsed, [
		"openTasks",
		"tasks",
		"nextSteps",
	]);
	const openQuestions = firstStringList(params.parsed, [
		"openQuestions",
		"questions",
	]);
	const explicitGoal = firstTrimmedString(params.parsed, [
		"goal",
		"currentGoal",
		"current_goal",
		"objective",
	]);
	const explicitCurrentState = firstTrimmedString(params.parsed, [
		"currentState",
		"current_state",
		"state",
		"summary",
		"currentSummary",
	]);
	const fallbackGoal =
		"Preserve the covered conversation segment for future turns.";
	const fallbackCurrentState =
		"The covered source messages remain represented by source coverage because the model did not provide a semantic summary.";

	return {
		goal:
			explicitGoal ??
			importantDecisions[0] ??
			openTasks[0] ??
			explicitCurrentState ??
			importantFacts[0] ??
			fallbackGoal,
		currentState:
			explicitCurrentState ??
			importantFacts[0] ??
			explicitGoal ??
			importantDecisions[0] ??
			openTasks[0] ??
			fallbackCurrentState,
		importantDecisions,
		importantFacts,
		openTasks,
		openQuestions,
		toolUseAndEvidenceRefs: normalizeCompressionEvidenceRefs(params.parsed),
		sourceCoverage: normalizeSourceCoverage({
			parsed: params.parsed,
			requiredMessageIds: params.requiredMessageIds,
			sourceRanges: params.sourceRanges,
		}),
	};
}

function buildCompressionPrompt(params: {
	input: RunContextCompressionInput;
	sourceRanges: ContextCompressionSourceRange[];
	repairReason?: string;
}): string {
	const payload = {
		task: "context_compression",
		trigger: params.input.trigger,
		conversationId: params.input.conversationId,
		budget: {
			sourceTokenEstimate: params.input.sourceTokenEstimate,
			targetTokenEstimate: params.input.targetTokenEstimate,
			maxModelContext: params.input.budget?.maxModelContext,
			targetConstructedContext: params.input.budget?.targetConstructedContext,
		},
		sourceRanges: params.sourceRanges,
		priorSnapshot: params.input.priorSnapshot
			? {
					sourceStartMessageId: params.input.priorSnapshot.sourceStartMessageId,
					sourceEndMessageId: params.input.priorSnapshot.sourceEndMessageId,
					sourceStartMessageSequence:
						params.input.priorSnapshot.sourceStartMessageSequence,
					sourceEndMessageSequence:
						params.input.priorSnapshot.sourceEndMessageSequence,
					snapshot: params.input.priorSnapshot.snapshot,
					formatted: formatContextCompressionSnapshotForPrompt(
						params.input.priorSnapshot,
					),
				}
			: null,
		sourceMessages: params.input.sourceMessages.map((message) => ({
			id: message.id,
			sequence: message.messageSequence,
			role: message.role,
			content: message.content,
			// Tool-call digests, not the stored thinking timeline: the
			// reasoning never leaves the message, and a long conversation's
			// compression prompt is not multiplied by its reasoning mass.
			toolCalls: storedToolCallDigests(message.toolCalls),
		})),
	};

	const repair = params.repairReason
		? `\n\nPrevious output was rejected: ${params.repairReason}\nReturn repaired JSON only and ensure every source message id is covered.`
		: "";

	return `Compress this conversation source into the required context compression JSON shape.${repair}\n\n${JSON.stringify(payload)}`;
}

// `requiredMessageIds` are this pass's source messages, which the model must
// list as covered. `allowedMessageIds` adds what the prior snapshot already
// covers: the model may name those (ranges start at the prior snapshot's
// first message) but need not echo them — the app carries that coverage
// over itself, so the model's output does not grow with the conversation.
function validateCompressionSnapshot(
	output: string,
	requiredMessageIds: string[],
	allowedMessageIds: string[],
	sourceRanges: ContextCompressionSourceRange[],
):
	| { ok: true; snapshot: ContextCompressionStructuredSnapshot }
	| { ok: false; reason: string } {
	const visibleOutput = stripReasoningEnvelope(output);
	const parsed = parseModelJsonObject(visibleOutput || output);
	if (!parsed) {
		return { ok: false, reason: "Model output was not a JSON object." };
	}

	if (/<\/?thinking\b/i.test(JSON.stringify(parsed))) {
		return {
			ok: false,
			reason: "Snapshot contained leftover <thinking> tags.",
		};
	}

	const normalized = normalizeCompressionSnapshotInput({
		parsed,
		requiredMessageIds,
		sourceRanges,
	});
	const result = semanticCompressionSnapshotSchema.safeParse(normalized);
	if (!result.success) {
		return {
			ok: false,
			reason: `Model output did not match the context compression schema: ${result.error.issues[0]?.message ?? "unknown validation error"}.`,
		};
	}

	const serialized = JSON.stringify(result.data);
	if (/<\/?thinking\b/i.test(serialized)) {
		return {
			ok: false,
			reason: "Snapshot contained leftover <thinking> tags.",
		};
	}

	const expectedMessageIds = new Set(allowedMessageIds);
	const unexpectedMessageIds = result.data.sourceCoverage.messageIds.filter(
		(id) => !expectedMessageIds.has(id),
	);
	if (unexpectedMessageIds.length > 0) {
		return {
			ok: false,
			reason: `Snapshot source coverage included unknown message ids: ${unexpectedMessageIds.join(", ")}.`,
		};
	}

	const unexpectedRangeMessageIds = result.data.sourceCoverage.ranges
		?.flatMap((range) => [range.startMessageId, range.endMessageId])
		.filter((id) => !expectedMessageIds.has(id));
	if (unexpectedRangeMessageIds?.length) {
		return {
			ok: false,
			reason: `Snapshot source coverage included unknown range message ids: ${unexpectedRangeMessageIds.join(", ")}.`,
		};
	}

	const coveredMessageIds = new Set(result.data.sourceCoverage.messageIds);
	const missingMessageIds = requiredMessageIds.filter(
		(id) => !coveredMessageIds.has(id),
	);
	if (missingMessageIds.length > 0) {
		return {
			ok: false,
			reason: `Snapshot source coverage missed message ids: ${missingMessageIds.join(", ")}.`,
		};
	}

	const summaryText = [
		result.data.goal,
		result.data.currentState,
		...result.data.importantDecisions,
		...result.data.importantFacts,
		...result.data.openTasks,
		...result.data.openQuestions,
		...result.data.toolUseAndEvidenceRefs.map((ref) => ref.label),
	].join(" ");
	if (summaryText.trim().length < 40) {
		return { ok: false, reason: "Snapshot summary was too empty." };
	}

	return { ok: true, snapshot: result.data };
}

function buildSourceRefs(params: {
	sourceRanges: ContextCompressionSourceRange[];
	snapshot: ContextCompressionStructuredSnapshot;
}): ContextCompressionSourceRef[] {
	return [
		...params.sourceRanges.map((range) => ({
			kind: "message_range",
			...range,
		})),
		...params.snapshot.toolUseAndEvidenceRefs.map((ref) => ({
			...ref,
			kind: "tool_or_evidence_ref",
		})),
	];
}

// The reason is stored, logged and repeated to the model, so it never holds the
// error's own text: a provider's message can quote the conversation it was sent.
function compressionFailureReason(error: unknown): string {
	return `Context compression model call failed: ${errorLabelForLog(error)}`;
}

export async function runContextCompression(
	input: RunContextCompressionInput,
): Promise<ContextCompressionSnapshot> {
	const sourceMessages = requireSourceMessages(input.sourceMessages);
	const firstMessage = sourceMessages[0];
	const lastMessage = sourceMessages[sourceMessages.length - 1];
	const sourceRanges = input.sourceRanges?.length
		? input.sourceRanges
		: defaultSourceRanges(sourceMessages, input.priorSnapshot);
	const coveredMessageIds = requiredCoverageMessageIds({
		sourceMessages,
		priorSnapshot: input.priorSnapshot,
	});
	const firstCoveredMessageId =
		input.priorSnapshot?.sourceStartMessageId ?? firstMessage.id;
	const firstCoveredMessageSequence =
		input.priorSnapshot?.sourceStartMessageSequence ??
		firstMessage.messageSequence;
	const running = await createContextCompressionSnapshot(
		{
			conversationId: input.conversationId,
			userId: input.userId,
			trigger: input.trigger,
			modelId: input.selectedModelId,
			sourceStartMessageId: firstCoveredMessageId,
			sourceEndMessageId: lastMessage.id,
			sourceStartMessageSequence: firstCoveredMessageSequence,
			sourceEndMessageSequence: lastMessage.messageSequence,
			sourceCoverage: {
				messageIds: coveredMessageIds,
				ranges: sourceRanges,
			},
			sourceRefs: sourceRanges.map((range) => ({
				kind: "message_range",
				...range,
			})),
			sourceTokenEstimate:
				input.sourceTokenEstimate ??
				sourceTextEstimate({
					messages: sourceMessages,
					priorSnapshot: input.priorSnapshot,
				}),
		},
		input.persist,
	);

	const updateStatus = (update: UpdateContextCompressionSnapshotStatusInput) =>
		input.persist === false
			? {
					...running,
					...update,
					updatedAt: new Date(),
				}
			: updateContextCompressionSnapshotStatus(update);

	let rejectionReason: string | null = null;
	for (
		let attempt = 0;
		attempt < CONTEXT_COMPRESSION_CONTROL_MAX_ATTEMPTS;
		attempt += 1
	) {
		let response: Awaited<ReturnType<ContextCompressionControlSender>>;
		try {
			response = await input.controlMessageSender(
				buildCompressionPrompt({
					input,
					sourceRanges,
					repairReason:
						attempt > 0 ? (rejectionReason ?? undefined) : undefined,
				}),
				input.selectedModelId,
				{
					systemPrompt: CONTEXT_COMPRESSION_SYSTEM_APPENDIX,
					localOnly: "summary-fallback",
					thinkingMode: "on",
					maxTokens: CONTEXT_COMPRESSION_CONTROL_MAX_TOKENS,
					jsonSchema: {
						name: "context_compression_snapshot",
						strict: true,
						schema: compressionSnapshotJsonSchema,
					},
					allowReasoningFallback: true,
				},
			);
		} catch (error) {
			rejectionReason = compressionFailureReason(error);
			continue;
		}

		const validation = validateCompressionSnapshot(
			response.text,
			sourceMessages.map((message) => message.id),
			coveredMessageIds,
			sourceRanges,
		);
		if (!validation.ok) {
			rejectionReason = validation.reason;
			continue;
		}
		const snapshot: ContextCompressionStructuredSnapshot = {
			...validation.snapshot,
			sourceCoverage: {
				...validation.snapshot.sourceCoverage,
				messageIds: coveredMessageIds,
			},
		};

		const updated = await updateStatus({
			id: running.id,
			status: "valid",
			snapshot,
			sourceCoverage: snapshot.sourceCoverage,
			sourceRefs: buildSourceRefs({
				sourceRanges,
				snapshot,
			}),
			estimatedTokens: estimateTokenCount(JSON.stringify(snapshot)),
			sourceTokenEstimate:
				input.sourceTokenEstimate ??
				sourceTextEstimate({
					messages: sourceMessages,
					priorSnapshot: input.priorSnapshot,
				}),
			failureReason: null,
		});
		if (updated) return updated;
		throw new Error("Context compression snapshot disappeared before update.");
	}

	const failed = await updateStatus({
		id: running.id,
		status: "failed",
		failureReason:
			rejectionReason ??
			"Model output did not pass context compression validation.",
	});
	if (failed) return failed;
	throw new Error(
		"Context compression snapshot disappeared before failure update.",
	);
}

// Relocated out of the former src/lib/types.ts god-module
// (architecture-deepening T1); these types carry no behavior change, only
// a new home next to the context-compression service that owns them.

export type ContextCompressionTrigger = "manual" | "automatic";
export type ContextCompressionStatus = "running" | "valid" | "failed";

export interface ContextCompressionMarker {
	id: string;
	trigger: ContextCompressionTrigger;
	status: ContextCompressionStatus;
	sourceEndMessageId: string;
	createdAt: number;
	updatedAt: number;
	estimatedTokens?: number;
	sourceTokenEstimate?: number;
	/**
	 * Bounded human-readable excerpt of the compaction summary (goal +
	 * currentState, optionally an important fact). Present only when the
	 * snapshot is `valid` and has summary fields. Capped (~400 chars).
	 */
	summaryExcerpt?: string;
	/**
	 * Authoritative count of compacted source messages, derived from
	 * `snapshot.sourceCoverage.messageIds.length`. Present only when the
	 * snapshot is `valid`.
	 */
	sourceMessageCount?: number;
}
