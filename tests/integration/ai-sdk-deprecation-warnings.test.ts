// A streamed and a plain call on both of the app's model paths, through the real
// AI SDK: it must report no deprecation but the `image` part, which stays so a
// stored pause can be read after a rollback. `system` warns nobody, and reaches
// the engine's request through a spread no source scan can follow, so what the
// SDK is handed is checked here too.
import type * as Ai from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildNormalChatModelRunProviderOptions } from "$lib/server/services/normal-chat-model";
import { buildCurrentUserMessage } from "$lib/server/services/vision/turn-images";
import * as H from "./ai-sdk-boundary.test-helpers";

const sdk = vi.hoisted(() => ({ calls: 0, systemOptions: [] as string[] }));
vi.mock("ai", async (original) => {
	const real = await original<typeof Ai>();
	// Passes the call on unchanged, noting a `system` in the request or in what
	// a step's preparation returns.
	const watch =
		<T extends (request: never) => unknown>(run: T) =>
		(request: Parameters<T>[0]) => {
			const options = request as Ai.ToolLoopAgentSettings & {
				system?: unknown;
			};
			sdk.calls++;
			if (options.system !== undefined) sdk.systemOptions.push("request");
			const { prepareStep } = options;
			return run({
				...(options as object),
				...(prepareStep && {
					prepareStep: async (step: Parameters<typeof prepareStep>[0]) => {
						const prepared = await prepareStep(step);
						if (prepared && "system" in prepared)
							sdk.systemOptions.push("prepared step");
						return prepared;
					},
				}),
			} as never);
		};
	return {
		...real,
		generateText: watch(real.generateText),
		streamText: watch(real.streamText),
	};
});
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

const PNG =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("AI SDK deprecations", () => {
	const previous = globalThis.AI_SDK_LOG_WARNINGS;
	let deprecated: string[];

	beforeEach(() => {
		deprecated = [];
		sdk.calls = 0;
		sdk.systemOptions.length = 0;
		globalThis.AI_SDK_LOG_WARNINGS = ({ warnings }) => {
			for (const warning of warnings)
				if (warning.type === "deprecated") deprecated.push(warning.setting);
		};
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});
	afterEach(() => {
		globalThis.AI_SDK_LOG_WARNINGS = previous;
		vi.restoreAllMocks();
	});

	it.each(
		(["engine", "older"] as const).flatMap((path) =>
			(["streaming", "plain"] as const).map(
				(transport) => [path, transport] as const,
			),
		),
	)(
		"%s path, %s: a turn with a tool and a picture",
		async (path, transport) => {
			const image = {
				base64: PNG,
				mediaType: "image/png" as const,
				width: 1,
				height: 1,
				estimatedTokens: 1,
			};
			// Only a model that can see is sent the picture, and a set reasoning
			// effort gives the request provider options of its own.
			const provider = {
				...H.primaryProvider,
				reasoningEffort: "low" as const,
				capabilities: { imageMessageParts: { supported: true } },
			};
			const h = (path === "engine" ? H.engine : H.older)(transport, {
				primary: [(c) => H.respond(c.transport, { call: "c1" })],
				params: {
					system: "Synthetic system prompt.",
					provider,
					messages: [
						buildCurrentUserMessage("What is this?", [
							{ number: 1, name: "dot.png", image },
						] as Parameters<typeof buildCurrentUserMessage>[1]),
					],
					providerOptions: buildNormalChatModelRunProviderOptions(
						provider,
						"on",
					),
				},
			});

			await h.observe();

			// The turn really went through: the tool ran and the model was asked again.
			expect(h.runs()).toEqual([1, 0]);
			expect(h.asked()).toEqual([2, 0]);
			expect(sdk.calls).toBeGreaterThan(0);
			expect(sdk.systemOptions).toEqual([]);
			expect(h.network.to(H.PRIMARY)[0]?.body.reasoning_effort).toBe("low");
			// Seeing the one expected warning proves the collector is wired.
			expect(new Set(deprecated)).toEqual(new Set(['"image" content part']));
		},
	);
});
