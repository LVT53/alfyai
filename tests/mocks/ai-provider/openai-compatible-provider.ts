import { once } from "node:events";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
	AI_SMOKE_LATE_CARD_FINAL_ANSWER,
	AI_SMOKE_LATE_CARD_FINAL_DELAY_MS,
	AI_SMOKE_LATE_CARD_HELD_MARKER,
	AI_SMOKE_LATE_CARD_HOLD,
	AI_SMOKE_LATE_CARD_INTRO,
	AI_SMOKE_LATE_CARD_MARKDOWN,
	AI_SMOKE_LATE_CARD_MARKER,
	AI_SMOKE_LATE_CARD_PIECE_DELAY_MS,
	AI_SMOKE_LATE_CARD_TITLE,
	AI_SMOKE_LATE_CARD_WRITING_MS,
} from "../../fixtures/ai/late-card-scenario";
import {
	AI_SMOKE_CHANGE_PICTURE_FINAL_TEXT,
	AI_SMOKE_CHANGE_PICTURE_PROMPT,
	AI_SMOKE_EDIT_PHOTO_MARKER,
	AI_SMOKE_LATE_PICTURE_FINAL_TEXT,
	AI_SMOKE_LATE_PICTURE_INTRO,
	AI_SMOKE_LATE_PICTURE_MARKER,
	AI_SMOKE_LATE_PICTURE_PROMPT,
	AI_SMOKE_LATE_PICTURE_TITLE,
	AI_SMOKE_TRANSPARENT_PICTURE_MARKER,
	AI_SMOKE_TRANSPARENT_PICTURE_TITLE,
	changePictureIdFrom,
} from "../../fixtures/ai/late-picture-scenario";
import {
	AI_SMOKE_ABORT_DELAY_MS,
	AI_SMOKE_CANVAS_EDIT_FINAL_TEXT,
	AI_SMOKE_CANVAS_EDIT_MARKER,
	AI_SMOKE_CREATE_ARTIFACT_FINAL_TEXT,
	AI_SMOKE_CREATE_ARTIFACT_MARKDOWN,
	AI_SMOKE_CREATE_ARTIFACT_MARKER,
	AI_SMOKE_CREATE_ARTIFACT_TITLE,
	AI_SMOKE_EDIT_APP_FINAL_TEXT,
	AI_SMOKE_EDIT_APP_INSTRUCTION,
	AI_SMOKE_EDIT_APP_MARKER,
	AI_SMOKE_EDIT_ARTIFACT_FINAL_TEXT,
	AI_SMOKE_EDIT_ARTIFACT_MARKER,
	AI_SMOKE_EDIT_DOCUMENT_SLOWLY_FINAL_TEXT,
	AI_SMOKE_EDIT_DOCUMENT_SLOWLY_MARKER,
	AI_SMOKE_MAKE_IMAGE_BLOCKED_TEXT,
	AI_SMOKE_MAKE_IMAGE_FINAL_TEXT,
	AI_SMOKE_MAKE_IMAGE_MARKER,
	AI_SMOKE_MAKE_IMAGE_PROMPT,
	AI_SMOKE_MODEL_ID,
	AI_SMOKE_PLAIN_TEXT,
	AI_SMOKE_PROJECT_FILE_PROBE_PREFIX,
	AI_SMOKE_READ_PROJECT_FILE_FINAL_TEXT,
	AI_SMOKE_READ_PROJECT_FILE_MARKER,
	AI_SMOKE_READ_PROJECT_FILE_TOOL_NAME,
	AI_SMOKE_REASONING_TEXT,
	AI_SMOKE_REBUILT_APP_HTML,
	AI_SMOKE_REFUSE_SLOWLY_DELAY_MS,
	AI_SMOKE_REFUSE_SLOWLY_MARKER,
	AI_SMOKE_SCENARIOS,
	AI_SMOKE_SLOW_CHUNK_DELAY_MS,
	AI_SMOKE_STANDING_INSTRUCTION_MARKER,
	AI_SMOKE_STANDING_INSTRUCTION_TEXT,
	AI_SMOKE_STREAM_REASONING_TEXT,
	AI_SMOKE_STREAM_TEXT,
	AI_SMOKE_SUGGEST_INSTRUCTION_FINAL_TEXT,
	AI_SMOKE_SUGGEST_INSTRUCTION_TOOL_NAME,
	AI_SMOKE_TOOL_FINAL_TEXT,
	AI_SMOKE_TOOL_NAME,
	decodeCanvasEditScenarioPayload,
	decodeEditAppScenarioArtifactId,
	decodeEditArtifactScenarioPayload,
	decodeEditDocumentSlowlyPayload,
} from "../../fixtures/ai/openai-compatible-scenarios";
import { scriptedChatTurnReply } from "./chat-turn-scripts";
import {
	currentScenarioUserText,
	turnCompletionReply,
} from "./turn-completion-scripts";

const TOOL_CALL_ID = "call_fake_report_1";
const TOOL_CALL_INPUT = { title: "Deterministic fake report" };
const READ_PROJECT_FILE_CALL_ID = "call_fake_read_project_file_1";
const SUGGEST_INSTRUCTION_CALL_ID = "call_fake_suggest_instruction_1";
const SUGGEST_INSTRUCTION_CALL_INPUT = {
	text: AI_SMOKE_STANDING_INSTRUCTION_TEXT,
	scope: "personal",
};
const EDIT_ARTIFACT_CALL_ID = "call_fake_edit_artifact_1";
const SLOW_DOCUMENT_READ_CALL_ID = "call_fake_slow_document_read_1";
const SLOW_DOCUMENT_EDIT_CALL_ID = "call_fake_slow_document_edit_1";
const CANVAS_EDIT_CALL_ID = "call_fake_canvas_edit_1";
const CREATE_ARTIFACT_CALL_ID = "call_fake_create_artifact_1";
const EDIT_APP_CALL_ID = "call_fake_edit_app_1";

export interface CapturedOpenAICompatibleRequest {
	id: number;
	method: string;
	path: string;
	authorization?: string;
	scenario?: string;
	body?: unknown;
	aborted: boolean;
}

export interface OpenAICompatibleProviderHarness {
	readonly origin: string;
	readonly baseURL: string;
	start(): Promise<void>;
	stop(): Promise<void>;
	reset(): Promise<void>;
	requests(): CapturedOpenAICompatibleRequest[];
	/**
	 * Lets go of a hold: a reply whose script names it (`ScriptedChatTurnReply.hold`)
	 * waits, after the request is recorded, until the test calls this, and every reply
	 * that waits on the name goes on. A released hold stays open until `reset()`, so a
	 * request that names it later goes straight through. `reset()` and `stop()` let go
	 * of every hold, so a failed test cannot leave a reply open (or hold `stop()` up:
	 * the server waits for its open replies).
	 */
	release(name: string): void;
}

export interface OpenAICompatibleProviderHarnessOptions {
	host?: string;
	port?: number;
}

const CORS_HEADERS = {
	"Access-Control-Allow-Headers": "authorization, content-type",
	"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
	"Access-Control-Allow-Origin": "*",
} as const;

const STREAM_HEADERS = {
	...CORS_HEADERS,
	"Cache-Control": "no-cache",
	Connection: "keep-alive",
	"Content-Type": "text/event-stream; charset=utf-8",
} as const;

function isJsonObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasToolResultMessage(body: Record<string, unknown>): boolean {
	const messages = body.messages;
	return (
		Array.isArray(messages) &&
		messages.some(
			(message) =>
				isJsonObject(message) &&
				message.role === "tool" &&
				typeof message.tool_call_id === "string",
		)
	);
}

/**
 * Whether the request answers THIS call in THIS turn: its tool result comes
 * after the turn's own message (the bundle that carries "## Current User
 * Message"). A later turn's request may carry an earlier turn's tool results,
 * which come before its own message, so it is never taken for an answer.
 */
function hasToolResultFor(
	body: Record<string, unknown>,
	callId: string,
): boolean {
	const messages = Array.isArray(body.messages) ? body.messages : [];
	let turnStart = -1;
	let answer = -1;
	messages.forEach((message, index) => {
		if (!isJsonObject(message)) return;
		if (
			message.role === "user" &&
			JSON.stringify(message.content ?? "").includes("## Current User Message")
		) {
			turnStart = index;
		}
		if (message.role === "tool" && message.tool_call_id === callId) {
			answer = index;
		}
	});
	return answer > turnStart;
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function toEventLine(body: unknown): string {
	return `data: ${typeof body === "string" ? body : JSON.stringify(body)}\n\n`;
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			...CORS_HEADERS,
			"Content-Type": "application/json; charset=utf-8",
		},
	});
}

function noContentResponse(): Response {
	return new Response(null, {
		status: 204,
		headers: CORS_HEADERS,
	});
}

async function readRequestBody(request: IncomingMessage): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) {
		chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
	}
	return Buffer.concat(chunks).toString("utf8");
}

function toRequestHeaders(request: IncomingMessage): Headers {
	const headers = new Headers();
	for (let index = 0; index < request.rawHeaders.length; index += 2) {
		const name = request.rawHeaders[index];
		const value = request.rawHeaders[index + 1];
		if (name && value !== undefined) {
			headers.append(name, value);
		}
	}
	return headers;
}

async function writeResponse(
	serverResponse: ServerResponse,
	response: Response,
): Promise<void> {
	serverResponse.writeHead(
		response.status,
		Object.fromEntries(response.headers.entries()),
	);

	if (!response.body) {
		serverResponse.end();
		return;
	}

	try {
		for await (const chunk of response.body) {
			if (!serverResponse.write(Buffer.from(chunk))) {
				await once(serverResponse, "drain");
			}
		}
		serverResponse.end();
	} catch (error) {
		if (!serverResponse.destroyed) {
			serverResponse.destroy(error instanceof Error ? error : undefined);
		}
	}
}

function streamResponse(frames: unknown[]): Response {
	return new Response(
		`${frames.map(toEventLine).join("")}${toEventLine("[DONE]")}`,
		{
			status: 200,
			headers: STREAM_HEADERS,
		},
	);
}

function slowStreamResponse(signal: AbortSignal): Response {
	const encoder = new TextEncoder();
	const chunkBase = {
		id: "chatcmpl_fake_slow_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_006,
		model: AI_SMOKE_MODEL_ID,
	};

	const stream = new ReadableStream<Uint8Array>({
		start: async (controller) => {
			const onAbort = () => {
				controller.error(
					signal.reason instanceof DOMException
						? signal.reason
						: new DOMException("The operation was aborted.", "AbortError"),
				);
			};
			signal.addEventListener("abort", onAbort, { once: true });

			const writeChunk = (frame: unknown) => {
				controller.enqueue(encoder.encode(toEventLine(frame)));
			};

			try {
				await delay(AI_SMOKE_SLOW_CHUNK_DELAY_MS);
				writeChunk({
					...chunkBase,
					choices: [
						{
							index: 0,
							delta: { role: "assistant" },
							finish_reason: null,
						},
					],
				});
				await delay(AI_SMOKE_SLOW_CHUNK_DELAY_MS);
				writeChunk({
					...chunkBase,
					choices: [
						{
							index: 0,
							delta: { content: AI_SMOKE_STREAM_TEXT },
							finish_reason: null,
						},
					],
				});
				writeChunk({
					...chunkBase,
					choices: [
						{
							index: 0,
							delta: {},
							finish_reason: "stop",
						},
					],
				});
				controller.enqueue(encoder.encode(toEventLine("[DONE]")));
				controller.close();
			} catch (error) {
				controller.error(error);
			}
		},
	});

	return new Response(stream, {
		status: 200,
		headers: STREAM_HEADERS,
	});
}

function timeoutAbortStreamResponse(
	captured: CapturedOpenAICompatibleRequest,
	signal: AbortSignal,
): Response {
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		start: (controller) => {
			const markAbort = () => {
				captured.aborted = true;
				controller.error(
					signal.reason instanceof DOMException
						? signal.reason
						: new DOMException("The operation was aborted.", "AbortError"),
				);
			};
			signal.addEventListener("abort", markAbort, { once: true });
			controller.enqueue(
				encoder.encode(": fake provider holding stream open\\n\\n"),
			);
			setTimeout(() => {
				if (!captured.aborted) {
					controller.enqueue(
						encoder.encode(": still waiting for client abort\\n\\n"),
					);
				}
			}, AI_SMOKE_ABORT_DELAY_MS).unref?.();
		},
	});

	return new Response(stream, {
		status: 200,
		headers: STREAM_HEADERS,
	});
}

function buildTextStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_002,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { role: "assistant" },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_STREAM_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
		},
		// include_usage: a separate terminal usage chunk follows the text finish.
		{
			...chunkBase,
			choices: [],
			usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 },
		},
	]);
}

function buildReasoningStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_reasoning_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_003,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { reasoning_content: AI_SMOKE_STREAM_REASONING_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_STREAM_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "stop",
				},
			],
			usage: {
				prompt_tokens: 12,
				completion_tokens: 5,
				total_tokens: 17,
			},
		},
	]);
}

function buildToolCallStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_tool_call_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_004,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: TOOL_CALL_ID,
								type: "function",
								function: {
									name: AI_SMOKE_TOOL_NAME,
									arguments: JSON.stringify(TOOL_CALL_INPUT),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "tool_calls",
				},
			],
			usage: {
				prompt_tokens: 11,
				completion_tokens: 7,
				total_tokens: 18,
			},
		},
	]);
}

function buildToolCallWithoutIdStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_tool_call_without_id_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_004,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								type: "function",
								function: {
									name: AI_SMOKE_TOOL_NAME,
									arguments: JSON.stringify(TOOL_CALL_INPUT),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "tool_calls",
				},
			],
			usage: {
				prompt_tokens: 11,
				completion_tokens: 7,
				total_tokens: 18,
			},
		},
	]);
}

/**
 * The standing-instruction scenario: the model calls the app's real
 * `suggest_instruction` tool, the app executes it against the real registry
 * (and so records the offer on the turn), and the follow-up request — the one
 * carrying the tool result — answers in text.
 *
 * Requested by the message text rather than a header, because the app path has
 * no way to send one (see the marker's comment in the fixtures).
 */
function bodyAsksForStandingInstruction(body: unknown): boolean {
	return thisTurnUserText(body).includes(AI_SMOKE_STANDING_INSTRUCTION_MARKER);
}

function buildSuggestInstructionToolCallStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_suggest_instruction_call_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_006,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: SUGGEST_INSTRUCTION_CALL_ID,
								type: "function",
								function: {
									name: AI_SMOKE_SUGGEST_INSTRUCTION_TOOL_NAME,
									arguments: JSON.stringify(SUGGEST_INSTRUCTION_CALL_INPUT),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "tool_calls",
				},
			],
			usage: {
				prompt_tokens: 11,
				completion_tokens: 7,
				total_tokens: 18,
			},
		},
	]);
}

function buildSuggestInstructionFinalStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_suggest_instruction_final_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_007,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_SUGGEST_INSTRUCTION_FINAL_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "stop",
				},
			],
			usage: {
				prompt_tokens: 21,
				completion_tokens: 9,
				total_tokens: 30,
			},
		},
	]);
}

/**
 * T8 live: a real `edit_artifact` call against a Document the test seeded
 * directly (never through this fake model — `read_artifact`'s snapshot-write
 * is exercised by that direct setup call, not scripted here). The message
 * itself carries the exact block ids/hash the test's setup already resolved
 * (see the marker's own comment in the fixtures) — this scenario just reads
 * them back out and forwards them verbatim as the tool call's arguments.
 */
function bodyAsksForEditArtifact(body: unknown): boolean {
	return thisTurnUserText(body).includes(AI_SMOKE_EDIT_ARTIFACT_MARKER);
}

function findEditArtifactPayload(body: unknown) {
	return decodeEditArtifactScenarioPayload(thisTurnUserText(body));
}

function buildEditArtifactToolCallStreamResponse(
	payload: NonNullable<ReturnType<typeof findEditArtifactPayload>>,
): Response {
	const chunkBase = {
		id: "chatcmpl_fake_edit_artifact_call_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_009,
		model: AI_SMOKE_MODEL_ID,
	};
	const args = {
		artifactId: payload.artifactId,
		summary: "Scripted edit",
		patches: [
			{
				op: "replaceBlock",
				blockId: payload.applyBlockId,
				baseHash: payload.applyBaseHash,
				text: "Book the hotel by Friday.",
			},
			{
				op: "replaceBlock",
				blockId: payload.refuseBlockId,
				// Deliberately wrong: this op is refused as block_changed —
				// the fake model has no way to know the real hash, which is
				// exactly the point (a hash it never read must never apply).
				baseHash:
					payload.secondBaseHash ?? "stale-hash-the-model-never-actually-read",
				text: payload.secondBaseHash
					? "Book the flight on Monday."
					: "This should never land.",
			},
		],
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: EDIT_ARTIFACT_CALL_ID,
								type: "function",
								function: {
									name: "edit_artifact",
									arguments: JSON.stringify(args),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		},
	]);
}

function buildEditArtifactFinalStreamResponse(appliedBoth = false): Response {
	const chunkBase = {
		id: "chatcmpl_fake_edit_artifact_final_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_010,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						content: appliedBoth
							? "Applied changes to both blocks."
							: AI_SMOKE_EDIT_ARTIFACT_FINAL_TEXT,
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 },
		},
	]);
}

/**
 * F6 (ruling 77): the slow document turn (see the marker's comment in the fixtures).
 * Three requests of one turn, told apart by what the last message is: none (read the
 * document), the read's result (wait, then the patch), the patch's result (say so).
 */
function toolResultCallId(body: unknown): string | null {
	if (!isJsonObject(body) || !Array.isArray(body.messages)) return null;
	const last = body.messages.at(-1);
	return isJsonObject(last) &&
		last.role === "tool" &&
		typeof last.tool_call_id === "string"
		? last.tool_call_id
		: null;
}

function buildSingleToolCallStreamResponse(
	callId: string,
	name: string,
	args: unknown,
): Response {
	const chunkBase = {
		id: `chatcmpl_fake_${callId}`,
		object: "chat.completion.chunk",
		created: 1_700_000_013,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: callId,
								type: "function",
								function: { name, arguments: JSON.stringify(args) },
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		},
	]);
}

function buildSlowDocumentFinalStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_slow_document_final",
		object: "chat.completion.chunk",
		created: 1_700_000_014,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_EDIT_DOCUMENT_SLOWLY_FINAL_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 },
		},
	]);
}

/**
 * Slice 3 T6: a real `edit_artifact` call on a board. The scenario belongs to THIS
 * turn's own message, never to anything the request merely carries. The app does
 * not send the conversation as messages: it sends ONE user message, a context
 * bundle whose sections hold the task's objective, retrieved evidence (the
 * finished tasks of the user's OTHER conversations, their request text included:
 * a board test's marker and payload turn up in the next spec's bundle) and, last
 * of them, "## Current User Message". Reading the marker anywhere in that message
 * hijacked every scripted turn that ran after a board test, so it is read from
 * the current message's section alone (a request without a bundle has only the
 * message). And "the answer to the tool result" is a request whose last message IS
 * a tool result, not any request that has one somewhere behind it.
 */
const CURRENT_USER_MESSAGE_HEADING = "## Current User Message\n";

function lastUserMessageText(body: unknown): string | null {
	if (!isJsonObject(body) || !Array.isArray(body.messages)) return null;
	const last = body.messages
		.filter((message) => isJsonObject(message) && message.role === "user")
		.at(-1);
	if (!isJsonObject(last)) return null;
	const { content } = last;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return null;
	return content
		.map((part) =>
			isJsonObject(part) && typeof part.text === "string" ? part.text : "",
		)
		.join("\n");
}

/**
 * Everything the user said in THIS turn: the turn's own message (its section of
 * the bundle) and any user message the app adds after it, such as its look at a
 * picture a tool made. Never the system prompt, the memory or earlier turns: a
 * worker's user profile and history carry other specs' markers and payloads.
 */
function thisTurnUserText(body: unknown): string {
	if (!isJsonObject(body) || !Array.isArray(body.messages)) return "";
	const users = body.messages.filter(
		(message) => isJsonObject(message) && message.role === "user",
	);
	let start = users.length - 1;
	for (let i = users.length - 1; i >= 0; i--) {
		const message = users[i];
		if (
			isJsonObject(message) &&
			JSON.stringify(message.content ?? "").includes(
				CURRENT_USER_MESSAGE_HEADING.trim(),
			)
		) {
			start = i;
			break;
		}
	}
	const parts: string[] = [];
	for (let i = Math.max(start, 0); i < users.length; i++) {
		const message = users[i];
		if (!isJsonObject(message)) continue;
		const { content } = message;
		const text =
			typeof content === "string"
				? content
				: Array.isArray(content)
					? content
							.map((part) =>
								isJsonObject(part) && typeof part.text === "string"
									? part.text
									: "",
							)
							.join("\n")
					: "";
		parts.push(i === start ? sliceCurrentTurn(text) : text);
	}
	return parts.join("\n");
}

function sliceCurrentTurn(text: string): string {
	const start = text.lastIndexOf(CURRENT_USER_MESSAGE_HEADING);
	if (start === -1) return text;
	const section = text.slice(start + CURRENT_USER_MESSAGE_HEADING.length);
	const end = section.indexOf("\n\n## ");
	return end === -1 ? section : section.slice(0, end);
}

function currentTurnText(body: unknown): string | null {
	return currentScenarioUserText(body);
}

function bodyAsksForCanvasEdit(body: unknown): boolean {
	return currentTurnText(body)?.includes(AI_SMOKE_CANVAS_EDIT_MARKER) === true;
}

function selectedPhotoResize(body: unknown) {
	if (currentTurnText(body)?.trim() !== "make it smaller") return null;
	const raw = lastUserMessageText(body)?.match(
		/The user selected this board and these block IDs \(an empty list means the whole board\): (\{[^\n]*\})\./,
	)?.[1];
	if (!raw) return null;
	const { artifactId, blockIds } = JSON.parse(raw) as {
		artifactId: string;
		blockIds: string[];
	};
	if (blockIds.length !== 1) return null;
	return {
		artifactId,
		summary: "Made the photo smaller",
		ops: [{ op: "update_node", id: blockIds[0], data: {}, photoWidth: 240 }],
	};
}

function lastMessageIsToolResult(body: unknown): boolean {
	if (!isJsonObject(body) || !Array.isArray(body.messages)) return false;
	const last = body.messages.at(-1);
	return isJsonObject(last) && last.role === "tool";
}

function buildCanvasEditToolCallStreamResponse(
	payload: NonNullable<ReturnType<typeof decodeCanvasEditScenarioPayload>>,
): Response {
	const chunkBase = {
		id: "chatcmpl_fake_canvas_edit_call_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_011,
		model: AI_SMOKE_MODEL_ID,
	};
	const args = {
		artifactId: payload.artifactId,
		summary: payload.summary,
		ops: payload.ops,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: CANVAS_EDIT_CALL_ID,
								type: "function",
								function: {
									name: "edit_artifact",
									arguments: JSON.stringify(args),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		},
	]);
}

function buildCanvasEditFinalStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_canvas_edit_final_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_012,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_CANVAS_EDIT_FINAL_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 },
		},
	]);
}

/**
 * F2 (ruling 77): a real `edit_artifact` call on an App, and the App generator's
 * own request, which the handler's rebuild sends to this same fake. The chat turn
 * is told by the marker in the LAST user message; the generator by the App
 * contract's system prompt and the scripted instruction in its one user message.
 */
function bodyAsksForEditApp(body: unknown): boolean {
	return currentTurnText(body)?.includes(AI_SMOKE_EDIT_APP_MARKER) === true;
}

function bodyIsTheAppGenerator(body: unknown): boolean {
	if (!isJsonObject(body) || !Array.isArray(body.messages)) return false;
	const system = body.messages.find(
		(message) => isJsonObject(message) && message.role === "system",
	);
	const systemText =
		isJsonObject(system) && typeof system.content === "string"
			? system.content
			: "";
	return (
		systemText.startsWith(
			"You write small, self-contained interactive web apps",
		) &&
		(lastUserMessageText(body) ?? "").includes(AI_SMOKE_EDIT_APP_INSTRUCTION)
	);
}

function buildAppGeneratorStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_app_generator_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_013,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						content: `\`\`\`html\n${AI_SMOKE_REBUILT_APP_HTML}\n\`\`\``,
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			usage: { prompt_tokens: 31, completion_tokens: 40, total_tokens: 71 },
		},
	]);
}

function buildEditAppToolCallStreamResponse(artifactId: string): Response {
	const chunkBase = {
		id: "chatcmpl_fake_edit_app_call_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_011,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: EDIT_APP_CALL_ID,
								type: "function",
								function: {
									name: "edit_artifact",
									arguments: JSON.stringify({
										artifactId,
										instruction: AI_SMOKE_EDIT_APP_INSTRUCTION,
									}),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		},
	]);
}

function buildEditAppFinalStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_edit_app_final_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_012,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_EDIT_APP_FINAL_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 },
		},
	]);
}

/**
 * The in-chat card (Feature 2, the cross-kind task): a real `create_artifact`
 * call, scripted with a fixed title/body — unlike T8 live's `edit_artifact`,
 * nothing here depends on ids or hashes the test's own setup resolved first.
 */
function bodyAsksForCreateArtifact(body: unknown): boolean {
	return thisTurnUserText(body).includes(AI_SMOKE_CREATE_ARTIFACT_MARKER);
}

function buildCreateArtifactToolCallStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_create_artifact_call_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_011,
		model: AI_SMOKE_MODEL_ID,
	};
	const args = {
		artifactType: "document",
		title: AI_SMOKE_CREATE_ARTIFACT_TITLE,
		body: AI_SMOKE_CREATE_ARTIFACT_MARKDOWN,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: CREATE_ARTIFACT_CALL_ID,
								type: "function",
								function: {
									name: "create_artifact",
									arguments: JSON.stringify(args),
								},
							},
						],
					},
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		},
	]);
}

function buildCreateArtifactFinalStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_create_artifact_final_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_012,
		model: AI_SMOKE_MODEL_ID,
	};
	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_CREATE_ARTIFACT_FINAL_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 },
		},
	]);
}

/**
 * F16: the card that arrives late. The first request streams a few sentences, goes
 * quiet while the model "writes the document", then makes the `create_artifact` call;
 * the request that carries the tool result streams the closing sentence after a pause.
 */
function bodyAsksForLateCard(body: unknown): boolean {
	// This turn's own message, never what the request merely carries: the bundle's
	// evidence holds the user's other finished tasks with their request text, so
	// the next spec on the worker (artifact-chat-card) was answered as a late card.
	return currentTurnText(body)?.includes(AI_SMOKE_LATE_CARD_MARKER) === true;
}

/** What a late scenario says and calls: the late card's by default. */
type LateTurnScript = {
	id: string;
	intro: readonly string[];
	writingMs: number;
	call: { id: string; name: string; args: Record<string, unknown> };
	finalText: string;
};

const LATE_CARD_SCRIPT: LateTurnScript = {
	id: "late_card",
	intro: AI_SMOKE_LATE_CARD_INTRO,
	writingMs: AI_SMOKE_LATE_CARD_WRITING_MS,
	call: {
		id: CREATE_ARTIFACT_CALL_ID,
		name: "create_artifact",
		args: {
			artifactType: "document",
			title: AI_SMOKE_LATE_CARD_TITLE,
			body: AI_SMOKE_LATE_CARD_MARKDOWN,
		},
	},
	finalText: AI_SMOKE_LATE_CARD_FINAL_ANSWER,
};

/**
 * Plan 2b T2: the picture card's late turn (a few sentences, then `make_image`),
 * and a change of an Image named in the message, so a card has a Before.
 */
function latePictureScript(
	body: Record<string, unknown>,
): LateTurnScript | null {
	// The request that carries the tool result may end in the app's own look at
	// the picture, so its marker is read from the whole body then (as make_image's).
	const text =
		hasToolResultFor(body, "call_fake_change_picture") ||
		hasToolResultFor(body, "call_fake_edit_photo") ||
		hasToolResultFor(body, "call_fake_cut_out") ||
		hasToolResultFor(body, "call_fake_late_picture")
			? thisTurnUserText(body)
			: (currentTurnText(body) ?? "");
	if (text.includes(AI_SMOKE_EDIT_PHOTO_MARKER)) {
		return {
			id: "edit_photo",
			intro: ["Changing only the lighthouse. "],
			writingMs: 200,
			call: {
				id: "call_fake_edit_photo",
				name: "make_image",
				args: {
					prompt: AI_SMOKE_CHANGE_PICTURE_PROMPT,
					pictures: ["1"],
					summary: "Made the lighthouse blue",
				},
			},
			finalText: AI_SMOKE_CHANGE_PICTURE_FINAL_TEXT,
		};
	}
	if (text.includes(AI_SMOKE_TRANSPARENT_PICTURE_MARKER)) {
		return {
			id: "cut_out",
			intro: AI_SMOKE_LATE_PICTURE_INTRO,
			writingMs: 300,
			call: {
				id: "call_fake_cut_out",
				name: "make_image",
				args: {
					prompt: AI_SMOKE_LATE_PICTURE_PROMPT,
					title: AI_SMOKE_TRANSPARENT_PICTURE_TITLE,
					transparent: true,
				},
			},
			finalText: AI_SMOKE_LATE_PICTURE_FINAL_TEXT,
		};
	}
	const imageId = changePictureIdFrom(text);
	if (imageId) {
		return {
			id: "change_picture",
			intro: ["Changing only the lighthouse. "],
			writingMs: 200,
			call: {
				id: "call_fake_change_picture",
				name: "make_image",
				args: {
					prompt: AI_SMOKE_CHANGE_PICTURE_PROMPT,
					pictures: [imageId],
					summary: "Made the lighthouse blue",
				},
			},
			finalText: AI_SMOKE_CHANGE_PICTURE_FINAL_TEXT,
		};
	}
	if (text.includes(AI_SMOKE_LATE_PICTURE_MARKER)) {
		return {
			id: "late_picture",
			intro: AI_SMOKE_LATE_PICTURE_INTRO,
			writingMs: 300,
			call: {
				id: "call_fake_late_picture",
				name: "make_image",
				args: {
					prompt: AI_SMOKE_LATE_PICTURE_PROMPT,
					title: AI_SMOKE_LATE_PICTURE_TITLE,
				},
			},
			finalText: AI_SMOKE_LATE_PICTURE_FINAL_TEXT,
		};
	}
	return null;
}

function lateCardStreamResponse(
	phase: "call" | "final",
	signal: AbortSignal,
	script: LateTurnScript = LATE_CARD_SCRIPT,
): Response {
	const encoder = new TextEncoder();
	const chunkBase = {
		id: `chatcmpl_fake_${script.id}_${phase}`,
		object: "chat.completion.chunk",
		created: 1_700_000_013,
		model: AI_SMOKE_MODEL_ID,
	};
	const stream = new ReadableStream<Uint8Array>({
		start: async (controller) => {
			signal.addEventListener(
				"abort",
				() =>
					controller.error(
						signal.reason instanceof DOMException
							? signal.reason
							: new DOMException("The operation was aborted.", "AbortError"),
					),
				{ once: true },
			);
			const write = (frame: unknown) =>
				controller.enqueue(encoder.encode(toEventLine(frame)));
			const text = (content: string) =>
				write({
					...chunkBase,
					choices: [{ index: 0, delta: { content }, finish_reason: null }],
				});
			try {
				write({
					...chunkBase,
					choices: [
						{ index: 0, delta: { role: "assistant" }, finish_reason: null },
					],
				});
				if (phase === "call") {
					for (const piece of script.intro) {
						await delay(AI_SMOKE_LATE_CARD_PIECE_DELAY_MS);
						text(piece);
					}
					await delay(script.writingMs);
					write({
						...chunkBase,
						choices: [
							{
								index: 0,
								delta: {
									tool_calls: [
										{
											index: 0,
											id: script.call.id,
											type: "function",
											function: {
												name: script.call.name,
												arguments: JSON.stringify(script.call.args),
											},
										},
									],
								},
								finish_reason: null,
							},
						],
					});
					write({
						...chunkBase,
						choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					});
				} else {
					await delay(AI_SMOKE_LATE_CARD_FINAL_DELAY_MS);
					// A new paragraph, as a model starts its answer after a tool.
					text(`\n\n${script.finalText}`);
					write({
						...chunkBase,
						choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
						usage: {
							prompt_tokens: 21,
							completion_tokens: 9,
							total_tokens: 30,
						},
					});
				}
				controller.enqueue(encoder.encode(toEventLine("[DONE]")));
				controller.close();
			} catch (error) {
				controller.error(error);
			}
		},
	});
	return new Response(stream, { status: 200, headers: STREAM_HEADERS });
}

/**
 * The read-a-project-file scenario: the model reads a file it found in the
 * prompt's project file list — never a name the user typed — with the app's
 * real `read_generated_file` tool, and the follow-up request, the one carrying
 * the tool result, answers in text. A prompt with no probe file in it gets plain
 * text, so a spec that expected the read fails on its own assertions instead of
 * hanging.
 */
function bodyAsksToReadProjectFile(body: unknown): boolean {
	return thisTurnUserText(body).includes(AI_SMOKE_READ_PROJECT_FILE_MARKER);
}

const PROJECT_FILE_PROBE_NAME_RE = new RegExp(
	`${AI_SMOKE_PROJECT_FILE_PROBE_PREFIX}[0-9a-f]{8}\\.txt`,
);

// The one deliberate read of the whole request: the probe file's name reaches
// the model through the prompt's "Project Files" listing, not through the user's
// message. The marker (which asks for this scenario) is still this turn's only.
function findProjectFileProbeName(body: unknown): string | null {
	return JSON.stringify(body).match(PROJECT_FILE_PROBE_NAME_RE)?.[0] ?? null;
}

function buildReadProjectFileStreamResponse(
	body: Record<string, unknown>,
): Response {
	const chunkBase = {
		id: "chatcmpl_fake_read_project_file_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_008,
		model: AI_SMOKE_MODEL_ID,
	};
	const answeredWithToolResult = hasToolResultMessage(body);
	const filename = answeredWithToolResult
		? null
		: findProjectFileProbeName(body);
	if (!answeredWithToolResult && !filename) return buildTextStreamResponse();
	// One delta, then the finish frame with usage — the shape every scripted
	// response here takes.
	const delta = filename
		? {
				tool_calls: [
					{
						index: 0,
						id: READ_PROJECT_FILE_CALL_ID,
						type: "function",
						function: {
							name: AI_SMOKE_READ_PROJECT_FILE_TOOL_NAME,
							arguments: JSON.stringify({ filename }),
						},
					},
				],
			}
		: { content: AI_SMOKE_READ_PROJECT_FILE_FINAL_TEXT };
	return streamResponse([
		{
			...chunkBase,
			choices: [{ index: 0, delta, finish_reason: null }],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: filename ? "tool_calls" : "stop",
				},
			],
			usage: { prompt_tokens: 15, completion_tokens: 6, total_tokens: 21 },
		},
	]);
}

const MAKE_IMAGE_CALL_ID = "call_fake_make_image";

/** Whether make_image's result in this request says the filter blocked the picture. */
function makeImageWasBlocked(body: Record<string, unknown>): boolean {
	const messages = Array.isArray(body.messages) ? body.messages : [];
	return messages.some(
		(message) =>
			isJsonObject(message) &&
			message.role === "tool" &&
			message.tool_call_id === MAKE_IMAGE_CALL_ID &&
			JSON.stringify(message.content ?? "").includes("image_blocked"),
	);
}

function buildMakeImageStreamResponse(body: Record<string, unknown>): Response {
	if (hasToolResultMessage(body)) {
		const chunkBase = {
			id: "chatcmpl_fake_make_image_final",
			object: "chat.completion.chunk",
			created: 1_700_000_015,
			model: AI_SMOKE_MODEL_ID,
		};
		return streamResponse([
			{
				...chunkBase,
				choices: [
					{
						index: 0,
						delta: {
							content: makeImageWasBlocked(body)
								? AI_SMOKE_MAKE_IMAGE_BLOCKED_TEXT
								: AI_SMOKE_MAKE_IMAGE_FINAL_TEXT,
						},
						finish_reason: null,
					},
				],
			},
			{
				...chunkBase,
				choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
				usage: { prompt_tokens: 21, completion_tokens: 6, total_tokens: 27 },
			},
		]);
	}
	return buildSingleToolCallStreamResponse(MAKE_IMAGE_CALL_ID, "make_image", {
		prompt: AI_SMOKE_MAKE_IMAGE_PROMPT,
		title: "Lighthouse",
	});
}

function buildToolFinalStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_tool_final_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_005,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { content: AI_SMOKE_TOOL_FINAL_TEXT },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "stop",
				},
			],
			usage: {
				prompt_tokens: 13,
				completion_tokens: 5,
				total_tokens: 18,
			},
		},
	]);
}

function buildEmptyStreamResponse(): Response {
	const chunkBase = {
		id: "chatcmpl_fake_empty_stream",
		object: "chat.completion.chunk",
		created: 1_700_000_007,
		model: AI_SMOKE_MODEL_ID,
	};

	return streamResponse([
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: { role: "assistant" },
					finish_reason: null,
				},
			],
		},
		{
			...chunkBase,
			choices: [
				{
					index: 0,
					delta: {},
					finish_reason: "stop",
				},
			],
			usage: {
				prompt_tokens: 10,
				completion_tokens: 0,
				total_tokens: 10,
			},
		},
	]);
}

export function createOpenAICompatibleProviderHarness(
	options: OpenAICompatibleProviderHarnessOptions = {},
): OpenAICompatibleProviderHarness {
	const host = options.host ?? "127.0.0.1";
	const port = options.port;
	let origin = "";
	let active = false;
	let nextRequestId = 1;
	const requests: CapturedOpenAICompatibleRequest[] = [];
	let server: ReturnType<typeof createServer> | null = null;

	// Replies that wait for the test (`ScriptedChatTurnReply.hold`), by name.
	const holds = new Map<
		string,
		{ open: boolean; waiting: Array<() => void> }
	>();

	function holdNamed(name: string) {
		let hold = holds.get(name);
		if (!hold) {
			hold = { open: false, waiting: [] };
			holds.set(name, hold);
		}
		return hold;
	}

	/** Settles when the hold is released, or when the app gives the request up. */
	function waitForRelease(name: string, signal?: AbortSignal): Promise<void> {
		const hold = holdNamed(name);
		if (hold.open || signal?.aborted) return Promise.resolve();
		return new Promise((resolve) => {
			const goOn = () => {
				signal?.removeEventListener("abort", goOn);
				resolve();
			};
			hold.waiting.push(goOn);
			signal?.addEventListener("abort", goOn, { once: true });
		});
	}

	function release(name: string): void {
		const hold = holdNamed(name);
		hold.open = true;
		for (const goOn of hold.waiting.splice(0)) goOn();
	}

	/** Lets every reply that waits go, and closes the holds again. */
	function letGoOfEveryHold(): void {
		for (const name of [...holds.keys()]) release(name);
		holds.clear();
	}

	async function handleRequest(request: Request): Promise<Response> {
		if (!origin) {
			return jsonResponse({ error: "Fake provider is not running" }, 503);
		}

		if (request.signal?.aborted) {
			throw (
				request.signal.reason ??
				new DOMException("The operation was aborted.", "AbortError")
			);
		}

		const requestUrl = new URL(request.url);
		const method = request.method.toUpperCase();
		const path = requestUrl.pathname;
		const scenario = request.headers.get("x-ai-smoke-scenario") ?? undefined;
		const rawBody = request.body ? await request.text() : "";
		let body: unknown;
		if (rawBody) {
			body = JSON.parse(rawBody);
		}

		const captureRequest = (): CapturedOpenAICompatibleRequest => {
			const captured: CapturedOpenAICompatibleRequest = {
				id: nextRequestId++,
				method,
				path,
				authorization: request.headers.get("authorization")
					? "Bearer [redacted]"
					: undefined,
				scenario,
				body,
				aborted: false,
			};
			if (request.signal) {
				request.signal.addEventListener(
					"abort",
					() => {
						captured.aborted = true;
					},
					{ once: true },
				);
			}
			requests.push(captured);
			return captured;
		};

		if (method === "OPTIONS") {
			return noContentResponse();
		}

		if (method === "GET" && path === "/v1/models") {
			captureRequest();
			return jsonResponse({
				object: "list",
				data: [
					{
						id: AI_SMOKE_MODEL_ID,
						object: "model",
						created: 1_700_000_000,
						owned_by: "alfyai-smoke",
					},
				],
			});
		}

		if (method === "POST" && path === "/v1/chat/completions") {
			const captured = captureRequest();
			if (scenario === AI_SMOKE_SCENARIOS.rateLimit) {
				return jsonResponse(
					{
						error: {
							message: "Fake provider rate limit exceeded.",
							type: "rate_limit_error",
							code: "rate_limit_exceeded",
						},
					},
					429,
				);
			}

			if (scenario === AI_SMOKE_SCENARIOS.serverError) {
				return jsonResponse(
					{
						error: {
							message: "Fake provider internal server error.",
							type: "server_error",
							code: "internal_server_error",
						},
					},
					500,
				);
			}

			if (
				currentTurnText(body)?.includes(AI_SMOKE_REFUSE_SLOWLY_MARKER) === true
			) {
				// The streaming attempt and the non-streaming fallback alike: refused, but
				// only after a pause, so the turn is still failing when a reader reloads.
				await delay(AI_SMOKE_REFUSE_SLOWLY_DELAY_MS);
				return jsonResponse(
					{
						error: {
							message: "Fake provider refused this request after a pause.",
							type: "server_error",
							code: "internal_server_error",
						},
					},
					500,
				);
			}

			if (isJsonObject(body) && body.stream === true) {
				const completion = turnCompletionReply(body);
				if (completion) {
					if (completion.hold)
						await waitForRelease(completion.hold, request.signal);
					if (completion.status)
						return jsonResponse(
							{
								error: {
									message: "Synthetic closing failure",
									type: "server_error",
								},
							},
							completion.status,
						);
					if (completion.frameHolds) {
						const encoder = new TextEncoder();
						return new Response(
							new ReadableStream<Uint8Array>({
								async start(controller) {
									for (const [index, frame] of completion.frames.entries()) {
										const hold = completion.frameHolds?.find(
											(entry) => entry.before === index,
										);
										if (hold) await waitForRelease(hold.name, request.signal);
										if (request.signal.aborted) {
											controller.close();
											return;
										}
										controller.enqueue(encoder.encode(toEventLine(frame)));
									}
									controller.enqueue(encoder.encode(toEventLine("[DONE]")));
									controller.close();
								},
							}),
							{ status: 200, headers: STREAM_HEADERS },
						);
					}
					return streamResponse(completion.frames);
				}
				const scripted = scriptedChatTurnReply(body);
				if (scripted) {
					if (scripted.delayMs) await delay(scripted.delayMs);
					if (scripted.hold) {
						await waitForRelease(scripted.hold, request.signal);
					}
					return streamResponse(scripted.frames);
				}
				// The picture scripts read this turn's own message (the bundle's evidence
				// holds the user's other finished tasks, request text included), so they
				// run before the scenarios below that search the whole body for their
				// marker: a worker that ran such a spec earlier answered a photo edit
				// with the default text.
				const latePicture = latePictureScript(body);
				if (latePicture) {
					return lateCardStreamResponse(
						hasToolResultFor(body, latePicture.call.id) ? "final" : "call",
						request.signal ?? new AbortController().signal,
						latePicture,
					);
				}
				if (
					// The request that carries the tool result may end in the app's own
					// look at the picture, so the marker is read from the whole body then.
					hasToolResultMessage(body)
						? thisTurnUserText(body).includes(AI_SMOKE_MAKE_IMAGE_MARKER)
						: currentTurnText(body)?.includes(AI_SMOKE_MAKE_IMAGE_MARKER) ===
							true
				) {
					return buildMakeImageStreamResponse(body);
				}
				if (bodyAsksToReadProjectFile(body)) {
					return buildReadProjectFileStreamResponse(body);
				}
				if (bodyAsksForStandingInstruction(body)) {
					if (hasToolResultMessage(body)) {
						return buildSuggestInstructionFinalStreamResponse();
					}
					return buildSuggestInstructionToolCallStreamResponse();
				}
				if (bodyIsTheAppGenerator(body)) {
					return buildAppGeneratorStreamResponse();
				}
				if (bodyAsksForEditApp(body)) {
					if (lastMessageIsToolResult(body)) {
						return buildEditAppFinalStreamResponse();
					}
					const artifactId = decodeEditAppScenarioArtifactId(
						currentTurnText(body) ?? "",
					);
					if (artifactId) return buildEditAppToolCallStreamResponse(artifactId);
					return buildTextStreamResponse();
				}
				const selectedResize = selectedPhotoResize(body);
				if (selectedResize) {
					return lastMessageIsToolResult(body)
						? buildCanvasEditFinalStreamResponse()
						: buildCanvasEditToolCallStreamResponse(selectedResize);
				}
				if (bodyAsksForCanvasEdit(body)) {
					if (lastMessageIsToolResult(body)) {
						return buildCanvasEditFinalStreamResponse();
					}
					const payload = decodeCanvasEditScenarioPayload(
						currentTurnText(body) ?? "",
					);
					if (payload) return buildCanvasEditToolCallStreamResponse(payload);
					return buildTextStreamResponse();
				}
				if (
					currentTurnText(body)?.includes(
						AI_SMOKE_EDIT_DOCUMENT_SLOWLY_MARKER,
					) === true
				) {
					const payload = decodeEditDocumentSlowlyPayload(
						currentTurnText(body) ?? "",
					);
					const answeredCallId = toolResultCallId(body);
					if (!payload) return buildTextStreamResponse();
					if (answeredCallId === SLOW_DOCUMENT_EDIT_CALL_ID) {
						return buildSlowDocumentFinalStreamResponse();
					}
					if (answeredCallId === SLOW_DOCUMENT_READ_CALL_ID) {
						// The model is writing its patch: the browser hears nothing meanwhile.
						await delay(payload.delayMs);
						return buildSingleToolCallStreamResponse(
							SLOW_DOCUMENT_EDIT_CALL_ID,
							"edit_artifact",
							{
								artifactId: payload.artifactId,
								summary: "Scripted slow edit",
								patches: [
									{
										op: "replaceBlock",
										blockId: payload.blockId,
										baseHash: payload.baseHash,
										text: payload.text,
									},
								],
							},
						);
					}
					return buildSingleToolCallStreamResponse(
						SLOW_DOCUMENT_READ_CALL_ID,
						"read_artifact",
						{ artifactId: payload.artifactId, detail: "blocks" },
					);
				}
				if (bodyAsksForEditArtifact(body)) {
					const payload = findEditArtifactPayload(body);
					if (hasToolResultMessage(body)) {
						return buildEditArtifactFinalStreamResponse(
							Boolean(payload?.secondBaseHash),
						);
					}
					if (payload) return buildEditArtifactToolCallStreamResponse(payload);
					return buildTextStreamResponse();
				}
				if (bodyAsksForLateCard(body)) {
					const final = hasToolResultFor(body, CREATE_ARTIFACT_CALL_ID);
					if (final) {
						const messages = Array.isArray(body.messages) ? body.messages : [];
						const root = messages.findLastIndex(
							(m) => isJsonObject(m) && m.role === "user",
						);
						const continuation = messages.slice(root + 1);
						const fullOutline = continuation.some(
							(m) =>
								isJsonObject(m) &&
								m.role === "assistant" &&
								typeof m.content === "string" &&
								m.content.includes(AI_SMOKE_LATE_CARD_INTRO.join("")),
						);
						const evidence = continuation.find(
							(m) =>
								isJsonObject(m) &&
								m.role === "tool" &&
								m.tool_call_id === CREATE_ARTIFACT_CALL_ID,
						);
						let created = false;
						if (
							isJsonObject(evidence) &&
							typeof evidence.content === "string"
						) {
							try {
								const result = JSON.parse(evidence.content);
								created =
									result.success === true &&
									typeof result.artifactId === "string" &&
									result.artifactId.length > 0 &&
									result.title === AI_SMOKE_LATE_CARD_TITLE &&
									result.artifactType === "document";
							} catch {
								/* malformed tool output is not evidence */
							}
						}
						if (!fullOutline || !created)
							return jsonResponse(
								{
									error: {
										message: "Late-card continuation lost required evidence",
									},
								},
								422,
							);
						if (currentTurnText(body)?.includes(AI_SMOKE_LATE_CARD_HELD_MARKER))
							await waitForRelease(AI_SMOKE_LATE_CARD_HOLD, request.signal);
					}
					return lateCardStreamResponse(
						final ? "final" : "call",
						request.signal ?? new AbortController().signal,
					);
				}
				if (bodyAsksForCreateArtifact(body)) {
					if (hasToolResultMessage(body)) {
						return buildCreateArtifactFinalStreamResponse();
					}
					return buildCreateArtifactToolCallStreamResponse();
				}
				if (scenario === AI_SMOKE_SCENARIOS.reasoning) {
					return buildReasoningStreamResponse();
				}
				if (scenario === AI_SMOKE_SCENARIOS.toolRoundtrip) {
					if (hasToolResultMessage(body)) {
						return buildToolFinalStreamResponse();
					}
					return buildToolCallStreamResponse();
				}
				if (scenario === AI_SMOKE_SCENARIOS.toolRoundtripMissingToolCallId) {
					if (hasToolResultMessage(body)) {
						return buildToolFinalStreamResponse();
					}
					return buildToolCallWithoutIdStreamResponse();
				}
				if (scenario === AI_SMOKE_SCENARIOS.slowChunks) {
					return slowStreamResponse(
						request.signal ?? new AbortController().signal,
					);
				}
				if (scenario === AI_SMOKE_SCENARIOS.emptyOutput) {
					return buildEmptyStreamResponse();
				}
				if (scenario === AI_SMOKE_SCENARIOS.timeoutAbort) {
					return timeoutAbortStreamResponse(
						captured,
						request.signal ?? new AbortController().signal,
					);
				}

				return buildTextStreamResponse();
			}

			return jsonResponse({
				id: "chatcmpl_fake_plain",
				object: "chat.completion",
				created: 1_700_000_001,
				model: AI_SMOKE_MODEL_ID,
				choices: [
					{
						index: 0,
						message: {
							role: "assistant",
							content:
								scenario === AI_SMOKE_SCENARIOS.emptyOutput
									? ""
									: AI_SMOKE_PLAIN_TEXT,
							...(scenario === AI_SMOKE_SCENARIOS.reasoning
								? { reasoning_content: AI_SMOKE_REASONING_TEXT }
								: {}),
						},
						finish_reason: "stop",
					},
				],
				usage: {
					prompt_tokens: 12,
					completion_tokens: 5,
					total_tokens: 17,
				},
			});
		}

		if (method === "GET" && path === "/__ai-smoke/requests") {
			return jsonResponse({ requests });
		}

		if (method === "POST" && path === "/__ai-smoke/reset") {
			await reset();
			return noContentResponse();
		}

		return jsonResponse({ error: "Not found" }, 404);
	}

	async function startMock(): Promise<void> {
		if (options.host && host !== "127.0.0.1" && host !== "localhost") {
			throw new Error(
				`Fake OpenAI-compatible provider failed to listen: listen EPERM: operation not permitted ${host}`,
			);
		}

		if (origin) {
			return;
		}

		server = createServer(async (incomingRequest, serverResponse) => {
			const abortController = new AbortController();
			incomingRequest.on("aborted", () => {
				abortController.abort(
					new DOMException("The operation was aborted.", "AbortError"),
				);
			});
			serverResponse.on("close", () => {
				if (!serverResponse.writableEnded && !abortController.signal.aborted) {
					abortController.abort(
						new DOMException("The operation was aborted.", "AbortError"),
					);
				}
			});

			try {
				if (!incomingRequest.url || !incomingRequest.method) {
					await writeResponse(
						serverResponse,
						jsonResponse({ error: "Bad request" }, 400),
					);
					return;
				}

				const rawBody = await readRequestBody(incomingRequest);
				const request = new Request(`${origin}${incomingRequest.url}`, {
					method: incomingRequest.method,
					headers: toRequestHeaders(incomingRequest),
					body:
						incomingRequest.method === "GET" ||
						incomingRequest.method === "HEAD"
							? undefined
							: rawBody,
					signal: abortController.signal,
				});
				await writeResponse(serverResponse, await handleRequest(request));
			} catch (error) {
				if (!serverResponse.headersSent) {
					await writeResponse(
						serverResponse,
						jsonResponse(
							{
								error:
									error instanceof Error
										? error.message
										: "Internal server error",
							},
							500,
						),
					);
					return;
				}
				if (!serverResponse.destroyed) {
					serverResponse.destroy(error instanceof Error ? error : undefined);
				}
			}
		});

		await new Promise<void>((resolve, reject) => {
			const fail = (error: Error) => {
				server = null;
				reject(error);
			};
			server?.once("error", fail);
			server?.listen(port ?? 0, host, () => {
				server?.off("error", fail);
				const address = server?.address();
				if (!address || typeof address === "string") {
					reject(
						new Error("Fake OpenAI-compatible provider failed to resolve port"),
					);
					return;
				}
				origin = `http://${host}:${(address as AddressInfo).port}`;
				resolve();
			});
		});
	}

	async function start(): Promise<void> {
		if (active) return;

		try {
			await startMock();
		} catch (error) {
			origin = "";
			throw error instanceof Error
				? error
				: new Error(
						`Fake OpenAI-compatible provider failed to listen: ${String(error)}`,
					);
		}

		active = true;
		await Promise.resolve();
	}

	async function stop(): Promise<void> {
		if (!active) return;
		letGoOfEveryHold();
		if (server) {
			await new Promise<void>((resolve, reject) => {
				server?.close((error) => {
					if (error) {
						reject(error);
						return;
					}
					resolve();
				});
			});
		}
		server = null;
		active = false;
		origin = "";
	}

	function reset(): Promise<void> {
		requests.length = 0;
		nextRequestId = 1;
		letGoOfEveryHold();
		return Promise.resolve();
	}

	return {
		get origin() {
			if (!origin) {
				throw new Error(
					"Fake OpenAI-compatible provider has not been started.",
				);
			}
			return origin;
		},
		get baseURL() {
			return `${this.origin}/v1`;
		},
		start,
		stop,
		reset,
		requests: () => requests.map((request) => ({ ...request })),
		release,
	};
}
