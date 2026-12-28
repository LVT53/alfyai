import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const usage = {
	inputTokens: {
		total: 1,
		noCache: 1,
		cacheRead: undefined,
		cacheWrite: undefined,
	},
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function textModel(warnings: { type: "unsupported"; feature: string }[] = []) {
	return new MockLanguageModelV4({
		doGenerate: async () => ({
			content: [{ type: "text", text: "MARKREPLY" }],
			finishReason: { unified: "stop", raw: "stop" },
			usage,
			warnings,
		}),
	});
}

describe("AI SDK warnings", () => {
	const previous = globalThis.AI_SDK_LOG_WARNINGS;
	let lines: string[];

	beforeEach(async () => {
		// A fresh module per test: "once per process" starts over.
		vi.resetModules();
		lines = [];
		vi.spyOn(console, "warn").mockImplementation((...args) => {
			lines.push(args.map(String).join(" "));
		});
		const { installSdkWarningLog } = await import("./sdk-warnings");
		installSdkWarningLog();
	});

	afterEach(() => {
		globalThis.AI_SDK_LOG_WARNINGS = previous;
		vi.restoreAllMocks();
	});

	it("logs the image part deprecation once, without the message's text", async () => {
		for (let call = 0; call < 2; call++) {
			await generateText({
				model: textModel(),
				messages: [
					{
						role: "user",
						content: [
							{ type: "text", text: "MARKPROMPT" },
							{
								type: "image",
								image: new Uint8Array([1, 2, 3]),
								mediaType: "image/png",
							},
						],
					},
				],
			});
		}

		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain('\\"image\\" content part');
		expect(lines[0]).not.toContain("MARK");
	});

	it("logs a hyphenated providerOptions key once", async () => {
		const provider = createOpenAICompatible({
			name: "memory-curation",
			baseURL: "https://model.invalid/v1",
			fetch: async () =>
				new Response(
					JSON.stringify({
						choices: [
							{
								message: { role: "assistant", content: "MARKREPLY" },
								finish_reason: "stop",
							},
						],
					}),
					{ headers: { "content-type": "application/json" } },
				),
		});

		for (let call = 0; call < 2; call++) {
			await generateText({
				model: provider("model-1"),
				prompt: "MARKPROMPT",
				providerOptions: { "memory-curation": { reasoningEffort: "low" } },
			});
		}

		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("providerOptions key 'memory-curation'");
		expect(lines[0]).toContain("model-1");
		expect(lines[0]).not.toContain("MARK");
	});

	it("logs every other warning each time", async () => {
		for (let call = 0; call < 2; call++) {
			await generateText({
				model: textModel([{ type: "unsupported", feature: "topK" }]),
				prompt: "MARKPROMPT",
			});
		}

		expect(lines).toHaveLength(2);
		for (const line of lines) {
			expect(line).toContain('"feature":"topK"');
			expect(line).not.toContain("MARK");
		}
	});
});
