// A Stop while tools are running, through the real engine and the real SDK: every
// call the consumer was told about is closed, so no row is left "running".
import { tool } from "ai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as H from "./ai-sdk-boundary.test-helpers";

vi.mock("$lib/server/services/providers", () => ({
	getProviderByName: async () => null,
	getProviderWithSecrets: (id: string) =>
		H.providersMock.getProviderWithSecrets(id),
	decryptApiKey: () => "synthetic",
}));
vi.mock("$lib/server/services/provider-models", () => ({
	listEnabledProviderModels: (id: string) =>
		H.providerModelsMock.listEnabledProviderModels(id),
	getProviderModel: (id: string) => H.providerModelsMock.getProviderModel(id),
}));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A tool that never answers, as one the person stops does not. */
const never = () => new Promise<never>(() => {});

type Execute = (signal?: AbortSignal) => Promise<unknown>;

/** One reply that asks for these calls, all of them complete. */
const calls = (...names: string[]) =>
	H.wire([
		...names.map((name, index) => H.callChunk(`c${index + 1}`, name, index)),
		H.chunk({}, "tool_calls"),
		H.DONE,
	]);

/**
 * Runs the engine and presses Stop once `until` holds. The consumer keeps
 * reading afterwards, as the orchestrator does.
 */
async function stopRun(options: {
	primary: H.Responder | H.Responder[];
	/** Changes to the completion policy, as a near working deadline. */
	policy?: Record<string, unknown>;
	/** Stop at the first words of the reply, not at an announced call. */
	atWords?: boolean;
	tools: Record<string, Execute>;
	/** Events are not read while this is true, so results pile up undelivered. */
	holdAt?: number;
	/** Stop the moment the call is announced, before its tool is started. */
	atOnce?: boolean;
	noStop?: boolean;
}) {
	const stop = new AbortController();
	const ran: string[] = [];
	const h = H.engine("stream", {
		primary: [options.primary].flat(),
		abortSignal: stop.signal,
		params: {
			tools: Object.fromEntries(
				Object.entries(options.tools).map(([name, execute]) => [
					name,
					tool({
						inputSchema: z.object({}),
						execute: async (_input, call) => {
							ran.push(name);
							return execute(call.abortSignal);
						},
					}),
				]),
			),
		},
	});
	Object.assign(h.args.completionPolicy, options.policy);
	const { runStreamingNormalChatModelRun } = await import(
		"$lib/server/services/normal-chat-model"
	);
	const rows: string[] = [];
	let announced = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	for await (const event of runStreamingNormalChatModelRun(
		h.args as unknown as Parameters<typeof runStreamingNormalChatModelRun>[0],
	)) {
		if (event.type === "tool_call") {
			announced++;
			rows.push(`call:${event.callId}`);
		}
		if (event.type === "tool_result")
			rows.push(`result:${event.callId}=${JSON.stringify(event.output)}`);
		if (event.type === "tool_error")
			rows.push(`error:${event.callId}=${event.error}`);
		if (options.noStop) continue;
		if (options.atWords) {
			if (event.type === "text_delta") stop.abort();
		} else if (options.atOnce) stop.abort();
		else if (announced === (options.holdAt ?? 1) && !timer) {
			timer = setTimeout(() => stop.abort(), 30);
			// Not reading past the Stop keeps a settled call's result undelivered.
			if (options.holdAt) await sleep(50);
		}
	}
	return {
		rows,
		ran,
		requests: h.asked(),
		completion: h.snapshot()?.completion,
	};
}

const stopped = (completion: unknown) =>
	expect(completion).toMatchObject({
		outcome: "stopped",
		stopCause: "user_stop",
	});

describe("a Stop closes every tool row", () => {
	it("while one tool runs", async () => {
		const seen = await stopRun({
			primary: calls("lookup"),
			tools: { lookup: never },
		});
		expect(seen.rows).toEqual(["call:c1", "error:c1=user_stop"]);
		expect(seen.ran).toEqual(["lookup"]);
		expect(seen.requests).toEqual([1, 0]);
		stopped(seen.completion);
	});

	it("while two run", async () => {
		const seen = await stopRun({
			primary: calls("lookup", "other"),
			tools: { lookup: never, other: never },
		});
		expect(seen.rows.filter((row) => row.startsWith("error"))).toEqual([
			"error:c1=user_stop",
			"error:c2=user_stop",
		]);
		expect(seen.requests).toEqual([1, 0]);
		stopped(seen.completion);
	});

	it("after one finished and one not, the finished one keeps its result", async () => {
		const seen = await stopRun({
			primary: calls("read", "send"),
			tools: { read: async () => ({ fact: "read" }), send: never },
			holdAt: 2,
		});
		expect(seen.rows.slice(2).sort()).toEqual([
			"error:c2=user_stop",
			'result:c1={"fact":"read"}',
		]);
		expect(seen.requests).toEqual([1, 0]);
		stopped(seen.completion);
	});

	it("after a call failed and its error was not delivered", async () => {
		const seen = await stopRun({
			primary: calls("read", "send"),
			tools: {
				read: async () => {
					throw new Error("synthetic failure");
				},
				send: never,
			},
			holdAt: 2,
		});
		expect(seen.rows.slice(2).sort()).toEqual([
			"error:c1=Error: synthetic failure",
			"error:c2=user_stop",
		]);
		stopped(seen.completion);
	});

	it("before a proposed call started", async () => {
		const seen = await stopRun({
			primary: calls("lookup"),
			tools: { lookup: never },
			atOnce: true,
		});
		expect(seen.rows).toEqual(["call:c1", "error:c1=user_stop"]);
		expect(seen.ran).toEqual([]);
		expect(seen.requests).toEqual([1, 0]);
		stopped(seen.completion);
	});

	it("parallel read-only and writing calls, neither finished", async () => {
		const seen = await stopRun({
			primary: calls("fetch_url", "create_artifact"),
			tools: {
				fetch_url: never,
				create_artifact: never,
			},
		});
		expect(seen.rows.slice(2).sort()).toEqual([
			"error:c1=user_stop",
			"error:c2=user_stop",
		]);
		stopped(seen.completion);
	});

	// Some providers count their call ids from zero in every reply.
	it("closes the row of a later call that repeats an earlier call's id", async () => {
		let runs = 0;
		const seen = await stopRun({
			primary: [calls("lookup"), calls("lookup")],
			tools: { lookup: async () => (++runs === 1 ? { fact: 1 } : never()) },
			holdAt: 2,
		});
		expect(seen.rows).toEqual([
			"call:c1",
			'result:c1={"fact":1}',
			"call:c1",
			"error:c1=user_stop",
		]);
		expect(seen.ran).toEqual(["lookup", "lookup"]);
		stopped(seen.completion);
	});

	it("in the closing step, closes a call the working attempt left open", async () => {
		// The working deadline cuts the call and its tool answers at that moment,
		// too late for the SDK to deliver. Stop then lands in the closing step.
		const seen = await stopRun({
			primary: [calls("slow"), H.stalled([H.textChunk("closing words")])],
			tools: {
				// `async`, so that the answer counts as a success: the run then
				// goes on to the closing step instead of ending as uncertain.
				slow: async (signal) =>
					new Promise((resolve) =>
						signal?.addEventListener(
							"abort",
							() => resolve({ partial: true }),
							{ once: true },
						),
					),
			},
			policy: { deadlineAt: Date.now() + 1000, totalTimeoutMs: 1000 },
			atWords: true,
		});
		expect(seen.rows).toEqual([
			"call:c1",
			expect.stringMatching(/^(result|error):c1=/),
		]);
		expect(seen.completion).toMatchObject({
			outcome: "stopped",
			phase: "closing",
		});
	});

	// An iterator is not a final result: the call ends uncertain, never as one.
	const streaming = async () =>
		(async function* () {
			yield "part";
		})();

	it("a streamed output ends the turn as an uncertain execution", async () => {
		const seen = await stopRun({
			primary: calls("lookup"),
			tools: { lookup: streaming },
			noStop: true,
		});
		expect(seen.rows.filter((row) => row.startsWith("result"))).toEqual([]);
		expect(seen.completion).toMatchObject({
			outcome: "incomplete",
			stopCause: "uncertain_execution",
		});
	});

	it("a streamed output is no result for a Stop either", async () => {
		const seen = await stopRun({
			primary: calls("lookup", "other"),
			tools: { lookup: streaming, other: never },
			holdAt: 2,
		});
		expect(seen.rows.slice(2).sort()).toEqual([
			expect.stringMatching(/^error:c1=.*uncertain_execution/),
			"error:c2=user_stop",
		]);
		stopped(seen.completion);
	});
});
