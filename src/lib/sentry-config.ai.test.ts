import * as Sentry from "@sentry/sveltekit";
import {
	generateText,
	isStepCount,
	jsonSchema,
	simulateReadableStream,
	streamText,
	tool,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withoutConversationTextIntegrations } from "./sentry-config";

const REMOVED_NAMES = [
	"Console",
	"VercelAI",
	"OpenAI",
	"Anthropic_AI",
	"Google_GenAI",
	"LangChain",
	"LangGraph",
];

const usage = {
	inputTokens: {
		total: 1,
		noCache: 1,
		cacheRead: undefined,
		cacheWrite: undefined,
	},
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const stop = { unified: "stop" as const, raw: "stop" };

function toolThenTextModel() {
	let step = 0;
	return new MockLanguageModelV4({
		doGenerate: async () =>
			step++ === 0
				? {
						content: [
							{
								type: "tool-call" as const,
								toolCallId: "call-1",
								toolName: "look",
								input: '{"q":"MARKTOOLINPUT"}',
							},
						],
						finishReason: {
							unified: "tool-calls" as const,
							raw: "tool_calls",
						},
						usage,
						warnings: [],
					}
				: {
						content: [{ type: "text" as const, text: "MARKREPLY" }],
						finishReason: stop,
						usage,
						warnings: [],
					},
		doStream: async () => ({
			stream: simulateReadableStream({
				chunks: [
					{ type: "text-start" as const, id: "1" },
					{ type: "text-delta" as const, id: "1", delta: "MARKSTREAMED" },
					{ type: "text-end" as const, id: "1" },
					{ type: "finish" as const, finishReason: stop, usage },
				],
			}),
		}),
	});
}

describe("Sentry without the integrations that carry conversation text", () => {
	const envelopes: string[] = [];

	beforeAll(() => {
		// The settings are deliberately the leakiest ones: tracing on, personal
		// data on and OpenTelemetry set up. With `skipOpenTelemetrySetup: true`,
		// as hooks.server.ts has it today, no span is sent at all and this file
		// could not tell a filtered client from an unfiltered one.
		Sentry.init({
			dsn: "https://public@o0.ingest.invalid/1",
			tracesSampleRate: 1,
			sendDefaultPii: true,
			registerEsmLoaderHooks: false,
			integrations: withoutConversationTextIntegrations,
			transport: () => ({
				send: async (envelope: unknown) => {
					envelopes.push(JSON.stringify(envelope));
					return {};
				},
				flush: async () => true,
			}),
		});
	});

	afterAll(async () => {
		await Sentry.close();
	});

	it("keeps every other default integration", () => {
		const defaults = Sentry.getDefaultIntegrations({ tracesSampleRate: 1 });
		const names = defaults.map((integration) => integration.name);

		// An upgrade that renames one of these must not pass unnoticed.
		expect(names).toEqual(expect.arrayContaining(REMOVED_NAMES));
		expect(
			withoutConversationTextIntegrations(defaults).map(
				(integration) => integration.name,
			),
		).toEqual(names.filter((name) => !REMOVED_NAMES.includes(name)));

		for (const name of REMOVED_NAMES) {
			expect(Sentry.getClient()?.getIntegrationByName(name)).toBeUndefined();
		}
		expect(Sentry.getClient()?.getIntegrationByName("Http")).toBeDefined();
	});

	it("sends no prompt, reply or tool text to Sentry", async () => {
		await Sentry.startSpan({ name: "turn", op: "http.server" }, async () => {
			await generateText({
				model: toolThenTextModel(),
				instructions: "MARKSYSTEM",
				prompt: "MARKPROMPT",
				tools: {
					look: tool({
						inputSchema: jsonSchema<{ q: string }>({ type: "object" }),
						execute: async () => "MARKTOOLOUTPUT",
					}),
				},
				stopWhen: isStepCount(2),
			});
			await streamText({
				model: toolThenTextModel(),
				prompt: "MARKPROMPT",
			}).consumeStream();
		});
		await Sentry.flush(2000);

		const sent = envelopes.join("\n");
		// The surrounding span arrived, so an empty result would mean something.
		expect(sent).toContain('"transaction":"turn"');
		expect(sent.match(/MARK[A-Z]+/g)).toBeNull();
	});

	it("attaches no server log line to a later event", async () => {
		envelopes.length = 0;
		// No spy on console here: it would replace the wrapper an integration
		// puts on it, and the test could not fail.
		// Built at run time: the captured error quotes this file's own lines.
		const mark = (name: string) => ["MARK", name].join("");

		console.error(`[SYNTHETIC] reply was ${mark("LOGGED")}`);
		console.error(
			"[SYNTHETIC] request failed:",
			Object.assign(new Error(mark("ERROR")), { text: mark("ERRORTEXT") }),
		);
		Sentry.captureException(new Error("an unrelated failure, later"));
		await Sentry.flush(2000);

		const sent = envelopes.join("\n");
		expect(sent).toContain("an unrelated failure, later");
		expect(sent.match(/MARK[A-Z]+/g)).toBeNull();
	});
});
