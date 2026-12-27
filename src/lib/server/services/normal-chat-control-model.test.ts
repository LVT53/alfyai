import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	getConfig: vi.fn(),
	getSystemPrompt: vi.fn(),
	getProviderByName: vi.fn(),
	listEnabledProviderModels: vi.fn(),
}));

vi.mock("../config-store", () => ({
	getConfig: mocks.getConfig,
}));

vi.mock("../prompts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../prompts")>();
	return {
		...actual,
		getSystemPrompt: mocks.getSystemPrompt,
	};
});

vi.mock("./providers", () => ({
	getProviderByName: mocks.getProviderByName,
}));

vi.mock("./provider-models", () => ({
	listEnabledProviderModels: mocks.listEnabledProviderModels,
}));

import { sendJsonControlMessage } from "./normal-chat-control-model";

const model1 = {
	baseUrl: "https://openai-compatible.example/v1/chat/completions",
	apiKey: "model-1-secret",
	modelName: "gpt-4.1",
	displayName: "Model One",
	maxTokens: 8192,
	reasoningEffort: "high",
};

function mockConfig() {
	mocks.getConfig.mockReturnValue({
		requestTimeoutMs: 300_000,
		model1,
		model2: {
			baseUrl: "",
			apiKey: "",
			modelName: "",
			displayName: "Model Two",
			maxTokens: null,
			reasoningEffort: null,
		},
	});
}

describe("Normal Chat JSON control model sender", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getSystemPrompt.mockReturnValue("Control task. Return only JSON.");
		mocks.getProviderByName.mockResolvedValue(null);
		mocks.listEnabledProviderModels.mockResolvedValue([]);
		mockConfig();
	});

	it("compacts cloud-chat history with the configured local summary endpoint", async () => {
		mocks.getConfig.mockReturnValue({
			...mocks.getConfig(),
			contextSummarizerUrl: "http://127.0.0.1:8137/v1",
			contextSummarizerModel: "synthetic-summarizer",
			contextSummarizerApiKey: "local-key",
		});
		const fetch = vi.fn<typeof globalThis.fetch>(async () =>
			Response.json({
				choices: [
					{
						message: { content: '{"summary":"fixture"}' },
						finish_reason: "stop",
					},
				],
			}),
		);
		await expect(
			sendJsonControlMessage("Synthetic history", "model1", {
				systemPrompt: "Summarize in JSON.",
				fetch,
				localOnly: "summary-fallback",
			}),
		).resolves.toMatchObject({ text: '{"summary":"fixture"}' });
		expect(fetch).toHaveBeenCalledExactlyOnceWith(
			"http://127.0.0.1:8137/v1/chat/completions",
			expect.objectContaining({
				redirect: "error",
				dispatcher: expect.anything(),
			}),
		);
	});

	it("sends schema-guided JSON through the selected OpenAI-compatible normal-chat provider", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		const result = await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			thinkingMode: "on",
			maxTokens: 8192,
			temperature: 0.2,
			fetch,
			jsonSchema: {
				name: "control_result",
				strict: true,
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
			},
		});

		expect(result).toEqual({
			text: JSON.stringify({ ok: true }),
			rawResponse: expect.objectContaining({
				model: "provider-returned-model",
			}),
			modelId: "model1",
			modelDisplayName: "Model One",
			usage: {
				promptTokens: 11,
				completionTokens: 7,
				totalTokens: 18,
			},
		});
		expect(fetch).toHaveBeenCalledWith(
			"https://openai-compatible.example/v1/chat/completions",
			expect.objectContaining({
				method: "POST",
				headers: expect.objectContaining({
					authorization: "Bearer model-1-secret",
					"content-type": "application/json",
				}),
			}),
		);
		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body).toMatchObject({
			model: "gpt-4.1",
			temperature: 0.2,
			max_tokens: 8192,
			reasoning_effort: "high",
			response_format: {
				type: "json_schema",
				json_schema: {
					name: "control_result",
					strict: true,
					schema: {
						type: "object",
						properties: { ok: { type: "boolean" } },
						required: ["ok"],
						additionalProperties: false,
					},
				},
			},
		});
		expect(body.messages).toEqual([
			expect.objectContaining({
				role: "system",
				content: expect.stringContaining("Control task. Return only JSON."),
			}),
			{ role: "user", content: "Return JSON" },
		]);
	});

	it("surfaces DeepSeek cache hit/miss tokens on the control-model usage", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-cache",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 1000,
							completion_tokens: 500,
							total_tokens: 1500,
							prompt_cache_hit_tokens: 800,
							prompt_cache_miss_tokens: 200,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		const result = await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			maxTokens: 8192,
			fetch,
		});

		expect(result.usage).toMatchObject({
			promptTokens: 1000,
			completionTokens: 500,
			totalTokens: 1500,
			cacheHitTokens: 800,
			cacheMissTokens: 200,
		});
	});

	it("falls back to plain JSON output when a provider rejects strict JSON schema response format", async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "This response_format type is unavailable now",
							type: "invalid_request_error",
							code: "invalid_request_error",
						},
					}),
					{
						status: 400,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-2",
						model: "provider-returned-model",
						created: 1_717_171_718,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const result = await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			thinkingMode: "off",
			fetch,
			jsonSchema: {
				name: "control_result",
				strict: true,
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
			},
		});

		expect(result.text).toBe(JSON.stringify({ ok: true }));
		expect(fetch).toHaveBeenCalledTimes(2);
		const strictBody = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		const fallbackBody = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body));
		expect(strictBody.response_format).toMatchObject({
			type: "json_schema",
		});
		expect(fallbackBody.response_format).toMatchObject({
			type: "json_object",
		});
		expect(fallbackBody).not.toHaveProperty("strictJsonSchema");
	});

	it("appends a JSON-keyword guard to the fallback system prompt when neither prompt mentions JSON", async () => {
		mocks.getSystemPrompt.mockReturnValue(
			"Decide whether this memory should be kept.",
		);
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message:
								"Prompt must contain the word 'json' in some form to use 'response_format' of type 'json_object'.",
							type: "invalid_request_error",
							code: "invalid_request_error",
						},
					}),
					{
						status: 400,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-3",
						model: "provider-returned-model",
						created: 1_717_171_719,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		const result = await sendJsonControlMessage(
			"Evaluate this memory candidate",
			"model1",
			{
				systemPrompt: "context-compression",
				thinkingMode: "off",
				fetch,
				jsonSchema: {
					name: "control_result",
					strict: true,
					schema: {
						type: "object",
						properties: { ok: { type: "boolean" } },
						required: ["ok"],
						additionalProperties: false,
					},
				},
			},
		);

		expect(result.text).toBe(JSON.stringify({ ok: true }));
		expect(fetch).toHaveBeenCalledTimes(2);
		const strictBody = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		const fallbackBody = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body));

		const strictSystemMessage = strictBody.messages.find(
			(m: { role: string }) => m.role === "system",
		);
		expect(strictSystemMessage.content).not.toMatch(
			/Respond with a single JSON object\./,
		);

		const fallbackSystemMessage = fallbackBody.messages.find(
			(m: { role: string }) => m.role === "system",
		);
		expect(fallbackSystemMessage.content).toMatch(
			/Respond with a single JSON object\.$/,
		);
	});

	it("does not append the JSON-keyword guard to the fallback system prompt when a prompt already mentions JSON", async () => {
		mocks.getSystemPrompt.mockReturnValue(
			"Decide whether this memory should be kept. Return JSON.",
		);
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						error: {
							message: "This response_format type is unavailable now",
							type: "invalid_request_error",
							code: "invalid_request_error",
						},
					}),
					{
						status: 400,
						headers: { "Content-Type": "application/json" },
					},
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: "chatcmpl-4",
						model: "provider-returned-model",
						created: 1_717_171_720,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
			);

		await sendJsonControlMessage("Evaluate this memory candidate", "model1", {
			systemPrompt: "context-compression",
			thinkingMode: "off",
			fetch,
			jsonSchema: {
				name: "control_result",
				strict: true,
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
			},
		});

		const fallbackBody = JSON.parse(String(fetch.mock.calls[1]?.[1]?.body));
		const fallbackSystemMessage = fallbackBody.messages.find(
			(m: { role: string }) => m.role === "system",
		);
		expect(fallbackSystemMessage.content).not.toMatch(
			/Respond with a single JSON object\./,
		);
	});

	it("preserves Qwen thinking controls when adding schema-guided JSON options", async () => {
		mocks.getConfig.mockReturnValue({
			requestTimeoutMs: 300_000,
			model1: {
				baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
				apiKey: "qwen-secret",
				modelName: "qwen3.6-plus",
				displayName: "Qwen Cloud",
				maxTokens: 8192,
				reasoningEffort: "high",
				thinkingType: null,
			},
			model2: {
				baseUrl: "",
				apiKey: "",
				modelName: "",
				displayName: "Model Two",
				maxTokens: null,
				reasoningEffort: null,
				thinkingType: null,
			},
		});
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "qwen3.6-plus",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			thinkingMode: "on",
			fetch,
			jsonSchema: {
				name: "control_result",
				strict: true,
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
			},
		});

		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.enable_thinking).toBe(true);
		expect(body.preserve_thinking).toBe(true);
		expect(body).not.toHaveProperty("reasoning_effort");
		expect(body.response_format).toEqual({
			type: "json_schema",
			json_schema: {
				name: "control_result",
				strict: true,
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
			},
		});
	});

	it("applies Qwen's default topP/topK sampling through the shared adapter when the caller sets no temperature", async () => {
		mocks.getConfig.mockReturnValue({
			requestTimeoutMs: 300_000,
			model1: {
				baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
				apiKey: "qwen-secret",
				modelName: "qwen3.6-plus",
				displayName: "Qwen Cloud",
				maxTokens: 8192,
				reasoningEffort: null,
				thinkingType: null,
			},
			model2: {
				baseUrl: "",
				apiKey: "",
				modelName: "",
				displayName: "Model Two",
				maxTokens: null,
				reasoningEffort: null,
				thinkingType: null,
			},
		});
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "qwen3.6-plus",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		// No `temperature` override here (rail-summary/title-generator's shape)
		// — the shared adapter's qwen default (0.6) should apply instead of the
		// flat CONTROL_MODEL_TEMPERATURE (0.1) constant.
		await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			fetch,
		});

		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.temperature).toBe(0.6);
		expect(body.top_p).toBe(0.95);
		expect(body.top_k).toBe(20);
	});

	it("keeps an explicit caller temperature (e.g. the classifier's/turn-acknowledgment's deterministic 0) while still applying topP/topK", async () => {
		mocks.getConfig.mockReturnValue({
			requestTimeoutMs: 300_000,
			model1: {
				baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
				apiKey: "qwen-secret",
				modelName: "qwen3.6-plus",
				displayName: "Qwen Cloud",
				maxTokens: 8192,
				reasoningEffort: null,
				thinkingType: null,
			},
			model2: {
				baseUrl: "",
				apiKey: "",
				modelName: "",
				displayName: "Model Two",
				maxTokens: null,
				reasoningEffort: null,
				thinkingType: null,
			},
		});
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "qwen3.6-plus",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			temperature: 0,
			fetch,
		});

		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.temperature).toBe(0);
		expect(body.top_p).toBe(0.95);
		expect(body.top_k).toBe(20);
	});

	it("does not apply Qwen sampling defaults to a non-Qwen control-model provider", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		// mockConfig()'s model1 (gpt-4.1) — the default beforeEach config — is not
		// in the qwen family.
		await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			fetch,
		});

		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.temperature).toBe(0.1);
		expect(body).not.toHaveProperty("top_p");
		expect(body).not.toHaveProperty("top_k");
	});

	it("preserves Kimi thinking controls when thinking is disabled", async () => {
		mocks.getConfig.mockReturnValue({
			requestTimeoutMs: 300_000,
			model1: {
				baseUrl: "https://api.moonshot.ai/v1",
				apiKey: "kimi-secret",
				modelName: "kimi-k2.6",
				displayName: "Kimi",
				maxTokens: 8192,
				reasoningEffort: "medium",
				thinkingType: "enabled",
			},
			model2: {
				baseUrl: "",
				apiKey: "",
				modelName: "",
				displayName: "Model Two",
				maxTokens: null,
				reasoningEffort: null,
				thinkingType: null,
			},
		});
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "kimi-k2.6",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			thinkingMode: "off",
			fetch,
		});

		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.thinking).toEqual({ type: "disabled" });
		expect(body).not.toHaveProperty("reasoning_effort");
		expect(body).not.toHaveProperty("reasoningEffort");
	});

	it("uses json_object mode when skipStructuredOutputs is true", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await sendJsonControlMessage("Return JSON", "model1", {
			systemPrompt: "context-compression",
			thinkingMode: "off",
			fetch,
			skipStructuredOutputs: true,
			jsonSchema: {
				name: "control_result",
				strict: true,
				schema: {
					type: "object",
					properties: { ok: { type: "boolean" } },
					required: ["ok"],
					additionalProperties: false,
				},
			},
		});

		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.response_format).toMatchObject({
			type: "json_object",
		});
		expect(body).not.toHaveProperty("strictJsonSchema");
	});

	it("returns model text when JSON mode finishes before parsed output is available", async () => {
		const partialJson = JSON.stringify({ ok: true });
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: partialJson,
								},
								finish_reason: "length",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			sendJsonControlMessage("Return JSON", "model1", {
				systemPrompt: "context-compression",
				thinkingMode: "off",
				fetch,
				skipStructuredOutputs: true,
				jsonSchema: {
					name: "control_result",
					strict: true,
					schema: {
						type: "object",
						properties: { ok: { type: "boolean" } },
						required: ["ok"],
						additionalProperties: false,
					},
				},
			}),
		).resolves.toEqual(
			expect.objectContaining({
				text: partialJson,
				rawResponse: expect.objectContaining({
					choices: [
						expect.objectContaining({
							finish_reason: "length",
						}),
					],
				}),
			}),
		);
	});

	it("can return an empty truncated JSON-mode response so callers can retry with more tokens", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: null,
									reasoning:
										"The model spent the small completion budget reasoning.",
								},
								finish_reason: "length",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 256,
							total_tokens: 267,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			sendJsonControlMessage("Return JSON", "model1", {
				systemPrompt: "context-compression",
				thinkingMode: "off",
				fetch,
				maxTokens: 256,
				skipStructuredOutputs: true,
				allowEmptyTextOnLengthFinish: true,
				jsonSchema: {
					name: "control_result",
					strict: true,
					schema: {
						type: "object",
						properties: { ok: { type: "boolean" } },
						required: ["ok"],
						additionalProperties: false,
					},
				},
			}),
		).resolves.toEqual(
			expect.objectContaining({
				text: "",
				rawResponse: expect.objectContaining({
					choices: [
						expect.objectContaining({
							finish_reason: "length",
						}),
					],
				}),
			}),
		);
		const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
		expect(body.response_format).toMatchObject({
			type: "json_object",
		});
	});

	it("can opt into reasoning fallback for schema-guided JSON control responses", async () => {
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(
					JSON.stringify({
						id: "chatcmpl-1",
						model: "provider-returned-model",
						created: 1_717_171_717,
						choices: [
							{
								index: 0,
								message: {
									role: "assistant",
									content: "",
									reasoning: JSON.stringify({ ok: true }),
								},
								finish_reason: "stop",
							},
						],
						usage: {
							prompt_tokens: 11,
							completion_tokens: 7,
							total_tokens: 18,
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				),
		);

		await expect(
			sendJsonControlMessage("Return JSON", "model1", {
				systemPrompt: "context-compression",
				thinkingMode: "on",
				fetch,
				allowReasoningFallback: true,
				jsonSchema: {
					name: "control_result",
					schema: {
						type: "object",
						properties: { ok: { type: "boolean" } },
						required: ["ok"],
					},
				},
			}),
		).resolves.toEqual(
			expect.objectContaining({
				text: JSON.stringify({ ok: true }),
				rawResponse: expect.objectContaining({
					model: "provider-returned-model",
				}),
			}),
		);
	});

	const cutOffText = '{"verdicts":[{"itemId":"synthetic","ver';
	const schemaOptions = {
		systemPrompt: "context-compression",
		jsonSchema: {
			name: "control_result",
			schema: {
				type: "object",
				properties: { verdicts: { type: "array" } },
				required: ["verdicts"],
			},
		},
	};
	const reply = (content: string, finishReason: string) =>
		Response.json({
			id: "chatcmpl-1",
			model: "provider-returned-model",
			choices: [
				{
					index: 0,
					message: { role: "assistant", content },
					finish_reason: finishReason,
				},
			],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		});
	const unsupportedSchema = () =>
		Response.json(
			{
				error: {
					message: "response_format json_schema is not supported",
					type: "invalid_request_error",
				},
			},
			{ status: 400 },
		);

	it.each([
		["the first call", false],
		["the JSON fallback call", true],
	])(
		"returns the text, body and usage of a reply cut off by the length limit on %s",
		async (_name, viaFallback) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				reply(cutOffText, "length"),
			);
			if (viaFallback)
				fetch.mockImplementationOnce(async () => unsupportedSchema());

			await expect(
				sendJsonControlMessage("Return JSON", "model1", {
					...schemaOptions,
					fetch,
				}),
			).resolves.toEqual({
				text: cutOffText,
				rawResponse: expect.objectContaining({
					model: "provider-returned-model",
				}),
				modelId: "model1",
				modelDisplayName: "Model One",
				usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18 },
			});
			expect(fetch).toHaveBeenCalledTimes(viaFallback ? 2 : 1);
		},
	);

	it.each([
		["the first call", false],
		["the JSON fallback call", true],
	])(
		"still throws for a finished reply that is not JSON on %s",
		async (_name, viaFallback) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				reply(cutOffText, "stop"),
			);
			if (viaFallback)
				fetch.mockImplementationOnce(async () => unsupportedSchema());

			await expect(
				sendJsonControlMessage("Return JSON", "model1", {
					...schemaOptions,
					fetch,
				}),
			).rejects.toMatchObject({ name: "AI_NoObjectGeneratedError" });
		},
	);

	it.each([
		["the first call", false],
		["the JSON fallback call", true],
	])(
		"reads the reasoning of a cut-off reply that holds only spaces on %s",
		async (_name, viaFallback) => {
			const fetch = vi.fn<typeof globalThis.fetch>(async () =>
				Response.json({
					choices: [
						{
							index: 0,
							message: {
								role: "assistant",
								content: " \n",
								reasoning_content: "synthetic reasoning",
							},
							finish_reason: "length",
						},
					],
				}),
			);
			const send = (allowReasoningFallback: boolean) => {
				if (viaFallback)
					fetch.mockImplementationOnce(async () => unsupportedSchema());
				return sendJsonControlMessage("Return JSON", "model1", {
					...schemaOptions,
					allowReasoningFallback,
					fetch,
				});
			};

			await expect(send(true)).resolves.toMatchObject({
				text: "synthetic reasoning",
			});
			await expect(send(false)).rejects.toMatchObject({
				name: "AI_NoObjectGeneratedError",
			});
		},
	);
});
