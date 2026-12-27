type SyntheticToolCallIdFactory = () => string;

type StreamNormalizerState = {
	toolCallIds: Map<string, string>;
	/** The latest call at each array position and under each id, for `indexOfCall`. */
	calls: Map<string, { index: number; name: string }>;
	lastIndex: number;
	sawChoice?: boolean;
	sawFinish?: boolean;
	sawToolCall?: boolean;
	sawFailure?: boolean;
};

export function createOpenAICompatibleStreamNormalizingFetch(
	baseFetch: typeof fetch = fetch,
): typeof fetch {
	return async (input, init) => {
		const response = await baseFetch(input, init);
		if (!response.body) return response;
		if (!isEventStreamResponse(response)) {
			return normalizeOpenAICompatibleJsonResponse(response);
		}

		const state: StreamNormalizerState = {
			toolCallIds: new Map(),
			calls: new Map(),
			lastIndex: -1,
		};
		const normalizedBody = normalizeOpenAICompatibleEventStream(
			response.body,
			state,
			createSyntheticToolCallId,
		);

		return new Response(normalizedBody, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		});
	};
}

/**
 * A turn spans several fetch instances (a resume, a failover), and rows, the
 * ledger and stored pauses tell its calls apart by id, so a count would repeat.
 * 40 characters of letters, digits and `_`, which a provider's limit allows.
 */
function createSyntheticToolCallId(): string {
	return `call_compat_${crypto.randomUUID().replaceAll("-", "").slice(0, 28)}`;
}

async function normalizeOpenAICompatibleJsonResponse(
	response: Response,
): Promise<Response> {
	if (!isJsonResponse(response)) return response;

	let parsed: unknown;
	try {
		parsed = await response.clone().json();
	} catch {
		return response;
	}

	const normalized = normalizeChatCompletionUsage(
		normalizeJsonFinishReason(parsed),
	);
	if (normalized === parsed) return response;

	const headers = new Headers(response.headers);
	headers.delete("content-length");
	return new Response(JSON.stringify(normalized), {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

function isEventStreamResponse(response: Response): boolean {
	return (
		response.headers
			.get("content-type")
			?.toLowerCase()
			.includes("text/event-stream") ?? false
	);
}

function isJsonResponse(response: Response): boolean {
	return (
		response.headers.get("content-type")?.toLowerCase().includes("json") ??
		false
	);
}

function normalizeOpenAICompatibleEventStream(
	body: ReadableStream<Uint8Array>,
	state: StreamNormalizerState,
	createSyntheticId: SyntheticToolCallIdFactory,
): ReadableStream<Uint8Array> {
	const decoder = new TextDecoder();
	const encoder = new TextEncoder();
	let buffer = "";

	const textStream = body.pipeThrough(
		new TransformStream<Uint8Array, string>({
			transform(chunk, controller) {
				buffer += decoder.decode(chunk, { stream: true });
				enqueueCompleteServerSentEvents(controller, state, createSyntheticId);
			},
			flush(controller) {
				buffer += decoder.decode();
				if (buffer) {
					controller.enqueue(
						normalizeServerSentEvent(buffer, state, createSyntheticId),
					);
					buffer = "";
				}
			},
		}),
	);

	return textStream.pipeThrough(
		new TransformStream<string, Uint8Array>({
			transform(chunk, controller) {
				controller.enqueue(encoder.encode(chunk));
			},
		}),
	);

	function enqueueCompleteServerSentEvents(
		controller: TransformStreamDefaultController<string>,
		normalizerState: StreamNormalizerState,
		syntheticIdFactory: SyntheticToolCallIdFactory,
	): void {
		let boundary = findNextServerSentEventBoundary(buffer);
		while (boundary) {
			const rawEvent = buffer.slice(0, boundary.eventEnd);
			buffer = buffer.slice(boundary.nextEventStart);
			controller.enqueue(
				normalizeServerSentEvent(
					rawEvent + boundary.separator,
					normalizerState,
					syntheticIdFactory,
				),
			);
			boundary = findNextServerSentEventBoundary(buffer);
		}
	}
}

function findNextServerSentEventBoundary(
	value: string,
): { eventEnd: number; nextEventStart: number; separator: string } | null {
	const lfIndex = value.indexOf("\n\n");
	const crlfIndex = value.indexOf("\r\n\r\n");

	if (lfIndex === -1 && crlfIndex === -1) return null;
	if (crlfIndex !== -1 && (lfIndex === -1 || crlfIndex < lfIndex)) {
		return {
			eventEnd: crlfIndex,
			nextEventStart: crlfIndex + "\r\n\r\n".length,
			separator: "\r\n\r\n",
		};
	}

	return {
		eventEnd: lfIndex,
		nextEventStart: lfIndex + "\n\n".length,
		separator: "\n\n",
	};
}

function normalizeServerSentEvent(
	rawEvent: string,
	state: StreamNormalizerState,
	createSyntheticId: SyntheticToolCallIdFactory,
): string {
	const separator = rawEvent.endsWith("\r\n\r\n")
		? "\r\n\r\n"
		: rawEvent.endsWith("\n\n")
			? "\n\n"
			: "";
	const eventBody = separator ? rawEvent.slice(0, -separator.length) : rawEvent;
	const newline = eventBody.includes("\r\n") ? "\r\n" : "\n";
	const lines = eventBody.split(/\r?\n/);
	const dataLineIndexes = lines
		.map((line, index) => (line.startsWith("data:") ? index : -1))
		.filter((index) => index !== -1);

	if (dataLineIndexes.length !== 1) return rawEvent;

	const dataLineIndex = dataLineIndexes[0];
	const payload = lines[dataLineIndex].slice("data:".length).trimStart();
	if (payload === "[DONE]") {
		// Only a reply that closed properly is complete: after an error or a chunk
		// that could not be read, a reason of ours would let the SDK run its calls.
		const missingFinish =
			state.sawChoice && !state.sawFinish && !state.sawFailure
				? [
						{
							choices: [
								{
									index: 0,
									delta: {},
									finish_reason: state.sawToolCall ? "tool_calls" : "stop",
								},
							],
						},
					]
				: [];
		return `${formatSyntheticServerSentEvents(missingFinish, separator)}${rawEvent}`;
	}
	if (!payload) return rawEvent;

	let parsed: unknown;
	try {
		parsed = JSON.parse(payload);
	} catch {
		state.sawFailure = true;
		return rawEvent;
	}

	// The SDK reports a chunk with no choices as an error, too.
	if (
		!isRecord(parsed) ||
		parsed.error != null ||
		!Array.isArray(parsed.choices)
	)
		state.sawFailure = true;

	const normalized = normalizeChatCompletionChunk(
		normalizeStreamedFinishReason(parsed, state),
		state,
		createSyntheticId,
	);
	if (normalized === parsed) return rawEvent;

	lines[dataLineIndex] = `data: ${JSON.stringify(normalized)}`;
	return `${lines.join(newline)}${separator}`;
}

function normalizeChatCompletionChunk(
	value: unknown,
	state: StreamNormalizerState,
	createSyntheticId: SyntheticToolCallIdFactory,
): unknown {
	return normalizeChatCompletionUsage(
		normalizeChatCompletionChunkChoiceUsage(
			normalizeChatCompletionChunkToolCalls(value, state, createSyntheticId),
		),
	);
}

/**
 * The SDK correlates and buffers a call's deltas itself. It rejects an id that is
 * not a string and a delta without `function`, and a blank name that comes before
 * the real one makes it lose the arguments sent with it.
 */
function normalizeChatCompletionChunkToolCalls(
	value: unknown,
	state: StreamNormalizerState,
	createSyntheticId: SyntheticToolCallIdFactory,
): unknown {
	if (!isRecord(value) || !Array.isArray(value.choices)) return value;

	let changed = false;
	const choices = value.choices.map((choice, choicePosition) => {
		if (!isRecord(choice) || !isRecord(choice.delta)) return choice;
		const toolCalls = choice.delta.tool_calls;
		if (!Array.isArray(toolCalls)) return choice;

		const choiceIndex = idPart(choice.index, choicePosition);
		let choiceChanged = false;
		const normalizedToolCalls = toolCalls.flatMap(
			(toolCall, toolCallPosition) => {
				if (!isRecord(toolCall)) return toolCall;
				const place = `${choiceIndex}:${toolCallPosition}`;
				const index = indexOfCall(state, place, toolCall);
				const id = normalizeToolCallId(
					toolCall,
					state,
					`${choiceIndex}:${idPart(index, toolCallPosition)}`,
					createSyntheticId,
				);
				// Its id is remembered above. The SDK fails a call that never gets a name.
				if (isEmptyCallDelta(toolCall)) {
					choiceChanged = true;
					return [];
				}
				const functionDelta = toolCall.function ?? {};
				const blankName =
					isRecord(functionDelta) &&
					typeof functionDelta.name === "string" &&
					functionDelta.name.trim() === "";
				if (
					index === toolCall.index &&
					id === toolCall.id &&
					functionDelta === toolCall.function &&
					!blankName
				) {
					return toolCall;
				}

				choiceChanged = true;
				return {
					...toolCall,
					index,
					id,
					function: blankName
						? { ...functionDelta, name: null }
						: functionDelta,
				};
			},
		);

		if (!choiceChanged) return choice;
		changed = true;
		return {
			...choice,
			delta: { ...choice.delta, tool_calls: normalizedToolCalls },
		};
	});

	return changed ? { ...value, choices } : value;
}

/** No name and no arguments: it says nothing about a call. */
function isEmptyCallDelta(toolCall: unknown): boolean {
	if (!isRecord(toolCall)) return false;
	const fn = toolCall.function ?? {};
	if (!isRecord(fn)) return false;
	const name = typeof fn.name === "string" ? fn.name.trim() : fn.name;
	return !name && !fn.arguments;
}

/**
 * The SDK buffers a call until its name only by `index`, which not every provider
 * sends (Fireworks does not document it). Without one, a delta belongs to the call
 * of its id, else to the one open at its place in the array, or to a new one.
 */
function indexOfCall(
	state: StreamNormalizerState,
	place: string,
	toolCall: Record<string, unknown>,
): unknown {
	const fn = isRecord(toolCall.function) ? toolCall.function : {};
	const name = String(fn.name ?? "").trim();
	const args = String(fn.arguments ?? "").trim();
	const id = typeof toolCall.id === "string" ? toolCall.id : "";
	const open = state.calls.get(place);
	// An unnamed call takes what follows. A named one takes more arguments: under
	// its own name again, or with no name and no sign of another call.
	const continues =
		open &&
		(!open.name ||
			(name
				? name === open.name && args !== ""
				: !id || (args !== "" && !args.startsWith("{"))));
	const call =
		typeof toolCall.index === "number"
			? { index: toolCall.index, name: open?.name ?? "" }
			: (state.calls.get(`#${id}`) ??
				(continues ? open : { index: state.lastIndex + 1, name: "" }));
	call.name = name || call.name;
	state.lastIndex = Math.max(state.lastIndex, call.index);
	state.calls.set(place, call);
	if (id) state.calls.set(`#${id}`, call);
	return toolCall.index ?? call.index;
}

function normalizeChatCompletionChunkChoiceUsage(value: unknown): unknown {
	if (!isRecord(value) || !Array.isArray(value.choices)) return value;

	let liftedUsage: unknown;
	let changed = false;
	const choices = value.choices.map((choice) => {
		if (!isRecord(choice) || !isRecord(choice.usage)) return choice;

		liftedUsage = choice.usage;
		changed = true;
		const choiceWithoutUsage = { ...choice };
		delete choiceWithoutUsage.usage;
		return choiceWithoutUsage;
	});

	if (!changed) return value;
	return {
		...value,
		choices,
		usage: isRecord(value.usage) ? value.usage : liftedUsage,
	};
}

function normalizeChatCompletionUsage(value: unknown): unknown {
	if (!isRecord(value) || !isRecord(value.usage)) return value;
	const usage = value.usage;
	const cacheHitTokens = readFiniteNumber(
		usage.prompt_cache_hit_tokens ?? usage.promptCacheHitTokens,
	);
	if (cacheHitTokens === undefined) return value;

	const promptTokenDetails = isRecord(usage.prompt_tokens_details)
		? usage.prompt_tokens_details
		: {};
	if (readFiniteNumber(promptTokenDetails.cached_tokens) !== undefined) {
		return value;
	}

	return {
		...value,
		usage: {
			...usage,
			prompt_tokens_details: {
				...promptTokenDetails,
				cached_tokens: cacheHitTokens,
			},
		},
	};
}

function readFiniteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value)
		? value
		: undefined;
}

function normalizeToolCallId(
	toolCall: Record<string, unknown>,
	state: StreamNormalizerState,
	stateKey: string,
	createSyntheticId: SyntheticToolCallIdFactory,
): string {
	const existingId = toolCall.id;
	if (typeof existingId === "string") {
		state.toolCallIds.set(stateKey, existingId);
		return existingId;
	}

	let syntheticId = state.toolCallIds.get(stateKey);
	if (!syntheticId) {
		syntheticId = createSyntheticId();
		state.toolCallIds.set(stateKey, syntheticId);
	}
	return syntheticId;
}

function formatSyntheticServerSentEvents(
	chunks: unknown[],
	separator: string,
): string {
	return chunks
		.map((chunk) => `data: ${JSON.stringify(chunk)}${separator || "\n\n"}`)
		.join("");
}

function idPart(value: unknown, fallback: number): string {
	if (typeof value === "string" || typeof value === "number") {
		return String(value);
	}
	return String(fallback);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const KNOWN_FINISH_REASONS = new Set<unknown>([
	"stop",
	"length",
	"content_filter",
	"tool_calls",
	"function_call",
]);

/**
 * Documented for a reply the provider cut off (DeepSeek the first two, vLLM the
 * others). Its call may be half written, so it stays a reason the SDK does not
 * know, and no tool runs.
 */
const CUT_OFF_FINISH_REASONS = new Set<unknown>([
	"insufficient_system_resource",
	"aborted",
	"abort",
	"error",
	"repetition",
]);

/** Whether a call in a reply that ends with `reason` is taken as `tool_calls`. */
function mayMeanToolCalls(reason: unknown): boolean {
	return (
		!KNOWN_FINISH_REASONS.has(reason) && !CUT_OFF_FINISH_REASONS.has(reason)
	);
}

function holdsToolCall(message: unknown): message is { tool_calls: unknown[] } {
	return (
		isRecord(message) &&
		Array.isArray(message.tool_calls) &&
		message.tool_calls.length > 0
	);
}

/**
 * The SDK runs a tool only after `stop` or `tool_calls`, also when an error came
 * before it, so a reason that follows a failure is dropped. A provider that sends a
 * reason of its own after a call means the latter, unless it names a cut-off; an
 * empty one is no reason.
 */
function normalizeStreamedFinishReason(
	value: unknown,
	state: StreamNormalizerState,
): unknown {
	if (!isRecord(value) || !Array.isArray(value.choices)) return value;
	let changed = false;
	const choices = value.choices.map((choice) => {
		if (!isRecord(choice)) return choice;
		state.sawChoice = true;
		if (
			holdsToolCall(choice.delta) &&
			!choice.delta.tool_calls.every(isEmptyCallDelta)
		)
			state.sawToolCall = true;
		const reason = choice.finish_reason;
		if (reason === undefined || reason === null) return choice;
		if (reason === "" || state.sawFailure) {
			changed = true;
			return { ...choice, finish_reason: null };
		}
		state.sawFinish = true;
		if (!mayMeanToolCalls(reason) || !state.sawToolCall) return choice;
		changed = true;
		return { ...choice, finish_reason: "tool_calls" };
	});
	return changed ? { ...value, choices } : value;
}

/**
 * A whole JSON reply whose tool calls carry no reason the SDK knows: say so, or
 * the calls would not run. A text reply, and a cut-off one, is left as it is.
 */
function normalizeJsonFinishReason(value: unknown): unknown {
	if (!isRecord(value) || !Array.isArray(value.choices)) return value;
	let changed = false;
	const choices = value.choices.map((choice) => {
		if (
			!isRecord(choice) ||
			!mayMeanToolCalls(choice.finish_reason) ||
			!holdsToolCall(choice.message)
		)
			return choice;
		changed = true;
		return { ...choice, finish_reason: "tool_calls" };
	});
	return changed ? { ...value, choices } : value;
}
