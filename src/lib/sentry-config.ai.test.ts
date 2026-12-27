import * as Sentry from "@sentry/sveltekit";
import { generateText, jsonSchema, stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withoutAiIntegrations } from "./sentry-config";

const AI_NAMES = [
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

describe("Sentry without the AI integrations", () => {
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
			integrations: withoutAiIntegrations,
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
		expect(names).toEqual(expect.arrayContaining(AI_NAMES));
		expect(
			withoutAiIntegrations(defaults).map((integration) => integration.name),
		).toEqual(names.filter((name) => !AI_NAMES.includes(name)));

		for (const name of AI_NAMES) {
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
				stopWhen: stepCountIs(2),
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
});
