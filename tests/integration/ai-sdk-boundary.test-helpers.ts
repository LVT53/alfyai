// The harness of the ai-sdk-boundary-*.test.ts files: the real Normal Chat model
// run and the real AI SDK, with fake providers behind `fetch`. Nothing here
// mocks the SDK. Only the app's provider tables are replaced, by each test file,
// with the maps below, so a failover can find its target.
import { tool } from "ai";
import { z } from "zod";
import type { ModelId } from "$lib/model-types";
import { getConfig } from "$lib/server/config-store";
import {
	type NormalChatContinuationSnapshot,
	runPlainNormalChatModelRun,
	runStreamingNormalChatModelRun,
	type StreamingNormalChatModelRunEvent,
} from "$lib/server/services/normal-chat-model";
import {
	type Ctx,
	fakeNetwork,
	messagesOf,
	modelRow,
	providerRecord,
	type Responder,
	respond,
	type Transport,
} from "$lib/server/services/normal-chat-model/failover.test-helpers";
import {
	type NormalChatOutputEvent,
	projectNormalChatOutput,
} from "$lib/shared/normal-chat-output";

export {
	respond,
	TRANSPORTS,
} from "$lib/server/services/normal-chat-model/failover.test-helpers";
export type { Ctx, Responder, Transport };

const records = {
	providers: new Map<string, unknown>(),
	models: new Map<string, Array<Record<string, unknown>>>(),
};
/** What each test file hands `vi.mock` for `$lib/server/services/providers`. */
export const providersMock = {
	getProviderByName: async () => null,
	getProviderWithSecrets: async (id: string) =>
		records.providers.get(id) ?? null,
	decryptApiKey: () => "synthetic",
};
/** ... and for `$lib/server/services/provider-models`. */
export const providerModelsMock = {
	listEnabledProviderModels: async (id: string) => records.models.get(id) ?? [],
	getProviderModel: async (id: string) =>
		[...records.models.values()].flat().find((m) => m.id === id) ?? null,
};

export const PRIMARY = "completion.invalid";
export const FALLBACK = "fallback.invalid";

export const primaryProvider = {
	id: "p",
	name: "openai",
	displayName: "Primary",
	baseUrl: `https://${PRIMARY}/v1`,
	modelName: "primary-model",
	apiKey: "synthetic",
	requestTimeoutMs: 300000,
	maxOutputTokens: 1000,
	maxModelContext: 32000,
};

// ---------------------------------------------------------------------------
// What a provider puts on the wire.

export const USAGE = {
	prompt_tokens: 10,
	completion_tokens: 3,
	total_tokens: 13,
};
export const DONE = "data: [DONE]\n\n";
export const chunk = (
	delta: Record<string, unknown>,
	finish: string | null = null,
) =>
	`data: ${JSON.stringify({ id: "r", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
export const data = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
export const textChunk = (content: string) => chunk({ content });
export const callChunk = (id = "c1", name = "lookup", index = 0) =>
	chunk({
		tool_calls: [
			{
				index,
				id,
				type: "function",
				function: { name, arguments: "{}" },
			},
		],
	});

const encoder = new TextEncoder();
const eventStream = (body: ReadableStream<Uint8Array>) =>
	new Response(body, { headers: { "content-type": "text/event-stream" } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The parts, all at once or `gapMs` apart, and then a clean close. */
export const wire =
	(parts: string[], gapMs = 0): Responder =>
	() =>
		eventStream(
			new ReadableStream<Uint8Array>({
				async start(controller) {
					for (const part of parts) {
						controller.enqueue(encoder.encode(part));
						if (gapMs) await sleep(gapMs);
					}
					controller.close();
				},
			}),
		);

/**
 * The parts, and then the connection dies with `error` once they have been read.
 * The reading is all microtasks, so a timer of any length runs after it: no
 * tool execution or SDK event is waited for, which keeps the cut the same when
 * tools start later than they do today.
 */
export const dropped =
	(
		error: () => Error,
		parts: string[],
		contentType = "text/event-stream",
	): Responder =>
	() =>
		new Response(
			new ReadableStream<Uint8Array>({
				start(controller) {
					for (const part of parts) controller.enqueue(encoder.encode(part));
					setTimeout(() => controller.error(error()), 20);
				},
			}),
			{ headers: { "content-type": contentType } },
		);

/** The parts, and then silence until the caller gives up on the request. */
export const stalled =
	(parts: string[]): Responder =>
	({ signal }) =>
		eventStream(
			new ReadableStream<Uint8Array>({
				start(controller) {
					for (const part of parts) controller.enqueue(encoder.encode(part));
					signal?.addEventListener(
						"abort",
						() => controller.error(signal.reason),
						{ once: true },
					);
				},
			}),
		);

/** The shapes a dying connection has in production (undici and node). */
export const DROPS = {
	terminated: () =>
		Object.assign(new TypeError("terminated"), {
			cause: Object.assign(new Error("other side closed"), {
				code: "UND_ERR_SOCKET",
			}),
		}),
	ECONNRESET: () =>
		Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
	"socket hang up": () => new Error("socket hang up"),
} satisfies Record<string, () => Error>;

/** A whole JSON reply whose `finish_reason` is exactly `finish`; `undefined` leaves it out. */
export const wholeReply = (
	message: { text?: string; call?: { id: string; name: string } },
	finish: string | null | undefined,
): string =>
	JSON.stringify({
		id: "r",
		object: "chat.completion",
		created: 1,
		model: "m",
		choices: [
			{
				index: 0,
				message: {
					role: "assistant",
					content: message.text ?? "",
					...(message.call
						? {
								tool_calls: [
									{
										id: message.call.id,
										type: "function",
										function: { name: message.call.name, arguments: "{}" },
									},
								],
							}
						: {}),
				},
				...(finish === undefined ? {} : { finish_reason: finish }),
			},
		],
		usage: USAGE,
	});
export const jsonResponse = (body: string) =>
	new Response(body, { headers: { "content-type": "application/json" } });

/** The primary asked again (a retry, or the step after its tool). */
export const primaryAgain: Responder = ({ transport }) =>
	respond(transport, { text: "primary second" });
/** A fallback that uses the tool whenever it is given one and has no result yet. */
export const fallbackModel: Responder = ({ transport, body }: Ctx) =>
	respond(
		transport,
		body.tools && !messagesOf(body).some((m) => m.role === "tool")
			? { call: "fb-1" }
			: { text: "fallback answer" },
	);

// ---------------------------------------------------------------------------
// How a case is written down.

export type Observation = {
	asked: number[];
	ran: number[];
	end: string;
	answer: string;
	events: string;
};

/**
 * One case's outcome on one line:
 * requests to primary+fallback | tool runs on primary+fallback | how it ended |
 * the answer | the tool events the caller was told.
 */
export const line = (o: Observation) =>
	`${o.asked.join("+")} | ${o.ran.join("+")} | ${o.end} | ${o.answer} | ${o.events}`;

// ---------------------------------------------------------------------------
// The two paths.

export type Options = {
	/** What the primary answers with, request by request; then `primaryAgain`. */
	primary: Responder[];
	/** The primary's `lookup`, instead of returning its evidence. */
	lookup?: () => Promise<unknown>;
	/** More tools beside `lookup`, for the primary. */
	askUser?: boolean;
	/** The engine's verdict on a finished or failed execution; `succeeded` by default. */
	classify?: (
		execution: unknown,
		result: { success: boolean },
	) => "succeeded" | "definitely_not_executed";
	abortSignal?: AbortSignal;
	requestTimeoutMs?: number;
	params?: Record<string, unknown>;
};

export const ASK_PAUSE = {
	status: "waiting_for_user",
	note: "The question is on the screen. Wait for the answer.",
};

function harness(transport: Transport, options: Options) {
	records.providers.set("fb", providerRecord("fb", FALLBACK));
	records.models.set("fb", [modelRow("fbm", "fb", { name: "fallback-model" })]);
	const network = fakeNetwork(transport);
	network.script(
		PRIMARY,
		...options.primary,
		primaryAgain,
		primaryAgain,
		primaryAgain,
	);
	network.script(FALLBACK, fallbackModel, fallbackModel, fallbackModel);
	const ran = { primary: 0, fallback: 0 };
	const lookup = (side: "primary" | "fallback") =>
		tool({
			inputSchema: z.object({}),
			execute: async () => {
				ran[side]++;
				if (side === "primary" && options.lookup) return options.lookup();
				return { fact: `${side} evidence` };
			},
		});
	const askUser = tool({
		inputSchema: z.object({}),
		execute: async () => {
			ran.primary++;
			return ASK_PAUSE;
		},
	});
	const tools = {
		lookup: lookup("primary"),
		...(options.askUser ? { ask_user: askUser } : {}),
	};
	const config = getConfig();
	const base = {
		provider: {
			...primaryProvider,
			requestTimeoutMs:
				options.requestTimeoutMs ?? primaryProvider.requestTimeoutMs,
		},
		modelId: "model1" as ModelId,
		runtimeConfig: {
			...config,
			modelTimeoutFailoverEnabled: true,
			modelTimeoutFailoverTargetModel: "provider:fb:fbm" as ModelId,
			modelTimeoutFailoverTimeoutMs: 10000,
		},
		messages: [{ role: "user" as const, content: "Find it" }],
		tools,
		abortSignal: options.abortSignal,
		fetch: network.fetch,
		maxRetries: 0,
		...options.params,
	};
	return {
		network,
		ran,
		base,
		lookup,
		asked: () => [network.to(PRIMARY).length, network.to(FALLBACK).length],
		runs: () => [ran.primary, ran.fallback],
	};
}

const TOOL_EVENTS = new Set(["tool_call", "tool_result", "tool_error"]);
/** The tool events the caller was told, as `call:c1 result:c1`. */
export const toolEvents = (events: StreamingNormalChatModelRunEvent[]) =>
	events
		.flatMap((event) =>
			TOOL_EVENTS.has(event.type) && "callId" in event
				? [`${event.type.slice("tool_".length)}:${event.callId}`]
				: [],
		)
		.join(" ");

/** The completion engine (a run with a completionPolicy), as a chat turn runs it. */
export function engine(transport: Transport, options: Options) {
	const h = harness(transport, options);
	const output: NormalChatOutputEvent[] = [];
	const events: StreamingNormalChatModelRunEvent[] = [];
	let snapshot: NormalChatContinuationSnapshot | undefined;
	const args = {
		...h.base,
		completionPolicy: {
			turnId: "t",
			segmentId: "s",
			deadlineAt: Date.now() + 300000,
			totalTimeoutMs: 300000,
			onOutputEvent: (event: NormalChatOutputEvent) => output.push(event),
			onSnapshot: (next: NormalChatContinuationSnapshot) => {
				snapshot = next;
			},
			forAttempt: (context: {
				provider: { id: string };
				toolsAllowed: boolean;
			}) => ({
				classifyExecution: options.classify ?? (() => "succeeded" as const),
				...(context.provider.id === "p"
					? {}
					: {
							tools: context.toolsAllowed
								? { lookup: h.lookup("fallback") }
								: undefined,
							projectContext: (input: {
								system?: string;
								messages: never[];
							}) => ({ system: input.system, messages: input.messages }),
						}),
			}),
		},
	};
	return {
		...h,
		args,
		events,
		snapshot: () => snapshot,
		async run() {
			if (transport === "plain")
				return runPlainNormalChatModelRun(
					args as unknown as Parameters<typeof runPlainNormalChatModelRun>[0],
				);
			for await (const event of runStreamingNormalChatModelRun(
				args as unknown as Parameters<typeof runStreamingNormalChatModelRun>[0],
			))
				events.push(event);
		},
		/** Everything a case is judged by. */
		async observe() {
			await this.run();
			const completion = output.findLast(
				(event) => event.type === "completion",
			)?.completion;
			return {
				asked: h.asked(),
				ran: h.runs(),
				end: `${completion?.outcome}/${completion?.stopCause}`,
				answer: projectNormalChatOutput(output).answer,
				events: toolEvents(events),
			};
		},
	};
}

/**
 * The older path (no completionPolicy): App generate and verify, and Atlas. Its
 * fallback is handed the same tool objects as the primary, so every run counts
 * on the first side.
 */
export function older(transport: Transport, options: Options) {
	const h = harness(transport, options);
	const events: StreamingNormalChatModelRunEvent[] = [];
	return {
		...h,
		events,
		async observe() {
			let end = "quiet";
			let text = "";
			if (transport === "plain") {
				try {
					const result = await runPlainNormalChatModelRun(
						h.base as unknown as Parameters<
							typeof runPlainNormalChatModelRun
						>[0],
					);
					end = `finish:${result.finishReason}`;
					text = result.text;
				} catch {
					end = "throws";
				}
			} else
				for await (const event of runStreamingNormalChatModelRun(
					h.base as unknown as Parameters<
						typeof runStreamingNormalChatModelRun
					>[0],
				)) {
					events.push(event);
					if (event.type === "text_delta") text += event.text;
					if (event.type === "finish") end = `finish:${event.finishReason}`;
					if (event.type === "error") end = "error";
				}
			return {
				asked: h.asked(),
				ran: h.runs(),
				end,
				answer: text,
				events: toolEvents(events),
			};
		},
	};
}
