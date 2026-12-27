// Native conversation history for the chat model.
//
// Prior turns used to be flattened into one "Session Context" text block
// inside the current user message (`USER: … / ASSISTANT: …`). That hid the
// model's own earlier answers and tool use behind prose, put meta text in the
// user turn, and re-rendered the whole history every turn so the token prefix
// never matched between turns (no prefix-cache reuse).
//
// This module rebuilds the history as real `ModelMessage`s from the stored
// rows: user text, assistant text plus its tool calls, and the tool results
// as compact digests. Emitting stored rows verbatim (oldest → newest, never
// re-rendered) keeps `system + turn1 … turnN` byte-identical between
// consecutive turns, which is what makes the prefix cache hit.

import type { ModelMessage } from "ai";
import type {
	ThinkingSegment,
	ToolCallEntry,
} from "$lib/server/services/messages-types";
import type { UserPicturesMetadata } from "$lib/shared/artifacts/image-body";
import { askCallPausedTheReply, parseAskQuestions } from "$lib/shared/ask-user";
import { isFileProductionToolName } from "$lib/utils/tool-calls";

export type HistoryMessage = {
	id?: string;
	role: "user" | "assistant";
	content: string;
	// An attached file by name; a picture also carries the short description
	// kept from the turn that sent its pixels (vision/AGENTS.md), once there is
	// one. Pixels never ride the history.
	attachments?: Array<{ name: string; description?: string }>;
	// The pictures a user message carried beside its uploads (card pictures, the
	// open picture, marks): ids and names, said as short lines, never pixels.
	pictures?: UserPicturesMetadata;
	thinkingSegments?: ThinkingSegment[];
	// Rendered provenance prefix (fork copies), already computed by the caller.
	contentPrefix?: string;
};

export type HistoryTurn = { messages: HistoryMessage[] };

export type HistoryToolMessagesMode = "native" | "flatten";

export type HistoryToolDigest = {
	ok: boolean;
	summary: string;
	detail?: string;
	sources?: Array<{ title: string; url?: string }>;
};

export type BuildHistoryResult = {
	messages: ModelMessage[];
	includedTurnCount: number;
	omittedTurnCount: number;
	estimatedTokens: number;
};

const MAX_DIGEST_SOURCES = 6;
const MAX_FLATTENED_TOOL_LINE_CHARS = 400;

type ToolCallSegment = Extract<ThinkingSegment, { type: "tool_call" }>;

function toolCallSegments(message: HistoryMessage): ToolCallSegment[] {
	return (message.thinkingSegments ?? []).filter(
		(segment): segment is ToolCallSegment => segment.type === "tool_call",
	);
}

// Stored `callId` when present, else a deterministic id scoped to the
// message and the index within its tool_call subsequence, so the tool-call
// part and its tool-result part always pair up on replay.
export function historyToolCallId(
	message: HistoryMessage,
	segment: ToolCallSegment,
	index: number,
): string {
	if (segment.callId?.trim()) return segment.callId.trim();
	return `hist_${message.id ?? "msg"}_${index}`;
}

// A stored digest may have been generated directly from a raw local read.
// Preserve only status and counts with known units, never arbitrary provider text.
export function connectorStatus(digest: HistoryToolDigest): HistoryToolDigest {
	const { ok, summary } = digest;

	const count =
		/^Found [0-9]{1,9} (?:events?|mails?|messages?|files?|folders?|photos?|contacts?|rides?|bikes?|results?)\.$/.test(
			summary,
		);
	return {
		ok,
		summary: ok ? (count ? summary : "Completed.") : "The tool call failed.",
	};
}

export function buildHistoryToolDigest(
	segment: Pick<
		ToolCallEntry,
		"status" | "outputSummary" | "candidates" | "resultDigest" | "metadata"
	>,
): HistoryToolDigest {
	if (segment.metadata?.rawLocalOnly === true) {
		return connectorStatus({
			ok: segment.status === "done",
			summary: segment.outputSummary ?? "",
		});
	}
	if (segment.status !== "done") {
		return {
			ok: false,
			// A row the person's Stop closed carries no summary of its own: the
			// call was interrupted, it did not fail.
			summary:
				segment.status === "failed" &&
				(segment.outputSummary?.trim() ||
					segment.metadata?.reasonCode !== "stopped")
					? segment.outputSummary?.trim() || "The tool call failed."
					: "The tool call was interrupted before it completed.",
		};
	}
	// Source cards can contain the original private titles and URLs.
	const protectedSources =
		segment.metadata?.localDistilled === true ||
		segment.metadata?.reasonCode === "details_withheld";
	const sources = (protectedSources ? [] : (segment.candidates ?? []))
		.slice(0, MAX_DIGEST_SOURCES)
		.map((candidate) => ({
			title: candidate.title,
			...(candidate.url ? { url: candidate.url } : {}),
		}))
		.filter((source) => source.title?.trim());
	const detail = segment.resultDigest?.trim();
	return {
		ok: true,
		summary: segment.outputSummary?.trim() || "Completed.",
		...(detail ? { detail } : {}),
		...(sources.length > 0 ? { sources } : {}),
	};
}

/**
 * Whether a value has the shape of a `HistoryToolDigest`: `ok` and `summary`, and
 * `detail` and `sources` only when they are of the right kind. The one test of it
 * (a stored capture is read with it, and so is a continuation's tool result), so
 * it lives beside the type and the builder. Keys it does not know are not looked at.
 */
export function isHistoryToolDigest(
	value: unknown,
): value is HistoryToolDigest {
	const isRecord = (v: unknown): v is Record<string, unknown> =>
		typeof v === "object" && v !== null && !Array.isArray(v);
	if (!isRecord(value)) return false;
	if (typeof value.ok !== "boolean" || typeof value.summary !== "string") {
		return false;
	}
	if (value.detail !== undefined && typeof value.detail !== "string") {
		return false;
	}
	return (
		value.sources === undefined ||
		(Array.isArray(value.sources) &&
			value.sources.every(
				(source) =>
					isRecord(source) &&
					typeof source.title === "string" &&
					(source.url === undefined || typeof source.url === "string"),
			))
	);
}

/**
 * Telemetry-only keys of a recorded `produce_file` input.
 *
 * `sanitizeProduceFileInput` already replaces the document JSON, the program
 * source and the inline text with a SHAPE — a content hash, a key count, a
 * length — so nothing here is user content. But a hash and a byte count are
 * also nothing the model can use a turn later, and the history pays for them
 * on every turn the call stays in the window. What it needs is the title, the
 * output types and the source mode; the filenames and the verdict come with
 * the digest below.
 *
 * `content`/`markdown`/`text` are the same thing on the REFUSAL path, where
 * `sanitizeUnsafeProduceFileInput` replaces the model's own prose with a hash
 * and a length. Replaying `content: {contentHash, contentLength}` taught the
 * model a shape the tool rejects — the schema declares a string — which is the
 * defect `sourceMode` had.
 */
const TELEMETRY_ONLY_FILE_PRODUCTION_INPUT_KEYS = [
	"documentSource",
	"program",
	"inlineText",
	"idempotencyKey",
	"content",
	"markdown",
	"text",
];

function historyToolCallInput(
	segment: ToolCallSegment,
): Record<string, unknown> {
	const input = segment.input ?? {};
	if (!isFileProductionToolName(segment.name)) return input;
	return Object.fromEntries(
		Object.entries(input).filter(
			([key]) => !TELEMETRY_ONLY_FILE_PRODUCTION_INPUT_KEYS.includes(key),
		),
	);
}

export type StoredToolCallDigest = {
	name: string;
	input: Record<string, unknown>;
	result: HistoryToolDigest;
};

// A stored assistant message's `toolCalls` column holds its whole thinking
// timeline: reasoning text, status rows and tool calls with raw candidates
// and map payloads. Consumers that summarize stored rows (context
// compression) get what the chat model itself sees of those calls on later
// turns: name, input and the compact result digest — never the reasoning.
export function storedToolCallDigests(
	toolCalls: unknown,
): StoredToolCallDigest[] | null {
	let segments: unknown = toolCalls;
	if (typeof toolCalls === "string") {
		try {
			segments = JSON.parse(toolCalls);
		} catch {
			return null;
		}
	}
	if (!Array.isArray(segments)) return null;
	const digests = segments
		.filter(
			(segment): segment is ToolCallSegment =>
				typeof segment === "object" &&
				segment !== null &&
				!Array.isArray(segment) &&
				(segment as { type?: unknown }).type === "tool_call" &&
				typeof (segment as { name?: unknown }).name === "string",
		)
		.map((segment) => ({
			name: segment.name,
			input: historyToolCallInput(segment),
			result: buildHistoryToolDigest(segment),
		}));
	return digests.length > 0 ? digests : null;
}

// A picture with a description reads `[image: kitchen.jpg: A small white
// kitchen with a window.]`; every other file, and a picture still without one
// (not described yet, or the describing failed), reads `[attachment: name]`.
function attachmentLine(
	attachment: NonNullable<HistoryMessage["attachments"]>[number],
): string | null {
	const name = attachment.name?.trim();
	if (!name) return null;
	const description = attachment.description?.trim();
	return description
		? `[image: ${name}: ${description}]`
		: `[attachment: ${name}]`;
}

function historyName(name: string): string {
	return name.replace(/[\p{Cc}\s]+/gu, " ").trim() || "picture";
}

// The pictures beside the uploads: `[picture: Cosy living room]` for one
// attached from a card, `[open picture: Cosy living room]` for the one open in
// the panel and `[marks: A, B on Cosy living room]` for the letters marked.
function pictureLines(pictures: UserPicturesMetadata | undefined): string[] {
	if (!pictures) return [];
	const nameOf = (imageFileId: string) => {
		const found =
			pictures.refs.find((ref) => ref.imageFileId === imageFileId) ??
			(pictures.open?.imageFileId === imageFileId ? pictures.open : null);
		return found ? historyName(found.name) : "a picture";
	};
	return [
		...pictures.refs.map((ref) =>
			ref.open
				? `[open picture: ${historyName(ref.name)}]`
				: `[picture: ${historyName(ref.name)}]`,
		),
		...(pictures.open
			? [`[open picture: ${historyName(pictures.open.name)}]`]
			: []),
		...(pictures.marks
			? [
					`[marks: ${pictures.marks.letters.join(", ")} on ${pictures.marks.imageFileId ? nameOf(pictures.marks.imageFileId) : "an uploaded photo"}]`,
				]
			: []),
	];
}

function userText(message: HistoryMessage): string {
	const attachmentLines = (message.attachments ?? [])
		.map(attachmentLine)
		.filter((line): line is string => line !== null);
	return [
		message.contentPrefix?.trim(),
		message.content.trim(),
		...attachmentLines,
		...pictureLines(message.pictures),
	]
		.filter((part): part is string => Boolean(part))
		.join("\n");
}

// What flatten mode says of a tool call and its result: `[used research_web:
// Found 2 sources.]`, cut to one line. A stored call says it from its digest
// (below) and the continuation of a reply that asked from the result the model
// was handed (`ask-capture.ts`'s renderAskContinuationAsText), in the same words.
export function flattenedToolLine(
	name: string,
	digest: HistoryToolDigest,
): string {
	const detail = digest.detail ? ` ${digest.detail}` : "";
	return `[used ${name}: ${digest.summary}${detail}]`.slice(
		0,
		MAX_FLATTENED_TOOL_LINE_CHARS,
	);
}

function flattenToolLine(segment: ToolCallSegment): string {
	return flattenedToolLine(segment.name, buildHistoryToolDigest(segment));
}

// A call with the id its tool-call part and its tool-result part share.
type HistoryCall = { segment: ToolCallSegment; id: string };

function historyCalls(
	message: HistoryMessage,
	calls: ToolCallSegment[],
): HistoryCall[] {
	return calls.map((segment, index) => ({
		segment,
		id: historyToolCallId(message, segment, index),
	}));
}

function toolCallPart({ segment, id }: HistoryCall) {
	return {
		type: "tool-call" as const,
		toolCallId: id,
		toolName: segment.name,
		input: historyToolCallInput(segment),
	};
}

function toolResultPart({ segment, id }: HistoryCall) {
	return {
		type: "tool-result" as const,
		toolCallId: id,
		toolName: segment.name,
		output: {
			type: "json" as const,
			value: buildHistoryToolDigest(segment),
		},
	};
}

// What flatten mode says of an ask: the questions, and the answer as the call's
// result reads it (the picks, the person's words, or why nothing was answered).
// The scaffold is ASCII English (ruling 79); the questions and the answer's
// summary hold the model's labels and the person's own words, data in whatever
// language they were written. Shared with the continuation of a reply that asked
// (see flattenedToolLine).
export function flattenedAskLines(
	input: Record<string, unknown> | undefined,
	answer: string,
): string[] {
	const questions = parseAskQuestions(input?.questions);
	const asked = questions
		? `[asked the user: ${questions.map(({ question }) => question).join(" / ")}]`
		: "[asked the user]";
	return [asked, `[the user's answer: ${answer}]`].map((line) =>
		line.slice(0, MAX_FLATTENED_TOOL_LINE_CHARS),
	);
}

function askedLines(segment: ToolCallSegment): string[] {
	return flattenedAskLines(
		segment.input,
		buildHistoryToolDigest(segment).summary,
	);
}

// A reply that paused to ask the person (a call `askCallPausedTheReply` says
// so). Its other calls come first with their results, as they do for any reply:
// a card the tool refused, or an ask that never finished, asked nobody and is one
// of them. Its words were said before the question, so they go with the ask call
// and not after its result (an ordinary reply's words follow its results because
// they were written after them); the answer is the ask call's result. The
// segment that carries on from the answer is another assistant row of the same
// turn and renders as any reply.
function renderAskedMessage(
	message: HistoryMessage,
	text: string,
	calls: ToolCallSegment[],
	mode: HistoryToolMessagesMode,
): ModelMessage[] {
	const all = historyCalls(message, calls);
	const asks = all.filter(({ segment }) => askCallPausedTheReply(segment));
	const others = all.filter(({ segment }) => !askCallPausedTheReply(segment));

	if (mode === "flatten") {
		const lines = [
			...others.map(({ segment }) => flattenToolLine(segment)),
			text,
			...asks.flatMap(({ segment }) => askedLines(segment)),
		].filter(Boolean);
		return [{ role: "assistant", content: lines.join("\n") }];
	}

	const out: ModelMessage[] = [];
	if (others.length > 0) {
		out.push({ role: "assistant", content: others.map(toolCallPart) });
		out.push({ role: "tool", content: others.map(toolResultPart) });
	}
	out.push({
		role: "assistant",
		content: [
			...(text ? [{ type: "text" as const, text }] : []),
			...asks.map(toolCallPart),
		],
	});
	out.push({ role: "tool", content: asks.map(toolResultPart) });
	return out;
}

// Render one stored turn as model messages. Returns [] when the turn has no
// usable content (e.g. an assistant row with neither text nor tool calls).
export function renderHistoryTurn(
	turn: HistoryTurn,
	mode: HistoryToolMessagesMode,
): ModelMessage[] {
	const out: ModelMessage[] = [];
	for (const message of turn.messages) {
		if (message.role === "user") {
			const text = userText(message);
			if (text) out.push({ role: "user", content: text });
			continue;
		}
		const text = message.content.trim();
		// On a later turn, read current Memory or an explicitly requested chat
		// again under the current scope. The visible dialogue still follows the turn.
		const calls = toolCallSegments(message).filter(
			(segment) => segment.name !== "memory_context",
		);
		if (!text && calls.length === 0) continue;

		if (calls.some((segment) => askCallPausedTheReply(segment))) {
			out.push(...renderAskedMessage(message, text, calls, mode));
			continue;
		}

		if (mode === "flatten" || calls.length === 0) {
			const lines = [
				...(mode === "flatten" ? calls.map(flattenToolLine) : []),
				text,
			].filter(Boolean);
			out.push({ role: "assistant", content: lines.join("\n") });
			continue;
		}

		const all = historyCalls(message, calls);
		// The calls, their results, and then the answer: a stored reply is written
		// after its tools return, and replaying it before the call taught the model
		// to say "Added: a brass lamp..." before calling make_image, and again after
		// the result (images part 2, Task 11).
		out.push({ role: "assistant", content: all.map(toolCallPart) });
		out.push({ role: "tool", content: all.map(toolResultPart) });
		if (text) out.push({ role: "assistant", content: text });
	}
	return out;
}

function messageText(message: ModelMessage): string {
	if (typeof message.content === "string") return message.content;
	return message.content
		.map((part) => {
			switch (part.type) {
				case "text":
					return part.text;
				case "tool-call":
					return JSON.stringify(part.input ?? {});
				case "tool-result":
					return JSON.stringify(part.output);
				default:
					return "";
			}
		})
		.join("\n");
}

export function estimateHistoryMessagesTokens(
	messages: ModelMessage[],
	estimateTokens: (text: string) => number,
): number {
	// Small per-message overhead for role/framing tokens.
	return messages.reduce(
		(sum, message) => sum + estimateTokens(messageText(message)) + 4,
		0,
	);
}

// Walk newest → oldest, keeping whole turns while they fit the budget. The
// newest completed turn is always kept so a follow-up never loses the turn
// it refers to.
export function buildHistoryModelMessages(params: {
	turns: HistoryTurn[];
	maxTokens: number;
	toolMessages: HistoryToolMessagesMode;
	estimateTokens: (text: string) => number;
}): BuildHistoryResult {
	const rendered = params.turns.map((turn) =>
		renderHistoryTurn(turn, params.toolMessages),
	);
	const kept: ModelMessage[][] = [];
	let used = 0;
	let included = 0;
	for (let i = rendered.length - 1; i >= 0; i--) {
		const turnMessages = rendered[i];
		if (turnMessages.length === 0) continue;
		const cost = estimateHistoryMessagesTokens(
			turnMessages,
			params.estimateTokens,
		);
		if (included > 0 && used + cost > params.maxTokens) break;
		kept.unshift(turnMessages);
		used += cost;
		included += 1;
	}
	const nonEmptyTurns = rendered.filter((turn) => turn.length > 0).length;
	return {
		messages: kept.flat(),
		includedTurnCount: included,
		omittedTurnCount: Math.max(0, nonEmptyTurns - included),
		estimatedTokens: used,
	};
}

// Flat text rendering for consumers that need a single string instead of the
// native message list.
export function renderHistoryAsText(messages: ModelMessage[]): string {
	return messages
		.map((message) => {
			if (message.role === "tool") {
				return `TOOL RESULT: ${messageText(message)}`;
			}
			return `${message.role.toUpperCase()}: ${messageText(message)}`;
		})
		.join("\n\n");
}
