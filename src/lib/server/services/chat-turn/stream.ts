import type { ResponseActivityEntry } from "$lib/response-activity-types";
import { classifyErrorCause } from "$lib/server/services/error-cause";
import type {
	EvidenceSourceType,
	ToolEvidenceCandidate,
} from "$lib/server/services/message-evidence";
import type {
	ToolCallEntry,
	ToolCallFilesData,
	ToolCallMapData,
} from "$lib/server/services/messages-types";
import {
	decodeAiSdkUiStreamPayloads,
	encodeAiSdkUiStreamDoneFrame,
	encodeAiSdkUiStreamPart,
	type UiMessageStreamPart,
} from "$lib/services/ai-sdk-ui-stream-contract";
import {
	createInlineThinkingState,
	createLeakedToolDiagnosticsState,
	FRIENDLY_STREAM_ERRORS,
	flushInlineThinkingState,
	getLeakedToolDiagnosticPrefixLength,
	getSkillControlEnvelopePrefixHoldLength,
	hasVisibleCharacter,
	looksLikeLeadingThinkingPreamble,
	mayStartLeadingThinkingPreamble,
	processInlineThinkingChunk,
	resetLeakedToolDiagnosticsForNewTextRun,
	SKILL_CONTROL_ENVELOPE_CLOSE_TAG,
	SKILL_CONTROL_ENVELOPE_OPEN_TAG,
	type StreamErrorCode,
	splitLeadingThinkingPreamble,
	splitUnclosedSkillControlEnvelope,
	stripLeadingResponseMarker,
	stripLeakedToolDiagnostics,
} from "$lib/services/stream-protocol";
import {
	formatServerTimingHeader,
	type StreamTimelineTimingRecord,
} from "$lib/services/stream-timeline";
import type { InstructionSuggestion } from "$lib/shared/instructions";
import type { NormalChatOutputEvent } from "$lib/shared/normal-chat-output";
import {
	checkStreamCapacity,
	type StreamCapacityCheck,
} from "./active-streams";
import type { RetryPreparationError } from "./retry";
import type { ChatTurnRequestError } from "./types";

export type { UiMessageStreamPart } from "$lib/services/ai-sdk-ui-stream-contract";
// Re-export all public symbols from sub-modules for backward compatibility
export {
	getReasoningContent,
	normalizeVisibleAssistantText,
	// thinking-normalizer
	THINKING_BLOCK_RE,
	THINKING_TAG_RE,
} from "./thinking-normalizer";

// ---------------------------------------------------------------------------
// Internal helpers (moved to sub-modules, retained here for local use)
// ---------------------------------------------------------------------------
import { getNestedObject } from "$lib/services/stream-protocol";
import { isDeliveringToolName, toolCallInputKey } from "$lib/utils/tool-calls";

const JSON_HEADERS = { "Content-Type": "application/json" };
const SSE_HEADERS = {
	"Content-Type": "text/event-stream",
	"Cache-Control": "no-cache, no-store, must-revalidate",
	Pragma: "no-cache",
	Expires: "0",
	Connection: "keep-alive",
	"X-Accel-Buffering": "no",
	"X-Vercel-AI-UI-Message-Stream": "v1",
};
const SSE_PRELUDE_PADDING_BYTES = 8192;
const SSE_HEARTBEAT_COMMENT = ": keep-alive\n\n";
const UI_STREAM_TEXT_PART_ID = "answer";
const UI_STREAM_REASONING_PART_ID = "reasoning";
export type StreamPhaseTimings = StreamTimelineTimingRecord;

export type ServerStreamSegment =
	| { type: "text"; content: string }
	| {
			type: "status";
			id: string;
			label: string;
			status: ResponseActivityEntry["status"];
	  }
	| {
			type: "tool_call";
			callId?: string;
			name: string;
			input: Record<string, unknown>;
			status: "running" | "done" | "failed";
			outputSummary?: string | null;
			resultDigest?: string | null;
			sourceType?: EvidenceSourceType | null;
			candidates?: ToolEvidenceCandidate[];
			metadata?: Record<string, string | number | boolean | null>;
			map?: ToolCallMapData | null;
			files?: ToolCallFilesData | null;
	  };

type NativeToolCallFragment = {
	key: string;
	callId?: string;
	name?: string;
	argumentsText?: string;
	input?: Record<string, unknown>;
	done?: boolean;
};

type NativeToolCallAccumulator = {
	key: string;
	callId?: string;
	name?: string;
	argumentsText: string;
	input?: Record<string, unknown>;
	runningEmitted: boolean;
	doneEmitted: boolean;
};

type StreamToolCallDetails = {
	callId?: string;
	outputSummary?: string | null;
	resultDigest?: string | null;
	sourceType?: EvidenceSourceType | null;
	candidates?: ToolEvidenceCandidate[];
	metadata?: Record<string, string | number | boolean | null>;
	map?: ToolCallMapData | null;
	files?: ToolCallFilesData | null;
	// Slice F — the instruction offer a `suggest_instruction` call made, carried
	// from the tool's own recorded entry. It has to reach the runtime's records
	// because finalize persists the offer from them (the assistant message does
	// not exist while the tool runs), so an omission here loses the offer before
	// anything the user can see is written.
	instructionSuggestion?: InstructionSuggestion | null;
};

/**
 * The 503 a new turn gets when the server cannot take it: this user's reply is
 * still running in another chat (`user_limit`, one at a time by default), the
 * server is full (`global_limit`) or it is draining for a deploy (`draining`, which
 * ends by itself: a page waits for it). Every one keeps the code
 * `CAPACITY_EXCEEDED`, which pages that do not know `draining` read. The stream
 * route answers with it
 * before it admits a turn, and so does the turn check an edit asks before it
 * deletes anything: a check that left capacity out passed, the delete ran, and the
 * resend was refused four times. One piece, so the two cannot disagree. Null when
 * a turn would be taken.
 */
export function refuseTurnWhenOverCapacity(
	userId: string,
	source: string,
): Response | null {
	const capacity = checkStreamCapacity(userId);
	if (capacity.allowed) return null;
	return capacityRefusal(capacity, source, userId);
}

/**
 * The same 503 for the one cause that is not a limit: the server is draining for a
 * deploy. For the routes that start a turn without ever having asked about
 * capacity (a regenerate and Retry go through `/api/chat/retry`): a
 * turn they started now would be cut by the restart, so they are turned away like
 * a new message, and the page waits and asks again. Only `draining` is refused;
 * the global and per-user limits are not this route's to apply (adding them would
 * change what a regenerate does on a full server, unrelated to an update).
 */
export function refuseTurnWhenDraining(
	userId: string,
	source: string,
): Response | null {
	const capacity = checkStreamCapacity(userId);
	if (capacity.reason !== "draining") return null;
	return capacityRefusal(capacity, source, userId);
}

function capacityRefusal(
	capacity: StreamCapacityCheck,
	source: string,
	userId: string,
): Response {
	console.warn(`[${source}] Rejected due to capacity`, {
		userId,
		reason: capacity.reason,
		retryAfterSeconds: capacity.retryAfterSeconds,
		currentGlobalCount: capacity.currentGlobalCount,
		currentUserCount: capacity.currentUserCount,
	});

	return new Response(
		JSON.stringify({
			error: "Server at capacity. Please try again later.",
			code: "CAPACITY_EXCEEDED",
			reason: capacity.reason,
			retryAfter: capacity.retryAfterSeconds,
		}),
		{
			status: 503,
			headers: {
				...JSON_HEADERS,
				"Retry-After": String(capacity.retryAfterSeconds ?? 10),
				"Cache-Control": "no-store",
			},
		},
	);
}

export function createStreamJsonErrorResponse(
	error: ChatTurnRequestError,
): Response {
	return new Response(JSON.stringify(stripUndefined(error)), {
		status: error.status,
		headers: JSON_HEADERS,
	});
}

/**
 * The answer to a turn that could not be prepared, for the two routes that
 * prepare a stored turn: a retry and the resume of a reply from the person's
 * answer. A refusal that is the stream's is answered in the stream route's shape;
 * the others as `{ error, code?, errorKey?, details? }`.
 */
export function createPreparationErrorResponse(
	error: RetryPreparationError,
): Response {
	const { responseShape, errorKey, details, ...requestError } = error;
	if (responseShape === "stream-json") {
		return createStreamJsonErrorResponse(requestError);
	}
	return new Response(
		JSON.stringify({
			error: requestError.error,
			...(requestError.code ? { code: requestError.code } : {}),
			...(errorKey ? { errorKey } : {}),
			...(details ? { details } : {}),
		}),
		{ status: requestError.status, headers: JSON_HEADERS },
	);
}

export function createEventStreamResponse(
	stream: ReadableStream,
	options?: { serverTiming?: StreamPhaseTimings },
): Response {
	const headers: Record<string, string> = { ...SSE_HEADERS };
	const serverTiming = options?.serverTiming
		? formatServerTimingHeader(options.serverTiming)
		: "";
	if (serverTiming) {
		headers["Server-Timing"] = serverTiming;
	}
	return new Response(stream, { headers });
}

export function createSsePreludeComment(): string {
	return `:${" ".repeat(SSE_PRELUDE_PADDING_BYTES)}\n\n`;
}

export function createSseHeartbeatComment(): string {
	return SSE_HEARTBEAT_COMMENT;
}

export function encodeUiMessageStreamPart(part: UiMessageStreamPart): string {
	// We own this small encoder instead of wrapping createUIMessageStreamResponse so
	// passive browser disconnects can close only this downstream response while the
	// upstream model run continues, persists, and broadcasts exact replay frames.
	return encodeAiSdkUiStreamPart(part);
}

export function createUiMessageStreamDoneFrame(): string {
	return encodeAiSdkUiStreamDoneFrame();
}

export function decodeUiMessageStreamParts(
	chunk: string,
): Array<UiMessageStreamPart | "[DONE]"> {
	return decodeAiSdkUiStreamPayloads(chunk);
}

export function streamTextStartEvent(): string {
	return encodeUiMessageStreamPart({
		type: "text-start",
		id: UI_STREAM_TEXT_PART_ID,
	});
}

export function streamTextDeltaEvent(delta: string): string {
	return encodeUiMessageStreamPart({
		type: "text-delta",
		id: UI_STREAM_TEXT_PART_ID,
		delta,
	});
}

export function streamTextEndEvent(): string {
	return encodeUiMessageStreamPart({
		type: "text-end",
		id: UI_STREAM_TEXT_PART_ID,
	});
}

export function streamReasoningStartEvent(): string {
	return encodeUiMessageStreamPart({
		type: "reasoning-start",
		id: UI_STREAM_REASONING_PART_ID,
	});
}

export function streamReasoningDeltaEvent(delta: string): string {
	return encodeUiMessageStreamPart({
		type: "reasoning-delta",
		id: UI_STREAM_REASONING_PART_ID,
		delta,
	});
}

export function streamReasoningEndEvent(): string {
	return encodeUiMessageStreamPart({
		type: "reasoning-end",
		id: UI_STREAM_REASONING_PART_ID,
	});
}

export function streamDataPartEvent(
	type: `data-${string}`,
	data: unknown,
): string {
	return encodeUiMessageStreamPart({
		type,
		data,
		transient: true,
	});
}

export function streamNormalChatOutputEvent(
	event: NormalChatOutputEvent,
): string {
	return streamDataPartEvent("data-normal-chat-output", event);
}

export function streamToolCallEvent(data: {
	callId?: string;
	name: string;
	input: Record<string, unknown>;
	status: "running" | "done" | "failed";
	outputSummary?: string | null;
	sourceType?: EvidenceSourceType | null;
	candidates?: ToolEvidenceCandidate[];
	metadata?: Record<string, string | number | boolean | null>;
	map?: ToolCallMapData | null;
	files?: ToolCallFilesData | null;
}): string {
	return streamDataPartEvent("data-tool-call", stripUndefined(data));
}

export function streamResponseActivityEvent(
	data: ResponseActivityEntry,
): string {
	return streamDataPartEvent("data-response-activity", stripUndefined(data));
}

export function streamFinishEvent(
	finishReason:
		| "stop"
		| "error"
		| "length"
		| "content-filter"
		| "tool-calls"
		| "other" = "stop",
): string {
	return encodeUiMessageStreamPart({ type: "finish", finishReason });
}

function readNonEmptyString(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed ? trimmed : undefined;
}

function readToolArgumentsText(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

function parseJsonIfString(value: unknown): unknown {
	if (typeof value !== "string") {
		return value;
	}

	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function readToolInput(value: unknown): Record<string, unknown> | undefined {
	const parsed = parseJsonIfString(value);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return undefined;
	}
	return parsed as Record<string, unknown>;
}

function parseToolArguments(
	value: string,
): Record<string, unknown> | undefined {
	const parsed = parseJsonIfString(value);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return undefined;
	}
	return parsed as Record<string, unknown>;
}

function getFinishReason(payload: Record<string, unknown>): string | undefined {
	return (
		readNonEmptyString(payload.finish_reason) ??
		readNonEmptyString(payload.finishReason)
	);
}

function collectNativeToolCallFragments(
	value: unknown,
	path = "root",
	seen = new Set<unknown>(),
): { fragments: NativeToolCallFragment[]; shouldFlush: boolean } {
	const data = parseJsonIfString(value);
	const payload = getNestedObject(data);
	if (!payload || seen.has(payload)) {
		return { fragments: [], shouldFlush: false };
	}
	seen.add(payload);

	const fragments: NativeToolCallFragment[] = [];
	let shouldFlush = getFinishReason(payload) === "tool_calls";

	const collectCall = (
		call: unknown,
		key: string,
		options: { done?: boolean } = {},
	) => {
		const callRecord = getNestedObject(call);
		if (!callRecord) return;
		const functionRecord = getNestedObject(callRecord.function);
		const callId =
			readNonEmptyString(callRecord.id) ??
			readNonEmptyString(callRecord.callId) ??
			readNonEmptyString(callRecord.tool_call_id);
		const name =
			readNonEmptyString(functionRecord?.name) ??
			readNonEmptyString(callRecord.name);
		const argumentsText =
			readToolArgumentsText(functionRecord?.arguments) ??
			readToolArgumentsText(callRecord.arguments) ??
			readToolArgumentsText(callRecord.args);
		const input =
			readToolInput(callRecord.input) ?? readToolInput(callRecord.args);

		fragments.push({
			key,
			...(callId ? { callId } : {}),
			...(name ? { name } : {}),
			...(argumentsText !== undefined ? { argumentsText } : {}),
			...(input ? { input } : {}),
			...(options.done ? { done: true } : {}),
		});
	};

	const collectCallArray = (
		value: unknown,
		basePath: string,
		options: { done?: boolean } = {},
	) => {
		if (!Array.isArray(value)) return;
		value.forEach((call, index) => {
			const callRecord = getNestedObject(call);
			const nativeIndex =
				typeof callRecord?.index === "number" ||
				typeof callRecord?.index === "string"
					? String(callRecord.index)
					: String(index);
			collectCall(call, `${basePath}:${nativeIndex}`, options);
		});
	};

	if (Array.isArray(payload.choices)) {
		payload.choices.forEach((choice, choiceArrayIndex) => {
			const choiceRecord = getNestedObject(choice);
			if (!choiceRecord) return;
			const choiceIndex =
				typeof choiceRecord.index === "number" ||
				typeof choiceRecord.index === "string"
					? String(choiceRecord.index)
					: String(choiceArrayIndex);
			if (getFinishReason(choiceRecord) === "tool_calls") {
				shouldFlush = true;
			}

			const delta = getNestedObject(choiceRecord.delta);
			if (delta) {
				collectCallArray(
					delta.tool_calls,
					`${path}:choice:${choiceIndex}:delta`,
				);
			}

			const message = getNestedObject(choiceRecord.message);
			if (message) {
				collectCallArray(
					message.tool_calls,
					`${path}:choice:${choiceIndex}:message`,
					{ done: true },
				);
			}
		});
	}

	collectCallArray(payload.tool_calls, `${path}:tool_calls`, { done: true });
	collectCallArray(payload.tool_call_chunks, `${path}:tool_call_chunks`);

	for (const key of [
		"additional_kwargs",
		"chunk",
		"data",
		"kwargs",
		"message",
		"response_metadata",
	]) {
		if (!(key in payload)) continue;
		const nested = collectNativeToolCallFragments(
			payload[key],
			`${path}:${key}`,
			seen,
		);
		fragments.push(...nested.fragments);
		shouldFlush ||= nested.shouldFlush;
	}

	return { fragments, shouldFlush };
}

export function createServerChunkRuntime({
	enqueueChunk,
	onToken,
	onThinking,
	onToolCall,
	onResponseActivity,
	thinkingBatchMin = 20,
	skillControlEnabled = true,
	structuredOutput = false,
	structuralTransport = () => false,
}: {
	enqueueChunk: (chunk: string) => boolean;
	structuralTransport?: () => boolean;
	onToken?: (text: string) => void;
	onThinking?: (text: string) => void;
	onToolCall?: (
		name: string,
		input: Record<string, unknown>,
		status: "running" | "done" | "failed",
		outputSummary?: string | null,
		details?: StreamToolCallDetails,
	) => void;
	onResponseActivity?: (entry: ResponseActivityEntry) => void;
	thinkingBatchMin?: number;
	skillControlEnabled?: boolean;
	structuredOutput?: boolean;
}) {
	let fullResponse = "";
	let thinkingContent = "";
	const inlineThinkingState = createInlineThinkingState();
	const leakedToolDiagnosticsState = createLeakedToolDiagnosticsState();
	const serverSegments: ServerStreamSegment[] = [];
	const toolCallRecords: ToolCallEntry[] = [];
	const nativeToolCallAccumulators = new Map<
		string,
		NativeToolCallAccumulator
	>();
	const nativeToolCallKeysById = new Map<string, string>();
	const skillControlEnvelopePayloads: string[] = [];
	let pendingThinkingBuffer = "";
	let leadingOutputState: "pending" | "thinking" | "done" = "pending";
	let leadingOutputBuffer = "";
	let visibleTokenBuffer = "";
	let skillControlEnvelopeBuffer = "";
	let textPartStarted = false;
	let reasoningPartStarted = false;
	let toolProgressNarrationSequence = 0;
	// Whether the current run of reply text has put an answer on screen. The
	// cleanup of leaked tool output guesses at the START of a run (a narration,
	// a block of raw results) and is not asked about the rest of the answer: see
	// `StripLeakedToolDiagnosticsOptions.leading`. A tool call starts a new run.
	let answerStarted = false;
	// Whether visible text has been put on screen since the last tool call that
	// needs words after it: the fact "this turn has a final answer", read by the
	// stream terminal at a clean end (`stream-terminal.ts`; the rule and the
	// delivering tools, `chat-turn/AGENTS.md`, "A Turn's Final Answer"). False at
	// the start, true where `answerStarted` becomes true provided the chunk holds a
	// character a person can see (a lone zero-width space is not an answer), and
	// false again where `answerStarted` is reset, unless the tool delivers what was
	// asked for (a file, an item, a picture) and needs no words after it.
	// `answerStarted` itself answers a different question, for the cleanup of leaked
	// output, and is not changed by this.
	let hasTextAfterLastToolCall = false;
	let hasDeliveredAnswer = false;
	let visibleCharsAfterLastToolCall = 0;
	let strippedVisibleChars = 0;
	const countVisibleCharacters = (text: string) =>
		Array.from(text).filter(hasVisibleCharacter).length;

	const emitUiTextDelta = (chunk: string): boolean => {
		if (structuralTransport()) return true;
		const frames: string[] = [];
		if (!textPartStarted) {
			textPartStarted = true;
			frames.push(streamTextStartEvent());
		}
		frames.push(streamTextDeltaEvent(chunk));
		return enqueueChunk(frames.join(""));
	};

	const emitUiReasoningDelta = (chunk: string): boolean => {
		if (structuralTransport()) return true;
		const frames: string[] = [];
		if (!reasoningPartStarted) {
			reasoningPartStarted = true;
			frames.push(streamReasoningStartEvent());
		}
		frames.push(streamReasoningDeltaEvent(chunk));
		return enqueueChunk(frames.join(""));
	};

	const flushPendingThinking = (): boolean => {
		if (!pendingThinkingBuffer) return true;
		const chunk = pendingThinkingBuffer;
		pendingThinkingBuffer = "";
		thinkingContent += chunk;
		const lastSegment = serverSegments[serverSegments.length - 1];
		if (lastSegment?.type === "text") {
			lastSegment.content += chunk;
		} else {
			serverSegments.push({ type: "text", content: chunk });
		}
		if (onThinking) onThinking(chunk);
		return emitUiReasoningDelta(chunk);
	};

	const stripToolCallsFromThinking = (text: string): string => {
		return text.replace(
			/<tool_calls>[\r\n]*[\r\n\t\p{L}\p{N}_./:,'"{}\u4e00-\u9fff-]*?<\/tool_calls>/giu,
			"",
		);
	};

	const emitThinking = (reasoning: string) => {
		if (!reasoning) return true;
		const cleanedReasoning = stripToolCallsFromThinking(reasoning);
		pendingThinkingBuffer += cleanedReasoning;
		if (!thinkingContent) {
			pendingThinkingBuffer = stripLeadingResponseMarker(pendingThinkingBuffer);
		}
		if (pendingThinkingBuffer.length >= thinkingBatchMin) {
			return flushPendingThinking();
		}
		return true;
	};

	const flushVisibleTokenBuffer = (force = false): boolean => {
		if (!visibleTokenBuffer) {
			return true;
		}

		const leading = !structuredOutput && !answerStarted;
		// A forced flush is the end of the reply or a tool call: the text will not
		// grow. What is left then is judged as it stands. A tail is dropped only
		// when it IS a leaked narration or diagnostic (`final` makes the cleanup
		// count a narration that has no full stop), never because it could have
		// become one: a reply that ends "...is Rome" kept "Ro", a reply "No" kept
		// nothing, and an answer that ended on "found" lost its last word.
		const sanitizedBuffer = stripLeakedToolDiagnostics(
			visibleTokenBuffer,
			leakedToolDiagnosticsState,
			{
				leading,
				final: force,
				onToolProgressNarration(text) {
					emitToolProgressNarrationActivity(text);
				},
			},
		);
		strippedVisibleChars +=
			countVisibleCharacters(visibleTokenBuffer) -
			countVisibleCharacters(sanitizedBuffer);
		const holdLength = force
			? 0
			: getLeakedToolDiagnosticPrefixLength(sanitizedBuffer, { leading });
		const visibleChunk = holdLength
			? sanitizedBuffer.slice(0, -holdLength)
			: sanitizedBuffer;
		visibleTokenBuffer = holdLength ? sanitizedBuffer.slice(-holdLength) : "";

		if (!visibleChunk) {
			return true;
		}

		if (visibleChunk.trim()) {
			answerStarted = true;
		}
		if (hasVisibleCharacter(visibleChunk)) {
			hasTextAfterLastToolCall = true;
		}
		visibleCharsAfterLastToolCall += countVisibleCharacters(visibleChunk);
		fullResponse += visibleChunk;
		if (onToken) onToken(visibleChunk);
		return emitUiTextDelta(visibleChunk);
	};

	// The Skill Control Envelope is a control channel, not output, so it is
	// taken out of the raw text before the leaked-output cleanup reads any of
	// it. Cleaned first, its JSON line read as the start of a leaked
	// produce_file payload whenever a chunk began it with `{"vers…`, and was
	// swallowed: the draft card was lost on some turns and kept on others.
	const emitVisibleToken = (chunk: string) => {
		if (!chunk) {
			return true;
		}

		const visible = filterSkillControlEnvelopeText(chunk);
		if (!visible) {
			return true;
		}
		visibleTokenBuffer += visible;
		return flushVisibleTokenBuffer(false);
	};

	const filterSkillControlEnvelopeText = (
		input: string,
		force = false,
	): string => {
		if (!skillControlEnabled) return input;

		let value = skillControlEnvelopeBuffer + input;
		skillControlEnvelopeBuffer = "";
		if (!value) return "";

		let output = "";
		const openTag = SKILL_CONTROL_ENVELOPE_OPEN_TAG;
		const closeTag = SKILL_CONTROL_ENVELOPE_CLOSE_TAG;

		while (value) {
			const lowerValue = value.toLowerCase();
			const openIndex = lowerValue.indexOf(openTag);
			if (openIndex === -1) {
				const holdLength = force
					? 0
					: getSkillControlEnvelopePrefixHoldLength(value);
				output += holdLength ? value.slice(0, -holdLength) : value;
				skillControlEnvelopeBuffer = holdLength ? value.slice(-holdLength) : "";
				break;
			}

			output += value.slice(0, openIndex);
			const payloadStart = openIndex + openTag.length;
			const closeIndex = lowerValue.indexOf(closeTag, payloadStart);
			if (closeIndex === -1) {
				if (force) {
					const unclosed = splitUnclosedSkillControlEnvelope(
						value.slice(payloadStart),
					);
					if (unclosed) {
						skillControlEnvelopePayloads.push(unclosed.rawJson);
						value = unclosed.rest;
						continue;
					}
					output += value.slice(openIndex);
				} else {
					skillControlEnvelopeBuffer = value.slice(openIndex);
				}
				break;
			}

			skillControlEnvelopePayloads.push(
				value.slice(payloadStart, closeIndex).trim(),
			);
			value = value.slice(closeIndex + closeTag.length);
		}

		return output;
	};

	const emitToolCallEvent = (
		name: string,
		input: Record<string, unknown>,
		status: "running" | "done" | "failed",
		details?: StreamToolCallDetails,
	) => {
		// EVERY tool call is stored as a thinking segment, `produce_file`
		// included.
		//
		// `serverSegments` is what `messages.toolCalls` stores and what the NEXT
		// turn's native history replays (conversation-history.ts), so a call
		// left out of it is a call the model has no evidence of having made.
		// `produce_file` used to be left out — the file card is rendered from
		// the job read-model, so the segment looked like duplicate UI — and the
		// result was a model that had produced a PDF one turn earlier, saw
		// nothing about it in its own history, and retracted a true statement
		// about it. The UI still hides it: every segment consumer filters
		// through `isVisibleThinkingToolCall`, which drops file-production
		// calls by name. The recorded input is already the SANITIZED one
		// (`sanitizeProduceFileInput`) — shapes and hashes, never the bytes.
		const callId = details?.callId;
		const inputKey = toolCallInputKey(input);
		// Each call of a step has its own id, so two ids are two calls even with
		// the same tool and input ("show me four"): only a side with no id can
		// be matched by name or input.
		const isAnotherCall = (record: ToolCallEntry) =>
			Boolean(callId && record.callId && record.callId !== callId);
		const runningRecordMatchesInput = (record: ToolCallEntry) =>
			record.status === "running" &&
			record.name === name &&
			!isAnotherCall(record) &&
			toolCallInputKey(record.input) === inputKey;
		const completedRecordMatchesInput = (record: ToolCallEntry) =>
			record.status === "done" &&
			record.name === name &&
			!isAnotherCall(record) &&
			toolCallInputKey(record.input) === inputKey;
		const runningRecordMatchesCallId = (record: ToolCallEntry) =>
			Boolean(callId) &&
			record.status === "running" &&
			record.name === name &&
			record.callId === callId;
		const findLastToolCallRecordIndex = (
			predicate: (record: ToolCallEntry) => boolean,
		) => {
			for (let i = toolCallRecords.length - 1; i >= 0; i -= 1) {
				if (predicate(toolCallRecords[i])) return i;
			}
			return -1;
		};
		const findRunningRecordIndex = (options: { matchInput: boolean }) => {
			if (callId) {
				const exactIndex = findLastToolCallRecordIndex(
					runningRecordMatchesCallId,
				);
				if (exactIndex !== -1) return exactIndex;
			}
			if (options.matchInput) {
				const inputIndex = findLastToolCallRecordIndex(
					runningRecordMatchesInput,
				);
				if (inputIndex !== -1) return inputIndex;
			}
			return findLastToolCallRecordIndex((record) => {
				return (
					record.status === "running" &&
					record.name === name &&
					!isAnotherCall(record)
				);
			});
		};
		const findCompletedRecordIndexByInput = () =>
			findLastToolCallRecordIndex(completedRecordMatchesInput);
		const matchesCompletedRecord = (record: ToolCallEntry) =>
			Boolean(callId) &&
			record.status !== "running" &&
			record.callId === callId;

		if (status === "running") {
			const duplicateRunningIndex = findRunningRecordIndex({
				matchInput: true,
			});
			if (duplicateRunningIndex !== -1) return;
			if (findCompletedRecordIndexByInput() !== -1) return;
		} else if (
			toolCallRecords.some(matchesCompletedRecord) &&
			// A provider may repeat a call id in a later step: that call has a
			// running row of its own, and this is its ending.
			!toolCallRecords.some(runningRecordMatchesCallId)
		) {
			return;
		} else if (
			callId &&
			findRunningRecordIndex({ matchInput: false }) === -1 &&
			toolCallRecords.some(
				(record) => record.status !== "running" && record.name === name,
			)
		) {
			return;
		}

		flushHeldOutput(false);
		flushPendingThinking();
		// The call ends a run of reply text, and the next one starts clean: a
		// narration before the call ("Let me search for it.") has done its work,
		// and must not hold back the answer after the tool's result.
		answerStarted = false;
		if (!isDeliveringToolName(name)) {
			hasTextAfterLastToolCall = false;
			visibleCharsAfterLastToolCall = 0;
			hasDeliveredAnswer = false;
		} else if (
			status === "done" &&
			(name === "suggest_instruction"
				? details?.metadata?.offered === true
				: details?.metadata?.ok === true) &&
			(name !== "make_image" || details?.metadata?.imageStatus === "succeeded")
		) {
			// Delivery is an answer, but never fabricates text or character counts.
			hasDeliveredAnswer = true;
		}
		resetLeakedToolDiagnosticsForNewTextRun(leakedToolDiagnosticsState);
		if (onToolCall)
			onToolCall(name, input, status, details?.outputSummary, details);
		enqueueChunk(
			streamToolCallEvent({
				callId,
				name,
				input,
				status,
				outputSummary: details?.outputSummary,
				sourceType: details?.sourceType,
				candidates: details?.candidates,
				metadata: details?.metadata,
				map: details?.map,
				files: details?.files,
			}),
		);

		if (status === "running") {
			serverSegments.push({
				type: "tool_call",
				...(callId ? { callId } : {}),
				name,
				input,
				status: "running",
			});
			toolCallRecords.push({
				...(callId ? { callId } : {}),
				name,
				input,
				status: "running",
			});
			return;
		}

		for (let i = serverSegments.length - 1; i >= 0; i--) {
			const segment = serverSegments[i];
			if (
				segment.type === "tool_call" &&
				segment.name === name &&
				segment.status === "running" &&
				(callId ? segment.callId === callId : true)
			) {
				// `status` here is the terminal value passed in by the caller —
				// "done" or "failed" — never re-derived as a hardcoded "done".
				segment.status = status;
				if (Object.keys(input).length > 0) {
					segment.input = input;
				}
				segment.outputSummary = details?.outputSummary ?? null;
				segment.resultDigest = details?.resultDigest ?? null;
				segment.sourceType = details?.sourceType ?? null;
				segment.candidates = details?.candidates;
				segment.metadata = details?.metadata;
				segment.map = details?.map ?? null;
				segment.files = details?.files ?? null;
				break;
			}
		}

		const runningRecordIndex = findRunningRecordIndex({ matchInput: false });
		if (runningRecordIndex === -1) {
			// `status` is "done" or "failed" here — see the comment above.
			const terminalRecord: ToolCallEntry = {
				...(callId ? { callId } : {}),
				name,
				input,
				status,
				outputSummary: details?.outputSummary ?? null,
				resultDigest: details?.resultDigest ?? null,
				sourceType: details?.sourceType ?? null,
				candidates: details?.candidates,
				metadata: details?.metadata,
				map: details?.map ?? null,
				files: details?.files ?? null,
				instructionSuggestion: details?.instructionSuggestion ?? null,
			};
			toolCallRecords.push(terminalRecord);
			serverSegments.push({
				type: "tool_call",
				...(callId ? { callId } : {}),
				name,
				input,
				status,
				outputSummary: details?.outputSummary ?? null,
				resultDigest: details?.resultDigest ?? null,
				sourceType: details?.sourceType ?? null,
				candidates: details?.candidates,
				metadata: details?.metadata,
				map: details?.map ?? null,
				files: details?.files ?? null,
			});
			return;
		}
		for (let i = toolCallRecords.length - 1; i >= 0; i--) {
			const toolRecord = toolCallRecords[i];
			if (i === runningRecordIndex) {
				toolCallRecords[i] = {
					...toolRecord,
					...(callId ? { callId } : {}),
					input: Object.keys(input).length > 0 ? input : toolRecord.input,
					status,
					outputSummary: details?.outputSummary ?? null,
					sourceType: details?.sourceType ?? null,
					candidates: details?.candidates,
					metadata: details?.metadata,
					map: details?.map ?? null,
					files: details?.files ?? null,
					instructionSuggestion: details?.instructionSuggestion ?? null,
				};
				break;
			}
		}
	};

	const emitToolProgressNarrationActivity = (text: string) => {
		const label = text.replace(/\s+/g, " ").trim();
		if (!label) return;
		toolProgressNarrationSequence += 1;
		onResponseActivity?.({
			id: `tool-progress:${toolProgressNarrationSequence}`,
			kind: "tool",
			status: "running",
			label,
		});
	};

	const emitStatusSegment = (segment: {
		id: string;
		label: string;
		status: ResponseActivityEntry["status"];
	}) => {
		if (!segment.label.trim()) return;
		flushHeldOutput(false);
		flushPendingThinking();
		const streamStatus: "running" | "done" =
			segment.status === "error" ? "done" : segment.status;
		const statusSegment: ServerStreamSegment = {
			type: "status",
			id: segment.id,
			label: segment.label,
			status: streamStatus,
		};
		const existingIndex = serverSegments.findIndex(
			(entry) => entry.type === "status" && entry.id === segment.id,
		);
		if (existingIndex === -1) {
			serverSegments.push(statusSegment);
			return;
		}
		serverSegments[existingIndex] = statusSegment;
	};

	const getNativeToolCallInput = (
		accumulator: NativeToolCallAccumulator,
	): Record<string, unknown> => {
		if (accumulator.input) {
			return accumulator.input;
		}
		if (accumulator.argumentsText.trim()) {
			return parseToolArguments(accumulator.argumentsText) ?? {};
		}
		return {};
	};

	const getNativeAccumulator = (
		fragment: NativeToolCallFragment,
	): NativeToolCallAccumulator => {
		const keyFromId = fragment.callId
			? nativeToolCallKeysById.get(fragment.callId)
			: undefined;
		const key = keyFromId ?? fragment.key;
		let accumulator = nativeToolCallAccumulators.get(key);
		if (!accumulator) {
			accumulator = {
				key,
				argumentsText: "",
				runningEmitted: false,
				doneEmitted: false,
			};
			nativeToolCallAccumulators.set(key, accumulator);
		}
		if (fragment.callId) {
			accumulator.callId = fragment.callId;
			nativeToolCallKeysById.set(fragment.callId, key);
		}
		if (fragment.name) {
			accumulator.name = fragment.name;
		}
		if (fragment.argumentsText !== undefined) {
			accumulator.argumentsText += fragment.argumentsText;
		}
		if (fragment.input) {
			accumulator.input = fragment.input;
		}
		return accumulator;
	};

	const emitNativeToolCallRunning = (
		accumulator: NativeToolCallAccumulator,
	) => {
		if (!accumulator.name || accumulator.runningEmitted) {
			return;
		}
		emitToolCallEvent(
			accumulator.name,
			getNativeToolCallInput(accumulator),
			"running",
			accumulator.callId ? { callId: accumulator.callId } : undefined,
		);
		accumulator.runningEmitted = true;
	};

	const emitNativeToolCallDone = (accumulator: NativeToolCallAccumulator) => {
		if (!accumulator.name || accumulator.doneEmitted) {
			return;
		}
		emitNativeToolCallRunning(accumulator);
		emitToolCallEvent(
			accumulator.name,
			getNativeToolCallInput(accumulator),
			"done",
			accumulator.callId ? { callId: accumulator.callId } : undefined,
		);
		accumulator.doneEmitted = true;
	};

	const flushNativeToolCalls = () => {
		for (const accumulator of nativeToolCallAccumulators.values()) {
			emitNativeToolCallDone(accumulator);
		}
	};

	const processNativeToolCalls = (value: unknown) => {
		const { fragments, shouldFlush } = collectNativeToolCallFragments(value);
		for (const fragment of fragments) {
			const accumulator = getNativeAccumulator(fragment);
			if (fragment.done) {
				emitNativeToolCallDone(accumulator);
			} else {
				emitNativeToolCallRunning(accumulator);
			}
		}
		if (shouldFlush) {
			flushNativeToolCalls();
		}
	};

	const emitInlineToken = (chunk: string) => {
		return processInlineThinkingChunk(inlineThinkingState, chunk, {
			onVisible: emitVisibleToken,
			onThinking: emitThinking,
		});
	};

	const flushLeadingOutputBuffer = (allowOpenEndedThinking = true): boolean => {
		if (!leadingOutputBuffer) {
			return true;
		}

		const buffered = leadingOutputBuffer;
		leadingOutputBuffer = "";

		if (
			leadingOutputState === "thinking" ||
			looksLikeLeadingThinkingPreamble(buffered)
		) {
			const split = splitLeadingThinkingPreamble(buffered, {
				allowOpenEnded: allowOpenEndedThinking,
			});
			if (split) {
				leadingOutputState = split.visibleText ? "done" : "thinking";
				if (split.thinkingText && !emitThinking(split.thinkingText)) {
					return false;
				}
				if (!flushPendingThinking()) {
					return false;
				}
				return split.visibleText ? emitInlineToken(split.visibleText) : true;
			}
		}

		leadingOutputState = "done";
		return emitInlineToken(stripLeadingResponseMarker(buffered));
	};

	const emitOutputToken = (chunk: string): boolean => {
		if (!chunk) return true;
		if (leadingOutputState === "done") {
			return emitInlineToken(chunk);
		}

		leadingOutputBuffer += chunk;

		if (leadingOutputState === "pending") {
			if (looksLikeLeadingThinkingPreamble(leadingOutputBuffer)) {
				leadingOutputState = "thinking";
			} else if (
				leadingOutputBuffer.length < 80 &&
				mayStartLeadingThinkingPreamble(leadingOutputBuffer)
			) {
				return true;
			} else {
				return flushLeadingOutputBuffer(false);
			}
		}

		// Prevent indefinite buffering when models don't use clear thinking/visible boundaries
		if (
			leadingOutputState === "thinking" &&
			leadingOutputBuffer.length > 2000
		) {
			leadingOutputState = "done";
			const buffered = leadingOutputBuffer;
			leadingOutputBuffer = "";
			return emitInlineToken(stripLeadingResponseMarker(buffered));
		}

		const split = splitLeadingThinkingPreamble(leadingOutputBuffer);
		if (!split) {
			return true;
		}

		leadingOutputBuffer = "";
		leadingOutputState = "done";
		if (split.thinkingText && !emitThinking(split.thinkingText)) {
			return false;
		}
		if (!flushPendingThinking()) {
			return false;
		}
		return split.visibleText ? emitInlineToken(split.visibleText) : true;
	};

	// A tool call or a status line flushes what is held in the middle of the
	// reply; the end of the reply (`endOfReply`) also settles what the envelope
	// filter still holds, an envelope the model left open or a partial open
	// tag, into that last flush. Settling mid-reply would cut an open envelope
	// in two, and settling after the last flush would leave the held tail of
	// the visible text to be judged on its own.
	const flushHeldOutput = (endOfReply: boolean) => {
		if (!flushLeadingOutputBuffer(false)) {
			return false;
		}
		const flushedInline = flushInlineThinkingState(inlineThinkingState, {
			onVisible: emitVisibleToken,
			onThinking: emitThinking,
		});
		if (!flushedInline) {
			return false;
		}
		if (endOfReply) {
			visibleTokenBuffer += filterSkillControlEnvelopeText("", true);
		}
		if (!flushVisibleTokenBuffer(true)) {
			return false;
		}
		return flushPendingThinking();
	};

	// The end of the reply: the orchestrator's and the fallback's last flush.
	const flushInlineThinkingBuffer = () => flushHeldOutput(true);

	const emitChunkWithOutputHandling = (chunk: string): boolean => {
		if (!chunk) return true;
		return structuredOutput ? emitInlineToken(chunk) : emitOutputToken(chunk);
	};

	const flushOutputBuffer = (): boolean => flushLeadingOutputBuffer(false);

	return {
		emitChunkWithOutputHandling,
		emitInlineToken,
		emitThinking,
		emitStatusSegment,
		emitToolCallEvent,
		processNativeToolCalls,
		flushNativeToolCalls,
		flushInlineThinkingBuffer,
		flushOutputBuffer,
		flushPendingThinking,
		get fullResponse() {
			return fullResponse;
		},
		get visibleCharsAfterLastToolCall() {
			return visibleCharsAfterLastToolCall;
		},
		get strippedVisibleChars() {
			return strippedVisibleChars;
		},
		get hasDeliveredAnswer() {
			return hasDeliveredAnswer;
		},
		get hasTextAfterLastToolCall() {
			return hasTextAfterLastToolCall;
		},
		get thinkingContent() {
			return thinkingContent;
		},
		get serverSegments() {
			return serverSegments;
		},
		get toolCallRecords() {
			return toolCallRecords;
		},
		get skillControlEnvelopePayloads() {
			return skillControlEnvelopePayloads;
		},
	};
}

export function classifyStreamError(rawMessage: string): StreamErrorCode {
	const message = rawMessage.toLowerCase();

	if (
		message.includes("timeout") ||
		message.includes("timed out") ||
		message.includes("abort")
	) {
		return "timeout";
	}

	if (
		message.includes("network") ||
		message.includes("fetch") ||
		message.includes("econn") ||
		message.includes("enotfound") ||
		message.includes("socket") ||
		message.includes("connection") ||
		message.includes("terminated") ||
		message.includes("apiconnectionerror") ||
		message.includes("connect_tcp") ||
		message.includes("connect tcp")
	) {
		return "network";
	}

	return "backend_failure";
}

// E1 — the seam callers with an actual error/cause (not just a raw string)
// should use. `classifyErrorCause` (error-cause.ts) checks structured
// signals first (AI SDK error classes, HTTP status, `.name`, `cause`
// chains); this only falls through to the legacy text-only
// `classifyStreamError` for the "unknown" bucket, so the network/timeout
// wording it already recognizes keeps working for bare `Error(message)`
// values with no structured signal at all. `classifyStreamError` stays
// exported for the couple of sites that only ever had a string (an inline
// upstream `error` event payload) rather than a real Error/cause.
export function classifyStreamErrorCause(error: unknown): StreamErrorCode {
	const cause = classifyErrorCause(error);
	switch (cause) {
		case "abort":
		case "timeout":
			return "timeout";
		case "network":
			return "network";
		case "rate_limit":
		case "auth":
		case "invalid_request":
		case "provider_unavailable":
		case "premature_completion":
		case "provider_error":
			return "backend_failure";
		case "unknown": {
			const message =
				error instanceof Error
					? error.message
					: typeof error === "string"
						? error
						: "";
			return classifyStreamError(message);
		}
	}
}

export function formatUpstreamErrorAsAssistantMessage(
	rawMessage: string,
): string {
	const validationSummary = summarizeValidationError(rawMessage);
	if (validationSummary) {
		return `I couldn't complete that request because a tool input failed validation: ${validationSummary}.`;
	}

	return "I couldn't complete that request because the upstream tool returned an error. Please retry or adjust the request.";
}

function isInternalFileProductionField(field: string): boolean {
	return /^(?:documentSource|document_source|requestedOutputs|sourceMode|documentIntent|templateHint|program|program\.sourceCode|sourceCode|idempotencyKey)$/i.test(
		field,
	);
}

function summarizeValidationError(rawMessage: string): string | null {
	const lines = rawMessage
		.replace(/\r/g, "\n")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	const validationLineIndex = lines.findIndex((line) =>
		/\bvalidation error\b/i.test(line),
	);
	if (validationLineIndex === -1) {
		return null;
	}

	const field = lines
		.slice(validationLineIndex + 1)
		.find((line) => /^[\p{L}_][\p{L}\p{N}_.:-]*$/u.test(line));
	const expectedType = lines
		.map((line) => line.match(/\bInput should be (?:a |an )?valid ([^[.]+)/i))
		.find((match): match is RegExpMatchArray => Boolean(match))?.[1]
		.trim()
		.toLowerCase();

	if (field && expectedType) {
		if (isInternalFileProductionField(field)) {
			return "the file-generation tool rejected its input shape";
		}
		return `${field} should be a valid ${expectedType}`;
	}
	if (field) {
		if (isInternalFileProductionField(field)) {
			return "the file-generation tool rejected its input shape";
		}
		return `${field} has an invalid value`;
	}

	return "invalid tool input";
}

export function isAbruptUpstreamTermination(error: unknown): boolean {
	if (!(error instanceof Error)) {
		return false;
	}

	const message = error.message.toLowerCase();
	const cause =
		"cause" in error ? (error as Error & { cause?: unknown }).cause : undefined;
	const causeCode =
		cause && typeof cause === "object" && "code" in cause
			? (cause as { code?: unknown }).code
			: undefined;

	return (
		message.includes("terminated") ||
		message.includes("socket") ||
		causeCode === "UND_ERR_SOCKET"
	);
}

export function streamErrorEvent(code: StreamErrorCode): string {
	return [
		streamDataPartEvent("data-stream-error", {
			code,
			message: FRIENDLY_STREAM_ERRORS[code],
		}),
		streamFinishEvent("error"),
		createUiMessageStreamDoneFrame(),
	].join("");
}

export function streamRequestErrorEvent(error: ChatTurnRequestError): string {
	return [
		streamDataPartEvent(
			"data-stream-error",
			stripUndefined({
				code: error.code,
				status: error.status,
				message: error.error,
				error: error.error,
				attachmentIds: error.attachmentIds,
				// Carries the per-attachment extraction facts for the
				// `attachment_extraction_pending` / `_failed` refusals, so the
				// composer can render a translated message instead of echoing
				// the server's English sentence.
				attachmentExtraction: error.attachmentExtraction,
				attachmentReadiness: error.attachmentReadiness,
			}),
		),
		streamFinishEvent("error"),
		createUiMessageStreamDoneFrame(),
	].join("");
}

function stripUndefined<T extends object>(value: T): T {
	return Object.fromEntries(
		Object.entries(value).filter(([, entry]) => entry !== undefined),
	) as T;
}
