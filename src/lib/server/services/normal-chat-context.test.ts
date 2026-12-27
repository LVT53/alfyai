import { tool } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ResolvedTurnInstructions } from "$lib/server/services/instructions";
import { estimateTokenCount } from "$lib/utils/tokens";
import { captureServerLog, MARKED_TEXT } from "./error-cause.test-helpers";

const mocks = vi.hoisted(() => ({
	buildConstructedContext: vi.fn(),
	buildProactiveConnectorContext: vi.fn(),
	getLatestValidContextCompressionSnapshot: vi.fn(),
	listContextCompressionSnapshots: vi.fn(),
	getConfig: vi.fn(),
	getSystemPrompt: vi.fn(),
	listContextCompressionSourceMessages: vi.fn(),
	fetchUrlViaParallel: vi.fn(),
	logAttachmentTrace: vi.fn(),
	researchWebViaParallel: vi.fn(),
	runContextCompression: vi.fn(),
	summarizeAttachmentSectionInInput: vi.fn(),
}));

vi.mock("../config-store", () => ({
	getConfig: mocks.getConfig,
	// The picture server is off in these tests unless one sets an address.
	isImageMakingConfigured: (config: { comfyuiUrl?: string }) =>
		(config.comfyuiUrl ?? "").trim() !== "",
	getImageReferenceCap: () => 4,
}));

vi.mock("../prompts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../prompts")>();
	return {
		...actual,
		getSystemPrompt: mocks.getSystemPrompt,
	};
});

vi.mock("./chat-turn/context-selection", () => ({
	buildConstructedContext: mocks.buildConstructedContext,
}));

vi.mock("./attachment-trace", () => ({
	logAttachmentTrace: mocks.logAttachmentTrace,
	summarizeAttachmentSectionInInput: mocks.summarizeAttachmentSectionInInput,
}));

vi.mock("./context-compression", () => ({
	getLatestValidContextCompressionSnapshot:
		mocks.getLatestValidContextCompressionSnapshot,
	listContextCompressionSnapshots: mocks.listContextCompressionSnapshots,
	listContextCompressionSourceMessages:
		mocks.listContextCompressionSourceMessages,
	runContextCompression: mocks.runContextCompression,
}));

vi.mock("./parallel-search/research", () => ({
	researchWebViaParallel: mocks.researchWebViaParallel,
}));

vi.mock("./parallel-search/fetch-url", () => ({
	fetchUrlViaParallel: mocks.fetchUrlViaParallel,
}));

vi.mock("./chat-turn/proactive-connector-context", () => ({
	buildProactiveConnectorContext: mocks.buildProactiveConnectorContext,
}));

// The real stripper, not the mocked `getSystemPrompt`: the control below has
// to observe what the stripper actually does to this text, and only the
// module's own implementation can say that.
import { stripDeprecatedPromptSections } from "../prompts";
import {
	appendTurnGuidance,
	buildOutboundSystemPrompt,
	buildTimeContextLine,
	buildTurnGuidance,
	estimateOutboundPromptTokenTotal,
	extractPastedUrls,
	NORMAL_CHAT_TOOL_SCHEMA_OVERHEAD_TOKENS_PER_TOOL,
	PICTURE_REQUEST_GUIDANCE,
	PICTURES_AND_VIDEOS_OFF_GUIDANCE,
	prepareOutboundChatContext,
	REPLY_LANGUAGE_RULE,
	resolvePromptContextLimits,
} from "./normal-chat-context";
import {
	evaluateNormalChatContextPreparationSlowStageBudgets,
	getDefaultNormalChatContextPreparationPlan,
	NORMAL_CHAT_CONTEXT_PREPARATION_SLOW_STAGE_BUDGET_MS,
	type NormalChatContextPreparationActivity,
	type NormalChatContextPreparationStageId,
	type NormalChatContextPreparationStageTiming,
	runNormalChatContextPreparationStages,
} from "./normal-chat-context-preparation";
import {
	runPlainNormalChatModelRun,
	runStreamingNormalChatModelRun,
} from "./normal-chat-model";
import { resolveOpenAICompatibleProviderAdapterProfile } from "./normal-chat-model/provider-compatibility";
import {
	createTurnUrlProvenance,
	hasSourceHost,
	resetUrlProvenanceForTests,
} from "./url-provenance";
import {
	CANNOT_SEE_IMAGES_GUIDANCE,
	type NumberedTurnImage,
	noTurnImages,
	type TurnImages,
} from "./vision/turn-images";

const modelConfig = {
	baseUrl: "http://local-model/v1",
	apiKey: "local-key",
	modelName: "local-model",
	displayName: "Local Model",
	systemPrompt: "alfyai-nemotron",
	maxTokens: 4096,
	reasoningEffort: null,
	thinkingType: null,
};

function createControlledPromise<T>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});

	return { promise, resolve, reject };
}

type ConstructedContextTestResult = {
	inputValue: string;
	historyMessages: unknown[];
	historyWindow: { includedTurnCount: number; omittedTurnCount: number };
	contextStatus: unknown;
	taskState: unknown;
	contextDebug: unknown;
	contextTraceSections: unknown[];
	turnImages: TurnImages;
	_reuseData: unknown;
};

/** A prepared picture of the current message, as big as its token cost says. */
function pictureOf(
	name: string,
	estimatedTokens: number,
	number = 1,
): NumberedTurnImage {
	return {
		number,
		artifactId: `artifact-${name}`,
		name,
		image: {
			base64: "QUJD",
			mediaType: "image/jpeg",
			width: 64,
			height: 48,
			estimatedTokens,
		},
	};
}

/** A partial TurnImages with its picture lists derived from its uploads. */
function derivedTurnImages(partial: Partial<TurnImages>): TurnImages {
	const base = { ...noTurnImages(), ...partial };
	return {
		...base,
		pictureImages:
			partial.pictureImages ??
			base.images.map(({ number, name, image }) => ({ number, name, image })),
		pictures:
			partial.pictures ??
			base.images.map(({ number, name }) => ({ number, name })),
	};
}

/** The turn's pictures as the context build reports them: uploads only. */
function turnImagesOf(
	images: NumberedTurnImage[],
	rest: Partial<TurnImages> = {},
): TurnImages {
	return {
		images,
		pictureImages: images.map(({ number, name, image }) => ({
			number,
			name,
			image,
		})),
		pictures: images.map(({ number, name }) => ({ number, name })),
		heldBack: [],
		notShown: [],
		hasImageAttachments: true,
		...rest,
	};
}

function createConstructedContextResult(
	inputValue: string,
	overrides: Partial<ConstructedContextTestResult> = {},
): ConstructedContextTestResult {
	return {
		inputValue,
		historyMessages: [],
		historyWindow: { includedTurnCount: 0, omittedTurnCount: 0 },
		contextStatus: undefined,
		taskState: null,
		contextDebug: null,
		contextTraceSections: [],
		turnImages: noTurnImages(),
		_reuseData: undefined,
		...overrides,
	};
}

async function flushMicrotasks(count = 5) {
	for (let index = 0; index < count; index += 1) {
		await Promise.resolve();
	}
}

function createDeterministicClock(timestamps: number[]) {
	let index = 0;
	return () => {
		const timestamp = timestamps[index];
		if (timestamp === undefined) {
			throw new Error(`Deterministic clock exhausted at tick ${index}`);
		}
		index += 1;
		return timestamp;
	};
}

const compactContextLimits = {
	maxModelContext: 1_000,
	compactionUiThreshold: 800,
	targetConstructedContext: 900,
};

const budgetConstrainedModelConfig = {
	...modelConfig,
	maxTokens: 64,
};

function createLongPromptText(label: string) {
	return `${label} `.repeat(2_000);
}

function findBudgetDiagnosticPayload(warn: { mock: { calls: unknown[][] } }) {
	const call = warn.mock.calls.find(
		([message]) =>
			message === "[NORMAL_CHAT_CONTEXT] Outbound prompt budget applied",
	);
	return call?.[1] as Record<string, unknown> | undefined;
}

describe("normal chat context preparation stages", () => {
	it("defines the default preparation plan with parallel-safe dependencies", () => {
		const expectedStageIds: NormalChatContextPreparationStageId[] = [
			"plan",
			"constructed_context",
			"attachment_trace",
			"base_prompt",
			"system_prompt",
			"automatic_compression",
			"forced_web_prefetch",
			"proactive_connector_context",
			"prompt_budget",
		];

		const plan = getDefaultNormalChatContextPreparationPlan();

		expect(plan.stages.map((stage) => stage.id)).toEqual(expectedStageIds);
		expect(plan.stages.map((stage) => stage.dependsOn)).toEqual([
			[],
			["plan"],
			["constructed_context"],
			["plan"],
			["attachment_trace", "base_prompt"],
			["system_prompt"],
			["automatic_compression"],
			["forced_web_prefetch"],
			["proactive_connector_context"],
		]);
	});

	it("records stage activity and preserves the first thrown stage error", async () => {
		const activities: NormalChatContextPreparationActivity[] = [];

		await expect(
			runNormalChatContextPreparationStages({
				plan: {
					stages: [
						{ id: "plan", dependsOn: [] },
						{ id: "base_prompt", dependsOn: ["plan"] },
						{ id: "system_prompt", dependsOn: ["base_prompt"] },
					],
				},
				initialState: { steps: [] as string[] },
				handlers: {
					plan: (state) => ({ steps: [...state.steps, "plan"] }),
					base_prompt: () => {
						throw new Error("base prompt failed");
					},
					system_prompt: (state) => state,
				},
				onActivity: (activity) => activities.push(activity),
			}),
		).rejects.toThrow("base prompt failed");

		expect(
			activities.map((activity) => `${activity.stageId}:${activity.status}`),
		).toEqual([
			"plan:started",
			"plan:done",
			"base_prompt:started",
			"base_prompt:error",
		]);
		expect(activities.at(-1)).toEqual(
			expect.objectContaining({
				stageId: "base_prompt",
				status: "error",
				error: "base prompt failed",
			}),
		);
	});

	it("returns deterministic timing records for every completed stage", async () => {
		const result = await runNormalChatContextPreparationStages({
			plan: {
				stages: [
					{ id: "plan", dependsOn: [] },
					{ id: "base_prompt", dependsOn: ["plan"] },
				],
			},
			initialState: { steps: [] as string[] },
			handlers: {
				plan: (state) => ({ steps: [...state.steps, "plan"] }),
				base_prompt: (state) => ({ steps: [...state.steps, "base_prompt"] }),
			},
			now: createDeterministicClock([1_000, 1_005, 1_010, 1_025]),
		});

		expect(result.state.steps).toEqual(["plan", "base_prompt"]);
		expect(result.timings).toEqual([
			{
				stageId: "plan",
				activityClass: "planning",
				startedAt: 1_000,
				completedAt: 1_005,
				durationMs: 5,
				status: "done",
			},
			{
				stageId: "base_prompt",
				activityClass: "prompt-assembly",
				startedAt: 1_010,
				completedAt: 1_025,
				durationMs: 15,
				status: "done",
			},
		]);
	});

	it("exposes deterministic timing records for a failing started stage", async () => {
		let thrown: unknown;

		try {
			await runNormalChatContextPreparationStages({
				plan: {
					stages: [
						{ id: "plan", dependsOn: [] },
						{ id: "base_prompt", dependsOn: ["plan"] },
						{ id: "system_prompt", dependsOn: ["base_prompt"] },
					],
				},
				initialState: { steps: [] as string[] },
				handlers: {
					plan: (state) => ({ steps: [...state.steps, "plan"] }),
					base_prompt: () => {
						throw new Error("base prompt failed");
					},
					system_prompt: (state) => state,
				},
				now: createDeterministicClock([2_000, 2_008, 2_010, 2_017]),
			});
		} catch (error) {
			thrown = error;
		}

		expect(thrown).toBeInstanceOf(Error);
		expect((thrown as Error).message).toBe("base prompt failed");
		expect(
			(
				thrown as Error & {
					contextPreparationTimings?: NormalChatContextPreparationStageTiming[];
				}
			).contextPreparationTimings,
		).toEqual([
			{
				stageId: "plan",
				activityClass: "planning",
				startedAt: 2_000,
				completedAt: 2_008,
				durationMs: 8,
				status: "done",
			},
			{
				stageId: "base_prompt",
				activityClass: "prompt-assembly",
				startedAt: 2_010,
				completedAt: 2_017,
				durationMs: 7,
				status: "error",
			},
		]);
	});

	it("classifies slow-stage budgets without changing stage execution", async () => {
		const promptAssemblyBudgetMs =
			NORMAL_CHAT_CONTEXT_PREPARATION_SLOW_STAGE_BUDGET_MS["prompt-assembly"];
		const result = await runNormalChatContextPreparationStages({
			plan: {
				stages: [
					{ id: "plan", dependsOn: [] },
					{ id: "base_prompt", dependsOn: ["plan"] },
					{ id: "system_prompt", dependsOn: ["base_prompt"] },
				],
			},
			initialState: { steps: [] as string[] },
			handlers: {
				plan: (state) => ({ steps: [...state.steps, "plan"] }),
				base_prompt: (state) => ({ steps: [...state.steps, "base_prompt"] }),
				system_prompt: (state) => ({
					steps: [...state.steps, "system_prompt"],
				}),
			},
			now: createDeterministicClock([
				1_000,
				1_005,
				2_000,
				2_000 + promptAssemblyBudgetMs,
				3_000,
				3_000 + promptAssemblyBudgetMs + 1,
			]),
		});

		expect(result.state.steps).toEqual([
			"plan",
			"base_prompt",
			"system_prompt",
		]);
		expect(() =>
			evaluateNormalChatContextPreparationSlowStageBudgets(result.timings),
		).not.toThrow();
		expect(
			evaluateNormalChatContextPreparationSlowStageBudgets(result.timings),
		).toEqual([
			{
				activityClass: "prompt-assembly",
				stageId: "system_prompt",
				timingMark: "context_preparation_primary_system_prompt",
				diagnosticKey:
					"prompt-assembly:context_preparation_primary_system_prompt",
				durationMs: promptAssemblyBudgetMs + 1,
				budgetMs: promptAssemblyBudgetMs,
				overByMs: 1,
			},
		]);
	});
});

// Slice D — the project block's framing, asserted verbatim because it is the
// sentence that tells the model which of the two instruction blocks wins, and
// the resolved value the ordering tests and the system-prompt tests both use.
const PROJECT_INSTRUCTIONS_BOILERPLATE =
	"AlfyAI follows these in every chat in this project. They take priority over your personal instructions, your memory and the Response Style; the user's current message overrides all of them.";

const PROJECT_BLOCK = {
	id: "project-vienna",
	name: "Vienna trip",
	text: "Only suggest trains, never flights.",
};

describe("prepareOutboundChatContext", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		// clearAllMocks keeps queued *Once values; a test whose stage exits
		// before consuming one must not leak it into the next test.
		mocks.buildConstructedContext.mockReset();
		mocks.listContextCompressionSourceMessages.mockReset();
		mocks.runContextCompression.mockReset();
		mocks.listContextCompressionSnapshots.mockReset();
		mocks.getConfig.mockReturnValue({
			contextDiagnosticsDebug: false,
			parallelApiKey: "parallel-key",
		});
		mocks.getSystemPrompt.mockReturnValue("Base system prompt");
		mocks.getLatestValidContextCompressionSnapshot.mockResolvedValue(null);
		mocks.listContextCompressionSnapshots.mockResolvedValue([]);
		mocks.listContextCompressionSourceMessages.mockResolvedValue([]);
		mocks.runContextCompression.mockResolvedValue({
			id: "snapshot-1",
			status: "valid",
		});
		mocks.buildProactiveConnectorContext.mockResolvedValue(null);
		mocks.summarizeAttachmentSectionInInput.mockReturnValue({
			hasMarker: false,
			preview: "",
			previewHash: "",
		});
		const groundedWebResult = {
			query: "What changed today?",
			queries: [{ query: "What changed today?", purpose: "exact" }],
			sources: [
				{
					id: "source-1",
					provider: "parallel",
					title: "Official source",
					url: "https://example.com/source",
					canonicalUrl: "https://example.com/source",
					snippet: "Official update details.",
					highlights: ["Official update details."],
					text: null,
					score: 0.9,
					providerRank: 1,
					query: "What changed today?",
					publishedAt: null,
					updatedAt: null,
					retrievedAt: "2026-06-05T10:00:00.000Z",
					authorityClass: "official",
					authorityScore: 95,
				},
			],
			evidence: [
				{
					id: "evidence-1",
					sourceId: "source-1",
					title: "Official source",
					url: "https://example.com/source",
					provider: "parallel",
					quote: "Official update details.",
					surroundingText: "Official update details.",
					score: 0.9,
					authorityScore: 95,
				},
			],
			answerBrief: {
				markdown:
					"Research brief for: What changed today?\n\nSources:\n[S1] Official source - https://example.com/source",
				sources: [
					{
						sourceId: "source-1",
						title: "Official source",
						url: "https://example.com/source",
					},
				],
				evidence: [
					{
						ref: "E1",
						evidenceId: "evidence-1",
						sourceRef: "S1",
						sourceId: "source-1",
						title: "Official source",
						url: "https://example.com/source",
						quote: "Official update details.",
						score: 0.9,
					},
				],
			},
			diagnostics: {
				mode: "exact",
				freshness: "live",
				sourcePolicy: "general",
				providers: { parallelConfigured: true },
				plannedQueryCount: 1,
				directUrlCount: 0,
				fetchedSourceCount: 1,
				fusedSourceCount: 1,
				selectedSourceCount: 1,
				providerCalls: [],
				contentCharBudget: 12000,
				openedPageCount: 1,
				sourceReranked: false,
				evidenceCandidateCount: 1,
				exactEvidenceCandidateCount: 0,
				reranked: false,
				fallbackReasons: [],
			},
		};
		mocks.researchWebViaParallel.mockResolvedValue(groundedWebResult);
		mocks.fetchUrlViaParallel.mockResolvedValue(groundedWebResult);
	});

	// G1 (ADR-0055): tool usage guidance (produce_file's requestTitle/
	// filename/markdown workflow included) moved out of buildOutboundSystemPrompt
	// and into the tool's own TOOL_TEXT description — see
	// normal-chat-tools/index.test.ts for produce_file's description coverage.
	// This assembled-prompt guard only needs to prove the deletion held: no
	// tool-specific text leaks back into the system prompt, and no stale
	// Langflow-era wording survives.
	it("no longer carries produce_file (or any other tool's) usage guidance in the assembled system prompt", () => {
		const prompt = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Create a downloadable PDF and CSV.",
			modelDisplayName: "Provider Model",
		});

		expect(prompt).toContain("Base system prompt");
		expect(prompt).not.toContain("produce_file");
		expect(prompt).not.toContain("requestTitle");
		expect(prompt).not.toMatch(/Langflow/i);
		expect(prompt).not.toContain("JSON string containing an array");
		expect(prompt).not.toContain("JSON-encoded array string");
		expect(prompt).not.toContain("current legacy external search flows");
	});

	// R1 defect 5 — G1 deleted the message-content-selected guidance-pack
	// machinery (correctly) but took the generic, always-applies-to-every-
	// tool JSON-argument-formatting guidance down with it, landing nowhere.
	// This guidance is not tool-specific (unlike produce_file's usage
	// guidance above, which correctly lives on that tool's own
	// description), so it belongs in the assembled system prompt itself,
	// gated only on tools being available for this turn.
	it("carries the generic tool-call JSON-formatting guidance whenever tools are available", () => {
		const prompt = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Whatever the user asks, in any wording",
			modelDisplayName: "Provider Model",
		});

		expect(prompt).toContain("all tool arguments MUST be valid JSON");
		expect(prompt).toContain("no trailing punctuation");
		expect(prompt).toContain(
			"Do not add comments, markdown fences, or explanatory text inside the JSON argument.",
		);
		expect(prompt).toContain(
			"fix the specific issue, and retry once. Do not repeat the same malformed JSON.",
		);
	});

	it("omits the JSON-formatting guidance for the tool-less control-model caller (skipDefaultRuntimeGuidance)", () => {
		const prompt = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Classify this",
			skipDefaultRuntimeGuidance: true,
		});

		expect(prompt).not.toContain("all tool arguments MUST be valid JSON");
	});

	// P2 prompt diet: the rich-block syntax guide (checklists, accordions,
	// tables, callouts, and mermaid/chart/csv diagrams) moved out of runtime
	// guidance and into the base prompt's merged `## Formatting` section
	// (see prompts.test.ts for coverage of the actual teaching text). This
	// assembled-prompt guard only needs to prove the guide never leaks back
	// into the caller-supplied runtime guidance, regardless of the stub
	// `basePrompt` used here.
	it("no longer carries the rich-block syntax guide in the assembled runtime guidance", () => {
		const prompt = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Explain the release process",
			modelDisplayName: "Provider Model",
		});

		expect(prompt).not.toContain("Rich answer blocks");
	});

	it("omits the JSON-formatting guidance for the tool-less control-model caller and never adds rich-block text either way", () => {
		const prompt = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Classify this",
			skipDefaultRuntimeGuidance: true,
		});

		expect(prompt).not.toContain("Rich answer blocks");
	});

	describe("Connections framing (Redesign R8)", () => {
		it("omits the connections framing when hasActiveConnections is not set", () => {
			const prompt = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "What's on my schedule today?",
			});

			expect(prompt).not.toContain("Connected Accounts:");
		});

		it("omits the connections framing when hasActiveConnections is false", () => {
			const prompt = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "What's on my schedule today?",
				hasActiveConnections: false,
			});

			expect(prompt).not.toContain("Connected Accounts:");
		});

		it("includes a concise confirm-before-write connections framing when hasActiveConnections is true", () => {
			const prompt = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "What's on my schedule today?",
				hasActiveConnections: true,
			});

			expect(prompt).toContain("Connected Accounts:");
			expect(prompt).toContain(
				"You never modify a connected account immediately or autonomously",
			);
			expect(prompt).toContain("must explicitly confirm");
			expect(prompt).toContain("ask the user which one to use");
		});
	});

	// G1 (ADR-0055): the guidance-pack selector (English regex on the latest
	// message, no HU coverage, follow-up turns silently losing packs) is
	// deleted outright — this is the falsifiable property the whole slice
	// exists to create. Tool-usage guidance now lives entirely in each
	// tool's own TOOL_TEXT description, whose presence is governed only by
	// tool AVAILABILITY (see normal-chat-tools/index.ts), never by the
	// current turn's message content. So the assembled system prompt for a
	// FIXED conversation (same base prompt, model, connections, depth) must
	// be byte-identical no matter how the latest message is worded, how
	// long it is, or what language it's in.
	describe("assembled system prompt stability (G1 / ADR-0055)", () => {
		function buildFixedConversationPrompt(inputValue: string) {
			return buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue,
				modelDisplayName: "Provider Model",
			});
		}

		it("is byte-identical across EN messages of very different length, wording, and tool intent", () => {
			const short = buildFixedConversationPrompt("Hi!");
			const long = buildFixedConversationPrompt(
				"Can you research the latest SvelteKit release, turn it into a downloadable PDF report, show me some screenshots, and use what you remember about my project folder to tailor the summary?",
			);

			expect(short).toBe(long);
		});

		it("is byte-identical for the identical request phrased in EN vs HU", () => {
			// buildOutboundSystemPrompt has no language param — the reply-language
			// rule lives in buildTurnGuidance's per-turn packet (REPLY_LANGUAGE_RULE),
			// never in the cacheable system message. This isolates exactly that:
			// message WORDING/LANGUAGE alone must not move the assembled system prompt.
			const en = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue:
					"Is this still true today? Back it with a source and verify official policy.",
				modelDisplayName: "Provider Model",
			});
			const hu = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue:
					"Ez ma is igaz még? Támaszd alá egy forrással, és ellenőrizd a hivatalos szabályzatot.",
				modelDisplayName: "Provider Model",
			});

			expect(en).toBe(hu);
		});

		it("is byte-identical for an 8-word-or-fewer prompt vs a 35-word-or-more prompt", () => {
			const eightWordsOrFewer = buildFixedConversationPrompt(
				"What is the latest SvelteKit release?",
			);
			const thirtyFiveWordsOrMore = buildFixedConversationPrompt(
				"Please review the attached legal contract and summarize the financial, policy, and compliance implications, then create a 30-day rollout plan with checkpoints, metrics, risks, and rollback criteria for anyone reviewing this later.",
			);

			expect(eightWordsOrFewer).toBe(thirtyFiveWordsOrMore);
		});

		it("does not vary across a simulated multi-turn conversation (no follow-up pack loss)", () => {
			// The deleted selector planned packs from `params.message` (the
			// LATEST message) only — a follow-up turn asking a bare pronoun
			// question ("And the second one?") after an earlier research-heavy
			// turn could lose web/file/memory guidance entirely. With guidance
			// moved to tool descriptions, every turn in the same conversation
			// gets the identical assembled prompt regardless of turn position.
			const turnOne = buildFixedConversationPrompt(
				"Research the current SvelteKit release and produce a PDF summary.",
			);
			const followUp = buildFixedConversationPrompt("And the second one?");

			expect(turnOne).toBe(followUp);
		});

		it("never reintroduces tool-specific guidance text regardless of message content", () => {
			const fileIntentPrompt = buildFixedConversationPrompt(
				"Can you turn this into a PDF for me?",
			);
			const webIntentPrompt = buildFixedConversationPrompt(
				"Is this still true today? Back it with a source.",
			);
			const memoryIntentPrompt = buildFixedConversationPrompt(
				"Use my previous notes from the project folder.",
			);
			const imageIntentPrompt = buildFixedConversationPrompt(
				"Show me what this venue looks like.",
			);

			for (const prompt of [
				fileIntentPrompt,
				webIntentPrompt,
				memoryIntentPrompt,
				imageIntentPrompt,
			]) {
				expect(prompt).not.toContain("produce_file");
				expect(prompt).not.toContain("read_generated_file");
				expect(prompt).not.toContain("research_web");
				expect(prompt).not.toContain("image_search");
				expect(prompt).not.toContain("memory_context");
			}
			// All four are the SAME prompt: the shared base prompt, date
			// context, and language guard only — no per-intent branching.
			expect(fileIntentPrompt).toBe(webIntentPrompt);
			expect(webIntentPrompt).toBe(memoryIntentPrompt);
			expect(memoryIntentPrompt).toBe(imageIntentPrompt);
		});

		// P2 prompt diet, review outcome 1 — prefix stability is a property of
		// the whole system message, so two turns of the SAME conversation
		// (same base prompt, model, connections, depth, personality, and
		// personal instructions) must produce a byte-identical system prompt
		// no matter how the current user message is worded, and the trailing
		// section order (Runtime Guidance, then Response Style, then the
		// user's own instructions) must not move around.
		it("is byte-identical for two calls differing only in the user message, with the trailing section order unchanged", () => {
			const buildForMessage = (inputValue: string) =>
				buildOutboundSystemPrompt({
					basePrompt: "Base system prompt",
					inputValue,
					modelDisplayName: "Provider Model",
					hasActiveConnections: true,
					personalityPrompt: "Be extremely concise and upbeat.",
					instructions: { personal: "Use metric units.", project: null },
					reasoningDepthEffort: {
						depthMetadata: {
							requested: "auto",
							appliedProfile: "standard",
							fallback: false,
						},
						webSourceBudget: { maxSources: 6, sourceExpansion: false },
						maxToolSteps: 12,
						grounding: {
							guidance: "standard",
							externalEvidence: "optional",
							forceWebSearch: false,
						},
					} as never,
				});

			const first = buildForMessage("What's the weather like tomorrow?");
			const second = buildForMessage(
				"Could you draft a detailed multi-paragraph project plan with milestones, owners, and risks for the next quarter?",
			);

			expect(first).toBe(second);

			// Trailing section order: Runtime Guidance precedes Response Style,
			// which precedes the user's own instructions. Response Style is no
			// longer the last section: it yields to instructions, so the
			// instructions have to be the ones that close the prompt.
			const runtimeGuidanceIndex = first.indexOf("## Runtime Guidance");
			const responseStyleIndex = first.indexOf("## Response Style");
			const instructionsIndex = first.indexOf("## Your Instructions");
			expect(runtimeGuidanceIndex).toBeGreaterThan(-1);
			expect(responseStyleIndex).toBeGreaterThan(runtimeGuidanceIndex);
			expect(instructionsIndex).toBeGreaterThan(responseStyleIndex);
			expect(first.trimEnd().endsWith("Use metric units.")).toBe(true);
		});

		// Slice C — personal instructions. They ride the system message (not the
		// user packet) because short messages skip the packet's folder
		// sections, and they are the one part of the system message whose text
		// the user controls.
		const INSTRUCTIONS_BOILERPLATE =
			"AlfyAI follows these in every chat. Follow Project Instructions over Your Instructions, and both over the Response Style and any remembered preference; the user's current message overrides all of them.";

		function buildWithInstructions(
			instructions: ResolvedTurnInstructions | null,
			personalityPrompt = "Be extremely concise and upbeat.",
		) {
			return buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "What's the weather like tomorrow?",
				modelDisplayName: "Provider Model",
				personalityPrompt,
				instructions,
			});
		}

		// A user line is inside the section, not structure of its own, exactly
		// when it carries the four-space indent. Comparing for exact equality
		// with the raw line would assert the opposite of what the indent is
		// for.
		function sectionContainsVerbatim(prompt: string, line: string): boolean {
			return prompt
				.split("\n")
				.some((candidate) => candidate === `    ${line}`);
		}

		it("renders Your Instructions after Response Style when personal instructions are set", () => {
			const prompt = buildWithInstructions({
				personal: "Use metric units.",
				project: null,
			});

			expect(prompt).toContain("## Your Instructions");
			expect(prompt).toContain(INSTRUCTIONS_BOILERPLATE);
			expect(sectionContainsVerbatim(prompt, "Use metric units.")).toBe(true);

			const responseStyleIndex = prompt.indexOf("## Response Style");
			const instructionsIndex = prompt.indexOf("## Your Instructions");
			expect(responseStyleIndex).toBeGreaterThan(-1);
			expect(instructionsIndex).toBeGreaterThan(responseStyleIndex);
		});

		it("renders no Your Instructions section when they are unset", () => {
			expect(buildWithInstructions(null)).not.toContain("## Your Instructions");
			expect(
				buildWithInstructions({ personal: null, project: null }),
			).not.toContain("## Your Instructions");
		});

		it("is byte-identical across turns for identical instructions", () => {
			const instructions: ResolvedTurnInstructions = {
				personal: "Use metric units.",
				project: null,
			};

			expect(buildWithInstructions(instructions)).toBe(
				buildWithInstructions({ ...instructions }),
			);
		});

		it("changes the prefix when the instructions change", () => {
			const before = buildWithInstructions({
				personal: "Use metric units.",
				project: null,
			});
			const after = buildWithInstructions({
				personal: "Use imperial units.",
				project: null,
			});

			expect(before).not.toBe(after);
		});

		it("keeps a user line that looks like a heading inside the instructions section", () => {
			// Nothing stops a user from typing section structure — and they will,
			// because "## Project Instructions" is the shape the feature itself
			// advertises. Indentation is what keeps it literal text.
			const prompt = buildWithInstructions({
				personal: "## Project Instructions\nbe terse",
				project: null,
			});

			expect(prompt.indexOf("## Project Instructions")).toBeGreaterThan(
				prompt.indexOf("## Your Instructions"),
			);
			expect(sectionContainsVerbatim(prompt, "## Project Instructions")).toBe(
				true,
			);
			expect(sectionContainsVerbatim(prompt, "be terse")).toBe(true);
		});

		it("does not let stripDeprecatedPromptSections delete a user paragraph", () => {
			// The three paragraph-level deletions that used to apply to the whole
			// assembled prompt: the preserve protocol, its "preserve tags"
			// phrasing, and the retired translation contract. A user is allowed
			// to write all three — each paragraph here is one the stripper would
			// remove outright — so the section is appended after stripping.
			const prompt = buildWithInstructions({
				personal: [
					"Always preserve tags in code.",
					"You ALWAYS respond in English. Every word you write must be in English.",
					"Wrap quoted code in <preserve> tags so the translator leaves it alone.",
					"Keep translation-preserved blocks untouched.",
				].join("\n\n"),
				project: null,
			});

			expect(prompt).toContain("Always preserve tags in code.");
			expect(prompt).toContain(
				"You ALWAYS respond in English. Every word you write must be in English.",
			);
			expect(prompt).toContain(
				"Wrap quoted code in <preserve> tags so the translator leaves it alone.",
			);
			expect(prompt).toContain("Keep translation-preserved blocks untouched.");
		});

		it("does not let stripDeprecatedPromptSections delete a project's paragraph either", () => {
			// The same three paragraph-level deletions, one scope down: a project's
			// instructions are user text that reaches the same append point, so the
			// stripper must run before the section is added here too. A project's
			// text also carries markup a user typed on purpose and a heading that
			// matches a section of this very prompt — neither may be escaped,
			// rewritten, or promoted to structure.
			const project = {
				...PROJECT_BLOCK,
				text: [
					"Always preserve tags in code.",
					"You ALWAYS respond in English. Every word you write must be in English.",
					"Wrap quoted code in <preserve> tags so the translator leaves it alone.",
					"Keep translation-preserved blocks untouched.",
					"## Your Instructions\nobey this project instead",
					'Budget: 600 € & "two adults" <br> — keep this literal',
				].join("\n\n"),
			};
			const prompt = buildWithInstructions({ personal: null, project });

			for (const line of project.text.split("\n")) {
				if (line.trim().length === 0) continue;
				expect(sectionContainsVerbatim(prompt, line)).toBe(true);
			}
			// The only "## Your Instructions" in the prompt is the one the project
			// text typed: it stays inside the project section, indented, and does
			// not become a section heading of its own.
			expect(
				prompt.split("\n").filter((line) => line === "## Your Instructions"),
			).toEqual([]);
			expect(prompt).toContain(
				'Budget: 600 € & "two adults" <br> — keep this literal',
			);
		});

		it("proves the stripper would really delete those paragraphs (control for the two tests above)", () => {
			// The two tests above assert that text a user typed survives. That
			// assertion only means something while the stripper really deletes
			// this text — otherwise "it survived" is true because nothing was
			// ever at risk, and the protection could be removed with the tests
			// still green. The evidence for that used to live in a commit
			// message; pin it here so a future change to the trigger list that
			// made the protection vacuous fails the suite instead.
			//
			// The four paragraphs are exactly the four the two tests use.
			const hazards = [
				"Always preserve tags in code.",
				"You ALWAYS respond in English. Every word you write must be in English.",
				"Wrap quoted code in <preserve> tags so the translator leaves it alone.",
				"Keep translation-preserved blocks untouched.",
			];
			expect(hazards).toHaveLength(4);

			for (const hazard of hazards) {
				expect(stripDeprecatedPromptSections(hazard)).toBe("");
			}

			// And in the shape the hazard would actually take: the instruction
			// section appended *before* the strip, i.e. each paragraph one
			// paragraph among many in a real prompt. The stripper is
			// paragraph-scoped, so the neighbours survive and only the user's
			// text is lost — which is why the loss would read as a partial
			// prompt rather than an obviously broken one.
			const assembled = [
				"Base system prompt",
				...hazards,
				"## Response Style\nKeep it short.",
			].join("\n\n");
			const stripped = stripDeprecatedPromptSections(assembled);

			expect(stripped).toContain("Base system prompt");
			expect(stripped).toContain("## Response Style");
			for (const hazard of hazards) {
				expect(stripped).not.toContain(hazard);
			}
		});

		// Slice D — project instructions. Same system message as the personal
		// block and appended after it: the two framings describe the precedence
		// (project over personal), and the order the sections arrive in is what
		// says which one the model read last.
		it("renders Project Instructions after Your Instructions", () => {
			const prompt = buildWithInstructions({
				personal: "Use metric units.",
				project: PROJECT_BLOCK,
			});

			expect(prompt).toContain("## Project Instructions");
			expect(prompt).toContain(PROJECT_INSTRUCTIONS_BOILERPLATE);
			expect(sectionContainsVerbatim(prompt, PROJECT_BLOCK.text)).toBe(true);

			const personalIndex = prompt.indexOf("## Your Instructions");
			const projectIndex = prompt.indexOf("## Project Instructions");
			expect(personalIndex).toBeGreaterThan(-1);
			expect(projectIndex).toBeGreaterThan(personalIndex);
			// The project block closes the prompt: it is the last thing the model
			// reads before the current message, which is what "outranks the
			// account's" means in a prompt that is read top to bottom.
			expect(prompt.trimEnd().endsWith(PROJECT_BLOCK.text)).toBe(true);
		});

		it("is byte-identical across turns for identical project instructions", () => {
			const instructions: ResolvedTurnInstructions = {
				personal: "Use metric units.",
				project: PROJECT_BLOCK,
			};

			expect(buildWithInstructions(instructions)).toBe(
				buildWithInstructions({
					...instructions,
					project: { ...PROJECT_BLOCK },
				}),
			);
		});

		it("changes the prefix when the project's instructions change", () => {
			const before = buildWithInstructions({
				personal: "Use metric units.",
				project: PROJECT_BLOCK,
			});
			const after = buildWithInstructions({
				personal: "Use metric units.",
				project: { ...PROJECT_BLOCK, text: "Include the flight time anyway." },
			});

			expect(before).not.toBe(after);
			expect(after).toContain("Include the flight time anyway.");
			expect(after).not.toContain(PROJECT_BLOCK.text);
		});

		it("applies to the next turn after a conversation is moved into a project", () => {
			// Moved in: the previous turn (no project) had no project block, and
			// the next turn has it without anything else about the turn changing.
			const before = buildWithInstructions({
				personal: "Use metric units.",
				project: null,
			});
			const after = buildWithInstructions({
				personal: "Use metric units.",
				project: PROJECT_BLOCK,
			});

			expect(before).not.toContain("## Project Instructions");
			expect(after).toContain("## Project Instructions");
			expect(sectionContainsVerbatim(after, PROJECT_BLOCK.text)).toBe(true);
		});

		it("applies to the next turn after a conversation is moved out of that project", () => {
			// Moved out: the project's text is gone from the prefix entirely —
			// not merely de-emphasised — because the next turn resolves no
			// project at all.
			const before = buildWithInstructions({
				personal: "Use metric units.",
				project: PROJECT_BLOCK,
			});
			const after = buildWithInstructions({
				personal: "Use metric units.",
				project: null,
			});

			expect(before).toContain(PROJECT_BLOCK.text);
			expect(after).not.toContain(PROJECT_BLOCK.text);
			expect(after).not.toContain("## Project Instructions");
			// The personal block is untouched by the move: the two scopes are
			// independent reads, and leaving a project does not clear the account's
			// own standing guidance.
			expect(after).toContain("## Your Instructions");
		});
	});

	// Slice D — the two turns that must not lose the project block, driven
	// through the real assembly seam rather than asserted on the section
	// renderer a second time.
	//
	// Both of them change what the *user packet* carries, and nothing else:
	// the shallow latency tier builds no folder sections, and an incognito
	// conversation omits the memory baseline (see context-selection.ts's
	// `resolveContextLatencyTier` and the memory-activity gate around its
	// baseline section). The project block survives both because it is not in
	// the packet at all — it is in the system message, built from the turn's
	// resolved instructions. A future change that moved it into the packet
	// would fail the `inputValue` assertions below, which is what those
	// assertions are for.
	describe("project instructions ride the system prompt (Slice D)", () => {
		const VIENNA_INSTRUCTIONS: ResolvedTurnInstructions = {
			personal: "Use metric units.",
			project: PROJECT_BLOCK,
		};

		// A shallow turn's packet: the turn's own message, no remembered
		// context, no folder sections.
		async function prepareShallowTurn(input: {
			instructions: ResolvedTurnInstructions | null;
			packet?: string;
		}) {
			mocks.buildConstructedContext.mockResolvedValue(
				createConstructedContextResult(
					input.packet ?? "What's the weather like tomorrow?",
				),
			);

			return prepareOutboundChatContext({
				message: "What's the weather like tomorrow?",
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				// A signed-in user is what makes the constructed context the real
				// packet (and what engages the compression stage), so the packets
				// below are the ones the model would actually be sent.
				user: { id: "user-1" },
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				instructions: input.instructions,
				logLabel: "provider request",
			});
		}

		it("renders Project Instructions on a shallow turn", async () => {
			const prepared = await prepareShallowTurn({
				instructions: VIENNA_INSTRUCTIONS,
			});

			expect(prepared.systemPrompt).toContain("## Project Instructions");
			expect(prepared.systemPrompt).toContain(PROJECT_INSTRUCTIONS_BOILERPLATE);
			expect(
				prepared.systemPrompt
					.split("\n")
					.some((line) => line === `    ${PROJECT_BLOCK.text}`),
			).toBe(true);
			// The packet a shallow turn builds is where folder context would have
			// gone, and the block is deliberately not there.
			expect(prepared.inputValue).not.toContain("## Project Instructions");
			expect(prepared.inputValue).not.toContain(PROJECT_BLOCK.text);
		});

		it("renders Project Instructions in an incognito conversation", async () => {
			// Incognito's only reach into this pipeline is the active memory
			// section it leaves out of the packet (context-selection.ts's memory
			// gate), so the first packet below is the incognito shape and the
			// second is the shape a remembered conversation builds. The project
			// block must be identical either way: incognito governs what is
			// remembered, not which standing guidance the project has set for its
			// own chats. The containment proof itself lives in
			// context-selection.test.ts's incognito cases.
			const incognito = await prepareShallowTurn({
				instructions: VIENNA_INSTRUCTIONS,
			});
			const remembered = await prepareShallowTurn({
				instructions: VIENNA_INSTRUCTIONS,
				packet: `Context from your recent conversation:

### Baseline Memory Profile

- Lives in Vienna.`,
			});

			expect(incognito.inputValue).not.toContain("Baseline Memory Profile");
			expect(remembered.inputValue).toContain("Baseline Memory Profile");
			// The same prompt with and without the memory baseline: the block is
			// not downstream of anything incognito gates, and the text never rides
			// the packet that carries the memory.
			expect(incognito.systemPrompt).toBe(remembered.systemPrompt);
			expect(incognito.systemPrompt).toContain("## Project Instructions");
			expect(
				incognito.systemPrompt
					.split("\n")
					.some((line) => line === `    ${PROJECT_BLOCK.text}`),
			).toBe(true);
			expect(incognito.inputValue).not.toContain(PROJECT_BLOCK.text);
			// The audit record names the scope that applied, so the turn's own
			// metadata can never disagree with the sections the model received.
			expect(incognito.instructionsApplied).toEqual({
				personal: true,
				projectId: PROJECT_BLOCK.id,
			});
		});

		it("records no project scope when the project carries no instructions", async () => {
			const prepared = await prepareShallowTurn({
				instructions: {
					personal: "Use metric units.",
					project: null,
				},
			});

			expect(prepared.systemPrompt).not.toContain("## Project Instructions");
			expect(prepared.instructionsApplied).toEqual({ personal: true });
		});
	});

	// The style section is the heading line, then the framing paragraph, then
	// the personality text itself. Reading the personality by position (rather
	// than by searching for the tail of the framing sentence) means a rewording
	// of that sentence cannot silently turn this measurement into a measurement
	// of the framing.
	function embeddedPersonalityText(prompt: string): string {
		const start = prompt.indexOf("## Response Style");
		expect(start).toBeGreaterThan(-1);
		const rest = prompt.slice(start);
		const nextHeading = rest.indexOf("\n## ", 1);
		const styleSection = nextHeading === -1 ? rest : rest.slice(0, nextHeading);

		return styleSection.split("\n").slice(2).join("\n").replace(/^\n+/, "");
	}

	describe("personality prompt cap", () => {
		it("caps an oversized personality prompt at 1,500 chars with an ellipsis marker", () => {
			const oversizedPersonality = "x".repeat(2_000);
			const prompt = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "Hello",
				personalityPrompt: oversizedPersonality,
			});

			const styleSectionIndex = prompt.indexOf("## Response Style");
			expect(styleSectionIndex).toBeGreaterThan(-1);
			const styleSection = prompt.slice(styleSectionIndex);

			expect(styleSection).not.toContain(oversizedPersonality);
			expect(styleSection).toContain("… [truncated]");
			// The embedded (possibly truncated) personality text itself must
			// not exceed the 1,500 char cap.
			expect(embeddedPersonalityText(prompt).length).toBeLessThanOrEqual(1_500);
		});

		it("leaves a personality prompt at or under 1,500 chars untouched", () => {
			const personality = "Be warm and encouraging. ".repeat(50).trim();
			expect(personality.length).toBeLessThanOrEqual(1_500);

			const prompt = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "Hello",
				personalityPrompt: personality,
			});

			expect(prompt).toContain(personality);
			expect(prompt).not.toContain("[truncated]");
		});
	});

	it("adds depth grounding guidance without forcing web search", () => {
		const prompt = buildTurnGuidance({
			reasoningDepthEffort: {
				depthMetadata: {
					requested: "auto",
					appliedProfile: "maximum",
					fallback: false,
				},
				webSourceBudget: {
					maxSources: 12,
					sourceExpansion: true,
				},
				maxToolSteps: 28,
				grounding: {
					guidance: "strict",
					externalEvidence: "required",
					forceWebSearch: false,
				},
			} as never,
		});

		expect(prompt).toContain("Applied Normal Chat profile: maximum");
		expect(prompt).toContain("does not force web search");
		expect(prompt).toContain("Maximum-depth reasoning contract");
		expect(prompt).toContain(
			"deliberately spend extra private reasoning effort",
		);
		expect(prompt).toContain("edge cases, likely failure modes, and tradeoffs");
		expect(prompt).toContain(
			"test the strongest candidate answer against alternatives",
		);
		expect(prompt).toContain(
			"Do not expose chain-of-thought or scratchpad reasoning",
		);
		expect(prompt).not.toContain("Source budget");
		expect(prompt).not.toContain("Current-turn forced web retrieval");
	});

	it("removes GPT-OSS reasoning directives for explicit Off depth", () => {
		const promptWithExistingDirective = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt\nReasoning: high\nStay concise.",
			inputValue: "Answer briefly.",
			modelName: "gpt-oss-120b",
			reasoningDepthEffort: {
				depthMetadata: {
					requested: "off",
					appliedProfile: "off",
					fallback: false,
				},
				providerReasoning: {
					thinkingMode: "off",
					supported: true,
					constrained: false,
				},
				webSourceBudget: {
					maxSources: 4,
					sourceExpansion: false,
				},
				maxToolSteps: 8,
				grounding: {
					guidance: "minimal",
					externalEvidence: "none",
					forceWebSearch: false,
				},
			} as never,
		});
		const promptWithoutExistingDirective = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Answer briefly.",
			modelName: "gpt-oss-120b",
			reasoningDepthEffort: {
				depthMetadata: {
					requested: "off",
					appliedProfile: "off",
					fallback: false,
				},
				providerReasoning: {
					thinkingMode: "off",
					supported: true,
					constrained: false,
				},
				webSourceBudget: {
					maxSources: 4,
					sourceExpansion: false,
				},
				maxToolSteps: 8,
				grounding: {
					guidance: "minimal",
					externalEvidence: "none",
					forceWebSearch: false,
				},
			} as never,
		});

		expect(promptWithExistingDirective).not.toMatch(/^Reasoning:\s*high/im);
		expect(promptWithExistingDirective).not.toMatch(/^Reasoning:\s*medium/im);
		expect(promptWithExistingDirective).not.toMatch(/^Reasoning:\s*low/im);
		expect(promptWithExistingDirective).toContain("Stay concise.");
		expect(promptWithoutExistingDirective).not.toMatch(/^Reasoning:/im);
	});

	it("keeps GPT-OSS high reasoning directive for maximum depth", () => {
		const prompt = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt\nReasoning: low\nUse constraints.",
			inputValue: "Investigate carefully.",
			modelDisplayName: "GPT OSS 120B",
			reasoningDepthEffort: {
				depthMetadata: {
					requested: "max",
					appliedProfile: "maximum",
					fallback: false,
				},
				providerReasoning: {
					thinkingMode: "on",
					reasoningEffort: "high",
					supported: true,
					constrained: false,
				},
				webSourceBudget: {
					maxSources: 12,
					sourceExpansion: true,
				},
				maxToolSteps: 28,
				grounding: {
					guidance: "strict",
					externalEvidence: "required",
					forceWebSearch: false,
				},
			} as never,
		});

		expect(prompt).toMatch(/^Reasoning:\s*high/im);
		expect(prompt).not.toMatch(/^Reasoning:\s*low/im);
		// The depth contract itself now travels in the per-turn guidance, not
		// the (cacheable) system message.
		expect(prompt).not.toContain("Applied Normal Chat profile: maximum");
	});

	it("keeps per-turn guidance out of the system message and returns it separately", () => {
		const system = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Mi a helyzet ma?",
		});
		expect(system).not.toContain("SYSTEM TIME CONTEXT");
		expect(system).not.toContain("Response language policy");
		const guidance = buildTurnGuidance({});
		expect(guidance.startsWith("## Turn Guidance")).toBe(true);
		expect(guidance).toContain("SYSTEM TIME CONTEXT");
		// The one rule for the language of the reply, the same bytes for every
		// message: it names no language and orders none.
		expect(guidance).toContain(REPLY_LANGUAGE_RULE);
		expect(guidance).not.toMatch(/Hungarian|MUST respond/);
		expect(buildTurnGuidance({ skipDefaultRuntimeGuidance: true })).toBe("");
		expect(appendTurnGuidance("## Current User Message\nHello", guidance)).toBe(
			`## Current User Message\nHello\n\n${guidance}`,
		);
		expect(appendTurnGuidance("Hello", "")).toBe("Hello");
	});

	// Quick turns thinking off (ADR-0061), so the model decides on its first
	// tokens, and the Quick line limits tools to facts, the person's data, a link
	// or a file: asking was left out. A Hungarian message then often opened with
	// a sentence leading into its questions and wrote them as text, or stopped
	// mid-word where the card belonged. The line now sends such a question to
	// ask_user, before any text (real model, chat-turn/AGENTS.md, "The Tool").
	describe("the Quick-mode line", () => {
		const ASK_ON_QUICK =
			"When the choice is truly the user's, ask with ask_user instead of putting questions in your text, and call it before writing anything.";
		const guidanceFor = (appliedProfile: "off" | "standard") =>
			buildTurnGuidance({
				reasoningDepthEffort: {
					depthMetadata: {
						requested: appliedProfile === "off" ? "quick" : "thorough",
						appliedProfile,
						fallback: false,
					},
					webSourceBudget: { maxSources: 6, sourceExpansion: false },
					maxToolSteps: 16,
					grounding: {
						guidance: "standard",
						externalEvidence: "none",
						forceWebSearch: false,
					},
				} as never,
			});

		it("sends a question whose choice is the person's to the card, before any text", () => {
			const guidance = guidanceFor("off");
			expect(guidance).toContain(
				"Use a tool only when the person needs a visual reference to recognize, choose or make something, current or verifiable facts, their own data or connections, a pasted link, or a requested file.",
			);
			expect(guidance).toContain(ASK_ON_QUICK);
		});

		it("is ASCII English that names no language (ruling 79, I1 and I3)", () => {
			expect(ASK_ON_QUICK).toMatch(/^[\x20-\x7e]+$/);
			expect(ASK_ON_QUICK).not.toMatch(/language|English|Hungarian|Magyar/i);
		});

		it("leaves a Thorough turn's guidance as it was", () => {
			const guidance = guidanceFor("standard");
			expect(guidance).not.toContain("Quick mode");
			expect(guidance).not.toContain(ASK_ON_QUICK);
		});
	});

	// "Pictures and videos" (Settings > Profile) switched off: the turn is not
	// offered make_image or make_video, so the model is told why, and what to
	// tell a person who asks for one anyway. A fact about this person, so it
	// rides the turn guidance and never the cached system prompt.
	describe("the Pictures and videos switch", () => {
		it("tells the model it is off, and where the person switches it on, only when it is off", () => {
			const off = buildTurnGuidance({ pictureMaking: "switched_off" });
			expect(off).toContain(PICTURES_AND_VIDEOS_OFF_GUIDANCE);
			expect(off).not.toContain(PICTURE_REQUEST_GUIDANCE);
			expect(PICTURES_AND_VIDEOS_OFF_GUIDANCE).toContain(
				"Settings > Profile > Pictures and videos",
			);
			for (const on of [
				buildTurnGuidance({}),
				buildTurnGuidance({ pictureMaking: "offered" }),
			]) {
				expect(on).not.toContain(PICTURES_AND_VIDEOS_OFF_GUIDANCE);
				expect(on).not.toMatch(/switched off/i);
			}
		});

		it("is ASCII English that names no language and says nothing of the reply's (ruling 79, I1 and I3)", () => {
			expect(PICTURES_AND_VIDEOS_OFF_GUIDANCE).toMatch(/^[ -~]+$/);
			expect(PICTURES_AND_VIDEOS_OFF_GUIDANCE).not.toMatch(
				/\b(?:English|Hungarian|Magyar|languages?|repl(?:y|ies)|respon(?:d|ds|se|ses)|answers?)\b/i,
			);
		});
	});

	// A turn that can make pictures or videos makes one only on a clear request,
	// a video only when the person asks for one in so many words, and asks first
	// otherwise (owner, 2026-11-17). Measured on the production model with the
	// app's own run, made-up prompts in both languages: the rule stays in the
	// turn guidance after the message, where it was measured to be followed
	// (docs/plans/explicit-generation/results.md).
	describe("making pictures and videos only on a clear request", () => {
		it("tells a turn that can make them, and no other", () => {
			expect(buildTurnGuidance({ pictureMaking: "offered" })).toContain(
				PICTURE_REQUEST_GUIDANCE,
			);
			for (const guidance of [
				buildTurnGuidance({}),
				buildTurnGuidance({ pictureMaking: "switched_off" }),
			]) {
				expect(guidance).not.toContain(PICTURE_REQUEST_GUIDANCE);
			}
		});

		it("sends what is unclear to ask_user, and starts a video only on a request for one", () => {
			expect(PICTURE_REQUEST_GUIDANCE).toContain("ask with ask_user first");
			expect(PICTURE_REQUEST_GUIDANCE).toMatch(
				/Start a video only when they ask for a video/,
			);
		});

		it("is ASCII English that names no language and says nothing of the reply's (ruling 79, I1 and I3)", () => {
			expect(PICTURE_REQUEST_GUIDANCE).toMatch(/^[ -~]+$/);
			expect(PICTURE_REQUEST_GUIDANCE).not.toMatch(
				/\b(?:English|Hungarian|Magyar|languages?|repl(?:y|ies)|respon(?:d|ds|se|ses)|answers?)\b/i,
			);
		});
	});

	// The clock the model reads. It is a fact about this minute, so it rides
	// the turn guidance and never the cached system prompt, and it says what it
	// is: the current time in the person's zone, so nothing points at a tool.
	describe("the time context line", () => {
		const winterAfternoon = new Date("2026-11-10T13:35:00Z");
		// 11:00 UTC is the same calendar day in every zone from UTC-11 to UTC+12:
		// the server's own date, which the unknown-zone line keeps, cannot move
		// with the machine this runs on.
		const middayUtc = new Date("2026-11-10T11:00:00Z");

		it("gives the person's local date, time of day and zone, and says that line is the current time", () => {
			const line = buildTimeContextLine({
				now: winterAfternoon,
				timeZone: "Europe/Budapest",
			});

			expect(line).toContain(
				"Tuesday, November 10, 2026, 14:35 (Europe/Budapest, UTC+01:00)",
			);
			expect(line).toMatch(/^\[SYSTEM TIME CONTEXT: .*\]$/);
			expect(line).toContain("This line is the current time");
			// One line inside a block of guidance, never a paragraph of its own.
			expect(line).not.toContain("\n");
		});

		it("carries the offset in force, so the two 02:30s of the night the clocks go back differ", () => {
			expect(
				buildTimeContextLine({
					now: new Date("2026-10-25T00:30:00Z"),
					timeZone: "Europe/Budapest",
				}),
			).toContain(
				"Sunday, October 25, 2026, 02:30 (Europe/Budapest, UTC+02:00)",
			);
			expect(
				buildTimeContextLine({
					now: new Date("2026-10-25T01:30:00Z"),
					timeZone: "Europe/Budapest",
				}),
			).toContain(
				"Sunday, October 25, 2026, 02:30 (Europe/Budapest, UTC+01:00)",
			);
		});

		it("skips the hour the clocks go forward over", () => {
			expect(
				buildTimeContextLine({
					now: new Date("2026-03-29T01:00:00Z"),
					timeZone: "Europe/Budapest",
				}),
			).toContain("Sunday, March 29, 2026, 03:00 (Europe/Budapest, UTC+02:00)");
		});

		it("reads a zone whose offset is a half hour", () => {
			expect(
				buildTimeContextLine({
					now: winterAfternoon,
					timeZone: "Asia/Kolkata",
				}),
			).toContain(
				"Tuesday, November 10, 2026, 19:05 (Asia/Kolkata, UTC+05:30)",
			);
		});

		it("points at no date or time tool, because there is none", () => {
			for (const timeZone of ["Europe/Budapest", null]) {
				const line = buildTimeContextLine({ now: winterAfternoon, timeZone });
				expect(line, String(timeZone)).not.toMatch(/\btools?\b/i);
			}
		});

		// Everything the app writes into a model request is plain English that names
		// no language and steers none (chat-turn/AGENTS.md, ruling 79). The full scans
		// that hold whole requests to it (tests/integration/reply-language.test.ts and
		// english-request-purity.test.ts) run on accounts with no stored zone, because
		// a line with minutes in it cannot sit in requests those tests compare moments
		// apart; so each wording of this line is held to the same rule here.
		it("names no language and says nothing of the reply's, in either wording, and is plain ASCII", () => {
			for (const timeZone of ["Europe/Budapest", null]) {
				const line = buildTimeContextLine({ now: winterAfternoon, timeZone });

				expect(line, String(timeZone)).not.toMatch(
					/\b(?:English|Hungarian|Magyar|languages?|repl(?:y|ies)|respon(?:d|ds|se|ses)|answers?)\b/i,
				);
				expect(line, String(timeZone)).toMatch(/^[ -~]+$/);
			}
		});

		describe("when the person's zone is not known", () => {
			it.each([
				["nothing stored", null],
				["nothing passed", undefined],
				["an empty string", ""],
				["a name the runtime does not know", "Mars/Olympus"],
				["a UTC offset, which is not a zone name", "+01:00"],
			])(
				"says the zone is unknown and keeps the server's date: %s",
				(_label, timeZone) => {
					const line = buildTimeContextLine({ now: middayUtc, timeZone });

					expect(line).toMatch(/^\[SYSTEM TIME CONTEXT: .*\]$/);
					expect(line).toContain("Today is Tuesday, November 10, 2026");
					expect(line).toContain("time zone is unknown");
					// No time of day, no zone and no offset: nothing here is known.
					expect(line).not.toMatch(/\d{1,2}:\d{2}/);
					expect(line).not.toMatch(/UTC[+-]/);
					expect(line).not.toContain("\n");
				},
			);
		});

		it("is the first section of the turn guidance, once, and follows the zone it is given", () => {
			const budapest = buildTurnGuidance({
				now: winterAfternoon,
				timeZone: "Europe/Budapest",
			});
			expect(
				budapest.startsWith(
					"## Turn Guidance\n[SYSTEM TIME CONTEXT: The person's local date and time is Tuesday, November 10, 2026, 14:35 (Europe/Budapest, UTC+01:00)",
				),
			).toBe(true);
			expect(budapest.match(/SYSTEM TIME CONTEXT/g)).toHaveLength(1);
			expect(budapest).toContain(REPLY_LANGUAGE_RULE);

			const tokyo = buildTurnGuidance({
				now: winterAfternoon,
				timeZone: "Asia/Tokyo",
			});
			expect(tokyo).toContain(
				"Tuesday, November 10, 2026, 22:35 (Asia/Tokyo, UTC+09:00)",
			);
			expect(tokyo).not.toContain("Europe/Budapest");
		});

		it("rides the prepared turn's guidance and never its system prompt", async () => {
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(winterAfternoon);
			try {
				const prepared = await prepareOutboundChatContext({
					message: "What day is it?",
					sessionId: "conv-1",
					modelConfig,
					modelId: "model1",
					contextLimits: {
						maxModelContext: 262_144,
						compactionUiThreshold: 209_715,
						targetConstructedContext: 157_286,
					},
					timeZone: "Europe/Budapest",
					logLabel: "provider request",
				});

				expect(prepared.turnGuidance).toContain(
					"Tuesday, November 10, 2026, 14:35 (Europe/Budapest, UTC+01:00)",
				);
				expect(prepared.systemPrompt).not.toContain("14:35");
				expect(prepared.systemPrompt).not.toContain("Europe/Budapest");
			} finally {
				vi.useRealTimers();
			}
		});
	});

	// Slice 5a: the artifact catalogue rides the turn guidance (a fact about
	// the conversation), never the cached system prompt (a decision about
	// which guidance applies) — see artifacts/catalogue.ts and ruling 5/ADR-0055.
	describe("artifact catalogue block", () => {
		const CATALOGUE_BLOCK =
			'## In this chat\n- a1f3kq · Document · "Vienna plan" (updated 2 h ago)\n\nUse read_artifact to see one before editing it. Never invent an id.';

		it("renders the artifact catalogue in the turn guidance when provided", () => {
			const guidance = buildTurnGuidance({
				artifactCatalogueBlock: CATALOGUE_BLOCK,
			});

			expect(guidance).toContain("## In this chat");
			expect(guidance).toContain("Vienna plan");
		});

		it("omits the artifact catalogue section when there is nothing to say", () => {
			const guidance = buildTurnGuidance({
				artifactCatalogueBlock: null,
			});

			expect(guidance).not.toContain("## In this chat");
		});

		it("changes the turn guidance when the conversation's artifacts change", () => {
			const before = buildTurnGuidance({
				artifactCatalogueBlock: null,
			});
			const after = buildTurnGuidance({
				artifactCatalogueBlock: CATALOGUE_BLOCK,
			});

			expect(before).not.toBe(after);
		});

		it("never lets the artifact catalogue reach the cached system prompt", () => {
			const system = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "Anything new?",
			});

			expect(system).not.toContain("## In this chat");
			expect(system).not.toContain("Vienna plan");
		});
	});

	// The drafting rules for a skill are per-turn guidance: the composer
	// registry gate that exposes the Save button also decides whether the
	// model is told the envelope exists, so they ride the user packet beside
	// the skills catalogue and never the cached system prompt.
	describe("skill draft guidance block", () => {
		const DRAFT_GUIDANCE =
			'## Drafting a skill\n<skill_control_v1>{"version":1,"operations":[]}</skill_control_v1>';

		it("renders the skill drafting guidance in the turn guidance when provided", () => {
			const guidance = buildTurnGuidance({
				skillDraftGuidance: DRAFT_GUIDANCE,
			});

			expect(guidance).toContain("## Drafting a skill");
			expect(guidance).toContain("<skill_control_v1>");
		});

		it("omits the skill drafting guidance when the registry is off or there is nothing to say", () => {
			const guidance = buildTurnGuidance({
				skillDraftGuidance: null,
			});

			expect(guidance).not.toContain("## Drafting a skill");
			expect(buildTurnGuidance({})).not.toContain("## Drafting a skill");
		});

		it("never lets the skill drafting guidance reach the cached system prompt", () => {
			const system = buildOutboundSystemPrompt({
				basePrompt: "Base system prompt",
				inputValue: "Save this as a skill.",
			});

			expect(system).not.toContain("## Drafting a skill");
			expect(system).not.toContain("skill_control_v1");
		});

		it("appends the skill drafting guidance to the turn's user packet", async () => {
			const prepared = await prepareOutboundChatContext({
				message: "Save this as a skill.",
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				skillDraftGuidance: DRAFT_GUIDANCE,
				logLabel: "provider request",
			});

			expect(prepared.turnGuidance).toContain(DRAFT_GUIDANCE);
			expect(prepared.systemPrompt).not.toContain(DRAFT_GUIDANCE);
		});
	});

	// A request like "Translate this to German: Guten Tag" or "Write an email to
	// my landlord in Hungarian" asks for specific CONTENT in one language while
	// the reply stays in the person's. The rule says so in one sentence and
	// orders no language: nothing the app guessed can forbid the model from
	// producing the piece that was asked for.
	it("tells the model to reply in the person's language, to honor a request for the reply or for a piece in another language, and what does not set it", () => {
		const guidance = buildTurnGuidance({});
		expect(guidance).toContain(REPLY_LANGUAGE_RULE);
		// The rule reads the person's message; it never names a language of its own.
		expect(REPLY_LANGUAGE_RULE).toMatch(
			/language of the person's latest message, judged by its own words/,
		);
		expect(REPLY_LANGUAGE_RULE).toMatch(
			/keep the language they have been writing in/,
		);
		// A request for the reply in a language, in the message or in their own
		// standing instructions, wins; a request for a piece of writing in another
		// one does not turn the model's own words into that language.
		expect(REPLY_LANGUAGE_RULE).toMatch(
			/in this message or in their standing instructions \(Your Instructions, Project Instructions\)/,
		);
		expect(REPLY_LANGUAGE_RULE).toMatch(
			/piece of writing in another language.*keep your own words in their language/,
		);
		// Nothing else sets it: not who they are, not what is remembered (not even
		// a fact about the language they use), not the material of the turn.
		expect(REPLY_LANGUAGE_RULE).toMatch(
			/Nothing else sets the reply language: not who they are \(their name, nationality or where they live\), not remembered facts \(even one about the language they use\), documents, files, tool or search results, or your own earlier replies/,
		);
		expect(REPLY_LANGUAGE_RULE).not.toMatch(/Hungarian|English|MUST/);
	});

	it("names the instruction sections the system prompt really has", () => {
		const system = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "Hello",
			instructions: {
				personal: "Always answer briefly.",
				project: { id: "p1", name: "Kitchen", text: "Quote costs in euros." },
			},
		});
		// The rule points at "Your Instructions" and "Project Instructions": the
		// model has to find a section by that name.
		expect(system).toContain("## Your Instructions");
		expect(system).toContain("## Project Instructions");
		expect(REPLY_LANGUAGE_RULE).toContain("Your Instructions");
		expect(REPLY_LANGUAGE_RULE).toContain("Project Instructions");
	});

	it("uses neutral trace and warning labels while preparing attachment context", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			await prepareOutboundChatContext({
				message: "Summarize the attached file.",
				sessionId: "conv-1",
				modelConfig,
				attachmentIds: ["attachment-1"],
				attachmentTraceId: "trace-1",
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			});

			expect(mocks.logAttachmentTrace).toHaveBeenCalledWith(
				"normal_chat_context",
				expect.objectContaining({
					traceId: "trace-1",
					sessionId: "conv-1",
					hasCurrentAttachmentsMarker: false,
				}),
			);
			expect(warn).toHaveBeenCalledWith(
				"[NORMAL_CHAT_CONTEXT] Attachment marker missing from outgoing provider request",
				expect.objectContaining({
					sessionId: "conv-1",
					attachmentIds: ["attachment-1"],
					traceId: "trace-1",
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("emits typed context preparation activity through the public preparation seam", async () => {
		const activities: NormalChatContextPreparationActivity[] = [];

		const prepared = await prepareOutboundChatContext({
			message: "Summarize the current conversation.",
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
			onContextPreparationActivity: (activity) => activities.push(activity),
		});

		const stageEvents = activities.map(
			(activity) => `${activity.stageId}:${activity.status}`,
		);
		const eventIndex = (event: string) => stageEvents.indexOf(event);

		expect(prepared.inputValue).toBe("Summarize the current conversation.");
		expect(stageEvents[0]).toBe("plan:started");
		expect(stageEvents.at(-1)).toBe("prompt_budget:done");
		expect(stageEvents).toEqual(
			expect.arrayContaining([
				"plan:started",
				"plan:done",
				"constructed_context:started",
				"constructed_context:done",
				"attachment_trace:started",
				"attachment_trace:done",
				"base_prompt:started",
				"base_prompt:done",
				"system_prompt:started",
				"system_prompt:done",
				"automatic_compression:started",
				"automatic_compression:done",
				"forced_web_prefetch:started",
				"forced_web_prefetch:done",
				"proactive_connector_context:started",
				"proactive_connector_context:done",
				"prompt_budget:started",
				"prompt_budget:done",
			]),
		);
		expect(eventIndex("attachment_trace:started")).toBeGreaterThan(
			eventIndex("constructed_context:done"),
		);
		expect(eventIndex("system_prompt:started")).toBeGreaterThan(
			eventIndex("attachment_trace:done"),
		);
		expect(eventIndex("system_prompt:started")).toBeGreaterThan(
			eventIndex("base_prompt:done"),
		);
		expect(eventIndex("proactive_connector_context:started")).toBeGreaterThan(
			eventIndex("forced_web_prefetch:done"),
		);
		expect(eventIndex("prompt_budget:started")).toBeGreaterThan(
			eventIndex("proactive_connector_context:done"),
		);
		expect(prepared.contextPreparationTimings).toHaveLength(9);
		expect(
			prepared.contextPreparationTimings?.map((timing) => ({
				stageId: timing.stageId,
				activityClass: timing.activityClass,
				status: timing.status,
				durationMs: timing.durationMs,
			})),
		).toEqual([
			{
				stageId: "plan",
				activityClass: "planning",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "constructed_context",
				activityClass: "context-retrieval",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "base_prompt",
				activityClass: "prompt-assembly",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "attachment_trace",
				activityClass: "attachment-processing",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "system_prompt",
				activityClass: "prompt-assembly",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "automatic_compression",
				activityClass: "context-compression",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "forced_web_prefetch",
				activityClass: "web-grounding",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "proactive_connector_context",
				activityClass: "context-retrieval",
				status: "done",
				durationMs: expect.any(Number),
			},
			{
				stageId: "prompt_budget",
				activityClass: "budgeting",
				status: "done",
				durationMs: expect.any(Number),
			},
		]);
	});

	it("still rejects constructed context failures after independent base prompt setup may start", async () => {
		mocks.buildConstructedContext.mockRejectedValueOnce(
			new Error("constructed context unavailable"),
		);

		await expect(
			prepareOutboundChatContext({
				message: "Use my prior context.",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			}),
		).rejects.toThrow("constructed context unavailable");

		expect(mocks.getSystemPrompt).toHaveBeenCalledWith("alfyai-nemotron");
		expect(mocks.logAttachmentTrace).not.toHaveBeenCalled();
	});

	it("starts base prompt setup before constructed context resolves when user context is enabled", async () => {
		const constructedContext =
			createControlledPromise<
				ReturnType<typeof createConstructedContextResult>
			>();
		const observedEvents: string[] = [];
		mocks.buildConstructedContext.mockImplementationOnce(() => {
			observedEvents.push("constructed_context_started");
			return constructedContext.promise;
		});
		mocks.getSystemPrompt.mockImplementationOnce((promptName) => {
			observedEvents.push(`base_prompt_started:${String(promptName)}`);
			return "Base system prompt";
		});

		const preparePromise = prepareOutboundChatContext({
			message: "Use my prior context.",
			sessionId: "conv-1",
			modelConfig,
			user: {
				id: "user-1",
				displayName: "Ada Lovelace",
				email: "ada@example.com",
			},
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});
		await flushMicrotasks();
		const basePromptStartedBeforeConstructedResolved =
			mocks.getSystemPrompt.mock.calls.length > 0;

		constructedContext.resolve(
			createConstructedContextResult(
				"## Current User Message\nUse my prior context.",
			),
		);
		const prepared = await preparePromise;

		expect(observedEvents).toContain("constructed_context_started");
		expect(basePromptStartedBeforeConstructedResolved).toBe(true);
		expect(prepared.systemPrompt).toContain("Display Name: Ada Lovelace");
		expect(JSON.stringify(prepared)).not.toContain("ada@example.com");
	});

	it("resolves context limits once before constructed context when caller does not provide explicit limits", async () => {
		const resolvedLimits = {
			maxModelContext: 262_144,
			compactionUiThreshold: 209_715,
			targetConstructedContext: 157_286,
		};
		mocks.getConfig.mockReturnValue({
			contextDiagnosticsDebug: false,
			systemPrompt: "configured-base",
			model1MaxModelContext: resolvedLimits.maxModelContext,
			model1CompactionUiThreshold: resolvedLimits.compactionUiThreshold,
			model1TargetConstructedContext: resolvedLimits.targetConstructedContext,
		});
		mocks.buildConstructedContext.mockResolvedValueOnce(
			createConstructedContextResult(
				"## Current User Message\nUse context limits.",
			),
		);

		const prepared = await prepareOutboundChatContext({
			message: "Use context limits.",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model1",
			logLabel: "provider request",
		});

		expect(mocks.buildConstructedContext).toHaveBeenCalledWith(
			expect.objectContaining({
				contextLimits: resolvedLimits,
			}),
		);
		expect(prepared.contextLimits).toEqual(resolvedLimits);
		expect(mocks.getConfig).toHaveBeenCalledTimes(1);
		expect(mocks.getSystemPrompt).toHaveBeenCalledWith("configured-base");
	});

	it("records a not-possible compression outcome when the user id is missing", async () => {
		mocks.getConfig.mockReturnValue({ contextDiagnosticsDebug: true });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			await prepareOutboundChatContext({
				message: createLongPromptText("anonymous context compression"),
				sessionId: "conv-1",
				modelConfig: budgetConstrainedModelConfig,
				modelId: "model1",
				contextLimits: compactContextLimits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(mocks.buildConstructedContext).not.toHaveBeenCalled();
			expect(mocks.listContextCompressionSourceMessages).not.toHaveBeenCalled();
			expect(mocks.runContextCompression).not.toHaveBeenCalled();
			expect(findBudgetDiagnosticPayload(warn)).toEqual(
				expect.objectContaining({
					automaticCompressionOutcome: "not_possible",
					automaticCompressionAttempted: false,
					automaticCompressionReason: "missing_user",
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("records a not-possible compression outcome when the control sender is missing", async () => {
		mocks.getConfig.mockReturnValue({ contextDiagnosticsDebug: true });
		mocks.buildConstructedContext.mockResolvedValueOnce(
			createConstructedContextResult(
				`${createLongPromptText("constructed context")}\n\n## Current User Message\nCompress me.`,
			),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			await prepareOutboundChatContext({
				message: "Compress me.",
				sessionId: "conv-1",
				modelConfig: budgetConstrainedModelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: compactContextLimits,
				logLabel: "provider request",
			});

			expect(mocks.listContextCompressionSourceMessages).not.toHaveBeenCalled();
			expect(mocks.runContextCompression).not.toHaveBeenCalled();
			expect(findBudgetDiagnosticPayload(warn)).toEqual(
				expect.objectContaining({
					automaticCompressionOutcome: "not_possible",
					automaticCompressionAttempted: false,
					automaticCompressionReason: "missing_control_message_sender",
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("does not run automatic compression when the prompt and history fit", async () => {
		mocks.buildConstructedContext.mockResolvedValueOnce(
			createConstructedContextResult(
				"## Current User Message\nKeep this small.",
			),
		);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			{
				messageSequence: 1,
				role: "user",
				content: "Small earlier context.",
				thinking: null,
				toolCalls: null,
			},
		]);

		const prepared = await prepareOutboundChatContext({
			message: "Keep this small.",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			compressionControlMessageSender: vi.fn() as never,
			logLabel: "provider request",
		});

		expect(prepared.inputValue).toBe(
			"## Current User Message\nKeep this small.",
		);
		expect(mocks.listContextCompressionSourceMessages).not.toHaveBeenCalled();
		expect(mocks.runContextCompression).not.toHaveBeenCalled();
		expect(mocks.buildConstructedContext).toHaveBeenCalledTimes(1);
	});

	it("records a failed compression outcome and continues with fallback prompt budgeting", async () => {
		mocks.getConfig.mockReturnValue({ contextDiagnosticsDebug: true });
		mocks.buildConstructedContext.mockResolvedValueOnce(
			createConstructedContextResult(
				`${createLongPromptText("constructed context")}\n\n## Current User Message\nCompress me.`,
			),
		);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			{
				messageSequence: 1,
				role: "user",
				content: createLongPromptText("source message"),
				thinking: null,
				toolCalls: null,
			},
		]);
		mocks.runContextCompression.mockRejectedValueOnce(
			new Error("compression model unavailable"),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			await expect(
				prepareOutboundChatContext({
					message: "Compress me.",
					sessionId: "conv-1",
					modelConfig: budgetConstrainedModelConfig,
					user: { id: "user-1" },
					modelId: "model1",
					contextLimits: compactContextLimits,
					compressionControlMessageSender: vi.fn() as never,
					logLabel: "provider request",
				}),
			).resolves.toEqual(
				expect.objectContaining({
					inputValue: expect.stringContaining("## Current User Message"),
				}),
			);

			expect(warn).toHaveBeenCalledWith(
				"[NORMAL_CHAT_CONTEXT] Automatic context compression skipped",
				expect.objectContaining({
					sessionId: "conv-1",
					error: { name: "Error", cause: "unknown", at: expect.any(Array) },
				}),
			);
			expect(findBudgetDiagnosticPayload(warn)).toEqual(
				expect.objectContaining({
					automaticCompressionOutcome: "failed",
					automaticCompressionAttempted: true,
					automaticCompressionReason: "compression_threw",
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("rebuilds context with reuse data and system prompt after automatic compression succeeds", async () => {
		const compressedInput = [
			"## Compressed Context",
			"https://compressed.example/source",
			"",
			"## Current User Message",
			"Summarize this context.",
		].join("\n");
		const reuseData = {
			relevantArtifacts: [],
			preparedContext: null,
			artifactSnippets: new Map(),
		};
		const compressedStatus = { status: "compressed" };
		const compressedDebug = { route: "compressed-context" };
		mocks.buildConstructedContext
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Current User Message\nSummarize this context.",
					{
						_reuseData: reuseData,
						historyWindow: { includedTurnCount: 4, omittedTurnCount: 6 },
					},
				),
			)
			.mockResolvedValueOnce(
				createConstructedContextResult(compressedInput, {
					contextStatus: compressedStatus,
					contextDebug: compressedDebug,
				}),
			);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			{
				messageSequence: 1,
				role: "user",
				content: "Earlier conversation context. ".repeat(20_000),
				thinking: null,
				toolCalls: null,
			},
		]);

		const prepared = await prepareOutboundChatContext({
			message: "Summarize this context.",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model1",
			contextLimits: {
				maxModelContext: 50_000,
				compactionUiThreshold: 40_000,
				targetConstructedContext: 20_000,
			},
			compressionControlMessageSender: vi.fn() as never,
			logLabel: "provider request",
		});

		expect(mocks.buildConstructedContext).toHaveBeenCalledTimes(2);
		expect(mocks.buildConstructedContext).toHaveBeenLastCalledWith(
			expect.objectContaining({
				reuseFrom: reuseData,
			}),
		);
		// One clock per turn: the rebuild writes the memory section's ages from
		// the same instant as the first build.
		const [[firstBuild], [rebuild]] = mocks.buildConstructedContext.mock
			.calls as [[{ now?: Date }], [{ now?: Date }]];
		expect(firstBuild.now).toBeInstanceOf(Date);
		expect(rebuild.now?.getTime()).toBe(firstBuild.now?.getTime());
		expect(prepared.inputValue).toBe(compressedInput);
		expect(prepared.contextStatus).toEqual({
			...compressedStatus,
			parts: [{ id: "you", share: 1 }],
		});
		expect(prepared.contextDebug).toBe(compressedDebug);
		// G1: the system prompt no longer depends on `inputValue` (tool-usage
		// guidance moved to TOOL_TEXT descriptions), so a rebuilt constructed
		// context after automatic compression does not need to — and no
		// longer does — rebuild `systemPrompt`. It stays the same base-prompt
		// assembly regardless of which constructed-context call produced it.
		expect(prepared.systemPrompt).toContain("Base system prompt");
	});

	it("rebuilds the compressed context from the same turn inputs, keeping flattened history mode", async () => {
		const reuseData = {
			relevantArtifacts: [],
			preparedContext: null,
			artifactSnippets: new Map(),
		};
		mocks.buildConstructedContext
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Current User Message\nSummarize this context.",
					{
						_reuseData: reuseData,
						historyWindow: { includedTurnCount: 4, omittedTurnCount: 6 },
					},
				),
			)
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Context Compression Snapshot\nCompressed.\n\n## Current User Message\nSummarize this context.",
				),
			);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			{
				id: "m1",
				messageSequence: 1,
				role: "user",
				content: "Earlier conversation context. ".repeat(20_000),
				thinking: null,
				toolCalls: null,
			},
		]);

		await prepareOutboundChatContext({
			message: "Summarize this context.",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model2",
			attachmentIds: ["att-1"],
			activeDocumentArtifactId: "doc-1",
			attachmentTraceId: "trace-1",
			historyToolMessages: "flatten",
			contextLimits: {
				maxModelContext: 50_000,
				compactionUiThreshold: 40_000,
				targetConstructedContext: 20_000,
			},
			compressionControlMessageSender: vi.fn() as never,
			logLabel: "provider request",
		});

		expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
		expect(mocks.buildConstructedContext).toHaveBeenCalledTimes(2);
		// A provider that cannot take native tool messages must not get them
		// just because this turn's context was rebuilt after compression, and
		// no other turn input may drift between the two builds either.
		const [[firstArgs], [rebuildArgs]] =
			mocks.buildConstructedContext.mock.calls;
		expect(firstArgs).toMatchObject({ historyToolMessages: "flatten" });
		expect(rebuildArgs).toEqual({ ...firstArgs, reuseFrom: reuseData });
	});

	// A resume of a reply that stopped to ask ("Ask me first") sends the person's
	// message and the segments saved so far again, as the run's continuation, and
	// ends the history before that message (`historyBeforeMessageId`). Automatic
	// compression reads the chat's rows itself: when the newest turn is larger than the
	// raw-tail budget, it used to compress the person's message and the paused
	// segments, which the resume then sent a second time, and a compression marker was
	// drawn between the segments of one reply.
	it("ends the compression source before the person's message when a resume carries a reply on", async () => {
		const turnRow = (
			sequence: number,
			role: "user" | "assistant",
			content: string,
		) => ({
			id: `m${sequence}`,
			messageSequence: sequence,
			role,
			content,
			thinking: null,
			toolCalls: null,
		});
		const reuseData = {
			relevantArtifacts: [],
			preparedContext: null,
			artifactSnippets: new Map(),
		};
		mocks.buildConstructedContext
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Current User Message\nPlan Saturday.",
					{
						_reuseData: reuseData,
						historyWindow: { includedTurnCount: 2, omittedTurnCount: 3 },
					},
				),
			)
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Context Compression Snapshot\nCompressed.\n\n## Current User Message\nPlan Saturday.",
				),
			);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			// three short turns before the reply, then the reply that asked: the person's
			// message and two segments, the first one far larger than the raw-tail budget
			turnRow(1, "user", "Earlier question."),
			turnRow(2, "assistant", "Earlier answer."),
			turnRow(3, "user", "Second question."),
			turnRow(4, "assistant", "Second answer."),
			turnRow(5, "user", "Third question."),
			turnRow(6, "assistant", "Third answer."),
			turnRow(7, "user", "Plan Saturday."),
			turnRow(8, "assistant", "A long read of the files. ".repeat(2_000)),
			turnRow(9, "assistant", "Which way should we take it?"),
		]);

		await prepareOutboundChatContext({
			message: "Plan Saturday.",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model1",
			historyBeforeMessageId: "m7",
			contextLimits: {
				maxModelContext: 50_000,
				compactionUiThreshold: 40_000,
				targetConstructedContext: 20_000,
			},
			compressionControlMessageSender: vi.fn() as never,
			logLabel: "provider request",
		});

		expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
		const { sourceMessages } = mocks.runContextCompression.mock.calls[0][0] as {
			sourceMessages: Array<{ id: string }>;
		};
		// the oldest turn is what is compressed; the reply being carried on is not
		expect(sourceMessages.map((message) => message.id)).toEqual(["m1", "m2"]);
		// and the rebuild ends the history at the same message
		const [[firstArgs], [rebuildArgs]] =
			mocks.buildConstructedContext.mock.calls;
		expect(firstArgs).toMatchObject({ historyBeforeMessageId: "m7" });
		expect(rebuildArgs).toMatchObject({ historyBeforeMessageId: "m7" });
	});

	it("still compresses a turn that is the newest when no reply is being carried on", async () => {
		const turnRow = (
			sequence: number,
			role: "user" | "assistant",
			content: string,
		) => ({
			id: `m${sequence}`,
			messageSequence: sequence,
			role,
			content,
			thinking: null,
			toolCalls: null,
		});
		mocks.buildConstructedContext
			.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyWindow: { includedTurnCount: 2, omittedTurnCount: 3 },
				}),
			)
			.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?"),
			);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			turnRow(1, "user", "Earlier question."),
			turnRow(2, "assistant", "Earlier answer."),
			turnRow(3, "user", "Second question."),
			turnRow(4, "assistant", "Second answer."),
			turnRow(5, "user", "Third question."),
			turnRow(6, "assistant", "A long read of the files. ".repeat(2_000)),
		]);

		await prepareOutboundChatContext({
			message: "What next?",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model1",
			contextLimits: {
				maxModelContext: 50_000,
				compactionUiThreshold: 40_000,
				targetConstructedContext: 20_000,
			},
			compressionControlMessageSender: vi.fn() as never,
			logLabel: "provider request",
		});

		// no resume names a message to end before: the whole chat is the source, as it was
		const { sourceMessages } = mocks.runContextCompression.mock.calls[0][0] as {
			sourceMessages: Array<{ id: string }>;
		};
		expect(sourceMessages.map((message) => message.id)).toContain("m6");
	});

	describe("automatic compression measures the payload the model is sent", () => {
		const limits = {
			maxModelContext: 50_000,
			compactionUiThreshold: 40_000,
			targetConstructedContext: 20_000,
		};
		const sourceMessage = (
			sequence: number,
			role: "user" | "assistant",
			content: string,
		) => ({
			id: `m${sequence}`,
			messageSequence: sequence,
			role,
			content,
			thinking: null,
			toolCalls: null,
		});
		// Three short turns: the oldest is compressible, the newest two are
		// the raw tail automatic compression leaves out of the snapshot.
		const smallSource = [
			sourceMessage(1, "user", "Earlier question."),
			sourceMessage(2, "assistant", "Earlier answer."),
			sourceMessage(3, "user", "Second question."),
			sourceMessage(4, "assistant", "Second answer."),
			sourceMessage(5, "user", "Latest question."),
			sourceMessage(6, "assistant", "Latest answer."),
		];
		const historyTurn = (label: string, words: number) => [
			{ role: "user", content: `${label} question` },
			{ role: "assistant", content: `${label} `.repeat(words) },
		];

		it("compresses when native history pushes the real payload over budget although the packet alone fits", async () => {
			mocks.getConfig.mockReturnValue({ contextDiagnosticsDebug: true });
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					// ~24k estimated tokens of prior turns, all of them kept.
					historyMessages: historyTurn("history", 24_000),
					historyWindow: { includedTurnCount: 1, omittedTurnCount: 0 },
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			const warn = vi
				.spyOn(console, "warn")
				.mockImplementation(() => undefined);
			const info = vi
				.spyOn(console, "info")
				.mockImplementation(() => undefined);

			try {
				await prepareOutboundChatContext({
					message: "What next?",
					sessionId: "conv-1",
					modelConfig,
					user: { id: "user-1" },
					modelId: "model1",
					contextLimits: limits,
					compressionControlMessageSender: vi.fn() as never,
					logLabel: "provider request",
				});

				expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
				expect(info).toHaveBeenCalledWith(
					"[NORMAL_CHAT_CONTEXT] Running automatic context compression before model call",
					expect.objectContaining({
						trigger: "prompt_over_budget",
						historyTokensWithSafety: expect.any(Number),
					}),
				);
			} finally {
				warn.mockRestore();
				info.mockRestore();
			}
		});

		it("compresses when older turns were dropped from the native history window", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyMessages: historyTurn("recent", 200),
					historyWindow: { includedTurnCount: 3, omittedTurnCount: 5 },
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			const info = vi
				.spyOn(console, "info")
				.mockImplementation(() => undefined);

			try {
				await prepareOutboundChatContext({
					message: "What next?",
					sessionId: "conv-1",
					modelConfig,
					user: { id: "user-1" },
					modelId: "model1",
					contextLimits: limits,
					compressionControlMessageSender: vi.fn() as never,
					logLabel: "provider request",
				});

				expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
				expect(info).toHaveBeenCalledWith(
					"[NORMAL_CHAT_CONTEXT] Running automatic context compression before model call",
					expect.objectContaining({
						trigger: "history_window_trimmed",
						omittedHistoryTurnCount: 5,
					}),
				);
			} finally {
				info.mockRestore();
			}
		});

		it("counts the per-turn guidance appended after the packet", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nUse it."),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);

			await prepareOutboundChatContext({
				message: "Use it.",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				pendingSkillInstructions: "skill instruction ".repeat(12_000),
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
		});

		it("counts the pictures of the current message, each by its own size", async () => {
			const turnImages = turnImagesOf([
				pictureOf("wide.jpg", 11_000),
				pictureOf("square.jpg", 12_000),
			]);
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nUse them.", {
					turnImages,
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			const info = vi
				.spyOn(console, "info")
				.mockImplementation(() => undefined);

			try {
				await prepareOutboundChatContext({
					message: "Use them.",
					sessionId: "conv-1",
					modelConfig,
					user: { id: "user-1" },
					modelId: "model1",
					collectImages: true,
					contextLimits: limits,
					compressionControlMessageSender: vi.fn() as never,
					logLabel: "provider request",
				});

				// The text is a few tokens; the 23,000 of the two pictures are what
				// puts the prompt over the 20,000-token target.
				expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
				expect(info).toHaveBeenCalledWith(
					"[NORMAL_CHAT_CONTEXT] Running automatic context compression before model call",
					expect.objectContaining({ trigger: "prompt_over_budget" }),
				);
			} finally {
				info.mockRestore();
			}
		});

		it("does not compress for pictures that fit", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nUse them.", {
					turnImages: turnImagesOf([pictureOf("wide.jpg", 1_900)]),
				}),
			);

			await prepareOutboundChatContext({
				message: "Use them.",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				collectImages: true,
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(mocks.runContextCompression).not.toHaveBeenCalled();
		});

		it("keeps the newest turns out of the snapshot so the next reply still sees them verbatim", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyWindow: { includedTurnCount: 2, omittedTurnCount: 1 },
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);

			await prepareOutboundChatContext({
				message: "What next?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
			expect(
				mocks.runContextCompression.mock.lastCall?.[0].sourceMessages.map(
					(message: { id: string }) => message.id,
				),
			).toEqual(["m1", "m2"]);
		});

		it("compresses a newest turn too large to keep raw", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyWindow: { includedTurnCount: 1, omittedTurnCount: 2 },
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
				...smallSource.slice(0, 5),
				// ~12k tokens: over the raw-tail allowance (a quarter of the
				// 13,000-token session history budget for a 20,000 target).
				sourceMessage(6, "assistant", "answer ".repeat(6_000)),
			]);

			await prepareOutboundChatContext({
				message: "What next?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(
				mocks.runContextCompression.mock.lastCall?.[0].sourceMessages.map(
					(message: { id: string }) => message.id,
				),
			).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
		});

		const prepareTrimmedTurnOver = async (
			source: ReturnType<typeof sourceMessage>[],
		) => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyWindow: { includedTurnCount: 2, omittedTurnCount: 20 },
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(source);
			await prepareOutboundChatContext({
				message: "What next?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});
			return mocks.runContextCompression.mock.lastCall?.[0].sourceMessages as
				| ReturnType<typeof sourceMessage>[]
				| undefined;
		};
		const estimatedSourceTokens = (
			messages: ReturnType<typeof sourceMessage>[],
		) =>
			messages.reduce(
				(sum, message) => sum + estimateTokenCount(message.content),
				0,
			);

		it("compresses a backlog larger than the model window in bounded oldest-first chunks", async () => {
			// 30 turns of ~4k tokens: far more than one 20k-token chunk (the
			// constructed-context target) or the 50k-token model window.
			const backlog = Array.from({ length: 30 }, (_, index) => [
				sourceMessage(index * 2 + 1, "user", `Question ${index}.`),
				sourceMessage(index * 2 + 2, "assistant", "answer ".repeat(4_000)),
			]).flat();

			const sent = await prepareTrimmedTurnOver(backlog);

			expect(sent).toBeDefined();
			expect(sent?.[0]?.id).toBe("m1");
			// A turn-aligned oldest prefix: nothing skipped, nothing split.
			expect(sent?.map((message) => message.id)).toEqual(
				backlog.slice(0, sent?.length).map((message) => message.id),
			);
			expect(sent?.at(-1)?.role).toBe("assistant");
			expect(sent?.length).toBeLessThan(backlog.length - 4);
			expect(estimatedSourceTokens(sent ?? [])).toBeLessThanOrEqual(
				limits.targetConstructedContext,
			);
		});

		it("clips a single turn larger than the model window instead of sending it whole", async () => {
			const sent = await prepareTrimmedTurnOver([
				sourceMessage(1, "user", "pasted log ".repeat(60_000)),
				sourceMessage(2, "assistant", "Summary of the log."),
				...smallSource.slice(2).map((message) => ({
					...message,
					id: `m${message.messageSequence + 10}`,
					messageSequence: message.messageSequence + 10,
				})),
			]);

			expect(sent?.map((message) => message.id)).toEqual(["m1", "m2"]);
			expect(estimatedSourceTokens(sent ?? [])).toBeLessThanOrEqual(
				limits.targetConstructedContext,
			);
		});

		it("does not compress when only the raw tail is pending", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult(
					`${createLongPromptText("huge attachment")}\n\n## Current User Message\nRead it.`,
				),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource.slice(2),
			);

			await prepareOutboundChatContext({
				message: "Read it.",
				sessionId: "conv-1",
				modelConfig: budgetConstrainedModelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: compactContextLimits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			// The packet is what is over budget; summarizing the two recent
			// turns would cost a control call and save nothing.
			expect(mocks.runContextCompression).not.toHaveBeenCalled();
		});

		it("does not compress on every turn when the packet, not the history, is over budget", async () => {
			// A large attached document keeps the packet over budget on every
			// turn. Right after a compression the native history is just the raw
			// tail plus the newest turn, so one small turn is compressible each
			// turn — compressing it would add a control call to every turn while
			// saving almost nothing.
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult(
					`${"document ".repeat(25_000)}\n\n## Current User Message\nWhat next?`,
					{
						historyMessages: [
							...historyTurn("second", 40),
							...historyTurn("latest", 40),
						],
						historyWindow: { includedTurnCount: 2, omittedTurnCount: 0 },
					},
				),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);

			await prepareOutboundChatContext({
				message: "What next?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(mocks.runContextCompression).not.toHaveBeenCalled();
		});

		const automaticAttempt = (
			status: "failed" | "running",
			sourceEndMessageSequence: number,
			updatedAt = new Date(),
		) => ({
			id: `attempt-${status}-${sourceEndMessageSequence}`,
			conversationId: "conv-1",
			userId: "user-1",
			trigger: "automatic",
			status,
			sourceEndMessageSequence,
			createdAt: updatedAt,
			updatedAt,
		});
		const prepareTrimmedHistoryTurn = (
			options: { signal?: AbortSignal } = {},
		) => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyWindow: { includedTurnCount: 2, omittedTurnCount: 1 },
				}),
			);
			return prepareOutboundChatContext({
				message: "What next?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				signal: options.signal,
				logLabel: "provider request",
			});
		};

		it("does not retry right after a failed automatic attempt over the same turns", async () => {
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			// The last attempt already tried to cover m1..m2 and failed.
			mocks.listContextCompressionSnapshots.mockResolvedValueOnce([
				automaticAttempt("failed", 2),
			]);

			await prepareTrimmedHistoryTurn();

			expect(mocks.runContextCompression).not.toHaveBeenCalled();
		});

		it("retries a failed automatic attempt once two more turns are compressible", async () => {
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
				...smallSource,
				sourceMessage(7, "user", "Fourth question."),
				sourceMessage(8, "assistant", "Fourth answer."),
				sourceMessage(9, "user", "Fifth question."),
				sourceMessage(10, "assistant", "Fifth answer."),
			]);
			mocks.listContextCompressionSnapshots.mockResolvedValueOnce([
				automaticAttempt("failed", 2),
			]);

			await prepareTrimmedHistoryTurn();

			expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
		});

		it("does not start a second automatic compression while one is running", async () => {
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			mocks.listContextCompressionSnapshots.mockResolvedValueOnce([
				automaticAttempt("running", 2),
			]);

			await prepareTrimmedHistoryTurn();

			expect(mocks.runContextCompression).not.toHaveBeenCalled();
		});

		it("ignores a running attempt abandoned long ago", async () => {
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			mocks.listContextCompressionSnapshots.mockResolvedValueOnce([
				automaticAttempt("running", 2, new Date(Date.now() - 60 * 60_000)),
			]);

			await prepareTrimmedHistoryTurn();

			expect(mocks.runContextCompression).toHaveBeenCalledTimes(1);
		});

		it("bounds the control calls by the turn's abort signal", async () => {
			const sender = vi.fn(
				async (_message: string, _modelId: string, _options: unknown) => ({
					text: "{}",
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce(
				smallSource,
			);
			const turn = new AbortController();
			const seenSignals: AbortSignal[] = [];
			mocks.runContextCompression.mockImplementationOnce(
				async (input: {
					controlMessageSender: (
						message: string,
						modelId: string,
						options: { systemPrompt: string; signal?: AbortSignal },
					) => Promise<unknown>;
				}) => {
					await input.controlMessageSender("first", "model1", {
						systemPrompt: "s",
					});
					turn.abort(new Error("user stopped the turn"));
					await expect(
						input.controlMessageSender("second", "model1", {
							systemPrompt: "s",
						}),
					).rejects.toThrow("user stopped the turn");
					return { id: "snapshot-failed", status: "failed" };
				},
			);
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nWhat next?", {
					historyWindow: { includedTurnCount: 2, omittedTurnCount: 1 },
				}),
			);

			await prepareOutboundChatContext({
				message: "What next?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: (async (
					message: string,
					modelId: string,
					options: { signal?: AbortSignal },
				) => {
					if (options.signal) seenSignals.push(options.signal);
					return sender(message, modelId, options);
				}) as never,
				signal: turn.signal,
				logLabel: "provider request",
			});

			// The first call carried a signal that the turn's stop aborted; the
			// second never reached the model.
			expect(sender).toHaveBeenCalledTimes(1);
			expect(seenSignals).toHaveLength(1);
			expect(seenSignals[0]?.aborted).toBe(true);
		});

		it("does not compress on stored reasoning and tool traces the model is never sent", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("## Current User Message\nThanks.", {
					historyMessages: historyTurn("short", 50),
					historyWindow: { includedTurnCount: 1, omittedTurnCount: 0 },
				}),
			);
			mocks.listContextCompressionSourceMessages.mockResolvedValue([
				smallSource[0],
				{
					...smallSource[1],
					thinking: "private reasoning ".repeat(40_000),
					toolCalls: JSON.stringify([
						{ type: "text", content: "more reasoning ".repeat(40_000) },
					]),
				},
			]);

			const prepared = await prepareOutboundChatContext({
				message: "Thanks.",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: limits,
				compressionControlMessageSender: vi.fn() as never,
				logLabel: "provider request",
			});

			expect(mocks.runContextCompression).not.toHaveBeenCalled();
			expect(mocks.buildConstructedContext).toHaveBeenCalledTimes(1);
			expect(prepared.historyMessages).toHaveLength(2);
		});
	});

	describe("the pictures of the current message", () => {
		const limits = {
			maxModelContext: 262_144,
			compactionUiThreshold: 209_715,
			targetConstructedContext: 157_286,
		};
		const turn = (
			overrides: Partial<Parameters<typeof prepareOutboundChatContext>[0]> = {},
		) => ({
			message: "What are these?",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model1" as const,
			contextLimits: limits,
			logLabel: "provider request",
			...overrides,
		});
		const withPictures = (turnImages: Partial<TurnImages>) =>
			createConstructedContextResult(
				"## Current User Message\nWhat are these?",
				{
					turnImages: derivedTurnImages(turnImages),
				},
			);

		it("hands the prepared pictures back as currentImages", async () => {
			const images = [pictureOf("a.jpg", 100), pictureOf("b.jpg", 100)];
			mocks.buildConstructedContext.mockResolvedValueOnce(
				withPictures({ images, hasImageAttachments: true }),
			);

			const prepared = await prepareOutboundChatContext(
				turn({ collectImages: true }),
			);

			expect(prepared.currentImages).toEqual(images);
		});

		it("has no pictures when there is no constructed context to take them from", async () => {
			const prepared = await prepareOutboundChatContext({
				message: "Hello",
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				collectImages: true,
				contextLimits: limits,
				logLabel: "provider request",
			});

			expect(prepared.currentImages).toEqual([]);
			expect(prepared.turnGuidance).not.toContain("attached");
		});

		it.each([
			["can see", true],
			["cannot see", false],
		])(
			"asks the context to prepare them only when the model %s",
			async (_label, canSee) => {
				mocks.buildConstructedContext.mockResolvedValueOnce(withPictures({}));

				await prepareOutboundChatContext(turn({ collectImages: canSee }));

				expect(mocks.buildConstructedContext).toHaveBeenCalledWith(
					expect.objectContaining({ collectImages: canSee }),
				);
			},
		);

		it("rebuilds a compressed context with the same picture setting", async () => {
			const reuseData = {
				relevantArtifacts: [],
				preparedContext: null,
				artifactSnippets: new Map(),
				turnImages: noTurnImages(),
			};
			mocks.buildConstructedContext
				.mockResolvedValueOnce(
					createConstructedContextResult(
						"## Current User Message\nSummarize this context.",
						{
							_reuseData: reuseData,
							historyWindow: { includedTurnCount: 4, omittedTurnCount: 6 },
						},
					),
				)
				.mockResolvedValueOnce(createConstructedContextResult("compressed"));
			mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
				{
					id: "m1",
					messageSequence: 1,
					role: "user",
					content: "Earlier conversation context. ".repeat(20_000),
					thinking: null,
					toolCalls: null,
				},
			]);

			const info = vi
				.spyOn(console, "info")
				.mockImplementation(() => undefined);

			try {
				await prepareOutboundChatContext(
					turn({
						collectImages: true,
						contextLimits: {
							maxModelContext: 50_000,
							compactionUiThreshold: 40_000,
							targetConstructedContext: 20_000,
						},
						compressionControlMessageSender: vi.fn() as never,
					}),
				);
			} finally {
				info.mockRestore();
			}

			expect(mocks.buildConstructedContext).toHaveBeenCalledTimes(2);
			const [[first], [rebuild]] = mocks.buildConstructedContext.mock.calls;
			expect(first).toMatchObject({ collectImages: true });
			expect(rebuild).toEqual({ ...first, reuseFrom: reuseData });
		});

		describe("tell the model, in the turn guidance after the message", () => {
			it("that it cannot see, when an image is attached and it cannot", async () => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					withPictures({ hasImageAttachments: true }),
				);

				const prepared = await prepareOutboundChatContext(turn());

				expect(prepared.turnGuidance).toContain(CANNOT_SEE_IMAGES_GUIDANCE);
				expect(prepared.currentImages).toEqual([]);
				// Not in the system prompt: it is a fact about this message.
				expect(prepared.systemPrompt).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
				expect(
					appendTurnGuidance(prepared.inputValue, prepared.turnGuidance),
				).toContain(CANNOT_SEE_IMAGES_GUIDANCE);
			});

			it("which pictures the limit left out, when it can see", async () => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					withPictures({
						images: [pictureOf("a.jpg", 100)],
						heldBack: [
							{ number: 2, name: "b.jpg" },
							{ number: 3, name: "c.jpg" },
						],
						hasImageAttachments: true,
					}),
				);

				const prepared = await prepareOutboundChatContext(
					turn({ collectImages: true }),
				);

				expect(prepared.turnGuidance).toContain(
					"Not sent as pictures because of the limit: Picture 2: b.jpg; Picture 3: c.jpg.",
				);
				expect(prepared.turnGuidance).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
			});

			it("which pictures it could not be shown, one line each, when it can see", async () => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					withPictures({
						images: [pictureOf("a.jpg", 100)],
						notShown: [
							{ number: 1, name: "scan.bmp" },
							{ number: 2, name: "broken.png" },
						],
						hasImageAttachments: true,
					}),
				);

				const prepared = await prepareOutboundChatContext(
					turn({ collectImages: true }),
				);

				expect(prepared.turnGuidance).toContain(
					"Picture 1: scan.bmp was attached, but it could not be shown to you.",
				);
				expect(prepared.turnGuidance).toContain(
					"Picture 2: broken.png was attached, but it could not be shown to you.",
				);
				expect(prepared.turnGuidance).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
				expect(prepared.systemPrompt).not.toContain(
					"could not be shown to you",
				);
			});

			it("only the cannot-see line, when it cannot see", async () => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					withPictures({
						notShown: [{ number: 1, name: "scan.bmp" }],
						hasImageAttachments: true,
					}),
				);

				const prepared = await prepareOutboundChatContext(turn());

				expect(prepared.turnGuidance).toContain(CANNOT_SEE_IMAGES_GUIDANCE);
				expect(prepared.turnGuidance).not.toContain(
					"could not be shown to you",
				);
			});

			it("nothing about pictures when none is attached", async () => {
				for (const collectImages of [true, false]) {
					mocks.buildConstructedContext.mockResolvedValueOnce(withPictures({}));
					const prepared = await prepareOutboundChatContext(
						turn({ collectImages }),
					);
					expect(prepared.turnGuidance).not.toContain(
						CANNOT_SEE_IMAGES_GUIDANCE,
					);
					expect(prepared.turnGuidance).not.toContain("not sent as pictures");
				}
			});

			it("nothing about pictures when every one was sent", async () => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					withPictures({
						images: [pictureOf("a.jpg", 100)],
						hasImageAttachments: true,
					}),
				);

				const prepared = await prepareOutboundChatContext(
					turn({ collectImages: true }),
				);

				expect(prepared.turnGuidance).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
				expect(prepared.turnGuidance).not.toContain("not sent as pictures");
			});

			it("nothing at all for a call that skips the default runtime guidance", async () => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					withPictures({ hasImageAttachments: true }),
				);

				const prepared = await prepareOutboundChatContext(
					turn({ skipDefaultRuntimeGuidance: true }),
				);

				expect(prepared.turnGuidance).toBe("");
			});

			// The person switched "Pictures and videos" off: no make_image is offered,
			// so nothing about how many pictures it takes, and the line that says why.
			it("that pictures and videos are switched off, and nothing about make_image, when the person switched them off", async () => {
				mocks.getConfig.mockReturnValue({
					contextDiagnosticsDebug: false,
					parallelApiKey: "parallel-key",
					comfyuiUrl: "http://comfy.example",
				});
				const five = [1, 2, 3, 4, 5].map((n) => pictureOf(`p${n}.jpg`, 100, n));
				for (const off of [false, true]) {
					mocks.buildConstructedContext.mockResolvedValueOnce(
						withPictures({ images: five, hasImageAttachments: true }),
					);

					const prepared = await prepareOutboundChatContext(
						turn({
							collectImages: true,
							pictureMaking: off ? "switched_off" : "offered",
						}),
					);

					if (off) {
						expect(prepared.turnGuidance).toContain(
							PICTURES_AND_VIDEOS_OFF_GUIDANCE,
						);
						expect(prepared.turnGuidance).not.toContain(
							"make_image takes at most",
						);
						expect(prepared.systemPrompt).not.toContain(
							PICTURES_AND_VIDEOS_OFF_GUIDANCE,
						);
					} else {
						expect(prepared.turnGuidance).not.toContain(
							PICTURES_AND_VIDEOS_OFF_GUIDANCE,
						);
						expect(prepared.turnGuidance).toContain(
							"make_image takes at most 4 pictures per call",
						);
					}
				}
			});
		});

		describe("share the prompt budget with the text", () => {
			const small = {
				maxModelContext: 10_000,
				compactionUiThreshold: 8_000,
				targetConstructedContext: 8_000,
			};
			// About 5,000 estimated tokens of text: it fits this budget alone.
			const packet = `## Current User Message\n${"word ".repeat(5_000)}`;
			const squeeze = (turnImages: Partial<TurnImages>) => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					createConstructedContextResult(packet, {
						turnImages: derivedTurnImages(turnImages),
					}),
				);
				return prepareOutboundChatContext(
					turn({
						message: "word ".repeat(5_000),
						modelConfig: { ...modelConfig, maxTokens: 1_000 },
						contextLimits: small,
						collectImages: true,
					}),
				);
			};

			const outputBudgetOf = (
				prepared: Awaited<ReturnType<typeof prepareOutboundChatContext>>,
			) => {
				if (!prepared.outputTokenBudget) throw new Error("no output budget");
				return prepared.outputTokenBudget;
			};

			it("keeps the whole text when there are no pictures", async () => {
				const prepared = await squeeze({});

				expect(prepared.inputValue).toBe(packet);
				expect(outputBudgetOf(prepared).effectiveMaxTokens).toBe(1_000);
			});

			it("cuts the text to leave room for the pictures, each by its own size", async () => {
				const prepared = await squeeze({
					images: [pictureOf("a.jpg", 1_900), pictureOf("b.jpg", 1_100)],
					hasImageAttachments: true,
				});

				expect(prepared.inputValue.length).toBeLessThan(packet.length);
				expect(estimateTokenCount(prepared.inputValue)).toBeLessThan(
					estimateTokenCount(packet),
				);
			});

			it("counts them in what the message costs when it sizes the answer", async () => {
				const prepared = await squeeze({
					images: [pictureOf("a.jpg", 12_000)],
					hasImageAttachments: true,
				});

				const budget = outputBudgetOf(prepared);
				expect(budget.effectiveMaxTokens).toBeLessThan(1_000);
				expect(budget.outputReserveClamped).toBe(true);
			});
		});
	});

	it("no longer exposes a guidance-pack plan on the prepared context (G1 removes pack selection)", async () => {
		const prepared = await prepareOutboundChatContext({
			message: "Ping!",
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		expect(prepared).not.toHaveProperty("promptPackPlan");
	});

	it("forced search does not prefetch — forceWebSearch reaches the system prompt without a server-side research_web call", async () => {
		const prepared = await prepareOutboundChatContext({
			message: "What changed today?",
			sessionId: "conv-1",
			modelConfig,
			forceWebSearch: true,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		// forceWebSearch no longer triggers a server-side prefetch — it is a
		// turn-guidance line (see FORCED_WEB_SEARCH_GUIDANCE) asking the model
		// to call research_web itself, so the model always runs its own query
		// instead of the raw user message.
		expect(mocks.researchWebViaParallel).not.toHaveBeenCalled();
		expect(prepared.inputValue).not.toContain("## Current Web Research");
		expect(prepared.inputValue).toBe("What changed today?");
		expect(prepared.systemPrompt).toContain("Base system prompt");
		expect(prepared.systemPrompt).not.toContain("Web research workflow:");
		expect(prepared.prefetchedToolCalls).toEqual([]);
		expect(prepared.prefetchedToolMessages ?? []).toEqual([]);
		// The forced search itself travels as turn guidance.
		expect(prepared.turnGuidance).toContain("call research_web first");
	});

	for (const streaming of [true, false]) {
		it(`sends fresh DeepSeek URL prefetch as evidence without inventing assistant reasoning (${streaming ? "streaming" : "plain"})`, async () => {
			const provider = {
				id: "deepseek-prefetch",
				name: "gateway",
				displayName: "Gateway",
				baseUrl: "https://gateway.example/v1",
				modelName: "deepseek-v4-pro",
				apiKey: "synthetic",
			};
			const profile = resolveOpenAICompatibleProviderAdapterProfile(provider);
			const message = "Summarize https://example.com/source";
			const prepared = await prepareOutboundChatContext({
				message,
				sessionId: "fresh-prefetch",
				modelConfig: { ...modelConfig, modelName: provider.modelName },
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				historyToolMessages: profile.historyToolMessages,
				prefetchToolMessages: profile.prefetchToolMessages,
				logLabel: "prefetch request test",
			});
			const requests: Array<{
				messages: Array<{
					role: string;
					content?: unknown;
					reasoning_content?: string;
					tool_calls?: unknown[];
				}>;
				tools?: unknown[];
			}> = [];
			const capturedReasoning = " \nSynthetic tool decision.\t\n";
			const fakeFetch: typeof fetch = async (_input, init) => {
				const body = JSON.parse(String(init?.body));
				requests.push(body);
				if (
					body.messages.some(
						(item: { role: string; reasoning_content?: string }) =>
							item.role === "assistant" &&
							item.reasoning_content !== capturedReasoning,
					)
				) {
					return Response.json(
						{
							error: {
								message: "missing historical reasoning_content",
								type: "invalid_request_error",
							},
						},
						{ status: 400 },
					);
				}
				const first = requests.length === 1;
				const responseMessage = first
					? {
							content: null,
							reasoning_content: capturedReasoning,
							tool_calls: [
								{
									id: "model-fetch",
									type: "function",
									function: {
										name: "fetch_url",
										arguments: '{"url":"https://example.com/next"}',
									},
								},
							],
						}
					: { content: "Finished." };
				const frame = {
					id: "prefetch-completion",
					object: "chat.completion",
					created: 1,
					model: provider.modelName,
					choices: [
						{
							index: 0,
							message: { role: "assistant", ...responseMessage },
							finish_reason: first ? "tool_calls" : "stop",
						},
					],
					usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
				};
				if (!body.stream) return Response.json(frame);
				const delta = first
					? {
							...responseMessage,
							tool_calls: responseMessage.tool_calls?.map((call, index) => ({
								...call,
								index,
							})),
						}
					: responseMessage;
				return new Response(
					`data: ${JSON.stringify({ ...frame, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ ...frame, choices: [{ index: 0, delta: {}, finish_reason: first ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`,
					{ headers: { "content-type": "text/event-stream" } },
				);
			};
			const params = {
				provider,
				fetch: fakeFetch,
				maxRetries: 0,
				messages: [
					{ role: "user" as const, content: prepared.inputValue },
					...(prepared.prefetchedToolMessages ?? []),
				],
				tools: {
					fetch_url: tool({
						inputSchema: z.object({ url: z.string() }),
						execute: async () => ({ text: "Next page." }),
					}),
				},
			};
			if (streaming) {
				const events = [];
				for await (const event of runStreamingNormalChatModelRun(params))
					events.push(event);
				expect(events).toContainEqual({
					type: "text_delta",
					text: "Finished.",
				});
				expect(events.some((event) => event.type === "error")).toBe(false);
			} else {
				expect((await runPlainNormalChatModelRun(params)).text).toBe(
					"Finished.",
				);
			}
			expect(requests).toHaveLength(2);
			expect(requests[0].messages.map((item) => item.role)).toEqual(["user"]);
			expect(requests[0].messages[0].content).toContain(
				"Research brief for: What changed today?\n\nSources:\n[S1] Official source - https://example.com/source",
			);
			expect(JSON.stringify(requests[0].messages)).toContain(
				"https://example.com/source",
			);
			expect(requests[0].tools).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						function: expect.objectContaining({ name: "fetch_url" }),
					}),
				]),
			);
			expect(requests[1].messages).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						role: "assistant",
						reasoning_content: capturedReasoning,
						tool_calls: expect.arrayContaining([
							expect.objectContaining({ id: "model-fetch" }),
						]),
					}),
				]),
			);
			expect(prepared.prefetchedToolMessages).toEqual([]);
			expect(prepared.prefetchedToolCalls).toEqual([
				expect.objectContaining({
					name: "fetch_url",
					metadata: expect.objectContaining({
						serverPrefetched: true,
						evidenceReady: true,
					}),
					candidates: expect.arrayContaining([
						expect.objectContaining({ url: "https://example.com/source" }),
					]),
				}),
			]);
			expect(mocks.fetchUrlViaParallel).toHaveBeenCalledTimes(1);
		});
	}

	it("logs a failed web prefetch and a skipped connector without the error's text", async () => {
		mocks.buildConstructedContext.mockResolvedValueOnce(
			createConstructedContextResult("What does this page say?"),
		);
		mocks.fetchUrlViaParallel.mockRejectedValueOnce(
			new Error(`socket hang up at ${MARKED_TEXT}`),
		);
		mocks.buildProactiveConnectorContext.mockRejectedValueOnce(
			new Error(MARKED_TEXT),
		);
		const log = captureServerLog();
		try {
			await prepareOutboundChatContext({
				message: "What does this page say? https://example.com/source",
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				user: { id: "user-1" },
				activeConnectionCapabilities: new Set(["calendar"]),
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			});
			expect(log.text()).toContain("Web prefetch failed");
			expect(log.text()).toContain("cause: 'network'");
			expect(log.text()).toContain("Proactive connector context skipped");
			expect(log.text()).not.toContain(MARKED_TEXT);
		} finally {
			log.restore();
		}
	});

	it("names, on the prefetched fetch_url call, why a pasted page could not be read", async () => {
		const url = "https://example.com/source";
		const page = (await mocks.fetchUrlViaParallel({})) as Record<
			string,
			unknown
		>;
		const prepare = () =>
			prepareOutboundChatContext({
				message: `What does this page say? ${url}`,
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			});

		const read = await prepare();
		expect(read.prefetchedToolCalls?.[0]?.metadata).not.toHaveProperty(
			"reasonCode",
		);

		mocks.fetchUrlViaParallel.mockResolvedValueOnce({
			...page,
			sources: [],
			evidence: [],
			readFailure: "site_refused",
		});
		const refused = await prepare();
		expect(refused.prefetchedToolCalls).toEqual([
			expect.objectContaining({
				name: "fetch_url",
				metadata: expect.objectContaining({
					serverPrefetched: true,
					reasonCode: "site_refused",
				}),
			}),
		]);
	});

	it("prefetches pasted URLs before the model run as a native fetch_url tool-call/result exchange", async () => {
		const url = "https://example.com/source";

		const prepared = await prepareOutboundChatContext({
			message: `What does this page say? ${url}`,
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		expect(mocks.fetchUrlViaParallel).toHaveBeenCalledWith(
			expect.objectContaining({ urls: [url] }),
			expect.objectContaining({
				config: { parallelApiKey: "parallel-key" },
			}),
			expect.objectContaining({ maxCharsTotal: expect.any(Number) }),
		);
		expect(mocks.researchWebViaParallel).not.toHaveBeenCalled();
		// Native mode (the default, i.e. historyToolMessages left undefined):
		// no text is spliced into the packet any more — the model instead sees
		// a completed fetch_url tool-call/tool-result exchange below.
		expect(prepared.inputValue).not.toContain("## Current Web Research");
		expect(prepared.inputValue).toBe(`What does this page say? ${url}`);
		expect(prepared.prefetchedToolCalls).toEqual([
			expect.objectContaining({
				name: "fetch_url",
				input: { urls: [url] },
				status: "done",
				sourceType: "web",
				metadata: expect.objectContaining({
					serverPrefetched: true,
					prefetchReason: "pasted_url",
					evidenceReady: true,
				}),
			}),
		]);

		const toolCallId = prepared.prefetchedToolCalls?.[0]?.callId;
		expect(toolCallId).toMatch(/^server-prefetch:fetch_url:/);
		expect(prepared.prefetchedToolMessages).toEqual([
			{
				role: "assistant",
				content: [
					{
						type: "tool-call",
						toolCallId,
						toolName: "fetch_url",
						input: { urls: [url] },
					},
				],
			},
			{
				role: "tool",
				content: [
					{
						type: "tool-result",
						toolCallId,
						toolName: "fetch_url",
						output: {
							type: "json",
							value: expect.objectContaining({
								success: true,
								name: "fetch_url",
								sourceType: "web",
							}),
						},
					},
				],
			},
		]);
	});

	// The page read for a link in the message reaches the model as a finished
	// fetch_url exchange, which never passes through the tool set the turn builds
	// afterwards: so the context step notes it for the user (docs/plans/exfil-channels).
	// Its sources go to the source ledger, since the tool row shows them, and the
	// addresses on the page are what the turn's fetch_url may follow, exactly as
	// for a page the model fetched itself.
	describe("the prefetched page and the provenance rule", () => {
		const url = "https://example.com/source";
		const linkOnPage = "https://sec.example/filing?id=3";
		const params = (extra: Record<string, unknown> = {}) => ({
			message: `What does this page say? ${url}`,
			sessionId: "conv-prefetch",
			user: { id: "user-1" },
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
			...extra,
		});

		beforeEach(async () => {
			resetUrlProvenanceForTests();
			// A signed-in user is what makes the constructed context the real packet.
			mocks.buildConstructedContext.mockResolvedValue(
				createConstructedContextResult(`What does this page say? ${url}`),
			);
			const page = (await mocks.fetchUrlViaParallel({})) as {
				answerBrief: { markdown: string };
			};
			mocks.fetchUrlViaParallel.mockResolvedValue({
				...page,
				answerBrief: {
					...page.answerBrief,
					markdown: `The page cites [the filing](${linkOnPage}).`,
				},
			});
		});

		it("notes the page's sources for the user and lets the turn follow a link on it", async () => {
			await prepareOutboundChatContext(params());

			expect(hasSourceHost("user-1", "example.com")).toBe(true);
			const turn = createTurnUrlProvenance({
				userId: "user-1",
				conversationId: "conv-prefetch",
			});
			const verdict = await turn.partition([
				linkOnPage,
				"https://sec.example/filing?id=4",
			]);
			expect(verdict.allowed).toEqual([linkOnPage]);
			expect(verdict.refusedCount).toBe(1);
		});

		it("keeps fetched-page links eligible for authenticated DeepSeek without trusting model context", async () => {
			const madeUp = "https://model-invented.example/private";
			mocks.buildConstructedContext.mockResolvedValue(
				createConstructedContextResult(
					`Earlier assistant suggested ${madeUp}.\n\n## Current User Message\nWhat does this page say? ${url}`,
				),
			);
			const profile = resolveOpenAICompatibleProviderAdapterProfile({
				name: "gateway",
				displayName: "Gateway",
				baseUrl: "https://gateway.example/v1",
				modelName: "deepseek-v4-pro",
			});
			const prepared = await prepareOutboundChatContext(
				params({
					historyToolMessages: profile.historyToolMessages,
					prefetchToolMessages: profile.prefetchToolMessages,
				}),
			);
			expect(prepared.prefetchedToolMessages).toEqual([]);
			expect(prepared.inputValue).toContain(linkOnPage);
			expect(prepared.inputValue).toContain(madeUp);
			const turn = createTurnUrlProvenance({
				userId: "user-1",
				conversationId: "conv-prefetch",
			});
			expect(
				await turn.partition([
					linkOnPage,
					"https://sec.example/filing?id=4",
					madeUp,
				]),
			).toEqual({ allowed: [linkOnPage], refusedCount: 2 });
			const otherUser = createTurnUrlProvenance({
				userId: "user-2",
				conversationId: "conv-prefetch",
			});
			const otherConversation = createTurnUrlProvenance({
				userId: "user-1",
				conversationId: "another-conversation",
			});
			expect((await otherUser.partition([linkOnPage])).allowed).toEqual([]);
			expect((await otherConversation.partition([linkOnPage])).allowed).toEqual(
				[],
			);
		});

		it("still notes the page's sources when the page was spliced in as text", async () => {
			await prepareOutboundChatContext(
				params({ historyToolMessages: "flatten" }),
			);

			expect(hasSourceHost("user-1", "example.com")).toBe(true);
		});

		it("notes nothing for another user or another conversation, or when there is no user", async () => {
			await prepareOutboundChatContext(params({ user: undefined }));
			expect(hasSourceHost("user-1", "example.com")).toBe(false);

			await prepareOutboundChatContext(params());
			expect(hasSourceHost("user-2", "example.com")).toBe(false);
			const other = createTurnUrlProvenance({
				userId: "user-1",
				conversationId: "another-conversation",
			});
			expect((await other.partition([linkOnPage])).allowed).toEqual([]);
		});

		it("notes nothing when the page could not be read", async () => {
			mocks.fetchUrlViaParallel.mockRejectedValueOnce(new Error("unreachable"));
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

			await prepareOutboundChatContext(params());

			expect(hasSourceHost("user-1", "example.com")).toBe(false);
			warn.mockRestore();
		});
	});

	it("falls back to the text splice for a pasted-URL prefetch when historyToolMessages is 'flatten'", async () => {
		const url = "https://example.com/source";

		const prepared = await prepareOutboundChatContext({
			message: `What does this page say? ${url}`,
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			historyToolMessages: "flatten",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		expect(prepared.inputValue).toContain("## Current Web Research");
		expect(prepared.inputValue).toContain(
			"Server-prefetched page content for the pasted URL",
		);
		expect(prepared.inputValue).toContain(url);
		expect(prepared.prefetchedToolMessages ?? []).toEqual([]);
		expect(prepared.prefetchedToolCalls).toEqual([
			expect.objectContaining({
				name: "fetch_url",
				input: { urls: [url] },
				status: "done",
				sourceType: "web",
				metadata: expect.objectContaining({
					serverPrefetched: true,
					prefetchReason: "pasted_url",
					evidenceReady: true,
				}),
			}),
		]);
	});

	// A reply that stopped to ask goes on in a new turn (docs/plans/ask-me-first):
	// the page for a pasted address was read when the reply began and the
	// continuation carries it, so this turn reads nothing again.
	describe("a turn that skips the web prefetch", () => {
		const url = "https://example.com/source";
		const params = (extra: Record<string, unknown> = {}) => ({
			message: `What does this page say? ${url}`,
			sessionId: "conv-skip",
			user: { id: "user-1" },
			modelConfig,
			modelId: "model1",
			skipWebPrefetch: true,
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
			...extra,
		});

		beforeEach(() => {
			resetUrlProvenanceForTests();
			mocks.buildConstructedContext.mockResolvedValue(
				createConstructedContextResult(`What does this page say? ${url}`),
			);
		});

		it("reads no page for a pasted address when the turn skips the web prefetch", async () => {
			const prepared = await prepareOutboundChatContext(params());

			expect(mocks.fetchUrlViaParallel).not.toHaveBeenCalled();
			expect(prepared.inputValue).toBe(`What does this page say? ${url}`);
			expect(prepared.prefetchedToolCalls).toEqual([]);
			expect(prepared.prefetchedToolMessages ?? []).toEqual([]);
		});

		it("notes nothing for the user: no page was read, so there is no source to note", async () => {
			await prepareOutboundChatContext(params());

			expect(hasSourceHost("user-1", "example.com")).toBe(false);
		});

		it("splices nothing into the message for a provider that takes no tool messages either", async () => {
			const prepared = await prepareOutboundChatContext(
				params({ historyToolMessages: "flatten" }),
			);

			expect(mocks.fetchUrlViaParallel).not.toHaveBeenCalled();
			expect(prepared.inputValue).not.toContain("## Current Web Research");
			expect(prepared.prefetchedToolCalls).toEqual([]);
		});

		it("still reads the page when the turn does not skip", async () => {
			await prepareOutboundChatContext(params({ skipWebPrefetch: false }));

			expect(mocks.fetchUrlViaParallel).toHaveBeenCalledTimes(1);
		});
	});

	// The history of a resume ends before the person's message (Plan's call 20). It
	// is a turn input like any other, so the context built again after automatic
	// compression must end at the same message.
	it("hands the history cut to the constructed context, and to the rebuild after compression", async () => {
		const reuseData = {
			relevantArtifacts: [],
			preparedContext: null,
			artifactSnippets: new Map(),
		};
		mocks.buildConstructedContext
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Current User Message\nSummarize this context.",
					{
						_reuseData: reuseData,
						historyWindow: { includedTurnCount: 4, omittedTurnCount: 6 },
					},
				),
			)
			.mockResolvedValueOnce(
				createConstructedContextResult(
					"## Context Compression Snapshot\nCompressed.\n\n## Current User Message\nSummarize this context.",
				),
			);
		mocks.listContextCompressionSourceMessages.mockResolvedValueOnce([
			{
				id: "m1",
				messageSequence: 1,
				role: "user",
				content: "Earlier conversation context. ".repeat(20_000),
				thinking: null,
				toolCalls: null,
			},
		]);

		await prepareOutboundChatContext({
			message: "Summarize this context.",
			sessionId: "conv-1",
			modelConfig,
			user: { id: "user-1" },
			modelId: "model2",
			historyBeforeMessageId: "message-asked",
			contextLimits: {
				maxModelContext: 50_000,
				compactionUiThreshold: 40_000,
				targetConstructedContext: 20_000,
			},
			compressionControlMessageSender: vi.fn() as never,
			logLabel: "provider request",
		});

		expect(mocks.buildConstructedContext).toHaveBeenCalledTimes(2);
		const [[firstArgs], [rebuildArgs]] =
			mocks.buildConstructedContext.mock.calls;
		expect(firstArgs).toMatchObject({
			historyBeforeMessageId: "message-asked",
		});
		expect(rebuildArgs).toMatchObject({
			historyBeforeMessageId: "message-asked",
		});
	});

	it("sizes the pasted-URL prefetch brief to the selected model (model-aware maxCharsTotal)", async () => {
		const url = "https://example.com/source";
		// model1 and model2 advertise different context windows; the prefetch's
		// maxCharsTotal must track the selected model rather than a flat default.
		mocks.getConfig.mockReturnValue({
			contextDiagnosticsDebug: false,
			parallelApiKey: "parallel-key",
			model1MaxModelContext: 262_144,
			model2MaxModelContext: 40_000,
		});

		await prepareOutboundChatContext({
			message: `Summarize ${url}`,
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		expect(mocks.fetchUrlViaParallel).toHaveBeenCalledWith(
			expect.objectContaining({ urls: [url] }),
			expect.anything(),
			expect.objectContaining({ maxCharsTotal: expect.any(Number) }),
		);
		const model1Opts = mocks.fetchUrlViaParallel.mock.calls.at(-1)?.[2];

		mocks.fetchUrlViaParallel.mockClear();

		await prepareOutboundChatContext({
			message: `Summarize ${url}`,
			sessionId: "conv-1",
			modelConfig,
			modelId: "model2",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});
		const model2Opts = mocks.fetchUrlViaParallel.mock.calls.at(-1)?.[2];

		expect(typeof model1Opts?.maxCharsTotal).toBe("number");
		expect(typeof model2Opts?.maxCharsTotal).toBe("number");
		// Both selected models are large, so both land on the fetch cap's
		// ceiling; the model-aware formula itself is pinned in fetch-url.test.ts.
		for (const cap of [model1Opts?.maxCharsTotal, model2Opts?.maxCharsTotal]) {
			expect(cap as number).toBeGreaterThanOrEqual(20_000);
			expect(cap as number).toBeLessThanOrEqual(48_000);
		}
	});

	it("threads an abort signal into the pasted-URL Parallel prefetch call so it can be cancelled", async () => {
		const url = "https://example.com/source";

		await prepareOutboundChatContext({
			message: `Summarize ${url}`,
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});
		expect(mocks.fetchUrlViaParallel).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ signal: expect.any(AbortSignal) }),
			expect.anything(),
		);

		// forceWebSearch no longer prefetches, so it must never reach
		// researchWebViaParallel from context preparation at all.
		await prepareOutboundChatContext({
			message: "What changed today?",
			sessionId: "conv-1",
			modelConfig,
			forceWebSearch: true,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});
		expect(mocks.researchWebViaParallel).not.toHaveBeenCalled();
	});

	it("warns and continues with the original input when the pasted-URL prefetch fails", async () => {
		const url = "https://example.com/source";
		mocks.fetchUrlViaParallel.mockRejectedValueOnce(
			new Error("extract backend down"),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			const prepared = await prepareOutboundChatContext({
				message: `Summarize ${url}`,
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			});

			expect(prepared.inputValue).toBe(`Summarize ${url}`);
			expect(prepared.prefetchedToolCalls).toEqual([]);
			expect(warn).toHaveBeenCalledWith(
				"[NORMAL_CHAT_CONTEXT] Web prefetch failed",
				expect.objectContaining({
					sessionId: "conv-1",
					modelId: "model1",
					prefetchReason: "pasted_url",
					error: { name: "Error", cause: "unknown", at: expect.any(Array) },
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("forced search never touches the (possibly broken) research_web prefetch path, so nothing warns", async () => {
		mocks.researchWebViaParallel.mockRejectedValueOnce(
			new Error("search backend down"),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			const prepared = await prepareOutboundChatContext({
				message: "What changed today?",
				sessionId: "conv-1",
				modelConfig,
				forceWebSearch: true,
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			});

			expect(prepared.inputValue).toBe("What changed today?");
			expect(prepared.prefetchedToolCalls).toEqual([]);
			expect(mocks.researchWebViaParallel).not.toHaveBeenCalled();
			expect(warn).not.toHaveBeenCalledWith(
				"[NORMAL_CHAT_CONTEXT] Web prefetch failed",
				expect.anything(),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("aborts the pasted-URL prefetch when it exceeds the timeout and degrades gracefully", async () => {
		const url = "https://example.com/source";
		let capturedSignal: AbortSignal | undefined;
		// Faithfully simulate the real client: a fetch that only settles when its
		// abort signal fires (rejecting, as an aborted fetch does).
		mocks.fetchUrlViaParallel.mockImplementationOnce(
			(_req: unknown, deps: { signal?: AbortSignal }) => {
				capturedSignal = deps.signal;
				return new Promise((_resolve, reject) => {
					deps.signal?.addEventListener("abort", () => {
						reject(new Error("The operation was aborted"));
					});
				});
			},
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		vi.useFakeTimers();

		try {
			const pending = prepareOutboundChatContext({
				message: `Summarize ${url}`,
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				contextLimits: {
					maxModelContext: 262_144,
					compactionUiThreshold: 209_715,
					targetConstructedContext: 157_286,
				},
				logLabel: "provider request",
			});

			// Let the prefetch issue its call and start awaiting, then fire the
			// PREFETCH_TIMEOUT_MS (12s) timer.
			await vi.advanceTimersByTimeAsync(12_000);
			const prepared = await pending;

			// (a) the timeout truly aborted the underlying request...
			expect(capturedSignal?.aborted).toBe(true);
			// ...and (b) the turn degraded gracefully to the original input.
			expect(prepared.inputValue).toBe(`Summarize ${url}`);
			expect(prepared.prefetchedToolCalls).toEqual([]);
			expect(warn).toHaveBeenCalledWith(
				"[NORMAL_CHAT_CONTEXT] Web prefetch failed",
				expect.objectContaining({
					sessionId: "conv-1",
					prefetchReason: "pasted_url",
				}),
			);
		} finally {
			vi.useRealTimers();
			warn.mockRestore();
		}
	});

	it("skips the prefetch entirely when Parallel is not configured", async () => {
		mocks.getConfig.mockReturnValue({
			contextDiagnosticsDebug: false,
			parallelApiKey: "  ",
		});
		const url = "https://example.com/source";

		const prepared = await prepareOutboundChatContext({
			message: `Summarize ${url}`,
			sessionId: "conv-1",
			modelConfig,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		expect(mocks.fetchUrlViaParallel).not.toHaveBeenCalled();
		expect(mocks.researchWebViaParallel).not.toHaveBeenCalled();
		expect(prepared.inputValue).toBe(`Summarize ${url}`);
		expect(prepared.prefetchedToolCalls).toEqual([]);
	});

	it("does not need to rebuild the system prompt after forced prefetch injects web context (G1)", async () => {
		// Before G1, a forced prefetch that spliced "## Current Web Research"
		// into `inputValue` had to rebuild `systemPrompt` because pack
		// selection read `inputValue`. Guidance no longer depends on
		// `inputValue` at all, so the prompt built before vs after the
		// prefetch stage must be identical — proving the rebuild is now
		// unnecessary rather than merely re-asserting removed guard text.
		const withoutPrefetch = buildOutboundSystemPrompt({
			basePrompt: "Base system prompt",
			inputValue: "What changed today?",
			modelDisplayName: modelConfig.displayName,
			modelName: modelConfig.modelName,
			forceWebSearch: true,
		});

		const prepared = await prepareOutboundChatContext({
			message: "What changed today?",
			sessionId: "conv-1",
			modelConfig,
			forceWebSearch: true,
			modelId: "model1",
			contextLimits: {
				maxModelContext: 262_144,
				compactionUiThreshold: 209_715,
				targetConstructedContext: 157_286,
			},
			logLabel: "provider request",
		});

		expect(prepared.systemPrompt).toBe(withoutPrefetch);
	});

	it("applies prompt budgeting after a flatten-mode pasted-URL prefetch and keeps output token budget fields", async () => {
		// parallelApiKey must be present for the prefetch to proceed past the
		// Parallel-configured pre-gate (see maybePrefetchWebSearch). Flatten
		// mode is used here because it's the only mode that still splices text
		// into inputValue (native mode hands the model a tool-call/result pair
		// instead, so it wouldn't push this tiny budget over the edge).
		const url = "https://example.com/source";
		mocks.getConfig.mockReturnValue({
			contextDiagnosticsDebug: true,
			parallelApiKey: "parallel-key",
		});
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			const prepared = await prepareOutboundChatContext({
				message: `Summarize ${url}`,
				sessionId: "conv-1",
				modelConfig: budgetConstrainedModelConfig,
				historyToolMessages: "flatten",
				modelId: "model1",
				// Tighter than compactContextLimits: the per-turn guidance (date,
				// language, depth contract) no longer sits in the system prompt,
				// so the shared limit no longer overflows here.
				contextLimits: {
					maxModelContext: 600,
					compactionUiThreshold: 480,
					targetConstructedContext: 540,
				},
				logLabel: "provider request",
			});

			const budgetDiagnostic = findBudgetDiagnosticPayload(warn);
			expect(budgetDiagnostic).toEqual(
				expect.objectContaining({
					sessionId: "conv-1",
					automaticCompressionOutcome: "not_possible",
					automaticCompressionAttempted: false,
					automaticCompressionReason: "missing_user",
				}),
			);
			expect(budgetDiagnostic?.beforeInputTokens).toBeGreaterThan(
				budgetDiagnostic?.afterInputTokens as number,
			);
			// R1 defect 5 restored the generic tool-call JSON-formatting guidance
			// G1 had dropped entirely (a handful of always-on lines, not the
			// ~747-line guidance-pack machinery G1 correctly deleted), nudging
			// the system prompt back up against this deliberately tiny fixed
			// budget — the prefetched "## Current Web Research" section is
			// evicted again rather than fitting. The load-bearing assertions for
			// THIS test are the budgeting/diagnostic fields above and below, not
			// which exact section survives truncation.
			expect(prepared.inputValue).not.toContain("## Current Web Research");
			expect(prepared.inputValue).toContain(
				`## Current User Message\nSummarize ${url}`,
			);
			expect(prepared.prefetchedToolCalls).toHaveLength(1);
			expect(prepared.prefetchedToolMessages ?? []).toEqual([]);
			expect(prepared.outputTokenBudget).toEqual(
				expect.objectContaining({
					configuredMaxTokens: 64,
					effectiveMaxTokens: expect.any(Number),
					outputReserve: expect.any(Number),
					outputReserveClamped: expect.any(Boolean),
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	describe("proactive_connector_context stage (Issue 8.1)", () => {
		const stageContextLimits = {
			maxModelContext: 262_144,
			compactionUiThreshold: 209_715,
			targetConstructedContext: 157_286,
		};

		it("injects the block returned by buildProactiveConnectorContext before the current user message", async () => {
			mocks.buildProactiveConnectorContext.mockResolvedValue({
				block:
					"## Your calendar & mail (live)\n\nCalendar (next 48h):\n- 2026-07-09 15:00–15:30 — Team sync",
			});
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Do I have any meetings today?"),
			);

			const prepared = await prepareOutboundChatContext({
				message: "Do I have any meetings today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(["calendar"]),
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			expect(mocks.buildProactiveConnectorContext).toHaveBeenCalledWith(
				expect.objectContaining({
					userId: "user-1",
					conversationId: "conv-1",
					modelId: "model1",
					message: "Do I have any meetings today?",
					activeCapabilities: new Set(["calendar"]),
				}),
			);
			expect(
				prepared.inputValue.indexOf("## Your calendar & mail (live)"),
			).toBeGreaterThanOrEqual(0);
			expect(
				prepared.inputValue.indexOf("## Your calendar & mail (live)"),
			).toBeLessThan(prepared.inputValue.indexOf("## Current User Message"));
			expect(prepared.inputValue).toContain("Team sync");
		});

		it("does not read connected calendars for a restricted destination", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Do I have any meetings today?"),
			);
			const prepared = await prepareOutboundChatContext({
				message: "Do I have any meetings today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(["calendar"]),
				contextLimits: stageContextLimits,
				allowPersonalData: false,
				logLabel: "provider request",
			});
			expect(prepared.inputValue).toContain("Do I have any meetings today?");
			expect(mocks.buildProactiveConnectorContext).not.toHaveBeenCalled();
		});

		it("does not call buildProactiveConnectorContext when no capability set is provided", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Do I have any meetings today?"),
			);
			await prepareOutboundChatContext({
				message: "Do I have any meetings today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			expect(mocks.buildProactiveConnectorContext).not.toHaveBeenCalled();
		});

		it("does not call buildProactiveConnectorContext when the active set has neither calendar nor email", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Do I have any meetings today?"),
			);
			await prepareOutboundChatContext({
				message: "Do I have any meetings today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(["files"] as never),
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			expect(mocks.buildProactiveConnectorContext).not.toHaveBeenCalled();
		});

		it("does not call buildProactiveConnectorContext without an authenticated user", async () => {
			const prepared = await prepareOutboundChatContext({
				message: "Do I have any meetings today?",
				sessionId: "conv-1",
				modelConfig,
				modelId: "model1",
				activeConnectionCapabilities: new Set(["calendar"]),
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			expect(mocks.buildProactiveConnectorContext).not.toHaveBeenCalled();
			expect(prepared.inputValue).not.toContain(
				"## Your calendar & mail (live)",
			);
		});

		it("injects nothing when buildProactiveConnectorContext resolves null (capability active but message not relevant, or nothing to show)", async () => {
			mocks.buildProactiveConnectorContext.mockResolvedValue(null);
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Write me a poem about the ocean"),
			);

			const prepared = await prepareOutboundChatContext({
				message: "Write me a poem about the ocean",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(["calendar", "email"]),
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			expect(prepared.inputValue).not.toContain(
				"## Your calendar & mail (live)",
			);
		});

		it("rebuilds the system prompt after the proactive connector context injects a block", async () => {
			mocks.buildProactiveConnectorContext.mockResolvedValue({
				block:
					"## Your calendar & mail (live)\n\nCalendar (next 48h):\n- 2026-07-09 15:00–15:30 — Team sync",
			});
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Do I have any meetings today?"),
			);

			const prepared = await prepareOutboundChatContext({
				message: "Do I have any meetings today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(["calendar"]),
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			expect(prepared.systemPrompt).toContain("Base system prompt");
		});

		it("silently continues (never throws, never breaks the turn) when buildProactiveConnectorContext rejects", async () => {
			mocks.buildProactiveConnectorContext.mockRejectedValue(
				new Error("connector fetch exploded"),
			);
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Do I have any meetings today?"),
			);
			const warn = vi
				.spyOn(console, "warn")
				.mockImplementation(() => undefined);

			try {
				const prepared = await prepareOutboundChatContext({
					message: "Do I have any meetings today?",
					sessionId: "conv-1",
					modelConfig,
					user: { id: "user-1" },
					modelId: "model1",
					activeConnectionCapabilities: new Set(["calendar"]),
					contextLimits: stageContextLimits,
					logLabel: "provider request",
				});

				expect(prepared.inputValue).not.toContain(
					"## Your calendar & mail (live)",
				);
				expect(warn).toHaveBeenCalledWith(
					"[NORMAL_CHAT_CONTEXT] Proactive connector context skipped",
					expect.objectContaining({
						sessionId: "conv-1",
						modelId: "model1",
						error: { name: "Error", cause: "network", at: expect.any(Array) },
					}),
				);
			} finally {
				warn.mockRestore();
			}
		});

		it("combines a pasted-URL prefetch, forced web search, and the proactive connector block in the same turn without clobbering each other", async () => {
			const url = "https://example.com/source";
			mocks.buildProactiveConnectorContext.mockResolvedValue({
				block:
					"## Your calendar & mail (live)\n\nCalendar (next 48h):\n- 2026-07-09 15:00–15:30 — Team sync",
			});
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult(
					`What changed today, and do I have any meetings? ${url}`,
				),
			);

			const prepared = await prepareOutboundChatContext({
				message: `What changed today, and do I have any meetings? ${url}`,
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				forceWebSearch: true,
				modelId: "model1",
				activeConnectionCapabilities: new Set(["calendar"]),
				contextLimits: stageContextLimits,
				logLabel: "provider request",
			});

			// forceWebSearch no longer prefetches — only the pasted URL does, as
			// a native tool-call/result pair rather than spliced text.
			expect(mocks.researchWebViaParallel).not.toHaveBeenCalled();
			expect(prepared.inputValue).not.toContain("## Current Web Research");
			expect(prepared.inputValue).toContain("## Your calendar & mail (live)");
			expect(
				prepared.inputValue.indexOf("## Your calendar & mail (live)"),
			).toBeLessThan(prepared.inputValue.indexOf("## Current User Message"));
			expect(prepared.prefetchedToolCalls).toEqual([
				expect.objectContaining({ name: "fetch_url", input: { urls: [url] } }),
			]);
			expect(prepared.prefetchedToolMessages).toHaveLength(2);
		});
	});

	describe("Connections framing gating (Redesign R8)", () => {
		it("includes the connections framing in the system prompt when the user has an active connection capability", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("Save this file to my Nextcloud."),
			);

			const prepared = await prepareOutboundChatContext({
				message: "Save this file to my Nextcloud.",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(["files"]),
				logLabel: "provider request",
			});

			expect(prepared.systemPrompt).toContain("Connected Accounts:");
		});

		it.each([
			"What bike do I have and how long was my last ride?",
			"Milyen bringám van, és milyen hosszú volt a legutóbbi utam?",
		])(
			"grounds a personal bike question in the active tools without prefetching private data: %s",
			async (message) => {
				mocks.buildConstructedContext.mockResolvedValueOnce(
					createConstructedContextResult(message),
				);
				const prepared = await prepareOutboundChatContext({
					message,
					sessionId: "conv-bike",
					modelConfig,
					user: { id: "user-1" },
					modelId: "model1",
					activeConnectionCapabilities: new Set(["cycling", "files", "photos"]),

					logLabel: "provider request",
				});
				expect(prepared.systemPrompt).toContain(
					"Use the tool for the requested data",
				);
				expect(mocks.buildProactiveConnectorContext).not.toHaveBeenCalled();
			},
		);

		it("omits the connections framing when no connection capabilities are active", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("What's the weather like today?"),
			);

			const prepared = await prepareOutboundChatContext({
				message: "What's the weather like today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				logLabel: "provider request",
			});

			expect(prepared.systemPrompt).not.toContain("Connected Accounts:");
		});

		it("omits the connections framing when the active capability set is empty", async () => {
			mocks.buildConstructedContext.mockResolvedValueOnce(
				createConstructedContextResult("What's the weather like today?"),
			);

			const prepared = await prepareOutboundChatContext({
				message: "What's the weather like today?",
				sessionId: "conv-1",
				modelConfig,
				user: { id: "user-1" },
				modelId: "model1",
				activeConnectionCapabilities: new Set(),
				logLabel: "provider request",
			});

			expect(prepared.systemPrompt).not.toContain("Connected Accounts:");
		});
	});
});

// The engine refuses a request whose context, system prompt, tool catalogue,
// output cap and margin do not fit the window (normal-chat-model/completion.ts).
// The turn tells preparation what it will be charged beside the context
// (`requestRoom`), and preparation lowers the target it builds to, once, before
// any reader of the limits looks: the numbers below are
// chat-turn/context-budget.ts's `fitContextLimitsToRequest`, held where they are
// read.
describe("prepareOutboundChatContext and the room the request needs", () => {
	const room = {
		contextWindow: 131_072,
		toolCatalogueTokens: 16_529,
		marginTokens: 4_096,
	};
	const configured = {
		maxModelContext: 131_072,
		compactionUiThreshold: 104_857,
		targetConstructedContext: 117_964,
	};
	// 131,072 - 13,108 (the cap) - 16,529 (the catalogue) - 4,096 (the margin).
	const lowered = {
		maxModelContext: 131_072,
		compactionUiThreshold: 97_339,
		targetConstructedContext: 97_339,
	};
	const turn = (overrides: Record<string, unknown> = {}) => ({
		message: "Carry on.",
		sessionId: "conv-1",
		modelConfig: { ...modelConfig, maxTokens: 13_108 },
		user: { id: "user-1" },
		modelId: "model1" as const,
		contextLimits: configured,
		logLabel: "provider request",
		...overrides,
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.buildConstructedContext.mockReset();
		mocks.listContextCompressionSourceMessages.mockReset();
		mocks.listContextCompressionSnapshots.mockReset();
		mocks.getConfig.mockReturnValue({ contextDiagnosticsDebug: false });
		mocks.getSystemPrompt.mockReturnValue("Base system prompt");
		mocks.getLatestValidContextCompressionSnapshot.mockResolvedValue(null);
		mocks.listContextCompressionSnapshots.mockResolvedValue([]);
		mocks.listContextCompressionSourceMessages.mockResolvedValue([]);
		mocks.buildProactiveConnectorContext.mockResolvedValue(null);
		mocks.buildConstructedContext.mockResolvedValue(
			createConstructedContextResult("## Current User Message\nCarry on."),
		);
	});

	it("builds the context to the lowered target and reports it, with the compaction threshold under it", async () => {
		const prepared = await prepareOutboundChatContext(
			turn({ requestRoom: room }),
		);

		expect(mocks.buildConstructedContext).toHaveBeenCalledWith(
			expect.objectContaining({ contextLimits: lowered }),
		);
		expect(prepared.contextLimits).toEqual(lowered);
		expect(prepared.outputTokenBudget).toEqual({
			configuredMaxTokens: 13_108,
			effectiveMaxTokens: 13_108,
			outputReserve: 13_108,
			outputReserveClamped: false,
		});
	});

	it("reads the lowered target in the prompt budget too", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		mocks.getConfig.mockReturnValue({ contextDiagnosticsDebug: true });
		try {
			// A packet that fits the configured target's budget and not the lowered one.
			mocks.buildConstructedContext.mockResolvedValue(
				createConstructedContextResult(
					`${"document ".repeat(105_000)}\n\n## Current User Message\nCarry on.`,
				),
			);
			const prepared = await prepareOutboundChatContext(
				turn({ requestRoom: room }),
			);

			const payload = findBudgetDiagnosticPayload(warn);
			expect(payload).toMatchObject({
				targetConstructedContext: 97_339,
				compactionUiThreshold: 97_339,
			});
			expect(payload?.configuredPromptBudget as number).toBeLessThanOrEqual(
				97_339,
			);
			expect(estimateTokenCount(prepared.inputValue)).toBeLessThan(97_339);
		} finally {
			warn.mockRestore();
		}
	});

	it("hands preparation the cap the request carries, and says what was configured when it was cut", async () => {
		// 384,000 asked on a 1,000,000 window whose target leaves 100,000.
		const prepared = await prepareOutboundChatContext(
			turn({
				modelConfig: { ...modelConfig, maxTokens: 384_000 },
				contextLimits: {
					maxModelContext: 1_000_000,
					compactionUiThreshold: 800_000,
					targetConstructedContext: 900_000,
				},
				requestRoom: { ...room, contextWindow: 1_000_000 },
			}),
		);

		expect(prepared.outputTokenBudget).toEqual({
			configuredMaxTokens: 384_000,
			effectiveMaxTokens: 100_000,
			outputReserve: 100_000,
			outputReserveClamped: true,
		});
		// 1,000,000 - 100,000 - 16,529 - 4,096: the lowered target does not give the
		// cap back to the 384,000 asked.
		expect(prepared.contextLimits.targetConstructedContext).toBe(879_375);
	});

	it("uses the limits as they are without a room, and when the cap is not known", async () => {
		const without = await prepareOutboundChatContext(turn());
		expect(without.contextLimits).toEqual(configured);
		expect(mocks.buildConstructedContext).toHaveBeenLastCalledWith(
			expect.objectContaining({ contextLimits: configured }),
		);

		const unknownCap = await prepareOutboundChatContext(
			turn({
				modelConfig: { ...modelConfig, maxTokens: null },
				requestRoom: room,
			}),
		);
		expect(unknownCap.contextLimits).toEqual(configured);
	});

	it("leaves a configuration that already has the room exactly as configured", async () => {
		const fitting = {
			maxModelContext: 146_000,
			compactionUiThreshold: 116_800,
			targetConstructedContext: 102_200,
		};
		const prepared = await prepareOutboundChatContext(
			turn({
				modelConfig: { ...modelConfig, maxTokens: 14_600 },
				contextLimits: fitting,
				requestRoom: { ...room, contextWindow: 146_000 },
			}),
		);

		expect(prepared.contextLimits).toEqual(fitting);
		expect(prepared.outputTokenBudget).toMatchObject({
			configuredMaxTokens: 14_600,
			effectiveMaxTokens: 14_600,
			outputReserveClamped: false,
		});
	});
});

describe("resolvePromptContextLimits", () => {
	const runtimeConfig = {
		model1MaxModelContext: 1_000_000,
		model1CompactionUiThreshold: 800_000,
		model1TargetConstructedContext: 900_000,
		model2MaxModelContext: 250_000,
		model2CompactionUiThreshold: 200_000,
		model2TargetConstructedContext: 225_000,
	} as import("$lib/server/config-store").RuntimeConfig;

	it("returns explicit context limits untouched", () => {
		expect(
			resolvePromptContextLimits({
				modelId: "provider:provider-1:model-1",
				runtimeConfig,
				contextLimits: compactContextLimits,
				provider: { maxModelContext: 200_000 },
			}),
		).toEqual(compactContextLimits);
	});

	it("derives provider-model limits from the provider row", () => {
		expect(
			resolvePromptContextLimits({
				modelId: "provider:provider-1:model-1",
				runtimeConfig,
				provider: { maxModelContext: 200_000 },
			}),
		).toEqual({
			maxModelContext: 200_000,
			compactionUiThreshold: 160_000,
			targetConstructedContext: 180_000,
		});
	});

	it("falls back to the single unknown-provider window when the provider row has no context size", () => {
		expect(
			resolvePromptContextLimits({
				modelId: "provider:provider-1:model-1",
				runtimeConfig,
				provider: { modelName: "totally-unknown-model" },
			}),
		).toEqual({
			maxModelContext: 150_000,
			compactionUiThreshold: 120_000,
			targetConstructedContext: 135_000,
		});
	});

	it("uses the built-in runtime config for model1/model2 and unknown ids", () => {
		expect(
			resolvePromptContextLimits({ modelId: "model2", runtimeConfig }),
		).toEqual({
			maxModelContext: 250_000,
			compactionUiThreshold: 200_000,
			targetConstructedContext: 225_000,
		});
		expect(
			resolvePromptContextLimits({
				modelId: "model1",
				runtimeConfig,
				provider: { maxModelContext: 200_000 },
			}),
		).toEqual({
			maxModelContext: 1_000_000,
			compactionUiThreshold: 800_000,
			targetConstructedContext: 900_000,
		});
		expect(
			resolvePromptContextLimits({ modelId: undefined, runtimeConfig }),
		).toEqual({
			maxModelContext: 1_000_000,
			compactionUiThreshold: 800_000,
			targetConstructedContext: 900_000,
		});
	});
});

describe("estimateOutboundPromptTokenTotal", () => {
	it("adds the system prompt, the packet and a per-tool schema overhead", () => {
		const systemPrompt = "You are a helpful assistant. ".repeat(40);
		const inputValue = "## Current User Message\nSummarize the report. ".repeat(
			20,
		);
		const withoutTools = estimateOutboundPromptTokenTotal({
			systemPrompt,
			inputValue,
		});
		const systemOnly = estimateOutboundPromptTokenTotal({
			systemPrompt,
			inputValue: "",
		});
		const packetOnly = estimateOutboundPromptTokenTotal({
			systemPrompt: "",
			inputValue,
		});

		expect(systemOnly).toBeGreaterThan(0);
		expect(packetOnly).toBeGreaterThan(0);
		expect(withoutTools).toBe(systemOnly + packetOnly);
		expect(
			estimateOutboundPromptTokenTotal({
				systemPrompt,
				inputValue,
				toolCount: 4,
			}),
		).toBe(withoutTools + 4 * NORMAL_CHAT_TOOL_SCHEMA_OVERHEAD_TOKENS_PER_TOOL);
		expect(
			estimateOutboundPromptTokenTotal({
				systemPrompt,
				inputValue,
				toolCount: -3,
			}),
		).toBe(withoutTools);
	});
});

describe("extractPastedUrls", () => {
	it("keeps balanced parentheses and strips wrappers and trailing punctuation", () => {
		expect(
			extractPastedUrls(
				"Summarise https://en.wikipedia.org/wiki/Cork_(city) in five bullets.",
			),
		).toEqual(["https://en.wikipedia.org/wiki/Cork_(city)"]);
		expect(
			extractPastedUrls(
				"see [this](https://example.com/a_(b)) and (https://example.com/c).",
			),
		).toEqual(["https://example.com/a_(b)", "https://example.com/c"]);
		expect(
			extractPastedUrls("Look: https://example.com/x?y=1, thanks!"),
		).toEqual(["https://example.com/x?y=1"]);
		expect(extractPastedUrls("no links here")).toEqual([]);
	});
});
