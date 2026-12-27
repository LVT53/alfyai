import type { ModelMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createModelCapabilitySet } from "$lib/model-capabilities";
import type { RuntimeConfig } from "$lib/server/config-store";
import type {
	DepthAppliedProfile,
	DepthMetadata,
} from "$lib/server/services/chat-turn/depth-metadata-types";
import { emptyTurnPictureIndex } from "$lib/server/services/images/turn-pictures";
import { resolvePromptContextLimits } from "$lib/server/services/normal-chat-context";
import type { NormalChatModelRunProvider } from "$lib/server/services/normal-chat-model";
import { estimateTokenCount } from "$lib/utils/tokens";
import { estimateHistoryMessagesTokens } from "./conversation-history";

const mocks = vi.hoisted(() => ({
	prepareOutboundChatContext: vi.fn(),
	listSkillCatalogueEntries: vi.fn(),
	seedBuiltInSystemSkillDefinitions: vi.fn(),
	sendJsonControlMessage: vi.fn(),
	scheduleImageDescriptions: vi.fn(),
	resolveTurnInstructions: vi.fn(),
	resolveTurnTimeZone: vi.fn(),
	isPictureMakingOnFor: vi.fn(async (_userId: string) => true),
	skillDraftGuidance:
		"## Drafting a skill\n<skill_control_v1></skill_control_v1>",
}));

const configState = vi.hoisted(() => ({
	composerCommandRegistryEnabled: true,
	// No picture or video server unless a test sets one.
	comfyuiUrl: "",
	comfyuiLtxUrl: "",
}));

vi.mock("$lib/server/config-store", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("$lib/server/config-store")>();
	return {
		...actual,
		getConfig: () => ({
			...actual.getConfig(),
			composerCommandRegistryEnabled:
				configState.composerCommandRegistryEnabled,
			comfyuiUrl: configState.comfyuiUrl,
			comfyuiLtxUrl: configState.comfyuiLtxUrl,
		}),
	};
});

// The person's own switch is the database; its read is held in
// images/picture-making.test.ts. So is the picture filter's.
vi.mock("$lib/server/services/images/picture-making", () => ({
	isPictureMakingOnFor: mocks.isPictureMakingOnFor,
}));
vi.mock("$lib/server/services/images/picture-check/policy", () => ({
	isExplicitFilterOnFor: async () => true,
	isExplicitVariantAllowedFor: async () => false,
}));

vi.mock("$lib/server/services/instructions", () => ({
	resolveTurnInstructions: mocks.resolveTurnInstructions,
}));

// The stored zone is the database; its own read is held in turn-time-zone.test.ts.
vi.mock("$lib/server/services/chat-turn/turn-time-zone", () => ({
	resolveTurnTimeZone: mocks.resolveTurnTimeZone,
}));

vi.mock("$lib/server/services/skills/prompt-context", () => ({
	listSkillCatalogueEntries: mocks.listSkillCatalogueEntries,
	// Rendering is covered by skills/prompt-context.test.ts; this stub only
	// has to prove the catalogue and the drafting rules reach context
	// preparation.
	buildSkillCatalogueBlock: (entries: unknown[]) =>
		entries.length > 0 ? `## Skills available\n- ${entries.length}` : null,
	SKILL_DRAFT_GUIDANCE: mocks.skillDraftGuidance,
}));

vi.mock("$lib/server/services/skills/user-skills", () => ({
	seedBuiltInSystemSkillDefinitions: mocks.seedBuiltInSystemSkillDefinitions,
}));

vi.mock("$lib/server/services/normal-chat-control-model", () => ({
	sendJsonControlMessage: mocks.sendJsonControlMessage,
}));

vi.mock("$lib/server/services/vision/describe", () => ({
	scheduleImageDescriptions: mocks.scheduleImageDescriptions,
}));

// The question store is the database; the tool's own decisions are held in
// normal-chat-tools/ask-user.test.ts, and this file only checks what reaches it.
vi.mock("$lib/server/services/chat-turn/ask-questions", () => ({
	recordAskQuestion: vi.fn(async () => ({ id: "question-1" })),
}));

vi.mock("$lib/server/services/normal-chat-context", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("$lib/server/services/normal-chat-context")
		>();
	return {
		...actual,
		// Each test hands back only the fields it reads. The real function always
		// returns the pictures of the message (none when there are none), and the
		// helper reads them to describe the ones it sends.
		prepareOutboundChatContext: async (...args: unknown[]) => ({
			currentImages: [],
			turnPictureImages: [],
			turnPictures: { pictures: [], byNumber: () => null, metadata: null },
			...(await mocks.prepareOutboundChatContext(...args)),
		}),
	};
});

import { toolCallOptions } from "../normal-chat-tools/tool-options.test-helpers";
import {
	createToolPack,
	type DepthEffort,
	estimateTurnPromptTokens,
	type PreparedModelContext,
	prepareOutboundContext,
	resolveActiveDepthEffort,
	resolveProviderRuntime,
} from "./shared-normal-chat-model-run-helpers";

const runtimeConfig = {
	systemPrompt: "",
	model1: {
		baseUrl: "https://openai-compatible.example/v1",
		apiKey: "model-1-secret",
		modelName: "gpt-4.1",
		displayName: "Model One",
		systemPrompt: "You are a helpful assistant.",
		maxTokens: 2048,
		reasoningEffort: "high",
		thinkingType: null,
	},
	model1MaxModelContext: 1_000_000,
	model1CompactionUiThreshold: 800_000,
	model1TargetConstructedContext: 900_000,
	model2MaxModelContext: 250_000,
	model2CompactionUiThreshold: 200_000,
	model2TargetConstructedContext: 225_000,
} as RuntimeConfig;

describe("resolvePromptContextLimits", () => {
	it("derives provider-specific limits from a provider max context", () => {
		expect(
			resolvePromptContextLimits({
				modelId: "provider:provider-1:model-1",
				provider: { maxModelContext: 200_000 },
				runtimeConfig,
			}),
		).toEqual({
			maxModelContext: 200_000,
			compactionUiThreshold: 160_000,
			targetConstructedContext: 180_000,
		});
	});

	it("keeps built-in runtime config limits for built-in models", () => {
		expect(
			resolvePromptContextLimits({
				modelId: "model2",
				provider: {},
				runtimeConfig,
			}),
		).toEqual({
			maxModelContext: 250_000,
			compactionUiThreshold: 200_000,
			targetConstructedContext: 225_000,
		});
	});
});

// --- Shared helper characterization tests ---
//
// `resolveActiveDepthEffort` is the one helper that can be unit-tested
// without standing up the external services (provider resolution, context
// prep, tool creation) the other shared helpers delegate to. Those heavier
// helpers are covered through the plain/streaming entry-point suites.

const baseDepthMetadata: DepthMetadata = {
	requested: "thorough",
	appliedProfile: "maximum",
	fallback: false,
	signals: {
		groundingNeed: "required",
		contextBreadth: "broad",
		outputRoom: "expanded",
		toolUse: "source_heavy",
	},
};

// A minimal-but-shaped DepthEffort fixture. resolveActiveDepthEffort is a
// typed passthrough, so the rest can be sparse as long as the types line up;
// cast through unknown to satisfy the type.
const sampleDepthEffort = {
	depthMetadata: baseDepthMetadata,
	webSourceBudget: { maxSources: 12, sourceExpansion: true },
	maxToolSteps: 28,
	grounding: {
		guidance: "strict",
		externalEvidence: "required",
		forceWebSearch: false,
	},
} as unknown as NonNullable<DepthEffort>;

describe("resolveActiveDepthEffort", () => {
	it("returns null when there is no depth effort to resolve", () => {
		expect(resolveActiveDepthEffort(null)).toBeNull();
	});

	it("passes the resolved depth effort through unchanged", () => {
		const result = resolveActiveDepthEffort(sampleDepthEffort);
		expect(result).not.toBeNull();
		expect(result?.depthMetadata).toBe(baseDepthMetadata);
		expect(result?.maxToolSteps).toBe(28);
		expect(result?.webSourceBudget).toEqual({
			maxSources: 12,
			sourceExpansion: true,
		});
	});
});

// --- Depth profiles must not touch per-model budgets ---
//
// A reasoning-depth profile controls provider reasoning and the tool/source
// budget only. The constructed-context target and the model's max output
// tokens handed to context preparation are fixed per model and must be
// byte-identical across all four profiles (and independent of the breadth /
// output-room signals the classifier attaches).

describe("depth profiles keep per-model context and output budgets fixed", () => {
	const overrideProvider: NormalChatModelRunProvider = {
		id: "provider-1",
		name: "fireworks",
		displayName: "Fireworks",
		baseUrl: "https://api.fireworks.ai/inference/v1",
		modelName: "gpt-4.1",
		apiKey: "provider-secret",
		maxOutputTokens: 4096,
		maxModelContext: 200_000,
		reasoningEffort: "high",
	};
	const profiles: DepthAppliedProfile[] = [
		"off",
		"standard",
		"extended",
		"maximum",
	];

	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
	});

	it("passes identical context limits and max output tokens to context prep for every profile", async () => {
		const seen: Array<{
			profile: DepthAppliedProfile;
			maxTokens: number | null | undefined;
			contextLimits: unknown;
			maxToolSteps: number;
		}> = [];

		for (const profile of profiles) {
			const params = {
				userId: "user-1",
				runtimeConfig,
				message: "Compare every option and write a full report.",
				conversationId: "conv-1",
				modelId: "provider:provider-1:gpt-4.1" as const,
				overrideProvider,
				depthMetadata: {
					requested: profile === "off" ? "quick" : "thorough",
					appliedProfile: profile,
					fallback: false,
					signals: {
						groundingNeed: "required",
						contextBreadth: profile === "off" ? "narrow" : "broad",
						outputRoom: profile === "off" ? "concise" : "expanded",
						toolUse: "source_heavy",
					},
				} satisfies DepthMetadata,
			};
			const runtime = await resolveProviderRuntime(params);
			const activeDepthEffort = resolveActiveDepthEffort(runtime.depthEffort);
			expect(activeDepthEffort).not.toBeNull();
			if (!activeDepthEffort) throw new Error("expected active depth effort");

			await prepareOutboundContext(
				params,
				runtime,
				activeDepthEffort,
				new Set(),
			);
			const call = mocks.prepareOutboundChatContext.mock.lastCall?.[0];
			seen.push({
				profile,
				maxTokens: call.modelConfig.maxTokens,
				contextLimits: call.contextLimits,
				maxToolSteps: call.reasoningDepthEffort.maxToolSteps,
			});
		}

		const expectedContextLimits = resolvePromptContextLimits({
			modelId: "provider:provider-1:gpt-4.1",
			provider: overrideProvider,
			runtimeConfig,
		});
		for (const entry of seen) {
			expect(entry.maxTokens).toBe(4096);
			expect(entry.contextLimits).toEqual(expectedContextLimits);
		}
		expect(new Set(seen.map((entry) => entry.maxTokens)).size).toBe(1);
		expect(
			new Set(seen.map((entry) => JSON.stringify(entry.contextLimits))).size,
		).toBe(1);
		// Depth still reaches context prep through the tool budget.
		expect(seen.map((entry) => entry.maxToolSteps)).toEqual(
			[...seen.map((entry) => entry.maxToolSteps)].sort((a, b) => a - b),
		);
		expect(seen[0]?.maxToolSteps).toBeLessThan(seen.at(-1)?.maxToolSteps ?? 0);
	});

	it("seeds the built-in system packs before building the catalogue, once per process", async () => {
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
		mocks.listSkillCatalogueEntries.mockReset();
		mocks.listSkillCatalogueEntries.mockResolvedValue([{ id: "system:a" }]);
		mocks.seedBuiltInSystemSkillDefinitions.mockReset();
		mocks.seedBuiltInSystemSkillDefinitions.mockResolvedValue(undefined);

		const params = {
			userId: "user-1",
			runtimeConfig,
			message: "Critique this plan.",
			conversationId: "conv-1",
			modelId: "provider:provider-1:gpt-4.1" as const,
			overrideProvider,
		};
		const runtime = await resolveProviderRuntime(params);

		await prepareOutboundContext(params, runtime, null, new Set());
		await prepareOutboundContext(params, runtime, null, new Set());

		// The chat turn is the primary consumer of built-in packs now: it must
		// not depend on someone having opened the composer skill picker or the
		// Skills settings tab to seed (and refresh) them first.
		expect(mocks.seedBuiltInSystemSkillDefinitions).toHaveBeenCalledWith(
			"user-1",
		);
		expect(mocks.seedBuiltInSystemSkillDefinitions).toHaveBeenCalledTimes(1);
		// The catalogue is asked for by user alone: it is English whatever the
		// person writes or the account is shown in.
		expect(mocks.listSkillCatalogueEntries).toHaveBeenLastCalledWith("user-1");
		expect(
			mocks.prepareOutboundChatContext.mock.lastCall?.[0].skillCatalogueBlock,
		).toContain("## Skills available");
		// The drafting rules for a skill ride the same per-turn packet: the
		// card they produce is saved through the same registry gate.
		expect(
			mocks.prepareOutboundChatContext.mock.lastCall?.[0].skillDraftGuidance,
		).toBe(mocks.skillDraftGuidance);
	});

	it("withholds the skill catalogue and drafting rules when the composer registry is off", async () => {
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
		mocks.listSkillCatalogueEntries.mockReset();
		mocks.seedBuiltInSystemSkillDefinitions.mockReset();
		configState.composerCommandRegistryEnabled = false;

		try {
			const params = {
				userId: "user-1",
				runtimeConfig,
				message: "Make this a skill.",
				conversationId: "conv-1",
				modelId: "provider:provider-1:gpt-4.1" as const,
				overrideProvider,
			};
			const runtime = await resolveProviderRuntime(params);

			await prepareOutboundContext(params, runtime, null, new Set());

			const call = mocks.prepareOutboundChatContext.mock.lastCall?.[0];
			expect(call.skillCatalogueBlock).toBeNull();
			expect(call.skillDraftGuidance).toBeNull();
			expect(mocks.listSkillCatalogueEntries).not.toHaveBeenCalled();
		} finally {
			configState.composerCommandRegistryEnabled = true;
		}
	});
});

describe("prepareOutboundContext automatic context compression wiring", () => {
	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
	});

	// Automatic compression returns `missing_control_message_sender` without
	// ever measuring the prompt when no sender is injected. The chat turn is
	// its only production caller, so the turn must hand context preparation
	// the same JSON control sender the manual compression route uses.
	it("hands context preparation the JSON control sender and the turn's abort signal", async () => {
		const params = {
			userId: "user-1",
			runtimeConfig,
			message: "Continue where we left off.",
			conversationId: "conv-1",
			modelId: "model1" as const,
			user: { id: "user-1" },
			signal: new AbortController().signal,
		};
		const runtime = await resolveProviderRuntime({
			...params,
			overrideProvider: {
				id: "provider-1",
				name: "local",
				displayName: "Local",
				baseUrl: "http://local-model/v1",
				modelName: "local-model",
				apiKey: "local-key",
			} as NormalChatModelRunProvider,
		});
		mocks.sendJsonControlMessage.mockResolvedValue({ text: "{}" });

		await prepareOutboundContext(params, runtime, null, new Set());

		const call = mocks.prepareOutboundChatContext.mock.lastCall?.[0];
		expect(call.signal).toBe(params.signal);
		const options = { systemPrompt: "compress" };
		await expect(
			call.compressionControlMessageSender("payload", "model1", options),
		).resolves.toEqual({ text: "{}" });
		expect(mocks.sendJsonControlMessage).toHaveBeenCalledWith(
			"payload",
			"model1",
			options,
		);
	});
});

describe("prepareOutboundContext pictures wiring", () => {
	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
	});

	const provider = (
		capabilities: NormalChatModelRunProvider["capabilities"],
	): NormalChatModelRunProvider => ({
		id: "provider-1",
		name: "local",
		displayName: "Local",
		baseUrl: "http://local-model/v1",
		modelName: "local-model",
		apiKey: "local-key",
		...(capabilities ? { capabilities } : {}),
	});

	async function collectImagesFor(
		capabilities: NormalChatModelRunProvider["capabilities"],
	) {
		const params = {
			userId: "user-1",
			runtimeConfig,
			message: "What is in this photo?",
			conversationId: "conv-1",
			modelId: "model1" as const,
			user: { id: "user-1" },
			overrideProvider: provider(capabilities),
		};
		const runtime = await resolveProviderRuntime(params);
		await prepareOutboundContext(params, runtime, null, new Set());
		return mocks.prepareOutboundChatContext.mock.lastCall?.[0].collectImages;
	}

	it("asks for the pictures of a message when the model is marked as able to see", async () => {
		await expect(
			collectImagesFor(
				createModelCapabilitySet({
					imageMessageParts: {
						state: "manual_override",
						supported: true,
						source: "manual_override",
					},
				}),
			),
		).resolves.toBe(true);
	});

	it.each([
		["no capability evidence", undefined],
		[
			"capability evidence that says nothing of images",
			createModelCapabilitySet({}),
		],
		[
			"an image capability that is not supported",
			createModelCapabilitySet({
				imageMessageParts: { state: "not_detected", source: "probe" },
			}),
		],
	])("does not when the model has %s", async (_label, capabilities) => {
		await expect(collectImagesFor(capabilities)).resolves.toBe(false);
	});
});

describe("prepareOutboundContext picture descriptions", () => {
	const seeingProvider: NormalChatModelRunProvider = {
		id: "provider-1",
		name: "local",
		displayName: "Local",
		baseUrl: "http://local-model/v1",
		modelName: "local-model",
		apiKey: "local-key",
		capabilities: createModelCapabilitySet({
			imageMessageParts: {
				state: "manual_override",
				supported: true,
				source: "manual_override",
			},
		}),
	};
	const picture = (name: string) => ({
		artifactId: `artifact-${name}`,
		name,
		image: {
			base64: "QUJD",
			mediaType: "image/jpeg" as const,
			width: 64,
			height: 48,
			estimatedTokens: 6,
		},
	});

	async function prepareTurnWith(
		images: ReturnType<typeof picture>[],
		schedule: () => unknown = () => undefined,
		// Every picture sent: by default the uploads alone.
		turnPictureImages: unknown[] = images,
	) {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.scheduleImageDescriptions.mockReset();
		mocks.scheduleImageDescriptions.mockImplementation(schedule);
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			currentImages: images,
			turnPictureImages,
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
		const params = {
			userId: "user-1",
			runtimeConfig,
			message: "What is in this photo?",
			conversationId: "conv-1",
			modelId: "model1" as const,
			user: { id: "user-1" },
			overrideProvider: seeingProvider,
		};
		const runtime = await resolveProviderRuntime(params);
		const prepared = await prepareOutboundContext(
			params,
			runtime,
			null,
			new Set(),
		);
		return { prepared, runtime };
	}

	it("hands the pictures the model was sent to the describer, once the context is prepared", async () => {
		const images = [picture("kitchen.jpg"), picture("garden.png")];

		const { prepared, runtime } = await prepareTurnWith(images);

		expect(prepared.currentImages).toBe(images);
		expect(mocks.scheduleImageDescriptions).toHaveBeenCalledTimes(1);
		expect(mocks.scheduleImageDescriptions).toHaveBeenCalledWith({
			userId: "user-1",
			provider: runtime.provider,
			images,
		});
		expect(
			mocks.prepareOutboundChatContext.mock.invocationCallOrder[0],
		).toBeLessThan(mocks.scheduleImageDescriptions.mock.invocationCallOrder[0]);
	});

	it("describes the uploads and never a picture that is an image file (R15)", async () => {
		const upload = picture("kitchen.jpg");
		const openPicture = {
			number: 2,
			name: "Cosy living room (open in the panel)",
			image: upload.image,
		};

		const { prepared, runtime } = await prepareTurnWith([upload], undefined, [
			upload,
			openPicture,
		]);

		expect(prepared.turnPictureImages).toHaveLength(2);
		expect(mocks.scheduleImageDescriptions).toHaveBeenCalledWith({
			userId: "user-1",
			provider: runtime.provider,
			images: [upload],
		});
	});

	it("asks for no description for a turn whose only picture is the open one", async () => {
		await prepareTurnWith([], undefined, [
			{
				number: 1,
				name: "Cosy living room (open in the panel)",
				image: picture("x.jpg").image,
			},
		]);

		expect(mocks.scheduleImageDescriptions).not.toHaveBeenCalled();
	});

	it("asks for no description when the turn carries no picture", async () => {
		await prepareTurnWith([]);

		expect(mocks.scheduleImageDescriptions).not.toHaveBeenCalled();
	});

	it("does not wait for the descriptions", async () => {
		// A describer that never finishes must not hold the turn.
		await expect(
			prepareTurnWith([picture("kitchen.jpg")], () => new Promise(() => {})),
		).resolves.toBeDefined();
	});
});

describe("estimateTurnPromptTokens", () => {
	const prepared = (images: PreparedModelContext["currentImages"]) =>
		({
			inputValue: "prepared",
			turnGuidance: "",
			historyMessages: [],
			currentImages: images,
			turnPictureImages: images,
			systemPrompt: "system",
		}) as unknown as PreparedModelContext;
	const picture = (estimatedTokens: number) => ({
		number: 1,
		artifactId: "a",
		name: "a.jpg",
		image: {
			base64: "QUJD",
			mediaType: "image/jpeg" as const,
			width: 64,
			height: 48,
			estimatedTokens,
		},
	});

	it("adds what the pictures of the message cost, each by its own size", () => {
		const without = estimateTurnPromptTokens({
			prepared: prepared([]),
			inputValue: "hello",
			tools: undefined,
		});
		const withPictures = estimateTurnPromptTokens({
			prepared: prepared([picture(1_900), picture(2_500)]),
			inputValue: "hello",
			tools: undefined,
		});

		expect(withPictures - without).toBe(4_400);
	});

	it("is unchanged for a prepared context that carries no pictures at all", () => {
		const bare = {
			inputValue: "prepared",
			systemPrompt: "system",
		} as unknown as PreparedModelContext;

		expect(
			estimateTurnPromptTokens({
				prepared: bare,
				inputValue: "hello",
				tools: undefined,
			}),
		).toBe(
			estimateTurnPromptTokens({
				prepared: prepared([]),
				inputValue: "hello",
				tools: undefined,
			}),
		);
	});

	// Review Focus 4 (docs/plans/ask-me-first): a resume sends the reply so far after
	// the person's message, so a long first segment (a big page read before the
	// question) is part of what the provider is sent.
	it("counts the continuation in the prompt estimate", () => {
		const continuation: ModelMessage[] = [
			{
				role: "tool",
				content: [
					{
						type: "tool-result",
						toolCallId: "call-1",
						toolName: "fetch_url",
						output: {
							type: "json",
							value: { page: "A long page. ".repeat(500) },
						},
					},
				],
			},
		];
		const without = estimateTurnPromptTokens({
			prepared: prepared([]),
			inputValue: "hello",
			tools: undefined,
		});
		const withContinuation = estimateTurnPromptTokens({
			prepared: prepared([]),
			inputValue: "hello",
			tools: undefined,
			continuationMessages: continuation,
		});

		expect(withContinuation - without).toBe(
			estimateHistoryMessagesTokens(continuation, estimateTokenCount),
		);
		expect(withContinuation - without).toBeGreaterThan(1_000);
	});

	it("is unchanged for an empty continuation", () => {
		const base = {
			prepared: prepared([]),
			inputValue: "hello",
			tools: undefined,
		};

		expect(
			estimateTurnPromptTokens({ ...base, continuationMessages: [] }),
		).toBe(estimateTurnPromptTokens(base));
	});
});

describe("prepareOutboundContext standing instructions wiring", () => {
	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
		mocks.resolveTurnInstructions.mockReset();
		mocks.resolveTurnInstructions.mockResolvedValue({
			personal: null,
			project: null,
		});
	});

	// Prompt assembly renders instructions and never reads for them, so the one
	// resolution per turn has to happen here and travel as data. If this wiring
	// is dropped the feature goes quiet without a single test failing in the
	// context suite, which only ever passes instructions in by hand.
	it("resolves the turn's standing instructions once and hands them to context preparation", async () => {
		mocks.resolveTurnInstructions.mockResolvedValue({
			personal: "Use metric units.",
			project: null,
		});
		const params = {
			userId: "user-1",
			runtimeConfig,
			message: "Continue where we left off.",
			conversationId: "conv-1",
			modelId: "model1" as const,
			user: { id: "user-1" },
		};
		const runtime = await resolveProviderRuntime({
			...params,
			overrideProvider: {
				id: "provider-1",
				name: "local",
				displayName: "Local",
				baseUrl: "http://local-model/v1",
				modelName: "local-model",
				apiKey: "local-key",
			} as NormalChatModelRunProvider,
		});

		await prepareOutboundContext(params, runtime, null, new Set());

		expect(mocks.resolveTurnInstructions).toHaveBeenCalledTimes(1);
		expect(mocks.resolveTurnInstructions).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
		});
		expect(
			mocks.prepareOutboundChatContext.mock.lastCall?.[0].instructions,
		).toEqual({ personal: "Use metric units.", project: null });
	});
});

// "Pictures and videos" (Settings > Profile) is the person's own switch. The
// guidance says it is off only when the install could otherwise make them: a
// person pointed at a switch that changes nothing would be sent on a hunt.
describe("prepareOutboundContext and the Pictures and videos switch", () => {
	const params = {
		userId: "user-1",
		runtimeConfig,
		message: "Draw a fox.",
		conversationId: "conv-1",
		modelId: "model1" as const,
		user: { id: "user-1" },
		overrideProvider: {
			id: "provider-1",
			name: "local",
			displayName: "Local",
			baseUrl: "http://local-model/v1",
			modelName: "local-model",
			apiKey: "local-key",
		} as NormalChatModelRunProvider,
	};

	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
		});
		mocks.resolveTurnInstructions.mockResolvedValue({
			personal: null,
			project: null,
		});
		mocks.isPictureMakingOnFor.mockReset();
		configState.comfyuiUrl = "";
		configState.comfyuiLtxUrl = "";
	});

	async function preparedWith(on: boolean) {
		mocks.isPictureMakingOnFor.mockResolvedValue(on);
		const runtime = await resolveProviderRuntime(params);
		await prepareOutboundContext(params, runtime, null, new Set());
		return mocks.prepareOutboundChatContext.mock.lastCall?.[0];
	}

	it("tells context preparation the person switched them off, reading that person's own switch", async () => {
		configState.comfyuiUrl = "http://comfy.example";
		const sent = await preparedWith(false);
		expect(mocks.isPictureMakingOnFor).toHaveBeenCalledTimes(1);
		expect(mocks.isPictureMakingOnFor).toHaveBeenCalledWith("user-1");
		expect(sent.pictureMaking).toBe("switched_off");
	});

	it("says so with only a video server too", async () => {
		configState.comfyuiLtxUrl = "http://ltx.example";
		expect((await preparedWith(false)).pictureMaking).toBe("switched_off");
	});

	it("tells it the turn can make them while the switch is on", async () => {
		configState.comfyuiUrl = "http://comfy.example";
		expect((await preparedWith(true)).pictureMaking).toBe("offered");
	});

	it("tells a turn that has no tools at all nothing, and reads no switch for it", async () => {
		configState.comfyuiUrl = "http://comfy.example";
		mocks.isPictureMakingOnFor.mockResolvedValue(false);
		const toolless = { ...params, disableTools: true };
		const runtime = await resolveProviderRuntime(toolless);
		await prepareOutboundContext(toolless, runtime, null, new Set());
		expect(
			mocks.prepareOutboundChatContext.mock.lastCall?.[0].pictureMaking,
		).toBeUndefined();
		expect(mocks.isPictureMakingOnFor).not.toHaveBeenCalled();
	});

	it("tells it nothing when the install makes neither pictures nor videos", async () => {
		expect((await preparedWith(false)).pictureMaking).toBeUndefined();
		expect((await preparedWith(true)).pictureMaking).toBeUndefined();
	});
});

describe("prepareOutboundContext time zone wiring", () => {
	const provider = {
		id: "provider-1",
		name: "local",
		displayName: "Local",
		baseUrl: "http://local-model/v1",
		modelName: "local-model",
		apiKey: "local-key",
	} as NormalChatModelRunProvider;
	const params = {
		userId: "user-1",
		runtimeConfig,
		message: "What time is it?",
		conversationId: "conv-1",
		modelId: "model1" as const,
		user: { id: "user-1" },
	};

	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
		mocks.resolveTurnInstructions.mockReset();
		mocks.resolveTurnInstructions.mockResolvedValue({
			personal: null,
			project: null,
		});
		mocks.resolveTurnTimeZone.mockReset();
	});

	// Prompt assembly renders the zone and never reads for it (the same rule as
	// the instructions above), and every kind of turn (send, stream, retry, the
	// resume of a reply that asked) prepares its context here, so this one read is
	// what puts the person's own clock in front of the model on all of them.
	it("reads the person's stored zone once and hands it to context preparation", async () => {
		mocks.resolveTurnTimeZone.mockResolvedValue("Europe/Budapest");
		const runtime = await resolveProviderRuntime({
			...params,
			overrideProvider: provider,
		});

		await prepareOutboundContext(params, runtime, null, new Set());

		expect(mocks.resolveTurnTimeZone).toHaveBeenCalledTimes(1);
		expect(mocks.resolveTurnTimeZone).toHaveBeenCalledWith("user-1");
		expect(mocks.prepareOutboundChatContext.mock.lastCall?.[0].timeZone).toBe(
			"Europe/Budapest",
		);
	});

	it("hands over null when no zone is stored, so the clock says it is unknown", async () => {
		mocks.resolveTurnTimeZone.mockResolvedValue(null);
		const runtime = await resolveProviderRuntime({
			...params,
			overrideProvider: provider,
		});

		await prepareOutboundContext(params, runtime, null, new Set());

		expect(
			mocks.prepareOutboundChatContext.mock.lastCall?.[0].timeZone,
		).toBeNull();
	});
});

// The resume of a reply that asked (docs/plans/ask-me-first) ends the history
// before the person's message and reads no page again; the preparation hears of
// both here, and an ordinary turn tells it neither.
describe("prepareOutboundContext and a resume", () => {
	const provider = {
		id: "provider-1",
		name: "local",
		displayName: "Local",
		baseUrl: "http://local-model/v1",
		modelName: "local-model",
		apiKey: "local-key",
	} as NormalChatModelRunProvider;
	const params = {
		userId: "user-1",
		runtimeConfig,
		message: "Redo the room.",
		conversationId: "conv-1",
		modelId: "model1" as const,
		user: { id: "user-1" },
		overrideProvider: provider,
	};

	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
			contextStatus: undefined,
			taskState: null,
			contextDebug: null,
			contextTraceSections: [],
		});
		mocks.resolveTurnInstructions.mockResolvedValue({
			personal: null,
			project: null,
		});
	});

	it("hands the history cut and the prefetch skip to context preparation", async () => {
		const resumeParams = {
			...params,
			historyBeforeMessageId: "message-asked",
			skipWebPrefetch: true,
		};
		const runtime = await resolveProviderRuntime(resumeParams);

		await prepareOutboundContext(resumeParams, runtime, null, new Set());

		expect(mocks.prepareOutboundChatContext).toHaveBeenCalledWith(
			expect.objectContaining({
				historyBeforeMessageId: "message-asked",
				skipWebPrefetch: true,
			}),
		);
	});

	it("tells an ordinary turn's preparation neither", async () => {
		const runtime = await resolveProviderRuntime(params);

		await prepareOutboundContext(params, runtime, null, new Set());

		const sent = mocks.prepareOutboundChatContext.mock.lastCall?.[0];
		expect(sent.historyBeforeMessageId).toBeUndefined();
		expect(sent.skipWebPrefetch).toBeUndefined();
	});
});

describe("createToolPack provider retention policy", () => {
	it.each([false, true])(
		"offers connected Gmail, Google Calendar and Contacts tools only to an allowed attempt (%s)",
		async (allowed) => {
			const pack = await createToolPack(
				{
					userId: "user-1",
					runtimeConfig,
					message: "What is on my calendar?",
					conversationId: "conv-1",
					modelId: "model1",
				},
				"turn-1",
				null,
				"model1",
				new Set(["email", "calendar", "contacts"]),
				emptyTurnPictureIndex(),
				undefined,
				allowed,
			);
			for (const name of ["email", "calendar", "contacts"] as const) {
				expect(Boolean(pack.tools?.[name])).toBe(allowed);
			}
			expect(pack.tools?.read_generated_file).toBeDefined();
		},
	);
});

describe("createToolPack and the permission to pause", () => {
	const ask = {
		questions: [
			{
				question: "Which one?",
				options: [{ label: "A", recommended: true }, { label: "B" }],
			},
		],
	};

	function buildPack(canPause?: boolean) {
		return createToolPack(
			{
				userId: "user-1",
				runtimeConfig,
				message: "Help me choose.",
				conversationId: "conv-1",
				modelId: "model1",
				...(canPause === undefined ? {} : { canPause }),
			},
			"turn-1",
			null,
			"model1",
			new Set(),
			emptyTurnPictureIndex(),
		);
	}

	// Only the streaming run can stop a reply to wait for a person; every other
	// run gets the same tool in its catalogue and the answer that it cannot.
	it("builds the tools unable to pause unless the params say the turn can", async () => {
		const pack = await buildPack();

		expect(
			await pack.tools?.ask_user?.execute(ask, toolCallOptions("call-1")),
		).toMatchObject({ status: "not_available" });
		expect(pack.getTurnAsk()).toBeNull();
	});

	it("builds the tools able to pause, and hands back what the turn asked", async () => {
		const pack = await buildPack(true);

		expect(
			await pack.tools?.ask_user?.execute(ask, toolCallOptions("call-2")),
		).toMatchObject({ status: "waiting_for_user" });
		expect(pack.getTurnAsk()).toEqual({
			questionId: "question-1",
			toolCallId: "call-2",
			questions: ask.questions,
		});
	});
});

describe("createToolPack and the Pictures and videos switch", () => {
	beforeEach(() => {
		configState.comfyuiUrl = "http://comfy.example";
		configState.comfyuiLtxUrl = "http://ltx.example";
		mocks.isPictureMakingOnFor.mockReset();
	});

	function buildPackFor(userId: string) {
		return createToolPack(
			{
				userId,
				runtimeConfig,
				message: "Draw a fox.",
				conversationId: "conv-1",
				modelId: "model1",
			},
			"turn-1",
			null,
			"model1",
			new Set(),
			emptyTurnPictureIndex(),
		);
	}

	it("withholds make_image and make_video from a person who switched them off, and offers them to one who did not", async () => {
		mocks.isPictureMakingOnFor.mockImplementation(
			async (userId: string) => userId !== "switched-off",
		);

		const off = await buildPackFor("switched-off");
		const on = await buildPackFor("keeps-it-on");

		expect(mocks.isPictureMakingOnFor).toHaveBeenCalledWith("switched-off");
		expect(mocks.isPictureMakingOnFor).toHaveBeenCalledWith("keeps-it-on");
		expect(off.tools).not.toHaveProperty("make_image");
		expect(off.tools).not.toHaveProperty("make_video");
		// Finding pictures and asking are not making one.
		expect(off.tools).toHaveProperty("image_search");
		expect(off.tools).toHaveProperty("ask_user");
		expect(on.tools).toHaveProperty("make_image");
		expect(on.tools).toHaveProperty("make_video");
	});
});

describe("prepareOutboundContext prefetch compatibility", () => {
	it.each([
		{ modelName: "deepseek-v4-pro", name: "gateway", want: "flatten" },
		{ modelName: "deepseek-flash", name: "gateway", want: "flatten" },
		{ modelName: "qwen3-6-27b", name: "DeepSeek", want: "native" },
		{ modelName: "mimo-v2.5-pro", name: "gateway", want: "native" },
		{ modelName: "MiniMax-M3", name: "gateway", want: "native" },
		{ modelName: "kimi-k2.7", name: "gateway", want: "native" },
	])(
		"prepares $modelName prefetch as $want without flattening real history",
		async ({ modelName, name, want }) => {
			mocks.prepareOutboundChatContext.mockResolvedValue({
				inputValue: "prepared",
				systemPrompt: "system",
			});
			const params = {
				userId: "user-1",
				runtimeConfig,
				message: "Read https://example.com/source",
				conversationId: "prefetch-test",
				modelId: "model1" as const,
			};
			const runtime = await resolveProviderRuntime({
				...params,
				overrideProvider: {
					id: "prefetch-provider",
					name,
					displayName: name,
					baseUrl: "https://gateway.example/v1",
					modelName,
					apiKey: "synthetic",
				},
			});
			await prepareOutboundContext(params, runtime, null, new Set());
			expect(mocks.prepareOutboundChatContext.mock.lastCall?.[0]).toMatchObject(
				{
					historyToolMessages: "native",
					prefetchToolMessages: want,
				},
			);
			await prepareOutboundContext(
				params,
				runtime,
				null,
				new Set(),
				"completion canonical",
				"native",
			);
			expect(mocks.prepareOutboundChatContext.mock.lastCall?.[0]).toMatchObject(
				{
					historyToolMessages: "native",
					prefetchToolMessages: "native",
				},
			);
		},
	);
});

// The engine refuses a request when the context, the system prompt, the tool
// catalogue, the output cap and its margin do not fit the window. The turn tells
// preparation what the request needs beside the context by handing it a function
// that says so; this helper asks it once, before the context is prepared, and
// hands the answer on as data. Lowering the target is context preparation's work
// (normal-chat-context.test.ts, "the room the request needs"): the limits and the
// cap reach it as configured.
describe("prepareOutboundContext and the room the request needs", () => {
	const provider: NormalChatModelRunProvider = {
		id: "provider-room",
		name: "gateway",
		displayName: "Gateway",
		baseUrl: "https://gateway.example/v1",
		modelName: "room-model",
		apiKey: "synthetic",
		maxModelContext: 131_072,
	};
	const params = {
		userId: "user-1",
		runtimeConfig,
		message: "Carry on.",
		conversationId: "conv-room",
		modelId: "provider:provider-room:room-model" as const,
		overrideProvider: provider,
	};
	const room = {
		contextWindow: 131_072,
		toolCatalogueTokens: 16_529,
		marginTokens: 4_096,
	};

	async function runtimeWith(maxTokens: number | null) {
		const runtime = await resolveProviderRuntime(params);
		return {
			...runtime,
			modelConfig: { ...runtime.modelConfig, maxTokens },
		};
	}

	beforeEach(() => {
		mocks.prepareOutboundChatContext.mockReset();
		mocks.prepareOutboundChatContext.mockResolvedValue({
			inputValue: "prepared",
			systemPrompt: "system",
		});
	});

	it("hands context preparation the room it was told, with the limits and the cap as configured", async () => {
		const runtime = await runtimeWith(13_108);

		await prepareOutboundContext(
			params,
			runtime,
			null,
			new Set(),
			"provider request",
			"native",
			async () => room,
		);

		const call = mocks.prepareOutboundChatContext.mock.lastCall?.[0];
		expect(call.requestRoom).toEqual(room);
		expect(call.contextLimits).toBe(runtime.baseContextLimits);
		expect(call.modelConfig.maxTokens).toBe(13_108);
	});

	it("asks for the room once, after the reads of the turn and before it prepares anything", async () => {
		const runtime = await runtimeWith(13_108);
		const requestRoom = vi.fn(async () => room);

		await prepareOutboundContext(
			params,
			runtime,
			null,
			new Set(),
			"provider request",
			"native",
			requestRoom,
		);

		expect(requestRoom).toHaveBeenCalledOnce();
		expect(requestRoom.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.prepareOutboundChatContext.mock.invocationCallOrder[0],
		);
	});

	it("prepares as it always did when the turn asks for no room", async () => {
		await prepareOutboundContext(
			params,
			await runtimeWith(13_108),
			null,
			new Set(),
		);

		expect(
			mocks.prepareOutboundChatContext.mock.lastCall?.[0].requestRoom,
		).toBeUndefined();
	});

	it.each([null, 0])(
		"does not ask for the room, nor build anything for it, when the cap is %s",
		async (maxTokens) => {
			const requestRoom = vi.fn();

			await prepareOutboundContext(
				params,
				await runtimeWith(maxTokens),
				null,
				new Set(),
				"provider request",
				"native",
				requestRoom,
			);

			expect(requestRoom).not.toHaveBeenCalled();
			expect(
				mocks.prepareOutboundChatContext.mock.lastCall?.[0].requestRoom,
			).toBeUndefined();
		},
	);

	it("prepares nothing once the turn is cancelled while the room is worked out", async () => {
		const controller = new AbortController();

		await expect(
			prepareOutboundContext(
				{ ...params, signal: controller.signal },
				await runtimeWith(13_108),
				null,
				new Set(),
				"provider request",
				"native",
				async () => {
					controller.abort(new Error("cancelled while the room is worked out"));
					return room;
				},
			),
		).rejects.toThrow("cancelled while the room is worked out");
		expect(mocks.prepareOutboundChatContext).not.toHaveBeenCalled();
	});
});
